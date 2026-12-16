/* Liquid alert worker — runs on Cloudflare every minute and sends phone notifications (Web Push).
   Built by concatenating rv/reversal.js + rv/lab.js + this file (see .github/workflows/worker.yml).
   Display/notify only: it never places orders. */
const HL='https://api.hyperliquid.xyz/info';
const MS={'1m':6e4,'5m':3e5,'15m':9e5,'1h':36e5,'4h':144e5};const HTF={'1m':'5m','5m':'15m','15m':'1h','1h':'4h'};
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
  const coins=[...new Set([...(S.coins||['BTC']),...pos.map(p=>p.coin)])].slice(0,6);
  for(const coin of coins){let K,KH,K1;try{[K,KH,K1]=await Promise.all([bars(coin,iv,200),bars(coin,HTF[iv],120),bars(coin,'1m',120)])}catch(e){continue}
    const N=K.c.length;if(N<80)continue;const t=K.t[N-1],mid=K.c[N-1];
    /* reversal score on the last closed bar (both directions), with the higher-timeframe multiplier */
    const I=RV.prep(K,cfg),sc={};for(const d of [1,-1]){let s=RV.scoreBar(I,N-1,d);let score=s.score;
      if(score&&KH.c.length>60){const IH=RV.prep(KH,cfg);let j=-1;for(let q=0;q<KH.t.length;q++)if(KH.t[q]+MS[HTF[iv]]<=t+MS[iv])j=q;if(j>=0&&RV.scoreBar(IH,j,d).score>=I.C.levels[0])score*=I.C.htfMult}
      sc[d]={score,level:RV.level(score,I.C),items:s.items}}
    const m5=macdState(K),m1=macdState(K1),tr=ma(K.c,20)>ma(K.c,50)?1:-1;
    /* 今入るなら — adopted lab rule if the site sent one, otherwise the same rules as the site */
    let call=0,why='';
    if(S.lab&&S.lab.none){call=0}
    else if(S.lab&&S.lab.entry&&S.lab.coin===coin){try{const KL=S.lab.tf===iv?K:await bars(coin,S.lab.tf,400);call=LAB.liveSignal(KL,S.lab.entry).dir;why='採用ルール：'+(LAB.ENTRIES[S.lab.entry]||S.lab.entry)}catch(e){}}
    else if(sc[1].level>=2&&sc[1].score>sc[-1].score){call=1;why='上方向の反転の合図が強い'}
    else if(sc[-1].level>=2&&sc[-1].score>sc[1].score){call=-1;why='下方向の反転の合図が強い'}
    else if(tr===m5&&m5===m1&&!((tr>0&&sc[-1].level>=1)||(tr<0&&sc[1].level>=1))){call=tr;why=tr>0?'上昇の流れ＋MACD 1分・5分とも上':'下降の流れ＋MACD 1分・5分とも下'}
    if(S.wantEntry!==false&&call&&state.call[coin]!==call+':'+t){const prev=(state.call[coin]||'').split(':')[0];if(String(call)!==prev)out.push({key:'call:'+coin+':'+t,title:`${call>0?'▶ LONG':'▶ SHORT'}：${nm(coin)}`,body:`今入るなら${call>0?'ロング（買い）':'ショート（売り）'} ・ ${why} ・ ${fmt(mid)}`,tag:'call-'+coin})}
    state.call[coin]=call+':'+t;
    /* reversal alerts (orange or red, or anything against a position) */
    for(const d of [1,-1]){const s=sc[d];if(!s.level)continue;const p=pos.find(q=>q.coin===coin&&q.side===-d);
      if(s.level>=(S.minLevel||2)||p)out.push({key:`rv:${coin}:${t}:${d}`,title:`${['','🟡','🟠','🔴'][s.level]} ${nm(coin)} ${iv}：${d>0?'上方向':'下方向'}の${LVW[s.level]}`,
        body:(p?`あなたの${p.side>0?'ロング':'ショート'}と逆向き！ `:'')+`${s.score.toFixed(1)}点 ・ `+s.items.map(x=>x.label).slice(0,4).join('・'),tag:'rv-'+coin})}
    /* escape calls for positions (loss and profit) */
    for(const p of pos.filter(q=>q.coin===coin)){const opp=sc[-p.side],roe=p.margin?p.upnl/p.margin:null,liqD=p.liq?Math.abs(mid-p.liq)/mid*100:null,why2=[];let lv=0;
      const pk=state.peak[coin+'|'+p.side]||0;if(p.upnl>pk*1.1+0.01){state.peak[coin+'|'+p.side]=p.upnl;state.dirty=true}
      const peak=Math.max(pk,p.upnl),fee=p.entry*p.size*.0019,gave=peak>0?(peak-p.upnl)/peak:0,against=m1===-p.side&&m5===-p.side;
      if(liqD!=null&&liqD<1){lv=3;why2.push('強制決済まで1%未満')}
      if(roe!=null&&roe<=-.5){lv=3;why2.push(`証拠金の${Math.round(-roe*100)}%を失ってる`)}
      if(opp.level>=3&&(against||p.upnl>0)){lv=3;why2.push(`逆向きの反転が赤（${opp.score.toFixed(1)}点）`)}
      if(p.upnl>0&&opp.level>=2&&m1===-p.side){lv=3;why2.push('利益中に逆向きの反転＋MACD 1分も逆')}
      if(p.upnl>0&&peak>=2*fee&&gave>=.5){lv=3;why2.push(`含み益が最高 +$${peak.toFixed(2)} から${Math.round(gave*100)}%減った`)}
      if(!lv){if(opp.level>=2)why2.push(`逆向きの反転が${['','黄','オレンジ','赤'][opp.level]}`);if(call===-p.side)why2.push('今入るなら逆向き');if(roe!=null&&roe<=-.3)why2.push(`証拠金の${Math.round(-roe*100)}%を失ってる`);
        if(p.upnl>0&&peak>=2*fee&&gave>=.3)why2.push(`含み益が最高から${Math.round(gave*100)}%減った`);if(p.upnl>0&&against)why2.push('MACD 1分・5分とも逆');if(why2.length)lv=2}
      if(lv){const profit=p.upnl>0,side=p.side>0?'ロング':'ショート';
        out.push({key:`esc:${coin}:${p.side}:${lv}:${profit?1:0}`,ttl:600,title:lv>=3?(profit?`⚡ 今すぐ成行で利確：${nm(coin)}の${side}`:`⚡ 今すぐ成行で逃げる：${nm(coin)}の${side}`):(profit?`△ 利益を守る準備：${nm(coin)}の${side}`:`△ 逃げる準備：${nm(coin)}の${side}`),
          body:`${why2.join('・')} ・ 損益 ${p.upnl>=0?'+':'-'}$${Math.abs(p.upnl).toFixed(2)} ・ ${fmt(mid)}`,tag:'esc-'+coin,urgent:lv>=3})}}}
  for(const k in state.peak){const [c,s]=k.split('|');if(!pos.some(p=>p.coin===c&&String(p.side)===s)){delete state.peak[k];state.dirty=true}}
  return out}

