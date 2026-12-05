/* BTC 5m direction model core — no DOM, runs in browser and node.
   Features: returns, volatility, RSI, MACD, Bollinger, Stochastic, ATR, EMA distance,
   volume / taker-flow, candle shape, time of day, daily range position.
   Models: logistic regression, small MLP, gradient-boosted trees (histogram). */
(function (G) {
  'use strict';
  const NAMES = ['r1','r2','r3','r6','r12','r24','r48','r96','vol12','volRatio','rsi14','rsi6',
    'macd','macdSig','macdHist','macdHistΔ','bb%B','bbWidth','stochK','stochD','atr','dEma20','dEma50','dEma200','ema20Slope',
    'volZ','taker','taker6','body','upWick','loWick','rangeAtr','hourSin','hourCos','dowSin','dowCos','dayPos','z48','r288',
    'rsi15m','rsi1h','macd15mHist','macd1hHist','ema1hSlope','tradesZ','ethR1','ethR3','ethR12','btcEthSpread','ethLead','granvilleBuy','granvilleSell','rsiDivergence','rsiSignal'];
  const F = NAMES.length, WARM = 300;
  const TIME_F = [32, 33, 34, 35];

  function ema(a, n) { const k = 2 / (n + 1), o = new Float64Array(a.length); let e = a[0]; for (let i = 0; i < a.length; i++) { e = i ? a[i] * k + e * (1 - k) : a[i]; o[i] = e } return o }
  function rollMeanStd(a, n) {
    const m = new Float64Array(a.length), s = new Float64Array(a.length); let S = 0, Q = 0;
    for (let i = 0; i < a.length; i++) { S += a[i]; Q += a[i] * a[i]; if (i >= n) { S -= a[i - n]; Q -= a[i - n] * a[i - n] }
      const k = Math.min(i + 1, n), mu = S / k; m[i] = mu; s[i] = Math.sqrt(Math.max(0, Q / k - mu * mu)) } return [m, s]
  }
  function rollMinMax(lo, hi, n) {
    const mn = new Float64Array(lo.length), mx = new Float64Array(hi.length), dq1 = [], dq2 = [];
    for (let i = 0; i < lo.length; i++) {
      while (dq1.length && lo[dq1[dq1.length - 1]] >= lo[i]) dq1.pop(); dq1.push(i); if (dq1[0] <= i - n) dq1.shift();
      while (dq2.length && hi[dq2[dq2.length - 1]] <= hi[i]) dq2.pop(); dq2.push(i); if (dq2[0] <= i - n) dq2.shift();
      mn[i] = lo[dq1[0]]; mx[i] = hi[dq2[0]];
    } return [mn, mx]
  }
  function rsi(c, n) {
    const o = new Float64Array(c.length); let ag = 0, al = 0;
    for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      if (i <= n) { ag += g / n; al += l / n } else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n }
      o[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al) } return o
  }

  /* ---------- Granville's 8 rules (SMA48 ≈ 4h on 5m bars) and RSI techniques ----------
     gb: buy rule 1-4 (0 = none), gs: sell rule 5-8, div: +1 bullish / -1 bearish divergence, +2/-2 hidden (trend-continuation),
     rx: RSI events  +1 back above 30, -1 back below 70, +2 crosses up 50, -2 crosses down 50 */
  function rules(K) {
    const n = K.c.length, c = K.c, h = K.h, l = K.l, MA = new Float64Array(n), gb = new Uint8Array(n), gs = new Uint8Array(n), div = new Int8Array(n), rx = new Int8Array(n);
    let S = 0; for (let i = 0; i < n; i++) { S += c[i]; if (i >= 48) S -= c[i - 48]; MA[i] = S / Math.min(i + 1, 48) }
    const atr = new Float64Array(n); for (let i = 0; i < n; i++) { const tr = i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[i] - l[i]; atr[i] = i < 14 ? tr : (atr[i - 1] * 13 + tr) / 14 }
    const r = rsi(c, 14);
    for (let i = 60; i < n; i++) {
      const sl = (MA[i] - MA[i - 6]) / (atr[i] || 1e-9), d = (c[i] - MA[i]) / (atr[i] || 1e-9), up = sl > .05, dn = sl < -.05, flat = !up && !dn;
      const crossUp = c[i - 1] < MA[i - 1] && c[i] > MA[i], crossDn = c[i - 1] > MA[i - 1] && c[i] < MA[i];
      let wasAbove = false, wasBelow = false; for (let j = i - 12; j < i - 1; j++) { if (c[j] > MA[j]) wasAbove = true; else wasBelow = true }
      let touchLo = false, touchHi = false; for (let j = i - 3; j <= i; j++) { if (l[j] - MA[j] < .3 * atr[j] && l[j] > MA[j] - .1 * atr[j]) touchLo = true; if (MA[j] - h[j] < .3 * atr[j] && h[j] < MA[j] + .1 * atr[j]) touchHi = true }
      /* buy */
      if (crossUp && (flat || up) && (MA[i - 6] - MA[i - 24]) <= 0) gb[i] = 1;            /* ① MA turns flat/up after a fall, price breaks above */
      else if (up && c[i] < MA[i] && wasAbove && d > -1.2) gb[i] = 2;                      /* ② rising MA, price dips below briefly */
      else if (up && touchLo && c[i] > MA[i] && c[i] > c[i - 1]) gb[i] = 3;                 /* ③ rising MA, price pulls back to it and bounces */
      else if (dn && d < -6) gb[i] = 4;                                                  /* ④ falling MA, price stretched far below → rebound */
      /* sell */
      if (crossDn && (flat || dn) && (MA[i - 6] - MA[i - 24]) >= 0) gs[i] = 5;             /* ⑤ MA turns flat/down after a rise, price breaks below */
      else if (dn && c[i] > MA[i] && wasBelow && d < 1.2) gs[i] = 6;                       /* ⑥ falling MA, price pops above briefly */
      else if (dn && touchHi && c[i] < MA[i] && c[i] < c[i - 1]) gs[i] = 7;                 /* ⑦ falling MA, price rallies to it and fails */
      else if (up && d > 6) gs[i] = 8;                                                   /* ⑧ rising MA, price stretched far above → pullback */
      /* RSI: divergence between the last 12 bars and the 12-36 bars before */
      let a1 = i - 11, b1 = i - 35, lo1 = a1, lo0 = b1, hi1 = a1, hi0 = b1;
      for (let j = a1; j <= i; j++) { if (c[j] < c[lo1]) lo1 = j; if (c[j] > c[hi1]) hi1 = j }
      for (let j = b1; j < a1; j++) { if (c[j] < c[lo0]) lo0 = j; if (c[j] > c[hi0]) hi0 = j }
      if (c[lo1] < c[lo0] && r[lo1] > r[lo0] + 3 && r[lo0] < 40) div[i] = 1;               /* price lower low, RSI higher low */
      else if (c[hi1] > c[hi0] && r[hi1] < r[hi0] - 3 && r[hi0] > 60) div[i] = -1;         /* price higher high, RSI lower high */
      else if (c[lo1] > c[lo0] && r[lo1] < r[lo0] - 3 && sl > 0) div[i] = 2;               /* hidden bullish: higher low in price, lower low in RSI */
      else if (c[hi1] < c[hi0] && r[hi1] > r[hi0] + 3 && sl < 0) div[i] = -2;              /* hidden bearish */
      if (r[i - 1] < 30 && r[i] >= 30) rx[i] = 1; else if (r[i - 1] > 70 && r[i] <= 70) rx[i] = -1;
      else if (r[i - 1] < 50 && r[i] >= 50) rx[i] = 2; else if (r[i - 1] > 50 && r[i] <= 50) rx[i] = -2;
    }
    return { gb, gs, div, rx, MA, rsi: r };
  }

  /* K = {t,o,h,l,c,v,tb} arrays (tb = taker-buy volume; may be null) → feature matrix row-major Float32 */
  function features(K, from) {
    const n = K.c.length, c = K.c, o = K.o, h = K.h, l = K.l, v = K.v, tb = K.tb;
    from = Math.max(WARM, from || 0);
    const lr = new Float64Array(n); for (let i = 1; i < n; i++) lr[i] = Math.log(c[i] / c[i - 1]);
    const [, sd12] = rollMeanStd(lr, 12), [, sd48] = rollMeanStd(lr, 48);
    const r14 = rsi(c, 14), r6 = rsi(c, 6);
    const e12 = ema(c, 12), e26 = ema(c, 26), mac = new Float64Array(n); for (let i = 0; i < n; i++) mac[i] = e12[i] - e26[i];
    const sig = ema(mac, 9);
    const [m20, s20] = rollMeanStd(c, 20), [m48, s48] = rollMeanStd(c, 48);
    const [mn14, mx14] = rollMinMax(l, h, 14), [mn288, mx288] = rollMinMax(l, h, 288);
    const sk = new Float64Array(n); for (let i = 0; i < n; i++) sk[i] = (c[i] - mn14[i]) / ((mx14[i] - mn14[i]) || 1e-9);
    const [skd] = rollMeanStd(sk, 3);
    const tr = new Float64Array(n), atr = new Float64Array(n);
    for (let i = 0; i < n; i++) { tr[i] = i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[i] - l[i]; atr[i] = i < 14 ? tr[i] : (atr[i - 1] * 13 + tr[i]) / 14 }
    const E20 = ema(c, 20), E50 = ema(c, 50), E200 = ema(c, 200);
    const [vm48] = rollMeanStd(v, 48);
    const tk = new Float64Array(n); for (let i = 0; i < n; i++) tk[i] = tb ? (v[i] > 0 ? tb[i] / v[i] : .5) : .5;
    const [tk6] = rollMeanStd(tk, 6);
    /* higher timeframes built from 5m: 15m≈×3, 1h≈×12 */
    const r42 = rsi(c, 42), r168 = rsi(c, 168);
    const m15 = new Float64Array(n), m1h = new Float64Array(n); { const a = ema(c, 36), b = ema(c, 78), d = ema(c, 144), e = ema(c, 312); for (let i = 0; i < n; i++) { m15[i] = a[i] - b[i]; m1h[i] = d[i] - e[i] } }
    const s15 = ema(m15, 27), s1h = ema(m1h, 108), E144 = ema(c, 144);
    const nt = K.n || null, ntl = new Float64Array(n); if (nt) for (let i = 0; i < n; i++) ntl[i] = Math.log((nt[i] || 0) + 1); const [ntm] = rollMeanStd(ntl, 48);
    const ec = K.e || null, RU = rules(K);
    const rows = Math.max(0, n - from), X = new Float32Array(rows * F);
    const R = (i, k) => i - k >= 0 ? Math.log(c[i] / c[i - k]) : 0;
    for (let i = from, r = 0; i < n; i++, r++) {
      const b = r * F, rng = (h[i] - l[i]) || 1e-9, d = new Date(K.t[i]), hr = (d.getUTCHours() + d.getUTCMinutes() / 60) / 24 * 2 * Math.PI, dw = d.getUTCDay() / 7 * 2 * Math.PI;
      X[b] = lr[i] * 100; X[b + 1] = R(i, 2) * 100; X[b + 2] = R(i, 3) * 100; X[b + 3] = R(i, 6) * 100; X[b + 4] = R(i, 12) * 100; X[b + 5] = R(i, 24) * 100; X[b + 6] = R(i, 48) * 100; X[b + 7] = R(i, 96) * 100;
      X[b + 8] = Math.log(sd12[i] + 1e-6); X[b + 9] = sd12[i] / (sd48[i] || 1e-9);
      X[b + 10] = r14[i] / 100 - .5; X[b + 11] = r6[i] / 100 - .5;
      X[b + 12] = mac[i] / c[i] * 1000; X[b + 13] = sig[i] / c[i] * 1000; X[b + 14] = (mac[i] - sig[i]) / c[i] * 1000; X[b + 15] = ((mac[i] - sig[i]) - (mac[i - 1] - sig[i - 1])) / c[i] * 1000;
      X[b + 16] = (c[i] - (m20[i] - 2 * s20[i])) / ((4 * s20[i]) || 1e-9) - .5; X[b + 17] = 4 * s20[i] / c[i] * 100;
      X[b + 18] = sk[i] - .5; X[b + 19] = skd[i] - .5; X[b + 20] = atr[i] / c[i] * 100;
      X[b + 21] = (c[i] / E20[i] - 1) * 100; X[b + 22] = (c[i] / E50[i] - 1) * 100; X[b + 23] = (c[i] / E200[i] - 1) * 100; X[b + 24] = (E20[i] / E20[i - 3] - 1) * 100;
      X[b + 25] = Math.log((v[i] + 1e-9) / (vm48[i] + 1e-9)); X[b + 26] = tk[i] - .5; X[b + 27] = tk6[i] - .5;
      X[b + 28] = (c[i] - o[i]) / rng; X[b + 29] = (h[i] - Math.max(o[i], c[i])) / rng; X[b + 30] = (Math.min(o[i], c[i]) - l[i]) / rng; X[b + 31] = rng / (atr[i] || 1e-9);
      X[b + 32] = Math.sin(hr); X[b + 33] = Math.cos(hr); X[b + 34] = Math.sin(dw); X[b + 35] = Math.cos(dw);
      X[b + 36] = (c[i] - mn288[i]) / ((mx288[i] - mn288[i]) || 1e-9) - .5; X[b + 37] = (c[i] - m48[i]) / (s48[i] || 1e-9); X[b + 38] = R(i, 288) * 100;
      X[b + 39] = r42[i] / 100 - .5; X[b + 40] = r168[i] / 100 - .5; X[b + 41] = (m15[i] - s15[i]) / c[i] * 1000; X[b + 42] = (m1h[i] - s1h[i]) / c[i] * 1000; X[b + 43] = (E144[i] / E144[i - 12] - 1) * 100;
      X[b + 44] = nt ? ntl[i] - ntm[i] : 0;
      if (ec && ec[i] > 0 && ec[i - 1] > 0 && ec[i - 3] > 0 && ec[i - 12] > 0) { const e1 = Math.log(ec[i] / ec[i - 1]) * 100, e12 = Math.log(ec[i] / ec[i - 12]) * 100;
        X[b + 45] = e1; X[b + 46] = Math.log(ec[i] / ec[i - 3]) * 100; X[b + 47] = e12; X[b + 48] = X[b + 4] - e12; X[b + 49] = e1 - X[b] }
      X[b + 50] = RU.gb[i] ? 1 : 0; X[b + 51] = RU.gs[i] ? 1 : 0; X[b + 52] = RU.div[i] === 1 ? 1 : RU.div[i] === -1 ? -1 : RU.div[i] === 2 ? .5 : RU.div[i] === -2 ? -.5 : 0; X[b + 53] = RU.rx[i] === 1 ? 1 : RU.rx[i] === -1 ? -1 : RU.rx[i] === 2 ? .5 : RU.rx[i] === -2 ? -.5 : 0;
    }
    return { X, rows, from, F };
  }
  /* label for row i (bar from+i): next bar closes higher than this bar's close */
  function labels(K, from, h) {
    h = h || 1; const n = K.c.length, rows = n - from, y = new Uint8Array(rows), ret = new Float32Array(rows);
    for (let r = 0; r < rows; r++) { const i = from + r; if (i + h < n) { ret[r] = Math.log(K.c[i + h] / K.c[i]); y[r] = ret[r] > 0 ? 1 : 0 } else { ret[r] = NaN } }
    return { y, ret };
  }

  /* triple-barrier labels for a trade plan: entry at close i, take-profit tp·ATR, stop sl·ATR, give up after maxBars.
     y=1 when take-profit is hit first; ret = realised trade return (fraction, before fees). Touching both in one bar counts as a loss. */
  function barrierLabels(K, from, side, tp, sl, maxBars) {
    const n = K.c.length, rows = n - from, y = new Uint8Array(rows), ret = new Float32Array(rows), c = K.c, h = K.h, l = K.l;
    const atr = new Float64Array(n); for (let i = 0; i < n; i++) { const tr = i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[i] - l[i]; atr[i] = i < 14 ? tr : (atr[i - 1] * 13 + tr) / 14 }
    for (let r = 0; r < rows; r++) { const i = from + r; if (i + maxBars >= n) { ret[r] = NaN; continue }
      const up = side > 0 ? c[i] + tp * atr[i] : c[i] + sl * atr[i], dn = side > 0 ? c[i] - sl * atr[i] : c[i] - tp * atr[i];
      let out = null;
      for (let j = i + 1; j <= i + maxBars; j++) { const hu = h[j] >= up, hd = l[j] <= dn;
        if (hu && hd) { out = -sl * atr[i] / c[i]; break }
        if (hu) { out = side > 0 ? tp * atr[i] / c[i] : -sl * atr[i] / c[i]; break }
        if (hd) { out = side > 0 ? -sl * atr[i] / c[i] : tp * atr[i] / c[i]; break } }
      if (out === null) out = side * Math.log(c[i + maxBars] / c[i]);
      ret[r] = out; y[r] = out > 0 && Math.abs(out - tp * atr[i] / c[i]) < 1e-12 ? 1 : 0 }
    return { y, ret, atr };
  }

  /* ---------- scaling ---------- */
  function fitScaler(X, idx, cols) {
    const mu = new Float64Array(F), sd = new Float64Array(F);
    for (const f of cols) { let s = 0, q = 0; for (const i of idx) { const x = X[i * F + f]; s += x; q += x * x } const m = s / idx.length; mu[f] = m; sd[f] = Math.sqrt(Math.max(1e-12, q / idx.length - m * m)) }
    return { mu, sd, cols };
  }
  function rowVec(X, i, sc, out) { const c = sc.cols; for (let k = 0; k < c.length; k++) { const f = c[k]; let z = (X[i * F + f] - sc.mu[f]) / sc.sd[f]; out[k] = z > 5 ? 5 : z < -5 ? -5 : z } return out }
  const sigm = z => 1 / (1 + Math.exp(-z));

  /* ---------- logistic regression (Adam) ---------- */
  function trainLR(X, y, idx, sc, opt) {
    const d = sc.cols.length, w = new Float64Array(d + 1), m = new Float64Array(d + 1), v2 = new Float64Array(d + 1), x = new Float64Array(d), gr = new Float64Array(d + 1);
    const lr = opt.lr || .01, l2 = opt.l2 || 1e-3, B = 512, ep = opt.epochs || 4; let t = 0; const ord = Uint32Array.from(idx);
    for (let e = 0; e < ep; e++) { shuffle(ord, e + 1);
      for (let s = 0; s < ord.length; s += B) { gr.fill(0); const end = Math.min(ord.length, s + B);
        for (let j = s; j < end; j++) { const i = ord[j]; rowVec(X, i, sc, x); let z = w[d]; for (let k = 0; k < d; k++) z += w[k] * x[k]; const g = sigm(z) - y[i]; for (let k = 0; k < d; k++) gr[k] += g * x[k]; gr[d] += g }
        t++; const nb = end - s; for (let k = 0; k <= d; k++) { const g = gr[k] / nb + (k < d ? l2 * w[k] : 0); m[k] = .9 * m[k] + .1 * g; v2[k] = .999 * v2[k] + .001 * g * g; w[k] -= lr * (m[k] / (1 - .9 ** t)) / (Math.sqrt(v2[k] / (1 - .999 ** t)) + 1e-8) } } }
    return { type: 'lr', w, sc, predict(X, i) { rowVec(X, i, sc, x); let z = w[d]; for (let k = 0; k < d; k++) z += w[k] * x[k]; return sigm(z) } };
  }

  /* ---------- MLP 1 hidden layer (Adam) ---------- */
  function trainMLP(X, y, idx, sc, opt) {
    const d = sc.cols.length, H = opt.hidden || 24, rnd = mulberry(7);
    const W1 = new Float64Array(H * d).map(() => (rnd() * 2 - 1) * Math.sqrt(1 / d)), b1 = new Float64Array(H), W2 = new Float64Array(H).map(() => (rnd() * 2 - 1) * Math.sqrt(1 / H)); let b2 = 0;
    const P = [W1, b1, W2], M = P.map(a => new Float64Array(a.length)), V = P.map(a => new Float64Array(a.length)); let mb2 = 0, vb2 = 0;
    const G = P.map(a => new Float64Array(a.length)), x = new Float64Array(d), hdn = new Float64Array(H);
    const lr = opt.lr || .003, l2 = opt.l2 || 1e-4, B = 256, ep = opt.epochs || 4; let t = 0; const ord = Uint32Array.from(idx);
    const fwd = () => { for (let j = 0; j < H; j++) { let z = b1[j]; const o = j * d; for (let k = 0; k < d; k++) z += W1[o + k] * x[k]; hdn[j] = Math.tanh(z) } let z = b2; for (let j = 0; j < H; j++) z += W2[j] * hdn[j]; return sigm(z) };
    for (let e = 0; e < ep; e++) { shuffle(ord, 100 + e);
      for (let s = 0; s < ord.length; s += B) { G.forEach(a => a.fill(0)); let gb2 = 0; const end = Math.min(ord.length, s + B);
        for (let jj = s; jj < end; jj++) { const i = ord[jj]; rowVec(X, i, sc, x); const p = fwd(), g = p - y[i]; gb2 += g;
          for (let j = 0; j < H; j++) { G[2][j] += g * hdn[j]; const gh = g * W2[j] * (1 - hdn[j] * hdn[j]); G[1][j] += gh; const o = j * d; for (let k = 0; k < d; k++) G[0][o + k] += gh * x[k] } }
        t++; const nb = end - s, c1 = 1 - .9 ** t, c2 = 1 - .999 ** t;
        P.forEach((a, pi) => { const g = G[pi], m = M[pi], v = V[pi]; for (let k = 0; k < a.length; k++) { const gg = g[k] / nb + l2 * a[k]; m[k] = .9 * m[k] + .1 * gg; v[k] = .999 * v[k] + .001 * gg * gg; a[k] -= lr * (m[k] / c1) / (Math.sqrt(v[k] / c2) + 1e-8) } });
        const gg = gb2 / nb; mb2 = .9 * mb2 + .1 * gg; vb2 = .999 * vb2 + .001 * gg * gg; b2 -= lr * (mb2 / c1) / (Math.sqrt(vb2 / c2) + 1e-8) } }
    return { type: 'mlp', sc, predict(X, i) { rowVec(X, i, sc, x); return fwd() } };
  }

  /* ---------- gradient-boosted trees (histogram, logistic loss) ---------- */
  function trainGBM(X, y, idx, cols, opt, valIdx) {
    const NB = 32, n = idx.length, depth = opt.depth || 2, R = opt.rounds || 150, eta = opt.eta || .08, lam = 1, minH = opt.minH || 30, sub = opt.subsample || .5;
    /* quantile bin edges from a sample */
    const edges = cols.map(f => { const sm = []; const st = Math.max(1, Math.floor(n / 20000)); for (let j = 0; j < n; j += st) sm.push(X[idx[j] * F + f]); sm.sort((a, b) => a - b);
      const e = []; for (let q = 1; q < NB; q++) e.push(sm[Math.floor(q / NB * (sm.length - 1))]); return e });
    const binOf = (f, x) => { const e = edges[f]; let lo = 0, hi = e.length; while (lo < hi) { const m = (lo + hi) >> 1; if (x > e[m]) lo = m + 1; else hi = m } return lo };
    const nc = cols.length, Bn = new Uint8Array(n * nc); for (let j = 0; j < n; j++) for (let k = 0; k < nc; k++) Bn[j * nc + k] = binOf(k, X[idx[j] * F + cols[k]]);
    let ybar = 0; for (let j = 0; j < n; j++) ybar += y[idx[j]]; ybar /= n; const base = Math.log(ybar / (1 - ybar));
    const Fm = new Float64Array(n).fill(base), g = new Float64Array(n), h = new Float64Array(n), trees = [];
    const rnd = mulberry(11), cap = Math.min(n, Math.floor(sub * n), 40000);
    let vX = null, vF = null, best = { loss: Infinity, k: 0 };
    if (valIdx && valIdx.length) { vX = new Uint8Array(valIdx.length * nc); for (let j = 0; j < valIdx.length; j++) for (let k = 0; k < nc; k++) vX[j * nc + k] = binOf(k, X[valIdx[j] * F + cols[k]]); vF = new Float64Array(valIdx.length).fill(base) }
    const GH = new Float64Array(nc * NB * 2);
    function grow(rows, d) {
      let Gs = 0, Hs = 0; for (const j of rows) { Gs += g[j]; Hs += h[j] }
      const leaf = { v: -Gs / (Hs + lam) * eta };
      if (d >= depth || rows.length < 2 * minH) return leaf;
      GH.fill(0); for (const j of rows) { const o = j * nc, gj = g[j], hj = h[j]; for (let k = 0; k < nc; k++) { const p = (k * NB + Bn[o + k]) * 2; GH[p] += gj; GH[p + 1] += hj } }
      let bestG = 0, bf = -1, bb = -1; const parent = Gs * Gs / (Hs + lam);
      for (let k = 0; k < nc; k++) { let gl = 0, hl = 0; for (let b = 0; b < NB - 1; b++) { const p = (k * NB + b) * 2; gl += GH[p]; hl += GH[p + 1]; const gr = Gs - gl, hr = Hs - hl;
          if (hl < minH * .2 || hr < minH * .2) continue; const gain = gl * gl / (hl + lam) + gr * gr / (hr + lam) - parent; if (gain > bestG) { bestG = gain; bf = k; bb = b } } }
      if (bf < 0) return leaf;
      const L = [], Rr = []; for (const j of rows) (Bn[j * nc + bf] <= bb ? L : Rr).push(j);
      return { f: bf, b: bb, l: grow(L, d + 1), r: grow(Rr, d + 1) };
    }
    const walk = (t, B, o) => { while (t.f !== undefined) t = B[o + t.f] <= t.b ? t.l : t.r; return t.v };
    for (let r = 0; r < R; r++) {
      for (let j = 0; j < n; j++) { const p = sigm(Fm[j]); g[j] = p - y[idx[j]]; h[j] = p * (1 - p) }
      const rows = []; for (let j = 0; j < n; j++) if (rnd() < cap / n) rows.push(j);
      const t = grow(rows, 0); trees.push(t);
      for (let j = 0; j < n; j++) Fm[j] += walk(t, Bn, j * nc);
      if (vF) { let loss = 0; for (let j = 0; j < valIdx.length; j++) { vF[j] += walk(t, vX, j * nc); const p = Math.min(1 - 1e-7, Math.max(1e-7, sigm(vF[j]))); loss -= y[valIdx[j]] ? Math.log(p) : Math.log(1 - p) }
        loss /= valIdx.length; if (loss < best.loss - 1e-6) best = { loss, k: r + 1 }; else if (r + 1 - best.k > 30) break }
    }
    const use = vF ? Math.max(1, best.k) : trees.length, T = trees.slice(0, use), tmp = new Uint8Array(nc);
    return { type: 'gbm', rounds: use, predict(X, i) { for (let k = 0; k < nc; k++) tmp[k] = binOf(k, X[i * F + cols[k]]); let z = base; for (const t of T) z += walk(t, tmp, 0); return sigm(z) } };
  }

  /* ---------- metrics ---------- */
  function metrics(p, y, ret, fee) {
    const n = p.length; let ok = 0, ll = 0, br = 0;
    for (let i = 0; i < n; i++) { const pi = Math.min(1 - 1e-7, Math.max(1e-7, p[i])); if ((pi > .5) === !!y[i]) ok++; ll -= y[i] ? Math.log(pi) : Math.log(1 - pi); br += (pi - y[i]) ** 2 }
    /* AUC via rank */
    const o = Array.from(p.keys()).sort((a, b) => p[a] - p[b]); let pos = 0, rs = 0; o.forEach((k, r) => { if (y[k]) { pos++; rs += r + 1 } });
    const neg = n - pos, auc = pos && neg ? (rs - pos * (pos + 1) / 2) / (pos * neg) : .5;
    const conf = [.52, .55, .6, .65].map(th => { let c = 0, k = 0, g = 0, net = 0; for (let i = 0; i < n; i++) { const pi = p[i]; if (pi >= th || pi <= 1 - th) { c++; const up = pi > .5; if (up === !!y[i]) k++; const r = (up ? 1 : -1) * ret[i]; g += r; net += r - fee } }
      return { th, n: c, cov: c / n, acc: c ? k / c : NaN, gross: g, net } });
    const cal = Array.from({ length: 10 }, () => [0, 0]); for (let i = 0; i < n; i++) { const b = Math.min(9, Math.floor(p[i] * 10)); cal[b][0]++; cal[b][1] += y[i] }
    return { n, acc: ok / n, logloss: ll / n, brier: br / n, auc, conf, cal };
  }

  /* ---------- search / tuning ---------- */
  async function run(K, opt, progress) {
    opt = opt || {}; const fee = opt.fee ?? 0.0019, yieldUI = progress ? () => new Promise(r => setTimeout(r, 0)) : () => 0;
    progress && progress('特徴量を計算中…', 0);
    const H = opt.h || 1, fe = opt.fe || features(K, WARM), lb = opt.labels || labels(K, WARM, H), N = fe.rows - H;
    const tEnd = Math.floor(N * .7), vEnd = Math.floor(N * .85), GAP = Math.max(12, H);
    const tr = range(0, tEnd - GAP), va = range(tEnd, vEnd - GAP), te = range(vEnd, N);
    const allCols = range(0, F), noTime = allCols.filter(f => !TIME_F.includes(f));
    const absr = tr.map(i => Math.abs(lb.ret[i])).sort((a, b) => a - b), q30 = absr[Math.floor(absr.length * .3)];
    const trF = tr.filter(i => Math.abs(lb.ret[i]) > q30);
    const configs = [];
    const trR = tr.slice(Math.floor(tr.length * .5));
    for (const [fn, cols] of [['全特徴', allCols], ['時刻なし', noTime]]) for (const [ln, idx] of [['全データ', tr], ['ノイズ除去', trF], ['直近重視', trR]]) for (const m of ['LR', 'MLP', 'GBM']) {
      if (ln === '直近重視' && m === 'MLP') continue;
      if (opt.lite && (fn === '時刻なし' || ln === 'ノイズ除去' || m === 'MLP')) continue; configs.push({ fn, ln, m, cols, idx }) }
    const res = []; let k = 0;
    for (const cf of configs) {
      progress && progress(`試行 ${++k}/${configs.length + 1}：${cf.m}・${cf.fn}・${cf.ln}`, k / (configs.length + 2)); await yieldUI();
      const model = fit(fe.X, lb.y, cf, va);
      const pv = va.map(i => model.predict(fe.X, i)), mv = metrics(pv, va.map(i => lb.y[i]), va.map(i => lb.ret[i]), fee);
      res.push({ ...cf, model, val: mv });
    }
    /* ensemble of the best of each model family on validation */
    const bestOf = m => res.filter(r => r.m === m).sort((a, b) => b.val.auc - a.val.auc)[0];
    const ens = ['LR', 'MLP', 'GBM'].map(bestOf).filter(Boolean);
    const pvE = va.map(i => ens.reduce((s, r) => s + r.model.predict(fe.X, i), 0) / ens.length);
    res.push({ fn: '組合せ', ln: '各最良', m: 'ENS', parts: ens, val: metrics(pvE, va.map(i => lb.y[i]), va.map(i => lb.ret[i]), fee) });
    progress && progress('テストデータで検証中…', (configs.length + 1) / (configs.length + 2)); await yieldUI();
    res.sort((a, b) => b.val.auc - a.val.auc || b.val.acc - a.val.acc);
    const pick = res[0];
    const rawPred = (r, i) => r.m === 'ENS' ? r.parts.reduce((s, q) => s + q.model.predict(fe.X, i), 0) / r.parts.length : r.model.predict(fe.X, i);
    const cal = platt(va.map(i => rawPred(pick, i)), va.map(i => lb.y[i]));
    /* untouched test set: evaluate the picked setup and every candidate (for the report) */
    const predWith = (r, i) => { const p = rawPred(r, i); return r === pick ? cal(p) : p };
    let pickP = null;
    for (const r of res) { const pt = te.map(i => predWith(r, i)); if (r === pick) pickP = pt; r.test = metrics(pt, te.map(i => lb.y[i]), te.map(i => lb.ret[i]), fee) }
    const yt = te.map(i => lb.y[i]), rt = te.map(i => lb.ret[i]);
    const upRate = yt.reduce((a, b) => a + b, 0) / yt.length;
    let mom = 0; for (const i of te) if ((fe.X[i * F] > 0) === !!lb.y[i]) mom++;
    const baselines = { alwaysUp: Math.max(upRate, 1 - upRate), momentum: mom / te.length };
    /* refit the picked setup on all labelled rows for live use */
    progress && progress('最良の設定で全期間を再学習中…', .97); await yieldUI();
    const all = range(0, N - 0), live0 = refit(fe.X, lb.y, pick, all, lb.ret), live = { predict: (X, i) => cal(live0.predict(X, i)) };
    progress && progress('完了', 1);
    return { h: H, valRows: { idx: va, p: va.map(i => cal(rawPred(pick, i))), y: va.map(i => lb.y[i]), ret: va.map(i => lb.ret[i]) }, testRows: { idx: te, p: pickP, y: te.map(i => lb.y[i]), ret: te.map(i => lb.ret[i]) }, pick: strip(pick), table: res.map(strip), baselines, live, split: { train: tr.length, val: va.length, test: te.length, from: K.t[WARM], tEnd: K.t[WARM + tEnd], vEnd: K.t[WARM + vEnd], to: K.t[K.t.length - 1] }, fee };
  }
  function fit(X, y, cf, va) {
    const sc = fitScaler(X, cf.idx, cf.cols);
    const ci = cf.idx.length > 150000 ? cf.idx.slice(-150000) : cf.idx;
    if (cf.m === 'LR') return trainLR(X, y, ci, sc, {});
    if (cf.m === 'MLP') return trainMLP(X, y, ci, sc, {});
    return trainGBM(X, y, cf.idx, cf.cols, { depth: 3, rounds: 200 }, va);
  }
  function refit(X, y, pick, all, ret) {
    const one = cf => { const absr = all.map(i => Math.abs(ret[i])).sort((a, b) => a - b), q = absr[Math.floor(absr.length * .3)];
      const idx = cf.ln === 'ノイズ除去' ? all.filter(i => Math.abs(ret[i]) > q) : cf.ln === '直近重視' ? all.slice(Math.floor(all.length * .5)) : all; const sc = fitScaler(X, idx, cf.cols);
      const ci = idx.length > 150000 ? idx.slice(-150000) : idx;
      return cf.m === 'LR' ? trainLR(X, y, ci, sc, {}) : cf.m === 'MLP' ? trainMLP(X, y, ci, sc, {}) : trainGBM(X, y, idx, cf.cols, { depth: 3, rounds: Math.max(20, cf.model.rounds || 100) }, null) };
    if (pick.m === 'ENS') { const ms = pick.parts.map(one); return { predict: (X, i) => ms.reduce((s, m) => s + m.predict(X, i), 0) / ms.length } }
    return one(pick);
  }
  /* Platt scaling: p' = sigmoid(a·logit(p)+b), fitted on validation */
  function platt(p, y) {
    const z = p.map(v => Math.log(Math.max(1e-6, Math.min(1 - 1e-6, v)) / (1 - Math.max(1e-6, Math.min(1 - 1e-6, v)))));
    let a = 1, b = 0;
    for (let it = 0; it < 300; it++) { let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
      for (let i = 0; i < z.length; i++) { const q = sigm(a * z[i] + b), g = q - y[i], w = q * (1 - q); ga += g * z[i]; gb += g; haa += w * z[i] * z[i]; hab += w * z[i]; hbb += w }
      haa += 1e-6; hbb += 1e-6; const det = haa * hbb - hab * hab; if (Math.abs(det) < 1e-12) break; const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det; a -= da; b -= db; if (Math.abs(da) + Math.abs(db) < 1e-7) break }
    if (!isFinite(a) || !isFinite(b) || a < 0) { a = 1; b = 0 }
    return v => { const c = Math.max(1e-6, Math.min(1 - 1e-6, v)); return sigm(a * Math.log(c / (1 - c)) + b) };
  }
  const strip = r => ({ fn: r.fn, ln: r.ln, m: r.m, val: r.val, test: r.test, rounds: r.model && r.model.rounds });
  function range(a, b) { const o = []; for (let i = a; i < b; i++) o.push(i); return o }
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
  function shuffle(a, s) { const r = mulberry(s); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t } }

    /* trade-plan rule: go long/short when estimated edge after fees > margin; margin chosen on validation only */
  function planRule(RL, RS, atrArr, closeArr, P, fee) {
    const sim = (rows, rowsS, m) => { let n = 0, w = 0, pnl = 0; rows.idx.forEach((i, j) => { const a = atrArr[WARM + i], c = closeArr[WARM + i], TP = P.tp * a / c, SL = P.sl * a / c;
        const eL = rows.p[j] * TP - (1 - rows.p[j]) * SL - fee, eS = rowsS.p[j] * TP - (1 - rowsS.p[j]) * SL - fee; if (Math.max(eL, eS) <= m) return;
        const r = eL >= eS ? rows.ret[j] : rowsS.ret[j]; n++; if (r > 0) w++; pnl += r - fee }); return { n, w, pnl, win: n ? w / n : 0 } };
    let best = null;
    for (const m of [0, .0005, .001, .002, .004]) { const v = sim(RL.valRows, RS.valRows, m); if (v.n >= 30 && v.pnl > 0 && (!best || v.pnl > best.val.pnl)) best = { m, val: v } }
    const test = best ? sim(RL.testRows, RS.testRows, best.m) : { n: 0, w: 0, pnl: 0, win: 0 };
    return { margin: best ? best.m : null, val: best ? best.val : null, test };
  }
  G.CORE = { NAMES, F, WARM, features, labels, barrierLabels, planRule, rules, metrics, run, ema };
})(typeof window !== 'undefined' ? window : globalThis);
