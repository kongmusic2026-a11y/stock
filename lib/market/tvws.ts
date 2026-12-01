import WebSocket from "ws";
import { TtlCache } from "./http";
import type { Candle } from "@/lib/analysis/types";

/**
 * TradingView chart websocket (unofficial, unauthenticated).
 *
 * Why this exists: Yahoo's chart API rate-limits by IP so aggressively that a
 * whole class of hosts (Vercel, CI, any datacenter) gets 429'd permanently,
 * which silently removed the entire intraday half of the analysis. TradingView
 * already serves the screener reliably, and the same session protocol hands
 * back 5-minute OHLCV in ~200ms.
 */

const WS_URL = "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart";

const frame = (msg: string) => `~m~${msg.length}~m~${msg}`;
const rnd = (n = 12) =>
  Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join(
    "",
  );

const cache = new TtlCache<Candle[]>(45_000);
/** daily bars only change once a day — caching them keeps repeat loads cheap */
const dailyCache = new TtlCache<Candle[]>(600_000);
const failCache = new TtlCache<true>(30_000);

/** Keep concurrent chart sessions polite — a scan fans out over ~10 symbols. */
class Semaphore {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private limit: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
}
const sem = new Semaphore(4);

export interface TvBarsOptions {
  /** TradingView resolution: "1", "5", "15", "60", "1D" */
  resolution?: string;
  count?: number;
  timeoutMs?: number;
}

function fetchOnce(fullSymbol: string, opts: TvBarsOptions): Promise<Candle[]> {
  const { resolution = "5", count = 320, timeoutMs = 6_500 } = opts;

  return new Promise<Candle[]>((resolve, reject) => {
    const ws = new WebSocket(WS_URL, {
      headers: {
        Origin: "https://www.tradingview.com",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      },
      handshakeTimeout: 5_000,
    });

    const chartSession = `cs_${rnd()}`;
    const symbolId = "sds_sym_1";
    const seriesId = "sds_1";
    let settled = false;

    const finish = (err: Error | null, candles?: Candle[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      if (err) reject(err);
      else resolve(candles ?? []);
    };

    const timer = setTimeout(() => finish(new Error("TradingView ws timeout")), timeoutMs);

    ws.on("open", () => {
      const send = (m: string, p: unknown[]) => ws.send(frame(JSON.stringify({ m, p })));
      send("set_auth_token", ["unauthorized_user_token"]);
      send("chart_create_session", [chartSession, ""]);
      send("resolve_symbol", [
        chartSession,
        symbolId,
        `={"adjustment":"splits","symbol":"${fullSymbol}","session":"extended"}`,
      ]);
      send("create_series", [chartSession, seriesId, "s1", symbolId, resolution, count, ""]);
    });

    ws.on("message", (buf: WebSocket.RawData) => {
      const raw = buf.toString();
      for (const part of raw.split(/~m~\d+~m~/)) {
        if (!part) continue;
        if (part.startsWith("~h~")) {
          try {
            ws.send(frame(part));
          } catch {
            /* noop */
          }
          continue;
        }
        let msg: { m?: string; p?: unknown[] };
        try {
          msg = JSON.parse(part);
        } catch {
          continue;
        }
        if (msg.m === "symbol_error" || msg.m === "series_error" || msg.m === "critical_error") {
          finish(new Error(`TradingView ws ${msg.m}: ${JSON.stringify(msg.p).slice(0, 160)}`));
          return;
        }
        if (msg.m === "timescale_update" || msg.m === "du") {
          const payload = (msg.p?.[1] ?? {}) as Record<string, { s?: unknown[] }>;
          for (const key of Object.keys(payload)) {
            const series = payload[key]?.s;
            if (!Array.isArray(series) || series.length === 0) continue;
            const candles: Candle[] = [];
            for (const row of series) {
              const v = (row as { v?: number[] }).v;
              if (!Array.isArray(v) || v.length < 5) continue;
              const [t, o, h, l, c, vol] = v;
              if (!Number.isFinite(t)) continue;
              candles.push({ t: Math.round(t), o, h, l, c, v: Math.round(vol ?? 0) });
            }
            if (candles.length) {
              candles.sort((a, b) => a.t - b.t);
              finish(null, candles);
              return;
            }
          }
        }
      }
    });

    ws.on("error", (e: Error) => finish(new Error(`TradingView ws: ${e.message}`)));
    ws.on("close", () => {
      if (!settled) finish(new Error("TradingView ws closed before data"));
    });
  });
}

/** 5-minute bars for `EXCHANGE:SYMBOL`, newest session included, oldest first. */
export async function getTvBars(fullSymbol: string, opts: TvBarsOptions = {}): Promise<Candle[]> {
  const key = `${fullSymbol}|${opts.resolution ?? "5"}|${opts.count ?? 320}`;
  const store = (opts.resolution ?? "5") === "1D" ? dailyCache : cache;
  const hit = store.get(key) ?? cache.get(key);
  if (hit) return hit;
  if (failCache.get(key)) throw new Error("TradingView ws recently failed");

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const candles = await sem.run(() => fetchOnce(fullSymbol, opts));
      if (!candles.length) throw new Error("TradingView returned no bars");
      store.set(key, candles);
      cache.set(key, candles);
      return candles;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
  failCache.set(key, true);
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
