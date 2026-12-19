/* BTC, last ~4 hours, ふつう mode: every bar with a call, a blocked call, or 2+ techniques one way. Hyperliquid 5m. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');SIMPLE.more=false;
(async()=>{const now=Date.now(),r0=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin:'BTC',interval:'5m',startTime:now-700*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r0){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}const N=K.c.length,L=[];
  const jst=t=>new Date(t+9*36e5).toISOString().slice(11,16);let lo=1e18,hi=-1e18;for(let j=N-48;j<N;j++){lo=Math.min(lo,K.l[j]);hi=Math.max(hi,K.h[j])}
  L.push(`BTC 今 ${K.c[N-1]} ・ 4時間の安値 ${lo} 高値 ${hi} ・ 4時間前 ${K.c[N-49]}`);
  for(let n=N-48;n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-300),n);const r=SIMPLE.read(sub,null);if(!r)continue;
    if(r.call||r.blocked||r.buy>=2||r.sell>=2)L.push(`${jst(r.t+3e5)} ${r.close} 買${r.buy} 売${r.sell}${r.call?(r.call>0?' ★LONG':' ★SHORT'):''}${r.blocked?' 見送り:'+r.blockWhy.slice(0,26):''} 15m${r.trend>0?'上':'下'} 5m${r.trend5>0?'上':'下'} 1h${r.move.toFixed(1)}ATR | ${r.signals.filter(s=>s.dir).map(s=>(s.dir>0?'買:':'売:')+s.name).join(' ')}`)}
  fs.writeFileSync('research/now.txt',L.join('\n'));console.log(L.join('\n'))})();
