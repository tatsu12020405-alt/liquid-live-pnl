/* SIMPLE — はるちゃんの技法（グランビル・RSI・MACD・ピボット・ロウソク足）と予測市場だけで決める。
   ・確定した5分足で、6つの合図がそれぞれ「買い」「売り」「なし」のどれかを出す
   ・直近3本（15分）で買いが3つ以上そろって売りが0なら LONG、逆なら SHORT
   ・反発アラーム：直近1時間で大きく下げた（上げた）あとに、逆向きの合図が2つ以上 → 「反発（上／下）に注意」
   ・持っているポジションと逆の LONG/SHORT か反発アラームが出たら「逃げる」
   表示と通知だけ。発注はしない。 */
(function(root){
'use strict';
const NAMES=['グランビル','RSI','MACD','ピボット','ロウソク足','予測市場'];
function sma(c,n,i){let s=0;for(let k=i-n+1;k<=i;k++)s+=c[k];return s/n}
function emaArr(c,n){const o=new Array(c.length),k=2/(n+1);let e=c[0];for(let i=0;i<c.length;i++){e=i?c[i]*k+e*(1-k):c[i];o[i]=e}return o}
function rsiArr(c,n){const o=new Array(c.length).fill(50);let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],u=Math.max(d,0),w=Math.max(-d,0);if(i<=n){g+=u/n;l+=w/n}else{g=(g*(n-1)+u)/n;l=(l*(n-1)+w)/n}if(i>=n)o[i]=l===0?100:100-100/(1+g/l)}return o}
function atr(K,i,n){let s=0;for(let k=i-n+1;k<=i;k++)s+=Math.max(K.h[k]-K.l[k],Math.abs(K.h[k]-K.c[k-1]),Math.abs(K.l[k]-K.c[k-1]));return s/n}
/* classic daily pivots from the previous UTC day */
function pivots(K,i){const day=Math.floor(K.t[i]/864e5);let H=-1e18,L=1e18,C=null,seen=false;
  for(let k=i;k>=0;k--){const d=Math.floor(K.t[k]/864e5);if(d===day)continue;if(d<day-1)break;seen=true;if(C===null)C=K.c[k];H=Math.max(H,K.h[k]);L=Math.min(L,K.l[k])}
  if(!seen)return null;const P=(H+L+C)/3;return {P,R1:2*P-L,S1:2*P-H,R2:P+(H-L),S2:P-(H-L),R3:H+2*(P-L),S3:L-2*(H-P)}}
