import Foundation
import Observation

/// Bibliothèque d'itinéraires persistée en JSON dans les documents de l'app
/// (iPhone : itinéraires envoyés à la montre ; montre : itinéraires disponibles).
@MainActor
@Observable
public final class RouteStore {
    public private(set) var routes: [Route] = []
    private let url: URL

    public init(filename: String = "routes.json") {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        url = dir.appending(path: filename)
        load()
    }

    private func load() {
        guard let data = try? Data(contentsOf: url) else { return }
        routes = (try? JSONDecoder().decode([Route].self, from: data)) ?? []
    }

    private func save() {
        try? JSONEncoder().encode(routes).write(to: url, options: .atomic)
    }

    /// Ajoute ou remplace (même id) un itinéraire, le plus récent en tête.
    public func upsert(_ r: Route) {
        routes.removeAll { $0.id == r.id }
        routes.insert(r, at: 0)
        save()
    }

    public func remove(id: String) {
        routes.removeAll { $0.id == id }
        save()
    }

    public func route(id: String) -> Route? { routes.first { $0.id == id } }
}

/// Clés des échanges iPhone ⇄ montre (WatchConnectivity `transferFile` metadata).
public enum SyncKind: String, Sendable {
    /// itinéraire iPhone → montre (fichier JSON `Route`)
    case route
    /// suppression d'un itinéraire sur la montre (metadata `id`)
    case deleteRoute
    /// activité terminée montre → iPhone (fichier JSON `Activity`)
    case activity
    /// carte hors ligne iPhone → montre (fichier `TilePack`, metadata `id` de l'itinéraire et `source`)
    case tiles

    public static let key = "kind"
}
