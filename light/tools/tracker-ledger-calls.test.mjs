// The list of sealed files asks git a fixed number of questions, however many joins the ledger or the branch holds: asked
// commit by commit, an approval of a branch that took in the line's work ran for minutes.
//   node --test factory/tools/tracker-ledger-calls.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const COUNT = `import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module'; import fs from 'node:fs';
const real = cp.spawnSync; let calls = 0; cp.spawnSync = (...a) => { calls++; return real(...a); }; syncBuiltinESMExports();
const { sealedList } = await import(process.argv[2]);
const { rows, commit, tips } = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const files = sealedList('.', 'main', commit, [], { rows, branch: 'mine', approvedTips: (name) => tips[name] ?? [] });
console.log(JSON.stringify({ calls, files }));`;

/** A line with `joins` sealed items joined, and a branch that took the line in and seals one test of its own. */
function world(t, joins) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'calls-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'none') };
  const g = (...a) => { const r = spawnSync('git', a, { cwd: root, env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); g('add', file); };
  const seal = (name) => { put(`src/${name}/tests/a.test.mjs`, `// ${name}\n`); put(`src/${name}/SEAL.md`, `| \`src/${name}/tests/a.test.mjs\` | \`${createHash('sha256').update(`// ${name}\n`).digest('hex')}\` |\n`); g('commit', '-qm', name); };
  g('init', '-q', '-b', 'main'); g('config', 'core.autocrlf', 'false'); put('a.md', 'a\n'); g('commit', '-qm', 'base'); g('branch', 'integration');
  const rows = [], tips = {};
  for (let i = 0; i < joins; i++) {
    const branch = `item-${i}`;
    g('switch', '-q', '-c', branch, 'main'); seal(branch); tips[branch] = [g('rev-parse', 'HEAD')];
    g('switch', '-q', 'integration'); g('merge', '-q', '--no-ff', '-m', branch, branch);
    rows.push({ verb: 'join', branch, into: 'integration', tip: tips[branch][0], mergeCommit: g('rev-parse', 'HEAD') });
    rows.push({ verb: 'join', branch: `gone-${i}`, into: 'integration', tip: String(i).padStart(40, 'a'), mergeCommit: String(i).padStart(40, 'b') });
  }
  g('switch', '-q', '-c', 'mine', 'main'); seal('mine'); g('merge', '-q', '--no-ff', '-m', 'the line', 'integration');
  fs.writeFileSync(path.join(root, 'count.mjs'), COUNT);
  return { root, run(change = {}) {
    fs.writeFileSync(path.join(root, 'facts.json'), JSON.stringify({ rows, tips, commit: g('rev-parse', 'mine'), ...change }));
    const r = spawnSync(process.execPath, ['count.mjs', new URL('./tracker-ledger.mjs', import.meta.url).href, 'facts.json'], { cwd: root, env, encoding: 'utf8' });
    return r.status === 0 ? JSON.parse(r.stdout) : { error: r.stderr };
  } };
}

test('twelve joins cost as many calls to git as three, and the list holds only the branch\'s own test', (t) => {
  const [few, many] = [3, 12].map((n) => world(t, n).run());
  assert.deepEqual(Object.keys(many.files), ['src/mine/tests/a.test.mjs'], JSON.stringify(many));
  assert.deepEqual(few.files, many.files);
  assert.equal(many.calls, few.calls);
});

test('a join without an approval of its own still counts as this branch\'s, and is named', (t) => {
  const w = world(t, 3);
  assert.match(w.run({ tips: {} }).error, /no --file for .*item-0.*is not believed: item-0 has no approval/s);
});
