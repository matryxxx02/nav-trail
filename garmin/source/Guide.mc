import Toybox.Lang;

class GuideState {
    var along as Float = 0.0;
    var distToRoute as Float = 0.0;
    var offRoute as Boolean = false;
    //! point le plus proche sur la trace
    var nearX as Float = 0.0;
    var nearY as Float = 0.0;
    //! cap de la trace à la position courante
    var routeBearing as Float = 0.0;
    //! cap à suivre pour rejoindre la trace
    var rejoinBearing as Float = 0.0;
    //! cap de déplacement estimé (GPS ou mouvement)
    var heading as Float? = null;
    var next as Turn? = null;
    var distToNext as Float = 0.0;
    //! manœuvre enchaînée (< 80 m après la suivante)
    var then as Turn? = null;
    var remaining as Float = 0.0;
    var remainingGain as Float = 0.0;
    var progress as Float = 0.0;
    var wrongWay as Boolean = false;
    var arrived as Boolean = false;

    function initialize() {}
}

//! Guidage le long d'une trace. Conserve la dernière position projetée pour gérer
//! les boucles et les allers-retours (on privilégie la continuité de la progression).
//! Portage de `Guide.swift` (TrailNavKit).
class Guide {
    var track as Track;
    var offRouteThreshold as Float;

    private var _lastIdx as Number = 0;
    private var _lastAlong as Float = 0.0;
    private var _wrongWayCount as Number = 0;
    private var _moveX as Float? = null;
    private var _moveY as Float? = null;
    private var _moveBearing as Float? = null;
    private var _arrivedOnce as Boolean = false;

    function initialize(track as Track, offRouteThreshold as Float) {
        self.track = track;
        self.offRouteThreshold = offRouteThreshold;
    }

    //! [distance, index du segment, abscisse, x, y]
    private function project(px as Float, py as Float, from as Number, to as Number) as Array {
        var t = track;
        var best = [1.0e9, 0, 0.0, px, py];
        var bestScore = 1.0e9;
        var start = from < 0 ? 0 : from;
        var end = to > t.n - 1 ? t.n - 1 : to;
        for (var i = start; i < end; i++) {
            var x1 = t.xs[i] - px, y1 = t.ys[i] - py;
            var dx = t.xs[i + 1] - t.xs[i], dy = t.ys[i + 1] - t.ys[i];
            var l2 = dx * dx + dy * dy;
            var u = l2 > 0 ? -(x1 * dx + y1 * dy) / l2 : 0.0;
            if (u < 0) { u = 0.0; } else if (u > 1) { u = 1.0; }
            var d = Geo.dist(x1 + u * dx, y1 + u * dy);
            var along = t.ds[i] + u * (t.ds[i + 1] - t.ds[i]);
            // légère pénalité pour les portions éloignées de la progression (allers-retours)
            var jump = (along - _lastAlong).abs() - 300;
            var score = d + (jump > 0 ? jump * 0.02 : 0.0);
            if (score < bestScore) {
                bestScore = score;
                best = [d, i, along, t.xs[i] + u * dx, t.ys[i] + u * dy];
            }
        }
        return best;
    }

