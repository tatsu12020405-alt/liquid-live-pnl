/* Replay the signal (rv/simple.js) on Hyperliquid 5m candles (~17 days, the most HL serves) and score every call:
   enter at the signal close, exit at stop / target / after 30 min, Liquid fee 0.21% round trip.
   Variants are chosen on the older 60% and checked on the newest 40%. Also lists today's HYPE calls. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');const FEE=.0021;
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-5000*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
const ema=(c,n)=>{const o=[],k=2/(n+1);let e=c[0];for(let i=0;i<c.length;i++){e=i?c[i]*k+e*(1-k):c[i];o.push(e)}return o};
function calls(K,V){const out=[],E60=ema(K.c,60),E150=ema(K.c,150);let skip=0;
  for(let n=300;n<K.c.length-8;n++){if(skip){skip--;continue}const sub={};for(const k in K)sub[k]=K[k].slice(n-300,n);const r=SIMPLE.read(sub,null,1e15);if(!r||!r.call)continue;const d=r.call,i=n-1;
    if(V.trend&&(E60[i]>E150[i]?1:-1)!==d)continue;
    if(V.min4&&(d>0?r.buy:r.sell)<4)continue;
    if(V.noFightMove&&d*r.move<-1)continue;                    /* don't short right after a big drop / long after a big pop */
    let en=K.c[i],j0=i;if(V.confirm){j0=i+1;if(d>0?K.l[j0]<K.l[i]:K.h[j0]>K.h[i])continue;en=K.c[j0]}
    const risk=Math.abs(en-r.sl);if(!(risk>0))continue;const sl=en-d*risk,tp=V.tp1?en+d*risk:r.tp;let ret=null,how='30分';
    for(let j=j0+1;j<=Math.min(K.c.length-1,j0+6);j++){if(d>0?K.l[j]<=sl:K.h[j]>=sl){ret=d*(sl-en)/en;how='損切り';break}if(d>0?K.h[j]>=tp:K.l[j]<=tp){ret=d*(tp-en)/en;how='利確';break}}
    if(ret==null)ret=d*(K.c[Math.min(K.c.length-1,j0+6)]-en)/en;out.push({t:K.t[i],d,en,ret:ret-FEE,how,why:r.signals.filter(s=>s.dir===d).map(s=>s.name).join('+'),move:r.move});skip=6}
  return out}
const st=T=>{const n=T.length,w=T.filter(t=>t.ret>0).length,s=T.reduce((a,t)=>a+t.ret,0);return `${n}回 勝率${n?Math.round(w/n*100):0}% 1回平均${n?(s/n*100).toFixed(3):0}% 合計${(s*100).toFixed(1)}%`};
(async()=>{const VS={'今のまま':{},'15分の流れに合わせる':{trend:1},'次の足で確認':{confirm:1},'4つそろい':{min4:1},'急変の直後は逆張りしない':{noFightMove:1},'利確を損切りと同じ幅':{tp1:1},'流れ+確認':{trend:1,confirm:1}},lines=[];
  for(const coin of ['HYPE','BTC','ETH','SOL']){let K;try{K=await hl(coin)}catch(e){lines.push(coin+' fetch failed '+e);continue}const cut=K.t[Math.floor(K.t.length*.6)];lines.push(`\n== ${coin} ${K.c.length}本 ${new Date(K.t[0]).toISOString().slice(0,10)}〜`);
    for(const [nm,V] of Object.entries(VS)){const T=calls(K,V);lines.push(`${nm.padEnd(14,'　')} 前半: ${st(T.filter(t=>t.t<cut))} ｜ 後半: ${st(T.filter(t=>t.t>=cut))}`)}
    if(coin==='HYPE'){const T=calls(K,{}),day=Date.now()-20*36e5;lines.push('-- HYPE 直近20時間の合図（今のまま）');for(const t of T.filter(t=>t.t>day))lines.push(`${new Date(t.t+9*36e5).toISOString().slice(5,16).replace('T',' ')} ${t.d>0?'LONG ':'SHORT'} ${t.en} ${t.how} ${(t.ret*100).toFixed(2)}% [${t.why}] 1h動き${t.move.toFixed(1)}ATR`)}}
  for(const coin of ['HYPE','BTC','ETH','SOL']){const K=await hl(coin);const a=SIMPLE.score(K,.0021,false),b=SIMPLE.score(K,.0021,true);lines.push(`${coin} 3つそろい: ${a.n}回 勝率${Math.round(a.win*100)}% 合計${(a.sum*100).toFixed(1)}% ｜ 2つで多数: ${b.n}回 勝率${Math.round(b.win*100)}% 合計${(b.sum*100).toFixed(1)}%`)}
  SIMPLE.loose=true;
  {const K=await hl('BTC'),N=K.c.length;lines.push('\n-- BTC 今日 10:15〜（2つで多数のルール）');
   for(let n=N-400;n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-300),n);const r=SIMPLE.read(sub,null,1e15);if(!r)continue;const jst=new Date(r.t+9*36e5);if(jst.getUTCDate()!==new Date(Date.now()+9*36e5).getUTCDate()||jst.getUTCHours()<10||(jst.getUTCHours()===10&&jst.getUTCMinutes()<15))continue;
     lines.push(`${jst.toISOString().slice(11,16)} ${r.close.toFixed(0)} 買${r.buy} 売${r.sell}${r.call?(r.call>0?' ★LONG':' ★SHORT'):''}${r.rebound?(r.rebound>0?' ◆反発上':' ◆反発下'):''} | ${r.signals.filter(s=>s.dir).map(s=>(s.dir>0?'買:':'売:')+s.name).join(' ')}`)}}
  fs.writeFileSync('research/hype.txt',lines.join('\n'));console.log(lines.join('\n'))})();
