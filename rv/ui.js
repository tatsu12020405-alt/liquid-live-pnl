/* RVUI — 急反転の危険アラート（画面・音・通知だけ。発注はしない）
   Uses the page's globals: S, $, info, store, positions, livePnl, px, esc, cname, IV, drawChart, dirty. Logic lives in rv/reversal.js. */
(function(){
'use strict';
const {S,$,info,store,positions,livePnl,px,esc,cname,drawChart,dirty,WL,entryCall,mxState,equity}=window.LQ;
const HTF={'1m':'5m','5m':'15m','15m':'1h','1h':'4h','4h':'1d'};const MS={'1m':6e4,'5m':3e5,'15m':9e5,'30m':18e5,'1h':36e5,'4h':144e5,'1d':864e5};
const LV=['','黄','オレンジ','赤'],LVC=['#8e939b','#e8c65a','#f0964a','#ef5a6f'],LVT=['','反転の兆し','反転の可能性が高い','反転の危険'];
/* ---------- settings ---------- */
const U_DEF={alertIv:'5m',ivs:['1m','5m','15m','1h'],sound:true,notify:true,showPivots:true,showMA:true,showMarks:true,minMark:1};
function cfg(){let c={};try{c=JSON.parse(store.get('lq_rv_cfg')||'{}')}catch(e){}return RV.cfgOf(c)}
function ucfg(){let c={};try{c=JSON.parse(store.get('lq_rv_ui')||'{}')}catch(e){}return Object.assign({},U_DEF,c)}
const saveCfg=c=>store.set('lq_rv_cfg',JSON.stringify(c)),saveU=c=>store.set('lq_rv_ui',JSON.stringify(c));
/* ---------- data: closed bars only ---------- */
const DC={};
/* run heavy work in a Web Worker (falls back to this thread if workers are unavailable) */
let CW=null,CWid=0;const CWp={};
function calc(op,a,onProgress){try{if(!CW){CW=new Worker('rv/calc-worker.js');CW.onmessage=e=>{const m=e.data,p=CWp[m.id];if(!p)return;if(m.progress){p.prog&&p.prog(...m.progress);return}delete CWp[m.id];m.err?p.rej(new Error(m.err)):p.res(m.ok)};CW.onerror=()=>{CW=false}}}catch(e){CW=false}
  if(!CW){const f={backtest:()=>ENG.backtest(...a),tune:()=>ENG.tune(a[0],a[1],onProgress,a[2]),study10:()=>null,discover:()=>DISC.discover(a[0],a[1],a[2],onProgress),evaluateAll:()=>LAB.evaluateAll(...a),scan:()=>RV.scan(...a),fcTrain:()=>null,fcPredict:()=>null}[op];return new Promise(r=>setTimeout(()=>r(f()),0))}
  const id=++CWid;return new Promise((res,rej)=>{CWp[id]={res,rej,prog:onProgress};CW.postMessage({id,op,a})})}
async function rows(coin,iv,n){const key=coin+'|'+iv+'|'+n,ms=MS[iv],now=Date.now(),X=DC[key];
  if(X&&now-X.at<Math.min(ms/2,2e4)&&Math.floor((now-1500)/ms)===Math.floor((X.at-1500)/ms))return X.K;
  const r=await info({type:'candleSnapshot',req:{coin,interval:iv,startTime:now-n*ms,endTime:now}});
  const cl=r.filter(k=>k.t+ms<=now),N=cl.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  cl.forEach((k,i)=>{K.t[i]=k.t;K.o[i]=+k.o;K.h[i]=+k.h;K.l[i]=+k.l;K.c[i]=+k.c;K.v[i]=+k.v});DC[key]={at:now,K};return K}
/* ---------- positions: from the account, plus manual ones ---------- */
function manual(){try{return JSON.parse(store.get('lq_rv_pos')||'[]')}catch(e){return []}}
function allPos(){const out=[];
  for(const p of positions()){const side=+p.szi>0?1:-1;const sl=(S.rvOrders||[]).find(o=>o.coin===p.coin&&o.reduceOnly&&/stop/i.test(o.orderType||'')&&(side>0?o.side==='A':o.side==='B'));
    out.push({coin:p.coin,side,margin:+p.marginUsed||null,entry:+p.entryPx,size:Math.abs(+p.szi),lev:p.leverage&&p.leverage.value,liq:+p.liquidationPx||null,sl:sl?+sl.triggerPx:null,upnl:livePnl(p),src:'口座'})}
  for(const m of manual()){const ex=out.find(q=>q.coin===m.coin&&q.side===m.side);
    if(ex){if(m.sl)ex.sl=+m.sl;if(m.liq)ex.liq=+m.liq;ex.src='口座+手入力'}
    else{const mid=+S.mids[m.coin],upnl=mid?(mid-m.entry)*m.side*m.size:0;out.push({coin:m.coin,side:m.side,margin:m.lev?m.entry*m.size/m.lev:null,entry:+m.entry,size:+m.size,lev:m.lev,liq:+m.liq||null,sl:+m.sl||null,upnl,src:'手入力'})}}
  return out}
/* ---------- live engine ---------- */
const NOW={};  // coin -> {up:{score,level,items,t}, dn:{...}}
const logs=()=>{try{return JSON.parse(store.get('lq_rv_log')||'[]')}catch(e){return []}};
function pushLog(e){const L=logs();if(L.some(x=>x.k===e.k))return false;L.unshift(e);store.set('lq_rv_log',JSON.stringify(L.slice(0,300)));return true}
let AC=null;const unlock=()=>{try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();if(AC.state==='suspended')AC.resume()}catch(e){}};
['pointerdown','touchstart','keydown'].forEach(ev=>document.addEventListener(ev,unlock,{once:false,passive:true}));
function beep(lv){if(!ucfg().sound||!AC)return;const n=lv>=3?3:2,f=lv>=3?1040:720;for(let k=0;k<n;k++){const o=AC.createOscillator(),gn=AC.createGain(),t=AC.currentTime+k*.22;
  o.type='sine';o.frequency.value=f;gn.gain.setValueAtTime(0,t);gn.gain.linearRampToValueAtTime(.25,t+.02);gn.gain.exponentialRampToValueAtTime(.001,t+.18);o.connect(gn);gn.connect(AC.destination);o.start(t);o.stop(t+.2)}}
function notifyOS(title,body){try{if(ucfg().notify&&'Notification' in window&&Notification.permission==='granted')new Notification(title,{body,tag:'rv',renotify:true})}catch(e){}}
let busy=false;
async function tick(){if(busy||!S.state)return;busy=true;const C=cfg(),U=ucfg(),iv=U.alertIv,ms=MS[iv],h=HTF[iv];
  try{try{S.rvOrders=await info({type:'frontendOpenOrders',user:S.addr})}catch(e){}
    const coins=new Set(allPos().map(p=>p.coin));if(S.view)coins.add(S.view);try{WL().forEach(c=>coins.add(c))}catch(e){}
    for(const coin of coins){const K=await rows(coin,iv,400);if(K.c.length<80)continue;let KH=null;try{KH=await rows(coin,h,400)}catch(e){}
      const N=K.c.length,res=RV.scan(K,C,ms,KH,MS[h],N-1).list.filter(x=>x.i===N-1);const pick=d=>res.find(x=>x.dir===d)||{score:0,level:0,items:[],t:K.t[N-1]};
      NOW[coin]={up:pick(1),dn:pick(-1),iv,t:K.t[N-1]};
      for(const a of res){if(!a.level)continue;const e={k:coin+'|'+iv+'|'+a.t+'|'+a.dir,t:a.t,coin,iv,dir:a.dir,px:a.px,score:+a.score.toFixed(2),level:a.level,htf:a.htf,items:a.items.map(x=>x.label+'+'+x.pts)};
        if(pushLog(e)&&Date.now()-(a.t+ms)<3*ms){const pos=allPos().find(p=>p.coin===coin),against=pos&&pos.side===-a.dir;
          const msg=`参考：${cname(coin)} ${iv}足で${a.dir>0?'上方向':'下方向'}の${LVT[a.level]}（${e.score}点）`+(against?` ・あなたの${cname(coin)}${pos.side>0?'ロング':'ショート'}（建値${px(pos.entry)}）と逆向き（参考）`:'');
          if(a.level>=3)beep(2);S.rvFlash={msg,lv:Math.min(a.level,2),at:Date.now()}}}}
  }catch(e){S.rvErr=e.message}finally{busy=false;render()}}
setTimeout(tick,4000);setInterval(tick,15000);
/* ---------- side card: positions, meters, history ---------- */
function meter(sc,lab){const C=cfg(),mx=C.levels[2]*1.4,w=Math.min(100,(sc.score||0)/mx*100),lv=sc.level||0;
  return `<div class="rvm"><span>${lab}</span><i><b style="width:${w}%;background:${LVC[lv]}"></b>${C.levels.map(x=>`<u style="left:${x/mx*100}%"></u>`).join('')}</i><em style="color:${LVC[lv]}">${(sc.score||0).toFixed(1)}${lv?' '+LV[lv]:''}</em></div>`}
function render(){const el=$('rvc');if(!el)return;const U=ucfg(),P=allPos();let h='';
  const fl=S.rvFlash&&Date.now()-S.rvFlash.at<5*6e4?S.rvFlash:null;
  if(fl)h+=`<div class="rvflash l${fl.lv}">${esc(fl.msg)}</div>`;
  {const c=S.view||(WL()[0])||'BTC',e=entryCall&&entryCall(c);h=outlookHTML(c);if(e)h+=`<div class="rvent"><div class="k">${esc(cname(c))}：今入るなら</div><div class="modes">${['safe','normal','active'].map(m=>`<button class="md ${engMode()===m?'on':''}" data-mode="${m}">${ENG.MODES[m].name}</button>`).join('')}</div><div class="v ${e.d>0?'L':e.d<0?'S':'N'}">${e.d>0?'▶ LONG（買い）':e.d<0?'▶ SHORT（売り）':(()=>{const D=window.ENGNOW&&ENGNOW[c]&&ENGNOW[c].d;const st=D&&D.state;if(st&&st.trig)return (st.trig.dir>0?'◎ もうすぐLONG':'◎ もうすぐSHORT')+'<small>（次の5分足で確認）</small>';if(D&&D.near)return (D.near>0?'○ LONG準備中':'○ SHORT準備中')+`<small>（技法あと${Math.max(1,(D.need||2)-(D.nf||0))}つ）</small>`;return '■ 見送り'})()}</div><div class="n">更新 ${new Date((window.ENGNOW&&ENGNOW[c]&&ENGNOW[c].at)||Date.now()).toLocaleTimeString('ja-JP')}（5秒ごと・5分足が閉じた瞬間に判定）</div><div class="w">${esc(e.why)}</div>${e.how?`<div class="w"><b>入り方：${esc(e.how)}</b></div>`:''}${e.d&&e.sl?`<div class="rvplan"><span>入る値段 <b>${px(e.entry)}</b></span><span class="dn">損切り <b>${px(e.sl)}</b></span><span class="up">利確 <b>${px(e.tp)}</b></span>${e.size?`<span>数量 <b>${e.size.qty.toPrecision(3)}</b>（外れたら −$${e.size.loss.toFixed(2)}）</span>`:''}</div>${maxLevHTML(c,e)}<div></div><div class="n">損切りは入った直後に必ず置く。外れても残高の1%で済む数量にしてある</div>`:''}${e.d&&e.failed?`<div class="rvunv">⚠ 過去約70日の答え合わせでは、この判断は合計${(e.chk.sum*100).toFixed(1)}%（${e.chk.n}回 勝率${Math.round(e.chk.win*100)}%）。入るなら数量は小さめで、損切りは必ず置く</div>`:''}${e.d&&e.unverified?'<div class="rvunv">⚠ まだ過去データで答え合わせしてない判断。「分析」→技法ラボの「学習して比べる」で確認できる</div>':''}${resHTML(c)}${ownHTML(c)}${fcHTML(c)}${pmHTML(c,e)}${checkHTML(c)}${famHTML(c)}${trackHTML(c)}<div class="n">1時間足・15分足で方向 → 5分足のロウソク足・テクニカル（ハンマー・包み足・明けの明星、グランビル、ピボット、MACD、RSI、二番底など）で押し目・戻りの終わりを見つけて、次の足で確認 → 1分足で入り方。15分足に逆のサインが出るまで変えない。当たるかはまだ検証前</div></div>`+h}
  const SUM=[];
  for(const p of P){const n=NOW[p.coin],opp=n?(p.side>0?n.dn:n.up):null,mid=+S.mids[p.coin]||p.entry,L=p.side>0,name=`${cname(p.coin)}の${L?'ロング':'ショート'}（建値${px(p.entry)}）`;
    const liqD=p.liq?Math.abs(mid-p.liq)/mid*100:null;
    let warn='';const ref=opp&&opp.level>=1?`<div class="rvref">参考：${L?'下がる':'上がる'}反転の合図 ${opp.score.toFixed(1)}点（これだけでは逃げない）</div>`:'';
    const run=escapeCall(p,opp,liqD);if(run&&run.lv){warn=`<div class="rvrun l${run.lv}"><span class="rvwho">${esc(name)}</span>${run.profit?(run.lv>=3?'⚡ 今すぐ成行で利確（逃げる）':'△ 利益を守る準備（一部利確／損切りを建値より有利に）'):(run.lv>=3?'⚡ 今すぐ成行で逃げる合図':'△ 逃げる準備（損切りを近づける／一部決済）')}<small>${esc(run.why.join('・'))}</small></div>`+warn;alertRun(p,run)}
    if(run&&!run.lv)warn=`<div class="${run.note?'rvmid':'rvok'}">${run.note?'△':'○'} ${esc(name)}：持ったまま。${esc(run.why[0])}</div>`;
    const prot=ref;
    /* one line per position for the always-visible summary */
    {const lv=run&&run.lv?4:(run&&run.note?2:(!p.sl?1:0));
     const what=run&&run.lv?(run.act==='TAKE'||run.profit?'今すぐ成行で利確':'今すぐ成行で逃げる')+'：'+run.why[0]:run&&run.note?'持ったまま（5分足だけ逆。15分足も逆になったら逃げる）':(!p.sl?'持ったまま・損切り（SL）が置かれていない':run?'持ったまま（流れは同じ向き）':'判定中…');
     SUM.push({lv:Math.min(lv,4),coin:p.coin,side:p.side,entry:p.entry,what,upnl:p.upnl})}
    h+=`<div class="rvp"><div class="rvp1"><b class="${L?'up':'dn'}">${L?'ロング':'ショート'}</b> ${esc(cname(p.coin))} ${p.lev?p.lev+'x':''} <span class="dim">建値 ${px(p.entry)} · ${esc(p.src)}</span></div>
      <div class="rvp2"><span class="${p.sl?'':'rvnosl'}">${p.sl?'SL '+px(p.sl):'SLなし'}</span>
      ${p.labLine?`<span style="color:#f1d58a">逃げるライン ${px(p.labLine)}</span>`:''}
      <span class="${liqD!=null&&liqD<1?'rvliq':''}">清算まで ${liqD==null?'—':liqD.toFixed(2)+'%'}</span>
      <span class="${p.upnl>=0?'up':'dn'}">${p.upnl>=0?'+':'-'}$${Math.abs(p.upnl).toFixed(2)}</span></div>${warn}${prot}</div>`}
  if(SUM.length){SUM.sort((a,b)=>b.lv-a.lv);const ico=['🟢','🟡','🟡','🟠','🔴'];
    h=`<div class="rvsum"><div class="k">今の危険（ポジションごと）</div>${SUM.map(x=>`<div class="rvsr l${x.lv}"><span>${ico[x.lv]}</span><b>${esc(cname(x.coin))} ${x.side>0?'ロング':'ショート'}</b><small>建値${px(x.entry)}</small><em>${esc(x.what)}</em></div>`).join('')}</div>`+h}
  S.rvSum=SUM;
  if(!P.length)h+='<div class="dim" style="padding:4px 0">建玉なし（口座のポジションを自動で読む。⚙から手入力もできる）</div>';
  const v=S.view&&NOW[S.view];if(v)h+=`<div class="rvms"><div class="dim">${esc(cname(S.view))} ${esc(v.iv)} の今のスコア（確定足）</div>${meter(v.up,'↑上方向')}${meter(v.dn,'↓下方向')}</div>`;
  const L=logs().slice(0,8);h+=`<details class="rvhist"><summary>アラート履歴（${logs().length}件）</summary>${L.map(e=>`<div class="rvh"><b style="color:${LVC[e.level]}">${LV[e.level]}</b> ${jst(e.t)} ${esc(cname(e.coin))} ${e.iv} ${e.dir>0?'↑':'↓'} ${px(e.px)} <b>${e.score}点</b>${e.htf?' ×上位足':''}<div class="dim">${esc(e.items.join(' / '))}</div></div>`).join('')||'<div class="dim">まだなし</div>'}
    <button type="button" class="rvbtn" data-act="csvlog">履歴をCSVで保存</button></details>`;
  if(S.rvErr)h+=`<div class="dim">取得エラー：${esc(S.rvErr)}</div>`;
  const body=$('rvb');if(body.innerHTML!==h)body.innerHTML=h;
  el.classList.toggle('alarm',(S.rvSum||[]).some(x=>x.lv>=4))}
/* when to get out at market: liquidation close, half the margin gone, or a red opposite reversal confirmed by 1m and 5m MACD */
/* position advice comes from the one engine (rv/engine.js): 15m+5m both against, or real danger → act; otherwise hold */
function escapeCall(p,opp,liqD){const E=window.ENGNOW&&ENGNOW[p.coin];if(!E||!E.T)return null;const k=p.coin+'|'+p.side;
  PEAK[k]=Math.max(PEAK[k]||0,p.upnl);
  const h=ENG.hold(E.T,{side:p.side,entry:p.entry,size:p.size,upnl:p.upnl,margin:p.margin,liq:p.liq,sl:p.sl||callStop(p),mid:+S.mids[p.coin]||p.entry,openedAt:openedAt(p.coin),peak:PEAK[k]});
  if(h.act==='EXIT'||h.act==='TAKE')return {lv:3,why:h.why,profit:h.act==='TAKE'||p.upnl>0,act:h.act};
  return {lv:0,why:h.why,note:h.lv===1,act:'HOLD'}}
function openedAt(coin){const F=(S.fills||[]).filter(f=>f.coin===coin&&/^Open/.test(f.dir||''));return F.length?Math.max(...F.map(f=>f.time)):null}
const RUNSEEN={},PEAK=(()=>{try{return JSON.parse(store.get('lq_rv_peak')||'{}')}catch(e){return {}}})();
setInterval(()=>{const keep={};for(const p of allPos()){const k=p.coin+'|'+p.side;if(PEAK[k])keep[k]=PEAK[k]}store.set('lq_rv_peak',JSON.stringify(keep))},5000);
function alertRun(p,run){if(!run||!run.lv)return;const k=p.coin+'|'+p.side+'|'+run.lv+'|'+(run.profit?1:0);if(RUNSEEN[k]&&Date.now()-RUNSEEN[k]<10*6e4)return;RUNSEEN[k]=Date.now();
  const msg=`${cname(p.coin)}の${p.side>0?'ロング':'ショート'}（建値${px(p.entry)}）：${run.act==='TAKE'||run.profit?'今すぐ成行で利確':'今すぐ成行で逃げる'}（${run.why[0]}）`;S.rvFlash={msg,lv:run.lv,at:Date.now()};beep(run.lv);if(run.lv>=3)notifyOS('⚡ 逃げる合図',msg)}
function rvBar(){if(window.SIMPLE_MODE)return;let b=$('rvbar');if(!b){b=document.createElement('button');b.type='button';b.id='rvbar';b.className='rvbar';document.body.appendChild(b);b.addEventListener('click',()=>{if(window.setTab)window.setTab('alert')})}
  const L=(S.rvSum||[]).filter(x=>x.lv>=4);if(!L.length||(document.body.dataset.tab==='alert')){b.classList.remove('on');return}
  const w=L[0],ico=['','','🟡','🟠','🔴'][w.lv];const t=`${ico} ${cname(w.coin)} ${w.side>0?'ロング':'ショート'}（建値${px(w.entry)}）：${w.what}${L.length>1?`　ほか${L.length-1}件`:''}`;
  if(b.textContent!==t)b.textContent=t;b.className='rvbar on l'+w.lv}
setInterval(rvBar,1000);
const jst=t=>{const d=new Date(t+9*36e5);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`};
setInterval(render,2000);
/* ---------- chart overlay: pivots, 20/50MA, markers, meter, tap for details ---------- */
const CH={};let geo=null;
function chartScan(){const key=S.view+'|'+S.iv,ms=MS[S.iv];if(!ms)return null;const X=CH[key]||(CH[key]={});
  if(!X.busy&&(!X.at||Date.now()-X.at>Math.min(ms,6e4))){X.busy=true;(async()=>{try{const K=await rows(S.view,S.iv,3000);let KH=null;const h=HTF[S.iv];try{KH=await rows(S.view,h,1500)}catch(e){}
      X.res=await calc('scan',[K,cfg(),ms,KH,MS[h]]);X.K=K;X.at=Date.now()}catch(e){X.at=Date.now()}finally{X.busy=false;if(S.view+'|'+S.iv===key)drawChart()}})()}
  return X.res?X:null}
function draw(o){const U=ucfg(),X=chartScan();if(!X)return;const {g,C,x0,cw,y,PH}=o,I=X.res.I,ti=new Map();for(let i=0;i<I.N;i++)ti.set(I.K.t[i],i);
  const idx=C.map(k=>ti.get(k.t));
  const path=(arr,col,dash)=>{g.strokeStyle=col;g.lineWidth=1.2;g.setLineDash(dash||[]);g.beginPath();let pen=false;C.forEach((k,j)=>{const i=idx[j];const v=i==null?NaN:arr(i);if(!isFinite(v)){pen=false;return}const yy=y(v);if(yy<2||yy>PH+2){pen=false;return}const x=x0+j*cw+cw/2;pen?g.lineTo(x,yy):g.moveTo(x,yy);pen=true});g.stroke();g.setLineDash([]);g.lineWidth=1};
  if(U.showMA){path(i=>I.ma1[i],'rgba(232,198,90,.75)');path(i=>I.ma2[i],'rgba(150,170,230,.7)')}
  if(U.showPivots){const L=[['P','rgba(210,214,222,.5)'],['R1','rgba(224,108,132,.45)'],['R2','rgba(224,108,132,.33)'],['R3','rgba(224,108,132,.22)'],['S1','rgba(76,195,165,.45)'],['S2','rgba(76,195,165,.33)'],['S3','rgba(76,195,165,.22)']];
    for(const [k,col] of L)path(i=>I.pv[i]?I.pv[i][k]:NaN,col,[4,4]);
    const li=idx[idx.length-1],pv=li!=null&&I.pv[li];if(pv){g.font='700 9px JetBrains Mono';for(const [k,col] of L){const yy=y(pv[k]);if(yy<8||yy>PH-2)continue;g.fillStyle=col.replace(/[\d.]+\)$/,'1)');g.fillText(k,x0+(C.length-1)*cw-16,yy-2)}}}
  const marks=[];if(U.showMarks)for(const a of X.res.list){if(a.level<U.minMark)continue;const j=C.findIndex(k=>k.t===a.t);if(j<0)continue;const x=x0+j*cw+cw/2,yy=a.dir>0?y(C[j].l)+16:y(C[j].h)-16;
    g.fillStyle=LVC[a.level];g.beginPath();g.arc(x,yy,a.level>=3?6:a.level>=2?5:4,0,7);g.fill();g.fillStyle='#111';g.font='800 8px Inter';g.fillText(a.dir>0?'↑':'↓',x-3,yy+3);marks.push({x,y:yy,a})}
  /* meter in the top-left corner (current chart interval, last closed bar) */
  const lastT=I.K.t[I.N-1],cur=d=>X.res.list.find(a=>a.t===lastT&&a.dir===d)||{score:0,level:0};const C_=cfg(),mx=C_.levels[2]*1.4;
  [[1,'↑'],[-1,'↓']].forEach(([d,lab],k)=>{const s=cur(d),yy=58+k*16;g.fillStyle='rgba(10,11,14,.7)';g.fillRect(8,yy-10,128,14);g.fillStyle='#b9bdc4';g.font='700 9.5px Inter';g.fillText(lab+'反転',12,yy);
    g.fillStyle='rgba(255,255,255,.12)';g.fillRect(48,yy-7,60,7);g.fillStyle=LVC[s.level];g.fillRect(48,yy-7,Math.min(60,s.score/mx*60),7);g.fillStyle=LVC[s.level]||'#b9bdc4';g.fillText(s.score.toFixed(1),112,yy)});
  /* tooltip for a tapped marker */
  if(S.rvTip&&Date.now()-S.rvTip.at<8000){const m=marks.find(q=>q.a.t===S.rvTip.t&&q.a.dir===S.rvTip.dir);if(m){const a=m.a,lines=[`${LV[a.level]} ${a.dir>0?'上方向':'下方向'}の反転 ${a.score.toFixed(1)}点${a.htf?'（上位足一致×'+cfg().htfMult+'）':''}`,...a.items.map(x=>'・'+x.label+' +'+x.pts)];
    g.font='600 11px Inter';const w=Math.max(...lines.map(s=>g.measureText(s).width))+16,hh=lines.length*15+8;let bx=Math.min(o.W-o.R-w-4,Math.max(4,m.x-w/2)),by=a.dir>0?m.y+12:m.y-12-hh;by=Math.max(4,Math.min(PH-hh,by));
    g.fillStyle='rgba(18,19,23,.95)';g.strokeStyle=LVC[a.level];g.fillRect(bx,by,w,hh);g.strokeRect(bx,by,w,hh);lines.forEach((s,k)=>{g.fillStyle=k?'#d7d9de':LVC[a.level];g.fillText(s,bx+8,by+16+k*15)})}}
  /* the engine's past LONG/SHORT calls on this coin: ▲▼ where it would have said "enter", ○ = target hit, × = stop hit */
  const P=pastCalls(S.view),ms=MS[S.iv];if(P&&ms&&C.length){const t0=C[0].t,tN=C[C.length-1].t+ms;
    for(const tr of P.trades){if(tr.t<t0||tr.t>=tN)continue;const j=C.findIndex(k=>tr.t>=k.t&&tr.t<k.t+ms);if(j<0)continue;const x=x0+j*cw+cw/2,win=tr.ret>0,col=win?'#4cc3a5':'#e06c84';
      const yy=tr.d>0?y(C[j].l)+26:y(C[j].h)-26;g.fillStyle=col;g.beginPath();if(tr.d>0){g.moveTo(x,yy-8);g.lineTo(x-7,yy+5);g.lineTo(x+7,yy+5)}else{g.moveTo(x,yy+8);g.lineTo(x-7,yy-5);g.lineTo(x+7,yy-5)}g.fill();
      g.font='800 9px Inter';g.fillText((tr.d>0?'L':'S')+(win?'○':'×'),x-9,tr.d>0?yy+16:yy-9);marks.push({x,y:yy,a:{t:tr.t,dir:tr.d,level:0,score:0,items:[],eng:tr}})}
    const st=P.stat;g.fillStyle='rgba(10,11,14,.75)';g.fillRect(8,92,210,16);g.fillStyle='#d7d9de';g.font='700 10px Inter';g.fillText(`過去の判断 ${st.n}回 ${st.w}勝 合計${(st.sum>=0?'+':'')+(st.sum*100).toFixed(1)}%（手数料込）`,12,104)}
  geo={marks}}
const PC={};function pastCalls(c){if(!c||!window.ENG)return null;const X=PC[c]||(PC[c]={});
  if(!X.busy&&(!X.at||Date.now()-X.at>3e5)){X.busy=true;(async()=>{try{const K=await rows(c,'5m',3000);X.res=await calc('backtest',[K,Object.assign({},engOpt(),{pmDir:0})])}catch(e){}finally{X.at=Date.now();X.busy=false;drawChart()}})()}return X.res||null}
/* tap / hover on a marker shows its breakdown */
function pick(ev){if(!geo)return;const cv=$('cv'),r=cv.getBoundingClientRect(),x=ev.clientX-r.left,y=ev.clientY-r.top;let best=null,bd=18;for(const m of geo.marks){const d=Math.hypot(m.x-x,m.y-y);if(d<bd){bd=d;best=m}}
  if(best){S.rvTip={t:best.a.t,dir:best.a.dir,at:Date.now()};drawChart();return true}return false}
document.addEventListener('click',e=>{if(e.target&&e.target.id==='cv')pick(e)});
document.addEventListener('mousemove',e=>{if(e.target&&e.target.id==='cv'&&e.buttons===0){const had=S.rvTip;if(!pick(e)&&had&&Date.now()-had.at>400){S.rvTip=null;drawChart()}}});
/* ---------- settings + manual positions + backtest sheets ---------- */
const F=[['levels','警告レベルの境界（黄,オレンジ,赤）','list'],['maFast','短い移動平均の本数','n'],['maSlow','長い移動平均の本数','n'],['dayTZ','日足の区切り（0=UTC0時=日本9時 / 9=日本0時）','n'],
  ['pivotBand','ピボット接近の幅（±%）','n'],['reclaimLook','再奪還：何本前までに割っていたら','n'],['devPct','20MAとの乖離（%）','n'],['volSpike','出来高急増（平均の何倍）','n'],['climaxVol','クライマックスの出来高（平均の何倍）','n'],
  ['climaxBodyATR','大陰線（実体がATRの何倍）','n'],['swingK','山・谷を確定する左右の本数','n'],['divLook','ダイバージェンスで遡る本数','n'],['fresh','山・谷の確定から何本以内有効','n'],['htfMult','上位足一致の倍率','n'],['trendCtx','下落中/上昇中のときだけ判定（1=はい 0=いいえ）','b']];
function openSheet(html){let s=$('rvsheet');if(!s){s=document.createElement('div');s.id='rvsheet';s.className='rvsheet';document.body.appendChild(s)}s.innerHTML=`<div class="rvpanel"><button type="button" class="rvx" data-act="close">閉じる</button>${html}</div>`;s.classList.add('on')}
function settingsHTML(){const C=cfg(),U=ucfg();
  const row=([k,lab,t])=>`<label class="rvf"><span>${lab}</span><input data-k="${k}" data-t="${t}" value="${esc(t==='list'?C[k].join(','):t==='b'?(C[k]?1:0):C[k])}" inputmode="decimal"></label>`;
  const wrow=k=>`<label class="rvf"><span>${RV.LABEL[k]}</span><input data-w="${k}" value="${C.w[k]}" inputmode="decimal"></label>`;
  const M=manual();
  return `<h3>反転アラートの設定</h3>
   <div class="rvg"><label class="rvf"><span>アラートを見る時間足</span><select data-u="alertIv">${U.ivs.map(v=>`<option ${v===U.alertIv?'selected':''}>${v}</option>`).join('')}</select></label>
   <label class="rvf"><span>音</span><select data-u="sound"><option value="1" ${U.sound?'selected':''}>鳴らす</option><option value="0" ${U.sound?'':'selected'}>鳴らさない</option></select></label>
   <label class="rvf"><span>デスクトップ通知（赤）</span><select data-u="notify"><option value="1" ${U.notify?'selected':''}>出す</option><option value="0" ${U.notify?'':'selected'}>出さない</option></select></label>
   <label class="rvf"><span>チャートにピボット</span><select data-u="showPivots"><option value="1" ${U.showPivots?'selected':''}>表示</option><option value="0" ${U.showPivots?'':'selected'}>非表示</option></select></label>
   <label class="rvf"><span>チャートに20MA・50MA</span><select data-u="showMA"><option value="1" ${U.showMA?'selected':''}>表示</option><option value="0" ${U.showMA?'':'selected'}>非表示</option></select></label>
   <label class="rvf"><span>マーカーを出すレベル</span><select data-u="minMark">${[1,2,3].map(v=>`<option value="${v}" ${U.minMark===v?'selected':''}>${LV[v]}以上</option>`).join('')}</select></label>
   <div class="rvrow"><button type="button" class="rvbtn" data-act="perm">通知を許可する</button><button type="button" class="rvbtn" data-act="testsnd">音を試す</button></div></div>
   <h4>判定の条件</h4><div class="rvg">${F.map(row).join('')}</div>
   <h4>配点</h4><div class="rvg">${Object.keys(RV.DEF.w).map(wrow).join('')}</div>
   <div class="rvrow"><button type="button" class="rvbtn pri" data-act="save">保存</button><button type="button" class="rvbtn" data-act="reset">初期値に戻す</button><button type="button" class="rvbtn" data-act="bt">バックテスト</button></div>
   <h4>建玉の手入力</h4><div class="dim">口座のポジションは自動で読む。同じ銘柄・向きを入れると、SLと清算価格だけ上書きする。</div>
   ${M.map((m,k)=>`<div class="rvh">${m.side>0?'ロング':'ショート'} ${esc(m.coin)} 建値${m.entry} 数量${m.size} ${m.lev||''}x 清算${m.liq||'—'} SL${m.sl||'なし'} <button type="button" class="rvbtn sm" data-act="delpos" data-i="${k}">削除</button></div>`).join('')}
   <div class="rvg"><label class="rvf"><span>銘柄</span><input id="mp_coin" value="${esc(S.view||'BTC')}"></label><label class="rvf"><span>向き</span><select id="mp_side"><option value="1">ロング</option><option value="-1">ショート</option></select></label>
   <label class="rvf"><span>建値</span><input id="mp_entry" inputmode="decimal"></label><label class="rvf"><span>数量</span><input id="mp_size" inputmode="decimal"></label>
   <label class="rvf"><span>レバレッジ</span><input id="mp_lev" inputmode="decimal"></label><label class="rvf"><span>清算価格</span><input id="mp_liq" inputmode="decimal"></label><label class="rvf"><span>SL価格</span><input id="mp_sl" inputmode="decimal"></label></div>
   <div class="rvrow"><button type="button" class="rvbtn" data-act="addpos">建玉を登録</button></div>`}
let lastBT=null;
function btHTML(res,prev,meta){const Ns=meta.Ns;const cell=(r)=>r.cnt?`${r.cnt}件<br><b>${Math.round(r.hit/r.cnt*100)}%</b> ${(r.sum/r.cnt*100>=0?'+':'')+(r.sum/r.cnt*100).toFixed(2)}%<br><span class="dim">空振り${Math.round(r.miss/r.cnt*100)}%</span>`:'—';
  const tbl=(R,title)=>`<div class="dim" style="margin-top:10px">${title}</div><div class="rvt" style="grid-template-columns:64px repeat(${Ns.length},1fr)"><span></span>${Ns.map(n=>`<span class="th">${n}本後</span>`).join('')}${[1,2,3].map(l=>`<span class="th" style="color:${LVC[l]}">${LV[l]}</span>${R[l].map(r=>`<span>${cell(r)}</span>`).join('')}`).join('')}</div>`;
  return `<h3>バックテスト</h3><div class="rvg"><label class="rvf"><span>銘柄</span><input id="bt_coin" value="${esc(meta.coin)}"></label><label class="rvf"><span>時間足</span><select id="bt_iv">${['1m','5m','15m','1h'].map(v=>`<option ${v===meta.iv?'selected':''}>${v}</option>`).join('')}</select></label>
   <label class="rvf"><span>N本後（カンマ区切り）</span><input id="bt_ns" value="${Ns.join(',')}"></label><label class="rvf"><span>空振り＝N本以内に何%も動かない</span><input id="bt_mfe" value="${meta.mfe}" inputmode="decimal"></label></div>
   <div class="rvrow"><button type="button" class="rvbtn pri" data-act="runbt">実行</button>${res?'<button type="button" class="rvbtn" data-act="csvbt">結果のアラートをCSVで保存</button>':''}<button type="button" class="rvbtn" data-act="settings">設定を変える</button></div>
   ${res?`<div class="dim">${esc(meta.coin)} ${esc(meta.iv)}・${meta.bars}本（約${meta.days}日）・アラート${res.alerts.length}件。的中＝N本後に反転方向へ動いた割合／平均＝その時の値動き（手数料前）</div>${tbl(res.rows,'今の設定')}`:'<div class="dim">設定を変えて実行すると、前回の結果と並べて比べられる。</div>'}
   ${prev?tbl(prev.rows,'前回（'+esc(prev.label)+'）'):''}`}
async function runBT(){const coin=($('bt_coin').value||'BTC').trim(),iv=$('bt_iv').value,Ns=$('bt_ns').value.split(/[,\s]+/).map(Number).filter(x=>x>0).slice(0,4),mfe=+$('bt_mfe').value||.3;
  openSheet('<h3>バックテスト</h3><div class="dim">5000本を読み込んで計算中…</div>');
  try{const K=await rows(coin,iv,5000),h=HTF[iv];let KH=null;try{KH=await rows(coin,h,5000)}catch(e){}
    const res=RV.backtest(K,cfg(),MS[iv],KH,MS[h],Ns,mfe);const meta={coin,iv,Ns,mfe,bars:K.c.length,days:((K.t[K.c.length-1]-K.t[0])/864e5).toFixed(1)};
    const prev=lastBT;lastBT={rows:res.rows,label:`${coin} ${iv} ${new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}`,res,meta};openSheet(btHTML(res,prev,meta))}
  catch(e){openSheet('<h3>バックテスト</h3><div class="dim">失敗：'+esc(e.message)+'</div>')}}
function download(name,text){const b=new Blob(['﻿'+text],{type:'text/csv'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-act]');if(!b)return;const act=b.dataset.act;
  if(act==='close'){$('rvsheet').classList.remove('on')}
  else if(act==='settings'){openSheet(settingsHTML())}
  else if(act==='save'){const C=cfg(),U=ucfg();document.querySelectorAll('#rvsheet [data-k]').forEach(i=>{const k=i.dataset.k,t=i.dataset.t;if(t==='list'){const a=i.value.split(/[,\s]+/).map(Number).filter(x=>!isNaN(x));if(a.length===3)C[k]=a}else if(t==='b')C[k]=i.value.trim()!=='0';else if(i.value.trim()!==''&&!isNaN(+i.value))C[k]=+i.value});
    document.querySelectorAll('#rvsheet [data-w]').forEach(i=>{if(i.value.trim()!==''&&!isNaN(+i.value))C.w[i.dataset.w]=+i.value});
    document.querySelectorAll('#rvsheet [data-u]').forEach(i=>{const k=i.dataset.u;U[k]=k==='alertIv'?i.value:k==='minMark'?+i.value:i.value==='1'});
    saveCfg(C);saveU(U);for(const k in CH)delete CH[k];b.textContent='保存した';tick();drawChart()}
  else if(act==='reset'){store.set('lq_rv_cfg','{}');openSheet(settingsHTML())}
  else if(act==='perm'){try{const r=await Notification.requestPermission();b.textContent=r==='granted'?'通知OK':'許可されなかった'}catch(err){b.textContent='この端末では使えない'}}
  else if(act==='testsnd'){unlock();beep(3)}
  else if(act==='addpos'){const v=id=>$(id).value.trim(),M=manual();if(!v('mp_coin')||!v('mp_entry'))return;M.push({coin:v('mp_coin').toUpperCase().replace(/^XYZ:/,'xyz:'),side:+v('mp_side'),entry:+v('mp_entry'),size:+v('mp_size')||0,lev:v('mp_lev'),liq:+v('mp_liq')||null,sl:+v('mp_sl')||null});store.set('lq_rv_pos',JSON.stringify(M));openSheet(settingsHTML());tick()}
  else if(act==='delpos'){const M=manual();M.splice(+b.dataset.i,1);store.set('lq_rv_pos',JSON.stringify(M));openSheet(settingsHTML());render()}
  else if(act==='bt'){openSheet(btHTML(null,lastBT,{coin:S.view||'BTC',iv:S.iv in MS?S.iv:'5m',Ns:[5,20,60],mfe:.3}))}
  else if(act==='runbt'){runBT()}
  else if(act==='csvbt'&&lastBT){download(`reversal_${lastBT.meta.coin}_${lastBT.meta.iv}.csv`,RV.csv(lastBT.res.alerts,lastBT.meta.coin,lastBT.meta.iv))}
  else if(act==='csvlog'){const L=logs().slice().reverse(),q=s=>'"'+String(s).replace(/"/g,'""')+'"';download('reversal_alert_log.csv',['時刻(JST),銘柄,足,方向,価格,スコア,上位足一致,レベル,内訳'].concat(L.map(e=>[new Date(e.t+9*36e5).toISOString().slice(0,19).replace('T',' '),e.coin,e.iv,e.dir>0?'上方向反転':'下方向反転',e.px,e.score,e.htf?'あり':'',LV[e.level],q(e.items.join(' / '))].join(','))).join('\n'))}
});
/* ---------- the one engine, fed with 1m / 5m / 15m / 1h closed bars ---------- */
window.ENGNOW={};
const engState=c=>{try{return JSON.parse(store.get('lq_eng_'+c)||'{}')}catch(e){return {}}};
let engBusy=false;
/* prediction markets on Liquid (Hyperliquid HIP-4): the list is refreshed every minute, the price every tick */
let PMM={at:0,list:[]};
function engMode(){return store.get('lq_mode')||'normal'}
function engLab(){try{const c=store.get('lq_lab_coin')||'BTC',Y=JSON.parse(store.get('lq_lab10_'+c)||'null');if(Y&&Y.modes&&Y.modes[engMode()])return Y.modes[engMode()];
  const L=JSON.parse(store.get('lq_lab_'+c)||'null');return L&&L.engModes?L.engModes[engMode()]:null}catch(e){return null}}
window.engMode=engMode;window.engLab=engLab;
/* 10-year research done on Binance official data (research/summary.json, made by GitHub Actions) */
window.RESEARCH=null;fetch('research/summary.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(j=>{window.RESEARCH=j}).catch(()=>{});
function resFor(c){const R=window.RESEARCH;return R&&R.coins?(R.coins[c]||null):null}
function engCustom(c){let own=[];try{const Y=JSON.parse(store.get('lq_lab10_'+(store.get('lq_lab_coin')||'BTC'))||'null');own=Y&&Y.disc&&Y.disc.adopted||[]}catch(e){}
  const R=resFor(c||'BTC')||resFor('BTC');return own.concat(R?R.rules:[])}window.engCustom=engCustom;
function engOpt(){const E=engLab();return Object.assign(ENG.modeOpt(engMode()),E&&E.v===2&&E.pass&&E.opt||{},{custom:engCustom()})}
async function pmFor(c,K1){const now=Date.now();if(now-PMM.at>6e4){try{PMM={at:now,list:ENG.pmParse(await info({type:'outcomeMeta'}))}}catch(e){PMM.at=now}}
  const m=ENG.pmPick(PMM.list,c,now);if(!m)return null;const b=await info({type:'l2Book',coin:m.yes}),L=b&&b.levels;const bid=L&&L[0]&&L[0][0]?+L[0][0].px:null,ask=L&&L[1]&&L[1][0]?+L[1][0].px:null;
  const prob=bid!=null&&ask!=null?(bid+ask)/2:(bid??ask);const px=K1&&K1.c.length?K1.c[K1.c.length-1]:null;return ENG.pmJudge(m,prob,px,K1,now)}
const FC30=window.FC30={};
async function fc30(c,K5small){let F=FC30[c];const now=Date.now();
  if(!F||(!F.busy&&now-F.at>30*6e4)){F=FC30[c]=Object.assign(F||{},{busy:true,at:now});
    (async()=>{try{const K=await rows(c,'5m',5000);if(K.c.length<1200)throw new Error('データ不足');const r=await calc('fcTrain',[c,K,6]);if(r)Object.assign(F,r,{lastT:K.t[K.t.length-1],err:null})}catch(e){F.err=e.message}finally{F.busy=false;F.at=Date.now()}})()}
  if(F&&F.n&&K5small&&F.lastT!==K5small.t[K5small.t.length-1]&&!F.pbusy){F.pbusy=true;try{const K=await rows(c,'5m',1500);const p=await calc('fcPredict',[c,K]);if(p!=null){F.p=p;F.lastT=K.t[K.t.length-1]}}catch(e){}finally{F.pbusy=false}}
  if(!F||F.p==null||!F.n)return {dir:0,F};const dir=F.valid?(F.p>=.55?1:F.p<=.45?-1:0):0;return {dir,F}}
async function engTick(){if(window.SIMPLE_MODE)return;if(engBusy)return;engBusy=true;try{const cs=new Set(allPos().map(p=>p.coin));try{WL().forEach(c=>cs.add(c))}catch(e){}if(S.view)cs.add(S.view);
  await Promise.all([...cs].map(async c=>{try{const [a,b,d]=await Promise.all([rows(c,'1m',300),rows(c,'5m',300),rows(c,'15m',300)]);const T={'1m':a,'5m':b,'15m':d};
    let pm=null;try{pm=await pmFor(c,T['1m'])}catch(e){}let fc={dir:0};try{fc=await fc30(c,T['5m'])}catch(e){}
    const st=engState(c),r=ENG.decide(T,st,Object.assign({},engOpt(),{custom:engCustom(c),pmDir:pm?pm.dir:0,fcDir:fc.dir,fcP:fc.F&&fc.F.p}));store.set('lq_eng_'+c,JSON.stringify(st));ENGNOW[c]={T,d:r,pm,at:Date.now()};try{trackUpdate(c,ENGNOW[c])}catch(e){}}catch(err){}}))}finally{engBusy=false;render()}}
setTimeout(engTick,300);setInterval(engTick,5000);
/* the five techniques: which ones are lit on the last closed 5m bar (in the direction of the big trend) */
/* ---------- 相場の見通し: probabilities from 10 years of real data (research/outlook-<coin>.json), checked on unseen months ---------- */
const OLT={};function olt(c){const k=['BTC','ETH','SOL'].includes(c)?c:'BTC';if(!OLT[k]){OLT[k]={};fetch(`research/outlook-${k}.json`,{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(j=>{if(!j)return;
    let n=0,rv=0,nf=0,rf=0;for(const [key,x] of Object.entries(j.cells)){if(key[0]==='3'){nf+=x.n;rf+=x.rev*x.n}else{n+=x.n;rv+=x.rev*x.n}}j.revDir=rv/n;j.revFlat=rf/nf;OLT[k]=j}).catch(()=>{})}return OLT[k].cells?OLT[k]:null}
function liveK(c,K0){if(!K0||!K0.c.length)return K0;const m=+(S.mids&&S.mids[c]);if(!m)return K0;const K={},n=K0.c.length;for(const k in K0)K[k]=Array.from(K0[k]);
  const ms=3e5,cur=Math.floor(Date.now()/ms)*ms;if(K.t[n-1]<cur){/* a new 5m bar has started but the candles haven't caught up: open it */K.t.push(cur);K.o.push(K.c[n-1]);K.h.push(m);K.l.push(m);K.c.push(m);K.v.push(0)}
  else{K.c[n-1]=m;K.h[n-1]=Math.max(K.h[n-1],m);K.l[n-1]=Math.min(K.l[n-1],m)}return K}
function outlookHTML(c){const T=olt(c),E=window.ENGNOW&&ENGNOW[c],K=liveK(c,E&&E.T&&E.T['5m']);if(!T)return '';
  const box=(inner)=>`<div class="olk" data-c="${esc(c)}">${inner}</div>`;
  if(!K||!window.OUT)return box('<div class="olh">今の相場</div><div class="n">読み込み中…</div>');
  const r=OUT.read(T,K);if(!r||!r.c)return box('<div class="olh">今の相場</div><div class="n">めったにない形なので、はっきりしたことは言えない</div>');
  const s=r.s,x=r.c,ten=v=>Math.round(v*10),pc=v=>Math.round(v*100)+'%',sub=['BTC','ETH','SOL'].includes(c)?'':`（${esc(c)}はBTCのデータで代用）`;
  /* 1) sharp move back */
  const base=s.d?T.revDir:T.revFlat,hi=x.rev>=base+(s.d?.08:.06),lo=s.d&&x.rev<=base-.04,dir=s.d>0?'下':'上';
  const why=[];if(s.rsi>=70)why.push('買われすぎ');if(s.rsi<=30)why.push('売られすぎ');if(Math.abs(s.dist)>=2)why.push('平均線から遠い');if(s.v3>=2)why.push('出来高が急増');if(Math.abs(s.mv)>=4)why.push('1時間で大きく動いた');
  /* 30 minutes later: up or down */
  const u=x.up30,arrow=u>=.5?'up':'dn';
  const big=arrow==='up'?'↑ 上がる':'↓ 下がる';
  const pct=arrow==='dn'?Math.round((1-u)*100):Math.round(u*100);
  const danger=s.d?(hi?`⚠ 途中で急に${dir}がるかも`:''):(hi?'⚠ 途中で急に大きく動くかも':'');
  return box(`<div class="olh">これから30分間<i class="oll">● LIVE ${new Date().toLocaleTimeString('ja-JP')}</i></div>
   <div class="olbig ${arrow}">${big}<small>${pct}%</small></div>
   ${danger?`<div class="oldg">${danger}</div>`:''}${kotsuHTML(c,arrow==='up'?1:-1,arrow==='dn'?1-u:u,+S.mids[c]||K.c[K.c.length-1])}
   <details class="old"><summary>くわしく</summary>
   <div class="n">30分間で上がって終わる確率 ${pc(u)}（BTC・ETH・SOLの10年分で、同じ形のあと実際に上だった割合。表に使ってない月で確かめてずれは1%未満）</div>
   <div class="n">30分間のうちに急に${s.d?dir:'どちらか'}へ跳ねる確率 ${pc(x.rev)}（普段 ${pc(base)}）${why.length?' ・ '+why.join('・'):''}</div>
   <div class="n">上がる・下がるの差は小さい（最大でも10回中5〜6回）。何時間も続くかは当てられない${sub}</div></details>`)}
/* コツコツ計算: what +$10 after fees needs, against what this situation really wins */
function kotsuHTML(c,d,p,price){const N=+(store.get('lq_kotsu_n')||1000),goal=+(store.get('lq_kotsu_g')||10),f=.0021,F=N*f,g=(goal+F)/N,tp=price*(1+d*g),sl=price*(1-d*g),loss=N*g+F,need=loss/(goal+loss),ev=p*goal-(1-p)*loss;
  return `<div class="kts"><div class="ktsh">${d>0?'▶ LONG':'▶ SHORT'}で <input id="ktsg" inputmode="decimal" value="${goal}">ドル取るなら（1回 <input id="ktsn" inputmode="decimal" value="${N}">ドル分）</div>
   <div class="ktsr"><span>利確 <b>${px(tp)}</b></span><span>損切り <b>${px(sl)}</b></span></div>
   <div class="ktsv ${ev>0?'up':'dn'}">勝つ必要がある割合 <b>${Math.round(need*100)}%</b> ／ この形の本当の割合 <b>${Math.round(p*100)}%</b><br>→ 1回あたり平均 <b>${ev>=0?'+':'−'}$${Math.abs(ev).toFixed(2)}</b>（手数料 往復$${F.toFixed(2)}込み）${ev>0?'':'。続けるほど減る'}<br><span class="n">本当の割合＝この形のあと30分間でその向きに動いた割合（10年分）。利確と損切りが同じ幅のときの目安</span></div></div>`}
document.addEventListener('change',e=>{if(e.target.id==='ktsn'||e.target.id==='ktsg'){const v=+e.target.value;if(v>0)store.set(e.target.id==='ktsn'?'lq_kotsu_n':'lq_kotsu_g',String(v))}},true);
function resHTML(c){const R=resFor(c),M=R&&R.modes&&R.modes[engMode()];if(!R)return '';
  return `<div class="rvres"><b>10年の実データ検証（${esc(R.from)}〜${esc(R.to)}・${c}・手数料0.21%込み）</b><br>この「入る/入らない」の判断方法（${ENG.MODES[engMode()].name}モード）：${M.n}回 勝率${Math.round(M.win*100)}% ・ 1回平均 <span class="dn">${(M.avg*100).toFixed(2)}%</span> → <b class="dn">手数料に負けている</b>。予測の当たりはほぼ五分五分で、毎回の手数料0.21%がそのまま負けになる</div>`}
function ownHTML(c){const R=engCustom(c);if(!R.length)return '';const E=window.ENGNOW&&ENGNOW[c];const K=E&&E.T&&E.T['5m'];let f=[];try{f=DISC.live(K,R)}catch(e){}
  return `<div class="rvpm">🧪 10年で実証された30分の合図：${f.length?f.map(x=>`<b class="${x.dir>0?'up':'dn'}">${esc(x.name)}</b>（30分後に${x.dir>0?'上':'下'}だった ${Math.round(x.val.win*100)}%・平均${x.dir>0?'+':'−'}${(Math.abs(x.val.avg)*100).toFixed(2)}%${x.raw?'・手数料前':''}）`).join(' ／ '):'今は点灯なし'}${f.some(x=>x.raw)?'<br><span class="n">→ 逆向きには入らない。値幅が手数料より小さいので、これだけで入っても手数料負け</span>':''}</div>`}
function fcHTML(c){const F=FC30[c];if(!F)return '';if(F.p==null||!F.n)return `<div class="rvpm">⏱ これから30分：${F.err?'予測できない（'+esc(F.err)+'）':'学習中…（1分ほど）'}</div>`;
  const up=F.p>=.5,pc=Math.round((up?F.p:1-F.p)*100);
  return `<div class="rvfc ${F.valid?(up?'up':'dn'):''}"><div class="v">⏱ これから30分：<b>${up?'▲ 上':'▼ 下'} ${pc}%</b>${F.valid?(Math.abs(F.p-.5)>=.05?'（入る判断に使う）':'（自信が弱いので判断には使わない）'):'（参考のみ）'}</div>
   <div class="n">この予測の成績（学習に使ってない直近${F.n}回）：的中${Math.round(F.acc*100)}%・自信があるとき${Math.round(F.accC*100)}%（${F.nC}回）／いつも多い方を言うだけなら${Math.round(F.base*100)}% → ${F.valid?'<b class="up">偶然より上。使える</b>':'<b class="dn">偶然と区別できない。参考まで</b>'} ・ 30分ごとに学び直し</div></div>`}
function pmHTML(c,e){const P=window.ENGNOW&&ENGNOW[c]&&ENGNOW[c].pm;if(!P)return '<div class="n">予測市場：このコインは今やってない（またはまだ読めてない）</div>';
  const agree=e&&e.d&&P.dir?(P.dir===e.d?'<b class="up">判断と同じ向き</b>':'<b class="dn">⚠ 判断と逆向き。入るなら小さめに</b>'):'';
  return `<div class="rvpm">🎯 ${esc(P.text)} ${agree}</div>`}
function callStop(p){const L=TRK().filter(x=>x.coin===p.coin&&x.dir===p.side&&!x.res);const x=L[L.length-1];if(x&&Math.abs(x.entry-p.entry)/p.entry<.01)return x.sl;
  const D=window.ENGNOW&&ENGNOW[p.coin]&&ENGNOW[p.coin].d;return D&&D.call===p.side&&D.sl&&Math.abs(D.entry-p.entry)/p.entry<.01?D.sl:null}
function checkHTML(c){const E=window.ENGNOW&&ENGNOW[c];if(!E||!E.T||!E.d||E.d.call)return '';const X=ENG.checklist(E.T,engOpt());if(!X)return '';const it=([t,ok])=>`<span class="ck ${ok?'on':''}">${ok?'✓':'✗'} ${esc(t)}</span>`;
  return `<details class="ckbox"${store.get('lq_ck_open')==='1'?' open':''}><summary><span class="ckbtn">なぜ今出ないか <b class="ck-on">▲ 隠す</b><b class="ck-off">▼ 理由を見る</b></span></summary><div class="k">流れ</div>${X.base.map(it).join('')}<div class="k">押し目なしで流れに乗る条件（全部✓で${X.dir>0?'LONG':'SHORT'}）</div>${X.ride.map(it).join('')}<div class="k">押し目から入る条件：下の5つの技法で${E.d.need||2}つ以上</div>${E.d.state&&E.d.state.failWhy?`<div class="n">直前に止めた理由：${esc(E.d.state.failWhy)}</div>`:''}</details>`}
function famHTML(c){const E=window.ENGNOW&&ENGNOW[c];if(!E||!E.d||!E.d.bias)return '';const f=E.d.fam||{},b=E.d.bias>0;
  return `<div class="famrow"><span class="k">${b?'買い':'売り'}の技法（5分足・確定足）</span>${ENG.FAMS.map(k=>`<span class="fam ${f[k]?'on':''}" title="${esc((f[k]||[]).join('・'))}">${f[k]?'✓':'·'} ${k}</span>`).join('')}<span class="k">直近3本で ${E.d.nf||0}/5 ・ ${E.d.need||2}つ以上で入る${(E.d.need||2)>2?'（1時間足が逆なので多め）':''}</span></div>`}
/* track record: every call this engine made, and whether stop or target came first */
const TRK=()=>{try{return JSON.parse(store.get('lq_track')||'[]')}catch(e){return []}};
function trackUpdate(c,E){const L=TRK();const d=E.d,st=d&&d.state;let changed=false;
  if(d&&d.call&&st&&st.since&&!L.some(x=>x.coin===c&&x.t===st.since)){L.push({coin:c,dir:d.call,t:st.since,entry:d.entry,sl:d.sl,tp:d.tp,res:null});changed=true}
  const K=E.T&&E.T['5m'];if(K)for(const x of L){if(x.coin!==c||x.res)continue;for(let i=0;i<K.t.length;i++){if(K.t[i]<=x.t)continue;
      if(x.dir>0?K.l[i]<=x.sl:K.h[i]>=x.sl){x.res='loss';x.ret=x.dir*(x.sl-x.entry)/x.entry-.0021;changed=true;break}
      if(x.dir>0?K.h[i]>=x.tp:K.l[i]<=x.tp){x.res='win';x.ret=x.dir*(x.tp-x.entry)/x.entry-.0021;changed=true;break}}}
  if(changed)store.set('lq_track',JSON.stringify(L.slice(-200)))}
function trackHTML(c){const L=TRK().filter(x=>x.coin===c);if(!L.length)return '<div class="n">実績：まだ判断を出していない（出したら当たり外れを自動で記録する）</div>';
  const done=L.filter(x=>x.res),w=done.filter(x=>x.res==='win').length,sum=done.reduce((a,x)=>a+x.ret,0),open=L.length-done.length;
  return `<div class="rvtrack">実績（記録開始から）：${done.length}回 ${w}勝${done.length-w}敗${done.length?` ・ 勝率${Math.round(w/done.length*100)}% ・ 合計${(sum>=0?'+':'')+(sum*100).toFixed(2)}%（手数料込み・1回あたり全額で計算）`:''}${open?` ・ 結果待ち${open}`:''}</div>`}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-mode]');if(!b)return;store.set('lq_mode',b.dataset.mode);
  for(const k of Object.keys(localStorage))if(k.startsWith('lq_eng_'))localStorage.removeItem(k);/* new mode: start the call state fresh */
  try{window.pushResync&&pushResync()}catch(x){}render();engTick()});
/* max leverage per coin (Hyperliquid meta). At max leverage the margin is small, but liquidation is close:
   with isolated margin it comes after roughly half of 1/maxLev against you. If the stop is beyond that, liquidation hits first. */
window.MAXLEV=window.MAXLEV||{};(async()=>{try{const m=await info({type:'meta'});for(const u of m.universe||[])MAXLEV[u.name]=+u.maxLeverage}catch(e){}})();
function maxLevHTML(c,e){const L=MAXLEV[c];if(!L||!e||!e.d||!e.sl||!e.size)return '';const liqD=.5/L,slD=Math.abs(e.entry-e.sl)/e.entry,liq=e.entry*(1-e.d*liqD),margin=e.size.notional/L;
  return `<div class="rvlev">最大${L}倍で入る場合：証拠金 <b>$${margin.toFixed(2)}</b> ・ 清算 約<b>${px(liq)}</b>（${(liqD*100).toFixed(2)}%逆行・分離マージンの目安）<br>${slD<liqD*.8?'<span class="up">✓ 損切りが清算より手前にある</span>':'<span class="dn">✗ 損切りより先に清算される → 数量を減らすかこの判断は見送り</span>'} ・ 数量は上の通り（レバを上げても数量は増やさない）</div>`}
/* the checklist re-renders every 5 s, so remember whether it is open */
document.addEventListener('toggle',e=>{if(e.target.classList&&e.target.classList.contains('ckbox'))store.set('lq_ck_open',e.target.open?'1':'0')},true);
setInterval(()=>{const el=document.querySelector('.olk[data-c]');if(!el||el.offsetParent===null)return;if(el.contains(document.activeElement)&&document.activeElement.tagName==='INPUT')return;try{const open=!!el.querySelector('details[open]');const html=outlookHTML(el.dataset.c);if(html){const t=document.createElement('div');t.innerHTML=html;const n=t.firstElementChild;if(n){if(open){const d=n.querySelector('details');if(d)d.open=true}el.replaceWith(n)}}}catch(e){}},1000);
window.RVUI={draw,render,tick,NOW};
})();
/* ---------- 技法ラボ: compare every technique on real data, adopt the winner (if any), and use it live ---------- */
(function(){
const {S,$,info,store,esc,cname,px}=window.LQ;if(!window.LAB)return;
const MSL={'5m':3e5,'15m':9e5,'1h':36e5};
const key=c=>'lq_lab_'+c,load=c=>{try{return JSON.parse(store.get(key(c))||'null')}catch(e){return null}};
async function hl(coin,iv,n){const ms=MSL[iv],now=Date.now(),r=await info({type:'candleSnapshot',req:{coin,interval:iv,startTime:now-n*ms,endTime:now}});return r.filter(k=>k.t+ms<=now).map(k=>[k.t,+k.o,+k.h,+k.l,+k.c,+k.v])}
async function bin(coin,iv,pages){if(!/^[A-Z0-9]{2,10}$/.test(coin))return null;const ms=MSL[iv],now=Date.now(),B=1000,st0=now-pages*B*ms;let out=[];
  for(let k=0;k<pages;k+=5){const part=await Promise.all([0,1,2,3,4].filter(d=>k+d<pages).map(d=>fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${coin}USDT&interval=${iv}&limit=${B}&startTime=${st0+(k+d)*B*ms}`).then(r=>r.ok?r.json():[]).catch(()=>[])));
    for(const x of part)out=out.concat(x);if(!out.length)return null}
  const seen=new Set();const rows=out.filter(r=>r[0]+ms<=now&&!seen.has(r[0])&&seen.add(r[0])).sort((a,b)=>a[0]-b[0]).map(r=>[r[0],+r[1],+r[2],+r[3],+r[4],+r[5]]);return rows.length>3000?rows:null}
