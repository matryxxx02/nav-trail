import SwiftUI
import TrailNavKit

/// Carte 2D : fond de carte en tuiles (IGN Plan, hors ligne si téléchargé) + trace.
/// `.overview` montre tout l'itinéraire nord en haut ; `.follow` centre sur ta position,
/// orientée selon ta direction, avec un rayon en mètres.
/// Tout est projeté en Web Mercator pour que la trace tombe pile sur les chemins de la carte.
struct TrackView: View {
    enum Mode: Equatable { case overview, follow(radius: Double) }

    let track: Track
    var recorded: [LatLon]
    var position: LatLon?
    var heading: Double?
    var mode: Mode
    var along: Double = 0
    var offRouteTarget: LatLon? = nil
    var showMap = true

    @Environment(TileProvider.self) private var tiles
    /// pixels physiques par point (2 sur toutes les montres actuelles)
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        GeometryReader { geo in
            // vue d'ensemble : on descend jusqu'à z8 pour les longs itinéraires
            let vp = Viewport(track: track, position: position, heading: heading, mode: mode, size: geo.size, zooms: OfflineMap.zooms, pixelScale: displayScale)
            // lu ici pour que l'arrivée d'une tuile redessine le Canvas
            let _ = tiles.images.count
            Canvas { ctx, size in
                if showMap { drawTiles(&ctx, vp) }
                drawOverlay(&ctx, vp)
            }
            .onChange(of: showMap ? vp.visibleTiles : [], initial: true) { _, list in
                if !list.isEmpty { tiles.request(list) }
            }
        }
        .background(Color(white: showMap ? 0.85 : 0.12))
    }

    // MARK: Fond de carte

    private func drawTiles(_ ctx: inout GraphicsContext, _ vp: Viewport) {
        ctx.drawLayer { layer in
            // repère « pixels monde » du niveau vp.z, tourné selon le cap
            layer.translateBy(x: vp.origin.x, y: vp.origin.y)
            layer.rotate(by: .radians(vp.rotation))
            layer.scaleBy(x: vp.scale, y: vp.scale)
            layer.translateBy(x: -vp.center.x, y: -vp.center.y)
            let s = TileMath.tileSize
            for t in vp.visibleTiles {
                // léger débord pour masquer les joints entre tuiles
                let rect = CGRect(x: Double(t.x) * s, y: Double(t.y) * s, width: s, height: s).insetBy(dx: -0.5, dy: -0.5)
                guard let (img, k) = tiles.image(for: t) else { continue }
                if k == 0 {
                    layer.draw(img, in: rect)
                } else {
                    // ancêtre agrandi 2^k fois, recadré sur la tuile voulue
                    let n = Double(1 << k), a = t.ancestor(k)
                    let big = CGRect(x: Double(a.x) * s * n, y: Double(a.y) * s * n, width: s * n, height: s * n)
                    var c = layer
                    c.clip(to: Path(rect))
                    c.draw(img, in: big)
                }
            }
        }
    }

    // MARK: Trace, virages, position

    private func drawOverlay(_ ctx: inout GraphicsContext, _ vp: Viewport) {
        let pts = track.pts
        guard pts.count > 1 else { return }
        let project = vp.project
        func path(_ list: some Sequence<(Double, Double)>) -> Path {
            var p = Path()
            for (i, c) in list.enumerated() {
                let pt = project(c.0, c.1)
                if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
            }
            return p
        }

        let overview = mode == .overview
        let width = overview ? 3.0 : 6.0
        let style = StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round)
        let all = path(pts.map { ($0.lat, $0.lon) })
        // liseré sombre sur la carte claire, clair sans carte
        ctx.stroke(all, with: .color(showMap ? .black.opacity(0.55) : .white.opacity(0.9)),
                   style: StrokeStyle(lineWidth: width + 3, lineCap: .round, lineJoin: .round))
        ctx.stroke(all, with: .color(.trailOrange), style: style)
        if along > 0 {
            ctx.stroke(path(pts.filter { $0.d <= along }.map { ($0.lat, $0.lon) }), with: .color(.gray), style: style)
        }
        if recorded.count > 1 {
            ctx.stroke(path(recorded.map { ($0.lat, $0.lon) }), with: .color(.blue.opacity(0.85)),
                       style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
        }
        if !overview {
            for t in track.turns where t.maneuver != .arrive {
                let p = project(t.lat, t.lon)
                let r = CGRect(x: p.x - 4, y: p.y - 4, width: 8, height: 8)
                ctx.fill(Path(ellipseIn: r), with: .color(.white))
                ctx.stroke(Path(ellipseIn: r), with: .color(.trailOrange), lineWidth: 2)
            }
        }
        // départ / arrivée
        let s = project(pts[0].lat, pts[0].lon), e = project(pts.last!.lat, pts.last!.lon)
        let er = CGRect(x: e.x - 5, y: e.y - 5, width: 10, height: 10)
        ctx.fill(Path(ellipseIn: er), with: .color(.black))
        ctx.stroke(Path(ellipseIn: er), with: .color(.white), lineWidth: 1.5)
        let sr = CGRect(x: s.x - 5, y: s.y - 5, width: 10, height: 10)
        ctx.fill(Path(ellipseIn: sr), with: .color(.green))
        ctx.stroke(Path(ellipseIn: sr), with: .color(.white), lineWidth: 1.5)
        // ligne de retour vers la trace
        if let target = offRouteTarget, let pos = position {
            var l = Path()
            l.move(to: project(pos.lat, pos.lon))
            l.addLine(to: project(target.lat, target.lon))
            ctx.stroke(l, with: .color(.red), style: StrokeStyle(lineWidth: 3, dash: [5, 4]))
        }
        // position : flèche (suivi) ou point
        if let pos = position {
            let c = project(pos.lat, pos.lon)
            if !overview {
                var arrow = Path()
                arrow.move(to: CGPoint(x: c.x, y: c.y - 11))
                arrow.addLine(to: CGPoint(x: c.x + 8, y: c.y + 8))
                arrow.addLine(to: CGPoint(x: c.x, y: c.y + 4))
                arrow.addLine(to: CGPoint(x: c.x - 8, y: c.y + 8))
                arrow.closeSubpath()
                ctx.fill(arrow, with: .color(.blue))
                ctx.stroke(arrow, with: .color(.white), lineWidth: 2)
            } else {
                let r = CGRect(x: c.x - 5, y: c.y - 5, width: 10, height: 10)
                ctx.fill(Path(ellipseIn: r), with: .color(.blue))
                ctx.stroke(Path(ellipseIn: r), with: .color(.white), lineWidth: 1.5)
            }
        }
    }
}

