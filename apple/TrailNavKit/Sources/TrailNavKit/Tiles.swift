import Foundation

// MARK: - Tuiles « slippy map » (Web Mercator, 256 px)

/// Identifiant d'une tuile XYZ.
public struct TileID: Hashable, Sendable, Codable, CustomStringConvertible {
    public var z: Int, x: Int, y: Int
    public init(z: Int, x: Int, y: Int) { self.z = z; self.x = x; self.y = y }

    public var description: String { "\(z)/\(x)/\(y)" }

    /// Tuile parente `levels` niveaux plus haut (pour sur-zoomer une tuile absente).
    public func ancestor(_ levels: Int) -> TileID {
        TileID(z: z - levels, x: x >> levels, y: y >> levels)
    }
}

public enum TileMath {
    public static let tileSize = 256.0
    /// latitude max de la projection Web Mercator
    public static let maxLat = 85.051_128_78

    /// Position en pixels « monde » au niveau `z` (0…256·2^z).
    public static func world(_ lat: Double, _ lon: Double, z: Int) -> (x: Double, y: Double) {
        let n = tileSize * pow(2, Double(z))
        let la = min(max(lat, -maxLat), maxLat) * .pi / 180
        let x = (lon + 180) / 360 * n
        let y = (1 - log(tan(la) + 1 / cos(la)) / .pi) / 2 * n
        return (x, y)
    }

    public static func tile(_ lat: Double, _ lon: Double, z: Int) -> TileID {
        let w = world(lat, lon, z: z)
        let max = (1 << z) - 1
        return TileID(z: z, x: min(max, Swift.max(0, Int(w.x / tileSize))), y: min(max, Swift.max(0, Int(w.y / tileSize))))
    }

    /// Mètres au sol par pixel de tuile à cette latitude.
    public static func metersPerPixel(lat: Double, z: Int) -> Double {
        40_075_016.686 * cos(lat * .pi / 180) / (tileSize * pow(2, Double(z)))
    }

    /// Niveau dont la résolution est la plus proche de `metersPerPoint`
    /// (une tuile de 256 px affichée sur ≈ 256 points reste nette au poignet).
    public static func zoom(forMetersPerPoint mpp: Double, lat: Double, range: ClosedRange<Int>) -> Int {
        let z = log2(40_075_016.686 * cos(lat * .pi / 180) / (tileSize * max(mpp, 0.01)))
        return min(range.upperBound, max(range.lowerBound, Int(z.rounded())))
    }

    /// Tuiles couvrant un couloir de ±`radius` mètres autour de la trace,
    /// plus toute l'emprise de l'itinéraire jusqu'au niveau `fullUpTo`
    /// (même logique que `tilesForRoute` de l'app web).
    public static func corridor(_ points: [LatLon], zooms: ClosedRange<Int>, radius: Double = 600, fullUpTo: Int = 12) -> [TileID] {
        corridor(points, zooms: zooms, radius: { _ in radius }, fullUpTo: fullUpTo)
    }

    /// Variante avec un rayon par niveau (plus étroit aux niveaux les plus détaillés).
    public static func corridor(_ points: [LatLon], zooms: ClosedRange<Int>, radius: (Int) -> Double, fullUpTo: Int = 12) -> [TileID] {
        guard let first = points.first else { return [] }
        var out = Set<TileID>()
        var minLat = first.lat, maxLat = first.lat, minLon = first.lon, maxLon = first.lon
        for p in points {
            minLat = min(minLat, p.lat); maxLat = max(maxLat, p.lat)
            minLon = min(minLon, p.lon); maxLon = max(maxLon, p.lon)
        }
        let midLat = (minLat + maxLat) / 2
        for z in zooms {
            if z <= fullUpTo {
                // emprise + une couronne d'une tuile : la vue d'ensemble montre plus que la
                // boîte englobante (format de l'écran) et sert de repli aux niveaux supérieurs
                let a = tile(maxLat, minLon, z: z), b = tile(minLat, maxLon, z: z), n = (1 << z) - 1
                for x in max(0, a.x - 1)...min(n, b.x + 1) {
                    for y in max(0, a.y - 1)...min(n, b.y + 1) { out.insert(TileID(z: z, x: x, y: y)) }
                }
                continue
            }
            let r = Int((radius(z) / (metersPerPixel(lat: midLat, z: z) * tileSize)).rounded(.up))
            let max = (1 << z) - 1
            var last: TileID?
            // points intermédiaires : un segment long ne doit pas sauter de tuile
            for p in densify(points, step: metersPerPixel(lat: midLat, z: z) * tileSize / 2) {
                let t = tile(p.lat, p.lon, z: z)
                if t == last { continue }
                last = t
                for dx in -r...r {
                    for dy in -r...r {
                        let x = t.x + dx, y = t.y + dy
                        if x >= 0, y >= 0, x <= max, y <= max { out.insert(TileID(z: z, x: x, y: y)) }
                    }
                }
            }
        }
        return out.sorted { ($0.z, $0.x, $0.y) < ($1.z, $1.x, $1.y) }
    }

