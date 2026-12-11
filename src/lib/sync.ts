"use client";

import { useSyncExternalStore } from "react";
import { clearDeleted, getRoute, listActivities, listDeleted, listRoutes, saveActivity, saveRoute, subscribe } from "./db";
import { sum } from "./stats";
import { isAuthRetryableFetchError, type AuthError, type Session, type User } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";
import type { Activity, ActivityType, RecPoint, Route } from "./types";

/**
 * Comptes, profils et synchronisation avec Supabase.
 *
 * - Compte : e-mail + mot de passe (auth.signUp / signInWithPassword). On retrouve
 *   son profil et ses données en se connectant sur n'importe quel appareil.
 * - Profil : une ligne `profiles` par compte, visible par tous, avec un résumé des
 *   activités récentes (fonction `profile_activities`, sans les traces).
 * - Données : IndexedDB reste la source ; on envoie ce qui est plus récent en local,
 *   on récupère ce qui est plus récent en ligne, et on reporte les suppressions.
 *   Rien n'est synchronisé hors connexion au compte.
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
  /** tracés GPS masqués aux autres (réglage du propriétaire) */
  hide_tracks: boolean;
  updated_at: string;
};

/** Résumé public d'une activité, avec un aperçu du tracé (null si masqué). */
export type PublicActivity = {
  id: string;
  name: string;
  type: ActivityType;
  started_at: string;
  distance: number;
  gain: number;
  moving_time: number;
  /** aperçu [lat, lon] (~120 points) */
  preview: [number, number][] | null;
};

export type Account = { id: string; email: string | null };

export type SyncState = {
  status: "off" | "idle" | "syncing" | "error";
  /** Session vérifiée au démarrage. */
  ready: boolean;
  account: Account | null;
  profile: Profile | null;
  lastSync: number | null;
  error: string | null;
};

// --- État observable (pour l'interface)
let state: SyncState = { status: getSupabase() ? "idle" : "off", ready: false, account: null, profile: null, lastSync: null, error: null };
const listeners = new Set<() => void>();
function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const OFF: SyncState = { status: "off", ready: false, account: null, profile: null, lastSync: null, error: null };
export function useSync() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => void listeners.delete(l); },
    () => state,
    () => OFF
  );
}

const message = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String(e.message) : "Erreur inconnue";

// --- Compte

const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: "E-mail ou mot de passe incorrect.",
  user_already_exists: "Un compte existe déjà avec cet e-mail : connecte-toi.",
  email_exists: "Un compte existe déjà avec cet e-mail : connecte-toi.",
  weak_password: "Mot de passe trop faible : 6 caractères minimum.",
  email_not_confirmed: "Confirme d'abord ton e-mail avec le lien reçu.",
  email_address_invalid: "Adresse e-mail invalide.",
  validation_failed: "Adresse e-mail invalide.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés : réessaie dans une heure.",
  over_request_rate_limit: "Trop de tentatives : réessaie dans quelques minutes.",
  signup_disabled: "Les inscriptions sont fermées.",
  email_provider_disabled: "La connexion par e-mail est désactivée dans Supabase (Authentication → Sign In / Providers).",
};
const authError = (e: AuthError) => new Error((e.code && AUTH_MESSAGES[e.code]) || e.message);

const AUTH_KEY = "trail-nav:auth";
const PROFILE_KEY = "trail-nav:profile";

/** Profil gardé sur l'appareil, pour l'afficher sans réseau. */
function cachedProfile(id: string) {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null") as Profile | null;
    return p?.id === id ? p : null;
  } catch {
    return null;
  }
}
function setProfile(profile: Profile | null, extra: Partial<SyncState> = {}) {
  try {
    if (profile) localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(PROFILE_KEY);
  } catch {}
  set({ ...extra, profile });
}

/** Erreur réseau (hors ligne, réveil du téléphone…) plutôt que refus du serveur. */
const isNetworkError = (e: unknown) =>
  isAuthRetryableFetchError(e) || (e instanceof Error && /fetch|network|load failed/i.test(e.message)) ||
  (typeof e === "object" && e !== null && "message" in e && /fetch|network|load failed/i.test(String(e.message)));

