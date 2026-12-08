// Flat board renderer (modes "flat" and "diag"). Pinch / wheel to zoom, drag to pan.
import { Animator, Pointer, themeColors, mix, segDist, CUBE_STYLES, look, SPECIAL, badges, drawBadge, frost } from './common.js';

export class Renderer2D {
  constructor(canvas, engine, onTap) {
    Object.assign(this, { cv: canvas, ctx: canvas.getContext('2d'), engine, topo: engine.topo });
    this.anim = new Animator();
    this.hint = null; this.dirty = true; this.colors = themeColors();
    this.pointer = new Pointer(canvas, {
      onTap: (x, y) => { const a = this.pick(x * this.dpr, y * this.dpr); if (a) onTap(a); },
      onDrag: (dx, dy) => { this.ox += dx * this.dpr; this.oy += dy * this.dpr; this.clamp(); this.dirty = true; },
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
    this.fit();
  }

  fit() {
    const { w, h } = this.topo, m = 14 * this.dpr;
    this.fitScale = Math.min((this.cv.width - 2 * m) / w, (this.cv.height - 2 * m) / h, 90 * this.dpr);
    this.scale = this.fitScale;
    this.ox = (this.cv.width - w * this.scale) / 2;
    this.oy = (this.cv.height - h * this.scale) / 2;
    this.dirty = true;
  }

  zoomAt(f, x, y) {
    const s = Math.max(this.fitScale * 0.8, Math.min(Math.max(this.fitScale * 6, 70 * this.dpr), this.scale * f));
    const k = s / this.scale;
    this.ox = x - (x - this.ox) * k; this.oy = y - (y - this.oy) * k;
    this.scale = s; this.clamp(); this.dirty = true;
  }

  // keep at least part of the board on screen
  clamp() {
    const W = this.cv.width, H = this.cv.height, bw = this.topo.w * this.scale, bh = this.topo.h * this.scale, m = 60 * this.dpr;
    this.ox = Math.min(W - m, Math.max(m - bw, this.ox));
    this.oy = Math.min(H - m, Math.max(m - bh, this.oy));
  }

  themeChanged() { this.colors = themeColors(); this.dirty = true; }
  setHint(a) { this.hint = a; this.dirty = true; }
  animateExit(a, steps) { this.anim.exit(a, steps); this.dirty = true; }
  animateBump(a, blocker, steps) { this.anim.bump(a, blocker, steps); this.dirty = true; }

  S(p) { return [this.ox + p[0] * this.scale, this.oy + p[1] * this.scale]; }

  // Nearest arrow to the touch point, within a finger-friendly tolerance.
  pick(x, y) {
    const p = [(x - this.ox) / this.scale, (y - this.oy) / this.scale];
    const tol = Math.max(0.55, (20 * this.dpr) / this.scale);
    let best = null, bestD = tol;
    for (const a of this.engine.arrows) {
      if (a.state !== 'ACTIVE') continue;
      const pts = a.pts;
      for (let i = 1; i < pts.length; i++) {
        const d = segDist(p, pts[i - 1], pts[i]);
        if (d < bestD) { bestD = d; best = a; }
      }
    }
    return best;
  }

  render(now) {
    if (!this.dirty && !this.anim.active && !this.hint) return;
    this.dirty = false;
    const c = this.ctx, sc = this.scale, { w, h } = this.topo, col = this.colors;
    // the style chosen in the settings (same as for the cube); null = theme colour
    const st = CUBE_STYLES[look.cube] || CUBE_STYLES.classic;
    this.st = { ...st, face: st.face || col.board, dot: st.dot || col.dot,
      danger: st.danger || col.danger, hint: st.hint || col.accent };
    c.clearRect(0, 0, this.cv.width, this.cv.height);

    c.fillStyle = this.st.face;
    c.beginPath();
    c.roundRect(this.ox - sc * 0.25, this.oy - sc * 0.25, (w + 0.5) * sc, (h + 0.5) * sc, sc * 0.4);
    c.fill();
    if (st.edge) { c.strokeStyle = st.edge; c.lineWidth = 1.2 * this.dpr; c.stroke(); }
    if (sc > 7 * this.dpr) {
      c.fillStyle = this.st.dot;
      const r = Math.max(1, sc * 0.05);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        c.beginPath(); c.arc(this.ox + (x + 0.5) * sc, this.oy + (y + 0.5) * sc, r, 0, 6.2832); c.fill();
      }
    }

    // rocks
    c.fillStyle = SPECIAL.rock;
    for (const r of this.engine.rocks) {
      const [x, y] = this.topo.xy(r);
      c.beginPath(); c.roundRect(this.ox + (x + 0.12) * sc, this.oy + (y + 0.12) * sc, sc * 0.76, sc * 0.76, sc * 0.2); c.fill();
    }

    c.lineCap = 'round'; c.lineJoin = 'round';
    const moving = [], shown = [];
    for (const a of this.engine.arrows) {
      const sh = this.anim.shape(a, now);
      if (!sh) continue;
      shown.push([a, sh]);
      if (a.state === 'MOVING' || sh.red > 0) moving.push([a, sh]); else this.drawArrow(a, sh, now);
    }
    for (const [a, sh] of moving) this.drawArrow(a, sh, now);
    const br = Math.max(8 * this.dpr, sc * 0.36);
    for (const [a, sh] of shown) for (const b of badges(this.engine, a, sh.pts)) drawBadge(c, ...this.S(b.p), br, b.color, b.glyph, sh.alpha);
    if (this.anim.active) this.dirty = true;
  }

  drawArrow(a, { pts, alpha, red }, now) {
    const c = this.ctx, sc = this.scale;
    const sp = pts.map((p) => this.S(p));
    const st = this.st, base = this.hint === a && st.ink ? st.hint : a.ice ? SPECIAL.ice : st.ink || a.color;
    const color = red > 0 ? mix(base, st.danger, red) : base;
    c.globalAlpha = alpha;
    if (this.hint === a) {
      c.strokeStyle = st.hint;
      c.globalAlpha = 0.35 + 0.35 * Math.sin(now / 130);
      c.lineWidth = sc * Math.max(st.width * 2.6, 0.5);
      this.stroke(sp);
      c.globalAlpha = alpha;
    }
    c.strokeStyle = color; c.fillStyle = color;
    c.lineWidth = Math.max(1.5, sc * st.width);
    this.stroke(sp);
    if (a.ice) frost(c, () => this.stroke(sp), Math.max(1.5, sc * st.width));
    // arrow head, oriented along the last segment
    const [hx, hy] = sp[sp.length - 1];
    let [px, py] = sp[sp.length - 2] || [hx - a.dir[0], hy - a.dir[1]];
    let dx = hx - px, dy = hy - py;
    if (Math.hypot(dx, dy) < 1e-3) { dx = a.dir[0]; dy = a.dir[1]; }
    const l = Math.hypot(dx, dy); dx /= l; dy /= l;
    const L = sc * 0.42 * st.head, W = sc * 0.3 * st.head;
    c.beginPath();
    c.moveTo(hx + dx * L, hy + dy * L);
    c.lineTo(hx - dx * sc * 0.08 - dy * W, hy - dy * sc * 0.08 + dx * W);
    c.lineTo(hx - dx * sc * 0.08 + dy * W, hy - dy * sc * 0.08 - dx * W);
    c.closePath(); c.fill();
    c.globalAlpha = 1;
  }

  stroke(sp) {
    const c = this.ctx;
    c.beginPath();
    sp.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  }
}
