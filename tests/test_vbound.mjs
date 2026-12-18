// Checks of static/js/visuals/vbound.js, the three-node thermal chain of Liu, Ashani & Grussler,
// "Characterizing variation bounding in discrete-time Hankel operators" (CDC 2026), Section IV:
//  * the poles are 0.9366, 0.7187, 0.3524 (the paper gives 0.3523 for the unrounded discretization; the
//    figure uses the matrices as printed, with four decimals), and the impulse response is negative for
//    t = 1, 2, 3 and positive afterwards (one sign change), so the Hankel operator is not 0-variation
//    bounding;
//  * on a 28 x 28 section of the Hankel matrix all minors of order 2 are negative, and on a 12 x 12
//    section all minors of order 3 are positive (strict 2- and 3-sign consistency, i.e. 1- and
//    2-variation bounding);
//  * the figure's presets give the numbers of sign changes that its text states, and among 100000 random
//    past inputs none with at most one sign change has an output with more than one, and none at all
//    has more than two.

// The figures wait for MathJax through window; outside a browser there is none.
globalThis.window = { MathJax: { startup: { promise: Promise.resolve() } } };
const V = await import('../static/js/visuals/vbound.js');
const L = await import('../static/js/visuals/_linalg.js');
const { signChanges, mulberry32 } = await import('../static/js/visuals/_common.js');
let fails = 0;
const check = (ok, msg) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };

const poles = L.partialFractions(V.SYSTEM).map(({ p }) => p);
check(poles.every((p) => Math.abs(p.im) < 1e-9) && [0.9366, 0.7187, 0.3523].every((x, i) => Math.abs(poles[i].re - x) < 1e-4),
  `poles ${poles.map((p) => p.re.toFixed(4)).join(', ')} (the paper, before rounding the matrices: 0.9366, 0.7187, 0.3523)`);

const g = V.impulseResponse(400);
const signs = Array.from(g.slice(1), (x) => Math.sign(x));
check(signs.slice(0, 3).every((s) => s < 0) && signs.slice(3).every((s) => s > 0),
  `impulse response: g(1..4) = ${Array.from(g.slice(1, 5), (x) => x.toFixed(4)).join(', ')}; negative for t = 1, 2, 3 and positive for t = 4, ..., 400`);

// Hankel matrix H[i][j] = g(i + j + 1), i, j >= 0
const N = 28; const H = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => g[i + j + 1]));
let pos = 0; let neg = 0;
for (let i = 0; i < N; i++) for (let k = i + 1; k < N; k++) for (let j = 0; j < N; j++) for (let l = j + 1; l < N; l++) {
  const m = H[i][j] * H[k][l] - H[i][l] * H[k][j];
  if (m > 0) pos++; else if (m < 0) neg++;
}
check(pos === 0 && neg === (N * (N - 1) / 2) ** 2, `Hankel matrix ${N} x ${N}: all ${neg} minors of order 2 are negative (${pos} positive)`);
const N3 = 12; let pos3 = 0; let neg3 = 0; const triples = [];
for (let a = 0; a < N3; a++) for (let b = a + 1; b < N3; b++) for (let c = b + 1; c < N3; c++) triples.push([a, b, c]);
const det3 = (r, c) => H[r[0]][c[0]] * (H[r[1]][c[1]] * H[r[2]][c[2]] - H[r[1]][c[2]] * H[r[2]][c[1]])
  - H[r[0]][c[1]] * (H[r[1]][c[0]] * H[r[2]][c[2]] - H[r[1]][c[2]] * H[r[2]][c[0]])
  + H[r[0]][c[2]] * (H[r[1]][c[0]] * H[r[2]][c[1]] - H[r[1]][c[1]] * H[r[2]][c[0]]);
for (const r of triples) for (const c of triples) { const d = det3(r, c); if (d > 0) pos3++; else if (d < 0) neg3++; }
check(neg3 === 0 && pos3 === triples.length ** 2, `Hankel matrix ${N3} x ${N3}: all ${pos3} minors of order 3 are positive (${neg3} negative)`);

// the Hankel operator of the figure against its definition y(t) = sum_tau g(t + tau) u(-tau)
const rand = mulberry32(5); let dev = 0;
for (let trial = 0; trial < 50; trial++) {
  const u = Float64Array.from({ length: V.PAST }, () => 2 * rand() - 1);
  const y = V.hankelOutput(u);
  for (let t = 0; t < V.FUTURE; t++) { let s = 0; for (let tau = 1; tau <= V.PAST; tau++) s += g[t + tau] * u[V.PAST - tau]; dev = Math.max(dev, Math.abs(s - y[t])); }
}
check(dev < 1e-14, `the output of the figure equals sum_tau g(t + tau) u(-tau) (largest difference ${dev.toExponential(1)})`);

const count = (name, seed) => { const u = V.presetInput(name, seed); const y = V.hankelOutput(u, 400); return [signChanges(u, 1e-9).count, signChanges(y, 1e-9 * Math.max(...y.map(Math.abs))).count]; };
check(count('pulse').join() === '0,1', `heat pulse: ${count('pulse').join(' -> ')} sign changes (not variation diminishing)`);
check(count('steady').join() === '0,0', `steady heating: ${count('steady').join(' -> ')} sign changes`);
check(count('heatcool')[0] === 1 && count('heatcool')[1] <= 1, `heating, then cooling: ${count('heatcool').join(' -> ')} sign changes`);
let worstRandom = 0; for (let seed = 1; seed <= 2000; seed++) { const [a, b] = count('random', seed); if (a > 1) fails++; worstRandom = Math.max(worstRandom, b); }
check(worstRandom <= 1, `2000 random presets with at most one sign change: at most ${worstRandom} in the output`);

const worst = [0, 0, 0, 0, 0, 0]; let tested = 0;
for (let trial = 0; trial < 100000; trial++) {
  const k = Math.floor(rand() * 5);                    // number of sign changes aimed at
  const cuts = new Set(); while (cuts.size < k) cuts.add(1 + Math.floor(rand() * (V.PAST - 1)));
  let sign = rand() < 0.5 ? 1 : -1; const u = new Float64Array(V.PAST);
  for (let i = 0; i < V.PAST; i++) { if (cuts.has(i)) sign = -sign; u[i] = rand() < 0.85 ? sign * (0.05 + 0.95 * rand()) : 0; }
  const su = signChanges(u, 0).count; if (su < 0 || !u.some((x) => x !== 0)) continue;
  const y = V.hankelOutput(u, 200);                    // no exact zeros occur, so S- and S+ agree
  worst[Math.min(su, 5)] = Math.max(worst[Math.min(su, 5)], y.some((x) => x === 0) ? Infinity : signChanges(y, 0).count); tested++;
}
check(worst[0] <= 1 && worst[1] <= 1 && Math.max(...worst) <= 2, `${tested} random past inputs: the largest number of sign changes of the output is ${worst.slice(0, 5).join(', ')} for inputs with 0, 1, 2, 3, 4 sign changes`);

console.log(fails ? `${fails} FAILED` : 'all passed');
if (fails) process.exit(1);
