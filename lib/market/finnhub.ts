const TOKEN = process.env.FINNHUB_API_KEY?.trim();
export const finnhubEnabled = Boolean(TOKEN);
const cache = new Map<string, { at: number; data: FinnhubQuote | null }>();
const TTL = 60_000;

export interface FinnhubQuote {
  symbol: string;
  price: number;
  prevClose: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  at: number;
}

/** /quote already returns the pre/post-market last trade before the bell. */
export async function getFinnhubQuote(symbol: string): Promise<FinnhubQuote | null> {
  if (!TOKEN) return null;
  const key = symbol.toUpperCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  try {
    const res = await fetch(
      `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(key)}&token=${TOKEN}`,
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(String(res.status));
    const j = (await res.json()) as { c: number; pc: number; o: number; h: number; l: number; t: number };
    const data: FinnhubQuote | null =
      j?.c > 0 && j?.pc > 0
        ? { symbol: key, price: j.c, prevClose: j.pc, changePct: ((j.c - j.pc) / j.pc) * 100, open: j.o, high: j.h, low: j.l, at: j.t }
        : null;
    cache.set(key, { at: Date.now(), data });
    return data;
  } catch {
    cache.set(key, { at: Date.now(), data: null });
    return null;
  }
}
