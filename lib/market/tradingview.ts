import { fetchJson, TtlCache, UpstreamError } from "./http";
import type { Quote } from "@/lib/analysis/types";

const SCAN_URL = "https://scanner.tradingview.com/america/scan";

/**
 * Every field the scorer needs. TradingView returns `data[].d` positionally,
 * so the mapping below is name-keyed (not index-keyed) to stay safe when a
 * column is added.
 */
const COLUMNS = [
  "name",
  "description",
  "close",
  "change",
  "volume",
  "market_cap_basic",
  "float_shares_outstanding",
  "average_volume_10d_calc",
  "ATR",
  "premarket_change",
  "premarket_volume",
  "postmarket_change",
  "sector",
  "beta_1_year",
  "Perf.W",
  "Perf.1M",
  "price_52_week_high",
  "RSI",
  "VWAP",
  "earnings_release_next_date",
  "type",
  "total_shares_outstanding",
  "high",
  "low",
  "open",
] as const;

type ColName = (typeof COLUMNS)[number];
const IDX = COLUMNS.reduce<Record<string, number>>((acc, c, i) => {
  acc[c] = i;
  return acc;
}, {}) as Record<ColName, number>;

interface TvResponse {
  totalCount: number;
  data: { s: string; d: (number | string | null)[] }[];
}

const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[%,$]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

function rowToQuote(s: string, d: (number | string | null)[]): Quote {
  const parts = s.split(":");
  const exchange = parts.length > 1 ? parts[0] : "";
  const symbol = parts.length > 1 ? parts[1] : s;

  const get = (c: ColName) => d[IDX[c]];
  const price = num(get("close")) ?? 0;
  const volume = num(get("volume")) ?? 0;
  const floatShares = num(get("float_shares_outstanding"));
  const change = num(get("change")) ?? 0;

  /**
   * Data hygiene. TradingView's screener sometimes returns historical stats
   * that were never adjusted for a reverse split — a $5 stock showing a daily
   * ATR of 160% of its own price and a 52-week high of $3,336. Those numbers
   * would wreck the risk model and the level list, so implausible values are
   * dropped rather than shown.
   */
  const atrRaw = num(get("ATR"));
  const atr = atrRaw && price > 0 && atrRaw / price <= 1.2 ? atrRaw : null;

  const wk52Raw = num(get("price_52_week_high"));
  const week52High = wk52Raw && price > 0 && wk52Raw <= price * 20 ? wk52Raw : null;

  // Derive previous close so gap% can be computed from the snapshot alone.
  const prevClose = price > 0 && change !== -100 ? price / (1 + change / 100) : null;

  return {
    symbol,
    exchange,
    name: str(get("description")) ?? symbol,
    type: str(get("type")),
    price,
    changePct: change,
    prevClose,
    open: num(get("open")),
    dayHigh: num(get("high")),
    dayLow: num(get("low")),
    volume,
    avgVolume10d: num(get("average_volume_10d_calc")),
    rvol: null,
    marketCap: num(get("market_cap_basic")),
    floatShares: floatShares && floatShares > 0 ? floatShares : null,
    totalShares: num(get("total_shares_outstanding")),
    atr,
    atrPct: atr && price > 0 ? (atr / price) * 100 : null,
    premarketChangePct: num(get("premarket_change")),
    premarketVolume: num(get("premarket_volume")),
    postmarketChangePct: num(get("postmarket_change")),
    sector: str(get("sector")),
    beta: num(get("beta_1_year")),
    perfWeek: num(get("Perf.W")),
    perfMonth: num(get("Perf.1M")),
    week52High,
    rsi: num(get("RSI")),
    vwap: num(get("VWAP")),
    earningsDate: num(get("earnings_release_next_date")),
  };
}

const cache = new TtlCache<Quote[]>(25_000);

export interface ScanOptions {
  /** omit to skip the change filter entirely (pre-market scans) */
  minChangePct?: number;
  maxChangePct?: number;
  minVolume?: number;
  minPrice?: number;
  minRvol?: number;
  maxFloat?: number;
  exchanges?: string[];
  minPremarketChange?: number;
  minPremarketVolume?: number;
  /** 1-week performance filter (5 trading days) */
  minPerfWeek?: number;
  maxPerfWeek?: number;
  /** daily volatility %, keeps dead large caps out of a day-trading screen */
  minVolatility?: number;
  sortBy?: "change" | "volume" | "average_volume_10d_calc" | "premarket_change" | "Perf.W" | "Volatility.W";
  limit?: number;
}

/**
 * One screener call returns the whole US tape's top movers with float, day
 * high/low, VWAP and pre-market already attached — far cheaper and more
 * reliable than per-symbol quote calls.
 */
