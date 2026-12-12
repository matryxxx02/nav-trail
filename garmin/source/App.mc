import Toybox.Application;
import Toybox.Application.Storage;
import Toybox.Lang;
import Toybox.Timer;
import Toybox.WatchUi;

//! session de navigation en cours (null sur le menu de départ)
var gNav as NavSession? = null;

class TrailNavApp extends Application.AppBase {
    function initialize() {
        AppBase.initialize();
    }

    function onStart(state as Dictionary?) as Void {}

    //! Sortie de l'app en pleine sortie : on enregistre plutôt que de tout perdre.
    function onStop(state as Dictionary?) as Void {
        if ($.gNav != null) { ($.gNav as NavSession).finish(true); }
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var menu = StartMenu.build();
        return [menu, new StartMenuDelegate()];
    }
}

module Settings {
    function get(key as String, def as Storage.ValueType) as Storage.ValueType {
        var v = Storage.getValue(key);
        return v == null ? def : v;
    }

    function set(key as String, value as Storage.ValueType) as Void {
        Storage.setValue(key, value);
    }
}

//! Itinéraires disponibles sur la montre. Pour l'instant la démo embarquée ;
//! le transfert depuis l'app viendra s'ajouter ici.
module Routes {
    var _demo as Track? = null;

    function demo() as Track {
        if (_demo == null) {
            var d = WatchUi.loadResource(Rez.JsonData.demo) as Dictionary;
            _demo = new Track(d["name"] as String, d["pts"] as Array<Number>);
        }
        return _demo as Track;
    }

    //! Carte embarquée de la démo, chargée au départ de la navigation seulement.
    function demoMap() as MapData {
        return new MapData(WatchUi.loadResource(Rez.JsonData.demo_map) as Dictionary);
    }
}

const SPORT_NAMES = ["Trail", "Randonnée", "Vélo"];

// MARK: - Pages de navigation

module Pages {
    const COUNT = 3;

    function view(p as Number) as WatchUi.View {
        var nav = $.gNav as NavSession;
        if (p == PAGE_MAP) {
            if (nav.mapStyle == STYLE_TOPO) {
                // la vue carte garde la trace : on la construit une seule fois
                if (nav.mapView == null) { nav.mapView = MapHooks.create(nav); }
                var cached = nav.mapView;
                if (cached != null) { return cached; }
            }
            return new VectorMapView();
        }
        if (p == PAGE_STATS) { return new StatsView(); }
        return new GuidanceView();
    }

    //! Première page, empilée au-dessus du menu de départ.
    function open() as Void {
        ($.gNav as NavSession).page = PAGE_GUIDE;
        WatchUi.pushView(view(PAGE_GUIDE), new NavDelegate(), WatchUi.SLIDE_LEFT);
    }

    function show(p as Number, transition as WatchUi.SlideType) as Void {
        ($.gNav as NavSession).page = p;
        WatchUi.switchToView(view(p), new NavDelegate(), transition);
    }

    function move(step as Number) as Void {
        var nav = $.gNav as NavSession;
        show((nav.page + step + COUNT) % COUNT, step > 0 ? WatchUi.SLIDE_UP : WatchUi.SLIDE_DOWN);
    }
}

//! Boutons pendant la navigation, comme une activité Garmin :
//! haut/bas = pages, START = pause (menu), retour = circuit, appui long haut = options,
//! toucher l'écran de la carte = zoom.
class NavDelegate extends WatchUi.BehaviorDelegate {
    function initialize() {
        BehaviorDelegate.initialize();
    }

    function onNextPage() as Boolean {
        Pages.move(1);
        return true;
    }

    function onPreviousPage() as Boolean {
        Pages.move(-1);
        return true;
    }

    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        if (evt.getKey() == WatchUi.KEY_ENTER) {
            startPressed();
            return true;
        }
        return false;
    }

    function onSelect() as Boolean {
        return true;
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var nav = $.gNav as NavSession;
        if (nav.page == PAGE_MAP) { nav.cycleZoom(); }
        return true;
    }

    function onBack() as Boolean {
        ($.gNav as NavSession).lap();
        return true;
    }

    function onMenu() as Boolean {
        WatchUi.pushView(OptionsMenu.build(), new OptionsMenuDelegate(), WatchUi.SLIDE_UP);
        return true;
    }

    private function startPressed() as Void {
        var nav = $.gNav as NavSession;
        if (nav.status == ST_WAITING) {
            // départ sans attendre un GPS précis
            nav.begin();
        } else if (nav.status == ST_RUNNING) {
            nav.pause();
            WatchUi.pushView(PauseMenu.build(), new PauseMenuDelegate(), WatchUi.SLIDE_UP);
        } else if (nav.status == ST_PAUSED) {
            nav.resume();
        }
        WatchUi.requestUpdate();
    }
}

// MARK: - Menu de départ

