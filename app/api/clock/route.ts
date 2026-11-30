import { NextResponse } from "next/server";
import { getMarketClock } from "@/lib/market/clock";

export const dynamic = "force-dynamic";

export async function GET() {
  const clock = await getMarketClock();
  return NextResponse.json(
    {
      status: clock.status,
      label: clock.label,
      sessionDate: clock.sessionDate,
      lastTradeTime: clock.lastTradeTime,
      regularStart: clock.regularStart,
      regularEnd: clock.regularEnd,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
