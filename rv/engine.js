/* ENG — the one place that decides. Everything (今入るなら, 逃げる/利確, the danger bar, phone notifications) reads this.
   ・方向は5分足で決める（20MAと50MA、20MAの向き）。15分足は参考：逆なら技法を1つ多く求める。1分足は入り方（成行か指値か）。
   ・入るタイミングは小さい足：5分足の流れとMACD、1分足のMACDがその向きにそろったとき
   ・ぶれ防止：条件が5分足の確定で2本続いて初めて判断を出す／出した判断は5分足か大きい足の流れが変わるまで変えない
               LONGからSHORTへ直接は変えない（一度「見送り」をはさむ）／判断が消えたら15分は新しく出さない
   ・手数料負け防止：15分足の普段の動き（ATR）が手数料の2倍もない相場では入らない
   ・ポジション中に「逃げる」のは、15分足と5分足の両方が逆を向いたときか、本当に危ないとき（清算が近い・証拠金を大きく失った・損切りを越えた）だけ。
     1分足の揺れや反転の兆しだけでは逃げろと言わない
   DOMなし。ブラウザ・node・Cloudflareで同じものを使う。 */
(function(root){
'use strict';
const DISCm=root.DISC||(typeof require!=='undefined'?(()=>{try{return require('./discover.js')}catch(e){return null}})():null);
const RVm=root.RV||(typeof require!=='undefined'?require('./reversal.js'):null);
const DEF={stretch:false,ride:true,maxHoldMin:0,confirm:true,tpFeeX:3,rr:2,strict1h:false,minFam:2,fee:.0021,confirmBars:2,cooldownMin:15,minHoldMin:10,extATR:2.5,minMoveFeeX:2,giveBack:.5,peakFeeX:3,trigPts:3,exitPts:5};
const techs=s=>s.items.map(x=>x.label).join('＋');
/* the five techniques the user trades with */
const FAM={candle:'ロウソク足',candleVol:'ロウソク足',devBounce:'グランビル',maCross:'グランビル',pivNear:'ピボット',pivReclaim:'ピボット',histShrink:'MACD',macdCross:'MACD',macdDiv:'MACD',rsiCross:'RSI',rsiDiv:'RSI'};
const FAMS=['ロウソク足','グランビル','ピボット','MACD','RSI','独自技法'];
function families(sc){const f={};for(const x of sc.items){const k=FAM[x.k];if(k)(f[k]=f[k]||[]).push(x.label)}return f}
const TFMS={'1m':6e4,'5m':3e5,'15m':9e5};

function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function atr(K,n=14){const N=K.c.length;let a=0;for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n}return a}
function rsi(c,n=14){let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;if(i<=n){g+=G/n;l+=L/n}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}}return l?100-100/(1+g/l):100}
/* the read of one timeframe on its last closed bar */
function read(K){const N=K&&K.c?K.c.length:0;if(N<60)return null;const c=K.c,e20=ema(c,20),e50=ema(c,50),f=ema(c,12),s=ema(c,26),m=new Float64Array(N);for(let i=0;i<N;i++)m[i]=f[i]-s[i];const g=ema(m,9);
  return {t:K.t[N-1],close:c[N-1],trend:e20[N-1]>e50[N-1]?1:-1,macd:m[N-1]>g[N-1]?1:-1,e20:e20[N-1],atr:atr(K),rsi:rsi(c)}}
/* what the timeframes say right now (no memory).
   Direction from 1h+15m; the entry itself must come from candles / techniques on the closed 5m bar
   (ハンマー・包み足・明けの明星、グランビル、ピボット、MACDクロス・ダイバージェンス、RSI、二番底、戻り高値抜け …) that say the pullback is over. */
/* direction from the 5m chart itself (20MA vs 50MA, and the 20MA must be heading that way). 15m is only a reference:
   with it → normal; against it → one more technique needed and no trend-ride. 1m decides market vs limit. Nothing longer than 15m. */
