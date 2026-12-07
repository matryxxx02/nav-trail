import Foundation
import Observation
import TrailNavKit

/// État de la carte hors ligne d'un itinéraire sur la montre : couverture du couloir
/// et téléchargement direct (Wi-Fi ou cellulaire de la montre).
@MainActor
@Observable
final class OfflineMapStatus {
    enum State: Equatable { case checking, partial(Double), ready, downloading(Double), failed(String) }

    private(set) var state: State = .checking
    let route: Route
    private let store: TileStore
    private let source: TileSource
    private var task: Task<Void, Never>?

    init(route: Route, store: TileStore, source: TileSource) {
        self.route = route
        self.store = store
        self.source = source
    }

    /// Recalcule la couverture (hors du fil principal : des milliers de fichiers).
    func refresh() async {
        if case .downloading = state { return }
        let store = store, source = source, route = route
        let c = await Task.detached(priority: .utility) {
            store.coverage(OfflineMap.tiles(for: route), source: source)
        }.value
        state = c >= 0.99 ? .ready : .partial(c)
    }

    func download() {
        guard task == nil else { return }
        state = .downloading(0)
        let store = store, source = source, route = route
        task = Task {
            let tiles = OfflineMap.tiles(for: route)
            let r = await TileDownloader.download(tiles, source: source, store: store) { done, total in
                await MainActor.run { self.state = .downloading(Double(done) / Double(max(total, 1))) }
            }
            task = nil
            if r.failed > 0 && r.downloaded + r.cached + r.noData == 0 {
                state = .failed("Pas de réseau")
            } else {
                state = .checking
                await refresh()
            }
        }
    }
}
