"use client";

/**
 * Pont optionnel vers l'app native qui embarque la webview.
 * Compatible React Native WebView, WKWebView (messageHandlers.trailNav)
 * et Android (addJavascriptInterface(..., "TrailNavAndroid")).
 * Sans app native, tout est ignoré silencieusement.
 */
type NativeEvent =
  | { type: "session:start"; routeId?: string }
  | { type: "session:pause" | "session:resume" | "session:stop" }
  | { type: "activity:saved"; id: string };

declare global {
  interface Window {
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
