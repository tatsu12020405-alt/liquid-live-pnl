/* Liquid alert worker — runs on Cloudflare every minute and sends phone notifications (Web Push).
   Built by concatenating rv/reversal.js + rv/lab.js + this file (see .github/workflows/worker.yml).
   Display/notify only: it never places orders. */
const HL='https://api.hyperliquid.xyz/info';
const MS={'1m':6e4,'5m':3e5,'15m':9e5,'30m':18e5,'1h':36e5,'4h':144e5};const HTF={'1m':'5m','5m':'15m','15m':'1h','1h':'4h'};
const LVW=['','反転の兆し','反転の可能性が高い','反転の危険'];
const SITE='https://tatsu12020405-alt.github.io';
const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'content-type'};
const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{...CORS,'content-type':'application/json'}});

/* ---------- base64url / bytes ---------- */
const enc=s=>new TextEncoder().encode(s);
const b64u=b=>{let s='';const a=new Uint8Array(b);for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const ub64u=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),o=new Uint8Array(b.length);for(let i=0;i<b.length;i++)o[i]=b.charCodeAt(i);return o};
const cat=(...a)=>{const n=a.reduce((s,x)=>s+x.length,0),o=new Uint8Array(n);let k=0;for(const x of a){o.set(x,k);k+=x.length}return o};

/* ---------- VAPID keys (made once, kept in KV; the private key never leaves Cloudflare) ---------- */
async function vapid(env){let v=await env.KV.get('vapid','json');if(v)return v;
  const kp=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  v={pub:b64u(await crypto.subtle.exportKey('raw',kp.publicKey)),priv:await crypto.subtle.exportKey('jwk',kp.privateKey)};await env.KV.put('vapid',JSON.stringify(v));return v}
async function vapidHeader(v,endpoint){const aud=new URL(endpoint).origin,h=b64u(enc(JSON.stringify({typ:'JWT',alg:'ES256'}))),c=b64u(enc(JSON.stringify({aud,exp:Math.floor(Date.now()/1e3)+12*3600,sub:SITE})));
  const key=await crypto.subtle.importKey('jwk',v.priv,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc(h+'.'+c));return `vapid t=${h}.${c}.${b64u(sig)}, k=${v.pub}`}

/* ---------- RFC 8291 payload encryption (aes128gcm) ---------- */
async function hkdf(salt,ikm,info,len){const k=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,len*8))}
async function encryptPayload(sub,text,_salt,_asKeys){const ua=ub64u(sub.keys.p256dh),auth=ub64u(sub.keys.auth);
  const as=_asKeys||await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const asPub=new Uint8Array(await crypto.subtle.exportKey('raw',as.publicKey));
  const uaKey=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const secret=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:uaKey},as.privateKey,256));
  const ikm=await hkdf(auth,secret,cat(enc('WebPush: info\0'),ua,asPub),32);
  const salt=_salt||crypto.getRandomValues(new Uint8Array(16));
  const cek=await hkdf(salt,ikm,enc('Content-Encoding: aes128gcm\0'),16),nonce=await hkdf(salt,ikm,enc('Content-Encoding: nonce\0'),12);
  const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,cat(enc(text),new Uint8Array([2]))));
  return cat(salt,new Uint8Array([0,0,16,0]),new Uint8Array([asPub.length]),asPub,ct)}
async function push(env,sub,msg){const v=await vapid(env),body=await encryptPayload(sub,JSON.stringify(msg));
  const r=await fetch(sub.endpoint,{method:'POST',headers:{Authorization:await vapidHeader(v,sub.endpoint),TTL:'900',Urgency:'high','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',Topic:(msg.tag||'liquid').replace(/[^A-Za-z0-9_-]/g,'').slice(0,32)||'liquid'},body});
  return r.status}

