import type { StyleSpecification } from "maplibre-gl";
import { boundsOf, rad } from "./geo";
import type { RawPoint } from "./types";

const ign = (layer: string, fmt: string) =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&FORMAT=${fmt}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

export type Basemap = {
  id: string;
  name: string;
  tiles: string[];
  maxzoom: number;
  attribution: string;
  /** Téléchargement en masse autorisé par le fournisseur */
  offline: boolean;
  dark?: boolean;
};

export const BASEMAPS: Basemap[] = [
  { id: "ign-plan", name: "IGN Plan", tiles: [ign("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png")], maxzoom: 18, attribution: "© IGN / Géoplateforme", offline: true },
  { id: "ign-photo", name: "IGN Satellite", tiles: [ign("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg")], maxzoom: 19, attribution: "© IGN / Géoplateforme", offline: true, dark: true },
  { id: "otm", name: "OpenTopoMap", tiles: ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), maxzoom: 17, attribution: "© OpenTopoMap © OpenStreetMap", offline: false },
  { id: "osm", name: "OpenStreetMap", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], maxzoom: 19, attribution: "© OpenStreetMap", offline: false },
];

export const getBasemap = (id: string) => BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];

export function basemapStyle(id: string): StyleSpecification {
  const b = getBasemap(id);
  return {
    version: 8,
    sources: {
      base: { type: "raster", tiles: b.tiles, tileSize: 256, maxzoom: b.maxzoom, attribution: b.attribution },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#e8e4dc" } },
      { id: "base", type: "raster", source: "base" },
    ],
  };
}

// ---------------------------------------------------------------------------
// Téléchargement hors ligne des tuiles autour d'un itinéraire

const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat: number, z: number) =>
  Math.floor(((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2) * 2 ** z);

export const OFFLINE_ZOOMS = { min: 10, max: 16 };
const CORRIDOR_M = 600;

/** Tuiles couvrant un couloir de ±600 m autour de la trace. */
export function tilesForRoute(points: RawPoint[], zooms = OFFLINE_ZOOMS) {
  const out = new Set<string>();
  const [[minLon, minLat], [maxLon, maxLat]] = boundsOf(points.map(([lat, lon]) => ({ lat, lon })));
  for (let z = zooms.min; z <= zooms.max; z++) {
    if (z <= 12) {
      for (let x = lon2x(minLon, z); x <= lon2x(maxLon, z); x++)
        for (let y = lat2y(maxLat, z); y <= lat2y(minLat, z); y++) out.add(`${z}/${x}/${y}`);
      continue;
    }
    const tileM = (40075016 * Math.cos(rad((minLat + maxLat) / 2))) / 2 ** z;
    const r = Math.ceil(CORRIDOR_M / tileM);
    let lastKey = "";
    for (const [lat, lon] of points) {
      const cx = lon2x(lon, z), cy = lat2y(lat, z);
      const k = `${cx}/${cy}`;
      if (k === lastKey) continue;
      lastKey = k;
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) out.add(`${z}/${cx + dx}/${cy + dy}`);
    }
  }
  return [...out].map((k) => k.split("/").map(Number) as [number, number, number]);
}

export const OFFLINE_TILE_CACHE = "tiles-offline";

const tileUrl = (b: Basemap, [z, x, y]: [number, number, number], i: number) =>
  b.tiles[i % b.tiles.length].replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));

export async function downloadTiles(
  basemapId: string,
  tiles: [number, number, number][],
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal
) {
  const b = getBasemap(basemapId);
  const cache = await caches.open(OFFLINE_TILE_CACHE);
  let done = 0, bytes = 0, failed = 0, next = 0;
  const worker = async () => {
    while (next < tiles.length) {
      if (signal?.aborted) throw new DOMException("Annulé", "AbortError");
      const i = next++;
      const url = tileUrl(b, tiles[i], i);
      try {
        const hit = await cache.match(url);
        if (hit) {
          bytes += Number(hit.headers.get("content-length")) || 15000;
        } else {
          const res = await fetch(url, { mode: "cors", signal });
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          bytes += blob.size;
          await cache.put(url, new Response(blob, { headers: { "content-type": blob.type, "content-length": String(blob.size) } }));
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        failed++;
      }
      onProgress(++done, tiles.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { bytes, failed };
}

export async function clearTileCaches() {
  await Promise.all([caches.delete(OFFLINE_TILE_CACHE), caches.delete("tiles-v1")]);
}
