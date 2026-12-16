/* ENG — the one place that decides. Everything (今入るなら, 逃げる/利確, the danger bar, phone notifications) reads this.
   ・方向は大きい足で決める：1時間足と15分足の流れ（EMA20とEMA50）が同じ向きのときだけ
   ・入るタイミングは小さい足：5分足の流れとMACD、1分足のMACDがその向きにそろったとき
   ・ぶれ防止：条件が5分足の確定で2本続いて初めて判断を出す／出した判断は5分足か大きい足の流れが変わるまで変えない
               LONGからSHORTへ直接は変えない（一度「見送り」をはさむ）／判断が消えたら15分は新しく出さない
   ・手数料負け防止：15分足の普段の動き（ATR）が手数料の2倍もない相場では入らない
   ・ポジション中に「逃げる」のは、15分足と5分足の両方が逆を向いたときか、本当に危ないとき（清算が近い・証拠金を大きく失った・損切りを越えた）だけ。
     1分足の揺れや反転の兆しだけでは逃げろと言わない
   DOMなし。ブラウザ・node・Cloudflareで同じものを使う。 */
(function(root){
'use strict';
const RVm=root.RV||(typeof require!=='undefined'?require('./reversal.js'):null);
const DEF={fee:.0021,confirmBars:2,cooldownMin:15,minHoldMin:10,extATR:2.5,minMoveFeeX:2,giveBack:.5,peakFeeX:3,trigPts:3,exitPts:5};
const techs=s=>s.items.map(x=>x.label).join('＋');
const TFMS={'1m':6e4,'5m':3e5,'15m':9e5,'1h':36e5};

function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function atr(K,n=14){const N=K.c.length;let a=0;for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n}return a}
function rsi(c,n=14){let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;if(i<=n){g+=G/n;l+=L/n}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}}return l?100-100/(1+g/l):100}
/* the read of one timeframe on its last closed bar */
function read(K){const N=K&&K.c?K.c.length:0;if(N<60)return null;const c=K.c,e20=ema(c,20),e50=ema(c,50),f=ema(c,12),s=ema(c,26),m=new Float64Array(N);for(let i=0;i<N;i++)m[i]=f[i]-s[i];const g=ema(m,9);
  return {t:K.t[N-1],close:c[N-1],trend:e20[N-1]>e50[N-1]?1:-1,macd:m[N-1]>g[N-1]?1:-1,e20:e20[N-1],atr:atr(K),rsi:rsi(c)}}
/* what the timeframes say right now (no memory).
   Direction from 1h+15m; the entry itself must come from candles / techniques on the closed 5m bar
   (ハンマー・包み足・明けの明星、グランビル、ピボット、MACDクロス・ダイバージェンス、RSI、二番底、戻り高値抜け …) that say the pullback is over. */
function raw(T,o){const h1=read(T['1h']),m15=read(T['15m']),m5=read(T['5m']),m1=read(T['1m']);if(!h1||!m15||!m5)return {dir:0,why:'データ不足',tf:{h1,m15,m5,m1}};
  const tf={h1,m15,m5,m1},bias=h1.trend===m15.trend?h1.trend:0;
  if(!bias)return {dir:0,why:'1時間足と15分足の流れが逆 → 方向が決まらない',tf,bias};
  const movePct=m15.atr/m15.close;if(movePct<o.fee*o.minMoveFeeX)return {dir:0,why:`動きが小さすぎて手数料負け（15分足の動き${(movePct*100).toFixed(2)}%）`,tf,bias};
  const d=bias,name=d>0?'上':'下';if(!RVm)return {dir:0,why:'判定モジュールがない',tf,bias};
  const K=T['5m'],N=K.c.length,I=RVm.prep(K,{}),sc=RVm.scoreBar(I,N-1,d);
  if(sc.score<o.trigPts){const pull=d*(m5.close-m5.e20)<0;return {dir:0,why:pull?`大きい流れは${name}。今は${d>0?'押し目':'戻り'}中 → ロウソク足・テクニカルで${d>0?'押し目':'戻り'}の終わりのサイン待ち`:`大きい流れは${name}。${d>0?'押し目':'戻り'}を待つ（伸びたところは追わない）`,tf,bias,score:sc.score}}
  /* 1m decides HOW to enter: a turn on 1m too → market; otherwise a limit near the 5m average */
  let timing=!m1||m1.macd===d;if(!timing&&T['1m']&&T['1m'].c.length>60){const I1=RVm.prep(T['1m'],{}),s1=RVm.scoreBar(I1,T['1m'].c.length-1,d);timing=s1.score>=2}
  return {dir:d,timing,how:timing?'market':'limit',limit:m5.e20,why:`${name}の流れ（1時間・15分）で、5分足に${d>0?'押し目':'戻り'}の終わりのサイン：${techs(sc)}`,items:sc.items,score:sc.score,
    trig:{low:K.l[N-1],high:K.h[N-1],close:K.c[N-1],t:K.t[N-1]},tf,bias}}

