// The convex envelope of a non-convex function of one variable,
//   g(x) = x^4 - 2 x^2 + 0.4 x,
// seen through its convex conjugate g*(m) = sup_x m x - g(x).
//
// g has two wells; its tangent at x = -1 and at x = 1 is the same line, of slope 0.4
// (g'(+-1) = 0.4 and g(1) - g(-1) = 0.8), and g is convex for |x| >= 1/sqrt(3). So its
// convex envelope, the largest convex function below g, is
//   g**(x) = g(x) for |x| >= 1,   g**(x) = -1 + 0.4 x for |x| <= 1   (the chord).
//
// Top panel: for a slope m, the highest line of slope m below g is y = m x - g*(m); it
// crosses x = 0 at -g*(m), and the supremum of these lines over m is g** = (g*)*.
// Bottom panel: the gaps g(x) - m x + g*(m) and g**(x) - m x + g*(m) between each
// function and that line. Both are >= 0 and vanish where the line touches, so the
// touching point minimizes g(x) - m x and the convex g**(x) - m x alike. Only at the
// chord's slope, m = 0.4, does the gap of g** vanish on more than the touching points
// (on the whole chord), where g > g**.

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
    if (d0 < 0 && d1 >= 0) {             // the derivative crosses from - to +: a local minimum
      let lo = x0; let hi = x1;
      for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (d(mid) < 0) lo = mid; else hi = mid; }
      const x = (lo + hi) / 2;
      out.push({ x, h: g(x) - m * x });
    }
    x0 = x1; d0 = d1;
  }
  return out;
}

/** The conjugate g*(m) = sup_x m x - g(x), and where the line y = m x - g*(m) touches g. */
export function support(m) {
  const mins = localMinima(m);
  const b = Math.min(...mins.map((p) => p.h));
  const touch = mins.filter((p) => p.h - b < 1e-9).map((p) => p.x);
  return { b, conj: -b, touch, tie: touch.length > 1 };
}
export const conjugate = (m) => support(m).conj;

