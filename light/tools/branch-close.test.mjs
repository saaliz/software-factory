// What close must never lose: a line, or a branch that moved while its folder was being taken away. And: the tracker is asked
// wherever the project names one, also when its store is missing.
//   node --test factory/tools/branch-close.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main as branch } from './branch.mjs';

function world(t, branches = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'close-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const work = path.join(root, 'work'), hub = path.join(root, 'hub.git');
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@invalid', ...a], { cwd: work, encoding: 'utf8' });
  const g = (...a) => { const r = git(...a); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  fs.mkdirSync(path.join(work, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(work, 'factory', 'harness.json'), JSON.stringify({ branches: { removeFolders: true, ...branches } }));
  fs.writeFileSync(path.join(work, '.gitignore'), 'factory/\n');
  spawnSync('git', ['init', '-q', '--bare', hub]);
  g('init', '-q', '-b', 'main'); g('add', '.'); g('commit', '-qm', 'base');
  g('remote', 'add', 'hub', hub);
  g('branch', 'integration'); g('switch', '-q', '--detach');
  const env = { ...process.env };
  for (const key of ['FACTORY_BRANCH_LEDGER', 'TRACKER_DB', 'TRACKER_FLAG', 'TRACKER_ACTORS']) delete env[key];
  const run = (argv, options = {}) => {
    const out = [], keep = [console.log, console.error], code = process.exitCode;
    console.log = console.error = (line) => out.push(String(line));
    try { return { code: branch(argv, { cwd: work, env, ...options }), out: out.join('\n') }; }
    finally { [console.log, console.error] = keep; process.exitCode = code; }
  };
  const tip = (name) => git('rev-parse', '-q', '--verify', `refs/heads/${name}`).stdout.trim();
  const rows = () => { try { return fs.readFileSync(path.join(work, '.git', 'factory', 'branches.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  return { root, work, hub, g, git, run, tip, rows };
}

test('close refuses every line: main, integration, and each standing line with its batches', (t) => {
  const w = world(t, { lines: { stable: { follows: true }, future: { from: 'main' } } });
  for (const name of ['stable', 'future', 'integration-future', 'integration-next']) w.g('branch', name, 'main');
  w.g('push', '-q', 'hub', '--all');
  for (const name of ['main', 'integration', 'integration-next', 'stable', 'future', 'integration-future']) {
    const r = w.run(['close', name, '--remote', 'hub']);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.out, /is a line/);
    assert.notEqual(w.tip(name), '', name);
  }
  assert.deepEqual(w.rows(), []);
});

test('close refuses a name of the line patterns and an open batch of any line, also once main holds its tip', (t) => {
  const w = world(t, { linePatterns: ['candidate/*'], lines: { future: { from: 'main' } } });
  for (const name of ['future', 'candidate/old', 'repair', 'repair-future', 'done']) w.g('branch', name, 'main');
  w.run(['owner', 'pm']);
  const signal = path.join(w.work, '.git', 'factory', 'branches.jsonl.signal.json');
  const batch = (branch) => ({ branch, items: ['x'], openedAt: new Date().toISOString(), frozen: false });
  fs.writeFileSync(signal, JSON.stringify({ ...JSON.parse(fs.readFileSync(signal, 'utf8')), batches: [batch('repair')], lines: { future: { batches: [batch('repair-future')], red: null } } }));
  for (const name of ['candidate/old', 'repair', 'repair-future']) {
    const r = w.run(['close', name]);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.out, /is a line|open batch/);
    assert.notEqual(w.tip(name), '', name);
  }
  assert.equal(w.run(['close', 'done']).code, 0);
});

test('--dry-run is refused by every command that would act all the same; only record has one', (t) => {
  const w = world(t);
  w.g('branch', 'item', 'main');
  const before = w.g('for-each-ref');
  for (const verb of ['open', 'adopt', 'join', 'forward', 'takeout', 'ship', 'close', 'red', 'clear', 'owner', 'signal']) {
    const r = w.run([verb, 'item', '--dry-run', '--reason', 'r', '--owner', 'a']);
    assert.equal(r.code, 2, `${verb}: ${r.out}`);
    assert.match(r.out, /has no --dry-run/);
  }
  assert.equal(w.g('for-each-ref'), before);
  assert.deepEqual(w.rows(), []);
});

for (const [what, unmerged] of [['new work', true], ['another commit of main', false]]) {
  test(`close: a branch that moved to ${what} while its folder went is kept, here and on the remote`, (t) => {
    const w = world(t);
    const first = w.tip('main');
    w.g('branch', 'item', 'main');
    const next = w.g('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'next');
    if (!unmerged) w.g('update-ref', 'refs/heads/main', next);
    w.g('push', '-q', 'hub', 'main', 'item');
    const folder = path.join(w.root, 'item');
    w.g('worktree', 'add', '-q', folder, 'item');
    const release = { folder(dir) { w.g('worktree', 'remove', dir); w.g('update-ref', 'refs/heads/item', next); return { removed: true }; } };
    const r = w.run(['close', 'item', '--remote', 'hub'], { release });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /item moved/);
    assert.equal(w.tip('item'), next);
    assert.equal(spawnSync('git', ['rev-parse', 'refs/heads/item'], { cwd: w.hub, encoding: 'utf8' }).stdout.trim(), first);
    assert.deepEqual(w.rows(), []);
    assert.equal(w.run(['close', 'item']).code, 0, 'asked again, it is judged as it is now');
    assert.equal(w.tip('item') === '', !unmerged);
  });
}

test('the tracker: named but missing, it is asked all the same; it warns, and refuses when its flag says ON', (t) => {
  const store = path.join(os.tmpdir(), `close-store-${process.pid}`);
  t.after(() => fs.rmSync(store, { recursive: true, force: true }));
  const w = world(t, { trackerDir: store });
  w.run(['owner', 'pm']);
  const open = (name) => w.run(['open', name, '--reason', 'r', '--owner', name, '--tests', '.gitignore', '--no-folder', 'none']);
  assert.match(open('one').out, /WARN: tracker/);
  assert.notEqual(w.tip('one'), '', 'with the flag off the branch opens');
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, 'TRACKER-ENFORCE'), 'ON\n');
  const r = open('two');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /tracker refuses open/);
  assert.equal(w.tip('two'), '');
});

test('the tracker: a project that names none and has none hears nothing of it', (t) => {
  const w = world(t);
  const r = w.run(['open', 'one', '--reason', 'r', '--owner', 'o', '--tests', '.gitignore']);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /tracker/i);
});
