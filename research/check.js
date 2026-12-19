/* ふつう: entry rule variants, chosen on the older 60% and checked on the newest 40%. Hyperliquid 5m ~17 days, fees in.
   strict = 3 agree, 0 against (now) / lead2 = 3 agree and 2 more than against / two = 2 agree, 0 against. All keep the 15m-trend and strong-move rules. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-5000*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
const part=(K,a,b)=>{const o={};for(const k in K)o[k]=K[k].slice(a,b);return o};
(async()=>{const L=[];for(const coin of ['BTC','HYPE','ETH','SOL']){const K=await hl(coin),N=K.c.length,cut=Math.floor(N*.6);
  for(const rule of ['strict','lead2','two'])for(const chop of [false,true]){const A=SIMPLE.score(part(K,0,cut),.0021,undefined,{rule,chop}),B=SIMPLE.score(part(K,cut-300,N),.0021,undefined,{rule,chop});
    L.push(`${coin} ${rule}${chop?'+もみ合い除外':''}: 前半 ${A.n}回 勝率${Math.round(A.win*100)}% ${(A.sum*100).toFixed(1)}% ｜ 後半 ${B.n}回（1日${(B.n/B.days).toFixed(1)}回） 勝率${Math.round(B.win*100)}% ${(B.sum*100).toFixed(1)}%`)}}
  fs.writeFileSync('research/check.txt',L.join('\n'));console.log(L.join('\n'))})();
