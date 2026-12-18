/* Heavy number crunching off the main thread, so the screen never freezes:
   engine backtests (chart ▲▼), the lab's settings search, the technique lab, and the 30-minute forecast model. */
importScripts('reversal.js','lab.js','discover.js','engine.js','simple.js','../predict/core.js');
const FCM={};/* per coin: trained 30-minute model (kept here; functions can't leave the worker) */
function fcStats(R){const T=R.testRows;let n=0,a=0,nC=0,aC=0;T.p.forEach((p,j)=>{const r=T.ret[j];if(!r)return;const ok=(p>=.5)===(r>0);n++;if(ok)a++;if(Math.abs(p-.5)>=.06){nC++;if(ok)aC++}});
  const base=R.baselines?R.baselines.alwaysUp:.5,acc=n?a/n:.5,accC=nC?aC/nC:.5,z=n?(acc-base)/Math.sqrt(base*(1-base)/n):0,zC=nC?(accC-base)/Math.sqrt(base*(1-base)/nC):0;
  /* usable only if it beats "always say the more common direction" by a margin that luck rarely gives */
  return {n,acc,nC,accC,base,z,zC,valid:(z>=2&&acc>=base+.02)||(nC>=120&&zC>=2.3&&accC>=base+.04)}}
function fcLive(coin,K){const M=FCM[coin];if(!M)return null;const st=Math.max(0,K.t.length-1500),sub={};for(const k in K)if(K[k]&&K[k].slice)sub[k]=K[k].slice(st);
  const fe=CORE.features(sub,sub.t.length-1);return M.R.live.predict(fe.X,0)}
/* 10-year study: settings are chosen on one set of weeks spread over the years, then checked on a different set of weeks */
function study10(studyK,valK,fee,prog){const sum=(Ks,opt)=>{const T=[];for(const K of Ks){const B=ENG.backtest(K,opt);for(const t of B.trades)T.push(t)}return T};
  const st=T=>{const n=T.length,w=T.filter(t=>t.ret>0).length,s=T.reduce((a,t)=>a+t.ret,0),gw=T.filter(t=>t.ret>0).reduce((a,t)=>a+t.ret,0),gl=-T.filter(t=>t.ret<=0).reduce((a,t)=>a+t.ret,0);return {n,w,win:n?w/n:0,sum:s,avg:n?s/n:0,pf:gl?gw/gl:(gw?9:0),p60:n?T.filter(t=>t.p60>0).length/n:0}};
  const out={};let k=0;const modes=['safe','normal','active'],grid=[];for(const rr of [1.5,2.5])for(const ride of [true,false])grid.push({rr,ride});
  for(const m of modes){let best=null;for(const g of grid){prog(`10年分で勉強中：${ENG.MODES[m].name}モード ${++k}/${modes.length*grid.length}`);const opt=Object.assign(ENG.modeOpt(m),g,{fee}),T=sum(studyK,opt),S=st(T);if(S.n>=30&&(!best||S.sum>best.S.sum))best={opt,S}}
    if(!best){out[m]={v:2,y10:true,pass:false,n:0,win:0,sum:0};continue}
    prog(`答え合わせ中（勉強に使ってない週）：${ENG.MODES[m].name}モード`);const T=sum(valK,best.opt),V=st(T),years={};
    for(const t of T){const y=new Date(t.t).getUTCFullYear();(years[y]=years[y]||[]).push(t)}const Y={};for(const y in years)Y[y]=st(years[y]);
    const posYears=Object.values(Y).filter(x=>x.sum>0).length,nYears=Object.keys(Y).length;
    out[m]=Object.assign({},V,{v:2,y10:true,opt:best.opt,sel:best.S,years:Y,posYears,nYears,pass:V.n>=30&&V.sum>0&&V.pf>=1.1&&posYears>=nYears/2})}
  return out}
onmessage=async e=>{const {id,op,a}=e.data;try{let r;
  if(op==='backtest')r=ENG.backtest(a[0],a[1]);
  else if(op==='tune')r=ENG.tune(a[0],a[1],(k,n)=>postMessage({id,progress:[k,n]}),a[2]);
  else if(op==='evaluateAll')r=LAB.evaluateAll(a[0],a[1]);
  else if(op==='scan')r=RV.scan(...a);
  else if(op==='study10')r=study10(a[0],a[1],a[2],(t)=>postMessage({id,progress:[t]}));
  else if(op==='simpleScore')r=SIMPLE.score(a[0],a[1],a[2]);
  else if(op==='discover')r=DISC.discover(a[0],a[1],a[2],t=>postMessage({id,progress:[t]}));
  else if(op==='fcTrain'){const [coin,K,h]=a;const R=await CORE.run(K,{h,lite:true,fee:0});FCM[coin]={R,at:Date.now()};r=Object.assign(fcStats(R),{p:fcLive(coin,K),at:Date.now(),h})}
  else if(op==='fcPredict'){r=fcLive(a[0],a[1])}
  else throw new Error('unknown op '+op);
  postMessage({id,ok:r})}catch(err){postMessage({id,err:String(err&&err.message||err)})}};
