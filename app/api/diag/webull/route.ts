import { NextResponse } from "next/server";
import { snapshotPath, webullEnabled, webullGet, webullHost } from "@/lib/market/webull";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sym = new URL(req.url).searchParams.get("symbol") ?? "BE";
  if (!webullEnabled) {
    return NextResponse.json({ enabled: false, error: "WEBULL_APP_KEY/SECRET 未設定" }, { status: 500 });
  }
  const res = await webullGet(snapshotPath, {
    symbols: sym,
    category: "US_STOCK",
    extend_hour_required: "true",
    overnight_required: "false",
  });
  return NextResponse.json(
    { enabled: true, host: webullHost, hasToken: Boolean(process.env.WEBULL_ACCESS_TOKEN), probe: res },
    { headers: { "Cache-Control": "no-store" } },
  );
}
