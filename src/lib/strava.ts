"use client";

import { useSyncExternalStore } from "react";
import { distance, offset, type LatLon } from "./geo";
import type { ActivityType } from "./types";

/**
 * Segments Strava (preuve de concept).
 *
 * L'API `segments/explore` renvoie les 10 segments les plus populaires d'une zone.
 * Elle demande un jeton d'accès. Sans serveur pour l'OAuth (le secret client ne doit
 * pas être dans l'app), l'utilisateur colle le jeton affiché sur
 * strava.com/settings/api (« Your Access Token », portée `read`, valable 6 h).
 * Le jeton reste sur l'appareil, hors de la sauvegarde JSON.
 */

export type StravaSegment = {
  id: number;
  name: string;
  /** mètres */
  distance: number;
  /** pente moyenne en % */
  avgGrade: number;
  /** 0 = pas de catégorie, 1 à 4, 5 = hors catégorie */
  climbCategory: number;
  elevDifference: number;
  start: LatLon;
  end: LatLon;
  points: LatLon[];
};

const TOKEN_KEY = "trail-nav:strava-token";
const listeners = new Set<() => void>();

const readToken = () => {
  try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; }
};

export function setStravaToken(t: string) {
  try {
    if (t.trim()) localStorage.setItem(TOKEN_KEY, t.trim());
    else localStorage.removeItem(TOKEN_KEY);
  } catch {}
  listeners.forEach((l) => l());
}

/** Jeton Strava enregistré sur l'appareil (vide pendant le rendu statique). */
export function useStravaToken() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => void listeners.delete(l); },
    readToken,
    () => ""
  );
}

/** Décode une polyline encodée Google (précision 5), format utilisé par Strava. */
export function decodePolyline(s: string): LatLon[] {
  const out: LatLon[] = [];
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    let shift = 0, result = 0, b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lon += next();
    out.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return out;
}

type ApiSegment = {
  id: number;
  name: string;
  distance: number;
  avg_grade: number;
  climb_category: number;
  elev_difference: number;
  start_latlng: [number, number];
  end_latlng: [number, number];
  points: string;
};

/** Segments populaires dans un rayon `radius` (m) autour de `center`. */
export async function exploreSegments(token: string, center: LatLon, radius: number, type: ActivityType, signal?: AbortSignal) {
  const sw = offset(offset(center, 180, radius), 270, radius);
  const ne = offset(offset(center, 0, radius), 90, radius);
  const bounds = [sw.lat, sw.lon, ne.lat, ne.lon].map((v) => v.toFixed(5)).join(",");
  const activity = type === "ride" ? "riding" : "running";
  const res = await fetch(`https://www.strava.com/api/v3/segments/explore?bounds=${bounds}&activity_type=${activity}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (res.status === 401) throw new Error("Jeton Strava invalide ou expiré (il dure 6 h) : recopie-le depuis strava.com/settings/api.");
  if (res.status === 429) throw new Error("Limite de requêtes Strava atteinte, réessaie dans 15 minutes.");
  if (!res.ok) throw new Error(`Strava : erreur ${res.status}`);
  const { segments } = (await res.json()) as { segments: ApiSegment[] };
  return segments
    .map<StravaSegment>((s) => ({
      id: s.id,
      name: s.name,
      distance: s.distance,
      avgGrade: s.avg_grade,
      climbCategory: s.climb_category,
      elevDifference: s.elev_difference,
      start: { lat: s.start_latlng[0], lon: s.start_latlng[1] },
      end: { lat: s.end_latlng[0], lon: s.end_latlng[1] },
      points: decodePolyline(s.points),
    }))
    .sort((a, b) => distance(center, a.start) - distance(center, b.start));
}

export const climbLabel = (c: number) => (c === 5 ? "HC" : c > 0 ? `Cat. ${5 - c}` : null);
