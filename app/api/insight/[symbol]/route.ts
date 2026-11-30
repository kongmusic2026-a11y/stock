import { NextResponse } from "next/server";
import { analyzeSymbol } from "@/lib/analysis/engine";
import { getMarketContext } from "@/lib/market/tradingview";
import { aiInsight, aiEnabled, aiModel } from "@/lib/ai/deepinfra";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ symbol: string }> },
) {
  const { symbol } = await params;

  if (!aiEnabled) {
    return NextResponse.json(
      { enabled: false, hint: "未設定 DEEPINFRA_API_KEY", model: aiModel },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const ctx = await getMarketContext();
    const analysis = await analyzeSymbol(symbol, { spyChangePct: ctx.spy?.changePct ?? null });
    const insight = await aiInsight(analysis);

    if (!insight) {
      return NextResponse.json(
        { enabled: true, error: "AI 暫時沒有回應", model: aiModel },
        { status: 502 },
      );
    }
    return NextResponse.json(
      { enabled: true, ...insight },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { enabled: true, error: err instanceof Error ? err.message : "AI 解讀失敗" },
      { status: 502 },
    );
  }
}
