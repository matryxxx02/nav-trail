import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;

enum {
    M_STRAIGHT,
    M_SLIGHT_LEFT,
    M_LEFT,
    M_SHARP_LEFT,
    M_SLIGHT_RIGHT,
    M_RIGHT,
    M_SHARP_RIGHT,
    M_UTURN,
    M_ARRIVE
}

//! Altitude absente dans le format compact.
const NO_ELE = -999999;

class Turn {
    var index as Number;
    //! distance depuis le départ (m)
    var d as Float;
    var x as Float;
    var y as Float;
    var m as Number;
    var text as String;

    function initialize(index as Number, d as Float, x as Float, y as Float, m as Number, text as String) {
        self.index = index;
        self.d = d;
        self.x = x;
        self.y = y;
        self.m = m;
        self.text = text;
    }

    function isRight() as Boolean { return m == M_SLIGHT_RIGHT || m == M_RIGHT || m == M_SHARP_RIGHT; }
    function isLeft() as Boolean { return m == M_SLIGHT_LEFT || m == M_LEFT || m == M_SHARP_LEFT; }
}

//! Trace enrichie : distances cumulées, altitude lissée, D+ et changements de direction.
//! Portage de `Track.swift` (TrailNavKit), dans le plan local en mètres.
class Track {
    var name as String;
    var n as Number = 0;
    var xs as Array<Float>;
    var ys as Array<Float>;
    //! distance cumulée depuis le départ (m)
    var ds as Array<Float>;
    var es as Array<Float?>;
    var total as Float = 0.0;
    var gain as Float = 0.0;
    var loss as Float = 0.0;
    var gainAt as Array<Float>;
    var hasEle as Boolean = false;
    var turns as Array<Turn>;

    private var _lat0 as Double;
    private var _lon0 as Double;
    private var _kx as Double;
    private var _ky as Double;

    //! `pts` : [latitude × 1e6, longitude × 1e6, altitude en dm (NO_ELE si absente), ...]
    function initialize(name as String, pts as Array<Number>) {
        self.name = name;
        xs = [] as Array<Float>;
        ys = [] as Array<Float>;
        ds = [] as Array<Float>;
        es = [] as Array<Float?>;
        gainAt = [] as Array<Float>;
        turns = [] as Array<Turn>;
        _lat0 = pts[0] / 1000000.0d;
        _lon0 = pts[1] / 1000000.0d;
        _ky = Geo.EARTH * Geo.RAD;
        _kx = _ky * Math.cos(_lat0 * Geo.RAD);

        var raw = [] as Array<Float?>;
        var d = 0.0, px = 0.0, py = 0.0;
        for (var i = 0; i + 2 < pts.size(); i += 3) {
            var x = ((pts[i + 1] / 1000000.0d - _lon0) * _kx).toFloat();
            var y = ((pts[i] / 1000000.0d - _lat0) * _ky).toFloat();
            if (xs.size() > 0) {
                var seg = Geo.dist(x - px, y - py);
                // points confondus : inutiles et gênants pour les caps
                if (seg < 0.5) { continue; }
                d += seg;
            }
            xs.add(x);
            ys.add(y);
            ds.add(d);
            raw.add(pts[i + 2] == NO_ELE ? null : pts[i + 2] / 10.0);
            px = x;
            py = y;
        }
        n = xs.size();
        total = d;
        es = smooth(raw);
        elevation();
        detectTurns();
    }

    // MARK: Projection

    function project(lat as Double, lon as Double) as Array<Float> {
        return [((lon - _lon0) * _kx).toFloat(), ((lat - _lat0) * _ky).toFloat()];
    }

    function location(x as Numeric, y as Numeric) as Position.Location {
        return new Position.Location({
            :latitude => _lat0 + y / _ky,
            :longitude => _lon0 + x / _kx,
            :format => :degrees
        });
    }

    // MARK: Altitude

    private function smooth(eles as Array<Float?>) as Array<Float?> {
        for (var i = 0; i < eles.size(); i++) {
            if (eles[i] == null) { return eles; }
        }
        var k = 3;
        var out = [] as Array<Float?>;
        for (var i = 0; i < eles.size(); i++) {
            var lo = i - k < 0 ? 0 : i - k;
            var hi = i + k > eles.size() - 1 ? eles.size() - 1 : i + k;
            var s = 0.0;
            for (var j = lo; j <= hi; j++) { s += eles[j] as Float; }
            out.add(s / (hi - lo + 1));
        }
        return out;
    }

