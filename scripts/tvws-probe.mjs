/**
 * Prototype: pull 5-minute bars from TradingView's chart websocket.
 * Run: node scripts/tvws-probe.mjs NASDAQ:XP
 */
import WebSocket from "ws";

const symbol = process.argv[2] ?? "NASDAQ:XP";
const resolution = process.argv[3] ?? "5";

const frame = (msg) => `~m~${msg.length}~m~${msg}`;
const rnd = (n = 12) =>
  Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

const cs = `cs_${rnd()}`;
const symId = `sds_sym_1`;
const seriesId = `sds_1`;

const ws = new WebSocket(
  "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart",
  {
    headers: {
      Origin: "https://www.tradingview.com",
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    },
  },
);

let done = false;
const t0 = Date.now();

const send = (m, p) => ws.send(frame(JSON.stringify({ m, p })));

ws.on("open", () => {
  console.log("open in", Date.now() - t0, "ms");
  send("set_auth_token", ["unauthorized_user_token"]);
  send("chart_create_session", [cs, ""]);
  send("resolve_symbol", [cs, symId, `={"adjustment":"splits","symbol":"${symbol}"}`]);
  send("create_series", [cs, seriesId, "s1", symId, resolution, 300, ""]);
});

ws.on("message", (buf) => {
  const raw = buf.toString();
  // split concatenated frames
  const parts = raw.split(/~m~\d+~m~/).filter(Boolean);
  for (const part of parts) {
    if (part.startsWith("~h~")) {
      ws.send(frame(part));
      continue;
    }
    let msg;
    try {
      msg = JSON.parse(part);
    } catch {
      continue;
    }
    if (msg.m === "symbol_error" || msg.m === "series_error" || msg.m === "critical_error") {
      console.log("ERR", msg.m, JSON.stringify(msg.p).slice(0, 250));
    }
    if (msg.m === "timescale_update" || msg.m === "du") {
      const payload = msg.p?.[1] ?? {};
      for (const key of Object.keys(payload)) {
        const bars = payload[key]?.s;
        if (Array.isArray(bars) && bars.length) {
          console.log("bars via", key, bars.length);
          console.log("first", bars[0].v);
          console.log("last ", bars[bars.length - 1].v);
          done = true;
          ws.close();
          return;
        }
      }
    }
  }
});

ws.on("error", (e) => console.log("ws error", e.message));
ws.on("close", () => {
  console.log("closed after", Date.now() - t0, "ms; got bars:", done);
  process.exit(done ? 0 : 1);
});

setTimeout(() => {
  if (!done) {
    console.log("timeout");
    ws.close();
  }
}, 15_000);
