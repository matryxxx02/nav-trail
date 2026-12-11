# Trail Nav

Application de navigation GPS et de suivi d'activités outdoor, dans l'esprit de Strava : importe une trace GPX, laisse-toi guider virage par virage (visuel + voix), enregistre tes sorties et retrouve tes stats. Conçue pour tourner dans une **webview** et fonctionner **sans réseau**.

## Fonctionnalités

**Navigation guidée (suivi de GPX)**
- Bandeau d'instruction : manœuvre, distance, enchaînement « puis… », passage en vert à l'approche
- Annonces vocales adaptées à la vitesse (anticipée ~45 s avant + au moment du virage), annonce au km avec l'allure
- Alerte hors itinéraire (seuil réglable) avec flèche et cap pour rejoindre la trace, ligne pointillée vers le point le plus proche
- Détection du mauvais sens, de l'arrivée, gestion des boucles et allers-retours
- Carte orientée selon ta direction (vue inclinée) ou nord en haut, suivi automatique / recentrage
- Vibrations, écran maintenu allumé, D+ restant, distance restante, heure d'arrivée estimée, profil avec progression
- Mode simulation (×1, ×5, ×20) pour tester sans bouger

**Génération d'itinéraires** (preuve de concept)
- Boucle depuis un départ (toucher la carte ou « Ma position ») à la distance voulue, en course, rando ou vélo : plusieurs propositions par les sentiers et petites routes
- Option : passer par des segments Strava populaires autour du départ, chacun dans son sens
- Calcul par [BRouter](https://brouter.de) (libre, données OpenStreetMap) : demande du réseau. Le serveur public limite le nombre de requêtes
- Segments : l'API Strava demande un jeton. Faute de serveur pour la connexion Strava (OAuth), on colle le jeton affiché sur strava.com/settings/api (valable 6 h), gardé sur l'appareil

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

## ⚠️ IMPORTANT : Installation requise pour l'enregistrement en arrière-plan

**Pour enregistrer une activité en arrière-plan (téléphone verrouillé), il est nécessaire d'installer l'application native.**

### Pourquoi une installation native est nécessaire

Une simple PWA (Progressive Web App) ouverte dans un navigateur **ne peut pas maintenir le GPS actif** une fois l'écran verrouillé ou l'application quittée en arrière-plan :

- Les navigateurs web (Chrome, Safari, etc.) **suspendent les processus** d'une onglet inactif pour économiser la batterie
- La géolocalisation web cesse de capter lorsque l'onglet n'est pas visible
- Le Wake Lock (pour garder l'écran allumé) ne fonctionne pas en PWA une fois en arrière-plan

### Solution : Installer l'application

1. **iOS :** L'app est une **PWA installable** — affiche-la en plein écran (pas de barre d'adresse, pas de scroll) puis touche le bouton "Ajouter à l'écran d'accueil". Elle s'installe comme une app native.

2. **Android :** Utilise un wrapper natif (React Native, Capacitor, ou notre pont natif `src/lib/native.ts`) qui encapsule la PWA dans une WebView native.

**Seule une installation native garantit que le GPS reste actif en arrière-plan, avec écran verrouillé.**

---

## Hors connexion

- L'app est un **export statique** Next.js ; le service worker (`out/sw.js`, généré au build) pré-cache toutes les pages et assets : elle s'ouvre et fonctionne entièrement sans réseau.
- Les données (itinéraires, activités, session en cours) sont dans **IndexedDB**, sur l'appareil.
- Les **cartes** : chaque tuile consultée est mise en cache, et le bouton « Hors ligne » d'un itinéraire télécharge les fonds IGN sur un couloir de 600 m autour de la trace (zooms 10 à 16). Le téléchargement en masse n'est proposé que pour les fonds IGN (OSM et OpenTopoMap l'interdisent).

## Profils et comptes (Supabase)

Un compte e-mail + mot de passe, un profil public (nom, couleur) et une copie en ligne des itinéraires et activités. Sans configuration, l'app reste 100 % locale comme avant.

- **Compte :** création ou connexion depuis la page Profil. En se connectant avec le même e-mail sur un autre appareil, on retrouve son profil, ses itinéraires et ses activités. La déconnexion laisse les données sur l'appareil ; « Supprimer le compte » efface le compte et toute la copie en ligne.
- **Données :** IndexedDB reste la source. Une fois connecté, l'app synchronise au lancement, au retour du réseau et après chaque modification. Elle envoie ce qui est plus récent sur l'appareil, récupère ce qui est plus récent en ligne et reporte les suppressions.
- **Visibilité :** la liste des profils (nom, totaux) est publique. Un clic sur un profil montre ses activités récentes avec un aperçu du tracé ; un clic sur une activité affiche le tracé complet sur la carte, à télécharger en GPX ou à ajouter à ses itinéraires pour le suivre (fonctions `profile_activities` et `profile_activity_track`). Chacun peut cocher **Masquer mes tracés GPS** dans les réglages du profil : les autres voient alors ses activités sans la carte. Les itinéraires ne sont lisibles que par leur propriétaire (règles RLS dans `supabase/migrations/`).

**Mise en place**

1. Crée un projet sur [supabase.com](https://supabase.com) (région Paris ou Francfort), ou via Vercel → Marketplace → Supabase.
2. Authentication → Sign In / Providers : laisse **Email** activé. Avec **Confirm email** (activé par défaut), un lien d'activation est envoyé à l'inscription : renseigne alors l'adresse de l'app dans Authentication → URL Configuration (*Site URL* et *Redirect URLs*, par exemple `https://ton-app.vercel.app/profile/`). Sans confirmation, le compte est utilisable tout de suite. Les sessions anonymes ne servent plus : tu peux désactiver **Allow anonymous sign-ins**.
3. SQL Editor : exécute, dans l'ordre, les fichiers de `supabase/migrations/` (tables et règles, droits d'accès, fonctions des comptes, puis tracés publics), ou `npx supabase link` puis `npx supabase db push`.
4. Project Settings → API Keys : copie l'URL et la clé **publique** (*publishable* ou *anon*). Jamais la clé `service_role` / *secret*.
5. Crée `.env.local` (non commité) :

   ```sh
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

6. Sur Vercel : ajoute les mêmes variables (Settings → Environment Variables), puis redéploie. Elles sont intégrées au moment du build (export statique).

**En local avec Docker**

```sh
npx supabase start -x studio,storage-api,realtime,imgproxy,edge-runtime,logflare,vector,supavisor,mailpit,postgres-meta
npx supabase status    # URL de l'API et clé publique à mettre dans .env.local
npx supabase stop
```

Les migrations sont appliquées au démarrage (`npx supabase db reset` pour les rejouer). En local, les comptes n'ont pas besoin de confirmation par e-mail.

## Pourquoi les cartes IGN

En montagne et en forêt, il faut voir les sentiers, le relief et les repères du terrain. C'est ce que donnent les cartes de l'**IGN** (Institut national de l'information géographique et forestière), l'organisme public qui cartographie la France.

- **D'où elles viennent :** l'IGN diffuse ses fonds via la **Géoplateforme** (`data.geopf.fr`). L'app utilise le **Plan IGN**, construit à partir des bases de données de l'IGN, et les **photos aériennes** (fond IGN Satellite).
- **Ce qu'elles apportent :** sentiers et chemins, courbes de niveau, forêts, cours d'eau, lieux-dits, refuges. C'est bien plus précis que les fonds grand public, qui montrent surtout les routes.
- **Pourquoi on peut les embarquer :** depuis 2021, ces données sont gratuites et ouvertes (Licence Ouverte Etalab). L'IGN autorise à télécharger les tuiles pour un usage hors ligne, alors qu'OpenStreetMap et OpenTopoMap l'interdisent sur leurs serveurs. Il suffit de citer la source (« © IGN / Géoplateforme »).
- **Limites :** la couverture s'arrête à la France (métropole et outre-mer). Ailleurs, utilise OpenStreetMap ou OpenTopoMap, en ligne. La carte papier TOP 25 (SCAN 25) n'est pas incluse : sa diffusion reste soumise à des conditions particulières.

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
- **TrailNavWatch** (watchOS 10+, autonome) :
  - liste des itinéraires et guidage virage par virage (haptique + voix) ;
  - alertes hors trace et demi-tour ;
  - tracé orienté et stats ;
  - séance HealthKit avec fréquence cardiaque et tracé GPS ;
  - mode simulation.
- Synchro : WatchConnectivity (`transferFile`). Les itinéraires vont de l'iPhone vers la montre, les activités de la montre vers l'iPhone, puis dans l'IndexedDB de l'app web.

- Carte 2D sur la montre : Plan IGN (Géoplateforme, Licence Ouverte Etalab), hors ligne. L'iPhone télécharge les tuiles autour de l'itinéraire et les envoie à la montre avec l'itinéraire. La montre peut aussi les télécharger elle-même (*Télécharger la carte*). En option, un fond Plans Apple (réseau).

### Lancer avec Xcode

**Prérequis**

- Mac avec Xcode récent (projet créé avec Xcode 27.2), iOS 18+ et watchOS 10+.
- Runtimes de simulateur iOS et watchOS : Xcode → Settings → Components.
- Node et Yarn pour l'app web, chargée dans l'onglet principal de l'app iPhone.

**1. Démarrer l'app web**

L'app iPhone affiche l'app web dans une WKWebView. Par défaut, elle charge `http://localhost:3000` (clé `TrailNavWebURL` de `apple/iOS/Info.plist`).

```sh
yarn install
yarn dev
```

L'onglet *Montre* et l'app montre fonctionnent sans le serveur web. Seul l'onglet principal reste vide.

**2. Ouvrir le projet**

```sh
open apple/TrailNav.xcodeproj
```

Deux schémas :

| Schéma | Ce qu'il lance |
|---|---|
| `TrailNav` | L'app iPhone. L'app montre est embarquée dedans et s'installe sur la montre appairée. |
| `TrailNavWatch` | L'app montre seule. À choisir pour la lancer et la déboguer directement sur la montre. |

**3. Simulateurs**

1. Crée une paire iPhone + Apple Watch : Window → Devices and Simulators → Simulators → **+**. Choisis un iPhone, puis coche *Paired Apple Watch*. En ligne de commande :

   ```sh
   xcrun simctl list devices available        # repère les UDID
   xcrun simctl pair <UDID-montre> <UDID-iphone>
   ```

2. Schéma `TrailNav`, destination l'iPhone de la paire → Run (⌘R).
3. Schéma `TrailNavWatch`, destination la montre de la paire → Run.
4. Sur la montre, ouvre **Démo Chamonix** (itinéraire intégré), active **Simulation**, puis **Démarrer**. Fais glisser vers le haut ou tourne la couronne pour passer de l'instruction à la carte, aux stats puis aux commandes. Un toucher sur la carte change le zoom (150, 300 ou 700 m).

Limites du simulateur :

- `WCSession.transferFile` n'y fonctionne pas : les itinéraires et les cartes envoyés par l'iPhone n'arrivent pas sur la montre simulée. Utilise l'itinéraire de démo et *Télécharger la carte* sur la montre.
- Le premier toucher après un lancement est parfois ignoré.
- Si l'app reste sur un écran noir, arrête-la (⌘.) et relance-la.

**4. Vrais appareils**

1. Signature : pour chacune des cibles **TrailNav** et **TrailNavWatch**, va dans *Signing & Capabilities* et choisis ton équipe (*Team*). La signature est automatique.
2. Identifiants : `com.trailnav.app` et `com.trailnav.app.watchkitapp` sont peut-être déjà pris. Dans ce cas, remplace-les par un identifiant à toi, par exemple `fr.monnom.trailnav`. L'identifiant de la montre doit commencer par celui de l'iPhone : `fr.monnom.trailnav.watchkitapp`. Mets aussi le nouvel identifiant iPhone dans le réglage `INFOPLIST_KEY_WKCompanionAppBundleIdentifier` de la cible montre (Build Settings).
3. Active le **mode développeur** sur l'iPhone et sur la montre : Réglages → Confidentialité et sécurité → Mode développeur. La montre doit être appairée à l'iPhone.
4. Branche l'iPhone. Avec le schéma `TrailNav` et la destination ton iPhone, lance Run. Pour déboguer l'app montre, prends le schéma `TrailNavWatch` avec ta montre en destination. Le premier lancement sur la montre peut être long.
5. L'app web : sur l'iPhone, `localhost` désigne le téléphone lui-même. Mets dans `TrailNavWebURL` l'adresse de ton Mac sur le réseau local, par exemple `http://192.168.1.20:3000`, celle que `yarn dev` affiche dans *Network*. Tu peux aussi y mettre l'URL de l'export statique déployé (`yarn build`, dossier `out/`).

Sur de vrais appareils, l'envoi depuis l'iPhone fonctionne. Ouvre un itinéraire dans l'app web, puis touche **Envoyer sur la montre**. Tu peux aussi importer un `.gpx` depuis l'onglet *Montre*, Fichiers, Mail ou AirDrop. L'iPhone prépare alors la carte hors ligne et l'envoie avec l'itinéraire. Son état s'affiche sous l'itinéraire, dans l'onglet *Montre*. Pour en profiter en forêt sans réseau, attends « Carte hors ligne sur la montre ».

**En ligne de commande**

```sh
cd apple
xcodebuild -project TrailNav.xcodeproj -scheme TrailNav -destination 'generic/platform=iOS Simulator' build
xcodebuild -project TrailNav.xcodeproj -scheme TrailNavWatch -destination 'generic/platform=watchOS Simulator' build
cd TrailNavKit && swift test     # tests du moteur partagé
```

### Installer une IPA sur l'iPhone et l'Apple Watch

Une IPA est l'app iPhone empaquetée, avec l'app montre à l'intérieur. Elle doit être signée pour ton iPhone : profil de développement ou *ad hoc* qui contient son identifiant (UDID).

Dans Xcode 27 :

1. Ouvre **Device Hub**.
2. Sélectionne ton iPhone physique.
3. Ouvre l'inspecteur **Apps**.
4. Clique sur **+**.
5. Sélectionne ton fichier `.ipa`.
6. Valide l'installation.

Pour la montre :

- Garde l'iPhone jumelé à portée de la montre : Apple exige l'iPhone jumelé pour installer une app watchOS associée.
- L'IPA doit contenir l'app montre (cible `TrailNavWatch`, embarquée par le schéma `TrailNav`).
- L'app montre s'installe ensuite sur la montre. Vérifie-le dans l'app Watch de l'iPhone : Ma montre → Apps disponibles.

Guide détaillé (en anglais) : [How to install an IPA on your iOS device](https://median.co/blog/how-to-install-ipa-on-ios-device-guide).

## Structure

| Dossier / fichier | Rôle |
|---|---|
| `src/app/` | Pages : accueil, `routes`, `route`, `record` (navigation), `activities`, `activity`, `profile` |
| `src/lib/nav.ts` | Moteur de guidage (projection sur la trace, virages, hors itinéraire, mauvais sens) et annonces vocales |
| `src/lib/recorder.ts` | Enregistrement : filtrage GPS, auto-pause, splits |
| `src/lib/gpx.ts` | Parsing / export GPX, détection des virages, D+ |
| `src/lib/db.ts` | Stockage IndexedDB |
| `src/lib/basemaps.ts` | Fonds de carte et téléchargement hors ligne |
| `src/lib/sync.ts`, `src/lib/supabase.ts` | Comptes, profils et synchronisation Supabase |
| `supabase/` | Schéma SQL (migrations) et configuration locale |
| `src/lib/routegen.ts` | Génération de boucles (BRouter) |
| `src/lib/strava.ts` | Segments Strava (`segments/explore`) |
| `src/hooks/use-session.ts` | Session d'activité : GPS, simulation, guidage, persistance |
| `src/components/nav/` | Écran de navigation (carte, bandeau) |
| `scripts/` | Copie du worker MapLibre, génération du service worker |

## Technologies

Next.js 16 (App Router, export statique), React 19, Tailwind CSS 4, shadcn/ui (Base UI), MapLibre GL 6, idb. Fonds de carte : IGN Géoplateforme, OpenTopoMap, OpenStreetMap.
