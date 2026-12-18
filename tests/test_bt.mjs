// Checks of the three truncation figures, static/js/visuals/positivity-bt.js, cone-bt.js and hankel-kpos.js:
//  * the series interconnection without its dead time, G(z) = 0.4^9 z^9/(z - 0.6)^10, has the impulse
//    response binom(k + 8, 9) 0.4^9 0.6^(k-1) (that of 0.4^9/(z - 0.6)^10 shifted by nine steps), which is
//    positive but not Hankel 2-positive; its balanced truncation of order 1 is the exponential
//    0.0855 * 0.975^(k-1), orders 2, 3 and 4 have complex poles and a negative part (-31 % of the peak
//    at order 2, -2.8 % at order 3, -0.37 % at order 4, where the H-infinity error is 0.32 % of ||G||),
//    and order 5 is positive again;
//  * the chain with a dominant lag, G(z) = 0.65^9 z^9/((z - 0.35)^9 (z - 0.97)): balanced truncation of
//    order 2 starts at -11 % of the peak (H-infinity error 1.4 %), orders 1, 3 and 4 stay positive; each
//    embedded cone-balanced model (computed by tests/pcbt_design.py) has a second-order cone certificate
//    K = diag(-s_1, s_2, ...): A'KA - gamma K <= 0, B'KB < 0, C K^-1 C' < 0, CB > 0, a dominant real
//    pole, a nonnegative impulse response over 2000 steps and the quoted error (11.3 %, 3.6 %, 0.24 %,
//    0.021 %, against 11.5 %, 1.4 %, 0.12 %, 0.006 % for balanced truncation);
//  * the H-infinity norm: a first-order lag has the norm 1/(1 - a), the chain has ||G|| = G(1) = 2.5,
//    a resonant system agrees with a grid of 200001 frequencies, and the errors of balanced truncation
//    respect the bound 2 sum sigma_i;
//  * the Hankel k-positive system 1/(z-0.9) + 1/(z-0.6) + 1/(z-0.5) + 1/(z-0.3) - rho/(z-0.4) with
//    rho = 4, 2.3, 1.1 is Hankel k-positive but not (k+1)-positive for k = 1, 2, 3; its k dominant
//    first-order lags have positive residues, and its balanced truncation is a relaxation system (a sum
//    of first-order lags with positive residues and nonnegative poles, hence internally positive)
//    exactly up to order k (sharp); the truncated impulse responses stay positive for k = 2, 3 and
//    start slightly below zero for k = 1, where rho = 4 is the threshold with g_1 = 0;
//  * the example of Section 6 of the TAC 2022 paper reproduces the paper's thresholds and orders
//    o = (1 2 4 5 6 6 6) with the poles (10 - j)/10, not with 1/(10 - j) as the arXiv version prints.

// The figures wait for MathJax through window; outside a browser there is none.
globalThis.window = { MathJax: { startup: { promise: Promise.resolve() } } };
const L = await import('../static/js/visuals/_linalg.js');
const F = await import('../static/js/visuals/positivity-bt.js');
const KP = await import('../static/js/visuals/hankel-kpos.js');
const CB = await import('../static/js/visuals/cone-bt.js');
let fails = 0;
const check = (ok, msg) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };

