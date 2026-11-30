import { NextResponse } from "next/server";
import { getMarketContext, getQuotes, scanMarket, type ScanOptions } from "@/lib/market/tradingview";
import { getMarketClock } from "@/lib/market/clock";
import { quickScore, withDerivedRvol } from "@/lib/analysis/engine";
import { getPreset, PRESETS } from "@/lib/presets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const presetId = url.searchParams.get("preset") ?? "dip";
  const symbols = url.searchParams.get("symbols");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 40) || 40, 120);

  try {
    const clock = await getMarketClock();

    if (symbols) {
      const rows = await getQuotes(symbols.split(",").map((s) => s.trim()).filter(Boolean));
      return NextResponse.json({
        quotes: rows.map((q) => {
          const derived = withDerivedRvol(q, clock);
          return { ...derived, quick: quickScore(derived) };
        }),
        clock,
        preset: null,
      });
    }

    const preset = getPreset(presetId);
    const [raw, ctx] = await Promise.all([
      scanMarket(preset.options as ScanOptions),
      getMarketContext(),
    ]);

    const spy = ctx.spy?.changePct ?? null;
    const quotes = raw
      .map((q) => withDerivedRvol(q, clock))
      .map((q) => ({ ...q, quick: quickScore(q, spy) }))
      .sort((a, b) => b.quick.score - a.quick.score)
      .slice(0, limit);

    return NextResponse.json(
      {
        quotes,
        clock,
        preset: { id: preset.id, label: preset.label },
        context: { spy: ctx.spy?.changePct ?? null, qqq: ctx.qqq?.changePct ?? null, iwm: ctx.iwm?.changePct ?? null },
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
