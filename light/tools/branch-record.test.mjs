// Joins made by plain git, the checks ship adds for them, the push, the list verdict and the sweep. Temporary git repositories only.
//   node --test factory/tools/branch-record.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { adopt, checkCompile, checkTests, close, derive, fileLedger, gitIn, join, loadSignal, parse, read, record, ship, sshLedger } from './branch.mjs';

const made = [];
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'record-'))); made.push(d); return d; };
const git = (cwd, ...a) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const commit = (cwd, file, text = file) => {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', file);
  git(cwd, 'commit', '-qm', file);
};
const refused = (fn, re) => assert.throws(fn, (e) => re.test(e.message));
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); return file; };

/** A remote, and a clone whose `item/line` took branches by plain `git merge`; `item/early` also reached main by plain push. */
function world() {
  const root = tmp();
  const remote = tmp();
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  git(root, 'init', '-q', '-b', 'main');
  commit(root, 'a.test');
  git(root, 'remote', 'add', 'pc', remote);
  git(root, 'branch', 'item/line');
  const since = git(root, 'rev-parse', 'main');
  const plain = (name, file, words) => {
    git(root, 'checkout', '-q', '-b', name, 'item/line');
    commit(root, file);
    git(root, 'checkout', '-q', 'item/line');
    git(root, 'merge', '-q', '--no-ff', '-m', `Join ${name}: ${words}`, name);
  };
  plain('item/early', 'early.md', 'read and approved by the PM');
  git(root, 'push', '-q', 'pc', 'item/line:main', 'item/line:integration');
  git(root, 'branch', 'integration', 'item/line'); // a ship moves it here as on the server, and refuses where it is missing
  plain('item/later', 'later.md', 'read and approved by the PM');
  plain('item/rights', 'src/identity/rights.cs', 'read and approved by the PM');
  git(root, 'checkout', '-q', 'main');
  const ledger = fileLedger(path.join(tmp(), 'branches.jsonl'));
  const ctx = { git: gitIn(root), gitAt: gitIn, ledger, now: () => Date.now(), cwd: root, main: 'main', removeFolders: true };
  ledger.writeState({ ...loadSignal(ctx), owner: 'pm' });
  const args = { line: 'item/line', since, remote: 'pc', as: 'pm' };
  const tip = () => git(root, 'rev-parse', 'item/line');
  const receipt = (extra) => write(path.join(tmp(), 'r.json'), { commit: tip(), ...extra });
  const shipArgs = () => ({ into: 'item/line', as: 'pm', verdict: 'item/later: pass\nitem/rights: pass', testReceipt: receipt({ verdict: 'PASS', ran: 5 }), noClose: true });
  return { root, remote, ctx, ledger, args, tip, receipt, shipArgs };
}

test('record: only the merge owner; a dry run writes nothing; shipped and joined are told apart, with no receipt or skill invented', () => {
  const { ctx, ledger, args } = world();
  refused(() => record(ctx, { ...args, as: 'someone' }), /only the merge owner/);
  const dry = record(ctx, { ...args, dryRun: true });
  assert.equal(ledger.read().length, 0);
  assert.deepEqual(dry.rows.map((r) => [r.branch, r.state]), [['item/early', 'shipped'], ['item/later', 'joined'], ['item/rights', 'joined']]);
  record(ctx, args);
  const rows = ledger.read();
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.verb, 'record');
    assert.equal(r.receipt, null);
    assert.equal(r.skills, null);
    assert.match(r.reason, /adopted after the fact, joined by plain git at [0-9a-f]{9}/);
  }
  assert.deepEqual(rows[2].readFiles, ['src/identity/rights.cs']);
  assert.equal(rows[2].readLines, false);
  assert.deepEqual(loadSignal(ctx).batches[0].items, ['item/later', 'item/rights']);
  assert.equal(record(ctx, args).rows.length, 0); // running it again adds nothing
});

test('record: a branch that moved after its merge: the join as it was is written, and the later commits are said not to be joined', () => {
  const { root, ctx, args } = world();
  git(root, 'checkout', '-q', 'item/later');
  commit(root, 'more.md');
  git(root, 'checkout', '-q', 'main');
  const r = record(ctx, args);
  assert.deepEqual(r.moved, ['item/later']);
  const row = r.rows.find((x) => x.branch === 'item/later');
  assert.equal(row.laterNotJoined, true);
  assert.notEqual(row.tip, git(root, 'rev-parse', 'item/later'));
});

