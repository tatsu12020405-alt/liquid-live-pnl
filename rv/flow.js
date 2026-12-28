/* FLOW — BTCの大きな流れに乗る合図（1時間足）。サイトと通知サーバーと検証が同じこのファイルを使う。
   ・入る：EMA200 が EMA800 を上に抜けたら LONG、下に抜けたら SHORT（1時間足の確定で判断）
   ・SL：一番良かった値から tr（割合）だけ離して追いかける。有利な向きにしか動かさない
   ・決済：SLに届いたとき、または線が逆に交差したとき。どちらも成行
   ・SLで出たあと流れが同じまま前の一番良い値を終値で超えたら、もう一度入る
   ・大きさ：元手 × (目標20% ÷ 直近30日の値動きの荒さ)、上限2倍。入るときに決めて途中で変えない（research/size.js）
   表示と通知だけ。発注はしない。 */
(function(root){
'use strict';
const H=36e5,VT=.2,MAXL=2;
/* v2 = sum of the last 720 hourly squared log returns */
const sizeOf=v2=>Math.min(MAXL,VT/Math.sqrt(Math.max(1e-9,v2)/720*8766));
/* walks closed 1h bars. p={F,S,tr,side:0 both | 1 LONG only}. returns finished trades and the state after the last bar */
function replay(K,p,from){const c=K.c,n=c.length,kf=2/(p.F+1),ks=2/(p.S+1);let f=c[0],s=c[0],pos=null,pd=0,again=null;const T=[],w=from==null?1000:from;let v2=0;const r2=i=>Math.log(c[i]/c[i-1])**2;
  for(let i=1;i<n;i++){f=c[i]*kf+f*(1-kf);s=c[i]*ks+s*(1-ks);v2+=r2(i);if(i>720)v2-=r2(i-720);const dir=f>s?1:-1;if(i<w){pd=dir;continue}
    if(pos){const d=pos.d;let out=null,how='';
      if(d>0?K.l[i]<=pos.sl:K.h[i]>=pos.sl){out=d>0?Math.min(K.o[i],pos.sl):Math.max(K.o[i],pos.sl);how='SLに届いた';again={d,px:pos.best}}
      else if(dir!==d){out=c[i];how='大きな流れが逆になった'}
      if(out!=null){T.push({t:pos.t,d,en:pos.en,sl0:pos.sl0,out,at:K.t[i],how,ret:d*(out-pos.en)/pos.en,bars:i-pos.i});pos=null}
      else{pos.best=d>0?Math.max(pos.best,K.h[i]):Math.min(pos.best,K.l[i]);const x=pos.best*(1-d*p.tr);if(d>0?x>pos.sl:x<pos.sl){pos.prev=pos.sl;pos.sl=x;pos.slAt=K.t[i]}pos.path.push([K.t[i],pos.sl])}}
    const cross=dir!==pd;if(cross&&again&&again.d!==dir)again=null;
    if(!pos&&(dir>0||p.side!==1)&&(cross||(again&&again.d===dir&&(dir>0?c[i]>again.px:c[i]<again.px)))){const sl=c[i]*(1-dir*p.tr);pos={t:K.t[i],i,d:dir,en:c[i],sl,sl0:sl,best:c[i],slAt:K.t[i],re:!cross,size:sizeOf(v2),path:[[K.t[i],sl]]};again=null}
    pd=dir}
  return {trades:T,pos,dir:f>s?1:-1,size:sizeOf(v2),fast:f,slow:s,again,t:K.t[n-1],close:c[n-1]}}
/* has the bar that is still forming already touched the stop? */
function hit(pos,bar){return !!(pos&&bar&&(pos.d>0?bar.l<=pos.sl:bar.h>=pos.sl))}
/* how many whole 1% steps the stop has moved since entry (one notification per step) */
function step(pos){return Math.max(0,Math.floor(pos.d*Math.log(pos.sl/pos.sl0)/.01+1e-9))}
const FLOW={replay,H,P:{F:200,S:800,tr:.1,side:0},hit,step};
if(typeof module!=='undefined')module.exports=FLOW;else root.FLOW=FLOW;
})(typeof self!=='undefined'?self:this);
