// Procedural level generator ("reverse generation" + difficulty tuning).
//
// 1. Build: arrows are added one at a time. A new arrow is only accepted if its
//    escape ray is clear of the arrows that already exist; it may block older
//    arrows. Removing arrows in reverse order of creation therefore always
//    works, so the board starts out solvable. Among a few candidate arrows the
//    one that blocks the most still-free arrows wins ("interlock").
// 2. Score: the board is played greedily and every move is rated
//    (arrows left + 1) / (free arrows + 1); the mean is the difficulty score.
//    Few free arrows among many = hard.
// 3. Tighten: arrows are turned around one by one; a flip is kept only if the
//    board stays solvable and the score goes up, until the level's target.
// 4. Several candidate boards are built and the one closest to the target wins.
// Everything uses a seeded RNG, so a level number always gives the same board.

import { makeTopology, neg, dot, same, ROCK } from './topology.js';

export const MODES = {
  flat: { id: 'flat', name: 'Ravno', desc: 'Vodoravno i okomito' },
  diag: { id: 'diag', name: 'Koso', desc: 'Ravno + dijagonale' },
  cube: { id: 'cube', name: 'Kocka', desc: 'Strelice po površini kocke' },
  sphere: { id: 'sphere', name: 'Kugla', desc: 'Strelice po površini kugle' },
};

export const TIERS = ['Teško', 'Vrlo teško', 'Ekspert', 'Majstor'];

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

// Four categories of 50 levels. score = target difficulty score (see above),
// interlock = candidate arrows compared per placement, lenPow < 1 favours long
// arrows, straight = chance to keep going straight while growing a body.
const TIER_PARAMS = [
  { from: 1, to: 50, size: [14, 20], cube: [9, 12], turns: [3, 5], fill: [0.7, 0.76], lives: 3, score: [2.4, 3.2], interlock: [2, 3], lenPow: [0.8, 0.7], straight: [0.5, 0.42] },
  { from: 51, to: 100, size: [20, 26], cube: [12, 14], turns: [5, 7], fill: [0.76, 0.8], lives: 3, score: [3.2, 4.2], interlock: [3, 4], lenPow: [0.7, 0.6], straight: [0.42, 0.35] },
  { from: 101, to: 150, size: [26, 33], cube: [14, 17], turns: [7, 9], fill: [0.8, 0.85], lives: 2, score: [4.2, 5.3], interlock: [4, 5], lenPow: [0.6, 0.5], straight: [0.35, 0.28] },
  { from: 151, to: 200, size: [33, 40], cube: [17, 20], turns: [9, 12], fill: [0.85, 0.9], lives: 2, score: [5.3, 6.5], interlock: [5, 6], lenPow: [0.5, 0.4], straight: [0.28, 0.2] },
];

export function difficulty(mode, level) {
  let tier = TIER_PARAMS.findIndex((t) => level <= t.to);
  if (tier < 0) tier = TIER_PARAMS.length - 1;
  const T = TIER_PARAMS[tier];
  const t = (level - T.from) / Math.max(1, T.to - T.from);
  let size = Math.round(lerp(mode === 'cube' || mode === 'sphere' ? T.cube : T.size, t));
  // sphere: size = cells per region side (12 regions vs 6 cube faces)
  if (mode === 'sphere') size = Math.max(5, Math.round(size * 0.75));
  if (mode === 'diag') size = Math.max(5, Math.round(size * 0.85));
  const turns = Math.round(lerp(T.turns, t));
  return {
    tier, size, turns, lives: T.lives,
    fill: lerp(T.fill, t),
    minLen: 2,
    maxLen: Math.min(4 + turns * 2, 28),
    straight: lerp(T.straight, t),
    lenPow: lerp(T.lenPow, t),
    interlock: Math.round(lerp(T.interlock, t)),
    score: lerp(T.score, t),
    gapFill: tier >= 2, // Ekspert, Majstor: fill the gaps with blocked arrows
    warp: Math.max(0, Math.min(1, (level - 1) / 199)), // sphere: how much the borders wind
  };
}

