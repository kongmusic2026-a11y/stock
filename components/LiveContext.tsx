"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

export interface LiveTick {
  symbol: string;
  price: number | null;
  change: number | null;
  changePct: number | null;
  volume: number | null;
  bid: number | null;
  ask: number | null;
  high: number | null;
  low: number | null;
  time: number;
  /** true when the price is the bid/ask mid, not a trade print */
  synthetic?: boolean;
  /** increments on every tick so consumers can detect direction changes */
  seq: number;
}

interface LiveState {
  tick: LiveTick | null;
  connected: boolean;
  /** "idle" until the first tick arrives */
  status: "idle" | "connecting" | "live" | "error";
}

const LiveCtx = createContext<LiveState>({ tick: null, connected: false, status: "idle" });

export const useLive = () => useContext(LiveCtx);

export function LiveProvider({
  symbol,
  exchange,
  children,
  pollWebull = true,
}: {
  symbol: string;
  exchange: string;
  children: React.ReactNode;
  /** Webull poll is for pre/post-market, when the TV feed is nearly silent */
  pollWebull?: boolean;
}) {
  const [state, setState] = useState<LiveState>({ tick: null, connected: false, status: "connecting" });
  const seq = useRef(0);
  const esRef = useRef<EventSource | null>(null);
  const lastKey = useRef<string | null>(null);

  // Webull snapshot poller: TV's pre-market frames are sparse (the book is
  // often empty and ntc only prints occasionally), so NASDAQ symbols get a
  // 2.5s poll of the real last trade on top of the stream.
  const wbLast = useRef<string | null>(null);
  useEffect(() => {
    if (!pollWebull || exchange !== "NASDAQ") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/webull/snap/${encodeURIComponent(symbol)}`, { cache: "no-store" });
        const j = (await res.json()) as {
          price?: number; at?: number; bid?: number | null; ask?: number | null;
          volume?: number | null; premarketChangePct?: number | null; error?: string;
        };
        if (cancelled || j.error) return;
        const bid = j?.bid ?? null;
        const ask = j?.ask ?? null;
        const mid = bid && ask && bid > 0 && ask > 0 ? (bid + ask) / 2 : null;
        // Before the bell the snapshot's "last trade" is hours old; the book
        // is the live market. When the print is stale, the mid IS the price.
        const ageSec = (Date.now() - (j?.at ?? 0)) / 1000;
        const stale = !Number.isFinite(ageSec) || ageSec > 120;
        const price = stale && mid !== null ? mid : j?.price;
        if (!price || price <= 0) return;
        // Key on the book too: a moving bid/ask is a live market even when no
        // trade has printed, and the chart must follow it.
        const key = `${Number(price).toFixed(4)}@${bid}@${ask}@wb`;
        if (key === wbLast.current) return;
        wbLast.current = key;
        seq.current += 1;
        setState({
          tick: {
            symbol,
            price,
            change: null,
            changePct: j.premarketChangePct ?? null,
            volume: j.volume ?? null,
            bid,
            ask,
            high: null,
            low: null,
            time: Math.floor(Date.now() / 1000),
            synthetic: stale,
            seq: seq.current,
          },
          connected: true,
          status: "live",
        });
      } catch {
        /* webull down -> stream still feeds */
      }
    };
    void poll();
    const id = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [symbol, exchange, pollWebull]);

  useEffect(() => {
    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      lastKey.current = null;
      const url = `/api/stream/${encodeURIComponent(symbol)}?exchange=${encodeURIComponent(exchange)}`;
      const es = new EventSource(url);
      esRef.current = es;

      es.addEventListener("open", () => {
        if (!cancelled) setState((s) => ({ ...s, connected: true, status: s.tick ? "live" : "connecting" }));
      });

      es.addEventListener("tick", (ev) => {
        if (cancelled) return;
        try {
          const raw = JSON.parse((ev as MessageEvent).data) as Omit<LiveTick, "seq">;
          // Dedupe on price **and** time: pre-market the mid can sit on the
          // same value for minutes while the feed keeps ticking, and dropping
          // those frames froze both the seconds chart axis and the tape.
          const key = `${raw.price}@${raw.time}`;
          if (key === lastKey.current) {
            setState((s) => (s.status === "live" ? s : { ...s, status: "live", connected: true }));
            return;
          }
          lastKey.current = key;
          seq.current += 1;
          setState({ tick: { ...raw, seq: seq.current }, connected: true, status: "live" });
        } catch {
          /* malformed frame */
        }
      });

      es.addEventListener("error", () => {
        if (cancelled) return;
        setState((s) => ({ ...s, connected: false, status: s.tick ? "live" : "error" }));
        // EventSource retries automatically; this only nudges a dead socket.
        if (es.readyState === EventSource.CLOSED) {
          es.close();
          setTimeout(connect, 1500);
        }
      });

      es.addEventListener("bye", () => {
        es.close();
        if (!cancelled) setTimeout(connect, 250);
      });
    };

    connect();

    return () => {
      cancelled = true;
      esRef.current?.close();
    };
  }, [symbol, exchange]);

  return <LiveCtx.Provider value={state}>{children}</LiveCtx.Provider>;
}
