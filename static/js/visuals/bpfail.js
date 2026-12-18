// When basis pursuit fails: sparse inputs of x(t+1) = A x(t) + b u(t).
//
// A = diag(a), b = 1, horizon N, x(0) = 0.  Reaching x(N) = x_f is the linear
// system V u = x_f with V = [b, Ab, ..., A^(N-1) b]: column j of V belongs to the
// input applied at time t = N - j.  The sparsest input is a single pulse; basis
// pursuit (l1 minimization) is solved exactly by enumerating the bases of the
// linear program (supports of size r = rank V).
//
// Certificate (Marmary and Grussler, SIAM J. Control Optim. 2026): if
// p_k = || V_{(:,1:r)}^{-1} V_{(:,r+k)} ||_1 < 1, basis pursuit cannot recover a
// nonzero entry in column r + k. V has r rows; V_{(:,1:r)} is its first r columns
// (all rows), V_{(:,r+k)} its column r + k, as in the paper.

import {
  SERIF, palette, rgba, sizeCanvas, onResize, onThemeChange, buttonGroup, LabelLayer, setMath,
} from './_common.js';

const N = 20;
export const PRESETS = {
  a: { poles: [0.5, 0.8], tex: '(0.5,\\, 0.8)' },
  b: { poles: [0.3, 0.5, 0.7], tex: '(0.3,\\, 0.5,\\, 0.7)' },
  c: { poles: [0.6, 0.9], tex: '(0.6,\\, 0.9)' },
};

function solve(M, y) {
  // Gaussian elimination with partial pivoting; M is r x r (copied)
  const r = y.length;
  const A = M.map((row, i) => [...row, y[i]]);
  for (let k = 0; k < r; k++) {
    let piv = k;
    for (let i = k + 1; i < r; i++) if (Math.abs(A[i][k]) > Math.abs(A[piv][k])) piv = i;
    if (!(Math.abs(A[piv][k]) > 0)) return null;
    [A[k], A[piv]] = [A[piv], A[k]];
    for (let i = k + 1; i < r; i++) {
      const f = A[i][k] / A[k][k];
      for (let j = k; j <= r; j++) A[i][j] -= f * A[k][j];
    }
  }
  const x = new Array(r).fill(0);
  for (let i = r - 1; i >= 0; i--) {
    let s = A[i][r];
    for (let j = i + 1; j < r; j++) s -= A[i][j] * x[j];
    x[i] = s / A[i][i];
  }
  return x.every(Number.isFinite) ? x : null;
}

function combinations(n, r) {
  const out = [];
  const idx = Array.from({ length: r }, (_, i) => i);
  for (;;) {
    out.push(idx.slice());
    let i = r - 1;
    while (i >= 0 && idx[i] === n - r + i) i -= 1;
    if (i < 0) return out;
    idx[i] += 1;
    for (let j = i + 1; j < r; j++) idx[j] = idx[j - 1] + 1;
  }
}

export function setup(poles) {
  const r = poles.length;
  const V = poles.map((a) => Array.from({ length: N }, (_, j) => a ** j)); // r x N, column j = A^j b
  const col = (j) => V.map((row) => row[j]);
  const sub = (S) => V.map((row) => S.map((j) => row[j]));
  const bases = combinations(N, r);
  // certificate p_k for columns r+1..N (1-based), via the first r columns
  const first = sub(Array.from({ length: r }, (_, i) => i));
  const p = [];
  for (let j = r; j < N; j++) {
    const c = solve(first, col(j));
    p.push(c ? c.reduce((s, v) => s + Math.abs(v), 0) : NaN);
  }
  function bp(y, prefer) {
    let best = { val: Infinity, S: null, x: null };
    for (const S of bases) {
      const x = solve(sub(S), y);
      if (!x) continue;
      const val = x.reduce((s, v) => s + Math.abs(v), 0);
      const tie = Math.abs(val - best.val) <= 1e-12 * Math.max(1, val);
      if (val < best.val - 1e-12 * Math.max(1, val) || (tie && S.includes(prefer) && !best.S.includes(prefer))) {
        best = { val, S, x };
      }
    }
    const u = new Array(N).fill(0);
    best.S.forEach((j, i) => { u[N - 1 - j] = best.x[i]; });     // column j (0-based) is time N - 1 - j
    return { val: best.val, u };
  }
  // recovery of a unit pulse at every time
  const recovered = [];
  for (let t = 0; t < N; t++) {
    const j = N - 1 - t;
    const res = bp(col(j), j);
    recovered.push(res.val > 1 - 1e-9 && Math.abs(res.u[t] - 1) < 1e-6);
  }
  const certified = Array.from({ length: N }, (_, t) => {
    const j = N - 1 - t;                // 0-based column
    return j >= r && p[j - r] < 1;
  });
  return { r, V, p, bp, col, recovered, certified };
}

