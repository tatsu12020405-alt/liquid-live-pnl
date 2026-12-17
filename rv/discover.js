/* DISC — 独自技法の発見。
   ・5分足の「条件」を20個用意（連続陰線、下ヒゲ、出来高急増、値幅の収縮→ブレイク、行き過ぎ、VWAP乖離、ダウ理論の切り上げ…）
   ・その2つ／3つの組み合わせ（約1300通り×買い・売り）を全部、10年分の「勉強用の月」で試す：
     合図の足の終値で入り、30分後（6本後）の終値で出る。手数料込み。重なりは数えない（合図から6本は次を数えない）
   ・成績上位を、勉強に使ってない「答え合わせ用の月」で確認。何千通りも試すと偶然当たる組み合わせが必ず出るので、
     答え合わせは厳しめ（t値2以上・回数20以上・半分以上の年でプラス）
   ・合格したものだけを「独自技法」として本番の判断に入れる
   表示と通知だけ。発注はしない。 */
(function(root){
'use strict';
const H=6;
function ema(a,n){const o=new Float64Array(a.length),k=2/(n+1);let e=a[0];for(let i=0;i<a.length;i++){e=i?a[i]*k+e*(1-k):a[i];o[i]=e}return o}
function sma(a,n){const o=new Float64Array(a.length);let s=0;for(let i=0;i<a.length;i++){s+=a[i];if(i>=n)s-=a[i-n];o[i]=i>=n-1?s/n:NaN}return o}
function rsi(c,n){const o=new Float64Array(c.length).fill(50);let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],up=Math.max(d,0),dn=Math.max(-d,0);if(i<=n){g+=up/n;l+=dn/n}else{g=(g*(n-1)+up)/n;l=(l*(n-1)+dn)/n}if(i>=n)o[i]=l===0?100:100-100/(1+g/l)}return o}
function atr(K,n){const N=K.c.length,o=new Float64Array(N);let a=0;for(let i=0;i<N;i++){const tr=i?Math.max(K.h[i]-K.l[i],Math.abs(K.h[i]-K.c[i-1]),Math.abs(K.l[i]-K.c[i-1])):K.h[i]-K.l[i];a=i<n?(a*i+tr)/(i+1):(a*(n-1)+tr)/n;o[i]=a}return o}

/* the condition library. Each returns two flags for bar i: [long, short] (short = mirror image) */
const NAMES=['3本連続の逆行足（売られすぎ）','長い下ヒゲ（買い戻し）','出来高が平均の2倍','前の足の高値を終値で超えた','値幅が縮んでいた（エネルギー溜め）','12本の高値ブレイク',
  'RSI30以下','RSIが50を上抜け','20MAから1ATR以上下に離れた','5分足の流れが上（20MA>50MA）','MACDヒストグラムが底打ち','終値が足の上側1/4','15分足相当の流れが上',
  'ボリンジャー下限の外','VWAP（4時間）から1ATR以上下','直近30分で2ATR以上の急落','急増した出来高の次の足が小さい（吸収）','安値の切り上げ（ダウ）','ボリンジャー幅が最小圏から拡大','同じ値で2回止まった（二番底）'];
