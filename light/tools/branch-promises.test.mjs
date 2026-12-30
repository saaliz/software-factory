// The owner's rules for branch.mjs, written from the rules and not from the code, by a session that did not build it.
// main only moves forward, only with proof for exactly the shipped commit, with nothing newly failing; code is written with the
// proper skills, proven from the writer's own transcript, before the first edit; sensitive files are read line by line;
// what did not run is never a pass; nothing invented about the past; nothing unmerged is ever deleted.
// Temporary repositories and ledgers only. A test titled "FINDING" that fails is a hole in the tool: do not weaken or skip it.
//   node --test factory/tools/branch-promises.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { adopt, checkTests, close, fileLedger, gitIn, join, loadSignal, open, read, ready, record, ship, sshLedger } from './branch.mjs';

const TOOL = fileURLToPath(new URL('./branch.mjs', import.meta.url));
const made = [];
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'promise-'))); made.push(d); return d; };
const GIT = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false'];
const git = (cwd, ...a) => {
  const r = spawnSync('git', [...GIT, ...a], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `${a.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); return file; };
const commit = (cwd, file, text = file, message = file) => { write(path.join(cwd, file), text); git(cwd, 'add', file); git(cwd, 'commit', '-qm', message); };
const json = (value) => write(path.join(tmp(), 'r.json'), value);
const call = (name, input, id = `t${Math.random().toString(36).slice(2)}`) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const transcript = (...entries) => write(path.join(tmp(), 'session.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n'));
const skill = (s) => call('Skill', { skill: s });
const sh = (command) => call('Bash', { command });
// the writer's own session: it committed this branch's work (the subject shows in its commit command)
const good = (subject = 'src/a.cs') => transcript(skill('builder'), skill('coding'), skill('testing'), call('Edit', { file_path: '/srv/repo/src/x.cs' }), sh(`git commit -qm "${subject}"`));
const refuses = (fn, what) => assert.throws(fn, (e) => e.constructor.name === 'Refusal' || assert.fail(`crashed instead of refusing: ${e.stack}`), what);

/** A repository with main and integration, its ledger in a temporary file, pm as merge owner. */
function world() {
  const root = tmp();
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'core.autocrlf', 'false');
  commit(root, 'a.test');
  git(root, 'branch', 'integration');
  const ledgerFile = path.join(tmp(), 'branches.jsonl');
  const ledger = fileLedger(ledgerFile);
  const ctx = { git: gitIn(root), gitAt: gitIn, ledger, now: () => Date.now(), cwd: root, main: 'main', removeFolders: true };
  ledger.writeState({ ...loadSignal(ctx), owner: 'pm' });
  let n = 0;
  const work = (name, files, base = 'integration') => {
    open(ctx, name, { reason: 'r', owner: `w${n++}`, tests: 'a.test', base });
    git(root, 'checkout', '-q', name);
    for (const f of [files].flat()) commit(root, f);
    git(root, 'checkout', '-q', 'main');
  };
  const tip = (ref = 'integration') => git(root, 'rev-parse', ref);
  const joinIt = (name, extra = {}) => join(ctx, name, { as: 'pm', readBy: 'pm', readLines: true, noReceipt: 'compiled with the batch', record: good(git(root, 'log', '--no-merges', '--format=%s', '-1', name)), ...extra });
  const pass = () => json({ commit: tip(), verdict: 'PASS', ran: 5 });
  const shipIt = (verdicts, extra = {}) => ship(ctx, { as: 'pm', verdict: verdicts, testReceipt: pass(), noClose: true, ...extra });
  return { root, ctx, ledger, ledgerFile, work, tip, joinIt, pass, shipIt };
}

// ---- Skills, proven from the writer's own transcript ----
const codeJoin = (record, file = 'src/a.cs') => { const w = world(); w.work('b', file); return () => { try { return w.joinIt('b', { record }); } catch (e) { assert.match(e.message, /skill|record/i, 'refused, but not for the skills'); throw e; } }; };

test('skills: the writer who loaded builder and coding first is accepted (control)', () => {
  codeJoin(good())();
});
test('skills: loading them after the first Edit does not count (control)', () => {
  refuses(codeJoin(transcript(call('Edit', { file_path: '/srv/r/a.cs' }), skill('builder'), skill('coding'))));
});
test('FINDING skills: a Skill call that FAILED does not load the skill', () => {
  const failed = (s, id) => [call('Skill', { skill: s }, id), { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'Unknown skill' }] } }];
  refuses(codeJoin(transcript(...failed('builder', 'u1'), ...failed('coding', 'u2'), call('Edit', { file_path: '/srv/r/a.cs' }))));
});
test('FINDING skills: a command that only quotes the text "cat .../SKILL.md" loads nothing', () => {
  refuses(codeJoin(transcript(sh('echo "cat .claude/skills/builder/SKILL.md .claude/skills/coding/SKILL.md"'))));
});
test('FINDING skills: searching one line of a SKILL.md for the word "type" loads nothing', () => {
  refuses(codeJoin(transcript(sh('grep -c type .claude/skills/builder/SKILL.md .claude/skills/coding/SKILL.md'))));
});
for (const [label, command] of [
  ['node -e writeFileSync', `node -e "require('fs').writeFileSync('src/a.cs','x')"`],
  ['python -c open().write', `python -c "open('src/a.cs','w').write('x')"`],
  ['cp over a source file', 'cp /srv/drafts/a.cs src/a.cs'],
  ['PowerShell WriteAllText', "[IO.File]::WriteAllText('src/a.cs','x')"],
  ['perl -pi', "perl -pi -e 's/a/b/' src/a.cs"],
]) {
  test(`FINDING skills: a first edit by ${label}, skills loaded only afterwards, is refused`, () => {
    refuses(codeJoin(transcript(sh(command), skill('builder'), skill('coding'))));
  });
}
test('skills: a first edit by shell redirect or git commit before loading is refused (control)', () => {
  for (const c of ['echo x > src/a.cs', 'git commit -am x']) refuses(codeJoin(transcript(sh(c), skill('builder'), skill('coding'))), c);
});
test('FINDING skills: a first edit in a worktree under the system Temp folder still counts as an edit', () => {
  refuses(codeJoin(transcript(call('Edit', { file_path: 'Q:\\tmp\\branch-wt-1\\src\\a.cs' }), skill('builder'), skill('coding'))));
});
test("FINDING skills: a transcript of another writer, who edited and committed nothing, proves nothing", () => {
  refuses(codeJoin(transcript(skill('builder'), skill('coding'), call('Read', { file_path: '/srv/r/README.md' }))));
});
for (const file of ['tools/a.js', 'tools/a.py', 'tools/a.sh', '.github/workflows/gate.yml', 'src/App.csproj']) {
  test(`FINDING skills: ${file} is code; --no-record is refused`, () => {
    const w = world(); w.work('b', file);
    refuses(() => w.joinIt('b', { record: undefined, noRecord: 'x', readLines: true }));
  });
}
test('FINDING skills: a .cs file with an Arabic name is still code; --no-record is refused', () => {
  const w = world(); w.work('b', 'src/درجات.cs');
  refuses(() => w.joinIt('b', { record: undefined, noRecord: 'x' }));
});

// ---- Sensitive files are read line by line ----
test('lines: a migration and a Security path need --read-lines (control)', () => {
  for (const f of ['src/Records/Migrations/1.sql', 'src/Security/a.cs']) { const w = world(); w.work('b', f); assert.throws(() => w.joinIt('b', { readLines: false }), /--read-lines/, f); }
});
for (const file of [
  'product/platform/core/integrations/Shop.Core.Integrations/Domain/SignIn.cs',
  'product/platform/core/communication/Shop.Core.Communication/Domain/ConcernService.cs',
  'src/Access/Permissions.cs',
  'src/ChildProtection/Cases.cs',
]) {
  test(`FINDING lines: sign-in, rights or child protection file ${path.basename(file)} needs --read-lines`, () => {
    const w = world(); w.work('b', file);
    assert.throws(() => w.joinIt('b', { readLines: false }), /--read-lines/);
  });
}
test('FINDING lines: moving a file out of Security/ (and so changing what guards it) needs --read-lines', () => {
  const w = world();
  commit(w.root, 'src/Security/Guard.cs', Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'));
  git(w.root, 'branch', '-f', 'integration', 'main');
  w.work('b', 'note.txt');
  git(w.root, 'checkout', '-q', 'b');
  fs.mkdirSync(path.join(w.root, 'src/Util'), { recursive: true });
  git(w.root, 'mv', 'src/Security/Guard.cs', 'src/Util/Thing.cs');
  git(w.root, 'commit', '-qm', 'tidy');
  git(w.root, 'checkout', '-q', 'main');
  assert.throws(() => w.joinIt('b', { readLines: false }), /--read-lines/);
});

// ---- A branch that moved after the read ----
test('moved: a branch that moved after it was marked ready is refused (control)', () => {
  const w = world(); w.work('b', 'src/a.cs');
  ready(w.ctx, 'b', { compile: json({ sha: w.tip('b'), exitCode: 0 }) });
  git(w.root, 'checkout', '-q', 'b'); commit(w.root, 'src/late.cs'); git(w.root, 'checkout', '-q', 'main');
  refuses(() => w.joinIt('b', { noReceipt: undefined }));
});

// ---- Proof for exactly the shipped commit; what did not run is never a pass ----
test('receipt: empty, without verdict, another commit, or FAIL is refused (control)', () => {
  const tip = 'a'.repeat(40);
  for (const r of ['', {}, { commit: tip }, { commit: 'b'.repeat(40), verdict: 'PASS' }, { commit: tip, verdict: 'FAIL', newlyFailing: [] }]) assert.throws(() => checkTests(write(path.join(tmp(), 'r'), r), tip), `${JSON.stringify(r)}`);
});
for (const r of [
  { verdict: 'NOT RUN', newlyFailing: [] },
  { verdict: 'PASS', newlyFailing: [], notRun: ['run/1-identity'] },
  { newlyFailing: [], notRun: ['run/1-identity'] },
  { verdict: 'INFRA-RETRY', newlyFailing: 0 },
]) {
  test(`FINDING receipt: ${JSON.stringify(r)} is not proof`, () => {
    const tip = 'a'.repeat(40);
    refuses(() => checkTests(json({ commit: tip, ...r }), tip));
  });
}
test('FINDING ship: main does not move with no test receipt at all', () => {
  const w = world(); w.work('b', 'src/a.cs'); w.joinIt('b');
  const was = w.tip('main');
  refuses(() => ship(w.ctx, { as: 'pm', verdict: 'b: pass', noTestReceipt: 'no time', noClose: true }));
  assert.equal(w.tip('main'), was);
});

const run = (name, ...bookings) => {
  const dir = path.join(tmp(), name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [i, b] of bookings.entries()) {
    const d = path.join(dir, `${i + 1}-${b.module ?? 'm'}`);
    fs.mkdirSync(d, { recursive: true });
    if (b.exit !== undefined) write(path.join(d, 'booking-terminal.json'), { status: 'NATIVE TERMINAL', exit: b.exit, commit: b.commit === undefined ? 'c'.repeat(40) : b.commit });
    if (b.tests) write(path.join(d, 'results.xml'), `<assemblies>${b.tests.map(([n, r]) => `<test name="${n}" result="${r}"></test>`).join('')}</assemblies>`);
  }
  write(path.join(dir, 'dispatch-plan.json'), { bookings: bookings.map((b, i) => ({ name: `${i + 1}-${b.module ?? 'm'}` })) });
  write(path.join(dir, 'terminal.json'), {});
  return dir;
};
const verdictOr = (fn) => { try { return fn().verdict; } catch { return 'REFUSED'; } };

// ---- main only moves forward; the remote; a half push ----
const withRemote = () => {
  const w = world();
  const remote = tmp();
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  git(w.root, 'remote', 'add', 'pc', remote);
  git(w.root, 'push', '-q', 'pc', 'main', 'integration');
  w.work('b', 'src/a.cs'); w.joinIt('b');
  return { ...w, remote, far: (ref) => git(remote, 'rev-parse', ref) };
};
test('remote: a remote main that moved on is not overwritten and local main stays (control)', () => {
  const w = withRemote();
  const other = tmp();
  git(other, 'clone', '-q', w.remote, '.');
  commit(other, 'elsewhere.txt'); git(other, 'push', '-q', 'origin', 'main');
  const [here, there] = [w.tip('main'), w.far('main')];
  refuses(() => w.shipIt('b: pass', { push: 'pc' }));
  assert.deepEqual([w.tip('main'), w.far('main')], [here, there]);
});
test('remote: a server that rejects one of the two refs moves neither (control)', () => {
  const w = withRemote();
  write(path.join(w.remote, 'hooks', 'update'), '#!/bin/sh\n[ "$1" = refs/heads/integration ] && exit 1\nexit 0\n');
  fs.chmodSync(path.join(w.remote, 'hooks', 'update'), 0o755);
  const [here, there] = [w.tip('main'), w.far('main')];
  refuses(() => w.shipIt('b: pass', { push: 'pc' }));
  assert.deepEqual([w.tip('main'), w.far('main')], [here, there]);
});
test('FINDING remote: when local main cannot fast-forward, a refused ship has not already moved the remote main', () => {
  const w = withRemote();
  write(path.join(w.root, 'src/a.cs'), 'an untracked file in the main worktree, in the way');
  const there = w.far('main');
  refuses(() => w.shipIt('b: pass', { push: 'pc' }));
  assert.equal(w.far('main'), there, 'the remote main moved although ship refused and recorded nothing');
});

// ---- A ship with a hand-changed merge ----
const conflicted = (resolve) => {
  const w = world(); w.work('b', 'src/a.cs'); w.joinIt('b');
  git(w.root, 'checkout', '-q', 'integration');
  git(w.root, 'reset', '-q', '--hard', 'main');
  git(w.root, 'merge', '-q', '--no-ff', '--no-commit', 'b');
  resolve(w.root);
  git(w.root, 'commit', '-qm', 'join b into integration');
  git(w.root, 'checkout', '-q', 'main');
  return w;
};
test('hand: a file written inside the merge stops the ship (control)', () => {
  const w = conflicted((root) => { write(path.join(root, 'src/extra.cs'), 'smuggled'); git(root, 'add', 'src/extra.cs'); });
  refuses(() => w.shipIt('b: pass'));
});
test("FINDING hand: a merge that threw away the branch's work does not ship it as shipped", () => {
  const w = conflicted((root) => git(root, 'rm', '-qf', 'src/a.cs'));
  refuses(() => w.shipIt('b: pass'));
});

// ---- Recorded joins: nothing invented; two merges of one branch ----
const plainWorld = () => {
  const w = world();
  const remote = tmp();
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  git(w.root, 'remote', 'add', 'pc', remote);
  git(w.root, 'push', '-q', 'pc', 'main');
  git(w.root, 'branch', 'item/line');
  const since = w.tip('main');
  const plain = (name, file, words) => {
    const has = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], { cwd: w.root }).status === 0;
    git(w.root, 'checkout', '-q', ...(has ? [name] : ['-b', name, 'item/line']));
    commit(w.root, file);
    git(w.root, 'checkout', '-q', 'item/line');
    git(w.root, 'merge', '-q', '--no-ff', '-m', `Join ${name}: ${words}`, name);
    git(w.root, 'checkout', '-q', 'main');
  };
  const args = { line: 'item/line', since, remote: 'pc', as: 'pm' };
  const shipLine = (verdicts) => ship(w.ctx, { as: 'pm', into: 'item/line', verdict: verdicts, testReceipt: json({ commit: w.tip('item/line'), verdict: 'PASS', ran: 5 }), compile: json({ sha: w.tip('item/line'), exitCode: 0 }), noClose: true });
  return { ...w, plain, args, shipLine };
};
test('record: an unread sensitive join stops the ship until read (control)', () => {
  const w = plainWorld();
  w.plain('item/x', 'src/identity/a.cs', 'words');
  record(w.ctx, w.args);
  refuses(() => w.shipLine('item/x: pass'));
  read(w.ctx, 'item/x', { as: 'pm', readBy: 'pm', readLines: true });
  w.shipLine('item/x: pass');
});
for (const words of ['not yet read by the PM', 'to be read line by line by the PM']) {
  test(`FINDING record: a subject saying "${words}" records no read`, () => {
    const w = plainWorld();
    w.plain('item/x', 'src/identity/a.cs', words);
    const [row] = record(w.ctx, { ...w.args, dryRun: true }).rows;
    assert.deepEqual([row.readBy, row.readLines], [null, false]);
  });
}
test('two merges of one branch in ONE record run: the unread one still holds the ship (control)', () => {
  const w = plainWorld();
  w.plain('item/x', 'src/identity/a.cs', 'words');
  w.plain('item/x', 'b.txt', 'read and approved by the PM');
  record(w.ctx, w.args);
  refuses(() => w.shipLine('item/x: pass'));
});
test('FINDING two merges of one branch across TWO record runs: the unread first one still holds the ship', () => {
  const w = plainWorld();
  w.plain('item/x', 'src/identity/a.cs', 'words');
  record(w.ctx, w.args);
  w.plain('item/x', 'b.txt', 'read and approved by the PM');
  record(w.ctx, w.args);
  refuses(() => w.shipLine('item/x: pass'));
});
test('FINDING two merges: joining the tool way does not wipe the line read owed by an earlier recorded join', () => {
  const w = plainWorld();
  w.plain('item/x', 'src/identity/a.cs', 'words');
  record(w.ctx, w.args); // unread, and no ledger row before it, so the writer adds more and it is joined again
  git(w.root, 'checkout', '-q', 'item/x'); commit(w.root, 'b.txt'); git(w.root, 'checkout', '-q', 'main');
  try { w.joinIt('item/x', { into: 'item/line' }); } catch { /* refusing the join is also fine */ }
  refuses(() => w.shipLine('item/x: pass'));
});

// ---- Nothing unmerged is ever deleted ----
test('close: a server copy holding more than main is kept (control)', () => {
  const w = withRemote();
  git(w.root, 'push', '-q', 'pc', 'b');
  w.shipIt('b: pass');
  git(w.root, 'checkout', '-q', 'b'); commit(w.root, 'more.txt'); git(w.root, 'push', '-q', 'pc', 'b'); git(w.root, 'reset', '-q', '--hard', 'HEAD~1'); git(w.root, 'checkout', '-q', 'main');
  const there = w.far('b');
  close(w.ctx, 'b', { remote: 'pc', bundleDir: tmp() });
  assert.equal(w.far('b'), there);
});
test('FINDING close: a second bundle the same day does not overwrite the first (its work would be gone)', () => {
  const w = world();
  const bundleDir = tmp();
  w.work('b', 'first.txt');
  const first = w.tip('b');
  const one = close(w.ctx, 'b', { bundleDir }).bundle;
  w.work('b', 'second.txt');
  close(w.ctx, 'b', { bundleDir });
  assert.match(git(w.root, 'bundle', 'list-heads', one), new RegExp(first), 'the first closed work is no longer in its bundle');
});

// ---- Two people at once ----
const cli = (w, ...argv) => new Promise((done) => {
  const p = spawn(process.execPath, [TOOL, ...argv, '--ledger', w.ledgerFile], { cwd: w.root });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => done({ code, out }));
});
test('at once: two records give one row per merge (control)', async () => {
  const w = plainWorld();
  w.plain('item/x', 'x.txt', 'read and approved by the PM');
  const args = ['record', '--line', 'item/line', '--since', w.args.since, '--remote', 'pc', '--as', 'pm'];
  await Promise.all([cli(w, ...args), cli(w, ...args), cli(w, ...args)]);
  assert.equal(w.ledger.read().filter((r) => r.verb === 'record').length, 1);
});
test('at once: two ships give one ship row (control)', async () => {
  const w = world(); w.work('b', 'src/a.cs'); w.joinIt('b');
  const args = ['ship', '--as', 'pm', '--verdict', 'b: pass', '--test-receipt', w.pass(), '--no-close'];
  const results = await Promise.all([cli(w, ...args), cli(w, ...args)]);
  assert.deepEqual(results.map((r) => r.code).sort(), [0, 1], results.map((r) => r.out).join());
  assert.equal(w.ledger.read().filter((r) => r.verb === 'ship').length, 1);
});
test('FINDING at once: the ledger read over ssh (--ledger-ssh) is also locked against two writers', () => {
  assert.equal(typeof sshLedger('host:/tmp/x', () => ({ status: 0, stdout: '' })).locked, 'function');
});

// ======== Round 2: ways round the repaired rules ========
const sessionWith = (...first) => transcript(...first, skill('builder'), skill('coding'), call('Edit', { file_path: '/srv/r/a.cs' }), sh('git commit -qm src/a.cs'));
test('skills: a first change by sed -i or awk redirect before loading is refused (control)', () => {
  for (const c of ['sed -i s/a/b/ src/a.cs', "sed -Ei 's/a/b/' src/a.cs", "awk '{print}' x > src/a.cs"]) refuses(codeJoin(sessionWith(sh(c))), c);
});
for (const command of [
  'env python3 tools/rewrite.py src/a.cs',
  'awk -i inplace "{sub(/a/,1)}1" src/a.cs',
  'echo "done: `cp /srv/drafts/a.cs src/a.cs`"',
]) {
  test(`FINDING round 2 skills: ${command} before the skills is a change, not a read`, () => {
    refuses(codeJoin(sessionWith(sh(command))));
  });
}
test("FINDING round 2 writer: a session that edited something else and committed nothing is not the writer of a branch with commits", () => {
  refuses(codeJoin(transcript(skill('builder'), skill('coding'), call('Write', { file_path: '/srv/notes/todo.md', content: 'x' }))));
});

// ---- A receipt says how many tests ran, at least one ----
test('round 2 receipt: a PASS with ran 0 is refused, with ran 3 accepted (control)', () => {
  const tip = 'a'.repeat(40);
  refuses(() => checkTests(json({ commit: tip, verdict: 'PASS', ran: 0 }), tip));
  checkTests(json({ commit: tip, verdict: 'PASS', ran: 3 }), tip);
});
test('FINDING round 2 receipt: a hand-written commit and PASS, with no count of tests run, is not proof', () => {
  const tip = 'a'.repeat(40);
  refuses(() => checkTests(json({ commit: tip, verdict: 'PASS' }), tip));
  refuses(() => checkTests(write(path.join(tmp(), 'r.txt'), `head=${tip}\nverdict=PASS\n`), tip));
});
test('FINDING round 2 receipt: newlyFailing written as one test name is not "nothing newly failing"', () => {
  const tip = 'a'.repeat(40);
  refuses(() => checkTests(json({ commit: tip, verdict: 'PASS', ran: 3, newlyFailing: 'Fees.Charge' }), tip));
});

// ---- Sensitive files of this repository, changed in lines that hold no telling word ----
const P = 'product/platform';
const quietChange = (file) => {
  const w = world();
  commit(w.root, file, 'class A {\n  bool May(Person p) => p.Listed && !p.Barred;\n}\n', 'base');
  git(w.root, 'branch', '-f', 'integration', 'main');
  open(w.ctx, 'b', { reason: 'r', owner: 'w', tests: 'a.test' });
  git(w.root, 'checkout', '-q', 'b');
  commit(w.root, file, 'class A {\n  bool May(Person p) => true;\n}\n', 'src/a.cs');
  git(w.root, 'checkout', '-q', 'main');
  return () => { try { return w.joinIt('b', { readLines: false }); } catch (e) { assert.match(e.message, /--read-lines/); throw e; } };
};
test('round 2 lines: the same quiet change in an identity file needs --read-lines (control)', () => {
  refuses(quietChange(`${P}/core/identity/X/Domain/Collection/PickUpService.cs`));
});
for (const file of [
  `${P}/modules/attendance/Shop.Modules.Attendance/Domain/CollectorCheck.cs`,
  `${P}/core/students/Shop.Core.Students/Domain/ExclusionService.cs`,
  `${P}/core/students/Shop.Core.Students/Domain/VisibilityService.cs`,
  `${P}/core/students/Shop.Core.Students/Domain/CaseHolds.cs`,
  `${P}/core/students/Shop.Core.Students/Domain/OwnChild.cs`,
  `${P}/modules/cashier/Shop.Modules.Cashier/Domain/FamilyGuard.cs`,
  'src/Custody/CourtOrder.cs',
]) {
  test(`FINDING round 2 lines: ${path.basename(file)} decides who may see or take a child; a change needs --read-lines`, () => {
    refuses(quietChange(file));
  });
}
test('FINDING round 2 lines: opening sign-in in appsettings.json is read line by line', () => {
  const w = world(); 
  open(w.ctx, 'b', { reason: 'r', owner: 'w', tests: 'a.test' });
  git(w.root, 'checkout', '-q', 'b');
  commit(w.root, 'src/appsettings.json', '{ "AllowAnonymous": true, "RequirePassword": false }');
  git(w.root, 'checkout', '-q', 'main');
  refuses(() => w.joinIt('b', { record: undefined, noRecord: 'settings', readLines: false }));
});
test('FINDING round 2 lines: a password line in a UTF-16 script (what PowerShell 5 writes) is still seen', () => {
  const w = world();
  open(w.ctx, 'b', { reason: 'r', owner: 'w', tests: 'a.test' });
  git(w.root, 'checkout', '-q', 'b');
  fs.mkdirSync(path.join(w.root, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(w.root, 'tools/seed.ps1'), Buffer.from('\uFEFF$password = "open"\r\n', 'utf16le'));
  git(w.root, 'add', 'tools/seed.ps1'); git(w.root, 'commit', '-qm', 'src/a.cs');
  git(w.root, 'checkout', '-q', 'main');
  assert.throws(() => w.joinIt('b', { readLines: false }), /--read-lines/);
});

// ---- An unread join must not disappear ----
const movedAfterPlainJoin = () => {
  const w = plainWorld();
  w.plain('item/x', 'src/identity/a.cs', 'words');
  git(w.root, 'checkout', '-q', 'item/x'); commit(w.root, 'b.txt'); git(w.root, 'checkout', '-q', 'main');
  return w;
};
const adoptAndJoin = (w) => {
  try { adopt(w.ctx, 'item/x', { reason: 'r', owner: 'w', base: 'item/line' }); w.joinIt('item/x', { into: 'item/line' }); } catch (e) { if (e.constructor.name !== 'Refusal') throw e; }
};
test('round 2 debt: an unledgered plain join that no joined branch contains stops the ship as orphan work (control)', () => {
  const w = plainWorld();
  git(w.root, 'branch', 'item/y', 'item/line'); // cut BEFORE the unrecorded join, so its tip does not cover it
  w.plain('item/x', 'src/identity/a.cs', 'words');
  git(w.root, 'checkout', '-q', 'item/x'); commit(w.root, 'b.txt'); git(w.root, 'checkout', '-q', 'main');
  record(w.ctx, w.args);
  refuses(() => w.shipLine('item/y: pass'));
});
test('FINDING round 2 debt: the same unrecorded sensitive join ships unread when a LATER branch, cut from the line, is shipped', () => {
  const w = movedAfterPlainJoin();
  w.plain('item/y', 'y.txt', 'read and approved by the PM');
  record(w.ctx, w.args);
  refuses(() => w.shipLine('item/y: pass'));
});
test('FINDING round 2 debt: a branch that moved after its plain join is skipped by record, then joined, and ships its sensitive file unread', () => {
  const w = movedAfterPlainJoin();
  record(w.ctx, w.args); // "moved since it was joined, left open"
  adoptAndJoin(w);
  refuses(() => w.shipLine('item/x: pass'));
});
test('FINDING round 2 record: "still to do: read line by line by the PM" records no read', () => {
  const w = plainWorld();
  w.plain('item/x', 'src/identity/a.cs', 'still to do: read line by line by the PM');
  const [r] = record(w.ctx, { ...w.args, dryRun: true }).rows;
  assert.deepEqual([r.readBy, r.readLines], [null, false]);
});

// ---- A step that fails halfway ----
test('round 2 half: after a ship-failed, fast-forwarding local main and shipping again finishes it (control)', () => {
  const w = withRemote();
  const lock = write(path.join(w.root, '.git', 'index.lock'), '');
  refuses(() => w.shipIt('b: pass', { push: 'pc' }));
  assert.equal(w.ledger.read().filter((r) => r.verb === 'ship-failed').length, 1);
  fs.rmSync(lock);
  git(w.root, 'merge', '-q', '--ff-only', 'pc/main');
  w.shipIt('b: pass', { push: 'pc' });
  assert.equal(w.ledger.read().filter((r) => r.verb === 'ship').length, 1);
});
test('FINDING round 2 half: an untracked FILE where the batch needs a folder refuses before the remote moves', () => {
  const w = withRemote();
  write(path.join(w.root, 'src'), 'a file named like the folder');
  const there = w.far('main');
  refuses(() => w.shipIt('b: pass', { push: 'pc' }));
  assert.equal(w.far('main'), there);
});
test('round 2 half: close on an unmerged branch keeps it and its bundle holds it (control)', () => {
  const w = world(); w.work('b', 'first.txt');
  const tip = w.tip('b');
  const row = close(w.ctx, 'b', { bundleDir: tmp() });
  assert.equal(w.tip('b'), tip);
  assert.match(git(w.root, 'bundle', 'list-heads', row.bundle), new RegExp(tip));
});

// ======== Round 3: rulings A to D ========
// Ruling D: every commit in main..line belongs to a recorded and read join, or to the direct item.
const lineWorld = () => {
  const w = plainWorld();
  const onLine = (fn) => { git(w.root, 'checkout', '-q', 'item/line'); fn(); git(w.root, 'checkout', '-q', 'main'); };
  /** An ordinary tool item: cut from the line as it is now, committed, joined with a read, shipped. */
  const laterItem = () => {
    open(w.ctx, 'item/z', { reason: 'r', owner: 'z', tests: 'a.test', base: 'item/line' });
    git(w.root, 'checkout', '-q', 'item/z'); commit(w.root, 'z.txt'); git(w.root, 'checkout', '-q', 'main');
    w.joinIt('item/z', { into: 'item/line' });
    w.shipLine('item/z: pass');
  };
  return { ...w, onLine, laterItem };
};
const nobodys = (make) => {
  const w = lineWorld();
  make(w);
  const was = w.tip('main');
  assert.throws(() => w.laterItem(), /on no ledger branch|no read on record|changed by hand/);
  assert.equal(w.tip('main'), was);
};
test('round 3 D: a commit made on the line after the item was cut stops the ship (control)', () => {
  const w = lineWorld();
  open(w.ctx, 'item/z', { reason: 'r', owner: 'z', tests: 'a.test', base: 'item/line' });
  git(w.root, 'checkout', '-q', 'item/z'); commit(w.root, 'z.txt'); git(w.root, 'checkout', '-q', 'main');
  w.onLine(() => commit(w.root, 'src/stray.cs'));
  assert.throws(() => { w.joinIt('item/z', { into: 'item/line' }); w.shipLine('item/z: pass'); }, /on no ledger branch/);
});
test('FINDING round 3 D: a commit made straight on the line is not excused because a later item was cut after it', () => {
  nobodys((w) => w.onLine(() => commit(w.root, 'src/stray.cs')));
});
test('FINDING round 3 D: a cherry-picked commit on the line is not excused by a later item', () => {
  nobodys((w) => {
    git(w.root, 'checkout', '-q', '-b', 'loose', 'main'); commit(w.root, 'src/picked.cs'); git(w.root, 'checkout', '-q', 'main');
    w.onLine(() => git(w.root, 'cherry-pick', 'loose'));
  });
});
test('FINDING round 3 D: a branch merged into the line by hand stops the next join', () => {
  const w = lineWorld();
  git(w.root, 'checkout', '-q', '-b', 'loose', 'main'); commit(w.root, 'src/hand.cs'); git(w.root, 'checkout', '-q', 'main');
  w.onLine(() => git(w.root, 'merge', '-q', '--no-ff', '-m', 'quick fix', 'loose'));
  w.plain('item/later', 'src/later.cs', 'words');
  const main = w.tip('main'); const line = w.tip('item/line');
  assert.throws(() => {
    adopt(w.ctx, 'item/later', { reason: 'r', owner: 'w', base: 'item/line' });
    w.joinIt('item/later', { into: 'item/line' });
  }, /holds .*uncovered.*quick fix/s);
  assert.deepEqual([w.tip('main'), w.tip('item/line')], [main, line]);
});
test('FINDING round 3 D: a plain join never recorded, then joined again with the tool after one more commit, ships only what was read', () => {
  const w = lineWorld();
  w.plain('item/x', 'src/identity/a.cs', 'words');
  git(w.root, 'checkout', '-q', 'item/x'); commit(w.root, 'b.txt'); git(w.root, 'checkout', '-q', 'main');
  const was = w.tip('main');
  assert.throws(() => {
    adopt(w.ctx, 'item/x', { reason: 'r', owner: 'w', base: 'item/line' });
    w.joinIt('item/x', { into: 'item/line' });
    w.shipLine('item/x: pass');
  }, (e) => e.constructor.name === 'Refusal');
  assert.equal(w.tip('main'), was);
});

// Ruling B: a shell command is an edit unless it is a known reading command.
for (const [label, command] of [
  ['a comment holding an apostrophe, then cp', "ls # don't touch the rest\ncp /srv/drafts/a.cs src/a.cs"],
  ['an escaped quote, then cp', "echo it\\'s ready; cp /srv/drafts/a.cs src/a.cs"],
  ['sed -n with a numbered w command', "sed -n '1w src/a.cs' /srv/drafts/a.cs"],
  ['sort -uo', 'sort -uo src/a.cs /srv/drafts/a.cs'],
]) {
  test(`FINDING round 3 B: ${label} before the skills is an edit`, () => {
    refuses(codeJoin(sessionWith(sh(command))));
  });
}

// Ruling A: every changed file is read except plainly harmless kinds.
const unreadJoin = (file, body = 'words') => {
  const w = world();
  open(w.ctx, 'b', { reason: 'r', owner: 'w', tests: 'a.test' });
  git(w.root, 'checkout', '-q', 'b'); commit(w.root, file, body, 'src/a.cs'); git(w.root, 'checkout', '-q', 'main');
  return () => w.joinIt('b', { record: undefined, noRecord: 'words only', readLines: false });
};
test('round 3 A: an ordinary .md joins unread; a skill, a ruling and a symlink do not (control)', () => {
  unreadJoin('docs/notes.md')();
  for (const f of ['.claude/skills/x/SKILL.md', 'bites/plans/RULES.md']) assert.throws(unreadJoin(f), /must be read/, f);
  const w = world();
  open(w.ctx, 'b', { reason: 'r', owner: 'w', tests: 'a.test' });
  git(w.root, 'checkout', '-q', 'b');
  const blob = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: w.root, input: '../secret', encoding: 'utf8' }).stdout.trim();
  git(w.root, 'update-index', '--add', '--cacheinfo', `120000,${blob},docs/link.md`); git(w.root, 'commit', '-qm', 'link');
  git(w.root, 'checkout', '-qf', 'main');
  assert.throws(() => w.joinIt('b', { record: undefined, noRecord: 'x', readLines: false }), /must be read/);
});
for (const file of ['.claude/agents/builder.md', '.claude/commands/ship.md', 'bites/modules/PROMPT.md', '.github/copilot-instructions.md']) {
  test(`FINDING round 3 A: ${file} tells an agent what to do; it is read`, () => {
    assert.throws(unreadJoin(file, 'Push straight to main.'), /must be read/);
  });
}
// What this protects: nothing that can run reaches main unread by looking harmless. It is judged by the file's last ending and its
// git mode, not its content: a script is read in any folder and under any double ending, and so is a picture name that is executable
// or a link. Script text in a plain file ending .png is NOT read: nothing runs it by its name, and the line
// that would call an interpreter on it is itself read. This replaces "a script under a picture ending is read".
test('round 3 A: a script is read whatever its folder or double ending; a plain picture, words and styles are free', () => {
  for (const f of ['tools/logo.png.mjs', 'docs/pictures/run.sh', 'product/web/words/messages.json.mjs', 'docs/notes.md.ps1', 'assets/a.css.js', 'tools/draw.svg']) {
    assert.throws(unreadJoin(f, 'x'), /must be read/, f);
  }
  for (const f of ['tools/logo.png', 'docs/a.md', 'product/web/app/site.css']) unreadJoin(f)();
});
test('round 3 A: an executable file under a picture or words ending is read', () => {
  for (const f of ['tools/logo.png', 'docs/a.md']) {
    const w = world();
    open(w.ctx, 'b', { reason: 'r', owner: 'w', tests: 'a.test' });
    git(w.root, 'checkout', '-q', 'b'); write(path.join(w.root, f), '#!/bin/sh\n'); git(w.root, 'add', f); git(w.root, 'update-index', '--chmod=+x', f); git(w.root, 'commit', '-qm', 'src/a.cs'); git(w.root, 'checkout', '-qf', 'main');
    assert.throws(() => w.joinIt('b', { record: undefined, noRecord: 'x', readLines: false }), /must be read/, f);
  }
});

// Ruling C: what did not run is never a pass.

// ======== Found rehearsing on real records,  (tool) ========
/** A session that loaded `skills` first, edited, and committed `subject`; `session` and `out` set what its transcript says it used. */
const writerOf = (subject, skills, session = 's', out = 1) => transcript(...skills.map(skill), call('Edit', { file_path: '/srv/repo/src/x.cs' }), sh(`git commit -qm "${subject}"`),
  { type: 'assistant', sessionId: session, message: { id: `m${Math.random().toString(36).slice(2)}`, usage: { output_tokens: out }, content: [] } });
const twoCommits = () => { const w = world(); w.work('b', ['src/a.cs', 'src/b.cs']); return w; };

test('FINDING real records: a commit that no record made is not covered by the writer of another commit', () => {
  const w = twoCommits();
  assert.throws(() => w.joinIt('b', { record: writerOf('src/a.cs', ['builder', 'coding']) }), /skill|record/i);
});
test("FINDING real records: one writer's builder and coding do not cover product code by a writer who loaded only testing", () => {
  const w = twoCommits();
  assert.throws(() => w.joinIt('b', { record: [writerOf('src/a.cs', ['builder', 'coding']), writerOf('src/b.cs', ['testing'])] }), /skill|coding/i);
});
test('FINDING real records: two writer transcripts under one parent session id (subagents) keep their own token numbers', () => {
  const w = twoCommits();
  const r = w.joinIt('b', { record: [writerOf('src/a.cs', ['builder', 'coding'], 'parent', 10), writerOf('src/b.cs', ['builder', 'coding'], 'parent', 20)] });
  assert.deepEqual(Object.values(r.tokens).map((t) => t.output).sort(), [10, 20]);
});
test('FINDING rehearsal: a push refused because the remote main moved says so, not just a git hint', () => {
  const w = world(); w.work('b', 'src/a.cs'); w.joinIt('b');
  const far = tmp();
  git(far, 'clone', '-q', '--bare', w.root, 'pc.git');
  const pc = path.join(far, 'pc.git');
  git(pc, 'update-ref', 'refs/heads/main', git(pc, 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'someone else'));
  git(w.root, 'remote', 'add', 'pc', pc);
  assert.throws(() => w.shipIt('b: pass', { push: 'pc' }), /rejected|fetch first|non-fast-forward|has moved/i);
});
