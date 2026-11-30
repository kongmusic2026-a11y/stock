"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

export interface TapeQuote {
  price: number;
  changePct: number | null;
  volume: number | null;
}

const TapeCtx = createContext<Record<string, TapeQuote>>({});
export const useLiveTape = () => useContext(TapeCtx);

/** One event stream feeding a whole list of symbols. */
export function LiveTapeProvider({
  symbols,
  children,
}: {
  /** TradingView-style symbols, e.g. ["NASDAQ:XP","NYSE:BBD"] */
  symbols: string[];
  children: React.ReactNode;
}) {
  const [quotes, setQuotes] = useState<Record<string, TapeQuote>>({});
  const key = symbols.join(",");
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!symbols.length) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      const url = `/api/stream/${encodeURIComponent(symbols[0].split(":")[1] ?? "SPY")}?symbols=${encodeURIComponent(key)}`;
      const es = new EventSource(url);
      esRef.current = es;

      es.addEventListener("tick", (ev) => {
        if (cancelled) return;
        try {
          const t = JSON.parse((ev as MessageEvent).data) as {
            symbol: string;
            price: number | null;
            changePct: number | null;
            volume: number | null;
          };
          if (t.price === null) return;
          const bare = t.symbol.includes(":") ? t.symbol.split(":")[1] : t.symbol;
          setQuotes((prev) => ({
            ...prev,
            [bare]: { price: t.price as number, changePct: t.changePct, volume: t.volume },
          }));
        } catch {
          /* malformed frame */
        }
      });

      es.addEventListener("bye", () => {
        es.close();
        if (!cancelled) retry = setTimeout(connect, 250);
      });
    };

    connect();

    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      esRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return <TapeCtx.Provider value={quotes}>{children}</TapeCtx.Provider>;
}
