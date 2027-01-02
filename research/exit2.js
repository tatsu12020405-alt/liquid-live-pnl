/* ふつう / 多め on BTC: same entries, later exits. Chosen on the older half of 2 years, checked on the newer half, then since Dec 18 (when the signal started).
   Exit = [stop widening w, start trailing after +g R, trail distance k ATR, hold at most H bars, leave on an opposite call o]. Stop is checked first. Fee 0.21%. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js'),sleep=ms=>new Promise(r=>setTimeout(r,ms));const FEE=.0021;
async function get(){const K={t:[],o:[],h:[],l:[],c:[],v:[]};let t=Date.now()-730*864e5;while(t<Date.now()-3e5){let r;for(let a=0;a<5;a++){try{r=await(await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=5m&startTime=${t}&limit=1000`)).json();break}catch(e){await sleep(2000)}}
  if(!Array.isArray(r)||!r.length)break;for(const x of r){K.t.push(+x[0]);K.o.push(+x[1]);K.h.push(+x[2]);K.l.push(+x[3]);K.c.push(+x[4]);K.v.push(+x[5])}t=+r[r.length-1][0]+3e5;await sleep(50)}return K}
function calls(K,more){SIMPLE.more=more;const o=[];for(let n=300;n<K.c.length-1;n++){const s={};for(const k in K)s[k]=K[k].slice(n-300,n);const r=SIMPLE.read(s,null,1e15);if(r&&r.call&&Math.abs(r.close-r.sl)>0)o.push({i:n-1,d:r.call,sl:r.sl,a:r.atr})}return o}
function run(K,C,[w,g,k,H,o],from,to){const T=[];let q=0;while(q<C.length&&K.t[C[q].i]<from)q++;
  while(q<C.length){const x=C[q];if(K.t[x.i]>=to)break;const d=x.d,en=K.c[x.i],R=Math.abs(en-x.sl)*w;let sl=en-d*R,best=en,out=null,j=x.i+1,z=q+1;
    for(;j<K.c.length;j++){if(d>0?K.l[j]<=sl:K.h[j]>=sl){out=d>0?Math.min(K.o[j],sl):Math.max(K.o[j],sl);break}
      while(z<C.length&&C[z].i<j)z++;if((o&&z<C.length&&C[z].i===j&&C[z].d===-d)||j-x.i>=H){out=K.c[j];break}
      best=d>0?Math.max(best,K.h[j]):Math.min(best,K.l[j]);if(d*(best-en)>=g*R){const s=d>0?Math.max(en*1.0021,best-k*x.a):Math.min(en*.9979,best+k*x.a);sl=d>0?Math.max(sl,s):Math.min(sl,s)}}
    if(out==null)break;T.push({r:d*(out-en)/en-FEE,b:j-x.i});while(q<C.length&&C[q].i<j)q++}
  const n=T.length,win=T.filter(t=>t.r>0),s=T.reduce((a,t)=>a+t.r,0),b=T.map(t=>t.b).sort((a,b)=>a-b);let e=0,p=0,dd=0;for(const t of T){e+=t.r;p=Math.max(p,e);dd=Math.max(dd,p-e)}
  return{n,win:n?win.length/n:0,avg:n?s/n:0,sum:s,aw:win.length?win.reduce((a,t)=>a+t.r,0)/win.length:0,b:b[n>>1]||0,dd}}
const pc=(x,d=1)=>(x>=0?'+':'')+(x*100).toFixed(d)+'%',sh=s=>`${s.n}回 勝率${Math.round(s.win*100)}% 1回${pc(s.avg,3)} 合計${pc(s.sum)} 勝ち平均${pc(s.aw,2)} 持つ時間${(s.b/12).toFixed(1)}h`;
(async()=>{const K=await get(),t0=K.t[0],t1=K.t[K.t.length-1]+1,mid=(t0+t1)/2,ST=Date.parse('2026-12-17T15:00:00Z'),L=[],G=[];
  for(const w of[1,1.5,2,3])for(const g of[1,2,3])for(const k of[1.5,3,5,8,12])for(const H of[48,144,288])for(const o of[0,1])G.push([w,g,k,H,o]);
  for(const more of[false,true]){const C=calls(K,more),now=[1,1,1.5,48,0],P=[[t0,mid],[mid,ST],[ST,t1]];const row=(nm,p)=>L.push(`${nm} ${JSON.stringify(p)}`,...P.map(([a,b],i)=>`   ${['前半1年','後半1年','12/18〜'][i]} ${sh(run(K,C,p,a,b))}`));
    L.push(`===== ${more?'多め':'ふつう'}（${G.length}通り） [損切り幅,+R,追いかけATR,最大本数,逆合図で出る]`);row('今',now);
    const R=G.map(p=>({p,a:run(K,C,p,t0,mid)})).sort((x,y)=>y.a.avg-x.a.avg);R.slice(0,5).forEach((r,i)=>row('前半'+(i+1)+'位',r.p));
    const nb=run(K,C,now,mid,ST).avg,all=G.map(p=>run(K,C,p,mid,ST));L.push(`後半で今より良い ${all.filter(x=>x.avg>nb).length}/${G.length}、後半でプラス ${all.filter(x=>x.avg>0).length}/${G.length}`);
    for(const k of[1.5,3,5,8,12]){const v=G.map((p,i)=>[p,all[i]]).filter(x=>x[0][2]===k);L.push(`  追いかけ${k}ATR 後半の1回平均 ${pc(v.reduce((a,x)=>a+x[1].avg,0)/v.length,3)}`)}}
  fs.writeFileSync('research/exit2.txt',L.join('\n'));console.log(L.join('\n'))})();
