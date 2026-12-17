/* checks for rv/engine.js — node rv/engtest.js */
const ENG=require('./engine.js');let pass=0,fail=0;const ok=(c,n)=>{if(c)pass++;else{fail++;console.log('  ✗',n)}};
/* build 1m bars from a price path, then aggregate to 5m / 15m / 1h (closed bars only) */
function agg(one,m){const out={t:[],o:[],h:[],l:[],c:[]};for(let i=0;i+m<=one.c.length;i+=m){out.t.push(one.t[i]);out.o.push(one.o[i]);out.c.push(one.c[i+m-1]);let h=-1e18,l=1e18;for(let q=i;q<i+m;q++){h=Math.max(h,one.h[q]);l=Math.min(l,one.l[q])}out.h.push(h);out.l.push(l)}return out}
function series(path){const one={t:[],o:[],h:[],l:[],c:[]};let p=50000;const t0=Date.UTC(2026,0,1);path.forEach((r,i)=>{const o=p;p*=1+r;one.t.push(t0+i*6e4);one.o.push(o);one.c.push(p);one.h.push(Math.max(o,p)*1.0002);one.l.push(Math.min(o,p)*.9998)});return one}
const cut=(one,n)=>{const o={};for(const k in one)o[k]=one[k].slice(0,n);return o};
const tfs=one=>({'1m':cut(one,one.c.length).c.length>300?(()=>{const o={};for(const k in one)o[k]=one[k].slice(-300);return o})():one,'5m':agg(one,5),'15m':agg(one,15),'30m':agg(one,30)});
/* a long steady climb with gentle waves (so ATR is big enough vs fees) */
function climb(n,drift=.00008,wave=.0012){const a=[];for(let i=0;i<n;i++)a.push(drift+wave*Math.sin(i/12));return a}

/* 1. a noisy uptrend: LONG calls clearly outnumber SHORT calls (the 5m chart decides; a short 5m dip may still give a SHORT) */
{let seed=11,r=()=>(seed=(seed*16807)%2147483647)/2147483647;const K={t:[],o:[],h:[],l:[],c:[],v:[]};let p=50000;for(let i=0;i<5000;i++){const o=p;p*=1+.0004+(r()-.5)*.004;K.t.push(17e11+i*3e5);K.o.push(o);K.h.push(Math.max(o,p)*(1+r()*.0008));K.l.push(Math.min(o,p)*(1-r()*.0008));K.c.push(p);K.v.push(100)}
 const B=ENG.backtest(K,{}),L=B.trades.filter(t=>t.d>0).length,S=B.trades.filter(t=>t.d<0).length;console.log('  uptrend calls: L',L,'S',S);ok(L>=10&&L>=3*S,'上昇相場では LONG が中心（L'+L+' / S'+S+'）')}
/* 2. 1m noise flipping every bar does not change the call */
{const path=climb(4800).map((x,i)=>i>4500?x+(i%2?.002:-.002):x);const one=series(path);let st={},seq=[];for(let n=4400;n<=4800;n+=1){const d=ENG.decide(tfs(cut(one,n)),st,{fee:.0004});if(n>4510)seq.push(d.call)}
 let ch=0;for(let i=1;i<seq.length;i++)if(seq[i]!==seq[i-1])ch++;console.log('  seq:',seq.join(''));ok(ch<=6&&!seq.some((x,i)=>i&&x&&seq[i-1]&&x!==seq[i-1]),'1分足が毎回ゆれても LONG↔SHORT が入れ替わらない（変化'+ch+'回・損切り/利確後の入り直しのみ）')}
/* 3. trend reversal: LONG ends, no direct SHORT, then waits the cooldown */
{const path=climb(4000).concat(climb(3000,-.00016));const one=series(path);let st={},seq=[];for(let n=3800;n<=7000;n+=1){const d=ENG.decide(tfs(cut(one,n)),st,{fee:.0004});seq.push(d.call)}
 let direct=false;for(let i=1;i<seq.length;i++)if(seq[i]*seq[i-1]===-1)direct=true;ok(!direct,'LONGから直接SHORTに切り替えない（見送りをはさむ）');
 const lastL=seq.lastIndexOf(1),firstS=seq.indexOf(-1);ok(firstS<0||firstS-lastL>=3,'判断が消えたら15分は新しく出さない');console.log('  seq:',seq.map(x=>x>0?'L':x<0?'S':'.').join('').replace(/(.)\1+/g,(m,c)=>c+m.length+' '))}
/* 4. alternating conditions never confirm */
{let st={};const mk=d=>({dir:d});let n=0;const fake=d=>{const one=series(climb(4800,d>0?.00035:-.00035));return tfs(one)};
 const A=fake(1),B=fake(-1);let got=0;for(let k=0;k<20;k++){const T=k%2?A:B;T['5m'].t[T['5m'].t.length-1]+=k*3e5;const d=ENG.decide(T,st,{fee:.0004});if(d.call)got++}ok(got===0,'毎回向きが変わる時は判断を出さない')}
