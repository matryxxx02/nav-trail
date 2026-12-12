import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

//! Page 3 : statistiques de la sortie.
class StatsView extends WatchUi.View {
    function initialize() {
        View.initialize();
    }

    function onShow() as Void { ($.gNav as NavSession).navVisible = true; }
    function onHide() as Void { if ($.gNav != null) { ($.gNav as NavSession).navVisible = false; } }

    function onUpdate(dc as Graphics.Dc) as Void {
        var nav = $.gNav as NavSession;
        var g = nav.state;
        var w = dc.getWidth(), h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        Draw.antialias(dc);
        Overlay.statusLine(dc, nav, h * 0.1, true);

        var ride = nav.sport == SPORT_RIDE;
        var hr = nav.heartRate();
        var cells = [
            ["TEMPS", Fmt.duration(nav.timerSec())],
            ["DISTANCE km", Fmt.km(nav.distance())],
            [ride ? "VITESSE km/h" : "ALLURE /km", ride ? Fmt.speed(nav.currentSpeed()) : Fmt.pace(nav.currentSpeed())],
            ["CARDIO", hr != null ? hr.toString() : "--"],
            ["RESTANT km", g != null ? Fmt.km(g.remaining) : "--"],
            ["D+ RESTANT m", g != null ? g.remainingGain.toNumber().toString() : "--"]
        ];
        var rows = [0.3, 0.53, 0.76];
        for (var i = 0; i < cells.size(); i++) {
            var cx = i % 2 == 0 ? w * 0.3 : w * 0.7;
            var cy = h * rows[i / 2];
            dc.setColor(Colors.GREY, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, cy - h * 0.07, Graphics.FONT_XTINY, cells[i][0], Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            var v = cells[i][1] as String;
            var font = Draw.numFont(v, Graphics.FONT_NUMBER_MILD, Graphics.FONT_MEDIUM);
            dc.drawText(cx, cy + h * 0.03, font, v, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        dc.setColor(0x333333, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(1);
        dc.drawLine(w / 2, h * 0.2, w / 2, h * 0.84);

        dc.setColor(Colors.GREY, Graphics.COLOR_TRANSPARENT);
        var avg = ride ? Fmt.speed(nav.avgSpeed()) + " km/h" : Fmt.pace(nav.avgSpeed()) + " /km";
        dc.drawText(w / 2, h * 0.91, Graphics.FONT_XTINY, "D+ " + nav.ascent().toString() + " m · moy. " + avg,
                    Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}

//! Fin de sortie.
class SummaryView extends WatchUi.View {
    private var _nav as NavSession;

    function initialize(nav as NavSession) {
        View.initialize();
        _nav = nav;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        var w = dc.getWidth(), h = dc.getHeight(), cx = w / 2;
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        Draw.antialias(dc);
        var ok = _nav.saved;
        dc.setColor(ok || _nav.sim ? Colors.GREEN : Colors.GREY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.2, Graphics.FONT_SMALL, _nav.sim ? "Simulation finie" : (ok ? "Enregistrée" : "Supprimée"), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        Draw.valueUnit(dc, cx, h * 0.4, Fmt.km(_nav.distance()), "km", Graphics.FONT_LARGE, Graphics.FONT_SMALL);
        dc.drawText(cx, h * 0.56, Graphics.FONT_MEDIUM, Fmt.duration(_nav.timerSec()), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        var g = _nav.state;
        var done = g != null ? (g.progress * 100).toNumber() : 0;
        dc.setColor(Colors.GREY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 0.7, Graphics.FONT_XTINY, "D+ " + _nav.ascent().toString() + " m · itinéraire " + done.toString() + " %",
                    Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        if (ok && !_nav.sim) {
            dc.drawText(cx, h * 0.82, Graphics.FONT_XTINY, "Synchro via Garmin Connect", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }
}

class SummaryDelegate extends WatchUi.BehaviorDelegate {
    function initialize() {
        BehaviorDelegate.initialize();
    }

    private function close() as Boolean {
        $.gNav = null;
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        return true;
    }

    function onBack() as Boolean { return close(); }
    function onSelect() as Boolean { return close(); }
    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        return evt.getKey() == WatchUi.KEY_ENTER ? close() : false;
    }
}
