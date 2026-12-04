import WebSocket from "ws";
const frame = (msg) => `~m~${msg.length}~m~${msg}`;
const rnd = () => Array.from({length:12},()=>"abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random()*36)]).join("");
const ws = new WebSocket("wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart", {
  headers: { Origin: "https://www.tradingview.com", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
});
const qs = `qs_${rnd()}`;
ws.on("open", () => {
  console.log("opened");
  const up = (m,p) => ws.send(frame(JSON.stringify({m,p})));
  up("set_auth_token", ["unauthorized_user_token"]);
  up("quote_create_session", [qs]);
  up("quote_add_symbols", [qs, "NASDAQ:LIND"]);
  up("quote_fast_symbols", [qs, "NASDAQ:LIND"]);
});
let seen = new Set(); let qsd = 0;
ws.on("message", (buf) => {
  const raw = buf.toString();
  for (const part of raw.split(/~m~\d+~m~/)) {
    if (!part || part.startsWith("~h~")) continue;
    let m; try { m = JSON.parse(part); } catch { continue; }
    const key = m.m;
    if (!seen.has(key)) { seen.add(key); console.log("NEW msg kind:", key, JSON.stringify(m.p ?? null).slice(0,120)); }
    if (key === "qsd" || key === "qsf") { qsd++; if (qsd <= 8) console.log("FULL", JSON.stringify(m.p)); }
  }
});
setTimeout(() => { console.log("after 25s: qsd/qsf frames =", qsd); ws.close(); process.exit(0); }, 25000);
