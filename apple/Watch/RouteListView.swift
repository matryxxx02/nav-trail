import SwiftUI
import TrailNavKit

struct RouteListView: View {
    @Environment(RouteStore.self) private var store

    var body: some View {
        NavigationStack {
            List {
                if store.routes.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Image(systemName: "iphone.and.arrow.forward")
                            .font(.title2)
                            .foregroundStyle(Color.trailOrange)
                        Text("Aucun itinéraire")
                            .font(.headline)
                        Text("Envoie un GPX depuis l'app Trail Nav sur ton iPhone.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    .listRowBackground(Color.clear)
                    Button("Itinéraire de démo", systemImage: "sparkles", action: loadDemo)
                }
                ForEach(store.routes) { r in
                    NavigationLink(value: r) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.name).font(.headline).lineLimit(2)
                            Text("\(Format.km(r.distance, digits: 1)) km · D+ \(Int(r.gain)) m")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        }
                        .padding(.vertical, 2)
                    }
                    .swipeActions {
                        Button(role: .destructive) { store.remove(id: r.id) } label: { Image(systemName: "trash") }
                    }
                }
            }
            .navigationTitle("Trail Nav")
            .navigationDestination(for: Route.self) { RouteDetailView(route: $0) }
        }
    }

    private func loadDemo() {
        guard let url = Bundle.main.url(forResource: "demo", withExtension: "gpx"),
              let data = try? Data(contentsOf: url),
              let r = try? Route.fromGPX(data) else { return }
        store.upsert(r)
    }
}
