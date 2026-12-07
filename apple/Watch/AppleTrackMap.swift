import MapKit
import SwiftUI
import TrailNavKit

/// Fond de carte au choix pendant la navigation.
enum MapBackground: String, CaseIterable {
    /// IGN Plan : sentiers, courbes de niveau, hors ligne
    case ign
    /// Plans Apple (MapKit) : rendu natif, nécessite le réseau
    case apple

    var label: String {
        switch self {
        case .ign: "IGN (hors ligne)"
        case .apple: "Plans Apple (réseau)"
        }
    }

    var next: MapBackground {
        let all = Self.allCases
        return all[(all.firstIndex(of: self)! + 1) % all.count]
    }
}

/// Même vue « suivi » que `TrackView`, mais sur la carte native MapKit.
/// La caméra suit la position (simulée ou GPS) et tourne selon le cap.
struct AppleTrackMap: View {
    let track: Track
    var recorded: [LatLon]
    var position: LatLon?
    var heading: Double?
    var radius: Double
    var along: Double = 0
    var offRouteTarget: LatLon? = nil

    var body: some View {
        let coords = track.pts.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) }
        let walked = track.pts.prefix { $0.d <= along }.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) }
        let pos = position.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) } ?? coords.first
        Map(position: .constant(camera(pos)), interactionModes: []) {
            MapPolyline(coordinates: coords)
                .stroke(.black.opacity(0.5), style: StrokeStyle(lineWidth: 9, lineCap: .round, lineJoin: .round))
            MapPolyline(coordinates: coords)
                .stroke(Color.trailOrange, style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round))
            if walked.count > 1 {
                MapPolyline(coordinates: walked)
                    .stroke(.gray, style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round))
            }
            if recorded.count > 1 {
                MapPolyline(coordinates: recorded.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon) })
                    .stroke(.blue.opacity(0.85), style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            }
            ForEach(Array(track.turns.enumerated()), id: \.offset) { _, t in
                if t.maneuver != .arrive {
                    Annotation("", coordinate: CLLocationCoordinate2D(latitude: t.lat, longitude: t.lon), anchor: .center) {
                        Circle().fill(.white).stroke(Color.trailOrange, lineWidth: 2).frame(width: 8, height: 8)
                    }
                }
            }
            if let last = coords.last {
                Annotation("", coordinate: last, anchor: .center) {
                    Circle().fill(.black).stroke(.white, lineWidth: 1.5).frame(width: 10, height: 10)
                }
            }
            if let target = offRouteTarget, let p = pos {
                MapPolyline(coordinates: [p, CLLocationCoordinate2D(latitude: target.lat, longitude: target.lon)])
                    .stroke(.red, style: StrokeStyle(lineWidth: 3, dash: [5, 4]))
            }
            if let p = pos, position != nil {
                // la caméra tourne avec le cap : la flèche pointe toujours vers le haut
                Annotation("", coordinate: p, anchor: .center) {
                    PositionArrow()
                }
            }
        }
        .mapStyle(.standard(elevation: .flat, pointsOfInterest: .excludingAll))
        // pas de boussole : elle masquerait l'heure, et la carte est déjà orientée selon le cap
        .mapControls {}
        .animation(.linear(duration: 1), value: position?.lat)
    }

    /// Caméra un peu en avant de la position (vers le cap) pour voir loin devant,
    /// comme la vue IGN qui place la position aux 2/3 bas.
    private func camera(_ pos: CLLocationCoordinate2D?) -> MapCameraPosition {
        guard let pos else { return .automatic }
        let h = heading ?? 0
        let ahead = radius * 0.32
        let dLat = ahead * cos(h * .pi / 180) / 111_320
        let dLon = ahead * sin(h * .pi / 180) / (111_320 * cos(pos.latitude * .pi / 180))
        let center = CLLocationCoordinate2D(latitude: pos.latitude + dLat, longitude: pos.longitude + dLon)
        // distance caméra ≈ hauteur de vue visible : 2 × rayon environ sur l'écran
        return .camera(MapCamera(centerCoordinate: center, distance: radius * 2.6, heading: h, pitch: 0))
    }
}

struct PositionArrow: View {
    var body: some View {
        Canvas { ctx, size in
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            var a = Path()
            a.move(to: CGPoint(x: c.x, y: c.y - 11))
            a.addLine(to: CGPoint(x: c.x + 8, y: c.y + 8))
            a.addLine(to: CGPoint(x: c.x, y: c.y + 4))
            a.addLine(to: CGPoint(x: c.x - 8, y: c.y + 8))
            a.closeSubpath()
            ctx.fill(a, with: .color(.blue))
            ctx.stroke(a, with: .color(.white), lineWidth: 2)
        }
        .frame(width: 26, height: 26)
    }
}

/// Bandeau d'instruction au-dessus de la carte (façon Plans) : prochaine action,
/// distance, consigne ; rouge hors itinéraire, orange à l'approche du virage.
struct GuidanceBanner: View {
    let g: GuideState

    var body: some View {
        HStack(spacing: 6) {
            icon
                .font(.system(size: 26, weight: .heavy))
                .frame(width: 34)
            VStack(alignment: .leading, spacing: 0) {
                Text(distance)
                    .font(.system(.title3, design: .rounded, weight: .bold))
                    .monospacedDigit()
                Text(text)
                    .font(.caption2.weight(.medium))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(color.opacity(0.9), in: RoundedRectangle(cornerRadius: 12))
        .animation(.easeInOut(duration: 0.3), value: g.offRoute)
    }

    @ViewBuilder private var icon: some View {
        if g.arrived {
            Image(systemName: "flag.checkered")
        } else if g.offRoute {
            Image(systemName: "arrow.up").rotationEffect(.degrees(g.rejoinBearing - (g.heading ?? 0)))
        } else if g.wrongWay {
            Image(systemName: "arrow.uturn.down")
        } else {
            Image(systemName: far ? Maneuver.straight.symbol : (g.next?.maneuver.symbol ?? Maneuver.straight.symbol))
        }
    }

    private var far: Bool { g.distToNext > 1000 }

    private var distance: String {
        if g.arrived { return "Arrivée" }
        if g.offRoute { return Format.short(g.distToRoute) }
        if g.wrongWay { return "Demi-tour" }
        return Format.short(g.distToNext)
    }

    private var text: String {
        if g.arrived { return "Bravo !" }
        if g.offRoute { return "Hors itinéraire · trace vers le \(Geo.cardinal(g.rejoinBearing))" }
        if g.wrongWay { return "Mauvais sens" }
        if far { return "Tout droit" }
        return g.next?.text ?? "Tout droit"
    }

    private var color: Color {
        if g.arrived { return .green }
        if g.offRoute { return .red }
        if g.wrongWay { return .orange }
        if g.distToNext < 50, g.next?.maneuver != .arrive { return .trailOrange }
        return .black
    }
}