// Hankel k-positivity on an N x N section: the smallest minor of order k, relative to its entries.
function worstMinor(g, k, N) {
  const H = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => g(i + j + 1)));
  const sets = []; const rec = (s, acc) => { if (acc.length === k) { sets.push(acc.slice()); return; } for (let i = s; i < N; i++) { acc.push(i); rec(i + 1, acc); acc.pop(); } };
  rec(0, []);
  const det = (M) => { const a = M.map((r) => r.slice()); const n = a.length; let d = 1;
    for (let c = 0; c < n; c++) { let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
      if (a[piv][c] === 0) return 0; if (piv !== c) { [a[piv], a[c]] = [a[c], a[piv]]; d = -d; } d *= a[c][c];
      for (let r = c + 1; r < n; r++) { const f = a[r][c] / a[c][c]; for (let cc = c; cc < n; cc++) a[r][cc] -= f * a[c][cc]; } } return d; };
  let worst = Infinity;
  for (const R of sets) for (const Cs of sets) {
    const m = det(R.map((i) => Cs.map((j) => H[i][j])));
    const scale = R.reduce((s, i, q) => s * Math.abs(H[i][Cs[q]]), 1) || 1;
    worst = Math.min(worst, m / scale);
  }
  return worst;
}
const gOf = (poles, rho) => (t) => poles.reduce((s, p) => s + p ** (t - 1), 0) - rho * 0.3 ** (t - 1);
function threshold(poles, k, N) {
  let lo = 0; let hi = 6.5;
  for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (worstMinor(gOf(poles, mid), k, N) >= -1e-12) lo = mid; else hi = mid; }
  return lo;
}
const tenths = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4];
const printed = [1 / 9, 1 / 8, 1 / 7, 1 / 6, 1 / 5, 1 / 4];
const paperRho = [6, 1.1538, 0.3125];
[1, 2, 3].forEach((k) => {
  const t = threshold(tenths, k, k === 3 ? 12 : 24);
  check(Math.abs(t - paperRho[k - 1]) < 5e-5 * Math.max(1, paperRho[k - 1]), `poles (10-j)/10: Hankel ${k}-positive up to rho = ${t.toFixed(4)} (paper ${paperRho[k - 1]})`);
});
check(threshold(printed, 1, 24) < 1e-3, 'poles 1/(10-j) as printed: not even externally positive for rho > 0');

function paperSystem(rho) {
  const poles = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]; const n = poles.length;
  const A = L.zeros(n, n); const B = L.zeros(n, 1); const C = L.zeros(1, n);
  poles.forEach((p, i) => { A[i][i] = p; B[i][0] = 1; C[0][i] = i < n - 1 ? 1 : -rho; });
  return { A, B, C };
}
const allRho = [6, 1.1538, 0.3125, 0.0769, 0.0132, 0.0011, 0];
const o = allRho.map((rho) => {
  const sys = paperSystem(rho); const bt = L.balancedTruncation(sys.A, sys.B, sys.C);
  let best = 0;
  for (let r = 1; r <= 6; r++) {
    const pf = L.partialFractions(bt.reduce(r));
    const real = (z) => Math.abs(z.im) <= 1e-8 * (1 + Math.abs(z.re));
    if (pf.every(({ p, res }) => real(p) && real(res) && p.re >= 0 && res.re > 0)) best = r; else break;
  }
  return best;
});
check(o.join(' ') === '1 2 4 5 6 6 6', `largest relaxation orders o = ${o.join(' ')} (paper 1 2 4 5 6 6 6)`);

