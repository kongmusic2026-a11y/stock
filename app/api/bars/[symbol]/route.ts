import { NextResponse } from "next/server";
import { getTvBars } from "@/lib/market/tvws";
import { buildChartPayload } from "@/lib/analysis/chart";

export const dynamic = "force-dynamic";

/**
 * Unambiguous client codes → TradingView resolutions.
 * minutes: 1m / 5m / 15m / 60m · daily: 1d / 1w / 1mo
 */
function normalise(raw: string | null): string {
  const r = (raw ?? "5m").toLowerCase();
  if (r === "1d") return "1D";
  if (r === "1w") return "1W";
  if (r === "1mo") return "1M";
  const m = r.match(/^(\d+)m$/);
  if (m) return m[1];
  if (/^\d+$/.test(r)) return r;
  return "5";
}

const COUNTS: Record<string, number> = {
  "1": 400,
  "5": 320,
  "15": 300,
  "60": 300,
  "1D": 300,
  "1W": 300,
  "1M": 300,
};

export async function GET(request: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const url = new URL(request.url);
  const resolution = normalise(url.searchParams.get("resolution"));
  const exchange = url.searchParams.get("exchange") ?? "NASDAQ";
  const full = `${exchange}:${symbol.toUpperCase()}`;

  try {
    const candles = await getTvBars(full, {
      resolution,
      count: COUNTS[resolution] ?? 300,
    });

    const payload = buildChartPayload(
      { meta: { symbol: symbol.toUpperCase(), gmtoffset: -18_000 }, candles },
      { maxBars: COUNTS[resolution] ?? 300, resolution },
    );

    if (!payload) {
      return NextResponse.json({ error: "沒有 K 線資料" }, { status: 404 });
    }
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "取 K 線失敗" },
      { status: 502 },
    );
  }
}
