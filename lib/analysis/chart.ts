import { emaSeries, vwapSeries } from "./indicators";
import { regularSessionBars, type BarsResult } from "@/lib/market/yahoo";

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
  candles: ChartBar[];
  volume: VolumeBar[];
  vwap: LinePoint[];
  ema9: LinePoint[];
  ema20: LinePoint[];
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
export function buildChartPayload(bars: BarsResult, maxBars = 200): ChartPayload | null {
  if (!bars.candles.length) return null;

  const offset = bars.meta.gmtoffset ?? -18_000;
  const reg = regularSessionBars(bars);
  const regStart = reg.length ? reg[0].t : null;

  // Overlays are computed on regular-session bars only.
  const regCloses = reg.map((c) => c.c);
  const vw = vwapSeries(reg);
  const e9 = emaSeries(regCloses, 9);
  const e20 = emaSeries(regCloses, 20);

  const overlayIndex = new Map<number, number>();
  reg.forEach((c, i) => overlayIndex.set(c.t, i));

  const all = bars.candles.slice(-maxBars);
  const candles: ChartBar[] = [];
  const volume: VolumeBar[] = [];
  const vwapLine: LinePoint[] = [];
  const ema9Line: LinePoint[] = [];
  const ema20Line: LinePoint[] = [];

  for (const c of all) {
    const t = c.t + offset;
    candles.push({ time: t, open: c.o, high: c.h, low: c.l, close: c.c });
    volume.push({
      time: t,
      value: c.v,
      color: c.c >= c.o ? "rgba(31,214,127,0.35)" : "rgba(255,77,94,0.32)",
    });

    const i = overlayIndex.get(c.t);
    if (i !== undefined) {
      if (vw[i] != null) vwapLine.push({ time: t, value: vw[i] as number });
      if (e9[i] != null) ema9Line.push({ time: t, value: e9[i] as number });
      if (e20[i] != null) ema20Line.push({ time: t, value: e20[i] as number });
    }
  }

  if (!candles.length) return null;

  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));

  return {
    candles,
    volume,
    vwap: vwapLine,
    ema9: ema9Line,
    ema20: ema20Line,
    sessionStart: regStart !== null ? regStart + offset : null,
    last: candles[candles.length - 1].close,
    high,
    low,
    spanPct: low > 0 ? ((high - low) / low) * 100 : 0,
    hasOverlays: vwapLine.length > 2,
  };
}
