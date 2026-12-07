"use client";

import { useSyncExternalStore } from "react";
import type { ActivityType } from "./types";

export type Settings = {
  voice: boolean;
  basemap: string;
  offRouteThreshold: number;
  autoPause: boolean;
  activityType: ActivityType;
  /** "heading" : la carte tourne avec ton déplacement ; "north" : nord en haut */
  mapOrientation: "heading" | "north";
  /** annonce vocale à chaque kilomètre */
  splitAnnounce: boolean;
  athleteName: string;
};

export const DEFAULT_SETTINGS: Settings = {
  voice: true,
  basemap: "ign-plan",
  offRouteThreshold: 40,
  autoPause: true,
  activityType: "run",
  mapOrientation: "heading",
  splitAnnounce: true,
  athleteName: "",
};

const KEY = "trail-nav:settings";
const listeners = new Set<() => void>();
let cache: Settings | null = null;

function read(): Settings {
  if (cache) return cache;
  try {
    cache = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    cache = { ...DEFAULT_SETTINGS };
  }
  return cache!;
}

export function getSettings() {
  return typeof window === "undefined" ? DEFAULT_SETTINGS : read();
}

export function updateSettings(patch: Partial<Settings>) {
  cache = { ...read(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) { cache = null; l(); }
  };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
}

export function useSettings(): [Settings, typeof updateSettings] {
  const s = useSyncExternalStore(subscribe, read, () => DEFAULT_SETTINGS);
  return [s, updateSettings];
}
