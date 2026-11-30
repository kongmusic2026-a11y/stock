/**
 * Local Yahoo Finance chart shim for development.
 *
 * Replays a real captured payload (fixtures/AAPL-5m-1d.json) and rescales it to
 * whatever symbol is requested, using the live TradingView price as the anchor.
 * Shapes the response exactly like query1.finance.yahoo.com/v8/finance/chart so
 * the whole parsing/indicator/chart path can be exercised without touching the
 * real upstream (which rate-limits aggressively).
 *
 *   node scripts/mock-yahoo.mjs 4555
 *   YAHOO_BASE=http://127.0.0.1:4555 pnpm dev
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const PORT = Number(process.argv[2] ?? 4555);
const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL("../fixtures/AAPL-5m-1d.json", import.meta.url)), "utf8"),
);
const base = fixture.chart.result[0];
const BASE_PRICE = base.meta.regularMarketPrice;

const priceCache = new Map();

async function tvPrice(symbol) {
  if (priceCache.has(symbol)) return priceCache.get(symbol);
  try {
    const res = await fetch("https://scanner.tradingview.com/america/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify({
        filter: [{ left: "name", operation: "in_range", right: [symbol] }],
        columns: ["name", "close", "high", "low", "open", "volume", "change"],
        range: [0, 1],
      }),
    });
    const json = await res.json();
    const d = json?.data?.[0]?.d;
    if (d && typeof d[1] === "number" && d[1] > 0) {
      const v = { price: d[1], high: d[2], low: d[3], open: d[4], volume: d[5], change: d[6] };
      priceCache.set(symbol, v);
      return v;
    }
  } catch {
    /* fall through */
  }
  const fallback = { price: BASE_PRICE, high: null, low: null, open: null, volume: null, change: 0 };
  priceCache.set(symbol, fallback);
  return fallback;
}

/* deterministic pseudo-random walk for the daily series */
function rnd(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function dailySeries(symbol, anchor) {
  const r = rnd([...symbol].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const n = 130;
  const closes = [];
  let p = anchor * 0.72;
  for (let i = 0; i < n; i++) {
    p *= 1 + (r() - 0.46) * 0.028;
    closes.push(Math.max(0.5, p));
  }
  const scale = anchor / closes[closes.length - 1];
  const candles = closes.map((c, i) => {
    const close = c * scale;
    const open = i === 0 ? close : closes[i - 1] * scale;
    const hi = Math.max(open, close) * (1 + r() * 0.022);
    const lo = Math.min(open, close) * (1 - r() * 0.022);
    const t = Math.floor(Date.UTC(2026, 5, 1) / 1000) + i * 86400 + 4 * 3600;
    return { t, o: open, h: hi, l: lo, c: close, v: Math.round((1.2 + r() * 3) * 1e6) };
  });
  return { candles, high: Math.max(...candles.map((c) => c.h)) };
}

function buildIntraday(symbol, info) {
  const factor = info.price / BASE_PRICE;
  const ts = base.timestamp;
  const q = base.indicators.quote[0];

  // Re-anchor the day high/low to the live snapshot so pullback metrics line up.
  const scaled = {
    open: q.open.map((v) => (v == null ? null : v * factor)),
    high: q.high.map((v) => (v == null ? null : v * factor)),
    low: q.low.map((v) => (v == null ? null : v * factor)),
    close: q.close.map((v) => (v == null ? null : v * factor)),
  };
  const flat = (arr) => arr.filter((v) => typeof v === "number");
  const sHigh = Math.max(...flat(scaled.high));
  const sLow = Math.min(...flat(scaled.low));
  const tHigh = info.high ?? sHigh;
  const tLow = info.low ?? sLow;
  const span = sHigh - sLow || 1;
  const k = (tHigh - tLow) / span;
  const scaleBar0 = (v) => (v == null ? null : tLow + (v - sLow) * k);

  // Pin the final close to the live price so "distance from high of day" is
  // coherent for the symbol being tested.
  const lastClose = [...scaled.close].reverse().find((v) => typeof v === "number");
  const pin = lastClose ? info.price / scaleBar0(lastClose) : 1;
  const scaleBar = (v) => (v == null ? null : Number((scaleBar0(v) * pin).toFixed(4)));

  const barsHi = Math.max(...scaled.high.map(scaleBar).filter((v) => typeof v === "number"));
  const barsLo = Math.min(...scaled.low.map(scaleBar).filter((v) => typeof v === "number"));
  const out = {
    chart: {
      result: [
        {
          meta: {
            ...base.meta,
            symbol,
            currency: "USD",
            regularMarketPrice: Number(info.price.toFixed(4)),
            previousClose: Number((info.price / (1 + (info.change ?? 0) / 100)).toFixed(4)),
            chartPreviousClose: Number((info.price / (1 + (info.change ?? 0) / 100)).toFixed(4)),
            regularMarketDayHigh: Number(barsHi.toFixed(4)),
            regularMarketDayLow: Number(barsLo.toFixed(4)),
            regularMarketVolume: info.volume ?? base.meta.regularMarketVolume,
            regularMarketTime: 1795802400,
            shortName: symbol,
            longName: symbol,
          },
          timestamp: ts,
          indicators: {
            quote: [
              {
                open: scaled.open.map(scaleBar),
                high: scaled.high.map(scaleBar),
                low: scaled.low.map(scaleBar),
                close: scaled.close.map(scaleBar),
                volume: q.volume,
              },
            ],
          },
        },
      ],
      error: null,
    },
  };
  return out;
}

function buildDaily(symbol, info) {
  const { candles, high } = dailySeries(symbol, info.price);
  return {
    chart: {
      result: [
        {
          meta: {
            symbol,
            currency: "USD",
            exchangeName: "NMS",
            regularMarketPrice: info.price,
            previousClose: info.price / (1 + (info.change ?? 0) / 100),
            regularMarketTime: 1795802400,
            fiftyTwoWeekHigh: high,
            fiftyTwoWeekLow: Math.min(...candles.map((c) => c.l)),
            gmtoffset: -18000,
            currentTradingPeriod: base.meta.currentTradingPeriod,
          },
          timestamp: candles.map((c) => c.t),
          indicators: {
            quote: [
              {
                open: candles.map((c) => c.o),
                high: candles.map((c) => c.h),
                low: candles.map((c) => c.l),
                close: candles.map((c) => c.c),
                volume: candles.map((c) => c.v),
              },
            ],
          },
        },
      ],
      error: null,
    },
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const m = url.pathname.match(/^\/v8\/finance\/chart\/([^/]+)$/);
  if (!m) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ chart: { result: null, error: { code: "Not Found", description: "nope" } } }));
    return;
  }
  const symbol = decodeURIComponent(m[1]).toUpperCase();
  const interval = url.searchParams.get("interval") ?? "1d";
  const info = await tvPrice(symbol);

  const payload =
    interval === "1d" ? buildDaily(symbol, info) : buildIntraday(symbol, info);

  res.writeHead(200, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(payload));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock yahoo on http://127.0.0.1:${PORT} (fixture: AAPL @ ${BASE_PRICE})`);
});
