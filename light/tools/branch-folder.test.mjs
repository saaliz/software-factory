// `open` with its work folder: each rule with what it refuses. Temporary repo, ledger and tracker only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run as tracker } from './tracker-cli.mjs';
import { workFolder } from './branch-folder.mjs';

const BRANCH = fileURLToPath(new URL('./branch.mjs', import.meta.url));

function lab(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-folder-')).replace(/\\/g, '/');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = `${dir}/repo`;
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
    return file;
  };
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  write(`${repo}/a.test.mjs`, 'x\n');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  git('branch', 'integration');
  const actors = `${dir}/store/actors.json`;
  const bindings = ['adopt', 'planner'].map((tool) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm-a' }));
  const env = { ...process.env, TRACKER_DB: `${dir}/store/t.db`, TRACKER_FLAG: `${dir}/store/FLAG`, TRACKER_ACTORS: actors,
    TRACKER_PRINCIPAL: 'pm', FACTORY_BRANCH_LEDGER: `${dir}/ledger.jsonl`, FACTORY_REPO: repo, FACTORY_WORK_ROOT: `${dir}/wt` };
  tracker(['init'], env);
  write(`${dir}/ledger.jsonl`, '');
  write(actors, bindings);
  const branch = (args, extra = {}) => spawnSync(process.execPath, [BRANCH, ...args], { cwd: repo, encoding: 'utf8', env: { ...env, ...extra } });
  const open = (name, args = [], extra) => branch(['open', name, '--reason', 'r', '--owner', name, '--tests', 'a.test.mjs', '--kind', 'tooling', ...args], extra);
  const branches = () => git('for-each-ref', 'refs/heads', '--format=%(refname:short)').split(/\r?\n/);
  const ledger = () => (fs.existsSync(`${dir}/ledger.jsonl`) ? fs.readFileSync(`${dir}/ledger.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);
  const folders = () => JSON.parse(tracker(['folders', '--json'], env)).folders;
  return { dir, repo, env, git, write, branch, open, branches, ledger, folders };
}

test('open makes the folder on the branch at the standard place and records it', (t) => {
  const L = lab(t);
  const r = L.open('item/one');
  assert.equal(r.status, 0, r.stderr);
  const folder = `${L.dir}/wt/item-one`;
  assert.ok(fs.existsSync(`${folder}/a.test.mjs`));
  assert.equal(spawnSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: folder, encoding: 'utf8' }).stdout.trim(), 'item/one');
  assert.deepEqual(L.folders().map((f) => [f.state, f.branch, f.commit]), [['present', 'item/one', L.git('rev-parse', 'integration')]]);
  assert.equal(L.ledger().at(-1).folder, folder);
});

test('a main folder that leaves folders out: a tooling work folder is whole all the same, another is as the main one', (t) => {
  const L = lab(t);
  L.write(`${L.repo}/facts/list.txt`, 'x\n'); L.write(`${L.repo}/src/a.txt`, 'x\n');
  L.git('add', '.'); L.git('commit', '-q', '-m', 'more'); L.git('branch', '-f', 'integration', 'main');
  L.git('sparse-checkout', 'set', 'src');
  const at = (name, file) => fs.existsSync(`${L.dir}/wt/${name}/${file}`);
  assert.equal(L.open('tool').status, 0);
  assert.ok(at('tool', 'facts/list.txt') && at('tool', 'src/a.txt'));
  const r = L.open('fix', ['--kind', 'fix']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!at('fix', 'facts/list.txt') && at('fix', 'src/a.txt'));
  assert.ok(!fs.existsSync(`${L.repo}/facts/list.txt`), 'the main folder stays as it was');
});

test('--no-folder needs a reason, which is kept; --folder chooses the place', (t) => {
  const L = lab(t);
  assert.equal(L.open('item/a', ['--no-folder', '']).status, 1);
  assert.equal(L.open('item/a', ['--no-folder', 'read only']).status, 0);
  assert.equal(L.ledger().at(-1).noFolder, 'read only');
  assert.equal(fs.existsSync(`${L.dir}/wt`), false);
  assert.equal(L.open('item/b', ['--folder', `${L.dir}/elsewhere`]).status, 0);
  assert.ok(fs.existsSync(`${L.dir}/elsewhere/a.test.mjs`));
});

test('nothing half-made: a folder in use, a tracker that cannot record, a full disk and a refused open each leave nothing', (t) => {
  const L = lab(t);
  const nothing = (r, pattern, label) => {
    assert.equal(r.status, 1, `${label}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, pattern, label);
    assert.deepEqual(L.branches(), ['integration', 'main'], label);
    assert.equal(L.ledger().length, 0, label);
    assert.equal(L.git('worktree', 'list').split('\n').length, 1, label);
  };
  L.write(`${L.dir}/wt/item-used/mine.txt`, 'kept');
  nothing(L.open('item/used'), /already in use/, 'in use');
  assert.ok(fs.existsSync(`${L.dir}/wt/item-used/mine.txt`), 'what was there stays');
  nothing(L.open('item/norecord', [], { TRACKER_ACTORS: `${L.dir}/none.json` }), /could not be recorded/, 'no tracker');
  assert.equal(fs.existsSync(`${L.dir}/wt/item-norecord`), false);
  L.write(`${L.repo}/factory/harness.json`, { disk: { floorGb: 10_000_000, applyEnabled: false, noDocker: true, stateDir: `${L.dir}/state`,
    roots: [{ path: L.dir, class: 'worktree', buildOutput: ['bin'], keepNewest: 2, keepDays: 1 }], protected: [] } });
  nothing(L.open('item/full'), /disk gate refused/, 'disk');
  fs.rmSync(`${L.repo}/factory`, { recursive: true });
  nothing(L.branch(['open', 'item/notest', '--reason', 'r', '--owner', 'o', '--tests', 'absent.mjs']), /not in integration/, 'refused later');
  assert.equal(fs.existsSync(`${L.dir}/wt/item-notest`), false);
});