export function mount(root, { mode = 'full' } = {}) {
  const thumb = mode === 'thumb';
  const state = { preset: 'a', t0: 6, width: 0, height: 0, colors: palette(root) };
  let model = setup(PRESETS[state.preset].poles);

  let legend = null;
  if (!thumb) {
    legend = document.createElement('div');
    legend.className = 'viz-legend';
    legend.innerHTML = '<span class="lg-item"><span class="lg-ring"></span><span class="lg-a"></span></span>'
      + '<span class="lg-item"><span class="lg-stem"></span><span class="lg-b"></span></span>'
      + '<span class="lg-item"><span class="lg-band"></span><span class="lg-c"></span></span>';
    root.appendChild(legend);
    setMath(legend.querySelector('.lg-a'), ['sparsest input ', { tex: 'u^\\star' }, ': one pulse']);
    setMath(legend.querySelector('.lg-b'), ['basis pursuit ', { tex: 'u_{\\mathrm{BP}}' }]);
    setMath(legend.querySelector('.lg-c'), ['certified failure, ', { tex: 'p_k < 1' }]);
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const g = buttonGroup('Poles', Object.keys(PRESETS).map((k) => ({ value: k, label: k })), state.preset, (v) => {
      state.preset = v; model = setup(PRESETS[v].poles); draw();
    });
    setMath(g.querySelector('.viz-group-label'), ['Poles of ', { tex: 'A' }]);
    g.querySelectorAll('.viz-btn').forEach((b) => setMath(b, `a = ${PRESETS[b.dataset.value].tex}`));
    const hint = document.createElement('span');
    hint.textContent = 'Click a time step to move the pulse.';
    controls.append(g, hint);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  let geom = null;
  function draw() {
    if (!state.width) return;
    const c = state.colors;
    const W = state.width; const Ht = state.height;
    const ctx = sizeCanvas(canvas, W, Ht);
    ctx.clearRect(0, 0, W, Ht);
    if (labels) labels.begin();
    const { r, p, recovered, certified } = model;
    const t0 = state.t0;
    const res = model.bp(model.col(N - 1 - t0), N - 1 - t0);
    const u = res.u;

    const left = thumb ? 6 : 78; const right = W - (thumb ? 6 : 12);
    const step = (right - left) / N;
    const X = (t) => left + step * (t + 0.5);
    const top1 = thumb ? 8 : 16;
    const h1 = thumb ? Ht - 16 : Math.round((Ht - 16) * 0.5);
    const stripY = top1 + h1 + 16;
    const top2 = stripY + 22;
    const h2 = thumb ? 0 : Ht - top2 - 34;
    geom = { left, right, step, top1, bottom: thumb ? Ht : stripY + 8 };

    // certified region
    ctx.fillStyle = rgba(c.minus, 0.11);
    for (let t = 0; t < N; t++) if (certified[t]) ctx.fillRect(X(t) - step / 2, top1 - 6, step, (thumb ? h1 + 12 : top2 + h2 - top1 + 6));

    // upper panel: inputs
    let lo = -0.25;
    for (const v of u) lo = Math.min(lo, v - 0.05);
    const hi = 1.15;
    const Y1 = (v) => top1 + ((hi - v) / (hi - lo)) * h1;
    ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left, Math.round(Y1(0)) + 0.5); ctx.lineTo(right, Math.round(Y1(0)) + 0.5); ctx.stroke();
    // sparsest input: one pulse
    ctx.strokeStyle = c.minus; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X(t0), Y1(0)); ctx.lineTo(X(t0), Y1(1)); ctx.stroke();
    ctx.beginPath(); ctx.arc(X(t0), Y1(1), thumb ? 4 : 7, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.stroke();
    // basis pursuit
    const nz = [];
    for (let t = 0; t < N; t++) {
      if (Math.abs(u[t]) < 1e-9) continue;
      nz.push(t);
      ctx.strokeStyle = c.plus; ctx.fillStyle = c.plus; ctx.lineWidth = thumb ? 2 : 2.5;
      ctx.beginPath(); ctx.moveTo(X(t), Y1(0)); ctx.lineTo(X(t), Y1(u[t])); ctx.stroke();
      ctx.beginPath(); ctx.arc(X(t), Y1(u[t]), thumb ? 2.4 : 3.6, 0, Math.PI * 2); ctx.fill();
    }

    if (!thumb) {
      // recovery strip: would basis pursuit recover a pulse at this time?
      for (let t = 0; t < N; t++) {
        const x = X(t);
        if (recovered[t]) {
          ctx.fillStyle = c.ink2;
          ctx.beginPath(); ctx.arc(x, stripY, 3, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.strokeStyle = c.minus; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(x - 3.5, stripY - 3.5); ctx.lineTo(x + 3.5, stripY + 3.5);
          ctx.moveTo(x + 3.5, stripY - 3.5); ctx.lineTo(x - 3.5, stripY + 3.5); ctx.stroke();
        }
      }
      labels.put('strip', ['recovered?'], left - 8, stripY, { ax: 1, ay: 0.5, cls: 'ui', size: 11, color: c.ink3 });
      // certificate panel, log scale
      const vals = p.filter((v) => v > 0);
      const lmin = Math.floor(Math.log10(Math.min(0.5, ...vals)));
      const lmax = Math.ceil(Math.log10(Math.max(2, ...vals)));
      const Y2 = (v) => top2 + ((lmax - Math.log10(v)) / (lmax - lmin)) * h2;
      ctx.strokeStyle = c.rule; ctx.lineWidth = 1;
      ctx.font = `12px ${SERIF}`; ctx.fillStyle = c.ink3; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let e = lmin; e <= lmax; e++) {
        const y = Math.round(Y2(10 ** e)) + 0.5;
        if (e !== 0) { ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); }
      }
      labels.put('p-hi', `10^{${lmax}}`, left - 6, Y2(10 ** lmax), { ax: 1, ay: 0.5, size: 12, color: c.ink3 });
      labels.put('p-lo', `10^{${lmin}}`, left - 6, Y2(10 ** lmin), { ax: 1, ay: 0.5, size: 12, color: c.ink3 });
      ctx.strokeStyle = c.ink2; ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(left, Math.round(Y2(1)) + 0.5); ctx.lineTo(right, Math.round(Y2(1)) + 0.5); ctx.stroke();
      ctx.setLineDash([]);
      labels.put('p-one', '1', left - 6, Y2(1), { ax: 1, ay: 0.5, size: 13, color: c.ink2 });
      ctx.strokeStyle = c.ink2; ctx.lineWidth = 1.5; ctx.beginPath();
      let started = false;
      for (let k = 1; k <= N - r; k++) {
        const t = N - r - k;
        const x = X(t); const y = Y2(p[k - 1]);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      for (let k = 1; k <= N - r; k++) {
        const t = N - r - k;
        ctx.fillStyle = p[k - 1] < 1 ? c.minus : c.ink2;
        ctx.beginPath(); ctx.arc(X(t), Y2(p[k - 1]), 3, 0, Math.PI * 2); ctx.fill();
      }
      labels.put('p-name', 'p_k', left - 30, top2 + h2 / 2, { ax: 1, ay: 0.5, size: 15, color: c.ink });
      labels.put('in-name', 'u(t)', left - 10, Y1(0.5), { ax: 1, ay: 0.5, size: 15, color: c.ink });
      // time axis
      ctx.fillStyle = c.ink3; ctx.font = `13px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t < N; t += 5) ctx.fillText(String(t), X(t), top2 + h2 + 6);
      ctx.fillText(String(N - 1), X(N - 1), top2 + h2 + 6);
      labels.put('t', ['input time ', { tex: 't' }], right, top2 + h2 + 26, { ax: 1, ay: 0.5, cls: 'ui', size: 12 });
      // selected time
      ctx.strokeStyle = rgba(c.ink, 0.25); ctx.lineWidth = 1;
      ctx.strokeRect(X(t0) - step / 2 + 0.5, top1 - 6 + 0.5, step - 1, stripY + 8 - top1 + 6);
    }
    if (labels) labels.end();

    // text
    const ok = recovered[t0];
    const j = N - t0;                         // 1-based column of V
    const k = j - r;
    const l1 = res.val;
    canvas.setAttribute('aria-label', `Pulse at time ${t0}; basis pursuit ${ok ? 'recovers it' : `returns ${nz.length} nonzero inputs`}.`);
    if (!status) return;
    if (ok) {
      const parts = ['Basis pursuit recovers the pulse at ', { tex: `t = ${t0}` }, '.'];
      if (k >= 1) parts.push(' Consistent with the certificate, ', { tex: `p_{${k}} = ${p[k - 1].toFixed(2)} \\ge 1` }, '.');
      setMath(status, parts);
    } else {
      const parts = [{ text: 'Basis pursuit fails', cls: 'bad' }, ' for the pulse at ', { tex: `t = ${t0}` }, ': it returns ',
        { tex: `${nz.length}` }, ' nonzero inputs with ', { tex: `\\|u_{\\mathrm{BP}}\\|_1 = ${l1.toFixed(2)} < 1 = \\|u^\\star\\|_1` }, '.'];
      if (certified[t0]) parts.push(' This was certified in advance: ', { tex: `p_{${k}} = ${p[k - 1] < 0.01 ? p[k - 1].toExponential(1).replace(/e(-?\d+)/, ' \\cdot 10^{$1}') : p[k - 1].toFixed(2)} < 1` }, '.');
      else parts.push(' The certificate ', { tex: `p_{${k}} = ${p[k - 1].toFixed(2)}` }, ' does not decide this case: it is sufficient for failure, not necessary.');
      setMath(status, parts);
    }
  }

  if (!thumb) {
    canvas.style.cursor = 'pointer';
    canvas.tabIndex = 0;
    const pick = (ev) => {
      if (!geom) return;
      const rect = canvas.getBoundingClientRect();
      const x = ev.clientX - rect.left; const y = ev.clientY - rect.top;
      if (y > geom.bottom + 20) return;
      const t = Math.floor((x - geom.left) / geom.step);
      if (t >= 0 && t < N && t !== state.t0) { state.t0 = t; draw(); }
    };
    canvas.addEventListener('click', pick);
    canvas.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowLeft' && state.t0 > 0) state.t0 -= 1;
      else if (ev.key === 'ArrowRight' && state.t0 < N - 1) state.t0 += 1;
      else return;
      ev.preventDefault(); draw();
    });
  }

  function resize(w) {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(380, Math.max(300, w * 0.5)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { state.colors = palette(root); draw(); });
  resize(root.clientWidth);
}
