"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type UTCTimestamp,
} from "lightweight-charts";
import type { ChartPayload, ChartBar } from "@/lib/analysis/chart";
import { useLive } from "@/components/LiveContext";

export interface PriceGuide {
  price: number;
  color: string;
  title: string;
  dashed?: boolean;
}

type Kind = "ticks" | "remote";

const TIMEFRAMES: { id: string; label: string; kind: Kind; bucket?: number }[] = [
  { id: "1s", label: "1秒", kind: "ticks", bucket: 1 },
  { id: "5s", label: "5秒", kind: "ticks", bucket: 5 },
  { id: "15s", label: "15秒", kind: "ticks", bucket: 15 },
  { id: "1m", label: "1分", kind: "remote" },
  { id: "5m", label: "5分", kind: "remote" },
  { id: "15m", label: "15分", kind: "remote" },
  { id: "60m", label: "1時", kind: "remote" },
  { id: "1d", label: "日", kind: "remote" },
  { id: "1w", label: "週", kind: "remote" },
  { id: "1mo", label: "月", kind: "remote" },
];

/** Build second-resolution candles from the live tick buffer. */
function buildFromTicks(
  ticks: { t: number; p: number }[],
  bucket: number,
  gmtoffset: number,
  maxBars = 240,
): ChartPayload | null {
  if (!ticks.length) return null;
  const map = new Map<number, ChartBar & { v: number }>();
  for (const tk of ticks) {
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
    color: close >= open ? "rgba(31,214,127,0.35)" : "rgba(255,77,94,0.32)",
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

  const ema = (period: number) => {
    const k = 2 / (period + 1);
    let prev = candles[0].close;
    return candles.map((c, i) => {
      prev = i === 0 ? c.close : c.close * k + prev * (1 - k);
      return { time: c.time, value: prev };
    });
  };

  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));

  return {
    gmtoffset,
    resolution: `${bucket}s`,
    candles,
    volume,
    vwap,
    ema9: ema(9),
    ema20: ema(20),
    sessionStart: candles[0].time,
    last: candles[candles.length - 1].close,
    high,
    low,
    spanPct: low > 0 ? ((high - low) / low) * 100 : 0,
    hasOverlays: true,
  };
}