// The whole life of a work folder through the command line.
test('two opens of one folder: the one whose add fails leaves the folder the other has just made', (t) => {
  const L = lab(t);
  const folder = `${L.dir}/wt/same`;
  const asked = [];
  // The other open finishes between this one's check and its `worktree add`.
  const git = (...args) => {
    asked.push(args.slice(0, 2).join(' '));
    if (args[1] === 'add') { L.write(`${folder}/work.txt`, 'unsaved'); return { ok: false, err: 'already exists' }; }
    return { ok: true, out: '', err: '' };
  };
  const mine = workFolder({ cwd: L.repo, env: L.env, tracker: L.env, git, gitAt: () => git }, 'item/same', { folder, owner: 'b' });
  assert.throws(() => mine.prepare('HEAD'), /could not be made/);
  mine.takeBack();
  assert.equal(fs.readFileSync(`${folder}/work.txt`, 'utf8'), 'unsaved');
  assert.ok(!asked.includes('worktree remove'), asked.join(', '));
});

for (const [spelled, through] of [['', ''], [' (its root named through a link above it)', '/door']]) test(`open to ship: the folder open made is released at ship, one tracker record from present to removed${spelled}`, (t) => {
  const L = lab(t);
  // As /var is /private/var on a Mac: the settings and the record name the folder one way, its real path is another.
  if (through) try { fs.symlinkSync(L.dir, `${L.dir}/door`, 'junction'); } catch { return t.skip('this machine does not allow links'); }
  const tool = fileURLToPath(new URL('./tracker-cli.mjs', import.meta.url));
  const settings = L.write(`${L.dir}/disk.json`, { disk: { floorGb: 0, applyEnabled: true, noDocker: true, stateDir: `${L.dir}/state`, tracker: tool,
    roots: [{ path: `${L.dir}${through}/wt`, class: 'worktree', buildOutput: ['bin'], keepNewest: 2, keepDays: 1 }], protected: [] } });
  const on = { FACTORY_DISK_SETTINGS: settings, FACTORY_WORK_ROOT: `${L.dir}${through}/wt` };
  const ok = (r) => assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const name = 'item/open-to-ship';
  const folder = `${L.dir}${through}/wt/item-open-to-ship`;
  const mine = () => L.folders().filter((f) => f.path.toLowerCase() === folder.toLowerCase()).map((f) => [f.state, f.what, f.branch]);
  L.write(`${L.repo}/factory/harness.json`, { branches: { removeFolders: true } });
  for (const args of [['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'settings']]) spawnSync('git', args, { cwd: L.repo });
  spawnSync('git', ['branch', '-f', 'integration', 'main'], { cwd: L.repo });
  ok(L.branch(['owner', 'pm'], on));
  ok(L.open(name, [], on));
  assert.deepEqual(mine(), [['present', null, name]]);
  L.write(`${folder}/notes/done.md`, 'done');
  spawnSync('git', ['add', '-A'], { cwd: folder });
  assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'work'], { cwd: folder }).status, 0);
  ok(L.branch(['join', name, '--as', 'pm', '--read-by', 'pm', '--read-lines', '--no-record', 'test', '--no-receipt', 'test', '--skills-checked', 'test'], on));
  const shipped = L.branch(['ship', '--as', 'pm', '--no-test-receipt', 'test', '--verdict', `${name}: pass`], on);
  ok(shipped);
  assert.match(shipped.stdout, /closed item\/open-to-ship/, `${shipped.stdout}${shipped.stderr}`);
  assert.equal(fs.existsSync(folder), false);
  assert.equal(L.branches().includes(name), false);
  assert.deepEqual(mine(), [['removed', 'whole', name]]);
});

test('openDiskGate: the gate of the named disk settings is asked before a folder is made; one that cannot run lets it through', (t) => {
  const L = lab(t);
  const settings = (floorGb, root) => L.write(`${L.dir}/gate.json`, { disk: { floorGb, applyEnabled: false, noDocker: true, stateDir: `${L.dir}/state`,
    roots: [{ path: root, class: 'worktree', buildOutput: ['bin'], keepNewest: 2, keepDays: 1 }], protected: [] } });
  L.write(`${L.repo}/factory/harness.json`, { openDiskGate: '../gate.json' });
  settings(10_000_000, L.dir);
  const full = L.open('item/full');
  assert.equal(full.status, 1);
  assert.match(full.stderr, /disk gate refused/);
  assert.deepEqual(L.branches(), ['integration', 'main']);
  assert.equal(L.open('item/nofolder', ['--no-folder', 'no room needed']).status, 0);
  settings(10_000_000, `${L.dir}/no-such-volume`);
  assert.equal(L.open('item/other-machine').status, 0);
});