/* ---------- market data (closed bars only) ---------- */
const info=b=>fetch(HL,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
async function bars(coin,iv,n){const ms=MS[iv],now=Date.now(),r=await info({type:'candleSnapshot',req:{coin,interval:iv,startTime:now-n*ms,endTime:now}});
  const cl=(r||[]).filter(k=>k.t+ms<=now),N=cl.length,K={t:new Float64Array(N),o:new Float64Array(N),h:new Float64Array(N),l:new Float64Array(N),c:new Float64Array(N),v:new Float64Array(N)};
  cl.forEach((k,i)=>{K.t[i]=k.t;K.o[i]=+k.o;K.h[i]=+k.h;K.l[i]=+k.l;K.c[i]=+k.c;K.v[i]=+k.v});return K}
function macdState(K){const N=K.c.length;if(N<40)return 0;const e=(a,n)=>{const k=2/(n+1);let v=a[0];const o=[];for(let i=0;i<a.length;i++){v=i?a[i]*k+v*(1-k):a[i];o.push(v)}return o};
  const f=e(K.c,12),s=e(K.c,26),m=f.map((x,i)=>x-s[i]),g=e(m,9);return m[N-1]>g[N-1]?1:-1}
const ma=(c,k)=>{let s=0;for(let i=c.length-k;i<c.length;i++)s+=c[i];return s/k};
const fmt=x=>x>=1000?x.toLocaleString('en-US',{maximumFractionDigits:1}):x>=1?x.toFixed(3):x.toPrecision(4);
const nm=c=>c.replace(/^xyz:/,'');

/* ---------- 「流れ」 mode: BTC 1h, the same rv/flow.js as the site. The long history is read once an hour and kept in KV. ---------- */
async function flowNow(env){const hour=Math.floor(Date.now()/36e5)*36e5-36e5;let F=await env.KV.get('flow','json');
  if(!F||F.t<hour){try{const K=await bars('BTC','1h',5000);if(K.c.length>1500){const r=FLOW.replay(K,FLOW.P);if(r.pos)delete r.pos.path;F={t:r.t,dir:r.dir,pos:r.pos,last:r.trades[r.trades.length-1]||null};await env.KV.put('flow',JSON.stringify(F))}}catch(e){if(!F)throw e}}
  if(!F)return null;const now=Date.now(),b=await info({type:'candleSnapshot',req:{coin:'BTC',interval:'1h',startTime:now-2*36e5,endTime:now}});
  const live=(b||[]).filter(k=>k.t>F.t).map(k=>({l:+k.l,h:+k.h,c:+k.c}));return {...F,bar:live.length?{l:Math.min(...live.map(k=>k.l)),h:Math.max(...live.map(k=>k.h)),c:live[live.length-1].c}:null}}
function flowMsgs(F){const out=[],p=F.pos,now=Date.now(),day=86400,sd=d=>d>0?'LONG':'SHORT',pc=x=>(x>=0?'+':'')+(x*100).toFixed(1)+'%';
  const x=F.last;if(x&&now-x.at<4*36e5)out.push({key:`flow:x:${x.t}`,ttl:day,title:`成行で決済：BTCの${sd(x.d)}`,body:`${x.how} ・ 入った ${fmt(x.en)} → ${fmt(x.out)}（${pc(x.ret)}・手数料前）`,tag:'flow-x'});
  if(p&&FLOW.hit(p,F.bar))out.push({key:`flow:x:${p.t}`,ttl:day,title:`成行で決済：BTCの${sd(p.d)}`,body:`SL ${fmt(p.sl)} に届いた ・ 入った ${fmt(p.en)} ・ 今 ${fmt(F.bar.c)}`,tag:'flow-x'});
  else if(p){if(now-p.t<4*36e5)out.push({key:`flow:e:${p.t}`,ttl:day,title:`${sd(p.d)}：BTC`,body:`成行で入る ${fmt(p.en)} ・ SL ${fmt(p.sl)} ・ ${p.size?`大きさは元手の${p.size.toFixed(2)}倍 ・ `:''}利確は置かない`,tag:'flow-e'});
    const n=FLOW.step(p);if(n>0&&now-p.slAt<4*36e5)out.push({key:`flow:sl:${p.t}:${n}`,ttl:60*day,title:`SLを ${fmt(p.sl)} へ：BTCの${sd(p.d)}`,body:`${p.d*(p.sl-p.en)>0?`ここで切れても ${pc(p.d*(p.sl-p.en)/p.en)}（手数料前）`:`入った ${fmt(p.en)}`} ・ 今 ${fmt(F.bar?F.bar.c:p.best)}`,tag:'flow-sl'})}
  return out}

/* ---------- one subscriber, one minute ---------- */
async function check(env,id,S,state){const out=[],iv=S.iv||'5m',cfg=S.cfg||{};let pos=[];
  if(S.addr){try{const cs=await info({type:'clearinghouseState',user:S.addr});pos=(cs.assetPositions||[]).map(a=>a.position).filter(p=>+p.szi!==0).map(p=>({coin:p.coin,side:+p.szi>0?1:-1,entry:+p.entryPx,size:Math.abs(+p.szi),upnl:+p.unrealizedPnl,margin:+p.marginUsed,liq:+p.liquidationPx||null}))}catch(e){}}
  /* 「流れ」: BTC entry, SL updates, close at market — plus a warning when his own BTC position is about to be liquidated */
  if(S.simpleMode==='flow'){const F=await flowNow(env);if(!F)return [];const m=flowMsgs(F),mid=F.bar&&F.bar.c;
    for(const p of pos)if(p.coin==='BTC'&&p.liq&&mid&&Math.abs(mid-p.liq)/mid<.015)m.push({key:`liq:BTC:${p.side}:${Math.floor(Date.now()/9e5)}`,ttl:900,title:`成行で決済：BTCの${p.side>0?'LONG':'SHORT'}`,body:`清算まであと${(Math.abs(mid-p.liq)/mid*100).toFixed(2)}%（清算 ${fmt(p.liq)}） ・ 今 ${fmt(mid)}`,tag:'esc-BTC'});
    return m}
  const coins=[...new Set([...(S.coins||['BTC']),...pos.map(p=>p.coin)])].slice(0,6);state.eng=state.eng||{};
  let PML=null;
  for(const coin of coins){let K;try{K=await bars(coin,'5m',600)}catch(e){continue}
    if(!K||K.c.length<80)continue;const mid=K.c[K.c.length-1];
    /* はるちゃんの技法＋予測市場だけ（rv/simple.js — the site uses the same file) */
    let pm=null;try{if(!PML)PML=ENG.pmParse(await info({type:'outcomeMeta'}));const m=ENG.pmPick(PML,coin,Date.now());if(m){const b=await info({type:'l2Book',coin:m.yes}),L=b&&b.levels,bid=L&&L[0]&&L[0][0]?+L[0][0].px:null,ask=L&&L[1]&&L[1][0]?+L[1][0].px:null;
      pm=ENG.pmJudge(m,bid!=null&&ask!=null?(bid+ask)/2:(bid??ask),mid,null,Date.now())}}catch(e){}
    SIMPLE.more=S.simpleMode==='more';/* follows the ふつう / 多め switch on the site */const r=SIMPLE.read(K,pm);if(!r)continue;const why=d=>r.signals.filter(x=>x.dir===d).map(x=>x.why).join('・');
    /* follow the call with the same trailing rule the site shows */
    state.sc=state.sc||{};let cur=state.sc[coin];const md=SIMPLE.more?'more':'normal';
    /* forget the followed call when it is old, or when it came from the other mode (a 多め call must not hide a ふつう one) */
    if(cur&&(Date.now()-cur.t>(SIMPLE.HOLD+12)*3e5||(cur.md||'normal')!==md)){delete state.sc[coin];state.dirty=true;cur=null}
    /* a new call is sent unless the same direction was already sent in the last 30 minutes */
    if(r.call&&!(cur&&cur.call===r.call&&r.t-cur.t<6*3e5)){cur=state.sc[coin]={t:r.t,call:r.call,close:r.close,sl:r.sl,tp:r.tp,atr:r.atr,be:false,md};state.dirty=true;
      if(S.wantEntry!==false)out.push({key:`call:${coin}:${r.t}`,title:`${r.call>0?'LONG':'SHORT'}：${nm(coin)}`,body:`${why(r.call)} ・ 入る ${fmt(r.close)} ・ 損切り ${fmt(r.sl)} ・ 利確は置かず、${fmt(r.tp)}まで進んだら損切りを入った値へ`,tag:'call-'+coin})}
    else if(cur){const tr=SIMPLE.trail(K,{t:cur.t,d:cur.call,close:cur.close,sl:cur.sl,atr:cur.atr});
      if(tr&&!tr.done&&tr.be&&!cur.be){cur.be=true;state.dirty=true;out.push({key:`be:${coin}:${cur.t}`,title:`損切りを上げる：${nm(coin)}の${cur.call>0?'LONG':'SHORT'}`,body:`${fmt(cur.tp)}を超えた。損切りを ${fmt(tr.sl)} へ（もう負けない位置）`,tag:'call-'+coin})}
      if(tr&&tr.done){out.push({key:`done:${coin}:${cur.t}`,title:`決済：${nm(coin)}の${cur.call>0?'LONG':'SHORT'}`,body:`${tr.how}（${fmt(tr.exit)}・手数料前 ${tr.ret>=0?'+':''}${(tr.ret*100).toFixed(2)}%）`,tag:'call-'+coin});delete state.sc[coin];state.dirty=true}}
    if(r.rebound)out.push({key:`rb:${coin}:${r.t}`,title:`⚠ 反発（${r.rebound>0?'上':'下'}）アラーム：${nm(coin)}`,body:`1時間で大きく${r.rebound>0?'下げた':'上げた'}あとに：${why(r.rebound)} ・ 今 ${fmt(mid)}`,tag:'rb-'+coin});
    /* danger for each open position — the user places orders himself, so warn early and plainly */
    /* each open position: tell the user when to close it at market (no message while it should simply be held) */
    for(const p of pos.filter(q=>q.coin===coin)){const side=p.side>0?'LONG':'SHORT',liqD=p.liq?Math.abs(mid-p.liq)/mid:null;
      state.pm=state.pm||{};const pk=coin+'_'+p.side+'_'+p.entry;const prev=state.pm[pk]&&state.pm[pk].best;const best=prev==null?mid:(p.side>0?Math.max(prev,mid):Math.min(prev,mid));
      if(best!==prev){state.pm[pk]={best,at:Date.now()};state.dirty=true}
      const m=SIMPLE.manage(K,{side:p.side,entry:p.entry,best},r);if(!m)continue;
      if(liqD!=null&&liqD<.015)out.push({key:`liq:${coin}:${p.side}:${Math.floor(Date.now()/9e5)}`,ttl:900,title:`成行で決済：${nm(coin)}の${side}`,body:`清算まであと${(liqD*100).toFixed(2)}%（清算 ${fmt(p.liq)}） ・ 損益 ${p.upnl>=0?'+':'-'}$${Math.abs(p.upnl).toFixed(2)} ・ 今 ${fmt(mid)}`,tag:'esc-'+coin,urgent:true});
      else if(m.act==='close')out.push({key:`close:${coin}:${p.side}:${p.entry}:${m.why.slice(0,6)}`,ttl:1800,title:`成行で決済：${nm(coin)}の${side}（建値${fmt(p.entry)}）`,body:`${m.why} ・ 損益 ${p.upnl>=0?'+':'-'}$${Math.abs(p.upnl).toFixed(2)} ・ 今 ${fmt(mid)}`,tag:'esc-'+coin,urgent:!m.inProfit})}
    /* forget positions that are gone */
    if(state.pm)for(const k of Object.keys(state.pm))if(k.startsWith(coin+'_')&&!pos.some(q=>q.coin===coin&&k===coin+'_'+q.side+'_'+q.entry)){delete state.pm[k];state.dirty=true}}
  state.engPrev=JSON.parse(JSON.stringify(state.eng));
  for(const k in state.peak){const [c,s]=k.split('|');if(!pos.some(p=>p.coin===c&&String(p.side)===s)){delete state.peak[k];state.dirty=true}}
  /* はるちゃんの指定: 通知は BTC だけ。入る合図・SLの更新・成行で決済 */
  return out.filter(o=>/^(call|be|done|liq):BTC:/.test(o.key))}

async function tick(env){const ids=(await env.KV.get('subs','json'))||[];
  for(const id of ids){const S=await env.KV.get('sub:'+id,'json');if(!S)continue;const state=(await env.KV.get('st:'+id,'json'))||{sent:{},call:{},peak:{},eng:{}};state.dirty=false;
    let msgs=[];try{msgs=await check(env,id,S,state);state.lastOk=Date.now()}catch(e){state.lastErr=String(e&&e.message||e).slice(0,120);state.lastErrAt=Date.now();await env.KV.put('st:'+id,JSON.stringify(state));continue}
    const now=Date.now();for(const k in state.sent)if(state.sent[k]<now){delete state.sent[k];state.dirty=true}
    for(const m of msgs){if(state.sent[m.key])continue;let code=0;try{code=await push(env,S.sub,{title:m.title,body:m.body,tag:m.tag,url:SITE+'/liquid-live-pnl/'})}catch(e){code=-1}
      state.log=[...(state.log||[]),{k:m.key,c:code,at:now}].slice(-12);state.dirty=true;
      /* only mark as sent when the push service took it; otherwise try again next minute (up to 10 tries) */
      if(code>=200&&code<300)state.sent[m.key]=now+(m.ttl||3600)*1e3;else{state.fail=state.fail||{};state.fail[m.key]=(state.fail[m.key]||0)+1;if(state.fail[m.key]>=10)state.sent[m.key]=now+(m.ttl||3600)*1e3}
      if(code===404||code===410){await env.KV.delete('sub:'+id);await env.KV.put('subs',JSON.stringify(ids.filter(x=>x!==id)));break}}
    if(state.dirty){delete state.dirty;await env.KV.put('st:'+id,JSON.stringify(state))}}}

async function sha(s){return b64u(await crypto.subtle.digest('SHA-256',enc(s))).slice(0,16)}
export default{
  async fetch(req,env){const u=new URL(req.url);if(req.method==='OPTIONS')return new Response(null,{headers:CORS});
    if(u.pathname==='/vapid')return J({publicKey:(await vapid(env)).pub});
    if(u.pathname==='/subscribe'&&req.method==='POST'){const b=await req.json();if(!b.sub||!b.sub.endpoint)return J({error:'no subscription'},400);
      const id=await sha(b.sub.endpoint);const S={simpleMode:['flow','more'].includes(b.simpleMode)?b.simpleMode:'normal',recNeg:Array.isArray(b.recNeg)?b.recNeg.filter(x=>typeof x==='string'&&/^[A-Za-z0-9]{1,12}$/.test(x)).slice(0,30):[],mode:['safe','normal','active'].includes(b.mode)?b.mode:'normal',engOpt:b.engOpt&&typeof b.engOpt==='object'?{minFam:+b.engOpt.minFam||2,rr:+b.engOpt.rr||2,strict1h:!!b.engOpt.strict1h,ride:b.engOpt.ride!==false}:null,custom:Array.isArray(b.custom)?b.custom.slice(0,5).filter(r=>r&&Array.isArray(r.combo)&&r.combo.every(k=>Number.isInteger(k)&&k>=0&&k<20)&&(r.dir===1||r.dir===-1)).map(r=>({combo:r.combo.slice(0,3),dir:r.dir,name:String(r.name||'').slice(0,120),val:{win:+(r.val&&r.val.win)||0}})):[],engPass:typeof b.engPass==='boolean'?b.engPass:null,sub:b.sub,addr:/^0x[0-9a-fA-F]{40}$/.test(b.addr||'')?b.addr:null,coins:(b.coins||['BTC']).slice(0,6),iv:MS[b.iv]?b.iv:'5m',minLevel:b.minLevel||2,wantEntry:b.wantEntry!==false,lab:b.lab||null,cfg:b.cfg||{},at:Date.now()};
      await env.KV.put('sub:'+id,JSON.stringify(S));const ids=(await env.KV.get('subs','json'))||[];if(!ids.includes(id)){ids.push(id);await env.KV.put('subs',JSON.stringify(ids))}return J({ok:true,id})}
    if(u.pathname==='/unsubscribe'&&req.method==='POST'){const b=await req.json(),id=await sha(b.endpoint||'');await env.KV.delete('sub:'+id);const ids=((await env.KV.get('subs','json'))||[]).filter(x=>x!==id);await env.KV.put('subs',JSON.stringify(ids));return J({ok:true})}
    if(u.pathname==='/test'&&req.method==='POST'){const b=await req.json(),S=await env.KV.get('sub:'+(await sha(b.endpoint||'')),'json');if(!S)return J({error:'not subscribed'},404);
      const code=await push(env,S.sub,{title:'✅ 通知テスト',body:'スマホを閉じていても、この形で届きます。',tag:'test',url:SITE+'/liquid-live-pnl/'});return J({ok:code<300,code})}
    if(u.pathname==='/run'){await tick(env);return J({ok:true})}
    /* health check: no endpoints or addresses, only what's needed to see why a notification didn't arrive */
    if(u.pathname==='/status'){let flowErr=null;try{await flowNow(env)}catch(e){flowErr=String(e&&e.message||e).slice(0,120)}const ids=(await env.KV.get('subs','json'))||[],o=[];for(const id of ids){const S=await env.KV.get('sub:'+id,'json'),st=await env.KV.get('st:'+id,'json')||{};
      o.push({id:id.slice(0,4),host:S&&S.sub?new URL(S.sub.endpoint).host:null,mode:S&&S.simpleMode,coins:S&&S.coins,wantEntry:S&&S.wantEntry,lastOk:st.lastOk,lastErr:st.lastErr,lastErrAt:st.lastErrAt,log:st.log,sent:Object.keys(st.sent||{}).filter(k=>/^(call|flow)/.test(k))})}
      return J({now:Date.now(),flowErr,flow:await env.KV.get('flow','json'),subs:o})}
    return J({ok:true,service:'liquid-alert'})},
  async scheduled(ev,env,ctx){ctx.waitUntil(tick(env))}
};
/* test hook for node */
if(typeof globalThis!=='undefined')globalThis.__WORKER_TEST__={encryptPayload,vapidHeader,b64u,ub64u,cat,hkdf,enc};
