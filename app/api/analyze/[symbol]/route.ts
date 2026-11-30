import { NextResponse } from "next/server";
import { analyzeSymbol } from "@/lib/analysis/engine";
import { getMarketContext } from "@/lib/market/tradingview";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ symbol: string }> },
) {
  const { symbol } = await params;
  const url = new URL(request.url);
  const accountSize = Number(url.searchParams.get("account") ?? 10000) || 10000;
  const riskPct = Number(url.searchParams.get("risk") ?? 0.75) || 0.75;

  try {
    const ctx = await getMarketContext();
    const analysis = await analyzeSymbol(symbol, {
      spyChangePct: ctx.spy?.changePct ?? null,
      accountSize,
      riskPct,
    });
    return NextResponse.json(analysis, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "分析失敗" },
      { status: 502 },
    );
  }
}
