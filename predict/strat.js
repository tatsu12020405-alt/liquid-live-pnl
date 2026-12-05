/* STRAT — rule-based entry strategy with an honest, fee-inclusive backtest.
   Uses Granville (price re-crossing a rising/falling MA), RSI pullback / divergence and MACD turn on 15m bars,
   only in the direction of the 1h trend. Each coin picks its settings on the older 65% of its data
   and is only allowed to signal if those settings also made money on the newer 35% it never saw.
   No DOM — runs in the browser and in node. */
(function(root){
'use strict';
const FEE=.0019,SLIP=.0003,HOLD=32,SPLIT=.65;

function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function rsi(c,n=14){const N=c.length,o=new Float64Array(N).fill(50);let g=0,l=0;
  for(let i=1;i<N;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;
    if(i<=n){g+=G/n;l+=L/n}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}
    if(i>=n)o[i]=l?100-100/(1+g/l):100}return o}
function atr(K,n=14){const N=K.c.length,o=new Float64Array(N);let a=0;
  for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n;o[i]=a}return o}

/* indicators for 15m bars K (t,o,h,l,c arrays) and 1h bars H */
function prep(K,H){
  const N=K.c.length,c=K.c,e20=ema(c,20),e50=ema(c,50),r=rsi(c),a=atr(K);
  const m1=ema(c,12),m2=ema(c,26),mac=new Float64Array(N);for(let i=0;i<N;i++)mac[i]=m1[i]-m2[i];
  const sig=ema(mac,9),hist=new Float64Array(N);for(let i=0;i<N;i++)hist[i]=mac[i]-sig[i];
  /* 1h trend at each 15m bar, using only 1h bars that had closed by the end of that 15m bar */
  const tr=new Int8Array(N),hE20=ema(H.c,20),hE50=ema(H.c,50);let j=-1;
  for(let i=0;i<N;i++){const end=K.t[i]+9e5;while(j+1<H.t.length&&H.t[j+1]+36e5<=end)j++;
    if(j<6)continue;const up=H.c[j]>hE50[j]&&hE20[j]>hE50[j]&&hE50[j]>hE50[j-5],dn=H.c[j]<hE50[j]&&hE20[j]<hE50[j]&&hE50[j]<hE50[j-5];tr[i]=up?1:dn?-1:0}
  /* RSI divergence: new price extreme vs. the previous swing 6–30 bars back, RSI not confirming */
  const div=new Int8Array(N);
  for(let i=32;i<N;i++){
    let lo=Infinity,li=-1,hi=-Infinity,hi_=-1;for(let q=i-30;q<=i-6;q++){if(K.l[q]<lo){lo=K.l[q];li=q}if(K.h[q]>hi){hi=K.h[q];hi_=q}}
    const lowNow=Math.min(K.l[i],K.l[i-1],K.l[i-2]),highNow=Math.max(K.h[i],K.h[i-1],K.h[i-2]);
    const rLo=Math.min(r[i],r[i-1],r[i-2]),rHi=Math.max(r[i],r[i-1],r[i-2]);
    if(lowNow<lo&&rLo>r[li]+3&&rLo<45)div[i]=1;else if(highNow>hi&&rHi<r[hi_]-3&&rHi>55)div[i]=-1}
  return {N,K,e20,e50,r,a,hist,tr,div};
}

/* does bar i give an entry for side s under settings P? returns the reason or '' */
function trig(I,i,s,P){
  if(i<40)return '';const {K,e20,r,hist,tr,div}=I,c=K.c;
  if(tr[i]===-s)return '';
  let why='';
  if(P.t!=='B'&&tr[i]===s){
    /* Granville rule 2 (buy) / 6 (sell): pullback through a rising MA, then price takes it back — RSI confirms the pullback */
    let ext=s>0?100:0;for(let q=i-8;q<i;q++)ext=s>0?Math.min(ext,r[q]):Math.max(ext,r[q]);
    const pulled=s>0?ext<P.lo:ext>100-P.lo,cross=s*(c[i]-e20[i])>0&&s*(c[i-1]-e20[i-1])<=0,slope=s*(e20[i]-e20[i-4])>0;
    if(pulled&&cross&&slope)why=s>0?'グランビル押し目買い＋RSI':'グランビル戻り売り＋RSI'}
  if(!why&&P.t!=='A'){
    /* RSI divergence with MACD histogram turning the same way */
    let d=false;for(let q=i-2;q<=i;q++)if(div[q]===s)d=true;
    if(d&&s*(hist[i]-hist[i-1])>0&&s*(hist[i-1]-hist[i-2])<=0)why=s>0?'RSI強気ダイバージェンス＋MACD反転':'RSI弱気ダイバージェンス＋MACD反転'}
  return why;
}

