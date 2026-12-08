"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Activity, Route } from "./types";

interface TrailDB extends DBSchema {
  routes: { key: string; value: Route; indexes: { createdAt: number } };
  activities: { key: string; value: Activity; indexes: { startedAt: number } };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<TrailDB>> | null = null;
function db() {
  dbp ??= openDB<TrailDB>("trail-nav", 1, {
    upgrade(d) {
      d.createObjectStore("routes", { keyPath: "id" }).createIndex("createdAt", "createdAt");
      d.createObjectStore("activities", { keyPath: "id" }).createIndex("startedAt", "startedAt");
      d.createObjectStore("kv");
    },
  });
  return dbp;
}

// Notification de changements (même onglet + autres onglets)
type Store = "routes" | "activities" | "kv";
const listeners = new Set<(s: Store) => void>();
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("trail-nav-db") : null;
channel?.addEventListener("message", (e) => listeners.forEach((l) => l(e.data)));
function changed(s: Store) {
  listeners.forEach((l) => l(s));
  channel?.postMessage(s);
}
export function subscribe(fn: (s: Store) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);

// --- Routes
export async function listRoutes() {
  return (await (await db()).getAllFromIndex("routes", "createdAt")).reverse();
}
export async function getRoute(id: string) {
  return (await db()).get("routes", id);
}
/** `fromSync` : copie venue de Supabase, on garde sa date de modification. */
export async function saveRoute(r: Route, { fromSync = false } = {}) {
  const v = fromSync ? r : { ...r, updatedAt: Date.now() };
  await (await db()).put("routes", v);
  changed("routes");
  return v;
}
export async function deleteRoute(id: string) {
  await (await db()).delete("routes", id);
  await markDeleted("routes", id);
  changed("routes");
}

// --- Activités
export async function listActivities() {
  return (await (await db()).getAllFromIndex("activities", "startedAt")).reverse();
}
export async function getActivity(id: string) {
  return (await db()).get("activities", id);
}
export async function saveActivity(a: Activity, { fromSync = false } = {}) {
  const v = fromSync ? a : { ...a, updatedAt: Date.now() };
  await (await db()).put("activities", v);
  changed("activities");
  return v;
}
export async function deleteActivity(id: string) {
  await (await db()).delete("activities", id);
  await markDeleted("activities", id);
  changed("activities");
}

// --- Suppressions à reporter sur Supabase à la prochaine synchronisation
export type Deleted = { store: "routes" | "activities"; id: string };
const DELETED_KEY = "sync:deleted";
async function markDeleted(store: Deleted["store"], id: string) {
  const list = (await kvGet<Deleted[]>(DELETED_KEY)) ?? [];
  await kvSet(DELETED_KEY, [...list, { store, id }]);
}
export const listDeleted = async () => (await kvGet<Deleted[]>(DELETED_KEY)) ?? [];
export async function clearDeleted(done: Deleted[]) {
  const list = await listDeleted();
  await kvSet(DELETED_KEY, list.filter((d) => !done.some((x) => x.store === d.store && x.id === d.id)));
}

// --- Clé / valeur (enregistrement en cours, etc.)
export async function kvGet<T>(key: string) {
  return (await (await db()).get("kv", key)) as T | undefined;
}
export async function kvSet(key: string, value: unknown) {
  await (await db()).put("kv", value, key);
}
export async function kvDel(key: string) {
  await (await db()).delete("kv", key);
  changed("kv");
}
