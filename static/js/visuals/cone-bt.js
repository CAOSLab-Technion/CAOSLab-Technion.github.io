// Positive cone-balanced truncation next to balanced truncation, for a series interconnection with a
// dominant lag.
//
// G(z) = 0.65^9 z^9 / ((z - 0.35)^9 (z - 0.97)): ten compartments in a chain, as in positivity-bt.js, but
// nine of them keep 35 % of their content per time step and the last one keeps 97 %. The output is again
// what the last compartment will hold nine steps later (C A^9 x), so there is no dead time. The system is
// internally and externally positive; g_1 = 0.65^9, the peak is at k = 11 and ||G|| = G(1) = 1/0.03.
// Why not the chain of positivity-bt.js itself: a second-order cone certificate A'KA - gamma K <= 0, with
// one negative eigenvalue of K, needs |lambda_2|^2 <= gamma <= lambda_1^2 for a dominant real eigenvalue
// lambda_1 of A, and ten equal eigenvalues in one Jordan block admit no such cone. With one slow lag the
// certificate exists, provided the other lags are fast enough (see the README).
//
// Balanced truncation of order 2 has an H-infinity error of 1.4 % of ||G|| but starts at -11 % of the
// peak; orders 1, 3 and 4 stay positive. Positive cone-balanced truncation (Grussler & Rantzer, "On
// second-order cone positive systems", SIAM J. Control Optim. 2021, Theorem 2 and Algorithm 2, carried
// over to discrete time) stays positive at every order. Errors: 11.3 %, 3.6 %, 0.24 %, 0.021 % for orders
// 1 to 4, against 11.5 %, 1.4 %, 0.12 %, 0.006 % for balanced truncation.
// The cone-balanced models are computed by tests/pcbt_design.py and embedded in _cone-data.js: for each
// order the gamma with the smallest H-infinity error, the reduced model in cone coordinates and the
// diagonal of its certificate K = diag(-s_1, s_2, ...). tests/test_bt.mjs checks every embedded model:
// its certificate, a nonnegative impulse response and the quoted errors. The figure is in _truncation.js.

import { zeros, matmul, impulse, partialFractions } from './_linalg.js';
import { makeExample, reducedModel, hinfError, mountTruncation, sig, pct, polesTex, tinyDip } from './_truncation.js';
import { CONE } from './_cone-data.js';

export { CONE, reducedModel, hinfError };

/** The chain of n compartments, n - 1 with the share `fast` and the last with the share `slow`, and the
 *  output C A^(n-1) x. */
export function coneSystem() {
  const { n, fast, slow } = CONE;
  const keep = (i) => (i === n - 1 ? slow : fast);
  const A = zeros(n, n);
  for (let i = 0; i < n; i++) { A[i][i] = keep(i); if (i > 0) A[i][i - 1] = 1 - keep(i - 1); }
  const B = zeros(n, 1); B[0][0] = 1;
  let C = zeros(1, n); C[0][n - 1] = 1;
  for (let j = 1; j < n; j++) C = matmul(C, A);
  return { A, B, C };
}

/** The cone-balanced model of order r: realization, impulse response, poles and sign. */
export function coneModel(ex, r) {
  if (ex.cone.has(r)) return ex.cone.get(r);
  const m = CONE.models[r - 1];
  const sys = { A: m.A.map((row) => Float64Array.from(row)), B: m.B.map((b) => Float64Array.of(b)), C: [Float64Array.from(m.C)] };
  const h = impulse(sys, ex.K);
  let mn = Infinity; let at = 0; let mx = -Infinity;
  for (let t = 1; t <= ex.K; t++) {
    if (h[t] < mn) { mn = h[t]; at = t; }
    mx = Math.max(mx, h[t]);
  }
  const model = { sys, h, pf: partialFractions(sys), mn, at, mx, negative: mn < -1e-9 * ex.max, gamma: m.gamma, s: m.s };
  ex.cone.set(r, model);
  return model;
}

let chain = null;
/** The chain, its impulse response, its balanced truncation and its cone-balanced models. */
export function example() {
  if (!chain) {
    chain = makeExample(coneSystem(), CONE.steps, { maxOrder: CONE.models.length });
    chain.cone = new Map();
    for (const m of CONE.models) {
      const c = coneModel(chain, m.order);
      chain.lo = Math.min(chain.lo, c.mn); chain.hi = Math.max(chain.hi, c.mx);
    }
  }
  return chain;
}

const tf = () => [{ tex: 'G(z) = \\dfrac{0.65^{9}\\,z^{9}}{(z - 0.35)^{9}\\,(z - 0.97)}' },
  ': a series interconnection of nine fast lags and one slow lag, again without dead time. Its dominant pole ',
  { tex: '0.97' }, ' admits a second-order cone certificate.'];

function status(ex, r, red, cone) {
  const norm = { tex: '\\|G\\|_\\infty' };
  const hinf = { tex: '\\mathcal{H}_\\infty' };
  const eb = pct(hinfError(ex, red), true); const ec = pct(hinfError(ex, cone), true);
  const gamma = [' (', { tex: `\\gamma = ${sig(cone.gamma)}` }, r <= 3 ? '; poles ' : '', ...(r <= 3 ? [{ tex: polesTex(cone.pf) }] : []), ')'];
  if (cone.negative) {      // does not happen with the embedded models
    return [{ text: 'Both reduced models turn negative. ', cls: 'bad' }, hinf, ' errors relative to ', norm, `: balanced truncation ${eb}, cone-balanced truncation ${ec}.`];
  }
  if (!red.negative) {
    return ['At order ', { tex: `r = ${r}` }, ' both reduced models stay positive. ', hinf, ' error relative to ', norm,
      `: balanced truncation ${eb}, cone-balanced truncation ${ec}`, ...gamma, '.'];
  }
  return [{ text: 'Balanced truncation loses positivity. ', cls: 'bad' }, 'At order ', { tex: `r = ${r}` },
    ` it dips to ${pct(red.mn / ex.max)} of the full model's peak at time step `, { tex: `t = ${red.at}` },
    `${tinyDip(ex, red) ? ' (ringed)' : ''}, with an `, hinf, ` error of ${eb} of `, norm,
    `. Cone-balanced truncation stays positive, with an error of ${ec}`, ...gamma, '.'];
}

export function mount(root, opts) {
  return mountTruncation(root, opts, { state: { r: 2 }, example, tf, status,
    second: { name: 'cone-balanced truncation', model: coneModel } });
}
