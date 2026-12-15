/* Unit tests for rv/reversal.js — run: node rv/test.js
   Each pattern is built from dummy candles, checked for the up-reversal (dir=+1),
   then mirrored (price reflected around a level) and checked for the down-reversal (dir=-1). */
const RV=require('./reversal.js');
let pass=0,fail=0;const ok=(cond,name)=>{if(cond){pass++}else{fail++;console.log('  ✗',name)}};

/* builder: bars as [o,h,l,c,v]; 5-minute spacing starting at a fixed UTC time */
const T0=Date.UTC(2026,11,1,0,0);
function mk(bars,ms=3e5,t0=T0){const N=bars.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  bars.forEach((b,i)=>{K.t[i]=t0+i*ms;K.o[i]=b[0];K.h[i]=b[1];K.l[i]=b[2];K.c[i]=b[3];K.v[i]=b[4]==null?100:b[4]});return K}
const mirror=(bars,M=20000)=>bars.map(([o,h,l,c,v])=>[M-o,M-l,M-h,M-c,v]);
/* a steady decline: each bar opens at the previous close and closes `step` lower, small wicks */
function decline(n,start=10000,step=8,wick=3){const out=[];let p=start;for(let i=0;i<n;i++){const o=p,c=p-step;out.push([o,o+wick,c-wick,c,100]);p=c}return out}
function rally(n,start,step=8,wick=3){const out=[];let p=start;for(let i=0;i<n;i++){const o=p,c=p+step;out.push([o,c+wick,o-wick,c,100]);p=c}return out}
const last=b=>b[b.length-1][3];
const cfg0={w:{},levels:[3,5,7]};
function has(bars,key,dir=1,cfg=cfg0){const K=mk(bars),I=RV.prep(K,cfg);return RV.scoreBar(I,K.c.length-1,dir).items.some(x=>x.k===key)}
function both(name,bars,key,cfg){ok(has(bars,key,1,cfg),name+' ↑');ok(has(mirror(bars),key,-1,cfg),name+' ↓ (mirror)')}

console.log('candles');
{const b=decline(80),p=last(b);b.push([p,p+2,p-40,p-1,100]);both('ハンマー',b,'candle')}
{const b=decline(80),p=last(b);b.push([p,p+1,p-12,p-10,100]);b.push([p-11,p+6,p-12,p+5,100]);both('陽の包み足',b,'candle')}
{const b=decline(80),p=last(b);b.push([p,p+1,p-25,p-24,100]);b.push([p-25,p-23,p-28,p-26,100]);b.push([p-26,p-10,p-27,p-11,100]);both('明けの明星',b,'candle')}
{const b=decline(80),p=last(b);b.push([p,p+2,p-40,p-1,400]);both('形＋出来高急増',b,'candleVol')}
{const b=decline(80),p=last(b);b.push([p,p+2,p-40,p-1,100]);ok(!has(b,'candleVol'),'出来高が普通なら+1しない')}

console.log('Granville / MA');
{const b=decline(60);let p=last(b);for(let i=0;i<12;i++){b.push([p,p+3,p-3,p+0.5,100]);p+=0.5}
 const K=mk(b),I=RV.prep(K,cfg0);const ma=I.ma1[K.c.length-1];b.push([p,ma+30,p-2,ma+25,100]);both('20MAを上抜けて確定',b,'maCross')}
{const b=decline(60,10000,4);let p=last(b);b.push([p,p+1,p*0.955,p*0.957,100]);p=p*0.957;b.push([p,p*1.006,p-2,p*1.005,100]);both('乖離3%からの反発',b,'devBounce')}

console.log('MACD');
{const b=decline(60,10000,4);let p=last(b);for(let k=0;k<8;k++){b.push([p,p+2,p-22,p-20,100]);p-=20}let found=false;
 for(const st of [16,13,10,8,6,4,3]){b.push([p,p+2,p-st-2,p-st,100]);p-=st;const K=mk(b),I=RV.prep(K,cfg0),i=K.c.length-1;if(I.hs[i]<0&&I.hs[i]>I.hs[i-1]&&I.hs[i-1]>I.hs[i-2]&&I.hs[i-2]>I.hs[i-3]){found=true;break}}
 ok(found,'（テスト用データでヒストグラムが3本縮む場面ができた）');both('ヒストグラムがマイナスで3本縮む',b,'histShrink')}
{const b=decline(60,10000,10);let p=last(b);let found=false;for(let k=0;k<30&&!found;k++){b.push([p,p+12,p-2,p+10,100]);p+=10;const K=mk(b),I=RV.prep(K,cfg0),i=K.c.length-1;if(I.m[i-1]<=I.sg[i-1]&&I.m[i]>I.sg[i])found=true}
 both('MACDゴールデンクロス',b,'macdCross')}
