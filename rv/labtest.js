/* checks for rv/lab.js — node rv/labtest.js */
global.RV=require('./reversal.js');const LAB=require('./lab.js');let pass=0,fail=0;const ok=(c,n)=>{if(c)pass++;else{fail++;console.log('  ✗',n)}};
function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function walk(seed,N,drift=0){const R=rng(seed),K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};let p=50000;
  for(let i=0;i<N;i++){const g=(R()+R()+R()-1.5)*.004+drift,o=p;p*=Math.exp(g);K.t[i]=Date.UTC(2026,0,1)+i*3e5;K.o[i]=o;K.c[i]=p;K.h[i]=Math.max(o,p)*(1+R()*.002);K.l[i]=Math.min(o,p)*(1-R()*.002);K.v[i]=50+R()*150}return K}
/* no look-ahead: a signal at bar i is the same whether or not later bars exist */
{const K=walk(3,1500),I=LAB.indicators(K);const cut={};for(const k in K)cut[k]=K[k].slice(0,900);const Ic=LAB.indicators(cut);let same=true;
 for(const e in LAB.ENTRIES)for(let i=60;i<900;i++)if(LAB.signal(I,e,i)!==LAB.signal(Ic,e,i)){same=false;console.log('diff',e,i);break}ok(same,'合図が未来の足に左右されない')}
/* random walk: adopted should be rare */
{let adopted=0,n=0;const t0=Date.now();for(let s=1;s<=30;s++){const r=LAB.evaluate(walk(s*97,3000));n++;if(r.adopted)adopted++}console.log('  random walk adopted',adopted,'/',n,'ms/run',Math.round((Date.now()-t0)/30));ok(adopted<=2,'ランダムな値動きではほぼ採用しない')}
/* fees reduce returns */
{const K=walk(5,2000),a=LAB.evaluate(K,{fee:0}),b=LAB.evaluate(K,{fee:.0021});const s=r=>r.rows.reduce((x,y)=>x+y.all.sum,0);ok(s(a)>s(b),'手数料を入れると成績が下がる')}
/* exit line sanity */
{const K=walk(9,300);const L1=LAB.exitLine(K,'trail',-1,K.c[250],K.t[250]);ok(L1>K.c[299]*0.97,'ショートのトレールは今の値段より上');const L2=LAB.exitLine(K,'trail',1,K.c[250],K.t[250]);ok(L2<K.c[299]*1.03,'ロングのトレールは今の値段より下')}
console.log(`${pass} passed, ${fail} failed`);process.exit(fail?1:0);
