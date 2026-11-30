import { fetchJson, TtlCache, UpstreamError } from "./http";
import type { Candle } from "@/lib/analysis/types";

/**
 * Override with YAHOO_BASE to route through a proxy or a local fixture server
 * (see scripts/mock-yahoo.mjs) — useful for development when the upstream is
 * rate-limiting your IP.
 */
const HOSTS = process.env.YAHOO_BASE
  ? [process.env.YAHOO_BASE.replace(/\/$/, "")]
  : ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

/* ───────────────────── upstream rate control ───────────────────── */
/**
 * Yahoo's chart endpoint rate-limits *bursts*: two requests inside a second
 * return 429, while the same requests spaced ~1s apart all succeed. One
 * serialised lane with a minimum gap is the difference between "works" and
 * "randomly broken".
 */
class Lane {
  constructor(
    private maxConcurrent: number,
    private minGapMs: number,
  ) {
    this.maxConcurrent = maxConcurrent;
    this.minGapMs = minGapMs;
  }
  private queue: (() => void)[] = [];
  private busy = 0;
  private lastAt = 0;

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.busy--;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  private acquire(): Promise<void> {
    return new Promise((resolve) => {
      const tryTake = () => {
        if (this.busy >= this.maxConcurrent) {
          this.queue.push(tryTake);
          return;
        }
        const wait = Math.max(0, this.lastAt + this.minGapMs - Date.now());
        if (wait > 0) {
          setTimeout(tryTake, wait);
          return;
        }
        this.busy++;
        this.lastAt = Date.now();
        resolve();
      };
      tryTake();
    });
  }
}

const lane = new Lane(1, 900);

export interface YahooPeriod {
  start: number;
  end: number;
}

export interface YahooMeta {
  symbol: string;
  currency?: string;
  exchangeName?: string;
  longName?: string;
  shortName?: string;
  regularMarketPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  regularMarketTime?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  /** seconds to add to UTC to get exchange wall-clock time (negative west of UTC) */
  gmtoffset?: number;
  currentTradingPeriod?: {
    pre?: YahooPeriod;
    regular?: YahooPeriod;
    post?: YahooPeriod;
  };
}

interface ChartResponse {
  chart: {
    result?: {
      meta: YahooMeta;
      timestamp?: number[];
      indicators: {
        quote: {
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }[];
      };
    }[];
    error?: { code: string; description: string } | null;
  };
}

export type Interval = "1m" | "2m" | "5m" | "15m" | "30m" | "60m" | "1d";

export interface BarsResult {
  meta: YahooMeta;
  candles: Candle[];
}

const barCache = new TtlCache<BarsResult>(60_000);
/** Negative cache so a rate-limited symbol is not retried on every render. */
const barFailCache = new TtlCache<true>(45_000);

/** Circuit breaker: after a hard 429, stop calling for a short while. */
let upstreamDownUntil = 0;
const DOWN_FOR_MS = 25_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function chartRequest(
  symbol: string,
  interval: Interval,
  range: string,
  prepost: boolean,
): Promise<BarsResult> {
  const sym = symbol.toUpperCase();
  const query = `interval=${interval}&range=${range}&includePrePost=${prepost}&events=div,split`;
  let lastErr: unknown;

  for (let attempt = 0; attempt < 3; attempt++) {
    if (Date.now() < upstreamDownUntil) {
      throw new UpstreamError("Yahoo 上游暫時限流中", 429);
    }
    const host = HOSTS[attempt % HOSTS.length];
    try {
      const data = await lane.run(() =>
        fetchJson<ChartResponse>(
          `${host}/v8/finance/chart/${encodeURIComponent(sym)}?${query}`,
          { timeoutMs: 11_000 },
          0,
        ),
      );
      const result = data?.chart?.result?.[0];
      if (!result) {
        throw new UpstreamError(data?.chart?.error?.description ?? `No chart data for ${sym}`, 404);
      }
      const ts = result.timestamp ?? [];
      const q = result.indicators.quote[0] ?? {};
      const candles: Candle[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        if (o == null || h == null || l == null || c == null) continue;
        candles.push({ t: ts[i], o, h, l, c, v: q.volume?.[i] ?? 0 });
      }
      return { meta: result.meta, candles };
    } catch (err) {
      lastErr = err;
      const status = err instanceof UpstreamError ? err.status : 0;
      if (status === 404) break;
      if (status === 429) {
        upstreamDownUntil = Date.now() + DOWN_FOR_MS;
        break;
      }
      if (status >= 500 || status === 0) {
        await sleep(700 * (attempt + 1) + Math.random() * 250);
        continue;
      }
      break;
    }
  }
  throw lastErr instanceof Error ? lastErr : new UpstreamError(String(lastErr));
}

export async function getBars(
  symbol: string,
  interval: Interval,
  range = "1d",
  prepost = true,
): Promise<BarsResult> {
  const key = `${symbol.toUpperCase()}|${interval}|${range}|${prepost}`;
  return barCache.wrap(key, () => chartRequest(symbol, interval, range, prepost));
}

/** Never throws — a missing chart degrades the analysis instead of breaking it. */
export async function getBarsSafe(
  symbol: string,
  interval: Interval,
  range = "1d",
  prepost = true,
): Promise<BarsResult | null> {
  const failKey = `${symbol.toUpperCase()}|${interval}|${range}|${prepost}`;
  if (barFailCache.get(failKey)) return null;
  if (Date.now() < upstreamDownUntil) return null;
  try {
    const b = await getBars(symbol, interval, range, prepost);
    if (!b.candles.length) {
      barFailCache.set(failKey, true);
      return null;
    }
    return b;
  } catch {
    barFailCache.set(failKey, true);
    return null;
  }
}

/** Regular-session bars only (pre/post market removed) — what indicators use. */
export function regularSessionBars(bars: BarsResult): Candle[] {
  const reg = bars.meta.currentTradingPeriod?.regular;
  if (!reg) return bars.candles;
  const filtered = bars.candles.filter((c) => c.t >= reg.start && c.t <= reg.end);
  return filtered.length >= 5 ? filtered : bars.candles;
}

/* ───────────────────── daily context ───────────────────── */

export interface DailyStats {
  perf5d: number | null;
  perf20d: number | null;
  from52wHighPct: number | null;
  avgVolume20d: number | null;
  trendUp: boolean;
  closes: number[];
}

export async function getDailyStats(symbol: string): Promise<DailyStats> {
  const empty: DailyStats = {
    perf5d: null,
    perf20d: null,
    from52wHighPct: null,
    avgVolume20d: null,
    trendUp: false,
    closes: [],
  };
  const bars = await getBarsSafe(symbol, "1d", "6mo", false);
  if (!bars || bars.candles.length < 3) return empty;

  const { candles, meta } = bars;
  const closes = candles.map((c) => c.c);
  const last = closes[closes.length - 1];
  const pct = (n: number) => {
    const base = closes[closes.length - 1 - n] ?? null;
    return base && base > 0 ? ((last - base) / base) * 100 : null;
  };
  const vol20 = candles.slice(-20).map((c) => c.v).filter((v) => v > 0);
  const hi = meta.fiftyTwoWeekHigh ?? Math.max(...closes);

  return {
    perf5d: pct(5),
    perf20d: pct(20),
    from52wHighPct: hi > 0 ? ((last - hi) / hi) * 100 : null,
    avgVolume20d: vol20.length ? vol20.reduce((a, b) => a + b, 0) / vol20.length : null,
    trendUp: closes.length >= 20 && last > closes.slice(-20).reduce((a, b) => a + b, 0) / 20,
    closes: closes.slice(-30),
  };
}
