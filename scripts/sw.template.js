/* Service worker Trail Nav — généré par scripts/build-sw.mjs */
const VERSION = "__VERSION__";
const APP_CACHE = `app-${VERSION}`;
const TILE_CACHE = "tiles-v1";
const PRECACHE = __PRECACHE__;
const TILE_HOSTS = ["data.geopf.fr", "tile.opentopomap.org", "tile.openstreetmap.org"];
const MAX_RUNTIME_TILES = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("app-") && k !== APP_CACHE).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

const isTile = (url) => TILE_HOSTS.some((h) => url.hostname.endsWith(h));

// Deux caches de tuiles : "tiles-offline" (téléchargées pour un itinéraire,
// jamais purgées) et "tiles-v1" (navigation courante, purgé au-delà d'un seuil).
const OFFLINE_TILE_CACHE = "tiles-offline";

async function tileFirst(request) {
  const hit =
    (await caches.open(OFFLINE_TILE_CACHE).then((c) => c.match(request.url))) ||
    (await caches.open(TILE_CACHE).then((c) => c.match(request.url)));
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(TILE_CACHE);
      await cache.put(request.url, res.clone());
      trimTiles(cache);
    }
    return res;
  } catch {
    return new Response("", { status: 504, statusText: "offline" });
  }
}

let trimming = false;
async function trimTiles(cache) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    const excess = keys.length - MAX_RUNTIME_TILES;
    for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
  } finally {
    trimming = false;
  }
}

async function appFirst(request) {
  const cache = await caches.open(APP_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(request);
  } catch {
    return new Response("", { status: 504, statusText: "offline" });
  }
}

async function navigate(request) {
  const cache = await caches.open(APP_CACHE);
  const url = new URL(request.url);
  let path = url.pathname;
  if (!path.endsWith("/") && !path.includes(".")) path += "/";
  // Réseau d'abord (contenu frais), cache en secours : l'app reste utilisable hors ligne.
  try {
    const res = await fetch(request);
    if (res.ok) return res;
  } catch {}
  return (await cache.match(path)) || (await cache.match("/")) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (isTile(url)) return event.respondWith(tileFirst(request));
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") return event.respondWith(navigate(request));
  event.respondWith(appFirst(request));
});
