import WebSocket from "ws";
const syms = ["NASDAQ:NVDA","NASDAQ:XP","NYSE:BBD","NASDAQ:AAPL"];
const frame = (m)=>`~m~${m.length}~m~${m}`;
const rnd=(n=10)=>Array.from({length:n},()=>"abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random()*36)]).join("");
const cs=`cs_${rnd()}`;
const ws=new WebSocket("wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart",{
  headers:{Origin:"https://www.tradingview.com","User-Agent":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
});
const t0=Date.now(); let idx=0; const results=[];
function next(){
  if (idx>=syms.length){ console.log("results:", results); ws.close(); process.exit(0); }
  const s=syms[idx];
  ws.send(frame(JSON.stringify({m:"resolve_symbol",p:[cs,`sym_${idx}`,`={"adjustment":"splits","symbol":"${s}"}`]})));
  ws.send(frame(JSON.stringify({m:"create_series",p:[cs,`sds_${idx}`,`s${idx}`,`sym_${idx}`,"5",120,""]})));
}
ws.on("open",()=>{
  const send=(m,p)=>ws.send(frame(JSON.stringify({m,p})));
  send("set_auth_token",["unauthorized_user_token"]);
  send("chart_create_session",[cs,""]);
  next();
});
ws.on("message",(b)=>{
  for(const part of b.toString().split(/~m~\d+~m~/)){
    if(!part||part.startsWith("~h~"))continue;
    let m; try{m=JSON.parse(part)}catch{continue}
    if(m.m==="timescale_update"||m.m==="du"){
      const p=m.p?.[1]||{};
      for(const k of Object.keys(p)){
        const bars=p[k]?.s;
        if(Array.isArray(bars)&&bars.length){
          results.push(`${syms[idx]} ${bars.length} bars @${Date.now()-t0}ms`);
          idx++; setTimeout(next, 250); return;
        }
      }
    }
    if(m.m==="series_error"||m.m==="critical_error"){ results.push(`${syms[idx]} ERR ${JSON.stringify(m.p).slice(0,60)}`); idx++; setTimeout(next,250); return; }
  }
});
ws.on("error",e=>{console.log("ws err",e.message);process.exit(1)});
setTimeout(()=>{ console.log("timeout; results:", results); ws.close(); process.exit(0); }, 20000);
