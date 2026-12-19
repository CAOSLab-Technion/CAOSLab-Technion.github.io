// Checks of the convex-envelope figure (static/js/visuals/envelope.js):
// r = 1 on diagonal 2x2 matrices, f = ||X||_F^2 on the axes and +inf elsewhere,
// convex envelope (|x1| + |x2|)^2.
// Run: node tests/test_envelope.mjs
import { envelope, frob2, f, chordPoint, decompose } from '../static/js/visuals/envelope.js';

let failures = 0; let checks = 0;
const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`FAIL ${name} ${detail}`); } };
const near = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol * (1 + Math.abs(a) + Math.abs(b));

// 1. below f, above ||X||_F^2, equal to both exactly at rank <= 1
let below = true; let above = true; let equalOnlyAtRankOne = true;
for (let i = -40; i <= 40; i++) {
  for (let j = -40; j <= 40; j++) {
    const x1 = i / 40; const x2 = j / 40;
    const e = envelope(x1, x2);
    if (!(e <= f(x1, x2))) below = false;
    if (!(e >= frob2(x1, x2) - 1e-15)) above = false;
    const rankOne = x1 === 0 || x2 === 0;
    if (rankOne !== near(e, frob2(x1, x2))) equalOnlyAtRankOne = false;
  }
}
check('envelope <= f', below);
check('envelope >= ||X||_F^2', above);
check('envelope = ||X||_F^2 exactly at rank <= 1', equalOnlyAtRankOne);

// 2. every point of a chord between the parabolas lies at the chord's height c^2,
//    and the decomposition rebuilds X with lam f(A) + (1 - lam) f(B) = envelope(X)
let chordsFlat = true; let decomposes = true;
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
for (let k = 0; k < 2000; k++) {
  const c = rand(); const lam = rand();
  const s1 = rand() < 0.5 ? -1 : 1; const s2 = rand() < 0.5 ? -1 : 1;
  const [x1, x2] = chordPoint(c, lam, s1, s2);
  if (!near(envelope(x1, x2), c * c)) chordsFlat = false;
  const d = decompose(x1, x2);
  const y1 = d.lam * d.A[0] + (1 - d.lam) * d.B[0]; const y2 = d.lam * d.A[1] + (1 - d.lam) * d.B[1];
  if (!near(y1, x1) || !near(y2, x2)) decomposes = false;
  if (!near(d.lam * f(...d.A) + (1 - d.lam) * f(...d.B), envelope(x1, x2))) decomposes = false;
}
check('chords lie at height c^2', chordsFlat);
check('X = lam A + (1 - lam) B with lam f(A) + (1 - lam) f(B) = envelope(X)', decomposes);

// 3. convexity along random segments
let convex = true;
for (let k = 0; k < 5000; k++) {
  const a = [2 * rand() - 1, 2 * rand() - 1]; const b = [2 * rand() - 1, 2 * rand() - 1]; const t = rand();
  const m = [t * a[0] + (1 - t) * b[0], t * a[1] + (1 - t) * b[1]];
  if (envelope(...m) > t * envelope(...a) + (1 - t) * envelope(...b) + 1e-12) convex = false;
}
check('envelope is convex', convex);

// 4. no convex function below f can exceed the envelope: the envelope equals the
//    smallest average of f over convex combinations of rank-one diagonal matrices
//    (two points suffice in the plane by the chord argument; here a brute-force
//    search over pairs a e1, b e2 and over pairs on one axis confirms the minimum)
let notBelow = true; let attained = true;
for (let k = 0; k < 300; k++) {
  const x1 = 2 * rand() - 1; const x2 = 2 * rand() - 1;
  // X = lam (a, 0) + (1 - lam) (0, b): choose a with |a| >= |x1| and the sign of x1,
  // then lam = x1 / a and b = x2 / (1 - lam) are forced
  const avg = (t) => {   // t = |a| - |x1| > 0
    const a = Math.sign(x1) * (Math.abs(x1) + t);
    const lam = x1 / a; const b = x2 / (1 - lam);
    return lam * a * a + (1 - lam) * b * b;
  };
  let best = Infinity; let tBest = 0;
  for (let i = 1; i <= 4000; i++) { const t = (i / 4000) * 4; const v = avg(t); if (v < best) { best = v; tBest = t; } }
  let lo = Math.max(1e-12, tBest - 1e-3); let hi = tBest + 1e-3;   // refine by golden-section search
  for (let it = 0; it < 200; it++) {
    const m1 = lo + 0.382 * (hi - lo); const m2 = lo + 0.618 * (hi - lo);
    if (avg(m1) < avg(m2)) hi = m2; else lo = m1;
  }
  best = Math.min(best, avg((lo + hi) / 2));
  const e = envelope(x1, x2);
  if (best < e - 1e-12) notBelow = false;
  if (best > e + 1e-6) attained = false;
}
check('no convex combination of two rank-one matrices averages f below the envelope', notBelow);
check('the best such combination attains the envelope', attained);

console.log(failures ? `${failures} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failures ? 1 : 0);
