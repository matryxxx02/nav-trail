import Toybox.Attention;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;

//! Retours au poignet : vibrations distinctes selon la manœuvre, et bips.
//!
//! Les Forerunner ignorent l'intensité des motifs de vibration (une impulsion à 0 %
//! vibrerait quand même) : chaque impulsion est donc lancée séparément par un minuteur.
//!
//! Vocabulaire :
//! - droite : deux impulsions courtes (« ti-ti »), bip aigu au moment du virage
//! - gauche : une impulsion longue (« tûûû »), bip grave au moment du virage
//! - au moment du virage : le motif est joué deux fois
//! - hors itinéraire : trois longues + alarme ; retour : une courte + bip de succès
//! - mauvais sens : long-court-long + bip d'échec ; arrivée : courte-longue + succès
class Haptics {
    private var _timer as Timer.Timer?;
    private var _seq as Array<Number>;
    private var _i as Number = 0;

    function initialize() {
        _seq = [] as Array<Number>;
    }

    //! Durées en ms : impulsion, silence, impulsion, silence…
    function pulses(seq as Array<Number>) as Void {
        if (!(Attention has :vibrate) || !System.getDeviceSettings().vibrateOn) { return; }
        if (_timer == null) { _timer = new Timer.Timer(); } else { (_timer as Timer.Timer).stop(); }
        _seq = seq;
        _i = 0;
        step();
    }

    function step() as Void {
        if (_i >= _seq.size()) { return; }
        var on = _seq[_i];
        Attention.vibrate([new Attention.VibeProfile(100, on)]);
        var wait = on + (_i + 1 < _seq.size() ? _seq[_i + 1] : 0);
        _i += 2;
        if (_i < _seq.size()) { (_timer as Timer.Timer).start(method(:step), wait, false); }
    }

    function tone(t as Attention.Tone) as Void {
        if ((Attention has :playTone) && System.getDeviceSettings().tonesOn) { Attention.playTone(t); }
    }

    private function turnPattern(t as Turn) as Array<Number> {
        if (t.isRight()) { return [120, 130, 120, 0]; }
        if (t.isLeft()) { return [550, 0]; }
        return [250, 0];
    }

    function cue(c as Array) as Void {
        var type = c[0] as Number;
        var t = c[1] as Turn?;
        if (type == CUE_EARLY && t != null) {
            pulses(turnPattern(t));
        } else if (type == CUE_NOW && t != null) {
            var p = turnPattern(t);
            var seq = [] as Array<Number>;
            seq.addAll(p);
            seq[seq.size() - 1] = 400;
            seq.addAll(p);
            pulses(seq);
            tone(t.isLeft() ? Attention.TONE_ALERT_LO : Attention.TONE_ALERT_HI);
        } else if (type == CUE_OFF_ROUTE) {
            pulses([500, 250, 500, 250, 500, 0]);
            tone(Attention.TONE_ALARM);
        } else if (type == CUE_BACK_ON_ROUTE) {
            pulses([150, 0]);
            tone(Attention.TONE_SUCCESS);
        } else if (type == CUE_WRONG_WAY) {
            pulses([450, 200, 150, 200, 450, 0]);
            tone(Attention.TONE_FAILURE);
        } else if (type == CUE_ARRIVED) {
            pulses([150, 200, 700, 0]);
            tone(Attention.TONE_SUCCESS);
        }
    }

    function start() as Void {
        pulses([250, 0]);
        tone(Attention.TONE_START);
    }

    function stop() as Void {
        pulses([250, 0]);
        tone(Attention.TONE_STOP);
    }

    function tick() as Void {
        pulses([80, 0]);
    }
}