// ---------- 1. build one board ----------
function build(topo, P, rand, rocks = []) {
  const occ = new Int32Array(topo.size).fill(-1);
  for (const c of rocks) occ[c] = ROCK;
  const edges = new Set();          // diagonal moves already used by arrow bodies
  const rays = new Map();           // cell -> ids of arrows whose escape ray passes it
  const free = new Set();           // arrows nobody blocks (yet)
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
    const L = P.minLen + Math.floor(Math.pow(rand(), P.lenPow) * (P.maxLen - P.minLen + 1));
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
      if (body.cells.length >= P.minLen) return { cells: body.cells, dir: d, edges: body.edges, ray: r.cells };
    }
    return null;
  }

  // how many still-free arrows this body would block
  function blocks(a) {
    const hit = new Set();
    for (const c of a.cells) for (const id of rays.get(c) || []) if (free.has(id)) hit.add(id);
    return hit.size;
  }

  function commit(a) {
    const id = arrows.length;
    for (const c of a.cells) {
      occ[c] = id;
      for (const o of rays.get(c) || []) free.delete(o);
    }
    for (const c of a.ray) { if (!rays.has(c)) rays.set(c, []); rays.get(c).push(id); }
    for (const e of a.edges) edges.add(e);
    free.add(id);
    used += a.cells.length;
    arrows.push({ id, cells: a.cells, dir: a.dir });
  }

  // phase 1: best of a few random candidates; phase 2: sweep every free cell to fill the gaps
  while (used < target && fails < 200) {
    let best = null, bestK = -1;
    for (let k = 0; k < P.interlock; k++) {
      const a = tryArrow();
      if (!a) continue;
      const s = blocks(a) + a.cells.length * 0.05;
      if (s > bestK) { best = a; bestK = s; }
    }
    if (best) { commit(best); fails = 0; } else fails++;
  }
  for (const c of shuffle([...Array(topo.size).keys()])) {
    if (used >= target) break;
    const a = tryArrow(c);
    if (a) commit(a);
  }
  if (P.gapFill) gapFill();
  return arrows;

  // ray up to the first obstacle (being blocked is fine here)
  function rayTo(head, d) {
    const cells = new Set(), crossings = new Set();
    let c = head;
    for (;;) {
      const n = topo.rayStep(c, d);
      if (n < 0) break;
      const e = topo.diagEdge(c, d);
      if (e !== null) { if (edges.has(e ^ 1)) break; crossings.add(e); }
      if (occ[n] >= 0) break;
      cells.add(n); c = n;
    }
    return { cells, crossings };
  }

  // phase 3: arrows whose way out is blocked. They make the board denser
  // without adding free arrows; each one must keep the board solvable.
  function gapFill() {
    const order = shuffle([...Array(topo.size).keys()]);
    for (let pass = 0; pass < 2 && used < target; pass++) {
      for (const c of order) {
        if (used >= target) break;
        if (occ[c] >= 0) continue;
        for (const d of shuffle(topo.dirsAt(c))) {
          const r = rayTo(c, d);
          const body = grow(c, d, r);
          if (body.cells.length < P.minLen) continue;
          arrows.push({ id: arrows.length, cells: body.cells, dir: d });
          const ok = analyse(topo, arrows, rocks).solvable;
          arrows.pop();
          if (ok) { commit({ cells: body.cells, dir: d, edges: body.edges, ray: r.cells }); break; }
        }
      }
    }
  }
}

// ---------- 2. score a board (greedy play) ----------
// -> { solvable, score, free0, order }. Removing an arrow never blocks another
// one, so greedy play solves every solvable board. Rocks never move; a locked
// arrow (a.lock = id of its key arrow) waits until the key arrow is out.
export function analyse(topo, arrows, rocks = []) {
  const occ = new Int32Array(topo.size).fill(-1);
  for (const c of rocks) occ[c] = ROCK;
  const edges = new Map();
  for (const a of arrows) {
    for (const c of a.cells) occ[c] = a.id;
    for (let i = 1; i < a.cells.length; i++) {
      const e = topo.edgeBetween(a.cells[i - 1], a.cells[i]);
      if (e !== null) edges.set(e, a.id);
    }
  }
  const blocker = (a) => {
    let c = a.cells[a.cells.length - 1];
    for (;;) {
      const n = topo.rayStep(c, a.dir);
      if (n < 0) return -1;
      const e = topo.diagEdge(c, a.dir);
      if (e !== null && edges.has(e ^ 1)) return edges.get(e ^ 1);
      if (occ[n] >= 0) return occ[n];
      c = n;
    }
  };
  const gone = new Set();
  const holdsUp = (a) => (a.lock !== undefined && !gone.has(a.lock) ? a.lock : blocker(a));
  const waiting = new Map(), free = [], order = [];
  const wait = (b, a) => { if (!waiting.has(b)) waiting.set(b, []); waiting.get(b).push(a); };
  for (const a of arrows) { const b = holdsUp(a); if (b < 0) free.push(a); else wait(b, a); }
  const free0 = free.length;
  let left = arrows.length, sum = 0, steps = 0;
  while (free.length) {
    sum += (left + 1) / (free.length + 1); steps++;
    const a = free.pop(); left--;
    gone.add(a.id); order.push(a.id);
    for (const c of a.cells) occ[c] = -1;
    for (let i = 1; i < a.cells.length; i++) {
      const e = topo.edgeBetween(a.cells[i - 1], a.cells[i]);
      if (e !== null) edges.delete(e);
    }
    for (const w of waiting.get(a.id) || []) { const b = holdsUp(w); if (b < 0) free.push(w); else wait(b, w); }
    waiting.delete(a.id);
  }
  return { solvable: left === 0, score: sum / Math.max(1, steps), free0: free0 / Math.max(1, arrows.length), order };
}

