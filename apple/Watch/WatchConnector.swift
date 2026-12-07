import Foundation
import Observation
import TrailNavKit
import WatchConnectivity

/// Réception des itinéraires envoyés par l'iPhone et renvoi des activités terminées.
/// `transferFile` met les envois en file d'attente : ils arrivent même si l'autre
/// appareil est hors de portée au moment de l'envoi.
@MainActor
@Observable
final class WatchConnector: NSObject {
    private let store: RouteStore
    private(set) var lastReceived: String?
    /// incrémenté à chaque paquet de tuiles installé (les vues recalculent la couverture)
    private(set) var tilesReceived = 0

    init(store: RouteStore) {
        self.store = store
        super.init()
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
        // paquets reçus mais pas encore installés (app suspendue pendant l'installation)
        Self.installIncoming { self.tilesReceived += 1 }
    }

    /// Paquets de tuiles en attente : `Application Support/incoming/<source>.<uuid>.tntp`.
    nonisolated static let incoming = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "incoming")
    nonisolated(unsafe) private static var installing: Task<Void, Never>?
    nonisolated private static let lock = NSLock()

    /// Installe (hors du fil principal) les paquets en attente, l'un après l'autre.
    nonisolated static func installIncoming(onInstalled: @escaping @MainActor () -> Void) {
        lock.lock(); defer { lock.unlock() }
        let previous = installing
        installing = Task.detached(priority: .utility) {
            await previous?.value
            let files = (try? FileManager.default.contentsOfDirectory(at: incoming, includingPropertiesForKeys: nil)) ?? []
            for f in files where f.pathExtension == "tntp" {
                let source = TileSource.named(f.deletingPathExtension().deletingPathExtension().lastPathComponent)
                if let pack = try? Data(contentsOf: f, options: .mappedIfSafe) {
                    _ = try? TileStore.offline.install(pack: pack, source: source)
                }
                try? FileManager.default.removeItem(at: f)
                await onInstalled()
            }
        }
    }

    /// l'app iPhone est installée : les envois partiront dès qu'elle est à portée
    var phoneAvailable: Bool {
        WCSession.default.activationState == .activated && WCSession.default.isCompanionAppInstalled
    }

    func send(_ activity: Activity) {
        guard WCSession.default.activationState == .activated,
              let data = try? JSONEncoder().encode(activity) else { return }
        let url = FileManager.default.temporaryDirectory.appending(path: "activity-\(activity.id).json")
        do {
            try data.write(to: url, options: .atomic)
            WCSession.default.transferFile(url, metadata: [SyncKind.key: SyncKind.activity.rawValue])
        } catch {}
    }

    /// Laisse le temps aux transferts en attente d'arriver (tâche de fond WatchConnectivity).
    nonisolated static func waitForPendingContent() async {
        for _ in 0..<30 where WCSession.default.hasContentPending {
            try? await Task.sleep(for: .seconds(1))
        }
        // et que les paquets reçus soient installés
        let t = lock.withLock { installing }
        await t?.value
    }

    fileprivate func receive(route data: Data) {
        guard let r = try? JSONDecoder().decode(Route.self, from: data) else { return }
        store.upsert(r)
        lastReceived = r.name
    }
}

extension WatchConnector: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}

    nonisolated func session(_ session: WCSession, didReceive file: WCSessionFile) {
        let kind = file.metadata?[SyncKind.key] as? String
        // paquet de tuiles : déplacé tout de suite (le système supprime le fichier au retour
        // de cette méthode), installé ensuite en arrière-plan
        if kind == SyncKind.tiles.rawValue {
            let source = TileSource.named(file.metadata?["source"] as? String)
            let dest = Self.incoming.appending(path: "\(source.id).\(UUID().uuidString).tntp")
            try? FileManager.default.createDirectory(at: Self.incoming, withIntermediateDirectories: true)
            if (try? FileManager.default.moveItem(at: file.fileURL, to: dest)) != nil {
                Self.installIncoming { self.tilesReceived += 1 }
            }
            return
        }
        // le fichier est supprimé au retour de cette méthode : on le lit tout de suite
        let data = try? Data(contentsOf: file.fileURL)
        let id = file.metadata?["id"] as? String
        Task { @MainActor in
            switch kind.flatMap(SyncKind.init(rawValue:)) {
            case .route: if let data { self.receive(route: data) }
            case .deleteRoute: if let id { self.store.remove(id: id) }
            default: break
            }
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        guard userInfo[SyncKind.key] as? String == SyncKind.deleteRoute.rawValue, let id = userInfo["id"] as? String else { return }
        Task { @MainActor in self.store.remove(id: id) }
    }
}
