import SwiftUI
import TrailNavKit

@main
struct TrailNavApp: App {
    @State private var store: RouteStore
    @State private var connector: PhoneConnector

    init() {
        let store = RouteStore()
        _store = State(initialValue: store)
        _connector = State(initialValue: PhoneConnector(store: store))
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(store)
                .environment(connector)
                .tint(.trailOrange)
        }
    }
}

extension Color {
    static let trailOrange = Color(red: 0.99, green: 0.32, blue: 0)
}

/// URL de l'app web : réglable dans l'onglet Montre ; par défaut celle de l'Info.plist
/// (`TrailNavWebURL`, localhost:3000 en développement).
enum WebConfig {
    static let defaultURL = (Bundle.main.object(forInfoDictionaryKey: "TrailNavWebURL") as? String) ?? "http://localhost:3000"
}

struct ContentView: View {
    @Environment(PhoneConnector.self) private var connector
    @AppStorage("webURL") private var webURL = WebConfig.defaultURL
    @State private var tab = 0
    @State private var toast: String?
    @State private var importError: String?

    var body: some View {
        TabView(selection: $tab) {
            Tab("App", systemImage: "map", value: 0) {
                Group {
                    if let url = URL(string: webURL) {
                        WebAppView(url: url, connector: connector) { show($0) }
                            .ignoresSafeArea(edges: .top)
                    } else {
                        ContentUnavailableView("URL invalide", systemImage: "exclamationmark.triangle", description: Text(webURL))
                    }
                }
                .toolbarBackground(.visible, for: .tabBar)
            }
            Tab("Montre", systemImage: "applewatch", value: 1) {
                WatchTab(onToast: show)
            }
        }
        .overlay(alignment: .top) {
            if let toast {
                Text(toast)
                    .font(.subheadline.weight(.medium))
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .shadow(radius: 8)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(.spring(duration: 0.35), value: toast)
        // GPX ouvert depuis Fichiers, Mail, AirDrop ou la feuille de partage
        .onOpenURL { url in
            importGPX(url)
            tab = 1
        }
    }

    private func show(_ msg: String) {
        toast = msg
        Task {
            try? await Task.sleep(for: .seconds(3))
            if toast == msg { toast = nil }
        }
    }

    private func importGPX(_ url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            let r = try Route.fromGPX(Data(contentsOf: url))
            show(connector.send(r) ? "« \(r.name) » envoyé sur la montre" : "« \(r.name) » ajouté")
        } catch {
            show(error.localizedDescription)
        }
    }
}
