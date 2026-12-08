// Surface-cube renderer: arrows drawn on the six faces of a cube.
// Drag to rotate, pinch / wheel to zoom. Orthographic projection on a 2D canvas
// (no 3D library needed): the visible faces of a convex cube never overlap.
import { Animator, Pointer, themeColors, mix, shade, segDist, CUBE_STYLES, look, SPECIAL, badges, drawBadge, frost, rockPoly } from './common.js';
import { N6, add, dot, same } from '../core/topology.js';

export const LIGHT = (() => { const v = [-0.4, 0.7, 0.6]; const l = Math.hypot(...v); return v.map((x) => x / l); })();
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

// ---- 3x3 rotation matrices (trackball: the cube turns freely in every direction)
export const mat = (R, v) => [0, 1, 2].map((i) => R[i][0] * v[0] + R[i][1] * v[1] + R[i][2] * v[2]);
export const mmul = (A, B) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
export function axisRot([x, y, z], a) { // Rodrigues
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
}
export function orthonormal(R) { // remove floating-point drift
  const a = norm(R[0]), b0 = R[1], d = dot(a, b0);
  const b = norm(b0.map((v, i) => v - d * a[i]));
  return [a, b, cross(a, b)];
}
export const START = mmul(axisRot([1, 0, 0], 0.55), axisRot([0, 1, 0], -0.7)); // tilted 3/4 view
export const HINT_VIEW = norm([0.3, 0.35, 0.89]); // where the hinted face ends up

export class Renderer3D {
  constructor(canvas, engine, onTap) {
    Object.assign(this, { cv: canvas, ctx: canvas.getContext('2d'), engine, topo: engine.topo });
    this.n = this.topo.n;
    this.anim = new Animator();
    this.hint = null; this.dirty = true; this.colors = themeColors();
    this.R = START; this.zoom = 1; this.panX = 0; this.panY = 0;
    this.maxZoom = Math.max(4, this.n / 2.5); // big cubes need deeper zoom on phones
    this.hits = [];
    this.pointer = new Pointer(canvas, {
      onTap: (x, y) => { const a = this.pick(x * this.dpr, y * this.dpr); if (a) onTap(a); },
      onDrag: (dx, dy, fingers) => {
        if (fingers === 2) { this.panX += dx * this.dpr; this.panY += dy * this.dpr; this.dirty = true; return; }
        // rotate about the screen axes: no limits, the cube can go over the top
        const k = 0.009;
        this.R = orthonormal(mmul(mmul(axisRot([0, 1, 0], dx * k), axisRot([1, 0, 0], dy * k)), this.R));
        this.turn = null; this.dirty = true;
      },
      onPinch: (f, x, y) => this.zoomAt(f, x * this.dpr, y * this.dpr),
    });
    this.onWheel = (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      this.zoomAt(Math.exp(-e.deltaY * 0.0015), (e.clientX - r.left) * this.dpr, (e.clientY - r.top) * this.dpr);
    };
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.resize();
  }