function conds(K){const N=K.c.length,c=K.c,o=K.o,h=K.h,l=K.l,v=K.v||new Float64Array(N).fill(1);
  const e20=ema(c,20),e50=ema(c,50),e60=ema(c,60),e150=ema(c,150),r=rsi(c,14),A=atr(K,14),va=sma(v,20),f=ema(c,12),s=ema(c,26),m=new Float64Array(N);for(let i=0;i<N;i++)m[i]=f[i]-s[i];
  const sg=ema(m,9),hist=new Float64Array(N);for(let i=0;i<N;i++)hist[i]=m[i]-sg[i];
  const sd=new Float64Array(N),bw=new Float64Array(N),mid=sma(c,20);for(let i=19;i<N;i++){let q=0;for(let k=i-19;k<=i;k++)q+=(c[k]-mid[i])**2;sd[i]=Math.sqrt(q/20);bw[i]=sd[i]/mid[i]}
  const pv=new Float64Array(N),vv=new Float64Array(N);for(let i=0;i<N;i++){pv[i]=(i?pv[i-1]:0)+c[i]*v[i];vv[i]=(i?vv[i-1]:0)+v[i]}
  const L=NAMES.map(()=>new Uint8Array(N)),S=NAMES.map(()=>new Uint8Array(N));
  for(let i=60;i<N;i++){const rg=h[i]-l[i]||1e-12,body=Math.abs(c[i]-o[i]),a=A[i]||1e-12;
    const set=(k,lo,sh)=>{L[k][i]=lo?1:0;S[k][i]=sh?1:0};
    set(0,c[i-1]<o[i-1]&&c[i-2]<o[i-2]&&c[i-3]<o[i-3],c[i-1]>o[i-1]&&c[i-2]>o[i-2]&&c[i-3]>o[i-3]);
    const lw=Math.min(o[i],c[i])-l[i],uw=h[i]-Math.max(o[i],c[i]);set(1,lw>=2*body&&lw>=.5*rg,uw>=2*body&&uw>=.5*rg);
    const vs=v[i]>=2*va[i];set(2,vs,vs);
    set(3,c[i]>h[i-1],c[i]<l[i-1]);
    let r12=0,r48=0;for(let k=i-11;k<=i-1;k++)r12+=h[k]-l[k];for(let k=i-47;k<=i-1;k++)r48+=h[k]-l[k];const sq=r12/11<.6*r48/47;set(4,sq,sq);
    let hh=-1e18,ll=1e18;for(let k=i-12;k<i;k++){hh=Math.max(hh,h[k]);ll=Math.min(ll,l[k])}set(5,c[i]>hh,c[i]<ll);
    set(6,r[i]<=30,r[i]>=70);set(7,r[i-1]<50&&r[i]>=50,r[i-1]>50&&r[i]<=50);
    set(8,e20[i]-c[i]>=a,c[i]-e20[i]>=a);set(9,e20[i]>e50[i],e20[i]<e50[i]);
    set(10,hist[i]<0&&hist[i]>hist[i-1]&&hist[i-1]<=hist[i-2],hist[i]>0&&hist[i]<hist[i-1]&&hist[i-1]>=hist[i-2]);
    set(11,c[i]>=h[i]-.25*rg,c[i]<=l[i]+.25*rg);set(12,e60[i]>e150[i],e60[i]<e150[i]);
    set(13,c[i]<mid[i]-2*sd[i],c[i]>mid[i]+2*sd[i]);
    const vw=i>=48?(pv[i]-pv[i-48])/((vv[i]-vv[i-48])||1):c[i];set(14,vw-c[i]>=a,c[i]-vw>=a);
    set(15,c[i-6]-c[i]>=2*a,c[i]-c[i-6]>=2*a);
    const abs=v[i-1]>=2*va[i-1]&&rg<(h[i-1]-l[i-1])*.6;set(16,abs,abs);
    let l6=1e18,h6=-1e18;for(let k=i-9;k<=i-3;k++){l6=Math.min(l6,l[k]);h6=Math.max(h6,h[k])}set(17,Math.min(l[i],l[i-1],l[i-2])>l6,Math.max(h[i],h[i-1],h[i-2])<h6);
    let bmin=1e18;for(let k=i-48;k<i-1;k++)if(bw[k]>0)bmin=Math.min(bmin,bw[k]);const ex=bw[i-1]<=bmin*1.15&&bw[i]>bw[i-1]*1.1;set(18,ex&&c[i]>o[i],ex&&c[i]<o[i]);
    let lo2=1e18,hi2=-1e18;for(let k=i-24;k<=i-6;k++){lo2=Math.min(lo2,l[k]);hi2=Math.max(hi2,h[k])}set(19,Math.abs(l[i]-lo2)<=.25*a&&c[i]>o[i],Math.abs(h[i]-hi2)<=.25*a&&c[i]<o[i])}
  return {L,S,N}}
