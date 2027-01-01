// Several standing lines at once ("branches.lines"): one that follows main, one with its own batches, and the lock on both.
//   node --test factory/tools/branch-standing.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { branchSettings } from './branch-settings.mjs';

const tool = path.join(path.dirname(fileURLToPath(import.meta.url)), 'branch.mjs');
const LINES = { stable: { follows: true }, future: { from: 'main' } };

/** A clone and its shared repository, both with main, integration, stable and future at one commit; everything through the command line. */
function world(t, { lock = false, lines = LINES, cap } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'standing-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const work = path.join(root, 'work'), shared = path.join(root, 'shared.git');
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'none'), TMP: root, TEMP: root, TMPDIR: root };
  delete env.FACTORY_BRANCH_LEDGER; delete env.TRACKER_DB;
  const run = (cwd, cmd, args) => { const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', windowsHide: true }); return { code: r.status, out: `${r.stdout}\n${r.stderr}`.trim() }; };
  const git = (...a) => run(work, 'git', a);
  const g = (...a) => { const r = git(...a); assert.equal(r.code, 0, r.out); return r.out; };
  fs.mkdirSync(path.join(work, 'factory'), { recursive: true });
  const config = (value) => fs.writeFileSync(path.join(work, 'factory', 'harness.json'), JSON.stringify({ branches: { lines: value, ...(cap ? { cap } : {}) } }));
  config(lines);
  run(root, 'git', ['init', '-q', '--bare', '-b', 'main', shared]);
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(work, '.gitignore'), 'factory/\n');
  fs.writeFileSync(path.join(work, 'a.md'), 'a\n');
  g('add', '.'); g('commit', '-qm', 'base');
  for (const name of ['integration', 'stable', 'future']) g('branch', name);
  g('remote', 'add', 'hub', shared);
  g('push', '-q', 'hub', 'main', 'integration', 'stable', 'future');
  g('switch', '-q', '--detach');
  const branch = (...a) => run(work, process.execPath, [tool, ...a]);
  const ok = (...a) => { const r = branch(...a); assert.equal(r.code, 0, r.out); return r.out; };
  const no = (re, ...a) => { const r = branch(...a); assert.notEqual(r.code, 0, r.out); assert.match(r.out, re); return r.out; };
  ok('owner', 'pm');
  if (lock) ok('lock', 'install', '--repo', shared);
  const push = lock ? ['--push', 'hub'] : [];
  const w = {
    root, work, shared, git, g, branch, ok, no, config,
    tip: (name) => g('rev-parse', `refs/heads/${name}`),
    far: (name) => run(shared, 'git', ['rev-parse', '--verify', '-q', `refs/heads/${name}`]).out,
    farGit: (...a) => run(shared, 'git', a),
    holds: (name, file) => git('cat-file', '-e', `refs/heads/${name}:${file}`).code === 0,
    write(name, file, text = file) { g('switch', '-q', name); fs.writeFileSync(path.join(work, file), `${text}\n`); g('add', file); g('commit', '-qm', `${name}: ${file}`); g('switch', '-q', '--detach'); },
    item(name, file, more = [], text) { ok('open', name, '--reason', 'r', '--owner', `o-${name}`, '--tests', 'a.md', ...more); w.write(name, file, text); },
    joinArgs: (name, ...more) => ['join', name, '--read-by', 'r', '--no-record', 't', '--no-receipt', 't', '--as', 'pm', ...push, ...more],
    shipArgs: (names, ...more) => ['ship', '--as', 'pm', '--no-test-receipt', 't', '--verdict', names.map((n) => `${n}: pass`).join('\n'), ...push, ...more],
  };
  return w;
}
const FUTURE = ['--line', 'future'];

test('two lines at once: an open batch on one does not hold up the other, and each ship moves its own line', (t) => {
  const w = world(t);
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new'));
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix'));
  const before = w.tip('future');
  w.ok(...w.shipArgs(['fix']));
  assert.ok(w.holds('main', 'f.md') && w.holds('stable', 'f.md'), 'the fix is in main and in the line that follows it');
  assert.equal(w.tip('stable'), w.tip('main'));
  assert.equal(w.tip('future'), before, 'a ship of the fixes leaves the other line alone');
  assert.ok(!w.holds('main', 'n.md'));
  const main = w.tip('main');
  w.ok(...w.shipArgs(['new'], ...FUTURE));
  assert.ok(w.holds('future', 'n.md'));
  assert.equal(w.tip('main'), main, 'its ship never moves main');
  assert.equal(w.tip('stable'), main);
  assert.equal(w.git('rev-parse', '-q', '--verify', 'refs/heads/new').code, 1, 'shipped work is closed: it is in its own line');
});

