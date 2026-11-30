import WebSocket from "ws";
const syms = process.argv.slice(2);
const frame = (m) => `~m~${m.length}~m~${m}`;
const rnd = (n=10) => Array.from({length:n},()=>"abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random()*36)]).join("");
const cs = `cs_${rnd()}`;
const ws = new WebSocket("wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart", {
  headers: { Origin: "https://www.tradingview.com", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
});
const t0 = Date.now();
const seen = {};
ws.on("open", () => {
  const send = (m,p)=>ws.send(frame(JSON.stringify({m,p})));
  send("set_auth_token", ["unauthorized_user_token"]);
  send("chart_create_session", [cs, ""]);
  syms.forEach((s,i)=>{
    send("resolve_symbol",[cs,`sds_sym_${i}`,`={"adjustment":"splits","symbol":"${s}"}`]);
    send("create_series",[cs,`sds_${i}`,"s1",`sds_sym_${i}`,"5",300,""]);
  });
});
ws.on("message",(b)=>{
  for (const part of b.toString().split(/~m~\d+~m~/)) {
    if (!part || part.startsWith("~h~")) continue;
    let m; try { m = JSON.parse(part); } catch { continue; }
    const keys = m.m === "timescale_update" || m.m === "du" ? Object.keys(m.p?.[1] ?? {}) : [];
    const line = `${m.m}${keys.length ? "["+keys.join(",")+"]" : ""}`;
    seen[line] = (seen[line]||0)+1;
    if (m.m === "timescale_update" || m.m === "du") {
      for (const k of keys) {
        const n = m.p[1][k]?.s?.length ?? 0;
        console.log(`  ${k}: ${n} bars  @${Date.now()-t0}ms`);
      }
    }
  }
});
setTimeout(()=>{ console.log("msgs:", seen); ws.close(); process.exit(0); }, 7000);
