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

/* ---------- one subscriber, one minute ---------- */
async function check(env,id,S,state){const out=[],iv=S.iv||'5m',cfg=S.cfg||{};let pos=[];
  if(S.addr){try{const cs=await info({type:'clearinghouseState',user:S.addr});pos=(cs.assetPositions||[]).map(a=>a.position).filter(p=>+p.szi!==0).map(p=>({coin:p.coin,side:+p.szi>0?1:-1,entry:+p.entryPx,size:Math.abs(+p.szi),upnl:+p.unrealizedPnl,margin:+p.marginUsed,liq:+p.liquidationPx||null}))}catch(e){}}
  const coins=[...new Set([...(S.coins||['BTC']),...pos.map(p=>p.coin)])].slice(0,6);state.eng=state.eng||{};
  let PML=null;
  for(const coin of coins){let T;try{const [a,b,c]=await Promise.all([bars(coin,'1m',150),bars(coin,'5m',150),bars(coin,'15m',150)]);T={'1m':a,'5m':b,'15m':c}}catch(e){continue}
    if(T['5m'].c.length<80)continue;const mid=T['1m'].c[T['1m'].c.length-1]||T['5m'].c[T['5m'].c.length-1];
    /* the same engine as the site: one decision, no flip-flopping */
    let pm=null;try{if(!PML)PML=ENG.pmParse(await info({type:'outcomeMeta'}));const m=ENG.pmPick(PML,coin,Date.now());if(m){const b=await info({type:'l2Book',coin:m.yes}),L=b&&b.levels,bid=L&&L[0]&&L[0][0]?+L[0][0].px:null,ask=L&&L[1]&&L[1][0]?+L[1][0].px:null;
      pm=ENG.pmJudge(m,bid!=null&&ask!=null?(bid+ask)/2:(bid??ask),T['1m']&&T['1m'].c[T['1m'].c.length-1],T['1m'],Date.now())}}catch(e){}
    const est=state.eng[coin]||{},before=est.call||0,r=ENG.decide(T,est,Object.assign(ENG.modeOpt(S.mode),S.engOpt||{},{custom:S.custom||[],pmDir:pm?pm.dir:0}));state.eng[coin]=est;if(JSON.stringify(est)!==JSON.stringify(state.engPrev&&state.engPrev[coin]))state.dirty=true;
    /* entry calls only if the engine passed the real-data check (or with a clear 未検証 label if it was never checked) */
    if(S.wantEntry!==false&&r.call&&r.call!==before)out.push({key:`call:${coin}:${est.since}`,title:`${r.call>0?'▶ LONG':'▶ SHORT'}：${nm(coin)}${S.engPass===true?'':S.engPass===false?'（⚠検証では負け・小さめに）':'（未検証）'}`,
      body:`${r.why} ・ 入る ${fmt(r.entry)} ・ 損切り ${fmt(r.sl)} ・ 利確 ${fmt(r.tp)} ・ 入り方：${r.how==='market'?'成行でOK':'指値で '+fmt(r.limit)+' 付近まで待つ'}${pm&&pm.dir?' ・ 予測市場は'+(pm.dir===r.call?'同じ向き':'⚠逆向き'):''}`,tag:'call-'+coin});
    if(S.wantEntry!==false&&!r.call&&before)out.push({key:`end:${coin}:${est.lastT}`,title:`■ 見送りに戻った：${nm(coin)}`,body:`${est.endWhy||''}。新しく入るのは${ENG.DEF.cooldownMin}分待つ（持ってるポジションは下の判断に従う）`,tag:'call-'+coin});
    /* reversal score: reference only, and only if the user asked for it */
    if((S.minLevel||2)<=3){const I=RV.prep(T['5m'],S.cfg||{}),N=T['5m'].c.length,t=T['5m'].t[N-1];for(const d of [1,-1]){const s=RV.scoreBar(I,N-1,d),lv=RV.level(s.score,I.C);
      if(lv>=(S.minLevel||2)&&lv>=3)out.push({key:`rv:${coin}:${t}:${d}`,title:`🔴 参考：${nm(coin)} 5分足で${d>0?'上方向':'下方向'}の反転の合図`,body:`${s.score.toFixed(1)}点 ・ ${s.items.map(x=>x.label).slice(0,4).join('・')}（これだけでは逃げない）`,tag:'rv-'+coin})}}
    /* positions: act only on the engine's EXIT / TAKE */
    for(const p of pos.filter(q=>q.coin===coin)){const k=coin+'|'+p.side;if(p.upnl>(state.peak[k]||0)*1.1+0.01){state.peak[k]=p.upnl;state.dirty=true}
      const h=ENG.hold(T,Object.assign({},p,{mid,peak:Math.max(state.peak[k]||0,p.upnl)}));
      if(h.act==='EXIT'||h.act==='TAKE'){const side=p.side>0?'ロング':'ショート';
        out.push({key:`esc:${coin}:${p.side}:${h.act}`,ttl:900,title:`${h.act==='TAKE'?'⚡ 今すぐ成行で利確':'⚡ 今すぐ成行で逃げる'}：${nm(coin)}の${side}（建値${fmt(p.entry)}）`,
          body:`${h.why.join('・')} ・ 損益 ${p.upnl>=0?'+':'-'}$${Math.abs(p.upnl).toFixed(2)} ・ 今 ${fmt(mid)}`,tag:'esc-'+coin,urgent:true})}}}
  state.engPrev=JSON.parse(JSON.stringify(state.eng));
  for(const k in state.peak){const [c,s]=k.split('|');if(!pos.some(p=>p.coin===c&&String(p.side)===s)){delete state.peak[k];state.dirty=true}}
  return out}

