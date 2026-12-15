/* RV — 急反転の前兆スコア（表示と通知だけ。発注はしない）
   dir=+1: 下落中 → 上方向への反転   dir=-1: 上昇中 → 下方向への反転（すべて逆）
   判定は確定した足だけで行う（呼び出し側が未確定の足を渡さないこと）。DOMなし、ブラウザとnodeの両方で動く。 */
(function(root){
'use strict';

const DEF={
  maFast:20, maSlow:50,
  dayTZ:0,                // 日足の区切り：0=UTC 0時(日本時間9時) / 9=日本時間0時
  pivotBand:.3,           // S/Rの±何%以内で「接近」
  reclaimLook:3,          // 何本前までに割っていたら「再奪還」とみなすか
  devPct:3,               // 20MAとの乖離（%）
  volSpike:1.8,           // 出来高急増＝直近20本平均の何倍
  climaxVol:2,            // セリングクライマックスの出来高倍率
  climaxBodyATR:1.5,      // 大陰線＝実体がATRの何倍以上
  swingK:2,               // 山・谷を確定させる左右の本数
  divLook:40,             // ダイバージェンスで遡る本数
  fresh:4,                // 山・谷が確定してから何本以内なら有効
  trendCtx:true,          // 下落中（上昇中）のときだけ判定する
  htfMult:1.5,            // 上位足でも同方向なら倍率
  levels:[3,5,7],         // 黄・オレンジ・赤
  w:{ pivNear:1, pivReclaim:2, candle:1, candleVol:1, devBounce:1, maCross:2,
      histShrink:1, macdCross:1, macdDiv:2, rsiCross:1, rsiDiv:2, climax:2, higherLow:1, structBreak:2 }
};
const LABEL={pivNear:'ピボット接近',pivReclaim:'ピボット再奪還',candle:'ローソク足の形',candleVol:'形＋出来高急増',devBounce:'乖離からの反発',maCross:'20MAを抜けて確定',
  histShrink:'ヒストグラム縮小(3本)',macdCross:'MACDクロス',macdDiv:'MACDダイバージェンス',rsiCross:'RSIが30/70を抜けた',rsiDiv:'RSIダイバージェンス',climax:'クライマックス後の止まり',higherLow:'二番底/二番天井',structBreak:'構造の転換'};
function cfgOf(c){const o=JSON.parse(JSON.stringify(DEF));if(c)for(const k in c){if(k==='w')Object.assign(o.w,c.w);else o[k]=c[k]}return o}

/* ---------- indicators ---------- */
function sma(a,n){const o=new Float64Array(a.length).fill(NaN);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=n)s-=a[i-n];if(i>=n-1)o[i]=s/n}return o}
function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function rsi(c,n=14){const N=c.length,o=new Float64Array(N).fill(50);let g=0,l=0;
  for(let i=1;i<N;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;if(i<=n){g+=G/n;l+=L/n}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}if(i>=n)o[i]=l?100-100/(1+g/l):100}return o}
function atr(K,n=14){const N=K.c.length,o=new Float64Array(N);let a=0;
  for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n;o[i]=a}return o}
/* classic daily pivots from the previous day; dayTZ shifts the day boundary */
function pivots(K,tz){const D=864e5,off=tz*36e5,N=K.c.length,days=new Map(),out=new Array(N);
  for(let i=0;i<N;i++){const d=Math.floor((K.t[i]+off)/D),x=days.get(d);if(!x)days.set(d,{h:K.h[i],l:K.l[i],c:K.c[i]});else{x.h=Math.max(x.h,K.h[i]);x.l=Math.min(x.l,K.l[i]);x.c=K.c[i]}}
  for(let i=0;i<N;i++){const p=days.get(Math.floor((K.t[i]+off)/D)-1);if(!p){out[i]=null;continue}const P=(p.h+p.l+p.c)/3,R=p.h-p.l;
    out[i]={P,R1:2*P-p.l,S1:2*P-p.h,R2:P+R,S2:P-R,R3:p.h+2*(P-p.l),S3:p.l-2*(p.h-P)}}return out}
