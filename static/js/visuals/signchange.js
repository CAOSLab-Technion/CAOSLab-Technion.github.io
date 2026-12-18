// Variation diminishing convolution: an input signal u (upper panel) and the
// output y = h * u (lower panel), with their numbers of sign changes.
//
// Kernels
//   gauss    sampled Gaussian: a Polya frequency sequence (totally positive)
//   lags     impulse response of a cascade of identical first-order lags with
//            a positive real pole: also a Polya frequency sequence
//   bimodal  two separated bumps: positive, but not log-concave, so it can
//            create sign changes
//   osc      lightly damped oscillation: not even positive
// For the first two, S^-(y) <= S^-(u) for every input u (the finite
// convolution matrix is a submatrix of a totally positive Toeplitz matrix).

import {
  SANS, SERIF, palette, rgba, sizeCanvas, onResize, onThemeChange, onVisible,
  buttonGroup, signChanges, mulberry32, LabelLayer, setMath,
} from './_common.js';

const N = 360;

const KERNELS = {
  gauss: { label: 'Gaussian', phrase: 'a Gaussian kernel', note: 'totally positive', tp: true },
  lags: { label: 'First-order lags', phrase: 'a cascade of first-order lags', note: 'totally positive', tp: true },
  bimodal: { label: 'Bimodal', phrase: 'a bimodal kernel', note: 'positive, not totally positive', tp: false },
  osc: { label: 'Oscillating', phrase: 'an oscillating kernel', note: 'not positive', tp: false },
};

function makeKernel(kind, sigma = 9) {
  let h; let offset = 0;
  if (kind === 'gauss') {
    const s = sigma;
    const half = Math.ceil(4 * s);
    h = new Float64Array(2 * half + 1);
    for (let k = -half; k <= half; k++) h[k + half] = Math.exp(-(k * k) / (2 * s * s));
    offset = half;
  } else if (kind === 'lags') {
    // g_k = binom(k+m-1, k) a^k (1-a)^m, the impulse response of (1-a)^m / (1 - a q^-1)^m
    const m = 6; const a = 0.74; const len = 110;
    h = new Float64Array(len);
    let c = Math.pow(1 - a, m);
    for (let k = 0; k < len; k++) {
      h[k] = c;
      c *= (a * (k + m)) / (k + 1);
    }
  } else if (kind === 'bimodal') {
    const len = 120; const s = 4.5;
    h = new Float64Array(len);
    for (let k = 0; k < len; k++) {
      h[k] = Math.exp(-((k - 12) ** 2) / (2 * s * s)) + 0.9 * Math.exp(-((k - 96) ** 2) / (2 * s * s));
    }
  } else {
    const len = 150; const r = 0.975; const w = (2 * Math.PI) / 26;
    h = new Float64Array(len);
    for (let k = 0; k < len; k++) h[k] = Math.pow(r, k) * Math.cos(w * k);
  }
  let sum = 0;
  for (const x of h) sum += Math.abs(x);
  for (let k = 0; k < h.length; k++) h[k] /= sum;
  return { h, offset };
}

function convolve(u, ker) {
  const { h, offset } = ker;
  const y = new Float64Array(u.length);
  for (let i = 0; i < u.length; i++) {
    let acc = 0;
    for (let k = 0; k < h.length; k++) {
      const j = i - (k - offset);
      if (j >= 0 && j < u.length) acc += h[k] * u[j];
    }
    y[i] = acc;
  }
  return y;
}

function randomInput(seed) {
  const rand = mulberry32(seed);
  const u = new Float64Array(N);
  const comps = [];
  for (let j = 0; j < 9; j++) {
    const f = 0.6 + rand() * 13;
    comps.push({ f, a: (0.4 + rand()) / (1 + f / 5), p: rand() * Math.PI * 2 });
  }
  const trend = (rand() - 0.5) * 0.6;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    let v = trend;
    for (const c of comps) v += c.a * Math.sin(2 * Math.PI * c.f * t + c.p);
    u[i] = v;
  }
  return normalize(u, 0.92);
}

function bump(center, width, n = N) {
  const u = new Float64Array(n);
  for (let i = 0; i < n; i++) u[i] = Math.exp(-((i - center) ** 2) / (2 * width * width));
  return u;
}

