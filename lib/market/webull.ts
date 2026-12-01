import crypto from "crypto";

const KEY = process.env.WEBULL_APP_KEY?.trim();
const SECRET = process.env.WEBULL_APP_SECRET?.trim();
const TOKEN = process.env.WEBULL_ACCESS_TOKEN?.trim();
const REGION = (process.env.WEBULL_REGION ?? "hk").trim();
export const webullEnabled = Boolean(KEY && SECRET);
export const webullHost = REGION === "us" ? "api.webull.com" : "api.webull.hk";
export const webullBase = `https://${webullHost}`;

/**
 * Webull signature, exactly as documented:
 *   str1 = query params + signing headers, sorted, joined "k=v" with "&"
 *   str2 = upper(md5(body)) when there is a body
 *   str3 = path + "&" + str1 [+ "&" + str2]
 *   sig  = base64(HMAC-SHA1(app_secret + "&", urlencode(str3)))
 * x-signature and x-version are NOT part of the signature.
 */
function sign(path: string, query: Record<string, string>, body?: string) {
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const headers: Record<string, string> = {
    "x-app-key": KEY!,
    "x-timestamp": timestamp,
    "x-signature-algorithm": "HMAC-SHA1",
    "x-signature-version": "1.0",
    "x-signature-nonce": nonce,
    host: webullHost,
  };
  const all: Record<string, string> = { ...query, ...headers };
  const str1 = Object.keys(all)
    .sort()
    .map((k) => `${k}=${all[k]}`)
    .join("&");
  let str3 = `${path}&${str1}`;
  if (body) str3 += `&${crypto.createHash("md5").update(body, "utf8").digest("hex").toUpperCase()}`;
  const encoded = encodeURIComponent(str3);
  const sig = crypto.createHmac("sha1", `${SECRET}&`).update(encoded, "utf8").digest("base64");
  return {
    ...headers,
    "x-version": "v2",
    "x-signature": sig,
    ...(TOKEN ? { "x-access-token": TOKEN } : {}),
  };
}

export async function webullGet(path: string, query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  const headers = sign(path, query);
  const res = await fetch(`${webullBase}${path}?${qs}`, {
    headers: { ...headers, accept: "application/json" },
    cache: "no-store",
  });
  const text = await res.text();
  return { status: res.status, body: text.slice(0, 800) };
}

export const snapshotPath = "/openapi/market-data/stock/snapshot";
