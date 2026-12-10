// Board topologies. The game rules only talk to these methods, so the same
// engine, generator and solver run on a flat grid, a diagonal grid, the
// surface of a cube and the surface of a sphere.
//
//   size              number of cells (cells are integer ids 0..size-1)
//   pos(c)            geometric centre of a cell ([x,y] or [x,y,z])
//   dirsAt(c)         directions an arrow may point / move in at cell c
//   walk(c, d)        neighbour in direction d, following the surface
//                     -> { cell, d } (d = direction at the new cell) or null
//   rayStep(c, d)     neighbour along the escape ray, never wrapping (-1 = off the board)
//   diagEdge(c, d)    for a diagonal move: key of the crossed square side, else null
//   pathPoints(cells) polyline through the cells (adds cube-edge points)
//   extend(a, k)      (optional) point k steps past the head on the way out
//                     (or [edge point, point] when that step turns on an edge)

export const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
export const neg = (a) => a.map((v) => -v);
export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export const same = (a, b) => a.every((v, i) => v === b[i]);

const O4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

// occupancy value of a rock: a cell that never moves and blocks every ray
export const ROCK = 0x3fffffff;
const D4 = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
export const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export class FlatTopology {
  constructor(w, h, diag) {
    Object.assign(this, { kind: 'flat', w, h, diag, size: w * h });
    this.dirs = diag ? [...O4, ...D4] : O4;
  }
  xy(c) { return [c % this.w, Math.floor(c / this.w)]; }
  id(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? -1 : y * this.w + x; }
  pos(c) { const [x, y] = this.xy(c); return [x + 0.5, y + 0.5]; }
  dirsAt() { return this.dirs; }
  zone() { return 0; } // one piece: nothing to cross
  walk(c, d) {
    const [x, y] = this.xy(c);
    const n = this.id(x + d[0], y + d[1]);
    return n < 0 ? null : { cell: n, d };
  }
  rayStep(c, d) { const r = this.walk(c, d); return r ? r.cell : -1; }
  // Two diagonal moves through the same square would cross like an X.
  // key = square*2 + orientation; the crossing move has key ^ 1.
  diagEdge(c, d) {
    if (!this.diag || d[0] === 0 || d[1] === 0) return null;
    const [x, y] = this.xy(c);
    const sx = Math.min(x, x + d[0]), sy = Math.min(y, y + d[1]);
    return (sy * this.w + sx) * 2 + (d[0] * d[1] > 0 ? 0 : 1);
  }
  edgeBetween(a, b) {
    const [ax, ay] = this.xy(a), [bx, by] = this.xy(b);
    return this.diagEdge(a, [bx - ax, by - ay]);
  }
  pathPoints(cells) { return cells.map((c) => this.pos(c)); }
  cellCorners(c) { const [x, y] = this.xy(c); return [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]; }
}

