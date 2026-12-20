// Checks of the convex-envelope figure (static/js/visuals/envelope.js):
// g(x) = x^4 - 2x^2 + 0.4x, its convex envelope (g for |x| >= 1, the chord -1 + 0.4x
// for |x| <= 1), and the highest line of each slope below g.
// Run: node tests/test_envelope.mjs
import { g, envelope, support, conjugate, CHORD } from '../static/js/visuals/envelope.js';

let failures = 0; let checks = 0;
const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`FAIL ${name} ${detail}`); } };

// 1. the closed form agrees with the lower convex hull of the graph, computed numerically
const N = 20001; const xs = []; for (let i = 0; i < N; i++) xs.push(-1.6 + (3.2 * i) / (N - 1));
const pts = xs.map((x) => [x, g(x)]);
const hull = [];
for (const p of pts) {   // Andrew's monotone chain, lower hull
  while (hull.length >= 2) {
    const [a, b] = [hull[hull.length - 2], hull[hull.length - 1]];
    if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0) hull.pop(); else break;
  }
  hull.push(p);
}
let j = 0; let worst = 0;
for (const [x] of pts) {
  while (j < hull.length - 2 && hull[j + 1][0] < x) j++;
  const [a, b] = [hull[j], hull[j + 1]];
  const v = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  worst = Math.max(worst, Math.abs(v - envelope(x)));
}
check('closed form = numerical lower convex hull', worst < 1e-6, `largest difference ${worst.toExponential(2)}`);
const longEdges = hull.slice(1).map((p, k) => [hull[k][0], p[0]]).filter(([a, b]) => b - a > 1e-3);
check('the hull has one chord, from -1 to 1', longEdges.length === 1 && Math.abs(longEdges[0][0] + 1) < 1e-3 && Math.abs(longEdges[0][1] - 1) < 1e-3,
  JSON.stringify(longEdges));

// 2. the envelope lies below g, equals it for |x| >= 1, and is convex
let below = true; let equal = true; let convex = true;
for (const x of xs) {
  if (envelope(x) > g(x) + 1e-12) below = false;
  if (Math.abs(x) >= 1 && envelope(x) !== g(x)) equal = false;
  if (Math.abs(x) < 1 - 1e-9 && !(g(x) > envelope(x))) equal = false;
}
for (let k = 1; k < xs.length - 1; k += 7) {
  const [a, b, c] = [envelope(xs[k - 1]), envelope(xs[k]), envelope(xs[k + 1])];
  if (a - 2 * b + c < -1e-12) convex = false;
}
check('envelope <= g', below);
check('envelope = g exactly for |x| >= 1, and < g inside', equal);
check('envelope is convex', convex);

// 3. the highest line of slope m below g touches g at the minimizers of g(x) - m x,
//    which lie where g = envelope; at the chord's slope it touches at both ends
let touchOk = true; let onArcs = true;
for (let m = -4; m <= 4.0001; m += 0.05) {
  if (Math.abs(m - CHORD.slope) < 1e-9) continue;
  const s = support(m);
  let best = Infinity; for (const x of xs) best = Math.min(best, g(x) - m * x);
  if (Math.abs(best - s.b) > 1e-6 || s.touch.length !== 1) touchOk = false;
  if (Math.abs(s.touch[0]) < 1 || Math.abs(g(s.touch[0]) - envelope(s.touch[0])) > 1e-12) onArcs = false;
  for (const x of xs) if (m * x + s.b > g(x) + 1e-9) touchOk = false;
}
check('the line lies below g and touches it at the global minimizer of g(x) - m x', touchOk);
check('away from the chord slope the touching point is where g = envelope', onArcs);
const t = support(CHORD.slope);
check('at the chord slope the line touches at x = -1 and x = 1', t.tie && t.touch.length === 2
  && Math.abs(t.touch[0] + 1) < 1e-9 && Math.abs(t.touch[1] - 1) < 1e-9, JSON.stringify(t));
check('the line at the chord slope is the chord', Math.abs(t.b + 1) < 1e-9);

// 4. the conjugate: g*(m) = sup_x m x - g(x) on a grid, its kink at the chord's slope
//    (the touching point jumps from -1 to 1), and g** as the supremum of the lines
let conjOk = true;
for (let m = -4; m <= 4.0001; m += 0.1) {
  let best = -Infinity; for (const x of xs) best = Math.max(best, m * x - g(x));
  if (Math.abs(best - conjugate(m)) > 1e-6) conjOk = false;
}
check('conjugate(m) = sup_x m x - g(x)', conjOk);
const below04 = support(0.4 - 1e-6).touch; const above04 = support(0.4 + 1e-6).touch;
check('the touching point jumps from -1 to 1 at the chord slope', below04.length === 1 && Math.abs(below04[0] + 1) < 1e-4
  && above04.length === 1 && Math.abs(above04[0] - 1) < 1e-4, JSON.stringify([below04, above04]));
let supOk = true;
const ms = []; for (let k = 0; k <= 4000; k++) ms.push(-25 + (50 * k) / 4000);
const conj = ms.map((m) => { let best = -Infinity; for (let i = 0; i < xs.length; i += 10) best = Math.max(best, m * xs[i] - g(xs[i])); return best; });
for (let i = 0; i < xs.length; i += 50) {
  const x = xs[i]; if (Math.abs(x) > 1.5) continue;
  let sup = -Infinity; for (let k = 0; k < ms.length; k++) sup = Math.max(sup, ms[k] * x - conj[k]);
  if (Math.abs(sup - envelope(x)) > 2e-3) supOk = false;
}
check('the supremum of the lines y = m x - g*(m) is the envelope', supOk);

console.log(failures ? `${failures} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failures ? 1 : 0);