  destroy() { this.pointer.destroy(); this.cv.removeEventListener('wheel', this.onWheel); }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    const r = this.cv.getBoundingClientRect();
    this.cv.width = Math.max(1, Math.round(r.width * this.dpr));
    this.cv.height = Math.max(1, Math.round(r.height * this.dpr));
    this.dirty = true;
  }

  fit() { this.zoom = 1; this.panX = 0; this.panY = 0; this.R = START; this.turn = null; this.dirty = true; }

  // zoom keeping the point under the fingers / cursor in place
  zoomAt(f, x, y) {
    const z = Math.max(0.5, Math.min(this.maxZoom, this.zoom * f));
    const k = z / this.zoom;
    const cx = this.cv.width / 2 + this.panX, cy = this.cv.height / 2 + this.panY;
    this.panX += (x - cx) * (1 - k); this.panY += (y - cy) * (1 - k);
    this.zoom = z; this.dirty = true;
  }
  themeChanged() { this.colors = themeColors(); this.dirty = true; }
  // Show the hinted arrow: turn the cube so the face with its head looks at you.
  setHint(a) {
    this.hint = a; this.dirty = true;
    if (!a) return;
    const n = this.topo.normal(a.cells[a.cells.length - 1]);
    // shortest rotation taking the face normal (as seen now) to HINT_VIEW
    const cur = mat(this.R, n);
    const axis = cross(cur, HINT_VIEW), s = Math.hypot(...axis);
    const angle = Math.atan2(s, dot(cur, HINT_VIEW));
    if (s < 1e-6 || angle < 0.02) return;
    this.turn = { t0: performance.now(), R0: this.R, axis: axis.map((v) => v / s), angle };
  }
  animateExit(a, steps) { this.anim.exit(a, steps); this.dirty = true; }
  animateBump(a, blocker, steps) { this.anim.bump(a, blocker, steps); this.dirty = true; }

  rot(v) { return mat(this.R, v); }
  P(p) {
    const h = this.n / 2, r = this.rot([p[0] - h, p[1] - h, p[2] - h]);
    return [this.cx + r[0] * this.sc, this.cy - r[1] * this.sc];
  }

  // index into N6 of the face that contains both points, or -1 (in the air)
  faceOf(p, q) {
    for (let f = 0; f < 6; f++) {
      const nr = N6[f], ax = nr.findIndex((v) => v !== 0), val = nr[ax] > 0 ? this.n : 0;
      if (Math.abs(p[ax] - val) < 1e-6 && Math.abs(q[ax] - val) < 1e-6) return f;
    }
    return -1;
  }

  pick(x, y) {
    const tol = Math.max(this.sc * 0.55, 20 * this.dpr);
    let best = null, bestD = tol;
    for (const { a, sp } of this.hits) {
      if (a.state !== 'ACTIVE') continue;
      for (let i = 1; i < sp.length; i++) {
        const d = segDist([x, y], sp[i - 1], sp[i]);
        if (d < bestD) { bestD = d; best = a; }
      }
    }
    return best;
  }

  render(now) {
    if (!this.dirty && !this.anim.active && !this.hint) return;
    this.dirty = false;
    const c = this.ctx, n = this.n, col = this.colors;
    const W = this.cv.width, H = this.cv.height;
    if (this.turn) {
      const t = Math.min(1, (now - this.turn.t0) / 450), e = 1 - Math.pow(1 - t, 3);
      this.R = mmul(axisRot(this.turn.axis, this.turn.angle * e), this.turn.R0);
      if (t >= 1) this.turn = null; else this.dirty = true;
    }
    this.cx = W / 2 + this.panX; this.cy = H / 2 + this.panY;
    this.sc = (Math.min(W, H) * 0.9) / (n * 1.75) * this.zoom;
    c.clearRect(0, 0, W, H);
    c.lineCap = 'round'; c.lineJoin = 'round';
    // resolve the chosen style against the current theme
    const st = CUBE_STYLES[look.cube] || CUBE_STYLES.classic;
    this.st = {
      ...st,
      face: st.face || col.face, line: st.line || col.faceLine,
      danger: st.danger || col.danger, hint: st.hint || col.accent,
    };

    const visible = N6.map((nr) => this.rot(nr)[2] > 1e-6);

    // split every arrow into runs that lie on one face (or in the air)
    const runs = [[], [], [], [], [], [], []]; // 0..5 faces, 6 = air
    const heads = [];
    this.hits = [];
    for (const a of this.engine.arrows) {
      const sh = this.anim.shape(a, now);
      if (!sh) continue;
      const pts = sh.pts;
      let cur = null;
      for (let i = 1; i < pts.length; i++) {
        let f = this.faceOf(pts[i - 1], pts[i]);
        if (f < 0) f = 6;
        if (!cur || cur.f !== f) { cur = { a, sh, f, pts: [pts[i - 1]] }; runs[f].push(cur); }
        cur.pts.push(pts[i]);
      }
      heads.push({ a, sh, pts });
    }

    for (let f = 0; f < 6; f++) {
      if (!visible[f]) continue;
      this.drawFace(f);
      this.drawRocks(f);
      const list = runs[f];
      for (const r of list) if (!(r.a.state === 'MOVING' || r.sh.red > 0)) this.drawRun(r, now);
      for (const r of list) if (r.a.state === 'MOVING' || r.sh.red > 0) this.drawRun(r, now);
    }
    for (const r of runs[6]) this.drawRun(r, now);
    for (const h of heads) this.drawHead(h, visible);
    this.visible = visible;
    this.drawBadges(heads);
    if (this.anim.active) this.dirty = true;
  }

  drawFace(f) {
    const c = this.ctx, n = this.n, nr = N6[f];
    const ax = nr.findIndex((v) => v !== 0), u = (ax + 1) % 3, v = (ax + 2) % 3;
    const val = nr[ax] > 0 ? n : 0;
    const pt = (i, j) => { const p = [0, 0, 0]; p[ax] = val; p[u] = i; p[v] = j; return this.P(p); };
    const st = this.st;
    const k = st.light[0] + st.light[1] * Math.max(0, dot(this.rot(nr), LIGHT));
    c.fillStyle = shade(st.face, k);
    c.beginPath();
    [[0, 0], [n, 0], [n, n], [0, n]].forEach(([i, j], q) => { const [x, y] = pt(i, j); q ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.closePath(); c.fill();
    if (st.edge) { c.strokeStyle = st.edge; c.lineWidth = 1.2 * this.dpr; c.stroke(); }
    c.strokeStyle = st.line; c.lineWidth = 1 * this.dpr;
    c.beginPath();
    for (let i = 1; i < n; i++) {
      let [x, y] = pt(i, 0); c.moveTo(x, y); [x, y] = pt(i, n); c.lineTo(x, y);
      [x, y] = pt(0, i); c.moveTo(x, y); [x, y] = pt(n, i); c.lineTo(x, y);
    }
    c.stroke();
  }

  // rocks on face f (or, with f undefined, every rock that can be seen)
  drawRocks(f) {
    const c = this.ctx, T = this.topo;
    c.fillStyle = SPECIAL.rock;
    for (const r of this.engine.rocks) {
      if (f === undefined ? !this.markVisible(T.pos(r)) : !same(T.normal(r), N6[f])) continue;
      const poly = rockPoly(T.cellCorners(r), T.pos(r)).map((p) => this.P(p));
      c.beginPath(); poly.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
    }
  }
  markVisible(p) { const f = this.faceOf(p, p); return f < 0 || this.visible[f]; }
  drawBadges(list) {
    const r = Math.max(8 * this.dpr, this.sc * 0.36);
    for (const { a, sh } of list) {
      for (const b of badges(this.engine, a, sh.pts)) if (this.markVisible(b.p)) drawBadge(this.ctx, ...this.P(b.p), r, b.color, b.glyph, sh.alpha);
    }
  }

  inkOf(a, sh) {
    const base = this.hint === a ? this.st.hint : a.ice ? SPECIAL.ice : this.st.ink || a.color;
    return sh.red > 0 ? mix(base, this.st.danger, sh.red) : base;
  }

  drawRun({ a, sh, pts }, now) {
    const c = this.ctx, sp = pts.map((p) => this.P(p));
    this.hits.push({ a, sp });
    const path = () => { c.beginPath(); sp.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
    if (this.hint === a) {
      c.globalAlpha = 0.35 + 0.35 * Math.sin(now / 130);
      c.strokeStyle = this.st.hint; c.lineWidth = this.sc * Math.max(this.st.width * 3, 0.5); path();
    }
    c.globalAlpha = sh.alpha;
    c.strokeStyle = this.inkOf(a, sh);
    c.lineWidth = Math.max(1.2 * this.dpr, this.sc * this.st.width);
    path();
    if (a.ice) frost(c, path, Math.max(1.2 * this.dpr, this.sc * this.st.width));
    c.globalAlpha = 1;
  }

  drawHead({ a, sh, pts }, visible) {
    const Hp = pts[pts.length - 1], prev = pts[pts.length - 2];
    let f = prev ? this.faceOf(prev, Hp) : -1;
    if (f >= 0 && !visible[f]) return;
    const nrm = f >= 0 ? N6[f] : this.topo.normal(a.cells[a.cells.length - 1]);
    if (f < 0 && !visible[N6.findIndex((v) => v.every((x, i) => x === nrm[i]))] && sh.alpha > 0.99) return;
    let u = prev ? norm(Hp.map((v, i) => v - prev[i])) : a.dir;
    if (!prev || Hp.every((v, i) => Math.abs(v - prev[i]) < 1e-6)) u = a.dir;
    const w = cross(nrm, u);
    const h = this.st.head;
    const tri = [add(Hp, u, 0.42 * h), add(add(Hp, u, -0.08 * h), w, 0.3 * h), add(add(Hp, u, -0.08 * h), w, -0.3 * h)].map((p) => this.P(p));
    const c = this.ctx;
    c.globalAlpha = sh.alpha;
    c.fillStyle = this.inkOf(a, sh);
    c.beginPath(); tri.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
    c.globalAlpha = 1;
    this.hits.push({ a, sp: [this.P(Hp), tri[0]] });
  }
}
