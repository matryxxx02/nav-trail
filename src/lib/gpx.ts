import { angleDiff, bearing, distance } from "./geo";
import type { Activity, RawPoint, Route, Waypoint } from "./types";

export type ParsedGPX = { name: string; points: RawPoint[]; waypoints: Waypoint[] };

export function parseGPX(text: string): ParsedGPX {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Fichier GPX invalide");
  let nodes = [...doc.getElementsByTagName("trkpt")];
  if (!nodes.length) nodes = [...doc.getElementsByTagName("rtept")];
  if (nodes.length < 2) throw new Error("Aucun point de trace trouvé dans le GPX");
  const points: RawPoint[] = nodes.map((n) => {
    const e = n.getElementsByTagName("ele")[0];
    const ele = e ? parseFloat(e.textContent || "") : NaN;
    return [+n.getAttribute("lat")!, +n.getAttribute("lon")!, Number.isFinite(ele) ? ele : null];
  });
  const waypoints = [...doc.getElementsByTagName("wpt")].map((n) => ({
    lat: +n.getAttribute("lat")!,
    lon: +n.getAttribute("lon")!,
    name: n.getElementsByTagName("name")[0]?.textContent || "Point",
  }));
  const nm = doc.querySelector("trk > name, rte > name, metadata > name");
  return { name: nm?.textContent?.trim() || "Itinéraire", points, waypoints };
}

/** D+ / D- avec hystérésis de 3 m pour filtrer le bruit altimétrique. */
export function elevationStats(eles: (number | null)[]) {
  const vals = eles.filter((e): e is number => e != null);
  const gainAt: number[] = new Array(eles.length).fill(0);
  let gain = 0, loss = 0;
  if (vals.length < 2) return { gain, loss, gainAt, hasEle: false };
  let ref = vals[0];
  for (let i = 0; i < eles.length; i++) {
    const e = eles[i];
    if (e != null) {
      const diff = e - ref;
      if (Math.abs(diff) >= 3) {
        if (diff > 0) gain += diff;
        else loss -= diff;
        ref = e;
      }
    }
    gainAt[i] = gain;
  }
  return { gain, loss, gainAt, hasEle: true };
}

function smooth(eles: (number | null)[], k = 3) {
  if (eles.some((e) => e == null)) return eles;
  const v = eles as number[];
  return v.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(v.length - 1, i + k); j++) { s += v[j]; n++; }
    return s / n;
  });
}

export function routeFromGPX(g: ParsedGPX): Omit<Route, "id" | "createdAt"> {
  const pts = g.points.filter(
    (p, i) => i === 0 || p[0] !== g.points[i - 1][0] || p[1] !== g.points[i - 1][1]
  );
  const t = buildTrack(pts);
  return {
    name: g.name,
    points: pts,
    waypoints: g.waypoints,
    distance: t.total,
    gain: t.gain,
    loss: t.loss,
  };
}

// ---------------------------------------------------------------------------
// Trace enrichie (calculée à la volée, jamais stockée)

export type TrackPoint = { lat: number; lon: number; ele: number | null; d: number };

export type Maneuver =
  | "slight-left" | "left" | "sharp-left"
  | "slight-right" | "right" | "sharp-right"
  | "uturn" | "arrive";

export type Turn = {
  i: number;
  d: number;
  lat: number;
  lon: number;
  maneuver: Maneuver;
  text: string;
};

export type Track = {
  pts: TrackPoint[];
  total: number;
  gain: number;
  loss: number;
  gainAt: number[];
  hasEle: boolean;
  minEle: number;
  maxEle: number;
  turns: Turn[];
};

export function buildTrack(raw: RawPoint[]): Track {
  const eles = smooth(raw.map((p) => p[2]));
  const pts: TrackPoint[] = [];
  let d = 0;
  raw.forEach((p, i) => {
    const pt = { lat: p[0], lon: p[1], ele: eles[i], d: 0 };
    if (i) d += distance(pts[i - 1], pt);
    pt.d = d;
    pts.push(pt);
  });
  const { gain, loss, gainAt, hasEle } = elevationStats(eles);
  const ev = pts.map((p) => p.ele).filter((e): e is number => e != null);
  return {
    pts,
    total: d,
    gain,
    loss,
    gainAt,
    hasEle,
    minEle: ev.length ? Math.min(...ev) : 0,
    maxEle: ev.length ? Math.max(...ev) : 0,
    turns: detectTurns(pts, d),
  };
}

