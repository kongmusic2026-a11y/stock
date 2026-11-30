"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

let client: SupabaseClient | null = null;

export function supabaseBrowser(): SupabaseClient {
  if (!client) {
    client = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "dip-radar-auth",
      },
    });
  }
  return client;
}

export const supabaseConfigured = Boolean(url && anonKey);

/** Postgres error code for "relation does not exist". */
export function isMissingTable(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === "42P01" || /does not exist/i.test(e?.message ?? "");
}

export function isAuthRequired(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === "42501" || /permission denied|JWT/i.test(e?.message ?? "");
}
