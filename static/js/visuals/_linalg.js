// Small dense linear algebra for the interactive figures (matrices as arrays of rows).

export function zeros(m, n) { return Array.from({ length: m }, () => new Float64Array(n)); }
export function eye(n) { const I = zeros(n, n); for (let i = 0; i < n; i++) I[i][i] = 1; return I; }
export function transpose(A) {
  const m = A.length; const n = A[0].length; const T = zeros(n, m);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) T[j][i] = A[i][j];
  return T;
}
export function matmul(A, B) {
  const m = A.length; const k = B.length; const n = B[0].length; const C = zeros(m, n);
  for (let i = 0; i < m; i++) {
    const Ai = A[i]; const Ci = C[i];
    for (let p = 0; p < k; p++) {
      const a = Ai[p]; if (a === 0) continue;
      const Bp = B[p];
      for (let j = 0; j < n; j++) Ci[j] += a * Bp[j];
    }
  }
  return C;
}
export function add(A, B) { return A.map((r, i) => r.map((x, j) => x + B[i][j])); }
export function normF(A) { let s = 0; for (const r of A) for (const x of r) s += x * x; return Math.sqrt(s); }

/** One-sided Jacobi SVD of an m x n matrix (m >= n): A = U diag(s) V^T, s descending. */
export function svd(Ain) {
  const m = Ain.length; const n = Ain[0].length;
  const A = Ain.map((r) => Float64Array.from(r));
  const V = eye(n);
  for (let sweep = 0; sweep < 80; sweep++) {
    let off = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        let alpha = 0; let beta = 0; let gamma = 0;
        for (let i = 0; i < m; i++) {
          const ap = A[i][p]; const aq = A[i][q];
          alpha += ap * ap; beta += aq * aq; gamma += ap * aq;
        }
        if (gamma === 0 || Math.abs(gamma) <= 1e-15 * Math.sqrt(alpha * beta)) continue;
        off = Math.max(off, Math.abs(gamma) / Math.sqrt(alpha * beta));
        const zeta = (beta - alpha) / (2 * gamma);
        const t = Math.sign(zeta || 1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const c = 1 / Math.sqrt(1 + t * t); const s = c * t;
        for (let i = 0; i < m; i++) {
          const ap = A[i][p]; const aq = A[i][q];
          A[i][p] = c * ap - s * aq; A[i][q] = s * ap + c * aq;
        }
        for (let i = 0; i < n; i++) {
          const vp = V[i][p]; const vq = V[i][q];
          V[i][p] = c * vp - s * vq; V[i][q] = s * vp + c * vq;
        }
      }
    }
    if (off < 1e-15) break;
  }
  const sv = new Float64Array(n);
  for (let j = 0; j < n; j++) { let s = 0; for (let i = 0; i < m; i++) s += A[i][j] * A[i][j]; sv[j] = Math.sqrt(s); }
  const order = [...sv.keys()].sort((a, b) => sv[b] - sv[a]);
  const U = zeros(m, n); const Vs = zeros(n, n); const s = new Float64Array(n);
  order.forEach((j, k) => {
    s[k] = sv[j];
    for (let i = 0; i < m; i++) U[i][k] = sv[j] > 0 ? A[i][j] / sv[j] : 0;
    for (let i = 0; i < n; i++) Vs[i][k] = V[i][j];
  });
  return { U, s, V: Vs };
}

/** Solve X = A X A^T + Q (stable A) by the doubling iteration. */
export function stein(A, Q) {
  let X = Q.map((r) => Float64Array.from(r));
  let Ak = A.map((r) => Float64Array.from(r));
  for (let k = 0; k < 60; k++) {
    const AX = matmul(matmul(Ak, X), transpose(Ak));
    X = add(X, AX);
    Ak = matmul(Ak, Ak);
    if (normF(Ak) < 1e-30) break;
  }
  return X;
}

/** Square-root balanced truncation of a discrete-time system (A, B, C).
 *  Returns Hankel singular values and a function giving the order-r model. */
