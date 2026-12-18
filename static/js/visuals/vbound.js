// Variation bounding without variation diminishing: the Hankel operator of a three-node thermal chain.
//
// The system is the example of Section IV of Liu, Ashani & Grussler, "Characterizing variation bounding
// in discrete-time Hankel operators" (CDC 2026): three thermal masses in a chain (capacitances 1, 1.5, 2;
// resistances 1 and 1.5 between the nodes, 5 from each node to ambient), heat input at node 1, output
// y = T_3 - 0.2 T_1 (temperatures relative to ambient), zero-order hold with sampling interval 0.5.
// SYSTEM holds the matrices (8) of the paper as printed there (four decimals).
//
// The Hankel operator maps past inputs u(t), t < 0, to future outputs
//     y(t) = sum_{tau >= 1} g(t + tau) u(-tau),  t >= 0,   g(t) = C A^(t-1) B.
// What the figure shows (checked in tests/test_vbound.mjs):
//  * g is negative for t = 1, 2, 3 and positive afterwards, so a single heat pulse at t = -1, an input
//    without sign change, gives an output with one sign change: the operator is not 0-variation
//    bounding, hence not variation diminishing, and the system is not externally positive;
//  * all minors of order 2 of the Hankel matrix are negative (strict 2-sign consistency), so the operator
//    is strictly 1-variation bounding: at most one sign change in, at most one out (Theorem 1 of the
//    paper, where this is certified by the strict external positivity of two compound systems);
//  * all minors of order 3 are positive, so the operator is also 2-variation bounding; the poles 0.937,
//    0.719, 0.352 are real and positive, so no output changes sign more than twice.

import { SANS, palette, sizeCanvas, onResize, onThemeChange, buttonGroup, signChanges, mulberry32, LabelLayer, setMath } from './_common.js';

export const SYSTEM = {
  A: [[0.5950, 0.2809, 0.0351], [0.1872, 0.5942, 0.1517], [0.0176, 0.1138, 0.8185]],
  B: [[0.3849], [0.0569], [0.0033]],
  C: [[-0.2, 0, 1]],
};
export const PAST = 16;     // the input is given at t = -PAST, ..., -1
export const FUTURE = 40;   // the output is shown at t = 0, ..., FUTURE - 1

const advance = (x) => SYSTEM.A.map((row) => row[0] * x[0] + row[1] * x[1] + row[2] * x[2]);
const read = (x) => SYSTEM.C[0][0] * x[0] + SYSTEM.C[0][1] * x[1] + SYSTEM.C[0][2] * x[2];

/** g(1), ..., g(N) with g(t) = C A^(t-1) B; entry 0 is unused. */
export function impulseResponse(N) {
  const g = new Float64Array(N + 1);
  let x = SYSTEM.B.map((r) => r[0]);
  for (let t = 1; t <= N; t++) { g[t] = read(x); x = advance(x); }
  return g;
}

/** The future output y(0), ..., y(steps - 1) of a past input: u[i] is the input at time i - u.length. */
export function hankelOutput(u, steps = FUTURE) {
  let x = [0, 0, 0];
  for (let i = 0; i < u.length; i++) {            // x(t + 1) = A x(t) + B u(t), up to x(0)
    x = advance(x);
    for (let k = 0; k < 3; k++) x[k] += SYSTEM.B[k][0] * u[i];
  }
  const y = new Float64Array(steps);
  for (let t = 0; t < steps; t++) { y[t] = read(x); x = advance(x); }
  return y;
}

/** Past inputs offered as buttons; 'random' has at most one sign change. */
export function presetInput(name, seed = 1) {
  const u = new Float64Array(PAST);
  if (name === 'pulse') u[PAST - 1] = 1;
  else if (name === 'steady') u.fill(0.8);
  else if (name === 'heatcool') for (let i = 0; i < PAST; i++) u[i] = i < PAST - 5 ? 0.8 : -0.8;
  else {
    const rand = mulberry32(seed);
    const cut = 1 + Math.floor(rand() * (PAST - 1));          // the sign changes between cut - 1 and cut
    const sign = rand() < 0.5 ? 1 : -1;
    for (let i = 0; i < PAST; i++) u[i] = (i < cut ? sign : -sign) * (0.15 + 0.85 * rand());
  }
  return u;
}

const maxAbs = (v) => v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

