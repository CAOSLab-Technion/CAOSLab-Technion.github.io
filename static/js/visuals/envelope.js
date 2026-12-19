// The convex envelope of a non-convex function of one variable,
//   g(x) = x^4 - 2 x^2 + 0.4 x,
// and why a convex relaxation can still solve a non-convex problem.
//
// g has two wells; its tangent at x = -1 and at x = 1 is the same line, of slope 0.4
// (g'(+-1) = 0.4 and g(1) - g(-1) = 0.8), and g is convex for |x| >= 1/sqrt(3). So its
// convex envelope, the largest convex function below g, is
//   g**(x) = g(x) for |x| >= 1,   g**(x) = -1 + 0.4 x for |x| <= 1   (the chord).
// g** is also the supremum of the affine functions below g. The highest line of slope m
// below g touches g at the minimizers of g(x) - m x, and these also minimize the convex
// problem g**(x) - m x: wherever that minimizer has g(x) = g**(x), it solves the
// non-convex problem. Only at the chord's slope, m = 0.4, does the convex problem have
// other minimizers (the whole chord), of which only the two ends minimize g(x) - m x.

import {
  SERIF, palette, rgba, sizeCanvas, onResize, onThemeChange, LabelLayer, setMath,
} from './_common.js';

export const g = (x) => x ** 4 - 2 * x * x + 0.4 * x;
export const CHORD = { a: -1, b: 1, slope: 0.4 };
export const envelope = (x) => (Math.abs(x) >= 1 ? g(x) : -1 + 0.4 * x);

const XMIN = -1.55; const XMAX = 1.55;
const SLOPE_MIN = -4; const SLOPE_MAX = 4;
const SNAP = 0.03; // the slider snaps to the chord's slope within this distance

/** Local minima of g(x) - m x in [XMIN, XMAX]: roots of 4x^3 - 4x + 0.4 - m with g'' > 0. */
function localMinima(m) {
  const d = (x) => 4 * x ** 3 - 4 * x + 0.4 - m;
  const out = [];
  const N = 400;
  let x0 = XMIN - 0.05; let d0 = d(x0);
  for (let i = 1; i <= N; i++) {
    const x1 = XMIN - 0.05 + ((XMAX - XMIN + 0.1) * i) / N; const d1 = d(x1);
    if (d0 < 0 && d1 >= 0) {             // h' crosses from - to +: a local minimum
      let lo = x0; let hi = x1;
      for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (d(mid) < 0) lo = mid; else hi = mid; }
      const x = (lo + hi) / 2;
      out.push({ x, h: g(x) - m * x });
    }
    x0 = x1; d0 = d1;
  }
  return out;
}

/** The highest line y = m x + b below g, and where it touches g. */
export function support(m) {
  const mins = localMinima(m);
  const b = Math.min(...mins.map((p) => p.h));
  const touch = mins.filter((p) => p.h - b < 1e-9).map((p) => p.x);
  return { b, touch, tie: touch.length > 1 };
}

const fmt = (v) => {
  const s = v.toFixed(2);
  return s === '-0.00' ? '0.00' : s;
};

