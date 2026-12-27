/* Wide screen (iPhone Duo unfolded, iPad, PC): the app stays on the left, a chart of the coin you pick fills the right.
   Coin and timeframe are remembered. Live from Hyperliquid. On 5m bars it marks where LONG / SHORT came out (same rule as the alert card).
   Drag to move back in time, pinch or wheel to zoom, double-tap to go back to now. */
(function(){
'use strict';
const WIDE=matchMedia('(min-width:760px)');
const IVS=[['1m',6e4,'1分'],['5m',3e5,'5分'],['15m',9e5,'15分'],['1h',36e5,'1時間'],['4h',144e5,'4時間']];
const ms=iv=>IVS.find(x=>x[0]===iv)[1];
const get=(k,d)=>{try{return localStorage.getItem(k)||d}catch(e){return d}},put=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
const api=()=>(window.LQ&&LQ.S&&LQ.S.net==='test')?'https://api.hyperliquid-testnet.xyz':'https://api.hyperliquid.xyz';
const coins=()=>{try{return (window.LQ&&LQ.WL&&LQ.WL())||['BTC','HYPE','ETH','SOL']}catch(e){return ['BTC','HYPE','ETH','SOL']}};
const nm=c=>c.replace(/^xyz:/,'');
const fmt=x=>x>=1000?x.toLocaleString('en-US',{maximumFractionDigits:1}):x>=1?x.toFixed(3):x.toPrecision(4);

let coin=get('lq_side_coin','BTC'),iv=get('lq_side_iv','5m'),K=[],marks=[],markKey='',ws=null,wsKey='',poll=0,view={n:90,off:0},box,cv,head,on=false;

function build(){box=document.createElement('aside');box.id='sidec';box.setAttribute('aria-label','チャート');
  box.innerHTML='<div class="scbar"><div class="sccoins" role="group" aria-label="コイン"></div><div class="scivs" role="group" aria-label="時間足"></div></div><div class="schead"></div><div class="sccv"><canvas aria-label="チャート：横にドラッグで過去へ、ピンチで拡大縮小、ダブルタップで今に戻る"></canvas></div>';
  document.body.appendChild(box);cv=box.querySelector('canvas');head=box.querySelector('.schead');
  box.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.c&&b.dataset.c!==coin){coin=b.dataset.c;put('lq_side_coin',coin);load()}
    if(b.dataset.iv&&b.dataset.iv!==iv){iv=b.dataset.iv;put('lq_side_iv',iv);load()}});
  gestures()}

function chips(){const cs=coins();if(!cs.includes(coin)){coin=cs[0];put('lq_side_coin',coin)}
  box.querySelector('.sccoins').innerHTML=cs.map(c=>`<button type="button" data-c="${c}" class="${c===coin?'on':''}">${nm(c)}</button>`).join('');
  box.querySelector('.scivs').innerHTML=IVS.map(x=>`<button type="button" data-iv="${x[0]}" class="${x[0]===iv?'on':''}">${x[2]}</button>`).join('')}

async function snap(start,end){const r=await fetch(api()+'/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'candleSnapshot',req:{coin,interval:iv,startTime:start,endTime:end}})});
  return (await r.json()).map(x=>({t:x.t,o:+x.o,h:+x.h,l:+x.l,c:+x.c,v:+x.v}))}

async function load(){chips();K=[];marks=[];markKey='';view={n:90,off:0};draw();const c=coin,i=iv,n=Date.now();
  try{const k=await snap(n-500*ms(i),n);if(c===coin&&i===iv)K=k}catch(e){}
  sub();calcMarks();draw()}

/* live: one websocket for the side chart, with a 10 s poll as a fallback */
function sub(){const key=coin+'|'+iv;if(ws&&ws.readyState===1&&wsKey!==key){try{if(wsKey){const [c0,i0]=wsKey.split('|');ws.send(JSON.stringify({method:'unsubscribe',subscription:{type:'candle',coin:c0,interval:i0}}))}
    ws.send(JSON.stringify({method:'subscribe',subscription:{type:'candle',coin,interval:iv}}));wsKey=key}catch(e){}}
  if(!ws||ws.readyState>1){try{ws=new WebSocket(api().replace('https','wss')+'/ws');wsKey='';
    ws.onopen=()=>{wsKey='';sub()};ws.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.channel==='candle')onBar(m.data)}catch(x){}};ws.onclose=()=>{ws=null}}catch(e){}}}
