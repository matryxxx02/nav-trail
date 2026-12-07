import Foundation
#if canImport(FoundationXML)
import FoundationXML
#endif

public enum GPXError: LocalizedError {
    case invalid
    case noPoints

    public var errorDescription: String? {
        switch self {
        case .invalid: "Fichier GPX invalide"
        case .noPoints: "Aucun point de trace trouvé dans le GPX"
        }
    }
}

/// Lecture des `trkpt` (ou `rtept` à défaut), des `wpt` et du nom de la trace.
public enum GPXParser {
    public struct Result: Sendable {
        public var name: String
        public var points: [RawPoint]
        public var waypoints: [Route.Waypoint]
    }

    public static func parse(_ data: Data) throws -> Result {
        let d = Delegate()
        let parser = XMLParser(data: data)
        parser.delegate = d
        guard parser.parse() else { throw GPXError.invalid }
        let points = d.trk.count >= 2 ? d.trk : d.rte
        guard points.count >= 2 else { throw GPXError.noPoints }
        let name = (d.trkName ?? d.rteName ?? d.metaName)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return Result(name: name?.isEmpty == false ? name! : "Itinéraire", points: points, waypoints: d.wpts)
    }

    private final class Delegate: NSObject, XMLParserDelegate {
        var trk: [RawPoint] = [], rte: [RawPoint] = [], wpts: [Route.Waypoint] = []
        var trkName: String?, rteName: String?, metaName: String?
        private var stack: [String] = []
        private var text = ""
        private var current: (lat: Double, lon: Double, ele: Double?, name: String?)?

        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
            let el = local(name)
            stack.append(el)
            text = ""
            if ["trkpt", "rtept", "wpt"].contains(el), let la = attributes["lat"].flatMap(Double.init), let lo = attributes["lon"].flatMap(Double.init) {
                current = (la, lo, nil, nil)
            }
        }

        func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }

        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            let el = local(name)
            stack.removeLast()
            let parent = stack.last
            switch el {
            case "ele" where current != nil:
                current?.ele = Double(text.trimmingCharacters(in: .whitespacesAndNewlines))
            case "name":
                if current != nil { current?.name = text }
                else if parent == "trk", trkName == nil { trkName = text }
                else if parent == "rte", rteName == nil { rteName = text }
                else if parent == "metadata", metaName == nil { metaName = text }
            case "trkpt", "rtept", "wpt":
                if let c = current {
                    let p = RawPoint(lat: c.lat, lon: c.lon, ele: c.ele)
                    if el == "trkpt" { trk.append(p) }
                    else if el == "rtept" { rte.append(p) }
                    else { wpts.append(.init(lat: c.lat, lon: c.lon, name: c.name ?? "Point")) }
                }
                current = nil
            default: break
            }
            text = ""
        }

        private func local(_ name: String) -> String {
            name.split(separator: ":").last.map(String.init) ?? name
        }
    }
}