/// Cadrage de la carte : niveau de tuiles, échelle, rotation et tuiles visibles.
struct Viewport {
    /// niveau de tuiles utilisé
    let z: Int
    /// centre en pixels monde du niveau z
    let center: CGPoint
    /// points écran par pixel monde
    let scale: Double
    /// rotation (radians) : cap vers le haut en mode suivi
    let rotation: Double
    /// position écran du centre
    let origin: CGPoint
    let visibleTiles: [TileID]

    init(track: Track, position: LatLon?, heading: Double?, mode: TrackView.Mode, size: CGSize, zooms: ClosedRange<Int>, pixelScale: Double = 2) {
        let pts = track.pts
        let w = max(size.width, 1), h = max(size.height, 1)
        let ref = 17
        let c: (x: Double, y: Double)
        let metersPerPoint: Double
        let lat: Double
        switch mode {
        case .overview:
            var minX = Double.infinity, minY = Double.infinity, maxX = -Double.infinity, maxY = -Double.infinity
            for p in pts {
                let q = TileMath.world(p.lat, p.lon, z: ref)
                minX = min(minX, q.x); maxX = max(maxX, q.x); minY = min(minY, q.y); maxY = max(maxY, q.y)
            }
            if pts.isEmpty { minX = 0; maxX = 1; minY = 0; maxY = 1 }
            c = ((minX + maxX) / 2, (minY + maxY) / 2)
            lat = pts.isEmpty ? 0 : (pts.map(\.lat).min()! + pts.map(\.lat).max()!) / 2
            // échelle « pixels monde ref » → points, avec une marge de 10 pt
            let fit = min((w - 20) / max(maxX - minX, 1), (h - 20) / max(maxY - minY, 1))
            metersPerPoint = TileMath.metersPerPixel(lat: lat, z: ref) / fit
            rotation = 0
            origin = CGPoint(x: w / 2, y: h / 2)
        case .follow(let radius):
            let p = position ?? pts.first.map { LatLon(lat: $0.lat, lon: $0.lon) } ?? LatLon(lat: 0, lon: 0)
            c = TileMath.world(p.lat, p.lon, z: ref)
            lat = p.lat
            metersPerPoint = radius / (min(w, h) / 2)
            rotation = -(heading ?? 0) * .pi / 180
            // position aux 2/3 bas pour voir loin devant
            origin = CGPoint(x: w / 2, y: h * 0.66)
        }
        // tuiles visibles : rectangle exact sans rotation, sinon le cercle qui contient
        // tout l'écran quelle que soit l'orientation. Au-delà de `maxTiles`, on prend le
        // niveau du dessous (tuiles agrandies) pour rester dans le cache mémoire.
        let o = origin, rot = rotation
        func layout(_ z: Int) -> (center: CGPoint, scale: Double, tiles: [TileID]) {
            let k = pow(2, Double(z - ref))
            let center = CGPoint(x: c.x * k, y: c.y * k)
            let scale = TileMath.metersPerPixel(lat: lat, z: z) / metersPerPoint
            let rx, ry: Double
            if rot == 0 {
                rx = max(o.x, w - o.x) / scale; ry = max(o.y, h - o.y) / scale
            } else {
                rx = hypot(max(o.x, w - o.x), max(o.y, h - o.y)) / scale; ry = rx
            }
            let s = TileMath.tileSize, n = (1 << z) - 1
            let x0 = max(0, Int(((center.x - rx) / s).rounded(.down))), x1 = min(n, Int(((center.x + rx) / s).rounded(.down)))
            let y0 = max(0, Int(((center.y - ry) / s).rounded(.down))), y1 = min(n, Int(((center.y + ry) / s).rounded(.down)))
            var list: [TileID] = []
            if x0 <= x1, y0 <= y1 {
                for y in y0...y1 { for x in x0...x1 { list.append(TileID(z: z, x: x, y: y)) } }
            }
            return (center, scale, list)
        }
        // niveau où 1 pixel de tuile ≈ 1 pixel d'écran (et non 1 point : la carte serait
        // agrandie 2× sur l'écran Retina, donc floue)
        var zz = TileMath.zoom(forMetersPerPoint: metersPerPoint / max(pixelScale, 1), lat: lat, range: zooms)
        var l = layout(zz)
        while l.tiles.count > Self.maxTiles, zz > zooms.lowerBound {
            zz -= 1
            l = layout(zz)
        }
        z = zz
        center = l.center
        scale = l.scale
        visibleTiles = l.tiles
    }

    static let maxTiles = 20

    /// Projection lat/lon → écran, identique au repère des tuiles.
    var project: (Double, Double) -> CGPoint {
        let z = z, center = center, scale = scale, origin = origin
        let cr = cos(rotation), sr = sin(rotation)
        return { lat, lon in
            let q = TileMath.world(lat, lon, z: z)
            let x = (q.x - center.x) * scale, y = (q.y - center.y) * scale
            return CGPoint(x: origin.x + x * cr - y * sr, y: origin.y + x * sr + y * cr)
        }
    }
}