test('ship after record: refused until the sensitive file is read line by line and the batch tip has a compile receipt; then it pushes main and integration', () => {
  const { root, remote, ctx, ledger, args, tip, receipt, shipArgs } = world();
  record(ctx, args);
  refused(() => ship(ctx, shipArgs()), /no read on record: item\/rights \(src\/identity\/rights\.cs\)/);
  refused(() => read(ctx, 'item/rights', { readBy: 'pm', as: 'pm' }), /--read-lines is required/);
  read(ctx, 'item/rights', { readBy: 'pm', readLines: true, as: 'pm' });
  refused(() => ship(ctx, { ...shipArgs(), testReceipt: undefined, noTestReceipt: 'x' }), /documents only/);
  refused(() => ship(ctx, { ...shipArgs(), compile: receipt({ exitCode: 0, nativeExitCode: 1 }) }), /nativeExitCode=1/);
  const want = tip();
  ship(ctx, { ...shipArgs(), compile: receipt({ exitCode: 0, nativeExitCode: 0 }), push: 'pc' });
  assert.equal(git(remote, 'rev-parse', 'main'), want);
  assert.equal(git(remote, 'rev-parse', 'integration'), want);
  assert.equal(git(root, 'rev-parse', 'main'), want);
  assert.equal(derive(ledger.read()).get('item/rights').last.state, 'shipped');
});

test('ship --push: a remote that moved on refuses, and nothing moves here or there', () => {
  const { root, remote, ctx, args, receipt, shipArgs } = world();
  record(ctx, args);
  read(ctx, 'item/rights', { readBy: 'pm', readLines: true, as: 'pm' });
  const other = tmp();
  git(other, 'clone', '-q', remote, '.');
  commit(other, 'elsewhere.md');
  git(other, 'push', '-q', 'origin', 'main');
  const [here, there, integration] = [git(root, 'rev-parse', 'main'), git(remote, 'rev-parse', 'main'), git(remote, 'rev-parse', 'integration')];
  refused(() => ship(ctx, { ...shipArgs(), compile: receipt({ exitCode: 0 }), push: 'pc' }), /refused the push/);
  assert.equal(git(root, 'rev-parse', 'main'), here);
  assert.equal(git(remote, 'rev-parse', 'main'), there);
  assert.equal(git(remote, 'rev-parse', 'integration'), integration);
});

test('close: the remote copy is kept when the remote holds work that is not in main', () => {
  const { root, remote, ctx, args } = world();
  record(ctx, args);
  git(root, 'push', '-q', 'pc', 'item/early');
  const other = tmp();
  git(other, 'clone', '-q', remote, '.');
  git(other, 'checkout', '-q', 'item/early');
  commit(other, 'unshipped.md');
  git(other, 'push', '-q', 'origin', 'item/early');
  git(root, 'fetch', '-q', 'pc');
  git(root, 'merge', '-q', '--ff-only', 'pc/main');
  const row = close(ctx, 'item/early', { remote: 'pc', bundleDir: tmp() });
  assert.match(row.remote, /^kept:/);
  assert.equal(git(remote, 'rev-parse', 'item/early'), git(other, 'rev-parse', 'item/early'));
});

test('record: a second merge of a branch does not hide what the first still owes', () => {
  const { root, ctx, ledger, args, shipArgs } = world();
  git(root, 'checkout', '-q', 'item/rights');
  commit(root, 'plain.cs');
  git(root, 'checkout', '-q', 'item/line');
  git(root, 'merge', '-q', '--no-ff', '-m', 'Join item/rights (rest): a test', 'item/rights');
  git(root, 'checkout', '-q', 'main');
  record(ctx, args);
  const owing = ledger.read().filter((r) => r.branch === 'item/rights');
  assert.equal(owing.length, 2);
  assert.deepEqual([owing[1].readBy, owing[1].readFiles], [null, ['plain.cs']]); // the second merge: which file is owed, and no reader
  refused(() => ship(ctx, shipArgs()), /no read on record: item.rights/);
});

test('commits made straight on the line: ship refuses them until record --direct gives them a row that is read', () => {
  const { root, ctx, args, receipt, shipArgs } = world();
  git(root, 'checkout', '-q', 'item/line');
  commit(root, 'direct.md');
  git(root, 'checkout', '-q', 'main');
  record(ctx, args);
  read(ctx, 'item/rights', { readBy: 'pm', readLines: true, as: 'pm' });
  refused(() => ship(ctx, { ...shipArgs(), compile: receipt({ exitCode: 0 }) }), /1 commit on no ledger branch/);
  git(root, 'branch', 'item/direct', 'item/line');
  record(ctx, { ...args, direct: 'item/direct' });
  read(ctx, 'item/direct', { readBy: 'pm', readLines: true, as: 'pm' });
  ship(ctx, { ...shipArgs(), verdict: 'item/later: pass\nitem/rights: pass\nitem/direct: pass', compile: receipt({ exitCode: 0 }) });
});

