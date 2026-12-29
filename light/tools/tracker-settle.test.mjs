// `settle` through the command line, each refusal with its counterexample. Temporary repo, ledger and store only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { trackerHistory, verify } from './tracker-store.mjs';
import { trackerHook } from './tracker-hook.mjs';
import { readTracker } from './tracker.mjs';
import { HOLD_TOOL } from './tracker-rules.mjs';
import { cliLab } from './tracker-lab.test.mjs';

const bind = (principal, tool, role) => ({ transport: 'local', principal, tool, actor: role === 'builder' ? 'builder-a' : 'pm-a', role });
const BINDINGS = [bind('pm', 'adopt', 'pm'), bind('writer-a', 'adopt', 'builder'), bind('pm', 'planner'), bind('principal-pm-a', HOLD_TOOL, 'pm')];

function lab(t) {
  const C = cliLab(t, { bindings: BINDINGS });
  const top = C.L.dir.replace(/\\/g, '/');
  const [repo, ledger] = [`${top}/server`, `${top}/branches.jsonl`];
  const git = (cwd, ...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  const commit = (message) => { git(repo, 'commit', '-q', '--allow-empty', '-m', message); return git(repo, 'rev-parse', 'HEAD'); };
  commit('first');
  // A branch cut from main, with `own` commits of its own.
  const branch = (name, own = 0) => {
    git(repo, 'switch', '-q', '-c', name, 'main');
    for (let i = 0; i < own; i++) commit(`${name} ${i}`);
    const tip = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'switch', '-q', 'main');
    return tip;
  };
  const rows = [];
  const row = (value) => { rows.push(value); writeFileSync(ledger, rows.map((entry) => `${JSON.stringify(entry)}\n`).join('')); };
  writeFileSync(ledger, '');
  const env = { FACTORY_BRANCH_LEDGER: ledger, FACTORY_REPO: repo };
  const run = (args, principal = 'pm') => C.cli(args, { principal, env });
  const ok = (...args) => { const r = run([...args, '--repo', repo]); assert.equal(r.status, 0, `${args.join(' ')}: ${r.stdout}${r.stderr}`); return r.stdout.trim(); };
  const item = (name, sha) => ok('adopt', '--item', name, '--kind', 'tooling', '--owner', 'writer-1', '--stage', 'picked', '--commit', sha);
  const settle = (name, verdict, ...more) => run(['settle', name, '--verdict', verdict, '--reason', 'because', '--repo', repo, ...more]);
  const done = (name, verdict, ...more) => { const r = settle(name, verdict, ...more); assert.equal(r.status, 0, `${name}: ${r.stdout}${r.stderr}`); return r.stdout.trim(); };
  const events = () => trackerHistory(C.L.db).length;
  const refused = (pattern, name, verdict, ...more) => {
    const before = events();
    const r = settle(name, verdict, ...more);
    assert.equal(r.status, 1, `${name} ${verdict}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, pattern);
    assert.equal(events(), before, 'a refusal stores nothing');
  };
  const state = (name) => readTracker(C.L.db).items.get(name);
  const open = () => JSON.parse(ok('list', '--json')).items.map((entry) => entry.item).sort();
  return { ...C, top, repo, git, commit, branch, row, run, ok, item, settle, done, refused, events, state, open, env, ledger };
}

test('in-main: only a tip main holds, asked of git; a gone branch is judged on the recorded commit', (t) => {
  const S = lab(t);
  const merged = S.branch('item/merged', 1);
  S.git(S.repo, 'merge', '-q', '--no-ff', '-m', 'join', 'item/merged');
  const out = S.branch('item/out', 1);
  S.item('item/merged', merged);
  S.item('item/out', out);
  S.item('item/gone-in', merged);
  S.item('item/gone-out', out);
  // Recorded at a commit in main, but the branch went on: the branch's own tip is what counts.
  S.item('item/moved', merged);
  S.git(S.repo, 'branch', 'item/moved', out);
  S.refused(/is not in main/, 'item/out', 'in-main');
  S.refused(/is not in main/, 'item/gone-out', 'in-main');
  S.refused(/is not in main/, 'item/moved', 'in-main');
  assert.match(S.done('item/merged', 'in-main'), /^settled \| item\/merged \| in-main: .* is in main/);
  assert.match(S.done('item/gone-in', 'in-main'), /the branch is gone/);
  assert.deepEqual(S.open(), ['item/gone-out', 'item/moved', 'item/out']);
  assert.ok(S.git(S.repo, 'rev-parse', 'item/merged'), 'no branch is removed');
  assert.equal(verify(S.L.db).ok, true);
  const history = S.ok('status', '--item', 'item/merged').split('\n');
  assert.match(history[0], /^item\/merged settled /);
  assert.match(history[1], /adopt by pm-a/);
  assert.match(history[2], /settled in-main by pm-a: because \[/);
  assert.equal(S.ok('status', '--item', 'item/out').split('\n').length, 1);
});

test('replaced needs a replacing commit that is in main', (t) => {
  const S = lab(t);
  const old = S.branch('item/old', 1);
  const aside = S.branch('item/aside', 1);
  S.item('item/old', old);
  const newer = S.commit('the newer rule');
  S.refused(/needs the commit/, 'item/old', 'replaced');
  S.refused(/is not in main/, 'item/old', 'replaced', '--by-commit', aside);
  S.refused(/is not in main/, 'item/old', 'replaced', '--by-commit', 'nonsense');
  assert.match(S.done('item/old', 'replaced', '--by-commit', newer.slice(0, 10)), /replaced by/);
  assert.equal(S.state('item/old').settled.byCommit, newer);
});

test('nothing-there is refused for commits of its own and for uncommitted files; record keeps on purpose', (t) => {
  const S = lab(t);
  const empty = S.branch('item/empty');
  const own = S.branch('item/own', 1);
  const dirty = S.branch('item/dirty');
  for (const [name, sha] of [['item/empty', empty], ['item/own', own], ['item/dirty', dirty]]) S.item(name, sha);
  S.git(S.repo, 'worktree', 'add', '-q', `${S.top}/wt-dirty`, 'item/dirty');
  writeFileSync(`${S.top}/wt-dirty/new.txt`, 'only copy\n');
  S.commit('main goes on');
  S.refused(/commits of its own/, 'item/own', 'nothing-there');
  S.refused(/1 uncommitted file/, 'item/dirty', 'nothing-there');
  S.refused(/uncommitted file/, 'item/dirty', 'in-main');
  S.done('item/empty', 'nothing-there');
  assert.match(S.done('item/own', 'record'), /kept on purpose/);
  assert.match(S.done('item/dirty', 'record'), /1 uncommitted file/);
  assert.ok(existsSync(`${S.top}/wt-dirty/new.txt`), 'no folder is touched');
  assert.deepEqual(S.open(), []);
});

test('open work is never settled, a reason is required, only the PM settles, and a verdict is said once', (t) => {
  const S = lab(t);
  const sha = S.branch('item/joined', 1);
  const line = S.branch('item/line');
  const held = S.branch('item/held');
  for (const [name, tip] of [['item/joined', sha], ['item/line', line], ['item/held', held]]) S.item(name, tip);
  S.row({ verb: 'open', branch: 'item/joined', state: 'open', tip: held, at: '2026-01-01T00:00:00Z' });
  S.row({ verb: 'join', branch: 'item/joined', state: 'joined', into: 'item/line', tip: sha, at: '2026-01-02T00:00:00Z' });
  S.L.run(HOLD_TOOL, (w, actor) => w.hold(HOLD_TOOL, actor, { ref: 'item/held', holdClass: 'dependency', releaseWhen: 'later', reason: 'r' }), 'pm-a');
  for (const verdict of ['record', 'in-main', 'nothing-there']) S.refused(/open work: joined/, 'item/joined', verdict);
  S.refused(/open work: it is a line/, 'item/line', 'nothing-there');
  S.refused(/open work: held/, 'item/held', 'record');
  S.refused(/verdict is one of/, 'item/line', 'finished');
  S.refused(/no item, no ledger row and no branch/, 'item/never', 'record');
  assert.equal(S.run(['settle', 'item/line', '--verdict', 'record', '--repo', S.repo]).status, 2);
  S.branch('item/x');
  const before = S.events();
  const builder = S.run(['settle', 'item/x', '--verdict', 'record', '--reason', 'r', '--repo', S.repo], 'writer-a');
  assert.match(builder.stdout, /Only the PM adopts|Only the PM settles/);
  assert.equal(S.events(), before);
  // And for work already on record, where adopting says nothing.
  const recorded = S.run(['settle', 'item/held', '--verdict', 'record', '--reason', 'r', '--repo', S.repo], 'writer-a');
  assert.equal(recorded.status, 1);
  S.item('item/y', S.branch('item/y'));
  const asBuilder = S.run(['settle', 'item/y', '--verdict', 'record', '--reason', 'r', '--repo', S.repo], 'writer-a');
  assert.match(asBuilder.stdout, /Only the PM settles/);
  assert.equal(S.state('item/y').stage, 'picked');
  // A row of a table with no reason is refused, dry run or not.
  const file = `${S.top}/no-reason.tsv`;
  writeFileSync(file, 'item/y\trecord\t\t\n');
  assert.match(S.run(['settle', '--from', file, '--repo', S.repo]).stdout, /refused \| item\/y \| a reason is required/);
  S.done('item/x', 'record');
  assert.match(S.done('item/x', 'record'), /^unchanged .*already settled/);
  S.refused(/already settled as record/, 'item/x', 'nothing-there');
  S.row({ verb: 'close', branch: 'item/ended', state: 'closed', at: '2026-01-03T00:00:00Z' });
  S.refused(/ledger already ended it/, 'item/ended', 'record');
  // No branch and no commit on record: nothing shows it is empty.
  S.row({ verb: 'open', branch: 'item/ghost', state: 'open', at: '2026-01-04T00:00:00Z' });
  S.refused(/no commit is known/, 'item/ghost', 'nothing-there');
});

test('a branch with no item: the record is made and ended in one step, or left open with an owner', (t) => {
  const S = lab(t);
  S.branch('proof/kept', 1);
  S.branch('proof/open', 1);
  assert.match(S.done('proof/kept', 'record'), /no record before/);
  assert.deepEqual([S.state('proof/kept').stage, S.state('proof/kept').settled.verdict], ['settled', 'record']);
  S.refused(/needs an owner/, 'proof/open', 'open');
  assert.match(S.done('proof/open', 'open', '--owner', 'writer-2'), /^recorded open .*owner writer-2/);
  assert.deepEqual([S.state('proof/open').stage, S.state('proof/open').owner], ['picked', 'writer-2']);
  assert.deepEqual(S.open(), ['proof/open']);
});

test('a table is a dry run unless --apply, and one bad row stops nothing', (t) => {
  const S = lab(t);
  S.branch('item/a');
  S.branch('item/b', 1);
  S.branch('item/c');
  const file = `${S.top}/settle.tsv`;
  writeFileSync(file, 'item\tverdict\treason\tcommit\n# a note\nitem/a\tnothing-there\tempty\t\nitem/b\tnothing-there\tempty\t\n\nitem/c\trecord\tnotes\t\n');
  const dry = S.run(['settle', '--from', file, '--repo', S.repo]);
  assert.equal(dry.status, 1);
  assert.match(dry.stdout, /would settle \| item\/a[^\n]*\nrefused \| item\/b \| the branch has commits of its own[^\n]*\nwould settle \| item\/c[^\n]*\n3 row\(s\), dry run: nothing written: 2 would settle, 1 refused/);
  assert.equal(S.events(), 0);
  const applied = S.run(['settle', '--from', file, '--apply', '--repo', S.repo]);
  assert.match(applied.stdout, /3 row\(s\): 2 settled, 1 refused/);
  assert.deepEqual([S.state('item/a').stage, S.state('item/b'), S.state('item/c').stage], ['settled', undefined, 'settled']);
  assert.match(S.run(['settle', '--from', file, '--apply', '--repo', S.repo]).stdout, /2 unchanged, 1 refused/);
});

test('a branch joined by plain git and now in main leaves the list when settled; a later join shows it again', (t) => {
  const S = lab(t);
  const sha = S.branch('item/landed');
  const join = (at) => S.row({ verb: 'join', branch: 'item/landed', state: 'joined', into: 'item/line', tip: sha, at });
  S.item('item/landed', sha);
  join('2026-01-01T00:00:00Z');
  S.done('item/landed', 'in-main');
  assert.deepEqual(S.open(), []);
  join('2099-01-01T00:00:00Z');
  assert.deepEqual(S.open(), ['item/landed']);
});

test('a settled name opened again is picked anew', (t) => {
  const S = lab(t);
  const sha = S.branch('item/again');
  S.item('item/again', sha);
  S.done('item/again', 'nothing-there');
  const env = { ...S.environment({ principal: 'pm' }), ...S.env };
  assert.equal(trackerHook('open', 'item/again', { tip: sha, owner: 'writer-3', kind: 'tooling' }, env), 'recorded');
  assert.deepEqual([S.state('item/again').stage, S.state('item/again').owner], ['picked', 'writer-3']);
});

test('reconcile names branches with only a folder record, and folders with uncommitted files', (t) => {
  const S = lab(t);
  const root = `${S.top}/wt`;
  S.git(S.repo, 'worktree', 'add', '-q', '-b', 'item/foldered', `${root}/one`);
  S.ok('folder', 'add', '--path', `${root}/one`, '--branch', 'item/foldered', '--by', 'c');
  writeFileSync(`${root}/one/new.txt`, 'only copy\n');
  const found = () => JSON.parse(S.run(['folders', 'reconcile', '--root', root, '--repo', S.repo, '--json']).stdout);
  assert.deepEqual(found().folderOnly, ['item/foldered']);
  assert.deepEqual(found().uncommitted, [`${root}/one (1 file(s))`]);
  const text = S.run(['folders', 'reconcile', '--root', root, '--repo', S.repo]).stdout;
  assert.match(text, /only a folder record: 1\n {2}item\/foldered\nfolders with uncommitted files: 1\n/);
  S.item('item/foldered', S.git(S.repo, 'rev-parse', 'item/foldered'));
  assert.deepEqual(found().folderOnly, []);
});
