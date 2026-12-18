/* Can the signal reach ~70% wins AND make money? Same entries (rv/simple.js), exits = target t×R / stop s×R / 30 min–4 h.
   Chosen on the older 60%, checked on the newest 40%. Hyperliquid 5m ~17 days, fee 0.21%. */
const fs=require('fs'),SIMPLE=require('../rv/simple.js');const FEE=.0021;
async function hl(coin){const now=Date.now(),r=await (await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-5000*3e5,endTime:now}})})).json();
  const K={t:[],o:[],h:[],l:[],c:[],v:[]};for(const x of r){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}return K}
function entries(K,more){SIMPLE.more=more;const out=[];for(let n=300;n<K.c.length-2;n++){const sub={};for(const k in K)sub[k]=K[k].slice(n-300,n);const r=SIMPLE.read(sub,null,1e15);if(r&&r.call)out.push({i:n-1,d:r.call,R:Math.abs(r.close-r.sl)})}SIMPLE.more=false;return out}
function run(K,E,tp,sl,hold){const T=[];let busy=-1;for(const e of E){if(e.i<=busy||!(e.R>0))continue;const d=e.d,i=e.i,en=K.c[i],TP=en+d*tp*e.R,SL=en-d*sl*e.R;let ret=null,j;
  for(j=i+1;j<=Math.min(K.c.length-1,i+hold);j++){if(d>0?K.l[j]<=SL:K.h[j]>=SL){ret=d*(SL-en)/en;break}if(d>0?K.h[j]>=TP:K.l[j]<=TP){ret=d*(TP-en)/en;break}}
  if(ret==null){j=Math.min(K.c.length-1,i+hold);ret=d*(K.c[j]-en)/en}T.push({t:K.t[i],ret:ret-FEE});busy=j}return T}
const st=T=>{const n=T.length,w=T.filter(t=>t.ret>0).length,s=T.reduce((a,t)=>a+t.ret,0);return {n,win:n?w/n:0,sum:s}};
(async()=>{const L=[],K={},E={};for(const c of ['HYPE','BTC','ETH','SOL']){K[c]=await hl(c);E[c+'0']=entries(K[c],false);E[c+'1']=entries(K[c],true)}
  const rows=[];for(const more of [0,1])for(const tp of [.25,.4,.6,1,1.5])for(const sl of [1,1.5,2,3])for(const hold of [6,24,48]){let a=[],b=[];
    for(const c of ['HYPE','BTC','ETH','SOL']){const T=run(K[c],E[c+more],tp,sl,hold),cut=K[c].t[Math.floor(K[c].t.length*.6)];a.push(...T.filter(t=>t.t<cut));b.push(...T.filter(t=>t.t>=cut))}
    rows.push({more,tp,sl,hold,A:st(a),B:st(b)})}
  const f=r=>`${r.more?'多め':'ふつう'} 利確${r.tp}R 損切り${r.sl}R ${r.hold*5}分 | 前半 ${r.A.n}回 勝率${Math.round(r.A.win*100)}% 合計${(r.A.sum*100).toFixed(1)}% | 後半 ${r.B.n}回 勝率${Math.round(r.B.win*100)}% 合計${(r.B.sum*100).toFixed(1)}%`;
  L.push('== 前半の勝率が高い順（上位8）');rows.slice().sort((x,y)=>y.A.win-x.A.win).slice(0,8).forEach(r=>L.push(f(r)));
  L.push('== 前半の合計が高い順（上位8）');rows.slice().sort((x,y)=>y.A.sum-x.A.sum).slice(0,8).forEach(r=>L.push(f(r)));
  L.push('== 前半で勝率65%以上かつプラス');rows.filter(r=>r.A.win>=.65&&r.A.sum>0).forEach(r=>L.push(f(r)));
  L.push(`全${rows.length}通り中、後半で勝率65%以上かつプラス: ${rows.filter(r=>r.B.win>=.65&&r.B.sum>0).length}通り`);
  fs.writeFileSync('research/win70.txt',L.join('\n'));console.log(L.join('\n'))})();
