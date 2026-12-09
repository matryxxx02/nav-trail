"use client";

import { useSyncExternalStore } from "react";
import { saveActivity } from "./db";
import type { Fix } from "./nav";
import type { Activity, Route } from "./types";

/**
 * Pont optionnel vers l'app native qui embarque la webview.
 * Compatible React Native WebView, WKWebView (messageHandlers.trailNav)
 * et Android (addJavascriptInterface(..., "TrailNavAndroid")).
 * Sans app native, tout est ignoré silencieusement.
 */
type NativeEvent =
  | { type: "session:start"; routeId?: string }
  | { type: "session:pause" | "session:resume" | "session:stop" }
  | { type: "location:watch" | "location:unwatch" }
  | { type: "activity:saved"; id: string }
  | { type: "route:sendToWatch"; route: Route };

declare global {
  interface Window {
    /** API exposée à l'app native (appelée via callAsyncJavaScript). */
    trailNavNative?: {
      receiveActivity(a: Activity): Promise<boolean>;
      /** positions du GPS natif, y compris celles gardées pendant que la page était suspendue */
      receiveFixes(fixes: unknown): void;
      receiveLocationError(code: string): void;
    };
    /** ce que l'app native sait faire, injecté avant le chargement de la page */
    trailNavCaps?: string[];
    ReactNativeWebView?: { postMessage(msg: string): void };
    webkit?: { messageHandlers?: { trailNav?: { postMessage(msg: unknown): void } } };
    TrailNavAndroid?: { postMessage(msg: string): void };
  }
}

export function postNative(ev: NativeEvent) {
  if (typeof window === "undefined") return;
  const msg = JSON.stringify(ev);
  try {
    window.ReactNativeWebView?.postMessage(msg);
    window.webkit?.messageHandlers?.trailNav?.postMessage(ev);
    window.TrailNavAndroid?.postMessage(msg);
  } catch {}
}

export const isNativeWebView = () =>
  typeof window !== "undefined" &&
  !!(window.ReactNativeWebView || window.webkit?.messageHandlers?.trailNav || window.TrailNavAndroid);

const noop = () => () => {};
/** `true` dans une webview native (faux au rendu statique, sans erreur d'hydratation). */
export const useIsNative = () => useSyncExternalStore(noop, isNativeWebView, () => false);

/** L'app iPhone fournit le GPS (suivi aussi écran verrouillé) à la place de `navigator.geolocation`. */
export const hasNativeLocation = () =>
  typeof window !== "undefined" && !!window.trailNavCaps?.includes("location") && !!window.webkit?.messageHandlers?.trailNav;
export const useNativeLocation = () => useSyncExternalStore(noop, hasNativeLocation, () => false);

type FixListener = { onFixes(fixes: Fix[]): void; onError(code: string): void };
const fixListeners = new Set<FixListener>();

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function toFix(v: unknown): Fix | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const lat = num(o.lat), lon = num(o.lon), accuracy = num(o.accuracy), t = num(o.t);
  if (lat == null || lon == null || accuracy == null || t == null) return null;
  return { lat, lon, alt: num(o.alt), accuracy, heading: num(o.heading), speed: num(o.speed), t };
}

/**
 * Positions du GPS natif. Au retour au premier plan, celles enregistrées pendant que la page
 * était suspendue arrivent d'un bloc, triées par date.
 */
export function watchNativeLocation(l: FixListener) {
  registerNativeReceiver(); // `receiveFixes` doit exister avant que le natif n'envoie quoi que ce soit
  fixListeners.add(l);
  if (fixListeners.size === 1) postNative({ type: "location:watch" });
  return () => {
    fixListeners.delete(l);
    if (!fixListeners.size) postNative({ type: "location:unwatch" });
  };
}

/** Expose `window.trailNavNative` : l'app iPhone y injecte les activités de la montre et les positions GPS. */
export function registerNativeReceiver() {
  if (typeof window === "undefined" || window.trailNavNative) return;
  window.trailNavNative = {
    async receiveActivity(a) {
      if (!a?.id || !Array.isArray(a.segments)) return false;
      await saveActivity(a);
      return true;
    },
    receiveFixes(raw) {
      if (!Array.isArray(raw)) return;
      const fixes = raw.map(toFix).filter((f): f is Fix => f != null).sort((a, b) => a.t - b.t);
      if (fixes.length) fixListeners.forEach((l) => l.onFixes(fixes));
    },
    receiveLocationError(code) {
      fixListeners.forEach((l) => l.onError(code));
    },
  };
}

// --- Écran allumé
let lock: WakeLockSentinel | null = null;
let wanted = false;

export async function keepAwake(on: boolean) {
  wanted = on;
  try {
    if (on && !lock && "wakeLock" in navigator) {
      lock = await navigator.wakeLock.request("screen");
      lock.addEventListener("release", () => (lock = null));
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch {}
}

if (typeof document !== "undefined") {
  // le verrou est relâché quand l'app passe en arrière-plan : on le reprend au retour
  document.addEventListener("visibilitychange", () => {
    if (wanted && document.visibilityState === "visible") keepAwake(true);
  });
}

export function vibrate(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch {}
}
