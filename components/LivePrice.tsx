"use client";

import { useEffect, useRef, useState } from "react";
import { useLive } from "@/components/LiveContext";
import { money } from "@/lib/format";
import { formatEt } from "@/lib/market/clock";

export default function LivePrice({
  initialPrice,
  initialChangePct,
  prevClose,
}: {
  initialPrice: number;
  initialChangePct: number;
  prevClose: number | null;
}) {
  const { tick, status: rawStatus } = useLive();
  const price = tick?.price ?? initialPrice;
  const changePct = tick?.changePct ?? initialChangePct;
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const prev = useRef(price);

  useEffect(() => {
    if (price === prev.current) return;
    setFlash(price > prev.current ? "up" : "down");
    prev.current = price;
    const t = setTimeout(() => setFlash(null), 450);
    return () => clearTimeout(t);
  }, [price]);

  // A connected stream is not the same as a fresh trade — after the close the
  // last tick can be hours old, so say so instead of pretending it is live.
  const stale = tick?.time ? Date.now() / 1000 - tick.time > 120 : false;
  const status = stale ? "stale" : rawStatus;

  const up = changePct >= 0;
  const liveColor =
    flash === "up" ? "var(--color-up)" : flash === "down" ? "var(--color-down)" : up ? "var(--color-up)" : "var(--color-down)";

  return (
    <div className="text-right">
      <div className="flex items-center justify-end gap-1.5">
        <span
          className={`h-1.5 w-1.5 rounded-full ${status === "live" ? "live-dot" : ""}`}
          style={{ background: status === "live" ? "var(--color-up)" : "var(--color-dim2)" }}
          title={
            status === "live"
              ? "即時報價中"
              : status === "stale"
                ? "最後成交已超過 2 分鐘（可能已收市）"
                : status === "connecting"
                  ? "連線中"
                  : "未連上即時報價"
          }
        />
        <span className="text-[9.5px] uppercase tracking-wider text-[var(--color-dim2)]">
          {status === "live"
            ? "LIVE"
            : status === "stale"
              ? "收市"
              : status === "connecting"
                ? "連線中"
                : "延遲"}
        </span>
      </div>

      <div
        className="num mt-0.5 text-[26px] font-semibold leading-none transition-colors duration-150"
        style={{ color: flash ? liveColor : undefined }}
      >
        {money(price)}
      </div>

      <div
        className={`num mt-1 text-[13px] font-medium ${up ? "text-[var(--color-up)]" : "text-[var(--color-down)]"}`}
      >
        {up ? "+" : ""}
        {changePct.toFixed(2)}%
        <span className="ml-1.5 text-[10.5px] text-[var(--color-dim2)]">
          前收 {money(prevClose)}
        </span>
      </div>

      <div className="num mt-0.5 flex items-center justify-end gap-2 text-[10px] text-[var(--color-dim2)]">
        {tick?.bid != null && tick?.ask != null && (
          <span>
            {money(tick.bid)} / {money(tick.ask)}
          </span>
        )}
        {tick?.time ? <span>{formatEt(tick.time)}</span> : null}
      </div>
    </div>
  );
}
