// node --test light/tools/preflight.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan, markdown, globToRegExp, migrationNumber, parseArgs } from './preflight.mjs';

const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const sh = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const write = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
const commit = (root, files, msg) => { for (const [f, t] of Object.entries(files)) write(root, f, t); sh(root, 'add', '.'); sh(root, 'commit', '-q', '-m', msg); };

// main: the service file, migrations 0001 and 0002, an inventory pinning the service file by name, contract r1.
// lane-a: edits the service file, adds 0003_add_roles.sql and contract r2 (a successor).
// lane-b: edits the service file, adds 0003_add_audit.sql (same number, different file).
// quiet: touches nothing named.
const repo = (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-preflight-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  sh(root, 'init', '-q', '-b', 'main');
  commit(root, {
    'src/accounts/service.ts': 'export const a = 1;\n',
    'db/migrations/0001_init.sql': 'create table t();\n',
    'db/migrations/0002_users.sql': 'create table u();\n',
    'db/migrations/README.md': 'not a migration\n',
    'tests/contract-inventory.json': JSON.stringify({ pinned: { 'service.ts': 'sha256:abc' } }),
    'tests/fixtures/users.json': JSON.stringify({ note: 'service.ts appears here but this is not a lock file' }),
    'contracts/accounts-r1.yaml': 'r1\n',
  }, 'base');
  sh(root, 'switch', '-q', '-c', 'lane-a');
  commit(root, { 'src/accounts/service.ts': 'export const a = 2;\n', 'db/migrations/0003_add_roles.sql': 'x\n', 'contracts/accounts-r2.yaml': 'r2\n' }, 'a');
  sh(root, 'switch', '-q', '-c', 'lane-b', 'main');
  commit(root, { 'src/accounts/service.ts': 'export const a = 3;\n', 'db/migrations/0003_add_audit.sql': 'y\n' }, 'b1');
  commit(root, { 'notes.md': 'more\n' }, 'b2');
  sh(root, 'switch', '-q', '-c', 'quiet', 'main');
  commit(root, { 'other.txt': 'q\n' }, 'q');
  sh(root, 'switch', '-q', 'main');
  return root;
};

const options = { paths: ['src/accounts/service.ts'], migrations: 'db/migrations', successors: 'contracts/accounts-r*.yaml' };

test('branches ahead that change the named paths are listed, with how far ahead; a branch that does not is left out', (t) => {
  const r = scan(repo(t), options);
  assert.equal(r.base, 'main');
  assert.deepEqual(r.branches.map((b) => [b.ref, b.ahead]), [['lane-b', 2], ['lane-a', 1], ['quiet', 1]]);
  assert.deepEqual(r.touched.map((x) => [x.ref, x.paths]), [['lane-b', ['src/accounts/service.ts']], ['lane-a', ['src/accounts/service.ts']]]);
});

test('migration numbers: the highest on the base, those added per branch, and a number two branches both took', (t) => {
  const { migrations: m } = scan(repo(t), options);
  assert.equal(m.highestOnBase, 2);
  assert.deepEqual(m.added.map((a) => [a.number, a.file, a.refs]), [[3, '0003_add_audit.sql', ['lane-b']], [3, '0003_add_roles.sql', ['lane-a']]]);
  assert.deepEqual(m.clashes, [{ number: 3, files: [{ file: '0003_add_audit.sql', refs: ['lane-b'] }, { file: '0003_add_roles.sql', refs: ['lane-a'] }] }]);
});

test('an inventory naming the path by its file name is found on every ref; a JSON file without a lock word is not', (t) => {
  const { locks } = scan(repo(t), options);
  assert.deepEqual(locks, [{ file: 'tests/contract-inventory.json', names: ['src/accounts/service.ts'], refs: ['main', 'lane-b', 'lane-a', 'quiet'] }]);
});

test('successor files matching the glob are listed with the refs that hold them', (t) => {
  const { successors } = scan(repo(t), options);
  assert.deepEqual(successors.files, [
    { file: 'contracts/accounts-r1.yaml', refs: ['main', 'lane-b', 'lane-a', 'quiet'] },
    { file: 'contracts/accounts-r2.yaml', refs: ['lane-a'] },
  ]);
});

test('the Markdown report carries each table and names the clash', (t) => {
  const md = markdown(scan(repo(t), options));
  assert.match(md, /base `main` `[0-9a-f]+`, 3 branches ahead/);
  assert.match(md, /\| `lane-a` \| `[0-9a-f]+` \| 1 \| `src\/accounts\/service\.ts` \|/);
  assert.match(md, /Highest on `main`: 2\./);
  assert.match(md, /Numbers held by more than one file: 3 \(`0003_add_audit\.sql` on `lane-b`; `0003_add_roles\.sql` on `lane-a`\)/);
  assert.match(md, /\| `tests\/contract-inventory\.json` \| `src\/accounts\/service\.ts` \|/);
  assert.match(md, /\| `contracts\/accounts-r2\.yaml` \| `lane-a` \|/);
  assert.doesNotMatch(md, /quiet` \| `[0-9a-f]+` \|/);
});

test('the scan is read-only: the checkout, its branch and its refs are unchanged', (t) => {
  const root = repo(t);
  const before = [sh(root, 'status', '--porcelain'), sh(root, 'branch', '--show-current'), sh(root, 'for-each-ref')];
  scan(root, options);
  assert.deepEqual([sh(root, 'status', '--porcelain'), sh(root, 'branch', '--show-current'), sh(root, 'for-each-ref')], before);
});

test('the command line prints the report, and a missing --paths or unknown base exits 2', (t) => {
  const root = repo(t);
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preflight.mjs');
  const run = (...args) => spawnSync(process.execPath, [cli, '--repo', root, ...args], { encoding: 'utf8' });
  const ok = run('--paths', 'src/accounts/service.ts', '--migrations', 'db/migrations');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /# Pre-flight scan/);
  assert.equal(run('--migrations', 'db/migrations').status, 2);
  assert.equal(run('--paths', 'x', '--base', 'nope').status, 2);
});

test('helpers: glob, migration number and arguments', () => {
  assert.ok(globToRegExp('contracts/*-r*.yaml').test('contracts/edge-r12.yaml'));
  assert.ok(!globToRegExp('contracts/*.yaml').test('contracts/old/edge.yaml'));
  assert.ok(globToRegExp('contracts/**/*.yaml').test('contracts/old/edge.yaml'));
  assert.equal(migrationNumber('db/0012_add.sql'), 12);
  assert.equal(migrationNumber('README.md'), null);
  assert.deepEqual(parseArgs(['--paths', 'a', 'b', '--base', 'trunk']).paths, ['a', 'b']);
  assert.throws(() => parseArgs(['--base', 'main']), /--paths/);
});