function slope(K,n){const e=ema(K.c,20),N=e.length;return N>n?Math.sign(e[N-1]-e[N-1-n]):0}
function raw(T,o){const m15=read(T['15m']),m5=read(T['5m']),m1=read(T['1m']),h1=m15;if(!m15||!m5)return {dir:0,why:'データ不足',tf:{h1,m15,m5,m1}};
  const tf={h1,m15,m5,m1},bias=m5.trend||0,sl5=slope(T['5m'],3),with1h=m15.trend===bias;
  if(!bias)return {dir:0,why:'5分足の流れがはっきりしない',tf,bias};
  if(o.strict1h&&!with1h)return {dir:0,why:'5分足と15分足の流れが逆 → この設定では入らない',tf,bias};
  const d=bias,name=d>0?'上':'下';
  /* 30-minute forecast (only when it has proven itself on unseen data): against → don't enter; with → one technique fewer */
  if(o.fcDir===-d)return {dir:0,why:`5分足は${name}向きだけど、これから30分の予測は${d>0?'下':'上'}（${Math.round((d>0?1-o.fcP:o.fcP)*100)}%）→ 入らない`,tf,bias};
  if(!RVm)return {dir:0,why:'判定モジュールがない',tf,bias};
  /* a setup builds over a few candles (RSI turns, then the candle, then MACD): count the techniques lit on the last 3 closed 5m bars,
     with at least one of them on the newest bar */
  const K=T['5m'],N=K.c.length,I=RVm.prep(K,{}),sc=RVm.scoreBar(I,N-1,d),fam={};
  for(let q=Math.max(0,N-3);q<N;q++){const f=families(q===N-1?sc:RVm.scoreBar(I,q,d));for(const k in f)fam[k]=[...new Set([...(fam[k]||[]),...f[k]])]}
  /* 独自技法: rules found and proven on 10 years of data (rv/discover.js) */
  let own=[];if(DISCm&&o.custom&&o.custom.length){try{own=DISCm.live(K,o.custom)}catch(e){}}/* rules proven on 10 years before fees (raw): too small to pay fees alone, but they say which way the next 30 min leans → never enter against them */
  const against=own.filter(x=>x.dir===-d&&x.raw);if(against.length)return {dir:0,why:`10年の実データで「ここから30分は${d>0?'下がり':'上がり'}やすい」と出た合図が点灯中（${against[0].name.replace(/^(買い|売り)：/,'')}・当たり${Math.round(against[0].val.win*100)}%）→ ${d>0?'LONG':'SHORT'}は入らない`,tf,bias};
  const ownD=own.filter(x=>x.dir===d&&!x.raw);if(ownD.length)fam['独自技法']=ownD.map(x=>x.name.replace(/^(買い|売り)：/,''));
  const pmd=o.pmDir||0,nf=Object.keys(fam).length,need=Math.max(1,(o.fcDir===d?-1:0)+Math.max(o.minFam,(with1h?o.minFam:o.minFam+1)+(pmd===d?-1:pmd===-d?1:0))),nowLit=Object.keys(families(sc)).length>0||ownD.length>0;
  if((nf<need||!nowLit)&&o.ride&&with1h){const c=K.c,h=K.h,l=K.l,dist=d*(m5.close-m5.e20)/m5.atr;let brk=true;
    for(let q=N-4;q<N-1;q++)if(d>0?h[N-1]<=h[q]:l[N-1]>=l[q])brk=false;
    const body=d*(c[N-1]-K.o[N-1])>0,rsiOk=d>0?m5.rsi>50&&m5.rsi<75:m5.rsi<50&&m5.rsi>25;
    if(m5.trend===d&&sl5===d&&m5.macd===d&&brk&&body&&rsiOk&&dist>0&&dist<=1.5){
      const rf={'グランビル':[`20MAの${d>0?'上':'下'}で${d>0?'上昇':'下降'}中`],'MACD':[`MACDが${d>0?'上':'下'}向き`],'ロウソク足':[`${d>0?'陽線で高値更新':'陰線で安値更新'}`],'RSI':[`RSI ${m5.rsi.toFixed(0)}（勢いあり・行き過ぎてない）`]};
      return {dir:d,kind:'ride',timing:true,how:'market',limit:m5.e20,why:`${name}の流れに乗る：5分足と15分足が${name}向き、押し目なしで伸びてる（${Object.values(rf).map(x=>x[0]).join('・')}）。60分以内に決着`,items:sc.items,score:sc.score,fam:rf,nf:4,need,with1h,
        trig:{low:l[N-1],high:h[N-1],close:c[N-1],t:K.t[N-1]},tf,bias}}}
  if(nf<need||!nowLit){const pull=d*(m5.close-m5.e20)<0;return {dir:0,why:pull?`5分足の流れは${name}。今は${d>0?'押し目':'戻り'}中 → ロウソク足・テクニカルで${d>0?'押し目':'戻り'}の終わりのサイン待ち`:`5分足の流れは${name}。${d>0?'押し目':'戻り'}を待つ（伸びたところは追わない）`,tf,bias,score:sc.score,fam,nf,need,near:nf>=need-1?d:0}}
  /* 1m decides HOW to enter: a turn on 1m too → market; otherwise a limit near the 5m average */
  let timing=!m1||m1.macd===d;if(!timing&&T['1m']&&T['1m'].c.length>60){const I1=RVm.prep(T['1m'],{}),s1=RVm.scoreBar(I1,T['1m'].c.length-1,d);timing=s1.score>=2}
  return {dir:d,timing,how:timing?'market':'limit',limit:m5.e20,why:`${name}の流れ（${with1h?'5分足・15分足も同じ':'5分足。15分足は逆なので技法1つ多めで'}）で、5分足に${d>0?'押し目':'戻り'}の終わりのサイン（${nf}つの技法がそろった${o.fcDir===d?'・30分予測も同じ向き':''}${pmd===d?'・予測市場も同じ向き':pmd===-d?'・予測市場は逆向きなので技法を多めに':''}）：${Object.entries(fam).map(([k,v])=>k+'＝'+v.join('・')).join(' ／ ')}`,items:sc.items,score:sc.score,fam,nf,need,with1h,
    trig:{low:K.l[N-1],high:K.h[N-1],close:K.c[N-1],t:K.t[N-1]},tf,bias}}

