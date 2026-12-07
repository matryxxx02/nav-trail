import Foundation
import Testing
@testable import TrailNavKit

private func demo() throws -> Route {
    let url = try #require(Bundle.module.url(forResource: "demo", withExtension: "gpx", subdirectory: "Fixtures"))
    return try Route.fromGPX(Data(contentsOf: url))
}

@Test func tileMathMatchesKnownTiles() {
    // Chamonix (45.9237, 6.8694) : tuile 16/34018/23335 (formule de référence asinh)
    let t = TileMath.tile(45.9237, 6.8694, z: 16)
    #expect(t == TileID(z: 16, x: 34018, y: 23335))
    #expect(TileMath.tile(0, 0, z: 1) == TileID(z: 1, x: 1, y: 1))
    #expect(t.ancestor(2) == TileID(z: 14, x: 8504, y: 5833))
    // ≈ 1,66 m/px à z16 et 46° N
    #expect(abs(TileMath.metersPerPixel(lat: 45.92, z: 16) - 1.66) < 0.02)
}

@Test func picksSharpZoomForRadius() {
    // 150 m de rayon sur ~100 pt ≈ 1,5 m/pt → z16 ; 700 m → z14
    #expect(TileMath.zoom(forMetersPerPoint: 1.5, lat: 45.9, range: 10...17) == 16)
    #expect(TileMath.zoom(forMetersPerPoint: 7, lat: 45.9, range: 10...17) == 14)
    #expect(TileMath.zoom(forMetersPerPoint: 0.1, lat: 45.9, range: 10...17) == 17)
}

@Test func corridorCoversEveryTrackPointWithoutHoles() throws {
    let r = try demo()
    let tiles = Set(OfflineMap.tiles(for: r))
    for z in OfflineMap.zooms {
        for p in r.rawPoints {
            #expect(tiles.contains(TileMath.tile(p.lat, p.lon, z: z)))
        }
    }
    // 2,8 km : quelques centaines de tuiles, pas des milliers
    #expect((100...1500).contains(tiles.count), "\(tiles.count) tuiles")
}

@Test func densifyFillsLongSegments() {
    // segment de ~11 km sans point intermédiaire : toutes les tuiles z15 traversées doivent y être
    let pts = [LatLon(lat: 45.9, lon: 6.8), LatLon(lat: 46.0, lon: 6.8)]
    let tiles = Set(TileMath.corridor(pts, zooms: 15...15, radius: 0))
    let a = TileMath.tile(46.0, 6.8, z: 15), b = TileMath.tile(45.9, 6.8, z: 15)
    for y in a.y...b.y { #expect(tiles.contains(TileID(z: 15, x: a.x, y: y))) }
}

@Test func tilePackRoundTripsThroughStore() throws {
    let dir = FileManager.default.temporaryDirectory.appending(path: "tiles-\(UUID())")
    defer { try? FileManager.default.removeItem(at: dir) }
    let src = TileStore(root: dir.appending(path: "a")), dst = TileStore(root: dir.appending(path: "b"))
    let tiles = [TileID(z: 15, x: 17009, y: 11643), TileID(z: 16, x: 34018, y: 23286)]
    try src.save(Data([1, 2, 3]), .ignPlan, tiles[0])
    try src.save(Data(repeating: 7, count: 70_000), .ignPlan, tiles[1])
    let pack = src.pack(tiles + [TileID(z: 16, x: 1, y: 1)], source: .ignPlan) // tuile absente ignorée
    let (count, bytes) = try dst.install(pack: pack, source: .ignPlan)
    #expect(count == 2 && bytes == 70_003)
    #expect(dst.data(.ignPlan, tiles[1]) == Data(repeating: 7, count: 70_000))
    #expect(dst.coverage(tiles, source: .ignPlan) == 1)
    #expect(throws: TilePack.FormatError.self) { try dst.install(pack: pack.prefix(20), source: .ignPlan) }
    #expect(throws: TilePack.FormatError.self) { try dst.install(pack: Data("nope".utf8), source: .ignPlan) }
}

@Test func offlinePackStaysSmallForALongRoute() {
    // 20 km en zigzag vers le nord-est : nombre de tuiles raisonnable pour la montre
    var pts: [LatLon] = []
    for i in 0...200 {
        let f = Double(i) / 200
        pts.append(LatLon(lat: 45.80 + f * 0.12 + (i % 20 < 10 ? 0.002 : 0), lon: 6.80 + f * 0.15))
    }
    let tiles = TileMath.corridor(pts, zooms: OfflineMap.zooms, radius: OfflineMap.corridor(z:))
    let byZoom = Dictionary(grouping: tiles, by: \.z).mapValues(\.count)
    // JPEG 0,9 : ≈ 15 Ko en z17 (60 % des tuiles), 20-40 Ko aux autres niveaux → ≈ 20 Mo
    #expect(tiles.count < 1200, "\(tiles.count) tuiles : \(byZoom.sorted { $0.key < $1.key })")
    #expect(byZoom[17, default: 0] > 0 && byZoom[8, default: 0] > 0)
    #expect(byZoom[18] == nil)
}

@Test func noDataMarkerCountsAsCoveredAndTravelsInPacks() throws {
    let base = FileManager.default.temporaryDirectory.appending(path: "nodata-\(UUID())")
    defer { try? FileManager.default.removeItem(at: base) }
    let src = TileStore(root: base.appending(path: "a")), dst = TileStore(root: base.appending(path: "b"))
    let t = TileID(z: 14, x: 1, y: 2)
    try src.save(Data(), .ignPlan, t)
    #expect(src.coverage([t], source: .ignPlan) == 1)
    // le marqueur vide n'est pas ré-encodé et reste vide à l'arrivée
    let pack = src.pack([t], source: .ignPlan) { _ in Data("jpeg".utf8) }
    try dst.install(pack: pack, source: .ignPlan)
    #expect(dst.data(.ignPlan, t) == Data())
    #expect(try base.appending(path: "a").resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
}

@Test func overviewLevelsCoverAMarginAroundTheRoute() throws {
    let r = try demo()
    let tiles = Set(OfflineMap.tiles(for: r))
    // tuiles z12 demandées hors ligne par la vue d'ensemble de la démo (constaté au simulateur)
    for t in [TileID(z: 12, x: 2125, y: 1457), TileID(z: 12, x: 2125, y: 1458), TileID(z: 12, x: 2126, y: 1457)] {
        #expect(tiles.contains(t), "\(t)")
    }
}