// Surface of an n x n x n cube spanning [0,n]^3. Arrows may bend over cube
// edges. The escape ray stays on the head's face: when it reaches the face
// edge the arrow flies off the cube in a straight line (tangential exit).
export class CubeTopology {
  constructor(n) {
    Object.assign(this, { kind: 'cube', n, cells: [], index: new Map() });
    for (const nr of N6) {
      const a = nr.findIndex((v) => v !== 0), u = (a + 1) % 3, v = (a + 2) % 3;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const p = [0, 0, 0];
        p[a] = nr[a] > 0 ? n : 0; p[u] = i + 0.5; p[v] = j + 0.5;
        this.index.set(this.key(p), this.cells.length);
        this.cells.push({ p, n: nr });
      }
    }
    this.size = this.cells.length;
  }
  key(p) { return p.map((v) => Math.round(v * 2)).join(','); }
  pos(c) { return this.cells[c].p; }
  normal(c) { return this.cells[c].n; }
  zone(c) { return N6.findIndex((t) => same(t, this.cells[c].n)); } // face
  dirsAt(c) { const nr = this.cells[c].n; return N6.filter((t) => dot(t, nr) === 0); }
  inFace(p, t) { const a = t.findIndex((v) => v !== 0); return p[a] > 0 && p[a] < this.n; }
  walk(c, t) {
    const { p, n: nr } = this.cells[c];
    const p2 = add(p, t);
    if (this.inFace(p2, t)) return { cell: this.index.get(this.key(p2)), d: t };
    // over the edge: continue on the neighbouring face, heading "down" it
    const p3 = add(add(p, t, 0.5), nr, -0.5);
    return { cell: this.index.get(this.key(p3)), d: neg(nr) };
  }
  rayStep(c, t) {
    const p2 = add(this.cells[c].p, t);
    return this.inFace(p2, t) ? this.index.get(this.key(p2)) : -1;
  }
  diagEdge() { return null; }
  edgeBetween() { return null; }
  cellCorners(c) {
    const { p, n: nr } = this.cells[c], ax = nr.findIndex((v) => v !== 0), u = (ax + 1) % 3, v = (ax + 2) % 3;
    return [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([du, dv]) => { const q = p.slice(); q[u] += du; q[v] += dv; return q; });
  }
  pathPoints(cells) {
    const pts = [this.pos(cells[0])];
    for (let i = 1; i < cells.length; i++) {
      const a = this.cells[cells[i - 1]], b = this.cells[cells[i]];
      if (!same(a.n, b.n)) pts.push(add(a.p, b.n, 0.5)); // point on the cube edge
      pts.push(b.p);
    }
    return pts;
  }
}

// Surface of a sphere, gridded by meridians and parallels. Borders cut the
// surface into 12 regions; an arrow body may bend across a border, but its
// escape ray stops there and the arrow flies off the sphere along the tangent
// (like the cube edges). The polar caps hold no cells.
// The regions start regular (6 meridians every 60°, the equator and the polar
// circles at ±60°, k x k cells each). shape.warp (0..1, grows with the level)
// then moves cells across the borders so they wind; shape.seed makes it
// repeatable.
// Cells: column i (longitude, wraps around), row j (latitude). Directions are
// [1,0] east, [-1,0] west, [0,1] north, [0,-1] south.
export const SPHERE = { sectors: 6, lat: Math.PI / 3 };
export class SphereTopology {
  constructor(k, shape = {}) {
    const W = SPHERE.sectors * k, H = 2 * k;
    // radius chosen so a cell on the equator is 1 x 1
    Object.assign(this, { kind: 'sphere', k, W, H, size: W * H, R: W / (2 * Math.PI), n: H });
    this.reg = new Int16Array(this.size);
    for (let c = 0; c < this.size; c++) {
      const [i, j] = this.ij(c);
      this.reg[c] = Math.floor(i / k) + SPHERE.sectors * Math.floor(j / k);
    }
    if (shape.warp > 0) this.warpBorders(shape.warp, shape.seed || 1);
    this.borders = this.borderSegments();
  }
  ij(c) { return [c % this.W, Math.floor(c / this.W)]; }
  nbrs(c) { return O4.map((d) => this.walk(c, d)).filter(Boolean).map((w) => w.cell); }