export default function PriceChart({
  symbol,
  exchange,
  initial,
  guides = [],
  prevClose = null,
  height = 400,
}: {
  symbol: string;
  exchange: string;
  initial: ChartPayload | null;
  guides?: PriceGuide[];
  /** previous session close — the 0% reference on the percent axis */
  prevClose?: number | null;
  height?: number;
}) {
  const live = useLive();
  const [tf, setTf] = useState(() => initial?.resolution === "5" ? "5m" : "5m");
  const [payload, setPayload] = useState<ChartPayload | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unit, setUnit] = useState<"price" | "percent">("price");
  const prevCloseRef = useRef<number | null>(prevClose);
  prevCloseRef.current = prevClose;

  const box = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<{
    candle: ISeriesApi<"Candlestick">;
    vol: ISeriesApi<"Histogram">;
    vwap: ISeriesApi<"Line">;
    ema9: ISeriesApi<"Line">;
    ema20: ISeriesApi<"Line">;
  } | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);
  const ticksRef = useRef<{ t: number; p: number }[]>([]);
  const lastTf = useRef(tf);
  const payloadRef = useRef<ChartPayload | null>(payload);
  payloadRef.current = payload;
  const [hover, setHover] = useState<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  } | null>(null);

  /* ── create the chart once ─────────────────────────────────── */
  useEffect(() => {
    const el = box.current;
    if (!el) return;

    const chart = createChart(el, {
      height,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#7b8899",
        fontSize: 11,
        fontFamily: "ui-monospace, SF Mono, Menlo, monospace",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.035)" },
        horzLines: { color: "rgba(255,255,255,0.035)" },
      },
      rightPriceScale: { borderColor: "#1c2431", scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: {
        borderColor: "#1c2431",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 3,
        barSpacing: 4.2,
      },
      crosshair: {
        mode: 0,
        vertLine: { color: "#3a4a60", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#1c2431" },
        horzLine: { color: "#3a4a60", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#1c2431" },
      },
      localization: {
        priceFormatter: (p: number) => (p >= 100 ? p.toFixed(2) : p.toFixed(3)),
      },
    });

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: "#1fd67f",
      downColor: "#ff4d5e",
      borderVisible: false,
      wickUpColor: "#1fd67f",
      wickDownColor: "#ff4d5e",
      priceLineVisible: true,
      priceLineColor: "#4cc2ff",
      priceLineStyle: LineStyle.Dotted,
    });
    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false });

    const mkLine = (color: string, width: 1 | 2) =>
      chart.addSeries(LineSeries, {
        color,
        lineWidth: width,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });

    seriesRef.current = {
      candle,
      vol,
      vwap: mkLine("#f5a524", 2),
      ema9: mkLine("#4cc2ff", 1),
      ema20: mkLine("#b06cff", 1),
    };
    chartRef.current = chart;

    // Crosshair read-out: price *and* the % at that moment, which the axis
    // formatter alone cannot show because it only renders one string.
    chart.subscribeCrosshairMove((param) => {
      const p = payloadRef.current;
      if (!p || !param.time) {
        setHover(null);
        return;
      }
      const bar = p.candles.find((c) => c.time === (param.time as number));
      if (!bar) {
        setHover(null);
        return;
      }
      const vol = p.volume.find((v) => v.time === bar.time)?.value ?? 0;
      setHover({ time: bar.time, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: vol });
    });

    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth }));
    ro.observe(el);
    chart.applyOptions({ width: el.clientWidth });

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      linesRef.current = [];
    };
  }, [height]);

  /* ── paint data ────────────────────────────────────────────── */
  useEffect(() => {
    const s = seriesRef.current;
    const chart = chartRef.current;
    if (!s || !chart || !payload) return;

    const intraday = /^[0-9]+$/.test(payload.resolution);
    const seconds = /s$/.test(payload.resolution);
    chart.applyOptions({
      timeScale: { secondsVisible: seconds, timeVisible: true, barSpacing: seconds ? 6 : 4.2 },
    });
    // Volume only makes sense on intraday bars; on monthly data it squashes the
    // price scale into a negative range.
    s.vol.applyOptions({ visible: intraday });
    chart.priceScale("right").applyOptions({
      scaleMargins: intraday ? { top: 0.08, bottom: 0.24 } : { top: 0.06, bottom: 0.06 },
    });
    s.candle.setData(
      payload.candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );
    s.vol.setData(
      payload.volume.map((v) => ({ time: v.time as UTCTimestamp, value: v.value, color: v.color })),
    );
    s.vwap.setData(payload.vwap.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    s.ema9.setData(payload.ema9.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    s.ema20.setData(payload.ema20.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));

    for (const l of linesRef.current) {
      try {
        s.candle.removePriceLine(l);
      } catch {
        /* noop */
      }
    }
    linesRef.current = guides
      .filter((g) => Number.isFinite(g.price) && g.price > 0)
      .map((g) =>
        s.candle.createPriceLine({
          price: g.price,
          color: g.color,
          lineWidth: 1,
          lineStyle: g.dashed === false ? LineStyle.Solid : LineStyle.Dashed,
          axisLabelVisible: true,
          title: g.title,
        }),
      );

    if (prevCloseRef.current) {
      linesRef.current.push(
        s.candle.createPriceLine({
          price: prevCloseRef.current,
          color: "#5a6675",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "前收",
        }),
      );
    }

    if (lastTf.current !== payload.resolution) {
      chart.timeScale().fitContent();
      lastTf.current = payload.resolution;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, guides]);

  /* ── accumulate ticks (always, so switching to 1s is instant) ── */
  useEffect(() => {
    const t = live?.tick;
    if (!t || t.price == null) return;
    const buf = ticksRef.current;
    const last = buf[buf.length - 1];
    if (last && last.t === t.time && last.p === t.price) return;
    buf.push({ t: t.time, p: t.price });
    if (buf.length > 4000) buf.splice(0, buf.length - 4000);
  }, [live?.tick?.seq, live?.tick?.price, live?.tick?.time]);

  /* ── switch timeframe ──────────────────────────────────────── */
  useEffect(() => {
    const config = TIMEFRAMES.find((x) => x.id === tf);
    if (!config) return;

    if (config.kind === "ticks") {
      const built = buildFromTicks(ticksRef.current, config.bucket ?? 1, initial?.gmtoffset ?? -18_000);
      setPayload(built ?? null);
      setError(built ? null : "秒線由你切換開始累積，等幾秒就有第一根");
      return;
    }

    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(
          `/api/bars/${encodeURIComponent(symbol)}?resolution=${config.id}&exchange=${encodeURIComponent(exchange)}`,
          { cache: "no-store" },
        );
        const json = (await res.json()) as ChartPayload & { error?: string };
        if (!alive) return;
        if (json.error || !json.candles) setError(json.error ?? "取不到 K 線");
        else setPayload(json);
      } catch {
        if (alive) setError("取不到 K 線");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tf, symbol, exchange]);

  /* ── seconds mode: rebuild whenever a tick lands ───────────── */
  useEffect(() => {
    const config = TIMEFRAMES.find((x) => x.id === tf);
    if (config?.kind !== "ticks") return;
    const built = buildFromTicks(ticksRef.current, config.bucket ?? 1, initial?.gmtoffset ?? -18_000);
    if (built) setPayload(built);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.tick?.seq, tf]);

  /* ── intraday: nudge the forming candle ────────────────────── */
  useEffect(() => {
    const s = seriesRef.current;
    const price = live?.tick?.price;
    if (!s || !payload || price == null) return;
    const config = TIMEFRAMES.find((x) => x.id === tf);
    if (config?.kind === "ticks") return; // handled by the rebuild above
    if (/D|W|M/.test(payload.resolution)) return; // daily+ not tick-updated
    const last = payload.candles[payload.candles.length - 1];
    if (!last) return;
    const high = Math.max(last.high, price);
    const low = Math.min(last.low, price);
    try {
      s.candle.update({ time: last.time as UTCTimestamp, open: last.open, high, low, close: price });
    } catch {
      /* chart disposed */
    }
    last.high = high;
    last.low = low;
    last.close = price;
  }, [live?.tick?.seq, live?.tick?.price, payload, tf]);

  /**
   * Percent axis: on intraday charts the reference is the previous close (the
   * number traders quote as "今日升 X%"); on daily and above it is the first bar
   * on screen, because a 2024 candle measured against today's close is noise.
   */
  const base = useMemo(() => {
    if (!payload) return null;
    const intraday = /^[0-9]+s?$/.test(payload.resolution);
    if (intraday && prevCloseRef.current) return prevCloseRef.current;
    return payload.candles[0]?.close ?? null;
  }, [payload, prevClose]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const b = base;
    chart.applyOptions({
      localization: {
        priceFormatter: (p: number) => {
          if (unit === "percent" && b) {
            const pct = ((p - b) / b) * 100;
            return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
          }
          return p >= 100 ? p.toFixed(2) : p.toFixed(3);
        },
      },
    });
  }, [unit, base]);

  const config = useMemo(() => TIMEFRAMES.find((x) => x.id === tf), [tf]);

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--color-line)] px-3 py-2">
        {TIMEFRAMES.map((t) => (
          <button
            key={t.id}
            onClick={() => setTf(t.id)}
            className={`rounded px-1.5 py-0.5 text-[11px] transition-colors ${
              tf === t.id
                ? "bg-[#1fd67f]/15 text-[#1fd67f]"
                : "text-[var(--color-dim2)] hover:text-[var(--color-dim)]"
            }`}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-1 flex items-center overflow-hidden rounded border border-[var(--color-line)]">
          <button
            onClick={() => setUnit("price")}
            className={`px-1.5 py-0.5 text-[10.5px] ${unit === "price" ? "bg-[var(--color-panel2)] text-white" : "text-[var(--color-dim2)]"}`}
          >
            價格
          </button>
          <button
            onClick={() => setUnit("percent")}
            className={`px-1.5 py-0.5 text-[10.5px] ${unit === "percent" ? "bg-[#1fd67f]/15 text-[#1fd67f]" : "text-[var(--color-dim2)]"}`}
            title={
              /D|W|M/.test(payload?.resolution ?? "")
                ? "百分軸：日線以上以畫面第一根 K 線為基準（十字讀數則顯示該根自身升跌）"
                : "百分軸：相對前收"
            }
          >
            %
          </button>
        </span>

        <span className="ml-auto flex items-center gap-2 text-[10px] text-[var(--color-dim2)]">
          {loading && <span className="animate-pulse text-[#4cc2ff]">載入中…</span>}
          {config?.kind === "ticks" && (
            <span className="text-[#f5a524]">秒線由即時 tick 累積</span>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-[10.5px]">
        {(() => {
          const p = payload;
          const last = p?.candles[p.candles.length - 1];
          const bar = hover ?? last;
          if (!bar) return <span className="text-[var(--color-dim2)]">—</span>;
          const isDailyBar = /D|W|M/.test(p?.resolution ?? "");
          // Intraday: % vs previous close (the number people quote all day).
          // Daily and above: the candle's OWN change vs the previous candle,
          // otherwise a 2024 candle would show "vs the first bar on screen".
          const idxInSeries = p ? p.candles.findIndex((c) => c.time === bar.time) : -1;
          const prevBar = p && idxInSeries > 0 ? p.candles[idxInSeries - 1].close : null;
          const ref0 = isDailyBar
            ? (prevBar ?? bar.open)
            : base && base > 0
              ? base
              : bar.open;
          const pct = ref0 > 0 ? ((bar.close - ref0) / ref0) * 100 : 0;
          const up = pct >= 0;
          const t = new Date(bar.time * 1000);
          const hhmm = t.toLocaleTimeString("en-GB", {
            timeZone: "America/New_York",
            hour: "2-digit",
            minute: "2-digit",
          });
          const isDaily = isDailyBar;
          const stamp = isDaily
            ? t.toLocaleDateString("en-CA", { timeZone: "America/New_York" })
            : hhmm;
          return (
            <>
              <span className="num text-[var(--color-dim2)]">{stamp}</span>
              <span className="num text-[var(--color-dim2)]">
                開 <span className="text-[var(--color-text)]">{bar.open.toFixed(2)}</span>
              </span>
              <span className="num text-[var(--color-dim2)]">
                高 <span className="text-[var(--color-text)]">{bar.high.toFixed(2)}</span>
              </span>
              <span className="num text-[var(--color-dim2)]">
                低 <span className="text-[var(--color-text)]">{bar.low.toFixed(2)}</span>
              </span>
              <span className="num text-[var(--color-dim2)]">
                收{" "}
                <span className="font-semibold text-[var(--color-text)]">{bar.close.toFixed(2)}</span>
              </span>
              <span
                className={`num font-semibold ${up ? "text-[var(--color-up)]" : "text-[var(--color-down)]"}`}
                title={isDailyBar ? "與前一根 K 線收盤比較" : "與前收比較"}
              >
                {isDailyBar && (
                  <span className="mr-0.5 text-[9px] font-normal text-[var(--color-dim2)]">
                    {p?.resolution === "1W" ? "本週" : p?.resolution === "1M" ? "本月" : "當日"}
                  </span>
                )}
                {up ? "+" : ""}
                {pct.toFixed(2)}%
              </span>
              {hover && <span className="text-[10px] text-[#4cc2ff]">游標</span>}
              <span className="ml-auto flex items-center gap-2.5">
                {p && p.vwap.length > 2 && (
                  <span className="flex items-center gap-1 text-[var(--color-dim2)]">
                    <i className="inline-block h-[2px] w-3 bg-[#f5a524]" /> VWAP
                  </span>
                )}
                <span className="flex items-center gap-1 text-[var(--color-dim2)]">
                  <i className="inline-block h-[2px] w-3 bg-[#4cc2ff]" /> EMA9
                </span>
                <span className="flex items-center gap-1 text-[var(--color-dim2)]">
                  <i className="inline-block h-[2px] w-3 bg-[#b06cff]" /> EMA20
                </span>
              </span>
            </>
          );
        })()}
      </div>

      <div ref={box} className="w-full" />

      {error && !payload && (
        <div className="flex h-[200px] flex-col items-center justify-center gap-1 px-6 text-center">
          <p className="text-[12.5px] text-[var(--color-dim)]">{error}</p>
        </div>
      )}


    </div>
  );
}
