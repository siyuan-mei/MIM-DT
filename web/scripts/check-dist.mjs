// Post-build verification: required files exist, manifest references resolve, report sizes.
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const dist = (process.env.MIMDT_DIST ? process.env.MIMDT_DIST.replace(/\/?$/, '/') : new URL('../dist/', import.meta.url).pathname);
const must = ['index.html', 'demo-data/manifest.json'];
let ok = true;
for (const f of must) if (!existsSync(join(dist, f))) { console.error('MISSING', f); ok = false; }
const man = JSON.parse(readFileSync(join(dist, 'demo-data/manifest.json'), 'utf8'));
const refs = [];
(function walk(o) { if (typeof o === 'string' && /\.(glb|json|png|webp|bin|csv)$/.test(o) && !o.startsWith('http')) refs.push(o);
  else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(man);
for (const r of refs) if (!existsSync(join(dist, 'demo-data', r))) { console.error('manifest ref missing:', r); ok = false; }
let total = 0; const sizes = {};
(function du(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name);
  if (e.isDirectory()) du(p); else { const s = statSync(p).size; total += s; sizes[p.replace(dist, '')] = s; } } })(dist);
console.log(`dist total ${(total / 2 ** 20).toFixed(2)} MB, ${Object.keys(sizes).length} files, ${refs.length} manifest refs checked`);
if (!ok) process.exit(1);
