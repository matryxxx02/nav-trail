import Foundation

/// Génère des positions le long d'une trace pour tester sans bouger
/// (simulateur Apple Watch, démo).
public struct TrackSimulator: Sendable {
    public let track: Track
    /// vitesse simulée en m/s
    public var speed: Double
    public private(set) var along: Double
    /// bruit GPS (degrés) ; 0 pour des tests déterministes
    public var jitter: Double

    public init(track: Track, speed: Double = 3, start: Double = 0, jitter: Double = 0.00003) {
        self.track = track
        self.speed = speed
        along = start
        self.jitter = jitter
    }

    public var finished: Bool { along >= track.total }

    public mutating func next(dt: Double = 1, paused: Bool = false, at time: Date = Date()) -> Fix {
        if !paused { along = min(track.total, along + speed * dt) }
        let p = track.point(at: along)
        let j = jitter
        let n = { j > 0 ? Double.random(in: -j / 2...j / 2) : 0 }
        return Fix(lat: p.lat + n(), lon: p.lon + n(), alt: p.ele, accuracy: 5, course: nil, speed: paused ? 0 : speed, time: time)
    }
}
