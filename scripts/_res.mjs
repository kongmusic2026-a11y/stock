import WebSocket from "ws";
const res = process.argv.slice(2);
const frame = (m) => `~m~${m.length}~m~${m}`;
const rnd = (n=10)=>Array.from({length:n},()=>"abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random()*36)]).join("");
async function one(r){
  return new Promise((resolve)=>{
    const ws = new WebSocket("wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart", {
      headers:{Origin:"https://www.tradingview.com","User-Agent":"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
    });
    const cs=`cs_${rnd()}`; const t0=Date.now(); let done=false;
    const finish=(out)=>{ if(done)return; done=true; try{ws.close()}catch{}; resolve(out); };
    const timer=setTimeout(()=>finish(`${r}: timeout`), 7000);
    ws.on("open",()=>{ const s=(m,p)=>ws.send(frame(JSON.stringify({m,p})));
      s("set_auth_token",["unauthorized_user_token"]); s("chart_create_session",[cs,""]);
      s("resolve_symbol",[cs,"s","={\"adjustment\":\"splits\",\"symbol\":\"NASDAQ:NVDA\"}"]);
      s("create_series",[cs,"sds_1","s1","s",""+r,300,""]);
    });
    ws.on("message",(b)=>{ for(const part of b.toString().split(/~m~\d+~m~/)){
      if(!part||part.startsWith("~h~"))continue; let m; try{m=JSON.parse(part)}catch{continue}
      if(m.m==="timescale_update"||m.m==="du"){ const p=m.p?.[1]?.["sds_1"]?.s; if(Array.isArray(p)&&p.length){ clearTimeout(timer);
        finish(`${r}: ${p.length} bars, first ${new Date(p[0].v[0]*1000).toISOString().slice(0,16)}, last ${new Date(p[p.length-1].v[0]*1000).toISOString().slice(0,16)}`); } }
      if(m.m==="series_error"||m.m==="critical_error"){ clearTimeout(timer); finish(`${r}: ERR ${JSON.stringify(m.p).slice(0,80)}`); }
    }});
    ws.on("error",e=>finish(`${r}: ws err ${e.message}`));
  });
}
for (const r of res) { console.log(await one(r)); }
process.exit(0);