    static func densify(_ pts: [LatLon], step: Double) -> [LatLon] {
        guard pts.count > 1, step > 0 else { return pts }
        var out = [pts[0]]
        for i in 1..<pts.count {
            let a = pts[i - 1], b = pts[i]
            let d = Geo.distance(a, b)
            let n = Int(d / step)
            if n > 0 {
                for k in 1...n {
                    let f = Double(k) / Double(n + 1)
                    out.append(LatLon(lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f))
                }
            }
            out.append(b)
        }
        return out
    }
}

// MARK: - Fonds de carte

public struct TileSource: Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    /// gabarit avec {z} {x} {y}
    public let template: String
    public let zooms: ClosedRange<Int>
    public let attribution: String

    public func url(_ t: TileID) -> URL? {
        URL(string: template
            .replacingOccurrences(of: "{z}", with: String(t.z))
            .replacingOccurrences(of: "{x}", with: String(t.x))
            .replacingOccurrences(of: "{y}", with: String(t.y)))
    }

    /// IGN Plan v2 (Géoplateforme, licence ouverte Etalab, téléchargement hors ligne autorisé).
    public static let ignPlan = TileSource(
        id: "ign-plan",
        name: "IGN Plan",
        template: "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
        zooms: 6...18,
        attribution: "Plan IGN · Licence Ouverte Etalab"
    )

    public static let all: [TileSource] = [.ignPlan]
    public static func named(_ id: String?) -> TileSource { all.first { $0.id == id } ?? .ignPlan }
}

/// Niveaux téléchargés pour le hors ligne : vue d'ensemble (≤ 12) sur toute l'emprise,
/// puis couloir autour de la trace. L'écran Retina de la montre a 2 pixels par point :
/// pour une carte nette, 1 pixel de tuile ≈ 1 pixel d'écran, donc les zooms 150/300/700 m
/// tombent sur z17/z16/z15.
public enum OfflineMap {
    public static let zooms = 8...17
    /// ±500 m jusqu'à z15, ±350 m à z16, ±250 m à z17 (le zoom le plus serré ne sert
    /// qu'au plus près du chemin ; au-delà, la tuile z16 agrandie prend le relais).
    public static func corridor(z: Int) -> Double {
        switch z { case ...15: 500; case 16: 350; default: 250 }
    }

    public static func tiles(for route: Route) -> [TileID] {
        TileMath.corridor(route.rawPoints.map { LatLon(lat: $0.lat, lon: $0.lon) }, zooms: zooms, radius: corridor(z:))
    }
}

// MARK: - Paquet de tuiles (un seul fichier pour WatchConnectivity)

/// Format binaire simple, petit-boutiste :
/// "TNTP" · version u16 · count u32 · puis par tuile : z u8 · x u32 · y u32 · taille u32 · octets.
public enum TilePack {
    static let magic = Array("TNTP".utf8)
    static let version: UInt16 = 1

    public struct FormatError: Error {}

    public static func encode(_ tiles: [(TileID, Data)]) -> Data {
        var out = Data(magic)
        out.append(le: version)
        out.append(le: UInt32(tiles.count))
        for (t, d) in tiles {
            out.append(UInt8(t.z))
            out.append(le: UInt32(t.x))
            out.append(le: UInt32(t.y))
            out.append(le: UInt32(d.count))
            out.append(d)
        }
        return out
    }

    /// Parcourt le paquet sans tout charger en tuiles intermédiaires.
    public static func decode(_ data: Data, _ body: (TileID, Data) throws -> Void) throws {
        var r = Reader(data: data)
        guard try r.bytes(4) == Data(magic), try r.u16() == version else { throw FormatError() }
        let n = try r.u32()
        for _ in 0..<n {
            let z = Int(try r.u8()), x = Int(try r.u32()), y = Int(try r.u32())
            let len = Int(try r.u32())
            try body(TileID(z: z, x: x, y: y), try r.bytes(len))
        }
    }

    struct Reader {
        let data: Data
        var i: Data.Index
        init(data: Data) { self.data = data; i = data.startIndex }
        mutating func bytes(_ n: Int) throws -> Data {
            guard n >= 0, data.endIndex - i >= n else { throw FormatError() }
            defer { i += n }
            return data.subdata(in: i..<(i + n))
        }
        mutating func u8() throws -> UInt8 { try bytes(1).first! }
        mutating func u16() throws -> UInt16 { try int(2) }
        mutating func u32() throws -> UInt32 { try int(4) }
        private mutating func int<T: FixedWidthInteger>(_ n: Int) throws -> T {
            try bytes(n).reversed().reduce(T(0)) { $0 << 8 | T($1) }
        }
    }
}

extension Data {
    mutating func append<T: FixedWidthInteger>(le v: T) {
        Swift.withUnsafeBytes(of: v.littleEndian) { append(contentsOf: $0) }
    }
}

// MARK: - Stockage disque

/// Tuiles sur disque : `<racine>/<source>/<z>/<x>/<y>`. Un fichier vide marque une tuile
/// sans données (hors couverture IGN) : comptée comme couverte, jamais affichée.
/// Partagé entre itinéraires ; utilisable depuis n'importe quel thread.
public struct TileStore: Sendable {
    public let root: URL

