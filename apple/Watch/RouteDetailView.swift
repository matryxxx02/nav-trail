import SwiftUI
import TrailNavKit

struct RouteDetailView: View {
    let route: Route
    @Environment(NavigationSession.self) private var session
    @AppStorage("activityType") private var typeRaw = ActivityType.run.rawValue
    @AppStorage("simulate") private var simulate = false
    @Environment(TileProvider.self) private var tiles
    @Environment(WatchConnector.self) private var connector

    private let track: Track

    init(route: Route) {
        self.route = route
        track = Track(route: route)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                TrackView(track: track, recorded: [], position: nil, heading: nil, mode: .overview)
                    .frame(height: 90)
                    .clipShape(RoundedRectangle(cornerRadius: 12))

                HStack {
                    StatCell(label: "Distance", value: Format.km(route.distance, digits: 1), unit: "km")
                    StatCell(label: "D+", value: "\(Int(route.gain))", unit: "m")
                }

                Button {
                    session.start(route: route, type: ActivityType(rawValue: typeRaw) ?? .run, simulate: simulate)
                } label: {
                    Label("Démarrer", systemImage: "play.fill")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .tint(.trailOrange)

                // style liste : une roue capterait le défilement de l'écran
                Picker("Sport", selection: $typeRaw) {
                    ForEach(ActivityType.allCases, id: \.rawValue) { Text($0.label).tag($0.rawValue) }
                }
                .pickerStyle(.navigationLink)

                OfflineMapRow(status: tiles.status(for: route))

                Toggle("Simulation", isOn: $simulate)
                    .font(.footnote)
            }
        }
        .navigationTitle(route.name)
        .task { await tiles.status(for: route).refresh() }
        // un paquet de tuiles vient d'arriver de l'iPhone
        .onChange(of: connector.tilesReceived) { Task { await tiles.status(for: route).refresh() } }
    }
}

struct StatCell: View {
    let label: String
    let value: String
    var unit: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(label.uppercased())
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 1) {
                Text(value).font(.system(.title3, design: .rounded, weight: .semibold))
                if let unit { Text(unit).font(.caption2).foregroundStyle(.secondary) }
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct OfflineMapRow: View {
    let status: OfflineMapStatus

    var body: some View {
        switch status.state {
        case .checking:
            Label("Carte hors ligne…", systemImage: "map").font(.footnote).foregroundStyle(.secondary)
        case .ready:
            Label("Carte hors ligne prête", systemImage: "checkmark.circle.fill")
                .font(.footnote)
                .foregroundStyle(.green)
        case .partial(let c):
            Button { status.download() } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Label("Télécharger la carte", systemImage: "arrow.down.circle")
                    Text(c > 0 ? "Hors ligne : \(Int(c * 100)) %" : "Pour l'avoir sans réseau")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .font(.footnote)
        case .downloading(let p):
            VStack(alignment: .leading, spacing: 4) {
                Text("Téléchargement de la carte").font(.footnote)
                ProgressView(value: p).tint(.trailOrange)
            }
        case .failed(let msg):
            Button { status.download() } label: {
                Label("Réessayer (\(msg))", systemImage: "exclamationmark.triangle")
            }
            .font(.footnote)
        }
    }
}