function onBar(d){if(d.s!==coin||d.i!==iv)return;const k={t:d.t,o:+d.o,h:+d.h,l:+d.l,c:+d.c,v:+d.v},L=K[K.length-1];
  if(L&&L.t===k.t)K[K.length-1]=k;else if(!L||k.t>L.t){K.push(k);if(view.off>0)view.off++;calcMarks()}
  if(K.length>1500)K=K.slice(-1200);draw()}
async function tickPoll(){if(!on||document.hidden)return;if(ws&&ws.readyState===1)return;const n=Date.now();try{const k=await snap(n-5*ms(iv),n);k.forEach(x=>onBar({s:coin,i:iv,...x}))}catch(e){}sub()}

/* LONG / SHORT marks: the alert card's rule, replayed on closed 5m bars */
const flowOn=()=>get('lq_simple_mode','')==='flow';
function calcMarks(){if(flowOn()||iv!=='5m'||!window.SIMPLE||K.length<120){marks=[];return}
  const key=coin+'|'+K[K.length-1].t+'|'+(SIMPLE.more?1:0);if(key===markKey)return;markKey=key;
  const A={t:[],o:[],h:[],l:[],c:[],v:[]};for(const k of K){A.t.push(k.t);A.o.push(k.o);A.h.push(k.h);A.l.push(k.l);A.c.push(k.c);A.v.push(k.v)}
  const N=A.c.length,out=[];let last=0;
  for(let n=Math.max(80,N-200);n<=N;n++){const s={};for(const f in A)s[f]=A[f].slice(Math.max(0,n-300),n);let r=null;try{r=SIMPLE.read(s,null)}catch(e){}
    if(r&&r.call&&!(last&&last.d===r.call&&r.t-last.t<6*3e5)){last={t:r.t,d:r.call};out.push(last)}}
  marks=out}

