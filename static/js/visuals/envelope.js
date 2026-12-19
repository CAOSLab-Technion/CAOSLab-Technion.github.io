// The convex envelope of f(X) = ||X||_F^2 + chi_{rank <= r}(X), drawn for r = 1 on
// diagonal 2x2 matrices X = diag(x1, x2).
//
// There f is finite only on the two axes (rank <= 1), where it is x1^2 or x2^2: its
// graph is two parabolas.  Its convex envelope is the squared low-rank inducing
// Frobenius norm, which for r = 1 is the squared nuclear norm, (|x1| + |x2|)^2.
// Restricting to diagonal matrices commutes with taking the envelope, because f is
// unitarily invariant.
//
// Every X with |x1| + |x2| = c is the convex combination X = lam A + (1 - lam) B of
// the rank-one matrices A = diag(c sgn x1, 0) and B = diag(0, c sgn x2), lam = |x1|/c.
// Any convex function below f is at most lam f(A) + (1 - lam) f(B) = c^2 at X, and
// (|x1| + |x2|)^2 attains this: the graph of the envelope is the union of the
// horizontal chords between the parabolas.  ||X||_F^2 = c^2 (lam^2 + (1 - lam)^2)
// sags below each chord and meets it only at lam = 0 or 1, that is, at rank one.

import {
  palette, rgba, sizeCanvas, onResize, onThemeChange, onVisible, LabelLayer, setMath,
} from './_common.js';

export const envelope = (x1, x2) => (Math.abs(x1) + Math.abs(x2)) ** 2;
export const frob2 = (x1, x2) => x1 * x1 + x2 * x2;
/** f on diagonal 2x2 matrices with r = 1: finite only where x1 x2 = 0. */
export const f = (x1, x2) => (x1 === 0 || x2 === 0 ? frob2(x1, x2) : Infinity);

/** X = lam A + (1 - lam) B with A = diag(c s1, 0), B = diag(0, c s2). */
export function chordPoint(c, lam, s1 = 1, s2 = 1) {
  return [s1 * lam * c, s2 * (1 - lam) * c];
}

/** The rank-one matrices whose chord carries X (diagonals), and the weight of A. */
export function decompose(x1, x2) {
  const c = Math.abs(x1) + Math.abs(x2);
  if (c === 0) return { c: 0, lam: 1, A: [0, 0], B: [0, 0] };
  return { c, lam: Math.abs(x1) / c, A: [Math.sign(x1 || 1) * c, 0], B: [0, Math.sign(x2 || 1) * c] };
}

const QUADRANTS = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
const fmt = (v) => (Math.abs(v) < 5e-5 ? '0' : v.toFixed(2));
const fmt4 = (v) => (Math.abs(v) < 5e-5 ? '0' : v.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''));

