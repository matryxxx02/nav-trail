import CoreLocation
import Foundation
import HealthKit
import Observation
import TrailNavKit

/// Session de navigation sur la montre : GPS, guidage, retours haptiques/vocaux,
/// enregistrement et séance HealthKit (qui garde le GPS actif écran éteint).
@MainActor
@Observable
final class NavigationSession: NSObject {
    enum Status { case idle, running, paused, finished }

    private(set) var status: Status = .idle
    private(set) var route: Route?
    private(set) var track: Track?
    private(set) var guide: GuideState?
    private(set) var fix: Fix?
    private(set) var recorder = Recorder()
    private(set) var heartRate: Double?
    private(set) var lastCue: Cue?
    private(set) var locationError: String?
    private(set) var type: ActivityType = .run
    private(set) var simulated = false
    private(set) var result: Activity?
    /// tracé enregistré (pour la vue trace)
    private(set) var recorded: [LatLon] = []

    var voiceEnabled = UserDefaults.standard.object(forKey: "voice") as? Bool ?? true {
        didSet { UserDefaults.standard.set(voiceEnabled, forKey: "voice") }
    }

    private var guideEngine: Guide?
    private var announcer = Announcer()
    private let feedback = Feedback()
    private let location = CLLocationManager()
    private var timer: Timer?
    private var simulator: TrackSimulator?

    private let health = HKHealthStore()
    private var workout: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var routeBuilder: HKWorkoutRouteBuilder?

    override init() {
        super.init()
        location.delegate = self
        location.desiredAccuracy = kCLLocationAccuracyBest
        location.activityType = .fitness
        location.distanceFilter = kCLDistanceFilterNone
    }

    // MARK: - Cycle de vie

    func start(route: Route, type: ActivityType, simulate: Bool) {
        let track = Track(route: route)
        self.route = route
        self.track = track
        self.type = type
        simulated = simulate
        guideEngine = Guide(track: track, offRouteThreshold: UserDefaults.standard.object(forKey: "offRoute") as? Double ?? 40)
        announcer.reset()
        recorder = Recorder()
        recorder.start()
        recorded = []
        result = nil
        guide = nil
        fix = nil
        status = .running

        Task { await startWorkout() }
        if simulate {
            simulator = TrackSimulator(track: track, speed: type == .ride ? 7 : 3)
        } else {
            location.requestWhenInUseAuthorization()
            location.startUpdatingLocation()
        }
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        feedback.play(.start)
    }

    func pause() {
        guard status == .running else { return }
        recorder.setPaused(true)
        status = .paused
        workout?.pause()
        feedback.play(.pause)
    }

    func resume() {
        guard status == .paused else { return }
        recorder.setPaused(false)
        status = .running
        workout?.resume()
        feedback.play(.start)
    }

    /// Termine la séance et retourne l'activité enregistrée (nil si trop courte).
    @discardableResult
    func end() async -> Activity? {
        timer?.invalidate()
        timer = nil
        location.stopUpdatingLocation()
        simulator = nil
        recorder.tick()
        let now = Date()
        let activity = recorder.activity(
            name: Format.defaultName(type, at: recorder.startedAt ?? now),
            type: type,
            route: route,
            completion: guide?.progress,
            endedAt: now
        )
        result = activity
        status = .finished
        feedback.play(.stop)
        await finishWorkout(at: now)
        return activity
    }

    func reset() {
        status = .idle
        route = nil
        track = nil
        guide = nil
        result = nil
    }

    // MARK: - Mesures

    private func tick() {
        if var sim = simulator {
            let f = sim.next(paused: status == .paused)
            simulator = sim
            handle(f)
        }
        recorder.tick()
    }

    private func handle(_ f: Fix) {
        fix = f
        guard let engine = guideEngine else { return }
        let g = engine.update(f)
        guide = g
        guard status == .running else { return }

        if let cue = announcer.update(g, speed: max(recorder.speed, 2)) { signal(cue) }
        let ele = !g.offRoute && engine.track.hasEle ? engine.track.point(at: g.along).ele : f.alt
        let before = recorder.distance
        if let km = recorder.add(f, ele: ele), let last = recorder.splits.last {
            signal(.split(km: km, seconds: last, ride: type == .ride))
        }
        if recorder.distance != before || recorded.isEmpty { recorded.append(LatLon(lat: f.lat, lon: f.lon)) }
        if !simulated, let loc = lastLocation { routeBuilder?.insertRouteData([loc]) { _, _ in } }
    }

    private func signal(_ cue: Cue) {
        lastCue = cue
        feedback.play(cue)
        if voiceEnabled { feedback.speak(cue.speech) }
    }

    private var lastLocation: CLLocation?

    // MARK: - HealthKit

    private func startWorkout() async {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        let share: Set<HKSampleType> = [HKObjectType.workoutType(), HKSeriesType.workoutRoute()]
        let read: Set<HKObjectType> = [
            HKQuantityType(.heartRate),
            HKQuantityType(.distanceWalkingRunning),
            HKQuantityType(.activeEnergyBurned),
        ]
        do {
            try await health.requestAuthorization(toShare: share, read: read)
            let config = HKWorkoutConfiguration()
            config.activityType = switch type {
            case .run: .running
            case .hike: .hiking
            case .ride: .cycling
            }
            config.locationType = .outdoor
            let session = try HKWorkoutSession(healthStore: health, configuration: config)
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: health, workoutConfiguration: config)
            builder.delegate = self
            workout = session
            self.builder = builder
            routeBuilder = HKWorkoutRouteBuilder(healthStore: health, device: nil)
            let start = recorder.startedAt ?? Date()
            session.startActivity(with: start)
            try await builder.beginCollection(at: start)
        } catch {
            // Sans HealthKit la navigation fonctionne, mais l'écran éteint peut suspendre le GPS.
            workout = nil
            builder = nil
        }
    }

    private func finishWorkout(at date: Date) async {
        guard let workout, let builder else { return }
        workout.end()
        do {
            try await builder.endCollection(at: date)
            if let saved = try await builder.finishWorkout(), !simulated {
                _ = try? await routeBuilder?.finishRoute(with: saved, metadata: nil)
            }
        } catch {}
        self.workout = nil
        self.builder = nil
        routeBuilder = nil
    }
}

// MARK: - CLLocationManagerDelegate

extension NavigationSession: CLLocationManagerDelegate {
    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let fixes = locations.filter { $0.horizontalAccuracy >= 0 }
        Task { @MainActor in
            for loc in fixes {
                self.locationError = nil
                self.lastLocation = loc
                self.handle(Fix(
                    lat: loc.coordinate.latitude,
                    lon: loc.coordinate.longitude,
                    alt: loc.verticalAccuracy >= 0 ? loc.altitude : nil,
                    accuracy: loc.horizontalAccuracy,
                    course: loc.course >= 0 ? loc.course : nil,
                    speed: loc.speed >= 0 ? loc.speed : nil,
                    time: loc.timestamp
                ))
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let denied = (error as? CLError)?.code == .denied
        Task { @MainActor in
            self.locationError = denied ? "Autorise la localisation dans Réglages" : "Signal GPS indisponible"
        }
    }
}

// MARK: - HKLiveWorkoutBuilderDelegate

extension NavigationSession: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        let hr = HKQuantityType(.heartRate)
        guard collectedTypes.contains(hr) else { return }
        let bpm = workoutBuilder.statistics(for: hr)?.mostRecentQuantity()?.doubleValue(for: .count().unitDivided(by: .minute()))
        Task { @MainActor in self.heartRate = bpm }
    }

    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}
}
