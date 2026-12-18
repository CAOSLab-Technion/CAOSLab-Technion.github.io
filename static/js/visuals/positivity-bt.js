// Positivity destroyed by model order reduction: balanced truncation of a series interconnection.
//
// G(z) = 0.4^9 z^9 / (z - 0.6)^10 is a series interconnection of ten first-order lags without its dead
// time. Ten compartments form a chain; each keeps 60 % of its content per time step and passes 40 % on
// to the next one, and the input enters the first compartment. With the content of the last compartment
// as output, the transfer function is 0.4^9/(z - 0.6)^10, whose impulse response is zero for nine steps.
// The factor z^9 removes these: the output is C A^9 x, i.e. what the last compartment will hold nine
// steps later if no further input arrives. A, B and C A^9 are nonnegative, so the system is internally
// and externally positive; its impulse response is g(t) = binom(t + 8, 9) 0.4^9 0.6^(t-1), with
// g_1 = 0.4^9 and the peak at k = 14. It is not Hankel 2-positive.
// Balanced truncation to order 1 is the exponential 0.0855 * 0.975^(k-1) and stays positive (Corollary 4
// of Grussler, Damm & Sepulchre, "Balanced truncation of k-positive systems", IEEE TAC 2022). Orders 2,
// 3 and 4 have complex poles and a negative part: -31 % of the peak at order 2 (H-infinity error 16 % of
// ||G||), -2.8 % at order 3 (2.8 %) and -0.37 % at order 4 (0.32 %). Order 5 is positive again
// (0.023 %). The remaining Hankel singular values are below 10^-3, so the figure stops at order 5.
// Checked in tests/test_bt.mjs. The figure itself is in _truncation.js.

import { zeros, matmul } from './_linalg.js';
import { makeExample, reducedModel, hinfError, mountTruncation, sig, pct, polesTex, tinyDip } from './_truncation.js';

export const CHAIN = { n: 10, keep: 0.6, steps: 50, maxOrder: 5 };

/** The chain of n compartments with the output C A^(n-1) x: z^(n-1) times the chain's transfer function,
 *  because C A^j B = 0 for j < n - 1. */
export function chainSystem() {
  const { n, keep } = CHAIN;
  const A = zeros(n, n);
  for (let i = 0; i < n; i++) { A[i][i] = keep; if (i > 0) A[i][i - 1] = 1 - keep; }
  const B = zeros(n, 1); B[0][0] = 1;
  let C = zeros(1, n); C[0][n - 1] = 1;
  for (let j = 1; j < n; j++) C = matmul(C, A);
  return { A, B, C };
}

let chain = null;
/** The chain, its impulse response and its balanced truncation. */
export function example() {
  if (!chain) chain = makeExample(chainSystem(), CHAIN.steps, { maxOrder: CHAIN.maxOrder });
  return chain;
}
export { reducedModel, hinfError };

const tf = () => [{ tex: 'G(z) = \\dfrac{0.4^{9}\\,z^{9}}{(z - 0.6)^{10}}' },
  ': a series interconnection of ten first-order lags; the factor ', { tex: 'z^9' },
  ' removes its dead time. Externally positive, but not Hankel 2-positive.'];

function status(ex, r, red) {
  const error = [' ', { tex: '\\mathcal{H}_\\infty' }, ' error relative to ', { tex: '\\|G\\|_\\infty' }, `: ${pct(hinfError(ex, red))}.`];
  if (!red.negative) {
    const first = red.pf.length === 1 ? red.pf[0] : null;
    return ['The reduced model of order ', { tex: `r = ${r}` },
      ...(first ? [' is the exponential ', { tex: `\\hat g(t) = ${sig(first.res.re)} \\cdot ${sig(first.p.re)}^{\\,t-1}` }, ' and'] : []),
      ' stays positive', r === 1 ? ': truncation to first order keeps an externally positive system positive.' : '.', ...error];
  }
  return [{ text: 'Positivity lost. ', cls: 'bad' }, 'The reduced model of order ', { tex: `r = ${r}` },
    ...(r <= 3 ? [' (poles ', { tex: polesTex(red.pf) }, ')'] : []),
    ` dips to ${pct(red.mn / ex.max)} of the full model's peak at time step `, { tex: `t = ${red.at}` },
    `${tinyDip(ex, red) ? ' (ringed)' : ''}, so a nonnegative input can produce a negative output.`, ...error];
}

export function mount(root, opts) {
  return mountTruncation(root, opts, { state: { r: 2 }, example, tf, status });
}
