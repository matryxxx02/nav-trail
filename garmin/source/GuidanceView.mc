import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.Time.Gregorian;
import Toybox.WatchUi;

//! Éléments communs aux pages de navigation.
module Overlay {
    function bannerHeight(h as Number) as Number {
        return (h * 0.3).toNumber();
    }

    //! Couleur de fond selon la situation (comme sur l'Apple Watch).
    function stateColor(g as GuideState?) as Number {
        if (g == null) { return Graphics.COLOR_BLACK; }
        if (g.arrived) { return Colors.GREEN; }
        if (g.offRoute) { return Colors.RED; }
        if (g.wrongWay) { return Colors.ORANGE; }
        var n = g.next;
        if (g.distToNext < 50 && n != null && n.m != M_ARRIVE) { return Colors.GREEN_DEEP; }
        return Graphics.COLOR_BLACK;
    }

    function far(g as GuideState) as Boolean {
        return g.distToNext > 1000;
    }

    //! Manœuvre à afficher (tout droit si le prochain virage est loin).
    function maneuverOf(g as GuideState) as Number {
        var n = g.next;
        if (n == null) { return M_STRAIGHT; }
        return far(g) ? M_STRAIGHT : n.m;
    }

    function instruction(g as GuideState) as String {
        if (g.arrived) { return "Arrivée !"; }
        if (g.offRoute) { return "Trace vers le " + Geo.cardinal(g.rejoinBearing); }
        if (g.wrongWay) { return "Fais demi-tour"; }
        var n = g.next;
        if (n == null) { return ""; }
        return far(g) ? "Tout droit" : n.text;
    }

    //! Icône de la situation (flèche de manœuvre, retour vers la trace, demi-tour…).
    function icon(dc as Graphics.Dc, g as GuideState, cx as Numeric, cy as Numeric, s as Numeric) as Void {
        if (g.arrived) {
            Draw.flag(dc, cx, cy, s);
        } else if (g.offRoute) {
            var h = g.heading;
            Draw.arrow(dc, cx, cy, s, g.rejoinBearing - (h == null ? 0 : h));
        } else if (g.wrongWay) {
            Draw.maneuver(dc, M_UTURN, cx, cy, s);
        } else {
            Draw.maneuver(dc, maneuverOf(g), cx, cy, s);
        }
    }

