import { EARTH_R, angleDiff, bearing, distance, rad, type LatLon } from "./geo";
import { pointAt, type Track, type Turn } from "./gpx";

export type Fix = {
  lat: number;
  lon: number;
  alt: number | null;
  accuracy: number;
  /** cap GPS (deg) si fourni */
  heading: number | null;
  /** vitesse GPS (m/s) si fournie */
  speed: number | null;
  t: number;
};

export type GuideState = {
  along: number;
  distToRoute: number;
  offRoute: boolean;
  /** point le plus proche sur la trace */
  nearest: LatLon;
  /** cap de la trace à la position courante */
  routeBearing: number;
  /** cap à suivre pour rejoindre la trace */
  rejoinBearing: number;
  next: Turn | null;
  distToNext: number;
  /** manœuvre suivante si elle est enchaînée (< 80 m après) */
  then: Turn | null;
  remaining: number;
  remainingGain: number;
  progress: number;
  wrongWay: boolean;
  arrived: boolean;
};

type Projection = { dist: number; i: number; along: number; lat: number; lon: number };

/**
 * Guidage le long d'une trace GPX. Garde en mémoire la dernière position
 * projetée pour gérer les boucles et les allers-retours (on privilégie
 * toujours la portion de trace dans la continuité de la progression).
 */
export class Guide {
  private lastIdx = 0;
  private lastAlong = 0;
  private wrongWayCount = 0;
  private lastMovePos: LatLon | null = null;
  private moveBearing: number | null = null;
  private arrivedOnce = false;

  constructor(public track: Track, public offRouteThreshold = 40) {}

  reset(along = 0) {
    this.lastAlong = along;
    this.lastIdx = pointAt(this.track, along).i;
    this.wrongWayCount = 0;
    this.arrivedOnce = false;
  }

  private project(pos: LatLon, from: number, to: number): Projection {
    const pts = this.track.pts;
    const cosLat = Math.cos(rad(pos.lat));
    let best: Projection = { dist: Infinity, i: 0, along: 0, lat: pos.lat, lon: pos.lon };
    let bestScore = Infinity;
    const end = Math.min(to, pts.length - 1);
    for (let i = Math.max(0, from); i < end; i++) {
      const a = pts[i], b = pts[i + 1];
      const x1 = rad(a.lon - pos.lon) * EARTH_R * cosLat, y1 = rad(a.lat - pos.lat) * EARTH_R;
      const x2 = rad(b.lon - pos.lon) * EARTH_R * cosLat, y2 = rad(b.lat - pos.lat) * EARTH_R;
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
      let u = l2 ? -(x1 * dx + y1 * dy) / l2 : 0;
      u = Math.max(0, Math.min(1, u));
      const d = Math.hypot(x1 + u * dx, y1 + u * dy);
      // pénalité légère pour les portions éloignées de la progression (allers-retours)
      const along = a.d + u * (b.d - a.d);
      const score = d + Math.max(0, Math.abs(along - this.lastAlong) - 300) * 0.02;
      if (score < bestScore) {
        bestScore = score;
        best = { dist: d, i, along, lat: a.lat + u * (b.lat - a.lat), lon: a.lon + u * (b.lon - a.lon) };
      }
    }
    return best;
  }

