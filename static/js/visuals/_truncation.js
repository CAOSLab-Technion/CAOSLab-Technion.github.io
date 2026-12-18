// What the two balanced-truncation figures (positivity-bt.js and hankel-kpos.js) share: the reduced models
// of an example, the wording of numbers, and the figure itself, which draws the impulse response of the
// full model as dots, that of its balanced truncation of order r as a line with the negative parts
// shaded, and the Hankel singular values as bars. Balanced truncation is the square-root method.

import { SERIF, palette, rgba, sizeCanvas, onResize, onThemeChange, LabelLayer, setMath } from './_common.js';
import { balancedTruncation, impulse, partialFractions, hinfNorm } from './_linalg.js';

/** An example: a system, its impulse response over K time steps, its balanced truncation and the range
 *  of the reduced impulse responses (for the vertical axis). extra.maxOrder limits the reduced orders
 *  that the figure offers (default: all orders below that of the system). */
export function makeExample(sys, K, extra = {}) {
  const ex = { ...extra, sys, K, n: sys.A.length };
  ex.maxOrder = Math.min(extra.maxOrder ?? ex.n - 1, ex.n - 1);
  ex.full = impulse(sys, K);
  ex.max = Math.max(...ex.full);
  ex.bt = balancedTruncation(sys.A, sys.B, sys.C);
  ex.reduced = new Map();
  let lo = 0; let hi = ex.max;
  for (let r = 1; r <= ex.maxOrder; r++) { const m = reducedModel(ex, r); lo = Math.min(lo, m.mn); hi = Math.max(hi, m.mx); }
  ex.lo = lo; ex.hi = hi;
  return ex;
}

/** The order-r balanced truncation of an example: impulse response, poles and residues, and sign.
 *  relax says whether it is a relaxation system: real nonnegative poles with positive residues. */
export function reducedModel(ex, r) {
  if (ex.reduced.has(r)) return ex.reduced.get(r);
  const sys = ex.bt.reduce(r);
  const h = impulse(sys, ex.K);
  const pf = partialFractions(sys);
  let mn = Infinity; let at = 0; let mx = -Infinity;
  for (let t = 1; t <= ex.K; t++) {
    if (h[t] < mn) { mn = h[t]; at = t; }
    mx = Math.max(mx, h[t]);
  }
  const real = (z) => Math.abs(z.im) <= 1e-8 * (1 + Math.abs(z.re));
  const relax = pf.every(({ p, res }) => real(p) && real(res) && p.re >= 0 && res.re > 0);
  const model = { sys, h, pf, mn, at, mx, negative: mn < -1e-9 * ex.max, relax };
  ex.reduced.set(r, model);
  return model;
}

/** The H-infinity norm of the error of a reduced model, relative to that of the full model. */
export function hinfError(ex, model) {
  if (model.hinf === undefined) {
    if (ex.norm === undefined) ex.norm = hinfNorm(ex.sys).norm;
    model.hinf = hinfNorm(ex.sys, model.sys).norm / ex.norm;
  }
  return model.hinf;
}

/** A negative dip too small to see as a shaded area: the figure rings it instead. */
export const tinyDip = (ex, red) => red.negative && -red.mn < 0.02 * ex.max;

/** x with three significant digits, for TeX. */
export function sig(x) {
  if (x === 0) return '0';
  const ax = Math.abs(x);
  if (ax >= 0.001 && ax < 1000) return String(Number(x.toPrecision(3)));
  const e = Math.floor(Math.log10(ax));
  return `${Number((x / 10 ** e).toPrecision(2))} \\cdot 10^{${e}}`;
}
function superscript(e) {
  const map = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  return String(e).split('').map((c) => map[c]).join('');
}
/** x as a percentage: whole numbers from 10 %, one decimal from 1 %, two significant digits below,
 *  with a proper minus sign. fine: one decimal from 10 % as well, for numbers that are compared. */
