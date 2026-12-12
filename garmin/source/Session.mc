import Toybox.Activity;
import Toybox.ActivityRecording;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

enum { ST_WAITING, ST_RUNNING, ST_PAUSED, ST_FINISHED }
enum { SPORT_TRAIL, SPORT_HIKE, SPORT_RIDE }
enum { PAGE_GUIDE, PAGE_MAP, PAGE_STATS }
enum { STYLE_TOPO, STYLE_TRACE }

//! rayons de la carte (m)
const RADII = [150, 300, 700];

//! Session de navigation : GPS, guidage, vibrations, enregistrement FIT
//! (l'activité part dans Garmin Connect, puis Strava si le compte est relié).
class NavSession {
    var track as Track;
    var guide as Guide;
    var state as GuideState? = null;
    var status as Number = ST_WAITING;
    var sim as Boolean;
    var sport as Number;
    var page as Number = PAGE_GUIDE;
    var zoom as Number;
    var mapStyle as Number;
    //! position dans le plan de la trace
    var x as Float? = null;
    var y as Float? = null;
    var speed as Float = 0.0;
    //! une page de navigation est au premier plan (pas un menu)
    var navVisible as Boolean = false;
    //! vue carte réutilisée (le tracé de la trace n'est construit qu'une fois)
    var mapView as WatchUi.View? = null;
    //! carte embarquée (OpenStreetMap) autour de l'itinéraire
    var map as MapData? = null;
    var saved as Boolean = false;

    private var _announcer as Announcer;
    private var _haptics as Haptics;
    private var _session as ActivityRecording.Session? = null;
    private var _timer as Timer.Timer;
    private var _message as String? = null;
    private var _messageUntil as Number = 0;
    // simulation
    private var _simAlong as Float = 0.0;
    private var _simTime as Number = 0;
    private var _simDist as Float = 0.0;
    // splits au km
    private var _lastKm as Number = 0;
    private var _lastSplitTime as Number = 0;

    function initialize(track as Track, sport as Number, sim as Boolean) {
        self.track = track;
        self.sport = sport;
        self.sim = sim;
        guide = new Guide(track, 40.0);
        map = Routes.demoMap();
        _announcer = new Announcer();
        _haptics = new Haptics();
        _timer = new Timer.Timer();
        zoom = Settings.get("zoom", 1) as Number;
        mapStyle = Settings.get("mapStyle", STYLE_TOPO) as Number;
        if (!(WatchUi has :MapView)) { mapStyle = STYLE_TRACE; }

        if (sim) {
            status = ST_RUNNING;
            _haptics.start();
        } else {
            Position.enableLocationEvents(Position.LOCATION_CONTINUOUS, method(:onPosition));
            if (Toybox has :ActivityRecording) {
                _session = ActivityRecording.createSession({
                    :name => "Trail Nav",
                    :sport => [Activity.SPORT_RUNNING, Activity.SPORT_HIKING, Activity.SPORT_CYCLING][sport],
                    :subSport => sport == SPORT_TRAIL ? Activity.SUB_SPORT_TRAIL : Activity.SUB_SPORT_GENERIC
                });
            }
        }
        _timer.start(method(:tick), 1000, true);
    }

    // MARK: Cycle de vie

    //! Démarre le chrono (automatique au premier point GPS fiable).
    function begin() as Void {
        if (status != ST_WAITING) { return; }
        status = ST_RUNNING;
        if (_session != null) { (_session as ActivityRecording.Session).start(); }
        _haptics.start();
    }

    function pause() as Void {
        if (status != ST_RUNNING) { return; }
        status = ST_PAUSED;
        if (_session != null) { (_session as ActivityRecording.Session).stop(); }
        _haptics.stop();
    }

    function resume() as Void {
        if (status != ST_PAUSED) { return; }
        status = ST_RUNNING;
        if (_session != null) { (_session as ActivityRecording.Session).start(); }
        _haptics.start();
    }

    function lap() as Void {
        if (status != ST_RUNNING) { return; }
        if (_session != null) { (_session as ActivityRecording.Session).addLap(); }
        _haptics.tick();
        flash("Circuit " + Fmt.duration(timerSec()));
    }

    //! Termine : enregistre (save) ou supprime l'activité. Sans effet la 2e fois.
    function finish(save as Boolean) as Void {
        if (status == ST_FINISHED) { return; }
        status = ST_FINISHED;
        saved = save && _session != null;
        _timer.stop();
        if (!sim) { Position.enableLocationEvents(Position.LOCATION_DISABLE, method(:onPosition)); }
        var s = _session;
        if (s != null) {
            if (s.isRecording()) { s.stop(); }
            if (save) { s.save(); } else { s.discard(); }
            _session = null;
        }
        _haptics.stop();
    }

    // MARK: Mesures

