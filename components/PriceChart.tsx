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
import type { ChartPayload } from "@/lib/analysis/chart";
import { buildFromTicks, tickWindowSec } from "@/lib/analysis/ticks";
import { useLive } from "@/components/LiveContext";
import { useTheme, cssColor } from "@/components/ThemeProvider";

export interface PriceGuide {
  price: number;
  kind: "entry" | "stop" | "target";
  title: string;
  dashed?: boolean;
}

const guideColor = (kind: PriceGuide["kind"]) =>
  kind === "entry"
    ? cssColor("--color-info", "#4cc2ff")
    : kind === "stop"
      ? cssColor("--color-down", "#ff4d5e")
      : cssColor("--color-up", "#1fd67f");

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

/**
 * Tick→bar→repaint probe. Off by default; enable per browser with `?debug=1`
 * on the stock page (sticky for the tab session) or with
 * NEXT_PUBLIC_CHART_DEBUG=1. Logs are prefixed `[chart]` so they filter cleanly.
 */
const DEBUG_KEY = "dip:chart-debug";
function debugOn(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as Window & { __DIP_CHART_DEBUG?: boolean };
  if (w.__DIP_CHART_DEBUG !== undefined) return w.__DIP_CHART_DEBUG;
  let on = process.env.NEXT_PUBLIC_CHART_DEBUG === "1";
  try {
    if (new URLSearchParams(window.location.search).has("debug")) on = true;
    else if (window.sessionStorage.getItem(DEBUG_KEY) === "1") on = true;
    if (on) window.sessionStorage.setItem(DEBUG_KEY, "1");
  } catch {
    /* private mode */
  }
  w.__DIP_CHART_DEBUG = on;
  return on;
}
function dbg(event: string, data?: Record<string, unknown>) {
  if (!debugOn()) return;
  console.log(`[chart] ${event}`, data ?? "");
}

