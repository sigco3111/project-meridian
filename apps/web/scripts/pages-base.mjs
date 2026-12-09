// GitHub Pages serves this fork under a sub-path (/project-meridian/).
// Source code uses root-absolute asset URLs, so rewrite them in the built JS/JSON/CSS.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.MERIDIAN_BASE ?? '/';
if (BASE === '/') process.exit(0);
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const prefix = BASE.replace(/\/$/, '');
const pattern = /(["'`(=])\/(assets\/(?!index-)|icons\/|manifest\.webmanifest|sw\.js)/g;
let changed = 0;
for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(js|json|css|html|webmanifest)$/.test(entry.name)) continue;
  const path = join(entry.parentPath, entry.name);
  if (entry.name === 'sw.js' || path.endsWith('atlas.json')) continue;
  const text = await readFile(path, 'utf8');
  const next = text.replace(pattern, (_, q, rest) => q + prefix + '/' + rest);
  if (next !== text) { await writeFile(path, next); changed++; }
}
console.log('pages-base: rewrote ' + changed + ' files for ' + BASE);