    //! `course` : cap GPS en degrés (ou null), `speed` en m/s (ou null).
    function update(px as Float, py as Float, course as Float?, speed as Float?) as GuideState {
        var t = track;
        var pr = project(px, py, _lastIdx - 40, _lastIdx + 400);
        if ((pr[0] as Float) > offRouteThreshold) {
            var g = project(px, py, 0, t.n);
            if ((g[0] as Float) < (pr[0] as Float) - 5) { pr = g; }
        }
        var dist = pr[0] as Float;
        var prAlong = pr[2] as Float;
        var offRoute = dist > offRouteThreshold;
        if (!offRoute) {
            _lastIdx = pr[1] as Number;
            _lastAlong = prAlong;
        }
        var along = offRoute ? _lastAlong : prAlong;

        // Cap : GPS si fiable, sinon calculé sur 12 m de déplacement
        var mx = _moveX, my = _moveY;
        if (mx == null || my == null) {
            _moveX = px;
            _moveY = py;
        } else if (Geo.dist(px - mx, py - my) >= 12) {
            _moveBearing = Geo.bearing(px - mx, py - my);
            _moveX = px;
            _moveY = py;
        }
        var heading = (course != null && speed != null && speed > 1) ? course : _moveBearing;

        var ahead = t.pointAt(prAlong + 15 > t.total ? t.total : prAlong + 15);
        var behind = t.pointAt(prAlong - 5 < 0 ? 0 : prAlong - 5);
        var routeBearing = Geo.bearing((ahead[1] as Float) - (behind[1] as Float), (ahead[2] as Float) - (behind[2] as Float));

        if (!offRoute && heading != null && (speed == null || speed > 0.6) && Geo.angleDiff(heading, routeBearing).abs() > 140) {
            _wrongWayCount++;
        } else {
            _wrongWayCount = 0;
        }

        var s = new GuideState();
        var idx = -1;
        for (var i = 0; i < t.turns.size(); i++) {
            if (t.turns[i].d > along + 8) { idx = i; break; }
        }
        if (idx >= 0) {
            s.next = t.turns[idx];
            s.distToNext = t.turns[idx].d - along;
            if (idx + 1 < t.turns.size() && t.turns[idx + 1].d - t.turns[idx].d < 80) { s.then = t.turns[idx + 1]; }
        }
        var remaining = t.total - along;
        if (remaining < 0) { remaining = 0.0; }
        if (!offRoute && remaining < 30) { _arrivedOnce = true; }
        var gi = t.pointAt(along)[0] as Number;
        var gainHere = gi < t.gainAt.size() ? t.gainAt[gi] : 0.0;

        s.along = along;
        s.distToRoute = dist;
        s.offRoute = offRoute;
        s.nearX = pr[3] as Float;
        s.nearY = pr[4] as Float;
        s.routeBearing = routeBearing;
        s.rejoinBearing = Geo.bearing(s.nearX - px, s.nearY - py);
        s.heading = heading != null ? heading : (offRoute ? null : routeBearing);
        s.remaining = remaining;
        s.remainingGain = t.gain - gainHere > 0 ? t.gain - gainHere : 0.0;
        s.progress = t.total > 0 ? along / t.total : 0.0;
        s.wrongWay = _wrongWayCount >= 3;
        s.arrived = _arrivedOnce;
        return s;
    }
}

enum { CUE_EARLY, CUE_NOW, CUE_OFF_ROUTE, CUE_BACK_ON_ROUTE, CUE_WRONG_WAY, CUE_ARRIVED }

//! Décide quand signaler quoi (portage de `Announcer.swift`).
//! Renvoie [type, virage ou null, virage suivant ou null].
class Announcer {
    private var _said as Dictionary<String, Boolean>;
    private var _off as Boolean = false;
    private var _wrong as Boolean = false;
    private var _arrived as Boolean = false;

    function initialize() {
        _said = {} as Dictionary<String, Boolean>;
    }

    function update(g as GuideState, speed as Float) as Array? {
        if (g.arrived && !_arrived) {
            _arrived = true;
            return [CUE_ARRIVED, null, null];
        }
        if (g.offRoute != _off) {
            _off = g.offRoute;
            return [_off ? CUE_OFF_ROUTE : CUE_BACK_ON_ROUTE, null, null];
        }
        if (g.offRoute) { return null; }
        if (g.wrongWay != _wrong) {
            _wrong = g.wrongWay;
            return _wrong ? [CUE_WRONG_WAY, null, null] : null;
        }
        var n = g.next;
        if (n == null || n.m == M_ARRIVE) { return null; }
        // annonce anticipée ~45 s avant (entre 120 et 400 m), puis au moment du virage
        var early = speed * 45;
        if (early < 120) { early = 120.0; } else if (early > 400) { early = 400.0; }
        var now = speed * 8;
        if (now < 25) { now = 25.0; }
        var key = n.index.toString();
        if (g.distToNext <= now && !_said.hasKey(key + "now")) {
            _said[key + "now"] = true;
            _said[key + "early"] = true;
            return [CUE_NOW, n, g.then];
        }
        if (g.distToNext <= early && g.distToNext > now * 2 && !_said.hasKey(key + "early")) {
            _said[key + "early"] = true;
            return [CUE_EARLY, n, null];
        }
        return null;
    }
}
