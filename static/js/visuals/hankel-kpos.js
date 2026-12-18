// Balanced truncation of a Hankel k-positive system: the dominant relaxation dynamics are retained.
//
// Background (Grussler & Sepulchre, "Variation diminishing linear time-invariant systems", Automatica
// 2022; Grussler, Damm & Sepulchre, "Balanced truncation of k-positive systems", IEEE TAC 2022). A system
// is Hankel k-positive if all minors of order up to k of its Hankel matrix are nonnegative; k = 1 is
// external positivity. With distinct poles, such a system is dominated by a relaxation system of order
// k: G(z) = sum_{i=1}^{k} r_i/(z - p_i) + G_rest(z) with r_i > 0, p_i >= 0, where G_rest has the poles of
// smaller magnitude (Proposition 4 of the TAC paper). Balanced truncation to an order r <= k, with
// sigma_r != sigma_{r+1}, gives a relaxation system again (Theorem 1: a Hankel totally positive
// approximation, i.e. a sum of first-order lags with positive residues and nonnegative poles,
// Corollary 3). A relaxation system sum_i r_i/(z - p_i) has the realization A = diag(p_i),
// b = c' = (sqrt(r_i)) without negative entries, so the reduced model is even internally positive.
//
// The system of the figure: G(z) = 1/(z - 0.9) + 1/(z - 0.6) + 1/(z - 0.5) - rho/(z - 0.4) + 1/(z - 0.3),
// a sum of four positive first-order lags minus one. With rho = 4, 2.3, 1.1 it is Hankel k-positive for
// k = 1, 2, 3 but not (k + 1)-positive (thresholds 4, 2.364, 1.141; at rho = 4 the impulse response
// starts at g(1) = 0). Its balanced truncation is a relaxation system exactly for r <= k, so the bound
// of Theorem 1 is sharp here. For k = 2, 3 the reduced impulse responses still stay positive beyond k:
// what is lost is the structure (complex poles or a negative residue), not the sign. For k = 1 the
// sign is lost too, slightly: at orders 2, 3, 4 the reduced response starts below zero (-0.21 % of the
// peak at order 2), which the figure marks with a ring.
// Checked in tests/test_bt.mjs, which also checks the example of Section 6 of the TAC paper (whose
// poles are (10 - j)/10; the arXiv version prints 1/(10 - j)). The figure itself is in _truncation.js.

import { buttonGroup, setMath } from './_common.js';
import { zeros } from './_linalg.js';
import { makeExample, reducedModel, mountTruncation, sig, pct, polesTex, sumTex, tinyDip } from './_truncation.js';

export const RHO = [4, 2.3, 1.1];        // rho for k = 1, 2, 3

export function kPositiveSystem(rho) {
  const poles = [0.9, 0.6, 0.5, 0.3, 0.4];
  const n = poles.length;
  const A = zeros(n, n); const B = zeros(n, 1); const C = zeros(1, n);
  poles.forEach((p, i) => { A[i][i] = p; B[i][0] = 1; C[0][i] = i < n - 1 ? 1 : -rho; });
  return { A, B, C };
}

const examples = new Map();
/** The system that is Hankel k-positive but not (k + 1)-positive, k = 1, 2, 3, with its balanced truncation. */
export function example(k) {
  if (!examples.has(k)) examples.set(k, makeExample(kPositiveSystem(RHO[k - 1]), 30, { k, rho: RHO[k - 1] }));
  return examples.get(k);
}
export { reducedModel };

/** G(z) with its k dominant first-order lags marked; in pieces, so that a narrow screen can break the line. */
function tf(ex) {
  const lag = (p) => `\\dfrac{1}{z - ${p}}`;
  const dominant = [0.9, 0.6, 0.5].slice(0, ex.k).map(lag).join(' + ');
  const rest = [0.6, 0.5].slice(ex.k - 1).map((p) => ({ tex: `{} + ${lag(p)}` }));
  // The label is set in two lines, and for a single lag it is allowed to stick out on both sides,
  // so that it never pushes the terms of the sum apart.
  const out = ex.k === 1 ? '\\mkern-40mu' : '';
  const label = `${out}\\substack{\\text{relaxation system} \\\\ \\text{of order } k \\,=\\, ${ex.k}}${out}`;
  return [{ tex: `G(z) = \\underbrace{${dominant}}_{${label}}` }, ...rest,
    { tex: `{} - \\dfrac{${ex.rho}}{z - 0.4}` }, { tex: `{} + ${lag(0.3)}` },
    ...(ex.k === 1
      ? [': Hankel 1-positive, i.e. externally positive, with ', { tex: 'g(1) = 0' }, ', but not 2-positive.']
      : [`: Hankel ${ex.k}-positive, but not ${ex.k + 1}-positive.`])];
}

function status(ex, r, red) {
  const reach = [` dips to ${pct(red.mn / ex.max)} of the full model's peak at time step `, { tex: `t = ${red.at}` },
    `${tinyDip(ex, red) ? ' (ringed)' : ''}, so a nonnegative input can produce a negative output.`];
  const showSum = r <= 4 && red.pf.every(({ p }) => Math.abs(p.im) <= 1e-8);
  const model = showSum ? [{ tex: sumTex(red.pf) }] : ['The reduced model of order ', { tex: `r = ${r}` }];
  if (red.relax) {
    return [...model, ' is a relaxation system again, a sum of first-order lags with positive residues',
      ...(r <= ex.k ? [', as guaranteed for ', { tex: 'r \\le k' }, '.'] : [', even beyond the guaranteed order ', { tex: `k = ${ex.k}` }, '.']),
      ' It is therefore even internally positive: ', { tex: 'A = \\mathrm{diag}(p_i),\\ b = c^\\top = (\\sqrt{r_i})' }, ' has no negative entries.'];
  }
  const complex = red.pf.some(({ p }) => Math.abs(p.im) > 1e-8);
  const neg = red.pf.find(({ p, res }) => Math.abs(p.im) <= 1e-8 && res.re <= 0);
  const why = complex
    ? [' has poles ', { tex: polesTex(red.pf) }, ': because of the complex pair, it is not a relaxation system']
    : [' is not a relaxation system', ...(showSum || !neg ? [': one residue is negative'] : [' (residue ', { tex: sig(neg.res.re) }, ' at ', { tex: `z = ${sig(neg.p.re)}` }, ')'])];
  const lead = complex ? ['The reduced model of order ', { tex: `r = ${r}` }] : model;
  return [...(red.negative ? [{ text: 'Positivity lost. ', cls: 'bad' }] : []), ...lead, ...why,
    ...(red.negative ? ['; it', ...reach] : ['. Its impulse response stays positive: beyond order ', { tex: 'k' }, ', the structure is lost, not the sign.'])];
}

export function mount(root, opts) {
  return mountTruncation(root, opts, {
    state: { k: 2, r: 2 },
    example: (state) => example(state.k),
    tf,
    status,
    controls: (state, update) => {
      const group = buttonGroup('k', RHO.map((_, i) => ({ value: i + 1, label: String(i + 1) })), state.k, (v) => { state.k = Number(v); update(); });
      group.setAttribute('aria-label', 'Hankel positivity degree k');
      setMath(group.querySelector('.viz-group-label'), [{ tex: 'k' }]);
      return [group];
    },
  });
}
