// Board topologies. The game rules only talk to these methods, so the same
// engine, generator and solver run on a flat grid, a diagonal grid and the
// surface of a cube.
//
//   size              number of cells (cells are integer ids 0..size-1)
//   pos(c)            geometric centre of a cell ([x,y] or [x,y,z])
//   dirsAt(c)         directions an arrow may point / move in at cell c
//   walk(c, d)        neighbour in direction d, following the surface
//                     -> { cell, d } (d = direction at the new cell) or null
//   rayStep(c, d)     neighbour along the escape ray, never wrapping (-1 = off the board)
//   diagEdge(c, d)    for a diagonal move: key of the crossed square side, else null
//   pathPoints(cells) polyline through the cells (adds cube-edge points)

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

export function makeTopology(mode, size) {
  return mode === 'cube' ? new CubeTopology(size) : new FlatTopology(size, size, mode === 'diag');
}