module StartMenu {
    function build() as WatchUi.Menu2 {
        var t = Routes.demo();
        var menu = new WatchUi.Menu2({:title => "Trail Nav"});
        menu.addItem(new WatchUi.MenuItem(t.name, Fmt.km(t.total) + " km · D+ " + t.gain.toNumber().toString() + " m", :route, null));
        var sport = Settings.get("sport", SPORT_TRAIL) as Number;
        menu.addItem(new WatchUi.MenuItem("Sport", SPORT_NAMES[sport] as String, :sport, null));
        menu.addItem(new WatchUi.ToggleMenuItem("Simulation", {:enabled => "Avance seul sur la trace", :disabled => "GPS réel"},
                                                :sim, Settings.get("sim", false) as Boolean, null));
        return menu;
    }
}

class StartMenuDelegate extends WatchUi.Menu2InputDelegate {
    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId();
        if (id == :route) {
            var sport = Settings.get("sport", SPORT_TRAIL) as Number;
            var sim = Settings.get("sim", false) as Boolean;
            $.gNav = new NavSession(Routes.demo(), sport, sim);
            Pages.open();
        } else if (id == :sport) {
            var sport = ((Settings.get("sport", SPORT_TRAIL) as Number) + 1) % SPORT_NAMES.size();
            Settings.set("sport", sport);
            item.setSubLabel(SPORT_NAMES[sport] as String);
            WatchUi.requestUpdate();
        } else if (id == :sim) {
            Settings.set("sim", (item as WatchUi.ToggleMenuItem).isEnabled());
        }
    }
}

// MARK: - Pause

module PauseMenu {
    function build() as WatchUi.Menu2 {
        var menu = new WatchUi.Menu2({:title => "En pause"});
        menu.addItem(new WatchUi.MenuItem("Reprendre", null, :resume, null));
        menu.addItem(new WatchUi.MenuItem("Enregistrer", "Terminer la sortie", :save, null));
        menu.addItem(new WatchUi.MenuItem("Supprimer", null, :discard, null));
        return menu;
    }

    //! Quitte la navigation vers le résumé (le menu de pause doit être au sommet).
    function toSummary() as Void {
        var nav = $.gNav as NavSession;
        WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        WatchUi.switchToView(new SummaryView(nav), new SummaryDelegate(), WatchUi.SLIDE_UP);
    }
}

class PauseMenuDelegate extends WatchUi.Menu2InputDelegate {
    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var nav = $.gNav as NavSession;
        var id = item.getId();
        if (id == :resume) {
            nav.resume();
            WatchUi.popView(WatchUi.SLIDE_DOWN);
        } else if (id == :save) {
            nav.finish(true);
            PauseMenu.toSummary();
        } else if (id == :discard) {
            WatchUi.pushView(new WatchUi.Confirmation("Supprimer la sortie ?"), new DiscardDelegate(), WatchUi.SLIDE_UP);
        }
    }
}

class DiscardDelegate extends WatchUi.ConfirmationDelegate {
    private var _timer as Timer.Timer;

    function initialize() {
        ConfirmationDelegate.initialize();
        _timer = new Timer.Timer();
    }

    function onResponse(response as WatchUi.Confirm) as Boolean {
        if (response == WatchUi.CONFIRM_YES) {
            ($.gNav as NavSession).finish(false);
            // la confirmation se retire d'elle-même : on quitte juste après
            _timer.start(method(:leave), 100, false);
        }
        return true;
    }

    function leave() as Void {
        PauseMenu.toSummary();
    }
}

// MARK: - Options (appui long sur haut)

module OptionsMenu {
    function build() as WatchUi.Menu2 {
        var nav = $.gNav as NavSession;
        var menu = new WatchUi.Menu2({:title => "Options"});
        menu.addItem(new WatchUi.MenuItem("Zoom carte", nav.radius().toString() + " m", :zoom, null));
        if (WatchUi has :MapView) {
            menu.addItem(new WatchUi.MenuItem("Fond", nav.mapStyle == STYLE_TOPO ? "Carte Garmin" : "Carte embarquée", :style, null));
        }
        return menu;
    }
}

class OptionsMenuDelegate extends WatchUi.Menu2InputDelegate {
    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var nav = $.gNav as NavSession;
        var id = item.getId();
        if (id == :zoom) {
            nav.cycleZoom();
            item.setSubLabel(nav.radius().toString() + " m");
            WatchUi.requestUpdate();
        } else if (id == :style) {
            nav.mapStyle = nav.mapStyle == STYLE_TOPO ? STYLE_TRACE : STYLE_TOPO;
            Settings.set("mapStyle", nav.mapStyle);
            // retour sur la page carte avec le nouveau fond
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            Pages.show(PAGE_MAP, WatchUi.SLIDE_IMMEDIATE);
        }
    }
}