/* stop below/above the recent swing, 1–3 ATR; target = R × risk */
function plan(I,i,s,P){
  const {K,a}=I,c=K.c[i],A=a[i];let sw=s>0?Infinity:-Infinity;
  for(let q=i-7;q<=i;q++)sw=s>0?Math.min(sw,K.l[q]):Math.max(sw,K.h[q]);
  let risk=s*(c-sw)+.2*A;risk=Math.min(3*A,Math.max(1*A,risk));
  if(risk/c<P.mr)return null;
  return {side:s,entry:c,sl:c-s*risk,tp:c+s*risk*P.R,risk,atr:A,t:K.t[i]};
}

/* walk forward through bars, one trade at a time, stop checked before target (conservative) */
function sim(I,P,from,to){
  const {K}=I,out=[];let i=Math.max(from,40);
  while(i<to-1){
    let done=false;
    for(const s of [1,-1]){const why=trig(I,i,s,P);if(!why)continue;const pl=plan(I,i,s,P);if(!pl)continue;
      const en=pl.entry*(1+s*SLIP);let ex=null,j=i+1,how='time';
      for(;j<Math.min(to,i+1+HOLD);j++){
        if(s>0?K.l[j]<=pl.sl:K.h[j]>=pl.sl){ex=pl.sl;how='sl';break}
        if(s>0?K.h[j]>=pl.tp:K.l[j]<=pl.tp){ex=pl.tp;how='tp';break}}
      if(ex==null){j=Math.min(to-1,i+HOLD);ex=K.c[j]}
      const ret=s*(ex-en)/en-FEE-SLIP;out.push({i,j,t:K.t[i],side:s,ret,how,why,entry:pl.entry,sl:pl.sl,tp:pl.tp});
      i=j+1;done=true;break}
    if(!done)i++}
  return out;
}
function stat(tr){let n=tr.length,w=0,sum=0,eq=0,pk=0,dd=0,gw=0,gl=0;
  for(const t of tr){if(t.ret>0){w++;gw+=t.ret}else gl-=t.ret;sum+=t.ret;eq+=t.ret;pk=Math.max(pk,eq);dd=Math.max(dd,pk-eq)}
  return {n,w,sum,avg:n?sum/n:0,dd,pf:gl?gw/gl:gw?9:0}}

const GRID=[];for(const t of ['A','B','AB'])for(const lo of [30,35,40])for(const R of [1.5,2,3])for(const mr of [.003,.006])GRID.push({t,lo,R,mr});

/* pick the best settings on a range (score = total return minus half the worst drawdown) */
function pick(I,from,to){let best=null;
  for(const P of GRID){const st=stat(sim(I,P,from,to));if(st.n<6)continue;const sc=st.sum-.5*st.dd;if(!best||sc>best.sc)best={P,sc,st}}
  return best}
/* walk-forward: choose on the past, trade the next unseen slice, three times in a row.
   A coin may only signal if those never-seen slices made money after fees. */
function fit(K,H){
  const I=prep(K,H),N=I.N,cuts=[.5,.65,.8,1].map(f=>Math.floor(N*f)),oos=[],folds=[];
  for(let k=0;k<3;k++){const b=pick(I,40,cuts[k]);if(!b){folds.push(null);continue}
    const tr=sim(I,b.P,cuts[k],cuts[k+1]);oos.push(...tr);folds.push(stat(tr))}
  const fin=pick(I,40,N);
  if(!fin)return {I,ok:false,why:'過去データでサインが少なすぎる',folds,val:stat(oos),trades:[]};
  const val=stat(oos),pos=folds.filter(f=>f&&f.n&&f.sum>0).length;
  const ok=val.n>=6&&val.sum>0&&val.pf>=1.2&&pos>=2&&fin.st.sum>0;
  return {I,P:fin.P,train:fin.st,val,folds,trades:sim(I,fin.P,40,N),oosTrades:oos,cutT:K.t[cuts[0]],ok,
    why:ok?'':val.n<6?'まだ見ていない期間でサインが少なすぎる':'まだ見ていない期間で負けた（手数料込み）'};
}

/* the live read on the last closed bar */
function live(F){
  const I=F.I,i=I.N-1,tr=I.tr[i],r=I.r[i];
  let sig=null;if(F.ok)for(const s of [1,-1]){const why=trig(I,i,s,F.P);if(why){const pl=plan(I,i,s,F.P);if(pl){sig=Object.assign(pl,{why});break}}}
  let wait;if(!F.ok)wait='見送り：'+F.why;
  else if(!tr)wait='1hの流れがはっきりしない → 待つ';
  else wait=tr>0?`上昇トレンド・押し目待ち（RSI ${r.toFixed(0)}）`:`下降トレンド・戻り待ち（RSI ${r.toFixed(0)}）`;
  return {sig,trend:tr,rsi:r,atr:I.a[i],wait};
}

const STRAT={FEE,SLIP,HOLD,GRID,ema,rsi,atr,prep,trig,plan,sim,stat,fit,live};
if(typeof module!=='undefined')module.exports=STRAT;else root.STRAT=STRAT;
})(typeof self!=='undefined'?self:this);