/** Refus définitif de la session par le serveur (compte supprimé, session révoquée, autre projet). */
const isRejected = (e: AuthError) =>
  e.status === 401 || ["session_not_found", "user_not_found", "bad_jwt", "refresh_token_not_found", "refresh_token_already_used"].includes(e.code ?? "");

/**
 * Session du compte. Le jeton d'accès dure une heure : au réveil du téléphone ou sans
 * réseau, son renouvellement peut échouer. La session reste alors enregistrée et on la
 * garde (`online: false`) ; on ne déconnecte que si le serveur la refuse vraiment.
 */
async function currentSession(): Promise<{ session: Session | null; online: boolean }> {
  const sb = getSupabase()!;
  const { data, error } = await sb.auth.getSession();
  if (data.session?.user.is_anonymous) {
    await sb.auth.signOut({ scope: "local" });
    return { session: null, online: true };
  }
  if (data.session) {
    const { error: e } = await sb.auth.getUser();
    if (e && isRejected(e)) {
      await sb.auth.signOut({ scope: "local" });
      return { session: null, online: true };
    }
    return { session: data.session, online: !e };
  }
  const stored = error && !isRejected(error) ? storedSession() : null;
  return stored ? { session: stored, online: false } : { session: null, online: true };
}

/** Session enregistrée sur l'appareil, sans la vérifier. */
function storedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(AUTH_KEY) ?? "null") as Session | null;
    return s?.user && s.refresh_token && !s.user.is_anonymous ? s : null;
  } catch {
    return null;
  }
}

/**
 * Profil du compte connecté. À la première connexion après l'inscription (e-mail à
 * confirmer), il est créé à partir du nom et de la couleur choisis à l'inscription.
 */
async function loadProfile(user: User) {
  const sb = getSupabase()!;
  const { data, error } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw error;
  if (data) return data as Profile;
  const meta = user.user_metadata as { name?: string; color?: string };
  if (!meta.name) return null;
  const created = await sb.from("profiles").insert({ id: user.id, name: meta.name, color: meta.color ?? "#1c5e3d" }).select().single();
  if (created.error) throw created.error;
  return created.data as Profile;
}

/** Session et profil vérifiés auprès du serveur depuis le lancement ? */
let verified = false;

/** Relit la session et le profil, et met l'état à jour. */
async function refresh() {
  const { session, online } = await currentSession();
  if (!session) {
    verified = true;
    setProfile(null, { ready: true, account: null, lastSync: null });
    return;
  }
  const account = { id: session.user.id, email: session.user.email ?? null };
  let profile = cachedProfile(account.id);
  if (online) {
    try {
      profile = await loadProfile(session.user);
      verified = true;
    } catch (e) {
      if (!isNetworkError(e) || !profile) throw e;
    }
  }
  setProfile(profile, { ready: true, account });
}

let checking: Promise<void> | null = null;

/**
 * Vérifie la session (au lancement, au retour du lien de confirmation, puis à chaque
 * synchronisation tant que le serveur n'a pas pu être joint).
 */
export function initAccount() {
  if (!getSupabase()) return Promise.resolve();
  if (verified && state.ready) return Promise.resolve();
  // affichage immédiat du compte enregistré : sans réseau, la vérification peut prendre
  // une trentaine de secondes (Supabase réessaie de renouveler le jeton)
  if (!state.ready) {
    const stored = storedSession();
    if (stored) set({ ready: true, account: { id: stored.user.id, email: stored.user.email ?? null }, profile: cachedProfile(stored.user.id) });
  }
  checking ??= refresh()
    .catch((e) => {
      // hors ligne au lancement : on reste sur ce qu'on sait, on réessaiera
      set({ ready: true, ...(isNetworkError(e) ? {} : { status: "error" as const, error: message(e) }) });
    })
    .finally(() => { checking = null; });
  return checking;
}

