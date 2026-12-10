// Shared renderer helpers: snake animation, pointer input, theme colours.
import { cumulative } from '../core/engine.js';
import { add } from '../core/topology.js';

const lerpPt = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function pointAt(pts, cum, s) {
  if (s <= 0) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    if (s <= cum[i]) return lerpPt(pts[i - 1], pts[i], (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1));
  }
  return pts[pts.length - 1];
}

// Part of a polyline between arc lengths s0 and s1.
export function subPath(pts, cum, s0, s1) {
  const out = [pointAt(pts, cum, s0)];
  for (let i = 0; i < pts.length; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
  out.push(pointAt(pts, cum, s1));
  return out;
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// Animation speed multiplier for durations (set from the settings: >1 = slower).
export const motion = { factor: 1 };

// Board / cube look, chosen in the settings (used by every mode). face/ink null = use theme / arrow colour.
export const CUBE_STYLES = {
  classic: { name: 'klasična', face: '#f8f8f6', line: 'rgba(0,0,0,0.045)', edge: 'rgba(0,0,0,0.18)', ink: '#151515', dot: 'rgba(0,0,0,0.14)',
    width: 0.15, head: 0.75, danger: '#e03131', hint: '#e03131', light: [0.84, 0.16], border: '#1c7ed6' },
  color: { name: 'šarena', face: null, line: null, edge: null, ink: null,
    width: 0.26, head: 1, danger: null, hint: null, light: [0.62, 0.38], border: '#adb5bd' },
  blueprint: { name: 'nacrt', face: '#1d4f91', line: 'rgba(255,255,255,0.08)', edge: 'rgba(255,255,255,0.35)', ink: '#f4f8ff', dot: 'rgba(255,255,255,0.22)',
    width: 0.16, head: 0.8, danger: '#ff8787', hint: '#63e6be', light: [0.7, 0.3], border: '#ff922b' },
  dark: { name: 'tamna', face: '#23262f', line: 'rgba(255,255,255,0.05)', edge: 'rgba(255,255,255,0.22)', ink: '#eceef3', dot: 'rgba(255,255,255,0.13)',
    width: 0.15, head: 0.75, danger: '#ff6b6b', hint: '#ff6b6b', light: [0.72, 0.3], border: '#4dabf7' },
};
export const look = { cube: 'classic' };

// The arrow moves like a snake: its body slides along its own path, which is
// extended past the head along the escape ray: a straight line by default, or
// extend(a, k) = point k steps ahead (the sphere follows its surface, then the
// tangent).
export class Animator {
  constructor(extend = null) { this.map = new Map(); this.flash = new Map(); this.extend = extend; }

  track(a, steps) {
    const ext = a.pts.slice();
    const head = a.pts[a.pts.length - 1], h = ext.length - 1;
    const n = Math.ceil(steps + a.len + 3);
    const at = [h]; // index in ext of step k
    for (let k = 1; k <= n; k++) {
      const p = this.extend ? this.extend(a, k) : add(head, a.dir, k);
      if (Array.isArray(p[0])) ext.push(...p); else ext.push(p);
      at.push(ext.length - 1);
    }
    const cum = cumulative(ext);
    // path length from the head to x steps ahead
    const ahead = (x) => {
      x = Math.max(0, Math.min(n, x));
      const i = Math.min(Math.floor(x), n - 1), f = x - i;
      return cum[at[i]] + (cum[at[i + 1]] - cum[at[i]]) * f - cum[h];
    };
    return { ext, cum, ahead };
  }

  exit(a, steps) {
    const tr = this.track(a, steps);
    const total = a.len + tr.ahead(steps) + 0.8;
    this.map.set(a.id, { type: 'exit', t0: performance.now(), dur: Math.min(1500, 220 + total * 38) * motion.factor, total, ...tr });
  }

  bump(a, blocker, steps) {
    const tr = this.track(a, steps);
    const peak = Math.max(0.15, tr.ahead(steps - 0.62));
    const now = performance.now();
    this.map.set(a.id, { type: 'bump', t0: now, dur: (300 + peak * 40) * motion.factor, peak, ...tr });
    this.flash.set(blocker.id, now);
  }

  get active() { return this.map.size > 0 || this.flash.size > 0; }

  // Current shape of an arrow: { pts, alpha, red } or null when gone.
  shape(a, now) {
    let red = 0;
    const f = this.flash.get(a.id);
    if (f !== undefined) {
      const t = (now - f) / 550;
      if (t >= 1) this.flash.delete(a.id); else red = 1 - t;
    }
    const m = this.map.get(a.id);
    if (!m) return a.state === 'REMOVED' ? null : { pts: a.pts, alpha: 1, red };
    const t = Math.min(1, (now - m.t0) / m.dur);
    let s, alpha = 1;
    if (m.type === 'exit') {
      s = m.total * (t * t * 0.6 + t * 0.4);
      alpha = 1 - Math.max(0, (t - 0.55) / 0.45);
    } else {
      s = m.peak * (t < 0.45 ? easeOut(t / 0.45) : 1 - easeOut((t - 0.45) / 0.55));
      red = Math.max(red, 1 - t);
    }
    if (t >= 1) {
      this.map.delete(a.id);
      if (m.type === 'exit') { a.state = 'REMOVED'; return null; }
      return { pts: a.pts, alpha: 1, red };
    }
    return { pts: subPath(m.ext, m.cum, s, s + a.len), alpha, red };
  }
}

// Pointer input: tap, one-finger drag, two-finger pinch (+ pan).
export class Pointer {
  constructor(el, { onTap, onDrag, onPinch }) {
    Object.assign(this, { el, onTap, onDrag, onPinch, ptrs: new Map(), drag: null });
    this.h = {
      pointerdown: (e) => this.down(e), pointermove: (e) => this.move(e),
      pointerup: (e) => this.up(e), pointercancel: (e) => this.cancel(e),
    };
    for (const [k, f] of Object.entries(this.h)) el.addEventListener(k, f);
  }
  pos(e) { const r = this.el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  mid() { const [a, b] = [...this.ptrs.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) || 1]; }
  down(e) {
    try { this.el.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    const [x, y] = this.pos(e);
    this.ptrs.set(e.pointerId, { x, y });
    if (this.ptrs.size === 1) this.drag = { x0: x, y0: y, x, y, moved: false };
    else if (this.ptrs.size === 2) { if (this.drag) this.drag.moved = true; this.pinch = this.mid(); }
  }
  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    [p.x, p.y] = this.pos(e);
    if (this.ptrs.size === 1 && this.drag) {
      const dx = p.x - this.drag.x, dy = p.y - this.drag.y;
      this.drag.x = p.x; this.drag.y = p.y;
      if (Math.hypot(p.x - this.drag.x0, p.y - this.drag.y0) > 10) this.drag.moved = true;
      if (this.drag.moved) this.onDrag?.(dx, dy, 1);
    } else if (this.ptrs.size === 2 && this.pinch) {
      const [mx, my, d] = this.mid();
      this.onPinch?.(d / this.pinch[2], mx, my);
      this.onDrag?.(mx - this.pinch[0], my - this.pinch[1], 2);
      this.pinch = [mx, my, d];
    }
  }
  up(e) {
    if (!this.ptrs.has(e.pointerId)) return;
    const [x, y] = this.pos(e);
    const single = this.ptrs.size === 1;
    this.ptrs.delete(e.pointerId);
    if (single && this.drag && !this.drag.moved) this.onTap?.(x, y);
    if (this.ptrs.size === 0) this.drag = null;
    if (this.ptrs.size < 2) this.pinch = null;
  }
  cancel(e) { this.ptrs.delete(e.pointerId); if (!this.ptrs.size) this.drag = null; this.pinch = null; }
  destroy() { for (const [k, f] of Object.entries(this.h)) this.el.removeEventListener(k, f); }
}

export function themeColors() {
  const s = getComputedStyle(document.documentElement);
  const v = (n) => s.getPropertyValue(n).trim();
  return { board: v('--board'), dot: v('--dot'), danger: v('--danger'), accent: v('--accent'), face: v('--face'), faceLine: v('--face-line') };
}

export function mix(hex, to, t) {
  const p = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const a = p(hex), b = p(to);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
}

export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.min(255, v * k))).join(',')})`;
}

// distance from point p to segment ab (2D)
export function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// ---------- special arrows (setting "Posebne strelice") ----------
// ice: drawn icy with a dashed white core until the first tap breaks it;
// key / lock: a badge in the pair's colour (key at the tail, lock mid-body);
// rock: a grey block on a cell.
export const SPECIAL = { ice: '#3bc9db', rock: '#6b7079', pairs: ['#f59f00', '#20c997', '#cc5de8', '#339af0', '#ff6b6b', '#94d82d'] };

export function badges(engine, a, pts) {
  const out = [];
  if (a.keyOf !== undefined) out.push({ p: pts[0], color: SPECIAL.pairs[a.keyOf % 6], glyph: '🔑' });
  if (a.pair !== undefined && engine.lockedBy(a)) out.push({ p: pts[Math.floor((pts.length - 1) / 2)], color: SPECIAL.pairs[a.pair % 6], glyph: '🔒' });
  return out;
}

export function drawBadge(c, x, y, r, color, glyph, alpha = 1) {
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill();
  c.lineWidth = Math.max(1, r * 0.14); c.strokeStyle = '#ffffff'; c.stroke();
  c.font = `${Math.round(r * 1.1)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(glyph, x, y + r * 0.08);
  c.globalAlpha = 1;
}