/* ---------- Liquid / Hyperliquid prediction markets (HIP-4 outcome markets) ----------
   outcomeMeta → outcomes[] with description "class:priceBinary|underlying:BTC|expiry:20261217-0345|targetPrice:44850|period:15m".
   Side s of outcome N trades as coin "#(10N+s)"; its price (0..1) = the crowd's probability of that side. */
function pmParse(meta){const out=[];for(const o of (meta&&meta.outcomes)||[]){const kv={};String(o.description||'').split('|').forEach(x=>{const i=x.indexOf(':');if(i>0)kv[x.slice(0,i)]=x.slice(i+1)});
    if(kv.class!=='priceBinary'||!kv.underlying||!kv.targetPrice||!kv.expiry)continue;const m=/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(kv.expiry);if(!m)continue;
    const sides=(o.sideSpecs||[]).map(x=>String(x.name||'')),yi=Math.max(0,sides.findIndex(n=>/^(yes|template:long|up)$/i.test(n)));
    out.push({outcome:o.outcome,coin:kv.underlying,target:+kv.targetPrice,expiry:Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5]),period:kv.period||'',yes:'#'+(o.outcome*10+yi)})}return out}
/* pick the soonest-expiring market for a coin that still has ≥1 minute left */
function pmPick(list,coin,now){return list.filter(m=>m.coin===coin&&m.expiry-now>6e4).sort((a,b)=>a.expiry-b.expiry)[0]||null}
const Phi=z=>{const t=1/(1+.2316419*Math.abs(z)),d=.3989423*Math.exp(-z*z/2),p=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-p:p};
/* crowd probability vs. what plain price movement would give (from 1m volatility). lean > 0 = the crowd is more bullish than the math. */
function pmJudge(m,prob,px,K1,now){if(!m||!(prob>=0&&prob<=1)||!px)return null;const mins=(m.expiry-now)/6e4;let model=null;
  if(K1&&K1.c&&K1.c.length>30){const c=K1.c,n=Math.min(120,c.length-1);let v=0;for(let i=c.length-n;i<c.length;i++){const r=Math.log(c[i]/c[i-1]);v+=r*r}const sig=Math.sqrt(v/n)*Math.sqrt(Math.max(mins,.5));model=sig>0?Phi(Math.log(px/m.target)/sig):(px>m.target?1:0)}
  const lean=model==null?0:prob-model,decided=prob>=.9||prob<=.1;
  /* a usable lean needs an undecided market (10–90%) and a gap of 8+ points vs the math */
  const dir=!decided&&Math.abs(lean)>=.08?Math.sign(lean):0;
  const text=`予測市場（${m.period||''}・目標 ${m.target}・あと${Math.max(0,Math.round(mins))}分）：上で終わる ${Math.round(prob*100)}%`+(model==null?'':`／値動きだけなら ${Math.round(model*100)}%`)+(dir?` → 参加者は${dir>0?'上':'下'}寄り`:decided?' → ほぼ決まっていて参考にならない':' → 参加者の偏りなし');
  return {target:m.target,expiry:m.expiry,period:m.period,prob,model,lean,dir,mins,text}}

