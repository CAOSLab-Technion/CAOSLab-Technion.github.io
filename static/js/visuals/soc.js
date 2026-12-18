// A second-order cone certificate of external positivity
// (Grussler and Rantzer, On second-order cone positive systems, SICON 2021, Sec. 3.1)
//
//   x' = A x + B u,  y = C x,   A = [[a+e, 0, 0], [0, a, b], [0, -b, a]],  C = B^T,
//   with b1^2 > b2^2 + b3^2.
//
// For e >= 0 the Lorentz cone {x : x1^2 >= x2^2 + x3^2, x1 >= 0} is invariant under
// e^{At}: Theorem 1 holds with K = diag(-1, 1, 1) and -a-e <= gamma <= -a.  B lies in
// the cone and C^T in its dual (the cone is self-dual), so y(t) = C e^{At} B > 0.
// For e = 0 every invariant cone is a second-order cone (Lemma 3), so no polyhedral
// certificate, such as internal positivity, applies.  For e < 0 the complex pair
// dominates and the impulse response changes sign: no certificate can exist.

import {
  SERIF, palette, rgba, sizeCanvas, onResize, onThemeChange, onVisible, LabelLayer, setMath,
} from './_common.js';

const ALPHA = -0.1;
const BETA = 2;
const B = [1, 0.8 * Math.cos(0.6), 0.8 * Math.sin(0.6)];
const T = 20;          // plotted horizon
const H = 1.12;        // drawn height of the cone

export function state(e, t) {
  const g = Math.exp(ALPHA * t);
  const c = Math.cos(BETA * t); const s = Math.sin(BETA * t);
  return [Math.exp((ALPHA + e) * t) * B[0], g * (c * B[1] + s * B[2]), g * (-s * B[1] + c * B[2])];
}

export function output(e, t) {
  const x = state(e, t);
  return B[0] * x[0] + B[1] * x[1] + B[2] * x[2];
}

export function firstSignChange(e, tmax = 400) {
  for (let t = 0; t <= tmax; t += 0.005) if (output(e, t) < 0) return t;
  return null;
}

