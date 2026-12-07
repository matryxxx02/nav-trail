import Foundation

/// Événement de guidage à signaler (vibration et/ou voix).
public enum Cue: Equatable, Sendable {
    case start(remaining: Double)
    case early(Turn, distance: Double)
    case now(Turn, then: Turn?)
    case offRoute
    case backOnRoute
    case wrongWay
    case arrived
    case split(km: Int, seconds: Double, ride: Bool)

    /// Phrase à prononcer.
    public var speech: String {
        switch self {
        case .start(let r):
            "Navigation démarrée. \(Format.km(r, digits: 1)) kilomètres jusqu'à l'arrivée."
        case .early(let t, let d):
            "Dans \(Int(d >= 100 ? (d / 50).rounded() * 50 : (d / 10).rounded() * 10)) mètres, \(t.text.lowercased())."
        case .now(let t, let then):
            then.map { $0.maneuver == .arrive ? "\(t.text)." : "\(t.text), puis \($0.text.lowercased())." } ?? "\(t.text)."
        case .offRoute: "Vous êtes hors itinéraire."
        case .backOnRoute: "De retour sur l'itinéraire."
        case .wrongWay: "Attention, vous allez dans le mauvais sens. Faites demi-tour."
        case .arrived: "Vous êtes arrivé. Bravo !"
        case .split(let km, let s, let ride):
            ride
                ? "Kilomètre \(km), \(Format.speed(1000 / s)) kilomètres heure."
                : "Kilomètre \(km), allure \(Format.pace(1000 / s).replacingOccurrences(of: ":", with: " minutes "))."
        }
    }
}

/// Décide quand annoncer quoi (portage de `Announcer` côté web).
public struct Announcer: Sendable {
    private var said = Set<String>()
    private var off = false, wrong = false, arrived = false

    public init() {}

    public mutating func reset() { self = Announcer() }

    public mutating func update(_ g: GuideState, speed: Double) -> Cue? {
        if g.arrived && !arrived {
            arrived = true
            return .arrived
        }
        if g.offRoute != off {
            off = g.offRoute
            return off ? .offRoute : .backOnRoute
        }
        if g.offRoute { return nil }
        if g.wrongWay != wrong {
            wrong = g.wrongWay
            return wrong ? .wrongWay : nil
        }
        guard let n = g.next, n.maneuver != .arrive else { return nil }
        // annonce anticipée ~45 s avant (entre 120 et 400 m), puis au moment du virage
        let early = min(400, max(120, speed * 45))
        let now = max(25, speed * 8)
        if g.distToNext <= now && !said.contains("\(n.index):now") {
            said.insert("\(n.index):now")
            said.insert("\(n.index):early")
            return .now(n, then: g.then)
        }
        if g.distToNext <= early && g.distToNext > now * 2 && !said.contains("\(n.index):early") {
            said.insert("\(n.index):early")
            return .early(n, distance: g.distToNext)
        }
        return nil
    }
}
