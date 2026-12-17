global.RV=require('./reversal.js');const ENG=require('/home/claude/liquid-live-pnl/rv/engine.js');
for(const rw of [0,1])for(let s=1;s<=2;s++){let seed=s*977,r=()=>(seed=(seed*16807)%2147483647)/2147483647;const N=6000,K={t:[],o:[],h:[],l:[],c:[],v:[]};let p=45000,dr=0;
for(let i=0;i<N;i++){if(i%600==0)dr=rw?0:(r()-.5)*.0004;const o=p;p*=1+dr+(r()-.5)*.0028;K.t.push(17e11+i*3e5);K.o.push(o);K.h.push(Math.max(o,p)*(1+r()*.0008));K.l.push(Math.min(o,p)*(1-r()*.0008));K.c.push(p);K.v.push(100+r()*50)}
const days=(N-400)*5/1440;const out=[];for(const m of ['safe','normal','active']){const B=ENG.backtest(K,ENG.modeOpt(m));out.push(`${m} ${(B.stat.n/days).toFixed(1)}/日 勝率${Math.round(B.stat.win*100)}% 合計${(B.stat.sum*100).toFixed(1)}%`)}console.log(rw?'random':'trend',out.join(' | '))}
