"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { kvDel, kvGet, kvSet, saveActivity, uid } from "@/lib/db";
import { defaultActivityName, fmtPace, fmtSpeed } from "@/lib/format";
import { buildTrack, pointAt, type Track } from "@/lib/gpx";
import { hasNativeLocation, keepAwake, postNative, vibrate, watchNativeLocation } from "@/lib/native";
import { Announcer, Guide, speakFr, type Fix, type GuideState } from "@/lib/nav";
import { Recorder, type RecorderSnapshot } from "@/lib/recorder";
import { getSettings } from "@/lib/settings";
import type { Activity, ActivityType, RecPoint, Route } from "@/lib/types";

export type SessionStatus = "ready" | "recording" | "paused";

type Saved = { routeId?: string; type: ActivityType; along: number; snapshot: RecorderSnapshot; savedAt: number };
const SESSION_KEY = "session";

export const getPendingSession = () => kvGet<Saved>(SESSION_KEY);
export const discardPendingSession = () => kvDel(SESSION_KEY);

export type SessionStats = {
  distance: number;
  movingTime: number;
  elapsed: number;
  speed: number;
  avgSpeed: number;
  gain: number;
  autoPaused: boolean;
  points: RecPoint[][];
  startedAt: number;
};

/** Une position plus vieille que ça est rejouée (livrée en retard par l'app native) : pas d'annonce. */
const LIVE_MAX_AGE = 10_000;

const EMPTY_STATS: SessionStats = { distance: 0, movingTime: 0, elapsed: 0, speed: 0, avgSpeed: 0, gain: 0, autoPaused: false, points: [], startedAt: 0 };

function statsOf(r: Recorder, gain: number): SessionStats {
  return {
    distance: r.distance,
    movingTime: r.movingTime / 1000,
    elapsed: r.startedAt ? (Date.now() - r.startedAt) / 1000 : 0,
    speed: r.speed,
    avgSpeed: r.avgSpeed,
    gain,
    autoPaused: r.autoPaused,
    points: r.segments.map((s) => s.slice()),
    startedAt: r.startedAt,
  };
}

/**
 * Session d'activité : GPS (ou simulation), guidage sur l'itinéraire,
 * enregistrement, annonces vocales et sauvegarde anti-crash.
 */
