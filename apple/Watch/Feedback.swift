import AVFoundation
import TrailNavKit
import WatchKit

/// Retours au poignet : vibrations distinctes selon la manœuvre, et voix (haut-parleur ou AirPods).
@MainActor
final class Feedback {
    enum Event { case start, pause, stop }

    private let synth = AVSpeechSynthesizer()
    private let device = WKInterfaceDevice.current()

    func play(_ e: Event) {
        switch e {
        case .start: device.play(.start)
        case .pause: device.play(.stop)
        case .stop: device.play(.success)
        }
    }

    /// Vocabulaire haptique :
    /// - droite : « monter » (directionUp), gauche : « descendre » (directionDown)
    /// - au moment du virage : le motif est joué deux fois
    /// - hors itinéraire : échec ×2, retour : succès, mauvais sens : retry ×2
    func play(_ cue: Cue) {
        switch cue {
        case .start: device.play(.start)
        case .early(let t, _): device.play(pattern(for: t.maneuver))
        case .now(let t, _): repeatPlay(pattern(for: t.maneuver), times: 2)
        case .offRoute: repeatPlay(.failure, times: 2)
        case .backOnRoute: device.play(.success)
        case .wrongWay: repeatPlay(.retry, times: 2)
        case .arrived: repeatPlay(.success, times: 2)
        case .split: device.play(.click)
        }
    }

    private func pattern(for m: Maneuver) -> WKHapticType {
        if m.isRight { return .directionUp }
        if m.isLeft { return .directionDown }
        return .notification
    }

    private func repeatPlay(_ type: WKHapticType, times: Int) {
        for i in 0..<times {
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * 0.6) { [device] in device.play(type) }
        }
    }

    func speak(_ text: String) {
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: "fr-FR")
        u.rate = AVSpeechUtteranceDefaultSpeechRate * 1.05
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        synth.speak(u)
    }
}
