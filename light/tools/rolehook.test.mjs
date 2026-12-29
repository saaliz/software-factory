// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { violations, install, remove, checkRange, checkStaged, normItem } from './rolehook.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(here, 'rolehook.mjs');
const ITEM = 'work/01-sign-in';
const SEAL = { roots: ['tests/sealed'], files: { 'tests/sealed/a.test.js': 'h1', 'tests/sealed/b.test.js': 'h2' } };

const sh = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
const write = (root, rel, text = 'x\n') => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };

/** A repository with a sealed item, the shared task-ID commit-msg hook, and a second worktree to work in. */
function repo({ worktreeConfig = true, preCommit = false } = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'rolehook-')));
  const main = path.join(base, 'main');
  fs.mkdirSync(main);
  sh(main, 'init', '-q', '-b', 'main');
  if (worktreeConfig) sh(main, 'config', 'extensions.worktreeConfig', 'true');
  write(main, `${ITEM}/seal.json`, JSON.stringify(SEAL));
  write(main, 'tests/sealed/a.test.js');
  write(main, 'src/app.js');
  const hooks = path.join(main, '.git', 'hooks');
  fs.writeFileSync(path.join(hooks, 'commit-msg'), '#!/bin/sh\ngrep -Eq "T-[0-9]+" "$1" || { echo "commit-msg: no task ID" >&2; exit 1; }\n', { mode: 0o755 });
  assert.equal(sh(main, 'add', '-A').status, 0);
  assert.equal(sh(main, 'commit', '-q', '-m', 'T-1 start').status, 0);
  if (preCommit) fs.writeFileSync(path.join(hooks, 'pre-commit'), '#!/bin/sh\n[ -e .no-ship ] && { echo "shared pre-commit: .no-ship present" >&2; exit 1; }\nexit 0\n', { mode: 0o755 });
  const wt = path.join(base, 'wt');
  assert.equal(sh(main, 'worktree', 'add', '-q', '-b', 'work', wt).status, 0);
  return { main, wt, hooks };
}
const commit = (cwd, msg, ...paths) => { for (const p of paths) write(cwd, p, `${Math.random()}\n`); sh(cwd, 'add', '-A'); return sh(cwd, 'commit', '-q', '-m', msg); };

test('the rule: the builder gets everything but the sealed paths and the seal; the test writer gets only those and its own folder', () => {
  const paths = ['src/app.js', 'tests/sealed/a.test.js', 'tests/sealed/new.test.js', `${ITEM}/seal.json`, `${ITEM}/note.md`, 'tests/other/c.test.js'];
  assert.deepEqual(violations('builder', ITEM, SEAL, paths), ['tests/sealed/a.test.js', 'tests/sealed/new.test.js', `${ITEM}/seal.json`]);
  assert.deepEqual(violations('test-writer', ITEM, SEAL, paths), ['src/app.js', 'tests/other/c.test.js']);
  assert.deepEqual(violations('builder', ITEM, null, ['src/app.js', 'tests/sealed/a.test.js']), [], 'unsealed: nothing is the test writer\'s yet');
  assert.deepEqual(violations('builder', ITEM, null, [`${ITEM}/seal.json`]), [`${ITEM}/seal.json`]);
  assert.deepEqual(violations('test-writer', ITEM, null, ['src/app.js']), [], 'unsealed: the test writer\'s room is not known');
  assert.throws(() => violations('reviewer', ITEM, SEAL, []), /--role is one of/);
});

test('a builder commit into a sealed path is refused naming the rule, and the test writer is allowed it', () => {
  const { wt } = repo();
  const r = install(wt, 'builder', ITEM);
  assert.equal(sh(wt, 'config', '--worktree', '--get', 'core.hooksPath').stdout.trim(), r.folder);
  const bad = commit(wt, 'T-2 touch sealed test', 'src/app.js', 'tests/sealed/a.test.js');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /role rule \(builder, staged\): a builder does not commit the test writer's paths/);
  assert.match(bad.stderr, /\n {2}tests\/sealed\/a\.test\.js/);
  assert.doesNotMatch(bad.stderr, /src\/app\.js/);
  sh(wt, 'reset', '-q', '--hard');
  assert.equal(commit(wt, 'T-3 only code', 'src/app.js').status, 0);
  // A builder cannot widen its room by committing an edited seal.json: it is the test writer's.
  assert.notEqual(commit(wt, 'T-4 edit the seal', `${ITEM}/seal.json`).status, 0);
  sh(wt, 'reset', '-q', '--hard');
  // The test writer, in its own worktree, may commit the sealed path and not the code.
  install(wt, 'test-writer', ITEM);
  assert.equal(commit(wt, 'T-5 seal test', 'tests/sealed/a.test.js', `${ITEM}/note.md`).status, 0);
  const code = commit(wt, 'T-6 code from the test writer', 'src/app.js');
  assert.notEqual(code.status, 0);
  assert.match(code.stderr, /role rule \(test-writer, staged\).*\n {2}src\/app\.js/);
});

