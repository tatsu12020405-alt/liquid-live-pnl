/* Last ~2.5 hours, bar by bar, on Hyperliquid 5m: what the live rule (多め) says for each coin, and why. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-700*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
(async()=>{const L=[];for(const coin of ['BTC','HYPE','ETH','SOL']){const K=await hl(coin),N=K.c.length;L.push(`\n== ${coin}`);
  for(const mode of ['more']){SIMPLE.more=mode==='more';for(let n=N-30;n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-300),n);const r=SIMPLE.read(sub,null);if(!r)continue;
    L.push(`${new Date(r.t+9*36e5+3e5).toISOString().slice(11,16)} ${r.close} 買${r.buy} 売${r.sell}${r.call?(r.call>0?' ★ロング':' ★ショート'):''}${r.blocked?' (流れと逆で見送り)':''} 15m流れ${r.trend>0?'上':'下'} 1h動き${r.move.toFixed(1)}ATR | ${r.signals.filter(s=>s.dir).map(s=>(s.dir>0?'買:':'売:')+s.name+'['+s.why+']').join(' ')}`)}}}
  fs.writeFileSync('research/now.txt',L.join('\n'));console.log(L.join('\n'))})();
