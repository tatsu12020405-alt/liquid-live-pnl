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
const DEF={fee:.0021,confirmBars:2,cooldownMin:15,minHoldMin:10,extATR:2.5,minMoveFeeX:2,giveBack:.5,peakFeeX:3};
const TFMS={'1m':6e4,'5m':3e5,'15m':9e5,'1h':36e5};

function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function atr(K,n=14){const N=K.c.length;let a=0;for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n}return a}
function rsi(c,n=14){let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;if(i<=n){g+=G/n;l+=L/n}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}}return l?100-100/(1+g/l):100}
/* the read of one timeframe on its last closed bar */
function read(K){const N=K&&K.c?K.c.length:0;if(N<60)return null;const c=K.c,e20=ema(c,20),e50=ema(c,50),f=ema(c,12),s=ema(c,26),m=new Float64Array(N);for(let i=0;i<N;i++)m[i]=f[i]-s[i];const g=ema(m,9);
  return {t:K.t[N-1],close:c[N-1],trend:e20[N-1]>e50[N-1]?1:-1,macd:m[N-1]>g[N-1]?1:-1,e20:e20[N-1],atr:atr(K),rsi:rsi(c)}}
/* what the timeframes say right now (no memory) */
function raw(T,o){const h1=read(T['1h']),m15=read(T['15m']),m5=read(T['5m']),m1=read(T['1m']);if(!h1||!m15||!m5)return {dir:0,why:'データ不足',tf:{h1,m15,m5,m1}};
  const tf={h1,m15,m5,m1},bias=h1.trend===m15.trend?h1.trend:0;
  if(!bias)return {dir:0,why:'1時間足と15分足の流れが逆 → 方向が決まらない',tf,bias};
  const movePct=m15.atr/m15.close;if(movePct<o.fee*o.minMoveFeeX)return {dir:0,why:`動きが小さすぎて手数料負け（15分足の動き${(movePct*100).toFixed(2)}%）`,tf,bias};
  const d=bias,name=d>0?'上':'下';
  if(m5.trend!==d)return {dir:0,why:`大きい流れは${name}。5分足がまだ逆 → 待つ`,tf,bias};
  if(m5.macd!==d)return {dir:0,why:`大きい流れは${name}。5分足のMACDがまだ逆 → 待つ`,tf,bias};
  if(d*(m5.close-m5.e20)>o.extATR*m5.atr)return {dir:0,why:`${name}に伸びすぎ（平均線から離れすぎ）→ 戻りを待つ`,tf,bias};
  if(d>0?m5.rsi>72:m5.rsi<28)return {dir:0,why:`RSIが${d>0?'買われ':'売られ'}すぎ → 待つ`,tf,bias};
  const timing=!m1||m1.macd===d;
  /* 1m decides HOW to enter: aligned → market is fine; against → wait with a limit near the 5m average */
  return {dir:d,timing,how:timing?'market':'limit',limit:m5.e20,why:timing?`1時間・15分・5分・1分がそろって${name}向き`:`1時間・15分・5分が${name}向き（1分足は押し目/戻り中）`,tf,bias}}

/* the decision with memory: state = {call, since, pend, pendN, pendT, cool, lastT} (keep it per coin) */
function decide(T,st,opt){const o=Object.assign({},DEF,opt||{});st=st||{};const r=raw(T,o),now=r.tf&&r.tf.m5?r.tf.m5.t:0,out={...r,state:st};
  if(!r.tf||!r.tf.m5){out.call=st.call||0;out.why=r.why;return out}
  const newBar=now!==st.lastT;
  if(newBar){st.lastT=now;
    /* an active call ends only when the bigger picture or the 5m trend turns */
    if(st.call){const m5=r.tf.m5,bias=r.bias;st.offN=m5.trend!==st.call?(st.offN||0)+1:0;
      if(bias!==st.call||st.offN>=o.confirmBars){st.endWhy=bias!==st.call?'大きい流れが変わった':'5分足の流れが2本続けて逆になった';st.call=0;st.offN=0;st.cool=now+o.cooldownMin*6e4;st.pend=0;st.pendN=0}}
    /* a new call needs the same answer on N closed 5m bars in a row, and no cooldown */
    if(!st.call){if(r.dir&&r.dir===st.pend)st.pendN=(st.pendN||0)+1;else{st.pend=r.dir;st.pendN=r.dir?1:0}
      if(r.dir&&st.pendN>=o.confirmBars&&(!st.cool||now>=st.cool)){st.call=r.dir;st.since=now;st.why=r.why;st.pendN=0}}}
  out.call=st.call||0;out.how=st.call&&r.dir===st.call?r.how:(st.call?'limit':null);out.limit=r.tf.m5.e20;
  out.why=st.call?(st.why||r.why):(st.cool&&now<st.cool?`判断を解除したばかり（${st.endWhy||''}）→ ${Math.ceil((st.cool-now)/6e4)}分は様子見`:(r.dir&&st.pend===r.dir?`${r.why}（確認待ち ${st.pendN}/${o.confirmBars}）`:r.why));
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
  /* the trend turned against the position on both 15m and 5m (closed bars) */
  if(m15&&m5&&m15.trend===-p.side&&m5.trend===-p.side)return p.upnl>0?{act:'TAKE',lv:3,why:['15分足と5分足の流れが両方逆になった → 利益を確定']}:{act:'EXIT',lv:3,why:['15分足と5分足の流れが両方逆になった']};
  /* gave back half of a profit that was clearly bigger than the fees */
  const peak=Math.max(p.peak||0,p.upnl);if(!young&&peak>=o.peakFeeX*fee&&p.upnl>0&&(peak-p.upnl)/peak>=o.giveBack)return {act:'TAKE',lv:3,why:[`含み益が最高 +$${peak.toFixed(2)} から${Math.round((peak-p.upnl)/peak*100)}%減った`]};
  /* soft note (no action): 5m turned but 15m still with us */
  if(m5&&m5.trend===-p.side)return {act:'HOLD',lv:1,why:['5分足は逆向き。15分足はまだ同じ向きだから持ったまま（15分足も逆になったら逃げる）']};
  return {act:'HOLD',lv:0,why:[young?'入ったばかり。小さい揺れは無視':'流れはまだ同じ向き。1分足の揺れは無視']}}

const ENG={DEF,TFMS,read,raw,decide,hold};
if(typeof module!=='undefined')module.exports=ENG;else root.ENG=ENG;
})(typeof self!=='undefined'?self:this);
