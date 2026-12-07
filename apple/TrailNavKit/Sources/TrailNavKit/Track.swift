import Foundation

public enum Maneuver: String, Codable, Sendable {
    case slightLeft, left, sharpLeft, slightRight, right, sharpRight, uturn, arrive, straight

    public var isRight: Bool { [.slightRight, .right, .sharpRight].contains(self) }
    public var isLeft: Bool { [.slightLeft, .left, .sharpLeft].contains(self) }

    /// Nom de symbole SF Symbols pour l'affichage.
    public var symbol: String {
        switch self {
        case .slightLeft: "arrow.up.left"
        case .slightRight: "arrow.up.right"
        case .left: "arrow.turn.up.left"
        case .right: "arrow.turn.up.right"
        case .sharpLeft: "arrow.down.left"
        case .sharpRight: "arrow.down.right"
        case .uturn: "arrow.uturn.down"
        case .arrive: "flag.checkered"
        case .straight: "arrow.up"
        }
    }
}

public struct Turn: Hashable, Sendable {
    public var index: Int
    public var d: Double
    public var lat: Double
    public var lon: Double
    public var maneuver: Maneuver
    public var text: String
}

public struct TrackPoint: Located, Hashable, Sendable {
    public var lat: Double
    public var lon: Double
    public var ele: Double?
    /// distance cumulée depuis le départ (m)
    public var d: Double
}

/// Trace enrichie : distances cumulées, altitude lissée, D+ et changements de direction.
public struct Track: Sendable {
    public let pts: [TrackPoint]
    public let total: Double
    public let gain: Double
    public let loss: Double
    public let gainAt: [Double]
    public let hasEle: Bool
    public let minEle: Double
    public let maxEle: Double
    public let turns: [Turn]

    public init(_ raw: [RawPoint]) {
        let eles = Track.smooth(raw.map(\.ele))
        var pts: [TrackPoint] = []
        pts.reserveCapacity(raw.count)
        var d = 0.0
        for (i, p) in raw.enumerated() {
            var pt = TrackPoint(lat: p.lat, lon: p.lon, ele: eles[i], d: 0)
            if i > 0 { d += Geo.distance(pts[i - 1], pt) }
            pt.d = d
            pts.append(pt)
        }
        let e = ElevationStats(eles)
        let ev = eles.compactMap { $0 }
        self.pts = pts
        total = d
        gain = e.gain
        loss = e.loss
        gainAt = e.gainAt
        hasEle = e.hasEle
        minEle = ev.min() ?? 0
        maxEle = ev.max() ?? 0
        turns = Track.detectTurns(pts, total: d)
    }

    public init(route: Route) { self.init(route.rawPoints) }

    private static func smooth(_ eles: [Double?], k: Int = 3) -> [Double?] {
        guard !eles.isEmpty, eles.allSatisfy({ $0 != nil }) else { return eles }
        let v = eles.map { $0! }
        return v.indices.map { i in
            let lo = max(0, i - k), hi = min(v.count - 1, i + k)
            return v[lo...hi].reduce(0, +) / Double(hi - lo + 1)
        }
    }

    /// Angle entre le cap 30 m avant et 30 m après chaque point ; maxima locaux > 35°.
    private static func detectTurns(_ pts: [TrackPoint], total: Double) -> [Turn] {
        let w = 30.0, threshold = 35.0, suppress = 40.0
        var delta = [Double](repeating: 0, count: pts.count)
        if pts.count > 2 {
            var a = 0, b = 0
            for i in 1..<(pts.count - 1) {
                while a < i - 1 && pts[i].d - pts[a + 1].d >= w { a += 1 }
                if b <= i { b = i + 1 }
                while b < pts.count - 1 && pts[b].d - pts[i].d < w { b += 1 }
                if pts[i].d - pts[a].d < w * 0.5 || pts[b].d - pts[i].d < w * 0.5 { continue }
                delta[i] = Geo.angleDiff(Geo.bearing(pts[a], pts[i]), Geo.bearing(pts[i], pts[b]))
            }
        }
        var turns: [Turn] = []
        if pts.count > 2 {
            for i in 1..<(pts.count - 1) {
                let v = abs(delta[i])
                if v < threshold || pts[i].d < 15 || total - pts[i].d < 15 { continue }
                var isMax = true
                var j = i - 1
                while j >= 0 && pts[i].d - pts[j].d <= suppress {
                    if abs(delta[j]) > v { isMax = false; break }
                    j -= 1
                }
                j = i + 1
                while isMax && j < pts.count && pts[j].d - pts[i].d <= suppress {
                    if abs(delta[j]) >= v { isMax = false }
                    j += 1
                }
                if isMax {
                    let (m, t) = describe(delta[i])
                    turns.append(Turn(index: i, d: pts[i].d, lat: pts[i].lat, lon: pts[i].lon, maneuver: m, text: t))
                }
            }
        }
        if let last = pts.last {
            turns.append(Turn(index: pts.count - 1, d: total, lat: last.lat, lon: last.lon, maneuver: .arrive, text: "Arrivée"))
        }
        return turns
    }

    private static func describe(_ delta: Double) -> (Maneuver, String) {
        let right = delta > 0, side = right ? "droite" : "gauche", v = abs(delta)
        if v >= 150 { return (.uturn, "Faire demi-tour") }
        if v >= 110 { return (right ? .sharpRight : .sharpLeft, "Virage serré à \(side)") }
        if v >= 60 { return (right ? .right : .left, "Tourner à \(side)") }
        return (right ? .slightRight : .slightLeft, "Légèrement à \(side)")
    }

    /// Point interpolé à la distance `d` le long de la trace.
    public func point(at d: Double) -> (index: Int, lat: Double, lon: Double, ele: Double?) {
        guard pts.count > 1 else {
            let p = pts.first ?? TrackPoint(lat: 0, lon: 0, ele: nil, d: 0)
            return (0, p.lat, p.lon, p.ele)
        }
        let d = max(0, min(total, d))
        var lo = 0, hi = pts.count - 1
        while hi - lo > 1 {
            let m = (lo + hi) / 2
            if pts[m].d <= d { lo = m } else { hi = m }
        }
        let a = pts[lo], b = pts[hi]
        let l = b.d - a.d, u = l > 0 ? (d - a.d) / l : 0
        let ele: Double? = if let ea = a.ele, let eb = b.ele { ea + u * (eb - ea) } else { nil }
        return (lo, a.lat + u * (b.lat - a.lat), a.lon + u * (b.lon - a.lon), ele)
    }
}

/// D+ / D- avec hystérésis de 3 m pour filtrer le bruit altimétrique.
public struct ElevationStats: Sendable {
    public var gain = 0.0
    public var loss = 0.0
    public var gainAt: [Double]
    public var hasEle = false

    public init(_ eles: [Double?]) {
        gainAt = [Double](repeating: 0, count: eles.count)
        let vals = eles.compactMap { $0 }
        guard vals.count >= 2 else { return }
        hasEle = true
        var ref = vals[0]
        for (i, e) in eles.enumerated() {
            if let e {
                let diff = e - ref
                if abs(diff) >= 3 {
                    if diff > 0 { gain += diff } else { loss -= diff }
                    ref = e
                }
            }
            gainAt[i] = gain
        }
    }
}
