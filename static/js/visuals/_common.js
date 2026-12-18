// Shared helpers for the interactive figures.

export const SANS = '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif';
export const SERIF = '"CMU Serif", Georgia, serif';

export function cssVar(el, name, fallback) {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}

export function palette(el) {
  return {
    paper: cssVar(el, '--paper', '#ffffff'),
    paper2: cssVar(el, '--paper-2', '#f3f5f9'),
    paper3: cssVar(el, '--paper-3', '#e7ebf2'),
    ink: cssVar(el, '--ink', '#1a2238'),
    ink2: cssVar(el, '--ink-2', '#4f5870'),
    ink3: cssVar(el, '--ink-3', '#747c93'),
    rule: cssVar(el, '--rule', '#dde2eb'),
    ruleStrong: cssVar(el, '--rule-strong', '#c3cad8'),
    plus: cssVar(el, '--plus', '#2457c5'),
    minus: cssVar(el, '--minus', '#b97a0f'),
    accent: cssVar(el, '--accent', '#2457c5'),
    ball: cssVar(el, '--ball', '#d9e3f7'),
  };
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Size a canvas for crisp drawing; returns a 2D context in CSS pixels. */
export function sizeCanvas(canvas, width, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export function onResize(el, cb) {
  let w = 0;
  const ro = new ResizeObserver(() => {
    const nw = el.clientWidth;
    if (nw !== w) { w = nw; cb(nw); }
  });
  ro.observe(el);
  return ro;
}

export function onThemeChange(cb) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', cb);
  new MutationObserver(cb).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

/** True if the page currently has a dark background. */
export function isDark(el) {
  const [r, g, b] = hexToRgb(cssVar(el, '--paper', '#ffffff'));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

/** Calls cb(true/false) when the element enters/leaves the viewport. */
export function onVisible(el, cb) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) cb(e.isIntersecting);
  });
  io.observe(el);
  return io;
}

/** A labelled group of toggle buttons. options: [{value, label}] */
export function buttonGroup(label, options, current, onChange) {
  const g = document.createElement('div');
  g.className = 'viz-group';
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', label);
  const l = document.createElement('span');
  l.className = 'viz-group-label';
  l.textContent = label;
  g.appendChild(l);
  const buttons = options.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'viz-btn';
    b.textContent = o.label;
    b.dataset.value = o.value;
    b.setAttribute('aria-pressed', String(o.value === current));
    b.addEventListener('click', () => {
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onChange(o.value);
    });
    g.appendChild(b);
    return b;
  });
  g.set = (value) => buttons.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.value === String(value))));
  return g;
}

/** Number of sign changes of v, zeros (|v| <= eps) ignored, and where they occur. */
export function signChanges(v, eps = 0) {
  let last = 0;
  let lastIdx = -1;
  let count = 0;
  const where = [];
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    if (Math.abs(x) <= eps) continue;
    const s = x > 0 ? 1 : -1;
    if (last !== 0 && s !== last) {
      count += 1;
      // linear interpolation of the zero crossing between lastIdx and i
      const a = v[lastIdx];
      const t = lastIdx === i - 1 ? a / (a - x) : 0.5;
      where.push(lastIdx + t * (i - lastIdx));
    }
    last = s;
    lastIdx = i;
  }
  return { count, where };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- LaTeX in figures
// Math in figure labels and status lines is typeset by MathJax, which the page
// loads, so it matches the equations in the text.  Until MathJax is ready (or if
// it cannot load) a plain-text version is shown in the serif font.
//
// parts: a TeX string, or an array of plain strings, {tex, alt} and {text, cls}.

let MJ = null;
const texCache = new Map();
const texWaiting = new Set();

const mathJaxReady = new Promise((resolve) => {
  let tries = 0;
  const poll = () => {
    const M = window.MathJax;
    if (M && M.startup && M.startup.promise) {
      M.startup.promise.then(() => resolve(typeof M.tex2chtml === 'function' ? M : null), () => resolve(null));
      return;
    }
    tries += 1;
    if (tries > 200) { resolve(null); return; } // 20 s: keep the plain-text labels
    setTimeout(poll, 100);
  };
  poll();
});
mathJaxReady.then((M) => {
  MJ = M;
  if (!M) return;
  for (const el of texWaiting) renderParts(el);
  texWaiting.clear();
});