// the figure's system
const figPoles = [0.9, 0.6, 0.5, 0.3];
const gFig = (rho) => (t) => figPoles.reduce((acc, p) => acc + p ** (t - 1), 0) - rho * 0.4 ** (t - 1);
const sectionN = { 1: 40, 2: 30, 3: 18, 4: 13 };
KP.RHO.forEach((rho, i) => {
  const k = i + 1;
  const isK = [...Array(k).keys()].every((j) => worstMinor(gFig(rho), j + 1, sectionN[j + 1]) >= -1e-12);
  const notK1 = worstMinor(gFig(rho), k + 1, sectionN[k + 1]) < -1e-9;
  check(isK && notK1, `figure system, rho = ${rho}: Hankel ${k}-positive and not ${k + 1}-positive`);
  const ex = KP.example(k);
  const relax = []; const neg = [];
  for (let r = 1; r < ex.n; r++) { const red = KP.reducedModel(ex, r); relax.push(red.relax ? 'T' : '-'); neg.push(red.negative ? 'N' : '+'); }
  check(relax.join('') === 'T'.repeat(k) + '-'.repeat(ex.n - 1 - k), `figure system, k = ${k}: a relaxation system exactly up to order k (${relax.join('')})`);
  // a relaxation system sum r_i/(z - p_i) has the realization diag(p_i), b = c' = sqrt(r_i) without negative entries
  let dev = 0; let nonneg = true;
  for (let r = 1; r <= k; r++) {
    const red = KP.reducedModel(ex, r);
    const p = red.pf.map((t) => t.p.re); const b = red.pf.map((t) => Math.sqrt(t.res.re));
    nonneg = nonneg && p.every((x) => x >= 0) && b.every((x) => x > 0);
    for (let t = 1; t <= ex.K; t++) dev = Math.max(dev, Math.abs(p.reduce((acc, pi, i) => acc + b[i] * b[i] * pi ** (t - 1), 0) - red.h[t]));
  }
  check(nonneg && dev < 1e-9, `figure system, k = ${k}: for r <= k the realization diag(p), b = c' = sqrt(r) is nonnegative and reproduces the reduced impulse response (largest difference ${dev.toExponential(1)})`);
  if (k === 1) {
    check(neg.join('') === '+NNN', `figure system, k = 1: orders 2, 3, 4 start below zero (${neg.join('')})`);
    const r2 = KP.reducedModel(ex, 2);
    check(r2.at === 1 && Math.abs(100 * r2.mn / ex.max + 0.21) < 0.005, `figure system, k = 1, r = 2: dip ${(100 * r2.mn / ex.max).toFixed(3)} % of the peak at time step ${r2.at}`);
    check(ex.full[1] === 0, `figure system, k = 1: g_1 = ${ex.full[1]}`);
  } else check(neg.every((x) => x === '+'), `figure system, k = ${k}: truncated impulse responses stay positive (${neg.join('')})`);
});

// ---- the series interconnection of ten first-order lags, without its dead time
const chain = F.example(); const nC = chain.n;
const gLong = L.impulse(chain.sys, 2000);
const binom = (n, k) => { let b = 1; for (let i = 1; i <= k; i++) b = (b * (n - k + i)) / i; return b; };
check(nC === 10 && chain.maxOrder === 5 && Math.abs(gLong[1] - 0.4 ** 9) < 1e-18 && Math.min(...gLong.slice(1)) >= 0,
  `chain: order ${nC}, reduced orders 1 to ${chain.maxOrder}; g_1 = 0.4^9 and the impulse response is nonnegative over 2000 steps`);
let closed = 0; for (let k = 1; k <= 60; k++) closed = Math.max(closed, Math.abs(gLong[k] - binom(k + 8, 9) * 0.4 ** 9 * 0.6 ** (k - 1)));
check(closed < 1e-15, `chain: g_k = binom(k + 8, 9) 0.4^9 0.6^(k-1), the response of 0.4^9/(z - 0.6)^10 shifted by nine steps (largest deviation ${closed.toExponential(1)})`);
check(Math.abs(chain.max - 0.170306) < 1e-6 && chain.full.indexOf(chain.max) === 14, `chain: peak ${chain.max.toFixed(6)} at time step ${chain.full.indexOf(chain.max)}`);
let m2 = Infinity;                      // minors of order 2 of the Hankel matrix H[i][j] = g(i + j + 1)
for (let i = 0; i < 14; i++) for (let k = i + 1; k < 14; k++) for (let j = 0; j < 14; j++) for (let l = j + 1; l < 14; l++) {
  m2 = Math.min(m2, gLong[i + j + 1] * gLong[k + l + 1] - gLong[i + l + 1] * gLong[k + j + 1]);
}
check(Math.abs(m2 + 0.028996) < 5e-6 && gLong[1] * gLong[3] < gLong[2] ** 2, `chain: not Hankel 2-positive (smallest minor of order 2 on a 14 x 14 section: ${m2.toExponential(3)}; already g_1 g_3 < g_2^2)`);

