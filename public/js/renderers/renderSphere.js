// Sphere renderer: arrows on a globe gridded by meridians and parallels.
// Reuses the cube renderer's trackball rotation, zoom, pan, hint turn and
// picking; only the drawing differs. Orthographic projection on a 2D canvas:
// a point on the sphere is visible when it faces the viewer (z > 0).
import { Animator, shade, mix, CUBE_STYLES, look, frost } from './common.js';
import { Renderer3D, mmul, axisRot, norm, cross } from './render3d.js';
import { add } from '../core/topology.js';

const RIM = 0.04;

export class RendererSphere extends Renderer3D {
  constructor(canvas, engine, onTap) {
    super(canvas, engine, onTap);
    // exiting arrows follow the grid line to the border, then the tangent
    this.anim = new Animator((a, k) => this.topo.extend(a, k));
  }

  P(p) { const r = this.rot(p); return [this.cx + r[0] * this.sc, this.cy - r[1] * this.sc]; }
  // On the globe: facing the viewer (a thin strip at the outline is skipped, lines
  // there would only flicker). In the air: in front of it or outside its outline.
  markVisible(p) { return this.seen(this.rot(p)); }
  seen(r) {
    const R = this.topo.R;
    if (Math.hypot(...r) > R * 1.0005) return r[2] >= 0 || Math.hypot(r[0], r[1]) > R;
    return r[2] >= R * RIM;
  }

  render(now) {
    if (!this.dirty && !this.anim.active && !this.hint) return;
    this.dirty = false;
    const c = this.ctx, col = this.colors, W = this.cv.width, H = this.cv.height;
    if (this.turn) {
      const t = Math.min(1, (now - this.turn.t0) / 450), e = 1 - Math.pow(1 - t, 3);
      this.R = mmul(axisRot(this.turn.axis, this.turn.angle * e), this.turn.R0);
      if (t >= 1) this.turn = null; else this.dirty = true;
    }
    this.cx = W / 2 + this.panX; this.cy = H / 2 + this.panY;
    this.sc = ((Math.min(W, H) * 0.9) / (2.3 * this.topo.R)) * this.zoom;
    c.clearRect(0, 0, W, H);
    c.lineCap = 'round'; c.lineJoin = 'round';
    const st = CUBE_STYLES[look.cube] || CUBE_STYLES.classic;
    this.st = {
      ...st,
      face: st.face || col.face, line: st.line || col.faceLine,
      danger: st.danger || col.danger, hint: st.hint || col.accent,
      border: st.border || mix(col.face, '#ffffff', 0.6), // sphere region borders
    };
    this.drawGlobe();
    this.drawRocks();

    this.hits = [];
    const still = [], moving = [];
    for (const a of this.engine.arrows) {
      const sh = this.anim.shape(a, now);
      if (!sh) continue;
      (a.state === 'MOVING' || sh.red > 0 ? moving : still).push([a, sh]);
    }
    for (const [a, sh] of still) this.drawArrow(a, sh, now);
    for (const [a, sh] of moving) this.drawArrow(a, sh, now);
    this.drawBadges([...still, ...moving].map(([a, sh]) => ({ a, sh })));
    if (this.anim.active) this.dirty = true;
  }

  // a 3D polyline cut into the parts that can be seen
  visibleRuns(pts) {
    const runs = [];
    let cur = null, prev = null;
    for (const p of pts) {
      const r = this.rot(p), v = this.seen(r);
      if (prev && v !== prev.v) {
        // cut where the line goes over the horizon
        const z0 = this.topo.R * RIM, t = (prev.r[2] - z0) / (prev.r[2] - r[2] || 1e-9);
        const m = prev.p.map((x, i) => x + (p[i] - x) * Math.max(0, Math.min(1, t)));
        if (v) { cur = [this.P(m)]; runs.push(cur); } else { cur.push(this.P(m)); cur = null; }
      }
      if (v) {
        if (!cur) { cur = []; runs.push(cur); }
        cur.push(this.P(p));
      }
      prev = { p, r, v };
    }
    return runs.filter((r) => r.length > 1);
  }