function prep(K,c){const C=cfgOf(c),N=K.c.length,v=K.v||new Float64Array(N);
  const f=ema(K.c,12),s=ema(K.c,26),m=new Float64Array(N);for(let i=0;i<N;i++)m[i]=f[i]-s[i];const sg=ema(m,9),hs=new Float64Array(N);for(let i=0;i<N;i++)hs[i]=m[i]-sg[i];
  const va=new Float64Array(N).fill(NaN);let vs=0;for(let i=0;i<N;i++){if(i>=1){vs+=v[i-1];if(i>20)vs-=v[i-21];if(i>=20)va[i]=vs/20}}   // average of the 20 bars BEFORE i
  return {K,N,v,va,C,ma1:sma(K.c,C.maFast),ma2:sma(K.c,C.maSlow),m,sg,hs,r:rsi(K.c),a:atr(K),pv:pivots(K,C.dayTZ)}}

/* adverse-side swing points confirmed by bar i (k bars on each side); dir>0 → swing lows of l, dir<0 → swing highs of h */
function swings(I,i,dir,adverse){const {K,C}=I,k=C.swingK,X=(dir>0)===adverse?K.l:K.h,s=(dir>0)===adverse?1:-1,out=[];
  for(let j=i-k;j>=Math.max(k,i-C.divLook-k);j--){let ok=true;for(let q=1;q<=k;q++){if(s*(X[j]-X[j-q])>=0||s*(X[j]-X[j+q])>0){ok=false;break}}if(ok)out.push(j)}return out}

