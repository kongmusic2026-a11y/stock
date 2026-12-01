"use client";

import { useState, useSyncExternalStore } from "react";
import {
  getWatchlistSnapshot,
  isTableMissing,
  subscribeWatchlist,
  toggleWatchlist,
} from "@/lib/watchlist-store";

export default function WatchlistButton({
  symbol,
  size = "sm",
}: {
  symbol: string;
  size?: "sm" | "md";
}) {
  const list = useSyncExternalStore(subscribeWatchlist, getWatchlistSnapshot, getWatchlistSnapshot);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const active = list.has(symbol.toUpperCase());
  const missing = isTableMissing();

  const onClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setErr(null);
    const res = await toggleWatchlist(symbol);
    if (!res.ok && res.error) setErr(res.error);
    setBusy(false);
  };

  const px = size === "md" ? "h-8 w-8 text-[15px]" : "h-6 w-6 text-[12px]";

  return (
    <button
      onClick={onClick}
      disabled={busy}
      title={
        missing
          ? "觀察名單資料表未建立（去 /setup）"
          : active
            ? "從觀察名單移除"
            : "加入觀察名單"
      }
      aria-label={active ? "從觀察名單移除" : "加入觀察名單"}
      className={`ml-1 inline-flex ${px} shrink-0 items-center justify-center rounded transition-colors ${
        active
          ? "text-[var(--color-warn)]"
          : "text-[var(--color-dim2)] hover:text-[var(--color-warn)]"
      } disabled:opacity-40`}
    >
      {busy ? "…" : active ? "★" : "☆"}
      {err && <span className="sr-only">{err}</span>}
    </button>
  );
}
