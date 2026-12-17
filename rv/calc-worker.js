/* Heavy number crunching off the main thread, so the screen never freezes:
   engine backtests (chart ▲▼), the lab's settings search, and the technique lab. */
importScripts('reversal.js','lab.js','engine.js');
onmessage=e=>{const {id,op,a}=e.data;try{let r;
  if(op==='backtest')r=ENG.backtest(a[0],a[1]);
  else if(op==='tune')r=ENG.tune(a[0],a[1],(k,n)=>postMessage({id,progress:[k,n]}),a[2]);
  else if(op==='evaluateAll')r=LAB.evaluateAll(a[0],a[1]);
  else if(op==='scan')r=RV.scan(...a);
  else throw new Error('unknown op '+op);
  postMessage({id,ok:r})}catch(err){postMessage({id,err:String(err&&err.message||err)})}};
