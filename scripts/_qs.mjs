import WebSocket from "ws";
const frame = (m) => `~m~${m.length}~m~${m}`;
const rnd = (n=10) => Array.from({length:n},()=>"abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random()*36)]).join("");
const qs = `qs_${rnd()}`;
const ws = new WebSocket("wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart", {
  headers: { Origin: "https://www.tradingview.com", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
});
const t0 = Date.now();
ws.on("open", () => {
  const send = (m,p)=>ws.send(frame(JSON.stringify({m,p})));
  send("set_auth_token", ["unauthorized_user_token"]);
  send("quote_create_session", [qs]);
  send("quote_add_symbols", [qs, "NASDAQ:NVDA", "NASDAQ:XP"]);
  send("quote_fast_symbols", [qs, "NASDAQ:NVDA", "NASDAQ:XP"]);
});
let n = 0;
ws.on("message",(b)=>{
  for (const part of b.toString().split(/~m~\d+~m~/)) {
    if (!part || part.startsWith("~h~")) continue;
    let m; try { m = JSON.parse(part); } catch { continue; }
    if (m.m === "qsd" || m.m === "qsf") {
      n++;
      const v = m.p?.[1]?.v ?? {};
      if (n <= 4 || n % 5 === 0) {
        console.log(`${m.m} @${Date.now()-t0}ms ${m.p?.[1]?.n}: lp=${v.lp} ch=${v.ch} chp=${v.chp} vol=${v.volume} bid=${v.bid} ask=${v.ask} t=${v.lp_time}`);
      }
    } else if (m.m && !["qsd","qsf"].includes(m.m)) {
      console.log("msg:", m.m, JSON.stringify(m.p).slice(0,120));
    }
  }
});
setTimeout(()=>{ console.log("total quote msgs:", n); ws.close(); process.exit(0); }, 8000);
