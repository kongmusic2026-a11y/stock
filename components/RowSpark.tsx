"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  detectPumpFade,
  getSpark,
  getSparkVersion,
  hasSpark,
  loadSpark,
  subscribeSpark,
} from "@/lib/spark-store";

export default function RowSpark({
  symbol,
  exchange,
  width = 64,
  height = 22,
  livePrice,
  fadeWindow = 3,
  minPump = 80,
}: {
  symbol: string;
  exchange: string;
  width?: number;
  height?: number;
  livePrice?: number | null;
  fadeWindow?: number;
  minPump?: number;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  // re-renders whenever any spark lands in the shared store
  useSyncExternalStore(subscribeSpark, getSparkVersion, getSparkVersion);

  const data = getSpark(symbol);
  const loaded = hasSpark(symbol);

  useEffect(() => {
    const el = ref.current;
    if (!el || loaded) return;
    // Only spend a request once the row is actually on screen.
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void loadSpark(symbol, exchange);
      },
      { rootMargin: "150px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [symbol, exchange, loaded]);

  const closes = data?.closes ?? [];
  const ready = closes.length > 2;
  const fade = detectPumpFade(data?.daily, livePrice, fadeWindow, minPump);
  const showFade = Boolean(fade?.matched);

  let path = "";
  let area = "";
  if (ready) {
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = max - min || 1;
    const pad = 1.5;
    const pts = closes.map((c, i) => {
      const x = (i / (closes.length - 1)) * (width - 2) + 1;
      const y = height - pad - ((c - min) / span) * (height - pad * 2);
      return [x, y] as const;
    });
    path = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
    area = `${path}L${width - 1},${height}L1,${height}Z`;
  }

  const up = ready ? closes[closes.length - 1] >= (data?.open ?? closes[0]) : true;
  const strokeClass = up ? "stroke-[var(--color-up)]" : "stroke-[var(--color-down)]";
  const fillClass = up ? "fill-[var(--color-up)]" : "fill-[var(--color-down)]";

  return (
    <span ref={ref} className="inline-flex flex-col items-center" style={{ width }}>
      {ready ? (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <path d={area} className={fillClass} opacity="0.12" />
          <path d={path} fill="none" className={strokeClass} strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      ) : (
        <span
          className="block h-[2px] w-full animate-pulse rounded bg-[var(--color-line)]"
          style={{ marginTop: height / 2 }}
        />
      )}

      {showFade && fade && (
        <span
          className="num mt-0.5 whitespace-nowrap rounded bg-[var(--down-weak)] px-1 text-[9px] leading-[13px] text-[var(--down-soft)]"
          title={`${fade.daysAgo} 個交易日前低位起計曾升 ${fade.pumpPct.toFixed(0)}%，現已回吐 ${fade.retracePct.toFixed(0)}% —— 暴升回吐，唔好接`}
        >
          {fade.daysAgo}日↑{fade.pumpPct.toFixed(0)}%↓{fade.retracePct.toFixed(0)}%
        </span>
      )}
    </span>
  );
}
