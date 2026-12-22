/* ホームの「板の押し合い」バトル。
   水色のコアラ＝買い（LONG側）、赤いレッサーパンダ＝売り（SHORT側）。
   ・板（買い注文と売り注文の厚さ）と、実際の約定（成行で買った量・売った量）から「どっちが押しているか」を出す
   ・押している方が前に出て、ぶつかる位置が相手側へ動く
   ・大きな成行注文が入ると、その側がパンチ
   ・約定が止まると2匹とも寝る
   30fpsで描く。発注はしない、見るだけ。 */
(function(){
'use strict';
const POSES=['cheer','heart','run','punch','sleep'];
const IMG={red:{},koala:{}};let loaded=0;
for(const who of ['red','koala'])for(const p of POSES){const im=new Image();im.onload=()=>loaded++;im.src=`v/fight/${who}_${p}.webp`;IMG[who][p]=im}
/* generated in-between frames (v/fight/gen-frames.py bends each drawing into 12–24 frames) */
const STRIP={red:{},koala:{}};let MAN=null;
fetch('v/fight/anim/frames.json').then(r=>r.json()).then(m=>{MAN=m;for(const who of ['red','koala'])for(const p of POSES){const im=new Image();im.src=`v/fight/anim/${who}_${p}.webp`;STRIP[who][p]=im}}).catch(()=>{});
const RM=matchMedia('(prefers-reduced-motion: reduce)');
const get=(k,d)=>{try{return localStorage.getItem(k)||d}catch(e){return d}},put=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
const LQ=()=>window.LQ||{};
const api=()=>(LQ().S&&LQ().S.net==='test')?'https://api.hyperliquid-testnet.xyz':'https://api.hyperliquid.xyz';
const coins=()=>{try{return LQ().WL()}catch(e){return ['BTC','HYPE','ETH','SOL']}};
const nm=c=>c.replace(/^xyz:/,'');
const fmt=x=>x>=1000?x.toLocaleString('en-US',{maximumFractionDigits:1}):x>=1?x.toFixed(3):x.toPrecision(4);
const usd=v=>v>=1e6?'$'+(v/1e6).toFixed(1)+'M':v>=1e3?'$'+Math.round(v/1e3)+'K':'$'+Math.round(v);

let cv,ctx,coin=get('lq_fight_coin','BTC'),ws=null,raf=0,lastDraw=0,pollT=0;
/* market state */
const M={book:.5,flowB:0,flowS:0,p:.5,target:.5,mid:0,lastTrade:0,avgN:0,lastAt:0,events:[]};
/* animation state */
const A={t:0,shake:0,parts:[],texts:[],hit:{red:0,koala:0},lunge:{red:0,koala:0},nextJab:0,jabSide:'red',pose:{red:'punch',koala:'punch'},poseT:0};

/* ---------- data ---------- */
function onBook(d){if(!d||d.coin!==coin||!d.levels)return;const [bids,asks]=d.levels;if(!bids.length||!asks.length)return;
  const mid=(+bids[0].px + +asks[0].px)/2;M.mid=mid;let B=0,S=0;
  /* nearer orders count more: an order 0.3% away counts half as much as one at the top */
  for(const l of bids){const dist=(mid-l.px)/mid;B+=l.px*l.sz/(1+dist/.003)}
  for(const l of asks){const dist=(l.px-mid)/mid;S+=l.px*l.sz/(1+dist/.003)}
  if(B+S>0)M.book=B/(B+S)}
function onTrades(arr){const now=performance.now();let b=0,s=0;
  for(const t of arr){if(t.coin!==coin)continue;const n=t.px*t.sz;if(t.side==='B')b+=n;else s+=n;M.mid=+t.px}
  if(!b&&!s)return;M.lastTrade=now;decay(now);M.flowB+=b;M.flowS+=s;
  for(const [side,n] of [['koala',b],['red',s]]){if(!n)continue;
    /* a "big" order: far above the usual trade size here */
    const big=M.avgN>0&&n>Math.max(M.avgN*8,coin==='BTC'?6e4:2e4);M.avgN=M.avgN?M.avgN*.97+n*.03:n;
    if(big)M.events.push({side,n,at:now})}}
function decay(now){const dt=Math.max(0,(now-(M.lastAt||now))/1e3);M.lastAt=now;const k=Math.pow(.5,dt/20);M.flowB*=k;M.flowS*=k}

function connect(){if(ws&&ws.readyState<2)return;try{ws=new WebSocket(api().replace('https','wss')+'/ws')}catch(e){ws=null;return}
  ws.onopen=()=>{subs(true)};ws.onclose=()=>{ws=null};
  ws.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.channel==='l2Book')onBook(m.data);else if(m.channel==='trades')onTrades(m.data)}catch(x){}}}
