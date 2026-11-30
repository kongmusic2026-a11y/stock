import { NextResponse } from "next/server";
import { getQuotes } from "@/lib/market/tradingview";
import { getMarketClock } from "@/lib/market/clock";
import { quickScore, withDerivedRvol } from "@/lib/analysis/engine";
import { runScan } from "@/lib/scan";
import { PRESETS } from "@/lib/presets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const presetId = url.searchParams.get("preset") ?? "dip";
  const symbols = url.searchParams.get("symbols");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 40) || 40, 120);

  try {
    // Watchlist / portfolio lookups by explicit symbol list.
    if (symbols) {
      const [clock, rows] = await Promise.all([
        getMarketClock(),
        getQuotes(symbols.split(",").map((s) => s.trim()).filter(Boolean)),
      ]);
      return NextResponse.json(
        {
          quotes: rows.map((q) => {
            const derived = withDerivedRvol(q, clock);
            return {
              ...derived,
              pullbackPct:
                derived.dayHigh && derived.dayHigh > 0
                  ? ((derived.dayHigh - derived.price) / derived.dayHigh) * 100
                  : null,
              quick: quickScore(derived),
            };
          }),
          clock,
          preset: null,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const result = await runScan(presetId);
    return NextResponse.json(
      {
        quotes: result.rows.slice(0, limit),
        clock: result.clock,
        preset: { id: result.preset.id, label: result.preset.label },
        context: {
          spy: result.context.spy?.changePct ?? null,
          qqq: result.context.qqq?.changePct ?? null,
          iwm: result.context.iwm?.changePct ?? null,
        },
        presets: PRESETS.map((p) => ({ id: p.id, label: p.label, hint: p.hint })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "掃描失敗" },
      { status: 502 },
    );
  }
}