const toK=rows=>{const N=rows.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};rows.forEach((r,i)=>{K.t[i]=r[0];K.o[i]=r[1];K.h[i]=r[2];K.l[i]=r[3];K.c[i]=r[4];K.v[i]=r[5]});return K};
const pct=x=>(x>=0?'+':'')+(x*100).toFixed(1)+'%',day=t=>{const d=new Date(t+9*36e5);return `${d.getUTCFullYear()}/${d.getUTCMonth()+1}/${d.getUTCDate()}`};
let running=false;
async function run(coin){if(running)return;running=true;const st=$('labst');const say=t=>{if(st)st.textContent=t};const fee=+(store.get('lq_lab_fee')||'.0021');
  try{const series={},src={};
    say('5分足を読み込み中…');series['5m']=toK(await hl(coin,'5m',5000));src['5m']='Hyperliquid';
    say('15分足（約200日）を読み込み中…');let r=await bin(coin,'15m',20);if(r){series['15m']=toK(r);src['15m']='Binance'}else{series['15m']=toK(await hl(coin,'15m',5000));src['15m']='Hyperliquid'}
    say('1時間足（約2年）を読み込み中…');r=await bin(coin,'1h',18);if(r){series['1h']=toK(r);src['1h']='Binance'}else{series['1h']=toK(await hl(coin,'1h',5000));src['1h']='Hyperliquid'}
    say('判断エンジンを3つのモード×4設定、5分足（約70日）で試してる…');let engine=null,engModes={};try{let r5=await bin(coin,'5m',20);const K5=r5?toK(r5):series['5m'];
      for(const m of ['safe','normal','active']){const U=await calc('tune',[K5,{fee},m],(k,n)=>say(`判断エンジン：${ENG.MODES[m].name}モードを試してる… ${k}/${n}`));await new Promise(r=>setTimeout(r,0));
        engModes[m]=U.best?Object.assign({},U.best.val,{v:2,mode:m,pass:U.pass,opt:U.best.opt,sel:U.best.sel,all:U.best.all,bars:K5.c.length,days:(K5.t[K5.t.length-1]-K5.t[0])/864e5,cut:U.cut}):{v:2,mode:m,pass:false,n:0,w:0,win:0,sum:0,bars:K5.c.length,days:(K5.t[K5.t.length-1]-K5.t[0])/864e5}}
      engine=engModes[engMode()]}catch(e){}
    say('8技法×4つの逃げ方×3つの時間足を計算中…');await new Promise(r=>setTimeout(r,30));
    const R=await calc('evaluateAll',[series,{fee}]);
    const rows=[];for(const tf in R.res)for(const x of R.res[tf].rows)rows.push({tf,entry:x.entry,exit:x.exit,sel:x.sel,val:x.val,last:x.last,pick:R.best&&R.best.tf===tf&&R.best.row===x});
    const meta={};for(const tf in series){const K=series[tf];meta[tf]={bars:K.c.length,from:K.t[0],to:K.t[K.c.length-1],split:R.res[tf].splitT,src:src[tf]}}
    const out={at:Date.now(),coin,fee,engine,engModes,adopted:R.adopted,best:R.best?{tf:R.best.tf,entry:R.best.row.entry,exit:R.best.row.exit,val:R.best.row.val,sel:R.best.row.sel,last:R.best.row.last}:null,
      rows:rows.sort((a,b)=>b.val.sum-a.val.sum).slice(0,40),meta};
    store.set(key(coin),JSON.stringify(out));say('');render();live(true)}
  catch(e){say('失敗：'+e.message)}finally{running=false}}
