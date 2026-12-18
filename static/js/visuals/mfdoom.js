// Data-driven predictive control under a disturbance: DeePC with and without the MFDOOM correction.
//
// Plant, disturbance model and tuning follow the simulation in Section 5 of Barak & Grussler,
// "Model-Free Disturbance Observer with Online Modification: Listening to MFDOOM" (IFAC World Congress
// 2026, arXiv 2607.07082): the velocity of a DC motor, zero-order hold with Ts = 0.05 s,
//     x(t+1) = 0.010615 x(t) + 0.174131 (u(t) + v(t)),   y(t) = 26.363636 x(t),
// an input disturbance v = C_d w with w(t+1) = A_d w(t), A_d the rotation by 18 degrees per step (1 Hz),
// and Table 1: T_ini = 20, N = 5, Q = 1000, R = 0.1, K_g = 1, K_sigma = 1e5, T_ini,d = 2, K_gd = 1,
// K_Gamma = 1000; with sensor noise of +-0.005 rad/s, K_g = K_gd = 10, as in the paper.
// The website's own choices, not given in the paper: 60 samples of offline data with inputs drawn uniformly
// from [0, 4]; T_d = 20 recorded prediction errors; threshold eps = 0.02 rad/s; squared penalties, so that
// each step solves one linear (KKT) system; amplitude 0.15 of the disturbance; the reference; the window in
// which the disturbance acts, 5 s to 31 s; in one of the two scenarios a second frequency, 0.4 Hz from 18 s on
// (rotation by 7.2 degrees per step).
//
// Both controllers solve the same DeePC problem with the same offline data, which contain no disturbance.
// DeePC alone predicts with these data only. MFDOOM records the one-step prediction errors
// d_a = y*(0) - y_a, collects T_d of them once one exceeds eps, and from then on keeps a Hankel matrix of the
// last T_d errors, shifted at every step. Its rows D_p (T_ini,d of them) and D_f (N) predict the coming errors,
// d = D_f g_d with D_p g_d = d_ini, and the cost tracks the corrected prediction y - Gamma d, with the
// adaptive gain Gamma = 1/(1 + K_Gamma e_d^2), e_d = |d_a - d*(0)| (Algorithms 3 and 4 of the paper).
// tests/test_mfdoom.mjs checks the simulation; an independent implementation in Python gave the same
// trajectories.

import { SANS, palette, sizeCanvas, onResize, onThemeChange, buttonGroup, mulberry32, LabelLayer, setMath } from './_common.js';

export const PLANT = { a: 0.010615, b: 0.174131, c: 26.363636, ts: 0.05 };
export const TUNING = { Tini: 20, N: 5, Q: 1000, R: 0.1, Kg: 1, Ks: 1e5, TiniD: 2, Td: 20, Kgd: 1, KGamma: 1000, eps: 0.02 };
export const NOISY_GAINS = { Kg: 10, Kgd: 10 };
export const DATA = { T: 60, seed: 11, umin: 0, umax: 4 };
export const STEPS = 800;            // 40 s
export const AMPLITUDE = 0.15;
const NOISE_SEED = 29;

const rotation = (deg) => { const p = (deg * Math.PI) / 180; return [[Math.cos(p), Math.sin(p)], [-Math.sin(p), Math.cos(p)]]; };
export const AD_1HZ = [[0.951056, 0.309016], [-0.309016, 0.951056]];    // A_d as printed in the paper
export const SCENARIOS = {
  switch: { label: '1 Hz, then 0.4 Hz', windows: [[5, 18, AD_1HZ, '1 Hz'], [18, 31, rotation(7.2), '0.4 Hz']] },
  steady: { label: '1 Hz throughout', windows: [[5, 31, AD_1HZ, '1 Hz']] },
};

/** The reference: a sine, a ramp and steps, then a sine again (rad/s). */
export function reference(K = STEPS) {
  const r = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    const t = k * PLANT.ts;
    if (t < 10) r[k] = 6 + 2 * Math.sin((2 * Math.PI * t) / 5);
    else if (t < 18) r[k] = 6 + (4 * (t - 10)) / 8;
    else if (t < 26) r[k] = 4;
    else if (t < 30) r[k] = 8;
    else r[k] = 8 + 2 * Math.sin((2 * Math.PI * (t - 30)) / 5);
  }
  return r;
}

