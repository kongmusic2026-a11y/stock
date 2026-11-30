import { NextResponse } from "next/server";
import { getTvBars } from "@/lib/market/tvws";
import { etParts } from "@/lib/market/clock";

export const dynamic = "force-dynamic";

/**
 * Compact intraday series for the list sparkline: close prices of the latest
 * session only. Deliberately tiny — the table loads one per visible row.
 */
export async function GET(request: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const url = new URL(request.url);
  const exchange = url.searchParams.get("exchange") ?? "NASDAQ";

  try {
    const candles = await getTvBars(`${exchange}:${symbol.toUpperCase()}`, {
      resolution: "5",
      count: 200,
    });
    if (!candles.length) return NextResponse.json({ error: "no bars" }, { status: 404 });

    // keep only the newest session
    const lastDate = etParts(candles[candles.length - 1].t).date;
    let i = candles.length - 1;
    while (i > 0 && etParts(candles[i - 1].t).date === lastDate) i--;
    const session = candles.slice(i);

    return NextResponse.json(
      {
        symbol: symbol.toUpperCase(),
        closes: session.map((c) => Number(c.c.toFixed(4))),
        open: session[0]?.o ?? null,
        high: Math.max(...session.map((c) => c.h)),
        low: Math.min(...session.map((c) => c.l)),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "spark failed" },
      { status: 502 },
    );
  }
}