test('each line has its own cap, colour and red', (t) => {
  const w = world(t, { cap: { items: 1, hours: 4 } });
  for (const n of ['n1', 'n2']) { w.item(n, `${n}.md`, FUTURE); w.ok(...w.joinArgs(n)); }
  assert.ok(w.holds('integration-future', 'n1.md') && !w.holds('integration-future', 'n2.md') && w.holds('integration-future-next', 'n2.md'));
  w.item('n3', 'n3.md', FUTURE); w.no(/both batches full/, ...w.joinArgs('n3'));
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix'));
  w.ok('red', '--cause', 'broken', '--as', 'pm', ...FUTURE);
  w.no(/line is RED/, ...w.shipArgs(['n1'], ...FUTURE));
  w.ok(...w.shipArgs(['fix']));
  const signal = w.branch('signal'); assert.equal(signal.code, 0, 'the fixes are green'); assert.match(signal.out, /line future: RED[\s\S]*integration-future: 1 of 1/);
  assert.equal(w.branch('signal', ...FUTURE).code, 1);
  w.ok('clear', '--fix', w.tip('main'), '--as', 'pm', ...FUTURE);
  w.ok(...w.shipArgs(['n1'], ...FUTURE)); w.ok(...w.shipArgs(['n2'], ...FUTURE));
  w.ok(...w.joinArgs('n3')); w.ok(...w.shipArgs(['n3'], ...FUTURE)); // a third batch starts from where the line is now
  for (const f of ['n1.md', 'n2.md', 'n3.md']) assert.ok(w.holds('future', f), f);
});

test('nothing goes back: work of the other line is refused on the fixes, by its record and by what it holds', (t) => {
  const w = world(t);
  w.item('new', 'n.md', FUTURE);
  w.no(/new was opened for future/, ...w.joinArgs('new', '--into', 'integration', '--line', 'main'));
  w.item('later', 'l.md', ['--base', 'new']);
  w.ok(...w.joinArgs('later')); assert.ok(w.holds('integration-future', 'l.md'), 'a branch cut from it belongs to the same line');
  w.item('fix', 'f.md'); w.g('switch', '-q', 'fix'); w.g('merge', '-q', '--no-edit', 'integration-future'); w.g('switch', '-q', '--detach');
  w.no(/fix holds work that is only in future/, ...w.joinArgs('fix'));
  assert.ok(!w.holds('integration', 'l.md'));
  w.no(/unknown line/, 'open', 'x', '--reason', 'r', '--owner', 'x', '--tests', 'a.md', '--line', 'nowhere');
  w.no(/stable follows main/, 'open', 'x', '--reason', 'r', '--owner', 'x', '--tests', 'a.md', '--line', 'stable');
});

