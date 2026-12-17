/* OUT — 相場の見通し（勝ち負けではなく「この先どう動きやすいか」を、10年の実データの数字で言う）
   今の状態を5つの物差しで分類する：
     ①直近1時間の動き（ATRで何本分・上下）②RSI ③出来高（直近3本÷50本平均）④15分足相当の流れ ⑤20MAからの離れ具合
   それぞれの状態のあとに、実際に何が起きたかを10年分数えておく：
     ・急反転：30分以内に、直近1時間の向きと逆へ1.5ATR以上跳ねた
     ・継続：4時間後も、同じ向きに2ATR以上進んでいた
     ・上下：30分後／4時間後に上だったか
   勉強用の月で表を作り、答え合わせ用の月で「言った確率どおりに起きたか」を確かめる。 */
(function(root){
'use strict';
function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function prep(K){const N=K.c.length,c=K.c,A=new Float64Array(N),R=new Float64Array(N).fill(50),va=new Float64Array(N);
  let a=0,g=0,l=0,sv=0;for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-c[i-1]),Math.abs(K.l[i]-c[i-1])):K.h[i]-K.l[i];a=i<14?(a*i+tr)/(i+1):(a*13+tr)/14;A[i]=a;
    if(i){const d=c[i]-c[i-1];g=i<=14?g+Math.max(d,0)/14:(g*13+Math.max(d,0))/14;l=i<=14?l+Math.max(-d,0)/14:(l*13+Math.max(-d,0))/14;if(i>=14)R[i]=l===0?100:100-100/(1+g/l)}
    const v=K.v?K.v[i]:1;sv+=v;if(i>=50)sv-=K.v?K.v[i-50]:1;va[i]=i>=49?sv/50:NaN}
  return {A,R,va,e20:ema(c,20),e60:ema(c,60),e150:ema(c,150)}}
const B1=[-4,-2,-.5,.5,2,4];/* 1h move in ATR → 7 buckets */
const bk=(x,cuts)=>{let k=0;while(k<cuts.length&&x>=cuts[k])k++;return k};
/* state of bar i (needs i ≥ 150) */
function state(K,P,i){const a=P.A[i]||1e-12,c=K.c,mv=(c[i]-c[i-12])/a,d=mv>=.5?1:mv<=-.5?-1:0;
  const v3=K.v?(K.v[i]+K.v[i-1]+K.v[i-2])/3/(P.va[i]||1):1,dist=(c[i]-P.e20[i])/a;
  const key=[bk(mv,B1),bk(P.R[i],[25,40,60,75]),bk(v3,[1,2]),P.e60[i]>P.e150[i]?1:0,bk(Math.abs(dist),[1,2])].join('');
  return {key,d,mv,rsi:P.R[i],v3,dist,a}}
/* what happened after bar i */
function events(K,P,i,d){const a=P.A[i]||1e-12,c=K.c[i];
  let maxUp=0,maxDn=0;for(let k=1;k<=6;k++){maxUp=Math.max(maxUp,K.h[i+k]-c);maxDn=Math.max(maxDn,c-K.l[i+k])}
  const against=d>0?maxDn:d<0?maxUp:Math.max(maxUp,maxDn);
  return {rev:against>=1.5*a?1:0,cont:d?(d*(K.c[i+48]-c)>=2*a?1:0):0,up30:K.c[i+6]>c?1:0,up4:K.c[i+48]>c?1:0}}
/* build the table from study series */
function build(Ks,step){step=step||3;const T={},base={n:0,rev:0,cont:0,nd:0,up30:0,up4:0};
  for(const K of Ks){const P=prep(K),N=K.c.length;for(let i=160;i<N-49;i+=step){const s=state(K,P,i),e=events(K,P,i,s.d);
    const x=T[s.key]||(T[s.key]={n:0,rev:0,cont:0,nd:0,up30:0,up4:0});x.n++;x.rev+=e.rev;x.up30+=e.up30;x.up4+=e.up4;if(s.d){x.nd++;x.cont+=e.cont}
    base.n++;base.rev+=e.rev;base.up30+=e.up30;base.up4+=e.up4;if(s.d){base.nd++;base.cont+=e.cont}}}
  /* shrink small cells toward the overall rate */
  const B={rev:base.rev/base.n,cont:base.cont/Math.max(1,base.nd),up30:base.up30/base.n,up4:base.up4/base.n},a=100,out={};
  for(const k in T){const x=T[k];if(x.n<150)continue;out[k]={n:x.n,rev:(x.rev+a*B.rev)/(x.n+a),cont:(x.cont+a*B.cont)/(x.nd+a),up30:(x.up30+a*B.up30)/(x.n+a),up4:(x.up4+a*B.up4)/(x.n+a)}}
  return {base:B,cells:out}}
/* check on unseen series: for each event, bin the predicted probability and compare with what really happened */
function check(table,Ks,step){step=step||3;const ev=['rev','cont','up30','up4'],bins={};for(const e of ev)bins[e]=Array.from({length:10},()=>({n:0,p:0,hit:0}));const brier={};for(const e of ev)brier[e]={m:0,b:0,n:0};
  for(const K of Ks){const P=prep(K),N=K.c.length;for(let i=160;i<N-49;i+=step){const s=state(K,P,i),c=table.cells[s.key];if(!c)continue;const r=events(K,P,i,s.d);
    for(const e of ev){if(e==='cont'&&!s.d)continue;const p=c[e],y=r[e],bi=Math.min(9,Math.floor(p*10));bins[e][bi].n++;bins[e][bi].p+=p;bins[e][bi].hit+=y;
      brier[e].m+=(p-y)**2;brier[e].b+=(table.base[e]-y)**2;brier[e].n++}}}
  const res={};for(const e of ev){const b=brier[e];res[e]={skill:b.n?1-b.m/b.b:0,n:b.n,bins:bins[e].filter(x=>x.n>=50).map(x=>({n:x.n,pred:x.p/x.n,real:x.hit/x.n}))}}return res}
/* what to say now */
function read(table,K){if(!table||!K||K.c.length<170)return null;const P=prep(K),i=K.c.length-1,s=state(K,P,i),c=table.cells[s.key];if(!c)return {s,c:null};return {s,c,base:table.base}}
const OUT={prep,state,events,build,check,read};
if(typeof module!=='undefined')module.exports=OUT;else root.OUT=OUT;
})(typeof self!=='undefined'?self:this);