/* ---------- the score for one closed bar ---------- */
function scoreBar(I,i,dir){
  const {K,C,ma1,ma2,m,sg,hs,r,a,pv,v,va}=I,W=C.w,o=K.o,h=K.h,l=K.l,c=K.c,items=[];if(i<Math.max(C.maSlow,35))return {score:0,items};
  const add=(k,extra)=>{if(W[k])items.push({k,label:LABEL[k]+(extra?'（'+extra+'）':''),pts:W[k]})};
  const X=dir>0?l:h, A=a[i]||1e-9;
  /* context: only look for an up-turn while falling (and the reverse) */
  if(C.trendCtx&&!(dir*(ma1[i]-ma1[i-5])<0||dir*(c[i]-ma2[i])<0))return {score:0,items,ctx:false};
  /* 1. pivots */
  const P=pv[i];if(P){const lv=dir>0?[['S1',P.S1],['S2',P.S2],['S3',P.S3]]:[['R1',P.R1],['R2',P.R2],['R3',P.R3]];
    for(const [n,x] of lv){const d=Math.min(Math.abs(X[i]-x),Math.abs(c[i]-x))/x*100;if(d<=C.pivotBand){add('pivNear',n);break}}
    for(const [n,x] of lv){if(dir*(c[i]-x)>0){let broke=false;for(let j=i-1;j>=i-C.reclaimLook&&j>=0;j--){if(dir*(c[j]-x)<0){broke=true;break}}if(broke&&dir*(c[i-1]-x)<=0){add('pivReclaim',n);break}}}}
  /* 2. candles */
  const body=Math.abs(c[i]-o[i]),rng=h[i]-l[i],adv=dir>0?Math.min(o[i],c[i])-l[i]:h[i]-Math.max(o[i],c[i]),fav=dir>0?h[i]-Math.max(o[i],c[i]):Math.min(o[i],c[i])-l[i];
  let cd='';if(rng>.3*A){
    if(adv>=2*body&&fav<=Math.max(body*.5,rng*.1)&&adv>=.5*rng)cd=dir>0?'ハンマー':'流れ星';
    else if(adv>=2*body&&adv>=.4*rng)cd=dir>0?'長い下ヒゲ':'長い上ヒゲ';}
  if(!cd&&i>=1&&dir*(c[i-1]-o[i-1])<0&&dir*(c[i]-o[i])>0&&body>Math.abs(c[i-1]-o[i-1])&&dir*(c[i]-o[i-1])>=0&&dir*(o[i]-c[i-1])<=0)cd=dir>0?'陽の包み足':'陰の包み足';
  if(!cd&&i>=2){const b0=Math.abs(c[i-2]-o[i-2]),b1=Math.abs(c[i-1]-o[i-1]),mid=(o[i-2]+c[i-2])/2;
    if(dir*(c[i-2]-o[i-2])<0&&b0>=.6*A&&b1<=.35*b0&&dir*(c[i]-o[i])>0&&dir*(c[i]-mid)>0)cd=dir>0?'明けの明星':'宵の明星'}
  const spike=v[i]>0&&va[i]>0&&v[i]>=C.volSpike*va[i];
  if(cd){add('candle',cd);if(spike)add('candleVol',(v[i]/va[i]).toFixed(1)+'倍')}
  /* 3. Granville / moving average */
  const dev=dir*(ma1[i]-X[i])/ma1[i]*100;
  if(dev>=C.devPct&&dir*(c[i]-o[i])>0)add('devBounce',dev.toFixed(1)+'%');
  if(dir*(c[i-1]-ma1[i-1])<=0&&dir*(c[i]-ma1[i])>0)add('maCross',C.maFast+'MA');
  /* 4. MACD */
  if(dir*hs[i]<0&&dir*(hs[i]-hs[i-1])>0&&dir*(hs[i-1]-hs[i-2])>0&&dir*(hs[i-2]-hs[i-3])>0)add('histShrink');
  if(dir*(m[i-1]-sg[i-1])<=0&&dir*(m[i]-sg[i])>0)add('macdCross',dir>0?'GC':'DC');
  /* divergences use the two latest adverse swings; only while the newest swing is fresh */
  const sw=swings(I,i,dir,true);
  if(sw.length>=2&&i-sw[0]<=C.fresh+C.swingK){const j2=sw[0];let j1=-1;for(const j of sw.slice(1))if(j2-j>=5){j1=j;break}
    if(j1>=0&&dir*(X[j2]-X[j1])<0){
      if(dir*(m[j2]-m[j1])>0&&dir*m[j1]<0)add('macdDiv');
      if(dir*(r[j2]-r[j1])>0&&(dir>0?r[j1]<45:r[j1]>55))add('rsiDiv')}}
  /* 5. RSI back out of 30 / 70 */
  if(dir>0?r[i-1]<=30&&r[i]>30:r[i-1]>=70&&r[i]<70)add('rsiCross',dir>0?'30上抜け':'70下抜け');
  /* 6. selling (buying) climax then the fall stops */
  for(let j=i-1;j>=i-3&&j>=1;j--){const bj=Math.abs(c[j]-o[j]);
    if(dir*(c[j]-o[j])<0&&bj>=C.climaxBodyATR*(a[j-1]||A)&&va[j]>0&&v[j]>=C.climaxVol*va[j]){let held=true;for(let q=j+1;q<=i;q++)if(dir*(X[q]-X[j])<0){held=false;break}
      if(held){add('climax',(v[j]/va[j]).toFixed(1)+'倍');break}}}
  /* 7. structure: higher low (lower high) and break of the last counter-swing */
  if(sw.length>=2&&i-sw[0]<=C.fresh+C.swingK){const j2=sw[0];let j1=-1;for(const j of sw.slice(1))if(j2-j>=5){j1=j;break}
    if(j1>=0&&dir*(X[j2]-X[j1])>0){let lowest=true;for(let q=Math.max(0,j1-C.divLook);q<j2;q++)if(dir*(X[q]-X[j1])<0){lowest=false;break}if(lowest&&dir*(c[i]-X[j2])>0)add('higherLow')}}
  const fs=swings(I,i,dir,false);if(fs.length){const jh=fs[0],Y=dir>0?h:l;if(dir*(c[i]-Y[jh])>0&&dir*(c[i-1]-Y[jh])<=0)add('structBreak')}
  return {score:items.reduce((s,x)=>s+x.pts,0),items,ctx:true}}