  drawGlobe() {
    const c = this.ctx, st = this.st, T = this.topo, Rp = T.R * this.sc, { W, H } = T;
    const g = c.createRadialGradient(this.cx - Rp * 0.35, this.cy - Rp * 0.4, Rp * 0.05, this.cx, this.cy, Rp);
    g.addColorStop(0, shade(st.face, st.light[0] + st.light[1]));
    g.addColorStop(1, shade(st.face, st.light[0] * 0.9));
    c.fillStyle = g;
    c.beginPath(); c.arc(this.cx, this.cy, Rp, 0, 2 * Math.PI); c.fill();

    // polar caps (no cells): hidden boundary points are pushed onto the outline
    for (const v of [0, H]) {
      const ring = [];
      let any = false;
      for (let s = 0; s <= 120; s++) {
        const r = this.rot(T.sph((s / 120) * W, v));
        if (r[2] >= 0) { any = true; ring.push([this.cx + r[0] * this.sc, this.cy - r[1] * this.sc]); } else {
          const h = Math.hypot(r[0], r[1]) || 1;
          ring.push([this.cx + (r[0] / h) * Rp, this.cy - (r[1] / h) * Rp]);
        }
      }
      if (!any) continue;
      c.beginPath(); ring.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
      c.fillStyle = shade(st.face, st.light[0]); c.fill();
      c.fillStyle = st.border; c.globalAlpha = 0.12; c.fill(); c.globalAlpha = 1;
    }

    const line = (f, n) => { // f(t) -> [u, v], t in 0..1
      const pts = [];
      for (let s = 0; s <= n; s++) pts.push(T.sph(...f(s / n)));
      for (const run of this.visibleRuns(pts)) { c.moveTo(...run[0]); for (const q of run.slice(1)) c.lineTo(...q); }
    };
    // cell grid
    c.strokeStyle = st.line; c.lineWidth = this.dpr;
    c.beginPath();
    for (let j = 1; j < H; j++) line((t) => [t * W, j], 160);
    for (let i = 0; i < W; i++) line((t) => [i, t * H], 32);
    c.stroke();
    // borders: where arrows leave the globe
    c.strokeStyle = st.border; c.globalAlpha = 0.85; c.lineWidth = Math.max(2 * this.dpr, this.sc * 0.12);
    c.beginPath();
    for (const j of [0, H]) line((t) => [t * W, j], 160); // polar circles
    for (const [u0, v0, u1, v1] of T.borders) line((t) => [u0 + (u1 - u0) * t, v0 + (v1 - v0) * t], 2);
    c.stroke();
    c.globalAlpha = 1;
    if (st.edge) {
      c.strokeStyle = st.edge; c.lineWidth = 1.2 * this.dpr;
      c.beginPath(); c.arc(this.cx, this.cy, Rp, 0, 2 * Math.PI); c.stroke();
    }
  }

  drawArrow(a, sh, now) {
    const c = this.ctx, runs = this.visibleRuns(sh.pts);
    for (const sp of runs) {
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
    }
    c.globalAlpha = 1;
    this.drawTip(a, sh);
  }

  drawTip(a, sh) {
    const pts = sh.pts, Hp = pts[pts.length - 1];
    if (!this.seen(this.rot(Hp))) return;
    let prev = pts[pts.length - 2];
    let u = prev ? Hp.map((v, i) => v - prev[i]) : null;
    if (!u || Math.hypot(...u) < 1e-6) { prev = Hp; const q = this.topo.extend(a, 1); u = q.map((v, i) => v - Hp[i]); }
    u = norm(u);
    const w = norm(cross(norm(Hp), u)), h = this.st.head;
    const tri = [add(Hp, u, 0.42 * h), add(add(Hp, u, -0.08 * h), w, 0.3 * h), add(add(Hp, u, -0.08 * h), w, -0.3 * h)].map((p) => this.P(p));
    const c = this.ctx;
    c.globalAlpha = sh.alpha;
    c.fillStyle = this.inkOf(a, sh);
    c.beginPath(); tri.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
    c.globalAlpha = 1;
    this.hits.push({ a, sp: [this.P(Hp), tri[0]] });
  }
}