test('the repository\'s own hooks keep firing: a message with no task ID is still refused, and a shared pre-commit still runs', () => {
  const { wt } = repo({ preCommit: true });
  const r = install(wt, 'builder', ITEM);
  assert.deepEqual(r.chained, ['commit-msg', 'pre-commit']);
  const noId = commit(wt, 'no id here', 'src/app.js');
  assert.notEqual(noId.status, 0);
  assert.match(noId.stderr, /commit-msg: no task ID/);
  assert.doesNotMatch(noId.stderr, /role rule/);
  sh(wt, 'reset', '-q', '--hard');
  write(wt, '.no-ship');
  const shared = commit(wt, 'T-7 with the shared pre-commit failing', 'src/app.js');
  assert.notEqual(shared.status, 0);
  assert.match(shared.stderr, /shared pre-commit: \.no-ship present/);
  fs.rmSync(path.join(wt, '.no-ship'));
  sh(wt, 'reset', '-q', '--hard');
  assert.equal(commit(wt, 'T-8 fine', 'src/app.js').status, 0);
});

test('remove unsets this worktree\'s hooks path: the shared hooks apply again and the role rule is gone', () => {
  const { main, wt } = repo();
  const { folder } = install(wt, 'builder', ITEM);
  assert.ok(fs.existsSync(folder));
  assert.equal(sh(main, 'config', '--get', 'core.hooksPath').status, 1, 'the main worktree was never touched');
  assert.equal(remove(wt).removed, true);
  assert.equal(sh(wt, 'config', '--worktree', '--get', 'core.hooksPath').status, 1);
  assert.equal(fs.existsSync(folder), false);
  assert.equal(commit(wt, 'T-9 sealed path, no role hook now', 'tests/sealed/a.test.js').status, 0);
  const noId = commit(wt, 'no id', 'src/app.js');
  assert.match(noId.stderr, /commit-msg: no task ID/, 'the shared commit-msg hook applies again');
  assert.match(remove(wt).note, /no hooks path is set/);
  // A hooks path someone else set is left alone.
  sh(wt, 'config', '--worktree', 'core.hooksPath', '/somewhere/else');
  assert.equal(remove(wt).removed, false);
  assert.equal(sh(wt, 'config', '--worktree', '--get', 'core.hooksPath').stdout.trim(), '/somewhere/else');
});

test('install in one worktree leaves another worktree on the shared hooks, and a second install replaces the first', () => {
  const { main, wt } = repo();
  install(wt, 'builder', ITEM);
  assert.equal(commit(main, 'T-10 main may change a sealed test', 'tests/sealed/a.test.js').status, 0);
  const again = install(wt, 'test-writer', ITEM);
  assert.equal(fs.readFileSync(path.join(again.folder, 'rolehook.json'), 'utf8').includes('test-writer'), true);
  assert.notEqual(commit(wt, 'T-11 code as test writer', 'src/app.js').status, 0);
});

test('install refuses when per-worktree config is off, unless told to turn it on', () => {
  const { main, wt } = repo({ worktreeConfig: false });
  assert.throws(() => install(wt, 'builder', ITEM), /extensions\.worktreeConfig is off/);
  assert.equal(sh(main, 'config', '--get', 'core.hooksPath').status, 1);
  install(wt, 'builder', ITEM, { enableWorktreeConfig: true });
  assert.equal(sh(main, 'config', '--get', 'core.hooksPath').status, 1, 'the shared config still has no hooks path');
  assert.notEqual(commit(wt, 'T-12 sealed', 'tests/sealed/a.test.js').status, 0);
});

