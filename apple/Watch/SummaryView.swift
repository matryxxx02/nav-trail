import SwiftUI
import TrailNavKit

/// Résumé après « Terminer » : l'activité est déjà enregistrée dans Santé
/// et envoyée à l'iPhone (si l'app iPhone est installée).
struct SummaryView: View {
    @Environment(NavigationSession.self) private var session
    @Environment(WatchConnector.self) private var connector

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if let a = session.result {
                    Label("Bravo !", systemImage: "checkmark.seal.fill")
                        .font(.headline)
                        .foregroundStyle(Color.trailOrange)
                    Text(a.name).font(.footnote).foregroundStyle(.secondary)
                    Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 8) {
                        GridRow {
                            StatCell(label: "Distance", value: Format.km(a.distance), unit: "km")
                            StatCell(label: "Temps", value: Format.duration(a.movingTime))
                        }
                        GridRow {
                            StatCell(label: "D+", value: "\(Int(a.gain))", unit: "m")
                            StatCell(
                                label: a.type == .ride ? "Vitesse" : "Allure",
                                value: a.type == .ride ? Format.speed(a.distance / max(1, a.movingTime)) : Format.pace(a.distance / max(1, a.movingTime)),
                                unit: a.type == .ride ? "km/h" : "/km"
                            )
                        }
                    }
                    Text(connector.phoneAvailable ? "Envoyée sur l'iPhone" : "Enregistrée dans Santé (iPhone non connecté)")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                } else {
                    Text("Activité trop courte, rien n'a été enregistré.")
                        .font(.footnote)
                }
                Button("Terminé") { session.reset() }
                    .buttonStyle(.borderedProminent)
                    .tint(.trailOrange)
                    .frame(maxWidth: .infinity)
            }
        }
    }
}