/* the decision with memory: state = {call, since, pend, pendN, pendT, cool, lastT} (keep it per coin) */
function checklist(T,o){o=Object.assign({},DEF,o||{});const m15=read(T['15m']),m5=read(T['5m']);if(!m15||!m5)return null;const d=m5.trend,K=T['5m'],N=K.c.length,L=[];
  const dist=d*(m5.close-m5.e20)/m5.atr;let brk=true;for(let q=N-4;q<N-1;q++)if(d>0?K.h[N-1]<=K.h[q]:K.l[N-1]>=K.l[q])brk=false;
  L.push([`5分足の流れ：${d>0?'上':'下'}（20MA>50MA）`,true],[`15分足も同じ向き（参考・逆なら技法1つ多め）`,m15.trend===d]);
  const ride=[[`5分足の20MAが${d>0?'上':'下'}向き`,slope(K,3)===d],[`MACDが${d>0?'上':'下'}向き`,m5.macd===d],[`確定足が${d>0?'陽線で直前3本の高値を更新':'陰線で直前3本の安値を更新'}`,brk&&d*(K.c[N-1]-K.o[N-1])>0],[`RSI ${m5.rsi.toFixed(0)}（${d>0?'50〜75':'25〜50'}）`,d>0?m5.rsi>50&&m5.rsi<75:m5.rsi<50&&m5.rsi>25],[`20MAから離れすぎてない（${dist.toFixed(1)}/1.5）`,dist>0&&dist<=1.5]];
  return {dir:d,base:L,ride}}