/* drop a bar that hasn't closed yet */
function closed(K,now){const n=K.c.length;if(n&&K.t[n-1]+3e5>(now||Date.now())){const o={};for(const k in K)o[k]=Array.prototype.slice.call(K[k],0,n-1);return o}return K}
/* the six signals on bar i: +1 buy, -1 sell, 0 none, each with a plain reason */
function signals(K,i,pm){const c=K.c,o=K.o,h=K.h,l=K.l,out=[];
  const ma=x=>sma(c,20,x),m0=ma(i),m1=ma(i-1),up=m0>ma(i-3),dn=m0<ma(i-3);
  /* グランビル */
  let g=0,gw='';if(up&&c[i-1]<m1&&c[i]>m0){g=1;gw='20MAを上抜け（上向き）'}else if(up&&l[i]<=m0*1.001&&c[i]>m0&&c[i-1]>m1){g=1;gw='上向きの20MAで押し目から反発'}
  else if(dn&&c[i-1]>m1&&c[i]<m0){g=-1;gw='20MAを下抜け（下向き）'}else if(dn&&h[i]>=m0*.999&&c[i]<m0&&c[i-1]<m1){g=-1;gw='下向きの20MAで戻りから反落'}out.push([g,gw]);
  /* RSI */
  const R=rsiArr(c,14);let r=0,rw='';if(R[i-1]<30&&R[i]>=30){r=1;rw=`RSIが30から戻った（${R[i].toFixed(0)}）`}else if(R[i-1]<50&&R[i]>=50){r=1;rw='RSIが50を上抜け'}
  else if(R[i-1]>70&&R[i]<=70){r=-1;rw=`RSIが70から落ちた（${R[i].toFixed(0)}）`}else if(R[i-1]>50&&R[i]<=50){r=-1;rw='RSIが50を下抜け'}out.push([r,rw]);
  /* MACD */
  const f=emaArr(c,12),s=emaArr(c,26),M=c.map((_,k)=>f[k]-s[k]),S=emaArr(M,9);let m=0,mw='';
  if(M[i-1]<=S[i-1]&&M[i]>S[i]){m=1;mw=`MACDがシグナルを上抜け${M[i]<0?'（0より下＝底から）':''}`}else if(M[i-1]>=S[i-1]&&M[i]<S[i]){m=-1;mw=`MACDがシグナルを下抜け${M[i]>0?'（0より上＝天井から）':''}`}out.push([m,mw]);
  /* ピボット */
  const P=pivots(K,i);let p=0,pw='';if(P){const tol=x=>x*.0008;
    for(const k of ['S3','S2','S1','P','R1','R2']){const L=P[k];if(l[i]<=L+tol(L)&&c[i]>L&&c[i]>o[i]){p=1;pw=`ピボット${k}（${L.toFixed(L>100?1:4)}）で止まって反発`;break}}
    if(!p)for(const k of ['R3','R2','R1','P','S1','S2']){const L=P[k];if(h[i]>=L-tol(L)&&c[i]<L&&c[i]<o[i]){p=-1;pw=`ピボット${k}（${L.toFixed(L>100?1:4)}）で止められて反落`;break}}}out.push([p,pw]);
  /* ロウソク足 */
  const body=Math.abs(c[i]-o[i]),rg=h[i]-l[i]||1e-12,lw=Math.min(o[i],c[i])-l[i],uw=h[i]-Math.max(o[i],c[i]);let k=0,kw='';
  if(c[i-1]<o[i-1]&&c[i]>o[i]&&c[i]>=o[i-1]&&o[i]<=c[i-1]){k=1;kw='陽線の包み足'}else if(lw>=2*body&&uw<=body&&lw>=.5*rg){k=1;kw='長い下ヒゲ（たくり）'}
  else if(c[i-1]>o[i-1]&&c[i]<o[i]&&c[i]<=o[i-1]&&o[i]>=c[i-1]){k=-1;kw='陰線の包み足'}else if(uw>=2*body&&lw<=body&&uw>=.5*rg){k=-1;kw='長い上ヒゲ（流れ星）'}out.push([k,kw]);
  /* 予測市場 */
  const q=pm&&pm.dir?pm.dir:0;out.push([q,q?`予測市場の参加者が${q>0?'上':'下'}寄り（${Math.round(pm.prob*100)}%）`:'']);
  return out}
