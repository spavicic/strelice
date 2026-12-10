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

import { makeTopology, neg, dot, same, ROCK, rayDir, twinShape, pickYellow } from './topology.js';

export const MODES = {
  flat: { id: 'flat', name: 'Ravno', desc: 'Vodoravno i okomito' },
  diag: { id: 'diag', name: 'Koso', desc: 'Ravno + dijagonale' },
  cube: { id: 'cube', name: 'Kocka', desc: 'Strelice po površini kocke' },
  sphere: { id: 'sphere', name: 'Kugla', desc: 'Strelice po površini kugle' },
  twin: { id: 'twin', name: 'Dvije kocke', desc: 'Kocke koje se diraju ili sijeku' },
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
// Cube, sphere and two cubes only: cube / twin = face size, cubeFill = fill, cross = chance that a
// growing body heads for the nearest edge (border) and over it.
// AWAY: at least this share of the blocked arrows should have their blocker's
// head on another face (region), so the player has to turn the cube to find it.
const AWAY = 0.25;
const TIER_PARAMS = [
  { from: 1, to: 50, size: [14, 20], cube: [12, 15], twin: [8, 9], cubeFill: [0.72, 0.76], cross: [0.2, 0.35], turns: [3, 5], fill: [0.7, 0.76], lives: 3, score: [2.4, 3.2], interlock: [2, 3], lenPow: [0.8, 0.7], straight: [0.5, 0.42] },
  { from: 51, to: 100, size: [20, 26], cube: [15, 18], twin: [9, 11], cubeFill: [0.76, 0.79], cross: [0.35, 0.5], turns: [5, 7], fill: [0.76, 0.8], lives: 3, score: [3.2, 4.2], interlock: [3, 4], lenPow: [0.7, 0.6], straight: [0.42, 0.35] },
  { from: 101, to: 150, size: [26, 33], cube: [18, 20], twin: [11, 13], cubeFill: [0.77, 0.8], cross: [0.5, 0.65], turns: [7, 9], fill: [0.8, 0.85], lives: 2, score: [4.2, 5.3], interlock: [4, 5], lenPow: [0.6, 0.5], straight: [0.35, 0.28] },
  { from: 151, to: 200, size: [33, 40], cube: [20, 22], twin: [13, 14], cubeFill: [0.78, 0.82], cross: [0.65, 0.8], turns: [9, 12], fill: [0.85, 0.9], lives: 2, score: [5.3, 6.5], interlock: [5, 6], lenPow: [0.5, 0.4], straight: [0.28, 0.2] },
];

export function difficulty(mode, level) {
  let tier = TIER_PARAMS.findIndex((t) => level <= t.to);
  if (tier < 0) tier = TIER_PARAMS.length - 1;
  const T = TIER_PARAMS[tier];
  const t = (level - T.from) / Math.max(1, T.to - T.from);
  const solid = mode === 'cube' || mode === 'sphere' || mode === 'twin';
  let size = Math.round(lerp(mode === 'twin' ? T.twin : solid ? T.cube : T.size, t));
  // sphere: size = cells per region side (12 regions vs 6 cube faces)
  if (mode === 'sphere') size = Math.max(5, Math.round(size * 0.75));
  if (mode === 'diag') size = Math.max(5, Math.round(size * 0.85));
  const turns = Math.round(lerp(T.turns, t));
  return {
    tier, size, turns, lives: T.lives,
    fill: lerp(solid ? T.cubeFill : T.fill, t),
    cross: solid ? lerp(T.cross, t) : 0,
    away: solid ? AWAY : 0,
    minLen: 2,
    maxLen: Math.min(4 + turns * 2, 28),
    straight: lerp(T.straight, t),
    lenPow: lerp(T.lenPow, t),
    interlock: Math.round(lerp(T.interlock, t)),
    score: lerp(T.score, t),
    gapFill: tier >= 2, // Ekspert, Majstor: fill the gaps with blocked arrows
    // two cubes, yellow edges: how many, share of arrows whose way out goes over
    // one, share of arrows blocked only beyond it (they look free: traps)
    yellow: mode !== 'twin' || level <= 10 ? 0 : Math.round(1 + 2 * tier + t),
    over: lerp([0.05 + 0.05 * tier, 0.1 + 0.05 * tier], t),
    traps: lerp([0.01 + 0.01 * tier, 0.02 + 0.01 * tier], t),
    warp: Math.max(0, Math.min(1, (level - 1) / 199)), // sphere: how much the borders wind
  };
}

// steps from every cell to the nearest cell next to another face / region
function edgeDistance(topo) {
  const dist = new Int32Array(topo.size).fill(-1), q = [];
  const nb = (c) => topo.dirsAt(c).map((d) => topo.walk(c, d)).filter(Boolean).map((w) => w.cell);
  for (let c = 0; c < topo.size; c++) if (nb(c).some((n) => topo.zone(n) !== topo.zone(c))) { dist[c] = 0; q.push(c); }
  for (let i = 0; i < q.length; i++) for (const n of nb(q[i])) if (dist[n] < 0) { dist[n] = dist[q[i]] + 1; q.push(n); }
  return dist;
}

// two cubes: the whole way out of an arrow. climbs: up a wall; beyond: the cells
// past the first yellow edge
function route(topo, head, d) {
  const beyond = [];
  let climbs = false, past = false;
  for (let c = head, n; (n = topo.rayStep(c, d)) >= 0; c = n) {
    const x = dot(d, topo.normal(n));
    if (x < 0) climbs = true; else if (x > 0) past = true;
    if (past) beyond.push(n);
    d = rayDir(topo, c, d, n);
  }
  return { climbs, beyond };
}

// ---------- 1. build one board ----------
function build(topo, P, rand, rocks = []) {
  const occ = new Int32Array(topo.size).fill(-1);
  for (const c of rocks) occ[c] = ROCK;
  const edges = new Set();          // diagonal moves already used by arrow bodies
  const rays = new Map();           // cell -> ids of arrows whose escape ray passes it
  const free = new Set();           // arrows nobody blocks (yet)
  const beyond = new Map();         // cell -> ids of arrows whose ray gets there over a yellow edge
  const goesOver = new Set();       // arrows whose ray goes over a yellow edge
  let over = 0, traps = 0;          // arrows that leave over a yellow edge / blocked only beyond it
  const arrows = [];
  const target = P.fill * topo.size;
  let used = 0, fails = 0;
  const dist = P.cross ? edgeDistance(topo) : null;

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
      cells.add(n); d = rayDir(topo, c, d, n); c = n;
    }
  }

  function grow(head, d, r) {
    const cells = [head], own = new Set(cells), ownEdges = new Set();
    let L = P.minLen + Math.floor(Math.pow(rand(), P.lenPow) * (P.maxLen - P.minLen + 1));
    // some arrows are "crossers": the body heads for the nearest edge and over it
    const crosser = dist && rand() < P.cross;
    if (crosser) L = Math.max(L, Math.min(P.maxLen + 4, dist[head] + 4));
    let cur = head, travel = d, turns = 0;
    while (cells.length < L) {
      let cands;
      if (cells.length === 1) cands = [d]; // last segment points where the arrow goes
      else {
        cands = shuffle(topo.dirsAt(cur).filter((nd) => dot(nd, travel) >= 0 && (turns < P.turns || same(nd, travel))));
        const si = cands.findIndex((nd) => same(nd, travel));
        if (si > 0 && rand() < P.straight) cands.unshift(cands.splice(si, 1)[0]);
        if (crosser) {
          const z = topo.zone(cur), key = (nd) => {
            const w = topo.walk(cur, neg(nd));
            return !w ? 1e9 : topo.zone(w.cell) !== z ? -1 : dist[w.cell];
          };
          cands = cands.map((nd) => [key(nd), nd]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
        }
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

  // two cubes: how welcome is this way out? Up a wall 1; over a yellow edge 2, or
  // -1 when enough arrows do that already.
  function pull(head, d) {
    if (topo.kind !== 'twin') return 0;
    const r = route(topo, head, d);
    if (r.beyond.length) return over < P.over * (arrows.length + 1) ? 2 : -1;
    return r.climbs ? 1 : 0;
  }

  function tryArrow(head = randomFree()) {
    if (head < 0 || occ[head] >= 0) return null;
    const dirs = shuffle(topo.dirsAt(head));
    if (topo.kind === 'twin') dirs.sort((x, y) => pull(head, y) - pull(head, x));
    for (const d of dirs) {
      const r = ray(head, d);
      if (!r) continue;
      const body = grow(head, d, r);
      if (body.cells.length >= P.minLen) return { cells: body.cells, dir: d, edges: body.edges, ray: r.cells, pull: pull(head, d) };
    }
    return null;
  }

  // how many still-free arrows this body would block
  function blocks(a) {
    const hit = new Set();
    for (const c of a.cells) for (const id of rays.get(c) || []) if (free.has(id)) hit.add(id);
    if (!goesOver.size) return hit.size;
    // rather block arrows beyond a yellow edge, where it does not show, and not
    // in front of it
    let k = hit.size;
    const spoilt = new Set(), caught = new Set();
    for (const c of a.cells) for (const id of rays.get(c) || []) {
      if (!goesOver.has(id)) continue;
      if (!beyond.get(c)?.includes(id)) spoilt.add(id); else if (free.has(id)) caught.add(id);
    }
    if (traps < P.traps * (arrows.length + 1)) k += 4 * caught.size;
    return k - 3 * spoilt.size;
  }

  function commit(a) {
    const id = arrows.length;
    for (const c of a.cells) {
      for (const o of beyond.get(c) || []) if (free.has(o)) traps++;
      occ[c] = id;
      for (const o of rays.get(c) || []) free.delete(o);
    }
    for (const c of a.ray) { if (!rays.has(c)) rays.set(c, []); rays.get(c).push(id); }
    if (topo.yellow?.length) {
      const r = route(topo, a.cells[a.cells.length - 1], a.dir);
      if (r.beyond.length) { over++; goesOver.add(id); }
      for (const c of r.beyond) { if (!beyond.has(c)) beyond.set(c, []); beyond.get(c).push(id); }
    }
    for (const e of a.edges) edges.add(e);
    free.add(id);
    used += a.cells.length;
    arrows.push({ id, cells: a.cells, dir: a.dir });
  }

  // phase 1: best of a few random candidates; phase 2: sweep every free cell to fill the gaps
  while (used < target && fails < 200) {
    let best = null, bestK = -99;
    for (let k = 0; k < P.interlock; k++) {
      const a = tryArrow();
      if (!a) continue;
      const s = blocks(a) + a.cells.length * 0.05 + a.pull * 3;
      if (s > bestK) { best = a; bestK = s; }
    }
    if (beyond.size && traps < P.traps * (arrows.length + 1)) {
      // one more candidate, aimed at a spot beyond a yellow edge
      const spots = [...beyond.keys()].filter((c) => occ[c] < 0 && beyond.get(c).some((id) => free.has(id)));
      const a = spots.length ? tryArrow(spots[Math.floor(rand() * spots.length)]) : null;
      if (a && blocks(a) + a.pull * 3 > bestK) best = a;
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
      cells.add(n); d = rayDir(topo, c, d, n); c = n;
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
// -> { solvable, score, free0, away, over, traps, order }. Removing an arrow never blocks another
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
    let c = a.cells[a.cells.length - 1], d = a.dir;
    for (;;) {
      const n = topo.rayStep(c, d);
      if (n < 0) return -1;
      const e = topo.diagEdge(c, d);
      if (e !== null && edges.has(e ^ 1)) return edges.get(e ^ 1);
      if (occ[n] >= 0) return occ[n];
      d = rayDir(topo, c, d, n); c = n;
    }
  };
  const gone = new Set();
  const holdsUp = (a) => (a.lock !== undefined && !gone.has(a.lock) ? a.lock : blocker(a));
  const waiting = new Map(), free = [], order = [];
  const wait = (b, a) => { if (!waiting.has(b)) waiting.set(b, []); waiting.get(b).push(a); };
  for (const a of arrows) { const b = holdsUp(a); if (b < 0) free.push(a); else wait(b, a); }
  const free0 = free.length;
  // blocked arrows whose blocker has its head on another face / region
  const byId = new Map(arrows.map((a) => [a.id, a]));
  const zoneOf = (a) => topo.zone(a.cells[a.cells.length - 1]);
  let blocked = 0, far = 0;
  for (const a of arrows) {
    const b = byId.get(blocker(a));
    if (b) { blocked++; if (zoneOf(b) !== zoneOf(a)) far++; }
  }
  const away = far / Math.max(1, blocked);
  let over = 0, traps = 0; // see difficulty()
  if (topo.yellow?.length) for (const a of arrows) {
    const r = route(topo, a.cells[a.cells.length - 1], a.dir);
    if (!r.beyond.length) continue;
    over++;
    let c = a.cells[a.cells.length - 1], d = a.dir, n; // blocked already before the yellow edge?
    for (; (n = topo.rayStep(c, d)) !== r.beyond[0] && occ[n] < 0; c = n) d = rayDir(topo, c, d, n);
    if (n === r.beyond[0] && r.beyond.some((q) => occ[q] >= 0)) traps++;
  }
  over /= Math.max(1, arrows.length); traps /= Math.max(1, arrows.length);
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
  return { solvable: left === 0, score: sum / Math.max(1, steps), free0: free0 / Math.max(1, arrows.length), away, over, traps, order };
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
  // first the score; then flips that send blockers to other faces are kept too,
  // as long as the score does not drop (much)
  for (let k = 0; k < tries && (cur.score < P.score || cur.away < P.away); k++) {
    const i = Math.floor(rand() * arrows.length);
    const f = flipped(topo, arrows[i]);
    if (!f) continue;
    const old = arrows[i];
    arrows[i] = f;
    const r = analyse(topo, arrows, rocks);
    const better = cur.score < P.score ? r.score > cur.score
      : r.away > cur.away && r.score >= Math.min(cur.score, P.score + 0.4) - 0.05 && r.score <= Math.max(cur.score, P.score + 0.4);
    if (r.solvable && better) cur = r; else arrows[i] = old;
  }
  return cur;
}

// Yellow edges: more flips, now for more traps and more ways out over a yellow
// edge, without losing difficulty.
function setTraps(topo, arrows, P, rand, rocks) {
  let cur = analyse(topo, arrows, rocks);
  const worth = (r) => 2 * Math.min(r.traps, P.traps) + Math.min(r.over, P.over);
  for (let k = 0; k < 120 && (cur.traps < P.traps || cur.over < P.over); k++) {
    const i = Math.floor(rand() * arrows.length), old = arrows[i], f = flipped(topo, old);
    if (!f) continue;
    arrows[i] = f;
    const r = analyse(topo, arrows, rocks);
    if (r.solvable && worth(r) > worth(cur) && r.score >= Math.min(cur.score, P.score) - 0.1) cur = r; else arrows[i] = old;
  }
  return cur;
}

// ---------- 5. special arrows (optional, setting "Posebne strelice") ----------
// Rocks are placed before the arrows (they shape the board), ice and key/lock
// pairs are added afterwards. Their number grows with the level.
// Rocks come in small piles of 1-3 cells: about 1.2 % of the board at
// level 1, 3.2 % at level 200.
function pickRocks(topo, level, rand) {
  const t = (level - 1) / 199, n = Math.round(topo.size * (0.012 + 0.02 * t));
  const rocks = new Set();
  for (let k = 0; rocks.size < n && k < n * 20; k++) {
    let c = Math.floor(rand() * topo.size);
    const pile = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < pile && rocks.size < n; i++) {
      rocks.add(c);
      const ds = topo.dirsAt(c), w = topo.walk(c, ds[Math.floor(rand() * ds.length)]);
      if (!w) break;
      c = w.cell;
    }
  }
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
// opts.specials: rocks, ice and key/lock arrows; opts.yellow: yellow edges (two cubes)
export function generateLevel(mode, level, opts = {}) {
  const P = difficulty(mode, level);
  const shape = mode === 'sphere' ? { warp: P.warp, seed: level * 7919 + 17 } : mode === 'twin' ? twinShape(P.size, level) : undefined;
  if (mode === 'twin' && opts.yellow && P.yellow) shape.yellow = pickYellow(P.size, shape, level, P.yellow);
  const topo = makeTopology(mode, P.size, shape);
  const rand = rng(({ flat: 1, diag: 2, cube: 3, sphere: 4, twin: 5 }[mode]) * 1000003 + level * 7919);
  const rocks = opts.specials ? pickRocks(topo, level, rand) : [];
  // keep the work per level roughly constant: fewer candidates on big boards
  const candidates = Math.max(2, Math.min(6, Math.round(6000 / topo.size)));
  const effort = mode === 'cube' || mode === 'twin' ? 1 : 1 + P.tier; // flat boards are cheap to score
  const tries = Math.round((effort * Math.min(400, 40000 / Math.sqrt(topo.size))) / candidates);
  let best = null;
  for (let k = 0; k < candidates; k++) {
    const arrows = build(topo, P, rand, rocks);
    let r = tighten(topo, arrows, P, rand, tries, rocks);
    if (shape?.yellow) r = setTraps(topo, arrows, P, rand, rocks);
    const miss = Math.abs(r.score - P.score) + (r.score < P.score ? 0 : 0.5) // prefer reaching it from below
      + 4 * Math.max(0, P.away - r.away) // and blockers on other faces
      + (shape?.yellow ? 4 * Math.max(0, P.over - r.over) + 8 * Math.max(0, P.traps - r.traps) : 0);
    if (!best || miss < best.miss) best = { arrows, miss, ...r };
    if (Math.abs(r.score - P.score) < 0.15 && r.away >= P.away && !(shape?.yellow && (r.over < P.over || r.traps < P.traps))) break;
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