/** Détection des changements de direction : angle entre le cap 30 m avant et 30 m après. */
function detectTurns(pts: TrackPoint[], total: number): Turn[] {
  const W = 30, THRESHOLD = 35, SUPPRESS = 40;
  const delta = new Array(pts.length).fill(0);
  let a = 0, b = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    while (a < i - 1 && pts[i].d - pts[a + 1].d >= W) a++;
    if (b <= i) b = i + 1;
    while (b < pts.length - 1 && pts[b].d - pts[i].d < W) b++;
    if (pts[i].d - pts[a].d < W * 0.5 || pts[b].d - pts[i].d < W * 0.5) continue;
    delta[i] = angleDiff(bearing(pts[a], pts[i]), bearing(pts[i], pts[b]));
  }
  const turns: Turn[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const v = Math.abs(delta[i]);
    if (v < THRESHOLD || pts[i].d < 15 || total - pts[i].d < 15) continue;
    let isMax = true;
    for (let j = i - 1; j >= 0 && pts[i].d - pts[j].d <= SUPPRESS; j--)
      if (Math.abs(delta[j]) > v) { isMax = false; break; }
    for (let j = i + 1; isMax && j < pts.length && pts[j].d - pts[i].d <= SUPPRESS; j++)
      if (Math.abs(delta[j]) >= v) isMax = false;
    if (isMax) turns.push({ i, d: pts[i].d, lat: pts[i].lat, lon: pts[i].lon, ...describe(delta[i]) });
  }
  const last = pts[pts.length - 1];
  turns.push({ i: pts.length - 1, d: total, lat: last.lat, lon: last.lon, maneuver: "arrive", text: "Arrivée" });
  return turns;
}

function describe(delta: number): { maneuver: Maneuver; text: string } {
  const right = delta > 0;
  const side = right ? "droite" : "gauche";
  const v = Math.abs(delta);
  if (v >= 150) return { maneuver: "uturn", text: "Faire demi-tour" };
  if (v >= 110) return { maneuver: right ? "sharp-right" : "sharp-left", text: `Virage serré à ${side}` };
  if (v >= 60) return { maneuver: right ? "right" : "left", text: `Tourner à ${side}` };
  return { maneuver: right ? "slight-right" : "slight-left", text: `Légèrement à ${side}` };
}

/** Point interpolé à la distance d le long de la trace. */
export function pointAt(track: Track, d: number) {
  const pts = track.pts;
  d = Math.max(0, Math.min(track.total, d));
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (pts[m].d <= d) lo = m; else hi = m;
  }
  const l = pts[hi].d - pts[lo].d;
  const u = l ? (d - pts[lo].d) / l : 0;
  const a = pts[lo], b = pts[hi];
  return {
    i: lo,
    lat: a.lat + u * (b.lat - a.lat),
    lon: a.lon + u * (b.lon - a.lon),
    ele: a.ele != null && b.ele != null ? a.ele + u * (b.ele - a.ele) : null,
  };
}

// ---------------------------------------------------------------------------
// Export

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function routeToGPX(r: Route) {
  const pts = r.points
    .map(([lat, lon, ele]) => `<trkpt lat="${lat}" lon="${lon}">${ele != null ? `<ele>${ele.toFixed(1)}</ele>` : ""}</trkpt>`)
    .join("");
  const wpts = r.waypoints
    .map((w) => `<wpt lat="${w.lat}" lon="${w.lon}"><name>${esc(w.name)}</name></wpt>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Trail Nav" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${esc(r.name)}</name></metadata>${wpts}<trk><name>${esc(r.name)}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}

export function activityToGPX(a: Activity) {
  const segs = a.segments
    .map(
      (seg) =>
        `<trkseg>${seg
          .map(([lat, lon, ele, t]) => `<trkpt lat="${lat}" lon="${lon}">${ele != null ? `<ele>${ele.toFixed(1)}</ele>` : ""}<time>${new Date(t).toISOString()}</time></trkpt>`)
          .join("")}</trkseg>`
    )
    .join("");
  const type = { run: "running", hike: "hiking", ride: "cycling" }[a.type];
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Trail Nav" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${esc(a.name)}</name><time>${new Date(a.startedAt).toISOString()}</time></metadata><trk><name>${esc(a.name)}</name><type>${type}</type>${segs}</trk></gpx>`;
}

export function downloadText(filename: string, text: string, mime = "application/gpx+xml") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "trace";
