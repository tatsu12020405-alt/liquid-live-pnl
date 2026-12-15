/* RVUI — 急反転の危険アラート（画面・音・通知だけ。発注はしない）
   Uses the page's globals: S, $, info, store, positions, livePnl, px, esc, cname, IV, drawChart, dirty. Logic lives in rv/reversal.js. */
(function(){
'use strict';
const {S,$,info,store,positions,livePnl,px,esc,cname,drawChart,dirty}=window.LQ;
const HTF={'1m':'5m','5m':'15m','15m':'1h','1h':'4h','4h':'1d'};const MS={'1m':6e4,'5m':3e5,'15m':9e5,'1h':36e5,'4h':144e5,'1d':864e5};
const EASY={pivNear:'節目の値段のすぐ近く',pivReclaim:'一度割れた節目を取り戻した',candle:'流れが変わりやすいロウソクの形',candleVol:'取引量が急に増えた',devBounce:'平均から離れすぎて戻り始めた',
  maCross:'平均線（20本）を超えた',histShrink:'今の流れの勢いが弱まってきた',macdCross:'勢いの線が交差した',macdDiv:'値段と勢いがずれている',rsiCross:'行きすぎから戻り始めた',
  rsiDiv:'値段と強さがずれている',climax:'大量の投げのあと止まった',higherLow:'二番底・二番天井ができた',structBreak:'直前の山・谷を抜けた'};
const easy=it=>(EASY[it.k]||it.label)+(it.label.includes('（')?it.label.slice(it.label.indexOf('（')):'');
const LVW=['合図なし','弱い合図','強い合図','とても強い合図'],DIRW=d=>d>0?'上がりそう':'下がりそう',SIDEW=s=>s>0?'ロング（買い）':'ショート（売り）';
const LV=['','黄','オレンジ','赤'],LVC=['#8e939b','#e8c65a','#f0964a','#ef5a6f'],LVT=['','反転の兆し','反転の可能性が高い','反転の危険'];
/* ---------- settings ---------- */
const U_DEF={alertIv:'5m',ivs:['1m','5m','15m','1h'],sound:true,notify:true,showPivots:true,showMA:true,showMarks:true,minMark:1};
function cfg(){let c={};try{c=JSON.parse(store.get('lq_rv_cfg')||'{}')}catch(e){}return RV.cfgOf(c)}
function ucfg(){let c={};try{c=JSON.parse(store.get('lq_rv_ui')||'{}')}catch(e){}return Object.assign({},U_DEF,c)}
const saveCfg=c=>store.set('lq_rv_cfg',JSON.stringify(c)),saveU=c=>store.set('lq_rv_ui',JSON.stringify(c));
/* ---------- data: closed bars only ---------- */
const DC={};
async function rows(coin,iv,n){const key=coin+'|'+iv,ms=MS[iv],now=Date.now(),X=DC[key];
  if(X&&now-X.at<Math.min(ms/2,2e4))return X.K;
  const r=await info({type:'candleSnapshot',req:{coin,interval:iv,startTime:now-n*ms,endTime:now}});
  const cl=r.filter(k=>k.t+ms<=now),N=cl.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  cl.forEach((k,i)=>{K.t[i]=k.t;K.o[i]=+k.o;K.h[i]=+k.h;K.l[i]=+k.l;K.c[i]=+k.c;K.v[i]=+k.v});DC[key]={at:now,K};return K}
/* ---------- positions: from the account, plus manual ones ---------- */
function manual(){try{return JSON.parse(store.get('lq_rv_pos')||'[]')}catch(e){return []}}
function allPos(){const out=[];
  for(const p of positions()){const side=+p.szi>0?1:-1;const sl=(S.rvOrders||[]).find(o=>o.coin===p.coin&&o.reduceOnly&&/stop/i.test(o.orderType||'')&&(side>0?o.side==='A':o.side==='B'));
    out.push({coin:p.coin,side,entry:+p.entryPx,size:Math.abs(+p.szi),lev:p.leverage&&p.leverage.value,liq:+p.liquidationPx||null,sl:sl?+sl.triggerPx:null,upnl:livePnl(p),src:'口座'})}
  for(const m of manual()){const ex=out.find(q=>q.coin===m.coin&&q.side===m.side);
    if(ex){if(m.sl)ex.sl=+m.sl;if(m.liq)ex.liq=+m.liq;ex.src='口座+手入力'}
    else{const mid=+S.mids[m.coin],upnl=mid?(mid-m.entry)*m.side*m.size:0;out.push({coin:m.coin,side:m.side,entry:+m.entry,size:+m.size,lev:m.lev,liq:+m.liq||null,sl:+m.sl||null,upnl,src:'手入力'})}}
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
    const coins=new Set(allPos().map(p=>p.coin));if(S.view)coins.add(S.view);
    for(const coin of coins){const K=await rows(coin,iv,400);if(K.c.length<80)continue;let KH=null;try{KH=await rows(coin,h,400)}catch(e){}
      const N=K.c.length,res=RV.scan(K,C,ms,KH,MS[h],N-1).list.filter(x=>x.i===N-1);const pick=d=>res.find(x=>x.dir===d)||{score:0,level:0,items:[],t:K.t[N-1]};
      NOW[coin]={up:pick(1),dn:pick(-1),iv,t:K.t[N-1]};
      for(const a of res){if(!a.level)continue;const e={k:coin+'|'+iv+'|'+a.t+'|'+a.dir,t:a.t,coin,iv,dir:a.dir,px:a.px,score:+a.score.toFixed(2),level:a.level,htf:a.htf,items:a.items.map(x=>easy(x))};
        if(pushLog(e)&&Date.now()-(a.t+ms)<3*ms){const pos=allPos().find(p=>p.coin===coin),against=pos&&pos.side===-a.dir;
          const msg=`${cname(coin)}（${iv}足）が${DIRW(a.dir)}：${LVW[a.level]}`+(against?` ・あなたの${SIDEW(pos.side)}に注意`:'');
          if(a.level>=2||against)beep(Math.max(a.level,against?3:0));if(a.level>=3||(against&&a.level>=2))notifyOS('反転アラート',msg);S.rvFlash={msg,lv:against?3:a.level,at:Date.now()}}}}
  }catch(e){S.rvErr=e.message}finally{busy=false;render()}}
setTimeout(tick,4000);setInterval(tick,15000);
/* ---------- side card: positions, meters, history ---------- */
const DMAX=10;
function bar(sc,lab){const v=Math.min(DMAX,sc.score||0),lv=sc.level||0;return `<div class="rvm"><span>${lab}</span><i><b style="width:${v/DMAX*100}%;background:${LVC[lv]}"></b></i><em style="color:${LVC[lv]}">${LVW[lv]}</em></div>`}
function render(){const el=$('rvc');if(!el)return;const P=allPos();let h='';
  const fl=S.rvFlash&&Date.now()-S.rvFlash.at<5*6e4?S.rvFlash:null;
  if(fl)h+=`<div class="rvflash l${fl.lv}">🔔 ${esc(fl.msg)}</div>`;
  for(const p of P){const n=NOW[p.coin],opp=n?(p.side>0?n.dn:n.up):{score:0,level:0,items:[]},mid=+S.mids[p.coin]||p.entry;
    const liqD=p.liq?Math.abs(mid-p.liq)/mid*100:null,liqMove=p.liq?Math.abs(mid-p.liq):null,slD=p.sl?Math.abs(mid-p.sl)/mid*100:null;
    let lv=opp.level;if(liqD!=null&&liqD<1)lv=3;
    const head=[['🟢','今は大丈夫','逆向きに動く合図は出ていません。'],['🟡','気をつけて',`少しだけ「${DIRW(-p.side)}」合図が出ています。`],['🟠','要注意',`「${DIRW(-p.side)}」合図が強めに出ています。損切りの位置を確認して。`],['🔴','危険',`「${DIRW(-p.side)}」合図がとても強いです。損切り・決済を考えて。`]][lv];
    const why=opp.items&&opp.items.length?`<div class="rvwhy">理由：${opp.items.map(x=>esc(easy(x))).join('・')}</div>`:'';
    const liqTxt=liqD==null?'—':`あと ${liqD.toFixed(2)}%（${px(liqMove)} ${p.side>0?'下がったら':'上がったら'}）`;
    h+=`<div class="rvp l${lv}"><div class="rvhd"><span class="rvico">${head[0]}</span><div><div class="rvtt">${head[1]}</div><div class="rvsub">${esc(cname(p.coin))}の${SIDEW(p.side)} ・ ${head[2]}</div></div></div>${liqD!=null&&liqD<1?'<div class="rvbig l3">⚠ 強制決済（清算）がすぐ近くです</div>':''}
      <div class="rvkv"><span>損切り（SL）</span><b class="${p.sl?'':'rvnosl'}">${p.sl?`${px(p.sl)}（今から${slD.toFixed(2)}%）`:'置いていない ⚠ 置くのがおすすめ'}</b></div>
      <div class="rvkv"><span>強制決済まで</span><b class="${liqD!=null&&liqD<1?'rvliq':''}">${liqTxt}</b></div>
      <div class="rvkv"><span>今の損益</span><b class="${p.upnl>=0?'up':'dn'}">${p.upnl>=0?'+':'-'}$${Math.abs(p.upnl).toFixed(2)}</b></div>
      ${opp.level>=1&&p.upnl>0?'<div class="rvprot">💡 いま利益が出ています。逆の合図が出ているので、利益を確定するか考えてみて。</div>':''}${why}</div>`}
  if(!P.length)h+='<div class="rvp l0"><div class="rvhd"><span class="rvico">⚪</span><div><div class="rvtt">ポジションなし</div><div class="rvsub">持つと、ここに「危ないかどうか」が出ます。</div></div></div></div>';
  const v=S.view&&NOW[S.view];if(v)h+=`<div class="rvms"><div class="rvsec">${esc(cname(S.view))}（${esc(v.iv)}足）の今の合図</div>${bar(v.up,'⬆ 上がりそう')}${bar(v.dn,'⬇ 下がりそう')}</div>`;
  const L=logs().slice(0,8);h+=`<details class="rvhist"><summary>これまでの合図（${logs().length}件）</summary>${L.map(e=>`<div class="rvh"><b style="color:${LVC[e.level]}">${e.dir>0?'⬆':'⬇'} ${DIRW(e.dir)}・${LVW[e.level]}</b><div>${jst(e.t)} ${esc(cname(e.coin))} ${e.iv}足 ${px(e.px)}</div><div class="dim">${esc(e.items.join('・'))}</div></div>`).join('')||'<div class="dim">まだなし</div>'}
    <button type="button" class="rvbtn" data-act="csvlog">CSVで保存</button></details>
    <div class="rvhelp">見方：🟢大丈夫 → 🟡気をつけて → 🟠要注意 → 🔴危険。合図は「流れが逆に変わるかも」というお知らせで、必ず当たるわけではありません。</div>`;
  if(S.rvErr)h+=`<div class="dim">取得エラー：${esc(S.rvErr)}</div>`;
  const body=$('rvb');if(body.innerHTML!==h)body.innerHTML=h;
  el.classList.toggle('alarm',P.some(p=>{const n=NOW[p.coin],o=n&&(p.side>0?n.dn:n.up);return o&&o.level>=2}))}
const jst=t=>{const d=new Date(t+9*36e5);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`};
setInterval(render,2000);
/* ---------- chart overlay: pivots, 20/50MA, markers, meter, tap for details ---------- */
const CH={};let geo=null;
function chartScan(){const key=S.view+'|'+S.iv,ms=MS[S.iv];if(!ms)return null;const X=CH[key]||(CH[key]={});
  if(!X.busy&&(!X.at||Date.now()-X.at>Math.min(ms,6e4))){X.busy=true;(async()=>{try{const K=await rows(S.view,S.iv,3000);let KH=null;const h=HTF[S.iv];try{KH=await rows(S.view,h,1500)}catch(e){}
      X.res=RV.scan(K,cfg(),ms,KH,MS[h]);X.K=K;X.at=Date.now()}catch(e){X.at=Date.now()}finally{X.busy=false;if(S.view+'|'+S.iv===key)drawChart()}})()}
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
  [[1,'⬆上がりそう'],[-1,'⬇下がりそう']].forEach(([d,lab],k)=>{const s=cur(d),yy=58+k*16;g.fillStyle='rgba(10,11,14,.7)';g.fillRect(8,yy-10,128,14);g.fillStyle='#b9bdc4';g.font='700 9.5px Inter';g.fillText(lab,12,yy);
    g.fillStyle='rgba(255,255,255,.12)';g.fillRect(58,yy-7,50,7);g.fillStyle=LVC[s.level];g.fillRect(58,yy-7,Math.min(50,s.score/10*50),7);g.fillStyle=LVC[s.level]||'#b9bdc4';g.fillText(['なし','弱','強','特強'][s.level],112,yy)});
  /* tooltip for a tapped marker */
  if(S.rvTip&&Date.now()-S.rvTip.at<8000){const m=marks.find(q=>q.a.t===S.rvTip.t&&q.a.dir===S.rvTip.dir);if(m){const a=m.a,lines=[`${a.dir>0?'⬆':'⬇'} ${DIRW(a.dir)}：${LVW[a.level]}${a.htf?'（大きい足も同じ向き）':''}`,...a.items.map(x=>'・'+easy(x))];
    g.font='600 11px Inter';const w=Math.max(...lines.map(s=>g.measureText(s).width))+16,hh=lines.length*15+8;let bx=Math.min(o.W-o.R-w-4,Math.max(4,m.x-w/2)),by=a.dir>0?m.y+12:m.y-12-hh;by=Math.max(4,Math.min(PH-hh,by));
    g.fillStyle='rgba(18,19,23,.95)';g.strokeStyle=LVC[a.level];g.fillRect(bx,by,w,hh);g.strokeRect(bx,by,w,hh);lines.forEach((s,k)=>{g.fillStyle=k?'#d7d9de':LVC[a.level];g.fillText(s,bx+8,by+16+k*15)})}}
  geo={marks}}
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
window.RVUI={draw,render,tick,NOW};
})();
