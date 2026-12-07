import Foundation

/// Formats français identiques à l'app web (`src/lib/format.ts`).
public enum Format {
    public static func km(_ m: Double, digits: Int? = nil) -> String {
        let d = digits ?? (m < 10_000 ? 2 : 1)
        return String(format: "%.\(d)f", m / 1000).replacingOccurrences(of: ".", with: ",")
    }

    /// Distance de guidage : « 350 m », « 1,2 km ».
    public static func short(_ m: Double) -> String {
        if m >= 1000 { return String(format: "%.1f km", m / 1000).replacingOccurrences(of: ".", with: ",") }
        if m >= 100 { return "\(Int((m / 10).rounded()) * 10) m" }
        return "\(max(0, Int((m / 5).rounded()) * 5)) m"
    }

    public static func duration(_ s: Double, seconds: Bool = true) -> String {
        let t = max(0, Int(s.rounded()))
        let h = t / 3600, m = (t % 3600) / 60, sec = t % 60
        if !seconds { return h > 0 ? "\(h) h \(String(format: "%02d", m))" : "\(m) min" }
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, sec) : String(format: "%d:%02d", m, sec)
    }

    /// Allure min/km depuis une vitesse en m/s.
    public static func pace(_ mps: Double) -> String {
        guard mps.isFinite, mps >= 0.3 else { return "–:––" }
        let spk = 1000 / mps
        guard spk <= 59 * 60 else { return "–:––" }
        let m = Int(spk / 60), s = min(59, Int((spk.truncatingRemainder(dividingBy: 60)).rounded()))
        return String(format: "%d:%02d", m, s)
    }

    public static func speed(_ mps: Double) -> String {
        String(format: "%.1f", mps * 3.6).replacingOccurrences(of: ".", with: ",")
    }

    public static func defaultName(_ type: ActivityType, at date: Date) -> String {
        let h = Calendar.current.component(.hour, from: date)
        let moment = h < 5 ? "de nuit" : h < 12 ? "matinale" : h < 14 ? "du midi" : h < 18 ? "de l'après-midi" : "du soir"
        let noun = switch type {
        case .run: "Sortie trail"
        case .hike: "Randonnée"
        case .ride: "Sortie vélo"
        }
        return "\(noun) \(moment)"
    }
}