/** Inscription. Renvoie "confirm" si Supabase demande de confirmer l'e-mail. */
export async function signUp(input: { email: string; password: string; name: string; color: string }) {
  const sb = getSupabase()!;
  const { data, error } = await sb.auth.signUp({
    email: input.email,
    password: input.password,
    options: { data: { name: input.name, color: input.color }, emailRedirectTo: `${location.origin}/profile/` },
  });
  if (error) throw authError(error);
  // e-mail déjà inscrit (Supabase ne le dit pas directement quand la confirmation est active)
  if (data.user && data.user.identities?.length === 0) throw new Error(AUTH_MESSAGES.user_already_exists);
  if (!data.session) return "confirm" as const;
  await refresh();
  void syncNow();
  return "ok" as const;
}

export async function signIn(email: string, password: string) {
  const sb = getSupabase()!;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw authError(error);
  await refresh();
  void syncNow();
}

/** Déconnexion de cet appareil : les données locales restent. */
export async function signOut() {
  await running?.catch(() => {});
  await getSupabase()!.auth.signOut({ scope: "local" });
  setProfile(null, { status: "idle", account: null, lastSync: null, error: null });
}

/** Supprime le compte, le profil et toutes les données en ligne (les données locales restent). */
export async function deleteAccount() {
  const sb = getSupabase()!;
  await running?.catch(() => {});
  const { error } = await sb.rpc("delete_account");
  if (error) throw error;
  await sb.auth.signOut({ scope: "local" });
  setProfile(null, { status: "idle", account: null, lastSync: null, error: null });
}

// --- Profils

/** Crée (après une inscription sans nom) ou modifie le profil du compte connecté. */
export async function saveMyProfile(input: { name: string; color: string }) {
  const sb = getSupabase()!;
  const id = state.account?.id;
  if (!id) throw new Error("Connecte-toi d'abord");
  const { data, error } = await sb
    .from("profiles")
    .upsert({ id, ...input, updated_at: new Date().toISOString() })
    .select()
    .single();
  if (error) throw error;
  setProfile(data as Profile);
  return data as Profile;
}

/** Masque (ou montre) ses tracés GPS aux autres. */
export async function setTracksHidden(hidden: boolean) {
  const sb = getSupabase()!;
  const id = state.account?.id;
  if (!id) throw new Error("Connecte-toi d'abord");
  const { data, error } = await sb
    .from("profiles")
    .update({ hide_tracks: hidden, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  setProfile(data as Profile);
}

export async function listProfiles() {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.from("profiles").select("*").order("total_distance", { ascending: false }).limit(50);
  if (error) throw error;
  return data as Profile[];
}

/** Activités récentes d'un profil (résumé public). */
export async function profileActivities(id: string, max = 20) {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc("profile_activities", { profile_id: id, max_count: max });
  if (error) throw error;
  return data as PublicActivity[];
}

/** Tracé complet d'une activité d'un profil (null s'il est masqué). */
export async function profileActivityTrack(profileId: string, activityId: string) {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc("profile_activity_track", { profile_id: profileId, activity_id: activityId });
  if (error) throw error;
  return (data ?? null) as RecPoint[][] | null;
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
let retry: ReturnType<typeof setTimeout> | undefined;
function retryLater() {
  clearTimeout(retry);
  retry = setTimeout(() => void syncNow(), 30_000);
}

export function syncNow() {
  running ??= doSync().finally(() => { running = null; });
  return running;
}

async function doSync() {
  const sb = getSupabase();
  if (!sb || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  await initAccount();
  const profile = state.profile;
  if (!profile) return;
  if (!verified) {
    // session pas encore renouvelée (réseau revenu depuis peu) : on réessaie plus tard
    set({ status: "error", error: "Connexion au serveur impossible : nouvel essai dans un instant." });
    retryLater();
    return;
  }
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
    setProfile(p as Profile, { status: "idle", lastSync: Date.now() });
  } catch (e) {
    set({ status: "error", error: isNetworkError(e) ? "Pas de réseau : nouvel essai au retour de la connexion." : message(e) });
    if (isNetworkError(e)) retryLater();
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
  // une PWA ou la webview de l'app iPhone reprend souvent là où elle en était, sans relancement
  const visible = () => document.visibilityState === "visible" && later(1000);
  window.addEventListener("online", online);
  document.addEventListener("visibilitychange", visible);
  return () => {
    clearTimeout(timer);
    off();
    window.removeEventListener("online", online);
    document.removeEventListener("visibilitychange", visible);
  };
}
