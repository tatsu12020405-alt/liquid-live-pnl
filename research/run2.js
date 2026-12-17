/* Second pass: is there ANY edge before fees, and does a longer hold (2h / 4h / 1 day) beat the fee?
   Same data and same study/check split as run.js. Output research/<SYM>-2.json */
const fs=require('fs'),{execSync}=require('child_process');global.DISC=require('../rv/discover.js');
const SYM=process.argv[2]||'BTCUSDT',dir=`/tmp/k_${SYM}`;fs.mkdirSync(dir,{recursive:true});
function months(){const out=[],now=new Date();for(let y=2017;y<=now.getUTCFullYear();y++)for(let m=1;m<=12;m++){if(y===now.getUTCFullYear()&&m>=now.getUTCMonth()+1)break;out.push(`${y}-${String(m).padStart(2,'0')}`)}return out}
function load(ym){const f=`${dir}/${SYM}-5m-${ym}.zip`;try{if(!fs.existsSync(f))execSync(`curl -sfL -o ${f} https://data.binance.vision/data/spot/monthly/klines/${SYM}/5m/${SYM}-5m-${ym}.zip`);execSync(`unzip -o -q ${f} -d ${dir}`)}catch(e){return null}
  const csv=`${dir}/${SYM}-5m-${ym}.csv`;if(!fs.existsSync(csv))return null;const L=fs.readFileSync(csv,'utf8').trim().split('\n').filter(x=>/^\d/.test(x));if(L.length<1000)return null;
  const N=L.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  L.forEach((s,i)=>{const a=s.split(',');let t=+a[0];if(t>1e14)t=Math.floor(t/1000);K.t[i]=t;K.o[i]=+a[1];K.h[i]=+a[2];K.l[i]=+a[3];K.c[i]=+a[4];K.v[i]=+a[5]});return {ym,K}}
const t0=Date.now(),log=s=>console.log(`[${((Date.now()-t0)/1000).toFixed(0)}s] ${s}`);
const M=months().map(load).filter(Boolean),S=M.filter((m,i)=>i%2===0).map(m=>m.K),V=M.filter((m,i)=>i%2===1).map(m=>m.K);log(`${SYM}: ${M.length} months`);
const out={sym:SYM,at:Date.now(),runs:[]};
for(const [label,fee,h] of [['30分・手数料なし（素の予測力）',0,6],['30分・指値想定0.03%',.0003,6],['2時間・成行0.21%',.0021,24],['4時間・成行0.21%',.0021,48],['1日・成行0.21%',.0021,288]]){
  const D=DISC.discover(S,V,fee,null,h);log(`${label}: study-passed ${D.studyPassed}, adopted ${D.adopted.length}`);
  for(const r of D.checked.slice(0,6))log(`  ${r.pass?'PASS':'fail'} ${r.name} | study n${r.study.n} avg${(r.study.avg*100).toFixed(3)}% t${r.study.t.toFixed(1)} | check n${r.val.n} win${(r.val.win*100).toFixed(0)}% avg${(r.val.avg*100).toFixed(3)}% t${r.val.t.toFixed(1)} years ${r.posYears}/${r.nYears}`);
  out.runs.push({label,fee,h,studyPassed:D.studyPassed,adopted:D.adopted,checked:D.checked.slice(0,10)})}
fs.writeFileSync(`research/${SYM}-2.json`,JSON.stringify(out));log('done');
