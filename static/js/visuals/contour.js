// Sequentially convex contours and periodic monotonicity preservation
// (Grussler, Discrete-time periodic monotonicity preserving systems, SICON 2026, arXiv:2503.23520).
//
// The periodic convolution (S_g u)(t) = sum_tau g(t - tau) u(tau) with a T-periodic kernel g maps
// every periodically monotone input (one peak per period) to a periodically monotone output,
// S_g in PMP(T), if and only if the closed polygon through gamma(t) = (Dg(t), g(t)), t = 0, ..., T-1,
// Dg(t) = g(t+1) - g(t), is a convex contour with positive orientation (Theorem 3), or equivalently,
// Dg is periodically monotone and Dg(t)^2 >= Dg(t+1) Dg(t-1) for all t.
// For an LTI system G(z) = c (zI - A)^{-1} b, g is the periodic summation of its impulse response,
// g_T(t) = c A^(t-1) (I - A^T)^{-1} b, t = 1, ..., T  (eq. (9)).  Examples: G2 and G3 of the paper
// (eqs. (28), (29): PMP for every T) and, as an example of this site, the oscillator
// 1/(z^2 - 2 r cos(pi/4) z + r^2), r = 0.85, whose impulse response swings with period 8: it is PMP
// for T <= 7 only (checked here against a brute-force search over periodically monotone inputs).

import {
  palette, rgba, sizeCanvas, onResize, onThemeChange, buttonGroup, signChanges, mulberry32,
  LabelLayer, setMath,
} from './_common.js';

export const SYSTEMS = {
  g2: { poles: [0.7, 0.8], name: ['Two lags ', { tex: 'G_2' }] },
  g3: { poles: [0.6, 0.7, 0.8], name: ['Three lags ', { tex: 'G_3' }] },
  osc: { den: [1, -2 * 0.85 * Math.cos(Math.PI / 4), 0.85 * 0.85], name: ['Oscillator'] },
};

function polyFromRoots(roots) {
  let p = [1];
  for (const r of roots) {
    const q = new Array(p.length + 1).fill(0);
    for (let i = 0; i < p.length; i++) { q[i] += p[i]; q[i + 1] -= r * p[i]; }
    p = q;
  }
  return p; // monic, highest power first
}

function solve(M, rhs) {
  const n = rhs.length;
  const a = M.map((row, i) => [...row, rhs[i]]);
  for (let k = 0; k < n; k++) {
    let piv = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i][k]) > Math.abs(a[piv][k])) piv = i;
    [a[k], a[piv]] = [a[piv], a[k]];
    for (let i = k + 1; i < n; i++) {
      const f = a[i][k] / a[k][k];
      for (let j = k; j <= n; j++) a[i][j] -= f * a[k][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = a[i][n];
    for (let j = i + 1; j < n; j++) s -= a[i][j] * x[j];
    x[i] = s / a[i][i];
  }
  return x;
}

/** Periodic summation g_T(0 : T-1) of a strictly proper G(z) = num(z) / den(z), eq. (9).
 *  The system gives either its poles and zeros or the coefficients den, num (highest power first). */
export function periodicSummation(sys, T) {
  const den = sys.den || polyFromRoots(sys.poles);
  const n = den.length - 1;
  const numR = sys.num || polyFromRoots(sys.zeros || []);
  const c = new Array(n - numR.length).fill(0).concat(numR); // coefficients of z^(n-1), ..., 1
  // controllable canonical form: G(z) = c (zI - A)^{-1} e1
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n },
    (_, j) => (i === 0 ? -den[j + 1] : (j === i - 1 ? 1 : 0))));
  const Av = (v) => A.map((row) => row.reduce((s, a, j) => s + a * v[j], 0));
  // (I - A^T) w = e1, column by column: A^T = [A^T e1, ..., A^T en]
  const AT = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let j = 0; j < n; j++) {
    let v = Array.from({ length: n }, (_, i) => (i === j ? 1 : 0));
    for (let k = 0; k < T; k++) v = Av(v);
    for (let i = 0; i < n; i++) AT[i][j] = v[i];
  }
  const M = AT.map((row, i) => row.map((a, j) => (i === j ? 1 : 0) - a));
  let v = solve(M, Array.from({ length: n }, (_, i) => (i === 0 ? 1 : 0)));
  const g = new Array(T).fill(0);
  for (let t = 1; t <= T; t++) {
    g[t % T] = c.reduce((s, ci, i) => s + ci * v[i], 0);
    v = Av(v);
  }
  return g;
}