test('forward brings main into the line as one item with a row; a conflict is refused with the file names and leaves nothing', (t) => {
  const w = world(t);
  w.no(/already holds/, 'forward', ...FUTURE, '--as', 'pm');
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix')); w.ok(...w.shipArgs(['fix']));
  w.no(/only the merge owner/, 'forward', ...FUTURE, '--as', 'x');
  w.no(/--line/, 'forward', '--as', 'pm');
  w.ok('forward', ...FUTURE, '--as', 'pm');
  assert.ok(w.holds('integration-future', 'f.md') && !w.holds('future', 'f.md'), 'it waits in the batch, to be tested with it');
  const name = `forward/main-${w.tip('main').slice(0, 9)}`;
  const rows = fs.readFileSync(path.join(w.work, '.git/factory/branches.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.filter((r) => r.branch === name).map((r) => [r.verb, r.line, r.forwarded]), [['open', 'future', 'main'], ['join', 'future', 'main']]);
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new'));
  w.ok('takeout', 'new', '--reason', 'r', '--as', 'pm');
  assert.ok(w.holds('integration-future', 'f.md'), 'a rebuild keeps what was brought in');
  w.ok(...w.shipArgs([name], ...FUTURE)); assert.ok(w.holds('future', 'f.md'));

  w.item('here', 'same.md', FUTURE, 'one'); w.ok(...w.joinArgs('here'));
  w.item('there', 'same.md', [], 'two'); w.ok(...w.joinArgs('there')); w.ok(...w.shipArgs(['there']));
  const was = w.tip('integration-future');
  w.no(/same\.md/, 'forward', ...FUTURE, '--as', 'pm');
  assert.equal(w.tip('integration-future'), was);
  assert.equal(w.git('for-each-ref', '--format=%(refname)', 'refs/heads/forward').out, '');
  assert.equal(w.branch('status').code, 0, w.branch('status').out);
});

test('what a line that follows main holds by itself can be brought to main, also when another line was cut from it', (t) => {
  const w = world(t);
  w.write('stable', 's.md');
  w.g('branch', '-f', 'future', 'stable');
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new'));
  w.g('branch', 'level', 'stable');
  w.ok('adopt', 'level', '--reason', 'r', '--owner', 'l');
  w.ok(...w.joinArgs('level')); w.ok(...w.shipArgs(['level']));
  assert.equal(w.tip('stable'), w.tip('main'));
  assert.ok(w.holds('main', 's.md') && !w.holds('main', 'n.md'));
});

test('status judges each line from its own start: finished work of a line is no unmerged work, and a long line is no red', (t) => {
  const w = world(t, { cap: { items: 2, hours: 4 } });
  for (let i = 0; i < 4; i++) { w.item(`n${i}`, `n${i}.md`, FUTURE); w.ok(...w.joinArgs(`n${i}`)); w.ok(...w.shipArgs([`n${i}`], ...FUTURE)); }
  w.item('open-new', 'o.md', FUTURE);
  const s = w.branch('status'); assert.equal(s.code, 0, s.out);
  assert.match(s.out, /open-new \|.*\+1 \| open/);
  w.write('stable', 's.md');
  assert.match(w.branch('status').out, /stable \| RED .*stable holds work that is not in main/);
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix')); const main = w.tip('main');
  w.no(/stable holds work that is not in main/, ...w.shipArgs(['fix'])); assert.equal(w.tip('main'), main);
});

test('the lock is on: both lines move by the tool only, forward only, and one push moves main and what follows it', (t) => {
  const w = world(t, { lock: true, cap: { items: 1, hours: 4 } });
  const start = w.tip('main');
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new'));
  assert.equal(w.far('integration-future'), w.tip('integration-future'));
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix')); w.ok(...w.shipArgs(['fix']));
  assert.equal(w.far('stable'), w.far('main')); assert.equal(w.far('main'), w.tip('main'));
  const main = w.far('main');
  w.ok(...w.shipArgs(['new'], ...FUTURE)); assert.equal(w.far('future'), w.tip('future')); assert.equal(w.far('main'), main);
  w.ok('forward', ...FUTURE, '--as', 'pm', '--push', 'hub'); w.ok(...w.shipArgs([`forward/main-${main.slice(0, 9)}`], ...FUTURE));
  for (const n of ['m1', 'm2']) { w.item(n, `${n}.md`, FUTURE); w.ok(...w.joinArgs(n)); w.ok(...w.shipArgs([n], ...FUTURE)); } // more than the cap since main: counted from the line, not from main
  w.g('switch', '-q', '-c', 'hand', 'future'); w.g('commit', '-q', '--allow-empty', '-m', 'hand');
  for (const name of ['stable', 'future', 'integration-future', 'integration-future-next']) {
    const r = w.git('push', 'hub', `hand:refs/heads/${name}`); assert.notEqual(r.code, 0, name); assert.match(r.out, /line lock/);
    if (w.farGit('rev-parse', '-q', '--verify', `refs/heads/${name}`).code === 0) assert.notEqual(w.farGit('update-ref', `refs/heads/${name}`, start).code, 0, `${name} inside the server`);
  }
  assert.match(w.git('push', '--force', 'hub', `${main}:refs/heads/future`).out, /forward-only/);
  w.ok('lock', 'status', '--repo', w.shared);
  assert.equal(w.branch('status').out.includes('RED'), false, w.branch('status').out);
});

test('the setting: a line follows main or has its own batches; what cannot be read is refused', (t) => {
  const w = world(t);
  assert.deepEqual(branchSettings(w.work).lines, { stable: { follows: true }, future: { from: 'main', batch: 'integration-future' } });
  for (const bad of [{ x: { follows: true, from: 'main' } }, { main: {} }, { integration: {} }, { x: { form: 'main' } }, ['x'], { 'x*': {} }]) {
    w.config(bad); assert.throws(() => branchSettings(w.work), /branches\.lines/, JSON.stringify(bad));
  }
  w.config(undefined); assert.deepEqual(branchSettings(w.work).lines, {});
});

test('--into names a batch of the line the work belongs to, with a batch open or none', (t) => {
  const w = world(t);
  w.item('new', 'n.md', FUTURE); w.item('fix', 'f.md');
  const was = w.g('for-each-ref', '--format=%(refname) %(objectname)');
  w.no(/integration is no batch of future/, ...w.joinArgs('new', '--into', 'integration'));
  w.no(/integration-future is no batch of main/, ...w.joinArgs('fix', '--into', 'integration-future'));
  w.no(/stable is no batch of main/, ...w.joinArgs('fix', '--into', 'stable'));
  w.no(/main is no batch of main/, ...w.joinArgs('fix', '--into', 'main'));
  assert.equal(w.g('for-each-ref', '--format=%(refname) %(objectname)'), was);
  w.ok(...w.joinArgs('new'));
  w.no(/integration is no batch of future/, 'takeout', 'new', '--reason', 'r', '--as', 'pm', '--into', 'integration');
  w.no(/integration-future is no batch of main/, ...w.shipArgs(['new'], '--line', 'main', '--into', 'integration-future'));
  w.g('branch', 'own', 'main'); w.ok(...w.joinArgs('fix', '--into', 'own')); assert.ok(w.holds('own', 'f.md'), 'a batch with a name of its own is still taken');
  w.no(/own is no batch of future/, ...w.shipArgs(['new'], ...FUTURE, '--into', 'own'));
});

test('nothing goes back: the server says what the other line holds, however old the refs here are; unread, it is refused', (t) => {
  const w = world(t);
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new', '--push', 'hub')); w.ok(...w.shipArgs(['new'], ...FUTURE, '--push', 'hub'));
  w.item('fix', 'f.md'); w.g('switch', '-q', 'fix'); w.g('merge', '-q', '--no-edit', 'future'); w.g('switch', '-q', '--detach');
  for (const name of ['future', 'integration-future']) w.g('update-ref', '-d', `refs/heads/${name}`);
  const was = w.tip('integration');
  w.no(/fix holds work that is only in future/, ...w.joinArgs('fix', '--push', 'hub'));
  w.g('remote', 'set-url', 'hub', path.join(w.root, 'gone.git'));
  w.no(/cannot read .*hub/, ...w.joinArgs('fix', '--push', 'hub'));
  assert.equal(w.tip('integration'), was);
});

test('a ship of the second batch takes the first batch\'s branch along, here as on the server, and an open one has a name of its own', (t) => {
  const w = world(t, { cap: { items: 1, hours: 4 } });
  const P = ['--push', 'hub'];
  for (const n of ['a1', 'a2']) { w.item(n, `${n}.md`); w.ok(...w.joinArgs(n, ...P)); }
  w.ok(...w.shipArgs(['a1'], ...P)); w.ok(...w.shipArgs(['a2'], ...P));
  assert.equal(w.tip('integration'), w.tip('main')); assert.equal(w.far('integration'), w.tip('main'));
  w.item('b1', 'b1.md'); w.ok(...w.joinArgs('b1', ...P)); w.item('b2', 'b2.md'); w.ok(...w.joinArgs('b2', ...P));
  w.ok(...w.shipArgs(['b1'], ...P));
  w.item('b3', 'b3.md'); w.ok(...w.joinArgs('b3', ...P)); // an open batch never takes the first batch's branch: that one goes with main
  assert.ok(w.holds('integration-next-2', 'b3.md') && !w.holds('integration', 'b3.md'));
  w.ok(...w.shipArgs(['b2'], ...P));
  assert.ok(w.holds('main', 'b2.md') && !w.holds('main', 'b3.md'), 'the open batch keeps its work');
  for (const name of ['integration', 'stable']) { assert.equal(w.tip(name), w.tip('main'), name); assert.equal(w.far(name), w.tip('main'), name); }
  w.item('b4', 'b4.md'); w.ok(...w.joinArgs('b4', ...P)); assert.ok(w.holds('integration-next', 'b4.md'), 'and the names go round');
  w.ok(...w.shipArgs(['b3'], ...P)); w.ok(...w.shipArgs(['b4'], ...P)); assert.ok(w.holds('main', 'b4.md')); assert.equal(w.far('integration'), w.tip('main'));
});

test('the lines here move all together or not at all; after the push it is recorded and can be shipped again', (t) => {
  const w = world(t);
  const folder = path.join(w.root, 'main-folder'); w.g('worktree', 'add', '-q', folder, 'main');
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix'));
  const names = ['main', 'integration', 'stable'], tips = () => names.map(w.tip), was = tips();
  const lock = path.join(w.work, '.git', 'refs', 'heads', 'stable.lock');
  fs.writeFileSync(lock, '');
  w.no(/nothing shipped/i, ...w.shipArgs(['fix']));
  assert.deepEqual(tips(), was);
  assert.equal(fs.existsSync(path.join(folder, 'f.md')), false); assert.equal(spawnSync('git', ['status', '--porcelain'], { cwd: folder, encoding: 'utf8' }).stdout, '');
  w.no(/ship-failed/, ...w.shipArgs(['fix'], '--push', 'hub'));
  assert.deepEqual(tips(), was); assert.equal(w.far('main'), w.tip('integration'));
  fs.rmSync(lock);
  w.ok(...w.shipArgs(['fix'], '--push', 'hub'));
  assert.equal(w.tip('main'), w.tip('stable')); assert.ok(w.holds('main', 'f.md') && fs.existsSync(path.join(folder, 'f.md')));
});

test('a batch that starts, is cut or is rebuilt in a checked-out folder never writes over a file git does not track', (t) => {
  const w = world(t, { cap: { items: 1, hours: 4 } });
  fs.appendFileSync(path.join(w.work, '.gitignore'), '*.keep\n'); w.g('switch', '-q', 'main'); w.g('add', '.gitignore'); w.g('commit', '-qm', 'ignore'); w.g('switch', '-q', '--detach');
  for (const name of ['integration', 'stable']) w.g('update-ref', `refs/heads/${name}`, 'main');
  const folder = path.join(w.root, 'batch'), mine = path.join(folder, 'x.keep');
  const add = (branch, file) => { w.g('switch', '-q', branch); fs.writeFileSync(path.join(w.work, file), 'theirs\n'); w.g('add', '-f', file); w.g('commit', '-qm', file); w.g('switch', '-q', '--detach'); };
  const kept = (what, name, was) => { assert.equal(fs.readFileSync(mine, 'utf8'), 'mine\n', what); assert.equal(w.tip(name), was, what); };
  // it starts: main went past the batch and brings the file
  w.g('worktree', 'add', '-q', folder, 'integration'); fs.writeFileSync(mine, 'mine\n');
  add('main', 'x.keep'); w.g('update-ref', 'refs/heads/stable', 'main');
  w.item('fix', 'f.md', ['--base', 'main']);
  let was = w.tip('integration');
  w.no(/in the way.*x\.keep/, ...w.joinArgs('fix')); kept('start', 'integration', was);
  fs.rmSync(mine); w.ok(...w.joinArgs('fix'));
  // it is cut: the second batch's old branch is checked out
  w.g('worktree', 'remove', '--force', folder); w.g('branch', 'integration-next', 'integration~2'); w.g('worktree', 'add', '-q', folder, 'integration-next');
  fs.writeFileSync(mine, 'mine\n'); w.item('two', 't.md', ['--base', 'main']); was = w.tip('integration-next');
  w.no(/in the way.*x\.keep/, ...w.joinArgs('two')); kept('cut', 'integration-next', was);
  // and the join itself: the item brings the file
  fs.rmSync(mine); w.ok(...w.joinArgs('two')); w.ok(...w.shipArgs(['fix'])); w.ok(...w.shipArgs(['two']));
  w.g('worktree', 'remove', '--force', folder); w.g('worktree', 'add', '-q', folder, 'integration');
  w.item('three', 'y.md'); w.g('switch', '-q', 'three'); fs.writeFileSync(path.join(w.work, 'z.keep'), 'theirs\n'); w.g('add', '-f', 'z.keep'); w.g('commit', '-qm', 'z'); w.g('switch', '-q', '--detach');
  fs.writeFileSync(path.join(folder, 'z.keep'), 'mine\n'); was = w.tip('integration');
  w.no(/in the way.*z\.keep/, ...w.joinArgs('three', '--read-lines', '--skills-checked', 'c'));
  assert.equal(fs.readFileSync(path.join(folder, 'z.keep'), 'utf8'), 'mine\n'); assert.equal(w.tip('integration'), was);
});

test('--forwarded is for forward alone: a join that names it is refused', (t) => {
  const w = world(t);
  w.item('fix', 'f.md');
  w.no(/--forwarded/, ...w.joinArgs('fix', '--forwarded', 'main'));
});

test('open takes a base this checkout has no branch of from the server, a line and the default batch alike', (t) => {
  const w = world(t);
  fs.writeFileSync(path.join(w.work, 'factory', 'harness.json'), JSON.stringify({ branches: { lines: LINES, remote: 'hub' } }));
  w.write('future', 'n.md'); w.write('integration', 'i.md'); w.g('push', '-q', 'hub', 'future', 'integration');
  const [future, batch] = [w.tip('future'), w.tip('integration')];
  for (const name of ['future', 'integration', 'stable']) w.g('update-ref', '-d', `refs/heads/${name}`);
  w.item('new', 'x.md', ['--base', 'future']);
  assert.equal(w.g('rev-parse', 'new~1'), future);
  assert.match(fs.readFileSync(path.join(w.work, '.git/factory/branches.jsonl'), 'utf8').trim().split('\n').at(-1), /"branch":"new".*"base":"future".*|"line":"future"/);
  w.ok('open', 'fix', '--reason', 'r', '--owner', 'f', '--tests', 'i.md'); assert.equal(w.tip('fix'), batch);
  w.no(/base nowhere does not exist, here or on hub/, 'open', 'x', '--reason', 'r', '--owner', 'x', '--tests', 'a.md', '--base', 'nowhere');
  w.g('remote', 'set-url', 'hub', path.join(w.root, 'gone.git'));
  w.no(/cannot read future on hub/, 'open', 'x', '--reason', 'r', '--owner', 'x', '--tests', 'a.md', '--base', 'future');
  assert.equal(w.g('for-each-ref', '--format=%(refname:short)', 'refs/heads'), 'fix\nmain\nnew');
});

test('--into a name whose next batch would be a protected branch, or that reads as another line\'s batch, is refused before anything is cut', (t) => {
  const w = world(t, { cap: { items: 1, hours: 4 } });
  for (const name of ['main-next', 'stable-next', 'future-next', 'integration-future-next']) w.g('branch', name, 'main');
  w.item('fix', 'f.md');
  const was = w.g('for-each-ref', '--format=%(refname) %(objectname)');
  for (const name of ['main-next', 'Main-next', 'stable-next', 'future-next', 'integration-future-next', 'INTEGRATION-FUTURE']) w.no(new RegExp(`${name} is no batch of main`), ...w.joinArgs('fix', '--into', name));
  assert.equal(w.g('for-each-ref', '--format=%(refname) %(objectname)'), was);
});

test('the other line\'s work is seen in a batch with a name of its own, and a server that has no such line refuses', (t) => {
  const w = world(t);
  w.g('branch', 'own', 'future'); w.g('push', '-q', 'hub', 'own');
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new', '--into', 'own', '--push', 'hub'));
  w.item('fix', 'f.md'); w.g('switch', '-q', 'fix'); w.g('merge', '-q', '--no-edit', 'own'); w.g('switch', '-q', '--detach');
  w.no(/fix holds work that is only in future/, ...w.joinArgs('fix', '--push', 'hub'));
  w.item('clean', 'c.md'); w.farGit('update-ref', '-d', 'refs/heads/future');
  w.no(/hub has no future/, ...w.joinArgs('clean', '--push', 'hub'));
});

test('record and ship ask the same question of the exact tip: work of the other line comes to main by no road', (t) => {
  const w = world(t);
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new', '--push', 'hub')); w.ok(...w.shipArgs(['new'], ...FUTURE, '--push', 'hub'));
  const start = w.tip('main');
  w.g('branch', 'x/back', 'future');
  w.g('switch', '-q', 'integration'); w.g('merge', '-q', '--no-ff', '-m', 'Join x/back', 'x/back'); w.g('switch', '-q', '--detach');
  w.no(/x\/back holds work that is only in future/, 'record', '--line', 'integration', '--since', start, '--remote', 'hub', '--as', 'pm');
  // a row that got there all the same: ship looks at the tip, not at the rows
  const merge = w.tip('integration');
  fs.appendFileSync(path.join(w.work, '.git/factory/branches.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), verb: 'join', branch: 'x/back', owner: 'x', state: 'joined', into: 'integration', tip: w.g('rev-parse', 'x/back'), mergeCommit: merge, readBy: 'r', readLines: true })}\n`);
  w.no(/integration holds work that is only in future/, ...w.shipArgs(['x/back'], '--push', 'hub'));
  assert.equal(w.tip('main'), start);
});

test('a ship moves main, the first batch\'s branch and the lines that follow, or nothing: one that is missing or has gone its own way refuses', (t) => {
  const w = world(t);
  w.g('branch', 'own', 'main'); w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix', '--into', 'own'));
  const start = w.tip('main');
  w.g('branch', '-m', 'integration', 'aside');
  w.no(/no branch integration here/, ...w.shipArgs(['fix'], '--push', 'hub'));
  w.g('branch', '-m', 'aside', 'integration'); w.write('integration', 'stray.md');
  w.no(/integration holds work that is not in/, ...w.shipArgs(['fix'], '--push', 'hub'));
  assert.equal(w.tip('main'), start); assert.equal(w.far('main'), start);
  w.g('update-ref', 'refs/heads/integration', start);
  w.ok(...w.shipArgs(['fix'], '--push', 'hub'));
  for (const name of ['main', 'integration', 'stable']) { assert.equal(w.tip(name), w.tip('own'), name); assert.equal(w.far(name), w.tip('own'), name); }
});

test('a file git does not track is safe also where the merge itself puts a file somewhere else than the branch did', (t) => {
  const w = world(t);
  fs.appendFileSync(path.join(w.work, '.gitignore'), 'new/keep.md\n'); fs.mkdirSync(path.join(w.work, 'old'));
  w.g('switch', '-q', 'main'); w.g('add', '.gitignore');
  for (const n of [1, 2, 3]) { fs.writeFileSync(path.join(w.work, 'old', `${n}.md`), `a long line of text ${n}\n`); w.g('add', `old/${n}.md`); }
  w.g('commit', '-qm', 'old'); w.g('switch', '-q', '--detach'); for (const n of ['integration', 'stable']) w.g('update-ref', `refs/heads/${n}`, 'main');
  w.item('adds', 'z.md'); w.g('switch', '-q', 'adds'); fs.writeFileSync(path.join(w.work, 'old', 'keep.md'), 'theirs\n'); w.g('add', 'old/keep.md'); w.g('commit', '-qm', 'k'); w.g('switch', '-q', '--detach');
  w.item('moves', 'y.md'); w.g('switch', '-q', 'moves'); w.g('mv', 'old', 'new'); w.g('commit', '-qm', 'mv'); w.g('switch', '-q', '--detach');
  w.ok(...w.joinArgs('moves'));
  const folder = path.join(w.root, 'batch'); w.g('worktree', 'add', '-q', folder, 'integration'); fs.writeFileSync(path.join(folder, 'new', 'keep.md'), 'mine\n');
  const was = w.tip('integration');
  w.no(/in the way.*new\/keep\.md/, ...w.joinArgs('adds'));
  assert.equal(fs.readFileSync(path.join(folder, 'new', 'keep.md'), 'utf8'), 'mine\n'); assert.equal(w.tip('integration'), was);
});

test('--main cannot name another branch on the project\'s own ledger', (t) => {
  const w = world(t);
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix', '--main', 'main'));
  const was = w.g('for-each-ref', '--format=%(refname) %(objectname)');
  w.no(/--main stable/, ...w.shipArgs(['fix'], '--main', 'stable', '--push', 'hub'));
  assert.equal(w.g('for-each-ref', '--format=%(refname) %(objectname)'), was); assert.equal(w.far('stable'), w.tip('main'));
});

test('a forward that was refused half way goes on with its own item at the same tip, and with no other', (t) => {
  const w = world(t);
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix')); w.ok(...w.shipArgs(['fix']));
  const name = `forward/main-${w.tip('main').slice(0, 9)}`;
  w.ok('forward', ...FUTURE, '--as', 'pm'); w.ok('takeout', name, '--reason', 'r', '--as', 'pm'); // open again, as after a refused join
  w.ok('forward', ...FUTURE, '--as', 'pm');
  assert.ok(w.holds('integration-future', 'f.md'));
  const rows = fs.readFileSync(path.join(w.work, '.git/factory/branches.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.branch === name);
  assert.deepEqual(rows.map((r) => r.verb), ['open', 'join', 'takeout', 'join'], 'one open row');
  w.ok('takeout', name, '--reason', 'r', '--as', 'pm'); w.write(name, 'extra.md');
  w.no(/already exists/, 'forward', ...FUTURE, '--as', 'pm');
});

test('a line whose batch names are those of another line is refused, in other letters too', (t) => {
  const w = world(t);
  for (const bad of [{ x: {}, 'x-next': {} }, { x: {}, 'integration-x': {} }, { x: {}, 'integration-X-next': { follows: true } }, { next: {} }, { x: {}, X: {} }, { Main: {} }]) {
    w.config(bad); assert.throws(() => branchSettings(w.work), /branches\.lines" cannot take .* is already a name of/, JSON.stringify(bad));
  }
  for (const good of [{ x: {}, 'x-2': {} }, { x: {}, y: { follows: true } }]) { w.config(good); assert.deepEqual(Object.keys(branchSettings(w.work).lines), Object.keys(good)); }
});

test('a batch with a name of its own belongs to the line the signal file says, for the tool and for the lock', (t) => {
  const w = world(t, { lock: true, cap: { items: 1, hours: 4 } });
  // Main has no batch open, so judged by main's a second item is one too many and a repair has no batch to go to.
  w.g('branch', 'integration-future', 'future'); w.g('branch', 'candidate/f', 'future'); w.g('push', '-q', 'hub', 'candidate/f');
  w.item('new', 'n.md', FUTURE); w.ok(...w.joinArgs('new', '--into', 'candidate/f'));
  assert.equal(w.far('candidate/f'), w.tip('candidate/f'));
  const log = path.join(w.root, 'red.log'); fs.writeFileSync(log, 'red\n');
  w.item('mend', 'm.md', [...FUTURE, '--kind', 'fix']);
  w.ok(...w.joinArgs('mend', '--into', 'candidate/f', '--repair', 'why', '--evidence', log));
  assert.equal(w.far('candidate/f'), w.tip('candidate/f'), 'the lock looked at the line\'s batch, not at main\'s');
  const names = ['new', 'mend'];
  w.ok(...w.shipArgs(names, '--into', 'candidate/f')); // no --line: the name says it
  assert.equal(w.far('future'), w.tip('candidate/f')); assert.ok(!w.holds('main', 'n.md'));
});

test('a forward of what the line already holds makes nothing', (t) => {
  const w = world(t);
  const refs = () => w.g('for-each-ref', '--format=%(refname) %(objectname)');
  w.write('future', 'own.md');
  const was = refs();
  w.no(/already holds main .*Nothing was made/, 'forward', ...FUTURE, '--as', 'pm');
  assert.equal(refs(), was);
});

test('a line that follows main and has gone its own way: the refusal names the commits and the way in', (t) => {
  const w = world(t);
  for (const file of ['one.md', 'two.md']) w.write('stable', file);
  const [two, one] = w.g('log', '-2', '--format=%h', 'stable').split('\n');
  w.item('fix', 'f.md'); w.ok(...w.joinArgs('fix'));
  const said = w.no(/stable holds work that is not in main, 2 commits/, ...w.shipArgs(['fix']));
  assert.ok(said.includes(`${two} stable: two.md; ${one} stable: one.md`), said);
  assert.match(said, /Bring them in as a branch: make one at stable, adopt it/);
});
