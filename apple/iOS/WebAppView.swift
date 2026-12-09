import SwiftUI
import TrailNavKit
import UIKit
import WebKit

/// L'app web Trail Nav dans une webview, reliée au natif par `window.webkit.messageHandlers.trailNav`.
/// Messages reçus (cf. `src/lib/native.ts`) :
/// - `route:sendToWatch` { route } : envoie l'itinéraire à la montre
/// - `session:start|resume` / `session:pause|stop` : écran maintenu allumé, GPS suivi en arrière-plan
/// - `location:watch` / `location:unwatch` : positions fournies par le GPS natif (`LocationTracker`)
/// Le natif appelle `window.trailNavNative.receiveActivity(json)` pour importer une activité de la montre,
/// `receiveFixes(fixes)` pour livrer les positions et `receiveLocationError(code)`.
/// `window.trailNavCaps` liste ce que le natif sait faire (`location`).
struct WebAppView: UIViewRepresentable {
    let url: URL
    let connector: PhoneConnector
    let onMessage: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(connector: connector, onMessage: onMessage) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "trailNav")
        config.userContentController.addUserScript(WKUserScript(
            source: "window.trailNavCaps = ['location'];",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default() // IndexedDB, caches et service worker persistants
        let web = WKWebView(frame: .zero, configuration: config)
        web.isInspectable = true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsBackForwardNavigationGestures = true
        web.uiDelegate = context.coordinator
        web.navigationDelegate = context.coordinator
        context.coordinator.web = web
        web.load(URLRequest(url: url))
        connector.onActivity = { [weak coordinator = context.coordinator] a in coordinator?.inject(a) }
        let tracker = LocationTracker.shared
        tracker.deliver = { [weak coordinator = context.coordinator] fixes, done in
            guard let coordinator else { return done(false) }
            coordinator.deliver(fixes, done: done)
        }
        tracker.onError = { [weak coordinator = context.coordinator] code in coordinator?.locationError(code) }
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        if web.url?.host != url.host || web.url?.port != url.port { web.load(URLRequest(url: url)) }
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
        let connector: PhoneConnector
        let onMessage: (String) -> Void
        weak var web: WKWebView?
        private var loaded = false
        /// la page courante sait recevoir les positions natives
        private var fixesReady = false

        init(connector: PhoneConnector, onMessage: @escaping (String) -> Void) {
            self.connector = connector
            self.onMessage = onMessage
        }

        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
            switch type {
            case "route:sendToWatch":
                guard let obj = body["route"],
                      let data = try? JSONSerialization.data(withJSONObject: obj),
                      let route = try? JSONDecoder().decode(Route.self, from: data) else { return }
                let queued = connector.send(route)
                onMessage(queued ? "« \(route.name) » envoyé sur la montre" : "Montre indisponible : « \(route.name) » est gardé dans l'onglet Montre")
            case "session:start", "session:resume":
                UIApplication.shared.isIdleTimerDisabled = true
                LocationTracker.shared.setSessionActive(true, fresh: type == "session:start")
            case "session:pause", "session:stop":
                UIApplication.shared.isIdleTimerDisabled = false
                LocationTracker.shared.setSessionActive(false)
            case "location:watch":
                // la page a installé `receiveFixes` avant d'envoyer ce message
                fixesReady = true
                LocationTracker.shared.setWebWatching(true)
                LocationTracker.shared.flush()
            case "location:unwatch":
                LocationTracker.shared.setWebWatching(false)
            default:
                break
            }
        }

        /// Importe une activité de la montre dans l'IndexedDB de l'app web.
        func inject(_ a: Activity) {
            guard loaded, let web, let data = try? JSONEncoder().encode(a),
                  let obj = try? JSONSerialization.jsonObject(with: data) else { return }
            // callAsyncJavaScript attend la promesse renvoyée par la page
            web.callAsyncJavaScript(
                "return (await window.trailNavNative?.receiveActivity(activity)) ?? false",
                arguments: ["activity": obj],
                in: nil,
                in: .page
            ) { [connector] result in
                if case .success(let ok) = result, (ok as? Bool) == true { connector.markImported(a.id) }
            }
        }

        /// Livre des positions du GPS natif ; `done(true)` dès que la page les a reçues
        /// (même si aucune session ne les écoute : elles sont alors ignorées).
        func deliver(_ fixes: [LocationTracker.Fix], done: @escaping @MainActor (Bool) -> Void) {
            guard loaded, fixesReady, let web else { return done(false) }
            web.callAsyncJavaScript(
                "window.trailNavNative?.receiveFixes?.(fixes)",
                arguments: ["fixes": fixes.map(\.json)],
                in: nil,
                in: .page
            ) { result in
                if case .success = result { done(true) } else { done(false) }
            }
        }

        func locationError(_ code: String) {
            guard loaded, let web else { return }
            web.callAsyncJavaScript("window.trailNavNative?.receiveLocationError?.(code)", arguments: ["code": code], in: nil, in: .page)
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            // nouvelle page : elle redemandera les positions si besoin
            fixesReady = false
            LocationTracker.shared.setWebWatching(false)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loaded = true
            // activités reçues pendant que l'app web n'était pas chargée
            for a in connector.inbox.reversed() { inject(a) }
            LocationTracker.shared.flush()
        }
    }
}
