import { smaSeries } from "./indicators";
import { regularSessionBars, type BarsResult } from "@/lib/market/yahoo";
import { etParts } from "@/lib/market/clock";

export interface ChartBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface VolumeBar {
  time: number;
  value: number;
  color: string;
}

export interface LinePoint {
  time: number;
  value: number;
}

export interface ChartPayload {
  /** seconds to add to UTC to get exchange wall-clock time */
  gmtoffset: number;
  /** resolution this payload was built for, e.g. "5", "1D" */
  resolution: string;
  /** last simple-MA values for the legend */
  maValues: { ma5: number | null; ma10: number | null; ma20: number | null; vwap: number | null };
  candles: ChartBar[];
  volume: VolumeBar[];
  vwap: LinePoint[];
  ma5: LinePoint[];
  ma10: LinePoint[];
  ma20: LinePoint[];
  sessionStart: number | null;
  last: number;
  high: number;
  low: number;
  spanPct: number;
  /** true when overlays exist (needs >=20 regular bars) */
  hasOverlays: boolean;
}

const UP = "#1fd67f";
const DOWN = "#ff4d5e";

/**
 * Converts Yahoo 5m bars into lightweight-charts payloads.
 * Times are shifted into exchange local time so the x-axis reads 09:30 → 16:00
 * instead of UTC.
 */
/**
 * Builds chart data for any TradingView resolution.
 *
 * VWAP resets at each session and is only meaningful intraday; daily and above
 * get EMA9/EMA20 only.
 */
export function buildChartPayload(
  bars: BarsResult,
  opts: { maxBars?: number; resolution?: string } = {},
): ChartPayload | null {
  const { maxBars = 320, resolution = "5" } = opts;
  if (!bars.candles.length) return null;

  const offset = bars.meta.gmtoffset ?? -18_000;
  const intraday = /^[0-9]+$/.test(resolution);
  const reg = intraday ? regularSessionBars(bars) : bars.candles;
  const source = reg.length ? reg : bars.candles;
  const regStart = source.length ? source[0].t : null;

  const closes = source.map((c) => c.c);
  const m5 = smaSeries(closes, 5);
  const m10 = smaSeries(closes, 10);
  const m20 = smaSeries(closes, 20);

  // session-resetting VWAP (only for intraday)
  const vw: (number | null)[] = new Array(source.length).fill(null);
  if (intraday) {
    let pv = 0;
    let vol = 0;
    let day = "";
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      const d = etParts(c.t).date;
      if (d !== day) {
        day = d;
        pv = 0;
        vol = 0;
      }
      if (c.v > 0) {
        pv += ((c.h + c.l + c.c) / 3) * c.v;
        vol += c.v;
      }
      vw[i] = vol > 0 ? pv / vol : null;
    }
  }

  const index = new Map<number, number>();
  source.forEach((c, i) => index.set(c.t, i));

  const all = bars.candles
    .filter(
      (c) =>
        Number.isFinite(c.t) &&
        Number.isFinite(c.o) &&
        Number.isFinite(c.h) &&
        Number.isFinite(c.l) &&
        Number.isFinite(c.c),
    )
    .slice(-maxBars);
  const candles: ChartBar[] = [];
  const volume: VolumeBar[] = [];
  const vwapLine: LinePoint[] = [];
  const ma5Line: LinePoint[] = [];
  const ma10Line: LinePoint[] = [];
  const ma20Line: LinePoint[] = [];

  for (const c of all) {
    const t = c.t + offset;
    candles.push({ time: t, open: c.o, high: c.h, low: c.l, close: c.c });
    volume.push({
      time: t,
      value: c.v,
      color: c.c >= c.o ? "rgba(31,214,127,0.35)" : "rgba(255,77,94,0.32)",
    });

    const i = index.get(c.t);
    if (i !== undefined) {
      if (vw[i] != null) vwapLine.push({ time: t, value: vw[i] as number });
      if (m5[i] != null) ma5Line.push({ time: t, value: m5[i] as number });
      if (m10[i] != null) ma10Line.push({ time: t, value: m10[i] as number });
      if (m20[i] != null) ma20Line.push({ time: t, value: m20[i] as number });
    }
  }

  if (!candles.length) return null;

  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));

  const lastOf = (arr: LinePoint[]) => (arr.length ? arr[arr.length - 1].value : null);

  return {
    gmtoffset: offset,
    resolution,
    maValues: {
      ma5: lastOf(ma5Line),
      ma10: lastOf(ma10Line),
      ma20: lastOf(ma20Line),
      vwap: lastOf(vwapLine),
    },
    candles,
    volume,
    vwap: vwapLine,
    ma5: ma5Line,
    ma10: ma10Line,
    ma20: ma20Line,
    sessionStart: regStart !== null ? regStart + offset : null,
    last: candles[candles.length - 1].close,
    high,
    low,
    spanPct: low > 0 ? ((high - low) / low) * 100 : 0,
    hasOverlays: ma5Line.length > 2,
  };
}