export function balancedTruncation(A, B, C) {
  const n = A.length;
  const P = stein(A, matmul(B, transpose(B)));
  const Q = stein(transpose(A), matmul(transpose(C), C));
  const factor = (M) => {
    // M symmetric PSD: M = V diag(s) V^T, factor Z = V diag(sqrt(s))
    const { s, V } = svd(M);
    return V.map((row) => row.map((x, j) => x * Math.sqrt(Math.max(s[j], 0))));
  };
  const Zp = factor(P); const Zq = factor(Q);
  const { U: W, s: hsv, V } = svd(matmul(transpose(Zq), Zp));
  function reduce(r) {
    const T = zeros(n, r); const S = zeros(n, r);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < r; j++) {
        let tv = 0; let sw = 0;
        for (let k = 0; k < n; k++) { tv += Zp[i][k] * V[k][j]; sw += Zq[i][k] * W[k][j]; }
        T[i][j] = tv / Math.sqrt(hsv[j]);
        S[i][j] = sw / Math.sqrt(hsv[j]);
      }
    }
    const St = transpose(S);
    return { A: matmul(matmul(St, A), T), B: matmul(St, B), C: matmul(C, T) };
  }
  return { hsv, reduce };
}

/** Impulse response g_k = C A^(k-1) B for k = 1..K (SISO). */
export function impulse(sys, K) {
  const out = new Float64Array(K + 1);
  let x = sys.B.map((r) => r[0]);
  for (let k = 1; k <= K; k++) {
    let y = 0;
    for (let i = 0; i < x.length; i++) y += sys.C[0][i] * x[i];
    out[k] = y;
    const nx = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) { let s = 0; for (let j = 0; j < x.length; j++) s += sys.A[i][j] * x[j]; nx[i] = s; }
    x = nx;
  }
  return out;
}

/** Transfer function C (zI - A)^{-1} B of a SISO system as polynomial coefficients, highest power
 *  first: den = det(zI - A), monic of degree n, and num of degree n - 1 (Faddeev–LeVerrier; meant
 *  for the small orders of the figures). */
export function transferFunction(sys) {
  const A = sys.A; const n = A.length;
  const b = sys.B.map((r) => r[0]); const c = sys.C[0];
  let M = eye(n);
  const den = [1]; const num = [];
  for (let k = 1; k <= n; k++) {
    let cmb = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += M[i][j] * b[j]; cmb += c[i] * s; }
    num.push(cmb);
    const AM = matmul(A, M);
    let tr = 0; for (let i = 0; i < n; i++) tr += AM[i][i];
    const ck = -tr / k;
    den.push(ck);
    M = AM.map((row, i) => row.map((x, j) => x + (i === j ? ck : 0)));
  }
  return { num, den };
}

const cx = (re, im = 0) => ({ re, im });
const cadd = (a, b) => cx(a.re + b.re, a.im + b.im);
const csub = (a, b) => cx(a.re - b.re, a.im - b.im);
const cmul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const cpoly = (p, z) => p.reduce((acc, coef) => cadd(cmul(acc, z), cx(coef)), cx(0));

/** Roots of a monic polynomial (coefficients highest power first) as complex numbers {re, im}
 *  (Durand–Kerner iteration). */
export function polyRoots(p) {
  const n = p.length - 1;
  const seed = cx(0.4, 0.9);
  let z = [];
  let w = cx(1);
  for (let i = 0; i < n; i++) { z.push(w); w = cmul(w, seed); }
  for (let it = 0; it < 5000; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      let d = cx(1);
      z.forEach((zj, j) => { if (j !== i) d = cmul(d, csub(zi, zj)); });
      const step = cdiv(cpoly(p, zi), d);
      moved = Math.max(moved, Math.hypot(step.re, step.im));
      return csub(zi, step);
    });
    if (moved < 1e-15) break;
  }
  return z;
}

/** Poles and residues of a SISO system with simple poles, G(z) = sum_i res_i / (z - p_i), as complex
 *  numbers {re, im}, sorted by decreasing real part of the pole. */
export function partialFractions(sys) {
  const { num, den } = transferFunction(sys);
  const n = den.length - 1;
  const dden = den.slice(0, -1).map((coef, i) => coef * (n - i));
  return polyRoots(den)
    .map((p) => ({ p, res: cdiv(cpoly(num, p), cpoly(dden, p)) }))
    .sort((a, b) => b.p.re - a.p.re || b.p.im - a.p.im);
}

/** Frequency response C (e^{jw} I - A)^-1 B of a SISO system at the frequency w, as {re, im}
 *  (complex Gaussian elimination with partial pivoting). */
