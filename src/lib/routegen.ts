"use client";

import { bearing, distance, offset, type LatLon } from "./geo";
import { buildTrack } from "./gpx";
import { trimSpurs } from "./spurs";
import type { StravaSegment } from "./strava";
import type { ActivityType, RawPoint } from "./types";

/**
 * Génération d'itinéraires en boucle (preuve de concept, façon Strava).
 *
 * Le routage passe par BRouter (brouter.de), un calculateur libre basé sur
 * OpenStreetMap, avec des profils randonnée et vélo qui préfèrent sentiers et
 * petites routes. On place quelques points de passage autour du départ, BRouter
 * relie le tout par les chemins, on retire les allers-retours faits pour toucher
 * un point mal placé, puis on ajuste la taille de la boucle pour approcher la
 * distance voulue : sans ces bouts, la boucle s'agrandit et va plus loin. Avec des segments Strava, la boucle passe par
 * chacun d'eux dans leur sens.
 */

export type Generated = {
  points: RawPoint[];
  distance: number;
  gain: number;
  loss: number;
  /** points de passage envoyés au routeur (affichés sur la carte) */
  via: LatLon[];
};

const PROFILE: Record<ActivityType, string> = {
  run: "hiking-mountain",
  hike: "hiking-mountain",
  ride: "trekking",
};

const MESSAGES: [RegExp, string][] = [
  [/not mapped|no track found|datafile/i, "Pas de chemin connu à cet endroit : déplace le départ vers un sentier ou une route."],
  [/island/i, "Un point de passage tombe sur une zone isolée du réseau : essaie une autre proposition."],
];

/** Le routeur n'a pas trouvé de chemin pour ces points (pas une panne réseau). */
class RoutingError extends Error {}

async function brouter(points: LatLon[], type: ActivityType, signal?: AbortSignal): Promise<RawPoint[]> {
  const lonlats = points.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join("|");
  let res: Response;
  try {
    res = await fetch(`https://brouter.de/brouter?lonlats=${lonlats}&profile=${PROFILE[type]}&alternativeidx=0&format=geojson`, { signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Error("Calcul impossible : la génération d'itinéraire demande du réseau.");
  }
  if (!res.ok) {
    const text = await res.text();
    if (/retry later/i.test(text)) throw new Error("Le serveur de calcul (brouter.de) est très sollicité : réessaie dans une minute.");
    const known = MESSAGES.find(([re]) => re.test(text))?.[1];
    if (known) throw new RoutingError(known);
    throw new Error(`Calcul d'itinéraire impossible (${res.status}).`);
  }
  const gj = (await res.json()) as { features: { geometry: { coordinates: [number, number, number?][] } }[] };
  return gj.features[0].geometry.coordinates.map(([lon, lat, ele]) => [lat, lon, ele ?? null]);
}

/** Trace finale : sans les allers-retours faits pour toucher un point de passage. */
function summarize(raw: RawPoint[], via: LatLon[]): Generated {
  const points = trimSpurs(raw);
  const t = buildTrack(points);
  return { points, distance: t.total, gain: t.gain, loss: t.loss, via };
}

/**
 * Points d'une boucle « carrée » qui passe par le départ : le centre est à `r`
 * du départ dans la direction `dir`, et les trois autres coins sont sur le cercle.
 */
function loopVia(start: LatLon, dir: number, r: number) {
  const center = offset(start, dir, r);
  return [1, 2, 3].map((k) => offset(center, dir + 180 + k * 90, r));
}

/** Direction de la n-ième proposition : l'angle d'or répartit bien les essais. */
export const variantDirection = (variant: number) => (variant * 137.5) % 360;

export async function generateLoop(
  start: LatLon,
  target: number,
  type: ActivityType,
  variant: number,
  signal?: AbortSignal
): Promise<Generated> {
  let dir = variantDirection(variant);
  // périmètre du carré inscrit ≈ 5,66 r, et les chemins rallongent d'environ 25 %
  let r = target / 7;
  // La longueur ne croît pas régulièrement avec r : les points de passage se
  // raccrochent à d'autres chemins. On encadre donc r (trop court / trop long),
  // on coupe l'intervalle en deux à chaque essai et on garde le meilleur.
  let lo = 0, hi = Infinity;
  let best: Generated | null = null;
  let lastError: unknown = null;
  for (let i = 0; i < 6; i++) {
    const via = loopVia(start, dir, r);
    let g: Generated;
    try {
      g = summarize(await brouter([start, ...via, start], type, signal), via);
    } catch (e) {
      // point de passage hors réseau (îlot, glacier, zone sans chemin) :
      // on tourne la boucle et on la réduit un peu, puis on recommence l'encadrement
      if (!(e instanceof RoutingError)) throw e;
      lastError = e;
      dir += 35;
      r *= 0.9;
      lo = 0;
      hi = Infinity;
      continue;
    }
    if (!best || Math.abs(g.distance - target) < Math.abs(best.distance - target)) best = g;
    if (Math.abs(g.distance - target) / target < 0.1) break;
    if (g.distance > target) hi = r;
    else lo = r;
    const next = lo > 0 && hi < Infinity ? (lo + hi) / 2 : r * Math.min(2, Math.max(0.5, target / g.distance));
    if (Math.abs(next - r) < r * 0.03) break;
    r = next;
  }
  if (!best) throw lastError;
  return best;
}

/** Quelques points le long d'un segment pour forcer le routeur à le suivre. */
function samples(seg: StravaSegment, every = 400, max = 6) {
  const out: LatLon[] = [];
  let acc = 0;
  for (let i = 1; i < seg.points.length - 1; i++) {
    acc += distance(seg.points[i - 1], seg.points[i]);
    if (acc >= every) { out.push(seg.points[i]); acc = 0; }
  }
  const step = Math.ceil(out.length / max) || 1;
  return out.filter((_, i) => i % step === 0);
}

/**
 * Boucle depuis le départ qui enchaîne les segments choisis, chacun dans son sens.
 * Les segments sont pris dans l'ordre des angles autour du départ pour former
 * une boucle plutôt que des allers-retours.
 */
export async function generateThroughSegments(
  start: LatLon,
  segments: StravaSegment[],
  type: ActivityType,
  signal?: AbortSignal
): Promise<Generated> {
  const ordered = [...segments].sort((a, b) => bearing(start, a.start) - bearing(start, b.start));
  const via = ordered.flatMap((s) => [s.start, ...samples(s), s.end]);
  return summarize(await brouter([start, ...via, start], type, signal), via);
}