export async function scanMarket(opts: ScanOptions = {}): Promise<Quote[]> {
  const {
    minChangePct,
    maxChangePct,
    minVolume = 500_000,
    minPrice = 1,
    maxFloat,
    exchanges = ["NASDAQ", "NYSE", "AMEX"],
    sortBy = "change",
    limit = 120,
  } = opts;

  const key = JSON.stringify([
    minChangePct,
    opts.minPremarketChange,
    opts.minPremarketVolume,
    opts.minPerfWeek,
    opts.maxPerfWeek,
    opts.minVolatility,
    maxChangePct,
    minVolume,
    minPrice,
    maxFloat,
    exchanges,
    sortBy,
    limit,
  ]);

  return cache.wrap(key, async () => {
    const filter: Record<string, unknown>[] = [
      { left: "exchange", operation: "in_range", right: exchanges },
      { left: "volume", operation: "greater", right: minVolume },
      { left: "close", operation: "greater", right: minPrice },
    ];
    if (minChangePct !== undefined) {
      filter.push({ left: "change", operation: "greater", right: minChangePct });
    }
    if (opts.minPremarketChange !== undefined) {
      filter.push({ left: "premarket_change", operation: "greater", right: opts.minPremarketChange });
    }
    if (opts.minPremarketVolume !== undefined) {
      filter.push({ left: "premarket_volume", operation: "greater", right: opts.minPremarketVolume });
    }
    if (opts.minPerfWeek !== undefined) {
      filter.push({ left: "Perf.W", operation: "greater", right: opts.minPerfWeek });
    }
    if (opts.maxPerfWeek !== undefined) {
      filter.push({ left: "Perf.W", operation: "less", right: opts.maxPerfWeek });
    }
    if (opts.minVolatility !== undefined) {
      filter.push({ left: "Volatility.D", operation: "greater", right: opts.minVolatility });
    }
    if (maxChangePct !== undefined) {
      filter.push({ left: "change", operation: "less", right: maxChangePct });
    }
    if (maxFloat !== undefined) {
      filter.push({ left: "float_shares_outstanding", operation: "less", right: maxFloat });
    }

    const body = {
      filter,
      options: { lang: "en" },
      columns: COLUMNS,
      sort: { sortBy, sortOrder: "desc" },
      range: [0, limit],
    };

    const data = await fetchJson<TvResponse>(SCAN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://www.tradingview.com" },
      body: JSON.stringify(body),
      timeoutMs: 15_000,
    });

    if (!data?.data) throw new UpstreamError("TradingView screener returned no data");

    return data.data
      .map((r) => rowToQuote(r.s, r.d))
      .filter((q) => q.price > 0 && Number.isFinite(q.changePct))
      .filter((q) => !["fund", "etf", "bond", "right", "warrant"].includes(q.type ?? ""))
      .filter((q) => !/[.\-^]/.test(q.symbol));
  });
}

/** Exact lookups for a handful of symbols (market strip, watchlist). */
export async function getQuotes(symbols: string[]): Promise<Quote[]> {
  const clean = [...new Set(symbols.map((s) => s.toUpperCase().trim()).filter(Boolean))];
  if (!clean.length) return [];
  return cache.wrap(`q:${clean.join(",")}`, async () => {
    const body = {
      filter: [{ left: "name", operation: "in_range", right: clean }],
      options: { lang: "en" },
      columns: COLUMNS,
      range: [0, Math.max(clean.length, 10)],
    };
    const data = await fetchJson<TvResponse>(SCAN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://www.tradingview.com" },
      body: JSON.stringify(body),
      timeoutMs: 15_000,
    });
    return (data.data ?? []).map((r) => rowToQuote(r.s, r.d));
  });
}

export async function getQuote(symbol: string): Promise<Quote | null> {
  const upper = symbol.toUpperCase();
  const rows = await getQuotes([upper]);
  return rows.find((r) => r.symbol.toUpperCase() === upper) ?? rows[0] ?? null;
}

export interface MarketContext {
  spy: Quote | null;
  qqq: Quote | null;
  iwm: Quote | null;
}

const contextCache = new TtlCache<MarketContext>(30_000);

export async function getMarketContext(): Promise<MarketContext> {
  return contextCache.wrap("ctx", async () => {
    const rows = await getQuotes(["SPY", "QQQ", "IWM"]);
    const pick = (s: string) => rows.find((r) => r.symbol === s) ?? null;
    return { spy: pick("SPY"), qqq: pick("QQQ"), iwm: pick("IWM") };
  });
}