export function mount(root, { mode = 'full', reduceMotion = false } = {}) {
  const thumb = mode === 'thumb';
  const st = {
    c: 0.8, lam: 0.6, yaw: 4.3, pitch: 0.5, width: 0, height: 0, colors: palette(root), auto: !thumb && !reduceMotion,
  };

  let legend = null;
  if (!thumb) {
    legend = document.createElement('div');
    legend.className = 'viz-legend';
    legend.innerHTML = '<span class="lg-item"><span class="lg-line lg-ink"></span><span class="lg-f"></span></span>'
      + '<span class="lg-item"><span class="lg-line"></span><span class="lg-env"></span></span>'
      + '<span class="lg-item"><span class="lg-dash lg-ochre"></span><span class="lg-fro"></span></span>';
    setMath(legend.querySelector('.lg-f'), ['graph of ', { tex: 'f' }, ', finite only at rank ', { tex: '\\le 1' }]);
    setMath(legend.querySelector('.lg-env'), ['convex envelope of ', { tex: 'f' }]);
    setMath(legend.querySelector('.lg-fro'), [{ tex: '\\norm{X}_F^2' }]);
    root.appendChild(legend);
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null; let outs = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const slider = (key, tex, min, max, step) => {
      const l = document.createElement('label');
      l.className = 'viz-range';
      const name = document.createElement('span');
      name.className = 'viz-group-label';
      setMath(name, tex);
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(st[key]) });
      const out = document.createElement('output');
      input.addEventListener('input', () => { st[key] = Number(input.value); st.auto = false; draw(); });
      l.append(name, input, out);
      controls.appendChild(l);
      return out;
    };
    outs = {
      c: slider('c', ['Size ', { tex: 'c' }, ' of ', { tex: 'A' }, ' and ', { tex: 'B' }], 0.1, 1, 0.01),
      lam: slider('lam', ['Weight ', { tex: '\\lambda' }, ' of ', { tex: 'A' }], 0, 1, 0.01),
    };
    const hint = document.createElement('span');
    hint.textContent = 'Drag to rotate.';
    controls.appendChild(hint);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  // ------------------------------------------------------------ projection
  const AX = 1.22; // drawn length of the coordinate axes
  function view() {
    const W = st.width; const H = st.height;
    const cp = Math.cos(st.pitch); const sp = Math.sin(st.pitch);
    const top = thumb ? 6 : 18; const bottom = thumb ? 6 : 14;
    const sW = (W / 2 - (thumb ? 6 : 24)) / AX;
    const sH = (H - top - bottom) / (1.08 * cp + 2 * AX * sp);
    const s = Math.min(sW, sH);
    return { cx: W / 2, cy: top + s * (1.08 * cp + AX * sp), s, cp, sp };
  }
  function project(p, v) {
    const cy = Math.cos(st.yaw); const sy = Math.sin(st.yaw);
    const u = cy * p[0] - sy * p[1];
    const d0 = sy * p[0] + cy * p[1];                // away from the viewer
    const up = p[2] * v.cp + d0 * v.sp;
    return { x: v.cx + v.s * u, y: v.cy - v.s * up, d: d0 * v.cp - p[2] * v.sp };
  }

  // ------------------------------------------------------------ drawing
  function draw() {
    if (!st.width) return;
    const c = st.colors;
    const W = st.width; const H = st.height;
    const ctx = sizeCanvas(canvas, W, H);
    ctx.clearRect(0, 0, W, H);
    const v = view();
    const P = (p) => project(p, v);
    const items = [];   // painter's algorithm: {d, draw}
    const BIAS = 0.004; // lines on a face are drawn over it

    // the envelope: four ruled faces z = (|x1| + |x2|)^2 over the unit diamond
    const NC = thumb ? 10 : 16; const NL = thumb ? 6 : 10;
    const light = [-0.35, -0.55, 0.76];
    for (const [s1, s2] of QUADRANTS) {
      for (let i = 0; i < NC; i++) {
        for (let j = 0; j < NL; j++) {
          const pts = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => {
            const cc = a / NC; const lam = b / NL;
            const [x1, x2] = chordPoint(cc, lam, s1, s2);
            return [x1, x2, cc * cc];
          });
          const e1 = pts[1].map((q, k) => q - pts[0][k]); const e2 = pts[3].map((q, k) => q - pts[0][k]);
          let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          const ln = Math.hypot(...n) || 1; n = n.map((q) => q / ln);
          const shade = Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
          const q = pts.map(P);
          const d = (q[0].d + q[1].d + q[2].d + q[3].d) / 4;
          items.push({ d, draw: () => {
            ctx.fillStyle = rgba(c.plus, 0.035 + 0.075 * shade);
            ctx.beginPath(); q.forEach((r, k) => (k ? ctx.lineTo(r.x, r.y) : ctx.moveTo(r.x, r.y))); ctx.closePath(); ctx.fill();
          } });
        }
      }
    }

    // polylines split into segments, each sorted by its own depth
    const polyline = (pts, style, bias = BIAS) => {
      const q = pts.map(P);
      for (let k = 1; k < q.length; k++) {
        const a = q[k - 1]; const b = q[k];
        items.push({ d: (a.d + b.d) / 2 - bias, draw: () => {
          ctx.strokeStyle = style.color; ctx.lineWidth = style.width; ctx.setLineDash(style.dash || []);
          ctx.globalAlpha = style.alpha ?? 1;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
        } });
      }
    };
    const chordPts = (cc, s1, s2, sag, n = 16) => {
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const lam = k / n; const [x1, x2] = chordPoint(cc, lam, s1, s2);
        pts.push([x1, x2, sag ? frob2(x1, x2) : cc * cc]);
      }
      return pts;
    };

    // coordinate axes in the plane of the matrices, and the value axis
    polyline([[-AX, 0, 0], [AX, 0, 0]], { color: c.ink3, width: 1 }, 0);
    polyline([[0, -AX, 0], [0, AX, 0]], { color: c.ink3, width: 1 }, 0);

    // rulings of the envelope and the squared Frobenius norm below them
    const levels = thumb ? 4 : 6;
    for (const [s1, s2] of QUADRANTS) {
      for (let k = 1; k <= levels; k++) {
        const cc = k / levels;
        polyline(chordPts(cc, s1, s2, false, 2), { color: c.plus, width: k === levels ? 1.4 : 1, alpha: k === levels ? 0.8 : 0.45 });
      }
    }

    // the graph of f: two parabolas over the axes
    const NP = 48;
    for (const axis of [0, 1]) {
      const pts = [];
      for (let k = 0; k <= NP; k++) {
        const t = -1 + (2 * k) / NP; const p = [0, 0, t * t]; p[axis] = t; pts.push(p);
      }
      polyline(pts, { color: c.ink, width: thumb ? 1.8 : 2.4 }, 2 * BIAS);
    }

    // the chosen X on its chord
    const [x1, x2] = chordPoint(st.c, st.lam);
    const A = [st.c, 0, st.c * st.c]; const B = [0, st.c, st.c * st.c];
    const Xe = [x1, x2, st.c * st.c]; const Xf = [x1, x2, frob2(x1, x2)];
    const marks = [];
    if (!thumb) {
      polyline(chordPts(st.c, 1, 1, false, 2), { color: c.plus, width: 2.6 }, 3 * BIAS);
      polyline(chordPts(st.c, 1, 1, true, 32), { color: c.minus, width: 2, dash: [5, 3] }, 3 * BIAS);
      polyline([[st.c, 0, 0], [0, st.c, 0]], { color: c.ink3, width: 1, dash: [4, 3] }, 3 * BIAS);
      polyline([[x1, x2, 0], Xf], { color: c.ink3, width: 1, dash: [1.5, 2.5] }, 3 * BIAS);
      polyline([Xf, Xe], { color: c.ink2, width: 1.2 }, 3 * BIAS);
      const dot = (p, fill, stroke, r) => {
        const q = P(p); marks.push(q);
        items.push({ d: q.d - 5 * BIAS, draw: () => {
          ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
          if (fill) { ctx.fillStyle = fill; ctx.fill(); }
          ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke();
        } });
        return q;
      };
      dot([x1, x2, 0], c.ink3, c.paper, 3);
      dot(A, c.ink, c.paper, 4.5);
      dot(B, c.ink, c.paper, 4.5);
      dot(Xf, c.paper, c.minus, 4.2);
      dot(Xe, c.plus, c.paper, 5.2);
    }

    items.sort((a, b) => b.d - a.d);
    for (const it of items) it.draw();

    if (labels) {
      labels.begin();
      const put = (key, tex, p, dx, dy, opts) => { const q = P(p); labels.put(key, tex, q.x + dx, q.y + dy, opts); };
      const lab = { size: 15, color: c.ink2 };
      for (const [key, tex, p] of [['x1', 'x_1', [AX, 0, 0]], ['x2', 'x_2', [0, AX, 0]]]) {
        const q = P(p); const o = P([0, 0, 0]); const dx = q.x - o.x; const dy = q.y - o.y; const l = Math.hypot(dx, dy) || 1;
        labels.put(key, tex, q.x + (12 * dx) / l, q.y + (12 * dy) / l, { ax: 0.5, ay: 0.5, ...lab });
      }
      const qa = P(A); const qb = P(B); const qx = P(Xe);
      const side = (q) => (q.x >= v.cx ? { dx: 9, ax: 0 } : { dx: -9, ax: 1 });
      const sa = side(qa); const sb = side(qb);
      // below and outside the dot: the parabola leaves A and B upwards
      labels.put('A', 'A', qa.x + sa.dx, qa.y + 4, { ax: sa.ax, ay: 0, size: 15, color: c.ink });
      labels.put('B', 'B', qb.x + sb.dx, qb.y + 4, { ax: sb.ax, ay: 0, size: 15, color: c.ink });
      labels.put('X', 'X', qx.x, qx.y - 10, { ax: 0.5, ay: 1, size: 15, color: c.plus });
      labels.end();
    }

    // text
    const fro = frob2(x1, x2); const env = st.c * st.c;
    canvas.setAttribute('aria-label', 'For diagonal two-by-two matrices and rank bound one, the graph of f is two parabolas over the axes. '
      + 'Its convex envelope, the squared sum of the absolute diagonal entries, is the surface of horizontal chords between them; '
      + `the squared Frobenius norm sags below each chord. Marked: X = diag(${fmt(x1)}, ${fmt(x2)}) on the chord at height ${fmt4(env)}.`);
    if (!status) return;
    setMath(outs.c, `c = ${st.c.toFixed(2)}`);
    setMath(outs.lam, `\\lambda = ${st.lam.toFixed(2)}`);
    const l1 = st.lam.toFixed(2); const l2 = (1 - st.lam).toFixed(2); const cs = st.c.toFixed(2);
    if (st.lam === 0 || st.lam === 1) {
      setMath(status, [{ tex: `X = ${st.lam === 1 ? 'A' : 'B'} = \\diag(${fmt(x1)}, ${fmt(x2)})` },
        ' has rank one: there the convex envelope equals ', { tex: `f(X) = \\norm{X}_F^2 = ${fmt4(env)}` }, '.']);
    } else {
      setMath(status, [{ tex: `X = ${l1} A + ${l2} B = \\diag(${fmt(x1)}, ${fmt(x2)})` }, ' has rank two, so ', { tex: 'f(X) = \\infty' },
        '. With ', { tex: `A = \\diag(${cs}, 0)` }, ' and ', { tex: `B = \\diag(0, ${cs})` }, ' of rank one, every convex function below ',
        { tex: 'f' }, ' is at most ', { tex: `${l1}\\, f(A) + ${l2}\\, f(B) = ${fmt4(env)}` }, ' at ', { tex: 'X' },
        ', and the envelope attains it: ', { tex: `(\\lvert x_1\\rvert + \\lvert x_2\\rvert)^2 = ${fmt4(env)}` },
        '. The squared Frobenius norm is only ', { tex: `\\norm{X}_F^2 = ${fmt4(fro)}` }, '.']);
    }
  }

  // ------------------------------------------------------------ motion and rotation
  let raf = 0; let visible = false; let last = 0; let dragging = false;
  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (st.auto && !dragging) st.yaw += dt * 0.16;
    draw();
    if (visible && st.auto) raf = requestAnimationFrame(frame);
  }
  function kick() { last = 0; if (!raf && st.auto) raf = requestAnimationFrame(frame); }
  onVisible(root, (vis) => { visible = vis; if (vis) kick(); });

  if (!thumb) {
    canvas.style.touchAction = 'pan-y';
    canvas.style.cursor = 'grab';
    canvas.tabIndex = 0;
    let x0 = 0; let y0 = 0;
    canvas.addEventListener('pointerdown', (ev) => {
      dragging = true; st.auto = false; x0 = ev.clientX; y0 = ev.clientY;
      canvas.setPointerCapture(ev.pointerId); canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      st.yaw += (ev.clientX - x0) * 0.01;
      st.pitch = Math.max(0.12, Math.min(1.3, st.pitch + (ev.clientY - y0) * 0.005));
      x0 = ev.clientX; y0 = ev.clientY;
      draw();
    });
    const end = () => { dragging = false; canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('keydown', (ev) => {
      const step = 0.12;
      if (ev.key === 'ArrowLeft') st.yaw -= step;
      else if (ev.key === 'ArrowRight') st.yaw += step;
      else if (ev.key === 'ArrowUp') st.pitch = Math.max(0.12, st.pitch - step);
      else if (ev.key === 'ArrowDown') st.pitch = Math.min(1.3, st.pitch + step);
      else return;
      ev.preventDefault(); st.auto = false; draw();
    });
  }

  function resize(w) {
    st.width = w;
    st.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55)))
      : w < 600 ? Math.round(Math.min(420, Math.max(300, w * 0.95))) : Math.round(Math.min(440, Math.max(340, w * 0.5)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { st.colors = palette(root); draw(); });
  resize(root.clientWidth);
}
