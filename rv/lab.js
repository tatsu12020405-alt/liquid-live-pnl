/* LAB — どの技法で入り、どう逃げるのが一番いいかを、本物の過去データで比べて選ぶ。
   ・入る技法（8種）× 逃げ方（4種）× 時間足 をすべて手数料込みで売買シミュレーション
   ・データを時間順に4つに分け、前半2つで「どれが一番か」を選び、後半2つ（選ぶときに見ていない期間）で本当に勝てるか確かめる
   ・後半でも勝てた組み合わせだけを「採用」する。なければ採用なし（＝入らない）
   判定は確定した足だけ。DOMなし（ブラウザとnodeで動く）。RV（rv/reversal.js）があれば反転スコアの技法も使う。 */
(function(root){
'use strict';
const RVm=root.RV||(typeof require!=='undefined'?require('./reversal.js'):null);

const ENTRIES={
  macd:'MACDクロス（流れの向きだけ）',
  rv2:'反転アラート（オレンジ以上）',
  rv3:'反転アラート（赤）',
  granville:'グランビル（押し目買い・戻り売り）',
  rsi:'RSI 30/70からの戻り',
  breakout:'高値・安値ブレイク（20本）',
  confluence:'流れ＋MACD＋RSIがそろう',
  pivot:'ピボットで反発＋ロウソク足',
};
const EXITS={
  atr:'損切り1.5ATR・利確2.5ATR',
  trail:'トレール（最高値から2.5ATR戻ったら）',
  opp:'逆の合図まで持つ（損切り2ATR）',
  time:'12本で手じまい（損切り2ATR）',
};

function sma(a,n){const o=new Float64Array(a.length).fill(NaN);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=n)s-=a[i-n];if(i>=n-1)o[i]=s/n}return o}
function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function rsi(c,n=14){const N=c.length,o=new Float64Array(N).fill(50);let g=0,l=0;for(let i=1;i<N;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;if(i<=n){g+=G/n;l+=L/n}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}if(i>=n)o[i]=l?100-100/(1+g/l):100}return o}
function atr(K,n=14){const N=K.c.length,o=new Float64Array(N);let a=0;for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n;o[i]=a}return o}

function indicators(K){const c=K.c,N=c.length,f=ema(c,12),s=ema(c,26),m=new Float64Array(N);for(let i=0;i<N;i++)m[i]=f[i]-s[i];
  const sg=ema(m,9),I={K,N,ma20:sma(c,20),ma50:sma(c,50),m,sg,r:rsi(c),a:atr(K),up:new Float64Array(N),dn:new Float64Array(N),lvU:new Int8Array(N),lvD:new Int8Array(N),pv:null};
  if(RVm){const R=RVm.scan(K,{});for(const x of R.list){if(x.dir>0){I.up[x.i]=x.score;I.lvU[x.i]=x.level}else{I.dn[x.i]=x.score;I.lvD[x.i]=x.level}}I.pv=R.I.pv}
  return I}