// dashed white core over an icy arrow; path() strokes the arrow's line
export function frost(c, path, width) {
  c.save();
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.lineWidth = Math.max(1, width * 0.35);
  c.setLineDash([width * 0.5, width * 1.1]);
  path();
  c.restore();
}

// a rock: the cell's outline shrunk towards its centre
export function rockPoly(corners, centre, k = 0.86) {
  return corners.map((q) => q.map((v, i) => centre[i] + (v - centre[i]) * k));
}

// Draws a rock into a cell given its 4 corners on screen: a lumpy stone with an
// outline, a lit top and a crack, slightly different for every cell (seed).
export function drawRock(c, q, seed) {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const toC = (p, k) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k];
  const pts = [];
  for (let i = 0; i < 4; i++) {
    pts.push(toC(q[i], 0.62 + rnd() * 0.12));                 // corners rounded off
    pts.push(toC(mid(q[i], q[(i + 1) % 4], 0.5), 0.86 + rnd() * 0.1)); // sides bulge
  }
  const size = Math.hypot(q[2][0] - q[0][0], q[2][1] - q[0][1]);
  const path = (P) => { c.beginPath(); P.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
  path(pts);
  c.fillStyle = SPECIAL.rock; c.fill();
  c.lineJoin = 'round'; c.lineWidth = Math.max(1, size * 0.05); c.strokeStyle = '#3d4249'; c.stroke();
  // lit top-left face
  path(pts.map(([x, y]) => [cx + (x - cx) * 0.55 - size * 0.07, cy + (y - cy) * 0.5 - size * 0.08]));
  c.fillStyle = 'rgba(255,255,255,0.22)'; c.fill();
  // a crack
  c.beginPath();
  c.moveTo(...toC(pts[1], 0.75)); c.lineTo(cx + (rnd() - 0.5) * size * 0.15, cy + (rnd() - 0.5) * size * 0.15); c.lineTo(...toC(pts[4 + Math.floor(rnd() * 3)], 0.7));
  c.lineWidth = Math.max(1, size * 0.035); c.strokeStyle = 'rgba(40,44,50,0.7)'; c.stroke();
}