export function mount(root, { mode = 'full' } = {}) {
  const thumb = mode === 'thumb';
  const st = { m: 0, width: 0, height: 0, colors: palette(root) };

  if (!thumb) {
    const legend = document.createElement('div');
    legend.className = 'viz-legend';
    legend.innerHTML = '<span class="lg-item"><span class="lg-line lg-ink"></span><span class="lg-g"></span></span>'
      + '<span class="lg-item"><span class="lg-line"></span><span class="lg-env"></span></span>'
      + '<span class="lg-item"><span class="lg-gap"></span><span class="lg-gp"></span></span>'
      + '<span class="lg-item"><span class="lg-dash lg-ochre"></span><span class="lg-l"></span></span>';
    setMath(legend.querySelector('.lg-g'), ['non-convex function ', { tex: 'g' }]);
    setMath(legend.querySelector('.lg-env'), ['convex envelope ', { tex: 'g^{**}' }]);
    setMath(legend.querySelector('.lg-gp'), ['where ', { tex: 'g^{**} < g' }]);
    setMath(legend.querySelector('.lg-l'), ['highest line of slope ', { tex: 'm' }, ' below ', { tex: 'g' }]);
    root.appendChild(legend);
  }
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  root.appendChild(canvas);
  const labels = thumb ? null : new LabelLayer(canvas);

  let status = null; let out = null; let input = null;
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const l = document.createElement('label');
    l.className = 'viz-range';
    const name = document.createElement('span');
    name.className = 'viz-group-label';
    setMath(name, ['Slope ', { tex: 'm' }]);
    input = document.createElement('input');
    Object.assign(input, { type: 'range', min: String(SLOPE_MIN), max: String(SLOPE_MAX), step: '0.01', value: String(st.m) });
    out = document.createElement('output');
    input.addEventListener('input', () => {
      let m = Number(input.value);
      if (Math.abs(m - CHORD.slope) < SNAP) m = CHORD.slope;
      st.m = m; draw();
    });
    l.append(name, input, out);
    const chord = document.createElement('button');
    chord.type = 'button';
    chord.className = 'viz-btn';
    chord.textContent = 'Slope of the chord';
    chord.addEventListener('click', () => { st.m = CHORD.slope; input.value = String(CHORD.slope); draw(); });
    controls.append(l, chord);
    root.appendChild(controls);
    status = document.createElement('p');
    status.className = 'viz-status';
    status.setAttribute('aria-live', 'polite');
    root.appendChild(status);
  }

  function draw() {
    if (!st.width) return;
    const c = st.colors;
    const W = st.width; const H = st.height;
    const ctx = sizeCanvas(canvas, W, H);
    ctx.clearRect(0, 0, W, H);
    if (labels) labels.begin();

    const left = thumb ? 6 : 46; const right = W - (thumb ? 6 : 14);
    const top = thumb ? 6 : 12; const bottom = H - (thumb ? 6 : 34);
    const YMIN = -1.75; const YMAX = 1.75;
    const X = (x) => left + ((x - XMIN) / (XMAX - XMIN)) * (right - left);
    const Y = (y) => bottom - ((y - YMIN) / (YMAX - YMIN)) * (bottom - top);

    // grid and axes
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.rule;
    for (let y = -1.5; y <= 1.51; y += 0.5) {
      if (Math.abs(y) < 1e-9) continue;
      ctx.beginPath(); ctx.moveTo(left, Math.round(Y(y)) + 0.5); ctx.lineTo(right, Math.round(Y(y)) + 0.5); ctx.stroke();
    }
    ctx.strokeStyle = c.ink3;
    ctx.beginPath(); ctx.moveTo(left, Math.round(Y(0)) + 0.5); ctx.lineTo(right, Math.round(Y(0)) + 0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(Math.round(X(0)) + 0.5, top); ctx.lineTo(Math.round(X(0)) + 0.5, bottom); ctx.stroke();
    if (!thumb) {
      ctx.fillStyle = c.ink3; ctx.font = `13px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let x = -1.5; x <= 1.51; x += 0.5) ctx.fillText(fmtTick(x), X(x), bottom + 6);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let y = -1.5; y <= 1.51; y += 0.5) ctx.fillText(fmtTick(y), left - 7, Y(y));
      labels.put('x', 'x', right, bottom + 22, { ax: 1, ay: 0.5, size: 15, color: c.ink2 });
    }

    const clip = () => { ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip(); };
    const curve = (fn, x0, x1, n = 300) => {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n; const p = [X(x), Y(fn(x))]; if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
    };

    clip();
    // the gap between g and its envelope, over the chord
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) { const x = -1 + (2 * i) / 200; const p = [X(x), Y(g(x))]; if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
    ctx.lineTo(X(1), Y(envelope(1))); ctx.lineTo(X(-1), Y(envelope(-1))); ctx.closePath();
    ctx.fillStyle = rgba(c.plus, 0.15); ctx.fill();
    // envelope (drawn wider, so it shows as a blue edge where it coincides with g)
    curve(envelope, XMIN, XMAX, 600);
    ctx.strokeStyle = c.plus; ctx.lineWidth = thumb ? 3.5 : 5; ctx.lineJoin = 'round'; ctx.stroke();
    // g
    curve(g, XMIN, XMAX, 600);
    ctx.strokeStyle = c.ink; ctx.lineWidth = thumb ? 1.6 : 2; ctx.stroke();

    // the highest line of slope m below g
    const sp = support(st.m);
    if (!thumb) {
      ctx.strokeStyle = c.minus; ctx.lineWidth = 2; ctx.setLineDash([7, 4]);
      ctx.beginPath(); ctx.moveTo(X(XMIN), Y(st.m * XMIN + sp.b)); ctx.lineTo(X(XMAX), Y(st.m * XMAX + sp.b)); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    if (!thumb) {
      for (const x of sp.touch) {
        ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(X(x), Y(g(x))); ctx.lineTo(X(x), bottom); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(X(x), Y(g(x)), 5.5, 0, Math.PI * 2);
        ctx.fillStyle = c.minus; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c.paper; ctx.stroke();
      }
      // direct labels
      labels.put('g', 'g', X(1.45) - 9, Y(g(1.45)), { ax: 1, ay: 0.5, size: 16, color: c.ink });
      labels.put('env', 'g^{**}', X(0.12), Y(envelope(0.12)) + 6, { ax: 0.5, ay: 0, size: 15, color: c.plus });
      labels.end();
    }

    canvas.setAttribute('aria-label', 'The non-convex function g(x) = x^4 - 2x^2 + 0.4x with two wells, and its convex envelope, '
      + 'which equals g for |x| >= 1 and is the straight chord -1 + 0.4x between x = -1 and x = 1. '
      + `A dashed line of slope ${fmt(st.m)} lies below g and touches it at x = ${sp.touch.map(fmt).join(' and x = ')}.`);
    if (!status) return;
    setMath(out, `m = ${fmt(st.m)}`);
    if (sp.tie) {
      setMath(status, ['At ', { tex: `m = ${fmt(st.m)}` }, ', the slope of the chord, the line lies on the chord: every ',
        { tex: 'x' }, ' between ', { tex: '-1' }, ' and ', { tex: '1' }, ' minimizes the convex problem ', { tex: `g^{**}(x) - ${fmt(st.m)}\\,x` },
        ', but only the ends ', { tex: 'x = \\pm 1' }, ' minimize ', { tex: `g(x) - ${fmt(st.m)}\\,x` },
        '. In between, ', { tex: 'g(x) > g^{**}(x)' }, ': this tie is the only case in which the certificate can fail.']);
    } else {
      const x = sp.touch[0]; const mx = st.m === 0 ? '' : ` ${st.m < 0 ? '+' : '-'} ${fmt(Math.abs(st.m))}\\,x`;
      setMath(status, ['The line touches ', { tex: 'g' }, ' at ', { tex: `x = ${fmt(x)}` }, ', where ', { tex: 'g' },
        ' and its envelope agree. So ', { tex: `x = ${fmt(x)}` }, ' minimizes both the convex ', { tex: `g^{**}(x)${mx}` },
        ' and the non-convex ', { tex: `g(x)${mx}` }, ', and ', { tex: `g(x) = g^{**}(x)` }, ' certifies this.']);
    }
  }

  function resize(w) {
    st.width = w;
    st.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(380, Math.max(260, w * 0.45)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { st.colors = palette(root); draw(); });
  resize(root.clientWidth);
}

function fmtTick(v) {
  if (Math.abs(v) < 1e-9) return '0';
  return (Number.isInteger(v) ? String(v) : v.toFixed(1)).replace('-', '−');
}