  // Hand border cells to the neighbouring region. A cell moves more readily when
  // it already touches the other region on two sides, which gives smooth bulges
  // instead of ragged teeth. Regions stay connected and keep a sensible size.
  warpBorders(amount, seed) {
    const rand = mulberry(seed), reg = this.reg, k = this.k;
    const count = new Int32Array(12);
    for (const r of reg) count[r]++;
    const minS = Math.round(k * k * 0.5), maxS = Math.round(k * k * 1.7);
    const tries = Math.round(amount * this.size * 2);
    for (let t = 0; t < tries; t++) {
      const c = Math.floor(rand() * this.size), a = reg[c];
      const ns = this.nbrs(c), other = ns.filter((n) => reg[n] !== a);
      if (!other.length) continue;
      const b = reg[other[Math.floor(rand() * other.length)]];
      const touch = ns.filter((n) => reg[n] === b).length;
      if (touch < 2 && rand() > 0.2) continue;
      if (count[a] <= minS || count[b] >= maxS) continue;
      if (!this.staysConnected(c, a, ns)) continue;
      reg[c] = b; count[a]--; count[b]++;
    }
  }
  // is region a still in one piece without cell c?
  staysConnected(c, a, ns) {
    const starts = ns.filter((n) => this.reg[n] === a);
    if (starts.length <= 1) return true;
    const seen = new Set([c, starts[0]]), todo = [starts[0]];
    let found = 1;
    while (todo.length && found < starts.length) {
      for (const n of this.nbrs(todo.pop())) {
        if (seen.has(n) || this.reg[n] !== a) continue;
        seen.add(n); todo.push(n);
        if (starts.includes(n)) found++;
      }
    }
    return found === starts.length;
  }
  // cell sides between two regions, as [u0, v0, u1, v1] in grid coordinates
  borderSegments() {
    const out = [];
    for (let c = 0; c < this.size; c++) {
      const [i, j] = this.ij(c);
      if (this.reg[c] !== this.reg[j * this.W + ((i + 1) % this.W)]) out.push([i + 1, j, i + 1, j + 1]);
      if (j + 1 < this.H && this.reg[c] !== this.reg[c + this.W]) out.push([i, j + 1, i + 1, j + 1]);
    }
    return out;
  }
  // grid coordinates (u along columns, v along rows; cell centres at +0.5) -> 3D
  sph(u, v) {
    const lon = (u / this.W) * 2 * Math.PI, lat = -SPHERE.lat + (v / this.H) * 2 * SPHERE.lat;
    const r = this.R, cl = Math.cos(lat);
    return [r * cl * Math.sin(lon), r * Math.sin(lat), r * cl * Math.cos(lon)];
  }
  pos(c) { const [i, j] = this.ij(c); return this.sph(i + 0.5, j + 0.5); }
  normal(c) { return this.pos(c).map((v) => v / this.R); }
  dirsAt() { return O4; }
  zone(c) { return this.reg[c]; } // region between borders
  walk(c, d) {
    const [i, j] = this.ij(c), j2 = j + d[1];
    if (j2 < 0 || j2 >= this.H) return null; // polar cap
    return { cell: j2 * this.W + ((i + d[0] + this.W) % this.W), d };
  }
  rayStep(c, d) {
    const w = this.walk(c, d);
    if (!w) return -1;
    return this.reg[c] === this.reg[w.cell] ? w.cell : -1;
  }
  diagEdge() { return null; }
  edgeBetween() { return null; }
  cellCorners(c) { const [i, j] = this.ij(c); return [this.sph(i, j), this.sph(i + 1, j), this.sph(i + 1, j + 1), this.sph(i, j + 1)]; }
  // cell centres plus a midpoint per step, so straight runs follow the curve
  pathPoints(cells) {
    const [i0, j0] = this.ij(cells[0]);
    let u = i0 + 0.5, v = j0 + 0.5;
    const pts = [this.sph(u, v)];
    for (let n = 1; n < cells.length; n++) {
      const [a] = this.ij(cells[n - 1]), [b, jb] = this.ij(cells[n]);
      let du = b - a;
      if (du > 1) du -= this.W; else if (du < -1) du += this.W;
      const dv = jb + 0.5 - v;
      pts.push(this.sph(u + du / 2, v + dv / 2));
      u += du; v += dv;
      pts.push(this.sph(u, v));
    }
    return pts;
  }
  // Exit path: along the grid line up to the region border, then straight on
  // along the tangent there (1 unit per step in the air).
  extend(a, k) {
    const head = a.cells[a.cells.length - 1], [i, j] = this.ij(head), [dx, dy] = a.dir;
    const u0 = i + 0.5, v0 = j + 0.5;
    // distance (in steps) from the head to the border it is heading for
    let m = 0;
    for (let c = head, n; (n = this.rayStep(c, a.dir)) >= 0; c = n) m++;
    const toB = m + 0.5;
    if (k <= toB) return this.sph(u0 + dx * k, v0 + dy * k);
    const bu = u0 + dx * toB, bv = v0 + dy * toB, b = this.sph(bu, bv);
    const e = 1e-3, b2 = this.sph(bu + dx * e, bv + dy * e);
    const t = b2.map((x, q) => x - b[q]), l = Math.hypot(...t);
    return b.map((x, q) => x + (t[q] / l) * (k - toB));
  }
}