// ---------- 3. tighten: turn arrows around while it makes the board harder ----------
function flipped(topo, a) {
  const [t0, t1] = a.cells;
  for (const d of topo.dirsAt(t1)) {
    const w = topo.walk(t1, d);
    if (w && w.cell === t0) return { ...a, cells: a.cells.slice().reverse(), dir: w.d };
  }
  return null;
}

function tighten(topo, arrows, P, rand, tries, rocks) {
  let cur = analyse(topo, arrows, rocks);
  for (let k = 0; k < tries && cur.score < P.score; k++) {
    const i = Math.floor(rand() * arrows.length);
    const f = flipped(topo, arrows[i]);
    if (!f) continue;
    const old = arrows[i];
    arrows[i] = f;
    const r = analyse(topo, arrows, rocks);
    if (r.solvable && r.score > cur.score) cur = r; else arrows[i] = old;
  }
  return cur;
}

// ---------- 5. special arrows (optional, setting "Posebne strelice") ----------
// Rocks are placed before the arrows (they shape the board), ice and key/lock
// pairs are added afterwards. Their number grows with the level.
function pickRocks(topo, level, rand) {
  const t = (level - 1) / 199, n = Math.round(topo.size * (0.012 + 0.02 * t));
  const rocks = new Set();
  for (let k = 0; rocks.size < n && k < n * 20; k++) rocks.add(Math.floor(rand() * topo.size));
  return [...rocks];
}
function addIce(arrows, level, rand) {
  const t = (level - 1) / 199, n = Math.round(arrows.length * (0.06 + 0.1 * t));
  for (let k = 0; k < n; k++) arrows[Math.floor(rand() * arrows.length)].ice = true;
}
// A lock goes on an arrow that would come free early, its key on one that needs
// work first. A pair is kept only if the level stays solvable.
function addLocks(topo, arrows, rocks, level, rand) {
  const pairs = Math.min(6, 1 + Math.floor(level / 40));
  const { order } = analyse(topo, arrows, rocks), n = order.length, used = new Set();
  let p = 0;
  for (let k = 0; p < pairs && k < pairs * 30; k++) {
    const L = order[Math.floor(rand() * n * 0.35)], K = order[Math.floor(n * 0.45 + rand() * n * 0.5)];
    if (L === K || used.has(L) || used.has(K) || K === undefined) continue;
    arrows[L].lock = K;
    if (analyse(topo, arrows, rocks).solvable) {
      arrows[L].pair = p; arrows[K].keyOf = p; used.add(L); used.add(K); p++;
    } else delete arrows[L].lock;
  }
}

// ---------- 4. level = best of a few candidates ----------
// opts.specials: rocks, ice and key/lock arrows
export function generateLevel(mode, level, opts = {}) {
  const P = difficulty(mode, level);
  const shape = mode === 'sphere' ? { warp: P.warp, seed: level * 7919 + 17 } : undefined;
  const topo = makeTopology(mode, P.size, shape);
  const rand = rng(({ flat: 1, diag: 2, cube: 3, sphere: 4 }[mode]) * 1000003 + level * 7919);
  const rocks = opts.specials ? pickRocks(topo, level, rand) : [];
  // keep the work per level roughly constant: fewer candidates on big boards
  const candidates = Math.max(2, Math.min(6, Math.round(6000 / topo.size)));
  const effort = mode === 'cube' ? 1 : 1 + P.tier; // flat boards are cheap to score
  const tries = Math.round((effort * Math.min(400, 40000 / Math.sqrt(topo.size))) / candidates);
  let best = null;
  for (let k = 0; k < candidates; k++) {
    const arrows = build(topo, P, rand, rocks);
    const r = tighten(topo, arrows, P, rand, tries, rocks);
    const miss = Math.abs(r.score - P.score) + (r.score < P.score ? 0 : 0.5); // prefer reaching it from below
    if (!best || miss < best.miss) best = { arrows, miss, ...r };
    if (Math.abs(r.score - P.score) < 0.15) break;
  }
  const colors = rng(level * 31 + 7);
  const pal = PALETTE.slice().sort(() => colors() - 0.5);
  best.arrows.forEach((a, i) => { a.id = i; a.color = pal[i % pal.length]; });
  if (opts.specials) {
    addIce(best.arrows, level, rand);
    addLocks(topo, best.arrows, rocks, level, rand);
  }
  return { id: level, mode, size: P.size, shape, lives: P.lives, difficulty: P.tier, score: best.score, arrows: best.arrows, rocks };
}
