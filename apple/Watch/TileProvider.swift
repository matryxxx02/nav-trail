import Foundation
import ImageIO
import Observation
import SwiftUI
import TrailNavKit

/// Tuiles décodées prêtes à dessiner. Lit d'abord le disque (cartes hors ligne envoyées
/// par l'iPhone ou téléchargées sur la montre, puis cache des tuiles vues en ligne),
/// puis le réseau si la montre est en ligne.
@MainActor
@Observable
final class TileProvider {
    /// cartes hors ligne : jamais purgées par le système
    let store = TileStore.offline
    /// tuiles vues en ligne : dans Caches, purgeable
    let cache = TileStore.cache
    var source: TileSource = .ignPlan

    /// tuiles décodées (cache LRU borné : la mémoire d'une app montre est limitée)
    private(set) var images: [TileID: Image] = [:]
    @ObservationIgnored private var order: [TileID] = []
    @ObservationIgnored private var loading: Set<TileID> = []
    @ObservationIgnored private var failedUntil: [TileID: Date] = [:]
    @ObservationIgnored private let capacity = 48
    /// statuts hors ligne par itinéraire : survivent à la navigation entre écrans
    @ObservationIgnored private var statuses: [String: OfflineMapStatus] = [:]

    func status(for route: Route) -> OfflineMapStatus {
        if let s = statuses[route.id] { return s }
        let s = OfflineMapStatus(route: route, store: store, source: source)
        statuses[route.id] = s
        return s
    }

    /// Image de la tuile, ou d'un ancêtre à sur-zoomer (avec le niveau d'écart).
    func image(for t: TileID) -> (Image, levels: Int)? {
        if let i = images[t] { return (i, 0) }
        for k in 1...4 where t.z - k >= 0 {
            if let i = images[t.ancestor(k)] { return (i, k) }
        }
        return nil
    }

    /// Demande les tuiles visibles. Une tuile absente du disque fait aussitôt charger
    /// son ancêtre le plus proche sur disque (affiché agrandi en attendant le réseau,
    /// ou pour de bon hors ligne).
    func request(_ tiles: [TileID]) {
        let store = store, cache = cache, source = source
        for t in tiles {
            touch(t)
            if images[t] != nil || loading.contains(t) { continue }
            if let until = failedUntil[t], until > .now { touchAncestor(of: t); continue }
            loading.insert(t)
            Task {
                // l'ancêtre d'abord si la tuile n'est pas sur disque (lecture rapide)
                let local = store.has(source, t) || cache.has(source, t)
                if !local { self.loadAncestor(of: t) }
                let img = await Self.load(t, store: store, cache: cache, source: source)
                self.loading.remove(t)
                if let img {
                    self.insert(img, for: t)
                } else {
                    self.failedUntil[t] = .now.addingTimeInterval(60)
                }
            }
        }
    }

    /// Garde en mémoire (LRU) l'ancêtre affiché à la place d'une tuile manquante.
    private func touchAncestor(of t: TileID) {
        for k in 1...4 where t.z - k >= 0 {
            let a = t.ancestor(k)
            if images[a] != nil { touch(a); return }
        }
        loadAncestor(of: t)
    }

    private func loadAncestor(of t: TileID) {
        for k in 1...4 where t.z - k >= 0 {
            let a = t.ancestor(k)
            if images[a] != nil { touch(a); return }
            if loading.contains(a) { return }
            if store.has(source, a) || cache.has(source, a) {
                loading.insert(a)
                let store = store, cache = cache, source = source
                Task {
                    let img = await Self.load(a, store: store, cache: cache, source: source, network: false)
                    self.loading.remove(a)
                    if let img { self.insert(img, for: a) }
                }
                return
            }
        }
    }

    private func touch(_ t: TileID) {
        guard images[t] != nil, let i = order.firstIndex(of: t) else { return }
        order.remove(at: i)
        order.append(t)
    }

    private func insert(_ img: Image, for t: TileID) {
        images[t] = img
        order.removeAll { $0 == t }
        order.append(t)
        while order.count > capacity { images[order.removeFirst()] = nil }
    }

    /// Disque (hors ligne puis cache), sinon réseau (gardée dans le cache).
    /// Un marqueur vide (hors couverture) ne donne pas d'image.
    nonisolated private static func load(_ t: TileID, store: TileStore, cache: TileStore, source: TileSource, network: Bool = true) async -> Image? {
        var data = store.data(source, t) ?? cache.data(source, t)
        if data == nil, network, let url = source.url(t) {
            var req = URLRequest(url: url, timeoutInterval: 10)
            req.setValue("TrailNav/1.0", forHTTPHeaderField: "User-Agent")
            if let (d, resp) = try? await URLSession.shared.data(for: req),
               (resp as? HTTPURLResponse)?.statusCode == 200, TileDownloader.isImage(d) {
                try? cache.save(d, source, t)
                data = d
            }
        }
        guard let data, !data.isEmpty, let cg = decode(data) else { return nil }
        return Image(decorative: cg, scale: 1)
    }

    /// Décodage forcé hors du fil principal (UIImage(data:) décoderait au moment du dessin).
    nonisolated private static func decode(_ data: Data) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let opts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: 256,
        ]
        guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        // copie dans un bitmap : l'image est réellement décodée ici, hors du fil principal,
        // et non par le moteur de rendu au moment de l'affichage
        guard let ctx = CGContext(data: nil, width: img.width, height: img.height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return img }
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height))
        return ctx.makeImage() ?? img
    }
}