/* the decision with memory: state = {call, since, pend, pendN, pendT, cool, lastT} (keep it per coin) */
function decide(T,st,opt){const o=Object.assign({},DEF,opt||{});st=st||{};const r=raw(T,o),now=r.tf&&r.tf.m5?r.tf.m5.t:0,out={...r,state:st};
  if(!r.tf||!r.tf.m5){out.call=st.call||0;out.why=r.why;return out}
  const newBar=now!==st.lastT;
  if(newBar){const prevT=st.lastT;st.lastT=now;const K=T['5m'],N=K.c.length,c=K.c[N-1];
    /* an active call ends when the big picture turns, or 15m shows a strong opposite candle/technique signal */
    if(st.call){let end='';if(r.bias!==st.call)end='1時間足・15分足の流れが変わった';
      else if(RVm&&T['15m']&&T['15m'].c.length>60){const I15=RVm.prep(T['15m'],{}),s15=RVm.scoreBar(I15,T['15m'].c.length-1,-st.call);if(s15.score>=o.exitPts)end='15分足に逆向きのサイン：'+techs(s15)}
      if(end){st.endWhy=end;st.call=0;st.cool=now+o.cooldownMin*6e4;st.trig=null}}
    /* confirm yesterday's signal bar with this closed bar: a long needs no new low and a close above the signal bar's close or its middle */
    if(!st.call&&st.trig&&st.trig.t===prevT){const g=st.trig,okL=g.dir>0&&K.l[N-1]>g.low&&c>=(g.low+g.high)/2,okS=g.dir<0&&K.h[N-1]<g.high&&c<=(g.low+g.high)/2;
      if((okL||okS)&&r.bias===g.dir&&(!st.cool||now>=st.cool)){st.call=g.dir;st.since=now;st.why=g.why+'（次の足で確認済み）';st.trig=null}
      else{st.trig=null;st.failWhy='サインの次の足で否定された'}}
    if(!st.call&&r.dir){st.trig=Object.assign({dir:r.dir,why:r.why},r.trig)}}
  if(st.call)out.how=r.timing||!r.tf.m1?'market':'limit';
  out.call=st.call||0;if(st.call){const m1=r.tf.m1;out.how=!m1||m1.macd===st.call?'market':'limit'}out.limit=r.tf.m5.e20;
  out.why=st.call?(st.why||r.why):(st.cool&&now<st.cool?`判断を解除したばかり（${st.endWhy||''}）→ ${Math.ceil((st.cool-now)/6e4)}分は様子見`:(st.trig?`${st.trig.why} → 次の5分足で確認待ち`:r.why));
  return out}

