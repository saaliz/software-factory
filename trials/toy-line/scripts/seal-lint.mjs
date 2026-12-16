// The toy seal lint: a sealed test may not be skipped or focused. Prints <file>:<line>: <finding>; nothing when clean.
import fs from 'node:fs';
import path from 'node:path';
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).map((x) => path.join(d, String(x))).filter((f) => f.endsWith('.test.mjs')) : []);
for (const f of walk('tests')) fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, i) => { if (/\.(only|skip)\(|\{\s*(only|skip|todo)\s*:/.test(l)) console.log(`${f.replace(/\\/g, '/')}:${i + 1}: ${l.trim()}`); });
