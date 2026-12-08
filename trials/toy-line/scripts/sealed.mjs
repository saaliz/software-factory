// The toy's sealed run: node scripts/sealed.mjs <item folder> <out dir>. Runs the item's sealed tests with node --test (TAP),
// writes <out>/run.out and <out>/sealed-<module>-cut-<k>.json in the shape verify reads: { commit, at, package, rows[], totals }.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [folder, out] = process.argv.slice(2);
const [, module, cut] = /^plans\/([^/]+)\/(cut-\d+)$/.exec(folder) ?? [];
if (!module) { console.error('usage: sealed.mjs plans/<module>/cut-<k> <out>'); process.exit(2); }
const suite = `tests/${module}/${cut}`;
const files = fs.readdirSync(suite).filter((f) => f.endsWith('.test.mjs')).map((f) => `${suite}/${f}`);
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { encoding: 'utf8' });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'run.out'), run.stdout + run.stderr);
const byName = new Map();
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  lines.forEach((l, i) => { const c = /criterion:\s*(TOY-\d{3})/.exec(l)?.[1]; if (c) { const n = lines.slice(i, i + 9).map((x) => /\btest\(\s*['"]([^'"]+)['"]/.exec(x)?.[1]).find(Boolean); if (n) byName.set(n, c); } });
}
const result = new Map();
for (const m of run.stdout.matchAll(/^(not ok|ok) \d+ - (.+?)(?:\s+#\s.*)?$/gm)) if (byName.has(m[2])) result.set(byName.get(m[2]), m[1] === 'ok' ? 'passed' : 'failed');
const rows = [...new Set(byName.values())].map((code) => ({ code, name: [...byName].find(([, c]) => c === code)[0], result: result.get(code) ?? 'not run', tests: 1 }));
const n = (r) => rows.filter((x) => x.result === r).length;
const commit = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
fs.writeFileSync(path.join(out, `sealed-${module}-${cut}.json`), `${JSON.stringify({ commit, at: new Date().toISOString(), package: folder, rows, totals: { criteria: rows.length, passed: n('passed'), failed: n('failed'), notRun: n('not run'), deferred: 0 } }, null, 2)}\n`);
console.log(`${module}-${cut}: ${n('passed')} of ${rows.length} criteria passed`);