// the H-infinity norm
const lag = { A: [[0.8]], B: [[1]], C: [[1]] };
check(Math.abs(L.hinfNorm(lag).norm - 5) < 1e-12, `H-infinity norm of 1/(z - 0.8): ${L.hinfNorm(lag).norm}`);
const normG = L.hinfNorm(chain.sys);
check(Math.abs(normG.norm - 2.5) < 1e-9 && normG.w < 1e-6, `chain: ||G|| = G(1) = ${normG.norm.toFixed(6)} (the factor z^9 does not change the magnitude on the unit circle)`);
const resonant = { A: [[1.2, -0.72], [1, 0]], B: [[1], [0]], C: [[0, 1]] };   // 1/(z^2 - 1.2 z + 0.72)
let grid = 0; for (let i = 0; i <= 200000; i++) { const f = L.freqResponse(resonant, (Math.PI * i) / 200000); grid = Math.max(grid, Math.hypot(f.re, f.im)); }
const res = L.hinfNorm(resonant).norm;
check(res >= grid && res - grid < 1e-8 * grid, `H-infinity norm of a resonant system against a grid of 200001 frequencies: ${res.toFixed(8)} and ${grid.toFixed(8)}`);

// per order: minimum over the plotted steps in % of the peak, its time step, H-infinity error in % of ||G||
const expectedChain = { 1: [14.590, 50, 54.2633], 2: [-30.638, 1, 16.0712], 3: [-2.828, 3, 2.8346], 4: [-0.371, 1, 0.3179], 5: [0.043, 50, 0.0233] };
const hsvC = Array.from(chain.bt.hsv); const signs = []; let asExpected = true; let bounded = true; let complexPoles = true; let longSigns = '';
for (let r = 1; r <= chain.maxOrder; r++) {
  const red = F.reducedModel(chain, r); const e = F.hinfError(chain, red);
  signs.push(red.negative ? 'N' : '+');
  longSigns += Math.min(...L.impulse(red.sys, 2000).slice(1)) < 0 ? 'N' : '+';
  const [mn, at, err] = expectedChain[r];
  asExpected = asExpected && Math.abs(100 * red.mn / chain.max - mn) < 0.006 && red.at === at && Math.abs(100 * e - err) < 6e-4;
  bounded = bounded && e <= 2 * hsvC.slice(r).reduce((x, y) => x + y, 0) / normG.norm;
  if (r >= 2) complexPoles = complexPoles && red.pf.some(({ p }) => Math.abs(p.im) > 1e-6);
}
check(signs.join('') === '+NNN+' && longSigns === '+NNN+', `chain: balanced truncation stays positive at orders 1 and 5 and has a negative part at orders 2, 3 and 4 (${signs.join('')}; over 2000 steps ${longSigns})`);
check(asExpected, 'chain: minima of the reduced impulse responses and H-infinity errors as quoted (-30.64 % at order 2 with error 16.07 %, -2.83 % with 2.83 %, -0.37 % with 0.318 %; order 5: 0.023 %)');
check(bounded, 'chain: every H-infinity error is within the bound 2 sum sigma_i');
check(complexPoles, 'chain: every reduced model of order 2 to 5 has complex poles');
check(hsvC[5] < 1e-3 && hsvC[4] > 5e-3, `chain: the Hankel singular values beyond the fifth are below 10^-3 (${hsvC.slice(0, 6).map((x) => x.toPrecision(3)).join(', ')}, ...)`);
const first = F.reducedModel(chain, 1).pf[0];
check(Math.abs(first.p.re - 0.975) < 5e-4 && Math.abs(first.res.re - 0.0855) < 5e-5 && Math.abs(first.p.im) < 1e-12,
  `chain, r = 1: the exponential ${first.res.re.toFixed(4)} * ${first.p.re.toFixed(3)}^(k-1)`);