/** The input disturbance v(t) = C_d w(t), w(t+1) = A_d w(t), restarted at w = (amplitude, 0) in each window. */
export function disturbance(name, K = STEPS, amp = AMPLITUDE) {
  const v = new Float64Array(K); const on = new Uint8Array(K);
  for (const [t0, t1, Ad] of SCENARIOS[name].windows) {
    let w = [amp, 0];
    for (let k = Math.round(t0 / PLANT.ts); k < Math.min(Math.round(t1 / PLANT.ts), K); k++) {
      v[k] = w[0]; on[k] = 1;
      w = [Ad[0][0] * w[0] + Ad[0][1] * w[1], Ad[1][0] * w[0] + Ad[1][1] * w[1]];
    }
  }
  return { v, on };
}

/** Offline data of the undisturbed plant, from rest, with inputs drawn uniformly from [umin, umax]. */
export function offlineData({ T, seed, umin, umax } = DATA) {
  const rand = mulberry32(seed);
  const u = new Float64Array(T); const y = new Float64Array(T);
  let x = 0;
  for (let i = 0; i < T; i++) {
    u[i] = umin + (umax - umin) * rand();
    y[i] = PLANT.c * x;
    x = PLANT.a * x + PLANT.b * u[i];
  }
  return { u, y };
}

/** Sensor noise 0.01 (rand - 0.5), as in the paper: +-0.005 rad/s. */
export function sensorNoise(K = STEPS, seed = NOISE_SEED) {
  const rand = mulberry32(seed);
  return Float64Array.from({ length: K }, () => 0.01 * (rand() - 0.5));
}

// ---- small dense linear algebra --------------------------------------------------------------------

function hankel(w, L, from = 0, len = w.length - from) {
  const cols = len - L + 1;
  return Array.from({ length: L }, (_, i) => Float64Array.from({ length: cols }, (_, j) => w[from + i + j]));
}
/** s * A' B for A (m x n1) and B (m x n2), stored as rows. */
function gram(A, B, s = 1) {
  const n1 = A[0].length; const n2 = B[0].length;
  const G = Array.from({ length: n1 }, () => new Float64Array(n2));
  for (let k = 0; k < A.length; k++) {
    const a = A[k]; const b = B[k];
    for (let i = 0; i < n1; i++) { const ai = s * a[i]; if (ai === 0) continue; const Gi = G[i]; for (let j = 0; j < n2; j++) Gi[j] += ai * b[j]; }
  }
  return G;
}
/** Solves M z = b by Gaussian elimination with partial pivoting (M is overwritten). */
function solve(M, b) {
  const n = b.length;
  for (let k = 0; k < n; k++) {
    let p = k; let best = Math.abs(M[k][k]);
    for (let i = k + 1; i < n; i++) { const v = Math.abs(M[i][k]); if (v > best) { best = v; p = i; } }
    if (p !== k) { [M[k], M[p]] = [M[p], M[k]]; [b[k], b[p]] = [b[p], b[k]]; }
    const piv = M[k][k]; const Mk = M[k];
    for (let i = k + 1; i < n; i++) {
      const f = M[i][k] / piv; if (f === 0) continue;
      const Mi = M[i];
      for (let j = k; j < n; j++) Mi[j] -= f * Mk[j];
      b[i] -= f * b[k];
    }
  }
  const z = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= M[i][j] * z[j]; z[i] = s / M[i][i]; }
  return z;
}

/** Inverse of M by Gauss-Jordan elimination with partial pivoting. */
function inverse(Min) {
  const n = Min.length;
  const M = Min.map((r) => Float64Array.from(r));
  const I = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n); r[i] = 1; return r; });
  for (let k = 0; k < n; k++) {
    let p = k; let best = Math.abs(M[k][k]);
    for (let i = k + 1; i < n; i++) { const v = Math.abs(M[i][k]); if (v > best) { best = v; p = i; } }
    if (p !== k) { [M[k], M[p]] = [M[p], M[k]]; [I[k], I[p]] = [I[p], I[k]]; }
    const piv = M[k][k];
    for (let j = 0; j < n; j++) { M[k][j] /= piv; I[k][j] /= piv; }
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const f = M[i][k]; if (f === 0) continue;
      for (let j = 0; j < n; j++) { M[i][j] -= f * M[k][j]; I[i][j] -= f * I[k][j]; }
    }
  }
  return I;
}

// ---- the closed loop ---------------------------------------------------------------------------------

/**
 * One closed-loop run of DeePC (mfdoom = false) or DeePC with MFDOOM (mfdoom = true).
 * Returns the measured output y, the applied input u, the one-step prediction errors d, the gain Gamma and
 * the time at which MFDOOM started to correct (or -1).
 */
