import { getWebullSnapshots } from "@/lib/market/webull";
import { getMarketContext, scanMarket, type MarketContext } from "@/lib/market/tradingview";
import { getMarketClock, type MarketClock } from "@/lib/market/clock";
import { quickScore, withDerivedRvol, type QuickScore } from "@/lib/analysis/engine";
import { getPreset, PRESETS, type Preset } from "@/lib/presets";
import type { Quote } from "@/lib/analysis/types";

export interface ScanRow extends Quote {
  quick: QuickScore;
  /** % below the session high — the dip depth a day trader actually cares about */
  pullbackPct: number | null;
}

export interface ScanResult {
  preset: Preset;
  presets: { id: string; label: string; hint: string }[];
  rows: ScanRow[];
  clock: MarketClock;
  context: MarketContext;
  spyChangePct: number | null;
  error?: string;
}

export async function runScan(
  presetId: string | null | undefined,
  opts: { accountSize?: number; riskPct?: number } = {},
): Promise<ScanResult> {
  const { accountSize = 10_000, riskPct = 0.75 } = opts;
  const clock = await getMarketClock();
  // Before the bell the useful screen is "what is gapping", not "what moved
  // yesterday", so the default preset follows the clock.
  const preset = presetId
    ? getPreset(presetId)
    : getPreset(clock.status === "pre" ? "premarket" : "dip");

  const [raw, ctx] = await Promise.all([
    scanMarket(preset.options).catch((e: unknown) => {
      throw e instanceof Error ? e : new Error("掃描失敗");
    }),
    getMarketContext().catch(() => ({ spy: null, qqq: null, iwm: null }) as MarketContext),
  ]);

  const spyChangePct = ctx.spy?.changePct ?? null;

  const ranked: ScanRow[] = raw
    .map((q) => withDerivedRvol(q, clock))
    .map((q) => ({
      ...q,
      pullbackPct:
        q.dayHigh && q.dayHigh > 0 ? ((q.dayHigh - q.price) / q.dayHigh) * 100 : null,
      quick: quickScore(
        q,
        spyChangePct,
        preset.scoreMode ?? "session",
        clock.status === "pre",
      ),
    }))
    .sort((a, b) => b.quick.score - a.quick.score);

  const rows = ranked;

  // Webull covers NASDAQ only (Nasdaq Basic subscription); everything else
  // keeps the TradingView figure. One batched call for the whole screen.
  let enriched = rows;
  const nasdaq = rows.filter((r) => r.exchange === "NASDAQ").map((r) => r.symbol);
  if (nasdaq.length) {
    const snaps = await getWebullSnapshots(nasdaq).catch(() => new Map());
    if (snaps.size) {
      enriched = rows.map((r) => {
        const s = snaps.get(r.symbol.toUpperCase());
        if (!s || !s.lastClose || s.lastClose <= 0) return r;
        return {
          ...r,
          price: s.price,
          premarketChangePct: ((s.price - s.lastClose) / s.lastClose) * 100,
          ...(s.volume > 0 ? { premarketVolume: s.volume } : {}),
        };
      });
    }
  }

  return {
    preset,
    presets: PRESETS.map((p) => ({ id: p.id, label: p.label, hint: p.hint })),
    rows: enriched,
    clock,
    context: ctx,
    spyChangePct,
  };
}
