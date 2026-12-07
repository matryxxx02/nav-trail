import Foundation

/// Mesure de position (GPS réel ou simulé).
public struct Fix: Located, Sendable {
    public var lat: Double
    public var lon: Double
    public var alt: Double?
    public var accuracy: Double
    /// cap GPS en degrés si fourni
    public var course: Double?
    /// vitesse GPS en m/s si fournie
    public var speed: Double?
    public var time: Date

    public init(lat: Double, lon: Double, alt: Double? = nil, accuracy: Double = 5, course: Double? = nil, speed: Double? = nil, time: Date = Date()) {
        self.lat = lat
        self.lon = lon
        self.alt = alt
        self.accuracy = accuracy
        self.course = course
        self.speed = speed
        self.time = time
    }
}

public struct GuideState: Sendable {
    public var along: Double
    public var distToRoute: Double
    public var offRoute: Bool
    /// point le plus proche sur la trace
    public var nearest: LatLon
    /// cap de la trace à la position courante
    public var routeBearing: Double
    /// cap à suivre pour rejoindre la trace
    public var rejoinBearing: Double
    /// cap de déplacement estimé (GPS ou mouvement)
    public var heading: Double?
    public var next: Turn?
    public var distToNext: Double
    /// manœuvre enchaînée (< 80 m après la suivante)
    public var then: Turn?
    public var remaining: Double
    public var remainingGain: Double
    public var progress: Double
    public var wrongWay: Bool
    public var arrived: Bool
}

/// Guidage le long d'une trace. Conserve la dernière position projetée pour gérer
/// les boucles et les allers-retours (on privilégie la continuité de la progression).
/// Portage de `src/lib/nav.ts`.
public final class Guide {
    public let track: Track
    public var offRouteThreshold: Double

    private var lastIdx = 0
    private var lastAlong = 0.0
    private var wrongWayCount = 0
    private var lastMovePos: LatLon?
    private var moveBearing: Double?
    private var arrivedOnce = false

    public init(track: Track, offRouteThreshold: Double = 40) {
        self.track = track
        self.offRouteThreshold = offRouteThreshold
    }

    public func reset(along: Double = 0) {
        lastAlong = along
        lastIdx = track.point(at: along).index
        wrongWayCount = 0
        arrivedOnce = false
    }

    private struct Projection { var dist: Double; var index: Int; var along: Double; var lat: Double; var lon: Double }

    private func project(_ pos: LatLon, from: Int, to: Int) -> Projection {
        let pts = track.pts
        let cosLat = cos(rad(pos.lat))
        var best = Projection(dist: .infinity, index: 0, along: 0, lat: pos.lat, lon: pos.lon)
        var bestScore = Double.infinity
        let start = max(0, from), end = min(to, pts.count - 1)
        guard start < end else { return best }
        for i in start..<end {
            let a = pts[i], b = pts[i + 1]
            let x1 = rad(a.lon - pos.lon) * earthRadius * cosLat, y1 = rad(a.lat - pos.lat) * earthRadius
            let x2 = rad(b.lon - pos.lon) * earthRadius * cosLat, y2 = rad(b.lat - pos.lat) * earthRadius
            let dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy
            let u = l2 > 0 ? max(0, min(1, -(x1 * dx + y1 * dy) / l2)) : 0
            let d = hypot(x1 + u * dx, y1 + u * dy)
            let along = a.d + u * (b.d - a.d)
            // légère pénalité pour les portions éloignées de la progression (allers-retours)
            let score = d + max(0, abs(along - lastAlong) - 300) * 0.02
            if score < bestScore {
                bestScore = score
                best = Projection(dist: d, index: i, along: along, lat: a.lat + u * (b.lat - a.lat), lon: a.lon + u * (b.lon - a.lon))
            }
        }
        return best
    }

    public func update(_ fix: Fix) -> GuideState {
        let t = track
        let pos = LatLon(lat: fix.lat, lon: fix.lon)
        var pr = project(pos, from: lastIdx - 40, to: lastIdx + 400)
        if pr.dist > offRouteThreshold {
            let g = project(pos, from: 0, to: t.pts.count)
            if g.dist < pr.dist - 5 { pr = g }
        }
        let offRoute = pr.dist > offRouteThreshold
        if !offRoute {
            lastIdx = pr.index
            lastAlong = pr.along
        }
        let along = offRoute ? lastAlong : pr.along

        // Cap : GPS si fiable, sinon calculé sur 12 m de déplacement
        if let last = lastMovePos {
            if Geo.distance(last, pos) >= 12 {
                moveBearing = Geo.bearing(last, pos)
                lastMovePos = pos
            }
        } else { lastMovePos = pos }
        let heading: Double? = if let c = fix.course, c >= 0, (fix.speed ?? 0) > 1 { c } else { moveBearing }

        let ahead = t.point(at: min(t.total, pr.along + 15))
        let behind = t.point(at: max(0, pr.along - 5))
        let routeBearing = Geo.bearing(LatLon(lat: behind.lat, lon: behind.lon), LatLon(lat: ahead.lat, lon: ahead.lon))

        if !offRoute, let h = heading, (fix.speed ?? 1) > 0.6, abs(Geo.angleDiff(h, routeBearing)) > 140 {
            wrongWayCount += 1
        } else { wrongWayCount = 0 }

        let idx = t.turns.firstIndex { $0.d > along + 8 }
        let next = idx.map { t.turns[$0] }
        var then: Turn?
        if let idx, idx + 1 < t.turns.count, t.turns[idx + 1].d - t.turns[idx].d < 80 { then = t.turns[idx + 1] }
        let remaining = max(0, t.total - along)
        let gi = t.point(at: along).index
        let gainHere = gi < t.gainAt.count ? t.gainAt[gi] : 0
        if !offRoute && remaining < 30 { arrivedOnce = true }

        return GuideState(
            along: along,
            distToRoute: pr.dist,
            offRoute: offRoute,
            nearest: LatLon(lat: pr.lat, lon: pr.lon),
            routeBearing: routeBearing,
            rejoinBearing: Geo.bearing(pos, LatLon(lat: pr.lat, lon: pr.lon)),
            heading: heading ?? (offRoute ? nil : routeBearing),
            next: next,
            distToNext: next.map { $0.d - along } ?? 0,
            then: then,
            remaining: remaining,
            remainingGain: max(0, t.gain - gainHere),
            progress: t.total > 0 ? along / t.total : 0,
            wrongWay: wrongWayCount >= 3,
            arrived: arrivedOnce
        )
    }
}
