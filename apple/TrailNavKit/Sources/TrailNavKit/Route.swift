import Foundation

/// Itinéraire, au même format JSON que l'app web (`src/lib/types.ts`) :
/// un itinéraire passe tel quel de la webview à l'iPhone puis à la montre.
public struct Route: Codable, Identifiable, Hashable, Sendable {
    public struct Waypoint: Codable, Hashable, Sendable {
        public var lat: Double
        public var lon: Double
        public var name: String
    }

    public var id: String
    public var name: String
    /// millisecondes depuis 1970 (comme `Date.now()` côté web)
    public var createdAt: Double
    /// `[lat, lon, ele | null]`
    public var points: [[Double?]]
    public var waypoints: [Waypoint]
    public var distance: Double
    public var gain: Double
    public var loss: Double

    public init(id: String = UUID().uuidString, name: String, createdAt: Double = Date().timeIntervalSince1970 * 1000,
                points: [[Double?]], waypoints: [Waypoint] = [], distance: Double, gain: Double, loss: Double) {
        self.id = id
        self.name = name
        self.createdAt = createdAt
        self.points = points
        self.waypoints = waypoints
        self.distance = distance
        self.gain = gain
        self.loss = loss
    }

    enum CodingKeys: String, CodingKey { case id, name, createdAt, points, waypoints, distance, gain, loss }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        createdAt = try c.decodeIfPresent(Double.self, forKey: .createdAt) ?? Date().timeIntervalSince1970 * 1000
        points = try c.decode([[Double?]].self, forKey: .points)
        waypoints = try c.decodeIfPresent([Waypoint].self, forKey: .waypoints) ?? []
        distance = try c.decodeIfPresent(Double.self, forKey: .distance) ?? 0
        gain = try c.decodeIfPresent(Double.self, forKey: .gain) ?? 0
        loss = try c.decodeIfPresent(Double.self, forKey: .loss) ?? 0
    }

    /// Points valides sous forme typée.
    public var rawPoints: [RawPoint] {
        points.compactMap { p in
            guard p.count >= 2, let lat = p[0], let lon = p[1] else { return nil }
            return RawPoint(lat: lat, lon: lon, ele: p.count > 2 ? p[2] : nil)
        }
    }

    /// Construit un itinéraire depuis un GPX (statistiques calculées).
    public static func fromGPX(_ data: Data) throws -> Route {
        let g = try GPXParser.parse(data)
        var pts: [RawPoint] = []
        for p in g.points where pts.last.map({ $0.lat != p.lat || $0.lon != p.lon }) ?? true { pts.append(p) }
        let t = Track(pts)
        return Route(
            name: g.name,
            points: pts.map { [$0.lat, $0.lon, $0.ele] },
            waypoints: g.waypoints,
            distance: t.total,
            gain: t.gain,
            loss: t.loss
        )
    }
}

public struct RawPoint: Located, Hashable, Sendable {
    public var lat: Double
    public var lon: Double
    public var ele: Double?
    public init(lat: Double, lon: Double, ele: Double? = nil) {
        self.lat = lat
        self.lon = lon
        self.ele = ele
    }
}
