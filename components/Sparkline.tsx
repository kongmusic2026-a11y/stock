"use client";

import { useEffect, useRef, useState } from "react";

interface SparkData {
  closes: number[];
  open: number | null;
  high: number | null;
  low: number | null;
}

const cache = new Map<string, { data: SparkData | null; at: number }>();
const TTL = 90_000;

/* global queue: at most two sparks in flight so TradingView is not hammered */
let active = 0;
const waiting: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiting.push(r));
  else active++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export default function Sparkline({
  symbol,
  exchange,
  width = 64,
  height = 22,
}: {
  symbol: string;
  exchange: string;
  width?: number;
  height?: number;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [data, setData] = useState<SparkData | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const hit = cache.get(symbol);
    if (hit && Date.now() - hit.at < TTL) {
      setData(hit.data);
      setState("done");
      return;
    }

    // Only spend a request once the row is actually on screen.
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        setState("loading");
        withSlot(async () => {
          try {
            const res = await fetch(
              `/api/spark/${encodeURIComponent(symbol)}?exchange=${encodeURIComponent(exchange)}`,
              { cache: "no-store" },
            );
            const json = (await res.json()) as SparkData & { error?: string };
            const value = json.error ? null : json;
            cache.set(symbol, { data: value, at: Date.now() });
            setData(value);
          } catch {
            cache.set(symbol, { data: null, at: Date.now() });
          } finally {
            setState("done");
          }
        });
      },
      { rootMargin: "120px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [symbol, exchange]);

  const closes = data?.closes ?? [];
  const ready = closes.length > 2 && state === "done";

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
  const color = up ? "#1fd67f" : "#ff4d5e";

  return (
    <span ref={ref} className="inline-block align-middle" style={{ width, height }}>
      {ready ? (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <path d={area} fill={color} opacity="0.12" />
          <path d={path} fill="none" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      ) : (
        <span
          className={`block h-[2px] w-full rounded ${state === "loading" ? "animate-pulse bg-[#1c2431]" : "bg-[#161d28]"}`}
          style={{ marginTop: height / 2 }}
        />
      )}
    </span>
  );
}
