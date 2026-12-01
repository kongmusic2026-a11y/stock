import crypto from "crypto";

const KEY = process.env.WEBULL_APP_KEY?.trim();
const SECRET = process.env.WEBULL_APP_SECRET?.trim();
const TOKEN = process.env.WEBULL_ACCESS_TOKEN?.trim();
const REGION = (process.env.WEBULL_REGION ?? "hk").trim();
export const webullEnabled = Boolean(KEY && SECRET);
export const webullBase = REGION === "us" ? "https://api.webull.com" : "https://api.webull.hk";

function sign(path: string) {
  const ts = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const toSign = `${KEY}\n${ts}\n${nonce}\n${path}`;
  const sig = crypto.createHmac("sha1", SECRET!).update(toSign).digest("base64");
  const h: Record<string, string> = {
    "x-app-key": KEY!,
    "x-app-secret": SECRET!,
    "x-timestamp": ts,
    "x-signature": sig,
    "x-signature-algorithm": "HMAC-SHA1",
    "x-signature-version": "1.0",
    "x-signature-nonce": nonce,
    "x-version": "v2",
  };
  if (TOKEN) h["x-access-token"] = TOKEN;
  return h;
}

/** Raw probe so /api/diag/webull can show exactly what Webull answers. */
export async function probe(path: string) {
  const url = webullBase + path;
  const res = await fetch(url, { headers: { ...sign(path), accept: "application/json" }, cache: "no-store" });
  const text = await res.text();
  return { status: res.status, sentAccessToken: Boolean(TOKEN), body: text.slice(0, 600) };
}
