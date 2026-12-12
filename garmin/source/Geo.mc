import Toybox.Lang;
import Toybox.Math;

//! Géométrie dans le plan local de la trace (mètres, x vers l'est, y vers le nord).
//! Les points sont projetés une fois pour toutes (équirectangulaire autour du départ) :
//! l'erreur est négligeable sur quelques dizaines de kilomètres et tout reste en Float.
module Geo {
    const EARTH = 6371000.0d;
    const RAD = 0.017453292519943295d;

    function dist(dx as Numeric, dy as Numeric) as Float {
        return Math.sqrt(dx * dx + dy * dy).toFloat();
    }

    function norm360(a as Numeric) as Float {
        var f = a.toFloat();
        while (f < 0) { f += 360.0; }
        while (f >= 360.0) { f -= 360.0; }
        return f;
    }

    //! Cap en degrés [0, 360[ d'un déplacement (dx vers l'est, dy vers le nord).
    function bearing(dx as Numeric, dy as Numeric) as Float {
        return norm360(Math.toDegrees(Math.atan2(dx, dy)));
    }

    //! Différence signée b - a dans [-180, 180[ (positif = vers la droite).
    function angleDiff(a as Numeric, b as Numeric) as Float {
        return norm360(b - a + 180.0) - 180.0;
    }

    function cardinal(b as Numeric) as String {
        var names = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
        return names[(norm360(b) / 45.0 + 0.5).toNumber() % 8];
    }
}

//! Formats français, identiques à l'app web et à l'Apple Watch.
module Fmt {
    function comma(s as String) as String {
        var i = s.find(".");
        if (i == null) { return s; }
        return s.substring(0, i) + "," + s.substring(i + 1, s.length());
    }

    function km(m as Numeric) as String {
        return comma((m / 1000.0).format(m < 10000 ? "%.2f" : "%.1f"));
    }

    //! Distance de guidage en deux morceaux : ["350", "m"], ["1,2", "km"].
    function shortParts(m as Numeric) as Array<String> {
        if (m >= 1000) { return [comma((m / 1000.0).format("%.1f")), "km"]; }
        if (m >= 100) { return [((m / 10.0 + 0.5).toNumber() * 10).toString(), "m"]; }
        var v = (m / 5.0 + 0.5).toNumber() * 5;
        return [(v < 0 ? 0 : v).toString(), "m"];
    }

    function short(m as Numeric) as String {
        var p = shortParts(m);
        return p[0] + " " + p[1];
    }

    function duration(s as Numeric) as String {
        var t = s.toNumber();
        if (t < 0) { t = 0; }
        var h = t / 3600, mn = (t % 3600) / 60, sec = t % 60;
        if (h > 0) { return h.toString() + ":" + mn.format("%02d") + ":" + sec.format("%02d"); }
        return mn.toString() + ":" + sec.format("%02d");
    }

    //! Allure min/km depuis une vitesse en m/s.
    function pace(mps as Numeric?) as String {
        if (mps == null || mps < 0.3) { return "-:--"; }
        var spk = 1000.0 / mps;
        if (spk > 59 * 60) { return "-:--"; }
        var mn = (spk / 60).toNumber();
        var sec = (spk - mn * 60 + 0.5).toNumber();
        if (sec > 59) { sec = 59; }
        return mn.toString() + ":" + sec.format("%02d");
    }

    function speed(mps as Numeric?) as String {
        return comma(((mps == null ? 0 : mps) * 3.6).format("%.1f"));
    }
}
