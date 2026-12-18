globalThis.window = { MathJax: { startup: { promise: Promise.resolve() } } };
const m = await import('../static/js/visuals/contour.js');
const { SYSTEMS, periodicSummation, pmpTest, convolve, peaks, randomPM, worstInput } = m;
const { mulberry32 } = await import('../static/js/visuals/_common.js');

// 1. verdicts against the paper: G2, G3 PMP for all T; fourth order PMP only for T <= 4
for (const k of ['g2', 'g3', 'osc']) {
  const row = [];
  for (let T = 4; T <= 24; T++) row.push(pmpTest(periodicSummation(SYSTEMS[k], T)).pmp ? 'P' : '.');
  console.log(k, 'T=4..24', row.join(''));
}
// 2. periodic summation of stable systems equals the direct sum of the impulse response
for (const k of ['g2', 'g3']) {
  for (const T of [4, 7, 16]) {
    const gT = periodicSummation(SYSTEMS[k], T);
    // direct impulse response via the difference equation
    const sys = SYSTEMS[k]; const n = sys.poles.length;
    let den = [1]; for (const p of sys.poles) { const q = new Array(den.length + 1).fill(0); den.forEach((a, i) => { q[i] += a; q[i + 1] -= p * a; }); den = q; }
    const g = new Array(4000).fill(0); // g(t): y(t) = -a1 y(t-1) - ... + u(t-n)  (numerator 1)
    for (let t = 0; t < g.length; t++) { let s = (t === n ? 1 : 0); for (let i = 1; i <= n; i++) if (t - i >= 0) s -= den[i] * g[t - i]; g[t] = s; }
    const direct = Array.from({ length: T }, (_, t) => { let s = 0; for (let j = t; j < g.length; j += T) s += g[j]; return s; });
    const err = Math.max(...direct.map((d, i) => Math.abs(d - gT[i])));
    console.log(`${k} T=${T} max |g_T - direct sum| = ${err.toExponential(1)}`);
  }
}
// 4. relay fixed point for G3, T = 16: u* = -C^{g_16} [1_8; -1_8] and sign(u*) should reproduce the sign pattern
const g16 = periodicSummation(SYSTEMS.g3, 16);
const s = Array.from({ length: 16 }, (_, t) => (t < 8 ? 1 : -1));
const u16 = convolve(g16, s).map((x) => -x);
console.log('g3 T=16 u* range', Math.min(...u16).toFixed(2), Math.max(...u16).toFixed(2), 'sign pattern', u16.map((x) => (x > 0 ? '+' : '-')).join(''));
// 5. brute force against Theorem 3: random periodically monotone inputs
let mismatches = 0; const summary = [];
for (const k of ['g2', 'g3', 'osc']) {
  for (const T of [4, 5, 6, 8, 10, 13, 16, 20]) {
    const g = periodicSummation(SYSTEMS[k], T);
    const th = pmpTest(g).pmp;
    const rand = mulberry32(T * 31 + k.length);
    let worst = 0;
    for (let i = 0; i < 4000; i++) {
      const u = randomPM(T, rand, [1, 3, 8][i % 3]);
      if (peaks(u) !== 1) { console.log('generator gave a non-PM input!'); process.exit(1); }
      worst = Math.max(worst, peaks(convolve(g, u)));
    }
    const w = worstInput(g);
    worst = Math.max(worst, w.peaks);
    const ok = th ? worst <= 1 : worst >= 2;
    if (!ok) mismatches += 1;
    summary.push(`${k}/T=${T}:${th ? 'PMP' : 'not'}/worst=${worst}${ok ? '' : ' MISMATCH'}`);
  }
}
console.log(summary.join('  '));
console.log('mismatches between Theorem 3 and brute force:', mismatches);
