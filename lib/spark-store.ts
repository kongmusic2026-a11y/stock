"use client";

export interface SparkData {
  closes: number[];
  open: number | null;
  high: number | null;
  low: number | null;
  daily: { t: number; c: number }[];
}

export interface PumpFade {
  pumpPct: number;
  retracePct: number;
  daysAgo: number;
  matched: boolean;
}

const cache = new Map<string, SparkData | null>();
const listeners = new Set<() => void>();
/** symbols already requested (success or failure) */
const requested = new Set<string>();
let version = 0;

function emit() {
  version++;
  for (const l of listeners) l();
}

export function subscribeSpark(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const getSparkVersion = () => version;
export const getSpark = (symbol: string) => cache.get(symbol.toUpperCase()) ?? null;
export const hasSpark = (symbol: string) => cache.has(symbol.toUpperCase());
export const sparkLoadedCount = () => cache.size;

/* Each request is its own serverless call, so a handful in flight is safe;
   too many and TradingView starts refusing chart sessions. */
const MAX_INFLIGHT = 4;
let active = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_INFLIGHT) await new Promise<void>((r) => waiting.push(r));
  else active++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export async function loadSpark(symbol: string, exchange: string): Promise<void> {
  const key = symbol.toUpperCase();
  if (requested.has(key)) return;
  requested.add(key);

  const data = await withSlot(async () => {
    try {
      const res = await fetch(
        `/api/spark/${encodeURIComponent(symbol)}?exchange=${encodeURIComponent(exchange)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as SparkData & { error?: string };
      return json.error ? null : json;
    } catch {
      return null;
    }
  });
  cache.set(key, data);
  emit();
}

/**
 * "Pumped hard a few sessions ago, now back where it started."
 * The lookback is short by default because that is the trap being hunted.
 */
export function detectPumpFade(
  daily: { t: number; c: number }[] | undefined,
  livePrice: number | null | undefined,
  windowSize = 3,
  minPump = 80,
): PumpFade | null {
  if (!daily || daily.length < windowSize + 2) return null;
  const recent = daily.slice(-(windowSize + 1));
  const lo = Math.min(...recent.map((d) => d.c));
  let peakIdx = 0;
  for (let i = 1; i < recent.length; i++) if (recent[i].c > recent[peakIdx].c) peakIdx = i;
  const peak = recent[peakIdx].c;
  const today = livePrice && livePrice > 0 ? livePrice : recent[recent.length - 1].c;
  if (lo <= 0 || peak <= lo) return null;

  const pumpPct = ((peak - lo) / lo) * 100;
  const retracePct = ((peak - today) / (peak - lo)) * 100;
  const daysAgo = recent.length - 1 - peakIdx;

  return {
    pumpPct,
    retracePct,
    daysAgo,
    matched: pumpPct >= minPump && retracePct >= 70 && daysAgo >= 1 && daysAgo <= windowSize,
  };
}
