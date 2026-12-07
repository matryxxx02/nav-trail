import Foundation
import ImageIO
import Observation
import UniformTypeIdentifiers
import TrailNavKit
import WatchConnectivity

/// Prépare la carte hors ligne d'un itinéraire pour la montre : télécharge les tuiles
/// IGN du couloir sur l'iPhone puis les envoie en un seul paquet (`transferFile`),
/// mis en file d'attente si la montre n'est pas à portée.
@MainActor
@Observable
final class MapSync {
    enum State: Equatable {
        case downloading(Double), ready(bytes: Int), sending(bytes: Int), sent(bytes: Int), failed(String)
        /// paquet envoyé mais incomplet (réseau coupé pendant le téléchargement) : renvoyer pour compléter
        case partial(bytes: Int, missing: Int)
    }

    private(set) var states: [String: State] = [:]
    let store = TileStore.offline
    let source = TileSource.ignPlan
    private var tasks: [String: Task<Void, Never>] = [:]
    /// fichier du dernier envoi par itinéraire : un transfert annulé ne doit pas toucher au suivant
    private var currentFile: [String: URL] = [:]
    private var missing: [String: Int] = [:]

    func prepare(_ route: Route) {
        guard tasks[route.id] == nil else { return }
        states[route.id] = .downloading(0)
        let store = store, source = source, id = route.id
        tasks[id] = Task {
            defer { tasks[id] = nil }
            let tiles = OfflineMap.tiles(for: route)
            let r = await TileDownloader.download(tiles, source: source, store: store) { done, total in
                await MainActor.run { self.states[id] = .downloading(Double(done) / Double(max(total, 1))) }
            }
            if r.downloaded + r.cached == 0 {
                states[id] = .failed(r.failed > 0 ? "Pas de réseau" : "Aucune tuile")
                return
            }
            // le paquet est construit hors du fil principal (lecture de milliers de fichiers)
            missing[id] = r.failed
            let url = FileManager.default.temporaryDirectory.appending(path: "tiles-\(id)-\(UUID().uuidString).tntp")
            let bytes = await Task.detached(priority: .utility) { () -> Int? in
                let pack = store.pack(tiles, source: source, transform: MapSync.jpeg)
                return (try? pack.write(to: url, options: .atomic)) != nil ? pack.count : nil
            }.value
            guard let bytes else { states[id] = .failed("Écriture impossible"); return }
            guard WCSession.default.activationState == .activated, WCSession.default.isWatchAppInstalled else {
                // gardée sur l'iPhone : renvoyer l'itinéraire relancera l'envoi (sans retélécharger)
                states[id] = r.complete ? .ready(bytes: bytes) : .partial(bytes: bytes, missing: r.failed)
                try? FileManager.default.removeItem(at: url)
                return
            }
            // un nouvel envoi remplace celui encore en attente pour cet itinéraire
            for t in WCSession.default.outstandingFileTransfers
            where t.file.metadata?["id"] as? String == id && t.file.metadata?[SyncKind.key] as? String == SyncKind.tiles.rawValue {
                t.cancel()
            }
            if let old = currentFile[id] { try? FileManager.default.removeItem(at: old) }
            currentFile[id] = url
            WCSession.default.transferFile(url, metadata: [SyncKind.key: SyncKind.tiles.rawValue, "id": id, "source": source.id])
            states[id] = .sending(bytes: bytes)
        }
    }

    /// Ré-encode une tuile PNG en JPEG 0,9 : le 0,75 laissait une texture sur les aplats.
    /// Pas de HEIC : son décodeur HEVC s'est bloqué sur la montre (simulateur watchOS 27,
    /// rendu + décodage concurrents). Garde l'original en cas d'échec ou si pas plus petit.
    nonisolated static func jpeg(_ png: Data) -> Data {
        guard let src = CGImageSourceCreateWithData(png as CFData, nil),
              let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return png }
        let out = NSMutableData()
        guard let dst = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return png }
        CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        guard CGImageDestinationFinalize(dst), out.length < png.count else { return png }
        return out as Data
    }

    /// Appelé par le délégué WatchConnectivity quand un transfert se termine.
    func transferFinished(id: String, file: URL, error: Error?) {
        try? FileManager.default.removeItem(at: file)
        // fin d'un ancien envoi (annulé car remplacé) : on l'ignore
        guard currentFile[id] == file, case .sending(let bytes) = states[id] else { return }
        currentFile[id] = nil
        if error != nil { states[id] = .failed("Envoi interrompu"); return }
        let m = missing[id] ?? 0
        states[id] = m == 0 ? .sent(bytes: bytes) : .partial(bytes: bytes, missing: m)
    }
}
