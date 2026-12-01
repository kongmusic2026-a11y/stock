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
  return { status: res.status, body: text };
}

export const snapshotPath = "/openapi/market-data/stock/snapshot";

export interface WebullSnap {
  symbol: string;
  /** last trade (pre/post-market included) */
  price: number;
  /** last regular-session close */
  lastClose: number;
  /** previous session close */
  prevClose: number;
  volume: number;
  bid: number | null;
  ask: number | null;
  at: number;
}

const snapCache = new Map<string, { at: number; data: WebullSnap }>();
const SNAP_TTL = 5_000;

function parseSnap(raw: Record<string, unknown>): WebullSnap | null {
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const price = num(raw.price);
  const lastClose = num(raw.close);
  const prevClose = num(raw.pre_close);
  if (!Number.isFinite(price) || price <= 0) return null;
  const bid = num(raw.bid);
  const ask = num(raw.ask);
  return {
    symbol: String(raw.symbol ?? ""),
    price,
    lastClose: Number.isFinite(lastClose) ? lastClose : prevClose,
    prevClose: Number.isFinite(prevClose) ? prevClose : lastClose,
    volume: num(raw.volume) || 0,
    bid: Number.isFinite(bid) && bid > 0 ? bid : null,
    ask: Number.isFinite(ask) && ask > 0 ? ask : null,
    at: num(raw.last_trade_time) || Date.now(),
  };
}

/** One call covers many NASDAQ symbols; NYSE needs a separate subscription. */
export async function getWebullSnapshots(symbols: string[]): Promise<Map<string, WebullSnap>> {
  const out = new Map<string, WebullSnap>();
  if (!webullEnabled || !symbols.length) return out;
  const now = Date.now();
  const missing: string[] = [];
  for (const s of symbols) {
    const hit = snapCache.get(s.toUpperCase());
    if (hit && now - hit.at < SNAP_TTL) out.set(s.toUpperCase(), hit.data);
    else missing.push(s.toUpperCase());
  }
  if (!missing.length) return out;

  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    try {
      const res = await webullGet(snapshotPath, {
        symbols: chunk.join(","),
        category: "US_STOCK",
        extend_hour_required: "true",
        overnight_required: "false",
      });
      if (res.status !== 200) continue;
      const list = JSON.parse(res.body) as Record<string, unknown>[];
      for (const raw of list) {
        const snap = parseSnap(raw);
        if (snap) {
          out.set(snap.symbol.toUpperCase(), snap);
          snapCache.set(snap.symbol.toUpperCase(), { at: Date.now(), data: snap });
        }
      }
    } catch {
      /* fall back to the TradingView figure */
    }
  }
  return out;
}
