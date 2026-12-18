// Unit balls of the low-rank inducing Frobenius and spectral norms, restricted
// to diagonal 3x3 matrices diag(x1, x2, x3).
//
// The unit ball of a low-rank inducing norm is conv{X : rank X <= r, ||X|| <= 1}.
// On diagonal matrices this is conv{x : at most r nonzero entries, ||x|| <= 1}:
//   Frobenius: the k-support norm ball; r = 1 octahedron, r = 3 sphere
//   spectral:  {||x||_inf <= 1, ||x||_1 <= r}; octahedron, cuboctahedron, cube
// The surface is drawn exactly through its radial function 1 / gauge(u).

import {
  SANS, palette, hexToRgb, isDark, sizeCanvas, onResize, onThemeChange, onVisible, buttonGroup, LabelLayer, setMath,
} from './_common.js';

function gaugeFrob(x, r) {
  const a = [Math.abs(x[0]), Math.abs(x[1]), Math.abs(x[2])].sort((p, q) => q - p);
  if (r === 1) return a[0] + a[1] + a[2];
  if (r >= 3) return Math.hypot(a[0], a[1], a[2]);
  if (a[0] >= a[1] + a[2]) return Math.hypot(a[0], a[1] + a[2]);
  return (a[0] + a[1] + a[2]) / Math.SQRT2;
}
function gaugeSpec(x, r) {
  const a0 = Math.abs(x[0]); const a1 = Math.abs(x[1]); const a2 = Math.abs(x[2]);
  return Math.max(a0, a1, a2, (a0 + a1 + a2) / r);
}
const GAUGES = { frob: gaugeFrob, spec: gaugeSpec };

// directions on the sphere from a subdivided cube
function directions(G) {
  const faces = [];
  const axes = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
  for (const [i, j, k] of axes) {
    for (const s of [1, -1]) {
      const grid = [];
      for (let p = 0; p <= G; p++) {
        const row = [];
        for (let q = 0; q <= G; q++) {
          const v = [0, 0, 0];
          v[i] = s;
          v[j] = Math.tan((Math.PI / 4) * (2 * p / G - 1));
          v[k] = Math.tan((Math.PI / 4) * (2 * q / G - 1)) * s;
          const l = Math.hypot(v[0], v[1], v[2]);
          row.push([v[0] / l, v[1] / l, v[2] / l]);
        }
        grid.push(row);
      }
      faces.push(grid);
    }
  }
  return faces;
}

function buildMesh(faces, radius) {
  // flat-shaded triangles: positions and normals, 3 vertices per triangle
  const tris = [];
  for (const grid of faces) {
    const G = grid.length - 1;
    for (let p = 0; p < G; p++) {
      for (let q = 0; q < G; q++) {
        tris.push([grid[p][q], grid[p + 1][q], grid[p + 1][q + 1]]);
        tris.push([grid[p][q], grid[p + 1][q + 1], grid[p][q + 1]]);
      }
    }
  }
  const pos = new Float32Array(tris.length * 9);
  const nor = new Float32Array(tris.length * 9);
  return { tris, pos, nor, count: tris.length * 3, update(rad) { fill(this, rad); } };
}

function fill(mesh, rad) {
  const { tris, pos, nor } = mesh;
  for (let t = 0; t < tris.length; t++) {
    const P = tris[t].map((u) => { const r = rad(u); return [u[0] * r, u[1] * r, u[2] * r]; });
    const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]];
    const e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const cx = P[0][0] + P[1][0] + P[2][0]; const cy = P[0][1] + P[1][1] + P[2][1]; const cz = P[0][2] + P[1][2] + P[2][2];
    if (nx * cx + ny * cy + nz * cz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    for (let v = 0; v < 3; v++) {
      const o = t * 9 + v * 3;
      pos[o] = P[v][0]; pos[o + 1] = P[v][1]; pos[o + 2] = P[v][2];
      nor[o] = nx / l; nor[o + 1] = ny / l; nor[o + 2] = nz / l;
    }
  }
}

