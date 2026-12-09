import { distance } from "./geo";
import { elevationStats } from "./gpx";
import type { Fix } from "./nav";
import type { RecPoint } from "./types";

export type RecorderSnapshot = {
  startedAt: number;
  segments: RecPoint[][];
  distance: number;
  movingTime: number;
  maxSpeed: number;
  splits: number[];
  paused: boolean;
  autoPaused: boolean;
};

const MAX_ACCURACY = 35; // m : au-delà la mesure est ignorée
const AUTO_PAUSE_SPEED = 0.5; // m/s
const AUTO_PAUSE_DELAY = 10_000;
const RESUME_SPEED = 0.9;

/**
 * Enregistre la trace : filtre le bruit GPS, cumule distance / temps en
 * mouvement, gère la pause manuelle et l'auto-pause, découpe les splits au km.
 */
export class Recorder {
  startedAt = 0;
  segments: RecPoint[][] = [[]];
  distance = 0;
  movingTime = 0; // ms
  maxSpeed = 0;
  /** temps (ms) de chaque kilomètre complet */
  splits: number[] = [];
  paused = false;
  autoPaused = false;
  autoPauseEnabled = true;

  private last: Fix | null = null;
  private lastTick = 0;
  private slowSince: number | null = null;
  private splitStart = 0;
  private recent: { t: number; d: number }[] = [];

  static restore(s: RecorderSnapshot) {
    const r = new Recorder();
    Object.assign(r, { ...s, movingTime: s.movingTime });
    r.splitStart = s.splits.reduce((a, b) => a + b, 0);
    r.paused = true; // on reprend en pause après une restauration
    return r;
  }

  snapshot(): RecorderSnapshot {
    return {
      startedAt: this.startedAt,
      segments: this.segments,
      distance: this.distance,
      movingTime: this.movingTime,
      maxSpeed: this.maxSpeed,
      splits: this.splits,
      paused: this.paused,
      autoPaused: this.autoPaused,
    };
  }

  get isMoving() {
    return !this.paused && !this.autoPaused;
  }

  start(t = Date.now()) {
    this.startedAt = t;
    this.lastTick = t;
  }

  /** Appelé chaque seconde pour faire avancer le chrono. */
  tick(t = Date.now()) {
    if (t < this.lastTick) return; // position rejouée plus ancienne que le dernier passage
    if (this.isMoving && this.lastTick) this.movingTime += t - this.lastTick;
    this.lastTick = t;
    if (this.autoPauseEnabled && !this.paused && !this.autoPaused && this.slowSince && t - this.slowSince > AUTO_PAUSE_DELAY) {
      this.autoPaused = true;
    }
  }

  setPaused(p: boolean) {
    this.tick();
    this.paused = p;
    this.autoPaused = false;
    this.slowSince = null;
    if (p) this.newSegment();
  }

  private newSegment() {
    if (this.segments[this.segments.length - 1].length) this.segments.push([]);
    this.last = null;
  }

  /** Vitesse lissée sur ~10 s (m/s). */
  get speed() {
    const r = this.recent;
    if (r.length < 2 || !this.isMoving) return 0;
    const dt = (r[r.length - 1].t - r[0].t) / 1000;
    return dt > 0 ? (r[r.length - 1].d - r[0].d) / dt : 0;
  }

  /** Allure moyenne (m/s) */
  get avgSpeed() {
    return this.movingTime > 0 ? this.distance / (this.movingTime / 1000) : 0;
  }

  get currentSplit() {
    return { index: this.splits.length + 1, time: this.movingTime - this.splitStart, dist: this.distance - this.splits.length * 1000 };
  }

  get points() {
    return this.segments.flat();
  }

  get elevation() {
    return elevationStats(this.points.map((p) => p[2]));
  }

  /** Retourne le numéro du km terminé si un split vient d'être franchi. */
  add(fix: Fix, ele: number | null): number | null {
    if (this.paused || fix.accuracy > MAX_ACCURACY) return null;
    const speedGps = fix.speed ?? null;
    const prev = this.last;
    let completed: number | null = null;

    if (prev) {
      const d = distance(prev, fix);
      const dt = (fix.t - prev.t) / 1000;
      const instSpeed = speedGps ?? (dt > 0 ? d / dt : 0);
      // auto-pause
      if (instSpeed < AUTO_PAUSE_SPEED) this.slowSince ??= fix.t;
      else if (instSpeed > RESUME_SPEED) {
        this.slowSince = null;
        if (this.autoPaused) {
          this.autoPaused = false;
          this.newSegment();
          this.lastTick = fix.t;
        }
      }
      if (this.autoPaused) return null;
      // filtre anti-bruit : il faut avoir réellement bougé
      if (d < Math.max(3, Math.min(fix.accuracy, prev.accuracy) * 0.5)) return null;
      if (dt > 0 && d / dt > 40) return null; // saut aberrant (> 144 km/h)
      this.distance += d;
      if (instSpeed > this.maxSpeed && instSpeed < 30) this.maxSpeed = instSpeed;
      const km = Math.floor(this.distance / 1000);
      if (km > this.splits.length) {
        this.splits.push(this.movingTime - this.splitStart);
        this.splitStart = this.movingTime;
        completed = km;
      }
    }
    this.last = fix;
    this.segments[this.segments.length - 1].push([
      +fix.lat.toFixed(6),
      +fix.lon.toFixed(6),
      ele != null ? Math.round(ele * 10) / 10 : null,
      fix.t,
    ]);
    this.recent.push({ t: fix.t, d: this.distance });
    while (this.recent.length > 2 && fix.t - this.recent[0].t > 10_000) this.recent.shift();
    return completed;
  }
}
