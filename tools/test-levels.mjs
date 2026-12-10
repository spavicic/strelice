// Validates generated levels: geometry rules + solvable by the solver.
import { generateLevel, difficulty, TIERS } from '../public/js/core/generator.js';
import { Engine } from '../public/js/core/engine.js';
import { makeTopology } from '../public/js/core/topology.js';

const LEVELS = Number(process.argv[2] || 200);
let bad = 0;
const fail = (...m) => { bad++; console.log('FAIL', ...m); };

for (const mode of ['flat', 'diag', 'cube', 'sphere', 'twin']) {
  const rows = [];
  const t0 = performance.now();
  for (let level = 1; level <= LEVELS; level++) {
    const lv = generateLevel(mode, level);
    const topo = makeTopology(mode, lv.size, lv.shape);
    const seen = new Set();
    let cellsUsed = 0;
    for (const a of lv.arrows) {
      if (a.cells.length < 2) fail(mode, level, 'short arrow', a.id);
      for (const c of a.cells) { if (seen.has(c)) fail(mode, level, 'overlap', a.id); seen.add(c); }
      cellsUsed += a.cells.length;
      // last segment must point in the arrow direction
      const back = topo.walk(a.cells.at(-1), a.dir.map((v) => -v));
      if (!back || back.cell !== a.cells.at(-2)) fail(mode, level, 'head not aligned', a.id);
    }
    const { solvable } = Engine.solve(lv);
    if (!solvable) fail(mode, level, 'unsolvable');
    if (lv.arrows.length < 2) fail(mode, level, 'too few arrows');
    if ([1, 25, 50, 75, 100, 125, 150, 175, 200].includes(level)) {
      const d = difficulty(mode, level);
      rows.push(`${level}:${TIERS[d.tier][0]} ${lv.size}${mode === 'cube' ? '³' : mode === 'sphere' ? 'k' : '²'} ${lv.arrows.length}a ${Math.round((100 * cellsUsed) / topo.size)}%`);
    }
  }
  console.log(mode.padEnd(5), `${Math.round(performance.now() - t0)}ms`, '|', rows.join(' | '));
}
// special arrows (rocks, ice, key/lock): every 3rd level, must stay solvable
for (const mode of ['flat', 'diag', 'cube', 'sphere', 'twin']) {
  const t0 = performance.now();
  let n = 0, rocks = 0, ice = 0, locks = 0;
  for (let level = 1; level <= LEVELS; level++) {
    const lv = generateLevel(mode, level, { specials: true });
    n++;
    const rock = new Set(lv.rocks);
    rocks += lv.rocks.length;
    for (const a of lv.arrows) {
      for (const c of a.cells) if (rock.has(c)) fail(mode, level, 'arrow on a rock', a.id);
      if (a.ice) ice++;
      if (a.lock !== undefined) {
        locks++;
        const k = lv.arrows[a.lock];
        if (!k || k.keyOf !== a.pair) fail(mode, level, 'lock without its key', a.id);
      }
    }
    if (!Engine.solve(lv).solvable) fail(mode, level, 'unsolvable with specials');
  }
  console.log(mode.padEnd(5), 'specials', `${Math.round(performance.now() - t0)}ms`, '|', n, 'levels,', rocks, 'rocks,', ice, 'ice,', locks, 'locks');
}
// two cubes with yellow edges (and special arrows)
{
  const t0 = performance.now();
  let edges = 0;
  for (let level = 1; level <= LEVELS; level++) {
    const lv = generateLevel('twin', level, { specials: true, yellow: true });
    const topo = makeTopology('twin', lv.size, lv.shape), want = difficulty('twin', level).yellow;
    if (topo.yellow.length !== want) fail('twin', level, 'yellow edges', topo.yellow.length, 'of', want);
    edges += topo.yellow.length;
    const seen = new Set(lv.rocks);
    for (const a of lv.arrows) {
      for (const c of a.cells) { if (seen.has(c)) fail('twin', level, 'overlap with yellow edges', a.id); seen.add(c); }
      // the way out, as it is animated, stays on the surface in steps of at most 1
      let p = topo.pos(a.cells.at(-1));
      for (let k = 1; k < 40; k++) for (const q of [topo.extend(a, k)].flatMap((x) => (Array.isArray(x[0]) ? x : [x]))) {
        if (Math.hypot(...q.map((v, i) => v - p[i])) > 1.001 || topo.solid(q)) fail('twin', level, 'bad way out', a.id);
        p = q;
      }
    }
    if (!Engine.solve(lv).solvable) fail('twin', level, 'unsolvable with yellow edges');
  }
  console.log('twin  yellow', `${Math.round(performance.now() - t0)}ms |`, LEVELS, 'levels,', edges, 'yellow edges');
}
if (bad) { console.error(bad, 'problems'); process.exit(1); }
console.log(`all ${LEVELS * 5} levels valid and solvable`);
