global.RV=require('./reversal.js');const ENG=require('/home/claude/liquid-live-pnl/rv/engine.js');
let adopted=0;const t0=Date.now();for(let s=1;s<=(+process.env.NS||4);s++){let seed=s*977,r=()=>(seed=(seed*16807)%2147483647)/2147483647;const N=8000,K={t:[],o:[],h:[],l:[],c:[],v:[]};let p=100,dr=0;
for(let i=0;i<N;i++){if(i%800==0)dr=process.env.RW?0:(r()-.5)*.0012;const o=p;p*=1+dr+(r()-.5)*.006;K.t.push(17e11+i*3e5);K.o.push(o);K.h.push(Math.max(o,p)*(1+r()*.002));K.l.push(Math.min(o,p)*(1-r()*.002));K.c.push(p);K.v.push(100+r()*50)}
const U=ENG.tune(K,{fee:.0021});if(U.pass)adopted++;console.log('best',JSON.stringify(U.best&&U.best.opt),'sel',(U.best.sel.sum*100).toFixed(1),'val n',U.best.val.n,(U.best.val.sum*100).toFixed(1),'pass',U.pass)}
console.log('random series adopted',adopted,'/4  time',(Date.now()-t0)/1000,'s')