export function mount(root, { mode = 'full' } = {}) {
  const thumb = mode === 'thumb';
  const state = { u: presetInput('pulse'), preset: 'pulse', seed: 4, width: 0, height: 0, colors: palette(root) };

  if (!thumb) {
    const info = document.createElement('p');
    info.className = 'viz-tf';
    setMath(info, ['Three thermal masses in a chain, heated at the first one; the output is ', { tex: 'y = T_3 - 0.2\\,T_1' },
      ', with temperatures relative to ambient. The impulse response ', { tex: 'g' }, ' is negative for three time steps and positive afterwards.']);
    root.appendChild(info);
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null; let group = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    group = buttonGroup('Past input', [
      { value: 'pulse', label: 'Heat pulse' },
      { value: 'steady', label: 'Steady heating' },
      { value: 'heatcool', label: 'Heating, then cooling' },
      { value: 'random', label: 'Random, one sign change' },
    ], state.preset, (v) => {
      state.preset = v;
      if (v === 'random') state.seed += 1;
      state.u = presetInput(v, state.seed);
      draw();
    });
    controls.appendChild(group);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  function layout() {
    const W = state.width; const H = state.height;
    const left = thumb ? 6 : 8; const right = W - (thumb ? 6 : 8);
    const gap = thumb ? 10 : 26;                       // between the past and the future
    const top = thumb ? 6 : 50; const bottom = H - (thumb ? 6 : 26);
    const unit = (right - left - gap) / (PAST + FUTURE);
    const now = left + PAST * unit + gap / 2;          // t = 0 lies between the two parts
    return { W, H, left, right, gap, top, bottom, unit, now, zeroY: (top + bottom) / 2, amp: ((bottom - top) / 2) * 0.94 };
  }
  const xPast = (L, i) => L.left + (i + 0.5) * L.unit;
  const xFuture = (L, t) => L.now + L.gap / 2 + (t + 0.5) * L.unit;

  function bars(ctx, L, v, xOf, scale) {
    const c = state.colors;
    const w = Math.max(1.5, L.unit - 2);
    for (let i = 0; i < v.length; i++) {
      const h = Math.max(-1, Math.min(1, v[i] * scale)) * L.amp;
      if (Math.abs(h) < 0.5) continue;
      const x = xOf(L, i) - w / 2; const y = L.zeroY - h; const r = Math.min(3, w / 2, Math.abs(h));
      ctx.fillStyle = h > 0 ? c.plus : c.minus;
      ctx.beginPath();                               // rounded at the data end, square at the axis
      if (h > 0) {
        ctx.moveTo(x, L.zeroY); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, L.zeroY);
      } else {
        ctx.moveTo(x, L.zeroY); ctx.lineTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y - r); ctx.lineTo(x + w, L.zeroY);
      }
      ctx.closePath(); ctx.fill();
    }
  }

  function draw() {
    if (!state.width) return;
    const ctx = sizeCanvas(canvas, state.width, state.height);
    ctx.clearRect(0, 0, state.width, state.height);
    const L = layout(); const c = state.colors;
    const u = state.u; const y = hankelOutput(u);
    const my = maxAbs(y);
    const su = signChanges(u, 1e-9); const sy = signChanges(y, 1e-9 * my);
    if (labels) labels.begin();

    bars(ctx, L, u, xPast, 1);
    bars(ctx, L, y, xFuture, my ? 0.94 / my : 0);

    // axes of the two parts, and the present
    ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
    const axisY = Math.round(L.zeroY) + 0.5;
    ctx.beginPath(); ctx.moveTo(L.left, axisY); ctx.lineTo(L.now - L.gap / 2, axisY);
    ctx.moveTo(L.now + L.gap / 2, axisY); ctx.lineTo(L.right, axisY); ctx.stroke();
    ctx.strokeStyle = c.ruleStrong;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(Math.round(L.now) + 0.5, L.top - (thumb ? 0 : 6)); ctx.lineTo(Math.round(L.now) + 0.5, L.bottom + (thumb ? 0 : 4)); ctx.stroke();
    ctx.setLineDash([]);

    // sign changes: dots on the axis
    ctx.fillStyle = c.ink;
    const dot = (x) => { ctx.beginPath(); ctx.arc(x, L.zeroY, thumb ? 1.8 : 2.8, 0, Math.PI * 2); ctx.fill(); };
    for (const w of su.where) dot(L.left + (w + 0.5) * L.unit);
    for (const w of sy.where) dot(L.now + L.gap / 2 + (w + 0.5) * L.unit);

    if (!thumb) {
      const wide = state.width > 560;
      labels.put('in-title', wide ? ['Past input ', { tex: 'u(t)' }] : ['Past ', { tex: 'u' }], L.left, 12, { cls: 'ui', size: 13 });
      labels.put('in-count', [{ tex: `S^-(u) = ${su.count}` }], L.left, 33, { cls: 'ui strong', size: 13 });
      labels.put('out-title', wide ? ['Future output ', { tex: 'y(t)' }, ' (rescaled)'] : ['Future output ', { tex: 'y' }], L.now + L.gap / 2, 12, { cls: 'ui', size: 13 });
      labels.put('out-count', [{ tex: `S^-(y) = ${sy.count}` }], L.now + L.gap / 2, 33, { cls: 'ui strong', size: 13 });
      ctx.font = `12px ${SANS}`; ctx.fillStyle = c.ink3; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
      for (const t of [-PAST, -1]) ctx.fillText(String(t).replace('-', '−'), xPast(L, t + PAST), L.bottom + 8);
      // the last ticks make room for the axis label
      for (let t = 0; t < FUTURE; t += 10) if (xFuture(L, t) < L.right - 84) ctx.fillText(String(t), xFuture(L, t), L.bottom + 8);
      labels.put('time', ['time step ', { tex: 't' }], L.right, L.bottom + 14, { ax: 1, cls: 'ui', size: 12 });
    }
    if (labels) labels.end();

    canvas.setAttribute('aria-label', `Past input with ${Math.max(su.count, 0)} sign changes on the left; on the right the future output of the thermal chain, with ${Math.max(sy.count, 0)} sign changes.`);
    if (!status) return;
    if (maxAbs(u) === 0) { setMath(status, ['Draw a past input in the left part of the figure.']); return; }
    if (sy.count > su.count) {
      setMath(status, [{ text: 'No sign change in, one out: ', cls: 'bad' }, { tex: `S^-(y) = ${sy.count} > S^-(u) = ${su.count}` },
        '. The operator does not diminish the variation, and the system is not externally positive. It only bounds the variation: at most one sign change in, at most one out.']);
    } else if (su.count <= 1) {
      setMath(status, [{ tex: `S^-(u) = ${su.count} \\le 1` }, ' and ', { tex: `S^-(y) = ${sy.count} \\le 1` },
        ', as guaranteed for every past input with at most one sign change.',
        ...(su.count === 0 ? [' Heating that ends just before ', { tex: 't = 0' }, ' still gives one sign change: try the heat pulse.'] : [' Draw another input to try.'])]);
    } else {
      setMath(status, [{ tex: `S^-(u) = ${su.count}` }, ', ', { tex: `S^-(y) = ${sy.count}` },
        '. For inputs with more than one sign change the bound is two: the operator is also 2-variation bounding, and with three real positive poles no output changes sign more than twice.']);
    }
  }

  function resize(w) {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(330, Math.max(240, w * 0.4)));
    draw();
  }

  // drawing the past input with the pointer
  if (!thumb) {
    let drawing = false; let last = null;
    const paint = (ev) => {
      const r = canvas.getBoundingClientRect(); const L = layout();
      const i = Math.max(0, Math.min(PAST - 1, Math.floor((ev.clientX - r.left - L.left) / L.unit)));
      let v = Math.max(-1, Math.min(1, (L.zeroY - (ev.clientY - r.top)) / L.amp));
      if (Math.abs(v) < 0.07) v = 0;
      const from = last === null ? i : last.i; const v0 = last === null ? v : last.v;
      for (let k = Math.min(from, i); k <= Math.max(from, i); k++) state.u[k] = from === i ? v : v0 + ((v - v0) * (k - from)) / (i - from);
      last = { i, v };
      draw();
    };
    canvas.addEventListener('pointerdown', (ev) => {
      const r = canvas.getBoundingClientRect(); const L = layout();
      if (ev.clientX - r.left > L.now) return;
      drawing = true; last = null;
      canvas.setPointerCapture(ev.pointerId);
      state.preset = 'draw'; group.set('');
      paint(ev); ev.preventDefault();
    });
    canvas.addEventListener('pointermove', (ev) => { if (drawing) paint(ev); });
    const stop = () => { drawing = false; last = null; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.style.cursor = 'crosshair';
  }

  onResize(root, resize);
  onThemeChange(() => { state.colors = palette(root); draw(); });
  resize(root.clientWidth);
  return { draw };
}