test('join still refuses a second join of a recorded branch', () => {
  const { ctx, args } = world();
  record(ctx, args);
  refused(() => join(ctx, 'item/later', { as: 'pm', into: 'item/line', readBy: 'pm', noRecord: 'x', noReceipt: 'x' }), /not open in the ledger|already joined/);
});



// ---- Skills are proven from the transcript, and a join holds no hand-written code.
const use = (name, input) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
const jsonl = (...lines) => write(path.join(tmp(), 't.jsonl'), `${lines.join('\n')}\n`);
const skill = (s) => use('Skill', { skill: s });
const sh = (command) => use('Bash', { command });
const committed = (message = 'a.cs') => sh(`git commit -qm ${message}`);
const builderRec = (message) => jsonl(skill('builder'), skill('coding'), use('Edit', { file_path: '/srv/r/a.cs' }), committed(message));

/** A line with one ledger-open branch `b` holding `files`. The line's hand merges are recorded first: join refuses on top of uncovered ones. */
function joinable(...files) {
  const w = world();
  record(w.ctx, w.args);
  git(w.root, 'checkout', '-q', '-b', 'b', 'item/line');
  for (const f of files) commit(w.root, f);
  git(w.root, 'checkout', '-q', 'main');
  adopt(w.ctx, 'b', { reason: 'r', owner: 'h' });
  const go = (extra) => join(w.ctx, 'b', { as: 'pm', into: 'item/line', readBy: 'pm', readLines: true, noReceipt: 'x', ...extra });
  return { ...w, go };
}

test('join: code with --no-record needs --skills-checked; documents do not', () => {
  for (const f of ['a.cs', 'a.ts', 'a.tsx', 'a.mjs', 'a.ps1', 'a.sql']) refused(() => joinable(f).go({ noRecord: 'x', readLines: true }), /skills are not plainly shown \(no transcript\).*--skills-checked/);
  assert.equal(joinable('notes.md').go({ noRecord: 'x' }).skills, null);
});

test('join: skills count only when loaded before the first edit or command, by the Skill tool or by reading SKILL.md', () => {
  const read = use('Read', { file_path: 'Q:\\r\\.claude\\skills\\builder\\SKILL.md' });
  const coding = use('Read', { file_path: '/srv/r/factory/skills/coding/SKILL.md' });
  assert.deepEqual(joinable('a.cs').go({ record: jsonl(read, coding, use('Write', { file_path: '/srv/r/a.cs' }), committed()) }).skills, ['builder', 'coding']);
  const late = [use('Edit', { file_path: '/srv/r/a.cs' }), sh('git -C /srv/r commit -qm a.cs'), sh('git log --oneline'), use('PowerShell', { command: 'Set-Content src/a.ps1 $t' })];
  for (const first of late) refused(() => joinable('a.cs').go({ record: jsonl(first, skill('builder'), skill('coding'), committed()) }), /before any coding or testing skill/);
});

test('join: test files need testing, product code needs builder and coding, a mixed branch needs both, from one record or several', () => {
  const tests = 'product/platform/tests/X/ATests.cs';
  refused(() => joinable(tests).go({ record: builderRec(tests) }), /needs testing \(test files\)/);
  refused(() => joinable('web/a.test.ts').go({ record: builderRec('web/a.test.ts') }), /needs testing \(test files\)/);
  const tester = (message = tests) => jsonl(skill('testing'), sh(`git commit -qm ${message}`));
  assert.deepEqual(joinable(tests).go({ record: tester() }).skills, ['testing']);
  refused(() => joinable('a.cs').go({ record: tester('a.cs') }), /needs builder and coding/);
  refused(() => joinable('a.cs', tests).go({ record: tester() }), /needs builder and coding/);
  refused(() => joinable('a.cs', tests).go({ record: builderRec(tests) }), /needs testing \(test files\)/);
  const r = joinable('a.cs', tests).go({ record: [builderRec(), tester()] });
  assert.deepEqual([r.skills, r.records.length], [['builder', 'coding', 'testing'], 2]);
  // a second writer who edited without a skill is not covered by another's record
  refused(() => joinable('a.cs').go({ record: [builderRec(), jsonl(sh('git commit -qm a.cs'))] }), /before any coding or testing skill/);
});

test('parse: --record may be given more than once', () => {
  assert.deepEqual(parse(['join', 'b', '--record', 'x', '--record', 'y']).o.record, ['x', 'y']);
});