// extreme points / curves to highlight
function highlights(kind, r) {
  const pts = []; const curves = [];
  const unit = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  if (r === 1) pts.push(...unit);
  if (kind === 'frob' && r === 2) {
    for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
      const c = [];
      for (let k = 0; k <= 160; k++) {
        const t = (2 * Math.PI * k) / 160;
        const v = [0, 0, 0]; v[i] = Math.cos(t); v[j] = Math.sin(t);
        c.push(v);
      }
      curves.push(c);
    }
  }
  if (kind === 'spec' && r === 2) {
    for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
      for (const s of [1, -1]) for (const t of [1, -1]) { const v = [0, 0, 0]; v[i] = s; v[j] = t; pts.push(v); }
    }
  }
  if (kind === 'spec' && r === 3) {
    for (const s of [1, -1]) for (const t of [1, -1]) for (const u of [1, -1]) pts.push([s, t, u]);
  }
  return { pts, curves };
}

// polytope edges (drawn for a crisper reading of the shape)
function edges(kind, r) {
  const E = [];
  const seg = (a, b) => E.push([a, b]);
  if (r === 1) {
    const v = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
      const d = v[i].map((x, k) => x + v[j][k]);
      if (Math.hypot(...d) > 1e-9) seg(v[i], v[j]);
    }
  } else if (kind === 'spec' && r === 2) {
    const v = [];
    for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) for (const s of [1, -1]) for (const t of [1, -1]) { const p = [0, 0, 0]; p[i] = s; p[j] = t; v.push(p); }
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) {
      const d = Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]);
      if (Math.abs(d - Math.SQRT2) < 1e-9) seg(v[i], v[j]);
    }
  } else if (kind === 'spec' && r === 3) {
    const v = [];
    for (const s of [1, -1]) for (const t of [1, -1]) for (const u of [1, -1]) v.push([s, t, u]);
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const d = Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]);
      if (Math.abs(d - 2) < 1e-9) seg(v[i], v[j]);
    }
  }
  return E;
}

