"use client";

import { useEffect, useRef, useState } from "react";
import { useLive } from "@/components/LiveContext";

interface Row {
  key: number;
  time: number;
  price: number;
  bid: number | null;
  ask: number | null;
  dir: 1 | -1 | 0;
  synthetic: boolean;
}

/** Live print list beside the chart (bid/ask mid before the bell). */
export default function TickTape() {
  const { tick, connected } = useLive();
  const [rows, setRows] = useState<Row[]>([]);
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (!tick || tick.price == null) return;
    const price = tick.price;
    const prev = last.current;
    if (prev === price) return;
    last.current = price;
    const dir: 1 | -1 | 0 = prev == null ? 0 : price > prev ? 1 : -1;
    setRows((old) =>
      [
        {
          key: tick.seq ?? Date.now(),
          time: tick.time ?? Math.floor(Date.now() / 1000),
          price,
          bid: tick.bid ?? null,
          ask: tick.ask ?? null,
          dir,
          synthetic: tick.synthetic ?? !tick.change,
        },
        ...old,
      ].slice(0, 40),
    );
  }, [tick]);

  return (
    <div className="flex h-[400px] w-[190px] shrink-0 flex-col border-l border-[var(--color-line)]">
      <div className="flex items-center justify-between border-b border-[var(--color-line)] px-2 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-dim2)]">
          成交明細
        </span>
        <span
          className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-[var(--color-up)]" : "bg-[var(--color-dim2)]"}`}
        />
      </div>
      <div className="flex items-center justify-between border-b border-[var(--line-soft)] px-2 py-1 text-[9px] text-[var(--color-dim2)]">
        <span>時間</span>
        <span>價格</span>
      </div>
      <div className="flex-1 overflow-y-auto">
        {rows.length === 0 && (
          <p className="px-2 py-3 text-[10px] text-[var(--color-dim2)]">等待即時報價…</p>
        )}
        {rows.map((r) => (
          <div
            key={r.key}
            className="flex items-center justify-between px-2 py-[3px] text-[10.5px] tabular-nums"
          >
            <span className="num text-[var(--color-dim2)]">
              {new Date(r.time * 1000).toLocaleTimeString("en-GB", {
                timeZone: "America/New_York",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </span>
            <span
              className="num font-medium"
              style={{
                color:
                  r.dir > 0
                    ? "var(--color-up)"
                    : r.dir < 0
                      ? "var(--color-down)"
                      : "var(--color-text)",
              }}
              title={r.synthetic ? "盤前中價（非成交價）" : "成交價"}
            >
              {r.price.toFixed(2)}
              {r.synthetic ? "~" : ""}
            </span>
          </div>
        ))}
      </div>
      <p className="border-t border-[var(--line-soft)] px-2 py-1 text-[9px] leading-tight text-[var(--color-dim2)]">
        ～ 代表盤前中價
      </p>
    </div>
  );
}
