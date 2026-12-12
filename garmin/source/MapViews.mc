import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.System;
import Toybox.WatchUi;

//! Carte topo Garmin (hors ligne, celle de la montre) avec la trace en magenta.
//! Montres avec cartes uniquement (Forerunner 955/965/970, fēnix, epix…) : tout ce
//! fichier est retiré de la compilation des autres (annotation `maps`, voir monkey.jungle).

//! Points d'entrée utilisés par la session et les pages.
(:maps)
module MapHooks {
    function create(nav as NavSession) as WatchUi.View? {
        if (!(WatchUi has :MapView)) { return null; }
        return nav.sim ? new SimMapView() : new TrackMapView();
    }

    //! À chaque seconde : la carte de simulation suit la position simulée.
    function tick(nav as NavSession) as Void {
        if (nav.mapView instanceof SimMapView) { (nav.mapView as SimMapView).follow(); }
    }

    //! Premier point GPS ou changement de zoom : recadre.
    function reframe(nav as NavSession) as Void {
        var v = nav.mapView;
        if (v instanceof TrackMapView) { v.applyZoom(); }
        if (v instanceof SimMapView) { v.follow(); }
    }

    function markers(nav as NavSession) as Void {
        MapMarkers.update(nav);
    }
}

(:maps)
module MapCommon {
    //! Trace, marqueurs et zone d'écran : à faire une fois à la création de la vue.
    function setup(view as WatchUi.MapView, nav as NavSession) as Void {
        var t = nav.track;
        var w = System.getDeviceSettings().screenWidth, h = System.getDeviceSettings().screenHeight;
        view.setMapMode(WatchUi.MAP_MODE_PREVIEW);
        var line = new WatchUi.MapPolyline();
        line.setColor(Colors.TRACK);
        line.setWidth(w > 300 ? 6 : 4);
        // au plus ~600 points : la carte n'a pas besoin de plus et la mémoire est comptée
        var step = t.n / 600 + 1;
        for (var i = 0; i < t.n; i += step) { line.addLocation(t.location(t.xs[i], t.ys[i])); }
        line.addLocation(t.location(t.xs[t.n - 1], t.ys[t.n - 1]));
        view.setPolyline(line);
        // la position tombe au centre de la zone sous le bandeau
        view.setScreenVisibleArea(0, Overlay.bannerHeight(h), w, h);
    }

    //! Cadre la carte : carré de côté 2 × rayon autour de (x, y).
    function frame(view as WatchUi.MapView, nav as NavSession, x as Float, y as Float) as Void {
        var r = nav.radius();
        view.setMapVisibleArea(nav.track.location(x - r, y + r), nav.track.location(x + r, y - r));
    }
}

(:maps)
module MapMarkers {
    //! Arrivée, et point où rejoindre la trace quand on en est sorti.
    function update(nav as NavSession) as Void {
        var view = nav.mapView;
        if (!(view instanceof WatchUi.MapView)) { return; }
        var t = nav.track;
        var markers = [] as Array<WatchUi.MapMarker>;
        var end = new WatchUi.MapMarker(t.location(t.xs[t.n - 1], t.ys[t.n - 1]));
        end.setIcon(WatchUi.MAP_MARKER_ICON_PIN, 0, 0);
        end.setLabel("Arrivée");
        markers.add(end);
        var g = nav.state;
        if (g != null && g.offRoute) {
            var m = new WatchUi.MapMarker(t.location(g.nearX, g.nearY));
            m.setIcon(WatchUi.MAP_MARKER_ICON_PIN, 0, 0);
            m.setLabel("Trace");
            markers.add(m);
        }
        (view as WatchUi.MapView).setMapMarker(markers);
    }
}

//! Carte qui suit la position GPS réelle, avec la flèche de navigation native.
(:maps)
class TrackMapView extends WatchUi.MapTrackView {
    function initialize() {
        MapTrackView.initialize();
        MapCommon.setup(self, $.gNav as NavSession);
    }

    function onShow() as Void {
        ($.gNav as NavSession).navVisible = true;
        MapMarkers.update($.gNav as NavSession);
        applyZoom();
    }

    function onHide() as Void { if ($.gNav != null) { ($.gNav as NavSession).navVisible = false; } }

    function applyZoom() as Void {
        var nav = $.gNav as NavSession;
        var x = nav.x, y = nav.y;
        MapCommon.frame(self, nav, x != null ? x : nav.track.xs[0], y != null ? y : nav.track.ys[0]);
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        MapView.onUpdate(dc);
        Draw.antialias(dc);
        var nav = $.gNav as NavSession;
        Overlay.banner(dc, nav, Overlay.bannerHeight(dc.getHeight()));
        Overlay.footer(dc, nav, false);
    }
}

//! Carte de la simulation : la position simulée n'est pas celle du GPS, on recadre
//! nous-mêmes à chaque seconde et on dessine la flèche (carte nord en haut).
(:maps)
class SimMapView extends WatchUi.MapView {
    function initialize() {
        MapView.initialize();
        MapCommon.setup(self, $.gNav as NavSession);
    }

    function onShow() as Void {
        ($.gNav as NavSession).navVisible = true;
        MapMarkers.update($.gNav as NavSession);
        follow();
    }

    function onHide() as Void { if ($.gNav != null) { ($.gNav as NavSession).navVisible = false; } }

    function follow() as Void {
        var nav = $.gNav as NavSession;
        var x = nav.x, y = nav.y;
        MapCommon.frame(self, nav, x != null ? x : nav.track.xs[0], y != null ? y : nav.track.ys[0]);
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        MapView.onUpdate(dc);
        Draw.antialias(dc);
        var nav = $.gNav as NavSession;
        var h = dc.getHeight(), bh = Overlay.bannerHeight(h);
        var g = nav.state;
        if (nav.x != null) {
            var head = g != null && g.heading != null ? g.heading as Float : 0.0;
            Draw.position(dc, dc.getWidth() / 2, (bh + h) / 2, dc.getWidth() / 200.0, head);
        }
        Overlay.banner(dc, nav, bh);
        Overlay.footer(dc, nav, false);
    }
}

//! Montres sans cartes Garmin (Forerunner 255…) : rien à faire.
(:nomaps)
module MapHooks {
    function create(nav as NavSession) as WatchUi.View? { return null; }
    function tick(nav as NavSession) as Void {}
    function reframe(nav as NavSession) as Void {}
    function markers(nav as NavSession) as Void {}
}
