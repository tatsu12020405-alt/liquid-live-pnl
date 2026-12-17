/* Pass 3: does "never enter against a proven 30-minute signal" improve the engine? Check months only (never used to pick anything). */
const fs=require('fs'),{execSync}=require('child_process');global.RV=require('../rv/reversal.js');global.DISC=require('../rv/discover.js');const ENG=require('../rv/engine.js');
const SYM=process.argv[2]||'BTCUSDT',dir=`/tmp/k_${SYM}`;fs.mkdirSync(dir,{recursive:true});const SUM=JSON.parse(fs.readFileSync('research/summary.json')),C=SYM.replace('USDT','');
function months(){const out=[],now=new Date();for(let y=2017;y<=now.getUTCFullYear();y++)for(let m=1;m<=12;m++){if(y===now.getUTCFullYear()&&m>=now.getUTCMonth()+1)break;out.push(`${y}-${String(m).padStart(2,'0')}`)}return out}
function load(ym){const f=`${dir}/${SYM}-5m-${ym}.zip`;try{if(!fs.existsSync(f))execSync(`curl -sfL -o ${f} https://data.binance.vision/data/spot/monthly/klines/${SYM}/5m/${SYM}-5m-${ym}.zip`);execSync(`unzip -o -q ${f} -d ${dir}`)}catch(e){return null}
  const csv=`${dir}/${SYM}-5m-${ym}.csv`;if(!fs.existsSync(csv))return null;const L=fs.readFileSync(csv,'utf8').trim().split('\n').filter(x=>/^\d/.test(x));if(L.length<1000)return null;
  const N=L.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  L.forEach((s,i)=>{const a=s.split(',');let t=+a[0];if(t>1e14)t=Math.floor(t/1000);K.t[i]=t;K.o[i]=+a[1];K.h[i]=+a[2];K.l[i]=+a[3];K.c[i]=+a[4];K.v[i]=+a[5]});return K}
const cut=(K,n)=>{const o={};for(const k in K)o[k]=K[k].slice(0,n);return o};
const V=months().map(load).filter(Boolean).filter((m,i)=>i%2===1).map(K=>cut(K,12*288));
const st=T=>{const n=T.length,w=T.filter(t=>t.ret>0).length,s=T.reduce((a,t)=>a+t.ret,0);return {n,win:n?w/n:0,avg:n?s/n:0,gross:n?s/n+.0021:0}};
const out={sym:SYM,rows:[]};for(const m of ['safe','normal']){for(const useR of [false,true]){const opt=Object.assign(ENG.modeOpt(m),{rr:1.5,ride:false,fee:.0021},useR?{custom:SUM.coins[C].rules}:{});const T=[];for(const K of V)for(const t of ENG.backtest(K,opt).trades)T.push(t);const s=st(T);out.rows.push(Object.assign({mode:m,rules:useR},s));console.log(m,useR?'with 10y rules':'without',JSON.stringify(s))}}
fs.writeFileSync(`research/${SYM}-3.json`,JSON.stringify(out));