    //! D+ / D- avec hystérésis de 3 m pour filtrer le bruit altimétrique.
    private function elevation() as Void {
        gainAt = new [n] as Array<Float>;
        var ref = null as Float?;
        var count = 0;
        for (var i = 0; i < n; i++) {
            var e = es[i];
            if (e != null) {
                count++;
                if (ref == null) {
                    ref = e;
                } else {
                    var diff = e - ref;
                    if (diff >= 3 || diff <= -3) {
                        if (diff > 0) { gain += diff; } else { loss -= diff; }
                        ref = e;
                    }
                }
            }
            gainAt[i] = gain;
        }
        hasEle = count >= 2;
    }

    // MARK: Virages

    //! Angle entre le cap 30 m avant et 30 m après chaque point ; maxima locaux > 35°.
    private function detectTurns() as Void {
        var w = 30.0, threshold = 35.0, suppress = 40.0;
        var delta = new [n] as Array<Float>;
        for (var i = 0; i < n; i++) { delta[i] = 0.0; }
        var a = 0, b = 0;
        for (var i = 1; i < n - 1; i++) {
            while (a < i - 1 && ds[i] - ds[a + 1] >= w) { a++; }
            if (b <= i) { b = i + 1; }
            while (b < n - 1 && ds[b] - ds[i] < w) { b++; }
            if (ds[i] - ds[a] < w * 0.5 || ds[b] - ds[i] < w * 0.5) { continue; }
            var before = Geo.bearing(xs[i] - xs[a], ys[i] - ys[a]);
            var after = Geo.bearing(xs[b] - xs[i], ys[b] - ys[i]);
            delta[i] = Geo.angleDiff(before, after);
        }
        for (var i = 1; i < n - 1; i++) {
            var v = delta[i].abs();
            if (v < threshold || ds[i] < 15 || total - ds[i] < 15) { continue; }
            var isMax = true;
            var j = i - 1;
            while (j >= 0 && ds[i] - ds[j] <= suppress) {
                if (delta[j].abs() > v) { isMax = false; break; }
                j--;
            }
            j = i + 1;
            while (isMax && j < n && ds[j] - ds[i] <= suppress) {
                if (delta[j].abs() >= v) { isMax = false; }
                j++;
            }
            if (isMax) {
                var t = describe(delta[i]);
                turns.add(new Turn(i, ds[i], xs[i], ys[i], t[0] as Number, t[1] as String));
            }
        }
        if (n > 0) {
            turns.add(new Turn(n - 1, total, xs[n - 1], ys[n - 1], M_ARRIVE, "Arrivée"));
        }
    }

    private function describe(delta as Float) as Array {
        var right = delta > 0, v = delta.abs();
        var side = right ? "droite" : "gauche";
        if (v >= 150) { return [M_UTURN, "Faire demi-tour"]; }
        if (v >= 110) { return [right ? M_SHARP_RIGHT : M_SHARP_LEFT, "Virage serré à " + side]; }
        if (v >= 60) { return [right ? M_RIGHT : M_LEFT, "Tourner à " + side]; }
        return [right ? M_SLIGHT_RIGHT : M_SLIGHT_LEFT, "Légèrement à " + side];
    }

    // MARK: Interpolation

    //! Point interpolé à la distance `d` : [index, x, y, altitude ou null].
    function pointAt(d as Numeric) as Array {
        if (n < 2) { return [0, n > 0 ? xs[0] : 0.0, n > 0 ? ys[0] : 0.0, n > 0 ? es[0] : null]; }
        if (d < 0) { d = 0.0; }
        if (d > total) { d = total; }
        var lo = 0, hi = n - 1;
        while (hi - lo > 1) {
            var m = (lo + hi) / 2;
            if (ds[m] <= d) { lo = m; } else { hi = m; }
        }
        var l = ds[hi] - ds[lo];
        var u = l > 0 ? (d - ds[lo]) / l : 0.0;
        var ea = es[lo], eb = es[hi];
        var ele = (ea != null && eb != null) ? ea + u * (eb - ea) : null;
        return [lo, xs[lo] + u * (xs[hi] - xs[lo]), ys[lo] + u * (ys[hi] - ys[lo]), ele];
    }
}
