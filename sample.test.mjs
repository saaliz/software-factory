// node --test sample.test.mjs
// A second, made-up project of another trade: a bakery's order book, with its own branch, folders, database, number form,
// two fix rounds instead of three and no data coordinator. The kit is installed into it unchanged and runs from its settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decide } from './light/tools/verify-rules.mjs';
import { install } from './init.mjs';

const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };

const SETTINGS = {
  project: 'crumb-book', mainBranch: 'trunk', harnessPaths: ['factory', '.assistant/skills'],
  skills: { hosts: ['.assistant/skills'] }, sourceAdmission: 'none',
  migrations: { pattern: '^V(\\d+)__' },
  mergeCheck: { steps: [{ name: 'proofs', command: 'node proofs/loaf.mjs' }] },
  merge: { prefix: 'oven' },
  records: 'logbook',
};
const WORDS = { project: ['Crumb Book'], product: ['Rye Pilot'], database: ['crumb_db'], folder: ['Q:/oven'], machine: ['PROOF-BOX'], person: ['Wilhelmina'] };

function bakery(settings = SETTINGS) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-')));
  install(dir, { profile: 'harness', skillsDir: 'none' });
  put(dir, 'factory/harness.json', JSON.stringify(settings, null, 2));
  put(dir, 'factory/kit-generic.json', JSON.stringify({ schema: 'factory/kit-generic@1', words: WORDS, projectFiles: [] }));
  put(dir, 'bread/V007__loaves.sql', 'create table loaf (id int);\n');
  put(dir, 'proofs/loaf.mjs', 'process.exit(0);\n');
  put(dir, '.gitignore', 'factory/.merge-check/\nfactory/state/\n');
  return dir;
}
const git = (dir, ...args) => { const r = spawnSync('git', ['-c', 'user.name=baker', '-c', 'user.email=baker@example.invalid', ...args], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const tool = (dir, name, ...args) => spawnSync(process.execPath, [path.join(dir, 'factory', 'tools', name), ...args], { cwd: dir, encoding: 'utf8' });
const ok = (r) => { assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`); return r.stdout; };

function repo(settings) {
  const dir = bakery(settings);
  git(dir, 'init', '-q', '-b', 'trunk');
  git(dir, 'config', 'user.name', 'baker');
  git(dir, 'config', 'user.email', 'baker@example.invalid');
  git(dir, 'config', 'core.autocrlf', 'false');
  ok(tool(dir, 'skills.mjs'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'the order book starts');
  return dir;
}

test("the kit's own checks pass in the second project from its settings alone", () => {
  const dir = repo();
  ok(tool(dir, 'skills.mjs', '--check'));
  assert.match(ok(tool(dir, 'kitcheck.mjs', '--generic')), /kit generic: \d+ files, 0 known, 0 new, 0 stale/);
  put(dir, 'factory/methods/note.md', 'ask Wilhelmina\n');
  assert.equal(tool(dir, 'kitcheck.mjs', '--generic').status, 1, 'the check reads this project\'s own words');
});

test('migration numbers follow the project\'s own number form, on its own main branch', () => {
  const dir = repo();
  git(dir, 'checkout', '-q', '-b', 'seeded-rye');
  put(dir, 'bread/V008__rye.sql', 'create table rye (id int);\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'rye');
  const report = JSON.parse(ok(tool(dir, 'preflight.mjs', '--paths', 'bread', '--migrations', 'bread', '--json')));
  assert.equal(report.base, 'trunk');
  assert.equal(report.migrations.highestOnBase, 7);
  assert.deepEqual(report.migrations.added.map((m) => m.number), [8]);
  put(dir, 'bread/V007__loaves.sql', 'edited\n');
  git(dir, 'commit', '-q', '-am', 'an applied file edited');
  assert.equal(tool(dir, 'preflight.mjs', '--applied', '--migrations', 'bread').status, 1);
});

test('join: the merge check and the merge run on trunk with the project\'s own steps and record folder', () => {
  const dir = repo();
  git(dir, 'checkout', '-q', '-b', 'seeded-rye');
  put(dir, 'bread/V008__rye.sql', 'create table rye (id int);\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'rye');
  ok(tool(dir, 'merge-check.mjs'));
  const record = git(dir, 'rev-parse', 'HEAD');
  const file = path.join(dir, 'tmp-record.json');
  const made = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import('./factory/tools/merge-check.mjs'); console.log(m.checkFile(process.cwd()));`], { cwd: dir, encoding: 'utf8' });
  fs.copyFileSync(made.stdout.trim(), file);
  git(dir, 'checkout', '-q', 'trunk');
  ok(tool(dir, 'merge.mjs', 'seeded-rye', '--check-from', file, '--no-build'));
  assert.equal(git(dir, 'merge-base', '--is-ancestor', record, 'trunk'), '');
  assert.match(git(dir, 'log', '--format=%s', 'trunk'), /^oven: seeded-rye merged/m);
  assert.ok(fs.existsSync(path.join(dir, 'logbook', 'merges.md')));
});

