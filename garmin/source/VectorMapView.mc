import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.WatchUi;

//! Carte embarquée orientée selon ta direction : sentiers, routes, eau et forêts
//! (OpenStreetMap, voir MapData.mc) sous la trace. Sans données de carte, la trace
//! seule sur fond sombre. Disponible sur toutes les montres ; c'est la carte de la
//! Forerunner 255. Portage de `TrackView.swift` (mode suivi).
//!
//! La carte et la trace sont dessinées par MapRenderer dans une image tampon, en
//! plusieurs étapes (une par rafraîchissement) ; onUpdate copie la dernière image
//! terminée et ajoute la flèche et le texte.
class VectorMapView extends WatchUi.View {
    private var _renderer as MapRenderer? = null;

    function initialize() {
        View.initialize();
    }

    function onShow() as Void { ($.gNav as NavSession).navVisible = true; }
    function onHide() as Void { if ($.gNav != null) { ($.gNav as NavSession).navVisible = false; } }

    function onUpdate(dc as Graphics.Dc) as Void {
        var nav = $.gNav as NavSession;
        var map = nav.map;
        var w = dc.getWidth(), h = dc.getHeight();
        if (_renderer == null) { _renderer = new MapRenderer(w, h); }
        var r = _renderer as MapRenderer;
        r.request(nav);
        r.work();

        var img = r.image();
        if (img != null) {
            dc.drawBitmap(0, 0, img);
        } else {
            dc.setColor(Graphics.COLOR_WHITE, map != null ? Graphics.COLOR_WHITE : Colors.DARK);
            dc.clear();
        }
        Draw.antialias(dc);
        if (nav.x != null) { Draw.position(dc, w / 2.0, h * MapRenderer.POS_Y, w / 200.0, 0); }
        Overlay.banner(dc, nav, Overlay.bannerHeight(h));
        Overlay.footer(dc, nav, map == null);
        if (map != null) {
            dc.setColor(0x555555, Graphics.COLOR_TRANSPARENT);
            dc.drawText(w / 2, h * 0.965, Graphics.FONT_XTINY, "© OSM", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }

    //! Pour les tests : termine le dessin en cours d'un coup (sans chien de garde).
    function renderNow() as Void {
        if (_renderer != null) { (_renderer as MapRenderer).finish(); }
    }
}

//! Dessine la carte et la trace dans une image tampon, en étapes qui restent loin de
//! la limite du chien de garde, quelle que soit la densité de la carte. Chaque
//! rafraîchissement de l'écran fait une étape et redemande un rafraîchissement : pas
//! de minuteur (la montre en limite le nombre). Deux images : l'une est affichée
//! pendant que l'autre se dessine.
class MapRenderer {
    //! position à 68 % de la hauteur, pour voir loin devant
    static const POS_Y = 0.68;

    private var _w as Number;
    private var _h as Number;
    private var _front as Graphics.BufferedBitmap? = null;
    private var _back as Graphics.BufferedBitmap? = null;
    private var _step as Number = -1;
    private var _dirty as Boolean = false;

    // ce que montre l'image affichée (ou en cours de dessin)
    private var _px as Float = 0.0;
    private var _py as Float = 0.0;
    private var _head as Float = 0.0;
    private var _radius as Number = 0;
    private var _along as Float = -1.0;
    private var _off as Boolean = false;
    private var _nearX as Float = 0.0;
    private var _nearY as Float = 0.0;
    private var _hasPos as Boolean = false;

    // transformation du dessin en cours : écran = (a, b) + (x kc + y ks, x ks − y kc)
    private var _k as Float = 1.0;
    private var _kc as Float = 1.0;
    private var _ks as Float = 0.0;
    private var _a as Float = 0.0;
    private var _b as Float = 0.0;
    private var _layer as MapLayer? = null;
    private var _nav as NavSession? = null;

    function initialize(w as Number, h as Number) {
        _w = w;
        _h = h;
    }

    function image() as Graphics.BufferedBitmap? { return _front; }

    //! Demande un nouveau dessin si la position, le cap, le zoom ou l'état ont changé.
    function request(nav as NavSession) as Void {
        var t = nav.track;
        var g = nav.state;
        var px = nav.x != null ? nav.x as Float : t.xs[0];
        var py = nav.y != null ? nav.y as Float : t.ys[0];
        var head = (g != null && g.heading != null) ? g.heading as Float : 0.0;
        var along = g != null ? g.along : 0.0;
        var off = g != null && g.offRoute;
        var same = _front != null && px == _px && py == _py && head == _head
            && nav.radius() == _radius && along == _along && off == _off && (nav.x != null) == _hasPos;
        if (same) { return; }
        if (_step >= 0) {
            // un dessin est en cours : on en refera un juste après
            _dirty = true;
            return;
        }
        start(nav);
    }

    private function start(nav as NavSession) as Void {
        var t = nav.track;
        var g = nav.state;
        _nav = nav;
        _hasPos = nav.x != null;
        _px = nav.x != null ? nav.x as Float : t.xs[0];
        _py = nav.y != null ? nav.y as Float : t.ys[0];
        _head = (g != null && g.heading != null) ? g.heading as Float : 0.0;
        _radius = nav.radius();
        _along = g != null ? g.along : 0.0;
        _off = g != null && g.offRoute;
        if (g != null) {
            _nearX = g.nearX;
            _nearY = g.nearY;
        }
        _dirty = false;

        _k = ((_w < _h ? _w : _h) / 2.0 / _radius).toFloat();
        var rad = Math.toRadians(-_head);
        var c = Math.cos(rad).toFloat(), s = Math.sin(rad).toFloat();
        _kc = _k * c;
        _ks = _k * s;
        var ox = _w / 2.0, oy = _h * POS_Y;
        _a = ox - _px * _kc - _py * _ks;
        _b = oy - _px * _ks + _py * _kc;

        var map = nav.map;
        _layer = map != null ? map.layer(_radius) : null;
        if (_layer != null) {
            // partie visible : le disque de l'écran, dont le centre est devant la position
            var ahead = (oy - _h / 2.0) / _k;
            var hr = Math.toRadians(_head);
            var reach = (_w > _h ? _w : _h) / 2.0 / _k * 1.05;
            (_layer as MapLayer).begin(_px + (Math.sin(hr) * ahead).toFloat(), _py + (Math.cos(hr) * ahead).toFloat(), reach);
        }
        _step = 0;
    }

    //! Une étape du dessin en cours, et un nouveau rafraîchissement s'il en reste.
    function work() as Void {
        if (_step < 0) { return; }
        step();
        if (_step >= 0) { WatchUi.requestUpdate(); }
    }

    private function step() as Void {
        if (_step < 0) { return; }
        if (_back == null) { _back = newBitmap(); }
        var buf = _back;
        if (buf == null) {
            _step = -1;
            return;
        }
        var dc = buf.getDc();
        var layer = _layer;
        if (_step == 0) {
            // fond
            dc.setColor(Graphics.COLOR_WHITE, layer != null ? Graphics.COLOR_WHITE : Colors.DARK);
            dc.clear();
            Draw.antialias(dc);
            _step = layer != null ? 1 : 3;
        } else if (_step == 1) {
            if ((layer as MapLayer).scan()) { _step = 2; }
        } else if (_step == 2) {
            Draw.antialias(dc);
            if ((layer as MapLayer).drawSome(dc, _a, _b, _kc, _ks, _w / 260.0)) { _step = 3; }
        } else {
            Draw.antialias(dc);
            drawRoute(dc);
            // l'image est prête : on l'affiche
            _back = _front;
            _front = buf;
            _step = -1;
            if (_dirty && _nav != null) { start(_nav as NavSession); }
        }
    }

    //! Pour les tests : toutes les étapes d'un coup.
    function finish() as Void {
        while (_step >= 0) { step(); }
    }

    private function newBitmap() as Graphics.BufferedBitmap? {
        if (Graphics has :createBufferedBitmap) {
            return Graphics.createBufferedBitmap({:width => _w, :height => _h}).get() as Graphics.BufferedBitmap?;
        }
        return new Graphics.BufferedBitmap({:width => _w, :height => _h});
    }

    //! Trace (magenta devant, gris derrière, sur un liseré), virages à venir, arrivée
    //! et ligne pointillée vers la trace quand on en est sorti.
    private function drawRoute(dc as Graphics.Dc) as Void {
        var t = (_nav as NavSession).track;
        var hasMap = _layer != null;
        var w = _w, h = _h;
        var a = _a, b = _b, kc = _kc, ks = _ks;
        var reach = (Geo.dist(w / 2.0, h * POS_Y) / _k) * 1.5;
        var along = _along;
        var lineW = w / 40;
        if (lineW < 4) { lineW = 4; }

        var sxs = new [t.n] as Array<Float?>, sys = new [t.n] as Array<Float?>;
        for (var i = 0; i < t.n; i++) {
            var x = t.xs[i], y = t.ys[i];
            var dx = x - _px, dy = y - _py;
            if (dx > reach || dx < -reach || dy > reach || dy < -reach) { continue; }
            sxs[i] = a + x * kc + y * ks;
            sys[i] = b + x * ks - y * kc;
        }
        for (var pass = 0; pass < 2; pass++) {
            dc.setPenWidth(pass == 0 ? lineW + 4 : lineW);
            var color = pass == 0 ? (hasMap ? Graphics.COLOR_WHITE : 0xDDDDDD) : -1;
            if (pass == 0) { dc.setColor(color, Graphics.COLOR_TRANSPARENT); }
            for (var i = 1; i < t.n; i++) {
                var x0 = sxs[i - 1], y0 = sys[i - 1], x1 = sxs[i], y1 = sys[i];
                if (x0 == null || y0 == null || x1 == null || y1 == null) { continue; }
                if (pass == 1) {
                    var want = t.ds[i] <= along ? Colors.GREY : Colors.TRACK;
                    if (want != color) {
                        color = want;
                        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
                    }
                }
                dc.drawLine(x0, y0, x1, y1);
            }
        }

        // virages à venir et arrivée
        for (var i = 0; i < t.turns.size(); i++) {
            var tr = t.turns[i];
            if (tr.d < along) { continue; }
            var sx = a + tr.x * kc + tr.y * ks, sy = b + tr.x * ks - tr.y * kc;
            if (sx < 0 || sx > w || sy < 0 || sy > h) { continue; }
            dc.setColor(tr.m == M_ARRIVE ? Graphics.COLOR_BLACK : Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(sx, sy, lineW);
            dc.setPenWidth(2);
            dc.setColor(tr.m == M_ARRIVE ? Graphics.COLOR_WHITE : Colors.TRACK, Graphics.COLOR_TRANSPARENT);
            dc.drawCircle(sx, sy, lineW);
        }

        // ligne pointillée vers la trace
        if (_off) {
            var ox = w / 2.0, oy = h * POS_Y;
            var ex = a + _nearX * kc + _nearY * ks, ey = b + _nearX * ks - _nearY * kc;
            var dashes = (Geo.dist(ex - ox, ey - oy) / 9).toNumber();
            dc.setPenWidth(3);
            dc.setColor(Colors.RED, Graphics.COLOR_TRANSPARENT);
            for (var j = 0; j < dashes; j += 2) {
                var u0 = j / dashes.toFloat(), u1 = (j + 1) / dashes.toFloat();
                dc.drawLine(ox + (ex - ox) * u0, oy + (ey - oy) * u0, ox + (ex - ox) * u1, oy + (ey - oy) * u1);
            }
        }
    }
}