  update(fix: Fix): GuideState {
    const t = this.track;
    const pos = { lat: fix.lat, lon: fix.lon };
    let pr = this.project(pos, this.lastIdx - 40, this.lastIdx + 400);
    if (pr.dist > this.offRouteThreshold) {
      const g = this.project(pos, 0, t.pts.length);
      if (g.dist < pr.dist - 5) pr = g;
    }
    const offRoute = pr.dist > this.offRouteThreshold;
    if (!offRoute) {
      this.lastIdx = pr.i;
      this.lastAlong = pr.along;
    }
    const along = offRoute ? this.lastAlong : pr.along;

    // Cap de déplacement : GPS si fiable, sinon calculé sur 12 m de mouvement
    if (!this.lastMovePos) this.lastMovePos = pos;
    else if (distance(this.lastMovePos, pos) >= 12) {
      this.moveBearing = bearing(this.lastMovePos, pos);
      this.lastMovePos = pos;
    }
    const heading = fix.heading != null && (fix.speed ?? 0) > 1 ? fix.heading : this.moveBearing;

    const ahead = pointAt(t, Math.min(t.total, pr.along + 15));
    const behind = pointAt(t, Math.max(0, pr.along - 5));
    const routeBearing = bearing(behind, ahead);

    // Mauvais sens : cap opposé à la trace sur plusieurs mesures consécutives
    if (!offRoute && heading != null && (fix.speed == null || fix.speed > 0.6) && Math.abs(angleDiff(heading, routeBearing)) > 140) {
      this.wrongWayCount++;
    } else this.wrongWayCount = 0;

    const idx = t.turns.findIndex((tn) => tn.d > along + 8);
    const next = idx >= 0 ? t.turns[idx] : null;
    const then = next && idx + 1 < t.turns.length && t.turns[idx + 1].d - next.d < 80 ? t.turns[idx + 1] : null;
    const remaining = Math.max(0, t.total - along);
    const gainHere = t.gainAt[pointAt(t, along).i] ?? 0;

    if (!offRoute && remaining < 30) this.arrivedOnce = true;

    return {
      along,
      distToRoute: pr.dist,
      offRoute,
      nearest: { lat: pr.lat, lon: pr.lon },
      routeBearing,
      rejoinBearing: bearing(pos, pr),
      next,
      distToNext: next ? next.d - along : 0,
      then,
      remaining,
      remainingGain: Math.max(0, t.gain - gainHere),
      progress: t.total ? along / t.total : 0,
      wrongWay: this.wrongWayCount >= 3,
      arrived: this.arrivedOnce,
    };
  }
}

// ---------------------------------------------------------------------------
// Annonces vocales

export class Announcer {
  private said = new Set<string>();
  private state: { off: boolean; wrong: boolean; arrived: boolean } = { off: false, wrong: false, arrived: false };

  constructor(private speak: (text: string) => void) {}

  reset() {
    this.said.clear();
    this.state = { off: false, wrong: false, arrived: false };
  }

  onStart(g: GuideState) {
    const km = (g.remaining / 1000).toFixed(1).replace(".", ",");
    this.speak(`Navigation démarrée. ${km} kilomètres jusqu'à l'arrivée.`);
  }

  update(g: GuideState, speed: number) {
    if (g.arrived && !this.state.arrived) {
      this.state.arrived = true;
      this.speak("Vous êtes arrivé. Bravo !");
      return;
    }
    if (g.offRoute !== this.state.off) {
      this.state.off = g.offRoute;
      this.speak(g.offRoute ? "Vous êtes hors itinéraire." : "De retour sur l'itinéraire.");
      return;
    }
    if (g.offRoute) return;
    if (g.wrongWay !== this.state.wrong) {
      this.state.wrong = g.wrongWay;
      if (g.wrongWay) this.speak("Attention, vous allez dans le mauvais sens. Faites demi-tour.");
      return;
    }
    const n = g.next;
    if (!n || n.maneuver === "arrive") return;
    // Annonce anticipée : ~45 s avant, bornée entre 120 et 400 m
    const early = Math.min(400, Math.max(120, speed * 45));
    const now = Math.max(25, speed * 8);
    const thenTxt = g.then && g.then.maneuver !== "arrive" ? `, puis ${g.then.text.toLowerCase()}` : "";
    if (g.distToNext <= now && !this.said.has(`${n.i}:now`)) {
      this.said.add(`${n.i}:now`).add(`${n.i}:early`);
      this.speak(`${n.text}${thenTxt}.`);
    } else if (g.distToNext <= early && g.distToNext > now * 2 && !this.said.has(`${n.i}:early`)) {
      this.said.add(`${n.i}:early`);
      const d = g.distToNext >= 100 ? Math.round(g.distToNext / 50) * 50 : Math.round(g.distToNext / 10) * 10;
      this.speak(`Dans ${d} mètres, ${n.text.toLowerCase()}.`);
    }
  }
}

export function speakFr(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "fr-FR";
  u.rate = 1.05;
  const fr = speechSynthesis.getVoices().find((v) => v.lang.startsWith("fr"));
  if (fr) u.voice = fr;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
