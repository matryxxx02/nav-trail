# Trail Nav

Application de navigation GPS et de suivi d'activités outdoor, dans l'esprit de Strava : importe une trace GPX, laisse-toi guider virage par virage (visuel + voix), enregistre tes sorties et retrouve tes stats. Conçue pour tourner dans une **webview** et fonctionner **sans réseau**.

## Fonctionnalités

**Navigation guidée (suivi de GPX)**
- Bandeau d'instruction : manœuvre, distance, enchaînement « puis… », passage en orange à l'approche
- Annonces vocales adaptées à la vitesse (anticipée ~45 s avant + au moment du virage), annonce au km avec l'allure
- Alerte hors itinéraire (seuil réglable) avec flèche et cap pour rejoindre la trace, ligne pointillée vers le point le plus proche
- Détection du mauvais sens, de l'arrivée, gestion des boucles et allers-retours
- Carte orientée selon ta direction (vue inclinée) ou nord en haut, suivi automatique / recentrage
- Vibrations, écran maintenu allumé, D+ restant, distance restante, heure d'arrivée estimée, profil avec progression
- Mode simulation (×1, ×5, ×20) pour tester sans bouger

**Enregistrement**
- Course/trail, randonnée, vélo — allure ou vitesse selon le sport
- Pause manuelle + pause automatique, filtrage du bruit GPS, splits au km
- Sauvegarde toutes les 10 s et à la mise en arrière-plan : une activité interrompue (webview tuée, crash) peut être reprise

**Le reste**
- Accueil : résumé de la semaine, activités et itinéraires récents
- Détail d'activité : carte, stats, profil interactif, splits, export GPX, partage, conversion en itinéraire
- Itinéraires : import GPX (bouton ou glisser-déposer), feuille de route, estimation de durée, export
- Profil : totaux, 12 dernières semaines, réglages, sauvegarde / restauration JSON
- Thème clair / sombre, interface responsive (onglets en bas sur mobile, barre latérale sur desktop)

## Hors connexion

- L'app est un **export statique** Next.js ; le service worker (`out/sw.js`, généré au build) pré-cache toutes les pages et assets : elle s'ouvre et fonctionne entièrement sans réseau.
- Les données (itinéraires, activités, session en cours) sont dans **IndexedDB**, sur l'appareil.
- Les **cartes** : chaque tuile consultée est mise en cache, et le bouton « Hors ligne » d'un itinéraire télécharge les fonds IGN sur un couloir de 600 m autour de la trace (zooms 10 à 16). Le téléchargement en masse n'est proposé que pour les fonds IGN (OSM et OpenTopoMap l'interdisent).

## Webview

- `viewport-fit=cover` + zones de sécurité, pas de zoom ni de rebond, appui long désactivé sur les boutons.
- La géolocalisation et le Wake Lock demandent un contexte sécurisé (HTTPS ou `localhost`).
- Pont natif optionnel (`src/lib/native.ts`) : l'app émet `session:start|pause|resume|stop` et `activity:saved` vers React Native WebView (`window.ReactNativeWebView`), WKWebView (`messageHandlers.trailNav`) ou Android (`TrailNavAndroid`). Utile pour que l'app native garde le GPS actif écran verrouillé, ce qu'une page web ne peut pas faire seule.
- Dans la webview, la page d'un itinéraire affiche **Envoyer sur la montre** (`route:sendToWatch`). L'app native importe les activités de la montre via `window.trailNavNative.receiveActivity(activity)`.

## Développement

```sh
yarn install
yarn dev        # http://localhost:3000 (service worker désactivé en dev)
yarn build      # export statique dans out/ + génération de out/sw.js
yarn start      # sert out/ sur http://localhost:3000
yarn lint && yarn typecheck
```

Pour tester : Itinéraires → **Essayer la démo** (boucle à Chamonix) → Démarrer → menu calques → **Simulation**.

Le dossier `out/` peut être servi par n'importe quel serveur statique ou embarqué dans l'app native.

## iPhone + Apple Watch (`apple/`)

- **TrailNavKit** (Swift Package) : portage Swift du moteur de navigation (parsing GPX, détection des virages, guidage, annonces, enregistrement), avec le même format JSON que l'app web. Tests : `cd apple/TrailNavKit && swift test`.
- **TrailNav** (iOS 18+) : l'app web dans une WKWebView, plus un onglet *Montre*. Cet onglet permet d'importer un GPX (aussi depuis Fichiers, Mail ou AirDrop), de voir les itinéraires présents sur la montre et les activités reçues.
- **TrailNavWatch** (watchOS 11+, autonome) :
  - liste des itinéraires et guidage virage par virage (haptique + voix) ;
  - alertes hors trace et demi-tour ;
  - tracé orienté et stats ;
  - séance HealthKit avec fréquence cardiaque et tracé GPS ;
  - mode simulation.
- Synchro : WatchConnectivity (`transferFile`). Les itinéraires vont de l'iPhone vers la montre, les activités de la montre vers l'iPhone, puis dans l'IndexedDB de l'app web.

```sh
open apple/TrailNav.xcodeproj   # choisir l'équipe de signature sur les deux cibles
yarn dev                        # l'app iOS charge http://localhost:3000 par défaut (clé TrailNavWebURL de iOS/Info.plist)
```

Pour la montre en simulateur, il faut le runtime watchOS : Xcode → Settings → Components. Sur un vrai appareil, mets dans `TrailNavWebURL` l'URL de l'export statique déployé.

## Structure

| Dossier / fichier | Rôle |
|---|---|
| `src/app/` | Pages : accueil, `routes`, `route`, `record` (navigation), `activities`, `activity`, `profile` |
| `src/lib/nav.ts` | Moteur de guidage (projection sur la trace, virages, hors itinéraire, mauvais sens) et annonces vocales |
| `src/lib/recorder.ts` | Enregistrement : filtrage GPS, auto-pause, splits |
| `src/lib/gpx.ts` | Parsing / export GPX, détection des virages, D+ |
| `src/lib/db.ts` | Stockage IndexedDB |
| `src/lib/basemaps.ts` | Fonds de carte et téléchargement hors ligne |
| `src/hooks/use-session.ts` | Session d'activité : GPS, simulation, guidage, persistance |
| `src/components/nav/` | Écran de navigation (carte, bandeau) |
| `scripts/` | Copie du worker MapLibre, génération du service worker |

## Technologies

Next.js 16 (App Router, export statique), React 19, Tailwind CSS 4, shadcn/ui (Base UI), MapLibre GL 6, idb. Fonds de carte : IGN Géoplateforme, OpenTopoMap, OpenStreetMap.