export function simulate({ r, v, noise, data, mfdoom, tuning = TUNING, delta = 1e-9 }) {
  const { Tini, N, Q, R, Kg, Ks, TiniD, Td, Kgd, KGamma, eps } = tuning;
  const K = r.length; const L = Tini + N;
  const U = hankel(data.u, L); const Y = hankel(data.y, L);
  const Up = U.slice(0, Tini); const Uf = U.slice(Tini); const Yp = Y.slice(0, Tini); const Yf = Y.slice(Tini);
  const ng = U[0].length;
  const QYfYf = gram(Yf, Yf, Q); const RUfUf = gram(Uf, Uf, R); const KsYpYp = gram(Yp, Yp, Ks);
  // The KKT system [[H, E'], [E, -delta I]] of the quadratic program. Its part for g and the constraint
  // U_p g = u_ini does not change, so its inverse is computed once; the part of MFDOOM (g_d and D_p g_d = d_ini)
  // is coupled to it only through -Q Gamma Y_f' D_f and is solved by block elimination at each step.
  // The constraint rows are scaled by sc (and delta by sc^2), which leaves the solution unchanged but brings
  // them to the size of H, so that the inverse is accurate.
  const n0 = ng + Tini;
  const KKT0 = Array.from({ length: n0 }, () => new Float64Array(n0));
  for (let i = 0; i < ng; i++) for (let j = 0; j < ng; j++) KKT0[i][j] = QYfYf[i][j] + RUfUf[i][j] + KsYpYp[i][j] + (i === j ? Kg : 0);
  let hmax = 0; for (let i = 0; i < ng; i++) hmax = Math.max(hmax, KKT0[i][i]);
  const sc = Math.sqrt(hmax);
  for (let i = 0; i < Tini; i++) { for (let j = 0; j < ng; j++) { KKT0[ng + i][j] = sc * Up[i][j]; KKT0[j][ng + i] = sc * Up[i][j]; } KKT0[ng + i][ng + i] = -delta * sc * sc; }
  const Ainv = inverse(KKT0); const A0 = new Float64Array(n0 * n0);
  for (let i = 0; i < n0; i++) A0.set(Ainv[i], i * n0);
  const nd = Td - (TiniD + N) + 1; const n1 = nd + TiniD;
  const Hc = new Float64Array(ng * nd); const X = new Float64Array(n0 * nd);
  const rhs0 = new Float64Array(n0); const z0 = new Float64Array(n0); const g = new Float64Array(ng);
  // start at rest, in the steady state of the reference's first value
  const uss = (r[0] * (1 - PLANT.a)) / (PLANT.c * PLANT.b);
  let x = (PLANT.b * uss) / (1 - PLANT.a);
  const uh = new Float64Array(K + Tini).fill(uss); const yh = new Float64Array(K + Tini).fill(PLANT.c * x);
  const dd = []; let phase = 'idle'; let Gamma = 0; let start = -1;
  const out = { y: new Float64Array(K), u: new Float64Array(K), d: new Float64Array(K), gamma: new Float64Array(K), start: -1 };
  const rr = new Float64Array(N);
  for (let k = 0; k < K; k++) {
    for (let j = 0; j < N; j++) rr[j] = r[Math.min(k + j, K - 1)];
    for (let i = 0; i < ng; i++) {
      let s1 = 0; for (let j = 0; j < N; j++) s1 += Yf[j][i] * rr[j];
      let s2 = 0; for (let j = 0; j < Tini; j++) s2 += Yp[j][i] * yh[k + j];
      rhs0[i] = Q * s1 + Ks * s2;
    }
    for (let i = 0; i < Tini; i++) rhs0[ng + i] = sc * uh[k + i];
    for (let i = 0; i < n0; i++) { let s1 = 0; const o = i * n0; for (let j = 0; j < n0; j++) s1 += A0[o + j] * rhs0[j]; z0[i] = s1; }
    const active = mfdoom && phase === 'active';
    let dStar0 = 0;
    if (active) {
      // D_p(i, j) = dd[i + j], D_f(i, j) = dd[TiniD + i + j]: the Hankel matrix of the recorded errors
      for (let m = 0; m < ng; m++) for (let j = 0; j < nd; j++) {
        let s1 = 0; for (let i = 0; i < N; i++) s1 += Yf[i][m] * dd[TiniD + i + j];
        Hc[m * nd + j] = -Q * Gamma * s1;
      }
      for (let rIdx = 0; rIdx < n0; rIdx++) {
        const o = rIdx * n0;
        for (let j = 0; j < nd; j++) { let s1 = 0; for (let m = 0; m < ng; m++) s1 += A0[o + m] * Hc[m * nd + j]; X[rIdx * nd + j] = s1; }
      }
      const S = Array.from({ length: n1 }, () => new Float64Array(n1)); const rhs1 = new Float64Array(n1);
      for (let i = 0; i < nd; i++) {
        for (let j = 0; j < nd; j++) {
          let hd = 0; for (let t = 0; t < N; t++) hd += dd[TiniD + t + i] * dd[TiniD + t + j];
          let s2 = 0; for (let m = 0; m < ng; m++) s2 += Hc[m * nd + i] * X[m * nd + j];
          S[i][j] = Q * Gamma * Gamma * hd + (i === j ? Kgd : 0) - s2;
        }
        let fd = 0; for (let t = 0; t < N; t++) fd += dd[TiniD + t + i] * rr[t];
        let s3 = 0; for (let m = 0; m < ng; m++) s3 += Hc[m * nd + i] * z0[m];
        rhs1[i] = -Q * Gamma * fd - s3;
      }
      for (let i = 0; i < TiniD; i++) {
        for (let j = 0; j < nd; j++) { S[nd + i][j] = dd[i + j]; S[j][nd + i] = dd[i + j]; }
        S[nd + i][nd + i] = -delta; rhs1[nd + i] = dd[Td - TiniD + i];
      }
      const z1 = solve(S, rhs1);
      for (let i = 0; i < n0; i++) { let s1 = 0; const o = i * nd; for (let j = 0; j < nd; j++) s1 += X[o + j] * z1[j]; z0[i] -= s1; }
      for (let j = 0; j < nd; j++) dStar0 += dd[TiniD + j] * z1[j];
    }
    for (let i = 0; i < ng; i++) g[i] = z0[i];
    let u0 = 0; let y0 = 0;
    for (let i = 0; i < ng; i++) { u0 += Uf[0][i] * g[i]; y0 += Yf[0][i] * g[i]; }
    // the plant: y(t) = c x(t) (no feedthrough) plus sensor noise; then u*(0) acts together with the disturbance
    const y = PLANT.c * x + noise[k];
    out.y[k] = y; out.u[k] = u0;
    x = PLANT.a * x + PLANT.b * (u0 + v[k]);
    uh[Tini + k] = u0; yh[Tini + k] = y;
    const da = y0 - y; out.d[k] = da;
    if (mfdoom) {
      if (phase === 'idle' && Math.abs(da) >= eps) phase = 'collect';
      if (phase === 'collect') {
        dd.push(da);
        if (dd.length >= Td) { phase = 'active'; Gamma = 1; start = k + 1; }
      } else if (phase === 'active') {
        const ed = Math.abs(da - dStar0);
        dd.shift(); dd.push(da);
        Gamma = 1 / (1 + KGamma * ed * ed);
      }
    }
    out.gamma[k] = Gamma;
  }
  out.start = start;
  return out;
}

