// Self-oscillations in a discrete-time relay feedback loop
//
//   u = -G phi(u),   G(z) = z^(-Pd) G0(z),   g0(t) = (1 - p) p^t  (t >= 0),
//
// phi is the relay with dead zone delta: phi(u) = sign(u) if |u| > delta, else 0.
// g0 is stable, positive and strictly decreasing on its infinite support, as
// assumed in Tong, Grussler and Chong (CDC 2025, Systems & Control Letters 2026).
// For delta = 0, unimodal self-oscillations with period P >= Pd satisfy
// 2 Pd <= P <= 2 (Pd + Ps), where Ps is the smallest t with
// sum_{k<t} g0(k) > sum_{k>=t} g0(k)  (here: p^t < 1/2).
//
// The loop starts from a random history of relay outputs on t = -H..-1.

import {
  SERIF, palette, rgba, sizeCanvas, onResize, onThemeChange, buttonGroup, mulberry32,
  LabelLayer, setMath,
} from './_common.js';

const H = 12;        // length of the random initial history
const T = 320;       // simulated steps

export function simulate({ Pd, p, delta, seed }) {
  const rand = mulberry32(seed);
  const hist = Array.from({ length: H }, () => (rand() < 0.5 ? -1 : 1));
  const w = new Float64Array(H + T);       // relay outputs, index H + t
  for (let i = 0; i < H; i++) w[i] = hist[i];
  const g = (k) => (k < Pd ? 0 : (1 - p) * Math.pow(p, k - Pd));
  const u = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    let acc = 0;
    for (let s = -H; s < t; s++) {
      const ws = w[H + s];
      if (ws) acc -= g(t - s) * ws;
    }
    u[t] = acc;
    w[H + t] = Math.abs(acc) > delta ? Math.sign(acc) : 0;
  }
  const out = Array.from(w.slice(H));
  // smallest period of the relay output on the tail
  let P = 0;
  for (let q = 1; q <= 90 && !P; q++) {
    const from = T - Math.max(3 * q, 90);
    let ok = true;
    for (let t = from; t < T; t++) if (out[t] !== out[t - q]) { ok = false; break; }
    if (ok) P = q;
  }
  const res = { u, out, hist, P, rest: false, unimodal: false, np: 0, nn: 0, nz: 0 };
  if (!P) return res;
  const per = out.slice(T - P);
  res.np = per.filter((v) => v > 0).length;
  res.nn = per.filter((v) => v < 0).length;
  res.nz = per.filter((v) => v === 0).length;
  res.rest = res.np === 0 && res.nn === 0;
  if (!res.rest && P > 1) {
    // unimodal period: the cyclic differences of u change sign exactly twice
    const tail = Array.from(u.slice(T - P));
    let sc = 0;
    for (let i = 0; i < P; i++) {
      const a = tail[(i + 1) % P] - tail[i];
      const b = tail[(i + 2) % P] - tail[(i + 1) % P];
      if (a * b < 0) sc += 1;
    }
    res.unimodal = sc === 2;
  }
  return res;
}

export function settleTime(res) {
  // first time from which the relay output is periodic
  const { out, P } = res;
  if (!P) return T;
  let t = T - P;
  while (t > 0 && out[t - 1] === out[t - 1 + P]) t -= 1;
  return t;
}

export function periodSplit(p) {
  // Ps: smallest t with sum_{k<t} g0(k) - sum_{k>=t} g0(k) > 0, i.e. p^t < 1/2
  let t = 1;
  while (!(Math.pow(p, t) < 0.5)) t += 1;
  return t;
}