function level(score,C){const L=C.levels;return score>=L[2]?3:score>=L[1]?2:score>=L[0]?1:0}
/* higher-timeframe lookup: index of the last HTF bar that had closed by the end of LTF bar i */
function htfMap(I,ms,IH,msH){const out=new Int32Array(I.N).fill(-1);let j=-1;for(let i=0;i<I.N;i++){const end=I.K.t[i]+ms;while(j+1<IH.N&&IH.K.t[j+1]+msH<=end)j++;out[i]=j}return out}
/* scan every closed bar (both directions). ms / KH / msH optional (no HTF without them). */
function scan(K,cfg,ms,KH,msH,from){const I=prep(K,cfg),C=I.C,out=[];let IH=null,map=null;const hc=new Map();
  if(KH&&KH.c.length>60){IH=prep(KH,cfg);map=htfMap(I,ms,IH,msH)}
  const hscore=(j,dir)=>{const k=j*2+(dir>0?0:1);if(!hc.has(k))hc.set(k,j>=0?scoreBar(IH,j,dir).score:0);return hc.get(k)};
  for(let i=Math.max(from||0,1);i<I.N;i++)for(const dir of [1,-1]){const s=scoreBar(I,i,dir);if(!s.score)continue;let score=s.score,htf=false;
    if(IH&&map[i]>=0&&hscore(map[i],dir)>=C.levels[0]){score*=C.htfMult;htf=true}
    const lv=level(score,C);out.push({i,t:K.t[i],px:K.c[i],dir,raw:s.score,score,htf,level:lv,items:s.items})}
  return {I,list:out}}
/* backtest: after each alert, did price move the reversal way N bars later? also "空振り" = never moved mfePct% the reversal way within N bars */
function backtest(K,cfg,ms,KH,msH,Ns,mfePct){const {list}=scan(K,cfg,ms,KH,msH),N=K.c.length,rows={};
  for(const lv of [1,2,3])rows[lv]=Ns.map(n=>({n,cnt:0,hit:0,sum:0,miss:0}));
  for(const al of list){if(!al.level)continue;Ns.forEach((n,k)=>{const i=al.i;if(i+n>=N)return;const R=rows[al.level][k],ret=al.dir*(K.c[i+n]-K.c[i])/K.c[i];
    let mfe=0;for(let q=i+1;q<=i+n;q++){const x=al.dir>0?K.h[q]:K.l[q];mfe=Math.max(mfe,al.dir*(x-K.c[i])/K.c[i])}
    R.cnt++;if(ret>0)R.hit++;R.sum+=ret;if(mfe*100<mfePct)R.miss++})}
  return {rows,alerts:list.filter(x=>x.level)}}
function csv(alerts,coin,iv){const q=s=>'"'+String(s).replace(/"/g,'""')+'"',jst=t=>new Date(t+9*36e5).toISOString().slice(0,19).replace('T',' ');
  return ['時刻(JST),銘柄,足,方向,価格,スコア,素点,上位足一致,レベル,内訳'].concat(alerts.map(a=>[jst(a.t),coin,iv,a.dir>0?'上方向反転':'下方向反転',a.px,a.score,a.raw,a.htf?'あり':'',['','黄','オレンジ','赤'][a.level],q(a.items.map(x=>x.label+'+'+x.pts).join(' / '))].join(','))).join('\n')}

const RV={DEF,LABEL,cfgOf,prep,pivots,scoreBar,level,scan,backtest,csv,sma,ema,rsi,atr};
if(typeof module!=='undefined')module.exports=RV;else root.RV=RV;
})(typeof self!=='undefined'?self:this);