const rms = (e, mask) => { let s = 0; let n = 0; for (let k = 0; k < e.length; k++) if (!mask || mask[k]) { s += e[k] * e[k]; n++; } return n ? Math.sqrt(s / n) : 0; };

/** Both controllers on one scenario, with or without sensor noise. */
export function run(name = 'switch', noisy = false) {
  const r = reference(); const { v, on } = disturbance(name);
  const noise = noisy ? sensorNoise() : new Float64Array(STEPS);
  const data = offlineData();
  const tuning = noisy ? { ...TUNING, ...NOISY_GAINS } : TUNING;
  const deepc = simulate({ r, v, noise, data, mfdoom: false, tuning });
  const mf = simulate({ r, v, noise, data, mfdoom: true, tuning });
  const err = (o) => o.y.map((y, k) => y - r[k]);
  const eD = err(deepc); const eM = err(mf);
  return { name, noisy, r, v, on, deepc, mfdoom: mf, eD, eM,
    rmsOn: { deepc: rms(eD, on), mfdoom: rms(eM, on) }, rmsAll: { deepc: rms(eD), mfdoom: rms(eM) } };
}

// ---- the figure --------------------------------------------------------------------------------------

export function mount(root, { mode = 'full' } = {}) {
  const thumb = mode === 'thumb';
  const state = { scenario: 'switch', noisy: false, width: 0, height: 0, colors: palette(root), res: null };
  const cache = new Map();
  const result = () => {
    const key = `${state.scenario}/${state.noisy}`;
    if (!cache.has(key)) cache.set(key, run(state.scenario, state.noisy));
    return cache.get(key);
  };

  let legend = null;
  if (!thumb) {
    const info = document.createElement('p');
    info.className = 'viz-tf';
    setMath(info, ['The velocity of a DC motor, ', { tex: 'G(z) = \\dfrac{4.59}{z - 0.0106}' }, ' with sampling time 0.05 s, under a sinusoidal input disturbance (shaded). ',
      'Both controllers predict from the same 60 samples of undisturbed data; MFDOOM adds a Hankel matrix of its last 20 prediction errors.']);
    root.appendChild(info);
    legend = document.createElement('div');
    legend.className = 'viz-legend';
    legend.innerHTML = '<span class="lg-item"><span class="lg-dash"></span><span class="lg-ref"></span></span>'
      + '<span class="lg-item"><span class="lg-line lg-muted"></span>DeePC</span>'
      + '<span class="lg-item"><span class="lg-line"></span>DeePC with MFDOOM</span>'
      + '<span class="lg-item"><span class="lg-band"></span>disturbance acts</span>';
    setMath(legend.querySelector('.lg-ref'), ['reference ', { tex: 'r(t)' }]);
    root.appendChild(legend);
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    controls.appendChild(buttonGroup('Disturbance', Object.entries(SCENARIOS).map(([value, s]) => ({ value, label: s.label })), state.scenario,
      (v) => { state.scenario = v; draw(); }));
    controls.appendChild(buttonGroup('Sensor noise', [{ value: 'off', label: 'None' }, { value: 'on', label: '±0.005 rad/s' }], 'off',
      (v) => { state.noisy = v === 'on'; draw(); }));
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  function layout() {
    const W = state.width; const H = state.height;
    const left = thumb ? 6 : 44; const right = W - (thumb ? 6 : 10);
    if (thumb) return { W, H, left, right, panels: [null, { top: 8, bottom: H - 8 }] };
    const top1 = 30; const gap = 46; const bottom2 = H - 34;
    const h = bottom2 - top1 - gap; const h1 = Math.round(h * 0.58);
    return { W, H, left, right, panels: [{ top: top1, bottom: top1 + h1 }, { top: top1 + h1 + gap, bottom: bottom2 }] };
  }

  function draw() {
    if (!state.width) return;
    const res = result(); state.res = res;
    const ctx = sizeCanvas(canvas, state.width, state.height);
    ctx.clearRect(0, 0, state.width, state.height);
    const L = layout(); const c = state.colors; const K = res.r.length;
    const X = (k) => L.left + (k / (K - 1)) * (L.right - L.left);
    if (labels) labels.begin();

    // the windows in which the disturbance acts, across both panels
    const pTop = (L.panels[0] || L.panels[1]).top; const pBot = L.panels[1].bottom;
    ctx.fillStyle = c.paper3;
    for (const [t0, t1, , tag] of SCENARIOS[state.scenario].windows) {
      const x0 = X(Math.round(t0 / PLANT.ts)); const x1 = X(Math.min(Math.round(t1 / PLANT.ts), K - 1));
      ctx.fillRect(x0, pTop, x1 - x0, pBot - pTop);
      if (labels) labels.put(`band-${t0}`, [tag], x0 + 5, pTop + 4, { cls: 'ui', size: 12 });
    }

    const line = (vals, P, lo, hi, color, width, dash) => {
      const Y = (v) => P.bottom - ((v - lo) / (hi - lo)) * (P.bottom - P.top);
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
      ctx.beginPath();
      for (let k = 0; k < K; k++) { const yy = Math.max(P.top - 2, Math.min(P.bottom + 2, Y(vals[k]))); if (k) ctx.lineTo(X(k), yy); else ctx.moveTo(X(k), yy); }
      ctx.stroke(); ctx.setLineDash([]);
      return Y;
    };

    // tracking error y - r
    const P2 = L.panels[1];
    let em = 0; for (let k = 0; k < K; k++) em = Math.max(em, Math.abs(res.eD[k]), Math.abs(res.eM[k]));
    em = Math.ceil(em * 11) / 10;
    const Y2 = (v) => P2.bottom - ((v + em) / (2 * em)) * (P2.bottom - P2.top);
    ctx.strokeStyle = c.ruleStrong; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(L.left, Math.round(Y2(0)) + 0.5); ctx.lineTo(L.right, Math.round(Y2(0)) + 0.5); ctx.stroke();
    line(res.eD, P2, -em, em, c.ink3, thumb ? 1.2 : 1.4);
    line(res.eM, P2, -em, em, c.plus, thumb ? 1.4 : 1.7);

    if (!thumb) {
      // velocity and reference
      const P1 = L.panels[0];
      let lo = Infinity; let hi = -Infinity;
      for (const s of [res.r, res.deepc.y, res.mfdoom.y]) for (const v of s) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      lo = Math.floor(lo - 0.5); hi = Math.ceil(hi + 0.5);
      line(res.deepc.y, P1, lo, hi, c.ink3, 1.4);
      line(res.mfdoom.y, P1, lo, hi, c.plus, 1.7);
      const Y1 = line(res.r, P1, lo, hi, c.ink, 1.2, [5, 4]);
      // axes and ticks
      ctx.strokeStyle = c.rule; ctx.lineWidth = 1;
      for (const P of [P1, P2]) ctx.strokeRect(L.left + 0.5, P.top + 0.5, L.right - L.left - 1, P.bottom - P.top - 1);
      ctx.font = `12px ${SANS}`; ctx.fillStyle = c.ink3; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const step = hi - lo > 8 ? 4 : 2;
      for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ctx.fillText(String(v), L.left - 6, Y1(v));
      for (const v of [-em, 0, em]) ctx.fillText((Math.abs(v) < 1e-12 ? '0' : v.toFixed(1)).replace('-', '−'), L.left - 6, Y2(v));
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const tEnd = (K - 1) * PLANT.ts;
      for (let t = 0; t <= tEnd + 1e-9; t += 5) if (X(t / PLANT.ts) < L.right - 70) ctx.fillText(String(t), X(t / PLANT.ts), P2.bottom + 6);
      labels.put('title1', ['Velocity in rad/s'], L.left, 12, { cls: 'ui', size: 13 });
      labels.put('title2', ['Tracking error ', { tex: 'y(t) - r(t)' }, ' in rad/s'], L.left, P1.bottom + 26, { cls: 'ui', size: 13 });
      labels.put('time', ['time ', { tex: 't' }, ' in s'], L.right, P2.bottom + 13, { ax: 1, cls: 'ui', size: 12 });
    }
    if (labels) labels.end();

    const f = (x) => x.toFixed(x < 0.1 ? 3 : 2);
    canvas.setAttribute('aria-label', `Motor velocity and tracking error under a sinusoidal input disturbance. Root-mean-square tracking error while the disturbance acts: DeePC ${f(res.rmsOn.deepc)} rad/s, DeePC with MFDOOM ${f(res.rmsOn.mfdoom)} rad/s.`);
    if (!status) return;
    const s0 = res.mfdoom.start;
    const change = Math.round(SCENARIOS[state.scenario].windows[0][1] / PLANT.ts);     // the frequency change, or the end
    let settled = 0; let deepcMax = 0;
    for (let k = s0 + 20; k < change; k++) settled = Math.max(settled, Math.abs(res.eM[k]));
    for (let k = 0; k < K; k++) if (res.on[k]) deepcMax = Math.max(deepcMax, Math.abs(res.eD[k]));
    const small = settled < 0.001 ? 'stays below 0.001\u00a0rad/s' : `stays below ${(Math.ceil(settled * 100) / 100).toFixed(2)}\u00a0rad/s`;
    setMath(status, ['While the disturbance acts, the tracking error has a root-mean-square value of ', { text: `${f(res.rmsOn.deepc)}\u00a0rad/s`, cls: 'strong' },
      ' with DeePC and ', { text: `${f(res.rmsOn.mfdoom)}\u00a0rad/s`, cls: 'strong' }, ' with MFDOOM. ',
      `MFDOOM collects 20 prediction errors first and corrects from ${(s0 * PLANT.ts).toFixed(2)}\u00a0s on; one second later its error ${small}`,
      state.scenario === 'switch'
        ? `, until the frequency changes at 18\u00a0s, after which it adapts from its shifted error data. DeePC alone keeps errors of up to ${deepcMax.toFixed(2)}\u00a0rad/s until the disturbance ends.`
        : `. When the disturbance stops at 31\u00a0s, the outdated correction causes a brief error until the adaptive gain suppresses it. DeePC alone keeps errors of up to ${deepcMax.toFixed(2)}\u00a0rad/s while the disturbance acts.`]);
  }

  function resize(w) {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(420, Math.max(360, w * 0.5)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { state.colors = palette(root); draw(); });
  resize(root.clientWidth);
  return { draw };
}
