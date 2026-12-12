import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Test;
import Toybox.WatchUi;

// Tests unitaires (compilés seulement avec `monkeyc -t`, voir le README).

(:test)
function trackDemo(logger as Logger) as Boolean {
    var t = Routes.demo();
    logger.debug("points " + t.n + ", " + t.total.toNumber() + " m, D+ " + t.gain.toNumber() + ", virages " + t.turns.size());
    Test.assert(t.n > 100);
    Test.assert(t.total > 1000);
    Test.assert(t.turns.size() >= 2);
    Test.assertEqual(t.turns[t.turns.size() - 1].m, M_ARRIVE);
    return true;
}

//! Parcours complet à 3 m/s : jamais hors trace, progression croissante, arrivée.
(:test)
function guideFollowsTrack(logger as Logger) as Boolean {
    var t = Routes.demo();
    var guide = new Guide(t, 40.0);
    var announcer = new Announcer();
    var last = -1.0, early = 0, now = 0;
    var g = null;
    for (var d = 0.0; d <= t.total + 3; d += 3.0) {
        var p = t.pointAt(d);
        g = guide.update(p[1] as Float, p[2] as Float, null, 3.0);
        Test.assert(!g.offRoute);
        Test.assert(!g.wrongWay);
        Test.assert(g.along >= last - 0.5);
        last = g.along;
        var c = announcer.update(g, 3.0);
        if (c != null && c[0] == CUE_EARLY) { early++; }
        if (c != null && c[0] == CUE_NOW) { now++; }
    }
    logger.debug("annonces anticipées " + early + ", au virage " + now);
    Test.assert(g != null && (g as GuideState).arrived);
    Test.assert(now >= 1);
    return true;
}

//! À 100 m de la trace : hors itinéraire, et le cap de retour pointe vers elle.
(:test)
function guideOffRoute(logger as Logger) as Boolean {
    var t = Routes.demo();
    var guide = new Guide(t, 40.0);
    var p = t.pointAt(500);
    guide.update(p[1] as Float, p[2] as Float, null, 3.0);
    var g = guide.update((p[1] as Float) + 100, p[2] as Float, null, 3.0);
    logger.debug("écart " + g.distToRoute.toNumber() + " m, cap retour " + g.rejoinBearing.toNumber());
    Test.assert(g.offRoute);
    Test.assert(g.distToRoute > 60);
    // la trace est à l'ouest : cap entre 180 et 360
    Test.assert(g.rejoinBearing > 180 && g.rejoinBearing < 360);
    return true;
}

//! Demi-tour : marcher à contresens déclenche l'alerte au bout de 3 mesures.
(:test)
function guideWrongWay(logger as Logger) as Boolean {
    var t = Routes.demo();
    var guide = new Guide(t, 40.0);
    var seen = 0;
    // portion rectiligne de la démo (le cap de la trace y est constant)
    for (var d = 800.0; d >= 720; d -= 5.0) {
        var p = t.pointAt(d);
        var g = guide.update(p[1] as Float, p[2] as Float, null, 2.0);
        if (g.wrongWay) { seen++; }
    }
    logger.debug("mesures en alerte : " + seen);
    Test.assert(seen >= 10);
    return true;
}

//! Chaque page se dessine sans erreur ni dépassement de temps (chien de garde).
(:test)
function viewsDraw(logger as Logger) as Boolean {
    var nav = new NavSession(Routes.demo(), SPORT_TRAIL, true);
    $.gNav = nav;
    var w = System.getDeviceSettings().screenWidth, h = System.getDeviceSettings().screenHeight;
    var ref = Graphics.createBufferedBitmap({:width => w, :height => h});
    var dc = (ref.get() as Graphics.BufferedBitmap).getDc();
    var map = new VectorMapView();
    var views = [new GuidanceView(), map, new StatsView()] as Array<WatchUi.View>;
    // avant le GPS, puis en route, hors trace et à chaque zoom
    for (var step = 0; step < 4; step++) {
        if (step == 1) { nav.tick(); nav.tick(); nav.tick(); }
        for (var z = 0; z < 3; z++) {
            for (var i = 0; i < views.size(); i++) {
                var t0 = System.getTimer();
                views[i].onUpdate(dc);
                if (i == 1) {
                    // la carte se dessine en plusieurs étapes : on les enchaîne ici
                    map.renderNow();
                    views[i].onUpdate(dc);
                }
                var ms = System.getTimer() - t0;
                if (i == 1) { logger.debug("carte, étape " + step + ", zoom " + nav.radius() + " m : " + ms + " ms"); }
            }
            nav.cycleZoom();
        }
        if (step == 2) {
            for (var k = 0; k < 60; k++) { nav.tick(); }
        }
    }
    var st = System.getSystemStats();
    logger.debug("mémoire : " + (st.usedMemory / 1024) + " Ko utilisés sur " + (st.totalMemory / 1024) + " Ko");
    // la Forerunner 255 donne 512 Ko aux apps
    Test.assert(st.usedMemory < 400 * 1024);
    nav.finish(false);
    $.gNav = null;
    return true;
}