function presetInput(name, seed) {
  if (name === 'doublet') {
    const a = bump(110, 8); const b = bump(142, 8);
    return Float64Array.from(a, (x, i) => 0.9 * (x - b[i]));
  }
  if (name === 'pulse') return Float64Array.from(bump(90, 7), (x) => 0.9 * x);
  return randomInput(seed);
}

function normalize(v, to = 1) {
  let m = 0;
  for (const x of v) m = Math.max(m, Math.abs(x));
  if (m === 0) return v;
  return Float64Array.from(v, (x) => (x / m) * to);
}

function maxAbs(v) { let m = 0; for (const x of v) m = Math.max(m, Math.abs(x)); return m; }

export function mount(root, { mode = 'full', reduceMotion = false } = {}) {
  const hero = mode === 'hero';
  const thumb = mode === 'thumb';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  const state = {
    kernel: 'gauss',
    preset: 'random',
    seed: 7,
    u: null,
    from: null,
    to: null,
    morphStart: 0,
    lastInteraction: -1e9,
    width: 0,
    height: 0,
    colors: palette(root),
    visible: true,
    raf: 0,
  };
  state.u = presetInput('random', state.seed);
  const sigma = hero ? 13 : 9;
  let ker = makeKernel(state.kernel, sigma);

  // controls (full mode)
  let status = null;
  let groups = null;
  if (mode === 'full') {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const kg = buttonGroup('Kernel', Object.entries(KERNELS).map(([value, k]) => ({ value, label: k.label })),
      state.kernel, (v) => { state.kernel = v; ker = makeKernel(v, sigma); draw(); });
    const ig = buttonGroup('Input', [
      { value: 'random', label: 'Random' },
      { value: 'doublet', label: 'Doublet' },
      { value: 'pulse', label: 'Pulse' },
    ], state.preset, (v) => {
      state.preset = v;
      if (v === 'random') state.seed += 1;
      state.u = presetInput(v, state.seed);
      draw();
    });
    controls.append(kg, ig);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
    groups = { kg, ig };
  }

  // ------------------------------------------------------------ layout
  function layout() {
    const W = state.width;
    const H = state.height;
    const labelH = thumb ? 0 : 20;
    const midH = thumb ? 14 : (hero ? 40 : 46);
    const panelH = (H - midH) / 2;
    return {
      W, H, labelH, midH, panelH,
      inTop: 0,
      outTop: panelH + midH,
      left: thumb ? 6 : 2,
      right: W - (thumb ? 6 : 2),
    };
  }

  function drawPanel(ctx, L, top, v, scale, title, count, which) {
    const c = state.colors;
    const plotTop = top + L.labelH + 4;
    const plotH = L.panelH - L.labelH - 8;
    const zeroY = plotTop + plotH / 2;
    const amp = (plotH / 2) * 0.96;
    const n = v.length;
    const xOf = (i) => L.left + ((L.right - L.left) * i) / (n - 1);
    const yOf = (x) => zeroY - Math.max(-1.08, Math.min(1.08, x * scale)) * amp;

    // filled lobes: positive and negative separately, clipped at the axis
    for (const sign of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(xOf(0), zeroY);
      for (let i = 0; i < n; i++) {
        const x = v[i] * sign > 0 ? v[i] : 0;
        ctx.lineTo(xOf(i), yOf(x));
      }
      ctx.lineTo(xOf(n - 1), zeroY);
      ctx.closePath();
      ctx.fillStyle = rgba(sign > 0 ? c.plus : c.minus, thumb ? 0.85 : 0.8);
      ctx.fill();
    }
    // axis
    ctx.strokeStyle = c.ink3;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L.left, Math.round(zeroY) + 0.5);
    ctx.lineTo(L.right, Math.round(zeroY) + 0.5);
    ctx.stroke();
    // curve
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = thumb ? 1 : 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = xOf(i); const y = yOf(v[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // sign changes
    const sc = count;
    ctx.fillStyle = c.ink;
    for (const w of sc.where) {
      const x = xOf(w);
      ctx.beginPath();
      ctx.arc(x, zeroY, thumb ? 1.8 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // labels
    if (!thumb) {
      labels.put(`${which}-title`, title, L.left, top + 10, { cls: 'ui', size: 13 });
      labels.put(`${which}-count`, ['sign changes ', { tex: `S^-(${which}) = ${sc.count}` }], L.right, top + 10,
        { ax: 1, size: 13, cls: 'ui strong' });
    } else {
      ctx.font = `700 11px ${SANS}`;
      ctx.fillStyle = c.ink;
      ctx.textAlign = 'right';
      ctx.fillText(String(sc.count), L.right - 2, top + 13);
    }
  }

  function drawKernel(ctx, L) {
    const c = state.colors;
    const top = L.panelH;
    const mid = top + L.midH / 2;
    if (thumb) {
      // a drawn arrow, straight down (an arrow glyph in the italic font leans)
      const ax = L.left + 3.5;
      ctx.strokeStyle = c.ink3;
      ctx.fillStyle = c.ink3;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ax, mid - 5.5);
      ctx.lineTo(ax, mid + 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax - 3, mid + 2);
      ctx.lineTo(ax + 3, mid + 2);
      ctx.lineTo(ax, mid + 6);
      ctx.closePath();
      ctx.fill();
      ctx.font = `italic 13px ${SERIF}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('g ∗ u', ax + 8, mid);
      ctx.textBaseline = 'alphabetic';
      return;
    }
    // sparkline of the impulse response g
    const bw = 64; const bh = L.midH - 16;
    const x0 = L.left; const y0 = mid + bh / 2;
    const h = ker.h;
    const m = maxAbs(h);
    ctx.save();
    for (const sign of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 - (sign < 0 ? 0 : 0));
      const base = KERNELS[state.kernel].tp || state.kernel === 'bimodal' ? y0 : mid;
      const scale = base === y0 ? bh : bh / 2;
      ctx.moveTo(x0, base);
      for (let k = 0; k < h.length; k++) {
        const val = h[k] * sign > 0 ? h[k] : 0;
        ctx.lineTo(x0 + (bw * k) / (h.length - 1), base - (val / m) * scale * 0.95);
      }
      ctx.lineTo(x0 + bw, base);
      ctx.closePath();
      ctx.fillStyle = rgba(sign > 0 ? c.plus : c.minus, 0.8);
      ctx.fill();
    }
    ctx.restore();
    const k = KERNELS[state.kernel];
    const room = L.right - (x0 + bw + 12);
    // about 7 px per character at 13 px
    let parts = ['↓  convolution with ', k.phrase, ' ', { tex: 'g' }, ', ', k.note];
    if ((k.phrase.length + k.note.length + 24) * 7 > room) parts = ['↓  ', { tex: 'y = g \\ast u' }, ', ', k.note];
    if ((k.note.length + 14) * 7 > room) parts = ['↓  ', { tex: 'y = g \\ast u' }];
    labels.put('kernel', parts, x0 + bw + 12, mid, { cls: 'ui', size: 13 });
  }

  function draw() {
    if (!state.width) return;
    const ctx = sizeCanvas(canvas, state.width, state.height);
    ctx.clearRect(0, 0, state.width, state.height);
    const L = layout();
    const u = state.u;
    const y = convolve(u, ker);
    const eps = 1e-10 * Math.max(maxAbs(u), 1e-300);
    const su = signChanges(u, eps);
    const sy = signChanges(y, eps * maxAbs(ker.h));
    const my = maxAbs(y) || 1;
    if (labels) labels.begin();
    drawPanel(ctx, L, L.inTop, u, 1, ['Input ', { tex: 'u' }], su, 'u');
    drawKernel(ctx, L);
    const outTitle = ['Output ', { tex: 'y = g \\ast u' }];
    if (state.width > 520) outTitle.push(' (rescaled)');
    drawPanel(ctx, L, L.outTop, y, 0.92 / my, outTitle, sy, 'y');
    if (labels) labels.end();
    canvas.setAttribute('aria-label',
      `Input signal with ${su.count} sign changes; after convolution with the ${KERNELS[state.kernel].label.toLowerCase()} kernel the output has ${sy.count} sign changes.`);
    if (status) {
      const k = KERNELS[state.kernel];
      const ineq = (op) => ({ tex: `S^-(y) = ${sy.count} ${op} S^-(u) = ${su.count}` });
      if (sy.count > su.count) {
        setMath(status, [{ text: 'The output has more sign changes than the input: ', cls: 'bad' }, ineq('>'),
          `. The ${k.label.toLowerCase()} kernel is ${k.note}.`]);
      } else if (k.tp) {
        setMath(status, [ineq('\\le'), '. For this kernel the inequality holds for every input. Draw one to try.']);
      } else {
        setMath(status, [ineq('\\le'), ` for this input, but the ${k.label.toLowerCase()} kernel is ${k.note}: `
          + `try the ${state.kernel === 'osc' ? 'pulse' : 'doublet'}.`]);
      }
    }
  }

  function resize(w) {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55)))
      : hero ? Math.round(Math.min(400, Math.max(270, w * 0.56)))
        : Math.round(Math.min(380, Math.max(260, w * 0.46)));
    draw();
  }

  // ------------------------------------------------------------ drawing input
  if (!thumb) {
    let drawing = false;
    let lastI = null;
    const toLocal = (ev) => {
      const r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    const paint = (p) => {
      const L = layout();
      const plotTop = L.inTop + L.labelH + 4;
      const plotH = L.panelH - L.labelH - 8;
      const zeroY = plotTop + plotH / 2;
      const amp = (plotH / 2) * 0.96;
      const target = Math.max(-1.05, Math.min(1.05, (zeroY - p.y) / amp));
      const i0 = Math.round(((p.x - L.left) / (L.right - L.left)) * (N - 1));
      const from = lastI === null ? i0 : lastI;
      const lo = Math.min(from, i0); const hi = Math.max(from, i0);
      const w = 5;
      const u = state.u;
      for (let i = Math.max(0, lo - 2 * w); i <= Math.min(N - 1, hi + 2 * w); i++) {
        const d = i < lo ? lo - i : i > hi ? i - hi : 0;
        const g = Math.exp(-(d * d) / (2 * w * w));
        u[i] = u[i] + (target - u[i]) * g;
      }
      lastI = i0;
      state.lastInteraction = performance.now();
      state.from = null;
      draw();
    };
    canvas.addEventListener('pointerdown', (ev) => {
      const p = toLocal(ev);
      const L = layout();
      if (p.y > L.panelH) return;
      drawing = true;
      lastI = null;
      canvas.setPointerCapture(ev.pointerId);
      if (groups) { groups.ig.set(''); state.preset = 'draw'; }
      paint(p);
      ev.preventDefault();
    });
    canvas.addEventListener('pointermove', (ev) => { if (drawing) paint(toLocal(ev)); });
    const stop = () => { drawing = false; lastI = null; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.style.cursor = 'crosshair';
  }

  // ------------------------------------------------------------ hero animation
  function tick(now) {
    state.raf = 0;
    if (!state.visible || document.hidden) return;
    const idle = now - state.lastInteraction > 9000;
    if (idle) {
      if (!state.from) {
        state.from = Float64Array.from(state.u);
        state.seed += 1;
        state.to = randomInput(state.seed);
        state.morphStart = now + 3200;
      }
      const t = (now - state.morphStart) / 2200;
      if (t >= 0) {
        const s = t >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * t);
        for (let i = 0; i < N; i++) state.u[i] = (1 - s) * state.from[i] + s * state.to[i];
        draw();
        if (t >= 1) state.from = null;
      }
    }
    state.raf = requestAnimationFrame(tick);
  }
  function startAnimation() {
    if (!hero || reduceMotion || state.raf) return;
    state.raf = requestAnimationFrame(tick);
  }

  onResize(root, resize);
  onThemeChange(() => { state.colors = palette(root); draw(); });
  if (hero) {
    onVisible(root, (v) => { state.visible = v; if (v) startAnimation(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) startAnimation(); });
  }
  resize(root.clientWidth);
  startAnimation();
  return { draw };
}

// exposed for tests
export const _internals = { makeKernel, convolve, presetInput, randomInput, N };
