/* 流れ, compounding. Which bet size keeps the drawdown low? Chosen on 2019-07..2024-12-27, judged on the last 2 years.
   Equity is marked every hour (worst price of the bar), size is fixed at entry from the equity at that time, liquidation at 1.25% maintenance.
   Cost 0.21% round trip of notional + LONG funding 0.00125%/h. */
const fs=require('fs'),FLOW=require('../rv/flow.js'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FEE=.0021,FUND=.0000125;
async function get(){const K={t:[],o:[],h:[],l:[],c:[]};let t=Date.parse('2019-05-01');while(t<Date.now()-36e5){let r;for(let a=0;a<5;a++){try{r=await(await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&startTime=${t}&limit=1000`)).json();break}catch(e){await sleep(2000)}}
  if(!Array.isArray(r)||!r.length)break;for(const x of r){if(+x[0]+36e5>Date.now())continue;K.t.push(+x[0]);K.o.push(+x[1]);K.h.push(+x[2]);K.l.push(+x[3]);K.c.push(+x[4])}t=+r[r.length-1][0]+36e5;await sleep(60)}return K}
/* lev: fixed number, or fn(entry index). reset=true: a wiped-out account starts again at 1 next month (only for counting months) */
function sim(K,ix,T,lev,a,b,reset){let eq=1,pk=1,dd=0,dead=false,mk=null,m0=1;const mo=[],X=T.filter(x=>x.t>=a&&x.t<b);let q=0,p=null;
  for(let i=ix(a);i<K.t.length&&K.t[i]<b;i++){const m=new Date(K.t[i]).toISOString().slice(0,7);
    if(m!==mk){const now=p?p.e0+p.n*p.d*(K.o[i]/p.en-1):eq;if(mk)mo.push(dead?0:now/m0);mk=m;if(dead&&reset){dead=false;eq=1;pk=1;m0=1}else m0=now}
    if(p){const worst=p.e0+p.n*p.d*((p.d>0?Math.max(K.l[i],p.x.at===K.t[i]?p.x.out:0):Math.min(K.h[i],p.x.at===K.t[i]?p.x.out:1e18))/p.en-1)-(p.d>0?p.n*FUND*(i-p.i):0);
      if(worst<=p.n*.0125){eq=0;dead=true;dd=1;p=null;if(!reset)break;continue}
      pk=Math.max(pk,p.e0+p.n*p.d*(K.c[i]/p.en-1));if(p.x.at!==K.t[i])dd=Math.max(dd,1-worst/pk);
      if(p.x.at===K.t[i]){eq=p.e0+p.n*p.x.ret-p.n*FEE/2-(p.d>0?p.n*FUND*p.x.bars:0);p=null;dd=Math.max(dd,1-eq/pk)}}
    while(q<X.length&&X[q].t<K.t[i])q++;
    if(!p&&!dead&&q<X.length&&X[q].t===K.t[i]){const x=X[q],n=eq*(typeof lev==='function'?lev(i):lev);p={x,d:x.d,en:x.en,n,e0:eq-n*FEE/2,i};q++}}
  if(p)eq=p.e0+p.n*p.d*(K.c[Math.min(K.c.length-1,ix(b)-1)]/p.en-1);if(mk)mo.push(dead?0:eq/m0);
  return{eq:Math.max(0,eq),dd,mo,n:X.length,yr:Math.pow(Math.max(1e-9,eq),365.25*864e5/(b-a))-1}}
const pc=x=>(x>=0?'+':'')+(x*100).toFixed(1)+'%',yen=x=>Math.round(x*5e4).toLocaleString()+'円';
(async()=>{const K=await get(),end=K.t[K.t.length-1]+36e5,B=end-730*864e5,A=Date.parse('2019-07-01'),L=[],ix=t=>{let i=K.t.findIndex(q=>q>=t);return i<0?K.t.length:i};
  /* 30-day hourly volatility, yearly */
  const v=new Array(K.c.length).fill(.6);{const r=K.c.map((c,i)=>i?Math.log(c/K.c[i-1]):0);let s=0;for(let i=1;i<r.length;i++){s+=r[i]**2;if(i>720)s-=r[i-720]**2;if(i>=720)v[i]=Math.sqrt(s/720*8766)}}
  const close=p=>{const R=FLOW.replay(K,p,1000),T=R.trades.slice();if(R.pos)T.push({t:R.pos.t,d:R.pos.d,en:R.pos.en,at:-1});return T};
  const SZ=[];for(const l of[.25,.5,.75,1,1.5,2,3])SZ.push(['レバ'+l+'倍固定',l]);for(const g of[.1,.15,.2,.3,.4,.6])SZ.push([`荒れ具合で調整(目標${g*100}%)`,i=>Math.min(2,g/v[i]),g]);
  const rows=[];for(const tr of[.05,.08,.1,.12,.15,.2])for(const side of[0,1]){const T=close({F:200,S:800,tr,side});for(const z of SZ)rows.push({tr,side,z,o:sim(K,ix,T,z[1],A,B),n:sim(K,ix,T,z[1],B,end)})}
  const line=r=>`SL${r.tr*100}% ${r.side?'LONGだけ':'両方'} ${r.z[0]}: 〜2024年 年${pc(r.o.yr)} 最大減${pc(-r.o.dd)} ｜ 直近2年 5万円→${yen(r.n.eq)} 年${pc(r.n.yr)} 最大減${pc(-r.n.dd)} プラスの月${r.n.mo.filter(x=>x>1).length}/${r.n.mo.length} 最高の月×${Math.max(...r.n.mo).toFixed(2)} ${r.n.n}回`;
  L.push(`答え合わせ ${new Date(B).toISOString().slice(0,10)}〜${new Date(end).toISOString().slice(0,10)}`);
  for(const cap of[.1,.15,.2,.3,.4,.5]){const c=rows.filter(r=>r.o.dd<=cap).sort((a,b)=>b.o.yr-a.o.yr);L.push(`■ 昔の期間で最大減${cap*100}%以内、いちばん増えたもの`);c.slice(0,2).forEach(r=>L.push('  '+line(r)))}
  L.push('■ 今の設定（SL10%・両方）');rows.filter(r=>r.tr===.1&&!r.side).forEach(r=>L.push('  '+line(r)));
  /* hindsight: the best anything here did in the last 2 years, picked AFTER seeing them */
  let best=null,mx=0,six=0,tot=0,all=0;for(const[F,S]of[[12,48],[24,96],[50,200],[100,400],[200,800]])for(const tr of[.01,.02,.03,.05,.08,.1,.15,.2])for(const side of[0,1]){const p={F,S,tr,side},T=close(p);for(const lev of[1,2,3,5,10,20,40]){const c=sim(K,ix,T,lev,B,end),m=sim(K,ix,T,lev,B,end,true);all++;const g=m.mo.filter(x=>x>=6).length;six+=g;tot+=m.mo.length;mx=Math.max(mx,g);if(!best||c.eq>best.c.eq)best={p,lev,c}}}
  L.push(`■ 後出し（直近2年を見てから一番良いのを選ぶ。${all}通り、レバ1〜40倍）`,`  最高: ${JSON.stringify(best.p)} レバ${best.lev}倍 5万円→${yen(best.c.eq)} 最大減${pc(-best.c.dd)}`,`  1か月で6倍になった月 ${six}/${tot}、1つの設定での最多 ${mx}か月/25`);
  L.push(`■ 毎月6倍を24か月: 5万円→${(5e4*6**24).toExponential(2)}円`);
  fs.writeFileSync('research/size.txt',L.join('\n'));console.log(L.join('\n'))})();
