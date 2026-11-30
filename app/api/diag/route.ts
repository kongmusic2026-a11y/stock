import { NextResponse } from "next/server";
import { getBars } from "@/lib/market/yahoo";
import { etParts, getMarketClock } from "@/lib/market/clock";

export const dynamic = "force-dynamic";

export async function GET() {
  const out: Record<string, unknown> = {};
  try {
    const b = await getBars("SPY", "5m", "1d", false);
    out.bars = b.candles.length;
    out.ctp = b.meta.currentTradingPeriod;
    out.et = etParts(Date.now() / 1000);
  } catch (e) {
    out.barsError = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    out.stack = e instanceof Error ? e.stack?.split("\n").slice(0, 6) : null;
  }
  try {
    out.clock = await getMarketClock();
  } catch (e) {
    out.clockError = String(e);
  }
  return NextResponse.json(out);
}