function css(v,d){const x=getComputedStyle(document.documentElement).getPropertyValue(v).trim();return x||d}
function draw(){if(!on||!cv)return;const W=cv.clientWidth,H=cv.clientHeight,dpr=devicePixelRatio||1;if(!W||!H)return;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr)}
  const g=cv.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,W,H);
  const up=css('--up','#30d158'),dn=css('--dn','#ff453a'),sub=css('--sub','#8e8e93'),tx=css('--text','#fff'),line=css('--line','rgba(128,128,128,.18)');
  const L=K[K.length-1];
  head.innerHTML=L?(()=>{const f=K[Math.max(0,K.length-1-Math.round(864e5/ms(iv)))]||K[0],ch=(L.c/f.o-1)*100;
    return `<b>${nm(coin)}</b><span class="scp">${fmt(L.c)}</span><span class="${ch>=0?'up':'dn'}">${ch>=0?'+':''}${ch.toFixed(2)}%</span><small>24時間</small>`})():'<small>読み込み中…</small>';
  if(K.length<2)return;
  const RW=64,BH=18,PW=W-RW,PH=H-BH;const n=Math.max(20,Math.min(view.n,K.length)),end=K.length-Math.min(view.off,Math.max(0,K.length-n)),st=Math.max(0,end-n),S=K.slice(st,end);
  let lo=1e18,hi=-1e18;for(const k of S){lo=Math.min(lo,k.l);hi=Math.max(hi,k.h)}const pad=(hi-lo)*.08||hi*.001;lo-=pad;hi+=pad;
  const y=v=>8+(hi-v)/(hi-lo)*(PH-16),bw=PW/n,x=i=>(i+.5)*bw;
  /* grid + price scale */
  g.font='500 11px -apple-system,system-ui,sans-serif';g.textBaseline='middle';const stp=nice((hi-lo)/5);
  for(let v=Math.ceil(lo/stp)*stp;v<hi;v+=stp){const yy=Math.round(y(v))+.5;g.strokeStyle=line;g.lineWidth=1;g.beginPath();g.moveTo(0,yy);g.lineTo(PW,yy);g.stroke();g.fillStyle=sub;g.fillText(fmt(v),PW+6,yy)}
  /* time labels */
  g.textBaseline='alphabetic';const every=Math.max(1,Math.round(90/bw));
  for(let i=0;i<S.length;i+=every){const d=new Date(S[i].t),lab=ms(iv)>=36e5?`${d.getMonth()+1}/${d.getDate()} ${d.getHours()}時`:`${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`;g.fillStyle=sub;g.fillText(lab,Math.min(PW-40,Math.max(0,x(i)-16)),H-4)}
  /* 20MA (Granville) */
  const all=K.slice(Math.max(0,st-19),end),off=st-Math.max(0,st-19);g.strokeStyle=css('--tint','#0a84ff');g.lineWidth=1.4;g.beginPath();let first=true;
  for(let i=0;i<S.length;i++){const j=i+off;if(j<19)continue;let s=0;for(let q=j-19;q<=j;q++)s+=all[q].c;const yy=y(s/20);if(first){g.moveTo(x(i),yy);first=false}else g.lineTo(x(i),yy)}g.stroke();
  /* candles */
  const cw=Math.max(1,bw*.66);for(let i=0;i<S.length;i++){const k=S[i],c=k.c>=k.o?up:dn;g.strokeStyle=c;g.fillStyle=c;g.lineWidth=1;
    g.beginPath();g.moveTo(Math.round(x(i))+.5,y(k.h));g.lineTo(Math.round(x(i))+.5,y(k.l));g.stroke();
    const t=y(Math.max(k.o,k.c)),b=y(Math.min(k.o,k.c));g.fillRect(x(i)-cw/2,t,cw,Math.max(1,b-t))}
  /* LONG / SHORT marks (5m only) */
  g.font='700 11px -apple-system,system-ui,sans-serif';g.textAlign='center';
  for(const m of marks){const i=S.findIndex(k=>k.t===m.t);if(i<0)continue;const k=S[i],L2=m.d>0,yy=L2?y(k.l)+14:y(k.h)-14;g.fillStyle=L2?up:dn;
    g.beginPath();if(L2){g.moveTo(x(i),yy-8);g.lineTo(x(i)-5,yy);g.lineTo(x(i)+5,yy)}else{g.moveTo(x(i),yy+8);g.lineTo(x(i)-5,yy);g.lineTo(x(i)+5,yy)}g.fill();
    const tw=L2?38:44,ty=L2?yy+3:yy-21;rr(g,x(i)-tw/2,ty,tw,18,9);g.fill();g.fillStyle='#fff';g.textBaseline='middle';g.fillText(L2?'LONG':'SHORT',x(i),ty+9.5);g.textBaseline='alphabetic'}
  g.textAlign='left';
  /* 流れ: the current SL line on BTC */
  const fp=flowOn()&&coin==='BTC'&&window.SIMPLEUI&&SIMPLEUI.flowPos&&SIMPLEUI.flowPos();
  if(fp&&fp.sl>lo&&fp.sl<hi){const ys=Math.round(y(fp.sl))+.5;g.strokeStyle='#ff9f0a';g.lineWidth=2;g.beginPath();g.moveTo(0,ys);g.lineTo(PW,ys);g.stroke();g.lineWidth=1;g.fillStyle='#ff9f0a';g.textBaseline='alphabetic';g.fillText('SL '+fmt(fp.sl),8,ys-5)}
  /* last price line */
  const yl=Math.round(y(L.c))+.5,lc=L.c>=L.o?up:dn;g.setLineDash([3,3]);g.strokeStyle=lc;g.beginPath();g.moveTo(0,yl);g.lineTo(PW,yl);g.stroke();g.setLineDash([]);
  g.fillStyle=lc;rr(g,PW+2,yl-10,RW-4,20,6);g.fill();g.fillStyle='#fff';g.font='700 11px -apple-system,system-ui,sans-serif';g.textBaseline='middle';g.fillText(fmt(L.c),PW+6,yl);
  if(view.off>0){g.fillStyle=sub;g.textBaseline='top';g.fillText('ダブルタップで今に戻る',8,6)}}