async function tick(env){const ids=(await env.KV.get('subs','json'))||[];
  for(const id of ids){const S=await env.KV.get('sub:'+id,'json');if(!S)continue;const state=(await env.KV.get('st:'+id,'json'))||{sent:{},call:{},peak:{},eng:{}};state.dirty=false;
    let msgs=[];try{msgs=await check(env,id,S,state)}catch(e){continue}
    const now=Date.now();for(const k in state.sent)if(state.sent[k]<now){delete state.sent[k];state.dirty=true}
    for(const m of msgs){if(state.sent[m.key])continue;const code=await push(env,S.sub,{title:m.title,body:m.body,tag:m.tag,url:SITE+'/liquid-live-pnl/'});
      state.sent[m.key]=now+(m.ttl||3600)*1e3;state.dirty=true;
      if(code===404||code===410){await env.KV.delete('sub:'+id);await env.KV.put('subs',JSON.stringify(ids.filter(x=>x!==id)));break}}
    if(state.dirty){delete state.dirty;await env.KV.put('st:'+id,JSON.stringify(state))}}}

async function sha(s){return b64u(await crypto.subtle.digest('SHA-256',enc(s))).slice(0,16)}
export default{
  async fetch(req,env){const u=new URL(req.url);if(req.method==='OPTIONS')return new Response(null,{headers:CORS});
    if(u.pathname==='/vapid')return J({publicKey:(await vapid(env)).pub});
    if(u.pathname==='/subscribe'&&req.method==='POST'){const b=await req.json();if(!b.sub||!b.sub.endpoint)return J({error:'no subscription'},400);
      const id=await sha(b.sub.endpoint);const S={mode:['safe','normal','active'].includes(b.mode)?b.mode:'normal',engOpt:b.engOpt&&typeof b.engOpt==='object'?{minFam:+b.engOpt.minFam||2,rr:+b.engOpt.rr||2,strict1h:!!b.engOpt.strict1h,ride:b.engOpt.ride!==false}:null,custom:Array.isArray(b.custom)?b.custom.slice(0,5).filter(r=>r&&Array.isArray(r.combo)&&r.combo.every(k=>Number.isInteger(k)&&k>=0&&k<20)&&(r.dir===1||r.dir===-1)).map(r=>({combo:r.combo.slice(0,3),dir:r.dir,name:String(r.name||'').slice(0,120),val:{win:+(r.val&&r.val.win)||0}})):[],engPass:typeof b.engPass==='boolean'?b.engPass:null,sub:b.sub,addr:/^0x[0-9a-fA-F]{40}$/.test(b.addr||'')?b.addr:null,coins:(b.coins||['BTC']).slice(0,6),iv:MS[b.iv]?b.iv:'5m',minLevel:b.minLevel||2,wantEntry:b.wantEntry!==false,lab:b.lab||null,cfg:b.cfg||{},at:Date.now()};
      await env.KV.put('sub:'+id,JSON.stringify(S));const ids=(await env.KV.get('subs','json'))||[];if(!ids.includes(id)){ids.push(id);await env.KV.put('subs',JSON.stringify(ids))}return J({ok:true,id})}
    if(u.pathname==='/unsubscribe'&&req.method==='POST'){const b=await req.json(),id=await sha(b.endpoint||'');await env.KV.delete('sub:'+id);const ids=((await env.KV.get('subs','json'))||[]).filter(x=>x!==id);await env.KV.put('subs',JSON.stringify(ids));return J({ok:true})}
    if(u.pathname==='/test'&&req.method==='POST'){const b=await req.json(),S=await env.KV.get('sub:'+(await sha(b.endpoint||'')),'json');if(!S)return J({error:'not subscribed'},404);
      const code=await push(env,S.sub,{title:'✅ 通知テスト',body:'スマホを閉じていても、この形で届きます。',tag:'test',url:SITE+'/liquid-live-pnl/'});return J({ok:code<300,code})}
    if(u.pathname==='/run'){await tick(env);return J({ok:true})}
    return J({ok:true,service:'liquid-alert'})},
  async scheduled(ev,env,ctx){ctx.waitUntil(tick(env))}
};
/* test hook for node */
if(typeof globalThis!=='undefined')globalThis.__WORKER_TEST__={encryptPayload,vapidHeader,b64u,ub64u,cat,hkdf,enc};
