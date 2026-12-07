import Foundation
import Testing
@testable import TrailNavKit

private func demoRoute() throws -> Route {
    let url = try #require(Bundle.module.url(forResource: "demo", withExtension: "gpx", subdirectory: "Fixtures"))
    return try Route.fromGPX(Data(contentsOf: url))
}

@Test func parsesDemoGPX() throws {
    let r = try demoRoute()
    #expect(r.name == "Démo Chamonix")
    #expect(r.points.count > 50)
    #expect((2700...2900).contains(r.distance))
    #expect(r.gain > 400)
}

@Test func routeJSONRoundTripMatchesWebFormat() throws {
    let json = #"{"id":"a","name":"Test","createdAt":1,"points":[[45.9,6.8,null],[45.91,6.81,1000]],"waypoints":[],"distance":1300,"gain":0,"loss":0,"offline":{"basemap":"ign-plan"}}"#
    let r = try JSONDecoder().decode(Route.self, from: Data(json.utf8))
    #expect(r.rawPoints.count == 2)
    #expect(r.rawPoints[0].ele == nil)
    #expect(r.rawPoints[1].ele == 1000)
}

@Test func detectsTurnsAndArrival() throws {
    let t = Track(route: try demoRoute())
    #expect(t.turns.last?.maneuver == .arrive)
    #expect(t.turns.count >= 4)
}

@Test func guidesAlongTheWholeRoute() throws {
    let track = Track(route: try demoRoute())
    let guide = Guide(track: track)
    var sim = TrackSimulator(track: track, speed: 10, jitter: 0)
    var announcer = Announcer()
    var cues: [Cue] = []
    var last: GuideState?
    var t = Date()
    while !sim.finished {
        t += 1
        let g = guide.update(sim.next(at: t))
        #expect(!g.offRoute)
        #expect(!g.wrongWay)
        if let c = announcer.update(g, speed: 10) { cues.append(c) }
        last = g
    }
    #expect(last?.arrived == true)
    #expect(cues.last == .arrived)
    #expect(cues.contains { if case .now = $0 { true } else { false } })
}

@Test func detectsOffRouteAndRejoinDirection() throws {
    let track = Track(route: try demoRoute())
    let guide = Guide(track: track)
    let start = track.pts[0]
    _ = guide.update(Fix(lat: start.lat, lon: start.lon))
    // ~110 m à l'ouest du départ
    let g = guide.update(Fix(lat: start.lat, lon: start.lon - 0.0014))
    #expect(g.offRoute)
    #expect(g.distToRoute > 80)
    #expect(Geo.cardinal(g.rejoinBearing).contains("E"))
}

@Test func detectsWrongWay() throws {
    let track = Track(route: try demoRoute())
    let guide = Guide(track: track)
    var g: GuideState?
    // on remonte la trace à l'envers à partir de 1,5 km
    var d = 1500.0, t = Date()
    while d > 1300 {
        let p = track.point(at: d)
        t += 1
        g = guide.update(Fix(lat: p.lat, lon: p.lon, speed: 3, time: t))
        d -= 15
    }
    #expect(g?.wrongWay == true)
}

@Test func recorderCountsDistanceAndSplits() throws {
    let track = Track(route: try demoRoute())
    var sim = TrackSimulator(track: track, speed: 4, jitter: 0)
    var rec = Recorder()
    var t = Date()
    rec.start(at: t)
    var splits = 0
    while !sim.finished {
        t += 1
        rec.tick(at: t)
        if rec.add(sim.next(at: t), ele: nil) != nil { splits += 1 }
    }
    #expect(abs(rec.distance - track.total) < 30)
    #expect(splits == 2)
    let a = try #require(rec.activity(name: "Test", type: .run, route: nil, completion: 1, endedAt: t))
    let data = try JSONEncoder().encode(a)
    #expect(String(decoding: data, as: UTF8.self).contains("\"segments\""))
}

@Test func formatsLikeTheWebApp() {
    #expect(Format.short(347) == "350 m")
    #expect(Format.short(1234) == "1,2 km")
    #expect(Format.pace(1000.0 / 330) == "5:30")
    #expect(Format.duration(3725) == "1:02:05")
    #expect(Format.km(2780) == "2,78")
}
