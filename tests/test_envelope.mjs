// Checks of the convex-envelope figure (static/js/visuals/envelope.js):
// g(x) = x^4 - 2x^2 + 0.4x, its convex envelope (g for |x| >= 1, the chord -1 + 0.4x
// for |x| <= 1), and the highest line of each slope below g.
// Run: node tests/test_envelope.mjs
import { g, envelope, support, CHORD } from '../static/js/visuals/envelope.js';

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

console.log(failures ? `${failures} of ${checks} checks failed` : `all ${checks} checks passed`);
process.exit(failures ? 1 : 0);
