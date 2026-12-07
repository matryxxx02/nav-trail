import Foundation

public enum ActivityType: String, Codable, CaseIterable, Sendable {
    case run, hike, ride

    public var label: String {
        switch self {
        case .run: "Trail"
        case .hike: "Rando"
        case .ride: "Vélo"
        }
    }
}

/// Activité terminée, au format JSON de l'app web (`Activity` dans `src/lib/types.ts`).
public struct Activity: Codable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var type: ActivityType
    public var startedAt: Double
    public var endedAt: Double
    public var movingTime: Double
    public var elapsedTime: Double
    public var distance: Double
    public var gain: Double
    public var loss: Double
    public var maxSpeed: Double
    /// segments séparés par les pauses : `[lat, lon, ele | null, t ms]`
    public var segments: [[[Double?]]]
    public var routeId: String?
    public var routeName: String?
    public var routeCompletion: Double?
}

/// Enregistrement : filtre le bruit GPS, cumule distance / temps en mouvement,
/// gère pause manuelle et auto-pause, découpe les splits au km.
/// Portage de `src/lib/recorder.ts`.
public struct Recorder: Sendable {
    public struct Point: Sendable {
        public var lat: Double, lon: Double, ele: Double?, time: Date
    }

    static let maxAccuracy = 35.0
    static let autoPauseSpeed = 0.5
    static let autoPauseDelay = 10.0
    static let resumeSpeed = 0.9

    public private(set) var startedAt: Date?
    public private(set) var segments: [[Point]] = [[]]
    public private(set) var distance = 0.0
    public private(set) var movingTime = 0.0
    public private(set) var maxSpeed = 0.0
    public private(set) var splits: [Double] = []
    public private(set) var paused = false
    public private(set) var autoPaused = false
    public var autoPauseEnabled = true

    private var last: Fix?
    private var lastTick: Date?
    private var slowSince: Date?
    private var splitStart = 0.0
    private var recent: [(t: Date, d: Double)] = []

    public init() {}

    public var isMoving: Bool { startedAt != nil && !paused && !autoPaused }

    public mutating func start(at t: Date = Date()) {
        startedAt = t
        lastTick = t
    }

    /// À appeler chaque seconde pour faire avancer le chrono.
    public mutating func tick(at t: Date = Date()) {
        if isMoving, let lt = lastTick { movingTime += t.timeIntervalSince(lt) }
        lastTick = t
        if autoPauseEnabled, !paused, !autoPaused, let s = slowSince, t.timeIntervalSince(s) > Recorder.autoPauseDelay {
            autoPaused = true
        }
    }

    public mutating func setPaused(_ p: Bool, at t: Date = Date()) {
        tick(at: t)
        paused = p
        autoPaused = false
        slowSince = nil
        if p { newSegment() }
    }

    private mutating func newSegment() {
        if !(segments.last?.isEmpty ?? true) { segments.append([]) }
        last = nil
    }

    /// Vitesse lissée sur ~10 s (m/s).
    public var speed: Double {
        guard recent.count >= 2, isMoving, let f = recent.first, let l = recent.last else { return 0 }
        let dt = l.t.timeIntervalSince(f.t)
        return dt > 0 ? (l.d - f.d) / dt : 0
    }

    public var avgSpeed: Double { movingTime > 0 ? distance / movingTime : 0 }

    public var elevation: ElevationStats { ElevationStats(segments.flatMap { $0.map(\.ele) }) }

    /// Ajoute une mesure. Retourne le numéro du km si un split vient d'être franchi.
    @discardableResult
    public mutating func add(_ fix: Fix, ele: Double?) -> Int? {
        guard startedAt != nil, !paused, fix.accuracy <= Recorder.maxAccuracy else { return nil }
        var completed: Int?
        if let prev = last {
            let d = Geo.distance(prev, fix)
            let dt = fix.time.timeIntervalSince(prev.time)
            let inst = fix.speed.flatMap { $0 >= 0 ? $0 : nil } ?? (dt > 0 ? d / dt : 0)
            if inst < Recorder.autoPauseSpeed {
                if slowSince == nil { slowSince = fix.time }
            } else if inst > Recorder.resumeSpeed {
                slowSince = nil
                if autoPaused {
                    autoPaused = false
                    newSegment()
                    lastTick = fix.time
                }
            }
            if autoPaused { return nil }
            if last != nil {
                // filtre anti-bruit : il faut avoir réellement bougé
                if d < max(3, min(fix.accuracy, prev.accuracy) * 0.5) { return nil }
                if dt > 0 && d / dt > 40 { return nil }
                distance += d
                if inst > maxSpeed && inst < 30 { maxSpeed = inst }
                let km = Int(distance / 1000)
                if km > splits.count {
                    splits.append(movingTime - splitStart)
                    splitStart = movingTime
                    completed = km
                }
            }
        }
        last = fix
        segments[segments.count - 1].append(Point(lat: fix.lat, lon: fix.lon, ele: ele, time: fix.time))
        recent.append((fix.time, distance))
        while recent.count > 2, let f = recent.first, fix.time.timeIntervalSince(f.t) > 10 { recent.removeFirst() }
        return completed
    }

    /// Construit l'activité finale (nil si trop courte).
    public func activity(name: String, type: ActivityType, route: Route?, completion: Double?, endedAt: Date = Date()) -> Activity? {
        guard let start = startedAt else { return nil }
        let segs = segments.filter { $0.count > 1 }
        guard !segs.isEmpty else { return nil }
        let e = elevation
        let ms = { (d: Date) in (d.timeIntervalSince1970 * 1000).rounded() }
        return Activity(
            id: UUID().uuidString,
            name: name,
            type: type,
            startedAt: ms(start),
            endedAt: ms(segs.last!.last!.time),
            movingTime: movingTime.rounded(),
            elapsedTime: endedAt.timeIntervalSince(start).rounded(),
            distance: distance,
            gain: e.gain,
            loss: e.loss,
            maxSpeed: maxSpeed,
            segments: segs.map { $0.map { [$0.lat, $0.lon, $0.ele, ms($0.time)] } },
            routeId: route?.id,
            routeName: route?.name,
            routeCompletion: completion
        )
    }
}