test('two fix rounds, not three: the audit is due after the second failed round', () => {
  const round = (commit, history, limit = 2) => decide({ limit, history, cut: 'loaf-1',
    sealed: { commit, rows: [{ id: 'L-1', state: 'MISS' }] }, quick: { red: [] }, qa: null, counterfactual: { ok: true } });
  const first = round('a1', []);
  assert.equal(first.auditRequired, false);
  const second = round('b2', [first.record]);
  assert.equal(second.auditRequired, true, JSON.stringify(second));
  assert.match(second.action, /no round 3 to the builder/);
  assert.equal(round('b2', [first.record], 3).auditRequired, false);
  assert.equal(round('a1', [], undefined).auditRequired, false, 'a project that names no number has three');
});

test('one bad example: the same project with one setting missing is refused by name', () => {
  const without = (key) => { const s = structuredClone(SETTINGS); delete s[key]; return s; };
  const named = (r, key) => { assert.notEqual(r.status, 0, r.stdout); assert.match(r.stdout + r.stderr, new RegExp(`the setting "${key.replace('.', '\\.')}" is missing`)); };
  const good = repo();
  const lose = (key) => { put(good, 'factory/harness.json', JSON.stringify(without(key))); return good; };
  named(tool(lose('mainBranch'), 'merge.mjs', 'x', '--dry-run'), 'mainBranch');
  named(tool(lose('mainBranch'), 'merge-check.mjs'), 'mainBranch');
  named(tool(lose('skills'), 'skills.mjs', '--check'), 'skills.hosts');
  named(tool(lose('skills'), 'kitcheck.mjs', '--generic'), 'skills.hosts');
});

test('guard, heartbeat, sources and sweep take the branch from the project or refuse by name; reviewcap takes the doc folders from the project', () => {
  const dir = repo();
  const ask = (code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, encoding: 'utf8' });
  const guard = (config) => ask(`const { pre } = await import('./factory/tools/guard.mjs');
    console.log(JSON.stringify(pre({ tool_name: 'Bash', tool_input: { command: 'git push origin trunk' }, session_id: 's' }, { root: process.cwd(), config: ${JSON.stringify(config)}, env: {} })));`).stdout;
  assert.match(guard(SETTINGS), /merges or pushes to trunk/);
  assert.match(guard({ ...SETTINGS, mainBranch: undefined }), /the setting \\?"mainBranch\\?" is missing/);
  const beat = (cfg) => ask(`const { beat } = await import('./factory/tools/heartbeat.mjs'); beat(process.cwd(), { cfg: ${JSON.stringify(cfg)}, locks: [], waits: [], log: [], dir: 'factory/state' });`);
  assert.match(beat({}).stderr, /the setting "mainBranch" is missing/);
  const named = (r) => { assert.equal(r.status === 0, false, r.stdout); assert.match(r.stdout + r.stderr, /the setting "mainBranch" is missing/); };
  put(dir, 'factory/review-cap.json', JSON.stringify({ docRoots: ['pages/'], protected: [] }));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'doc folders');
  git(dir, 'checkout', '-q', '-b', 'words');
  put(dir, 'pages/a.md', 'a loaf\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'words');
  assert.match(ok(tool(dir, 'reviewcap.mjs', '--branch', 'words', '--repo', dir)), /docs/);
  git(dir, 'checkout', '-q', 'trunk');
  const lose = { ...SETTINGS, mainBranch: undefined, sourcesCheck: { code: ['bread'] } };
  put(dir, 'factory/harness.json', JSON.stringify(lose));
  put(dir, 'work/w/item.md', 'x\n');
  named(tool(dir, 'sweep.mjs', 'work/w'));
  named(tool(dir, 'sources.mjs'));
});
