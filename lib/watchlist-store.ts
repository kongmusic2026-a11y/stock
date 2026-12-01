"use client";

import { supabaseBrowser, supabaseConfigured } from "@/lib/supabase/client";

/**
 * One shared watchlist for the whole page: a single query, then every star
 * button reads from the same snapshot via useSyncExternalStore.
 */
let symbols: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;
let signedIn = false;
let tableMissing = false;

function emit() {
  for (const l of listeners) l();
}

export function subscribeWatchlist(fn: () => void) {
  listeners.add(fn);
  void ensureLoaded();
  return () => {
    listeners.delete(fn);
  };
}

export const getWatchlistSnapshot = () => symbols;
export const isTableMissing = () => tableMissing;
export const isSignedIn = () => signedIn;

export async function ensureLoaded(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    if (!supabaseConfigured) return;
    const sb = supabaseBrowser();
    const { data: sessionData } = await sb.auth.getSession();
    signedIn = Boolean(sessionData.session);
    if (!signedIn) {
      emit();
      return;
    }
    const { data, error } = await sb.from("watchlist").select("symbol");
    if (error?.code === "42P01") {
      tableMissing = true;
      emit();
      return;
    }
    symbols = new Set((data ?? []).map((r: { symbol: string }) => r.symbol.toUpperCase()));
    emit();
  })();
  return loading;
}

export async function toggleWatchlist(symbol: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabaseConfigured) return { ok: false, error: "Supabase 未設定" };
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    return { ok: false };
  }
  const userId = data.session.user.id;
  const upper = symbol.toUpperCase();
  const exists = symbols.has(upper);

  if (exists) {
    const { error } = await sb.from("watchlist").delete().eq("user_id", userId).eq("symbol", upper);
    if (error) return { ok: false, error: error.message };
    const next = new Set(symbols);
    next.delete(upper);
    symbols = next;
    emit();
    return { ok: true };
  }

  const { error } = await sb.from("watchlist").upsert(
    { user_id: userId, symbol: upper },
    { onConflict: "user_id,symbol" },
  );
  if (error) {
    return {
      ok: false,
      error:
        error.code === "42P01"
          ? "資料表未建立 — 去 /setup 貼一次 SQL"
          : error.message,
    };
  }
  const next = new Set(symbols);
  next.add(upper);
  symbols = next;
  emit();
  return { ok: true };
}