/* the decision on the last closed bar */
function read(K0,pm,now){const K=closed(K0,now),N=K.c.length,i=N-1;if(N<60)return null;
  /* the techniques rarely fire on the same candle: each one counts if it fired on any of the last 3 closed bars (the newest one wins),
     and the newest bar itself must show at least one signal in that direction */
  const cur=signals(K,i,pm),sg=cur.map(x=>x.slice());for(let b=1;b<=2;b++){const old=signals(K,i-b,null);old.forEach((x,k)=>{if(!sg[k][0]&&x[0]&&k<5)sg[k]=[x[0],x[1]+`（${b*5}分前）`]})}
  const buy=sg.filter(x=>x[0]>0),sell=sg.filter(x=>x[0]<0),A=atr(K,i,14),move=(K.c[i]-K.c[i-12])/A,nb=cur.some(x=>x[0]>0),ns=cur.some(x=>x[0]<0);
  /* strict (default): 3 agree, none against. loose (はるちゃんの「多め」): 2 agree and more than the other side */
  const loose=SIMPLE.loose||SIMPLE.more;let call=0;
  if(loose){if(buy.length>=2&&buy.length>sell.length&&nb)call=1;else if(sell.length>=2&&sell.length>buy.length&&ns)call=-1}
  else{const R=SIMPLE.normalRule||'strict';
    if(R==='strict'){if(buy.length>=3&&!sell.length&&nb)call=1;else if(sell.length>=3&&!buy.length&&ns)call=-1}
    else if(R==='lead2'){if(buy.length>=3&&buy.length-sell.length>=2&&nb)call=1;else if(sell.length>=3&&sell.length-buy.length>=2&&ns)call=-1}
    else if(R==='two'){if(buy.length>=2&&!sell.length&&nb)call=1;else if(sell.length>=2&&!buy.length&&ns)call=-1}}
  /* 反発: after a big 1-hour move, two or more signals the other way */
  let rebound=0;if(move<=-1.5&&buy.length>=2)rebound=1;else if(move>=1.5&&sell.length>=2)rebound=-1;
  /* tested on 17 days of Hyperliquid data: only taking calls with the 15-minute trend, and letting winners run, cut the losses to a fraction */
  const e60=emaArr(K.c,60),e150=emaArr(K.c,150),trend=e60[i]>e150[i]?1:-1,e20=emaArr(K.c,20),e50=emaArr(K.c,50),trend5=e20[i]>e50[i]?1:-1;let blocked=0,blockWhy='';
  /* 多め: ride a strong move. When the last hour moved 2 ATR or more and the 5m trend agrees, one fresh signal the same way is enough */
  if(!call&&SIMPLE.more){const d=move>=2?1:move<=-2?-1:0;if(d&&trend5===d&&(d>0?buy.length>=1&&!sell.length&&nb:sell.length>=1&&!buy.length&&ns)){call=d;var rode=true}}
  /* sideways filter: when the last 2 hours went nowhere (20MA flat and the range small), signals just flip back and forth — stay out */
  let chop=false;{let hh=-1e18,ll=1e18;for(let k=i-23;k<=i;k++){hh=Math.max(hh,K.h[k]);ll=Math.min(ll,K.l[k])}chop=Math.abs(e20[i]-e20[i-6])<.35*A&&(hh-ll)<6*A}
  if(call&&chop&&(SIMPLE.chopFilter===true||(SIMPLE.chopFilter!==false&&SIMPLE.more))){blocked=call;blockWhy='この2時間ほぼ横ばい（もみ合い）。合図が当たりにくいので見送り';call=0}
  /* safety: never fight a strong move. After the last hour rose (fell) by 2 ATR or more, no SHORT (LONG) — in every mode */
  if(call&&call*move<=-2){blocked=call;blockWhy=`この1時間で強く${move>0?'上げてる':'下げてる'}最中なので、逆向きの${call>0?'LONG':'SHORT'}は出さない`;call=0}
  /* ふつう: must agree with the 15-minute trend. 多め: must at least agree with the 5-minute trend (reacts faster than the 15-minute one) */
  else if(call&&!SIMPLE.more&&call!==trend){blocked=call;blockWhy=`15分の流れと逆なので${call>0?'LONG':'SHORT'}は見送り`;call=0}
  else if(call&&SIMPLE.more&&call!==trend5){blocked=call;blockWhy=`5分足の流れ（20MAと50MA）と逆なので${call>0?'LONG':'SHORT'}は見送り`;call=0}
  const P=pivots(K,i),c=K.c[i];let sl=null,tp=null;
  if(call){let ext=call>0?1e18:-1e18;for(let k=i-2;k<=i;k++)ext=call>0?Math.min(ext,K.l[k]):Math.max(ext,K.h[k]);sl=ext-call*.1*A;
    tp=c+call*Math.abs(c-sl)/* +1R: from here the stop moves to entry */}
  return {chop,rode:typeof rode!=='undefined'&&rode,trend,trend5,blockWhy,blocked,atr:A,t:K.t[i],close:c,signals:sg.map((x,k)=>({name:NAMES[k],dir:x[0],why:x[1]})),buy:buy.length,sell:sell.length,call,rebound,move,sl,tp,pivots:P}}
/* track record: replay the same call on past bars. Enter at the signal close, exit at stop / target / 30 min, fee included. */
/* follow a call after entry: stop starts at sl; after +1R it moves to entry(+fee) and then trails 1.5 ATR behind the best price; at most 4 hours */
const HOLD=48;
function trail(K,call){const i0=K.t.indexOf(call.t);if(i0<0)return null;const d=call.d,en=call.close,R=Math.abs(en-call.sl),A=call.atr;let sl=call.sl,be=false,best=en;
  for(let j=i0+1;j<K.c.length;j++){if(d>0?K.l[j]<=sl:K.h[j]>=sl)return {done:true,how:be?'利益を守る損切り':'損切り',exit:sl,ret:d*(sl-en)/en,at:K.t[j],sl,be};
    if(j-i0>=HOLD)return {done:true,how:'4時間たった',exit:K.c[j],ret:d*(K.c[j]-en)/en,at:K.t[j],sl,be};
    best=d>0?Math.max(best,K.h[j]):Math.min(best,K.l[j]);if(d*(best-en)>=R){be=true;sl=d>0?Math.max(sl,en*1.0021,best-1.5*A):Math.min(sl,en*.9979,best+1.5*A)}}
  return {done:false,sl,be,best,now:K.c[K.c.length-1],ret:d*(K.c[K.c.length-1]-en)/en,bars:K.c.length-1-i0}}
