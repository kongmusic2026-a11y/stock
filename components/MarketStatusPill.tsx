"use client";

import { useEffect, useState } from "react";

interface ClockPayload {
  status: "pre" | "open" | "post" | "closed";
  label: string;
  sessionDate: string;
  lastTradeTime: number | null;
  regularStart: number | null;
  regularEnd: number | null;
}

const TONE: Record<ClockPayload["status"], { dot: string; text: string }> = {
  open: { dot: "bg-[var(--color-up)]", text: "text-[var(--color-up)]" },
  pre: { dot: "bg-[var(--color-info)]", text: "text-[var(--color-info)]" },
  post: { dot: "bg-[var(--color-warn)]", text: "text-[var(--color-warn)]" },
  closed: { dot: "bg-[var(--color-dim2)]", text: "text-[var(--color-dim)]" },
};

export default function MarketStatusPill() {
  const [clock, setClock] = useState<ClockPayload | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/clock", { cache: "no-store" });
        const j = (await r.json()) as ClockPayload;
        if (alive) setClock(j);
      } catch {
        /* ignore */
      }
    };
    load();
    const id = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const status = clock?.status ?? "closed";
  const tone = TONE[status];

  return (
    <div className="flex items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--color-panel)] px-2.5 py-1">
      <span className={`live-dot h-1.5 w-1.5 rounded-full ${tone.dot}`} />
      <span className={`text-[11.5px] font-medium ${tone.text}`}>
        {clock ? clock.label : "連線中"}
      </span>
      {clock?.sessionDate ? (
        <span className="num hidden text-[10.5px] text-[var(--color-dim2)] sm:inline">
          {clock.sessionDate}
        </span>
      ) : null}
    </div>
  );
}