/* the entry signal on closed bar i: +1 long, -1 short, 0 none */
function signal(I,name,i){const {K,ma20,ma50,m,sg,r,a}=I,c=K.c,h=K.h,l=K.l,o=K.o;if(i<55)return 0;const tr=ma20[i]>ma50[i]?1:-1;
  switch(name){
    case 'macd':{const x=(m[i]-sg[i])>0,p=(m[i-1]-sg[i-1])>0;if(x&&!p&&tr>0)return 1;if(!x&&p&&tr<0)return -1;return 0}
    case 'rv2':{if(I.lvU[i]>=2&&I.up[i]>I.dn[i])return 1;if(I.lvD[i]>=2&&I.dn[i]>I.up[i])return -1;return 0}
    case 'rv3':{if(I.lvU[i]>=3&&I.up[i]>I.dn[i])return 1;if(I.lvD[i]>=3&&I.dn[i]>I.up[i])return -1;return 0}
    case 'granville':{const upM=ma20[i]>ma20[i-5],dnM=ma20[i]<ma20[i-5];
      if(tr>0&&upM&&l[i]<=ma20[i]&&c[i]>ma20[i]&&c[i]>o[i])return 1;if(tr<0&&dnM&&h[i]>=ma20[i]&&c[i]<ma20[i]&&c[i]<o[i])return -1;return 0}
    case 'rsi':{if(r[i-1]<=30&&r[i]>30)return 1;if(r[i-1]>=70&&r[i]<70)return -1;return 0}
    case 'breakout':{let hh=-Infinity,ll=Infinity;for(let q=i-20;q<i;q++){if(h[q]>hh)hh=h[q];if(l[q]<ll)ll=l[q]}if(c[i]>hh)return 1;if(c[i]<ll)return -1;return 0}
    case 'confluence':{const ok=d=>d*(ma20[i]-ma50[i])>0&&d*(m[i]-sg[i])>0&&d*(r[i]-50)>0&&d*(c[i]-ma20[i])>0,okp=d=>d*(ma20[i-1]-ma50[i-1])>0&&d*(m[i-1]-sg[i-1])>0&&d*(r[i-1]-50)>0&&d*(c[i-1]-ma20[i-1])>0;
      if(ok(1)&&!okp(1))return 1;if(ok(-1)&&!okp(-1))return -1;return 0}
    case 'pivot':{const P=I.pv&&I.pv[i];if(!P)return 0;const A=a[i];
      for(const x of [P.S1,P.S2,P.S3])if(l[i]<=x+.2*A&&l[i]>=x-1.5*A&&c[i]>x&&c[i]>o[i]&&(Math.min(o[i],c[i])-l[i])>=Math.abs(c[i]-o[i]))return 1;
      for(const x of [P.R1,P.R2,P.R3])if(h[i]>=x-.2*A&&h[i]<=x+1.5*A&&c[i]<x&&c[i]<o[i]&&(h[i]-Math.max(o[i],c[i]))>=Math.abs(c[i]-o[i]))return -1;return 0}}
  return 0}

/* one position at a time; enter at the close of the signal bar; the stop is checked before the target inside a bar (conservative) */
function sim(I,entry,exit,from,to,fee){const {K,a}=I,N=Math.min(to,K.c.length),out=[];let i=Math.max(from,56);
  while(i<N-1){const d=signal(I,entry,i);if(!d){i++;continue}
    const en=K.c[i],A=a[i];let sl,tp=null,maxB,trail=exit==='trail',ext=en;
    if(exit==='atr'){sl=en-d*1.5*A;tp=en+d*2.5*A;maxB=48}else if(exit==='trail'){sl=en-d*2.5*A;maxB=300}else if(exit==='opp'){sl=en-d*2*A;maxB=300}else{sl=en-d*2*A;maxB=12}
    let j=i+1,px=null;
    for(;j<N&&j<=i+maxB;j++){
      if(d>0?K.l[j]<=sl:K.h[j]>=sl){px=d>0?Math.min(sl,K.o[j]):Math.max(sl,K.o[j]);break}
      if(tp!=null&&(d>0?K.h[j]>=tp:K.l[j]<=tp)){px=tp;break}
      if(exit==='opp'&&signal(I,entry,j)===-d){px=K.c[j];break}
      if(trail){ext=d>0?Math.max(ext,K.h[j]):Math.min(ext,K.l[j]);const ns=ext-d*2.5*a[j];sl=d>0?Math.max(sl,ns):Math.min(sl,ns)}}
    if(px==null){j=Math.min(N-1,i+maxB);px=K.c[j]}
    out.push({i,j,t:K.t[i],dir:d,ret:d*(px-en)/en-fee});i=j+1}
  return out}
