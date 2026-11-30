/**
 * Single source of truth for the setup page.
 * Mirror of supabase/migrations/0001_init.sql — regenerate with `node scripts/sync-sql.mjs`.
 */
export const SETUP_SQL = `-- ═══════════════════════════════════════════════════════════════════════════
-- DIP RADAR — initial schema
-- Run this once in Supabase → SQL Editor (paste + Run). It is idempotent.
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ── profiles ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  display_name text,
  account_size numeric(14, 2) not null default 10000,
  risk_pct     numeric(5, 2)  not null default 0.75,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ── watchlist ───────────────────────────────────────────────────────────────
create table if not exists public.watchlist (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  symbol      text not null,
  note        text,
  target_entry numeric(14, 4),
  stop_price   numeric(14, 4),
  score       int,
  verdict     text,
  added_at    timestamptz not null default now(),
  unique (user_id, symbol)
);

create index if not exists watchlist_user_idx on public.watchlist (user_id, added_at desc);

alter table public.watchlist enable row level security;

drop policy if exists "watchlist: read own" on public.watchlist;
create policy "watchlist: read own" on public.watchlist
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "watchlist: insert own" on public.watchlist;
create policy "watchlist: insert own" on public.watchlist
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "watchlist: update own" on public.watchlist;
create policy "watchlist: update own" on public.watchlist
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "watchlist: delete own" on public.watchlist;
create policy "watchlist: delete own" on public.watchlist
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ── trades ──────────────────────────────────────────────────────────────────
create table if not exists public.trades (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  symbol        text not null,
  side          text not null default 'long' check (side in ('long', 'short')),
  setup         text,
  entry_price   numeric(14, 4) not null,
  exit_price    numeric(14, 4),
  shares        numeric(14, 4) not null,
  stop_price    numeric(14, 4),
  target_price  numeric(14, 4),
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  fees          numeric(12, 4) not null default 0,
  score_at_entry int,
  verdict_at_entry text,
  note          text,
  created_at    timestamptz not null default now()
);

create index if not exists trades_user_idx on public.trades (user_id, opened_at desc);
create index if not exists trades_symbol_idx on public.trades (user_id, symbol);

alter table public.trades enable row level security;

drop policy if exists "trades: read own" on public.trades;
create policy "trades: read own" on public.trades
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "trades: insert own" on public.trades;
create policy "trades: insert own" on public.trades
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "trades: update own" on public.trades;
create policy "trades: update own" on public.trades
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "trades: delete own" on public.trades;
create policy "trades: delete own" on public.trades
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ── analysis snapshots (shared, written server-side only) ───────────────────
create table if not exists public.analysis_snapshots (
  id          bigserial primary key,
  symbol      text not null,
  captured_at timestamptz not null default now(),
  score       int,
  verdict     text,
  setup       text,
  price       numeric(14, 4),
  change_pct  numeric(10, 4),
  rvol        numeric(10, 4),
  payload     jsonb
);

create index if not exists snapshots_symbol_idx
  on public.analysis_snapshots (symbol, captured_at desc);

alter table public.analysis_snapshots enable row level security;

-- Anyone (including anonymous visitors) may read the shared research archive.
drop policy if exists "snapshots: public read" on public.analysis_snapshots;
create policy "snapshots: public read" on public.analysis_snapshots
  for select to anon, authenticated using (true);

-- No client-side writes: snapshots are inserted with the service_role key from
-- the server, which bypasses RLS. Deliberately no INSERT/UPDATE policy.

-- ── profile auto-provision on signup ────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── updated_at helper ───────────────────────────────────────────────────────
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ═══════════════════════════════════════════════════════════════════════════
-- GRANTs
--
-- RLS decides WHICH ROWS a role may see; GRANT decides whether the role may
-- touch the table at all. Tables created from the SQL editor do not inherit
-- the API roles' grants, so both are required. Without this every request
-- fails with 42501 "permission denied for table ...".
-- ═══════════════════════════════════════════════════════════════════════════

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on public.watchlist to authenticated;
grant select, insert, update, delete on public.trades to authenticated;
grant select, insert, update on public.profiles to authenticated;

-- Shared research archive: readable by everyone, writable only by the server.
grant select on public.analysis_snapshots to anon, authenticated;
grant all on public.analysis_snapshots to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;
`;