let subCoin=null;
function subs(force){if(!ws||ws.readyState!==1)return;if(subCoin===coin&&!force)return;
  const send=(on,c)=>{for(const type of ['l2Book','trades'])ws.send(JSON.stringify({method:on?'subscribe':'unsubscribe',subscription:{type,coin:c}}))};
  try{if(subCoin&&subCoin!==coin)send(false,subCoin);send(true,coin);subCoin=coin}catch(e){}}
async function poll(){if(!visible())return;if(ws&&ws.readyState===1)return;connect();
  try{const r=await fetch(api()+'/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'l2Book',coin})});onBook(await r.json())}catch(e){}}
function setCoin(c){if(c===coin)return;coin=c;put('lq_fight_coin',c);Object.assign(M,{book:.5,flowB:0,flowS:0,p:.5,target:.5,mid:0,lastTrade:0,avgN:0,events:[]});subs(true);poll()}

/* ---------- drawing ---------- */
const css=(v,d)=>getComputedStyle(document.documentElement).getPropertyValue(v).trim()||d;
const RED='#f0705f',BLUE='#5b9bd5';
function visible(){return cv&&cv.offsetParent!==null&&!document.hidden}

function sprite(who,pose,x,base,h,o){const st=STRIP[who][pose],m=MAN&&MAN[who+'_'+pose];
  ctx.save();ctx.translate(x,base);if(o.rot)ctx.rotate(o.rot);ctx.scale((o.flip?-1:1)*(o.sx||1),o.sy||1);if(o.alpha!=null)ctx.globalAlpha=o.alpha;
  let w,dh,dy0;
  if(st&&m&&st.complete&&st.naturalWidth){const k=h/m.h,fi=((Math.floor(o.frame||0)%m.n)+m.n)%m.n,row=o.blink&&(m.rows||1)>1?1:0;w=m.fw*k;dh=m.fh*k;dy0=-dh+m.padb*k;
    ctx.drawImage(st,fi*m.fw,row*m.fh,m.fw,m.fh,-w/2,dy0,w,dh)}
  else{const im=IMG[who][pose];if(!im||!im.complete||!im.naturalWidth){ctx.restore();return}w=h*im.naturalWidth/im.naturalHeight;dh=h;dy0=-h;ctx.drawImage(im,-w/2,-h,w,h)}
  if(o.flash>0){ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=Math.min(.7,o.flash);ctx.fillStyle='#fff';ctx.fillRect(-w/2,dy0,w,dh)}
  ctx.restore()}
/* each character's own frame clock; a pose change cross-fades over 0.15 s */
const CLK={red:{pose:null,f:0,prev:null,pf:0,fade:0},koala:{pose:null,f:0,prev:null,pf:0,fade:0}};
/* blinking: every 2–5 s for 0.13 s, sometimes twice; squint while being hit */
const BL={red:{next:1.5,until:0},koala:{next:2.6,until:0}};
function blinking(who,t,hit){const b=BL[who];if(t>b.next){b.until=t+.13;b.next=t+2+Math.random()*3;if(Math.random()<.25)b.next=t+.3}return hit>.35||t<b.until}
function clock(who,pose,dt,mul){const c=CLK[who],fps=(MAN&&MAN[who+'_'+pose]&&MAN[who+'_'+pose].fps)||20;
  if(c.pose!==pose){c.prev=c.pose;c.pf=c.f;c.fade=c.prev?1:0;c.pose=pose;c.f=0}
  c.f+=dt*fps*(mul||1);if(c.fade>0){c.fade=Math.max(0,c.fade-dt/.15);c.pf+=dt*fps}return c}

function frame(now){raf=requestAnimationFrame(frame);if(!visible())return;
  if(now-lastDraw<1000/30-2)return;const dt=Math.min(.1,(now-(lastDraw||now))/1e3);lastDraw=now;A.t+=dt;
  const W=cv.clientWidth,H=cv.clientHeight,dpr=devicePixelRatio||1;if(!W||!H)return;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr)}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
  const rm=RM.matches,text=css('--text','#fff'),sub=css('--sub','#8e8e93'),surf=css('--surf2','rgba(128,128,128,.15)');

  /* who is pushing: book 45%, recent market orders 55% */
  decay(now);const fl=M.flowB+M.flowS,flow=fl>0?M.flowB/fl:.5,w=fl>0?.55:0;
  M.target=M.book*(1-w)+flow*w;M.p+=(M.target-M.p)*Math.min(1,dt/1.2);
  const d=M.p-.5,ad=Math.abs(d),win=d>0?'koala':'red',lose=d>0?'red':'koala';
  const sleeping=!M.lastTrade||now-M.lastTrade>15e3;

  /* poses */
  let mode;if(sleeping)mode='sleep';else if(ad<.05)mode='clash';else if(ad<.16)mode='push';else mode='win';
  if(mode==='sleep')A.pose={red:'sleep',koala:'sleep'};
  else if(mode==='clash')A.pose={red:'punch',koala:'punch'};
  else if(mode==='push')A.pose={[win]:'run',[lose]:'punch'};
  else A.pose={[win]:(Math.floor(A.t/1.6)%2?'heart':'cheer'),[lose]:'run'};

  /* big market orders: that side punches */
  while(M.events.length){const e=M.events.shift();if(sleeping||mode==='sleep')continue;A.lunge[e.side]=1;A.hit[e.side==='red'?'koala':'red']=1;A.shake=rm?0:1;
    A.texts.push({side:e.side,txt:(e.side==='koala'?'買い ':'売り ')+usd(e.n),life:1.6});if(!rm)burst(e.side)}
  /* small jabs while they are close to even */
  if(mode==='clash'&&A.t>A.nextJab){A.jabSide=A.jabSide==='red'?'koala':'red';A.lunge[A.jabSide]=Math.max(A.lunge[A.jabSide],.55);A.hit[A.jabSide==='red'?'koala':'red']=Math.max(.5,A.hit[A.jabSide==='red'?'koala':'red']);A.nextJab=A.t+.45+Math.random()*.5;if(!rm)burst(A.jabSide,4)}

  /* layout */
  const top=40,ground=H-16,ch=Math.min(H-top-24,W*.3,140),clash=W/2-Math.max(-.15,Math.min(.15,d*1.0))*W,gap=ch*.42;
  const shx=A.shake*(Math.random()-.5)*8,shy=A.shake*(Math.random()-.5)*5;A.shake=Math.max(0,A.shake-dt*4);
  ctx.save();ctx.translate(shx,shy);

  /* ground and the line they're fighting over */
  /* the stage: each side lit in its colour, meeting where they clash; a floor they stand on */
  const light=document.documentElement.dataset.theme==='light';
  const grd=ctx.createLinearGradient(0,0,W,0);grd.addColorStop(0,RED+(light?'2e':'26'));grd.addColorStop(Math.max(.05,Math.min(.95,clash/W)),'rgba(0,0,0,0)');grd.addColorStop(1,BLUE+(light?'2e':'26'));
  ctx.fillStyle=grd;ctx.fillRect(-10,top,W+20,ground-top+20);
  const flr=ctx.createLinearGradient(0,ground-ch*.18,0,H);flr.addColorStop(0,'rgba(0,0,0,0)');flr.addColorStop(1,light?'rgba(0,0,0,.07)':'rgba(255,255,255,.13)');ctx.fillStyle=flr;ctx.fillRect(-10,ground-ch*.18,W+20,H);
  const spot=ctx.createRadialGradient(clash,ground,4,clash,ground,ch*1.4);spot.addColorStop(0,light?'rgba(255,255,255,.55)':'rgba(255,255,255,.07)');spot.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=spot;ctx.fillRect(clash-ch*1.5,ground-ch*1.5,ch*3,ch*1.5+20);
  ctx.strokeStyle=light?'rgba(0,0,0,.12)':'rgba(255,255,255,.12)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,ground+.5);ctx.lineTo(W,ground+.5);ctx.stroke();

  for(const who of ['red','koala']){const s=who==='red'?-1:1,pose=A.pose[who];
    const L=A.lunge[who],Hh=A.hit[who];A.lunge[who]=Math.max(0,L-dt*3.2);A.hit[who]=Math.max(0,Hh-dt*2.6);
    const speed=pose==='run'?14:pose==='sleep'?2:pose==='punch'?9:6,ph=A.t*speed+(who==='red'?0:1.7);
    const bob=rm?0:pose==='sleep'?0:Math.abs(Math.sin(ph))*(pose==='run'?7:pose==='punch'?3:5);
    const sq=rm?0:pose==='sleep'?Math.sin(A.t*2)*.03:Math.sin(ph*2)*.035;
    const lunge=Math.sin(Math.min(1,L)*Math.PI)*ch*.25,knock=Hh*ch*.18;
    let x=clash+s*(gap-lunge+knock);
    if(pose==='run'&&who===lose)x=clash+s*(gap*1.6+Math.sin(ph*.5)*6);   /* the loser runs away */
    if(mode==='sleep')x=W/2+s*W*.22;
    x=Math.max(ch*.55,Math.min(W-ch*.55,x));/* stay inside the frame */
    const flip=pose==='run'&&who===lose?true:false;
    const anim=!!MAN,c=clock(who,pose,dt,rm?.4:pose==='run'&&who===win?1.25:1);if(L>.95&&pose==='punch')c.f=4;/* a big hit restarts the swing at the strike */
    const sc=ch*(pose==='sleep'?.72:1),o={flip,sx:1+(anim?sq*.3:sq),sy:1-(anim?sq*.3:sq),rot:rm?0:s*Hh*.18,flash:Hh>.6?(Hh-.6)*2:0};
    const by=ground-(anim&&pose!=='cheer'?bob*.35:bob);
    o.blink=blinking(who,A.t,Hh);
    /* soft shadow on the floor: smaller and lighter when it hops */
    const lift=Math.max(0,ground-by),sw=ch*(pose==='sleep'?.5:.42)*(1-Math.min(.35,lift/ch*2));ctx.save();ctx.globalAlpha=.28*(1-Math.min(.5,lift/ch*3));ctx.fillStyle='#000';
    ctx.beginPath();ctx.ellipse(x,ground+1,sw,Math.max(3,ch*.045),0,0,7);ctx.fill();ctx.restore();
    if(c.fade>0&&c.prev)sprite(who,c.prev,x,by,ch*(c.prev==='sleep'?.72:1),{...o,frame:c.pf,alpha:c.fade});
    sprite(who,pose,x,by,sc,{...o,frame:c.f,alpha:c.fade>0?1-c.fade:1});
    const dir=(who==='red'?1:-1)*(flip?-1:1);/* the way it faces */
    if(pose==='run'&&!rm&&Math.random()<.5)A.parts.push({x:x-dir*ch*.3,y:ground-6,vx:-dir*(20+Math.random()*30),vy:-10-Math.random()*20,r:4+Math.random()*5,life:.6,c:sub,kind:'dust'})}

  /* particles */
  for(const p of A.parts){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=(p.kind==='dust'?20:160)*dt;ctx.globalAlpha=Math.max(0,p.life/(p.kind==='dust'?.6:.5))*(p.kind==='dust'?.35:1);ctx.fillStyle=p.c;
    if(p.kind==='star')star(p.x,p.y,p.r);else{ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,7);ctx.fill()}}
  A.parts=A.parts.filter(p=>p.life>0);ctx.globalAlpha=1;
  /* floating "買い $1.2M" */
  ctx.textAlign='center';ctx.font='800 15px -apple-system,system-ui,sans-serif';
  for(const t of A.texts){t.life-=dt;const k=1-t.life/1.6;ctx.globalAlpha=Math.min(1,t.life*1.5);ctx.fillStyle=t.side==='koala'?BLUE:RED;
    const tx=clash+(t.side==='koala'?1:-1)*ch*.15,ty=ground-ch-6-k*26;ctx.lineWidth=4;ctx.strokeStyle=css('--surf','#1c1c1e');ctx.strokeText(t.txt,tx,ty);ctx.fillText(t.txt,tx,ty)}
  A.texts=A.texts.filter(t=>t.life>0);ctx.globalAlpha=1;
  ctx.restore();

  /* top: the tug meter */
  hud(W,text,sub,surf,mode,win,clash);A.clash=clash}

