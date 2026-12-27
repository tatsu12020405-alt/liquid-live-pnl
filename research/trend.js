/* A different approach: ride bigger moves (hours to days) so the fee is small next to the move.
   Standard trend-following rules on 1h bars, BTC / ETH / SOL, Binance, 2019-07 → now.
   Settings are chosen on 2019-07…2023-12 (train) and then judged on 2024-01…now (test), untouched.
   Fee 0.21% per round trip (Liquid market orders). Funding is not modelled (it usually costs longs a little).
   Results are at 1x: with leverage L, gains AND drawdowns scale by about L (and liquidation comes first). */
const fs = require('fs'); const sleep = ms => new Promise(r => setTimeout(r, ms));
const FEE = .0021, SPLIT = Date.parse('2024-01-01T00:00:00Z'), FROM = Date.parse('2019-07-01T00:00:00Z');
async function k1h(sym) {
  const K = { t: [], o: [], h: [], l: [], c: [] }; let t = FROM;
  while (t < Date.now() - 36e5) {
    let r; for (let a = 0; a < 5; a++) { try { r = await (await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=1h&startTime=${t}&limit=1000`)).json(); break } catch (e) { await sleep(2000) } }
    if (!Array.isArray(r) || !r.length) break;
    for (const x of r) { K.t.push(+x[0]); K.o.push(+x[1]); K.h.push(+x[2]); K.l.push(+x[3]); K.c.push(+x[4]) }
    t = +r[r.length - 1][0] + 36e5; await sleep(100)
  } return K
}
const ema = (c, n) => { const o = new Array(c.length), k = 2 / (n + 1); let e = c[0]; for (let i = 0; i < c.length; i++) { e = i ? c[i] * k + e * (1 - k) : c[i]; o[i] = e } return o };
function atrA(K, n) { const o = new Array(K.c.length).fill(0); let a = 0; for (let i = 1; i < K.c.length; i++) { const tr = Math.max(K.h[i] - K.l[i], Math.abs(K.h[i] - K.c[i - 1]), Math.abs(K.l[i] - K.c[i - 1])); a = i < n ? (a * (i - 1) + tr) / i : (a * (n - 1) + tr) / n; o[i] = a } return o }

/* position per bar (+1 long, -1 short, 0 flat), decided on the close of bar i, held over bar i+1 */
const RULES = {
  /* breakout of the last N hours' high/low, exit on the M-hour opposite extreme (turtle style) */
  donchian: (K, [N, M]) => { const P = new Array(K.c.length).fill(0); let pos = 0;
    for (let i = N; i < K.c.length; i++) { let hi = -1e18, lo = 1e18, ex_h = -1e18, ex_l = 1e18;
      for (let k = i - N; k < i; k++) { hi = Math.max(hi, K.h[k]); lo = Math.min(lo, K.l[k]) } for (let k = i - M; k < i; k++) { ex_h = Math.max(ex_h, K.h[k]); ex_l = Math.min(ex_l, K.l[k]) }
      if (pos > 0 && K.c[i] < ex_l) pos = 0; if (pos < 0 && K.c[i] > ex_h) pos = 0;
      if (K.c[i] > hi) pos = 1; else if (K.c[i] < lo) pos = -1; P[i] = pos } return P },
  /* fast/slow EMA: long above, short below */
  ema: (K, [F, S]) => { const f = ema(K.c, F), s = ema(K.c, S); return K.c.map((_, i) => i < S ? 0 : f[i] > s[i] ? 1 : -1) },
  /* sign of the last N hours' return, re-checked every R hours */
  mom: (K, [N, R]) => { const P = new Array(K.c.length).fill(0); let pos = 0; for (let i = N; i < K.c.length; i++) { if (i % R === 0) pos = K.c[i] > K.c[i - N] ? 1 : -1; P[i] = pos } return P },
  /* EMA trend + only long when above, flat otherwise (no shorts) */
  emaLong: (K, [F, S]) => { const f = ema(K.c, F), s = ema(K.c, S); return K.c.map((_, i) => i < S ? 0 : f[i] > s[i] ? 1 : 0) }
};
const GRID = { donchian: [[24, 12], [48, 24], [96, 48], [168, 72], [336, 168], [480, 240]], ema: [[12, 48], [24, 96], [50, 200], [100, 400], [200, 800]], mom: [[24, 24], [72, 24], [168, 24], [336, 24], [720, 24]], emaLong: [[24, 96], [50, 200], [100, 400], [200, 800]] };

function run(K, P, a, b) { let eq = 1, peak = 1, dd = 0, trades = 0, wins = 0, cur = 0, open = 1; const yr = {};
  for (let i = 0; i < K.c.length - 1; i++) { if (K.t[i] < a || K.t[i] >= b) continue; const p = P[i];
    if (p !== cur) { if (cur !== 0) { trades++; if (eq > open) wins++ } eq *= 1 - FEE / 2 * Math.abs(p - cur); cur = p; open = eq }
    const r = K.c[i + 1] / K.c[i] - 1; eq *= 1 + cur * r; peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak);
    const y = new Date(K.t[i]).getUTCFullYear(); yr[y] = yr[y] || { s: eq / (1 + cur * r) }; yr[y].e = eq }
  const years = (Math.min(b, K.t[K.t.length - 1]) - Math.max(a, K.t[0])) / (365.25 * 864e5);
  return { ret: eq - 1, cagr: Math.pow(eq, 1 / years) - 1, dd, trades, win: trades ? wins / trades : 0, perYear: Object.fromEntries(Object.entries(yr).map(([y, v]) => [y, v.e / v.s - 1])) } }
const pc = x => (x >= 0 ? '+' : '') + (x * 100).toFixed(0) + '%';

(async () => { const L = [], J = {}; const syms = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'], DATA = {};
  for (const s of syms) DATA[s] = await k1h(s);
  L.push(`データ: ${syms.map(s => s + ' ' + new Date(DATA[s].t[0]).toISOString().slice(0, 10) + '〜' + new Date(DATA[s].t.at(-1)).toISOString().slice(0, 10)).join(' / ')}`);
  /* buy and hold, for comparison */
  for (const s of syms) { const P = DATA[s].c.map(() => 1), tr = run(DATA[s], P, 0, SPLIT), te = run(DATA[s], P, SPLIT, 1e15); L.push(`買って放置 ${s}: 前半 年${pc(tr.cagr)} 最大下落${pc(-tr.dd)} ｜ 後半 年${pc(te.cagr)} 最大下落${pc(-te.dd)}`) }
  L.push('');
  /* pick each rule's best setting on train (average yearly return across the 3 coins), then show test as it is */
  for (const name of Object.keys(RULES)) { let best = null;
    for (const g of GRID[name]) { const tr = syms.map(s => run(DATA[s], RULES[name](DATA[s], g), 0, SPLIT)); const sc = tr.reduce((a, x) => a + x.cagr, 0) / 3; if (!best || sc > best.sc) best = { g, sc, tr } }
    const te = syms.map(s => run(DATA[s], RULES[name](DATA[s], best.g), SPLIT, 1e15));
    L.push(`■ ${name} ${best.g.join('/')}時間（前半で一番良かった設定）`);
    syms.forEach((s, k) => { const a = best.tr[k], b = te[k];
      L.push(`  ${s}: 前半 年${pc(a.cagr)} 最大下落${pc(-a.dd)} ${a.trades}回 勝率${Math.round(a.win * 100)}% ｜ 後半（未使用） 年${pc(b.cagr)} 最大下落${pc(-b.dd)} ${b.trades}回 勝率${Math.round(b.win * 100)}% ｜ 年ごと ${Object.entries(b.perYear).map(([y, v]) => y + ':' + pc(v)).join(' ')}`) });
    J[name] = { setting: best.g, train: best.tr, test: te }
  }
  fs.writeFileSync('research/trend.txt', L.join('\n')); fs.writeFileSync('research/trend.json', JSON.stringify(J)); console.log(L.join('\n'))
})();
