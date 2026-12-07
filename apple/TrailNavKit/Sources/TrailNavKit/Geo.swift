import Foundation

public let earthRadius = 6_371_000.0

@inline(__always) func rad(_ d: Double) -> Double { d * .pi / 180 }
@inline(__always) func deg(_ r: Double) -> Double { r * 180 / .pi }

public struct LatLon: Hashable, Codable, Sendable {
    public var lat: Double
    public var lon: Double
    public init(lat: Double, lon: Double) {
        self.lat = lat
        self.lon = lon
    }
}

public protocol Located {
    var lat: Double { get }
    var lon: Double { get }
}

extension LatLon: Located {}

public enum Geo {
    /// Distance haversine en mètres.
    public static func distance(_ a: some Located, _ b: some Located) -> Double {
        let dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon)
        let h = pow(sin(dLat / 2), 2) + cos(rad(a.lat)) * cos(rad(b.lat)) * pow(sin(dLon / 2), 2)
        return 2 * earthRadius * asin(min(1, sqrt(h)))
    }

    /// Cap de a vers b, en degrés [0, 360[.
    public static func bearing(_ a: some Located, _ b: some Located) -> Double {
        let y = sin(rad(b.lon - a.lon)) * cos(rad(b.lat))
        let x = cos(rad(a.lat)) * sin(rad(b.lat)) - sin(rad(a.lat)) * cos(rad(b.lat)) * cos(rad(b.lon - a.lon))
        return (deg(atan2(y, x)) + 360).truncatingRemainder(dividingBy: 360)
    }

    /// Différence signée b - a dans [-180, 180[ (positif = vers la droite).
    public static func angleDiff(_ a: Double, _ b: Double) -> Double {
        let d = (b - a + 540).truncatingRemainder(dividingBy: 360)
        return (d < 0 ? d + 360 : d) - 180
    }

    private static let cardinals = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"]
    public static func cardinal(_ bearing: Double) -> String {
        let b = (bearing.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        return cardinals[Int((b / 45).rounded()) % 8]
    }
}