const fmt = (v) => {
  const s = v.toFixed(2);
  return s === '-0.00' ? '0.00' : s;
};
const fmtTick = (v) => (Math.abs(v) < 1e-9 ? '0' : (Number.isInteger(v) ? String(v) : v.toFixed(1)).replace('-', '−'));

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
    setMath(legend.querySelector('.lg-l'), ['highest line of slope ', { tex: 'm' }, ' below ', { tex: 'g' }, ': ', { tex: 'y = mx - g^*(m)' }]);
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

    const sp = support(st.m);
    const line = (x) => st.m * x - sp.conj;
    const left = thumb ? 6 : 46; const right = W - (thumb ? 6 : 14);
    const X = (x) => left + ((x - XMIN) / (XMAX - XMIN)) * (right - left);
    // two panels on a shared x-axis: the functions above, their gaps to the line below
    const gapH = thumb ? 0 : Math.round((H - 12 - 34 - 22) * 0.38);
    const top1 = thumb ? 6 : 12; const bot1 = thumb ? H - 6 : H - 34 - 22 - gapH;
    const top2 = bot1 + 22; const bot2 = H - 34;
    const panel = (top, bottom, ymin, ymax) => (y) => bottom - ((y - ymin) / (ymax - ymin)) * (bottom - top);
    const Y1 = panel(top1, bot1, -1.75, 1.75);
    const Y2 = panel(top2, bot2, -0.15, 1.6);

    const grid = (Y, top, bottom, ys, zeroColor, xTicks) => {
      ctx.lineWidth = 1;
      for (const y of ys) {
        ctx.strokeStyle = Math.abs(y) < 1e-9 ? zeroColor : c.rule;
        ctx.beginPath(); ctx.moveTo(left, Math.round(Y(y)) + 0.5); ctx.lineTo(right, Math.round(Y(y)) + 0.5); ctx.stroke();
      }
      ctx.strokeStyle = c.ink3;
      ctx.beginPath(); ctx.moveTo(Math.round(X(0)) + 0.5, top); ctx.lineTo(Math.round(X(0)) + 0.5, bottom); ctx.stroke();
      if (thumb) return;
      ctx.fillStyle = c.ink3; ctx.font = `13px ${SERIF}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (const y of ys) ctx.fillText(fmtTick(y), left - 7, Y(y));
      if (xTicks) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        for (let x = -1.5; x <= 1.51; x += 0.5) ctx.fillText(fmtTick(x), X(x), bottom + 6);
      }
    };
    const clip = (top, bottom) => { ctx.save(); ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip(); };
    const path = (fn, Y, x0, x1, n = 400) => {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n; const p = [X(x), Y(fn(x))]; if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
    };
    // the region between the graphs of a and b over the chord, which both panels share
    const gapShade = (a, b, Y) => {
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) { const x = -1 + (2 * i) / 200; const p = [X(x), Y(a(x))]; if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
      for (let i = 200; i >= 0; i--) { const x = -1 + (2 * i) / 200; ctx.lineTo(X(x), Y(b(x))); }
      ctx.closePath(); ctx.fillStyle = rgba(c.plus, 0.15); ctx.fill();
    };
    const pair = (a, b, Y) => {   // the envelope drawn wider, so it shows as a blue edge where it coincides with g
      path(b, Y, XMIN, XMAX, 600); ctx.strokeStyle = c.plus; ctx.lineWidth = thumb ? 3.5 : 5; ctx.lineJoin = 'round'; ctx.stroke();
      path(a, Y, XMIN, XMAX, 600); ctx.strokeStyle = c.ink; ctx.lineWidth = thumb ? 1.6 : 2; ctx.stroke();
    };
    const dashed = (fn, Y) => {
      ctx.strokeStyle = c.minus; ctx.lineWidth = 2; ctx.setLineDash([7, 4]);
      ctx.beginPath(); ctx.moveTo(X(XMIN), Y(fn(XMIN))); ctx.lineTo(X(XMAX), Y(fn(XMAX))); ctx.stroke(); ctx.setLineDash([]);
    };
    const dot = (x, y, fill, r = 5.5) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c.paper; ctx.stroke();
    };

    // ---------------------------------------------------------------- top: g, g** and the line
    grid(Y1, top1, bot1, [-1.5, -1, -0.5, 0, 0.5, 1, 1.5], c.ink3, thumb);
    clip(top1, bot1);
    gapShade(g, envelope, Y1);
    pair(g, envelope, Y1);
    if (!thumb) dashed(line, Y1);
    ctx.restore();

    if (thumb) return;
    // the line crosses x = 0 at -g*(m)
    const y0 = -sp.conj; const inView = y0 >= -1.75 && y0 <= 1.75;
    if (inView) {
      ctx.beginPath(); ctx.arc(X(0), Y1(y0), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = c.paper; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c.minus; ctx.stroke();
      labels.put('conj', '-g^*(m)', X(0) + 8, Y1(y0) + (st.m >= 0 ? 4 : -4), { ax: 0, ay: st.m >= 0 ? 0 : 1, size: 14, color: c.ink2 });
    }
    for (const x of sp.touch) dot(X(x), Y1(g(x)), c.minus);
    labels.put('g', 'g', X(1.45) - 9, Y1(g(1.45)), { ax: 1, ay: 0.5, size: 16, color: c.ink });
    labels.put('env', 'g^{**}', X(0.55), Y1(envelope(0.55)) + 6, { ax: 0.5, ay: 0, size: 15, color: c.plus });

    // ---------------------------------------------------------------- bottom: the gaps to the line
    const ga = (x) => g(x) - line(x); const gb = (x) => envelope(x) - line(x);
    grid(Y2, top2, bot2, [0, 0.5, 1, 1.5], c.rule, true);
    clip(top2, bot2);
    gapShade(ga, gb, Y2);
    pair(ga, gb, Y2);
    dashed(() => 0, Y2);         // the line itself, now horizontal
    ctx.restore();
    for (const x of sp.touch) {
      ctx.strokeStyle = c.ink3; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(X(x), Y1(g(x)) + 6); ctx.lineTo(X(x), bot1);           // not across the label strip
      ctx.moveTo(X(x), top2); ctx.lineTo(X(x), Y2(0) - 6); ctx.stroke(); ctx.setLineDash([]);
      dot(X(x), Y2(0), c.minus);
    }
    if (sp.tie) {   // the gap of g** vanishes on the whole chord
      ctx.strokeStyle = c.plus; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(X(-1), Y2(0)); ctx.lineTo(X(1), Y2(0)); ctx.stroke(); ctx.lineCap = 'butt';
      for (const x of sp.touch) dot(X(x), Y2(0), c.minus);
    }
    labels.put('gaps', ['gap down to the dashed line'], left + 2, top2 - 4, { ax: 0, ay: 1, cls: 'ui', size: 12, color: c.ink3 });
    labels.put('x', 'x', right, bot2 + 22, { ax: 1, ay: 0.5, size: 15, color: c.ink2 });
    labels.end();

    const touchText = sp.touch.map(fmt).join(' and x = ');
    canvas.setAttribute('aria-label', 'Top: the non-convex function g(x) = x^4 - 2x^2 + 0.4x with two wells, its convex envelope, '
      + 'equal to g for |x| >= 1 and to the chord -1 + 0.4x in between, and the dashed line y = mx - g*(m) '
      + `for m = ${fmt(st.m)}, which touches g at x = ${touchText}. Bottom: the vertical gaps from g and from its envelope `
      + 'down to the dashed line; both are zero where the line touches and positive elsewhere.');
    setMath(out, `m = ${fmt(st.m)}`);
    const mx = st.m === 0 ? '' : ` ${st.m < 0 ? '+' : '-'} ${fmt(Math.abs(st.m))}\\,x`;
    if (sp.tie) {
      setMath(status, ['At ', { tex: `m = ${fmt(st.m)}` }, ', the slope of the chord, ', { tex: `g^*(m) = ${fmt(sp.conj)}` },
        ' and the dashed line is the chord itself. The gap of ', { tex: 'g^{**}' }, ' vanishes on all of ', { tex: '[-1, 1]' },
        ', the gap of ', { tex: 'g' }, ' only at ', { tex: 'x = \\pm 1' }, ': every point of the chord minimizes the convex ',
        { tex: `g^{**}(x)${mx}` }, ', but only its ends minimize ', { tex: `g(x)${mx}` }, '.']);
    } else {
      const x = sp.touch[0];
      setMath(status, [{ tex: `g^*(m) = \\sup_x\\, mx - g(x) = ${fmt(sp.conj)}` }, ' at ', { tex: `m = ${fmt(st.m)}` },
        ', attained at ', { tex: `x = ${fmt(x)}` }, ', where the dashed line touches ', { tex: 'g' }, ' and ', { tex: 'g = g^{**}' },
        '. Both gaps vanish there and are positive elsewhere, so ', { tex: `x = ${fmt(x)}` }, ' minimizes ', { tex: `g(x)${mx}` },
        ' and the convex ', { tex: `g^{**}(x)${mx}` }, ' alike.']);
    }
  }

  function resize(w) {
    st.width = w;
    st.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(560, Math.max(420, w * 0.6)));
    draw();
  }
  onResize(root, resize);
  onThemeChange(() => { st.colors = palette(root); draw(); });
  resize(root.clientWidth);
}
