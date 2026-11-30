import { getTvBars } from "./tvws";
import { getBarsSafe, regularSessionBars } from "./yahoo";
import { etParts, etOffsetSeconds } from "./clock";
import type { Candle } from "@/lib/analysis/types";

export type IntradaySource = "tradingview" | "yahoo" | "none";

export interface IntradayResult {
  candles: Candle[];
  source: IntradaySource;
  /** ET date the bars belong to */
  sessionDate: string | null;
  gmtoffset: number;
  error?: string;
}

/** Keeps only the most recent trading session (bars are chronological). */
function sliceLastSession(candles: Candle[]): Candle[] {
  if (candles.length === 0) return candles;
  const lastDate = etParts(candles[candles.length - 1].t).date;
  let i = candles.length - 1;
  while (i > 0 && etParts(candles[i - 1].t).date === lastDate) i--;
  return candles.slice(i);
}

const EXCHANGE_ALIASES: Record<string, string[]> = {
  NASDAQ: ["NASDAQ"],
  NYSE: ["NYSE"],
  AMEX: ["AMEX", "NYSE"],
  ARCA: ["AMEX", "NYSE"],
  BATS: ["AMEX", "NYSE"],
};

/**
 * Intraday bars with a vendor fallback chain: TradingView websocket first
 * (reliable, ~200ms), Yahoo second (better pre/post-market coverage but
 * frequently rate-limited by IP).
 */
export async function getIntradayCandles(
  symbol: string,
  exchange: string | null | undefined,
): Promise<IntradayResult> {
  const upper = symbol.toUpperCase();
  const prefixes = EXCHANGE_ALIASES[exchange ?? ""] ?? ["NASDAQ", "NYSE", "AMEX"];

  let tvError: string | undefined;
  for (const prefix of prefixes) {
    try {
      const raw = await getTvBars(`${prefix}:${upper}`);
      const candles = sliceLastSession(raw);
      if (candles.length >= 5) {
        const last = candles[candles.length - 1].t;
        return {
          candles,
          source: "tradingview",
          sessionDate: etParts(last).date,
          gmtoffset: etOffsetSeconds(last),
        };
      }
    } catch (err) {
      tvError = err instanceof Error ? err.message : String(err);
    }
  }

  // Fallback: Yahoo (includes pre-market, but often 429).
  const yahoo = await getBarsSafe(upper, "5m", "1d", true);
  if (yahoo) {
    const reg = regularSessionBars(yahoo);
    const candles = sliceLastSession(reg.length ? reg : yahoo.candles);
    if (candles.length >= 5) {
      const last = candles[candles.length - 1].t;
      return {
        candles,
        source: "yahoo",
        sessionDate: etParts(last).date,
        gmtoffset: yahoo.meta.gmtoffset ?? etOffsetSeconds(last),
      };
    }
  }

  return { candles: [], source: "none", sessionDate: null, gmtoffset: -18_000, error: tvError };
}