export function mount(root, { mode = 'full', reduceMotion = false } = {}) {
  const thumb = mode === 'thumb';
  const st = { e: 0.05, yaw: 0.9, pitch: 0.42, reveal: thumb || reduceMotion ? 1 : 0, width: 0, height: 0, colors: palette(root) };
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null;
  let eOut = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const l = document.createElement('label');
    l.className = 'viz-range';
    const name = document.createElement('span');
    name.className = 'viz-group-label';
    setMath(name, ['Dominance of the real pole ', { tex: '\\varepsilon' }]);
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: '-0.2', max: '0.2', step: '0.01', value: String(st.e) });
    eOut = document.createElement('output');
    input.addEventListener('input', () => { st.e = Number(input.value); draw(); });
    l.append(name, input, eOut);
    const replay = document.createElement('button');
    replay.type = 'button';
    replay.className = 'viz-btn';
    replay.textContent = 'Replay';
    replay.addEventListener('click', () => { st.reveal = reduceMotion ? 1 : 0; kick(); draw(); });
    controls.append(l, replay);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  // ------------------------------------------------------------ projection
  function project(p, view) {
    // world p = (x1, x2, x3), x1 is the cone axis (drawn upwards)
    const cy = Math.cos(st.yaw); const sy = Math.sin(st.yaw);
    const X = cy * p[1] - sy * p[2];
    const D = sy * p[1] + cy * p[2];               // depth, away from the viewer
    const cp = Math.cos(st.pitch); const sp = Math.sin(st.pitch);
    const up = p[0] * cp + D * sp;
    return { x: view.cx + view.s * X, y: view.cy - view.s * up, d: D * cp - p[0] * sp };
  }

  // ------------------------------------------------------------ drawing
  function draw() {
    if (!st.width) return;
    const c = st.colors;
    const W = st.width; const Ht = st.height;
    const ctx = sizeCanvas(canvas, W, Ht);
    ctx.clearRect(0, 0, W, Ht);
    if (labels) labels.begin();
    const stacked = !thumb && W < 600;
    const coneW = thumb ? W : stacked ? W : Math.round(W * 0.46);
    const coneH = thumb ? Ht : stacked ? Math.round(Ht * 0.55) : Ht;
    const view = { cx: coneW / 2, cy: coneH * (thumb ? 0.86 : 0.84), s: Math.min(coneW * 0.36, coneH * 0.62) };
    const tEnd = T * st.reveal;

    // cone: generators, rim, translucent body
    const rim = [];
    const n = 64;
    for (let k = 0; k <= n; k++) {
      const s = (2 * Math.PI * k) / n;
      rim.push(project([H, H * Math.cos(s), H * Math.sin(s)], view));
    }
    const apex = project([0, 0, 0], view);
    // silhouette: apex and the rim
    ctx.fillStyle = rgba(c.plus, 0.08);
    ctx.beginPath(); ctx.moveTo(apex.x, apex.y);
    let iMin = 0; let iMax = 0;
    rim.forEach((q, i) => { if (q.x < rim[iMin].x) iMin = i; if (q.x > rim[iMax].x) iMax = i; });
    ctx.lineTo(rim[iMin].x, rim[iMin].y);
    ctx.lineTo(rim[iMax].x, rim[iMax].y);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); rim.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.fill();
    const gens = 16;
    const drawGen = (front) => {
      for (let k = 0; k < gens; k++) {
        const q = rim[Math.round((k * n) / gens)];
        const isFront = q.d < 0;
        if (isFront !== front) continue;
        ctx.strokeStyle = rgba(c.plus, front ? 0.38 : 0.18); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(apex.x, apex.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
    };
    drawGen(false);
    // axis
    const axTip = project([1.42, 0, 0], view);
    ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(apex.x, apex.y); ctx.lineTo(axTip.x, axTip.y); ctx.stroke(); ctx.setLineDash([]);

    // trajectory x(t) = e^{At} B, coloured by whether it is inside the Lorentz cone
    const dt = 0.02;
    let prev = null;
    for (let t = 0; t <= tEnd + 1e-9; t += dt) {
      const x = state(st.e, t);
      const q = project(x, view);
      if (prev) {
        const inside = x[0] >= 0 && x[0] * x[0] >= x[1] * x[1] + x[2] * x[2] - 1e-12;
        ctx.strokeStyle = inside ? c.ink : c.minus; ctx.lineWidth = thumb ? 1.4 : 1.8;
        ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
      prev = q;
    }
    drawGen(true);
    ctx.strokeStyle = rgba(c.plus, 0.55); ctx.lineWidth = 1.2;
    ctx.beginPath(); rim.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.stroke();
    // B and the current state
    const pb = project(B, view);
    ctx.fillStyle = c.plus; ctx.beginPath(); ctx.arc(pb.x, pb.y, thumb ? 3 : 4.5, 0, Math.PI * 2); ctx.fill();
    if (st.reveal < 1 && !thumb) {
      const pc = project(state(st.e, tEnd), view);
      ctx.fillStyle = c.ink; ctx.beginPath(); ctx.arc(pc.x, pc.y, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = c.ink; ctx.beginPath(); ctx.arc(apex.x, apex.y, 2.2, 0, Math.PI * 2); ctx.fill();

    if (!thumb) {
      labels.put('x1', 'x_1', axTip.x - 6, axTip.y, { ax: 1, ay: 0.5, size: 15, color: c.ink2 });
      labels.put('B', 'B', pb.x + 8, pb.y - 4, { ax: 0, ay: 1, size: 15, color: c.plus });
      labels.put('cone', ['Lorentz cone ', { tex: 'x_1^2 \\ge x_2^2 + x_3^2' }],
        coneW / 2, 12, { ax: 0.5, ay: 0.5, cls: 'ui', size: 12, color: c.ink2 });
      labels.put('traj', ['state ', { tex: 'x(t) = e^{At}B' }], coneW / 2, coneH - 10,
        { ax: 0.5, ay: 0.5, cls: 'ui', size: 12, color: c.ink2 });

      // output panel
      const ox0 = stacked ? 64 : coneW + 70; const ox1 = W - 10;
      const oy0 = stacked ? coneH + 48 : 34; const oy1 = Ht - 34;
      const ts = []; const ys = [];
      for (let t = 0; t <= T + 1e-9; t += 0.02) { ts.push(t); ys.push(output(st.e, t)); }
      const ymax = Math.max(...ys); const ymin = Math.min(0, ...ys);
      const pad = 0.08 * (ymax - ymin);
      const X = (t) => ox0 + ((ox1 - ox0) * t) / T;
      const Y = (v) => oy1 - ((v - (ymin - pad)) / (ymax - ymin + 2 * pad)) * (oy1 - oy0);
      ctx.strokeStyle = c.ink3; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ox0, Math.round(Y(0)) + 0.5); ctx.lineTo(ox1, Math.round(Y(0)) + 0.5); ctx.stroke();
      // negative parts
      ctx.fillStyle = rgba(c.minus, 0.85);
      ctx.beginPath();
      let open = false;
      for (let i = 0; i < ts.length; i++) {
        if (ts[i] > tEnd + 1e-9) break;
        const v = Math.min(0, ys[i]);
        if (v < 0 && !open) { ctx.moveTo(X(ts[i]), Y(0)); open = true; }
        if (open) ctx.lineTo(X(ts[i]), Y(v));
        if (open && (v === 0 || i === ts.length - 1 || ts[i + 1] > tEnd)) { ctx.lineTo(X(ts[i]), Y(0)); ctx.closePath(); open = false; }
      }
      ctx.fill();
      ctx.strokeStyle = c.plus; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < ts.length && ts[i] <= tEnd + 1e-9; i++) (i ? ctx.lineTo(X(ts[i]), Y(ys[i])) : ctx.moveTo(X(ts[i]), Y(ys[i])));
      ctx.stroke();
      ctx.fillStyle = c.ink3; ctx.font = `13px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let t = 0; t <= T; t += 5) ctx.fillText(String(t), X(t), oy1 + 6);
      labels.put('t', 't', ox1, oy1 + 24, { ax: 1, ay: 0.5, size: 15, color: c.ink2 });
      labels.put('zero', '0', ox0 - 6, Y(0), { ax: 1, ay: 0.5, size: 13, color: c.ink3 });
      labels.put('y', ['output ', { tex: 'y(t) = Ce^{At}B' }], ox0, oy0 - 14, { ax: 0, ay: 0.5, cls: 'ui', size: 12, color: c.ink2 });
    }
    if (labels) labels.end();

    // text
    const tNeg = st.e < 0 ? firstSignChange(st.e) : null;
    canvas.setAttribute('aria-label', `Second-order cone and the state trajectory for epsilon = ${st.e.toFixed(2)}. `
      + (st.e >= 0 ? 'The trajectory stays in the cone and the output stays positive.'
        : `The trajectory leaves the cone and the output becomes negative at t = ${tNeg ? tNeg.toFixed(1) : '?'}.`));
    if (!status) return;
    setMath(eOut, `\\varepsilon = ${st.e.toFixed(2)}`);
    if (st.e > 1e-9) {
      setMath(status, ['Certified: the Lorentz cone is invariant, ', { tex: 'A^\\top K + KA + 2\\gamma K \\preceq 0' },
        ' with ', { tex: 'K = \\operatorname{diag}(-1, 1, 1)' }, ' for every ', { tex: `\\gamma \\in [-\\alpha-\\varepsilon, -\\alpha] = [${(-ALPHA - st.e).toFixed(2)}, ${(-ALPHA).toFixed(2)}]` },
        '. ', { tex: 'B' }, ' lies in the cone and ', { tex: 'C^\\top = B' }, ' in its dual, so ', { tex: 'y(t) > 0' }, '.']);
    } else if (st.e > -1e-9) {
      setMath(status, ['Certified with ', { tex: '\\gamma = -\\alpha' }, ' only. The state circles the axis forever, every invariant cone is a second-order cone, and no polyhedral certificate, such as internal positivity, applies.']);
    } else {
      setMath(status, [{ text: 'Not externally positive. ', cls: 'bad' }, 'The complex pair dominates and the output changes sign',
        ...(tNeg ? [' at ', { tex: `t \\approx ${tNeg.toFixed(1)}` }, tNeg > T ? ', after the plotted interval' : ''] : []),
        ', so no cone can certify positivity.']);
    }
  }

  // ------------------------------------------------------------ motion
  let raf = 0; let visible = false; let last = 0; let dragging = false;
  function frame(now) {
    raf = 0;
    const dtm = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (st.reveal < 1) st.reveal = Math.min(1, st.reveal + dtm / 3.5);
    if (!dragging && !reduceMotion && !thumb) st.yaw += dtm * 0.18;
    draw();
    if (visible && !reduceMotion && !thumb) raf = requestAnimationFrame(frame);
    else if (visible && st.reveal < 1) raf = requestAnimationFrame(frame);
  }
  function kick() { last = 0; if (!raf) raf = requestAnimationFrame(frame); }
  onVisible(root, (v) => { visible = v; if (v) kick(); });

  if (!thumb) {
    canvas.style.touchAction = 'pan-y';
    let x0 = 0; let y0 = 0;
    canvas.addEventListener('pointerdown', (ev) => { dragging = true; x0 = ev.clientX; y0 = ev.clientY; canvas.setPointerCapture(ev.pointerId); });
    canvas.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      st.yaw += (ev.clientX - x0) * 0.01;
      st.pitch = Math.max(0.05, Math.min(1.2, st.pitch + (ev.clientY - y0) * 0.005));
      x0 = ev.clientX; y0 = ev.clientY;
      draw();
    });
    const end = () => { dragging = false; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  function resize(w) {
    st.width = w;
    st.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55)))
      : w < 600 ? Math.round(Math.min(640, w * 1.45)) : Math.round(Math.min(380, Math.max(300, w * 0.42)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { st.colors = palette(root); draw(); });
  resize(root.clientWidth);
}
