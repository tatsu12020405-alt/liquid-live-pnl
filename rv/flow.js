/* FLOW — BTCの長めの流れに乗る合図（1時間足）。サイトと通知サーバーと検証が同じこのファイルを使う。
   ・流れ：EMA(F) と EMA(S) の上下。上なら LONG だけ、下なら SHORT だけ探す
   ・入る：流れの向きに、直近 N 時間の高値（安値）を1時間足の終値で抜けたとき
   ・SL：入った値から k×ATR。値が進むたびに「一番良かった値 − k×ATR」へ追いかける。戻すことはない
   ・決済：SLに届いたとき、または流れが逆になったとき。どちらも成行
   表示と通知だけ。発注はしない。 */
(function(root){
'use strict';
const H=36e5;
/* walks closed 1h bars and returns every trade plus the state after the last bar. p={F,S,N,k,side:0 both | 1 long only} */
function replay(K,p,from){const c=K.c,n=c.length,kf=2/(p.F+1),ks=2/(p.S+1);let f=c[0],s=c[0],a=0,pos=null;const T=[],w=from==null?Math.min(1000,p.S+200):from;
  for(let i=1;i<n;i++){f=c[i]*kf+f*(1-kf);s=c[i]*ks+s*(1-ks);const tr=Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-c[i-1]),Math.abs(K.l[i]-c[i-1]));a=i<24?(a*(i-1)+tr)/i:(a*23+tr)/24;
    if(i<w)continue;const dir=f>s?1:-1;
    if(pos){const d=pos.d;let out=null,how='';
      if(d>0?K.l[i]<=pos.sl:K.h[i]>=pos.sl){out=d>0?Math.min(K.o[i],pos.sl):Math.max(K.o[i],pos.sl);how='SLに届いた'}
      else if(dir!==d){out=c[i];how='大きな流れが逆になった'}
      if(out!=null){T.push({t:pos.t,d,en:pos.en,sl0:pos.sl0,out,at:K.t[i],how,ret:d*(out-pos.en)/pos.en,bars:i-pos.i});pos=null}
      else{pos.best=d>0?Math.max(pos.best,K.h[i]):Math.min(pos.best,K.l[i]);const x=pos.best-d*p.k*a;if(d>0?x>pos.sl:x<pos.sl){pos.sl=x;pos.slAt=K.t[i]}continue}}
    if(p.side===1&&dir<0)continue;let hi=-1e18,lo=1e18;for(let j=i-p.N;j<i;j++){if(K.h[j]>hi)hi=K.h[j];if(K.l[j]<lo)lo=K.l[j]}
    if(dir>0?c[i]>hi:c[i]<lo){const sl=c[i]-dir*p.k*a;pos={t:K.t[i],i,d:dir,en:c[i],sl,sl0:sl,best:c[i],slAt:K.t[i]}}}
  let hi=-1e18,lo=1e18;for(let j=Math.max(0,n-p.N);j<n;j++){hi=Math.max(hi,K.h[j]);lo=Math.min(lo,K.l[j])}
  return {trades:T,pos,dir:f>s?1:-1,atr:a,hi,lo,t:K.t[n-1],close:c[n-1]}}
const FLOW={replay,H,P:{F:200,S:800,N:48,k:4,side:0}};
if(typeof module!=='undefined')module.exports=FLOW;else root.FLOW=FLOW;
})(typeof self!=='undefined'?self:this);
