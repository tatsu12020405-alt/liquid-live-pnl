/* スマホを閉じても通知: register the service worker, subscribe to Web Push, and send the settings to the alert worker */
(function(){
const L=window.LQ;if(!L)return;const {S,$,store,esc}=L;
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent);
let URLW=null,reg=null;
const b64=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),o=new Uint8Array(b.length);for(let i=0;i<b.length;i++)o[i]=b.charCodeAt(i);return o};
async function workerURL(){if(URLW)return URLW;try{const j=await fetch('push.json?'+Date.now()).then(r=>r.json());URLW=(j.url||'').replace(/\/$/,'')}catch(e){}return URLW}
async function swReg(){if(!('serviceWorker' in navigator))return null;try{reg=await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready}catch(e){reg=null}return reg}
function settings(){let lab=null;try{const c=store.get('lq_lab_coin')||'BTC',l=JSON.parse(store.get('lq_lab_'+c)||'null');if(l)lab=l.adopted?{coin:c,tf:l.adopted.tf,entry:l.adopted.entry,exit:l.adopted.exit}:{coin:c,none:true}}catch(e){}
  let cfg={},ui={};try{cfg=JSON.parse(store.get('lq_rv_cfg')||'{}');ui=JSON.parse(store.get('lq_rv_ui')||'{}')}catch(e){}
  let engPass=null,engOpt=null;const mode=store.get('lq_mode')||'normal';try{const E=window.engLab&&engLab();if(E&&E.v===2&&E.n>=8){engPass=!!E.pass;if(E.pass&&E.opt)engOpt=E.opt}}catch(e){}
  let recNeg=[];try{const R=JSON.parse(store.get('lq_simple_rec')||'{}');recNeg=Object.keys(R).filter(k=>R[k].n>=10&&R[k].sum<0)}catch(e){}
  return {simpleMode:store.get('lq_simple_mode')==='normal'?'normal':'more',recNeg,custom:(window.engCustom&&engCustom())||[],mode,engPass,engOpt,addr:S.addr||'',coins:(L.WL?L.WL():['BTC']),iv:ui.alertIv||'5m',cfg,lab,minLevel:+(store.get('lq_push_min')||'2'),wantEntry:store.get('lq_push_entry')!=='0'}}
async function send(sub){const u=await workerURL();if(!u)throw new Error('通知サーバーがまだ準備できていない');
  const r=await fetch(u+'/subscribe',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.assign({sub:sub.toJSON()},settings()))});const j=await r.json();if(!j.ok)throw new Error(j.error||'登録できなかった');return j}
async function enable(){const st=$('pushst');const say=(t,c)=>{st.textContent=t;st.className='st '+(c||'')};
  try{say('準備中…');const u=await workerURL();if(!u)return say('通知サーバーがまだ設置されていない（下の「最初だけの準備」を見てね）','ng');
    const r=await swReg();if(!r)return say('この画面では通知が使えない','ng');
    const perm=await Notification.requestPermission();if(perm!=='granted')return say('通知が許可されなかった。設定アプリ→通知から許可してね','ng');
    const {publicKey}=await fetch(u+'/vapid').then(x=>x.json());
    let sub=await r.pushManager.getSubscription();if(!sub)sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(publicKey)});
    await send(sub);store.set('lq_push_on','1');say('オンになった。スマホを閉じても届くよ','ok');render()}
  catch(e){say('失敗：'+e.message,'ng')}}
async function disable(){try{const r=await swReg(),sub=r&&await r.pushManager.getSubscription(),u=await workerURL();if(sub){if(u)await fetch(u+'/unsubscribe',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})});await sub.unsubscribe()}}catch(e){}
  store.set('lq_push_on','0');render()}
async function test(){const st=$('pushst');try{const r=await swReg(),sub=r&&await r.pushManager.getSubscription(),u=await workerURL();if(!sub||!u)throw new Error('まだオンになってない');
  const j=await fetch(u+'/test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})}).then(x=>x.json());st.textContent=j.ok?'テスト通知を送った。数秒で届くはず':'送れなかった（'+(j.code||j.error)+'）'}catch(e){st.textContent='失敗：'+e.message}}
async function render(){const el=$('pushb');if(!el)return;const u=await workerURL(),on=store.get('lq_push_on')==='1',min=store.get('lq_push_min')||'2',ent=store.get('lq_push_entry')!=='0';let h='';
  if(ios&&!standalone())h+=`<div class="dim">iPhoneでは、ホーム画面に追加したアプリからだけ通知が使えるよ。</div><ol><li>Safariでこのページを開く</li><li>下の共有ボタン（□↑）→「ホーム画面に追加」</li><li>ホーム画面の「Liquid Bot」アイコンから開く</li><li>この「分析」ページで「通知をオンにする」を押す</li></ol>`;
  else h+=`<div class="dim">反転アラート（オレンジ以上・持ってるポジションと逆向きは黄色から）、今入るなら LONG/SHORT、成行で逃げる・利確の合図を、アプリを閉じてても通知するよ。見張りは1分おき。</div>
    <label><input type="checkbox" id="pentry" ${ent?'checked':''}> 「今入るなら LONG/SHORT」も通知する</label>
    <label>反転アラートは <select id="pmin"><option value="1" ${min==='1'?'selected':''}>黄色から</option><option value="2" ${min==='2'?'selected':''}>オレンジから</option><option value="3" ${min==='3'?'selected':''}>赤だけ</option></select> 通知</label>
    <div class="row"><button type="button" class="rvbtn pri" id="pon">${on?'設定を送り直す':'通知をオンにする'}</button>${on?'<button type="button" class="rvbtn" id="ptest">テスト通知</button><button type="button" class="rvbtn" id="poff">オフにする</button>':''}</div>`;
  h+=`<div class="st ${on?'ok':''}" id="pushst">${on?'オン：スマホを閉じても届く':''}</div>`;
  if(!u)h+=`<details style="margin-top:8px"><summary class="dim">最初だけの準備（通知サーバーの設置）</summary><div class="dim" style="margin-top:6px">Claudeとのチャットで案内している手順で、Cloudflareの鍵をGitHubに登録すると、自動で設置されてここが使えるようになる。</div></details>`;
  el.innerHTML=h}
document.addEventListener('click',e=>{if(e.target.id==='pon')enable();else if(e.target.id==='poff')disable();else if(e.target.id==='ptest')test()});
document.addEventListener('change',e=>{if(e.target.id==='pmin')store.set('lq_push_min',e.target.value);if(e.target.id==='pentry')store.set('lq_push_entry',e.target.checked?'1':'0')});
/* keep the server's copy of the settings (watch list, lab rule, thresholds) fresh */
async function resync(){if(store.get('lq_push_on')!=='1')return;try{const r=await swReg(),sub=r&&await r.pushManager.getSubscription();if(sub)await send(sub)}catch(e){}}
window.pushResync=resync;setTimeout(()=>{swReg();render();resync()},2500);setInterval(resync,10*6e4);
})();
