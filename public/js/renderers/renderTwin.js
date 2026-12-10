// Two-cube renderer. Unlike a single cube this shape is not convex: one cube
// can hide part of the other. The surface is cut into a few rectangles drawn
// back to front; a point of an arrow is visible when nothing solid lies
// between it and the viewer. The rest comes from the sphere / cube renderers.
import { RendererSphere } from './renderSphere.js';
import { mat, mmul, axisRot, norm, cross, LIGHT, HINT_VIEW } from './render3d.js';
import { add, dot } from '../core/topology.js';
import { shade } from './common.js';

const YELLOW = '#ffd000';
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export class RendererTwin extends RendererSphere {
  P(p) {
    const r = this.rot(p.map((v, i) => v - this.topo.center[i]));
    return [this.cx + r[0] * this.sc, this.cy - r[1] * this.sc];
  }
  // R[2] = direction towards the viewer, in board coordinates
  markVisible(p) { return !this.topo.hides(p, this.R[2]); }

  // the visible parts of a 3D polyline, as screen polylines
  visibleRuns(pts) {
    const runs = [];
    let cur = null, pp = null, pv = false;
    const step = (p) => {
      const v = this.markVisible(p);
      if (pp && v !== pv) { // find where it goes behind the cube
        let lo = 0, hi = 1;
        for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (this.markVisible(lerp(pp, p, m)) === pv) lo = m; else hi = m; }
        const q = this.P(lerp(pp, p, (lo + hi) / 2));
        if (v) { cur = [q]; runs.push(cur); } else { cur.push(q); cur = null; }
      }
      if (v) { if (!cur) { cur = []; runs.push(cur); } cur.push(this.P(p)); }
      pp = p; pv = v;
    };
    if (pts.length) step(pts[0]);
    for (let i = 1; i < pts.length; i++) { step(lerp(pts[i - 1], pts[i], 0.5)); step(pts[i]); }
    return runs.filter((r) => r.length > 1);
  }

  // the board itself (called by RendererSphere.render)
  drawGlobe() {
    const c = this.ctx, st = this.st, V = this.R[2];
    const on = (P) => { c.beginPath(); P.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); };
    for (const f of this.topo.patches(V)) {
      const light = st.light[0] + st.light[1] * Math.max(0, dot(this.rot(f.n), LIGHT));
      const pt = (i, j) => { const p = [0, 0, 0]; p[f.ax] = f.val; p[f.u] = i; p[f.v] = j; return this.P(p); };
      const q = [pt(f.u0, f.v0), pt(f.u1, f.v0), pt(f.u1, f.v1), pt(f.u0, f.v1)];
      on(q); c.closePath();
      c.fillStyle = shade(st.face, light * (f.second ? 0.94 : 1)); // the second cube a touch darker
      c.fill();
      c.strokeStyle = c.fillStyle; c.lineWidth = this.dpr; c.stroke(); // hides hairline seams
      c.strokeStyle = st.line; c.beginPath();
      for (let i = f.u0 + 1; i < f.u1; i++) { c.moveTo(...pt(i, f.v0)); c.lineTo(...pt(i, f.v1)); }
      for (let j = f.v0 + 1; j < f.v1; j++) { c.moveTo(...pt(f.u0, j)); c.lineTo(...pt(f.u1, j)); }
      c.stroke();
      f.edges.forEach((edge, i) => {
        c.strokeStyle = edge && st.edge ? st.edge : st.line;
        c.lineWidth = (edge ? 1.2 : 1) * this.dpr;
        on([q[i], q[(i + 1) % 4]]); c.stroke();
      });
    }
    // yellow edges, with a dark rim so they show on every style
    const runs = this.topo.yellowSegments().flatMap((s) => this.visibleRuns(s));
    for (const [color, w] of [['rgba(60,40,0,0.75)', 0.36], [YELLOW, 0.24]]) {
      c.strokeStyle = color; c.lineWidth = Math.max(w * 14 * this.dpr, this.sc * w);
      c.beginPath();
      for (const r of runs) r.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
    }
  }

  drawTip(a, sh) {
    const pts = sh.pts, Hp = pts[pts.length - 1];
    if (!this.markVisible(Hp)) return;
    let u = a.dir;
    for (let i = pts.length - 2; i >= 0; i--) {
      const d = Hp.map((v, k) => v - pts[i][k]);
      if (Math.hypot(...d) > 1e-4) { u = norm(d); break; }
    }
    // the face it is on (it may have climbed a wall or gone over a yellow edge);
    // in the air it keeps the last one
    const n = this.topo.normalAt(Hp, u) || (a.face && Math.abs(dot(a.face, u)) < 0.5 ? a.face : null)
      || [[0, 1, 0], [1, 0, 0]].find((v) => Math.abs(dot(v, u)) < 0.5);
    a.face = n;
    const w = norm(cross(n, u)), h = this.st.head;
    const tri = [add(Hp, u, 0.42 * h), add(add(Hp, u, -0.08 * h), w, 0.3 * h), add(add(Hp, u, -0.08 * h), w, -0.3 * h)].map((p) => this.P(p));
    const c = this.ctx;
    c.globalAlpha = sh.alpha;
    c.fillStyle = this.inkOf(a, sh);
    c.beginPath(); tri.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
    c.globalAlpha = 1;
    this.hits.push({ a, sp: [this.P(Hp), tri[0]] });
  }

  // turn to the hinted arrow's head, from a side where the other cube does not hide it
  setHint(a) {
    this.hint = a; this.dirty = true;
    if (!a) return;
    const head = a.cells[a.cells.length - 1], cur = mat(this.R, this.topo.normal(head)), [x, y, z] = HINT_VIEW;
    for (const to of [[x, y, z], [-x, y, z], [x, -y, z], [-x, -y, z], [0, 0, 1]]) {
      const ax = cross(cur, to), s = Math.hypot(...ax), angle = Math.atan2(s, dot(cur, to));
      const axis = s < 1e-6 ? [0, 1, 0] : ax.map((v) => v / s); // opposite side: any axis
      if (this.topo.hides(this.topo.pos(head), mmul(axisRot(axis, angle), this.R)[2])) continue;
      if (angle > 0.02) this.turn = { t0: performance.now(), R0: this.R, axis, angle };
      return;
    }
  }
}