test('check runs the same rule over a commit range, finds a commit made past the hook, and reads the seal from the base', () => {
  const { wt } = repo();
  assert.equal(commit(wt, 'T-13 code', 'src/app.js').status, 0);
  sh(wt, 'add', '-A');
  write(wt, 'tests/sealed/a.test.js', 'changed\n');
  sh(wt, 'add', '-A');
  assert.equal(sh(wt, 'commit', '-q', '--no-verify', '-m', 'T-14 sealed, past the hook').status, 0);
  // The builder tries to widen its room afterwards by emptying the seal in the working tree and a later commit.
  write(wt, `${ITEM}/seal.json`, JSON.stringify({ roots: [], files: {} }));
  sh(wt, 'add', '-A');
  assert.equal(sh(wt, 'commit', '-q', '--no-verify', '-m', 'T-15 empty seal').status, 0);
  const r = checkRange(wt, 'builder', ITEM, 'main');
  assert.deepEqual(r.commits.map((c) => [c.subject, c.paths]), [['T-14 sealed, past the hook', ['tests/sealed/a.test.js']], ['T-15 empty seal', [`${ITEM}/seal.json`]]]);
  assert.deepEqual(checkRange(wt, 'test-writer', ITEM, 'main').commits.map((c) => c.subject), ['T-13 code']);
  const cli = spawnSync(process.execPath, [TOOL, 'check', '--role', 'builder', '--item', ITEM, '--base', 'main'], { cwd: wt, encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /2 commit\(s\) in .*\.\.HEAD break the role rule/);
  assert.match(cli.stderr, /T-14 sealed, past the hook\n {2}tests\/sealed\/a\.test\.js/);
  assert.match(cli.stderr, /rule: a builder does not commit/);
  const dflt = spawnSync(process.execPath, [TOOL, 'check', '--role', 'builder', '--item', ITEM], { cwd: wt, encoding: 'utf8' });
  assert.equal(dflt.status, 2, 'F5: check without --base is a usage error, not a guess at the base');
  assert.match(dflt.stderr, /check needs --base/);
  const clean = spawnSync(process.execPath, [TOOL, 'check', '--role', 'builder', '--item', ITEM, '--base', 'HEAD'], { cwd: wt, encoding: 'utf8' });
  assert.equal(clean.status, 0);
  assert.match(clean.stdout, /no commit in .*touches the other role's paths/);
});

test('staged check reads the seal from HEAD, so an edited seal.json staged with the change does not widen the room', () => {
  const { wt } = repo();
  write(wt, `${ITEM}/seal.json`, JSON.stringify({ roots: [], files: {} }));
  write(wt, 'tests/sealed/a.test.js', 'changed\n');
  sh(wt, 'add', '-A');
  assert.deepEqual(checkStaged(wt, 'builder', ITEM).paths.sort(), ['tests/sealed/a.test.js', `${ITEM}/seal.json`]);
});

test('the command line installs and removes, and a bad command or role is a usage error (exit 2)', () => {
  const { wt } = repo();
  const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd: wt, encoding: 'utf8' });
  const i = run('install', '--role', 'builder', '--item', ITEM);
  assert.equal(i.status, 0);
  assert.match(i.stdout, /builder hooks installed for this worktree only: .*rolehooks\nthe repository's own hooks still fire: commit-msg/);
  assert.equal(run('remove').status, 0);
  assert.match(run('remove').stdout, /no hooks path is set/);
  assert.equal(run('install', '--role', 'reviewer', '--item', ITEM).status, 2);
  assert.equal(run('install', '--role', 'builder').status, 2);
  assert.equal(run('frobnicate').status, 2);
  assert.equal(run('check', '--role', 'builder', '--item', ITEM, '--base').status, 2);
});

test('F1: a sealed test changed inside a merge commit made past the hook is found by check', () => {
  const { main, wt } = repo();
  sh(main, 'branch', 'other');
  sh(main, 'checkout', '-q', 'other');
  assert.equal(commit(main, 'T-20 other work', 'src/other.js').status, 0);
  sh(main, 'checkout', '-q', 'main');
  assert.equal(commit(wt, 'T-21 code', 'src/app.js').status, 0);
  assert.equal(sh(wt, 'merge', '--no-commit', '--no-ff', 'other').status, 0);
  write(wt, 'tests/sealed/a.test.js', 'edited inside the merge\n');
  sh(wt, 'add', '-A');
  assert.equal(sh(wt, 'commit', '-q', '--no-verify', '-m', 'T-22 evil merge').status, 0);
  const r = checkRange(wt, 'builder', ITEM, 'main');
  assert.deepEqual(r.commits.map((c) => [c.subject, c.paths]), [['T-22 evil merge', ['tests/sealed/a.test.js']]]);
  const cli = spawnSync(process.execPath, [TOOL, 'check', '--role', 'builder', '--item', ITEM, '--base', 'main'], { cwd: wt, encoding: 'utf8' });
  assert.equal(cli.status, 1);
});

test('F2: a builder whose seal cannot be found is an error (exit 2), and --item is normalised', () => {
  const { wt } = repo();
  assert.throws(() => install(wt, 'builder', 'work/1'), /no seal\.json for work\/1/);
  assert.throws(() => checkRange(wt, 'builder', 'work/1', 'main'), /no seal\.json for work\/1/);
  assert.throws(() => checkStaged(wt, 'builder', 'work/1'), /no seal\.json/);
  const cli = spawnSync(process.execPath, [TOOL, 'check', '--role', 'builder', '--item', 'work/1', '--base', 'HEAD'], { cwd: wt, encoding: 'utf8' });
  assert.equal(cli.status, 2);
  assert.match(cli.stderr, /no seal\.json for work\/1/);
  // a test writer may start before there is a seal
  assert.doesNotThrow(() => install(wt, 'test-writer', 'work/1'));
  assert.equal(normItem(`./${ITEM}/`), ITEM);
  assert.equal(normItem(`${ITEM}//`), ITEM);
  for (const bad of ['/etc/work', '../work/01', 'work/../../x', '', '.', 'C:/x']) assert.throws(() => normItem(bad), /--item must be a relative path/, bad);
  // the normalised item reaches the rule: './' in front does not slip a sealed path past it
  assert.deepEqual(violations('builder', `./${ITEM}/`, SEAL, [`${ITEM}/seal.json`]), [`${ITEM}/seal.json`]);
});

test('F3: a symlinked repository hook keeps firing, and so does a hook from a global core.hooksPath', () => {
  const link = repo();
  const real = path.join(path.dirname(link.main), 'real-hooks');
  fs.mkdirSync(real);
  fs.renameSync(path.join(link.hooks, 'commit-msg'), path.join(real, 'commit-msg'));
  fs.symlinkSync(path.join(real, 'commit-msg'), path.join(link.hooks, 'commit-msg'));
  const r = install(link.wt, 'builder', ITEM);
  assert.deepEqual(r.chained, ['commit-msg']);
  assert.match(commit(link.wt, 'no id here', 'src/app.js').stderr, /commit-msg: no task ID/);

  const glob = repo();
  const gdir = path.join(path.dirname(glob.main), 'global-hooks');
  fs.mkdirSync(gdir);
  fs.renameSync(path.join(glob.hooks, 'commit-msg'), path.join(gdir, 'commit-msg'));
  const gcfg = path.join(path.dirname(glob.main), 'gitconfig');
  // Forward slashes: a backslash in a git config value starts an escape, and git reads C:/... on Windows.
  fs.writeFileSync(gcfg, `[core]\n\thooksPath = ${gdir.replace(/\\/g, '/')}\n`);
  const prior = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = gcfg;
  try {
    assert.deepEqual(install(glob.wt, 'builder', ITEM).chained, ['commit-msg']);
    assert.match(commit(glob.wt, 'no id here', 'src/app.js').stderr, /commit-msg: no task ID/);
    // a second install reads the global path again, not this worktree's own hooks folder
    assert.deepEqual(install(glob.wt, 'builder', ITEM).chained, ['commit-msg']);
  } finally {
    if (prior === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = prior;
  }
});

test('F4: the hook runs a copy of the script kept in the hooks folder, so editing the worktree\'s own script changes nothing', () => {
  const { wt } = repo();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rolehook-src-'));
  const source = path.join(scratch, 'rolehook.mjs');
  fs.copyFileSync(TOOL, source);
  const r = install(wt, 'builder', ITEM, { script: source });
  const hook = fs.readFileSync(path.join(r.folder, 'pre-commit'), 'utf8');
  assert.ok(hook.includes(path.join(r.folder, 'rolehook.mjs')), 'the hook names the copy in the hooks folder');
  assert.ok(!hook.includes(source), 'and not the script it was installed from');
  fs.writeFileSync(source, 'process.exit(0);\n'); // the builder edits its script
  const bad = commit(wt, 'T-30 sealed', 'tests/sealed/a.test.js');
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /role rule \(builder, staged\)/);
});
