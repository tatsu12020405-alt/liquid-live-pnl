const D=require('./discover.js');
function mk(N,s,plant){let seed=s,r=()=>(seed=(seed*16807)%2147483647)/2147483647;const K={t:[],o:[],h:[],l:[],c:[],v:[]};let p=45000,boost=0;const t0=Date.UTC(2018+s%8,s%12,10);
 for(let i=0;i<N;i++){const o=p;let vol=100+r()*50;
  if(plant&&i>3&&K.c[i-1]<K.o[i-1]&&K.c[i-2]<K.o[i-2]&&K.c[i-3]<K.o[i-3]&&r()<.5){vol=400;boost=6}
  p*=1+(r()-.5)*.003+(boost>0?.0012:0);if(boost>0)boost--;K.t.push(t0+i*3e5);K.o.push(o);K.h.push(Math.max(o,p)*1.0005);K.l.push(Math.min(o,p)*.9995);K.c.push(p);K.v.push(vol)}
 for(const k in K)K[k]=Float64Array.from(K[k]);return K}
for(const plant of [false,true]){const S=[],V=[];for(let i=1;i<=40;i++){S.push(mk(1400,i,plant));V.push(mk(1400,i+77,plant))}
 const t=Date.now();const R=D.discover(S,V,.0021);console.log(plant?'planted':'random','ms',Date.now()-t,'tested',R.tested,'studyPassed',R.studyPassed,'adopted',R.adopted.length,R.adopted.slice(0,3).map(r=>r.name+' val t'+r.val.t.toFixed(1)+' n'+r.val.n))}
