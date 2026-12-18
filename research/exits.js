/* Do the calls "win big, lose small"? Same entries (rv/simple.js, strict rule), different exits, Hyperliquid 5m (~17 days), fee 0.21%.
   older 60% / newest 40% shown separately. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');const FEE=.0021;
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-5000*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
const ema=(c,n)=>{const o=[],k=2/(n+1);let e=c[0];for(let i=0;i<c.length;i++){e=i?c[i]*k+e*(1-k):c[i];o.push(e)}return o};
function atr(K,i){let s=0;for(let k=i-13;k<=i;k++)s+=Math.max(K.h[k]-K.l[k],Math.abs(K.h[k]-K.c[k-1]),Math.abs(K.l[k]-K.c[k-1]));return s/14}
function entries(K){const out=[];for(let n=300;n<K.c.length-2;n++){const sub={};for(const k in K)sub[k]=K[k].slice(n-300,n);const r=SIMPLE.read(sub,null,1e15);if(r&&r.call)out.push({i:n-1,d:r.call,sl:r.sl,tp:r.tp})}return out}
function run(K,E,X){const T=[];let busyTo=-1;const E60=ema(K.c,60),E150=ema(K.c,150);
  for(const e of E){if(e.i<=busyTo)continue;const d=e.d,i=e.i,en=K.c[i];if(X.trend&&(E60[i]>E150[i]?1:-1)!==d)continue;let sl=e.sl;const R=Math.abs(en-sl);if(!(R>0))continue;
    const tp=X.tp==='pivot'?e.tp:X.tp?en+d*X.tp*R:null,A=atr(K,i);let ret=null,j;
    for(j=i+1;j<=Math.min(K.c.length-1,i+X.hold);j++){
      if(d>0?K.l[j]<=sl:K.h[j]>=sl){ret=d*(sl-en)/en;break}
      if(tp!=null&&(d>0?K.h[j]>=tp:K.l[j]<=tp)){ret=d*(tp-en)/en;break}
      if(X.trail){const best=d>0?K.h[j]:K.l[j];if(d*(best-en)>=R)sl=d>0?Math.max(sl,en*(1+FEE),best-X.trail*A):Math.min(sl,en*(1-FEE),best+X.trail*A)}}
    if(ret==null){j=Math.min(K.c.length-1,i+X.hold);ret=d*(K.c[j]-en)/en}T.push({t:K.t[i],ret:ret-FEE});busyTo=j}
  return T}
const st=T=>{const n=T.length,W=T.filter(t=>t.ret>0),L=T.filter(t=>t.ret<=0),s=T.reduce((a,t)=>a+t.ret,0),aw=W.length?W.reduce((a,t)=>a+t.ret,0)/W.length:0,al=L.length?L.reduce((a,t)=>a+t.ret,0)/L.length:0;
  return `${n}回 勝率${n?Math.round(W.length/n*100):0}% 勝ち平均+${(aw*100).toFixed(2)}% 負け平均${(al*100).toFixed(2)}% 合計${(s*100).toFixed(1)}%`};
(async()=>{const XS={'今（利確=次のピボット・30分）':{tp:'pivot',hold:6},'利確=損切り幅の3倍・2時間':{tp:3,hold:24},'利益を伸ばす（トレール）・4時間':{trail:1.5,hold:48},'伸ばす＋15分の流れ':{trail:1.5,hold:48,trend:1},'伸ばす＋15分の流れ・8時間':{trail:2,hold:96,trend:1}},L=[];
  for(const coin of ['HYPE','BTC','ETH','SOL']){const K=await hl(coin),E=entries(K),cut=K.t[Math.floor(K.t.length*.6)];L.push(`\n== ${coin}`);
    for(const [nm,X] of Object.entries(XS)){const T=run(K,E,X);L.push(`${nm}\n   前半 ${st(T.filter(t=>t.t<cut))}\n   後半 ${st(T.filter(t=>t.t>=cut))}`)}}
  fs.writeFileSync('research/exits.txt',L.join('\n'));console.log(L.join('\n'))})();