/* advice for an open position: HOLD / TAKE (利確) / EXIT (逃げる). p = {side, entry, size, upnl, margin, liq, sl, mid, openedAt, peak} */
function hold(T,p,opt){const o=Object.assign({},DEF,opt||{}),m15=read(T['15m']),m5=read(T['5m']),why=[];
  const mid=p.mid||p.entry,roe=p.margin?p.upnl/p.margin:null,liqD=p.liq?Math.abs(mid-p.liq)/mid*100:null,fee=p.entry*p.size*o.fee;
  /* real danger first: always */
  if(liqD!=null&&liqD<1)why.push('強制決済まで1%未満');
  if(roe!=null&&roe<=-.5)why.push(`証拠金の${Math.round(-roe*100)}%を失ってる`);
  if(p.sl&&(p.side>0?mid<p.sl:mid>p.sl))why.push('損切りの値段を越えた');
  if(why.length)return {act:'EXIT',lv:3,why};
  const young=p.openedAt&&Date.now()-p.openedAt<o.minHoldMin*6e4;
  /* 15m candles / techniques turned against the position */
  if(RVm&&T['15m']&&T['15m'].c.length>60){const K=T['15m'],N=K.c.length,I15=RVm.prep(K,{}),s15=RVm.scoreBar(I15,N-1,-p.side);
    if(s15.score>=o.exitPts)return {act:p.upnl>0?'TAKE':'EXIT',lv:3,why:['15分足に逆向きのサイン：'+techs(s15)]};
    /* Dow theory: the last confirmed 15m swing low (for a long) / high (for a short) broke on a closed bar */
    let sw=null;for(let j=N-3;j>=Math.max(2,N-40);j--){const X=p.side>0?K.l:K.h,s=p.side>0?1:-1;if(s*(X[j]-X[j-1])<0&&s*(X[j]-X[j-2])<0&&s*(X[j]-X[j+1])<=0&&s*(X[j]-X[j+2])<=0){sw=X[j];break}}
    if(sw!=null&&(p.side>0?K.c[N-1]<sw:K.c[N-1]>sw)&&!young)return {act:p.upnl>0?'TAKE':'EXIT',lv:3,why:[`15分足の直近の${p.side>0?'安値':'高値'} ${sw.toFixed(sw>100?1:4)} を${p.side>0?'割った':'超えた'}（ダウ理論で流れが崩れた）`]}}
  /* the trend turned against the position on both 15m and 5m (closed bars) */
  if(m15&&m5&&m15.trend===-p.side&&m5.trend===-p.side)return p.upnl>0?{act:'TAKE',lv:3,why:['15分足と5分足の流れが両方逆になった → 利益を確定']}:{act:'EXIT',lv:3,why:['15分足と5分足の流れが両方逆になった']};
  /* gave back half of a profit that was clearly bigger than the fees */
  const peak=Math.max(p.peak||0,p.upnl);if(!young&&peak>=o.peakFeeX*fee&&p.upnl>0&&(peak-p.upnl)/peak>=o.giveBack)return {act:'TAKE',lv:3,why:[`含み益が最高 +$${peak.toFixed(2)} から${Math.round((peak-p.upnl)/peak*100)}%減った`]};
  /* soft note (no action): 5m turned but 15m still with us */
  if(RVm&&T['5m']&&T['5m'].c.length>60){const I5=RVm.prep(T['5m'],{}),s5=RVm.scoreBar(I5,T['5m'].c.length-1,-p.side);if(s5.score>=3)return {act:'HOLD',lv:1,why:['5分足に逆向きのサイン（'+techs(s5)+'）。15分足が崩れたら逃げる']}}
  if(m5&&m5.trend===-p.side)return {act:'HOLD',lv:1,why:['5分足は逆向き。15分足はまだ同じ向きだから持ったまま（15分足も逆になったら逃げる）']};
  return {act:'HOLD',lv:0,why:[young?'入ったばかり。小さい揺れは無視':'流れはまだ同じ向き。1分足の揺れは無視']}}

const ENG={DEF,TFMS,read,raw,decide,hold};
if(typeof module!=='undefined')module.exports=ENG;else root.ENG=ENG;
})(typeof self!=='undefined'?self:this);