/** epoch seconds -> "HH:MM:SS ET" for log lines */
const etClock = (t: number) =>
  new Date(t * 1000).toLocaleTimeString("en-GB", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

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
  const { theme } = useTheme();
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
    ma5: ISeriesApi<"Line">;
    ma10: ISeriesApi<"Line">;
    ma20: ISeriesApi<"Line">;
  } | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);
  const ticksRef = useRef<{ t: number; p: number }[]>([]);
  const lastRebuild = useRef(0);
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
        textColor: cssColor("--color-dim", "#7b8899"),
        fontSize: 11,
        fontFamily: "ui-monospace, SF Mono, Menlo, monospace",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: cssColor("--grid-line", "rgba(255,255,255,0.035)") },
        horzLines: { color: cssColor("--grid-line", "rgba(255,255,255,0.035)") },
      },
      rightPriceScale: {
        borderColor: cssColor("--color-line", "#1c2431"),
        scaleMargins: { top: 0.08, bottom: 0.24 },
      },
      timeScale: {
        borderColor: cssColor("--color-line", "#1c2431"),
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 3,
        barSpacing: 4.2,
      },
      crosshair: {
        mode: 0,
        vertLine: {
          color: cssColor("--crosshair", "#3a4a60"),
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: cssColor("--line2", "#1c2431"),
        },
        horzLine: {
          color: cssColor("--crosshair", "#3a4a60"),
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: cssColor("--line2", "#1c2431"),
        },
      },
      localization: {
        priceFormatter: (p: number) => (p >= 100 ? p.toFixed(2) : p.toFixed(3)),
      },
    });

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: cssColor("--color-up", "#1fd67f"),
      downColor: cssColor("--color-down", "#ff4d5e"),
      borderVisible: false,
      wickUpColor: cssColor("--color-up", "#1fd67f"),
      wickDownColor: cssColor("--color-down", "#ff4d5e"),
      priceLineVisible: true,
      priceLineColor: cssColor("--color-info", "#4cc2ff"),
      priceLineStyle: LineStyle.Dotted,
    });
    // Futu-style split: price on top, volume in its own pane underneath.
    // Volume is drawn as an overlay inside the price pane. A real second pane
    // (paneIndex 1) works visually but this library version throws
    // "Value is null" from its model on every render, so the overlay wins.
    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      lastValueVisible: false,
      priceLineVisible: false,
      priceScaleId: "vol",
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 }, visible: false });

    const mkLine = (color: string, width: 1 | 2) =>
      chart.addSeries(LineSeries, {
        color,
        lineWidth: width,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });

    lastTf.current = "";
    seriesRef.current = {
      candle,
      vol,
      vwap: mkLine(cssColor("--color-warn", "#f5a524"), 2),
      ma5: mkLine(cssColor("--color-text", "#e6edf5"), 1),
      ma10: mkLine(cssColor("--color-info", "#4cc2ff"), 1),
      ma20: mkLine(cssColor("--ma20", "#b06cff"), 1),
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, theme]);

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
    const volUp = cssColor("--vol-up", "rgba(31,214,127,0.35)");
    const volDown = cssColor("--vol-down", "rgba(255,77,94,0.32)");
    s.vol.setData(
      payload.volume.map((v) => ({
        time: v.time as UTCTimestamp,
        value: v.value,
        color: v.up ? volUp : volDown,
      })),
    );
    s.vwap.setData(payload.vwap.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    s.ma5.setData(payload.ma5.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    s.ma10.setData(payload.ma10.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    s.ma20.setData(payload.ma20.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));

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
          color: guideColor(g.kind),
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
      lastTf.current = payload.resolution;
      if (seconds) {
        // Never fitContent() on seconds bars: fitting the window makes each
        // 1-second candle sub-pixel and the chart reads as frozen. Keep the
        // 6px spacing and park the newest bar at the right edge instead.
        try {
          chart.timeScale().scrollToPosition(0, false);
        } catch {
          /* chart disposed */
        }
      } else {
        chart.timeScale().fitContent();
      }
      dbg("view", { res: payload.resolution, bars: payload.candles.length, seconds });
    }
    if (debugOn()) {
      dbg("paint", {
        res: payload.resolution,
        bars: payload.candles.length,
        first: etClock(payload.candles[0].time - payload.gmtoffset),
        last: etClock(payload.candles[payload.candles.length - 1].time - payload.gmtoffset),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, guides, theme]);

  /* ── accumulate ticks (always, so switching to 1s is instant) ── */
  useEffect(() => {
    const t = live?.tick;
    if (!t || t.price == null) return;
    const buf = ticksRef.current;
    const last = buf[buf.length - 1];
    if (last && last.t === t.time && last.p === t.price) {
      dbg("tick:skip-dup", { seq: t.seq, price: t.price, t: t.time });
      return;
    }
    buf.push({ t: t.time, p: t.price });
    if (buf.length > 4000) buf.splice(0, buf.length - 4000);

    // Seconds timeframes are built purely from these ticks, so they have to be
    // re-derived on every tick — rebuilding only on switch left the chart frozen.
    const cfg = TIMEFRAMES.find((x) => x.id === tf);
    if (cfg?.kind === "ticks") {
      const now = Date.now();
      if (now - (lastRebuild.current ?? 0) >= 250) {
        lastRebuild.current = now;
        const bucket = cfg.bucket ?? 1;
        const built = buildFromTicks(buf, bucket, initial?.gmtoffset ?? -18_000);
        if (built) {
          if (debugOn()) {
            dbg("rebuild", {
              seq: t.seq,
              tick: `${etClock(t.time)} ${t.price}`,
              buffer: buf.length,
              windowSec: tickWindowSec(bucket, 240),
              bars: built.candles.length,
              lastBar: etClock(built.candles[built.candles.length - 1].time - built.gmtoffset),
            });
          }
          setPayload(built);
          setError(null);
        }
      }
    }
  }, [live?.tick?.seq, live?.tick?.price, live?.tick?.time, tf, initial?.gmtoffset]);

  /* ── switch timeframe ──────────────────────────────────────── */
  useEffect(() => {
    const config = TIMEFRAMES.find((x) => x.id === tf);
    if (!config) return;

    if (config.kind === "ticks") {
      const built = buildFromTicks(ticksRef.current, config.bucket ?? 1, initial?.gmtoffset ?? -18_000);
      setPayload(built ?? null);
      setError(built ? null : "秒線由你切換開始累積，等幾秒就有第一根");
      dbg("switch", {
        tf,
        buffer: ticksRef.current.length,
        bars: built?.candles.length ?? 0,
      });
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
                ? "bg-[var(--accent-weak)] text-[var(--color-up)]"
                : "text-[var(--color-dim2)] hover:text-[var(--color-dim)]"
            }`}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-1 flex items-center overflow-hidden rounded border border-[var(--color-line)]">
          <button
            onClick={() => setUnit("price")}
            className={`px-1.5 py-0.5 text-[10.5px] ${unit === "price" ? "bg-[var(--color-panel2)] text-[var(--color-text)]" : "text-[var(--color-dim2)]"}`}
          >
            價格
          </button>
          <button
            onClick={() => setUnit("percent")}
            className={`px-1.5 py-0.5 text-[10.5px] ${unit === "percent" ? "bg-[var(--accent-weak)] text-[var(--color-up)]" : "text-[var(--color-dim2)]"}`}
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

      <div className="relative">
        <div ref={box} className="w-full" />

        {/* Futu-style read-out: OHLC + change on one line, MAs on the next */}
        <div className="pointer-events-none absolute left-2 top-1 z-10 space-y-0.5 rounded border border-[var(--line-soft)] bg-[var(--panel-trans)] px-1.5 py-1 text-[10px] leading-[15px] backdrop-blur-sm">
          {(() => {
            const p = payload;
            const last = p?.candles[p.candles.length - 1];
            const bar = hover ?? last;
            if (!p || !bar) return <span className="text-[var(--color-dim2)]">—</span>;

            const isDailyBar = /D|W|M/.test(p.resolution);
            const idx = p.candles.findIndex((c) => c.time === bar.time);
            const prevBar = idx > 0 ? p.candles[idx - 1].close : null;
            const ref0 = isDailyBar ? (prevBar ?? bar.open) : base && base > 0 ? base : bar.open;
            const pct = ref0 > 0 ? ((bar.close - ref0) / ref0) * 100 : 0;
            const up = pct >= 0;
            // `bar.time` already carries gmtoffset (axis shows ET wall clock);
            // undo it before formatting, otherwise the stamp is shifted twice
            // (08:30 ET pre-market printed as 03:30).
            const trueMs = (bar.time - (p.gmtoffset ?? 0)) * 1000;
            const t = new Date(trueMs);
            const withSeconds = /s$/.test(p.resolution);
            const stamp = isDailyBar
              ? t.toLocaleDateString("en-CA", { timeZone: "America/New_York" })
              : t.toLocaleTimeString("en-GB", {
                  timeZone: "America/New_York",
                  hour: "2-digit",
                  minute: "2-digit",
                  ...(withSeconds ? { second: "2-digit" } : {}),
                });
            const period =
              p.resolution === "1W" ? "本週" : p.resolution === "1M" ? "本月" : isDailyBar ? "當日" : "";
            const at = (arr: { time: number; value: number }[]) => {
              for (let i = arr.length - 1; i >= 0; i--) if (arr[i].time === bar.time) return arr[i].value;
              return arr.length ? arr[arr.length - 1].value : null;
            };
            const ma5 = at(p.ma5);
            const ma10 = at(p.ma10);
            const ma20 = at(p.ma20);
            const vw = at(p.vwap);

            return (
              <>
                <div className="flex flex-wrap items-center gap-x-2 text-[var(--color-dim2)]">
                  <span className="num">{stamp}</span>
                  <span className="num">
                    開 <span className="text-[var(--color-text)]">{bar.open.toFixed(2)}</span>
                  </span>
                  <span className="num">
                    高 <span className="text-[var(--color-text)]">{bar.high.toFixed(2)}</span>
                  </span>
                  <span className="num">
                    低 <span className="text-[var(--color-text)]">{bar.low.toFixed(2)}</span>
                  </span>
                  <span className="num">
                    收 <span className="font-semibold text-[var(--color-text)]">{bar.close.toFixed(2)}</span>
                  </span>
                  <span className={`num font-semibold ${up ? "text-[var(--color-up)]" : "text-[var(--color-down)]"}`}>
                    {period && <span className="mr-0.5 text-[9px] font-normal text-[var(--color-dim2)]">{period}</span>}
                    {up ? "+" : ""}
                    {pct.toFixed(2)}%
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2">
                  <span className="num text-[var(--color-dim2)]">
                    MA5{" "}
                    <span className="text-[#e6edf5]">{ma5 ? ma5.toFixed(2) : "—"}</span>
                  </span>
                  <span className="num text-[var(--color-dim2)]">
                    MA10{" "}
                    <span className="text-[#4cc2ff]">{ma10 ? ma10.toFixed(2) : "—"}</span>
                  </span>
                  <span className="num text-[var(--color-dim2)]">
                    MA20{" "}
                    <span className="text-[#b06cff]">{ma20 ? ma20.toFixed(2) : "—"}</span>
                  </span>
                  {vw !== null && (
                    <span className="num text-[var(--color-dim2)]">
                      VWAP <span className="text-[#f5a524]">{vw.toFixed(2)}</span>
                    </span>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {error && !payload && (
        <div className="flex h-[200px] flex-col items-center justify-center gap-1 px-6 text-center">
          <p className="text-[12.5px] text-[var(--color-dim)]">{error}</p>
        </div>
      )}


    </div>
  );
}
