import SwiftUI
import TrailNavKit

@main
struct TrailNavWatchApp: App {
    @State private var store: RouteStore
    @State private var connector: WatchConnector
    @State private var session = NavigationSession()
    @State private var tiles = TileProvider()

    init() {
        let store = RouteStore()
        _store = State(initialValue: store)
        _connector = State(initialValue: WatchConnector(store: store))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(connector)
                .environment(session)
                .environment(tiles)
                .tint(.trailGreen)
        }
        // réveil en arrière-plan pour recevoir itinéraires et cartes envoyés par l'iPhone
        .backgroundTask(.watchConnectivity) {
            await WatchConnector.waitForPendingContent()
        }
    }
}

extension Color {
    /// vert bouteille de l'interface, éclairci pour rester lisible sur le fond noir de la montre
    static let trailGreen = Color(red: 0x35 / 255, green: 0x8E / 255, blue: 0x61 / 255)
    /// vert bouteille plein, pour les fonds sous du texte blanc (bandeau à l'approche d'un virage)
    static let trailGreenDeep = Color(red: 0x1C / 255, green: 0x5E / 255, blue: 0x3D / 255)
    /// trace : magenta, ressort sur la forêt et le fond IGN ; le vert est réservé à l'interface
    static let trailTrack = Color(red: 0xE6 / 255, green: 0, blue: 0x7E / 255)
}

struct RootView: View {
    @Environment(NavigationSession.self) private var session

    var body: some View {
        switch session.status {
        case .idle: RouteListView()
        case .running, .paused: ActiveNavigationView()
        case .finished: SummaryView()
        }
    }
}
