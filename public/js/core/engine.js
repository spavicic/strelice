// Game engine: rules, collision detection, solver. No rendering in here.
import { makeTopology, ROCK, rayDir } from './topology.js';

// what an arrow bumps into when its way out is blocked by a rock
const ROCK_HIT = { id: -1, rock: true };

export function cumulative(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(...pts[i].map((v, k) => v - pts[i - 1][k])));
  return c;
}

export class Engine {
  constructor(level) {
    this.level = level;
    this.topo = makeTopology(level.mode, level.size, level.shape);
    this.occ = new Int32Array(this.topo.size).fill(-1);
    this.edges = new Map(); // diagonal body moves -> arrow id
    this.arrows = level.arrows.map((a) => {
      const pts = this.topo.pathPoints(a.cells);
      const arrow = { ...a, state: 'ACTIVE', pts, len: cumulative(pts).at(-1), edges: [] };
      for (let i = 1; i < a.cells.length; i++) {
        const e = this.topo.edgeBetween(a.cells[i - 1], a.cells[i]);
        if (e !== null) arrow.edges.push(e);
      }
      return arrow;
    });
    this.rocks = level.rocks || [];
    for (const c of this.rocks) this.occ[c] = ROCK;
    for (const a of this.arrows) {
      for (const c of a.cells) this.occ[c] = a.id;
      for (const e of a.edges) this.edges.set(e, a.id);
    }
    this.lives = level.lives;
    this.hints = 3;
    this.over = false;
  }

  head(a) { return a.cells[a.cells.length - 1]; }

  // Cast the escape ray from the arrow head.
  // -> { blocker: arrow|null, steps } (steps = cells travelled before the hit / exit)
  probe(a) {
    let c = this.head(a), d = a.dir, k = 0;
    for (;;) {
      const n = this.topo.rayStep(c, d);
      k++;
      if (n < 0) return { blocker: null, steps: k };
      const e = this.topo.diagEdge(c, d);
      if (e !== null && this.edges.has(e ^ 1)) return { blocker: this.arrows[this.edges.get(e ^ 1)], steps: k - 0.5 };
      if (this.occ[n] === ROCK) return { blocker: ROCK_HIT, steps: k };
      if (this.occ[n] >= 0) return { blocker: this.arrows[this.occ[n]], steps: k };
      d = rayDir(this.topo, c, d, n); c = n;
    }
  }

  // the key arrow that still keeps this arrow locked, or null
  lockedBy(a) {
    if (a.lock === undefined) return null;
    const k = this.arrows[a.lock];
    return k.state === 'ACTIVE' ? k : null;
  }

  // Player taps an arrow.
  // Special arrows: ice breaks on the first tap; a locked arrow does not move
  // until its key arrow is out. Neither costs a life.
  tap(a) {
    if (this.over || a.state !== 'ACTIVE') return null;
    if (a.ice) { a.ice = false; return { ice: true }; }
    const key = this.lockedBy(a);
    if (key) return { locked: true, key };
    const r = this.probe(a);
    if (!r.blocker) {
      this.remove(a);
      if (this.remaining() === 0) this.over = 'won';
      return { ok: true, ...r };
    }
    this.lives--;
    if (this.lives <= 0) this.over = 'lost';
    return { ok: false, ...r };
  }

  remove(a) {
    a.state = 'MOVING';
    for (const c of a.cells) this.occ[c] = -1;
    for (const e of a.edges) this.edges.delete(e);
  }

  remaining() { return this.arrows.reduce((n, a) => n + (a.state === 'ACTIVE'), 0); }

  freeArrows() { return this.arrows.filter((a) => a.state === 'ACTIVE' && !this.lockedBy(a) && !this.probe(a).blocker); }

  hint() {
    if (this.over || this.hints <= 0) return null;
    const free = this.freeArrows();
    if (!free.length) return null;
    this.hints--;
    return free[Math.floor(Math.random() * free.length)];
  }

  // Greedy solver. Removing an arrow never creates a new obstacle, so any
  // free arrow is a correct move and greedy removal solves every solvable level.
  static solve(level) {
    const e = new Engine(level);
    const solution = [];
    for (;;) {
      const free = e.freeArrows();
      if (!free.length) break;
      for (const a of free) { e.remove(a); solution.push(a.id); }
    }
    return { solvable: e.remaining() === 0, solution };
  }
}
