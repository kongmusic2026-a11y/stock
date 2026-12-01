import WebSocket from "ws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Server-sent events carrying TradingView's quote stream.
 *
 * A browser cannot talk to data.tradingview.com directly (the handshake is
 * pinned to tradingview.com), and polling one HTTP request per second would
 * open a websocket per poll. Instead the function holds one upstream socket and
 * forwards ticks. Vercel caps the lifetime, so the stream is closed cleanly at
 * ~50s and EventSource reconnects on its own.
 */

const STREAM_MS = 50_000;
const WS_URL = "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart";

const frame = (m: string) => `~m~${m.length}~m~${m}`;
const rnd = (n = 10) =>
  Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

export async function GET(request: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const url = new URL(request.url);
  const exchange = url.searchParams.get("exchange") ?? "NASDAQ";
  const explicit = url.searchParams.get("symbols");
  // One socket can feed a whole shortlist; the scan table uses this to make its
  // top rows tick without opening a connection per row.
  const list = explicit
    ? explicit
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 20)
    : [`${exchange}:${symbol.toUpperCase()}`];
  const full = list[0];

  const encoder = new TextEncoder();
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const shutdown = () => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        if (heartbeat) clearInterval(heartbeat);
        try {
          ws?.close();
        } catch {
          /* noop */
        }
        try {
          controller.enqueue(encoder.encode("event: bye\ndata: {}\n\n"));
          controller.close();
        } catch {
          /* already closed */
        }
      };

      request.signal.addEventListener("abort", shutdown);

      try {
        ws = new WebSocket(WS_URL, {
          headers: {
            Origin: "https://www.tradingview.com",
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          },
          handshakeTimeout: 6_000,
        });
      } catch {
        send("error", { message: "無法連線行情源" });
        shutdown();
        return;
      }

      const quoteSession = `qs_${rnd()}`;

      ws.on("open", () => {
        const sendUp = (m: string, p: unknown[]) => ws?.send(frame(JSON.stringify({ m, p })));
        sendUp("set_auth_token", ["unauthorized_user_token"]);
        sendUp("quote_create_session", [quoteSession]);
        sendUp("quote_add_symbols", [quoteSession, ...list]);
        sendUp("quote_fast_symbols", [quoteSession, ...list]);
        send("open", { symbols: list });
      });

      ws.on("message", (buf: WebSocket.RawData) => {
        const raw = buf.toString();
        for (const part of raw.split(/~m~\d+~m~/)) {
          if (!part) continue;
          if (part.startsWith("~h~")) {
            try {
              ws?.send(frame(part));
            } catch {
              /* noop */
            }
            continue;
          }
          let msg: { m?: string; p?: unknown[] };
          try {
            msg = JSON.parse(part);
          } catch {
            continue;
          }
          if (msg.m !== "qsd" && msg.m !== "qsf") continue;

          const payload = msg.p?.[1] as { n?: string; v?: Record<string, number> } | undefined;
          const v = payload?.v ?? {};
          if (v.lp === undefined && v.bid === undefined && v.ask === undefined) continue;

          const nowSec = Math.floor(Date.now() / 1000);
          // Before the bell TradingView quotes bid/ask only; the mid is the
          // best live price we have, and the chart needs *something* to draw.
          const mid =
            v.bid !== undefined && v.ask !== undefined && v.bid > 0 && v.ask > 0
              ? (v.bid + v.ask) / 2
              : null;

          // The feed also replays the last regular-session print, whose lp_time
          // is the previous close (hours old). Stamping that as "now" drew a
          // fake candle; stamping it truthfully dragged the seconds chart's
          // time axis back half a day. Only a print younger than 2 minutes
          // counts as live; otherwise use the mid and let the old print go.
          const hasLp = v.lp !== undefined && v.lp !== null;
          const lpTime = hasLp ? (v.lp_time ?? nowSec) : null;
          const lpFresh = hasLp && lpTime !== null && nowSec - lpTime <= 120;
          const livePrice = lpFresh ? v.lp : mid;
          if (livePrice === null || livePrice === undefined) continue;

          send("tick", {
            symbol: payload?.n ?? full,
            price: livePrice,
            synthetic: !lpFresh,
            change: lpFresh ? (v.ch ?? null) : null,
            changePct: lpFresh ? (v.chp ?? null) : null,
            volume: v.volume ?? null,
            bid: v.bid ?? null,
            ask: v.ask ?? null,
            high: v.high_price ?? null,
            low: v.low_price ?? null,
            open: v.open_price ?? null,
            prevClose: v.prev_close_price ?? null,
            // Synthetic mid ticks are always "now"; a fresh print keeps its
            // exchange timestamp.
            time: lpFresh && lpTime !== null ? lpTime : nowSec,
          });
        }
      });

      ws.on("error", () => {
        send("error", { message: "行情連線中斷" });
        shutdown();
      });
      ws.on("close", () => {
        if (!closed) shutdown();
      });

      // keep proxies from buffering an idle stream
      heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
          } catch {
            /* noop */
          }
        }
      }, 15_000);

      timer = setTimeout(shutdown, STREAM_MS);
    },
    cancel() {
      closed = true;
      if (timer) clearTimeout(timer);
      if (heartbeat) clearInterval(heartbeat);
      try {
        ws?.close();
      } catch {
        /* noop */
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