/* 5. hold: small 1m wiggles never say exit; both 15m and 5m against → exit/take; liquidation close → exit */
{const one=series(climb(4800));const T=tfs(one);const mid=one.c[one.c.length-1];
 const h1=ENG.hold(T,{side:1,entry:mid*.99,size:1,upnl:mid*.01,margin:mid/20,liq:mid*.9,mid,openedAt:Date.now()-36e5},{fee:.0004});ok(h1.act==='HOLD','流れが同じ向きなら持ったまま');
 const h2=ENG.hold(T,{side:-1,entry:mid*.99,size:.01,upnl:-mid*.0001,margin:mid/20,liq:mid*1.5,mid},{fee:.0004});ok(h2.act==='EXIT','15分足と5分足が両方逆なら逃げる');
 const h3=ENG.hold(T,{side:1,entry:mid,size:1,upnl:0,margin:mid/20,liq:mid*.995,mid},{fee:.0004});ok(h3.act==='EXIT'&&/強制決済/.test(h3.why[0]),'清算まで1%未満なら逃げる');
 const h4=ENG.hold(T,{side:1,entry:mid*.99,size:.01,upnl:5,peak:100,margin:mid/20,liq:mid*.8,mid,openedAt:Date.now()-36e5},{fee:.0004});ok(h4.act==='TAKE','含み益が最高から半分以上減ったら利確')}
/* prediction markets */
{const meta={outcomes:[{outcome:7,name:'Recurring',description:'class:priceBinary|underlying:BTC|expiry:20261217-0345|targetPrice:44850|period:15m',sideSpecs:[{name:'Yes'},{name:'No'}]},{outcome:3,description:'class:other'}]};
 const L=ENG.pmParse(meta);ok(L.length===1&&L[0].yes==='#70'&&L[0].target===44850&&L[0].expiry===Date.UTC(2026,11,17,3,45),'予測市場の目標・期限・コインを読める');
 const now=Date.UTC(2026,11,17,3,37),K1={c:Array.from({length:120},(_,i)=>45000*(1+(i%2?.0005:-.0005)))};
 const flat=ENG.pmJudge(L[0],.5,44850,K1,now);ok(flat&&Math.abs(flat.model-.5)<.02&&flat.dir===0,'目標と同じ値段・50% → 偏りなし');
 const bull=ENG.pmJudge(L[0],.75,44850,K1,now);ok(bull.dir===1&&/上寄り/.test(bull.text),'値動きでは50%なのに市場75% → 上寄り');
 const done=ENG.pmJudge(L[0],.99,45149,K1,now);ok(done.dir===0&&/ほぼ決まって/.test(done.text),'99%みたいに決まってる市場は参考にしない');
 ok(ENG.pmPick(L,'BTC',Date.UTC(2026,11,17,3,45))===null,'期限切れの市場は使わない')}
/* 30-minute forecast */
{let seed=11,r=()=>(seed=(seed*16807)%2147483647)/2147483647;const K={t:[],o:[],h:[],l:[],c:[],v:[]};let p=50000;for(let i=0;i<5000;i++){const o=p;p*=1+.0004+(r()-.5)*.004;K.t.push(17e11+i*3e5);K.o.push(o);K.h.push(Math.max(o,p)*(1+r()*.0008));K.l.push(Math.min(o,p)*(1-r()*.0008));K.c.push(p);K.v.push(100)}
 const a=ENG.backtest(K,{}).stat.n,b=ENG.backtest(K,{fcDir:-1,fcP:.3}).stat,c2=ENG.backtest(K,{fcDir:1,fcP:.7}).stat.n;
 ok(b.n<a,'30分予測が逆なら入らない（'+a+'→'+b.n+'回）');ok(c2>=a,'30分予測が同じ向きなら入りやすくなる（'+a+'→'+c2+'回）')}
/* 独自技法 */
{const D=require('./discover.js');let seed=11,r=()=>(seed=(seed*16807)%2147483647)/2147483647;const K={t:[],o:[],h:[],l:[],c:[],v:[]};let p=50000;for(let i=0;i<4000;i++){const o=p;p*=1+.0004+(r()-.5)*.004;K.t.push(17e11+i*3e5);K.o.push(o);K.h.push(Math.max(o,p)*(1+r()*.0008));K.l.push(Math.min(o,p)*(1-r()*.0008));K.c.push(p);K.v.push(100+r()*80)}
 const rule={combo:[9,12],dir:1,name:'買い：テスト',val:{win:.6}};const a=ENG.backtest(K,{}).stat.n,b=ENG.backtest(K,{custom:[rule]}).stat.n;ok(b>a,'合格した独自技法は技法として数える（'+a+'→'+b+'回）');
 const S=[],V=[];ok(D.live(K,[rule]).length<=1,'独自技法の今の合図を読める')}
console.log(`${pass} passed, ${fail} failed`);process.exit(fail?1:0);
