/* アラートタブ（作り直し）：はるちゃんの技法＋予測市場だけで LONG / SHORT / 反発アラーム / 逃げる */
(function(){
'use strict';
const {S,$,info,store,positions,px,esc,cname,WL}=window.LQ;if(!window.SIMPLE)return;
const C={},PM={at:0,list:[]};
function lastCall(K){const N=K.c.length;let L=null;for(let n=Math.max(80,N-SIMPLE.HOLD-6);n<=N;n++){const sub={};for(const k in K)sub[k]=K[k].slice(Math.max(0,n-300),n);const r=SIMPLE.read(sub,null);if(!r||!r.call||(L&&L.t===r.t))continue;
    if(L&&L.call===r.call){const tr=SIMPLE.trail(sub,{t:L.t,d:L.call,close:L.close,sl:L.sl,atr:L.atr});if(tr&&!tr.done)continue}
    L={t:r.t,call:r.call,close:r.close,sl:r.sl,tp:r.tp,atr:r.atr}}return L}
const LAST=()=>Object.fromEntries(Object.entries(NOW).map(([k,v])=>[k,v.last||null]));
async function k5(coin){const X=C[coin],now=Date.now();if(X&&now-X.at<4000)return X.K;
  const r=await info({type:'candleSnapshot',req:{coin,interval:'5m',startTime:now-600*3e5,endTime:now}}),K={t:[],o:[],h:[],l:[],c:[],v:[]};
  for(const x of r||[]){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}C[coin]={at:now,K};return K}
async function pm(coin,K){if(!window.ENG)return null;const now=Date.now();try{if(now-PM.at>6e4){PM.at=now;PM.list=ENG.pmParse(await info({type:'outcomeMeta'}))}
  const m=ENG.pmPick(PM.list,coin,now);if(!m)return null;const b=await info({type:'l2Book',coin:m.yes}),L=b&&b.levels,bid=L&&L[0]&&L[0][0]?+L[0][0].px:null,ask=L&&L[1]&&L[1][0]?+L[1][0].px:null;
  return ENG.pmJudge(m,bid!=null&&ask!=null?(bid+ask)/2:(bid??ask),K.c[K.c.length-1],null,now)}catch(e){return null}}
/* the signal's own record on this coin: last ~17 days of Hyperliquid 5m, computed off the main thread, refreshed every 30 min */
const REC=window.SIMPLEREC={};let CW=null;
function score(K){try{if(!CW){CW=new Worker('rv/calc-worker.js');CW.onmessage=e=>{const p=CWp[e.data.id];if(p){delete CWp[e.data.id];e.data.err?p.rej(e.data.err):p.res(e.data.ok)}}}}catch(e){CW=false}
  if(!CW)return Promise.resolve(SIMPLE.score(K,.0021,MODE()==='more'?'more':undefined));const id=++CWn;return new Promise((res,rej)=>{CWp[id]={res,rej};CW.postMessage({id,op:'simpleScore',a:[K,.0021,MODE()==='more'?'more':undefined]})})}
const CWp={};let CWn=0;
async function rec(c0){const c=c0+'|'+MODE(),R=REC[c];if(R&&(R.busy||Date.now()-R.at<30*6e4))return;REC[c]=Object.assign(R||{},{busy:true,at:Date.now()});
  try{const now=Date.now(),r=await info({type:'candleSnapshot',req:{coin:c0,interval:'5m',startTime:now-5000*3e5,endTime:now}}),K={t:[],o:[],h:[],l:[],c:[],v:[]};
    for(const x of r||[]){K.t.push(+x.t);K.o.push(+x.o);K.h.push(+x.h);K.l.push(+x.l);K.c.push(+x.c);K.v.push(+x.v)}if(K.c.length>400)Object.assign(REC[c],await score(K))}catch(e){}finally{REC[c].busy=false;REC[c].at=Date.now();
    try{store.set('lq_simple_rec',JSON.stringify(Object.fromEntries(Object.entries(REC).filter(([k,v])=>v.n!=null&&k.endsWith('|'+MODE())).map(([k,v])=>[k.split('|')[0],{n:v.n,sum:v.sum,win:v.win}]))))}catch(e){}}}
const recLine=c=>{const R=REC[c+'|'+MODE()];if(!R||R.n==null)return '<div class="smrec">この合図の成績を計算中…</div>';
  return `<div class="smrec ${R.sum<0?'neg':''}">このコインでの直近${Math.round(R.days)}日の成績（手数料込み）：${R.n}回 ・ 勝率${Math.round(R.win*100)}% ・ 合計 <b>${R.sum>=0?'+':''}${(R.sum*100).toFixed(1)}%</b>${R.sum<0?'<br>マイナスなので、このコインでは合図が出ても入らない方がよかった':''}</div>`};
if(!store.get('lq_mode_v2')){store.set('lq_simple_mode','normal');store.set('lq_mode_v2','1')}
const MODE=()=>store.get('lq_simple_mode')==='more'?'more':'normal';SIMPLE.more=MODE()==='more';
const NOW={},LC={};let busy=false;
async function tick(){if(busy)return;busy=true;try{const pos=positions(),view=S.view;const coins=[...new Set([view,...pos.map(p=>p.coin),...WL()].filter(Boolean))].slice(0,8);
  await Promise.all(coins.map(async c=>{rec(c);try{const K=await k5(c),P=await pm(c,K),r=SIMPLE.read(K,P);if(!r)return;NOW[c]=Object.assign(r,{pm:P,live:K.c[K.c.length-1]});
    /* the latest call is rebuilt from the candles every time (last 4 hours), so every device shows the same thing */
    const key=K.t[K.t.length-1]+'|'+MODE();if(!LC[c]||LC[c].key!==key)LC[c]={key,v:lastCall(K)};NOW[c].last=LC[c].v;}catch(e){}}))}
  finally{busy=false;render()}}
const hm=t=>{const d=new Date(t+3e5),td=new Date();return (d.toDateString()===td.toDateString()?'':(d.getMonth()+1)+'/'+d.getDate()+' ')+d.toTimeString().slice(0,5)};
const ago=t=>{const m=Math.round((Date.now()-t-3e5)/6e4);return m<=0?'今':m+'分前'};
function chip(s){return `<div class="sg ${s.dir>0?'b':s.dir<0?'s':''}"><b>${s.dir>0?'買い':s.dir<0?'売り':'—'}</b><span>${esc(s.name)}</span>${s.why?`<i>${esc(s.why)}</i>`:''}</div>`}
function render(){const el=$('smb');if(!el)return;const c=S.view||WL()[0]||'BTC',r=NOW[c],L=LAST()[c];let h='';
  /* positions first: should I get out? */
  for(const p of positions()){const n=NOW[p.coin];if(!n)continue;const side=+p.szi>0?1:-1,en=+p.entryPx,liq=+p.liquidationPx,liqD=liq?Math.abs(n.live-liq)/n.live:null;
    /* remember the best price seen since this position opened (per device; the notification server keeps its own) */
    const key='lq_best_'+p.coin+'_'+side+'_'+en;let best=+(store.get(key)||en);best=side>0?Math.max(best,n.live):Math.min(best,n.live);store.set(key,String(best));
    const m=SIMPLE.manage(C[p.coin]&&C[p.coin].K,{side,entry:en,best},n);if(!m)continue;
    let act=m.act,why=m.why;if(liqD!=null&&liqD<.015){act='close';why=`清算まであと${(liqD*100).toFixed(2)}%`}
    const pnl=+p.unrealizedPnl;
    h+=`<div class="smpos ${act==='close'?'out':act==='hold'?'hold':''}"><div class="smpa">${act==='close'?'成行で決済':act==='hold'?'そのまま（伸ばす）':'様子見'}</div>
      <div><b>${esc(cname(p.coin))} ${side>0?'LONG':'SHORT'}</b>　建値 ${px(en)}　損益 <b class="${pnl>=0?'up':'dn'}">${pnl>=0?'+':'-'}$${Math.abs(pnl).toFixed(2)}</b></div>
      <div class="smpw">${esc(why)}${act!=='close'?`　決済ライン ${px(m.stop)}`:''}</div></div>`}
  if(!r){el.innerHTML=h+'<div class="dim">読み込み中…</div>';return}
  /* big call */
  /* the latest call on this coin, followed with the same trailing rule the record uses */
  let tr=null;if(L&&L.call&&C[c]&&Date.now()-L.t<SIMPLE.HOLD*3e5+36e5){tr=SIMPLE.trail(C[c].K,{t:L.t,d:L.call,close:L.close,sl:L.sl,atr:L.atr||Math.abs(L.close-L.sl)})}
  const fresh=tr&&!tr.done&&L.call;let big,cls;
  const RC=REC[c+'|'+MODE()],neg=RC&&RC.n!=null&&RC.sum<0;if(r.call){big=r.call>0?'LONG':'SHORT';cls=r.call>0?'b':'s';}
  else if(fresh){big=(L.call>0?'LONG':'SHORT')+`<small>${ago(L.t)}に出た合図が続いてる。今 ${tr.ret>=0?'+':''}${(tr.ret*100).toFixed(2)}%（手数料前）</small>`;cls=L.call>0?'b':'s'}
  else if(tr&&tr.done&&Date.now()-tr.at<30*6e4){big=`待機<small>前回の${L.call>0?'LONG':'SHORT'}は${tr.how}で終わり（${tr.ret>=0?'+':''}${(tr.ret*100).toFixed(2)}%・手数料前）</small>`;cls=''}
  else{big=`待機<small>買い${r.buy}つ、売り${r.sell}つ。3つそろうと合図</small>`;cls=''}
  h+=`<div class="smmode"><button type="button" data-smode="normal" class="${MODE()==='normal'?'on':''}">ふつう<small>1日5回ほど</small></button><button type="button" data-smode="more" class="${MODE()==='more'?'on':''}">多め<small>1日18回ほど</small></button></div><div class="smk"><span>${esc(cname(c))}　${px(r.live)}</span><span class="oll">${new Date().toLocaleTimeString('ja-JP')} 更新</span></div><div class="smbig ${cls}">${big}</div>`;
  h+=`<div class="smlast">${L&&L.call?`前回の合図：${hm(L.t)} ${L.call>0?'LONG':'SHORT'}（${ago(L.t)}・${px(L.close)}）`:'前回の合図：まだなし'}</div>`;
  if(r.call||fresh){const en=r.call?r.close:L.close,sl=r.call?r.sl:tr.sl,dist=Math.abs(en-sl)/en,lev=Math.max(1,Math.floor(.5/dist));h+=`<div class="smlev">この損切りなら<b>レバ${lev}倍まで</b>（それより上げると損切りの前に清算に近づく）。損切りで失うのは証拠金の約${Math.round(dist*lev*100)}%</div>`}
  if(r.call)h+=`<div class="smtp"><span>入る ${px(r.close)}</span><span class="s">損切り ${px(r.sl)}</span><span>利確は置かない</span></div><div class="smhow">${px(r.tp)} まで進んだら損切りを入った値に上げる。そのあとは損切りを値動きについていかせる（最長4時間）</div>`;
  else if(fresh)h+=`<div class="smtp"><span>入った ${px(L.close)}</span><span class="s">今の損切り ${px(tr.sl)}</span><span>${tr.be?'損切りは入った値より有利な所へ移動済み':px(L.tp)+' まで進んだら損切りを上げる'}</span></div>`;
  if(r.blocked)h+=`<div class="smhow">${esc(r.blockWhy||'')}</div>`;
  if(r.rebound)h+=`<div class="smrb">反発（${r.rebound>0?'上':'下'}）に注意。1時間で大きく${r.rebound>0?'下げた':'上げた'}あとに${r.rebound>0?'買い':'売り'}の合図が${r.rebound>0?r.buy:r.sell}つ</div>`;
  h+=`<div class="sgs">${r.signals.map(chip).join('')}</div>`;
  /* other coins */
  const others=Object.keys(NOW).filter(k=>k!==c);if(others.length)h+=`<div class="smo">${others.map(k=>{const n=NOW[k],l=LAST()[k],f=l&&Date.now()-l.t<20*6e4&&l.call;
    const t=n.call?(n.call>0?'LONG':'SHORT'):f?(l.call>0?'LONG':'SHORT'):'待機';const lt=l&&l.call?`前回 ${hm(l.t)} ${l.call>0?'LONG':'SHORT'}`:'前回なし';return `<button type="button" class="smoc ${n.call>0||(!n.call&&f&&l.call>0)?'b':n.call<0||(!n.call&&f&&l.call<0)?'s':''}" data-coin="${esc(k)}"><b>${esc(cname(k))}</b><span>${t}<i class="smlt">${lt}</i>${n.rebound?'　反発注意':''}</span></button>`}).join('')}</div>`;
  el.innerHTML=h}
document.addEventListener('click',e=>{const m=e.target.closest&&e.target.closest('[data-smode]');if(!m)return;store.set('lq_simple_mode',m.dataset.smode);SIMPLE.more=m.dataset.smode==='more';
  try{window.pushResync&&pushResync()}catch(x){}render();tick()});
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('.smoc');if(!b)return;S.view=b.dataset.coin;try{window.LQ.dirty()}catch(x){}render();tick()});
setTimeout(tick,500);setInterval(tick,5000);setInterval(render,1000);
window.SIMPLEUI={tick,render,NOW};
})();
