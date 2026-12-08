"use client";

import { useSyncExternalStore } from "react";
import { clearDeleted, getRoute, listActivities, listDeleted, listRoutes, saveActivity, saveRoute, subscribe } from "./db";
import { sum } from "./stats";
import { getSupabase } from "./supabase";
import type { Activity, ActivityType, Route } from "./types";

/**
 * Profil en ligne et synchronisation avec Supabase.
 *
 * - Session : anonyme, propre à l'appareil (auth.signInAnonymously), en attendant les comptes.
 * - Profil : une ligne `profiles` par utilisateur, visible par tous.
 * - Données : IndexedDB reste la source ; on envoie ce qui est plus récent en local,
 *   on récupère ce qui est plus récent en ligne, et on reporte les suppressions.
 *   Rien n'est synchronisé tant que l'utilisateur n'a pas créé son profil.
 */

export type Profile = {
  id: string;
  name: string;
  sport: ActivityType;
  color: string;
  activity_count: number;
  total_distance: number;
  total_gain: number;
  total_time: number;
  updated_at: string;
};

export type SyncState = {
  status: "off" | "idle" | "syncing" | "error";
  profile: Profile | null;
  lastSync: number | null;
  error: string | null;
};

// --- État observable (pour l'interface)
let state: SyncState = { status: getSupabase() ? "idle" : "off", profile: null, lastSync: null, error: null };
const listeners = new Set<() => void>();
function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const OFF: SyncState = { status: "off", profile: null, lastSync: null, error: null };
export function useSync() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => void listeners.delete(l); },
    () => state,
    () => OFF
  );
}

const message = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String(e.message) : "Erreur inconnue";

// --- Session et profil

/**
 * Session enregistrée encore valable ? Une session refusée par le serveur (utilisateur
 * supprimé, autre projet Supabase) est oubliée ; hors ligne, on la garde.
 */
async function validSession() {
  const sb = getSupabase()!;
  const { data } = await sb.auth.getSession();
  if (!data.session) return null;
  const { error } = await sb.auth.getUser();
  if (error && (error.status === 401 || error.status === 403)) {
    await sb.auth.signOut({ scope: "local" });
    return null;
  }
  return data.session;
}

/** Identifiant de l'utilisateur, en ouvrant une session anonyme si besoin. */
async function ensureUser() {
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase n'est pas configuré");
  const session = await validSession();
  if (session) return session.user.id;
  const { data: anon, error } = await sb.auth.signInAnonymously();
  if (error) throw new Error(error.message.includes("Anonymous") ? "Active « Allow anonymous sign-ins » dans Supabase (Authentication)." : error.message);
  return anon.user!.id;
}

/** Profil de cet appareil, sans créer de session s'il n'y en a pas. */
export async function loadMyProfile() {
  const sb = getSupabase();
  if (!sb) return null;
  const session = await validSession();
  if (!session) return null;
  const { data: p, error } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
  if (error) throw error;
  set({ profile: p as Profile | null });
  return p as Profile | null;
}

export async function saveMyProfile(input: { name: string; sport: ActivityType; color: string }) {
  const sb = getSupabase()!;
  const id = await ensureUser();
  const { data, error } = await sb
    .from("profiles")
    .upsert({ id, ...input, updated_at: new Date().toISOString() })
    .select()
    .single();
  if (error) throw error;
  set({ profile: data as Profile });
  return data as Profile;
}

export async function listProfiles() {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.from("profiles").select("*").order("total_distance", { ascending: false }).limit(50);
  if (error) throw error;
  return data as Profile[];
}

/** Supprime le profil et toutes les données en ligne (les données locales restent). */
export async function deleteMyProfile() {
  const sb = getSupabase()!;
  const id = await ensureUser();
  for (const t of ["activities", "routes"] as const) {
    const { error } = await sb.from(t).delete().eq("owner_id", id);
    if (error) throw error;
  }
  const { error } = await sb.from("profiles").delete().eq("id", id);
  if (error) throw error;
  set({ profile: null, lastSync: null });
}

// --- Synchronisation

const ms = (iso: string) => new Date(iso).getTime();
const routeStamp = (r: Route) => r.updatedAt ?? r.createdAt;
const activityStamp = (a: Activity) => a.updatedAt ?? a.endedAt;

/** L'état « carte hors ligne » ne concerne que cet appareil : il ne part pas en ligne. */
const routeRow = (owner: string, r: Route) => {
  const data: Route = { ...r, offline: undefined };
  return {
    owner_id: owner, id: r.id, name: r.name, distance: r.distance, gain: r.gain, data,
    created_at: new Date(r.createdAt).toISOString(), updated_at: new Date(routeStamp(r)).toISOString(),
  };
};
const activityRow = (owner: string, a: Activity) => ({
  owner_id: owner, id: a.id, name: a.name, type: a.type, started_at: new Date(a.startedAt).toISOString(),
  distance: a.distance, gain: a.gain, moving_time: a.movingTime, data: a, updated_at: new Date(activityStamp(a)).toISOString(),
});