function burst(side,n){const W=cv.clientWidth,H=cv.clientHeight,x=A.clash||W/2,y=H-16-Math.min(H-54,150)*.5,c=side==='koala'?BLUE:RED;
  for(let i=0;i<(n||12);i++){const a=Math.random()*Math.PI*2,v=60+Math.random()*140;A.parts.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-40,r:3+Math.random()*4,life:.5,c,kind:'star'})}}
function star(x,y,r){ctx.beginPath();for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,rr=i%2?r*.45:r;ctx.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr)}ctx.closePath();ctx.fill()}

function hud(W,text,sub,surf,mode,win){const sell=Math.round((1-M.p)*100),buy=100-sell,y=8,bw=W-24,bx=12;
  ctx.textBaseline='middle';ctx.font='700 13px -apple-system,system-ui,sans-serif';
  ctx.textAlign='left';ctx.fillStyle=RED;ctx.fillText(`SHORT 売り ${sell}%`,bx,y+7);
  ctx.textAlign='right';ctx.fillStyle=BLUE;ctx.fillText(`買い ${buy}% LONG`,bx+bw,y+7);
  ctx.textAlign='center';ctx.fillStyle=text;ctx.font='700 13px -apple-system,system-ui,sans-serif';ctx.fillText(`${nm(coin)} ${M.mid?fmt(M.mid):''} ▾`,W/2,y+7);
  /* bar */
  const by=y+18,bh=6,split=bx+bw*(1-M.p);ctx.fillStyle=RED;rr(bx,by,split-bx,bh,3);ctx.fill();ctx.fillStyle=BLUE;rr(split,by,bx+bw-split,bh,3);ctx.fill();
  ctx.fillStyle=text;ctx.beginPath();ctx.arc(split,by+bh/2,5,0,7);ctx.fill();
  const msg=mode==='sleep'?'約定が止まってる（2匹とも休憩中）':mode==='clash'?'互角の押し合い':mode==='push'?(win==='koala'?'買いが押してる':'売りが押してる'):(win==='koala'?'買いが圧倒':'売りが圧倒');
  ctx.font='600 12px -apple-system,system-ui,sans-serif';ctx.fillStyle=sub;ctx.textAlign='center';ctx.fillText(msg,W/2,by+bh+12);
  A.msg=`${nm(coin)}：売り${sell}%・買い${buy}%、${msg}`}
function rr(x,y,w,h,r){w=Math.max(0,w);r=Math.min(r,w/2);ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}

function init(){const eq=document.getElementById('eq');if(!eq)return setTimeout(init,300);
  cv=document.createElement('canvas');cv.id='fight';cv.setAttribute('role','img');cv.setAttribute('aria-label','板の押し合い：上のコイン名をタップで切り替え');
  eq.insertAdjacentElement('afterend',cv);ctx=cv.getContext('2d');
  /* tap the coin name at the top to switch coins */
  cv.addEventListener('click',e=>{const r=cv.getBoundingClientRect();if(e.clientY-r.top>40)return;const cs=coins();setCoin(cs[(cs.indexOf(coin)+1)%cs.length])});
  if(!coins().includes(coin))coin=coins()[0]||'BTC';
  connect();poll();pollT=setInterval(poll,3000);
  setInterval(()=>{if(cv&&A.msg)cv.setAttribute('aria-label',A.msg+'（上のコイン名をタップで切り替え）')},5000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){connect();subs(true)}});
  raf=requestAnimationFrame(frame)}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
