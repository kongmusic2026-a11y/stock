"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type UTCTimestamp,
} from "lightweight-charts";
import type { ChartPayload } from "@/lib/analysis/chart";
import { useLive } from "@/components/LiveContext";

export interface PriceGuide {
  price: number;
  color: string;
  title: string;
  dashed?: boolean;
}

export default function CandleChart({
  payload,
  guides = [],
  height = 420,
}: {
  payload: ChartPayload;
  guides?: PriceGuide[];
  height?: number;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const live = useLive();
  const candleRef = useRef<ReturnType<ReturnType<typeof createChart>["addSeries"]> | null>(null);
  const lastBarRef = useRef<ChartPayload["candles"][number] | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || !payload.candles.length) return;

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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    candleRef.current = candle as any;
    lastBarRef.current = payload.candles[payload.candles.length - 1] ?? null;
    candle.setData(
      payload.candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false });
    vol.setData(payload.volume.map((v) => ({ time: v.time as UTCTimestamp, value: v.value, color: v.color })));

    const addLine = (data: { time: number; value: number }[], color: string, width = 1) => {
      if (data.length < 2) return;
      const line = chart.addSeries(LineSeries, {
        color,
        lineWidth: width as 1 | 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      line.setData(data.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    };

    addLine(payload.vwap, "#f5a524", 2);
    addLine(payload.ema9, "#4cc2ff", 1);
    addLine(payload.ema20, "#b06cff", 1);

    for (const g of guides) {
      if (!Number.isFinite(g.price) || g.price <= 0) continue;
      candle.createPriceLine({
        price: g.price,
        color: g.color,
        lineWidth: 1,
        lineStyle: g.dashed === false ? LineStyle.Solid : LineStyle.Dashed,
        axisLabelVisible: true,
        title: g.title,
      });
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      chart.applyOptions({ width: el.clientWidth });
    });
    ro.observe(el);
    chart.applyOptions({ width: el.clientWidth });

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [payload, guides, height]);

  // Stream the live price into the forming candle so the chart does not sit
  // frozen for five minutes between bars.
  useEffect(() => {
    const series = candleRef.current;
    const last = lastBarRef.current;
    const price = live?.tick?.price;
    if (!series || !last || price == null || !Number.isFinite(price)) return;
    const close = price;
    const high = Math.max(last.high, close);
    const low = Math.min(last.low, close);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (series as any).update({
        time: last.time as UTCTimestamp,
        open: last.open,
        high,
        low,
        close,
      });
    } catch {
      /* chart disposed */
    }
    last.high = high;
    last.low = low;
    last.close = close;
  }, [live?.tick?.seq, live?.tick?.price]);

  return (
    <div className="relative">
      <div ref={box} className="w-full" />
      <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap items-center gap-2.5 text-[10px]">
        <span className="flex items-center gap-1 text-[var(--color-dim2)]">
          <i className="inline-block h-[2px] w-3 bg-[#f5a524]" /> VWAP
        </span>
        <span className="flex items-center gap-1 text-[var(--color-dim2)]">
          <i className="inline-block h-[2px] w-3 bg-[#4cc2ff]" /> EMA9
        </span>
        <span className="flex items-center gap-1 text-[var(--color-dim2)]">
          <i className="inline-block h-[2px] w-3 bg-[#b06cff]" /> EMA20
        </span>
      </div>
    </div>
  );
}
