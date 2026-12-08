import type { ActivityType } from "./types";

export function fmtKm(m: number, digits = m < 10000 ? 2 : 1) {
  return (m / 1000).toFixed(digits).replace(".", ",");
}

/** Distance courte pour le guidage : "350 m", "1,2 km". */
export function fmtDistShort(m: number) {
  if (m >= 1000) return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
  if (m >= 100) return `${Math.round(m / 10) * 10} m`;
  return `${Math.max(0, Math.round(m / 5) * 5)} m`;
}

export function fmtDuration(s: number, withSeconds = true) {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (!withSeconds) return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
  return h
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Allure min/km à partir d'une vitesse en m/s. */
export function fmtPace(mps: number) {
  if (!mps || mps < 0.3 || !Number.isFinite(mps)) return "–:––";
  const spk = 1000 / mps;
  if (spk > 59 * 60) return "–:––";
  return `${Math.floor(spk / 60)}:${String(Math.round(spk % 60)).padStart(2, "0")}`.replace(/:60$/, ":59");
}

export const fmtSpeed = (mps: number) => (mps * 3.6).toFixed(1).replace(".", ",");

export function speedStat(type: ActivityType, mps: number) {
  return type === "ride"
    ? { value: fmtSpeed(mps), unit: "km/h", label: "Vitesse" }
    : { value: fmtPace(mps), unit: "/km", label: "Allure" };
}

/** Estimation du temps (Munter simplifiée) : 4,5 km/h à plat + 1 h / 600 m D+. */
export const estimateDuration = (d: number, gain: number) => (d / 1000 / 4.5 + gain / 600) * 3600;

export const fmtEle = (m: number) => `${Math.round(m)} m`;

export function fmtDate(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 864e5);
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Aujourd'hui à ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Hier à ${time}`;
  return `${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} à ${time}`;
}

export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  run: "Course / Trail",
  hike: "Randonnée",
  ride: "Vélo",
};

export function defaultActivityName(type: ActivityType, ts: number) {
  const h = new Date(ts).getHours();
  const moment = h < 5 ? "de nuit" : h < 12 ? "matinale" : h < 14 ? "du midi" : h < 18 ? "de l'après-midi" : "du soir";
  const noun = { run: "Sortie trail", hike: "Randonnée", ride: "Sortie vélo" }[type];
  return `${noun} ${moment}`;
}

export function fmtBytes(b: number) {
  if (b < 1024) return `${b} o`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} Ko`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1).replace(".", ",")} Mo`;
  return `${(b / 1024 ** 3).toFixed(2).replace(".", ",")} Go`;
}
