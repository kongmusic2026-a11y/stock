import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

/**
 * Server-only client. Uses the service role key when configured so scan
 * snapshots can be persisted; otherwise falls back to the anon key and the
 * persistence layer quietly no-ops.
 */
export function supabaseServer(): SupabaseClient | null {
  if (!url || !anonKey) return null;
  return createClient(url, serviceKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const canPersist = Boolean(url && serviceKey);

export interface SnapshotRow {
  symbol: string;
  score: number;
  verdict: string;
  setup: string;
  price: number;
  change_pct: number;
  rvol: number | null;
  payload: unknown;
}

/** Fire-and-forget persistence; never breaks the request path. */
export async function saveSnapshots(rows: SnapshotRow[]): Promise<void> {
  if (!canPersist || rows.length === 0) return;
  const client = supabaseServer();
  if (!client) return;
  try {
    await client.from("analysis_snapshots").insert(rows);
  } catch {
    /* ignore — analysis must still render */
  }
}

export async function saveSnapshot(row: SnapshotRow): Promise<void> {
  await saveSnapshots([row]);
}
