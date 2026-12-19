/* What happened to the 23:45 (JST) LONG on each coin, and what the position rule says right now. Hyperliquid 5m. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');SIMPLE.more=true;
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-700*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
const jst=t=>new Date(t+9*36e5).toISOString().slice(11,16);
(async()=>{const L=[];for(const coin of ['BTC','ETH','SOL','HYPE']){const K=await hl(coin),N=K.c.length;L.push(`\n== ${coin} 今 ${K.c[N-1]}`);
  let entry=null;for(let n=N-40;n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-300),n);const r=SIMPLE.read(sub,null);if(!r)continue;
    if(r.call||r.blocked||r.rebound)L.push(`${jst(r.t+3e5)} ${r.close} 買${r.buy} 売${r.sell}${r.call?(r.call>0?' ★LONG':' ★SHORT'):''}${r.rode?'(流れ乗り)':''}${r.rebound?' 反発'+(r.rebound>0?'上':'下'):''}${r.blocked?' 見送り:'+r.blockWhy.slice(0,24):''} 1h${r.move.toFixed(1)}ATR 5m流れ${r.trend5>0?'上':'下'} | ${r.signals.filter(s=>s.dir).map(s=>(s.dir>0?'買:':'売:')+s.name+'['+s.why.slice(0,18)+']').join(' ')}`);
    if(r.call>0&&jst(r.t+3e5)==='23:45')entry={close:r.close,t:r.t}}
  if(entry){let best=entry.close;const i0=K.t.indexOf(entry.t);for(let j=i0+1;j<N;j++)best=Math.max(best,K.h[j]);const sub={};for(const k in K)sub[k]=K[k].slice(N-300,N);const r=SIMPLE.read(sub,null);
    L.push(`23:45 LONG 建値${entry.close} その後の最高${best} 今${K.c[N-1]}（${((K.c[N-1]/entry.close-1)*100).toFixed(2)}%）`);L.push('今の判定: '+JSON.stringify(SIMPLE.manage(sub,{side:1,entry:entry.close,best},r)))}}
  fs.writeFileSync('research/now.txt',L.join('\n'));console.log(L.join('\n'))})();