test('record: skills are read from the writer transcript found by its commit message, else "not shown"', () => {
  const { ctx, ledger, args } = world();
  const dir = tmp();
  write(path.join(dir, 'sub', 'agent-1.jsonl'), `${[skill('builder'), skill('coding'), sh('git commit -qm "later.md"')].join('\n')}\n`);
  record(ctx, { ...args, transcripts: dir });
  const by = derive(ledger.read());
  assert.deepEqual([by.get('item/later').last.skills, by.get('item/later').last.skillsFrom], [['builder', 'coding'], 'read from the transcript']);
  assert.deepEqual([by.get('item/early').last.skills, by.get('item/early').last.skillsFrom], [null, 'not shown']);
});

/** `b` and the line change the same file; the plain-git merge is then resolved by hand. */
function handMerged() {
  const w = world();
  git(w.root, 'checkout', '-q', '-b', 'item/hand', 'item/line');
  commit(w.root, 'same.md', 'theirs\n');
  git(w.root, 'checkout', '-q', 'item/line');
  commit(w.root, 'same.md', 'ours\n');
  // With no name git refuses before it merges, and what follows would be an ordinary commit: nothing for `record` to flag.
  const stopped = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'merge', '--no-ff', 'item/hand'], { cwd: w.root, encoding: 'utf8' });
  assert.equal(stopped.status, 1, `${stopped.stdout}${stopped.stderr}`);
  git(w.root, 'rev-parse', '--verify', 'MERGE_HEAD');
  fs.writeFileSync(path.join(w.root, 'same.md'), 'written by the reader\n');
  git(w.root, 'add', 'same.md');
  git(w.root, 'commit', '-qm', 'Join item/hand: read and approved by the PM');
  git(w.root, 'checkout', '-q', 'main');
  return w;
}

test('a merge the reader changed by hand is flagged by record and refused by ship until it is read', () => {
  const { root, ctx, args, receipt, shipArgs } = handMerged();
  git(root, 'branch', 'item/direct', 'item/line');
  const r = record(ctx, { ...args, direct: 'item/direct' });
  assert.deepEqual(r.rows.find((x) => x.branch === 'item/hand').handEdited, ['same.md']);
  read(ctx, 'item/rights', { readBy: 'pm', readLines: true, as: 'pm' });
  read(ctx, 'item/direct', { readBy: 'pm', readLines: true, as: 'pm' });
  const all = { ...shipArgs(), verdict: 'item/later: pass\nitem/rights: pass\nitem/hand: pass\nitem/direct: pass' };
  refused(() => ship(ctx, { ...all, compile: receipt({ exitCode: 0 }) }), /changed by hand .*same\.md/);
  read(ctx, 'item/hand', { readBy: 'reader', readLines: true, as: 'pm' });
  ship(ctx, { ...all, compile: receipt({ exitCode: 0 }) });
});

test('record --direct: commits made straight on the line become one row that must be read before ship', () => {
  const { root, ctx, ledger, args, shipArgs } = world();
  git(root, 'checkout', '-q', 'item/line');
  commit(root, 'direct.md');
  git(root, 'branch', 'item/direct', 'item/line');
  git(root, 'checkout', '-q', 'main');
  record(ctx, { ...args, direct: 'item/direct' });
  const last = derive(ledger.read()).get('item/direct').last;
  assert.deepEqual([last.state, last.readBy, last.skillsFrom], ['joined', null, 'not shown']);
  refused(() => ship(ctx, { ...shipArgs(), verdict: 'item/later: pass\nitem/rights: pass\nitem/direct: pass' }), /no read on record/);
});

test('--ledger-ssh: a dead lock of this machine is taken over; a lock of another is refused with the words that remove it', () => {
  const holder = (cmd, pid) => JSON.stringify({ pid, at: '2026-12-25T00:00:00Z', cmd });
  const remote = (held) => {
    let lock = held;
    const run = ([, command]) => {
      if (command.startsWith('cat ') && command.includes('.lock')) return { status: 0, stdout: lock ?? '' };
      if (command.startsWith('rm -f ')) { lock = null; return { status: 0 }; }
      if (command.includes('set -C')) { if (lock) return { status: 1 }; lock = 'mine'; }
      return { status: 0, stdout: '' };
    };
    return sshLedger('host:/tmp/x', run);
  };
  assert.equal(remote(holder(`ssh from ${os.hostname()}`, 2 ** 30)).locked(() => 'ran'), 'ran');
  // the other holder never goes away: the wait is cut short so the refusal shows at once
  const real = Date.now;
  let clock = real();
  Date.now = () => (clock += 60_000);
  try { refused(() => remote(holder('ssh from elsewhere', 1)).locked(() => 'ran'), /remove it with: ssh host "rm -f '\/tmp\/x\.lock'"/); } finally { Date.now = real; }
});