function stats(tr){let n=tr.length,w=0,sum=0,gw=0,gl=0,eq=0,pk=0,dd=0;for(const t of tr){sum+=t.ret;if(t.ret>0){w++;gw+=t.ret}else gl-=t.ret;eq+=t.ret;pk=Math.max(pk,eq);dd=Math.max(dd,pk-eq)}
  const avg=n?sum/n:0;let v=0;for(const t of tr)v+=(t.ret-avg)**2;const sd=n>1?Math.sqrt(v/(n-1)):0,tstat=sd?avg/(sd/Math.sqrt(n)):0;
  return {n,w,win:n?w/n:0,sum,avg,pf:gl?gw/gl:(gw?9:0),dd,tstat}}

/* compare everything on one series. Folds 1–2 choose, folds 3–4 check. */
function evaluate(K,opt){opt=opt||{};const fee=opt.fee!=null?opt.fee:.0021,I=indicators(K),N=K.c.length,f=[56,Math.floor(N*.25),Math.floor(N*.5),Math.floor(N*.75),N],rows=[];
  const t24=K.t[N-1]-864e5;
  for(const e in ENTRIES){if((e==='rv2'||e==='rv3'||e==='pivot')&&!RVm)continue;
    for(const x in EXITS){const all=sim(I,e,x,56,N,fee),part=k=>all.filter(t=>t.i>=f[k]&&t.i<f[k+1]);
      const sel=stats(part(0).concat(part(1))),v3=stats(part(2)),v4=stats(part(3)),val=stats(part(2).concat(part(3))),last=stats(all.filter(t=>t.t>=t24));
      rows.push({entry:e,exit:x,sel,val,v3,v4,last,all:stats(all)})}}
  /* choose on the selection half only (score = total return, punished for drawdown; at least 8 trades) */
  const ok=rows.filter(r=>r.sel.n>=8).sort((p,q)=>(q.sel.sum-.5*q.sel.dd)-(p.sel.sum-.5*p.sel.dd));
  const pick=ok[0]||null,pass=r=>r&&r.sel.sum>0&&r.val.n>=15&&r.val.sum>0&&r.val.pf>=1.25&&r.val.tstat>=1.7&&r.v3.sum>0&&r.v4.sum>0;
  return {rows,pick,adopted:pass(pick)?pick:null,bars:N,from:K.t[0],to:K.t[N-1],splitT:K.t[f[2]],fee}}

/* run on several timeframes and pick across them (still by the selection half only) */
function evaluateAll(series,opt){const res={};let best=null;
  for(const tf in series){const r=evaluate(series[tf],opt);res[tf]=r;const p=r.pick;if(p){const sc=p.sel.sum-.5*p.sel.dd;if(!best||sc>best.sc)best={tf,sc,row:p,adopted:!!r.adopted}}}
  return {res,best,adopted:best&&best.adopted?{tf:best.tf,entry:best.row.entry,exit:best.row.exit,val:best.row.val,last:best.row.last}:null}}

/* live read for an adopted rule on the latest closed bar */
function liveSignal(K,entry){const I=indicators(K),i=K.c.length-1;return {dir:signal(I,entry,i),atr:I.a[i],t:K.t[i]}}
/* where to get out for a position under the adopted exit (uses bars since the position started, or the last 20) */
function exitLine(K,exit,dir,entryPx,since){const a=atr(K),N=K.c.length,A=a[N-1];let from=N-20;if(since){for(let i=N-1;i>=0;i--)if(K.t[i]<since){from=i+1;break}}from=Math.max(0,Math.min(N-1,from));
  if(exit==='trail'){let ext=dir>0?-Infinity:Infinity;for(let i=from;i<N;i++)ext=dir>0?Math.max(ext,K.h[i]):Math.min(ext,K.l[i]);const line=ext-dir*2.5*A;return dir>0?Math.max(line,entryPx-2.5*A):Math.min(line,entryPx+2.5*A)}
  if(exit==='atr')return entryPx-dir*1.5*A;return entryPx-dir*2*A}

const LAB={ENTRIES,EXITS,indicators,signal,sim,stats,evaluate,evaluateAll,liveSignal,exitLine};
if(typeof module!=='undefined')module.exports=LAB;else root.LAB=LAB;
})(typeof self!=='undefined'?self:this);
