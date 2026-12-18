/* Record of the live rule (rv/simple.js: 15m trend + trailing exit) on Hyperliquid 5m, ~17 days, fees in. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-5000*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
(async()=>{const L=[];for(const coin of ['HYPE','BTC','ETH','SOL']){const K=await hl(coin),x=SIMPLE.score(K,.0021),T=x.trades;const all=SIMPLE.score(K,.0021);
  const W=[],Ls=[];L.push(`${coin}: ${x.n}回（1日${(x.n/x.days).toFixed(1)}回） 勝率${Math.round(x.win*100)}% 合計${(x.sum*100).toFixed(1)}%`)}
  fs.writeFileSync('research/check.txt',L.join('\n'));console.log(L.join('\n'))})();
