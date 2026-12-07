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
                .tint(.trailOrange)
        }
        // réveil en arrière-plan pour recevoir itinéraires et cartes envoyés par l'iPhone
        .backgroundTask(.watchConnectivity) {
            await WatchConnector.waitForPendingContent()
        }
    }
}

extension Color {
    static let trailOrange = Color(red: 0.99, green: 0.32, blue: 0)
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