const two = F.reducedModel(chain, 2).pf[0].p;
check(Math.abs(two.re - 0.938) < 5e-4 && Math.abs(Math.abs(two.im) - 0.092) < 5e-4, `chain, r = 2: poles ${two.re.toFixed(3)} +- ${Math.abs(two.im).toFixed(3)} i`);

// the k dominant first-order lags of the Hankel k-positive system have positive residues
KP.RHO.forEach((rho, i) => {
  const pf = L.partialFractions(KP.kPositiveSystem(rho)).slice().sort((x, y) => Math.hypot(y.p.re, y.p.im) - Math.hypot(x.p.re, x.p.im));
  check(pf.slice(0, i + 1).every(({ p, res }) => Math.abs(p.im) < 1e-9 && p.re >= 0 && res.re > 0),
    `figure system, k = ${i + 1}: the ${i + 1} dominant first-order lag(s), at ${pf.slice(0, i + 1).map(({ p }) => p.re.toFixed(1)).join(', ')}, have nonnegative poles and positive residues`);
});

// ---- the chain with a dominant lag: balanced and cone-balanced truncation
const cex = CB.example(); const { CONE } = CB;
const gC = L.impulse(cex.sys, 2000);
const normC = L.hinfNorm(cex.sys).norm;
check(cex.n === 10 && cex.maxOrder === 4 && Math.abs(gC[1] - 0.65 ** 9) < 1e-15 && Math.min(...gC.slice(1)) >= 0
  && Math.abs(cex.max - 0.820582) < 1e-6 && cex.full.indexOf(cex.max) === 11 && Math.abs(normC - 1 / 0.03) < 1e-8,
  `dominant lag: order ${cex.n}; g_1 = 0.65^9, nonnegative over 2000 steps, peak ${cex.max.toFixed(6)} at time step ${cex.full.indexOf(cex.max)}, ||G|| = G(1) = ${normC.toFixed(4)}`);