    public init(root: URL? = nil) {
        self.root = root ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: "tiles")
    }

    /// Cartes hors ligne (paquets, téléchargements volontaires) : non purgeables,
    /// exclues de la sauvegarde iCloud (re-téléchargeables).
    public static let offline = TileStore()
    /// Tuiles vues en ligne : dans Caches, que le système peut vider.
    public static let cache = TileStore(root: FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "tiles"))

    public func url(_ source: TileSource, _ t: TileID) -> URL {
        root.appending(path: "\(source.id)/\(t.z)/\(t.x)/\(t.y)")
    }

    public func data(_ source: TileSource, _ t: TileID) -> Data? {
        try? Data(contentsOf: url(source, t))
    }

    public func has(_ source: TileSource, _ t: TileID) -> Bool {
        FileManager.default.fileExists(atPath: url(source, t).path)
    }

    public func save(_ data: Data, _ source: TileSource, _ t: TileID) throws {
        let u = url(source, t)
        if !FileManager.default.fileExists(atPath: root.path) {
            try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
            var r = root
            var v = URLResourceValues()
            v.isExcludedFromBackup = true
            try? r.setResourceValues(v)
        }
        try FileManager.default.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: u, options: .atomic)
    }

    /// Décompresse un paquet ; renvoie le nombre de tuiles et d'octets écrits.
    @discardableResult
    public func install(pack: Data, source: TileSource) throws -> (count: Int, bytes: Int) {
        var count = 0, bytes = 0
        try TilePack.decode(pack) { t, d in
            try save(d, source, t)
            count += 1
            bytes += d.count
        }
        return (count, bytes)
    }

    /// Lit les tuiles présentes parmi `tiles` pour en faire un paquet ;
    /// `transform` peut ré-encoder chaque tuile (ex. PNG → JPEG, 2× plus léger).
    public func pack(_ tiles: [TileID], source: TileSource, transform: (Data) -> Data = { $0 }) -> Data {
        TilePack.encode(tiles.compactMap { t in data(source, t).map { (t, $0.isEmpty ? $0 : transform($0)) } })
    }

    public func coverage(_ tiles: [TileID], source: TileSource) -> Double {
        guard !tiles.isEmpty else { return 0 }
        return Double(tiles.filter { has(source, $0) }.count) / Double(tiles.count)
    }

    public func totalBytes() -> Int {
        guard let e = FileManager.default.enumerator(at: root, includingPropertiesForKeys: [.fileSizeKey]) else { return 0 }
        var n = 0
        for case let u as URL in e { n += (try? u.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0 }
        return n
    }

    public func clear() throws {
        if FileManager.default.fileExists(atPath: root.path) { try FileManager.default.removeItem(at: root) }
    }
}

// MARK: - Téléchargement

public enum TileDownloader {
    /// Vraie image ? (hors couverture, l'IGN répond par du XML qu'il ne faut pas stocker)
    public static func isImage(_ d: Data) -> Bool {
        d.starts(with: [0x89, 0x50, 0x4E, 0x47]) || d.starts(with: [0xFF, 0xD8, 0xFF])
    }

    public struct Result: Sendable {
        public var downloaded = 0, cached = 0, failed = 0, bytes = 0
        /// tuiles hors couverture (404), marquées « sans données »
        public var noData = 0
        public var complete: Bool { failed == 0 }
    }

    /// Télécharge les tuiles absentes (4 en parallèle, pour ménager le service IGN) et les range dans `store`.
    public static func download(
        _ tiles: [TileID],
        source: TileSource,
        store: TileStore,
        session: URLSession = .shared,
        progress: @Sendable (Int, Int) async -> Void = { _, _ in }
    ) async -> Result {
        var result = Result()
        var done = 0
        enum Outcome: Sendable { case downloaded(Int), cached, noData, failed }
        await withTaskGroup(of: Outcome.self) { group in
            var it = tiles.makeIterator()
            func next() -> Bool {
                guard let t = it.next() else { return false }
                group.addTask {
                    if store.has(source, t) { return .cached }
                    guard !Task.isCancelled, let url = source.url(t) else { return .failed }
                    var req = URLRequest(url: url, timeoutInterval: 20)
                    req.setValue("TrailNav/1.0", forHTTPHeaderField: "User-Agent")
                    guard let (data, resp) = try? await session.data(for: req),
                          let code = (resp as? HTTPURLResponse)?.statusCode else { return .failed }
                    // hors couverture : l'IGN répond 404 + XML → marqueur vide
                    if code == 404 { return (try? store.save(Data(), source, t)) != nil ? .noData : .failed }
                    guard code == 200, isImage(data), (try? store.save(data, source, t)) != nil else { return .failed }
                    return .downloaded(data.count)
                }
                return true
            }
            for _ in 0..<4 where next() {}
            for await o in group {
                switch o {
                case .downloaded(let b): result.downloaded += 1; result.bytes += b
                case .cached: result.cached += 1
                case .noData: result.noData += 1
                case .failed: result.failed += 1
                }
                done += 1
                await progress(done, tiles.count)
                _ = next()
            }
        }
        return result
    }
}
