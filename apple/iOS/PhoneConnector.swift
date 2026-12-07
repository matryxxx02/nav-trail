import Foundation
import Observation
import TrailNavKit
import WatchConnectivity

/// Envoi des itinéraires à la montre et réception des activités qu'elle enregistre.
@MainActor
@Observable
final class PhoneConnector: NSObject {
    let store: RouteStore
    /// cartes hors ligne envoyées avec les itinéraires
    let maps = MapSync()
    private(set) var paired = false
    private(set) var watchAppInstalled = false
    private(set) var reachable = false
    /// activités reçues de la montre, en attente d'import dans l'app web
    private(set) var inbox: [Activity] = []
    /// appelé à la réception d'une activité (injection dans la webview)
    var onActivity: ((Activity) -> Void)?

    private let inboxURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appending(path: "inbox.json")

    init(store: RouteStore) {
        self.store = store
        super.init()
        inbox = (try? JSONDecoder().decode([Activity].self, from: Data(contentsOf: inboxURL))) ?? []
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    var supported: Bool { WCSession.isSupported() }

    /// Ajoute l'itinéraire à la bibliothèque et le met en file d'envoi vers la montre.
    @discardableResult
    func send(_ route: Route) -> Bool {
        store.upsert(route)
        // carte hors ligne préparée dans tous les cas : envoyée dès que possible
        maps.prepare(route)
        guard WCSession.default.activationState == .activated, paired, watchAppInstalled,
              let data = try? JSONEncoder().encode(route) else { return false }
        let url = FileManager.default.temporaryDirectory.appending(path: "route-\(route.id).json")
        do {
            try data.write(to: url, options: .atomic)
            WCSession.default.transferFile(url, metadata: [SyncKind.key: SyncKind.route.rawValue])
            return true
        } catch {
            return false
        }
    }

    func delete(_ route: Route) {
        store.remove(id: route.id)
        guard WCSession.default.activationState == .activated, watchAppInstalled else { return }
        WCSession.default.transferUserInfo([SyncKind.key: SyncKind.deleteRoute.rawValue, "id": route.id])
    }

    func markImported(_ id: String) {
        inbox.removeAll { $0.id == id }
        saveInbox()
    }

    private func saveInbox() {
        try? JSONEncoder().encode(inbox).write(to: inboxURL, options: .atomic)
    }

    fileprivate func refresh(_ s: WCSession) {
        paired = s.isPaired
        watchAppInstalled = s.isWatchAppInstalled
        reachable = s.isReachable
    }

    fileprivate func receive(activity data: Data) {
        guard let a = try? JSONDecoder().decode(Activity.self, from: data) else { return }
        inbox.removeAll { $0.id == a.id }
        inbox.insert(a, at: 0)
        saveInbox()
        onActivity?(a)
    }
}

extension PhoneConnector: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        Task { @MainActor in self.refresh(.default) }
    }

    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}

    nonisolated func sessionDidDeactivate(_ session: WCSession) {
        // changement de montre : on réactive pour la nouvelle
        session.activate()
    }

    nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
        Task { @MainActor in self.refresh(.default) }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in self.refresh(.default) }
    }

    nonisolated func session(_ session: WCSession, didFinish fileTransfer: WCSessionFileTransfer, error: Error?) {
        guard fileTransfer.file.metadata?[SyncKind.key] as? String == SyncKind.tiles.rawValue,
              let id = fileTransfer.file.metadata?["id"] as? String else { return }
        let url = fileTransfer.file.fileURL, failed = error != nil
        Task { @MainActor in self.maps.transferFinished(id: id, file: url, error: failed ? CancellationError() : nil) }
    }

    nonisolated func session(_ session: WCSession, didReceive file: WCSessionFile) {
        guard file.metadata?[SyncKind.key] as? String == SyncKind.activity.rawValue,
              let data = try? Data(contentsOf: file.fileURL) else { return }
        Task { @MainActor in self.receive(activity: data) }
    }
}