const COMBOS=(()=>{const out=[],n=NAMES.length;for(let a=0;a<n;a++)for(let b=a+1;b<n;b++){out.push([a,b]);for(let c=b+1;c<n;c++)out.push([a,b,c])}return out})();
/* trades of one rule on one series: enter at the signal close, exit 6 bars later; no overlap */
function trades(F,K,combo,dir,fee,out,h){h=h||H;const X=dir>0?F.L:F.S,N=K.c.length,c=K.c;for(let i=60;i<N-h;i++){let ok=1;for(const k of combo)if(!X[k][i]){ok=0;break}if(!ok)continue;out.push({t:K.t[i],ret:dir*(c[i+h]-c[i])/c[i]-fee});i+=h-1}}
function stat(T){const n=T.length;if(!n)return {n:0,avg:0,sum:0,t:0,win:0};let s=0,w=0;for(const x of T){s+=x.ret;if(x.ret>0)w++}const avg=s/n;let v=0;for(const x of T)v+=(x.ret-avg)**2;const sd=n>1?Math.sqrt(v/(n-1)):0;return {n,avg,sum:s,t:sd?avg/(sd/Math.sqrt(n)):0,win:w/n}}
function name(combo,dir){return (dir>0?'買い：':'売り：')+combo.map(k=>dir>0?NAMES[k]:mirror(NAMES[k])).join('＋')}
function mirror(s){return s.replace('売られすぎ','買われすぎ').replace('下ヒゲ','上ヒゲ').replace('買い戻し','売り戻し').replace('高値を終値で超えた','安値を終値で割った').replace('高値ブレイク','安値ブレイク').replace('RSI30以下','RSI70以上').replace('50を上抜け','50を下抜け').replace('下に離れた','上に離れた').replace('20MA>50MA','20MA<50MA').replace('流れが上','流れが下').replace('底打ち','天井打ち').replace('上側1/4','下側1/4').replace('下限の外','上限の外').replace('1ATR以上下','1ATR以上上').replace('急落','急騰').replace('安値の切り上げ','高値の切り下げ').replace('二番底','二番天井')}
/* the search. studyK / valK: arrays of 5m series. */
function discover(studyK,valK,fee,prog,h){h=h||H;const FS=studyK.map(conds),FV=valK.map(conds),cand=[];let k=0;
  for(const combo of COMBOS)for(const dir of [1,-1]){if(++k%400===0&&prog)prog(`独自技法を探してる… ${k}/${COMBOS.length*2}`);
    const T=[];FS.forEach((F,j)=>trades(F,studyK[j],combo,dir,fee,T,h));if(T.length<40)continue;const s=stat(T);if(s.avg>0&&s.t>=2)cand.push({combo,dir,s})}
  cand.sort((a,b)=>b.s.t-a.s.t);const top=cand.slice(0,25),kept=[];
  for(const x of top){const T=[];FV.forEach((F,j)=>trades(F,valK[j],x.combo,x.dir,fee,T,h));const v=stat(T),years={};for(const t of T){const y=new Date(t.t).getUTCFullYear();(years[y]=years[y]||[]).push(t)}
    const Y=Object.values(years).map(stat),pos=Y.filter(y=>y.sum>0).length;
    const r={h,name:name(x.combo,x.dir),combo:x.combo,dir:x.dir,study:x.s,val:v,posYears:pos,nYears:Y.length};r.pass=v.n>=20&&v.avg>0&&v.t>=2&&pos>=Y.length/2;kept.push(r)}
  return {tested:COMBOS.length*2,studyPassed:cand.length,checked:kept,adopted:kept.filter(r=>r.pass).slice(0,5)}}
/* live: which adopted rules fire on the last closed bar of K */
function live(K,rules){if(!rules||!rules.length||!K||K.c.length<80)return [];const F=conds(K),i=K.c.length-1;
  return rules.filter(r=>{const X=r.dir>0?F.L:F.S;return r.combo.every(k=>X[k][i])})}
const DISC={NAMES,H,COMBOS,conds,trades,stat,discover,live,name};
if(typeof module!=='undefined')module.exports=DISC;else root.DISC=DISC;
})(typeof self!=='undefined'?self:this);
