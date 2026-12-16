// node --test light/tools/preflight.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appliedChanges, appliedReport, scan, markdown, globToRegExp, migrationNumber, parseArgs } from './preflight.mjs';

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
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-preflight-')));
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

// base: migrations 0001 and 0002, a service file. One branch per case, each cut from main.
const appliedRepo = (t) => {
  const root = repo(t);
  const branch = (name, files, remove = []) => {
    sh(root, 'switch', '-q', '-c', name, 'main');
    for (const f of remove) sh(root, 'rm', '-q', f);
    commit(root, files, name);
  };
  branch('edits', { 'db/migrations/0002_users.sql': 'create table u(id int);\n' });
  sh(root, 'switch', '-q', '-c', 'renames', 'main');
  sh(root, 'mv', 'db/migrations/0002_users.sql', 'db/migrations/0002_accounts.sql');
  sh(root, 'commit', '-q', '-m', 'renames');
  branch('removes', { 'notes.md': 'x\n' }, ['db/migrations/0001_init.sql']);
  branch('adds', { 'db/migrations/0003_add_roles.sql': 'x\n' });
  branch('outside', { 'src/accounts/service.ts': 'export const a = 9;\n', 'db/migrations/README.md': 'edited\n' });
  sh(root, 'switch', '-q', 'main');
  return root;
};
const cliPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preflight.mjs');

test('--applied: an applied migration that a branch edits, renames or removes is listed; an added one is not', (t) => {
  const root = appliedRepo(t);
  const changes = (ref) => appliedChanges(root, { ref, migrations: 'db/migrations' });
  assert.deepEqual(changes('edits'), [{ kind: 'changed', file: 'db/migrations/0002_users.sql' }]);
  assert.deepEqual(changes('renames'), [{ kind: 'renamed', file: 'db/migrations/0002_users.sql', to: 'db/migrations/0002_accounts.sql' }]);
  assert.deepEqual(changes('removes'), [{ kind: 'removed', file: 'db/migrations/0001_init.sql' }]);
  assert.deepEqual(changes('adds'), []);
  assert.deepEqual(changes('outside'), []);
  assert.match(appliedReport(changes('renames'))[0], /renamed: .*0002_users\.sql -> .*0002_accounts\.sql/);
  assert.throws(() => appliedChanges(root, {}), /--migrations/);
});

test('--applied on the command line: exit 1 and the file for an edit, exit 0 and one line for an added migration, exit 2 without --migrations', (t) => {
  const root = appliedRepo(t);
  const run = (...args) => spawnSync(process.execPath, [cliPath, '--repo', root, '--applied', ...args], { encoding: 'utf8' });
  const edited = run('--migrations', 'db/migrations', '--ref', 'edits');
  assert.equal(edited.status, 1, edited.stderr);
  assert.match(edited.stdout, /^changed: db\/migrations\/0002_users\.sql$/m);
  assert.match(edited.stdout, /new migration/);
  const renamed = run('--migrations', 'db/migrations', '--ref', 'renames');
  assert.equal(renamed.status, 1);
  assert.match(renamed.stdout, /^renamed: db\/migrations\/0002_users\.sql -> db\/migrations\/0002_accounts\.sql$/m);
  assert.equal(run('--migrations', 'db/migrations', '--ref', 'removes').status, 1);
  const added = run('--migrations', 'db/migrations', '--ref', 'adds');
  assert.equal(added.status, 0, added.stderr);
  assert.equal(added.stdout, 'No applied migration was changed.\n');
  assert.equal(run('--migrations', 'db/migrations', '--ref', 'outside').status, 0);
  assert.equal(run('--ref', 'edits').status, 2);
});

test('--applied with a --migrations folder that holds no file on the merge base or the ref exits 2 and names the folder', (t) => {
  const root = appliedRepo(t);
  const run = (...args) => spawnSync(process.execPath, [cliPath, '--repo', root, '--applied', ...args], { encoding: 'utf8' });
  const typo = run('--migrations', 'db/migrtions', '--ref', 'adds');
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /db\/migrtions\//);
  assert.doesNotMatch(typo.stdout, /No applied migration/);
  assert.equal(run('--migrations', 'db/migrations/', '--ref', 'adds').status, 0); // a trailing slash is the same folder
  // A folder that exists only on the ref (every migration new) still passes.
  sh(root, 'switch', '-q', '-c', 'fresh', 'main');
  commit(root, { 'services/db/0001_x.sql': 'x\n' }, 'fresh');
  const fresh = run('--migrations', 'services/db', '--ref', 'fresh');
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.stdout, 'No applied migration was changed.\n');
});
