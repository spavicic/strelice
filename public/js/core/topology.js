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

export const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
export const neg = (a) => a.map((v) => -v);
export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export const same = (a, b) => a.every((v, i) => v === b[i]);

const O4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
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

// Surface of a sphere, gridded by meridians and parallels. Six meridians (every
// 60°), the equator and the two polar circles (±60°) are borders: they cut the
// surface into 12 regions of k x k cells. An arrow body may bend across a
// border, but its escape ray stops there and the arrow flies off the sphere
// along the tangent (like the cube edges). The polar caps hold no cells.
// Cells: column i (longitude, wraps around), row j (latitude). Directions are
// [1,0] east, [-1,0] west, [0,1] north, [0,-1] south.
export const SPHERE = { sectors: 6, lat: Math.PI / 3 };
export class SphereTopology {
  constructor(k) {
    const W = SPHERE.sectors * k, H = 2 * k;
    // radius chosen so a cell on the equator is 1 x 1
    Object.assign(this, { kind: 'sphere', k, W, H, size: W * H, R: W / (2 * Math.PI), n: H });
  }
  ij(c) { return [c % this.W, Math.floor(c / this.W)]; }
  region(i, j) { return Math.floor(i / this.k) + SPHERE.sectors * Math.floor(j / this.k); }
  // grid coordinates (u along columns, v along rows; cell centres at +0.5) -> 3D
  sph(u, v) {
    const lon = (u / this.W) * 2 * Math.PI, lat = -SPHERE.lat + (v / this.H) * 2 * SPHERE.lat;
    const r = this.R, cl = Math.cos(lat);
    return [r * cl * Math.sin(lon), r * Math.sin(lat), r * cl * Math.cos(lon)];
  }
  pos(c) { const [i, j] = this.ij(c); return this.sph(i + 0.5, j + 0.5); }
  normal(c) { return this.pos(c).map((v) => v / this.R); }
  dirsAt() { return O4; }
  walk(c, d) {
    const [i, j] = this.ij(c), j2 = j + d[1];
    if (j2 < 0 || j2 >= this.H) return null; // polar cap
    return { cell: j2 * this.W + ((i + d[0] + this.W) % this.W), d };
  }
  rayStep(c, d) {
    const w = this.walk(c, d);
    if (!w) return -1;
    const [i, j] = this.ij(c), [i2, j2] = this.ij(w.cell);
    return this.region(i, j) === this.region(i2, j2) ? w.cell : -1;
  }
  diagEdge() { return null; }
  edgeBetween() { return null; }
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
    const [i, j] = this.ij(a.cells[a.cells.length - 1]), [dx, dy] = a.dir;
    const u0 = i + 0.5, v0 = j + 0.5;
    // distance (in steps) from the head to the border it is heading for
    const lo = (x) => Math.floor(x / this.k) * this.k;
    const toB = dx > 0 ? lo(i) + this.k - u0 : dx < 0 ? u0 - lo(i) : dy > 0 ? lo(j) + this.k - v0 : v0 - lo(j);
    if (k <= toB) return this.sph(u0 + dx * k, v0 + dy * k);
    const bu = u0 + dx * toB, bv = v0 + dy * toB, b = this.sph(bu, bv);
    const e = 1e-3, b2 = this.sph(bu + dx * e, bv + dy * e);
    const t = b2.map((x, q) => x - b[q]), l = Math.hypot(...t);
    return b.map((x, q) => x + (t[q] / l) * (k - toB));
  }
}

export function makeTopology(mode, size) {
  if (mode === 'cube') return new CubeTopology(size);
  if (mode === 'sphere') return new SphereTopology(size);
  return new FlatTopology(size, size, mode === 'diag');
}
