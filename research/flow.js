/* BTC trend entries with a trailing stop. Settings picked on 2019-07..2023-12, judged on 2024-01..now.
   Costs: 0.21% round trip + 0.00125% per hour held on LONG (typical funding); SHORT gets nothing back.
   Then: what leverage does to a 100,000 yen account month by month, incl. how often +300,000 yen in a month happened. */
const fs=require('fs'),FLOW=require('../rv/flow.js'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const SPLIT=Date.parse('2024-01-01'),FEE=.0021,FUND=.0000125;
async function get(){const K={t:[],o:[],h:[],l:[],c:[]};let t=Date.parse('2019-05-01');while(t<Date.now()-36e5){let r;for(let a=0;a<5;a++){try{r=await(await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&startTime=${t}&limit=1000`)).json();break}catch(e){await sleep(2000)}}
  if(!Array.isArray(r)||!r.length)break;for(const x of r){if(+x[0]+36e5>Date.now())continue;K.t.push(+x[0]);K.o.push(+x[1]);K.h.push(+x[2]);K.l.push(+x[3]);K.c.push(+x[4])}t=+r[r.length-1][0]+36e5;await sleep(60)}return K}
const net=x=>x.ret-FEE-(x.d>0?FUND*x.bars:0);
function st(T,a,b){const X=T.filter(x=>x.t>=a&&x.t<b),yrs=(b-a)/(365.25*864e5);let eq=1,pk=1,dd=0,run=0,worst=0,w=0;const y={};for(const x of X){const r=net(x);eq*=1+r;pk=Math.max(pk,eq);dd=Math.max(dd,1-eq/pk);if(r>0){w++;run=0}else worst=Math.max(worst,++run);const k=new Date(x.t).getUTCFullYear();y[k]=(y[k]||1)*(1+r)}
  return{n:X.length,win:X.length?w/X.length:0,cagr:Math.pow(eq,1/yrs)-1,dd,streak:worst,perMonth:X.length/yrs/12,y}}
const pc=x=>(x>=0?'+':'')+(x*100).toFixed(1)+'%';
const show=s=>`${s.n}回（月${s.perMonth.toFixed(1)}回） 勝率${Math.round(s.win*100)}% 年${pc(s.cagr)} 最大下落${pc(-s.dd)} 最長連敗${s.streak} | ${Object.entries(s.y).map(([k,v])=>k+':'+pc(v-1)).join(' ')}`;
(async()=>{const K=await get(),t0=Date.parse('2019-07-01'),t1=K.t[K.t.length-1],L=[],R=[];
  for(const tr of[.05,.08,.1,.12,.15,.2,.25,.9])for(const side of[0,1]){const p={F:200,S:800,tr,side},T=FLOW.replay(K,p,1000).trades;R.push({p,T,tr:st(T,t0,SPLIT),te:st(T,SPLIT,t1)})}
  R.sort((a,b)=>b.tr.cagr/Math.max(.1,b.tr.dd)-a.tr.cagr/Math.max(.1,a.tr.dd));
  L.push(`${R.length}通り。前半2019-07〜2023-12で「年の増え方÷最大下落」が良い順。後半2024-01〜${new Date(t1).toISOString().slice(0,10)}は選ぶのに使ってない`);
  for(const r of R)L.push(JSON.stringify(r.p),'  前半 '+show(r.tr),'  後半 '+show(r.te));
  const pos=R.filter(r=>r.te.cagr>0).length;L.push(`後半でプラスだった設定: ${pos}/${R.length}　後半の年平均の中央値 ${pc(R.map(r=>r.te.cagr).sort((a,b)=>a-b)[R.length>>1])}`);
  const B=R.find(r=>r.p.tr===FLOW.P.tr&&r.p.side===FLOW.P.side);L.push('','■ 選んだ設定 '+JSON.stringify(B.p));
  for(const[nm,a,b]of[['前半',t0,SPLIT],['後半',SPLIT,t1]])for(const d of[1,-1])L.push(`  ${nm} ${d>0?'LONG':'SHORT'} `+show(st(B.T.filter(x=>x.d===d),a,b)));
  /* leverage: exposure = lev x equity at each entry; a stop further away than 1/lev is a liquidation */
  L.push('','■ 10万円で始めたら（後半、月ごとに新しく10万円で始めた場合も）');
  const X=B.T.filter(x=>x.t>=SPLIT);const dist=X.map(x=>Math.abs(x.en-x.sl0)/x.en).sort((a,b)=>a-b);L.push(`SLまでの距離 中央値${pc(dist[dist.length>>1])} 最大${pc(dist[dist.length-1])}`);
  for(const lev of[1,2,3,5,8]){let eq=1e5,pk=eq,dd=0,dead=null;const mo={};for(const x of X){const m=new Date(x.t).toISOString().slice(0,7);const liq=Math.abs(x.en-x.sl0)/x.en>=.9/lev,r=liq&&net(x)<=0?-1:lev*net(x);mo[m]=(mo[m]==null?1:mo[m])*Math.max(0,1+r);if(!dead){eq*=Math.max(0,1+r);pk=Math.max(pk,eq);dd=Math.max(dd,1-eq/pk);if(eq<5000)dead=m}}
    const v=Object.values(mo);L.push(`レバ${lev}倍: 最後 ${Math.round(eq).toLocaleString()}円 最大下落${pc(-dd)}${dead?` （${dead}にほぼ0）`:''} ｜ 10万円→40万円以上の月 ${v.filter(q=>q>=4).length}/${v.length} 、半分以下になった月 ${v.filter(q=>q<=.5).length}/${v.length}`)}
  const la=FLOW.replay(K,FLOW.P);L.push('今の状態 '+JSON.stringify({...la,trades:la.trades.slice(-4),pos:la.pos&&{...la.pos,path:la.pos.path.length}}));
  /* plain EMA200/800 always-in, now with funding, whole-period drawdown */
  const c=K.c,e=(n)=>{const k=2/(n+1);let v=c[0];return c.map((x,i)=>v=i?x*k+v*(1-k):x)},f=e(200),s=e(800);
  for(const lo of[false,true])for(const[nm,a,b]of[['前半',t0,SPLIT],['後半',SPLIT,t1]]){let eq=1,pk=1,dd=0,cur=0;for(let i=1;i<c.length-1;i++){if(K.t[i]<a||K.t[i]>=b)continue;const p=f[i]>s[i]?1:lo?0:-1;if(p!==cur){eq*=1-FEE/2*Math.abs(p-cur);cur=p}eq*=1+cur*(c[i+1]/c[i]-1)-(cur>0?FUND:0);pk=Math.max(pk,eq);dd=Math.max(dd,1-eq/pk)}L.push(`参考 EMA200/800${lo?' LONGだけ':''} ${nm}: 年${pc(Math.pow(eq,365.25*864e5/(b-a))-1)} 最大下落${pc(-dd)}`)}
  fs.writeFileSync('research/flow3.txt',L.join('\n'));console.log(L.join('\n'))})();
