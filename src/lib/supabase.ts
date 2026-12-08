"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Client Supabase, ou `null` si le projet n'est pas configuré : l'app fonctionne
 * alors entièrement en local, comme avant.
 *
 * La clé publique (publishable / anon) est faite pour être dans l'app : ce sont les
 * règles d'accès de la base (RLS) qui protègent les données. Ne jamais mettre ici
 * la clé secrète (service_role).
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let client: SupabaseClient | null | undefined;

export function getSupabase() {
  if (client !== undefined) return client;
  client =
    url && key && typeof window !== "undefined"
      ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "trail-nav:auth" } })
      : null;
  return client;
}

export const supabaseConfigured = Boolean(url && key);
