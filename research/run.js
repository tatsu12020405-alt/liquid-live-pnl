/* 10-year research on real data, run on GitHub Actions (which can reach Binance's official public data).
   Data: data.binance.vision monthly 5m klines (spot), from the first month to last month.
   Months alternate: even = study (choose), odd = check (never used for choosing).
   1) 独自技法: DISC.discover on full months (enter at signal close, exit 30 min later, fees included)
   2) the engine's modes: settings chosen on the first 12 days of study months, checked on the first 12 days of check months
   Output: research/<SYM>.json */
const fs=require('fs'),{execSync}=require('child_process');
global.RV=require('../rv/reversal.js');global.DISC=require('../rv/discover.js');const ENG=require('../rv/engine.js');
const SYM=process.argv[2]||'BTCUSDT',FEE=+(process.argv[3]||.0021),dir=`/tmp/k_${SYM}`;fs.mkdirSync(dir,{recursive:true});
function months(){const out=[],now=new Date();for(let y=2017;y<=now.getUTCFullYear();y++)for(let m=1;m<=12;m++){if(y===now.getUTCFullYear()&&m>=now.getUTCMonth()+1)break;out.push(`${y}-${String(m).padStart(2,'0')}`)}return out}
function load(ym){const f=`${dir}/${SYM}-5m-${ym}.zip`;try{if(!fs.existsSync(f))execSync(`curl -sfL -o ${f} https://data.binance.vision/data/spot/monthly/klines/${SYM}/5m/${SYM}-5m-${ym}.zip`);execSync(`unzip -o -q ${f} -d ${dir}`)}catch(e){return null}
  const csv=`${dir}/${SYM}-5m-${ym}.csv`;if(!fs.existsSync(csv))return null;const L=fs.readFileSync(csv,'utf8').trim().split('\n').filter(x=>/^\d/.test(x));if(L.length<1000)return null;
  const N=L.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  L.forEach((s,i)=>{const a=s.split(',');let t=+a[0];if(t>1e14)t=Math.floor(t/1000);K.t[i]=t;K.o[i]=+a[1];K.h[i]=+a[2];K.l[i]=+a[3];K.c[i]=+a[4];K.v[i]=+a[5]});return {ym,K}}
const cut=(K,n)=>{const o={};for(const k in K)o[k]=K[k].slice(0,n);return o};
const st=T=>{const n=T.length,w=T.filter(t=>t.ret>0).length,s=T.reduce((a,t)=>a+t.ret,0),gw=T.filter(t=>t.ret>0).reduce((a,t)=>a+t.ret,0),gl=-T.filter(t=>t.ret<=0).reduce((a,t)=>a+t.ret,0);const avg=n?s/n:0;let v=0;for(const t of T)v+=(t.ret-avg)**2;const sd=n>1?Math.sqrt(v/(n-1)):0;return {n,w,win:n?w/n:0,sum:s,avg,pf:gl?gw/gl:(gw?9:0),t:sd?avg/(sd/Math.sqrt(n)):0,p60:n?T.filter(t=>t.p60>0).length/n:0}};
const t0=Date.now(),log=s=>console.log(`[${((Date.now()-t0)/1000).toFixed(0)}s] ${s}`);
const M=months().map(load).filter(Boolean);log(`${SYM}: ${M.length} months ${M[0]&&M[0].ym}..${M[M.length-1]&&M[M.length-1].ym}, ${M.reduce((a,m)=>a+m.K.c.length,0)} bars`);
const S=M.filter((m,i)=>i%2===0),V=M.filter((m,i)=>i%2===1);
const D=DISC.discover(S.map(m=>m.K),V.map(m=>m.K),FEE,s=>log(s));log(`discover: tested ${D.tested}, study-passed ${D.studyPassed}, adopted ${D.adopted.length}`);
for(const r of D.checked)log(`  ${r.pass?'PASS':'fail'} ${r.name} study n${r.study.n} avg${(r.study.avg*100).toFixed(3)}% t${r.study.t.toFixed(1)} | check n${r.val.n} win${(r.val.win*100).toFixed(0)}% avg${(r.val.avg*100).toFixed(3)}% t${r.val.t.toFixed(1)} years ${r.posYears}/${r.nYears}`);
const S12=S.map(m=>cut(m.K,12*288)),V12=V.map(m=>cut(m.K,12*288)),modes={};
const run=(Ks,opt)=>{const T=[];for(const K of Ks)for(const t of ENG.backtest(K,opt).trades)T.push(t);return T};
for(const m of ['safe','normal','active']){let best=null;for(const rr of [1.5,2.5])for(const ride of [true,false]){const opt=Object.assign(ENG.modeOpt(m),{rr,ride,fee:FEE});const s=st(run(S12,opt));log(`${m} rr${rr} ride${ride}: n${s.n} win${(s.win*100).toFixed(0)}% sum${(s.sum*100).toFixed(1)}%`);if(s.n>=30&&(!best||s.sum>best.s.sum))best={opt,s}}
  if(!best){modes[m]={n:0,pass:false};continue}const T=run(V12,best.opt),v=st(T),years={};for(const t of T){const y=new Date(t.t).getUTCFullYear();(years[y]=years[y]||[]).push(t)}const Y={};for(const y in years)Y[y]=st(years[y]);
  const pos=Object.values(Y).filter(x=>x.sum>0).length;modes[m]=Object.assign({},v,{v:2,y10:true,opt:best.opt,sel:best.s,years:Y,posYears:pos,nYears:Object.keys(Y).length,pass:v.n>=30&&v.sum>0&&v.pf>=1.1&&pos>=Object.keys(Y).length/2});log(`${m} CHECK: ${JSON.stringify({n:v.n,win:v.win,sum:v.sum,pf:v.pf,pass:modes[m].pass})}`)}
const out={sym:SYM,fee:FEE,at:Date.now(),months:M.length,from:M[0].ym,to:M[M.length-1].ym,bars:M.reduce((a,m)=>a+m.K.c.length,0),disc:D,modes};
fs.writeFileSync(`research/${SYM}.json`,JSON.stringify(out));log('done');
