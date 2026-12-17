/* Heavy number crunching off the main thread, so the screen never freezes:
   engine backtests (chart ▲▼), the lab's settings search, the technique lab, and the 30-minute forecast model. */
importScripts('reversal.js','lab.js','engine.js','../predict/core.js');
const FCM={};/* per coin: trained 30-minute model (kept here; functions can't leave the worker) */
function fcStats(R){const T=R.testRows;let n=0,a=0,nC=0,aC=0;T.p.forEach((p,j)=>{const r=T.ret[j];if(!r)return;const ok=(p>=.5)===(r>0);n++;if(ok)a++;if(Math.abs(p-.5)>=.06){nC++;if(ok)aC++}});
  const base=R.baselines?R.baselines.alwaysUp:.5,acc=n?a/n:.5,accC=nC?aC/nC:.5,z=n?(acc-base)/Math.sqrt(base*(1-base)/n):0,zC=nC?(accC-base)/Math.sqrt(base*(1-base)/nC):0;
  /* usable only if it beats "always say the more common direction" by a margin that luck rarely gives */
  return {n,acc,nC,accC,base,z,zC,valid:(z>=2&&acc>=base+.02)||(nC>=120&&zC>=2.3&&accC>=base+.04)}}
function fcLive(coin,K){const M=FCM[coin];if(!M)return null;const st=Math.max(0,K.t.length-1500),sub={};for(const k in K)if(K[k]&&K[k].slice)sub[k]=K[k].slice(st);
  const fe=CORE.features(sub,sub.t.length-1);return M.R.live.predict(fe.X,0)}
onmessage=async e=>{const {id,op,a}=e.data;try{let r;
  if(op==='backtest')r=ENG.backtest(a[0],a[1]);
  else if(op==='tune')r=ENG.tune(a[0],a[1],(k,n)=>postMessage({id,progress:[k,n]}),a[2]);
  else if(op==='evaluateAll')r=LAB.evaluateAll(a[0],a[1]);
  else if(op==='scan')r=RV.scan(...a);
  else if(op==='fcTrain'){const [coin,K,h]=a;const R=await CORE.run(K,{h,lite:true,fee:0});FCM[coin]={R,at:Date.now()};r=Object.assign(fcStats(R),{p:fcLive(coin,K),at:Date.now(),h})}
  else if(op==='fcPredict'){r=fcLive(a[0],a[1])}
  else throw new Error('unknown op '+op);
  postMessage({id,ok:r})}catch(err){postMessage({id,err:String(err&&err.message||err)})}};
