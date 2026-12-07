import SwiftUI
import TrailNavKit
import UniformTypeIdentifiers

/// Itinéraires présents sur la montre, import GPX natif, état de la montre
/// et activités reçues.
struct WatchTab: View {
    @Environment(PhoneConnector.self) private var connector
    @Environment(RouteStore.self) private var store
    @AppStorage("webURL") private var webURL = WebConfig.defaultURL
    let onToast: (String) -> Void
    @State private var importing = false

    private static let gpx = UTType(filenameExtension: "gpx") ?? .xml

    var body: some View {
        NavigationStack {
            List {
                Section {
                    statusRow
                }

                Section {
                    Button("Importer un GPX", systemImage: "square.and.arrow.down") { importing = true }
                    ForEach(store.routes) { r in
                        HStack(spacing: 12) {
                            RouteThumb(route: r)
                                .frame(width: 44, height: 44)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(r.name).font(.headline).lineLimit(1)
                                Text("\(Format.km(r.distance, digits: 1)) km · D+ \(Int(r.gain)) m")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .monospacedDigit()
                                MapSyncLabel(state: connector.maps.states[r.id])
                            }
                            Spacer()
                            Button {
                                onToast(connector.send(r) ? "Renvoyé sur la montre" : "Montre indisponible")
                            } label: {
                                Image(systemName: "arrow.up.circle")
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel("Renvoyer sur la montre")
                        }
                    }
                    .onDelete { idx in idx.map { store.routes[$0] }.forEach(connector.delete) }
                } header: {
                    Text("Itinéraires sur la montre")
                } footer: {
                    Text("Depuis l'onglet App : ouvre un itinéraire puis « Envoyer sur la montre ». Tu peux aussi ouvrir un .gpx avec Trail Nav depuis Fichiers, Mail ou AirDrop.")
                }

                if !connector.inbox.isEmpty {
                    Section("Activités reçues de la montre") {
                        ForEach(connector.inbox) { a in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(a.name).font(.headline)
                                Text("\(Format.km(a.distance)) km · \(Format.duration(a.movingTime)) · D+ \(Int(a.gain)) m")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Text("Elles sont importées automatiquement à l'ouverture de l'onglet App.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }

                Section("App web") {
                    TextField("URL", text: $webURL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    if webURL != WebConfig.defaultURL {
                        Button("Rétablir \(WebConfig.defaultURL)") { webURL = WebConfig.defaultURL }
                    }
                }
            }
            .navigationTitle("Montre")
            .fileImporter(isPresented: $importing, allowedContentTypes: [Self.gpx, .xml], allowsMultipleSelection: true) { result in
                guard case .success(let urls) = result else { return }
                var names: [String] = []
                for url in urls {
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    if let data = try? Data(contentsOf: url), let r = try? Route.fromGPX(data) {
                        connector.send(r)
                        names.append(r.name)
                    }
                }
                onToast(names.isEmpty ? "Aucun GPX valide" : "\(names.count) itinéraire(s) ajouté(s)")
            }
        }
    }

    @ViewBuilder private var statusRow: some View {
        let (icon, color, title, detail): (String, Color, String, String) =
            if !connector.supported { ("applewatch.slash", .secondary, "Apple Watch non prise en charge", "Cet appareil ne peut pas se connecter à une montre.") }
            else if !connector.paired { ("applewatch.slash", .secondary, "Aucune montre jumelée", "Jumelle une Apple Watch pour y envoyer tes itinéraires.") }
            else if !connector.watchAppInstalled { ("applewatch.radiowaves.left.and.right", .orange, "App absente de la montre", "Installe Trail Nav sur ta montre depuis l'app Watch.") }
            else { ("applewatch", .green, "Montre connectée", connector.reachable ? "Envoi immédiat" : "Les envois partiront dès que la montre sera à portée") }
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
        } icon: {
            Image(systemName: icon).foregroundStyle(color).font(.title2)
        }
    }
}

/// État de la carte hors ligne envoyée avec l'itinéraire.
struct MapSyncLabel: View {
    let state: MapSync.State?

    var body: some View {
        Group {
            switch state {
            case nil: EmptyView()
            case .downloading(let p): Label("Carte : téléchargement \(Int(p * 100)) %", systemImage: "arrow.down.circle")
            case .ready(let b): Label("Carte prête (\(mb(b))), à envoyer quand la montre sera disponible", systemImage: "map")
            case .sending(let b): Label("Carte (\(mb(b))) : envoi en attente de la montre", systemImage: "clock")
            case .sent(let b): Label("Carte hors ligne sur la montre (\(mb(b)))", systemImage: "checkmark.circle").foregroundStyle(.green)
            case .partial(let b, let n): Label("Carte incomplète (\(mb(b)), \(n) tuiles manquantes) : renvoie avec du réseau", systemImage: "exclamationmark.circle").foregroundStyle(.orange)
            case .failed(let m): Label("Carte : \(m)", systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
            }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
    }

    private func mb(_ b: Int) -> String { ByteCountFormatter.string(fromByteCount: Int64(b), countStyle: .file) }
}

/// Miniature de trace (même rendu que la vue d'ensemble de la montre).
struct RouteThumb: View {
    let route: Route

    var body: some View {
        Canvas { ctx, size in
            let pts = route.rawPoints
            guard pts.count > 1 else { return }
            let lats = pts.map(\.lat), lons = pts.map(\.lon)
            let k = cos((lats.min()! + lats.max()!) / 2 * .pi / 180)
            let w = (lons.max()! - lons.min()!) * k, h = lats.max()! - lats.min()!
            let s = min((size.width - 8) / max(w, 1e-9), (size.height - 8) / max(h, 1e-9))
            let ox = (size.width - w * s) / 2, oy = (size.height - h * s) / 2
            var p = Path()
            for (i, pt) in pts.enumerated() {
                let c = CGPoint(x: ox + (pt.lon - lons.min()!) * k * s, y: oy + (lats.max()! - pt.lat) * s)
                if i == 0 { p.move(to: c) } else { p.addLine(to: c) }
            }
            ctx.stroke(p, with: .color(.trailOrange), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
        }
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 8))
    }
}