const polesC = L.partialFractions(cex.sys).map(({ p }) => Math.hypot(p.re, p.im)).sort((x, y) => y - x);
check(Math.abs(polesC[0] - 0.97) < 1e-9 && polesC[1] < 0.5, `dominant lag: one pole at ${polesC[0].toFixed(2)}, all others below 0.5 in modulus (largest ${polesC[1].toFixed(2)})`);
// largest eigenvalue of a symmetric matrix (Jacobi rotations)
function maxEig(M) {
  const a = M.map((r) => Array.from(r)); const n = a.length;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-30) break;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (Math.abs(a[i][j]) < 1e-300) continue;
      const th = 0.5 * Math.atan2(2 * a[i][j], a[j][j] - a[i][i]); const c = Math.cos(th); const sn = Math.sin(th);
      for (let k = 0; k < n; k++) { const x = a[k][i]; const y = a[k][j]; a[k][i] = c * x - sn * y; a[k][j] = sn * x + c * y; }
      for (let k = 0; k < n; k++) { const x = a[i][k]; const y = a[j][k]; a[i][k] = c * x - sn * y; a[j][k] = sn * x + c * y; }
    }
  }
  return Math.max(...a.map((r, i) => r[i]));
}
const btExpected = { 1: [27.449, 60, 11.5244], 2: [-11.311, 1, 1.4068], 3: [3.217, 1, 0.1195], 4: [2.514, 1, 0.0060] };
const coneExpected = { 1: 11.339, 2: 3.576, 3: 0.245, 4: 0.021 };
let btOk = true; let btSigns = ''; let certOk = true; let positive = true; let dominant = true; let errOk = true; const lines = [];
for (let r = 1; r <= cex.maxOrder; r++) {
  const red = CB.reducedModel(cex, r); const eb = CB.hinfError(cex, red);
  btSigns += Math.min(...L.impulse(red.sys, 2000).slice(1)) < 0 ? 'N' : '+';
  const [mn, at, err] = btExpected[r];
  btOk = btOk && Math.abs(100 * red.mn / cex.max - mn) < 0.006 && red.at === at && Math.abs(100 * eb - err) < 6e-4 && red.negative === (mn < 0);
  const cone = CB.coneModel(cex, r); const m = CONE.models[r - 1]; const ec = CB.hinfError(cex, cone);
  const K = m.s.map((x, i) => (i === 0 ? -x : x));                       // the diagonal of K = diag(-s_1, s_2, ...)
  const A = cone.sys.A; const B = cone.sys.B.map((b) => b[0]); const C = cone.sys.C[0];
  const lmi = A.map((_, i) => A.map((__, j) => { let v = (i === j ? -m.gamma * K[i] : 0); for (let k = 0; k < r; k++) v += A[k][i] * K[k] * A[k][j]; return v; }));
  const eig = maxEig(lmi);
  const bKb = B.reduce((x, b, i) => x + b * b * K[i], 0); const cKc = C.reduce((x, c, i) => x + (c * c) / K[i], 0); const cb = C.reduce((x, c, i) => x + c * B[i], 0);
  certOk = certOk && m.order === r && m.s.every((x) => x > 0) && eig < 0 && bKb < 0 && cKc < 0 && cb > 0;
  positive = positive && Math.min(...L.impulse(cone.sys, 2000).slice(1)) >= 0 && !cone.negative;
  const mods = cone.pf.map(({ p }) => [Math.hypot(p.re, p.im), p]).sort((x, y) => y[0] - x[0]);
  dominant = dominant && Math.abs(mods[0][1].im) < 1e-9 && mods[0][1].re > 0 && (r === 1 || mods[0][0] > mods[1][0])
    && mods[0][0] ** 2 >= m.gamma && (r === 1 || mods[1][0] ** 2 <= m.gamma);
  errOk = errOk && Math.abs(ec - m.error) < 2e-5 * Math.max(m.error, 1e-3) + 2e-7 && Math.abs(100 * ec - coneExpected[r]) < 6e-4 + 5e-4;
  lines.push(`order ${r}: gamma ${m.gamma}, max eig ${eig.toExponential(1)}, b'Kb ${bKb.toExponential(1)}, c K^-1 c' ${cKc.toExponential(1)}, cb ${cb.toExponential(1)}, error ${(100 * ec).toFixed(3)} % (balanced ${(100 * eb).toFixed(3)} %)`);
}
check(btSigns === '+N++' && btOk, `dominant lag: balanced truncation is negative at order 2 only (${btSigns}): -11.31 % of the peak at step 1, with H-infinity errors 11.52 %, 1.41 %, 0.120 %, 0.006 %`);
check(certOk, `dominant lag: every embedded cone-balanced model has the certificate K = diag(-s_1, s_2, ...)\n       ${lines.join('\n       ')}`);
check(positive, 'dominant lag: every cone-balanced model has a nonnegative impulse response over 2000 steps');
check(dominant, 'dominant lag: every cone-balanced model has a dominant real pole, with gamma between the squared moduli of its two largest poles');
check(errOk, 'dominant lag: H-infinity errors of the cone-balanced models as quoted and as computed by tests/pcbt_design.py (11.339 %, 3.576 %, 0.245 %, 0.021 %)');
check(CB.hinfError(cex, CB.coneModel(cex, 1)) < CB.hinfError(cex, CB.reducedModel(cex, 1)) && [2, 3, 4].every((r) => CB.hinfError(cex, CB.coneModel(cex, r)) > CB.hinfError(cex, CB.reducedModel(cex, r))),
  'dominant lag: cone-balanced truncation is slightly more accurate at order 1 and less accurate at orders 2 to 4');
console.log(fails ? `${fails} FAILED` : 'all passed');
if (fails) process.exit(1);
