import type { ChartBar, ChartPayload } from "./chart";

/** One live print, `t` = epoch **seconds**. */
export interface RawTick {
  t: number;
  p: number;
}

/**
 * Smallest window (seconds) the seconds-chart keeps, whatever the bucket is.
 */
const MIN_WINDOW_SEC = 300;
/**
 * Hard cap so a 15s bucket cannot drag in an hour of pre-market noise.
 */
const MAX_WINDOW_SEC = 3600;

/** How much tick history a bucket needs to fill `maxBars` candles. */
export function tickWindowSec(bucket: number, maxBars: number): number {
  return Math.min(MAX_WINDOW_SEC, Math.max(MIN_WINDOW_SEC, bucket * maxBars));
}

/**
 * Build second-resolution candles from the live tick buffer.
 *
 * The window is anchored to the **newest tick**, not to "now" and not to the
 * whole buffer. That matters pre-market: alongside the synthetic bid/ask mid
 * ticks, the quote feed also replays the last regular-session print, whose
 * timestamp is the previous close (12+ hours old). One such bar widens the time
 * axis by half a day, which squeezes every 1-second candle into the same pixel
 * column — the chart keeps repainting but looks frozen. Anything older than the
 * window is dropped, and so is anything that is not a usable price.
 */
export function buildFromTicks(
  ticks: RawTick[],
  bucket: number,
  gmtoffset: number,
  maxBars = 240,
): ChartPayload | null {
  if (!ticks.length) return null;

  let newest = -Infinity;
  for (const tk of ticks) if (Number.isFinite(tk.t) && tk.t > newest) newest = tk.t;
  if (!Number.isFinite(newest)) return null;

  const windowStart = newest - tickWindowSec(bucket, maxBars);
  const map = new Map<number, ChartBar & { v: number }>();
  for (const tk of ticks) {
    if (!Number.isFinite(tk.t) || !Number.isFinite(tk.p) || tk.p <= 0) continue;
    if (tk.t < windowStart) continue;
    const b = Math.floor(tk.t / bucket) * bucket;
    const cur = map.get(b);
    if (!cur) {
      map.set(b, { time: b + gmtoffset, open: tk.p, high: tk.p, low: tk.p, close: tk.p, v: 1 });
    } else {
      cur.high = Math.max(cur.high, tk.p);
      cur.low = Math.min(cur.low, tk.p);
      cur.close = tk.p;
      cur.v += 1;
    }
  }
  const bars = [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c).slice(-maxBars);
  if (!bars.length) return null;

  const candles: ChartBar[] = bars.map(({ time, open, high, low, close }) => ({
    time,
    open,
    high,
    low,
    close,
  }));
  const volume = bars.map(({ time, v, close, open }) => ({
    time,
    value: v,
    up: close >= open,
  }));

  // running VWAP over the whole tick window
  let pv = 0;
  let vol = 0;
  const vwap = bars.map((c) => {
    const tp = (c.high + c.low + c.close) / 3;
    pv += tp * Math.max(1, c.v);
    vol += Math.max(1, c.v);
    return { time: c.time, value: pv / vol };
  });

  const sma = (period: number) => {
    const out: { time: number; value: number }[] = [];
    for (let i = 0; i < candles.length; i++) {
      if (i < period - 1) continue;
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
      out.push({ time: candles[i].time, value: sum / period });
    }
    return out;
  };
  const ma5 = sma(5);
  const ma10 = sma(10);
  const ma20 = sma(20);

  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));

  return {
    gmtoffset,
    resolution: `${bucket}s`,
    maValues: {
      ma5: ma5.length ? ma5[ma5.length - 1].value : null,
      ma10: ma10.length ? ma10[ma10.length - 1].value : null,
      ma20: ma20.length ? ma20[ma20.length - 1].value : null,
      vwap: vwap.length ? vwap[vwap.length - 1].value : null,
    },
    candles,
    volume,
    vwap,
    ma5,
    ma10,
    ma20,
    sessionStart: candles[0].time,
    last: candles[candles.length - 1].close,
    high,
    low,
    spanPct: low > 0 ? ((high - low) / low) * 100 : 0,
    hasOverlays: true,
  };
}