/* mode: 'more' = 2 techniques that outnumber the other side, any direction of the 15m trend */
function score(K,fee,mode,opt){const cf=SIMPLE.chopFilter,nr=SIMPLE.normalRule;if(opt&&'chop' in opt)SIMPLE.chopFilter=opt.chop;if(opt&&opt.rule)SIMPLE.normalRule=opt.rule;const a=SIMPLE.loose,b=SIMPLE.more;SIMPLE.loose=mode===true;SIMPLE.more=mode==='more';try{return score_(K,fee)}finally{SIMPLE.loose=a;SIMPLE.more=b;SIMPLE.chopFilter=cf;SIMPLE.normalRule=nr}}
function score_(K,fee){fee=fee==null?.0021:fee;const T=[],N=K.c.length;let skip=0;const sl=(a,b)=>{const o={};for(const k in K)o[k]=Array.prototype.slice.call(K[k],a,b);return o};
  for(let n=300;n<N-1;n++){if(skip){skip--;continue}const r=read(sl(n-300,n),null,1e15);if(!r||!r.call)continue;const d=r.call,i=n-1,en=K.c[i],risk=Math.abs(en-r.sl);if(!(risk>0))continue;
    const tr=trail(K,{t:K.t[i],d,close:en,sl:r.sl,atr:r.atr});if(!tr)continue;if(!tr.done&&tr.bars<HOLD)break;T.push({t:K.t[i],d,ret:tr.ret-fee});skip=Math.max(0,K.t.indexOf(tr.at)-i)}
  const n=T.length,w=T.filter(t=>t.ret>0).length,sum=T.reduce((a,t)=>a+t.ret,0);return {n,w,win:n?w/n:0,sum,avg:n?sum/n:0,from:K.t[0],to:K.t[N-1],days:(K.t[N-1]-K.t[0])/864e5,trades:T.slice(-30)}}
/* managing the user's own open position: hold while it keeps going, close (market) when the picture changes.
   pos = {side:±1, entry, best (best price seen since opening)}, r = SIMPLE.read() of the same coin, K = 5m candles.
   Same rule as the signal's exit: the stop starts 1.5 ATR away; once the trade is +1 ATR in profit it moves to entry,
   then follows 1.5 ATR behind the best price. Also close when an opposite signal / rebound shows, or the 5m trend turns. */
function manage(K,pos,r){if(!r||!K||K.c.length<60)return null;const i=K.c.length-1,c=K.c[i],d=pos.side,en=pos.entry,A=r.atr||1e-9,best=pos.best!=null?pos.best:c;
  const gain=d*(c-en)/A,peak=d*(best-en)/A;let stop=en-d*1.5*A;if(peak>=1)stop=d>0?Math.max(en*1.0021,best-1.5*A):Math.min(en*.9979,best+1.5*A);
  const hitStop=d>0?c<=stop:c>=stop,opp=r.call===-d,reb=r.rebound===-d,flip=r.trend5===-d,inProfit=d*(c-en)/en>.0021;
  let act='hold',why='';
  if(hitStop){act='close';why=peak>=1?'利益を守るラインに戻った（ここで決済すれば利益は残る）':'損切りラインに届いた'}
  else if(opp||reb){act='close';why=opp?`逆向き（${d>0?'SHORT':'LONG'}）の合図が出た`:`反発（${d>0?'下':'上'}）の合図が出た`}
  else if(flip&&(inProfit||gain<-.5)){act='close';why=`5分足の流れが${d>0?'下':'上'}向きに変わった`}
  else if(inProfit&&r.trend5===d){act='hold';why='流れがまだ続いてる。伸ばす'}
  else if(inProfit){act='hold';why='利益は出てる。まだ崩れてない'}
  else{act='watch';why='まだ損切りラインの手前。様子見'}
  return {act,why,stop,gain,peak,inProfit}}
const SIMPLE={NAMES,read,signals,pivots,closed,score,trail,HOLD,manage};
if(typeof module!=='undefined')module.exports=SIMPLE;else root.SIMPLE=SIMPLE;
})(typeof self!=='undefined'?self:this);
