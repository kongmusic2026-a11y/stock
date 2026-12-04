import { NextResponse } from "next/server";
import { getWebullSnapshots, webullEnabled } from "@/lib/market/webull";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  if (!webullEnabled) {
    return NextResponse.json({ error: "webull 未設定" }, { status: 503 });
  }
  const snaps = await getWebullSnapshots([symbol.toUpperCase()]);
  const s = snaps.get(symbol.toUpperCase());
  if (!s) return NextResponse.json({ error: "no snapshot" }, { status: 404 });

  return NextResponse.json(
    {
      symbol: s.symbol,
      price: s.price,
      at: s.at,
      bid: s.bid,
      ask: s.ask,
      volume: s.volume,
      premarketChangePct: s.lastClose > 0 ? ((s.price - s.lastClose) / s.lastClose) * 100 : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