function mulberry(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// shape: extra parameters of a level's board (sphere borders)
// Surface of two cubes of different sizes that touch or cross: A spans
// [0, n]^3, B spans o .. o + b. Cells are the unit squares on the outside of
// both. At an outer edge an arrow flies off, as on one cube; at an inner edge,
// where it meets the other cube's wall, it climbs the wall. A yellow outer edge
// (setting "Žuti bridovi") is no way out: the arrow goes on over it.
const D6 = (t) => (t[0] ? (t[0] > 0 ? 0 : 1) : t[1] ? (t[1] > 0 ? 2 : 3) : t[2] > 0 ? 4 : 5);

export class TwinTopology extends CubeTopology {
  constructor(n, { b, o, yellow = [] }) {
    super(0);
    Object.assign(this, { kind: 'twin', n, boxes: [[[0, 0, 0], [n, n, n]], [o, o.map((v) => v + b)]] });
    for (const [lo, hi] of this.boxes) for (const nr of N6) {
      const a = nr.findIndex((v) => v !== 0), u = (a + 1) % 3, v = (a + 2) % 3;
      for (let i = lo[u]; i < hi[u]; i++) for (let j = lo[v]; j < hi[v]; j++) {
        const p = [0, 0, 0];
        p[a] = nr[a] > 0 ? hi[a] : lo[a]; p[u] = i + 0.5; p[v] = j + 0.5;
        if (this.solid(add(p, nr, 0.5)) || this.index.has(this.key(p))) continue; // inside the other cube
        this.index.set(this.key(p), this.cells.length);
        this.cells.push({ p, n: nr });
      }
    }
    this.size = this.cells.length;
    // bounding box centre; R sets the drawing scale
    const lo = o.map((v) => Math.min(0, v)), hi = o.map((v) => Math.max(n, v + b));
    this.center = lo.map((v, i) => (v + hi[i]) / 2);
    let r = 0;
    for (const bx of this.boxes) for (let k = 0; k < 8; k++) r = Math.max(r, Math.hypot(...this.center.map((v, i) => bx[(k >> i) & 1][i] - v)));
    this.R = (r * 1.88) / 2.3;
    this.zones = this.cells.map(({ p, n: nr }) => D6(nr) + (this.inBox(add(p, nr, -0.5), 0) ? 0 : 6));
    this.outer = {}; // outer edges: 'zone-zone' -> steps [cell, direction, next cell] over it
    this.next = new Int32Array(this.size * 6).fill(-1); // escape ray steps
    for (let c = 0; c < this.size; c++) for (const t of this.dirsAt(c)) {
      const w = this.walk(c, t);
      if (!w.outer) { this.next[c * 6 + D6(t)] = w.cell; continue; }
      const key = [this.zone(c), this.zone(w.cell)].sort((x, y) => x - y).join('-');
      (this.outer[key] ||= []).push([c, t, w.cell]);
    }
    this.yellow = [];
    for (const key of yellow) this.addYellow(key);
  }
  // Open an edge, unless an arrow could then run round and round for ever.
  addYellow(key) {
    const steps = this.outer[key];
    for (const [c, t, w] of steps) this.next[c * 6 + D6(t)] = w;
    const loops = steps.some(([c, d]) => {
      for (let k = 0; k < this.size; k++) {
        const n = this.rayStep(c, d);
        if (n < 0) return false;
        d = rayDir(this, c, d, n); c = n;
      }
      return true;
    });
    if (loops) for (const [c, t] of steps) this.next[c * 6 + D6(t)] = -1;
    else this.yellow.push(key);
    return !loops;
  }
  // the yellow edges as unit segments, for drawing
  yellowSegments() {
    return this.yellow.flatMap((key) => this.outer[key].filter(([c, , w]) => c < w).map(([c, t]) => {
      const { p, n: nr } = this.cells[c], m = add(p, t, 0.5);
      const s = [t[1] * nr[2] - t[2] * nr[1], t[2] * nr[0] - t[0] * nr[2], t[0] * nr[1] - t[1] * nr[0]];
      return [add(m, s, -0.5), add(m, s, 0.5)];
    }));
  }
  // outward normal at a point of an arrow that moves in direction u there (null in the air)
  normalAt(p, u) {
    return N6.find((nr) => Math.abs(dot(nr, u)) < 0.5 && this.solid(add(p, nr, -0.2)) && !this.solid(add(p, nr, 0.2))) || null;
  }
  inBox(p, k) { const [lo, hi] = this.boxes[k]; return p.every((v, i) => v > lo[i] && v < hi[i]); }
  solid(p) { return this.inBox(p, 0) || this.inBox(p, 1); }
  zone(c) { return this.zones[c]; }
  walk(c, t) {
    const { p, n: nr } = this.cells[c], at = (q) => this.index.get(this.key(q)), side = add(p, t);
    if (this.solid(add(side, nr, 0.5))) return { cell: at(add(add(p, t, 0.5), nr, 0.5)), d: nr }; // up the wall
    if (this.solid(add(side, nr, -0.5))) return { cell: at(side), d: t };
    return { cell: at(add(add(p, t, 0.5), nr, -0.5)), d: neg(nr), outer: true }; // over the edge
  }
  rayStep(c, t) { return this.next[c * 6 + D6(t)]; }
  pathPoints(cells) {
    const pts = [this.pos(cells[0])];
    for (let i = 1; i < cells.length; i++) {
      const a = this.cells[cells[i - 1]], b = this.cells[cells[i]];
      // point on the edge, outer or inner
      if (!same(a.n, b.n)) pts.push(add(a.p, b.n, dot(add(b.p, a.p, -1), b.n)));
      pts.push(b.p);
    }
    return pts;
  }
  extend(a, k) {
    let c = a.cells[a.cells.length - 1], d = a.dir, edge = null;
    for (; k > 0; k--) {
      const n = this.rayStep(c, d), d0 = d;
      if (n < 0) return add(this.pos(c), d, k);
      d = rayDir(this, c, d, n);
      edge = d === d0 ? null : add(this.pos(c), d0, 0.5); // it turns on an edge
      c = n;
    }
    return edge ? [edge, this.pos(c)] : this.pos(c);
  }
  // is there something solid between p and a viewer far away in direction V?
  hides(p, V) {
    for (const [lo, hi] of this.boxes) {
      let t0 = 1e-3, t1 = Infinity;
      for (let i = 0; i < 3 && t0 < t1; i++) {
        const l = lo[i] + 1e-3 - p[i], h = hi[i] - 1e-3 - p[i];
        if (Math.abs(V[i]) < 1e-9) { if (l > 0 || h < 0) t1 = -1; continue; }
        const x = l / V[i], y = h / V[i];
        t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y));
      }
      if (t0 < t1) return true;
    }
    return false;
  }
  // The outside as rectangles facing V, back to front. Space is cut by the
  // planes of both cubes into blocks; a block can only hide blocks that come
  // earlier in this order along every axis, so painting in order is enough.
  patches(V) {
    const cuts = [0, 1, 2].map((i) => [...new Set(this.boxes.flatMap((b) => [b[0][i], b[1][i]]))].sort((x, y) => x - y));
    const seq = cuts.map((c, i) => { const s = [...Array(c.length - 1).keys()]; return V[i] < 0 ? s.reverse() : s; });
    const out = [];
    for (const i of seq[0]) for (const j of seq[1]) for (const k of seq[2]) {
      const lo = [i, j, k].map((q, x) => cuts[x][q]), hi = [i, j, k].map((q, x) => cuts[x][q + 1]);
      const mid = lo.map((v, x) => (v + hi[x]) / 2);
      if (!this.solid(mid)) continue;
      for (const nr of N6) {
        if (dot(nr, V) <= 1e-6) continue;
        const ax = nr.findIndex((v) => v !== 0), u = (ax + 1) % 3, v = (ax + 2) % 3, val = nr[ax] > 0 ? hi[ax] : lo[ax];
        const over = mid.slice(); over[ax] = val + nr[ax] * 0.5;
        if (this.solid(over)) continue;
        // sides in drawing order (v0, u1, v1, u0): a real edge, or the face goes on?
        const edges = [[v, lo[v] - 0.5], [u, hi[u] + 0.5], [v, hi[v] + 0.5], [u, lo[u] - 0.5]].map(([x, s]) => {
          const q = mid.slice(), r = over.slice(); q[x] = s; r[x] = s;
          return !this.solid(q) || this.solid(r);
        });
        out.push({ n: nr, ax, u, v, val, u0: lo[u], u1: hi[u], v0: lo[v], v1: hi[v], second: !this.inBox(mid, 0), edges });
      }
    }
    return out;
  }
}

