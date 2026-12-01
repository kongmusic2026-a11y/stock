import { NextResponse } from "next/server";
import { finnhubEnabled, getFinnhubQuote } from "@/lib/market/finnhub";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const symbols = (url.searchParams.get("symbols") ?? "BE,AAPL").split(",").slice(0, 5);
  if (!finnhubEnabled) {
    return NextResponse.json({ enabled: false, error: "FINNHUB_API_KEY 未設定" }, { status: 500 });
  }
  const out = await Promise.all(
    symbols.map(async (s) => {
      const q = await getFinnhubQuote(s.trim());
      return { symbol: s.trim(), ok: Boolean(q), quote: q };
    }),
  );
  return NextResponse.json({ enabled: true, results: out }, { headers: { "Cache-Control": "no-store" } });
}
