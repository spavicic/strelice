// Usage: node tools/bump.mjs [patch|minor|major]  -> bumps public/version.js
import { readFileSync, writeFileSync } from 'node:fs';
const f = new URL('../public/version.js', import.meta.url);
const src = readFileSync(f, 'utf8');
const m = src.match(/APP_VERSION = '(\d+)\.(\d+)\.(\d+)'/);
let [maj, min, pat] = m.slice(1).map(Number);
const kind = process.argv[2] || 'patch';
if (kind === 'major') { maj++; min = 0; pat = 0; } else if (kind === 'minor') { min++; pat = 0; } else pat++;
const v = `${maj}.${min}.${pat}`;
writeFileSync(f, src.replace(m[0], `APP_VERSION = '${v}'`));
console.log('version ->', v);
