import type { Candle } from "./types";

export function sma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += values[i];
  return sum / period;
}

/** EMA on closes; returns the latest value seeded with an SMA. */
export function ema(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) prev = values[i] * k + prev * (1 - k);
  return prev;
}

/** Simple moving average series (null until the window fills). */
export function smaSeries(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Full EMA series (same length as input, nulls until the seed window fills). */
export function emaSeries(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Running session VWAP, one value per bar. */
export function vwapSeries(candles: Candle[]): (number | null)[] {
  let pv = 0;
  let vol = 0;
  return candles.map((c) => {
    if (c.v > 0) {
      const tp = (c.h + c.l + c.c) / 3;
      pv += tp * c.v;
      vol += c.v;
    }
    return vol > 0 ? pv / vol : null;
  });
}

/** Wilder RSI. */
export function rsi(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Wilder ATR over candles; returns absolute price units. */
export function atr(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - prev.c), Math.abs(c.l - prev.c)));
  }
  if (trs.length < period) return null;
  let a = trs.slice(0, period).reduce((x, y) => x + y, 0) / period;
  for (let i = period; i < trs.length; i++) a = (a * (period - 1) + trs[i]) / period;
  return a;
}

/** Session VWAP using typical price. Bars with zero volume are skipped. */
export function vwap(candles: Candle[]): number | null {
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    if (!c.v) continue;
    const tp = (c.h + c.l + c.c) / 3;
    pv += tp * c.v;
    vol += c.v;
  }
  return vol > 0 ? pv / vol : null;
}

export function percentChange(from: number, to: number): number {
  if (!from) return 0;
  return ((to - from) / from) * 100;
}

export function avg(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Count swing highs/lows in the last N bars using a 2-bar fractal. */
export function swingStructure(
  candles: Candle[],
  lookback = 40,
): { higherLows: number; lowerHighs: number } {
  const bars = candles.slice(-lookback);
  const lows: number[] = [];
  const highs: number[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const isLow =
      bars[i].l < bars[i - 1].l &&
      bars[i].l < bars[i - 2].l &&
      bars[i].l <= bars[i + 1].l &&
      bars[i].l <= bars[i + 2].l;
    const isHigh =
      bars[i].h > bars[i - 1].h &&
      bars[i].h > bars[i - 2].h &&
      bars[i].h >= bars[i + 1].h &&
      bars[i].h >= bars[i + 2].h;
    if (isLow) lows.push(bars[i].l);
    if (isHigh) highs.push(bars[i].h);
  }
  let higherLows = 0;
  for (let i = 1; i < lows.length; i++) if (lows[i] > lows[i - 1]) higherLows++;
  let lowerHighs = 0;
  for (let i = 1; i < highs.length; i++) if (highs[i] < highs[i - 1]) lowerHighs++;
  return { higherLows, lowerHighs };
}
