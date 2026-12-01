"use client";

import { useEffect, useRef, useState } from "react";

export interface SparkData {
  closes: number[];
  open: number | null;
  high: number | null;
  low: number | null;
  daily: { t: number; c: number }[];
}

const cache = new Map<string, { data: SparkData | null; at: number }>();
const TTL = 90_000;

/* at most two spark requests in flight so TradingView is not hammered */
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

async function fetchSpark(symbol: string, exchange: string): Promise<SparkData | null> {
  try {
    const res = await fetch(
      `/api/spark/${encodeURIComponent(symbol)}?exchange=${encodeURIComponent(exchange)}`,
      { cache: "no-store" },
    );
    const json = (await res.json()) as SparkData & { error?: string };
    return json.error ? null : json;
  } catch {
    return null;
  }
}

export interface PumpFade {
  /** peak gain over the lookback window, % */
  pumpPct: number;
  /** how much of that gain has been given back, % */
  retracePct: number;
  /** sessions since the peak */
  daysAgo: number;
  /** true when it pumped 100%+ and gave back at least 80% */
  matched: boolean;
}

/** "Pumped hard, now back where it started" detector on daily closes. */
export function detectPumpFade(
  daily: { t: number; c: number }[],
  livePrice?: number | null,
  windowSize = 3,
  minPump = 80,
): PumpFade | null {
  if (!daily || daily.length < windowSize + 2) return null;
  // The lookback is deliberately short by default: "it ran 100% three days ago
  // and is back where it started" is the trap this is hunting.
  const recent = daily.slice(-(windowSize + 1));
  const lo = Math.min(...recent.map((d) => d.c));
  let peakIdx = 0;
  for (let i = 1; i < recent.length; i++) if (recent[i].c > recent[peakIdx].c) peakIdx = i;
  const peak = recent[peakIdx].c;
  const today = livePrice && livePrice > 0 ? livePrice : recent[recent.length - 1].c;
  if (lo <= 0 || peak <= lo) return null;

  const pumpPct = ((peak - lo) / lo) * 100;
  const retracePct = ((peak - today) / (peak - lo)) * 100;
  const daysAgo = recent.length - 1 - peakIdx;

  return {
    pumpPct,
    retracePct,
    daysAgo,
    matched: pumpPct >= minPump && retracePct >= 70 && daysAgo >= 1 && daysAgo <= windowSize,
  };
}

export function RowSpark({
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
  const [data, setData] = useState<SparkData | null>(() => cache.get(symbol)?.data ?? null);
  const [state, setState] = useState<"idle" | "loading" | "done">(() =>
    cache.has(symbol) ? "done" : "idle",
  );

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
        withSlot(() => fetchSpark(symbol, exchange)).then((value) => {
          cache.set(symbol, { data: value, at: Date.now() });
          setData(value);
          setState("done");
        });
      },
      { rootMargin: "150px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [symbol, exchange]);

  const closes = data?.closes ?? [];
  const ready = closes.length > 2 && state === "done";
  const fade = data ? detectPumpFade(data.daily ?? [], livePrice, fadeWindow, minPump) : null;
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
          className={`block h-[2px] w-full rounded ${state === "loading" ? "animate-pulse bg-[var(--color-line)]" : "bg-[var(--color-panel2)]"}`}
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
