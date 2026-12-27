/* Learn from the system's own record.
   1) 答え合わせ: every LONG/SHORT the card would have shown since the system started (Dec 18, 2026 JST), on Hyperliquid 5m, fees in.
   2) 学習: the same calls over ~180 days of Binance 5m (BTC, ETH, SOL), with what the market looked like at each call.
      Each candidate filter (skip calls of a certain kind) is judged in three separate periods:
        train = the older 2/3 before Dec 18, check = the newer 1/3 before Dec 18, live = since Dec 18 (never used to choose).
      A filter is kept only if it helps in train AND check; the live result is then reported as it is.
   Exit is the card's: stop just past the last 3 bars, +1R → stop to entry, then trail 1.5 ATR, at most 4 hours. Fee 0.21% round trip. */
const fs = require('fs'), SIMPLE = require('../rv/simple.js');
const START = Date.parse('2026-12-17T15:00:00Z');   // Dec 18 00:00 JST
const FEE = .0021, DAY = 864e5;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function binance(sym, days) {
  const K = { t: [], o: [], h: [], l: [], c: [], v: [] }; let t = Date.now() - days * DAY;
  while (t < Date.now() - 3e5) {
    let r; for (let a = 0; a < 4; a++) { try { r = await (await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&startTime=${t}&limit=1000`)).json(); break } catch (e) { await sleep(1500) } }
    if (!Array.isArray(r) || !r.length) break;
    for (const x of r) { K.t.push(+x[0]); K.o.push(+x[1]); K.h.push(+x[2]); K.l.push(+x[3]); K.c.push(+x[4]); K.v.push(+x[5]) }
    t = +r[r.length - 1][0] + 3e5; await sleep(120)
  }
  return K
}
async function hl(coin) {
  const now = Date.now(), r = await (await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: '5m', startTime: now - 5000 * 3e5, endTime: now } }) })).json();
  const K = { t: [], o: [], h: [], l: [], c: [], v: [] }; for (const x of r) { K.t.push(+x.t); K.o.push(+x.o); K.h.push(+x.h); K.l.push(+x.l); K.c.push(+x.c); K.v.push(+x.v) } return K
}
const ema = (c, n) => { const o = new Array(c.length), k = 2 / (n + 1); let e = c[0]; for (let i = 0; i < c.length; i++) { e = i ? c[i] * k + e * (1 - k) : c[i]; o[i] = e } return o };
function rsi(c, n) { let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0); if (i <= n) { g += u / n; l += w / n } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + w) / n } } return l === 0 ? 100 : 100 - 100 / (1 + g / l) }

/* every call (not only the ones taken), with features and the result of following it */
function calls(K, mode) {
  SIMPLE.more = mode === 'more'; SIMPLE.loose = false;
  const out = [], N = K.c.length, sl = (a, b) => { const o = {}; for (const k in K) o[k] = K[k].slice(a, b); return o };
  for (let n = 300; n < N - 1; n++) {
    const S = sl(n - 300, n), r = SIMPLE.read(S, null, 1e15); if (!r || !r.call) continue;
    const i = n - 1, d = r.call, en = K.c[i], risk = Math.abs(en - r.sl); if (!(risk > 0)) continue;
    const tr = SIMPLE.trail(K, { t: K.t[i], d, close: en, sl: r.sl, atr: r.atr }); if (!tr || !tr.done) continue;
    const c = S.c, j = c.length - 1, A = r.atr, e20 = ema(c, 20), e60 = ema(c, 60), e150 = ema(c, 150);
    const jst = new Date(K.t[i] + 9 * 36e5).getUTCHours();
    out.push({
      t: K.t[i], exitT: tr.at, d, ret: tr.ret - FEE, how: tr.how,
      agree: d > 0 ? r.buy : r.sell, against: d > 0 ? r.sell : r.buy,
      tech: r.signals.map(s => s.dir === d ? 1 : 0),             // which of the 6 techniques agreed
      rsi: rsi(c.slice(-120), 14), dist: (c[j] - e20[j]) / A * d, // how far price already ran from the 20MA, in its direction
      move: r.move * d, day: (c[j] - c[Math.max(0, j - 288)]) / A * d, // last 1h and last 24h move, in its direction
      atrp: A / en * 100, risk: risk / A, hour: jst, trendGap: (e60[j] - e150[j]) / A * d, chop: r.chop
    })
  }
  return out
}
/* take calls in time order; while in a trade the next calls are skipped (same as the card) */
function sim(C, keep) { let busy = 0; const T = []; for (const x of C) { if (x.t < busy) continue; if (keep && !keep(x)) continue; T.push(x); busy = x.exitT } return T }
function stats(T) { const n = T.length, w = T.filter(x => x.ret > 0).length, s = T.reduce((a, x) => a + x.ret, 0); return { n, win: n ? w / n : 0, sum: s, avg: n ? s / n : 0 } }
const pct = x => (x * 100).toFixed(1) + '%', line = s => `${s.n}回 勝率${Math.round(s.win * 100)}% 合計${pct(s.sum)}（1回平均${(s.avg * 100).toFixed(2)}%）`;

/* candidate filters: plain, one idea each */
const Q = (arr, q) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(q * (a.length - 1))] };
function candidates(train) {
  const f = [];
  const D = train.map(x => x.dist), R = train.map(x => x.atrp), M = train.map(x => x.move);
  for (const q of [.7, .8, .9]) { const v = Q(D, q); f.push([`20MAから離れすぎ（${v.toFixed(1)}ATR超）なら見送り`, x => x.dist <= v]) }
  for (const q of [.2, .3]) { const v = Q(R, q); f.push([`値動きが小さすぎる（ATR ${v.toFixed(2)}%未満）なら見送り`, x => x.atrp >= v]) }
  for (const q of [.8, .9]) { const v = Q(R, q); f.push([`値動きが荒すぎる（ATR ${v.toFixed(2)}%超）なら見送り`, x => x.atrp <= v]) }
  for (const q of [.8, .9]) { const v = Q(M, q); f.push([`直近1時間ですでに大きく動いた後（${v.toFixed(1)}ATR超）なら見送り`, x => x.move <= v]) }
  f.push(['LONGはRSI65超、SHORTはRSI35未満なら見送り（高値・安値づかみ）', x => x.d > 0 ? x.rsi <= 65 : x.rsi >= 35]);
  f.push(['LONGはRSI70超、SHORTはRSI30未満なら見送り', x => x.d > 0 ? x.rsi <= 70 : x.rsi >= 30]);
  f.push(['24時間の流れと逆なら見送り', x => x.day > 0]);
  f.push(['15分の流れが弱い（EMA差0.5ATR未満）なら見送り', x => x.trendGap >= .5]);
  f.push(['4つ以上そろったときだけ', x => x.agree >= 4]);
  f.push(['逆の合図が1つもないときだけ', x => x.against === 0]);
  f.push(['損切りが近すぎる（0.6ATR未満）なら見送り', x => x.risk >= .6]);
  f.push(['損切りが遠すぎる（2ATR超）なら見送り', x => x.risk <= 2]);
  for (const [k, nm] of [[0, 'グランビル'], [1, 'RSI'], [2, 'MACD'], [3, 'ピボット'], [4, 'ロウソク足']]) f.push([`${nm}が入っているときだけ`, x => x.tech[k] === 1]);
  for (const [a, b, nm] of [[9, 15, '9〜15時'], [16, 21, '16〜21時'], [22, 27, '22〜3時'], [4, 8, '4〜8時']]) f.push([`${nm}（日本時間）は見送り`, x => { const h = x.hour < a && b > 23 ? x.hour + 24 : x.hour; return !(h >= a && h <= b) }]);
  f.push(['LONGだけ', x => x.d > 0]); f.push(['SHORTだけ', x => x.d < 0]);
  return f
}

(async () => {
  const L = [], out = { live: {}, learn: {} };
  /* 1) since the start, on Hyperliquid */
  L.push('■ 答え合わせ（12/18〜今日、Hyperliquid 5分足、手数料込み）');
  const HLK = {};
  for (const coin of ['BTC', 'HYPE', 'ETH', 'SOL']) {
    HLK[coin] = await hl(coin);
    for (const mode of ['normal', 'more']) {
      const T = sim(calls(HLK[coin], mode)).filter(x => x.t >= START), s = stats(T);
      const lw = T.filter(x => x.d > 0), sh = T.filter(x => x.d < 0);
      L.push(`${coin} ${mode === 'more' ? '多め' : 'ふつう'}: ${line(s)} ｜ LONG ${line(stats(lw))} ｜ SHORT ${line(stats(sh))}`);
      out.live[coin + '_' + mode] = { ...s, trades: T.map(x => ({ t: x.t, d: x.d, ret: +x.ret.toFixed(5), how: x.how })) }
    }
  }
  /* 2) learn on ~180 days of Binance (BTC, ETH, SOL) */
  for (const mode of ['normal', 'more']) {
    L.push('', `■ 学習（${mode === 'more' ? '多め' : 'ふつう'}、BTC・ETH・SOL、約180日）`);
    let all = [];
    for (const sym of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']) { const K = await binance(sym, 180); const C = calls(K, mode); C.forEach(x => x.sym = sym); all.push(C) }
    const pre = all.map(C => C.filter(x => x.t < START)), cut = (() => { const ts = pre.flat().map(x => x.t).sort((a, b) => a - b); return ts[Math.floor(ts.length * 2 / 3)] })();
    const part = (C, a, b) => C.filter(x => x.t >= a && x.t < b);
    const evalF = (keep, a, b) => { const T = all.flatMap(C => sim(part(C, a, b), keep)); return stats(T) };
    const P = { train: [0, cut], check: [cut, START], live: [START, 1e15] };
    const base = Object.fromEntries(Object.entries(P).map(([k, [a, b]]) => [k, evalF(null, a, b)]));
    L.push(`今のルール: 前半 ${line(base.train)} ｜ 後半 ${line(base.check)} ｜ 12/18〜 ${line(base.live)}`);
    /* one filter at a time, then greedily stack the ones that help in both older periods */
    const cands = candidates(all.flat().filter(x => x.t < cut)), res = [];
    for (const [name, f] of cands) { const tr = evalF(f, ...P.train), ck = evalF(f, ...P.check), lv = evalF(f, ...P.live); res.push({ name, f, tr, ck, lv, gain: (tr.avg - base.train.avg) }) }
    res.sort((a, b) => b.tr.sum - a.tr.sum);
    L.push('1つずつ試した結果（前半の成績順、上位10）:');
    for (const r of res.slice(0, 10)) L.push(`  ${r.name}: 前半 ${pct(r.tr.sum)}（${r.tr.n}回） 後半 ${pct(r.ck.sum)}（${r.ck.n}回） 12/18〜 ${pct(r.lv.sum)}（${r.lv.n}回）`);
    let chosen = [], cur = base;
    for (const r of res) {
      if (!(r.tr.sum > base.train.sum && r.ck.sum > base.check.sum)) continue;
      const fs_ = [...chosen.map(c => c.f), r.f], keep = x => fs_.every(g => g(x));
      const tr = evalF(keep, ...P.train), ck = evalF(keep, ...P.check);
      if (tr.sum > cur.train.sum && ck.sum > cur.check.sum && tr.n >= 30 && ck.n >= 15) { chosen.push(r); cur = { train: tr, check: ck, live: evalF(keep, ...P.live) } }
      if (chosen.length >= 3) break
    }
    L.push(chosen.length ? `前半・後半どちらでも良くなった組み合わせ: ${chosen.map(c => c.name).join(' ＋ ')}` : '前半・後半どちらでも良くなるものは見つからなかった');
    if (chosen.length) L.push(`  → 前半 ${line(cur.train)} ｜ 後半 ${line(cur.check)} ｜ 12/18〜（学習に使ってない） ${line(cur.live)}`);
    out.learn[mode] = { base, chosen: chosen.map(c => c.name), after: cur, top: res.slice(0, 10).map(r => ({ name: r.name, train: r.tr, check: r.ck, live: r.lv })) };
    /* the same filters on Hyperliquid since Dec 18, incl. HYPE */
    if (chosen.length) {
      const keep = x => chosen.every(c => c.f(x));
      for (const coin of ['BTC', 'HYPE', 'ETH', 'SOL']) { const C = calls(HLK[coin], mode), a = stats(sim(C).filter(x => x.t >= START)), b = stats(sim(C, keep).filter(x => x.t >= START)); L.push(`  HL ${coin} 12/18〜: 今 ${line(a)} → 変更後 ${line(b)}`) }
    }
  }
  fs.writeFileSync('research/learn.txt', L.join('\n')); fs.writeFileSync('research/learn.json', JSON.stringify(out)); console.log(L.join('\n'))
})();
