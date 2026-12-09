import CoreLocation
import UIKit

/// GPS natif de l'app web : remplace `navigator.geolocation` dans la webview et continue
/// d'enregistrer écran verrouillé ou app en arrière-plan pendant une activité.
///
/// - `location:watch` / `location:unwatch` : l'app web veut les positions (premier plan seulement)
/// - `session:start|resume` / `session:pause|stop` : activité en cours, suivi aussi en arrière-plan
///
/// En arrière-plan, WebKit suspend le JavaScript de la page : les positions sont gardées ici
/// puis livrées d'un bloc, dans l'ordre, au retour au premier plan (`deliver`).
@MainActor
final class LocationTracker: NSObject, CLLocationManagerDelegate {
    static let shared = LocationTracker()

    struct Fix: Sendable {
        let lat: Double
        let lon: Double
        let alt: Double?
        let accuracy: Double
        let heading: Double?
        let speed: Double?
        /// ms depuis 1970, comme `Date.now()`
        let t: Double

        init?(_ l: CLLocation) {
            guard l.horizontalAccuracy >= 0 else { return nil }
            lat = l.coordinate.latitude
            lon = l.coordinate.longitude
            alt = l.verticalAccuracy > 0 ? l.altitude : nil
            accuracy = l.horizontalAccuracy
            heading = l.course >= 0 && l.courseAccuracy >= 0 ? l.course : nil
            speed = l.speed >= 0 ? l.speed : nil
            t = (l.timestamp.timeIntervalSince1970 * 1000).rounded()
        }

        /// Format `Fix` de `src/lib/nav.ts`.
        var json: [String: Any] {
            ["lat": lat, "lon": lon, "alt": alt ?? NSNull(), "accuracy": accuracy,
             "heading": heading ?? NSNull(), "speed": speed ?? NSNull(), "t": t]
        }
    }

    /// Livre les positions à la page ; `done(false)` si elles n'ont pas pu l'être (page pas prête).
    var deliver: (([Fix], @escaping @MainActor (Bool) -> Void) -> Void)?
    /// Erreur à remonter à la page (`denied`).
    var onError: ((String) -> Void)?

    private let manager = CLLocationManager()
    private var webWatching = false
    private var sessionActive = false
    private var running = false
    private var inBackground = false
    private var buffer: [Fix] = []
    private var flushing = false
    /// ~14 h à 1 Hz : au-delà on garde les plus récentes
    private let maxBuffer = 50_000

    override private init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
        manager.activityType = .fitness
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        inBackground = UIApplication.shared.applicationState == .background
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(didEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(willEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    func setWebWatching(_ on: Bool) {
        webWatching = on
        update()
    }

    /// `fresh` : nouvelle activité, les positions en attente d'une session précédente sont oubliées.
    func setSessionActive(_ on: Bool, fresh: Bool = false) {
        if fresh { buffer.removeAll() }
        sessionActive = on
        update()
    }

    @objc private func didEnterBackground() {
        inBackground = true
        update()
    }

    @objc private func willEnterForeground() {
        inBackground = false
        update()
        flush()
    }

    private var wanted: Bool { sessionActive || (webWatching && !inBackground) }

    private func update() {
        // nécessite UIBackgroundModes = location dans l'Info.plist
        manager.allowsBackgroundLocationUpdates = sessionActive
        if wanted, !running {
            switch manager.authorizationStatus {
            case .notDetermined:
                manager.requestWhenInUseAuthorization() // démarre dans locationManagerDidChangeAuthorization
            case .denied, .restricted:
                onError?("denied")
            default:
                manager.startUpdatingLocation()
                running = true
            }
        } else if !wanted, running {
            manager.stopUpdatingLocation()
            running = false
        }
    }

    /// Envoie à la page les positions en attente (sans effet en arrière-plan).
    func flush() {
        guard !buffer.isEmpty, !inBackground, !flushing, let deliver else { return }
        let batch = buffer
        buffer = []
        flushing = true
        deliver(batch) { [weak self] ok in
            guard let self else { return }
            flushing = false
            if !ok {
                buffer.insert(contentsOf: batch, at: 0)
                trim()
            } else if !buffer.isEmpty {
                flush()
            }
        }
    }

    private func trim() {
        if buffer.count > maxBuffer { buffer.removeFirst(buffer.count - maxBuffer) }
    }

    private func receive(_ fixes: [Fix]) {
        guard !fixes.isEmpty else { return }
        buffer.append(contentsOf: fixes)
        trim()
        flush()
    }

    // MARK: CLLocationManagerDelegate (appelé sur le thread principal, où le manager est créé)

    nonisolated func locationManager(_: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let fixes = locations.compactMap(Fix.init)
        MainActor.assumeIsolated { receive(fixes) }
    }

    nonisolated func locationManager(_: CLLocationManager, didFailWithError error: any Error) {
        let denied = (error as? CLError)?.code == .denied
        MainActor.assumeIsolated {
            guard denied else { return } // locationUnknown : passager, CoreLocation réessaie
            if running { manager.stopUpdatingLocation() }
            running = false
            onError?("denied")
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_: CLLocationManager) {
        MainActor.assumeIsolated {
            switch manager.authorizationStatus {
            case .denied, .restricted:
                if running { manager.stopUpdatingLocation() }
                running = false
                if wanted { onError?("denied") }
            case .notDetermined:
                break
            default:
                update()
            }
        }
    }
}