/* divergence: sharp drop to low A, bounce, slow drift to a slightly lower low B, then two bars up to confirm B */
function divBars(){const b=decline(60,10000,6);let p=last(b);
  for(let k=0;k<6;k++){b.push([p,p+2,p-32,p-30,100]);p-=30}            // sharp leg down
  b.push([p,p+1,p-6,p+0,100]);                                            // low A
  for(let k=0;k<6;k++){b.push([p,p+16,p-2,p+15,100]);p+=15}             // bounce
  for(let k=0;k<12;k++){b.push([p,p+2,p-10,p-8,100]);p-=8}              // slow drift lower
  b.push([p,p+2,p-20,p-1,100]);p-=1;                                      // low B (lower than A)
  for(let k=0;k<2;k++){b.push([p,p+8,p-1,p+7,100]);p+=7}                // confirm swing low
  return b}
{const b=divBars();both('MACD強気ダイバージェンス',b,'macdDiv');both('RSI強気ダイバージェンス',b,'rsiDiv')}

console.log('RSI');
{const b=decline(60,10000,2);let p=last(b);for(let k=0;k<10;k++){b.push([p,p+1,p-41,p-40,100]);p-=40}let found=false;
 for(let k=0;k<20;k++){b.push([p,p+16,p-2,p+15,100]);p+=15;const K=mk(b),I=RV.prep(K,cfg0),i=K.c.length-1;if(I.r[i-1]<=30&&I.r[i]>30){found=true;break}}
 ok(found,'（テスト用データでRSIが30を上抜けた）');both('RSIが30を上抜け',b,'rsiCross')}

console.log('volume / structure');
{const b=decline(80),p=last(b);b.push([p,p+2,p-80,p-75,500]);b.push([p-75,p-70,p-78,p-72,150]);b.push([p-72,p-66,p-76,p-68,120]);both('セリングクライマックス後に下げ止まり',b,'climax')}
{const b=decline(80),p=last(b);b.push([p,p+2,p-80,p-75,500]);b.push([p-75,p-70,p-90,p-85,150]);ok(!has(b,'climax'),'安値を更新したらクライマックス扱いしない')}
/* higher low: low A, bounce, higher low B, confirmed, close above B */
function hlBars(){const b=decline(60,10000,10);let p=last(b);b.push([p,p+2,p-20,p-15,100]);p-=15;  // A
  for(let k=0;k<5;k++){b.push([p,p+12,p-1,p+10,100]);p+=10}
  for(let k=0;k<4;k++){b.push([p,p+1,p-9,p-8,100]);p-=8}                // pull back, stays above A
  for(let k=0;k<2;k++){b.push([p,p+7,p-1,p+6,100]);p+=6}                // confirm B
  return b}
{const b=hlBars();both('二番底（安値の切り上げ）',b,'higherLow')}
/* structure break: decline with a lower swing high, then a close above it */
{const b=decline(60,10000,6);let p=last(b);for(let k=0;k<3;k++){b.push([p,p+6,p-1,p+5,100]);p+=5}  // small bounce → swing high
 const sh=p+6;for(let k=0;k<4;k++){b.push([p,p+1,p-7,p-6,100]);p-=6}
 for(let k=0;k<3;k++){b.push([p,p+6,p-1,p+5,100]);p+=5}b.push([p,sh+12,p-1,sh+8,100]);both('戻り高値を上抜け（構造の転換）',b,'structBreak')}

console.log('pivots');
{/* day 1 (previous day): H=10100 L=9900 C=9950 → P=9983.3 S1=9866.7 */
 const day=[];for(let i=0;i<288;i++){const c=i===287?9950:10000;day.push([10000,i===10?10100:10002,i===20?9900:9998,c,100])}
 const d2=decline(80,9950,1,1);let p=last(d2);const S1=2*((10100+9900+9950)/3)-10100;
 d2.push([p,p+1,S1+10,S1+12,100]);const b=day.concat(d2);
 const K=mk(b),I=RV.prep(K,cfg0),pv=I.pv[K.c.length-1];ok(Math.abs(pv.S1-S1)<1e-6&&Math.abs(pv.R3-(10100+2*(pv.P-9900)))<1e-6,'クラシックピボットの計算');
 ok(has(b,'pivNear'),'S1の±0.3%以内で接近');
 const b2=day.concat(decline(80,9950,1,1));let q=last(b2);while(q>S1+5){b2.push([q,q+1,q-3,q-2,100]);q-=2}b2.push([q,q+1,S1-25,S1-20,100]);b2.push([S1-20,S1+15,S1-22,S1+12,100]);ok(has(b2,'pivReclaim'),'割ったS1を確定足で再奪還');
 const tz=RV.prep(mk(b),{dayTZ:9});ok(tz.pv[K.c.length-1]&&Math.abs(tz.pv[K.c.length-1].P-I.pv[K.c.length-1].P)>0,'日の区切りを変えるとピボットも変わる')}

