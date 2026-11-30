import { fetchText, TtlCache } from "./http";
import type { NewsItem } from "@/lib/analysis/types";

const cache = new TtlCache<NewsItem[]>(120_000);

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block: string, name: string): string | null {
  const re = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i");
  const m = block.match(re);
  return m ? decode(m[1]) : null;
}

export async function getNews(symbol: string, limit = 8): Promise<NewsItem[]> {
  const sym = symbol.toUpperCase();
  return cache.wrap(`news:${sym}`, async () => {
    const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(sym)}&region=US&lang=en-US`;
    try {
      const xml = await fetchText(url, { timeoutMs: 9_000 });
      const items: NewsItem[] = [];
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const block = m[1];
        const title = tag(block, "title");
        const link = tag(block, "link");
        if (!title || !link) continue;
        const pub = tag(block, "pubDate");
        const parsed = pub ? Date.parse(pub) : NaN;
        items.push({
          title,
          url: link,
          publishedAt: Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null,
          source: tag(block, "source") ?? tag(block, "feedburner:origLink") ?? "Yahoo Finance",
        });
        if (items.length >= limit) break;
      }
      return items;
    } catch {
      return [];
    }
  });
}

export interface NewsSignals {
  hasNews: boolean;
  freshHours: number | null;
  offering: boolean;
  earnings: boolean;
  upgrade: boolean;
  regulatory: boolean;
  contract: boolean;
  dilution: boolean;
}

const PATTERNS: Record<keyof Omit<NewsSignals, "hasNews" | "freshHours">, RegExp> = {
  offering: /offering|public offering|private placement|registered direct|shelf|at[- ]the[- ]market|ATM program|pricing of \$|warrant/i,
  earnings: /earnings|quarterly results|fiscal (q|quarter)|q[1-4] (results|beat|miss)|beats|misses|guidance|revenue/i,
  upgrade: /upgrade|initiat|price target|raised to|analyst|buy rating|outperform/i,
  regulatory: /fda|approval|approved|cleared|patent|phase [123]|clinical|trial results|510\(k\)|breakthrough/i,
  contract: /contract|award|order|partnership|agreement|deal|wins|selected|mou|collaboration/i,
  dilution: /dilut|convertible|reverse split|going concern|delisting|nasdaq notice|stock sale|shares offered/i,
};

export function analyzeNews(items: NewsItem[], now = Math.floor(Date.now() / 1000)): NewsSignals {
  const text = items.map((n) => n.title).join(" | ");
  const sig: NewsSignals = {
    hasNews: items.length > 0,
    freshHours: null,
    offering: false,
    earnings: false,
    upgrade: false,
    regulatory: false,
    contract: false,
    dilution: false,
  };
  if (items.length) {
    const latest = items.reduce((a, b) => Math.max(a, b.publishedAt ?? 0), 0);
    sig.freshHours = latest ? Math.max(0, (now - latest) / 3600) : null;
  }
  for (const [k, re] of Object.entries(PATTERNS) as [keyof typeof PATTERNS, RegExp][]) {
    sig[k] = re.test(text);
  }
  return sig;
}