const VS = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat3 uRot; uniform vec2 uScale; uniform vec2 uOffset;
varying vec3 vN;
void main() {
  vec3 p = uRot * aPos;
  vN = uRot * aNor;
  gl_Position = vec4(p.x * uScale.x + uOffset.x, p.y * uScale.y + uOffset.y, -p.z * 0.3, 1.0);
}`;
const FS = `
precision mediump float;
varying vec3 vN;
uniform vec3 uBase; uniform vec3 uShade; uniform float uDark;
void main() {
  vec3 n = normalize(vN);
  vec3 L = normalize(vec3(-0.45, 0.6, 0.75));
  float d = max(dot(n, L), 0.0);
  float rim = pow(1.0 - max(n.z, 0.0), 3.0);
  vec3 c = mix(uShade, uBase, 0.35 + 0.65 * d);
  c += rim * (uDark > 0.5 ? 0.10 : 0.05);
  gl_FragColor = vec4(c, 1.0);
}`;

function rotation(yaw, pitch) {
  const cy = Math.cos(yaw); const sy = Math.sin(yaw); const cp = Math.cos(pitch); const sp = Math.sin(pitch);
  // R = Rx(pitch) * Ry(yaw), column-major for WebGL
  const R = [
    [cy, 0, sy],
    [sp * sy, cp, -sp * cy],
    [-cp * sy, sp, cp * cy],
  ];
  return R;
}
const applyR = (R, v) => [
  R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2],
  R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2],
  R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2],
];

export function mount(root, { mode = 'full', reduceMotion = false } = {}) {
  const thumb = mode === 'thumb';
  const stage = document.createElement('div');
  stage.style.position = 'relative';
  const glCanvas = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  overlay.style.position = 'absolute';
  overlay.style.left = '0';
  overlay.style.top = '0';
  overlay.style.width = '100%';
  overlay.style.pointerEvents = 'none';
  glCanvas.setAttribute('role', 'img');
  stage.append(glCanvas, overlay);
  root.appendChild(stage);
  const labels = thumb ? null : new LabelLayer(overlay);

  const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) {
    stage.innerHTML = '<p class="visual-fallback">This figure needs WebGL, which is not available in this browser.</p>';
    return;
  }

  const kinds = thumb ? ['frob'] : ['frob', 'spec'];
  const state = {
    r: 2, fromR: 2, t0: 0, yaw: 0.72, pitch: 0.42, auto: !thumb && !reduceMotion,
    width: 0, height: 0, colors: palette(root), visible: true, raf: 0, last: 0,
  };
  const faces = directions(thumb ? 28 : 40);
  const meshes = Object.fromEntries(kinds.map((k) => [k, buildMesh(faces)]));

  // GL setup
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'), nor: gl.getAttribLocation(prog, 'aNor'),
    rot: gl.getUniformLocation(prog, 'uRot'), scale: gl.getUniformLocation(prog, 'uScale'),
    offset: gl.getUniformLocation(prog, 'uOffset'), base: gl.getUniformLocation(prog, 'uBase'),
    shade: gl.getUniformLocation(prog, 'uShade'), dark: gl.getUniformLocation(prog, 'uDark'),
  };
  const buffers = Object.fromEntries(kinds.map((k) => [k, { pos: gl.createBuffer(), nor: gl.createBuffer() }]));

  function radiusFn(kind, r) { const g = GAUGES[kind]; return (u) => 1 / g(u, r); }

  function upload(progress) {
    for (const k of kinds) {
      const r1 = radiusFn(k, state.fromR); const r2 = radiusFn(k, state.r);
      const s = progress >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * progress);
      meshes[k].update(progress >= 1 ? r2 : (u) => (1 - s) * r1(u) + s * r2(u));
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[k].pos);
      gl.bufferData(gl.ARRAY_BUFFER, meshes[k].pos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[k].nor);
      gl.bufferData(gl.ARRAY_BUFFER, meshes[k].nor, gl.DYNAMIC_DRAW);
    }
  }

  function viewports() {
    const W = state.width; const H = state.height;
    const n = kinds.length;
    const labelH = thumb ? 0 : 26;
    return kinds.map((k, i) => {
      const w = W / n;
      const size = Math.min(w, H - labelH);
      return { kind: k, cx: w * i + w / 2, cy: (H - labelH) / 2, s: size / 2 / 1.55, labelY: H - 8 };
    });
  }

  function project(vp, R, v) {
    const p = applyR(R, v);
    return [vp.cx + p[0] * vp.s, vp.cy - p[1] * vp.s, p[2]];
  }

  function visible(kind, r, p, R) {
    // a boundary point p (in body coordinates) is visible iff stepping toward the
    // viewer leaves the convex body
    const d = applyR([[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]], [0, 0, 1]);
    const g = GAUGES[kind];
    for (let t = 0.02; t < 3.2; t += 0.04) {
      const q = [p[0] + t * d[0], p[1] + t * d[1], p[2] + t * d[2]];
      if (g(q, r) < 0.9995) return false;
    }
    return true;
  }

  function drawOverlay(R, morphing) {
    const ctx = sizeCanvas(overlay, state.width, state.height);
    overlay.style.height = `${state.height}px`;
    ctx.clearRect(0, 0, state.width, state.height);
    const c = state.colors;
    if (labels) labels.begin();
    for (const vp of viewports()) {
      if (!morphing) {
        const r = state.r;
        const g = GAUGES[vp.kind];
        const scaleTo = (v) => { const s = 1 / g(v, r); return [v[0] * s, v[1] * s, v[2] * s]; };
        // edges
        for (const [a, b] of edges(vp.kind, r)) {
          let prev = null;
          for (let k = 0; k <= 24; k++) {
            const t = k / 24;
            const p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
            const q = scaleTo(p);
            const vis = visible(vp.kind, r, q, R);
            const s = project(vp, R, q);
            if (prev) {
              ctx.strokeStyle = vis && prev.vis ? c.ink2 : c.ruleStrong;
              ctx.lineWidth = vis && prev.vis ? 1 : 0.8;
              ctx.setLineDash(vis && prev.vis ? [] : [2, 3]);
              ctx.beginPath(); ctx.moveTo(prev.s[0], prev.s[1]); ctx.lineTo(s[0], s[1]); ctx.stroke();
            }
            prev = { s, vis };
          }
        }
        ctx.setLineDash([]);
        const { pts, curves } = highlights(vp.kind, r);
        for (const curve of curves) {
          let prev = null;
          for (const v of curve) {
            const vis = visible(vp.kind, r, v, R);
            const s = project(vp, R, v);
            if (prev) {
              ctx.strokeStyle = vis && prev.vis ? c.plus : c.ruleStrong;
              ctx.lineWidth = vis && prev.vis ? (thumb ? 1.6 : 2.2) : 1;
              ctx.setLineDash(vis && prev.vis ? [] : [2, 3]);
              ctx.beginPath(); ctx.moveTo(prev.s[0], prev.s[1]); ctx.lineTo(s[0], s[1]); ctx.stroke();
            }
            prev = { s, vis };
          }
        }
        ctx.setLineDash([]);
        for (const v of pts) {
          const vis = visible(vp.kind, r, v, R);
          const s = project(vp, R, v);
          ctx.beginPath(); ctx.arc(s[0], s[1], vis ? (thumb ? 3 : 4.2) : 3, 0, Math.PI * 2);
          if (vis) { ctx.fillStyle = c.plus; ctx.fill(); ctx.strokeStyle = c.paper; ctx.lineWidth = 1.5; ctx.stroke(); } else { ctx.strokeStyle = c.ruleStrong; ctx.lineWidth = 1; ctx.stroke(); }
        }
      }
      if (!thumb) {
        // axis tips and labels
        [0, 1, 2].forEach((i) => {
          const e = [0, 0, 0]; e[i] = 1.42;
          const s = project(vp, R, e);
          labels.put(`${vp.kind}-x${i}`, `x_${i + 1}`, s[0], s[1], { ax: 0.5, ay: 0.5, size: 15, color: c.ink3 });
        });
        const wide = state.width / kinds.length > 320;
        const title = (wide ? 'Low-rank inducing ' : '') + (vp.kind === 'frob' ? (wide ? 'Frobenius norm' : 'Frobenius') : (wide ? 'spectral norm' : 'Spectral'));
        labels.put(`${vp.kind}-title`, [title + ', ', { tex: `r = ${state.r}` }], vp.cx, vp.labelY - 6,
          { ax: 0.5, ay: 0.5, size: 13, cls: 'ui strong' });
      }
    }
    if (labels) labels.end();
  }

  function render(now = performance.now()) {
    if (!state.width) return;
    const progress = state.t0 ? Math.min(1, (now - state.t0) / 650) : 1;
    if (state.t0) upload(progress);
    if (progress >= 1) state.t0 = 0;
    const W = state.width; const H = state.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    glCanvas.width = Math.round(W * dpr); glCanvas.height = Math.round(H * dpr);
    glCanvas.style.height = `${H}px`;
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const R = rotation(state.yaw, state.pitch);
    // column-major mat3
    gl.uniformMatrix3fv(loc.rot, false, new Float32Array([R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]]));
    const dark = isDark(root);
    const base = hexToRgb(state.colors.ball).map((x) => x / 255);
    const shade = hexToRgb(dark ? '#0f1524' : state.colors.plus).map((x, i) => (dark ? x / 255 : 0.55 * (x / 255) + 0.45 * base[i]));
    gl.uniform3fv(loc.base, base);
    gl.uniform3fv(loc.shade, shade);
    gl.uniform1f(loc.dark, dark ? 1 : 0);
    for (const vp of viewports()) {
      gl.uniform2f(loc.scale, (2 * vp.s) / W, (2 * vp.s) / H);
      gl.uniform2f(loc.offset, (2 * vp.cx) / W - 1, 1 - (2 * vp.cy) / H);
      const b = buffers[vp.kind];
      gl.bindBuffer(gl.ARRAY_BUFFER, b.pos);
      gl.enableVertexAttribArray(loc.pos);
      gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.nor);
      gl.enableVertexAttribArray(loc.nor);
      gl.vertexAttribPointer(loc.nor, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, meshes[vp.kind].count);
    }
    drawOverlay(R, progress < 1);
    glCanvas.setAttribute('aria-label',
      `Three-dimensional view of the unit ${kinds.length > 1 ? 'balls of the low-rank inducing Frobenius and spectral norms' : 'ball of the low-rank inducing Frobenius norm'} for r = ${state.r}, restricted to diagonal 3 by 3 matrices.`);
  }

  function loop(now) {
    state.raf = 0;
    if (!state.visible) return;
    const dt = state.last ? Math.min(0.05, (now - state.last) / 1000) : 0;
    state.last = now;
    if (state.auto) state.yaw += dt * 0.22;
    render(now);
    if (state.auto || state.t0) state.raf = requestAnimationFrame(loop);
  }
  const kick = () => { if (!state.raf) { state.last = 0; state.raf = requestAnimationFrame(loop); } };

  // controls
  if (!thumb) {
    const controls = document.createElement('div');
    controls.className = 'viz-controls';
    const g = buttonGroup('Rank bound', [1, 2, 3].map((r) => ({ value: String(r), label: `r = ${r}` })), String(state.r), (v) => {
      state.fromR = state.r; state.r = Number(v); state.t0 = performance.now(); kick();
    });
    g.querySelectorAll('.viz-btn').forEach((b) => setMath(b, `r = ${b.dataset.value}`));
    controls.appendChild(g);
    const hint = document.createElement('span');
    hint.textContent = 'Drag to rotate.';
    controls.appendChild(hint);
    root.appendChild(controls);

    let drag = null;
    glCanvas.style.cursor = 'grab';
    glCanvas.addEventListener('pointerdown', (ev) => {
      drag = { x: ev.clientX, y: ev.clientY, yaw: state.yaw, pitch: state.pitch };
      glCanvas.setPointerCapture(ev.pointerId);
      glCanvas.style.cursor = 'grabbing';
      state.auto = false;
    });
    glCanvas.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      state.yaw = drag.yaw + (ev.clientX - drag.x) * 0.01;
      state.pitch = Math.max(-1.4, Math.min(1.4, drag.pitch + (ev.clientY - drag.y) * 0.01));
      render();
    });
    const end = () => { drag = null; glCanvas.style.cursor = 'grab'; };
    glCanvas.addEventListener('pointerup', end);
    glCanvas.addEventListener('pointercancel', end);
    glCanvas.tabIndex = 0;
    glCanvas.addEventListener('keydown', (ev) => {
      const step = 0.12;
      if (ev.key === 'ArrowLeft') state.yaw -= step;
      else if (ev.key === 'ArrowRight') state.yaw += step;
      else if (ev.key === 'ArrowUp') state.pitch = Math.max(-1.4, state.pitch - step);
      else if (ev.key === 'ArrowDown') state.pitch = Math.min(1.4, state.pitch + step);
      else return;
      ev.preventDefault(); state.auto = false; render();
    });
  }

  upload(1);
  onResize(root, (w) => {
    state.width = w;
    state.height = thumb ? Math.round(Math.min(150, Math.max(110, w * 0.55))) : Math.round(Math.min(420, Math.max(250, w * 0.5)));
    render();
  });
  onThemeChange(() => { state.colors = palette(root); render(); });
  onVisible(root, (v) => { state.visible = v; if (v) kick(); });
  state.width = root.clientWidth;
  state.height = thumb ? Math.round(Math.min(150, Math.max(110, state.width * 0.55))) : Math.round(Math.min(420, Math.max(250, state.width * 0.5)));
  render();
  if (state.auto) kick();
}