export function freqResponse(sys, w) {
  const n = sys.A.length; const zr = Math.cos(w); const zi = Math.sin(w);
  const Mr = sys.A.map((row, i) => { const r = new Float64Array(n); for (let j = 0; j < n; j++) r[j] = (i === j ? zr : 0) - row[j]; return r; });
  const Mi = sys.A.map((_, i) => { const r = new Float64Array(n); r[i] = zi; return r; });
  const xr = Float64Array.from(sys.B, (r) => r[0]); const xi = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    let piv = c; let big = Mr[c][c] * Mr[c][c] + Mi[c][c] * Mi[c][c];
    for (let r = c + 1; r < n; r++) { const m = Mr[r][c] * Mr[r][c] + Mi[r][c] * Mi[r][c]; if (m > big) { big = m; piv = r; } }
    if (piv !== c) {
      [Mr[c], Mr[piv]] = [Mr[piv], Mr[c]]; [Mi[c], Mi[piv]] = [Mi[piv], Mi[c]];
      [xr[c], xr[piv]] = [xr[piv], xr[c]]; [xi[c], xi[piv]] = [xi[piv], xi[c]];
    }
    const pr = Mr[c][c]; const pi = Mi[c][c];
    for (let r = c + 1; r < n; r++) {
      const fr = (Mr[r][c] * pr + Mi[r][c] * pi) / big; const fi = (Mi[r][c] * pr - Mr[r][c] * pi) / big;
      if (fr === 0 && fi === 0) continue;
      for (let k = c; k < n; k++) { const ar = Mr[c][k]; const ai = Mi[c][k]; Mr[r][k] -= fr * ar - fi * ai; Mi[r][k] -= fr * ai + fi * ar; }
      const br = xr[c]; const bi = xi[c]; xr[r] -= fr * br - fi * bi; xi[r] -= fr * bi + fi * br;
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let sr = xr[r]; let si = xi[r];
    for (let k = r + 1; k < n; k++) { sr -= Mr[r][k] * xr[k] - Mi[r][k] * xi[k]; si -= Mr[r][k] * xi[k] + Mi[r][k] * xr[k]; }
    const pr = Mr[r][r]; const pi = Mi[r][r]; const d = pr * pr + pi * pi;
    xr[r] = (sr * pr + si * pi) / d; xi[r] = (si * pr - sr * pi) / d;
  }
  let re = 0; let im = 0;
  for (let i = 0; i < n; i++) { re += sys.C[0][i] * xr[i]; im += sys.C[0][i] * xi[i]; }
  return { re, im };
}

/** H-infinity norm of a stable SISO system, or of the difference of two: the largest |G1 - G2| on the
 *  unit circle, from a grid of N + 1 frequencies in [0, pi] refined by golden-section search around
 *  its largest local maxima. Returns { norm, w }. */
export function hinfNorm(sys1, sys2 = null, N = 1024) {
  const mag = (w) => {
    const a = freqResponse(sys1, w);
    if (!sys2) return Math.hypot(a.re, a.im);
    const b = freqResponse(sys2, w);
    return Math.hypot(a.re - b.re, a.im - b.im);
  };
  const v = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) v[i] = mag((Math.PI * i) / N);
  const peaks = [];
  for (let i = 0; i <= N; i++) if ((i === 0 || v[i] >= v[i - 1]) && (i === N || v[i] >= v[i + 1])) peaks.push(i);
  peaks.sort((i, j) => v[j] - v[i]);
  const phi = (Math.sqrt(5) - 1) / 2;
  let best = { norm: 0, w: 0 };
  for (const i of peaks.slice(0, 4)) {
    if (v[i] > best.norm) best = { norm: v[i], w: (Math.PI * i) / N };
    let lo = (Math.PI * Math.max(i - 1, 0)) / N; let hi = (Math.PI * Math.min(i + 1, N)) / N;
    let x1 = hi - phi * (hi - lo); let x2 = lo + phi * (hi - lo); let f1 = mag(x1); let f2 = mag(x2);
    for (let it = 0; it < 70; it++) {
      if (f1 < f2) { lo = x1; x1 = x2; f1 = f2; x2 = lo + phi * (hi - lo); f2 = mag(x2); }
      else { hi = x2; x2 = x1; f2 = f1; x1 = hi - phi * (hi - lo); f1 = mag(x1); }
    }
    const w = (lo + hi) / 2; const m = mag(w);
    if (m > best.norm) best = { norm: m, w };
  }
  return best;
}