/* ---------- 10-year study: one week-ish sample per month from 2017 to now (5m, Binance). Even months = study, odd months = check ---------- */
async function binAt(coin,start,bars){const ms=3e5,out=[];for(let k=0;k<bars;k+=1000){const r=await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${coin}USDT&interval=5m&limit=${Math.min(1000,bars-k)}&startTime=${start+k*ms}`).then(r=>r.ok?r.json():[]).catch(()=>[]);out.push(...r)}
  return out.length>=bars*.9?toK(out.map(r=>[r[0],+r[1],+r[2],+r[3],+r[4],+r[5]])):null}
let running10=false;
async function run10(coin){if(running10)return;running10=true;const say=t=>{const e=$('labst');if(e)e.textContent=t};const fee=+(store.get('lq_lab_fee')||'.0021');
  try{const now=new Date(),jobs=[];for(let y=2017;y<=now.getUTCFullYear();y++)for(let m=0;m<12;m++){const t=Date.UTC(y,m,10);if(t<Date.UTC(2017,8,1)||t>Date.now()-6*864e5)continue;jobs.push({t,study:m%2===0})}
    const S=[],V=[];let done=0;for(let i=0;i<jobs.length;i+=6){await Promise.all(jobs.slice(i,i+6).map(async j=>{const K=await binAt(coin,j.t,1400);if(K)(j.study?S:V).push(K);say(`10年分のデータを集め中… ${++done}/${jobs.length}`)}))}
    if(S.length<10||V.length<10)throw new Error('このコインは過去データが足りない（Binanceで長く取引されてるコインだけ）');
    const disc=await calc('discover',[S,V,fee],t=>say(t));
    const r=await calc('study10',[S,V,fee],t=>say(t));if(!r)throw new Error('この端末では計算できない');
    store.set('lq_lab10_'+coin,JSON.stringify({at:Date.now(),coin,fee,samples:{study:S.length,val:V.length,from:Math.min(...jobs.map(j=>j.t))},modes:r,disc}));say('');render();try{window.pushResync&&pushResync()}catch(e){}}
  catch(e){say('失敗：'+e.message)}finally{running10=false}}
document.addEventListener('click',e=>{if(e.target.id==='lab10'){const c=($('labcoin').value||'BTC').trim().toUpperCase();store.set('lq_lab_coin',c);store.set('lq_lab_fee',$('labfee').value);run10(c)}});
function y10HTML(coin){let Y=null;try{Y=JSON.parse(store.get('lq_lab10_'+coin)||'null')}catch(e){}if(!Y)return '<div class="labhead"><div class="k">10年分で勉強</div><div class="w">まだ。押すと2017年から今まで、毎月の約5日分（5分足）を集めて、半分の月で設定を選び、残り半分の月で答え合わせする。5分ほどかかる。</div></div>';
  const cur=engMode();let h=`<div class="labhead"><div class="k">10年分で勉強した結果（${new Date(Y.samples.from).getUTCFullYear()}年〜・勉強${Y.samples.study}週／答え合わせ${Y.samples.val}週・手数料込み）</div>`;
  for(const m of ['safe','normal','active']){const E=Y.modes[m];if(!E)continue;h+=`<div class="w" style="margin-top:6px">${m===cur?'▶ ':''}<b>${ENG.MODES[m].name}</b>：${E.n}回 ・ 勝率${Math.round((E.win||0)*100)}% ・ 60分後プラス${Math.round((E.p60||0)*100)}% ・ 合計${pct(E.sum||0)} ・ 勝ち越した年 ${E.posYears||0}/${E.nYears||0} ・ <b class="${E.pass?'up':'dn'}">${E.pass?'合格（この設定を使う）':'不合格'}</b></div>`}
  const E=Y.modes[cur];if(E&&E.years)h+=`<div class="w" style="margin-top:6px">${ENG.MODES[cur].name}モードの年ごと：${Object.entries(E.years).map(([y,x])=>`${y}年 <span class="${x.sum>=0?'up':'dn'}">${pct(x.sum)}</span>（${x.n}回）`).join(' ・ ')}</div>`;
  if(Y.disc){const D=Y.disc;h+=`<div class="w" style="margin-top:10px"><b>独自技法の発見</b>：${D.tested}通りの組み合わせを試して、勉強用の月で有望だったのが${D.studyPassed}通り。上位${D.checked.length}通りを勉強に使ってない月で確認 → <b class="${D.adopted.length?'up':'dn'}">合格${D.adopted.length}個</b>（30分で手仕舞い・手数料込み）</div>`;
    for(const r of D.checked.slice(0,8))h+=`<div class="w" style="font-size:12px">${r.pass?'✅':'✖'} ${esc(r.name)} ・ 答え合わせ ${r.val.n}回 勝率${Math.round(r.val.win*100)}% 1回平均${pct(r.val.avg)} ・ 勝ち越し年 ${r.posYears}/${r.nYears}</div>`;
    if(!D.adopted.length)h+='<div class="w" style="font-size:12px">合格なし＝10年分で見ると、どの組み合わせも偶然と区別できる勝ち方をしていない。無理に使わない。</div>'}
  return h+'</div>'}
function render(){const el=$('labb');if(!el)return;const coin=store.get('lq_lab_coin')||'BTC',L=load(coin),fee=store.get('lq_lab_fee')||'.0021';let h='';
  h+=`<div class="labctl"><input id="labcoin" value="${esc(coin)}" aria-label="銘柄"><select id="labfee" aria-label="手数料"><option value=".0021" ${fee==='.0021'?'selected':''}>成行（往復0.21%）</option><option value=".0015" ${fee==='.0015'?'selected':''}>指値（往復0.15%）</option></select><button type="button" class="rvbtn pri" id="labrun">学習して比べる</button><button type="button" class="rvbtn" id="lab10">10年分で勉強</button></div><div class="dim" id="labst"></div>`;h+=y10HTML(coin);
  if(!L){h+='<div class="dim">まだ実行してない。押すと本物のデータ（5分足17日・15分足約200日・1時間足約2年）で、全部の組み合わせを比べるよ。</div>';el.innerHTML=h;return}
  const A=L.adopted,B=L.best,nm=r=>`${LAB.ENTRIES[r.entry]}＋${LAB.EXITS[r.exit]}（${r.tf}足）`;
  if(L.engModes){const cur=engMode();h+=`<div class="labhead"><div class="k">判断エンジン（ロウソク足・グランビル・ピボット・MACD・RSI）・モード別の本当の成績</div><div class="w">設定を選ぶのに使ってない後ろ4割の期間・手数料込み</div>`;
    for(const m of ['safe','normal','active']){const E=L.engModes[m];if(!E)continue;const per=E.days?E.n/(E.days*.4):0;
      h+=`<div class="w" style="margin-top:6px">${m===cur?'▶ ':''}<b>${ENG.MODES[m].name}</b>：1日 約${per.toFixed(1)}回 ・ 勝率${Math.round((E.win||0)*100)}% ・ <b>60分後プラス${Math.round((E.p60||0)*100)}%</b> ・ 合計${pct(E.sum||0)}${E.opt?` ・ ${E.opt.ride?'上昇・下降に乗る':'押し目だけ'}・利確${E.opt.rr}倍`:''} ・ <b class="${E.pass?'up':'dn'}">${E.pass?'合格':'不合格'}</b></div>`}
    h+='</div>'}
  if(A)h+=`<div class="labhead ok"><div class="k">採用中のルール</div><div class="v">${esc(nm(A))}</div><div class="w">見てない期間：${A.val.n}回・勝率${Math.round(A.val.win*100)}%・合計${pct(A.val.sum)}・PF${A.val.pf.toFixed(2)} ／ 直近24時間：${A.last.n}回 ${pct(A.last.sum)}</div><div class="n">「今入るなら」と「逃げるライン」はこのルールで出してる（${esc(L.coin)}）</div></div>`;
  else h+=`<div class="labhead ng"><div class="k">採用なし</div><div class="v">${B&&B.val.sum>0?'プラスはあったけど、偶然と区別できなかった':'手数料込みで勝てる技法がなかった'}</div><div class="w">${B?`一番よかった「${esc(nm(B))}」は、選ぶ時に見てない期間で ${pct(B.val.sum)}（${B.val.n}回・勝率${Math.round(B.val.win*100)}%）。${B.val.sum>0?'でも回数・安定性が合格ラインに届かない。':''}`:''}</div><div class="n">だから今は「入らない」が一番。${esc(L.coin)}の「今入るなら」は見送りになる。</div></div>`;
  h+=`<div class="dim" style="margin-top:8px">${day(L.at)} ${new Date(L.at).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})} に実行 ・ 手数料 往復${(L.fee*100).toFixed(2)}%込み ・ 前半で選んで後半（見てない期間）で確認</div>
   <div class="labt"><span class="th">技法＋逃げ方</span><span class="th">足</span><span class="th">選んだ期間</span><span class="th">見てない期間</span><span class="th">直近24h</span>
   ${L.rows.slice(0,12).map(r=>`<span class="${r.pick?'pk':''}">${r.pick?'★ ':''}${esc(LAB.ENTRIES[r.entry])}<small>${esc(LAB.EXITS[r.exit])}</small></span><span>${r.tf}</span><span class="${r.sel.sum>=0?'up':'dn'}">${pct(r.sel.sum)}<small>${r.sel.n}回</small></span><span class="${r.val.sum>=0?'up':'dn'}">${pct(r.val.sum)}<small>${r.val.n}回 勝率${Math.round(r.val.win*100)}%</small></span><span class="${r.last.sum>=0?'up':'dn'}">${r.last.n?pct(r.last.sum):'—'}</span>`).join('')}</div>
   <div class="dim" style="margin-top:6px">★＝選んだ期間で一番だった組み合わせ。表は見てない期間の成績順（上位12）。データ：${Object.entries(L.meta).map(([tf,m])=>`${tf} ${m.src} ${day(m.from)}〜`).join(' / ')}</div>`;
  el.innerHTML=h}
document.addEventListener('click',e=>{if(e.target.id==='labrun'){const c=($('labcoin').value||'BTC').trim().toUpperCase();store.set('lq_lab_coin',c);store.set('lq_lab_fee',$('labfee').value);run(c)}});
/* live: the adopted rule's signal and exit line, refreshed every minute */
window.LABLIVE={};
async function live(force){for(const c of new Set([store.get('lq_lab_coin')||'BTC'])){const L=load(c);if(!L){delete LABLIVE[c];continue}
  if(!L.adopted){LABLIVE[c]={none:true,best:L.best};continue}
  const A=L.adopted,X=LABLIVE[c];if(!force&&X&&X.at&&Date.now()-X.at<6e4)continue;
  try{const K=toK(await hl(c,A.tf,600)),s=LAB.liveSignal(K,A.entry);LABLIVE[c]={at:Date.now(),A,sig:s.dir,K,
    name:`${LAB.ENTRIES[A.entry]}（${A.tf}足）`,exitName:LAB.EXITS[A.exit]}}catch(e){}}}
setTimeout(()=>{render();live(true)},3000);setInterval(()=>{live(false)},6e4);
/* run automatically once a day */
setTimeout(()=>{const c=store.get('lq_lab_coin')||'BTC',L=load(c);if(!window.SIMPLE_MODE&&(!L||Date.now()-L.at>864e5||!L.engModes))run(c)},25000);
window.LABUI={run,render,live};
})();
