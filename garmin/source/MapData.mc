import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;

// types d'éléments, dans l'ordre de dessin (voir scripts/build_map.py)
enum { F_FOREST, F_WATER, F_STREAM, F_RIVER, F_ROAD_MAJOR, F_ROAD_MINOR, F_TRACK, F_PATH, F_LIFT }

//! Travail maximal par appel : la Forerunner 255 coupe tout appel de plus de 120 000
//! instructions (chien de garde). La carte se dessine donc en plusieurs appels de ce
//! nombre de points au plus (un élément sauté compte pour un quart de point).
const MAP_CHUNK = 600;

//! Un niveau de détail de la carte, préparé par scripts/build_map.py : rien n'est
//! parcouru au chargement, et une grille ne fait visiter que les éléments visibles.
//! Le dessin se fait par étapes (begin, puis scan et drawSome jusqu'à ce qu'ils
//! renvoient true) pour rester sous la limite du chien de garde.
class MapLayer {
    //! [type, n, x1, y1, …, xn, yn, type, n, …] en mètres, triés par ordre de dessin
    private var _f as Array<Number>;
    //! début de chaque élément dans _f
    private var _start as Array<Number>;
    private var _cell as Number;
    private var _x0 as Number;
    private var _y0 as Number;
    private var _cols as Number;
    private var _rows as Number;
    //! éléments qui touchent chaque case
    private var _cells as Array<Array<Number>>;
    //! dernier dessin où chaque élément est visible
    private var _seen as Array<Number?>;
    private var _frame as Number = 0;

    // dessin en cours
    private var _c0 as Number = 0;
    private var _c1 as Number = -1;
    private var _r1 as Number = -1;
    private var _row as Number = 0;
    private var _e as Number = 0;
    private var _hi as Number = -1;

    function initialize(d as Dictionary) {
        _f = d["f"] as Array<Number>;
        _start = d["s"] as Array<Number>;
        var g = d["g"] as Array<Number>;
        _cell = g[0];
        _x0 = g[1];
        _y0 = g[2];
        _cols = g[3];
        _rows = g[4];
        _cells = d["c"] as Array<Array<Number>>;
        _seen = new [_start.size()] as Array<Number?>;
    }

    //! Prépare un dessin de ce qui touche le carré de demi-côté `reach` autour de (cx, cy).
    function begin(cx as Float, cy as Float, reach as Float) as Void {
        _frame++;
        _c0 = ((cx - reach - _x0) / _cell).toNumber();
        _c1 = ((cx + reach - _x0) / _cell).toNumber();
        _row = ((cy - reach - _y0) / _cell).toNumber();
        _r1 = ((cy + reach - _y0) / _cell).toNumber();
        if (_c0 < 0) { _c0 = 0; }
        if (_row < 0) { _row = 0; }
        if (_c1 > _cols - 1) { _c1 = _cols - 1; }
        if (_r1 > _rows - 1) { _r1 = _rows - 1; }
        _e = _start.size();
        _hi = -1;
    }

    //! Marque les éléments des cases visibles, quelques lignes de cases par appel.
    //! Renvoie true quand toutes les cases sont vues.
    function scan() as Boolean {
        var frame = _frame, work = 0;
        while (_row <= _r1) {
            if (work > MAP_CHUNK * 3) { return false; }
            for (var c = _c0; c <= _c1; c++) {
                var list = _cells[_row * _cols + c];
                for (var j = 0; j < list.size(); j++) {
                    var e = list[j];
                    _seen[e] = frame;
                    if (e < _e) { _e = e; }
                    if (e > _hi) { _hi = e; }
                }
                work += list.size();
            }
            _row++;
        }
        return true;
    }

    //! Dessine les éléments marqués, MAP_CHUNK points au plus par appel.
    //! Écran = (a, b) + (x × kc + y × ks, x × ks − y × kc). Renvoie true à la fin.
    function drawSome(dc as Graphics.Dc, a as Float, b as Float, kc as Float, ks as Float, unit as Float) as Boolean {
        var f = _f;
        var frame = _frame;
        var kind = -1, fill = false, work = 0;
        var e = _e;
        for (; e <= _hi; e++) {
            if (work >= MAP_CHUNK * 4) { break; }
            if (_seen[e] != frame) { work++; continue; }
            var i = _start[e];
            var t = f[i];
            if (t != kind) {
                kind = t;
                fill = t == F_FOREST || t == F_WATER;
                style(dc, t, unit);
            }
            var n = f[i + 1];
            work += 4 * n;
            var j = i + 2, end = i + 2 + 2 * n;
            if (fill) {
                var poly = new [n] as Array<[Numeric, Numeric]>;
                var p = 0;
                while (j < end) {
                    var x = f[j], y = f[j + 1];
                    poly[p] = [a + x * kc + y * ks, b + x * ks - y * kc];
                    p++;
                    j += 2;
                }
                dc.fillPolygon(poly);
            } else {
                var x = f[j], y = f[j + 1];
                var lx = a + x * kc + y * ks, ly = b + x * ks - y * kc;
                j += 2;
                while (j < end) {
                    x = f[j];
                    y = f[j + 1];
                    var sx = a + x * kc + y * ks, sy = b + x * ks - y * kc;
                    dc.drawLine(lx, ly, sx, sy);
                    lx = sx;
                    ly = sy;
                    j += 2;
                }
            }
        }
        _e = e;
        return e > _hi;
    }

    //! Style façon carte topo, lisible sur les 64 couleurs des écrans MIP.
    private function style(dc as Graphics.Dc, t as Number, unit as Float) as Void {
        var color = 0x000000, width = 2.0;
        if (t == F_FOREST) { color = 0xAAFFAA; }
        else if (t == F_WATER) { color = 0x55AAFF; }
        else if (t == F_STREAM) { color = 0x0055FF; width = 1.5; }
        else if (t == F_RIVER) { color = 0x0055FF; width = 4.0; }
        else if (t == F_ROAD_MAJOR) { color = 0xFFAA00; width = 5.0; }
        else if (t == F_ROAD_MINOR) { color = 0xAAAAAA; width = 3.0; }
        else if (t == F_TRACK) { color = 0xAA5500; width = 2.0; }
        else if (t == F_PATH) { color = 0x000000; width = 2.0; }
        else if (t == F_LIFT) { color = 0x555555; width = 1.0; }
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        var pw = (width * unit + 0.5).toNumber();
        dc.setPenWidth(pw < 1 ? 1 : pw);
    }
}

//! Carte vectorielle embarquée (OpenStreetMap) pour les montres sans cartes Garmin,
//! dans le repère plan de la trace : détaillée jusqu'à 300 m, allégée au-delà.
//! Dessinée par MapRenderer (VectorMapView.mc).
class MapData {
    private var _fine as MapLayer;
    private var _coarse as MapLayer;

    function initialize(d as Dictionary) {
        _fine = new MapLayer(d["fine"] as Dictionary);
        _coarse = new MapLayer(d["coarse"] as Dictionary);
    }

    function layer(radius as Number) as MapLayer {
        return radius > 400 ? _coarse : _fine;
    }
}