console.log('context / levels / higher timeframe');
{const b=rally(80),p=last(b);b.push([p,p+2,p-40,p-1,100]);const K=mk(b),I=RV.prep(K,cfg0);ok(RV.scoreBar(I,K.c.length-1,1).score===0,'上昇中は上方向の反転を数えない')}
{const C=RV.cfgOf({});ok(RV.level(2,C)===0&&RV.level(3,C)===1&&RV.level(6,C)===2&&RV.level(7,C)===3,'レベル境界 3/5/7');
 const C2=RV.cfgOf({levels:[2,4,6]});ok(RV.level(4,C2)===2,'閾値を設定で変えられる')}
{const C=RV.cfgOf({w:{candle:5}});ok(C.w.candle===5&&C.w.maCross===2,'配点を設定で変えられる')}
{/* same pattern on a 5m and a 15m series: the 15m score is >=3 so the 5m total gets x1.5 */
 const b=decline(80),p=last(b);b.push([p,p+2,p-40,p-1,400]);b.push([p-1,p+30,p-3,p+25,100]);
 const K=mk(b),KH=mk(b,9e5,T0-80*9e5+ (b.length)*3e5 - (b.length)*9e5);
 const plain=RV.scan(K,cfg0).list.filter(x=>x.dir>0&&x.i===K.c.length-1)[0];
 const withH=RV.scan(K,{htfMult:1.5},3e5,mk(b,9e5,T0-200*9e5),9e5).list.filter(x=>x.dir>0&&x.i===K.c.length-1)[0];
 ok(plain&&withH&&(withH.htf?Math.abs(withH.score-plain.raw*1.5)<1e-9:withH.score===plain.raw),'上位足一致のとき合計×1.5（一致しないときは素点のまま）');
 /* force agreement: HTF = the same bars on an aligned grid ending before the last LTF bar */
 const c2={htfMult:1.5,levels:[2,5,7]};const r2=RV.scan(K,c2,3e5,mk(b),3e5).list.find(x=>x.dir>0&&x.i===K.c.length-2);
 const r1=RV.scan(K,{levels:[2,5,7]}).list.find(x=>x.dir>0&&x.i===K.c.length-2);ok(r1&&r2&&r2.htf&&Math.abs(r2.score-r1.raw*1.5)<1e-9,'上位足で同方向スコアが黄以上なら×1.5')}

console.log('no repaint');
{let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648};const b=[];let p=10000;
 for(let i=0;i<500;i++){const o=p,c=p*(1+(rnd()-.5)*.01);b.push([o,Math.max(o,c)*(1+rnd()*.003),Math.min(o,c)*(1-rnd()*.003),c,50+rnd()*200]);p=c}
 const full=RV.scan(mk(b),cfg0).list;let same=true;for(const cut of [200,300,420]){const part=RV.scan(mk(b.slice(0,cut)),cfg0).list;
   const a=full.filter(x=>x.i<cut).map(x=>x.i+':'+x.dir+':'+x.score).join(),c=part.map(x=>x.i+':'+x.dir+':'+x.score).join();if(a!==c)same=false}
 ok(same,'後から来た足で過去の判定が変わらない（確定足のみ）')}

console.log('backtest / csv');
{const b=divBars();for(let k=0;k<70;k++){const p=last(b);b.push([p,p+9,p-1,p+8,100])}const r=RV.backtest(mk(b),cfg0,3e5,null,0,[5,20,60],.3);
 ok(r.alerts.length>0&&[1,2,3].every(l=>r.rows[l].length===3),'バックテストの表ができる');const txt=RV.csv(r.alerts,'BTC','5m');ok(txt.split('\n').length===r.alerts.length+1&&txt.startsWith('時刻'),'CSVの行数とヘッダー')}

console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