export function mount(root, { mode = 'full' } = {}) {
  const thumb = mode === 'thumb';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);
  const state = { Pd: 3, p: 0.8, delta: 0, seed: 3, width: 0, height: 0, colors: palette(root) };
  let res = null;
  const run = () => { res = simulate(state); };

  let status = null;
  let pOut = null;
  let dOut = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const dg = buttonGroup('Delay', [1, 2, 3, 4, 5, 6].map((d) => ({ value: String(d), label: String(d) })),
      String(state.Pd), (v) => { state.Pd = Number(v); run(); draw(); });
    setMath(dg.querySelector('.viz-group-label'), ['Delay ', { tex: 'P_d' }]);
    const slider = (label, tex, min, max, step, value, set) => {
      const l = document.createElement('label');
      l.className = 'viz-range';
      const name = document.createElement('span');
      name.className = 'viz-group-label';
      setMath(name, [label, ' ', { tex }]);
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
      const out = document.createElement('output');
      input.addEventListener('input', () => { set(Number(input.value)); run(); draw(); });
      l.append(name, input, out);
      return { l, out };
    };
    const ps = slider('Pole', 'p', 0.1, 0.95, 0.05, state.p, (v) => { state.p = v; });
    const ds = slider('Dead zone', '\\delta', 0, 0.4, 0.02, state.delta, (v) => { state.delta = v; });
    pOut = ps.out; dOut = ds.out;
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'viz-btn';
    again.textContent = 'New initial condition';
    again.addEventListener('click', () => { state.seed += 1; run(); draw(); });
    controls.append(dg, ps.l, ds.l, again);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  function draw() {
    if (!state.width || !res) return;
    const c = state.colors;
    const W = state.width; const Ht = state.height;
    const ctx = sizeCanvas(canvas, W, Ht);
    ctx.clearRect(0, 0, W, Ht);
    if (labels) labels.begin();

    // time window: the transient and a few periods
    const settle = settleTime(res);
    const P = res.P || 1;
    const dense = W < 520;
    const tmax = Math.min(T, Math.max(dense ? 44 : 64, Math.min(T, settle + (dense ? 2 : 3) * P + 2)));
    const tmin = thumb ? Math.max(0, tmax - Math.max(24, 3 * P)) : -H;
    const left = thumb ? 6 : 64; const right = W - (thumb ? 6 : 10);
    const X = (t) => left + ((right - left) * (t - tmin + 0.5)) / (tmax - tmin);
    const step = (right - left) / (tmax - tmin);

    const gap = thumb ? 0 : 26;
    const top1 = thumb ? 8 : 26;
    const h1 = thumb ? Ht - 16 : Math.round((Ht - top1 - gap - 34) * 0.6);
    const top2 = top1 + h1 + gap;
    const h2 = thumb ? 0 : Ht - top2 - 34;

    // amplitude scale of u
    let umax = 1e-9;
    for (let t = Math.max(0, tmin); t < tmax; t++) umax = Math.max(umax, Math.abs(res.u[t]));
    umax = Math.max(umax, state.delta * 1.25, 0.05);
    const zero1 = top1 + h1 / 2;
    const Y1 = (v) => zero1 - (v / umax) * (h1 / 2) * 0.9;

    // highlighted period at the end of the window
    const oscill = res.P > 1 && !res.rest;
    if (oscill) {
      const t1 = tmax - 1; const t0 = t1 - res.P + 1;
      ctx.fillStyle = rgba(c.plus, 0.07);
      ctx.fillRect(X(t0) - step / 2, top1, step * res.P, (thumb ? h1 : top2 + h2 - top1));
      if (!thumb) {
        const yb = top1 - 8;
        ctx.strokeStyle = c.ink2; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(X(t0) - step / 2 + 1, yb + 4); ctx.lineTo(X(t0) - step / 2 + 1, yb);
        ctx.lineTo(X(t1) + step / 2 - 1, yb); ctx.lineTo(X(t1) + step / 2 - 1, yb + 4);
        ctx.stroke();
        labels.put('period', `P = ${res.P}`, (X(t0) + X(t1)) / 2, yb - 9, { ax: 0.5, ay: 0.5, size: 14, color: c.ink });
      }
    }
    // initial history
    if (!thumb) {
      ctx.fillStyle = c.paper2;
      ctx.fillRect(X(tmin) - step / 2, top2, X(-1) - X(tmin) + step, h2);
      if (X(-1) - X(tmin) + step > 96) {
        labels.put('hist', ['initial history'], X(tmin) - step / 2 + 4, top2 + h2 + 14, { cls: 'ui', size: 11, color: c.ink3 });
      }
    }

    // dead zone band in the upper panel
    if (state.delta > 0) {
      ctx.fillStyle = rgba(c.ink3, 0.12);
      ctx.fillRect(left, Y1(state.delta), right - left, Y1(-state.delta) - Y1(state.delta));
      ctx.setLineDash([3, 3]); ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
      for (const s of [1, -1]) {
        const y = Math.round(Y1(s * state.delta)) + 0.5;
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      }
      ctx.setLineDash([]);
      if (!thumb) labels.put('dz', '\\pm\\delta', left - 6, Y1(state.delta), { ax: 1, ay: 0.5, size: 13, color: c.ink3 });
    }
    // axes
    ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left, Math.round(zero1) + 0.5); ctx.lineTo(right, Math.round(zero1) + 0.5); ctx.stroke();

    // u(t), t >= 0: stems coloured by the sign of the relay output
    const dot = thumb ? 1.8 : Math.max(1.6, Math.min(3, step * 0.32));
    for (let t = Math.max(0, tmin); t < tmax; t++) {
      const v = res.u[t];
      const o = res.out[t];
      const col = o > 0 ? c.plus : o < 0 ? c.minus : c.ink3;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = thumb ? 1.4 : 1.5;
      ctx.beginPath(); ctx.moveTo(X(t), zero1); ctx.lineTo(X(t), Y1(v)); ctx.stroke();
      ctx.beginPath(); ctx.arc(X(t), Y1(v), dot, 0, Math.PI * 2); ctx.fill();
    }

    if (!thumb) {
      // relay output panel
      const zero2 = top2 + h2 / 2;
      const Y2 = (v) => zero2 - v * (h2 / 2) * 0.82;
      ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, Math.round(zero2) + 0.5); ctx.lineTo(right, Math.round(zero2) + 0.5); ctx.stroke();
      for (let t = tmin; t < tmax; t++) {
        const o = t < 0 ? res.hist[H + t] : res.out[t];
        const col = o > 0 ? c.plus : o < 0 ? c.minus : c.ink3;
        ctx.fillStyle = col;
        const y = Y2(o);
        const bw = Math.max(1.5, step * 0.62);
        if (o === 0) {
          ctx.fillRect(X(t) - bw / 2, zero2 - 1, bw, 2);
        } else {
          ctx.globalAlpha = t < 0 ? 0.55 : 0.9;
          ctx.fillRect(X(t) - bw / 2, Math.min(y, zero2), bw, Math.abs(y - zero2));
          ctx.globalAlpha = 1;
        }
      }
      // time axis ticks
      ctx.fillStyle = c.ink3; ctx.font = `13px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const tick = (tmax - tmin) > 90 ? 20 : 10;
      for (let t = 0; t < tmax; t += tick) ctx.fillText(String(t), X(t), top2 + h2 + 4);
      labels.put('t', 't', right, top2 + h2 + 14, { ax: 1, ay: 0.5, size: 15, color: c.ink2 });
      // panel labels
      labels.put('u', 'u(t)', left - 10, zero1, { ax: 1, ay: 0.5, size: 15, color: c.ink });
      labels.put('phi', '\\phi_\\delta(u(t))', left - 10, zero2, { ax: 1, ay: 0.5, size: 14, color: c.ink });
      labels.put('in', ['relay input'], left, top1 - 12, { cls: 'ui', size: 11, color: c.ink3 });
      labels.put('out', ['relay output'], left, top2 - 10, { cls: 'ui', size: 11, color: c.ink3 });
    }
    if (labels) labels.end();

    // text
    const Ps = periodSplit(state.p);
    let desc;
    if (!res.P) desc = 'No periodic pattern within the simulated horizon.';
    else if (res.rest) desc = 'The loop comes to rest inside the dead zone.';
    else desc = `Oscillation with period ${res.P}, ${res.np} positive and ${res.nn} negative relay outputs per period.`;
    canvas.setAttribute('aria-label', `Relay feedback loop with delay ${state.Pd}, pole ${state.p.toFixed(2)} and dead zone ${state.delta.toFixed(2)}. ${desc}`);
    if (!status) return;
    if (pOut) setMath(pOut, `p = ${state.p.toFixed(2)}`);
    if (dOut) setMath(dOut, `\\delta = ${state.delta.toFixed(2)}`);
    if (!res.P) {
      setMath(status, ['No periodic pattern within the simulated horizon.']);
    } else if (res.rest) {
      setMath(status, ['No oscillation: the relay input settles inside the dead zone, ', { tex: '|u(t)| \\le \\delta' }, '.']);
    } else if (!res.unimodal) {
      setMath(status, ['Oscillation with period ', { tex: `P = ${res.P}` }, ' that is not unimodal: the relay input has more than one peak per period.']);
    } else {
      const counts = [{ tex: `${res.np}` }, ' positive and ', { tex: `${res.nn}` }, ' negative relay outputs'];
      if (res.nz) counts.push(' and ', { tex: `${res.nz}` }, res.nz === 1 ? ' zero' : ' zeros');
      const parts = ['Unimodal self-oscillation with period ', { tex: `P = ${res.P}` }, ': ', ...counts, ' per period.'];
      if (state.delta === 0 && res.P >= state.Pd) {
        parts.push(' The period lies within ', { tex: `2P_d = ${2 * state.Pd} \\le P \\le 2(P_d + P_s) = ${2 * (state.Pd + Ps)}` }, '.');
      } else if (state.delta === 0) {
        parts.push(' Here the period is shorter than the delay ', { tex: `P_d = ${state.Pd}` }, '.');
      }
      setMath(status, parts);
    }
  }

  function resize(w) {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(360, Math.max(270, w * 0.46)));
    draw();
  }
  run();
  onResize(root, resize);
  onThemeChange(() => { state.colors = palette(root); draw(); });
  resize(root.clientWidth);
}