const maxAbs = (v) => v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/** Forward difference of a periodic sequence. */
export function diff(v) {
  const T = v.length;
  return v.map((x, t) => v[(t + 1) % T] - x);
}

/** Cyclic variation S_c^-: the number of sign changes, made even (Definition 2, eq. (11)). */
export function cyclicVariation(v) {
  const s = signChanges(v, 1e-10 * (maxAbs(v) || 1)).count;
  return s % 2 ? s + 1 : s;
}

/** Number of peaks per period: S_c^-(Dv) / 2 (Lemma 5). */
export function peaks(v) {
  return cyclicVariation(diff(v)) / 2;
}

/** Theorem 3 iii): S_g is PMP(T) iff Dg is periodically monotone and Dg(t)^2 >= Dg(t+1) Dg(t-1). */
export function pmpTest(g) {
  const T = g.length;
  const dg = diff(g);
  const pm = peaks(dg) <= 1;
  const s2 = maxAbs(dg) ** 2 || 1;
  const bad = [];
  for (let t = 0; t < T; t++) {
    if (dg[t] * dg[t] - dg[(t + 1) % T] * dg[(t - 1 + T) % T] < -1e-10 * s2) bad.push(t);
  }
  let area = 0; // shoelace: positive for a counter-clockwise polygon
  for (let t = 0; t < T; t++) {
    const s = (t + 1) % T;
    area += dg[t] * g[s] - dg[s] * g[t];
  }
  return { dg, pm, bad, area: area / 2, pmp: pm && bad.length === 0 };
}

/** Periodic convolution (S_g u)(t) = sum_tau g(t - tau) u(tau), eq. (5). */
export function convolve(g, u) {
  const T = g.length;
  return Array.from({ length: T }, (_, t) => {
    let s = 0;
    for (let k = 0; k < T; k++) s += g[(t - k + T) % T] * u[k];
    return s;
  });
}

/** A random periodically monotone input: rises to one peak, then falls. q > 1 gives step-like shapes. */
export function randomPM(T, rand, q = 1) {
  const p = 1 + Math.floor(rand() * (T - 1));
  const up = Array.from({ length: p }, () => 0.02 + rand() ** q);
  const down = Array.from({ length: T - p }, () => 0.02 + rand() ** q);
  const su = up.reduce((a, b) => a + b, 0);
  const sd = down.reduce((a, b) => a + b, 0);
  const inc = up.concat(down.map((x) => (-x * su) / sd));
  const u = [0];
  for (let t = 1; t < T; t++) u.push(u[t - 1] + inc[t - 1]);
  return u;
}

/** The smallest rise or fall between consecutive turning points of a periodic sequence, relative to
 *  its range: how visible its smallest extra peak is. */
export function smallestSwing(v) {
  const d = diff(v);
  const tol = 1e-10 * (maxAbs(d) || 1);
  const runs = [];
  for (const x of d) {
    if (Math.abs(x) <= tol) continue;
    if (runs.length && Math.sign(runs[runs.length - 1]) === Math.sign(x)) runs[runs.length - 1] += x;
    else runs.push(x);
  }
  if (runs.length > 1 && Math.sign(runs[0]) === Math.sign(runs[runs.length - 1])) runs[0] += runs.pop();
  if (!runs.length) return 0;
  const range = Math.max(...v) - Math.min(...v) || 1;
  return Math.min(...runs.map(Math.abs)) / range;
}

const WEIGHTS = [0.1, 0.2, 0.3, 0.5, 0.7, 1, 1.4, 2, 2.8, 4, 6, 10, 20];

/** A periodically monotone input whose output has more than one peak per period, if one is found
 *  among single boxes, a box with a weighted box nested inside it (every periodically monotone input
 *  is a positive sum of nested boxes), and random shapes; by shift invariance the outer box starts at
 *  t = 0.  Of those found, the one whose smallest extra swing is largest, so that the extra peaks show. */