export function pct(x, fine = false) {
  const v = 100 * x;
  const av = Math.abs(v);
  let t;
  if (av >= 9.95) t = fine ? v.toFixed(1) : String(Math.round(v));
  else if (av >= 0.995) t = v.toFixed(1);
  else if (av >= 0.001) t = String(Number(v.toPrecision(2)));
  else {
    const e = Math.floor(Math.log10(av));
    t = `${Number((v / 10 ** e).toPrecision(2))}·10${superscript(e)}`;
  }
  return `${t.replace('-', '−')} %`;
}
function fmt(x) {
  if (x === 0) return '0';
  const ax = Math.abs(x);
  if (ax >= 0.01) return x.toFixed(2).replace('-', '−');
  const e = Math.floor(Math.log10(ax));
  return `${(x / 10 ** e).toFixed(1).replace('-', '−')}·10${superscript(e)}`;
}

/** The poles of a reduced model, complex pairs once with ±. */
export function polesTex(pf) {
  const out = [];
  for (const { p } of pf) {
    if (Math.abs(p.im) <= 1e-8) out.push(sig(p.re));
    else if (p.im > 0) out.push(`${sig(p.re)} \\pm ${sig(p.im)}\\,i`);
  }
  return out.join(',\\ ');
}

/** hat G(z) as a sum of first-order terms (real poles and residues). */
export function sumTex(pf) {
  return '\\hat G(z) = ' + pf.map(({ p, res }, i) => {
    const sign = res.re < 0 ? '- ' : (i ? '+ ' : '');
    return `${sign}\\frac{${sig(Math.abs(res.re))}}{z - ${sig(p.re)}}`;
  }).join(' ');
}

/** The figure. spec: state (initial values, with the reduced order r), example(state), tf(ex) for the
 *  line above the plot, status(ex, r, reduced, second) for the line below it, and optionally
 *  controls(state, update), which returns control groups placed before the slider of the reduced order,
 *  and second = { name, model(ex, r) }: a second reduced model of the same order, drawn as a dashed line
 *  (model returns { h, negative, mn, at } with h[1..K] its impulse response). */
