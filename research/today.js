/* Replay today's BTC 5m bars through rv/simple.js and show, bar by bar, what each technique said (Binance spot, last ~2 days). */
const fs=require('fs');const SIMPLE=require('../rv/simple.js');
(async()=>{const sym=process.argv[2]||'BTCUSDT',out=[];let end=Date.now();for(let k=0;k<2;k++){const r=await (await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&limit=1000&endTime=${end}`)).json();out.unshift(...r);end=r[0][0]-1}
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const r of out){K.t.push(r[0]);K.o.push(+r[1]);K.h.push(+r[2]);K.l.push(+r[3]);K.c.push(+r[4]);K.v.push(+r[5])}
  const N=K.c.length,day=Date.now()-14*36e5,lines=[];for(let n=N-170;n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-600),n);const r=SIMPLE.read(sub,null,1e15);if(!r||r.t<day)continue;
    const jst=new Date(r.t+9*36e5).toISOString().slice(11,16);lines.push(`${jst} ${r.close.toFixed(0)} buy${r.buy} sell${r.sell} call${r.call} rb${r.rebound} mv${r.move.toFixed(1)} | ${r.signals.filter(s=>s.dir).map(s=>(s.dir>0?'+':'-')+s.name).join(' ')}`)}
  fs.writeFileSync('research/today.txt',lines.join('\n'));console.log(lines.join('\n'))})();
