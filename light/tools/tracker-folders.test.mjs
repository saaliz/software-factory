// The folder record through the command the clean-up tools call, each rule with what it refuses.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { trackerHistory, verify } from './tracker-store.mjs';
import { readTracker } from './tracker.mjs';
import { folderPath } from './tracker-folders.mjs';
import { TIP_A, cliLab } from './tracker-lab.test.mjs';

const PM = { transport: 'local', principal: 'pm', tool: 'adopt', actor: 'pm-a' };
// No TRACKER_PRINCIPAL, as the clean-up tools call it.
function lab(t, extra = {}) {
  const C = cliLab(t, { bindings: [PM] });
  const run = (...args) => C.cli(args, { omit: ['TRACKER_PRINCIPAL'], env: { ...extra } });
  const ok = (...args) => { const r = run(...args); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  const folder = (op, path, ...rest) => ok('folder', op, '--path', path, '--by', 'cleaner', ...rest);
  const list = (...args) => JSON.parse(ok('folders', '--json', ...args)).folders;
  const events = () => trackerHistory(C.L.db).length;
  return { ...C, run, ok, folder, list, events };
}
const whole = ['--what', 'whole'];
const output = ['--what', 'build-output'];

test('a folder is recorded, announced, removed; the record keeps who, when, what, size and archive', (t) => {
  const F = lab(t);
  F.folder('add', 'Q:/x/wt/one', '--branch', 'item/one', '--commit', TIP_A, '--item', 'item/one');
  F.folder('removing', 'Q:/x/wt/one', ...whole);
  assert.equal(F.list()[0].state, 'removing');
  F.folder('removed', 'Q:/x/wt/one', ...whole, '--bytes', '42', '--archive', 'archive/one');
  const [row] = F.list('--state', 'removed');
  assert.deepEqual([row.path, row.branch, row.commit, row.removed_by, row.what, row.bytes, row.archive],
    ['Q:/x/wt/one', 'item/one', TIP_A, 'cleaner', 'whole', 42, 'archive/one']);
  assert.ok(Date.parse(row.removed_at));
  assert.deepEqual(F.list('--state', 'present'), []);
  assert.equal(verify(F.L.db).ok, true);
  assert.deepEqual([...readTracker(F.L.db).items], [], 'folder records make no work item');
});

test('no record, no removal: each refusal exits non-zero and stores nothing', (t) => {
  const F = lab(t);
  const refused = (code, pattern, ...args) => {
    const before = F.events();
    const r = F.run('folder', ...args);
    assert.equal(r.status, code, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, pattern);
    assert.equal(F.events(), before);
  };
  refused(1, /no record/, 'removing', '--path', 'Q:/x/never', '--by', 'c', ...whole);
  F.folder('add', 'Q:/x/a');
  refused(1, /not recorded before/, 'removed', '--path', 'Q:/x/a', '--by', 'c', ...whole);
  F.folder('removing', 'Q:/x/a', ...output);
  refused(1, /not recorded before/, 'removed', '--path', 'Q:/x/a', '--by', 'c', ...whole);
  F.folder('removing', 'Q:/x/a', ...whole);
  refused(1, /is being removed/, 'add', '--path', 'Q:/x/a', '--by', 'c');
  refused(1, /--reason/, 'kept', '--path', 'Q:/x/a', '--by', 'c', ...whole);
  refused(1, /--what/, 'removing', '--path', 'Q:/x/a', '--by', 'c', '--what', 'some');
  refused(1, /--bytes/, 'removed', '--path', 'Q:/x/a', '--by', 'c', ...whole, '--bytes', '');
  refused(1, /40-hex/, 'add', '--path', 'Q:/x/b', '--by', 'c', '--commit', 'abc');
  refused(2, /--path --by/, 'add', '--path', 'Q:/x/b');
  refused(2, /--path --by/, 'drop', '--by', 'c');
});

test('removing build output leaves the folder present; kept puts a whole removal back', (t) => {
  const F = lab(t);
  F.folder('add', 'Q:/x/a');
  F.folder('removing', 'Q:/x/a', ...output);
  assert.equal(F.list()[0].state, 'present');
  F.folder('removed', 'Q:/x/a', ...output, '--bytes', '7');
  assert.deepEqual([F.list()[0].state, F.list()[0].what, F.list()[0].bytes], ['present', 'build-output', 7]);
  F.folder('removing', 'Q:/x/a', ...whole);
  F.folder('kept', 'Q:/x/a', ...whole, '--reason', 'uncommitted work');
  assert.deepEqual([F.list()[0].state, F.list()[0].kept_reason], ['present', 'uncommitted work']);
});

test('one path in one spelling; a repeat adds nothing; a folder made again starts a new life', (t) => {
  const F = lab(t);
  F.folder('add', 'Q:\\x\\wt\\One');
  const before = F.events();
  assert.match(F.folder('add', 'q:/X/WT/one/'), /already recorded/);
  assert.equal(F.events(), before);
  F.folder('removing', '//?/q:/x/wt//one', ...whole);
  assert.match(F.folder('removing', 'Q:/x/wt/one', ...whole), /already recorded/);
  F.folder('removed', 'Q:/x/wt/one', ...whole);
  assert.match(F.folder('removed', 'Q:/x/wt/one', ...whole), /already recorded/);
  assert.equal(F.run('folder', 'removing', '--path', 'Q:/x/wt/one', '--by', 'c', ...whole).status, 1);
  F.folder('add', 'Q:/x/wt/one', '--branch', 'item/again');
  assert.deepEqual(F.list().map((row) => [row.state, row.branch]), [['removed', null], ['present', 'item/again']]);
  assert.equal(folderPath('Q:/x/wt/one/../two/'), 'Q:/x/wt/two');
  if (process.platform === 'win32') assert.throws(() => folderPath('/e/x/wt'), /drive letter/);
});

test('import records disk and worktrees once; reconcile names each difference; branches show present or removed', (t) => {
  const F = lab(t);
  const top = F.L.dir.replace(/\\/g, '/');
  const [repo, root, ledger] = [`${top}/server`, `${top}/wt`, `${top}/branches.jsonl`];
  const git = (cwd, ...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(repo, 'worktree', 'add', '-q', '-b', 'item/held', `${root}/held`);
  git(repo, 'branch', 'item/loose');
  mkdirSync(`${root}/plain`);
  writeFileSync(ledger, `${JSON.stringify({ verb: 'close', branch: 'item/held', state: 'closed' })}\n`);
  const env = { FACTORY_BRANCH_LEDGER: ledger };
  const run = (...args) => F.cli(args, { omit: ['TRACKER_PRINCIPAL'], env });
  const at = ['--root', root, '--repo', repo];
  const found = () => JSON.parse(run('folders', 'reconcile', '--json', ...at).stdout);

  assert.match(run('folders', 'import', '--dry', ...at).stdout, /would record 2 folder/);
  assert.equal(F.events(), 0, 'a dry run stores nothing');
  assert.equal(found().unrecorded.length, 2);
  assert.match(run('folders', 'import', ...at).stdout, /recorded 2 folder/);
  assert.match(run('folders', 'import', ...at).stdout, /recorded 0 folder/);
  const rows = JSON.parse(run('folders', '--json', '--repo', repo).stdout).folders;
  assert.deepEqual(rows.map((row) => [row.path.split('/').pop(), row.branch, row.commit?.length ?? null, row.branch_state, row.branch_closed]),
    [['held', 'item/held', 40, 'present', true], ['plain', null, null, null, false]]);
  assert.deepEqual(found().branches.sort(), ['item/loose', 'main']);

  F.ok('folder', 'add', '--path', `${root}/ghost`, '--branch', 'item/gone', '--by', 'c');
  F.ok('folder', 'removing', '--path', `${root}/plain`, '--by', 'c', ...whole);
  F.ok('folder', 'removing', '--path', `${root}/held`, '--by', 'c', ...whole);
  F.ok('folder', 'removed', '--path', `${root}/held`, '--by', 'c', ...whole);
  mkdirSync(`${root}/new`);
  const differs = run('folders', 'reconcile', '--json', ...at);
  assert.equal(differs.status, 1);
  const names = Object.fromEntries(Object.entries(JSON.parse(differs.stdout)).map(([key, list]) => [key, list.map((p) => p.replace(`${root}/`, ''))]));
  assert.deepEqual([names.unrecorded, names.gone, names.back, names.unfinished], [['new'], ['ghost'], ['held'], ['plain']]);
  assert.equal(JSON.parse(run('folders', '--json', '--repo', repo).stdout).folders.find((row) => row.branch === 'item/gone').branch_state, 'removed');

  // Nothing differs once the record says what is there: exit 0.
  git(repo, 'branch', '-D', 'item/loose');
  git(repo, 'branch', '-m', 'main', 'item/held2');
  rmSync(join(root, 'held'), { recursive: true, force: true });
  F.ok('folder', 'add', '--path', `${root}/new`, '--branch', 'item/held2', '--by', 'c');
  F.ok('folder', 'removing', '--path', `${root}/ghost`, '--by', 'c', ...whole);
  F.ok('folder', 'removed', '--path', `${root}/ghost`, '--by', 'c', ...whole);
  F.ok('folder', 'kept', '--path', `${root}/plain`, '--by', 'c', ...whole, '--reason', 'in use');
  // A folder record does not say what a branch is: the ledger row does.
  writeFileSync(ledger, ['item/held', 'item/held2'].map((branch) => `${JSON.stringify({ verb: 'close', branch, state: 'closed' })}\n`).join(''));
  const clean = run('folders', 'reconcile', ...at);
  assert.equal(clean.status, 0, clean.stdout);
});
