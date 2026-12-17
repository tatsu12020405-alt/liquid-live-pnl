/* Pass 4: 相場の見通し table (rv/outlook.js) — built on study months, checked on unseen months. Output research/outlook-<COIN>.json */
const fs=require('fs'),{execSync}=require('child_process');const OUT=require('../rv/outlook.js');
const SYM=process.argv[2]||'BTCUSDT',dir=`/tmp/k_${SYM}`;fs.mkdirSync(dir,{recursive:true});
function months(){const out=[],now=new Date();for(let y=2017;y<=now.getUTCFullYear();y++)for(let m=1;m<=12;m++){if(y===now.getUTCFullYear()&&m>=now.getUTCMonth()+1)break;out.push(`${y}-${String(m).padStart(2,'0')}`)}return out}
function load(ym){const f=`${dir}/${SYM}-5m-${ym}.zip`;try{if(!fs.existsSync(f))execSync(`curl -sfL -o ${f} https://data.binance.vision/data/spot/monthly/klines/${SYM}/5m/${SYM}-5m-${ym}.zip`);execSync(`unzip -o -q ${f} -d ${dir}`)}catch(e){return null}
  const csv=`${dir}/${SYM}-5m-${ym}.csv`;if(!fs.existsSync(csv))return null;const L=fs.readFileSync(csv,'utf8').trim().split('\n').filter(x=>/^\d/.test(x));if(L.length<1000)return null;
  const N=L.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  L.forEach((s,i)=>{const a=s.split(',');let t=+a[0];if(t>1e14)t=Math.floor(t/1000);K.t[i]=t;K.o[i]=+a[1];K.h[i]=+a[2];K.l[i]=+a[3];K.c[i]=+a[4];K.v[i]=+a[5]});return K}
const M=months().map(load).filter(Boolean),S=M.filter((m,i)=>i%2===0),V=M.filter((m,i)=>i%2===1);
const T=OUT.build(S,2),C=OUT.check(T,V,2);console.log(SYM,'cells',Object.keys(T.cells).length,'base',JSON.stringify(T.base));
for(const [e,x] of Object.entries(C)){console.log(e,'skill',x.skill.toFixed(4),'n',x.n);for(const b of x.bins)console.log('   pred',(b.pred*100).toFixed(1)+'%','real',(b.real*100).toFixed(1)+'%','n',b.n)}
fs.writeFileSync(`research/outlook-${SYM.replace('USDT','')}.json`,JSON.stringify({sym:SYM,at:Date.now(),months:M.length,base:T.base,cells:T.cells,check:C}));