function nice(v){const p=Math.pow(10,Math.floor(Math.log10(v))),f=v/p;return (f<1.5?1:f<3?2:f<7?5:10)*p}
function rr(g,x,y,w,h,r){g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()}

function gestures(){const P=new Map();let base=null,lastTap=0;
  const older=async()=>{if(view.off+view.n<K.length-10||!K.length||older.busy)return;older.busy=true;const c=coin,i=iv,f=K[0].t;
    try{const k=await snap(f-500*ms(i),f-1);if(c===coin&&i===iv&&k.length){K=k.filter(x=>x.t<f).concat(K);calcMarks()}}catch(e){}older.busy=false;draw()};
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);P.set(e.pointerId,e.clientX);base={n:view.n,off:view.off,x:e.clientX,d:P.size>1?dist():0};
    const t=Date.now();if(P.size===1&&t-lastTap<300){view={n:90,off:0};draw()}lastTap=t});
  const dist=()=>{const v=[...P.values()];return Math.abs(v[0]-v[1])};
  cv.addEventListener('pointermove',e=>{if(!P.has(e.pointerId)||!base)return;P.set(e.pointerId,e.clientX);const bw=cv.clientWidth/view.n;
    if(P.size>1){const d=dist();if(base.d>10){view.n=Math.round(Math.min(400,Math.max(20,base.n*base.d/d)))}}
    else{view.off=Math.round(Math.max(0,Math.min(K.length-20,base.off+(e.clientX-base.x)/bw)))}older();draw()});
  const up=e=>{P.delete(e.pointerId);base=P.size?{n:view.n,off:view.off,x:[...P.values()][0],d:0}:null};
  cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  cv.addEventListener('wheel',e=>{e.preventDefault();if(Math.abs(e.deltaX)>Math.abs(e.deltaY))view.off=Math.max(0,Math.min(K.length-20,view.off+Math.round(e.deltaX/8)));else view.n=Math.round(Math.min(400,Math.max(20,view.n*(e.deltaY>0?1.1:.9))));older();draw()},{passive:false})}

function apply(){const w=WIDE.matches;if(w===on)return;on=w;document.body.classList.toggle('duo',w);
  if(w){if(!box)build();box.hidden=false;load();if(!poll)poll=setInterval(tickPoll,1e4)}
  else if(box){box.hidden=true}
  window.dispatchEvent(new Event('resize'))}
WIDE.addEventListener?WIDE.addEventListener('change',apply):WIDE.addListener(apply);
window.addEventListener('resize',()=>{if(on)draw()});
document.addEventListener('visibilitychange',()=>{if(on&&!document.hidden){sub();tickPoll()}});
/* repaint when the theme or the ふつう / 多め switch changes */
new MutationObserver(()=>{if(on)draw()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
document.addEventListener('click',e=>{if(on&&e.target.closest&&e.target.closest('[data-smode]'))setTimeout(()=>{markKey='';calcMarks();draw()},50)});
/* the watchlist can change on the left: keep the coin chips in step */
setInterval(()=>{if(on&&box){const cs=coins().join();if(cs!==box.dataset.cs){box.dataset.cs=cs;chips()}}},3000);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply);else apply();
})();
