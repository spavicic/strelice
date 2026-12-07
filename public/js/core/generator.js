// Procedural level generator ("reverse generation").
//
// Arrows are added one at a time. A new arrow is only accepted if its escape
// ray is clear of the arrows that already exist; it may block older arrows.
// Removing arrows in reverse order of creation therefore always works, so
// every level is solvable by construction (the tests also run the solver).

import { makeTopology, neg, dot, same } from './topology.js';

export const MODES = {
  flat: { id: 'flat', name: 'Ravno', desc: 'Vodoravno i okomito' },
  diag: { id: 'diag', name: 'Koso', desc: 'Ravno + dijagonale' },
  cube: { id: 'cube', name: 'Kocka 3D', desc: 'Strelice po površini kocke' },
};

export const TIERS = ['Lako', 'Srednje', 'Teško', 'Ekspert'];

export const PALETTE = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#d6336c', '#5c7cfa', '#66a80f', '#c2255c'];

export function rng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = ([a, b], t) => a + (b - a) * Math.max(0, Math.min(1, t));

// Difficulty curve: Easy (1-10) · Medium (11-30) · Hard (31-60) · Expert (61+)
const TIER_PARAMS = [
  { from: 1, to: 10, size: [6, 9], cube: [4, 6], turns: [1, 1], fill: [0.4, 0.55], lives: 5 },
  { from: 11, to: 30, size: [10, 15], cube: [7, 10], turns: [2, 3], fill: [0.6, 0.68], lives: 3 },
  { from: 31, to: 60, size: [16, 25], cube: [11, 15], turns: [4, 6], fill: [0.72, 0.8], lives: 3 },
  { from: 61, to: 100, size: [26, 40], cube: [16, 20], turns: [8, 12], fill: [0.82, 0.9], lives: 2 },
];

export function difficulty(mode, level) {
  const tier = TIER_PARAMS.findIndex((t) => level <= t.to) === -1 ? 3 : TIER_PARAMS.findIndex((t) => level <= t.to);
  const T = TIER_PARAMS[tier];
  const t = (level - T.from) / Math.max(1, T.to - T.from);
  let size = Math.round(lerp(mode === 'cube' ? T.cube : T.size, t));
  if (mode === 'diag') size = Math.max(5, Math.round(size * 0.85));
  const turns = Math.round(lerp(T.turns, t));
  return {
    tier, size, turns, lives: T.lives,
    fill: lerp(T.fill, t),
    minLen: 2,
    maxLen: Math.min(3 + turns * 2, 28),
    straight: 0.6,
  };
}

export function generateLevel(mode, level) {
  const P = difficulty(mode, level);
  const topo = makeTopology(mode, P.size);
  const rand = rng(({ flat: 1, diag: 2, cube: 3 }[mode]) * 1000003 + level * 7919);
  const occ = new Int32Array(topo.size).fill(-1);
  const edges = new Set();          // diagonal moves already used by arrow bodies
  const arrows = [];
  const target = P.fill * topo.size;
  let used = 0, fails = 0;

  const shuffle = (a) => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  function randomFree() {
    for (let i = 0; i < 40; i++) {
      const c = Math.floor(rand() * topo.size);
      if (occ[c] < 0) return c;
    }
    return -1;
  }

  // escape ray from the head; null if blocked
  function ray(head, d) {
    const cells = new Set(), crossings = new Set();
    let c = head;
    for (;;) {
      const n = topo.rayStep(c, d);
      if (n < 0) return { cells, crossings };
      const e = topo.diagEdge(c, d);
      if (e !== null) { if (edges.has(e ^ 1)) return null; crossings.add(e); }
      if (occ[n] >= 0) return null;
      cells.add(n); c = n;
    }
  }

  function grow(head, d, r) {
    const cells = [head], own = new Set(cells), ownEdges = new Set();
    const L = P.minLen + Math.floor(rand() * (P.maxLen - P.minLen + 1));
    let cur = head, travel = d, turns = 0;
    while (cells.length < L) {
      let cands;
      if (cells.length === 1) cands = [d]; // last segment points where the arrow goes
      else {
        cands = shuffle(topo.dirsAt(cur).filter((nd) => dot(nd, travel) >= 0 && (turns < P.turns || same(nd, travel))));
        const si = cands.findIndex((nd) => same(nd, travel));
        if (si > 0 && rand() < P.straight) cands.unshift(cands.splice(si, 1)[0]);
      }
      let moved = false;
      for (const nd of cands) {
        const w = topo.walk(cur, neg(nd));
        if (!w) continue;
        const pc = w.cell;
        if (occ[pc] >= 0 || own.has(pc) || r.cells.has(pc)) continue;
        const e = topo.diagEdge(pc, nd);
        if (e !== null && (edges.has(e ^ 1) || ownEdges.has(e ^ 1) || r.crossings.has(e ^ 1))) continue;
        cells.unshift(pc); own.add(pc);
        if (e !== null) ownEdges.add(e);
        if (!same(nd, travel)) turns++;
        travel = neg(w.d); cur = pc; moved = true;
        break;
      }
      if (!moved) break;
    }
    return { cells, edges: ownEdges };
  }

  function tryArrow(head = randomFree()) {
    if (head < 0 || occ[head] >= 0) return null;
    for (const d of shuffle(topo.dirsAt(head))) {
      const r = ray(head, d);
      if (!r) continue;
      const body = grow(head, d, r);
      if (body.cells.length >= P.minLen) return { cells: body.cells, dir: d, edges: body.edges };
    }
    return null;
  }

  function commit(a) {
    const id = arrows.length;
    for (const c of a.cells) occ[c] = id;
    for (const e of a.edges) edges.add(e);
    used += a.cells.length;
    arrows.push({ id, cells: a.cells, dir: a.dir });
  }

  // phase 1: random heads; phase 2: sweep every free cell to fill the gaps
  while (used < target && fails < 200) {
    const a = tryArrow();
    if (a) { commit(a); fails = 0; } else fails++;
  }
  for (const c of shuffle([...Array(topo.size).keys()])) {
    if (used >= target) break;
    const a = tryArrow(c);
    if (a) commit(a);
  }

  const colors = shuffle(PALETTE);
  arrows.forEach((a, i) => { a.color = colors[i % colors.length]; });
  return { id: level, mode, size: P.size, lives: P.lives, difficulty: P.tier, arrows };
}