export function worstInput(g, tries = 300, seed = 1) {
  const T = g.length;
  const box = (a, w) => Array.from({ length: T }, (_, t) => (((t - a + T) % T) < w ? 1 : 0));
  const resp = [null];
  for (let w = 1; w < T; w++) resp.push(convolve(g, box(0, w)));
  const roll = (v, a) => v.map((_, t) => v[(t - a + T) % T]);
  let best = null;
  let bestK = 1;
  let bestSwing = -1;
  const take = (y, make) => {
    const k = peaks(y);
    if (k < 2) { if (!best) best = make(); return; }
    const sw = smallestSwing(y);
    if (bestK < 2 || sw > bestSwing + 1e-9 || (sw > bestSwing - 1e-9 && k > bestK)) {
      best = make(); bestK = k; bestSwing = sw;
    }
  };
  for (let w = 1; w < T; w++) take(resp[w], () => box(0, w));
  for (let w1 = 2; w1 < T; w1++) {
    for (let w2 = 1; w2 < w1; w2++) {
      for (let a = 0; a + w2 <= w1; a++) {
        const inner = roll(resp[w2], a);
        for (const c of WEIGHTS) {
          take(resp[w1].map((v, t) => v + c * inner[t]), () => box(0, w1).map((v, t) => v + c * box(a, w2)[t]));
        }
      }
    }
  }
  const rand = mulberry32(seed);
  for (let i = 0; i < tries; i++) {
    const u = randomPM(T, rand, [1, 3, 8][i % 3]);
    take(convolve(g, u), () => u);
  }
  return { u: best, peaks: bestK };
}

const fmtList = (ts) => (ts.length <= 3 ? ts.join(', ') : `${ts.slice(0, 2).join(', ')}, \\dots`);