// direction of an escape ray after the step c -> n: it turns where it climbs a
// wall or goes over a yellow edge
export function rayDir(topo, c, d, n) {
  if (topo.kind !== 'twin') return d;
  const x = dot(d, topo.normal(n));
  return x < 0 ? topo.normal(c) : x > 0 ? neg(topo.normal(c)) : d;
}

// Up to `count` yellow edges for a level (edges at least 3 cells long).
export function pickYellow(n, shape, level, count) {
  const topo = new TwinTopology(n, shape), rand = mulberry(level * 7919 + 31);
  const keys = Object.keys(topo.outer).filter((k) => topo.outer[k].length >= 6);
  for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  for (const k of keys) { if (topo.yellow.length >= count) break; topo.addYellow(k); }
  return topo.yellow;
}

// Two cubes for a level: the second sits on a face of the first, crosses its
// edge, or crosses its corner, and sinks in deeper on higher levels.
export function twinShape(n, level) {
  const rand = mulberry(level * 7919 + 29), t = Math.min(1, (level - 1) / 199);
  const kind = (level - 1) % 3; // 0 face (touching), 1 edge, 2 corner
  let b = Math.round(n * (0.65 + 0.3 * rand()));
  b = Math.max(3, Math.min(b, n - [3, 2, 1][kind]));
  const m = Math.max(1, Math.round(b * (0.35 + 0.2 * t))); // overlap
  const axes = [0, 1, 2], o = [0, 0, 0];
  for (let i = 2; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [axes[i], axes[j]] = [axes[j], axes[i]]; }
  const signs = axes.map(() => (rand() < 0.5 ? 1 : -1));
  if (kind === 2 && signs.every((s) => s === signs[0])) signs[0] = -signs[0]; // not hidden behind at the start
  axes.forEach((ax, i) => {
    if (i <= kind) { const k = kind === 0 ? 0 : m; o[ax] = signs[i] > 0 ? n - k : k - b; }
    else o[ax] = 1 + Math.floor(rand() * (n - b - 1));
  });
  return { b, o };
}

export function makeTopology(mode, size, shape) {
  if (mode === 'twin') return new TwinTopology(size, shape);
  if (mode === 'cube') return new CubeTopology(size);
  if (mode === 'sphere') return new SphereTopology(size, shape);
  return new FlatTopology(size, size, mode === 'diag');
}