export function useSession(route: Route | undefined, opts: { resume?: boolean } = {}) {
  const track = useMemo<Track | null>(() => (route ? buildTrack(route.points) : null), [route]);
  const guideRef = useRef<Guide | null>(null);
  const recRef = useRef(new Recorder());
  const gainRef = useRef({ n: 0, gain: 0 });
  const statusRef = useRef<SessionStatus>("ready");
  const guideStateRef = useRef<GuideState | null>(null);
  const voiceRef = useRef(getSettings().voice);
  const [type, setType] = useState<ActivityType>(() => getSettings().activityType);
  const [status, setStatusState] = useState<SessionStatus>("ready");
  const [fix, setFix] = useState<Fix | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [guide, setGuide] = useState<GuideState | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [stats, setStats] = useState<SessionStats>(EMPTY_STATS);
  const [voice, setVoiceState] = useState(() => getSettings().voice);
  const [sim, setSim] = useState<{ on: boolean; factor: number }>({ on: false, factor: 5 });
  const announcerRef = useRef<Announcer | null>(null);
  /** date de la dernière position et plus grand trou entre deux positions depuis le passage en arrière-plan */
  const lastFixTRef = useRef(0);
  const fixGapRef = useRef(0);
  /** dernier passage du chrono : un saut révèle une page suspendue */
  const lastTickRef = useRef(0);
  /** chrono gelé jusqu'à cette date, en attendant les positions rejouées */
  const tickHoldRef = useRef(0);
  // créé à la demande (hors rendu) : lit l'état de la voix au moment de parler
  const announcer = () => (announcerRef.current ??= new Announcer((t) => voiceRef.current && speakFr(t)));

  const setStatus = (s: SessionStatus) => {
    statusRef.current = s;
    setStatusState(s);
  };

  const refreshStats = useCallback(() => {
    const r = recRef.current;
    // le D+ est recalculé seulement quand des points ont été ajoutés
    const n = r.segments.reduce((a, s) => a + s.length, 0);
    if (n !== gainRef.current.n) gainRef.current = { n, gain: r.elevation.gain };
    setStats(statsOf(r, gainRef.current.gain));
  }, []);

  const setVoice = (v: boolean) => {
    voiceRef.current = v;
    setVoiceState(v);
    if (!v && typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  };

  // Guide : créé quand la trace est disponible
  useEffect(() => {
    guideRef.current = track ? new Guide(track, getSettings().offRouteThreshold) : null;
  }, [track]);

  // Reprise d'une session interrompue (crash, webview tuée, rechargement)
  useEffect(() => {
    if (!opts.resume) return;
    let alive = true;
    getPendingSession().then((s) => {
      if (!s || !alive) return;
      const r = Recorder.restore(s.snapshot);
      r.autoPauseEnabled = getSettings().autoPause;
      recRef.current = r;
      setType(s.type);
      guideRef.current?.reset(s.along);
      setStatus("paused");
      refreshStats();
    });
    return () => { alive = false; };
  }, [opts.resume, track, refreshStats]);

  const persist = useCallback(() => {
    const saved: Saved = {
      routeId: route?.id,
      type,
      along: guideStateRef.current?.along ?? 0,
      snapshot: recRef.current.snapshot(),
      savedAt: Date.now(),
    };
    return kvSet(SESSION_KEY, saved).catch(() => {});
  }, [route?.id, type]);

  const onFix = useEffectEvent((f: Fix) => {
    if (lastFixTRef.current) fixGapRef.current = Math.max(fixGapRef.current, f.t - lastFixTRef.current);
    lastFixTRef.current = f.t;
    // position rejouée (téléphone verrouillé, app native) : on l'enregistre sans annonce ni vibration
    const live = Date.now() - f.t < LIVE_MAX_AGE;
    setFix(f);
    // cap : GPS en mouvement, sinon direction de la trace (plus bas), sinon dernier connu
    if (f.heading != null && (f.speed ?? 0) > 1) setHeading(f.heading);
    const recording = statusRef.current === "recording";
    let g: GuideState | null = null;
    const guideObj = guideRef.current;
    if (guideObj) {
      g = guideObj.update(f);
      const prev = guideStateRef.current;
      guideStateRef.current = g;
      setGuide(g);
      if (!(f.heading != null && (f.speed ?? 0) > 1) && !g.offRoute) setHeading(g.routeBearing);
      if (recording && live) {
        announcer().update(g, recRef.current.speed || 2.5);
        if (g.offRoute && !prev?.offRoute) vibrate([200, 100, 200]);
        if (g.next && prev?.next?.i === g.next.i && g.distToNext < 30 && prev.distToNext >= 30) vibrate(150);
      }
    }
    const r = recRef.current;
    if (recording && f.t >= r.startedAt) {
      // altitude : celle (lissée) de la trace quand on est dessus, sinon GPS
      const ele = g && !g.offRoute && guideObj?.track.hasEle ? pointAt(guideObj.track, g.along).ele : f.alt;
      // chrono et auto-pause suivent l'heure des positions rejouées
      if (!live) r.tick(f.t);
      const km = r.add(f, ele);
      if (km && live && getSettings().splitAnnounce && voiceRef.current) {
        const last = r.splits[r.splits.length - 1] / 1000;
        const pace = type === "ride" ? `${fmtSpeed(1000 / last)} kilomètres heure` : `allure ${fmtPace(1000 / last).replace(":", " minutes ")}`;
        setTimeout(() => speakFr(`Kilomètre ${km}, ${pace}.`), 2500);
      }
    }
  });

  // GPS réel (désactivé en simulation)
  useEffect(() => {
    if (sim.on) return;
    // dans l'app iPhone : GPS natif, qui continue écran verrouillé
    if (hasNativeLocation()) {
      return watchNativeLocation({
        onFixes(fixes) {
          setGpsError(null);
          const fresh = fixes.filter((f) => f.t > lastFixTRef.current);
          fresh.forEach((f) => onFix(f));
          if (fresh.length && Date.now() - fresh[0].t >= LIVE_MAX_AGE) {
            // rattrapage fait : le chrono repart de la dernière position rejouée
            lastTickRef.current = Date.now();
            tickHoldRef.current = 0;
            refreshStats();
          }
        },
        onError: () => setGpsError("Autorise l'accès à ta position pour démarrer."),
      });
    }
    if (!("geolocation" in navigator)) {
      queueMicrotask(() => setGpsError("La géolocalisation n'est pas disponible sur cet appareil."));
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setGpsError(null);
        onFix({
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          alt: p.coords.altitude,
          accuracy: p.coords.accuracy,
          heading: p.coords.heading != null && !Number.isNaN(p.coords.heading) ? p.coords.heading : null,
          speed: p.coords.speed,
          t: p.timestamp || Date.now(),
        });
      },
      (err) =>
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? "Autorise l'accès à ta position pour démarrer."
            : "Signal GPS indisponible. Mets-toi à découvert."
        ),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [sim.on, refreshStats]);

  // Simulation : on avance le long de la trace avec un peu de bruit GPS
  const simDist = useRef(0);
  useEffect(() => {
    if (!sim.on || !track) return;
    simDist.current = guideStateRef.current?.along ?? 0;
    const step = 2.8 * sim.factor; // ~10 km/h × facteur
    const id = setInterval(() => {
      const paused = statusRef.current === "paused";
      if (!paused) simDist.current = Math.min(track.total, simDist.current + step);
      const p = pointAt(track, simDist.current);
      const n = () => (Math.random() - 0.5) * 0.00003;
      onFix({ lat: p.lat + n(), lon: p.lon + n(), alt: p.ele, accuracy: 5, heading: null, speed: paused ? 0 : step, t: Date.now() });
    }, 1000);
    return () => clearInterval(id);
  }, [sim.on, sim.factor, track]);

  // Chrono + sauvegarde périodique
  useEffect(() => {
    if (status === "ready") return;
    let n = 0;
    lastTickRef.current = Date.now();
    tickHoldRef.current = 0;
    const id = setInterval(() => {
      const now = Date.now();
      const suspended = now - lastTickRef.current > 5000;
      lastTickRef.current = now;
      // Page suspendue (app native en arrière-plan) : on attend quelques secondes les positions
      // rejouées, qui font avancer le chrono à leur heure, au lieu de compter tout le trou en mouvement.
      if (suspended && hasNativeLocation()) tickHoldRef.current = now + 5000;
      if (now < tickHoldRef.current) return;
      recRef.current.tick();
      refreshStats();
      if (++n % 10 === 0) persist();
    }, 1000);
    return () => clearInterval(id);
  }, [status, persist, refreshStats]);

  // Sauvegarde aussi quand l'app passe en arrière-plan. Écran verrouillé, iOS coupe le
  // GPS de l'app web : au retour, le trou est relié en ligne droite et on prévient.
  // Dans l'app iPhone, le GPS natif continue : on ne prévient que si des positions manquent vraiment.
  useEffect(() => {
    if (status === "ready") return;
    let hiddenAt: number | null = null;
    let check: ReturnType<typeof setTimeout> | undefined;
    const warn = (gap: number, description: string) => {
      if (gap > 60_000 && statusRef.current === "recording") {
        toast.warning(`Position non suivie pendant ${Math.round(gap / 60_000)} min`, { description, duration: 8000 });
      }
    };
    const onHide = () => {
      clearTimeout(check);
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        fixGapRef.current = 0;
        persist();
        return;
      }
      const gap = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = null;
      if (!hasNativeLocation()) {
        warn(gap, "Téléphone verrouillé ou app en arrière-plan : cette portion est reliée en ligne droite.");
      } else if (gap > 60_000) {
        // laisse le temps à l'app native de livrer les positions gardées pendant la suspension
        check = setTimeout(() => {
          const last = lastFixTRef.current;
          warn(Math.max(fixGapRef.current, last ? Date.now() - last : 0), "Signal GPS perdu : cette portion est reliée en ligne droite.");
        }, 5000);
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", persist);
    return () => {
      clearTimeout(check);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", persist);
    };
  }, [status, persist]);

  const start = useCallback(
    (t: ActivityType) => {
      setType(t);
      const r = new Recorder();
      r.autoPauseEnabled = getSettings().autoPause;
      r.start();
      recRef.current = r;
      gainRef.current = { n: 0, gain: 0 };
      announcer().reset();
      setStatus("recording");
      refreshStats();
      keepAwake(true);
      vibrate(80);
      if (guideStateRef.current && voiceRef.current) announcer().onStart(guideStateRef.current);
      else if (voiceRef.current) speakFr("Activité démarrée.");
      postNative({ type: "session:start", routeId: route?.id });
    },
    [refreshStats, route?.id]
  );

  const pause = useCallback(() => {
    recRef.current.setPaused(true);
    setStatus("paused");
    refreshStats();
    vibrate(80);
    if (voiceRef.current) speakFr("Activité en pause.");
    postNative({ type: "session:pause" });
    persist();
  }, [persist, refreshStats]);

  const resume = useCallback(() => {
    recRef.current.setPaused(false);
    setStatus("recording");
    refreshStats();
    keepAwake(true);
    vibrate(80);
    if (voiceRef.current) speakFr("Reprise de l'activité.");
    postNative({ type: "session:resume" });
  }, [refreshStats]);

  const finish = useCallback(
    async (name?: string): Promise<Activity | null> => {
      const r = recRef.current;
      r.tick();
      keepAwake(false);
      postNative({ type: "session:stop" });
      const segments = r.segments.filter((s) => s.length > 1);
      await kvDel(SESSION_KEY);
      if (!segments.length) return null;
      const { gain, loss } = r.elevation;
      const last = segments[segments.length - 1];
      const a: Activity = {
        id: uid(),
        name: name?.trim() || defaultActivityName(type, r.startedAt),
        type,
        startedAt: r.startedAt,
        endedAt: last[last.length - 1][3],
        movingTime: Math.round(r.movingTime / 1000),
        elapsedTime: Math.round((Date.now() - r.startedAt) / 1000),
        distance: r.distance,
        gain,
        loss,
        maxSpeed: r.maxSpeed,
        segments,
        routeId: route?.id,
        routeName: route?.name,
        routeCompletion: guideStateRef.current?.progress,
      };
      await saveActivity(a);
      postNative({ type: "activity:saved", id: a.id });
      return a;
    },
    [route, type]
  );

  const discard = useCallback(async () => {
    keepAwake(false);
    await kvDel(SESSION_KEY);
    postNative({ type: "session:stop" });
  }, []);

  useEffect(() => () => void keepAwake(false), []);

  return { track, status, fix, heading, guide, gpsError, voice, setVoice, sim, setSim, type, stats, start, pause, resume, finish, discard };
}
