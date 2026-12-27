/* BTC only, about 3 trades a day: three kinds of rules not tried before.
   Binance BTCUSDT 5m, last ~2 years. Settings chosen on the older 2/3, judged on the newest 1/3 (not used to choose).
   Fees: 0.21% round trip (Liquid, market orders) and, for reference, 0.09% (Hyperliquid direct, market orders).
   Returns are per trade at 1x; the monthly figure compounds all trades in that month at 1x. */
const fs = require('fs'); const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAYS = 730;
async function k5(sym) { const K = { t: [], o: [], h: [], l: [], c: [] }; let t = Date.now() - DAYS * 864e5;
  while (t < Date.now() - 3e5) { let r; for (let a = 0; a < 5; a++) { try { r = await (await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&startTime=${t}&limit=1000`)).json(); break } catch (e) { await sleep(2000) } }
    if (!Array.isArray(r) || !r.length) break; for (const x of r) { K.t.push(+x[0]); K.o.push(+x[1]); K.h.push(+x[2]); K.l.push(+x[3]); K.c.push(+x[4]) } t = +r[r.length - 1][0] + 3e5; await sleep(80) } return K }
function agg(K, m) { const o = { t: [], o: [], h: [], l: [], c: [] }; for (let i = 0; i < K.c.length; i++) { if (K.t[i] % (m * 3e5) === 0 || !o.t.length) { o.t.push(K.t[i]); o.o.push(K.o[i]); o.h.push(K.h[i]); o.l.push(K.l[i]); o.c.push(K.c[i]) } else { const j = o.t.length - 1; o.h[j] = Math.max(o.h[j], K.h[i]); o.l[j] = Math.min(o.l[j], K.l[i]); o.c[j] = K.c[i] } } return o }
const ema = (c, n) => { const o = new Array(c.length), k = 2 / (n + 1); let e = c[0]; for (let i = 0; i < c.length; i++) { e = i ? c[i] * k + e * (1 - k) : c[i]; o[i] = e } return o };
function atrA(K, n) { const o = new Array(K.c.length).fill(0); let a = 0; for (let i = 1; i < K.c.length; i++) { const tr = Math.max(K.h[i] - K.l[i], Math.abs(K.h[i] - K.c[i - 1]), Math.abs(K.l[i] - K.c[i - 1])); a = i < n ? (a * (i - 1) + tr) / i : (a * (n - 1) + tr) / n; o[i] = a } return o }
function rsiA(c, n) { const o = new Array(c.length).fill(50); let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0); if (i <= n) { g += u / n; l += w / n } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + w) / n } if (i >= n) o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l) } return o }

/* walk a trade forward bar by bar: stop / target / time; returns gross return and exit index (stop is checked first = pessimistic) */
function walk(K, i, d, en, stop, tgt, maxBars, trail) { let best = en; for (let j = i + 1; j < K.c.length && j <= i + maxBars; j++) {
    if (d > 0 ? K.l[j] <= stop : K.h[j] >= stop) return { ret: d * (stop - en) / en, j };
    if (tgt && (d > 0 ? K.h[j] >= tgt : K.l[j] <= tgt)) return { ret: d * (tgt - en) / en, j };
    if (trail) { best = d > 0 ? Math.max(best, K.h[j]) : Math.min(best, K.l[j]); stop = d > 0 ? Math.max(stop, best - trail) : Math.min(stop, best + trail) }
    if (j === i + maxBars) return { ret: d * (K.c[j] - en) / en, j } } return null }

/* 1) session opening-range breakout: Tokyo 00:00 UTC, London 07:00, New York 13:30 */
function orb(K, [rangeMin, tgtMult, holdH]) { const T = [], SES = [0, 7 * 60, 13 * 60 + 30];
  for (let i = 0; i < K.c.length; i++) { const m = Math.floor(K.t[i] / 6e4) % 1440; if (!SES.includes(m)) continue;
    const nR = rangeMin / 5, end = i + nR; if (end + 2 >= K.c.length) break; let hi = -1e18, lo = 1e18; for (let k = i; k < end; k++) { hi = Math.max(hi, K.h[k]); lo = Math.min(lo, K.l[k]) } const w = hi - lo; if (!(w > 0)) continue;
    for (let k = end; k < i + holdH * 12; k++) { if (k >= K.c.length - 1) break; const d = K.c[k] > hi ? 1 : K.c[k] < lo ? -1 : 0; if (!d) continue;
      const en = K.c[k], stop = d > 0 ? lo : hi, tgt = en + d * tgtMult * w, r = walk(K, k, d, en, stop, tgt, i + holdH * 12 - k); if (r) T.push({ t: K.t[k], ret: r.ret }); break } }
  return T }
/* 2) mean reversion on 15m: close outside the k-sigma band with RSI stretched → back to the middle; stop s×ATR; max 6h */
function mr(K15, [k, rs, s]) { const T = [], c = K15.c, A = atrA(K15, 14), R = rsiA(c, 14); let busy = 0;
  for (let i = 20; i < c.length - 1; i++) { if (i < busy) continue; let m = 0, v = 0; for (let q = i - 19; q <= i; q++) m += c[q]; m /= 20; for (let q = i - 19; q <= i; q++) v += (c[q] - m) ** 2; const sd = Math.sqrt(v / 20);
    const d = c[i] < m - k * sd && R[i] < rs ? 1 : c[i] > m + k * sd && R[i] > 100 - rs ? -1 : 0; if (!d) continue;
    const en = c[i], r = walk(K15, i, d, en, en - d * s * A[i], m, 24); if (r) { T.push({ t: K15.t[i], ret: r.ret }); busy = r.j + 1 } } return T }
/* 3) 15m breakout of the last N bars, only with the EMA200 (≈2 days) trend; trailing stop t×ATR; max 12h */
function brk(K15, [N, tr]) { const T = [], c = K15.c, A = atrA(K15, 14), E = ema(c, 200); let busy = 0;
  for (let i = Math.max(N, 200); i < c.length - 1; i++) { if (i < busy) continue; let hi = -1e18, lo = 1e18; for (let q = i - N; q < i; q++) { hi = Math.max(hi, K15.h[q]); lo = Math.min(lo, K15.l[q]) }
    const d = c[i] > hi && c[i] > E[i] ? 1 : c[i] < lo && c[i] < E[i] ? -1 : 0; if (!d) continue;
    const en = c[i], r = walk(K15, i, d, en, en - d * tr * A[i], null, 48, tr * A[i]); if (r) { T.push({ t: K15.t[i], ret: r.ret }); busy = r.j + 1 } } return T }

function stats(T, a, b, fee) { const X = T.filter(x => x.t >= a && x.t < b), n = X.length, days = (b - a) / 864e5; if (!n) return { n: 0 };
  const net = X.map(x => x.ret - fee), w = net.filter(x => x > 0).length, avg = net.reduce((p, x) => p + x, 0) / n;
  const months = {}; let eq = 1, peak = 1, dd = 0; for (let k = 0; k < n; k++) { eq *= 1 + net[k]; peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak); const mo = new Date(X[k].t).toISOString().slice(0, 7); months[mo] = (months[mo] || 1) * (1 + net[k]) }
  const mv = Object.values(months).map(x => x - 1), best = Math.max(...mv), worst = Math.min(...mv), up = mv.filter(x => x > 0).length;
  return { n, perDay: n / days, win: w / n, avg, month: Math.pow(eq, 30 / days) - 1, dd, best, worst, upMonths: up + '/' + mv.length } }
const pc = (x, d = 1) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const fmt = s => s.n ? `${s.n}回（1日${s.perDay.toFixed(1)}回） 勝率${Math.round(s.win * 100)}% 1回平均${pc(s.avg, 3)} 月平均${pc(s.month)} 最大下落${pc(-s.dd, 0)} プラスの月${s.upMonths}` : '0回';

(async () => { const K = await k5('BTCUSDT'), K15 = agg(K, 3), t0 = K.t[0], t1 = K.t[K.t.length - 1], cut = t0 + (t1 - t0) * 2 / 3, L = [];
  L.push(`BTC 5分足 ${new Date(t0).toISOString().slice(0, 10)}〜${new Date(t1).toISOString().slice(0, 10)}。前半＝〜${new Date(cut).toISOString().slice(0, 10)}（設定を決める）、後半＝それ以降（答え合わせ）`);
  const FAM = { '時間帯ブレイク（東京・ロンドン・NYの開始直後の値幅）': [orb, K, [[15, 1], [15, 2], [30, 1], [30, 2], [30, 3], [60, 1], [60, 2]].flatMap(([a, b]) => [[a, b, 4], [a, b, 6]])],
    '行き過ぎ戻り（15分足ボリンジャー）': [mr, K15, [2, 2.5, 3].flatMap(k => [30, 35, 40].flatMap(rs => [1, 1.5, 2].map(s => [k, rs, s])))],
    '15分足ブレイク（2日の流れに合わせる）': [brk, K15, [16, 32, 48, 96].flatMap(N => [1, 1.5, 2, 3].map(tr => [N, tr]))] };
  const J = {};
  for (const fee of [.0021, .0009]) { L.push('', `===== 手数料 往復${(fee * 100).toFixed(2)}%${fee > .001 ? '（Liquidで成行）' : '（Hyperliquid直接・成行、参考）'} =====`);
    for (const [name, [fn, D, grid]] of Object.entries(FAM)) { let best = null;
      for (const g of grid) { const T = fn(D, g), tr = stats(T, t0, cut, fee); if (!tr.n || tr.perDay < 1.5 || tr.perDay > 6) continue; if (!best || tr.avg > best.tr.avg) best = { g, T, tr } }
      if (!best) { L.push(`■ ${name}: 1日1.5〜6回になる設定がなかった`); continue }
      const te = stats(best.T, cut, t1 + 1, fee);
      L.push(`■ ${name} 設定${best.g.join('/')}`, `  前半: ${fmt(best.tr)}`, `  後半（未使用）: ${fmt(te)}`, `  後半の一番良い月 ${pc(te.best)} ／ 一番悪い月 ${pc(te.worst)}`);
      J[name + '_' + fee] = { setting: best.g, train: best.tr, test: te } } }
  fs.writeFileSync('research/btc3.txt', L.join('\n')); fs.writeFileSync('research/btc3.json', JSON.stringify(J)); console.log(L.join('\n')) })();