export function mountTruncation(root, { mode = 'full' } = {}, spec) {
  const thumb = mode === 'thumb';
  const state = { ...spec.state, width: 0, height: 0, colors: palette(root) };

  let legend = null; let tfLine = null;
  if (!thumb) {
    tfLine = document.createElement('p');
    tfLine.className = 'viz-tf';
    root.appendChild(tfLine);
    legend = document.createElement('div');
    legend.className = 'viz-legend';
    legend.innerHTML = '<span class="lg-item"><span class="lg-dot"></span><span class="lg-full"></span></span>'
      + '<span class="lg-item"><span class="lg-line"></span><span class="lg-red"></span></span>'
      + (spec.second ? '<span class="lg-item"><span class="lg-dash"></span><span class="lg-second"></span></span>' : '')
      + '<span class="lg-item"><span class="lg-area"></span>negative</span>';
    root.appendChild(legend);
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null; let slider = null; let rOut = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const label = document.createElement('label');
    label.className = 'viz-range';
    label.innerHTML = '<span class="viz-group-label">Reduced order</span>';
    slider = document.createElement('input');
    slider.type = 'range'; slider.min = '1'; slider.step = '1';
    rOut = document.createElement('output');
    label.append(slider, rOut);
    slider.addEventListener('input', () => { state.r = Number(slider.value); draw(); });
    controls.append(...(spec.controls ? spec.controls(state, update) : []), label);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  function update() {
    const ex = spec.example(state);
    state.r = Math.min(state.r, ex.maxOrder);
    if (slider) {
      slider.max = String(ex.maxOrder);
      slider.value = String(state.r);
      setMath(tfLine, spec.tf(ex));
      setMath(legend.querySelector('.lg-full'), ['full model ', { tex: 'g(t)' }, ', order ', { tex: `n = ${ex.n}` }]);
    }
    draw();
  }

  function draw() {
    if (!state.width) return;
    const ex = spec.example(state);
    const { K } = ex;
    const red = reducedModel(ex, state.r);
    const second = spec.second ? spec.second.model(ex, state.r) : null;
    const hFull = ex.full; const hr = red.h; const hMax = ex.max;
    const c = state.colors;
    const W = state.width; const H = state.height;
    const ctx = sizeCanvas(canvas, W, H);
    ctx.clearRect(0, 0, W, H);
    const showHsv = !thumb && W > 520;
    const hsvW = showHsv ? Math.min(190, W * 0.28) : 0;
    const gap = showHsv ? 28 : 0;
    const L = { x0: thumb ? 8 : 40, x1: W - hsvW - gap - (thumb ? 8 : 6), y0: thumb ? 10 : 34, y1: H - (thumb ? 10 : 40) };
    if (labels) labels.begin();
    const ymin = Math.min(-0.25 * hMax, 1.35 * ex.lo); const ymax = 1.08 * ex.hi;
    const X = (k) => L.x0 + ((L.x1 - L.x0) * k) / K;
    const Y = (v) => L.y1 - ((L.y1 - L.y0) * (v - ymin)) / (ymax - ymin);

    // grid and axes
    ctx.font = `13px ${SERIF}`;
    ctx.fillStyle = c.ink3;
    ctx.strokeStyle = c.rule;
    ctx.lineWidth = 1;
    if (!thumb) {
      for (const v of [0.5, 1]) {
        const y = Math.round(Y(v * hMax)) + 0.5;
        ctx.beginPath(); ctx.moveTo(L.x0, y); ctx.lineTo(L.x1, y); ctx.stroke();
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText('0', L.x0 - 6, Y(0));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const step = [5, 10, 20, 50].find((d) => K / d <= 8);
      for (let k = 0; k <= K; k += step) ctx.fillText(String(k), X(k), L.y1 + 6);
      labels.put('peak', ['peak'], L.x0 - 6, Y(hMax), { ax: 1, cls: 'ui', size: 12 });
      labels.put('xaxis', ['time step ', { tex: 't' }], L.x1, L.y1 + 30, { ax: 1, cls: 'ui', size: 12 });
      labels.put('title', ['Impulse responses'], L.x0 + 4, 12, { cls: 'ui', size: 13 });
    }
    ctx.strokeStyle = c.ink3;
    ctx.beginPath(); ctx.moveTo(L.x0, Math.round(Y(0)) + 0.5); ctx.lineTo(L.x1, Math.round(Y(0)) + 0.5); ctx.stroke();

    // negative parts of the reduced response
    ctx.fillStyle = rgba(c.minus, 0.85);
    ctx.beginPath();
    ctx.moveTo(X(1), Y(0));
    for (let k = 1; k <= K; k++) ctx.lineTo(X(k), Y(Math.min(0, hr[k])));
    ctx.lineTo(X(K), Y(0));
    ctx.closePath();
    ctx.fill();

    // a dip too small to see: ring it
    if (!thumb && tinyDip(ex, red)) {
      ctx.strokeStyle = c.minus;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(red.at), Y(red.mn), 7, 0, Math.PI * 2); ctx.stroke();
    }

    // full model: dots
    ctx.fillStyle = c.ink;
    const dot = thumb ? 1.4 : (K > 40 ? 2.2 : 2.8);
    const every = (L.x1 - L.x0) / K < 2 * dot + 1.5 ? 2 : 1;   // every second dot where they would touch
    for (let k = 1; k <= K; k += every) {
      ctx.beginPath(); ctx.arc(X(k), Y(hFull[k]), dot, 0, Math.PI * 2); ctx.fill();
    }
    // reduced model: line
    ctx.strokeStyle = c.plus;
    ctx.lineWidth = thumb ? 1.5 : 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let k = 1; k <= K; k++) {
      if (k === 1) ctx.moveTo(X(k), Y(hr[k])); else ctx.lineTo(X(k), Y(hr[k]));
    }
    ctx.stroke();
    // second reduced model: dashed line
    if (second) {
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = thumb ? 1.5 : 2;
      ctx.setLineDash(thumb ? [4, 3] : [7, 5]);
      ctx.beginPath();
      for (let k = 1; k <= K; k++) {
        if (k === 1) ctx.moveTo(X(k), Y(second.h[k])); else ctx.lineTo(X(k), Y(second.h[k]));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (legend) {
      setMath(legend.querySelector('.lg-red'), ['balanced truncation ', { tex: '\\hat g(t)' }, ', order ', { tex: `r = ${state.r}` }]);
      if (second) setMath(legend.querySelector('.lg-second'), [`${spec.second.name}, order `, { tex: `r = ${state.r}` }]);
    }

    // Hankel singular values
    if (showHsv) {
      const hx0 = L.x1 + gap; const hx1 = W - 4;
      const hy0 = L.y0 + 22; const hy1 = L.y1;
      const s = Array.from(ex.bt.hsv);
      // Singular values below 1e-8 of the largest are beyond what double precision resolves here:
      // they are drawn as stubs at the bottom of the scale.
      const floor = 1e-8 * s[0];
      const lmin = Math.floor(Math.log10(Math.max(s[s.length - 1], floor))); const lmax = Math.ceil(Math.log10(s[0]));
      const bw = (hx1 - hx0) / s.length;
      const YH = (v) => Math.min(hy1 - 2, hy1 - ((hy1 - hy0) * (Math.log10(Math.max(v, floor)) - lmin)) / (lmax - lmin));
      labels.put('hsv-title', ['Hankel singular values ', { tex: '\\sigma_i' }], hx0, 12, { cls: 'ui', size: 13 });
      ctx.fillStyle = c.plus; ctx.fillRect(hx0, 30, 9, 9);
      labels.put('kept', ['kept'], hx0 + 14, 35, { cls: 'ui', size: 12 });
      ctx.fillStyle = c.ruleStrong; ctx.fillRect(hx0 + 58, 30, 9, 9);
      labels.put('trunc', ['truncated'], hx0 + 72, 35, { cls: 'ui', size: 12 });
      s.forEach((v, i) => {
        ctx.fillStyle = i < state.r ? c.plus : c.ruleStrong;
        const x = hx0 + i * bw + 1.5;
        const y = YH(v);
        ctx.beginPath();
        const w = bw - 3; const hgt = hy1 - y; const rr = Math.min(3, w / 2, hgt);
        ctx.moveTo(x, hy1); ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y);
        ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr); ctx.lineTo(x + w, hy1);
        ctx.closePath(); ctx.fill();
      });
      ctx.fillStyle = c.ink3; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.font = `13px ${SERIF}`;
      ctx.fillText('1', hx0 + bw / 2, hy1 + 6);
      ctx.fillText(String(s.length), hx0 + (s.length - 0.5) * bw, hy1 + 6);
      labels.put('hsv-x', ['index ', { tex: 'i' }], hx1, hy1 + 30, { ax: 1, cls: 'ui', size: 12 });
      labels.put('hsv-log', ['log scale'], hx0, hy1 + 30, { cls: 'ui', size: 12 });
      ctx.strokeStyle = c.rule; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hx0, Math.round(hy1) + 0.5); ctx.lineTo(hx1, Math.round(hy1) + 0.5); ctx.stroke();
    }

    const desc = red.negative
      ? `Balanced truncation of order ${state.r}: its impulse response becomes negative, minimum ${fmt(red.mn / hMax)} of the peak at time step ${red.at}.`
      : `Balanced truncation of order ${state.r}: its impulse response stays nonnegative.`;
    const desc2 = !second ? '' : (second.negative
      ? ` The ${spec.second.name} of the same order also becomes negative.`
      : ` The ${spec.second.name} of the same order stays nonnegative.`);
    canvas.setAttribute('aria-label', `Impulse responses of the full positive model and of its balanced truncation${second ? ` and ${spec.second.name}` : ''}. ${desc}${desc2}`);
    if (labels) labels.end();
    if (status) {
      setMath(rOut, `r = ${state.r}`);
      setMath(status, spec.status(ex, state.r, red, second));
    }
  }

  function resize(w) {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(340, Math.max(240, w * 0.42)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { state.colors = palette(root); draw(); });
  update();
  resize(root.clientWidth);
}