const TEX_TEXT = [
  [/\\le(q)?\b/g, '≤'], [/\\ge(q)?\b/g, '≥'], [/\\neq\b/g, '≠'], [/\\cdot\b/g, '·'], [/\\times\b/g, '×'],
  [/\\ast\b|\\star\b/g, '∗'], [/\\infty\b/g, '∞'], [/\\pm\b/g, '±'], [/\\to\b/g, '→'], [/\\downarrow\b/g, '↓'],
  [/\\sigma\b/g, 'σ'], [/\\delta\b/g, 'δ'], [/\\phi\b|\\varphi\b/g, 'φ'], [/\\ell\b/g, 'ℓ'], [/\\lambda\b/g, 'λ'],
  [/\\alpha\b/g, 'α'], [/\\Sigma\b/g, 'Σ'], [/\\[lr]?Vert\b|\\\|/g, '‖'], [/\\[,;:! ]/g, ' '], [/\\quad\b/g, '  '],
  [/\^\{?-\}?/g, '⁻'], [/\^\{?\+\}?/g, '⁺'], [/\^\{?\\star\}?/g, '*'],
  [/\\(?:mathrm|operatorname|text|mathit|mathbf)\{([^}]*)\}/g, '$1'], [/\\[a-zA-Z]+/g, ''], [/[{}]/g, ''],
];
export function texToText(tex) {
  let s = tex;
  for (const [re, rep] of TEX_TEXT) s = s.replace(re, rep);
  return s.replace(/_/g, '').replace(/\s+/g, ' ').trim();
}

function texNode(tex) {
  let node = texCache.get(tex);
  if (!node) {
    try {
      node = MJ.tex2chtml(tex, { display: false });
    } catch (err) {
      return null;
    }
    if (texCache.size > 500) texCache.clear();
    texCache.set(tex, node);
    if (!document.getElementById('MJX-CHTML-styles')) {
      try { document.head.appendChild(MJ.chtmlStylesheet()); } catch (err) { /* styles come with the page's first typeset */ }
    }
  }
  return node.cloneNode(true);
}

function renderParts(el) {
  const frag = document.createDocumentFragment();
  let waiting = false;
  // A browser may break the line between a typeset formula and the character next to it. An opening
  // bracket before a formula and the punctuation after it are therefore kept on its line.
  const items = el.vizParts.map((p) => (typeof p === 'string' ? { str: p } : { ...p }));
  items.forEach((p, i) => {
    if (p.tex === undefined) return;
    const prev = items[i - 1]; const next = items[i + 1];
    const open = prev && prev.str !== undefined ? prev.str.match(/[(\[]$/) : null;
    if (open) { p.before = open[0]; prev.str = prev.str.slice(0, -1); }
    const close = next && next.str !== undefined ? next.str.match(/^[,.;:!?)\]]+/) : null;
    if (close) { p.after = close[0]; next.str = next.str.slice(close[0].length); }
  });
  for (const p of items) {
    if (p.str !== undefined) { frag.append(p.str); continue; }
    if (p.text !== undefined) {
      const s = document.createElement('span');
      if (p.cls) s.className = p.cls;
      s.textContent = p.text;
      frag.append(s);
      continue;
    }
    let node = MJ ? texNode(p.tex) : null;
    if (!node) {
      node = document.createElement('span');
      node.className = 'm';
      node.textContent = p.alt !== undefined ? p.alt : texToText(p.tex);
      waiting = true;
    }
    if (p.before || p.after) {
      const keep = document.createElement('span');
      keep.className = 'nowrap';
      keep.append(p.before || '', node, p.after || '');
      frag.append(keep);
    } else frag.append(node);
  }
  el.replaceChildren(frag);
  if (waiting && !MJ) texWaiting.add(el);
}

/** Show text with LaTeX math in el; does nothing if the content is unchanged. */
export function setMath(el, parts) {
  const list = typeof parts === 'string' ? [{ tex: parts }] : parts;
  const key = JSON.stringify(list);
  if (el.vizKey === key) return;
  el.vizKey = key;
  el.vizParts = list;
  renderParts(el);
}

/** HTML labels laid over a canvas; coordinates are the canvas's CSS pixels. */
export class LabelLayer {
  constructor(anchor) {
    this.layer = document.createElement('div');
    this.layer.className = 'viz-labels';
    this.layer.setAttribute('aria-hidden', 'true');
    anchor.insertAdjacentElement('afterend', this.layer);
    this.anchor = anchor;
    this.items = new Map();
    this.used = new Set();
  }

  begin() {
    this.used.clear();
    // follow the canvas if something (a legend) sits above it
    this.layer.style.top = `${this.anchor.offsetTop}px`;
    this.layer.style.left = `${this.anchor.offsetLeft}px`;
  }

  /** ax, ay: which point of the label sits at (x, y), as fractions of its size. */
  put(key, parts, x, y, { ax = 0, ay = 0.5, size = 14, color = '', cls = '' } = {}) {
    let el = this.items.get(key);
    if (!el) {
      el = document.createElement('div');
      this.layer.appendChild(el);
      this.items.set(key, el);
    }
    const className = cls ? `viz-label ${cls}` : 'viz-label';
    if (el.className !== className) el.className = className;
    setMath(el, parts);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.style.transform = `translate(${-ax * 100}%, ${-ay * 100}%)`;
    el.style.fontSize = `${size}px`;
    el.style.color = color;
    el.hidden = false;
    this.used.add(key);
    return el;
  }

  end() {
    for (const [key, el] of this.items) if (!this.used.has(key)) el.hidden = true;
  }
}