async function tick(env){const ids=(await env.KV.get('subs','json'))||[];
  for(const id of ids){const S=await env.KV.get('sub:'+id,'json');if(!S)continue;const state=(await env.KV.get('st:'+id,'json'))||{sent:{},call:{},peak:{}};state.dirty=false;
    let msgs=[];try{msgs=await check(env,id,S,state)}catch(e){continue}
    const now=Date.now();for(const k in state.sent)if(state.sent[k]<now){delete state.sent[k];state.dirty=true}
    for(const m of msgs){if(state.sent[m.key])continue;const code=await push(env,S.sub,{title:m.title,body:m.body,tag:m.tag,url:SITE+'/liquid-live-pnl/'});
      state.sent[m.key]=now+(m.ttl||3600)*1e3;state.dirty=true;
      if(code===404||code===410){await env.KV.delete('sub:'+id);await env.KV.put('subs',JSON.stringify(ids.filter(x=>x!==id)));break}}
    const callSig=JSON.stringify(state.call);if(state.dirty||callSig!==(await env.KV.get('stc:'+id))){delete state.dirty;await env.KV.put('st:'+id,JSON.stringify(state));await env.KV.put('stc:'+id,callSig)}}}

async function sha(s){return b64u(await crypto.subtle.digest('SHA-256',enc(s))).slice(0,16)}
export default{
  async fetch(req,env){const u=new URL(req.url);if(req.method==='OPTIONS')return new Response(null,{headers:CORS});
    if(u.pathname==='/vapid')return J({publicKey:(await vapid(env)).pub});
    if(u.pathname==='/subscribe'&&req.method==='POST'){const b=await req.json();if(!b.sub||!b.sub.endpoint)return J({error:'no subscription'},400);
      const id=await sha(b.sub.endpoint);const S={sub:b.sub,addr:/^0x[0-9a-fA-F]{40}$/.test(b.addr||'')?b.addr:null,coins:(b.coins||['BTC']).slice(0,6),iv:MS[b.iv]?b.iv:'5m',minLevel:b.minLevel||2,wantEntry:b.wantEntry!==false,lab:b.lab||null,cfg:b.cfg||{},at:Date.now()};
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
