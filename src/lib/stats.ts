import { distance } from "./geo";
import type { Activity } from "./types";

export function startOfWeek(ts: number) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // lundi
  return d.getTime();
}

export function sum(acts: Activity[]) {
  return acts.reduce(
    (s, a) => ({ distance: s.distance + a.distance, time: s.time + a.movingTime, gain: s.gain + a.gain, count: s.count + 1 }),
    { distance: 0, time: 0, gain: 0, count: 0 }
  );
}

/** Distance par semaine sur les N dernières semaines (la plus ancienne d'abord). */
export function weekly(acts: Activity[], weeks = 12) {
  const now = startOfWeek(Date.now());
  return Array.from({ length: weeks }, (_, i) => {
    const from = now - (weeks - 1 - i) * 7 * 864e5;
    const to = from + 7 * 864e5;
    const list = acts.filter((a) => a.startedAt >= from && a.startedAt < to);
    return { from, ...sum(list) };
  });
}

/** Jours actifs de la semaine en cours (0 = lundi). */
export function weekDays(acts: Activity[]) {
  const from = startOfWeek(Date.now());
  const days = new Array(7).fill(0);
  for (const a of acts) if (a.startedAt >= from) days[(new Date(a.startedAt).getDay() + 6) % 7] += a.distance;
  return days;
}

/** Splits au kilomètre calculés depuis la trace horodatée (pauses exclues). */
export function splits(a: Activity) {
  const out: { km: number; dist: number; time: number; gain: number }[] = [];
  let d = 0, t = 0, g = 0, splitD = 0, splitT = 0, splitG = 0, ref: number | null = null;
  for (const seg of a.segments) {
    for (let i = 1; i < seg.length; i++) {
      const p = seg[i - 1], q = seg[i];
      const dd = distance({ lat: p[0], lon: p[1] }, { lat: q[0], lon: q[1] });
      const dt = (q[3] - p[3]) / 1000;
      if (q[2] != null) {
        if (ref == null) ref = q[2];
        const diff = q[2] - ref;
        if (Math.abs(diff) >= 3) { if (diff > 0) g += diff; ref = q[2]; }
      }
      d += dd; t += dt;
      if (d - splitD >= 1000) {
        out.push({ km: out.length + 1, dist: d - splitD, time: t - splitT, gain: g - splitG });
        splitD = d; splitT = t; splitG = g;
      }
    }
  }
  if (d - splitD > 50) out.push({ km: out.length + 1, dist: d - splitD, time: t - splitT, gain: g - splitG });
  return out;
}

/** Échantillons altitude / distance pour le profil. */
export function elevationSamples(a: Activity) {
  const out: { d: number; ele: number }[] = [];
  let d = 0, prev: [number, number] | null = null;
  for (const seg of a.segments) {
    for (const p of seg) {
      if (prev) d += distance({ lat: prev[0], lon: prev[1] }, { lat: p[0], lon: p[1] });
      prev = [p[0], p[1]];
      if (p[2] != null) out.push({ d, ele: p[2] });
    }
    prev = null;
  }
  return out;
}

export const thisWeek = (acts: Activity[]) => sum(acts.filter((a) => a.startedAt >= startOfWeek(Date.now())));
export const todayIndex = () => (new Date().getDay() + 6) % 7;
export const greeting = () => (new Date().getHours() < 18 ? "Bonjour" : "Bonsoir");