export function mount(root, { mode = 'full' } = {}) {
  const thumb = mode === 'thumb';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);
  const st = { sys: 'g3', T: 10, seed: 7, width: 0, height: 0, colors: palette(root), u: null, counter: false };
  let res = null;

  function compute(newInput) {
    const g = periodicSummation(SYSTEMS[st.sys], st.T);
    const test = pmpTest(g);
    if (newInput || !st.u || st.u.length !== st.T) {
      st.counter = false;
      if (!test.pmp && !newInput) {
        const w = worstInput(g);
        if (w.peaks > 1) { st.u = w.u; st.counter = true; }
      }
      if (!st.counter) st.u = randomPM(st.T, mulberry32(st.seed), 1);
    }
    const y = convolve(g, st.u);
    res = { g, test, y, peaksIn: peaks(st.u), peaksOut: peaks(y) };
  }

  let status = null;
  let tOut = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const sg = buttonGroup('System', Object.keys(SYSTEMS).map((k) => ({ value: k, label: k })), st.sys,
      (v) => { st.sys = v; st.u = null; compute(false); draw(); });
    sg.querySelectorAll('.viz-btn').forEach((b) => setMath(b, SYSTEMS[b.dataset.value].name));
    const l = document.createElement('label');
    l.className = 'viz-range';
    const name = document.createElement('span');
    name.className = 'viz-group-label';
    setMath(name, ['Period ', { tex: 'T' }]);
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: '4', max: '20', step: '1', value: String(st.T) });
    tOut = document.createElement('output');
    input.addEventListener('input', () => { st.T = Number(input.value); st.u = null; compute(false); draw(); });
    l.append(name, input, tOut);
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'viz-btn';
    again.textContent = 'New input';
    again.addEventListener('click', () => { st.seed += 1; compute(true); draw(); });
    controls.append(sg, l, again);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  function layout(W) {
    if (thumb) return { H: Math.round(Math.min(150, Math.max(110, W * 0.55))), contour: { x: 0, y: 0, w: W, h: Math.round(Math.min(150, Math.max(110, W * 0.55))) } };
    if (W >= 620) {
      const cw = Math.round(Math.min(W * 0.46, 430));
      const H = 340;
      return { H, contour: { x: 0, y: 0, w: cw, h: H }, sig: { x: cw + 30, y: 0, w: W - cw - 30, h: H } };
    }
    const ch = Math.round(Math.min(W * 0.9, 300));
    const sh = 250;
    return { H: ch + 26 + sh, contour: { x: 0, y: 0, w: W, h: ch }, sig: { x: 0, y: ch + 26, w: W, h: sh } };
  }

  function drawContour(ctx, P) {
    const c = st.colors;
    const { g, test } = res;
    const dg = test.dg;
    const T = g.length;
    const m = thumb ? { l: 8, r: 8, t: 8, b: 8 } : { l: 50, r: 12, t: 26, b: 34 };
    const x0 = P.x + m.l; const x1 = P.x + P.w - m.r;
    const y0 = P.y + m.t; const y1 = P.y + P.h - m.b;
    let xmin = Math.min(0, ...dg); let xmax = Math.max(0, ...dg);
    let ymin = Math.min(...g); let ymax = Math.max(...g);
    const px = (xmax - xmin) * 0.08 || 1; const py = (ymax - ymin) * 0.1 || 1;
    xmin -= px; xmax += px; ymin -= py; ymax += py;
    const X = (v) => x0 + ((v - xmin) / (xmax - xmin)) * (x1 - x0);
    const Y = (v) => y1 - ((v - ymin) / (ymax - ymin)) * (y1 - y0);

    if (!thumb) {
      ctx.fillStyle = c.paper2;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    // the axis Dg = 0: the peak and the trough of g lie on it
    ctx.strokeStyle = c.ruleStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(0), y0); ctx.lineTo(X(0), y1);
    if (ymin < 0 && ymax > 0) { ctx.moveTo(x0, Y(0)); ctx.lineTo(x1, Y(0)); }
    ctx.stroke();

    const ok = test.pmp;
    ctx.beginPath();
    for (let t = 0; t <= T; t++) {
      const s = t % T;
      if (t === 0) ctx.moveTo(X(dg[s]), Y(g[s])); else ctx.lineTo(X(dg[s]), Y(g[s]));
    }
    ctx.closePath();
    if (ok) { ctx.fillStyle = rgba(c.plus, 0.14); ctx.fill(); }
    ctx.strokeStyle = ok ? c.plus : c.ink2;
    ctx.lineWidth = thumb ? 1.5 : 1.75;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // direction of travel: an arrowhead on the edge from gamma(0) to gamma(1)
    if (!thumb) {
      const ax = X(dg[0]); const ay = Y(g[0]); const bx = X(dg[1 % T]); const by = Y(g[1 % T]);
      const len = Math.hypot(bx - ax, by - ay);
      if (len > 14) {
        const ux = (bx - ax) / len; const uy = (by - ay) / len;
        const mx = (ax + bx) / 2 + ux * 4; const my = (ay + by) / 2 + uy * 4;
        ctx.fillStyle = ok ? c.plus : c.ink2;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - ux * 9 - uy * 4.5, my - uy * 9 + ux * 4.5);
        ctx.lineTo(mx - ux * 9 + uy * 4.5, my - uy * 9 - ux * 4.5);
        ctx.closePath();
        ctx.fill();
      }
    }
    // vertices; where Dg(t)^2 < Dg(t+1) Dg(t-1) the contour turns the wrong way
    const bad = new Set(test.bad);
    for (let t = 0; t < T; t++) {
      const x = X(dg[t]); const y = Y(g[t]);
      if (bad.has(t) && !thumb) {
        ctx.strokeStyle = c.minus;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 6.5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = bad.has(t) ? c.minus : c.ink;
      ctx.beginPath(); ctx.arc(x, y, thumb ? 2 : 3, 0, Math.PI * 2); ctx.fill();
    }
    if (labels) {
      labels.put('c-title', ['Contour ', { tex: '\\gamma(t) = (\\Delta g_T(t),\\, g_T(t))' }], x0, P.y + 10, { cls: 'ui', size: 13 });
      labels.put('c-x', [{ tex: '\\Delta g_T(t)' }], x1, y1 + 20, { ax: 1, size: 14 });
      labels.put('c-zero', ['0'], X(0), y1 + 9, { ax: 0.5, size: 12, cls: 'ui', color: c.ink3 });
      labels.put('c-y', [{ tex: 'g_T(t)' }], x0 - 8, y0 + 10, { ax: 1, size: 14 });
      // label gamma(0), placed away from the centre of the contour
      let cx = 0; let cy = 0;
      for (let t = 0; t < T; t++) { cx += X(dg[t]) / T; cy += Y(g[t]) / T; }
      const gx = X(dg[0]); const gy = Y(g[0]);
      const dx = gx - cx; const dy = gy - cy; const dl = Math.hypot(dx, dy) || 1;
      labels.put('c-t0', [{ tex: 't = 0' }], gx + (dx / dl) * 16, gy + (dy / dl) * 14,
        { ax: dx >= 0 ? 0 : 1, ay: 0.5, size: 13 });
    }
  }

  function drawSignal(ctx, P, v, key, title, color) {
    const c = st.colors;
    const T = v.length;
    const m = { l: 6, r: 6, t: 24, b: 10 };
    const x0 = P.x + m.l; const x1 = P.x + P.w - m.r;
    const y0 = P.y + m.t; const y1 = P.y + P.h - m.b;
    const N = 2 * T;
    const vmin = Math.min(0, ...v); const vmax = Math.max(0, ...v);
    const span = vmax - vmin || 1;
    const X = (t) => x0 + ((t + 0.5) / N) * (x1 - x0);
    const Y = (a) => y1 - ((a - vmin) / span) * (y1 - y0) * 0.92;
    ctx.fillStyle = c.paper2;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = c.ruleStrong;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo((x0 + x1) / 2, y0); ctx.lineTo((x0 + x1) / 2, y1); ctx.stroke();
    ctx.setLineDash([]);
    if (vmin < 0) {
      ctx.strokeStyle = c.rule;
      ctx.beginPath(); ctx.moveTo(x0, Y(0)); ctx.lineTo(x1, Y(0)); ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let t = 0; t < N; t++) {
      const a = v[t % T];
      if (t === 0) ctx.moveTo(X(t), Y(a)); else ctx.lineTo(X(t), Y(a));
    }
    ctx.stroke();
    // peaks: cyclic local maxima (plateaus count once, at their start)
    const isPeak = (t) => {
      const a = v[t];
      if (a <= v[(t - 1 + T) % T] + 1e-12 * span) return false;
      let k = 1;
      while (k < T && Math.abs(v[(t + k) % T] - a) <= 1e-12 * span) k += 1;
      return v[(t + k) % T] < a - 1e-12 * span;
    };
    const many = peaks(v) > 1;
    for (let t = 0; t < N; t++) {
      const a = v[t % T];
      const pk = isPeak(t % T);
      ctx.fillStyle = pk ? (many ? c.minus : c.plus) : color;
      ctx.beginPath(); ctx.arc(X(t), Y(a), pk ? 4 : 2.2, 0, Math.PI * 2); ctx.fill();
    }
    if (labels) labels.put(key, title, x0, P.y + 10, { cls: 'ui', size: 13 });
  }

  function draw() {
    if (!st.width || !res) return;
    const c = st.colors;
    const L = layout(st.width);
    st.height = L.H;
    const ctx = sizeCanvas(canvas, st.width, L.H);
    ctx.clearRect(0, 0, st.width, L.H);
    if (labels) labels.begin();
    drawContour(ctx, L.contour);
    if (!thumb) {
      const S = L.sig;
      const h = (S.h - 14) / 2;
      const pi = res.peaksIn; const po = res.peaksOut;
      const word = (k) => (k === 1 ? 'one peak' : `${k} peaks`);
      drawSignal(ctx, { x: S.x, y: S.y, w: S.w, h }, st.u, 's-in', ['Input ', { tex: 'u' }, `, ${word(pi)} per period`], c.ink2);
      drawSignal(ctx, { x: S.x, y: S.y + h + 14, w: S.w, h }, res.y, 's-out',
        ['Output ', { tex: 'y = S_g u' }, `, ${word(po)} per period`], po > 1 ? c.minus : c.plus);
    }
    if (labels) labels.end();
    const { test } = res;
    canvas.setAttribute('aria-label', `Contour of the periodic summation for period ${st.T}: `
      + (test.pmp ? 'convex and counter-clockwise, so the system preserves periodic monotonicity.'
        : 'not convex, so the system does not preserve periodic monotonicity.')
      + (thumb ? '' : ` The input has ${res.peaksIn} peak per period, the output ${res.peaksOut}.`));
    if (tOut) tOut.textContent = String(st.T);
    if (status) {
      const Tt = { tex: `T = ${st.T}` };
      if (test.pmp) {
        setMath(status, ['For ', Tt, ' the contour is convex and turns counter-clockwise, so ', { tex: 'S_g' },
          ' preserves periodic monotonicity: every input with one peak per period gives an output with one peak per period. Try ',
          'New input.']);
      } else {
        const ineq = [{ tex: '\\Delta g_T(t)^2 \\ge \\Delta g_T(t+1)\\,\\Delta g_T(t-1)' }, ' fails at ',
          { tex: `t = ${fmtList(test.bad)}` }, ', ringed in the contour'];
        const multi = [{ tex: '\\Delta g_T' }, ' has more than one peak per period'];
        const why = test.pm ? ineq : (test.bad.length ? [...multi, ', and ', ...ineq] : multi);
        const demo = res.peaksOut > 1
          ? [` This input has one peak per period, its output ${res.peaksOut}.`]
          : [' This input happens to keep one peak; the input shown first does not.'];
        setMath(status, [{ text: 'Not periodic monotonicity preserving', cls: 'bad' }, ' for ', Tt, ': the contour is not convex, as ',
          ...why, '.', ...demo]);
      }
    }
  }

  compute(false);
  onResize(root, (w) => { st.width = w; draw(); });
  onThemeChange(() => { st.colors = palette(root); draw(); });
  return { redraw: draw };
}