    function tick() as Void {
        if (sim) {
            var v = [3.0, 1.4, 7.0][sport] as Float;
            var moving = status == ST_RUNNING && _simAlong < track.total;
            if (moving) {
                var step = _simAlong + v > track.total ? track.total - _simAlong : v;
                _simAlong += step;
                _simDist += step;
                _simTime += 1;
            }
            var p = track.pointAt(_simAlong);
            // bruit GPS de ±1,5 m
            var jx = (Math.rand() % 300) / 100.0 - 1.5, jy = (Math.rand() % 300) / 100.0 - 1.5;
            onFix((p[1] as Float) + jx, (p[2] as Float) + jy, null, moving ? v : 0.0);
            MapHooks.tick(self);
        }
        if (status == ST_RUNNING) { checkSplit(); }
        WatchUi.requestUpdate();
    }

    function onPosition(info as Position.Info) as Void {
        var q = info.accuracy;
        var loc = info.position;
        if (loc == null || q == null || q < Position.QUALITY_USABLE) { return; }
        var deg = loc.toDegrees();
        var xy = track.project(deg[0] as Double, deg[1] as Double);
        var spd = info.speed;
        var course = null;
        if (info.heading != null && spd != null && spd > 1) {
            course = Geo.norm360(Math.toDegrees(info.heading as Float));
        }
        var first = x == null;
        onFix(xy[0], xy[1], course, spd);
        if (status == ST_WAITING) { begin(); }
        if (first) { MapHooks.reframe(self); }
    }

    private function onFix(px as Float, py as Float, course as Float?, spd as Float?) as Void {
        x = px;
        y = py;
        speed = spd == null ? 0.0 : spd;
        var before = state;
        var g = guide.update(px, py, course, spd);
        state = g;
        if (before == null || before.offRoute != g.offRoute) { MapHooks.markers(self); }
        if (status != ST_RUNNING) { return; }
        var c = _announcer.update(g, speed > 2 ? speed : 2.0);
        if (c == null) { return; }
        _haptics.cue(c);
        // une alerte ramène sur l'instruction depuis la page de stats
        var type = c[0] as Number;
        if (page == PAGE_STATS && navVisible && (type == CUE_NOW || type == CUE_OFF_ROUTE || type == CUE_WRONG_WAY)) {
            Pages.show(PAGE_GUIDE, WatchUi.SLIDE_DOWN);
        }
    }

    private function checkSplit() as Void {
        var km = (distance() / 1000).toNumber();
        if (km <= _lastKm) { return; }
        var t = timerSec();
        var secs = t - _lastSplitTime;
        _lastKm = km;
        _lastSplitTime = t;
        _haptics.tick();
        var v = secs > 0 ? 1000.0 / secs : 0.0;
        flash("Km " + km.toString() + "  " + (sport == SPORT_RIDE ? Fmt.speed(v) + " km/h" : Fmt.pace(v) + " /km"));
    }

    //! Message temporaire (3 s) affiché en haut des pages.
    function flash(text as String) as Void {
        _message = text;
        _messageUntil = System.getTimer() + 3000;
    }

    function message() as String? {
        return System.getTimer() < _messageUntil ? _message : null;
    }

    function cycleZoom() as Void {
        zoom = (zoom + 1) % RADII.size();
        Settings.set("zoom", zoom);
        MapHooks.reframe(self);
        WatchUi.requestUpdate();
    }

    function radius() as Number {
        return RADII[zoom] as Number;
    }

    // MARK: Statistiques (moteur Garmin, ou simulées)

    private function info() as Activity.Info? {
        return sim ? null : Activity.getActivityInfo();
    }

    function distance() as Float {
        if (sim) { return _simDist; }
        var i = info();
        return (i != null && i.elapsedDistance != null) ? i.elapsedDistance as Float : 0.0;
    }

    function timerSec() as Number {
        if (sim) { return _simTime; }
        var i = info();
        return (i != null && i.timerTime != null) ? (i.timerTime as Number) / 1000 : 0;
    }

    function heartRate() as Number? {
        var i = Activity.getActivityInfo();
        return i != null ? i.currentHeartRate : null;
    }

    function ascent() as Number {
        if (sim) {
            var g = state;
            if (g == null) { return 0; }
            var gi = track.pointAt(g.along)[0] as Number;
            return track.gainAt[gi].toNumber();
        }
        var i = info();
        return (i != null && i.totalAscent != null) ? i.totalAscent as Number : 0;
    }

    function currentSpeed() as Float {
        if (sim) { return status == ST_RUNNING ? speed : 0.0; }
        var i = info();
        return (i != null && i.currentSpeed != null) ? i.currentSpeed as Float : 0.0;
    }

    function avgSpeed() as Float {
        var t = timerSec();
        return t > 0 ? distance() / t : 0.0;
    }
}
