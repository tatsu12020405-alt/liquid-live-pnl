/* BTC last ~10h: every call in ふつう and 多め, and what the notifier would do (it skips a call in the same direction while the previous one is still being followed). */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');
(async()=>{const now=Date.now(),r0=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin:'BTC',interval:'5m',startTime:now-900*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r0){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}const N=K.c.length,L=[];
  const jst=t=>new Date(t+9*36e5).toISOString().slice(5,16).replace('T',' ');
  for(const mode of ['normal','more']){SIMPLE.more=mode==='more';let cur=null;L.push(`--- ${mode==='more'?'多め':'ふつう'} ---`);
    for(let n=N-120;n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-600),n);const r=SIMPLE.read(sub,null);if(!r)continue;
      if(cur&&r.t-cur.t>(SIMPLE.HOLD+12)*3e5)cur=null;
      if(cur&&!(r.call&&r.call===cur.call)){const tr=SIMPLE.trail(sub,{t:cur.t,d:cur.call,close:cur.close,sl:cur.sl,atr:cur.atr});if(tr&&tr.done){L.push(`   ${jst(r.t+3e5)} 追跡終了 ${tr.how}`);cur=null}}
      if(r.call){const skip=cur&&cur.call===r.call;L.push(`${jst(r.t+3e5)} ${r.call>0?'LONG':'SHORT'} ${r.close}  通知:${skip?'送らない（同じ向きを追跡中 '+jst(cur.t+3e5)+'〜）':'送る'}`);if(!skip)cur={t:r.t,call:r.call,close:r.close,sl:r.sl,atr:r.atr}}
      else if(r.blocked&&r.t+3e5>=now-6*36e5)L.push(`${jst(r.t+3e5)}   見送り ${r.blockWhy}`)}}
  fs.writeFileSync('research/now.txt',L.join('\n'));console.log(L.join('\n'))})();
