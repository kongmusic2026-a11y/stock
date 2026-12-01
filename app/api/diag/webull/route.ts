import { NextResponse } from "next/server";
import { probe, webullBase, webullEnabled } from "@/lib/market/webull";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const sym = new URL(req.url).searchParams.get("symbol") ?? "BE";
  if (!webullEnabled) return NextResponse.json({ enabled: false, error: "WEBULL_APP_KEY/SECRET 未設定" }, { status: 500 });
  const paths = [`/openapi/quote/ticker?symbol=${sym}`, `/openapi/market-data/quote?symbols=${sym}`];
  const out = [];
  for (const p of paths) out.push({ path: p, ...(await probe(p)) });
  return NextResponse.json({ enabled: true, base: webullBase, hasToken: Boolean(process.env.WEBULL_ACCESS_TOKEN), probes: out }, { headers: { "Cache-Control": "no-store" } });
}