function decide(T,st,opt){const o=Object.assign({},DEF,opt||{});st=st||{};const r=raw(T,o),now=r.tf&&r.tf.m5?r.tf.m5.t:0,out={...r,state:st};
  if(!r.tf||!r.tf.m5){out.call=st.call||0;out.why=r.why;return out}
  const newBar=now!==st.lastT;
  if(newBar){const prevT=st.lastT;st.lastT=now;const K=T['5m'],N=K.c.length,c=K.c[N-1];
    /* an active call ends when the big picture turns, or 15m shows a strong opposite candle/technique signal */
    if(st.call){let end='';if(st.sl&&(st.call>0?K.l[N-1]<=st.sl:K.h[N-1]>=st.sl))end='損切りの値段に届いた（判断は外れ）';else if(st.tp&&(st.call>0?K.h[N-1]>=st.tp:K.l[N-1]<=st.tp))end='利確の値段に届いた（判断は当たり）';else if(o.maxHoldMin&&st.since&&now-st.since>=o.maxHoldMin*6e4&&st.call*(c-st.entry)/st.entry<o.fee)end=`${o.maxHoldMin}分たってもプラスになってない → 決済（読みが外れた）`;
      else if(o.maxHoldMin&&st.since&&now-st.since>=o.maxHoldMin*6e4&&!st.be){st.be=1;st.sl=st.entry*(1+st.call*o.fee)/* 60分でプラス → 損切りを建値+手数料に上げて伸ばす */}else if(r.bias!==st.call)end='15分足の流れが変わった';
      else if(RVm&&T['15m']&&T['15m'].c.length>60){const I15=RVm.prep(T['15m'],{}),s15=RVm.scoreBar(I15,T['15m'].c.length-1,-st.call);if(s15.score>=o.exitPts)end='15分足に逆向きのサイン：'+techs(s15)}
      if(end){st.endWhy=end;st.call=0;st.cool=now+o.cooldownMin*6e4;st.trig=null}}
    /* confirm yesterday's signal bar with this closed bar: a long needs no new low and a close above the signal bar's close or its middle */
    /* turn a signal bar into a call: stop beyond the recent extreme, target = rr × risk, and it must pay ≥ tpFeeX × fees */
    const make=(g,note)=>{const A=r.tf.m5.atr;let ext=g.dir>0?g.low:g.high;for(let q=Math.max(0,N-6);q<N;q++)ext=g.dir>0?Math.min(ext,K.l[q]):Math.max(ext,K.h[q]);
      let sl=ext-g.dir*.2*A;if(Math.abs(c-sl)<.5*A)sl=c-g.dir*.5*A;let risk=Math.abs(c-sl);
      if(risk*o.rr/c<o.tpFeeX*o.fee){const K15=T['15m'];if(K15){let e2=ext;for(let q=Math.max(0,K15.c.length-4);q<K15.c.length;q++)e2=g.dir>0?Math.min(e2,K15.l[q]):Math.max(e2,K15.h[q]);sl=e2-g.dir*.2*A;risk=Math.abs(c-sl)}}
      let tpd=o.rr*risk;const a15=r.tf.m15.atr;if(tpd<o.tpFeeX*o.fee*c){if(!o.stretch){st.failWhy=`利確までの幅が手数料の${o.tpFeeX}倍に届かない（動きが小さい）→ 積極モードなら利確を遠くして入る`;return false}tpd=o.tpFeeX*o.fee*c}
      if(o.stretch&&tpd>3*a15){st.failWhy=`手数料に勝つには${(tpd/c*100).toFixed(2)}%動く必要があるけど、今の15分足の動きでは届きそうにない`;return false}
      st.call=g.dir;st.since=now;st.be=0;st.why=g.why+note;st.trig=null;st.entry=c;st.sl=sl;st.tp=c+g.dir*tpd;return true};
    const free=!st.cool||now>=st.cool;
    /* confirm the previous signal bar with this closed bar: no new low (long) / no new high (short) */
    if(!st.call&&st.trig&&st.trig.t===prevT){const g=st.trig,okL=g.dir>0&&K.l[N-1]>g.low,okS=g.dir<0&&K.h[N-1]<g.high;
      if((okL||okS)&&r.bias===g.dir&&free)make(g,'（次の足で確認済み）');
      if(!st.call){st.trig=null;if(!(okL||okS))st.failWhy='サインの次の足で否定された'}}
    if(!st.call&&r.dir){st.trig=Object.assign({dir:r.dir,why:r.why},r.trig);
      /* 積極 mode: enter on the signal bar itself, no waiting for the next bar */
      if(!o.confirm&&free)make(st.trig,'')}}
  if(st.call)out.how=r.timing||!r.tf.m1?'market':'limit';
  out.fam=r.fam||{};out.nf=r.nf||0;out.bias=r.bias||0;out.need=r.need||o.minFam;out.near=r.near||0;
  out.call=st.call||0;if(st.call){out.entry=st.entry;out.sl=st.sl;out.tp=st.tp;const m1=r.tf.m1;out.how=!m1||m1.macd===st.call?'market':'limit'}out.limit=r.tf.m5.e20;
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

/* how much to trade so that hitting the stop loses only riskPct of the account */
function size(entry,sl,equity,riskPct){const d=Math.abs(entry-sl);if(!d||!equity)return null;const qty=equity*riskPct/d,notional=qty*entry;return {qty,notional,lev:notional/equity,loss:equity*riskPct}}
/* replay the engine over history (5m bars; 15m and 1h are built from them, closed groups only). Trades: enter at the confirming close, leave at stop / target (stop first) or when the call ends. */
function backtest(K5,opt){const o=Object.assign({},DEF,opt||{}),N=K5.c.length,out=[];
  const group=(m)=>{const g={t:[],o:[],h:[],l:[],c:[],end:[]};for(let i=0;i<N;i++){const s=Math.floor(K5.t[i]/m)*m,L=g.t.length-1;if(L>=0&&g.t[L]===s){g.h[L]=Math.max(g.h[L],K5.h[i]);g.l[L]=Math.min(g.l[L],K5.l[i]);g.c[L]=K5.c[i];g.end[L]=i}else{g.t.push(s);g.o.push(K5.o[i]);g.h.push(K5.h[i]);g.l.push(K5.l[i]);g.c.push(K5.c[i]);g.end.push(i)}}return g};
  const G15=group(9e5),W=300;
  const take=(G,m,i)=>{let j=-1;for(let q=G.t.length-1;q>=0;q--)if(G.t[q]+m<=K5.t[i]+3e5){j=q;break}if(j<0)return null;const a=Math.max(0,j-W+1),o={};for(const k of ['t','o','h','l','c'])o[k]=Float64Array.from(G[k].slice(a,j+1));return o};
  const sl5=i=>{const a=Math.max(0,i-W+1),o={};for(const k of ['t','o','h','l','c','v'])o[k]=K5[k].subarray?K5[k].subarray(a,i+1):K5[k].slice(a,i+1);return o};
  let st={},pos=null;
  for(let i=400;i<N;i++){const T={'5m':sl5(i),'15m':take(G15,9e5,i),};if(!T['15m'])continue;
    if(pos){const h=K5.h[i],l=K5.l[i];let px=null,how='';
      if(pos.d>0?l<=pos.sl:h>=pos.sl){px=pos.sl;how='sl'}else if(pos.d>0?h>=pos.tp:l<=pos.tp){px=pos.tp;how='tp'}
      const d=ENG.decide(T,st,o);if(st.call&&st.sl)pos.sl=st.sl;if(px==null&&!d.call){px=K5.c[i];how='end'}
      if(px!=null){out.push({p60:(()=>{const j=Math.min(N-1,pos.i+12);return pos.d*(K5.c[j]-pos.en)/pos.en-o.fee})(),t:pos.t,d:pos.d,en:pos.en,sl:pos.sl,tp:pos.tp,xt:K5.t[i],xp:px,ret:pos.d*(px-pos.en)/pos.en-o.fee,how});pos=null}continue}
    const d=ENG.decide(T,st,o);if(d.call&&st.since===K5.t[i]&&st.sl)pos={i,d:d.call,en:st.entry,sl:st.sl,tp:st.tp,t:K5.t[i]}}
  let n=out.length,w=0,sum=0,gw=0,gl=0;for(const t of out){sum+=t.ret;if(t.ret>0){w++;gw+=t.ret}else gl-=t.ret}const avg=n?sum/n:0;let v=0;for(const t of out)v+=(t.ret-avg)**2;const sd=n>1?Math.sqrt(v/(n-1)):0;
  const half=out.filter(t=>t.t>=K5.t[Math.floor(N/2)]),hs=half.reduce((a,t)=>a+t.ret,0),fs=sum-hs;
  const stat={p60:n?out.filter(t=>t.p60>0).length/n:0,n,w,win:n?w/n:0,sum,avg,pf:gl?gw/gl:(gw?9:0),tstat:sd?avg/(sd/Math.sqrt(n)):0,first:fs,second:hs};
  stat.pass=n>=15&&sum>0&&stat.pf>=1.25&&stat.tstat>=1.7&&fs>0&&hs>0;return {trades:out,stat}}
/* how often to trade: 慎重 = fewer, stricter calls; 積極 = one technique is enough, enter on the signal bar, short cooldown */
const MODES={safe:{name:'慎重',strict1h:true,minFam:3,confirm:true,cooldownMin:15,tpFeeX:3},normal:{name:'普通',minFam:2,confirm:true,cooldownMin:15,tpFeeX:3},active:{name:'積極',stretch:true,minFam:1,confirm:false,cooldownMin:0,tpFeeX:2}};
function modeOpt(m){const x=Object.assign({},MODES[m]||MODES.normal);delete x.name;return x}
function tune(K5,base,onStep,mode){const grid=[];for(const rr of [1,1.5,2.5])for(const ride of [true,false])grid.push(Object.assign(modeOpt(mode),{rr,ride}));
  const cut=K5.t[Math.floor(K5.t.length*.6)],st=L=>{const n=L.length,w=L.filter(t=>t.ret>0).length,sum=L.reduce((a,t)=>a+t.ret,0),gw=L.filter(t=>t.ret>0).reduce((a,t)=>a+t.ret,0),gl=-L.filter(t=>t.ret<=0).reduce((a,t)=>a+t.ret,0);
    const avg=n?sum/n:0,sd=n>1?Math.sqrt(L.reduce((a,t)=>a+(t.ret-avg)**2,0)/(n-1)):0;return {p60:n?L.filter(t=>t.p60>0).length/n:0,n,w,win:n?w/n:0,sum,pf:gl?gw/gl:(gw?9:0),tstat:sd?avg/(sd/Math.sqrt(n)):0}};
  const rows=[];grid.forEach((g,k)=>{const B=backtest(K5,Object.assign({},base||{},g));rows.push({opt:g,all:B.stat,sel:st(B.trades.filter(t=>t.t<cut)),val:st(B.trades.filter(t=>t.t>=cut)),trades:B.trades});onStep&&onStep(k+1,grid.length)});
  /* choose by the older part only: biggest total with at least 10 calls */
  const ok=rows.filter(r=>r.sel.n>=10).sort((a,b)=>b.sel.sum-a.sel.sum),best=ok[0]||null;
  const pass=!!(best&&best.sel.sum>0&&best.val.n>=8&&best.val.sum>0&&best.val.pf>=1.1);
  return {rows:rows.map(r=>({opt:r.opt,all:r.all,sel:r.sel,val:r.val})),best:best?{opt:best.opt,sel:best.sel,val:best.val,all:best.all,trades:best.trades}:null,pass,cut}}
const ENG={checklist,MODES,modeOpt,tune,DEF,TFMS,FAMS,pmParse,pmPick,pmJudge,families,read,raw,decide,hold,size,backtest};
if(typeof module!=='undefined')module.exports=ENG;else root.ENG=ENG;
})(typeof self!=='undefined'?self:this);
