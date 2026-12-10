// Difficulty metrics per level (the same ones other arrow-puzzle generators use).
//   node tools/analyze.mjs
// score = mean of (arrows left + 1) / (free arrows + 1) over a greedy play-through
// depth = rounds needed when every free arrow is removed at once
import { generateLevel, difficulty, analyse, TIERS } from '../public/js/core/generator.js';
import { makeTopology, same, rayDir } from '../public/js/core/topology.js';

function depth(topo, arrows) {
  let rest = arrows.slice(), d = 0;
  while (rest.length) {
    // an arrow is free if it is free in a board made of the remaining arrows
    const ids = new Map(rest.map((a, i) => [a, i]));
    const renum = rest.map((a, i) => ({ ...a, id: i }));
    const freeNow = renum.filter((a) => analyseFree(topo, renum, a));
    rest = rest.filter((a) => !freeNow.some((f) => f.cells === a.cells));
    d++;
    if (!freeNow.length) return Infinity;
  }
  return d;
}
function analyseFree(topo, arrows, a) {
  const occ = new Int32Array(topo.size).fill(-1), edges = new Set();
  for (const b of arrows) {
    for (const c of b.cells) occ[c] = 1;
    for (let i = 1; i < b.cells.length; i++) { const e = topo.edgeBetween(b.cells[i - 1], b.cells[i]); if (e !== null) edges.add(e); }
  }
  let c = a.cells.at(-1), d = a.dir;
  for (;;) {
    const n = topo.rayStep(c, d);
    if (n < 0) return true;
    const e = topo.diagEdge(c, d);
    if (e !== null && edges.has(e ^ 1)) return false;
    if (occ[n] >= 0) return false;
    d = rayDir(topo, c, d, n); c = n;
  }
}

const LEVELS = [1, 25, 50, 51, 75, 100, 101, 125, 150, 151, 175, 200];
for (const mode of ['flat', 'diag', 'cube', 'sphere', 'twin']) {
  console.log(`\n${mode.padEnd(5)} lvl  tier        size arrows  len turns free@start depth score/target   ms`);
  for (const id of LEVELS) {
    const t0 = performance.now();
    const lv = generateLevel(mode, id);
    const ms = performance.now() - t0;
    const P = difficulty(mode, id), topo = makeTopology(mode, lv.size, lv.shape);
    let cells = 0, turns = 0;
    for (const a of lv.arrows) {
      cells += a.cells.length;
      const p = topo.pathPoints(a.cells);
      for (let i = 2; i < p.length; i++) {
        const d1 = p[i - 1].map((v, k) => v - p[i - 2][k]), d2 = p[i].map((v, k) => v - p[i - 1][k]);
        if (!same(d1, d2)) turns++;
      }
    }
    const r = analyse(topo, lv.arrows), n = lv.arrows.length;
    console.log(`      ${String(id).padStart(3)}  ${TIERS[P.tier].padEnd(10)} ${String(lv.size).padStart(5)} ${String(n).padStart(6)} ${(cells / n).toFixed(1).padStart(4)} ${(turns / n).toFixed(1).padStart(5)} ${(r.free0 * 100).toFixed(0).padStart(9)}% ${String(depth(topo, lv.arrows)).padStart(5)} ${r.score.toFixed(1).padStart(5)}/${P.score.toFixed(1).padEnd(6)} ${ms.toFixed(0).padStart(5)}`);
  }
}