    //! Ligne d'état en haut : pause, message temporaire, simulation ou heure.
    function statusLine(dc as Graphics.Dc, nav as NavSession, y as Numeric, onDark as Boolean) as Void {
        var cx = dc.getWidth() / 2;
        var text, color = onDark ? Graphics.COLOR_WHITE : Graphics.COLOR_BLACK;
        var msg = nav.message();
        if (nav.status == ST_PAUSED) {
            text = "EN PAUSE";
            color = Colors.YELLOW;
        } else if (nav.status == ST_WAITING) {
            text = "RECHERCHE GPS";
            color = Colors.YELLOW;
        } else if (msg != null) {
            text = msg;
        } else {
            var t = Gregorian.info(Time.now(), Time.FORMAT_SHORT);
            text = t.hour.format("%02d") + ":" + t.min.format("%02d") + (nav.sim ? "  SIMU" : "");
        }
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, y, Graphics.FONT_XTINY, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    //! Bandeau d'instruction en haut des pages carte, façon GPS de voiture.
    function banner(dc as Graphics.Dc, nav as NavSession, bh as Number) as Void {
        var w = dc.getWidth();
        var g = nav.state;
        var bg = stateColor(g);
        dc.setColor(bg == Graphics.COLOR_BLACK ? 0x101010 : bg, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(0, 0, w, bh);
        statusLine(dc, nav, bh * 0.2, true);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        if (g == null) {
            dc.drawText(w / 2, bh * 0.62, Graphics.FONT_SMALL, "En attente du GPS", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }
        var s = bh * 0.48;
        var ix = w * 0.3;
        icon(dc, g, ix, bh * 0.63, s);
        var tx = ix + s * 0.75;
        var dist = g.offRoute ? g.distToRoute : g.distToNext;
        var label = g.arrived ? "Arrivée" : (g.wrongWay ? "Demi-tour" : Fmt.short(dist));
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(tx, bh * 0.52, Graphics.FONT_MEDIUM, label, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.drawText(tx, bh * 0.82, Graphics.FONT_XTINY, instruction(g), Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        if (!g.offRoute && !g.arrived && g.then != null && !far(g)) {
            // manœuvre enchaînée : petite flèche à droite
            Draw.maneuver(dc, (g.then as Turn).m, w * 0.82, bh * 0.58, s * 0.5);
        }
    }

    //! Pastille en bas : échelle et distance restante.
    function footer(dc as Graphics.Dc, nav as NavSession, dark as Boolean) as Void {
        var w = dc.getWidth(), h = dc.getHeight();
        var g = nav.state;
        var text = nav.radius().toString() + " m";
        if (g != null) { text += "  ·  " + Fmt.km(g.remaining) + " km"; }
        var font = Graphics.FONT_XTINY;
        var tw = dc.getTextWidthInPixels(text, font) + 16, th = dc.getFontHeight(font) + 2;
        var y = (h * 0.9).toNumber() - th / 2;
        dc.setColor(dark ? 0x333333 : Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(w / 2 - tw / 2, y, tw, th, th / 2);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(w / 2, y + th / 2, font, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    //! Anneau de progression sur le pourtour (écrans ronds).
    function progressRing(dc as Graphics.Dc, progress as Float) as Void {
        if (!Draw.isRound()) { return; }
        var w = dc.getWidth(), h = dc.getHeight();
        var pen = w / 45;
        if (pen < 4) { pen = 4; }
        var r = w / 2 - pen / 2 - 1;
        dc.setPenWidth(pen);
        dc.setColor(0x3A3A3A, Graphics.COLOR_TRANSPARENT);
        dc.drawCircle(w / 2, h / 2, r);
        var p = progress > 1 ? 1.0 : progress;
        if (p > 0.005) {
            dc.setColor(Colors.GREEN, Graphics.COLOR_TRANSPARENT);
            var end = Geo.norm360(90 - p * 360);
            if (p >= 0.999) { dc.drawCircle(w / 2, h / 2, r); }
            else { dc.drawArc(w / 2, h / 2, r, Graphics.ARC_CLOCKWISE, 90, end); }
        }
    }
}

//! Page 1 : grande instruction (flèche, distance, consigne).
class GuidanceView extends WatchUi.View {
    function initialize() {
        View.initialize();
    }

    function onShow() as Void { ($.gNav as NavSession).navVisible = true; }
    function onHide() as Void { if ($.gNav != null) { ($.gNav as NavSession).navVisible = false; } }

    function onUpdate(dc as Graphics.Dc) as Void {
        var nav = $.gNav as NavSession;
        var g = nav.state;
        var w = dc.getWidth(), h = dc.getHeight(), cx = w / 2;
        dc.setColor(Graphics.COLOR_WHITE, Overlay.stateColor(g));
        dc.clear();
        Draw.antialias(dc);
        Overlay.statusLine(dc, nav, h * 0.11, true);

        if (g == null) {
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.42, Graphics.FONT_MEDIUM, "Recherche GPS...", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(cx, h * 0.58, Graphics.FONT_XTINY, "Reste immobile, à découvert", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(cx, h * 0.72, Graphics.FONT_XTINY, nav.track.name + " · " + Fmt.km(nav.track.total) + " km", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }

        if (!g.offRoute && !g.arrived) { Overlay.progressRing(dc, g.progress); }
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        var s = h * 0.3;
        Overlay.icon(dc, g, cx, h * 0.33, s);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);

        if (g.arrived) {
            dc.drawText(cx, h * 0.62, Graphics.FONT_LARGE, "Arrivée !", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(cx, h * 0.76, Graphics.FONT_XTINY, Fmt.km(nav.distance()) + " km · " + Fmt.duration(nav.timerSec()), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }
        if (g.wrongWay && !g.offRoute) {
            dc.drawText(cx, h * 0.62, Graphics.FONT_LARGE, "Mauvais sens", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(cx, h * 0.76, Graphics.FONT_SMALL, "Fais demi-tour", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }

        var dist = g.offRoute ? g.distToRoute : g.distToNext;
        var parts = Fmt.shortParts(dist);
        var font = Draw.numFont(parts[0], Graphics.FONT_NUMBER_MEDIUM, Graphics.FONT_LARGE);
        Draw.valueUnit(dc, cx, h * 0.6, parts[0], parts[1], font, Graphics.FONT_SMALL);

        if (g.offRoute) {
            dc.drawText(cx, h * 0.745, Graphics.FONT_SMALL, "HORS ITINÉRAIRE", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(cx, h * 0.85, Graphics.FONT_XTINY, Overlay.instruction(g), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            return;
        }

        dc.drawText(cx, h * 0.745, Graphics.FONT_SMALL, Overlay.instruction(g), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        var then = g.then;
        if (then != null && !Overlay.far(g) && then.m != M_ARRIVE) {
            // « puis » + petite flèche de la manœuvre enchaînée
            var font2 = Graphics.FONT_XTINY;
            var th = dc.getFontHeight(font2);
            var tw = dc.getTextWidthInPixels("puis", font2);
            var pw = tw + th + 22, py = (h * 0.855).toNumber() - th / 2 - 2;
            dc.setColor(0x505050, Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(cx - pw / 2, py, pw, th + 4, (th + 4) / 2);
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx - pw / 2 + 8, py + (th + 4) / 2, font2, "puis", Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
            Draw.maneuver(dc, then.m, cx + pw / 2 - 8 - th / 2, py + (th + 4) / 2, th * 0.9);
        } else {
            dc.setColor(0xBBBBBB, Graphics.COLOR_TRANSPARENT);
            dc.drawText(cx, h * 0.855, Graphics.FONT_XTINY, "Reste " + Fmt.km(g.remaining) + " km", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }
}