/** Envoi par petits paquets : une activité avec sa trace pèse quelques centaines de Ko. */
async function upsertChunks(table: "routes" | "activities", rows: object[]) {
  const sb = getSupabase()!;
  for (let i = 0; i < rows.length; i += 10) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + 10), { onConflict: "owner_id,id" });
    if (error) throw error;
  }
}

let running: Promise<void> | null = null;

export function syncNow() {
  running ??= doSync().finally(() => { running = null; });
  return running;
}

async function doSync() {
  const sb = getSupabase();
  if (!sb || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  const profile = state.profile ?? (await loadMyProfile().catch(() => null));
  if (!profile) return;
  const owner = profile.id;
  set({ status: "syncing", error: null });
  try {
    // 1. suppressions faites sur cet appareil
    const deleted = await listDeleted();
    for (const d of deleted) {
      const { error } = await sb.from(d.store).delete().eq("owner_id", owner).eq("id", d.id);
      if (error) throw error;
    }
    await clearDeleted(deleted);

    // 2. comparaison des dates de modification
    const [remoteRoutes, remoteActs, localRoutes, localActs] = await Promise.all([
      sb.from("routes").select("id, updated_at").eq("owner_id", owner),
      sb.from("activities").select("id, updated_at").eq("owner_id", owner),
      listRoutes(),
      listActivities(),
    ]);
    if (remoteRoutes.error) throw remoteRoutes.error;
    if (remoteActs.error) throw remoteActs.error;
    const rR = new Map(remoteRoutes.data.map((x) => [x.id as string, ms(x.updated_at as string)]));
    const rA = new Map(remoteActs.data.map((x) => [x.id as string, ms(x.updated_at as string)]));
    const lR = new Map(localRoutes.map((r) => [r.id, routeStamp(r)]));
    const lA = new Map(localActs.map((a) => [a.id, activityStamp(a)]));

    // 3. envoi de ce qui est plus récent ici
    await upsertChunks("routes", localRoutes.filter((r) => !rR.has(r.id) || routeStamp(r) > rR.get(r.id)!).map((r) => routeRow(owner, r)));
    await upsertChunks("activities", localActs.filter((a) => !rA.has(a.id) || activityStamp(a) > rA.get(a.id)!).map((a) => activityRow(owner, a)));

    // 4. récupération de ce qui est plus récent en ligne
    const pullR = [...rR].filter(([id, t]) => !lR.has(id) || t > lR.get(id)!).map(([id]) => id);
    const pullA = [...rA].filter(([id, t]) => !lA.has(id) || t > lA.get(id)!).map(([id]) => id);
    for (let i = 0; i < pullR.length; i += 20) {
      const { data, error } = await sb.from("routes").select("data, updated_at").eq("owner_id", owner).in("id", pullR.slice(i, i + 20));
      if (error) throw error;
      for (const row of data) {
        const r = row.data as Route;
        const local = await getRoute(r.id);
        await saveRoute({ ...r, offline: local?.offline, updatedAt: ms(row.updated_at as string) }, { fromSync: true });
      }
    }
    for (let i = 0; i < pullA.length; i += 20) {
      const { data, error } = await sb.from("activities").select("data, updated_at").eq("owner_id", owner).in("id", pullA.slice(i, i + 20));
      if (error) throw error;
      for (const row of data) {
        await saveActivity({ ...(row.data as Activity), updatedAt: ms(row.updated_at as string) }, { fromSync: true });
      }
    }

    // 5. totaux du profil (visibles par les autres)
    const total = sum(await listActivities());
    const { data: p, error } = await sb
      .from("profiles")
      .update({ activity_count: total.count, total_distance: total.distance, total_gain: total.gain, total_time: total.time, updated_at: new Date().toISOString() })
      .eq("id", owner)
      .select()
      .single();
    if (error) throw error;
    set({ status: "idle", profile: p as Profile, lastSync: Date.now() });
  } catch (e) {
    set({ status: "error", error: message(e) });
  }
}

/**
 * Synchronisation automatique : au lancement, au retour du réseau, et quelques
 * secondes après chaque modification locale. Renvoie la fonction d'arrêt.
 */
export function startAutoSync() {
  if (!getSupabase()) return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), delay);
  };
  later(1500);
  const off = subscribe((s) => s !== "kv" && later(5000));
  const online = () => later(1000);
  window.addEventListener("online", online);
  return () => {
    clearTimeout(timer);
    off();
    window.removeEventListener("online", online);
  };
}
