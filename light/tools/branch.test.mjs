// Source: factory/tools/branch.mjs. Each refusal and each flag, one failing and one passing case, in temporary git repositories.
//   node --test factory/tools/branch.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { accountFor, adopt, checkCompile, checkTests, clear, close, colourOf, fileLedger, gitIn, join, loadSignal, main, open, owner, parse, parseVerdicts, ready, red, ship, signalLines, signalView, sshLedger, status, statusLines, takeout, withFileLock } from './branch.mjs';

const made = [];
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'branch-'))); made.push(d); return d; };
const git = (cwd, ...a) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const commit = (cwd, file, text, date) => {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', file);
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', file], { cwd, env: { ...process.env, ...(date ? { GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } : {}) } });
};
const NOW = Date.parse('2026-12-19T12:00:00Z');

/** A repo with main and integration (a test file on both) and an injected clock; the ledger is in a temp file. */
function world(now = NOW) {
  const root = tmp();
  git(root, 'init', '-q', '-b', 'main');
  commit(root, 'a.test', 'x', new Date(NOW).toISOString()); // dated by the injected clock, not the real one
  git(root, 'branch', 'integration');
  const ledgerFile = path.join(tmp(), 'branches.jsonl');
  const ledger = fileLedger(ledgerFile);
  const ctx = { git: gitIn(root), gitAt: gitIn, ledger, now: () => now, cwd: root, main: 'main', removeFolders: true };
  ledger.writeState({ ...loadSignal(ctx), owner: 'pm' }); // the merge owner is pm; the signal is green
  return { root, ctx, ledger, ledgerFile };
}
const good = { reason: 'cut 3', owner: 'h1', tests: 'a.test' };
const OK = { readBy: 'pm', noRecord: 'test', as: 'pm', noReceipt: 'test' };
const SHIP = { as: 'pm', noTestReceipt: 'test' };
/** OK for a branch that changes code: it needs the writer's record, never --no-record. */
const coded = (subject) => ({ ...OK, noRecord: undefined, record: wrote(transcript('builder', 'coding'), subject) });
/** The same record with the writer's edit and commit after the skills: only a session that committed the branch is its writer. */
const wrote = (f, subject) => {
  for (const [name, input] of [['Edit', { file_path: 'x' }], ['Bash', { command: `git commit -qm "${subject}"` }]]) fs.appendFileSync(f, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } })}\n`);
  return f;
};
const refused = (fn, re) => assert.throws(fn, (e) => re.test(e.message));

test('open: refuses without reason, owner or tests; passes with all three', () => {
  const { ctx } = world();
  for (const k of ['reason', 'owner', 'tests']) refused(() => open(ctx, 'b1', { ...good, [k]: '' }), new RegExp(`--${k}`));
  open(ctx, 'b1', good);
  assert.equal(gitIn(ctx.cwd)('rev-parse', '--verify', 'refs/heads/b1').ok, true);
});

test('open: refuses an existing name; passes a new one', () => {
  const { ctx } = world();
  refused(() => open(ctx, 'main', good), /already exists/);
  open(ctx, 'b1', good);
  refused(() => open(ctx, 'b1', { ...good, owner: 'h2' }), /already exists/);
  open(ctx, 'b2', { ...good, owner: 'h2' });
});

test('open: refuses when the owner already has an open row; passes once that is closed', () => {
  const { ctx } = world();
  open(ctx, 'b1', good);
  refused(() => open(ctx, 'b2', good), /already has an open branch \(b1\)/);
  close(ctx, 'b1', { bundleDir: tmp() });
  open(ctx, 'b2', good);
});

test('open: refuses a test file missing from the base tree; passes one present', () => {
  const { ctx, root } = world();
  commit(root, 'late.test', 'y'); // on main only, not on integration
  refused(() => open(ctx, 'b1', { ...good, tests: 'a.test,late.test' }), /not in integration: late\.test/);
  open(ctx, 'b1', { ...good, tests: 'a.test,late.test', base: 'main' });
});

test('open: a Project/path/Class entry needs <Class>.cs under that path in the base tree; a wrong class or path is refused', () => {
  const { ctx, root } = world();
  fs.mkdirSync(path.join(root, 'Proj.Tests', 'deep'), { recursive: true });
  commit(root, 'Proj.Tests/deep/FooTests.cs', 'class FooTests {}');
  git(root, 'branch', '-f', 'integration', 'main');
  open(ctx, 'b1', { ...good, tests: 'Proj.Tests/FooTests,a.test' }); // found under the path, however deep
  refused(() => open(ctx, 'b2', { ...good, owner: 'h2', tests: 'Proj.Tests/BarTests' }), /not in integration: Proj\.Tests\/BarTests/);
  refused(() => open(ctx, 'b2', { ...good, owner: 'h2', tests: 'Other.Tests/FooTests' }), /not in integration: Other\.Tests\/FooTests/);
  open(ctx, 'b2', { ...good, owner: 'h2', tests: 'Proj.Tests/deep/FooTests' });
});

test('open: makes the branch from the base and no worktree', () => {
  const { ctx, root } = world();
  const r = open(ctx, 'b1', good);
  assert.equal(r.tip, git(root, 'rev-parse', 'integration'));
  assert.equal(git(root, 'worktree', 'list').split('\n').length, 1);
  assert.deepEqual(ctx.ledger.read().map((x) => [x.verb, x.branch, x.state, x.base]), [['open', 'b1', 'open', 'integration']]);
});

test('adopt: refuses a missing branch or reason; writes a row for an existing one; refuses twice', () => {
  const { ctx, root } = world();
  git(root, 'branch', 'old');
  refused(() => adopt(ctx, 'nope', { reason: 'r', owner: 'o' }), /no branch/);
  refused(() => adopt(ctx, 'old', { owner: 'o' }), /--reason/);
  adopt(ctx, 'old', { reason: 'r', owner: 'o' });
  refused(() => adopt(ctx, 'old', { reason: 'r', owner: 'o' }), /already has a ledger row/);
});

test('status: orphan flagged for a branch with no row; main and integration are exempt; adopting clears it', () => {
  const { ctx, root } = world();
  assert.deepEqual(status(ctx).filter((e) => e.flags.length), []);
  git(root, 'branch', 'stray');
  assert.deepEqual(status(ctx).find((e) => e.name === 'stray').flags, ['orphan']);
  adopt(ctx, 'stray', { reason: 'r', owner: 'o' });
  assert.deepEqual(status(ctx).filter((e) => e.flags.length), []);
});

test('status: stale after 24 h without a commit; not stale before', () => {
  const w = world();
  open(w.ctx, 'b1', good);
  assert.deepEqual(status(w.ctx).find((e) => e.name === 'b1').flags, []);
  const later = { ...w.ctx, now: () => NOW + 25 * 3_600_000 };
  assert.deepEqual(status(later).find((e) => e.name === 'b1').flags, ['stale']);
  git(w.root, 'checkout', '-q', 'b1');
  commit(w.root, 'n.md', 'n', new Date(NOW + 24 * 3_600_000).toISOString());
  git(w.root, 'checkout', '-q', 'main');
  assert.deepEqual(status(later).find((e) => e.name === 'b1').flags, []);
});

test('status: merged-not-closed once its commits are on main; a fresh branch is not "merged"', () => {
  const { ctx, root } = world();
  open(ctx, 'b1', good);
  assert.equal(status(ctx).find((e) => e.name === 'b1').state, 'open');
  git(root, 'checkout', '-q', 'b1');
  commit(root, 'n.md', 'n');
  git(root, 'checkout', '-q', 'main');
  assert.equal(status(ctx).find((e) => e.name === 'b1').ahead, 1);
  git(root, 'merge', '-q', '--ff-only', 'b1');
  const e = status(ctx).find((e) => e.name === 'b1');
  assert.deepEqual([e.state, e.flags], ['merged', ['merged-not-closed']]);
});

test('status: closed-but-present when a closed branch exists again; absent once deleted', () => {
  const { ctx, root } = world();
  open(ctx, 'b1', good);
  close(ctx, 'b1', { bundleDir: tmp() });
  assert.equal(status(ctx).find((e) => e.name === 'b1'), undefined);
  git(root, 'branch', 'b1');
  assert.deepEqual(status(ctx).find((e) => e.name === 'b1').flags, ['closed-but-present']);
});

test('status: shows the last recorded test run; --remote finds a branch only on the remote', () => {
  const { ctx, root } = world();
  open(ctx, 'b1', good);
  ctx.ledger.append({ at: '2026-12-19T11:00:00Z', verb: 'test', branch: 'b1', result: 'pass' });
  assert.deepEqual(status(ctx).find((e) => e.name === 'b1').run, { at: '2026-12-19T11:00:00Z', result: 'pass' });
  const bare = tmp();
  git(bare, 'init', '-q', '--bare');
  git(root, 'remote', 'add', 'r', bare);
  git(root, 'push', '-q', 'r', 'main:refs/heads/main', 'main:refs/heads/remote-only');
  assert.equal(status(ctx).some((e) => e.name === 'remote-only'), false);
  assert.deepEqual(status(ctx, { remote: 'r' }).find((e) => e.name === 'remote-only').flags, ['orphan']);
});

test('close: refuses a dirty worktree; passes when clean and removes the worktree and branch', () => {
  const { ctx, root } = world();
  open(ctx, 'b1', good);
  const wt = path.join(tmp(), 'wt');
  git(root, 'worktree', 'add', '-q', wt, 'b1');
  fs.writeFileSync(path.join(wt, 'dirty.md'), 'x');
  refused(() => close(ctx, 'b1', { bundleDir: tmp() }), /dirty/);
  fs.rmSync(path.join(wt, 'dirty.md'));
  const r = close(ctx, 'b1', { bundleDir: tmp() });
  assert.equal(r.state, 'closed');
  assert.equal(fs.existsSync(wt), false);
  assert.equal(gitIn(root)('rev-parse', '--verify', '--quiet', 'refs/heads/b1').ok, false);
});

test('close: an unmerged branch is bundled and verified first; a merged one needs no bundle', () => {
  const { ctx, root } = world();
  open(ctx, 'b1', good);
  git(root, 'checkout', '-q', 'b1');
  commit(root, 'n.md', 'n');
  git(root, 'checkout', '-q', 'main');
  const dir = tmp();
  const r = close(ctx, 'b1', { bundleDir: dir });
  assert.match(r.bundle, /b1-2026-12-19\.bundle$/);
  assert.equal(gitIn(root)('bundle', 'verify', r.bundle).ok, true);
  open(ctx, 'b2', good);
  assert.equal(close(ctx, 'b2', { bundleDir: dir }).bundle, null);
});

test('close: a bundle that cannot be made stops it with the branch kept', () => {
  const { ctx, root } = world();
  open(ctx, 'b1', good);
  git(root, 'checkout', '-q', 'b1');
  commit(root, 'n.md', 'n');
  git(root, 'checkout', '-q', 'main');
  const file = path.join(tmp(), 'plain');
  fs.writeFileSync(file, 'x'); // a file where the bundle folder should be
  refused(() => close(ctx, 'b1', { bundleDir: file }), /./);
  assert.equal(gitIn(root)('rev-parse', '--verify', '--quiet', 'refs/heads/b1').ok, true);
});

test('close: --remote also deletes the remote branch; without it the remote keeps it', () => {
  const { ctx, root } = world();
  const bare = tmp();
  git(bare, 'init', '-q', '--bare');
  git(root, 'remote', 'add', 'r', bare);
  for (const n of ['b1', 'b2']) { open(ctx, n, { ...good, owner: n }); git(root, 'push', '-q', 'r', n); }
  close(ctx, 'b1', { bundleDir: tmp() });
  assert.equal(gitIn(bare)('rev-parse', '--verify', '--quiet', 'refs/heads/b1').ok, true);
  close(ctx, 'b2', { bundleDir: tmp(), remote: 'r' });
  assert.equal(gitIn(bare)('rev-parse', '--verify', '--quiet', 'refs/heads/b2').ok, false);
});

test('close: --remote with no remote copy still closes and writes the row; a failing remote is recorded, not refused', () => {
  const { ctx, root } = world();
  const bare = tmp();
  git(bare, 'init', '-q', '--bare');
  git(root, 'remote', 'add', 'r', bare);
  open(ctx, 'b1', good); // never pushed: "remote ref does not exist"
  const r1 = close(ctx, 'b1', { bundleDir: tmp(), remote: 'r' });
  assert.deepEqual([r1.state, r1.remote], ['closed', 'absent']);
  assert.equal(gitIn(root)('rev-parse', '--verify', '--quiet', 'refs/heads/b1').ok, false);
  open(ctx, 'b2', good);
  git(root, 'remote', 'add', 'gone', path.join(tmp(), 'no-repository-here')); // a remote of this repository that cannot be read
  const r2 = close(ctx, 'b2', { bundleDir: tmp(), remote: 'gone' });
  assert.match(r2.remote, /^failed: /);
  assert.deepEqual(ctx.ledger.read().filter((x) => x.verb === 'close').map((x) => x.branch), ['b1', 'b2']);
});

test('close and ship: --remote is a remote of this repository by name; a path or a URL deletes nothing here or there', () => {
  const { ctx, root } = world();
  const other = tmp(); // another repository that holds a branch of the same name, whose tip is in this main
  git(other, 'init', '-q', '--bare');
  open(ctx, 'b1', good);
  git(root, 'push', '-q', other, 'b1:b1', 'main:main');
  const there = () => gitIn(other)('rev-parse', '--verify', '--quiet', 'refs/heads/b1').ok;
  const here = () => gitIn(root)('rev-parse', '--verify', '--quiet', 'refs/heads/b1').ok;
  for (const remote of [other, `file://${other}`, 'nowhere']) {
    refused(() => close(ctx, 'b1', { bundleDir: tmp(), remote }), /close: --remote .* is not a remote of this repository \(it has none\)\. A path or a URL is not taken.*Nothing was deleted/);
    refused(() => ship(ctx, { ...SHIP, verdict: 'b1: pass', remote }), /ship: --remote .* is not a remote of this repository/);
  }
  assert.deepEqual([here(), there()], [true, true]);
  assert.deepEqual(ctx.ledger.read().filter((x) => x.verb === 'close'), []);
  // the counterfactual: the same repository under a name this repository gave it, and the same call deletes in both
  git(root, 'remote', 'add', 'r', other);
  const row = close(ctx, 'b1', { bundleDir: tmp(), remote: 'r' });
  assert.deepEqual([row.state, row.remote, here(), there()], ['closed', 'deleted', false, false]);
});

test('close: refuses an unknown branch; the closed row carries the bundle path', () => {
  const { ctx } = world();
  refused(() => close(ctx, 'nope', {}), /no local branch/);
  open(ctx, 'b1', good);
  close(ctx, 'b1', { bundleDir: tmp() });
  assert.deepEqual(ctx.ledger.read().map((r) => r.verb), ['open', 'close']);
  assert.equal(ctx.ledger.read()[1].owner, 'h1');
});

test('parse: positionals, valued flags and --json', () => {
  assert.deepEqual(parse(['status', '--json', '--remote', 'origin']), { verb: 'status', name: undefined, o: { json: true, remote: 'origin' } });
  assert.deepEqual(parse(['close', 'b', '--bundle-dir', 'd']).o, { bundleDir: 'd' });
});

/** Opens a branch for a new owner with one commit touching `file`. */
function work(w, name, file, text = name) {
  open(w.ctx, name, { ...good, owner: name });
  git(w.root, 'checkout', '-q', name);
  commit(w.root, file, text);
  git(w.root, 'checkout', '-q', 'main');
}
const intTree = (root) => git(root, 'ls-tree', '-r', '--name-only', 'integration').split('\n');

test('join: refuses a branch not in the ledger, a missing branch and itself; passes an open one with a no-ff merge and the tip recorded', () => {
  const w = world();
  git(w.root, 'branch', 'stray');
  refused(() => join(w.ctx, 'stray', OK), /not open in the ledger/);
  refused(() => join(w.ctx, 'nope', OK), /no branch nope/);
  refused(() => join(w.ctx, 'integration', OK), /cannot be joined/);
  work(w, 'b1', 'one.md');
  const r = join(w.ctx, 'b1', OK);
  assert.equal(r.state, 'joined');
  assert.equal(r.tip, git(w.root, 'rev-parse', 'b1'));
  assert.equal(git(w.root, 'rev-list', '--parents', '-1', 'integration').split(' ').length, 3); // a merge commit
  assert.ok(intTree(w.root).includes('one.md'));
  assert.equal(git(w.root, 'worktree', 'list').split('\n').length, 1); // the temporary worktree is gone
  assert.equal(git(w.root, 'rev-parse', 'main'), git(w.root, 'rev-list', '-1', 'main'));
});

test('join: refuses a second join at the same tip; passes again after new commits; refuses a closed branch', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  join(w.ctx, 'b1', OK);
  refused(() => join(w.ctx, 'b1', OK), /already joined/);
  git(w.root, 'checkout', '-q', 'b1');
  commit(w.root, 'two.md', 'two');
  git(w.root, 'checkout', '-q', 'main');
  join(w.ctx, 'b1', OK);
  assert.deepEqual(w.ledger.read().map((x) => x.verb), ['open', 'join', 'join']);
  close(w.ctx, 'b1', { bundleDir: tmp() });
  refused(() => join(w.ctx, 'b1', OK), /not open in the ledger/); // unmerged, so kept, and closed
});

test('join: refuses a dirty integration worktree and leaves it untouched; passes once clean', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  const wt = path.join(tmp(), 'int');
  git(w.root, 'worktree', 'add', '-q', wt, 'integration');
  fs.writeFileSync(path.join(wt, 'a.test'), 'edited');
  refused(() => join(w.ctx, 'b1', OK), /dirty/);
  assert.equal(git(w.root, 'rev-parse', 'integration'), git(w.root, 'rev-parse', 'main'));
  assert.equal(w.ledger.read().length, 1);
  git(wt, 'checkout', '--', 'a.test');
  join(w.ctx, 'b1', OK);
  assert.ok(fs.existsSync(path.join(wt, 'one.md'))); // merged in the real integration worktree
});

test('join: a merge conflict is aborted, nothing is half-done and no row is written; --into names another branch', () => {
  const w = world();
  work(w, 'b1', 'same.md', 'from b1');
  work(w, 'b2', 'same.md', 'from b2');
  join(w.ctx, 'b1', OK);
  const before = git(w.root, 'rev-parse', 'integration');
  refused(() => join(w.ctx, 'b2', OK), /does not merge into integration \(merge aborted/);
  assert.equal(git(w.root, 'rev-parse', 'integration'), before);
  assert.deepEqual(w.ledger.read().filter((x) => x.verb === 'join').map((x) => x.branch), ['b1']);
  assert.equal(git(w.root, 'worktree', 'list').split('\n').length, 1);
  git(w.root, 'branch', 'other', 'main');
  w.ledger.writeState({ ...loadSignal(w.ctx), batches: [] }); // a fresh line, so --into names its first batch
  join(w.ctx, 'b2', { ...OK, into: 'other' });
  assert.equal(git(w.root, 'show', 'other:same.md'), 'from b2');
});

/** A transcript file with a Skill tool call per name, as the harness writes them. */
const transcript = (...skills) => {
  const f = path.join(tmp(), 'record.jsonl');
  fs.writeFileSync(f, skills.map((s) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: s } }] } })).join('\n') + '\n');
  return f;
};

test('join: the skill check needs builder and coding, or testing, in the record; --record or --no-record is required; the row says which skills were found', () => {
  const w = world();
  work(w, 'b1', 'one.cs');
  const base = { readBy: 'pm', readLines: true, as: 'pm', noReceipt: 'test' };
  refused(() => join(w.ctx, 'b1', base), /--record .* required \(or --no-record/);
  refused(() => join(w.ctx, 'b1', { ...base, record: path.join(tmp(), 'none.jsonl') }), /does not exist/);
  refused(() => join(w.ctx, 'b1', { ...base, record: wrote(transcript('builder'), 'one.cs') }), /before any coding or testing skill.*skills \[builder\]/);
  refused(() => join(w.ctx, 'b1', { ...base, record: wrote(transcript('coding', 'verify'), 'one.cs') }), /needs builder and coding.*skills \[coding, verify\]/);
  assert.equal(w.ledger.read().filter((x) => x.verb === 'join').length, 0);
  const r = join(w.ctx, 'b1', { ...base, record: wrote(transcript('builder', 'coding'), 'one.cs') });
  assert.deepEqual([r.skills, r.noRecord], [['builder', 'coding'], null]);
  work(w, 'b2', 'two.cs');
  assert.deepEqual(join(w.ctx, 'b2', { ...base, record: wrote(transcript('testing', 'builder', 'coding'), 'two.cs') }).skills, ['testing', 'builder', 'coding']);
  work(w, 'b3', 'three.md');
  const n = join(w.ctx, 'b3', { ...base, noRecord: 'tooling run by the PM' });
  assert.deepEqual([n.skills, n.noRecord], [null, 'tooling run by the PM']);
});

test('join: --read-by is required; a branch touching migrations or Security/Identity/Rights/Safeguard/Privacy/Auth paths also needs --read-lines, and the row lists the files', () => {
  const w = world();
  work(w, 'plain', 'one.md');
  refused(() => join(w.ctx, 'plain', { noRecord: 'x', as: 'pm', noReceipt: 'x' }), /--read-by/);
  const r0 = join(w.ctx, 'plain', OK);
  assert.deepEqual([r0.readBy, r0.readLines, r0.readFiles], ['pm', false, []]);
  for (const [i, file] of ['src/Db/migrations/0001.sql', 'src/IdentityStore.cs', 'src/rights/x.txt', 'skills/x/SKILL.md', 'a/PRIVACY.txt', 'auth.js', 'src/Security/y'].entries()) {
    const name = `s${i}`;
    work(w, name, file);
    const base = coded(file);
    refused(() => join(w.ctx, name, base), new RegExp(`changes .*${file.replace(/[./]/g, '\\$&')}.*--read-lines`));
    const r = join(w.ctx, name, { ...base, readLines: true });
    assert.deepEqual([r.readLines, r.readFiles], [true, [file]]);
    takeout(w.ctx, name, { reason: 'next case' }); // a joined branch closed in place would leave its commits on integration as orphans
    close(w.ctx, name, { bundleDir: tmp() });
  }
});

test('migration parity: a joined branch that adds migration files shows "needs lane prepare and a new pin" in status; ship prints it and records it; a plain branch shows nothing', () => {
  const w = world();
  work(w, 'plain', 'one.md');
  work(w, 'mig', 'src/Db/migrations/0042_x.sql');
  join(w.ctx, 'plain', OK);
  assert.deepEqual(status(w.ctx).find((e) => e.name === 'plain').migrations, []);
  assert.doesNotMatch(statusLines(status(w.ctx)).join('\n'), /needs lane prepare/);
  join(w.ctx, 'mig', { ...coded('src/Db/migrations/0042_x.sql'), readLines: true });
  assert.match(statusLines(status(w.ctx)).find((l) => l.startsWith('mig |')), /needs lane prepare and a new pin: src\/Db\/migrations\/0042_x\.sql/);
  git(w.root, 'checkout', '-q', 'mig'); // a later commit must not drop the earlier migration from the row
  commit(w.root, 'src/Db/migrations/0043_y.sql', 'y');
  git(w.root, 'checkout', '-q', 'main');
  assert.deepEqual(join(w.ctx, 'mig', { ...coded('src/Db/migrations/0043_y.sql'), readLines: true }).migrations, ['src/Db/migrations/0042_x.sql', 'src/Db/migrations/0043_y.sql']);
  const receipt = path.join(tmp(), 'v.json'); // the batch changes code, so it ships only with a test receipt
  fs.writeFileSync(receipt, JSON.stringify({ commit: git(w.root, 'rev-parse', 'integration'), verdict: 'PASS', ran: 5 }));
  const r = ship(w.ctx, { as: 'pm', testReceipt: receipt, verdict: 'plain: pass\nmig: pass' });
  assert.equal(r.hint, 'needs lane prepare and a new pin: src/Db/migrations/0042_x.sql, src/Db/migrations/0043_y.sql');
  assert.deepEqual(w.ledger.read().filter((x) => x.verb === 'ship').map((x) => [x.branch, x.needsPrepare.length]), [['plain', 0], ['mig', 2]]);
});


test('takeout: refuses without a reason, for a branch that is not joined, and for a dirty integration worktree', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  refused(() => takeout(w.ctx, 'b1', { reason: 'r' }), /not joined into integration/); // open, not joined
  join(w.ctx, 'b1', OK);
  refused(() => takeout(w.ctx, 'b1', {}), /--reason/);
  refused(() => takeout(w.ctx, 'nope', { reason: 'r' }), /not joined/);
  const wt = path.join(tmp(), 'int');
  git(w.root, 'worktree', 'add', '-q', wt, 'integration');
  fs.writeFileSync(path.join(wt, 'a.test'), 'edited');
  const was = git(w.root, 'rev-parse', 'integration');
  refused(() => takeout(w.ctx, 'b1', { reason: 'r' }), /dirty/);
  assert.equal(git(w.root, 'rev-parse', 'integration'), was);
});

test('takeout: integration becomes main plus the other joined branches in join order; the branch goes back to open with the reason and can be joined again', () => {
  const w = world();
  for (const n of ['b1', 'b2', 'b3']) { work(w, n, `${n}.md`); }
  for (const n of ['b1', 'b2', 'b3']) join(w.ctx, n, OK);
  const wt = path.join(tmp(), 'int'); // integration is checked out: its files must follow the ref
  git(w.root, 'worktree', 'add', '-q', wt, 'integration');
  const r = takeout(w.ctx, 'b2', { reason: 'broke the attendance tests' });
  assert.deepEqual([r.state, r.reason, r.takeout, r.kept], ['open', 'cut 3', 'broke the attendance tests', ['b1', 'b3']]);
  assert.deepEqual(intTree(w.root).filter((f) => f.endsWith('.md')).sort(), ['b1.md', 'b3.md']);
  assert.deepEqual(fs.readdirSync(wt).filter((f) => f.endsWith('.md')).sort(), ['b1.md', 'b3.md']);
  const subjects = git(w.root, 'log', '--first-parent', '--format=%s', 'main..integration').split('\n');
  assert.deepEqual(subjects, ['join b3 into integration', 'join b1 into integration']);
  assert.equal(git(w.root, 'rev-parse', 'main'), git(w.root, 'rev-parse', 'integration^{/join b1}^1'));
  assert.deepEqual(status(w.ctx).filter((e) => e.state).map((e) => [e.name, e.state]).sort(), [['b1', 'joined'], ['b2', 'open'], ['b3', 'joined']]);
  assert.equal(git(w.root, 'worktree', 'list').split('\n').length, 2); // only the integration worktree we made; the rebuild left none
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nb2: pass\nb3: pass' }), /not joined: b2/);
  join(w.ctx, 'b2', OK); // the same tip joins again once it is open
  assert.deepEqual(intTree(w.root).filter((f) => f.endsWith('.md')).sort(), ['b1.md', 'b2.md', 'b3.md']);
});

test('takeout: a conflict while rebuilding aborts cleanly; integration, the ledger and worktrees are unchanged', () => {
  const w = world();
  work(w, 'b1', 'same.md', 'from b1');
  work(w, 'b2', 'two.md');
  join(w.ctx, 'b1', OK);
  join(w.ctx, 'b2', OK);
  commit(w.root, 'same.md', 'main edit'); // main now disagrees with b1, so rebuilding from main cannot merge b1
  const before = git(w.root, 'rev-parse', 'integration');
  const rowsBefore = w.ledger.read().length;
  refused(() => takeout(w.ctx, 'b2', { reason: 'r' }), /b1 does not merge into the rebuilt integration \(merge aborted\); integration is unchanged/);
  assert.equal(git(w.root, 'rev-parse', 'integration'), before);
  assert.equal(w.ledger.read().length, rowsBefore);
  assert.equal(git(w.root, 'worktree', 'list').split('\n').length, 1);
});

test('parseVerdicts: lines, json, a file; refuses an unreadable line or an unknown verdict', () => {
  assert.deepEqual([...parseVerdicts('a/b: pass\nc = Not Worse\n\nd: fail')], [['a/b', 'pass'], ['c', 'not-worse'], ['d', 'fail']]);
  assert.deepEqual([...parseVerdicts('{"x":"pass","y":"not_worse"}')], [['x', 'pass'], ['y', 'not-worse']]);
  const f = path.join(tmp(), 'v.md');
  fs.writeFileSync(f, 'x: pass\n');
  assert.deepEqual([...parseVerdicts(f)], [['x', 'pass']]);
  refused(() => parseVerdicts('x maybe'), /cannot read verdict line/);
  refused(() => parseVerdicts('x: great'), /must be pass, not-worse or fail/);
});

test('ship: refuses with no verdict, nothing joined, a missing, unknown or failing verdict; main stays put', () => {
  const w = world();
  const main0 = git(w.root, 'rev-parse', 'main');
  refused(() => ship(w.ctx, { ...SHIP }), /--verdict/);
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass' }), /nothing is joined/);
  work(w, 'b1', 'one.md');
  work(w, 'b2', 'two.md');
  join(w.ctx, 'b1', OK);
  join(w.ctx, 'b2', OK);
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass' }), /no verdict for joined branch b2/);
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nb2: pass\nb9: pass' }), /not joined: b9/);
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nb2: fail' }), /b2 failed; take it out of integration first/);
  assert.equal(git(w.root, 'rev-parse', 'main'), main0);
  assert.equal(w.ledger.read().filter((x) => x.verb === 'ship').length, 0);
});

test('ship: pass and not-worse move main fast-forward to the integration tip, mark every branch shipped, and integration equals main', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  work(w, 'b2', 'two.md');
  join(w.ctx, 'b1', OK);
  join(w.ctx, 'b2', OK);
  const r = ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nb2: not worse', noClose: true });
  const tip = git(w.root, 'rev-parse', 'integration');
  assert.equal(r.tip, tip);
  assert.equal(git(w.root, 'rev-parse', 'main'), tip);
  assert.equal(git(w.root, 'merge-base', '--is-ancestor', 'b1', 'main') === '', true);
  assert.deepEqual(w.ledger.read().filter((x) => x.verb === 'ship').map((x) => [x.branch, x.state, x.verdict]), [['b1', 'shipped', 'pass'], ['b2', 'shipped', 'not-worse']]);
  assert.ok(fs.existsSync(path.join(w.root, 'one.md'))); // main's checked-out worktree moved with it
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass' }), /nothing is joined/); // a second ship has nothing to move
  assert.deepEqual(status(w.ctx).filter((e) => e.flags.length).map((e) => [e.name, e.flags]), [['b1', ['merged-not-closed']], ['b2', ['merged-not-closed']]]);
  close(w.ctx, 'b1', { bundleDir: tmp() });
  open(w.ctx, 'b3', { ...good, owner: 'b1' }); // the owner is free again after the ship
});

test('ship: refuses when main has moved on since integration was cut, and when main is not checked out it still moves safely', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  join(w.ctx, 'b1', OK);
  commit(w.root, 'main-only.md', 'm'); // main moved: integration no longer contains it
  const main1 = git(w.root, 'rev-parse', 'main');
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass' }), /moved on/);
  assert.equal(git(w.root, 'rev-parse', 'main'), main1);
  git(w.root, 'branch', 'int2', 'main');
  w.ledger.writeState({ ...loadSignal(w.ctx), batches: [] });
  open(w.ctx, 'c1', { ...good, owner: 'c1', base: 'int2' });
  git(w.root, 'checkout', '-q', 'c1');
  commit(w.root, 'c.md', 'c');
  git(w.root, 'checkout', '-q', 'int2'); // main is now not checked out anywhere
  join(w.ctx, 'c1', { ...OK, into: 'int2' });
  git(w.root, 'checkout', '-q', 'c1');
  // integration goes along with main, so what it holds alone is taken out first
  refused(() => ship(w.ctx, { ...SHIP, into: 'int2', verdict: 'c1: pass' }), /integration holds work that is not in main/);
  assert.equal(git(w.root, 'rev-parse', 'main'), main1);
  git(w.root, 'branch', '-f', 'integration', 'main');
  const r = ship(w.ctx, { ...SHIP, into: 'int2', verdict: 'c1: pass' });
  assert.equal(git(w.root, 'rev-parse', 'main'), git(w.root, 'rev-parse', 'int2'));
  assert.deepEqual(r.closed, []); // c1 is checked out here, so its close was refused; the ship stands and says so
  assert.match(r.closeErrors[0], /^c1: close: worktree not removed/);
});

test('ship: only tracked changes in the main worktree count as dirty; afterwards every shipped branch is closed (no bundle, merged) unless --no-close', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  work(w, 'b2', 'two.md');
  join(w.ctx, 'b1', OK);
  join(w.ctx, 'b2', OK);
  fs.writeFileSync(path.join(w.root, 'a.test'), 'edited'); // tracked
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nb2: pass' }), /is dirty \(tracked changes\)/);
  assert.equal(git(w.root, 'rev-parse', 'main'), git(w.root, 'rev-parse', 'HEAD'));
  assert.equal(w.ledger.read().filter((x) => x.verb === 'ship').length, 0);
  git(w.root, 'checkout', '--', 'a.test');
  fs.writeFileSync(path.join(w.root, 'scratch.log'), 'untracked'); // untracked does not block
  const bundles = tmp();
  const r = ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nb2: pass', bundleDir: bundles });
  assert.deepEqual([r.closed, r.closeErrors], [['b1', 'b2'], []]);
  assert.equal(git(w.root, 'branch', '--list', 'b1', 'b2'), '');
  assert.deepEqual(fs.readdirSync(bundles), []);
  assert.deepEqual(w.ledger.read().filter((x) => x.verb === 'close').map((x) => [x.branch, x.state, x.bundle]), [['b1', 'closed', null], ['b2', 'closed', null]]);
  assert.deepEqual(status(w.ctx).filter((e) => e.flags.length), []);
  work(w, 'b3', 'three.md');
  join(w.ctx, 'b3', OK);
  const k = ship(w.ctx, { ...SHIP, verdict: 'b3: pass', noClose: true });
  assert.deepEqual(k.closed, []);
  assert.ok(git(w.root, 'branch', '--list', 'b3'));
});

test('sshLedger: reads and appends through the ssh runner; a failed ssh or a bad spec is a refusal', () => {
  const calls = [];
  let store = '';
  const run = (args, input) => {
    calls.push([args[0], args[1]]);
    if (/^if \[ -f/.test(args[1])) return { status: 0, stdout: store };
    store += input;
    return { status: 0, stdout: '' };
  };
  const l = sshLedger("box:/srv/line/it's.jsonl", run);
  assert.deepEqual(l.read(), []);
  l.append({ verb: 'open', branch: 'b1' });
  assert.deepEqual(l.read(), [{ verb: 'open', branch: 'b1' }]);
  assert.equal(calls[0][0], 'box');
  assert.match(calls[0][1], /\/srv\/line\/it'\\''s\.jsonl/); // the path is shell-quoted
  assert.match(calls[1][1], /^mkdir -p '\/srv\/line' && cat >> /);
  refused(() => sshLedger('nocolon', run), /<host>:<path>/);
  refused(() => sshLedger('box:/x', () => ({ status: 255, stderr: 'no route' })).read(), /ssh failed \(box\): no route/);
});

test('parse: boolean flags are camelCased like value flags (--read-lines, --no-close)', () => {
  const { verb, name, o } = parse(['join', 'b1', '--read-by', 'pm', '--read-lines', '--no-close', '--json']);
  assert.deepEqual([verb, name], ['join', 'b1']);
  assert.equal(o.readBy, 'pm');
  assert.equal(o.readLines, true);
  assert.equal(o.noClose, true);
  assert.equal(o.json, true);
});

test('CLI: join --read-lines through parse and main accepts a Records/Migrations path; without it the join is refused', () => {
  const w = world();
  const file = 'product/platform/modules/x/Records/Migrations/0001-a.sql';
  work(w, 'mig', file);
  const base = ['--ledger', w.ledgerFile, '--read-by', 'pm', '--record', wrote(transcript('builder', 'coding'), file), '--as', 'pm', '--no-receipt', 'test'];
  const run = (argv) => {
    const errs = [];
    const e = console.error; const l = console.log;
    console.error = (m) => errs.push(m); console.log = () => {};
    try { return { code: main(argv, { cwd: w.root, now: () => NOW }), errs }; } finally { console.error = e; console.log = l; }
  };
  const bad = run(['join', 'mig', ...base]);
  assert.equal(bad.code, 1);
  assert.match(bad.errs.join('\n'), /--read-lines is required/);
  const ok = run(['join', 'mig', ...base, '--read-lines']);
  assert.equal(ok.code, 0, ok.errs.join('\n'));
  const row = w.ledger.read().filter((x) => x.verb === 'join').pop();
  assert.deepEqual([row.readLines, row.readFiles, row.migrations], [true, [file], [file]]);
  assert.match(statusLines(status(w.ctx)).find((l) => l.startsWith('mig |')), /needs lane prepare and a new pin: .*Records\/Migrations\/0001-a\.sql/);
});

/** A commit made straight on integration, through no ledger branch. */
const direct = (w, file) => { git(w.root, 'checkout', '-q', 'integration'); commit(w.root, file, 'direct'); git(w.root, 'checkout', '-q', 'main'); };

test('orphans: a direct commit on integration refuses takeout, naming it, and integration is unchanged', () => {
  const w = world();
  for (const n of ['b1', 'b2']) work(w, n, `${n}.md`);
  join(w.ctx, 'b1', OK);
  join(w.ctx, 'b2', OK);
  direct(w, 'design.md');
  const sha = git(w.root, 'rev-parse', '--short', 'integration');
  const was = git(w.root, 'rev-parse', 'integration');
  const rows = w.ledger.read().length;
  refused(() => takeout(w.ctx, 'b1', { reason: 'r' }), new RegExp(`takeout: integration holds 1 commit on no ledger branch.*${sha} design\\.md.*Record them \\(branch\\.mjs record --line integration`, 's'));
  assert.equal(git(w.root, 'rev-parse', 'integration'), was);
  assert.equal(w.ledger.read().length, rows);
});

test('walk: a commit made straight on the line does not stop a join, and ship refuses it until a direct row records it', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  direct(w, 'design.md');
  const sha = git(w.root, 'rev-parse', 'integration');
  join(w.ctx, 'b1', OK);
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass' }), /ship: integration holds 1 commit on no ledger branch.*design\.md/s);
  w.ledger.append({ verb: 'record', branch: 'line-commits', state: 'joined', into: 'integration', tip: sha, commits: [sha], readBy: 'pm', readFiles: [], handMerges: [] });
  ship(w.ctx, { ...SHIP, verdict: 'b1: pass\nline-commits: pass', noClose: true });
});

test('walk: a fast-forward onto the line and a hand merge of an unrecorded branch are refused, the hand merge already at the next join', () => {
  const sneaked = (...sneak) => {
    const w = world();
    git(w.root, 'checkout', '-q', '-b', 'loose', 'integration');
    commit(w.root, 'loose.md', 'l');
    git(w.root, 'checkout', '-q', 'integration');
    git(w.root, ...sneak);
    git(w.root, 'checkout', '-q', 'main');
    work(w, 'b1', 'one.md'); // cut after it, so it holds it too: that excuses nothing
    return w;
  };
  // A fast-forward leaves no merge on the line for join to see; ship's walk finds its commit on no ledger branch.
  const ff = sneaked('merge', '-q', '--ff-only', 'loose');
  join(ff.ctx, 'b1', OK);
  refused(() => ship(ff.ctx, { ...SHIP, verdict: 'b1: pass' }), /on no ledger branch.*fast-forwarded onto the line.*branch\.mjs join/s);
  // A hand merge is an uncovered entry on the line: the next join stops, moves nothing, and names the way to record it.
  const hand = sneaked('merge', '-q', '--no-ff', '-m', 'quick', 'loose');
  const line = git(hand.root, 'rev-parse', 'integration');
  refused(() => join(hand.ctx, 'b1', OK), /integration holds 1 uncovered line entry: [0-9a-f]+ quick\. Run branch\.mjs record --line integration/);
  assert.equal(git(hand.root, 'rev-parse', 'integration'), line);
});

test('walk: a merge of main into the line is accounted for, and accountFor returns the recorded tips', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  join(w.ctx, 'b1', OK);
  commit(w.root, 'main-only.md', 'm');
  git(w.root, 'checkout', '-q', 'integration');
  git(w.root, 'merge', '-q', '--no-ff', '-m', 'catch up', 'main');
  git(w.root, 'checkout', '-q', 'main');
  assert.deepEqual([...accountFor(w.ctx, 'ship', 'integration').keys()], ['b1']);
});

test('orphans: a normal takeout with no direct commits still works', () => {
  const w = world();
  for (const n of ['b1', 'b2']) work(w, n, `${n}.md`);
  join(w.ctx, 'b1', OK);
  join(w.ctx, 'b2', OK);
  accountFor(w.ctx, 'ship', 'integration');
  assert.deepEqual(takeout(w.ctx, 'b1', { reason: 'r' }).kept, ['b2']);
});

test('orphans: a commit that came in under a joined branch tip is accounted for, including the branch being taken out', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  git(w.root, 'checkout', '-q', 'b1');
  commit(w.root, 'two.md', 'two');
  git(w.root, 'checkout', '-q', 'main');
  join(w.ctx, 'b1', OK);
  accountFor(w.ctx, 'ship', 'integration');
  assert.deepEqual(takeout(w.ctx, 'b1', { reason: 'r' }).kept, []);
});

// ---- The traffic signal

/** A run record as pc-run.mjs leaves it: {ref, sha, command, exitCode}. */
const receipt = (sha, exitCode = 0, extra = {}) => {
  const f = path.join(tmp(), 'run.json');
  fs.writeFileSync(f, JSON.stringify({ ref: 'x', sha, host: 'pc', command: ['dotnet', 'build'], exitCode, ...extra }));
  return f;
};
const tipOfB = (w, b) => git(w.root, 'rev-parse', b);
const markReady = (w, name) => ready(w.ctx, name, { compile: receipt(tipOfB(w, name)), as: name });
/** The way a real join goes: the writer marks ready with a compile receipt, the owner joins. */
const joinReady = (w, name, extra = {}) => { markReady(w, name); return join(w.ctx, name, { readBy: 'pm', noRecord: 'test', as: 'pm', ...extra }); };
const cap = (w, items, hours = 4) => w.ledger.writeState({ ...loadSignal(w.ctx), cap: { items, hours } });
const batchNames = (w) => loadSignal(w.ctx).batches.map((b) => [b.branch, b.items.join('+'), b.frozen]);

test('signal: green and empty at first; shows the batch, its size and age, the ready queue and the owner; --json carries the same', () => {
  const w = world();
  assert.deepEqual(signalLines(signalView(w.ctx)), ['signal: GREEN', 'batch: none open', 'red: none', 'ready queue: empty', 'merge owner: pm']);
  work(w, 'b1', 'one.md');
  work(w, 'b2', 'two.md');
  joinReady(w, 'b1');
  markReady(w, 'b2');
  const later = { ...w.ctx, now: () => NOW + 90 * 60_000 };
  const v = signalView(later);
  assert.deepEqual([v.colour, v.batches[0].branch, v.batches[0].count, v.batches[0].ageHours, v.ready.map((r) => r.branch), v.owner], ['green', 'integration', 1, 1, ['b2'], 'pm']);
  const lines = signalLines(v).join('\n');
  assert.match(lines, /batch integration: 1 of 10 items, 1h of 4h/);
  assert.match(lines, /ready queue: b2 \(/);
});

test('owner: set once; another name needs the current owner to hand over; join and ship refuse until one is set', () => {
  const w = world();
  w.ledger.writeState({ ...loadSignal(w.ctx), owner: null });
  work(w, 'b1', 'one.md');
  refused(() => join(w.ctx, 'b1', OK), /no merge owner is set/);
  refused(() => owner(w.ctx, '', {}), /a name is required/);
  owner(w.ctx, 'pm', {});
  refused(() => owner(w.ctx, 'writer-b', {}), /the merge owner is pm; only they can hand it over/);
  refused(() => owner(w.ctx, 'writer-b', { as: 'writer-b' }), /only they can hand it over/);
  owner(w.ctx, 'writer-b', { as: 'pm' });
  assert.equal(loadSignal(w.ctx).owner, 'writer-b');
  refused(() => join(w.ctx, 'b1', OK), /only the merge owner \(writer-b\) may join; you said --as pm/);
  refused(() => join(w.ctx, 'b1', { ...OK, as: undefined }), /pass --as <name>/);
  join(w.ctx, 'b1', { ...OK, as: 'writer-b' });
  refused(() => ship(w.ctx, { ...SHIP, verdict: 'b1: pass' }), /only the merge owner \(writer-b\) may ship/);
  ship(w.ctx, { ...SHIP, as: 'writer-b', verdict: 'b1: pass' });
});

test('ready: needs --compile; the receipt must exist, name exactly the tip, and show rc=0; a branch not in the ledger is refused', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  const tip = tipOfB(w, 'b1');
  refused(() => ready(w.ctx, 'b1', {}), /--compile/);
  refused(() => ready(w.ctx, 'b1', { compile: path.join(tmp(), 'none.json') }), /does not exist/);
  refused(() => ready(w.ctx, 'b1', { compile: receipt(tipOfB(w, 'main')) }), /the commit differs/);
  refused(() => ready(w.ctx, 'b1', { compile: receipt(tip, 1) }), /shows rc=1, not rc=0/);
  refused(() => ready(w.ctx, 'b1', { compile: receipt(tip, null) }), /no numeric exit code/);
  refused(() => ready(w.ctx, 'b1', { compile: receipt(undefined) }), /names no commit/);
  git(w.root, 'branch', 'stray');
  refused(() => ready(w.ctx, 'stray', { compile: receipt(tipOfB(w, 'stray')) }), /not open in the ledger/);
  refused(() => ready(w.ctx, 'nope', { compile: receipt(tip) }), /no branch nope/);
  assert.deepEqual(signalView(w.ctx).ready, []);
  const r = ready(w.ctx, 'b1', { compile: receipt(tip), as: 'h1' });
  assert.deepEqual([r.verb, r.tip], ['ready', tip]);
  assert.deepEqual(signalView(w.ctx).ready.map((x) => [x.branch, x.by, x.command]), [['b1', 'h1', 'dotnet build']]);
  assert.equal(status(w.ctx).find((e) => e.name === 'b1').state, 'open'); // a ready row never changes the branch's state
});

test('ready: reads the PC runner key=value receipt (rc=, head=) and a verify verdict JSON as well', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  const tip = tipOfB(w, 'b1');
  const kv = (text) => { const f = path.join(tmp(), 'job.done'); fs.writeFileSync(f, text); return f; };
  refused(() => checkCompile(kv(`rc=1\nhead=${tip}\n`), tip), /rc=1/);
  refused(() => checkCompile(kv(`rc=0\nhead=${'a'.repeat(40)}\n`), tip), /the commit differs/);
  assert.equal(checkCompile(kv(`rc=0\nkind=shell\nhead=${tip}\nnote=ok\n`), tip).sha, tip);
  const f = path.join(tmp(), 'v.json');
  fs.writeFileSync(f, JSON.stringify({ commit: tip, rc: 0 }));
  assert.equal(checkCompile(f, tip).rc, 0);
});

test('join: refuses a branch that is not ready, one that moved after it was marked ready; --no-receipt passes and is logged; a good receipt passes and is recorded', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  work(w, 'b2', 'two.md');
  const plain = { readBy: 'pm', noRecord: 'test', as: 'pm' };
  refused(() => join(w.ctx, 'b1', plain), /b1 is not marked ready.*ready b1 --compile/);
  markReady(w, 'b1');
  git(w.root, 'checkout', '-q', 'b1');
  commit(w.root, 'more.md', 'm');
  git(w.root, 'checkout', '-q', 'main');
  refused(() => join(w.ctx, 'b1', plain), /moved after it was marked ready/);
  assert.equal(w.ledger.read().filter((x) => x.verb === 'join').length, 0);
  markReady(w, 'b1');
  const r = join(w.ctx, 'b1', plain);
  assert.deepEqual([r.noReceipt, typeof r.receipt, r.by], [null, 'string', 'pm']);
  assert.deepEqual(signalView(w.ctx).ready, []); // joining takes it off the ready queue
  const n = join(w.ctx, 'b2', { ...plain, noReceipt: 'docs only' });
  assert.deepEqual([n.noReceipt, n.receipt], ['docs only', null]);
});

test('red: needs a cause; turns the colour red; blocks every join naming the cause; a second red is refused; signal exits 1', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  markReady(w, 'b1');
  refused(() => red(w.ctx, {}), /--cause/);
  const r = red(w.ctx, { cause: 'integration does not compile: CS0103 in Assessment', as: 'writer-b' });
  assert.equal(r.by, 'writer-b');
  assert.equal(colourOf(loadSignal(w.ctx)), 'red');
  assert.equal(loadSignal(w.ctx).colour, 'red'); // written to the state file, not only derived
  refused(() => join(w.ctx, 'b1', OK), /the line is RED since .*CS0103 in Assessment; by writer-b/);
  refused(() => join(w.ctx, 'b1', { ...OK, noReceipt: undefined }), /RED/);
  refused(() => red(w.ctx, { cause: 'again' }), /already RED/);
  assert.match(signalLines(signalView(w.ctx)).join('\n'), /signal: RED\n.*\nred: integration does not compile.*by writer-b/);
  assert.equal(w.ledger.read().filter((x) => x.verb === 'join').length, 0);
  assert.equal(status(w.ctx).find((e) => e.name === 'b1').state, 'open'); // red rows never become a branch's state
});

test('clear: needs --fix naming a real commit and a red line; the colour goes back and joins work again; the ledger keeps the cause and the fix', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  refused(() => clear(w.ctx, { fix: 'HEAD' }), /not red/);
  red(w.ctx, { cause: 'broken build' });
  refused(() => clear(w.ctx, {}), /--fix/);
  refused(() => clear(w.ctx, { fix: 'no-such-commit' }), /not a commit/);
  assert.equal(colourOf(loadSignal(w.ctx)), 'red');
  const r = clear(w.ctx, { fix: 'b1', as: 'pm' });
  assert.deepEqual([r.fix, r.reason], [tipOfB(w, 'b1'), 'broken build']);
  assert.equal(loadSignal(w.ctx).colour, 'green');
  joinReady(w, 'b1');
  assert.deepEqual(w.ledger.read().map((x) => x.verb), ['open', 'red', 'clear', 'ready', 'join']);
});

test('batch cap: the batch freezes (amber) at the item cap; the next join goes to integration-next cut from the frozen tip; the colour changes are in the state file', () => {
  const w = world();
  cap(w, 2);
  for (const n of ['b1', 'b2', 'b3']) work(w, n, `${n}.md`);
  joinReady(w, 'b1');
  assert.deepEqual([loadSignal(w.ctx).colour, batchNames(w)], ['green', [['integration', 'b1', false]]]);
  joinReady(w, 'b2');
  assert.deepEqual([loadSignal(w.ctx).colour, batchNames(w)], ['amber', [['integration', 'b1+b2', true]]]);
  const frozen = tipOfB(w, 'integration');
  assert.equal(signalView(w.ctx).batches[0].frozenWhy, '2 items');
  const r = joinReady(w, 'b3');
  assert.equal(r.into, 'integration-next');
  assert.equal(tipOfB(w, 'integration'), frozen); // the frozen batch takes no more
  assert.equal(git(w.root, 'merge-base', '--is-ancestor', 'integration', 'integration-next') === '', true); // cut from the frozen tip, so it fast-forwards
  assert.ok(git(w.root, 'ls-tree', '-r', '--name-only', 'integration-next').includes('b1.md'));
  assert.deepEqual(batchNames(w), [['integration', 'b1+b2', true], ['integration-next', 'b3', false]]);
  assert.equal(loadSignal(w.ctx).colour, 'amber');
});

test('batch cap: the default is 10 items or 4 hours, in the state file; the 4 hours freeze the batch even with one item', () => {
  const w = world();
  assert.deepEqual(loadSignal(w.ctx).cap, { items: 10, hours: 4 });
  work(w, 'b1', 'one.md');
  work(w, 'b2', 'two.md');
  joinReady(w, 'b1');
  const later = { ...w.ctx, now: () => NOW + 4 * 3_600_000 };
  assert.deepEqual([signalView(w.ctx).colour, signalView(later).colour], ['green', 'amber']); // seen by signal before any join
  const w2 = { ...w, ctx: later };
  markReady(w2, 'b2');
  assert.equal(join(later, 'b2', { readBy: 'pm', noRecord: 'test', as: 'pm' }).into, 'integration-next');
  assert.deepEqual(batchNames(w), [['integration', 'b1', true], ['integration-next', 'b2', false]]);
});

test('batch cap: with both batches full a join is refused "both batches full; wait for the ship"; red blocks both batches', () => {
  const w = world();
  cap(w, 1);
  for (const n of ['b1', 'b2', 'b3']) work(w, n, `${n}.md`);
  joinReady(w, 'b1');
  joinReady(w, 'b2');
  assert.deepEqual(batchNames(w), [['integration', 'b1', true], ['integration-next', 'b2', true]]);
  markReady(w, 'b3');
  const before = [tipOfB(w, 'integration'), tipOfB(w, 'integration-next')];
  refused(() => join(w.ctx, 'b3', OK), /both batches full; wait for the ship/);
  refused(() => join(w.ctx, 'b3', { ...OK, into: 'integration-next' }), /both batches full/);
  assert.deepEqual([tipOfB(w, 'integration'), tipOfB(w, 'integration-next')], before);
  red(w.ctx, { cause: 'x' });
  refused(() => join(w.ctx, 'b3', OK), /RED/); // red is named first, whichever batch the join would have gone to
});

test('ship: needs a test receipt for the batch tip showing nothing newly failing; --no-test-receipt is the logged escape; red or a stranger refuses', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  joinReady(w, 'b1');
  const tip = tipOfB(w, 'integration');
  const main0 = tipOfB(w, 'main');
  const v = { verdict: 'b1: pass', as: 'pm' };
  refused(() => ship(w.ctx, v), /--test-receipt <verdict.json> is required/);
  const verdict = (o) => { const f = path.join(tmp(), 'verify-verdict.json'); fs.writeFileSync(f, JSON.stringify({ ran: 5, ...o })); return f; };
  refused(() => ship(w.ctx, { ...v, testReceipt: verdict({ verdict: 'PASS', commit: main0 }) }), /ship: the test receipt .* the commit differs/);
  refused(() => ship(w.ctx, { ...v, testReceipt: verdict({ verdict: 'FAIL', commit: tip }) }), /does not show nothing newly failing \(verdict FAIL\)/);
  refused(() => ship(w.ctx, { ...v, testReceipt: path.join(tmp(), 'none.json') }), /does not exist/);
  refused(() => ship(w.ctx, { ...v, as: 'h1', testReceipt: verdict({ verdict: 'PASS', commit: tip }) }), /only the merge owner/);
  red(w.ctx, { cause: 'broken' });
  refused(() => ship(w.ctx, { ...v, testReceipt: verdict({ verdict: 'PASS', commit: tip }) }), /ship: the line is RED/);
  clear(w.ctx, { fix: 'main' });
  assert.equal(tipOfB(w, 'main'), main0);
  assert.equal(w.ledger.read().filter((x) => x.verb === 'ship').length, 0);
  const good = verdict({ verdict: 'PASS', commit: tip });
  const r = ship(w.ctx, { ...v, testReceipt: good });
  assert.equal(tipOfB(w, 'main'), tip);
  assert.deepEqual([r.rows[0].testReceipt, r.rows[0].noTestReceipt], [path.resolve(good), null]);
  work(w, 'b2', 'two.md');
  joinReady(w, 'b2');
  const e = ship(w.ctx, { verdict: 'b2: pass', as: 'pm', noTestReceipt: 'docs only' });
  assert.equal(e.rows[0].noTestReceipt, 'docs only');
});

test('ship: a receipt that says NOT-WORSE passes; newlyFailing alone, without a verdict, does not', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  joinReady(w, 'b1');
  const tip = tipOfB(w, 'integration');
  const f = (o) => { const p = path.join(tmp(), 'r.json'); fs.writeFileSync(p, JSON.stringify({ ran: 5, ...o })); return p; };
  assert.ok(checkTests(f({ commit: tip, verdict: 'NOT WORSE' }), tip));
  refused(() => checkTests(f({ sha: tip, newlyFailing: 0 }), tip), /does not show nothing newly failing/);
  refused(() => checkTests(f({ sha: tip, newlyFailing: [] }), tip), /does not show nothing newly failing/);
  refused(() => checkTests(f({ sha: tip, newlyFailing: ['A.B'] }), tip), /does not show nothing newly failing/);
  refused(() => checkTests(f({ sha: tip }), tip), /verdict none/);
});

test('ship: the frozen batch ships first and integration-next becomes the open batch; the colour goes back to green; a later freeze swaps the names', () => {
  const w = world();
  cap(w, 1);
  for (const n of ['b1', 'b2', 'b3']) work(w, n, `${n}.md`);
  joinReady(w, 'b1');
  joinReady(w, 'b2');
  assert.equal(loadSignal(w.ctx).colour, 'amber');
  refused(() => ship(w.ctx, { ...SHIP, into: 'integration-next', verdict: 'b2: pass' }), /the oldest batch is integration; it ships first/);
  const first = ship(w.ctx, { ...SHIP, verdict: 'b1: pass' });
  assert.equal(tipOfB(w, 'main'), first.tip);
  assert.deepEqual(batchNames(w), [['integration-next', 'b2', true]]); // b2 took the cap of 1, so it is full: amber is the honest colour
  cap(w, 5);
  w.ledger.writeState({ ...loadSignal(w.ctx), batches: loadSignal(w.ctx).batches.map((b) => ({ ...b, frozen: false })) });
  assert.equal(signalView(w.ctx).colour, 'green');
  const r = joinReady(w, 'b3');
  assert.equal(r.into, 'integration-next'); // the open batch
  assert.ok(git(w.root, 'ls-tree', '-r', '--name-only', 'integration-next').includes('b1.md'));
  const second = ship(w.ctx, { ...SHIP, verdict: 'b2: pass\nb3: pass' });
  assert.equal(tipOfB(w, 'main'), second.tip);
  assert.deepEqual([second.colour, batchNames(w)], ['green', []]);
});

/** The ledger with one write that fails: the first for which `when` says so. */
const breaking = (w, verb, when) => { let done = false; return { ...w.ctx, ledger: { ...w.ledger, [verb]: (x) => { if (!done && when(x)) { done = true; throw new Error('the disk is full'); } w.ledger[verb](x); } } }; };
const withHub = (w) => { const hub = tmp(); git(hub, 'init', '-q', '--bare', '-b', 'main'); git(w.root, 'remote', 'add', 'hub', hub); git(w.root, 'push', '-q', 'hub', 'main', 'integration'); return (name) => git(hub, 'rev-parse', name); };
for (const [what, verb, when] of [
  ['before the first row', 'append', (r) => r.verb === 'ship'],
  ['between two rows', 'append', (r) => r.verb === 'ship' && r.branch === 'b2'],
  ['after the rows, saving the signal', 'writeState', (s) => s.batches.length === 0 && !s.shipping],
]) test(`ship: stopped ${what}, the same ship given again finishes branches, rows and signal, with one row for each`, () => {
  const w = world(), far = withHub(w);
  for (const n of ['b1', 'b2', 'b3']) work(w, n, `${n}.md`);
  joinReady(w, 'b1'); joinReady(w, 'b2');
  const was = tipOfB(w, 'main'), tip = tipOfB(w, 'integration'), give = { ...SHIP, push: 'hub', verdict: 'b1: pass\nb2: pass' };
  assert.throws(() => ship(breaking(w, verb, when), give), /the disk is full/);
  assert.equal(far('main'), tip);
  refused(() => joinReady(w, 'b3'), /not finished/); // nothing goes into a batch that is half shipped
  const r = ship(w.ctx, give);
  assert.equal(r.tip, tip); assert.deepEqual([tipOfB(w, 'main'), far('main')], [tip, tip]);
  assert.deepEqual(w.ledger.read().filter((x) => x.verb === 'ship').map((x) => x.branch), ['b1', 'b2']);
  assert.deepEqual(batchNames(w), []); assert.equal(loadSignal(w.ctx).shipping, undefined);
  assert.equal(gitIn(w.root)('rev-parse', '-q', '--verify', 'refs/heads/b1').ok, false, 'and they are closed');
  assert.equal(joinReady(w, 'b3').into, 'integration'); assert.notEqual(was, tip);
});

test('ship: a push the server refuses leaves no half ship behind; the batch takes work again', () => {
  const w = world(); withHub(w);
  for (const n of ['b1', 'b2']) work(w, n, `${n}.md`);
  joinReady(w, 'b1');
  const other = tmp(); git(other, 'clone', '-q', git(w.root, 'remote', 'get-url', 'hub'), '.'); commit(other, 'z.md', 'z'); git(other, 'push', '-q', 'origin', 'main');
  refused(() => ship(w.ctx, { ...SHIP, push: 'hub', verdict: 'b1: pass' }), /has moved since/);
  assert.equal(loadSignal(w.ctx).shipping, undefined);
  assert.equal(joinReady(w, 'b2').into, 'integration');
});

test('ship: after the first batch ships, a still-open integration-next is green and takes the next join; shipping with a full second batch stays amber', () => {
  const w = world();
  cap(w, 1);
  for (const n of ['b1', 'b2']) work(w, n, `${n}.md`);
  joinReady(w, 'b1');
  joinReady(w, 'b2');
  cap(w, 3);
  const r = ship(w.ctx, { ...SHIP, verdict: 'b1: pass' });
  assert.deepEqual([r.colour, batchNames(w)], ['amber', [['integration-next', 'b2', true]]]); // frozen stays frozen: it waits for its own ship
  const s2 = ship(w.ctx, { ...SHIP, verdict: 'b2: pass' });
  assert.equal(s2.colour, 'green');
  work(w, 'b3', 'three.md');
  assert.equal(joinReady(w, 'b3').into, 'integration'); // a fresh line starts on integration again
});

test('takeout: from the second batch it rebuilds on the frozen first batch, not main; from the first batch it is refused while the second exists; the item leaves the batch', () => {
  const w = world();
  cap(w, 1);
  for (const n of ['b1', 'b2']) work(w, n, `${n}.md`);
  joinReady(w, 'b1');
  joinReady(w, 'b2');
  refused(() => takeout(w.ctx, 'b1', { reason: 'r' }), /integration-next is cut from integration; take the branch out of integration-next first/);
  const r = takeout(w.ctx, 'b2', { reason: 'broke it' });
  assert.deepEqual([r.state, r.kept], ['open', []]);
  assert.deepEqual(batchNames(w)[1], ['integration-next', '', true]);
  assert.equal(tipOfB(w, 'integration-next'), tipOfB(w, 'integration'));
  assert.ok(git(w.root, 'ls-tree', '-r', '--name-only', 'integration-next').includes('b1.md'));
  assert.equal(git(w.root, 'ls-tree', '-r', '--name-only', 'integration-next').includes('b2.md'), false);
});

test('CLI: owner, ready, signal --json, red, clear and join --as go through parse and main; signal exits 1 when red', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  const tip = tipOfB(w, 'b1');
  const run = (argv) => {
    const out = []; const errs = [];
    const e = console.error; const l = console.log;
    console.error = (m) => errs.push(m); console.log = (m) => out.push(m);
    try { return { code: main([...argv, '--ledger', w.ledgerFile], { cwd: w.root, now: () => NOW }), out, errs }; } finally { console.error = e; console.log = l; }
  };
  assert.equal(run(['owner', 'writer-b']).code, 1); // pm holds it
  assert.equal(run(['owner', 'writer-b', '--as', 'pm']).code, 0);
  assert.equal(run(['join', 'b1', '--read-by', 'pm', '--no-record', 't', '--as', 'writer-b']).code, 1);
  assert.match(run(['join', 'b1', '--read-by', 'pm', '--no-record', 't', '--as', 'writer-b']).errs.join(), /not marked ready/);
  assert.equal(run(['ready', 'b1', '--compile', receipt(tip), '--as', 'h1']).code, 0);
  const sig = run(['signal', '--json']);
  assert.equal(sig.code, 0);
  assert.deepEqual([JSON.parse(sig.out.join('\n')).colour, JSON.parse(sig.out.join('\n')).ready[0].branch], ['green', 'b1']);
  assert.equal(run(['join', 'b1', '--read-by', 'pm', '--no-record', 't', '--as', 'writer-b']).code, 0);
  assert.equal(run(['red', '--cause', 'compile error', '--as', 'writer-b']).code, 0);
  const text = run(['signal']);
  assert.equal(text.code, 1);
  assert.match(text.out[0], /signal: RED/);
  assert.equal(run(['clear', '--fix', 'main']).code, 0);
  assert.equal(run(['signal']).code, 0);
});

test('state file: sits beside the ledger as <ledger>.signal.json; the ssh ledger reads and writes it over ssh too', () => {
  const w = world();
  assert.ok(fs.existsSync(`${w.ledgerFile}.signal.json`));
  const saved = JSON.parse(fs.readFileSync(`${w.ledgerFile}.signal.json`, 'utf8'));
  assert.deepEqual(Object.keys(saved).sort(), ['batches', 'cap', 'colour', 'owner', 'ready', 'red']);
  let store = '';
  const cmds = [];
  const run = (args, input) => { cmds.push(args[1]); if (/^if \[ -f/.test(args[1])) return { status: 0, stdout: store }; store = input; return { status: 0, stdout: '' }; };
  const l = sshLedger('box:/srv/line/branches.jsonl', run);
  assert.equal(l.readState(), null);
  l.writeState({ colour: 'red' });
  assert.deepEqual(l.readState(), { colour: 'red' });
  assert.match(cmds.join('\n'), /cat > '\/srv\/line\/branches\.jsonl\.signal\.json'/);
});

// ---- Three writers at once: one exclusive lock around every read-modify-write of the ledger and the signal state.
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BRANCH = fileURLToPath(new URL('./branch.mjs', import.meta.url));
const runChild = (args, opts = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
  c.on('close', (code) => resolve({ code, out, err }));
});
const jsonLines = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)); // throws on any torn line

test('lock: ready, join, signal and a bare read-modify-write run by many processes at once lose no row and tear no file', async () => {
  const { root, ctx, ledgerFile } = world();
  const N = 4;
  const names = Array.from({ length: N }, (_, i) => `w/b${i}`);
  for (const [i, n] of names.entries()) {
    git(root, 'checkout', '-q', '-b', n, 'integration');
    commit(root, `f${i}.md`, String(i));
    git(root, 'checkout', '-q', 'main');
    adopt(ctx, n, { reason: 'r', owner: `o${i}` });
  }
  const receipts = names.map((n, i) => { const f = path.join(tmp(), `r${i}.md`); fs.writeFileSync(f, `rc=0\nhead=${git(root, 'rev-parse', `refs/heads/${n}`)}\n`); return f; });
  const cli = (...a) => runChild([BRANCH, ...a, '--ledger', ledgerFile, '--main', 'main'], { cwd: root });
  const counter = path.join(tmp(), 'counter.mjs'); // a bare locked read-modify-write on the signal state, 6 times per process
  fs.writeFileSync(counter, `import { fileLedger } from ${JSON.stringify(pathToFileURL(BRANCH).href)};
const l = fileLedger(process.argv[2]);
for (let i = 0; i < 6; i++) l.locked(() => { const st = l.readState() ?? {}; st.n = (st.n ?? 0) + 1; l.writeState(st); l.append({ verb: 'count', branch: 'x', at: 'now' }); });`);
  // A phase of ready + owner + signal + counters all at once.
  const phase1 = await Promise.all([
    ...names.map((n, i) => cli('ready', n, '--compile', receipts[i], '--as', `o${i}`)),
    ...Array.from({ length: 3 }, () => cli('owner', 'pm', '--as', 'pm')),
    ...Array.from({ length: 3 }, () => cli('signal', '--json')),
    ...Array.from({ length: 3 }, () => runChild([counter, ledgerFile])),
  ]);
  for (const r of phase1) assert.equal(r.code, 0, r.err);
  let rows = jsonLines(ledgerFile);
  assert.equal(rows.filter((r) => r.verb === 'ready').length, N);
  assert.equal(rows.filter((r) => r.verb === 'owner').length, 3);
  assert.equal(rows.filter((r) => r.verb === 'count').length, 18);
  let st = JSON.parse(fs.readFileSync(`${ledgerFile}.signal.json`, 'utf8'));
  assert.equal(st.n, 18, 'no counter update was lost');
  assert.deepEqual(Object.keys(st.ready).sort(), [...names].sort(), 'every ready mark survived');
  // Then every join at once, plus signal readers.
  const phase2 = await Promise.all([
    ...names.map((n) => cli('join', n, '--read-by', 'pm', '--no-record', 'test', '--as', 'pm')),
    ...Array.from({ length: 2 }, () => cli('signal')),
  ]);
  const joined = phase2.filter((r) => r.code === 0 && /join w\//.test(r.out));
  assert.ok(joined.length >= 1);
  for (const r of phase2) assert.ok([0, 1].includes(r.code) && !/SyntaxError|Unexpected/.test(r.err), r.err); // 1 = a plain refusal (batch cap), never a crash
  rows = jsonLines(ledgerFile);
  assert.equal(rows.filter((r) => r.verb === 'join').length, joined.length, 'one join row per successful join');
  st = JSON.parse(fs.readFileSync(`${ledgerFile}.signal.json`, 'utf8'));
  assert.equal(st.batches.reduce((n, b) => n + b.items.length, 0), joined.length, 'the signal state counts exactly the joined branches');
  assert.equal(fs.existsSync(`${ledgerFile}.lock`), false, 'the lock is released');
});

test('lock: a stale lock (older than 10 minutes, holder gone) is taken over and logged', async () => {
  const lock = path.join(tmp(), 'branches.jsonl.lock');
  const dead = await runChild(['-e', '0']); // a process that has ended: its pid is free
  const gone = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout;
  assert.equal(dead.code, 0);
  fs.writeFileSync(lock, `${JSON.stringify({ pid: Number(gone), at: new Date(Date.now() - 11 * 60_000).toISOString() })}\n`);
  const log = [];
  assert.equal(withFileLock(lock, () => 'ran', { log: (m) => log.push(m), timeoutMs: 2000 }), 'ran');
  assert.equal(log.length, 1);
  assert.match(log[0], /took over stale lock/);
  assert.equal(fs.existsSync(lock), false);
  // Old but its holder still runs: not stale.
  fs.writeFileSync(lock, `${JSON.stringify({ pid: process.pid, at: new Date(Date.now() - 11 * 60_000).toISOString() })}\n`);
  assert.throws(() => withFileLock(lock, () => 'no', { timeoutMs: 250, retryMs: 20 }), /could not get the ledger lock/);
  // Holder gone but young: not stale either.
  fs.writeFileSync(lock, `${JSON.stringify({ pid: Number(gone), at: new Date().toISOString() })}\n`);
  assert.throws(() => withFileLock(lock, () => 'no', { timeoutMs: 250, retryMs: 20 }), /could not get the ledger lock/);
});

test('lock: a lock whose process on this machine is gone is taken over at once, by one waiter at a time', async () => {
  const lock = path.join(tmp(), 'branches.jsonl.lock');
  const count = path.join(path.dirname(lock), 'count');
  const gone = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
  const dead = (host) => fs.writeFileSync(lock, `${JSON.stringify({ pid: gone, host, at: new Date().toISOString() })}\n`);
  dead(os.hostname());
  const log = [], t0 = Date.now();
  assert.equal(withFileLock(lock, () => 'ran', { log: (m) => log.push(m) }), 'ran');
  assert.ok(Date.now() - t0 < 5000); assert.equal(log.length, 1);
  dead('another-machine'); // its number says nothing here
  assert.throws(() => withFileLock(lock, () => 'no', { timeoutMs: 250, retryMs: 20 }), /could not get the ledger lock/);
  dead(os.hostname()); fs.writeFileSync(count, '0');
  const store = new URL('./branch-store.mjs', import.meta.url).href;
  const one = `import fs from 'node:fs'; import { withFileLock } from ${JSON.stringify(store)}; for (let i = 0; i < 20; i++) withFileLock(${JSON.stringify(lock)}, () => fs.writeFileSync(${JSON.stringify(count)}, String(Number(fs.readFileSync(${JSON.stringify(count)}, 'utf8')) + 1)), { retryMs: 5 });`;
  const all = await Promise.all(Array.from({ length: 8 }, () => runChild(['--input-type=module', '-e', one])));
  assert.deepEqual(all.map((r) => r.code), Array(8).fill(0));
  assert.equal(fs.readFileSync(count, 'utf8'), '160', 'no two held it together');
});

test('lock: waiting past the timeout fails loudly, naming the lock file and its holder; the lock is not stolen', () => {
  const lock = path.join(tmp(), 'branches.jsonl.lock');
  const held = JSON.stringify({ pid: process.pid, at: '2026-12-20T10:00:00.000Z', cmd: 'branch.mjs join' });
  fs.writeFileSync(lock, `${held}\n`);
  const t0 = Date.now();
  assert.throws(() => withFileLock(lock, () => 'no', { timeoutMs: 400, retryMs: 50 }), (e) => e.message.includes(lock) && e.message.includes(`pid ${process.pid}`) && e.message.includes('2026-12-20T10:00:00'));
  assert.ok(Date.now() - t0 >= 350, 'it kept retrying until the timeout');
  assert.equal(fs.readFileSync(lock, 'utf8'), `${held}\n`);
  // Through the command line a timeout is a plain refusal (exit 1), not a crash.
  const ledgerFile = path.join(tmp(), 'b.jsonl');
  const l = fileLedger(ledgerFile, { timeoutMs: 200, retryMs: 20 });
  fs.writeFileSync(`${ledgerFile}.lock`, `${held}\n`);
  assert.throws(() => l.locked(() => 1), /held by pid/);
});

// ---- Simplify: one walk of the line's own history; a take-out never says done while the work stays.
test('takeout: refused while a later branch, or a direct row, holds the taken-out work; after that one is out it goes through', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  join(w.ctx, 'b1', OK);
  open(w.ctx, 'b2', { ...good, owner: 'b2' }); // cut after b1 joined, so it holds one.md
  git(w.root, 'checkout', '-q', 'b2');
  commit(w.root, 'two.md', 'two');
  git(w.root, 'checkout', '-q', 'main');
  join(w.ctx, 'b2', OK);
  const was = git(w.root, 'rev-parse', 'integration');
  refused(() => takeout(w.ctx, 'b1', { reason: 'r' }), /takeout: b2 holds b1's work.*take b2 out first/);
  assert.equal(git(w.root, 'rev-parse', 'integration'), was);
  takeout(w.ctx, 'b2', { reason: 'first' });
  takeout(w.ctx, 'b1', { reason: 'r' });
  assert.ok(!intTree(w.root).includes('one.md'));
  join(w.ctx, 'b1', OK);
  w.ledger.append({ verb: 'record', branch: 'line-commits', state: 'joined', into: 'integration', tip: git(w.root, 'rev-parse', 'integration'), commits: [] });
  refused(() => takeout(w.ctx, 'b1', { reason: 'r' }), /line-commits holds b1's work/);
});

test('read: an .md under a dot folder, or named as a prompt or instructions, needs a line read', () => {
  for (const file of ['.claude/agents/x.md', '.github/notes.md', 'docs/.hidden/a.md', 'bites/modules/PROMPT.md', 'docs/copilot-instructions.md', 'docs/reviewer-prompt-2.md']) {
    const w = world();
    work(w, 'b1', file);
    refused(() => join(w.ctx, 'b1', OK), /must be read/);
  }
  const w = world();
  work(w, 'b1', 'docs/notes.md');
  join(w.ctx, 'b1', OK);
});

// ---- Skills: the tool shows what the transcripts plainly say; a person decides the rest.
const session = (...calls) => {
  const f = path.join(tmp(), 's.jsonl');
  fs.writeFileSync(f, calls.map(([name, input]) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } })).join('\n'));
  return f;
};
const SKILLS = [['Skill', { skill: 'builder' }], ['Skill', { skill: 'coding' }]];
const COMMIT = ['Bash', { command: 'git commit -qm a.cs' }];

test('skills: plainly shown joins and says so; anything less needs --skills-checked, recorded; a writer with no transcript can be joined with it', () => {
  const tryJoin = (extra) => {
    const w = world();
    work(w, 'b1', 'a.cs');
    return join(w.ctx, 'b1', { ...OK, noRecord: undefined, readLines: true, ...extra });
  };
  const plainly = tryJoin({ record: session(...SKILLS, ['Edit', {}], COMMIT) });
  assert.match(plainly.skillsShown, /builder, coding.*before the first edit or command/);
  assert.equal(plainly.skillsChecked, null);
  for (const record of [session(['Bash', { command: 'git status' }], ...SKILLS, COMMIT), session(['Edit', {}], ...SKILLS, COMMIT), session(...SKILLS)]) {
    refused(() => tryJoin({ record }), /skills are not plainly shown.*--skills-checked/s);
    assert.equal(tryJoin({ record, skillsChecked: 'read the transcript' }).skillsChecked, 'read the transcript');
  }
  refused(() => tryJoin({ noRecord: 'written by another tool' }), /no transcript.*--skills-checked/s);
  const other = tryJoin({ noRecord: 'written by another tool', skillsChecked: 'the other tool log shows coding read first' });
  assert.deepEqual([other.skills, other.skillsShown], [null, 'no transcript']);
});

test('ledger rows: an id and a version, the merge commit on a join, the hash of the bytes each receipt was read from, tokens per writer session once per message', () => {
  const w = world();
  const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  work(w, 'b1', 'a.cs');
  const compile = receipt(tipOfB(w, 'b1'));
  ready(w.ctx, 'b1', { compile, as: 'b1' });
  const said = (id, out, content) => JSON.stringify({ type: 'assistant', sessionId: 'sess-1', message: { id, usage: { input_tokens: 10, output_tokens: out, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 }, content } });
  const use = (name, input) => [{ type: 'tool_use', name, input }];
  const record = path.join(tmp(), 's.jsonl');
  fs.writeFileSync(record, [said('m1', 1, use('Skill', { skill: 'builder' })), said('m1', 5, use('Skill', { skill: 'coding' })), said('m2', 7, use('Bash', { command: 'git commit -qm a.cs' }))].join('\n'));
  const row = join(w.ctx, 'b1', { as: 'pm', readBy: 'pm', readLines: true, record });
  assert.equal(row.mergeCommit, git(w.root, 'rev-parse', 'integration'));
  assert.equal(row.receiptSha256, sha(compile));
  assert.deepEqual(row.tokens, { [record]: { session: 'sess-1', input: 20, output: 12, cacheWrite: 4, cacheRead: 6 } });
  const test = receipt(git(w.root, 'rev-parse', 'integration'), 0, { verdict: 'PASS', ran: 3 });
  const built = receipt(git(w.root, 'rev-parse', 'integration'));
  const [shipped] = ship(w.ctx, { as: 'pm', verdict: 'b1: pass', testReceipt: test, compile: built, noClose: true }).rows;
  assert.deepEqual([shipped.testReceiptSha256, shipped.compileReceiptSha256], [sha(test), sha(built)]);
  const rows = w.ledger.read();
  assert.ok(rows.every((r) => r.v === 2 && r.id));
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});

test('ledger rows: rows written before ids and hashes still read, and are not rewritten', () => {
  const w = world();
  git(w.root, 'branch', 'old');
  fs.writeFileSync(w.ledgerFile, `${JSON.stringify({ at: '2026-12-19T00:00:00Z', verb: 'open', branch: 'old', reason: 'r', owner: 'o', state: 'open', tip: git(w.root, 'rev-parse', 'old') })}\n`);
  const before = fs.readFileSync(w.ledgerFile, 'utf8');
  assert.equal(status(w.ctx).find((e) => e.name === 'old').state, 'open');
  close(w.ctx, 'old', { bundleDir: tmp() });
  assert.ok(fs.readFileSync(w.ledgerFile, 'utf8').startsWith(before));
});

test('lock: the refusal names the lock file, its age and what to do, and leaves the lock', () => {
  const lock = path.join(tmp(), 'x.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date(NOW - 5 * 60_000).toISOString() }));
  let at = NOW;
  refused(() => withFileLock(lock, () => {}, { now: () => at, timeoutMs: 0 }), /x\.lock is 5 min old.*held by pid.*delete that file and run again/);
  assert.ok(fs.existsSync(lock));
});

test('ship: --note is kept on every ship row', () => {
  const w = world();
  work(w, 'b1', 'one.md');
  join(w.ctx, 'b1', OK);
  const { rows } = ship(w.ctx, { ...SHIP, verdict: 'b1: pass', noClose: true, ...parse(['ship', '--note', 'run x left out, same commit']).o });
  assert.deepEqual(rows.map((r) => r.note), ['run x left out, same commit']);
});

// The work tracker behind the command line: each test has its own store, flag and actor list.
function tracked(t, { broken = false } = {}) {
  const w = world();
  const dir = tmp();
  const env = { TRACKER_DB: path.join(dir, 'tracker.db'), TRACKER_FLAG: path.join(dir, 'flag'), TRACKER_ACTORS: path.join(dir, 'actors.json') };
  const actors = JSON.stringify([{ transport: 'local', principal: 'pm', tool: 'planner', actor: 'pm' }]);
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  t.mock.method(console, 'log', () => {});
  const cli = fileURLToPath(new URL('./tracker-cli.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, ...env, TRACKER_PRINCIPAL: 'pm' } });
  if (broken) { fs.writeFileSync(env.TRACKER_ACTORS, actors); fs.writeFileSync(env.TRACKER_DB, 'not a database'); } else assert.equal(run('init').status, 0);
  const b = (...args) => main([...args, '--ledger', w.ledgerFile], { cwd: w.root, env, now: () => NOW });
  const open = (name, ...more) => b('open', name, '--reason', 'r', '--owner', 'h1', '--tests', 'a.test', ...more);
  const ready = (name) => b('ready', name, '--compile', receipt(tipOfB(w, name)));
  const join = (name) => b('join', name, '--as', 'pm', '--read-by', 'reader', '--read-lines', '--no-record', 't', '--skills-checked', 't');
  const fix = (name) => { git(w.root, 'checkout', '-q', name); fs.mkdirSync(path.join(w.root, 'product'), { recursive: true }); commit(w.root, 'product/Fee.cs', 'class Fee {}'); git(w.root, 'checkout', '-q', 'main'); };
  const on = () => fs.writeFileSync(env.TRACKER_FLAG, 'ON\n');
  const picks = () => JSON.parse(run('list', '--json').stdout).items.map((item) => [item.item, item.owner]);
  return { w, said, b, open, ready, join, fix, on, picks, db: env.TRACKER_DB };
}

test('tracker: open records the pick once, also when repeated, and says when criteria are missing', (t) => {
  const x = tracked(t);
  assert.equal(x.open('item/fee'), 0);
  assert.equal(x.open('item/fee'), 1);
  assert.deepEqual(x.picks(), [['item/fee', 'h1']]);
  assert.equal(x.said.filter((line) => /criteria missing/.test(line)).length, 1);
});

test('tracker: with the flag off an unapproved fix joins with one warning; with it on the ship is refused before anything moves', (t) => {
  const x = tracked(t);
  const remote = tmp();
  git(remote, 'init', '-q', '--bare');
  git(x.w.root, 'remote', 'add', 'pc', remote);
  git(x.w.root, 'push', '-q', 'pc', 'main', 'integration');
  x.open('item/fee');
  x.fix('item/fee');
  assert.equal(x.ready('item/fee'), 0);
  x.said.length = 0;
  assert.equal(x.join('item/fee'), 0);
  assert.equal(x.said.length, 1);
  assert.match(x.said[0], /WARN: tracker: join would be refused.*no approval/);
  const state = () => [fs.readFileSync(x.w.ledgerFile, 'utf8'), tipOfB(x.w, 'main'), tipOfB(x.w, 'integration'), git(remote, 'rev-parse', 'main'), git(remote, 'rev-parse', 'integration')];
  const before = state();
  x.on();
  x.said.length = 0;
  assert.equal(x.b('ship', '--as', 'pm', '--verdict', 'item/fee: pass', '--push', 'pc'), 1);
  assert.match(x.said.join('\n'), /tracker refuses ship:.*no approval/);
  assert.deepEqual(state(), before);
});

test('tracker: with the flag on an unapproved fix is neither readied nor joined', (t) => {
  const x = tracked(t);
  x.open('item/fee');
  x.fix('item/fee');
  x.ready('item/fee');
  x.on();
  const before = [fs.readFileSync(x.w.ledgerFile, 'utf8'), tipOfB(x.w, 'integration')];
  assert.equal(x.join('item/fee'), 1);
  assert.equal(x.ready('item/fee'), 1);
  assert.deepEqual([fs.readFileSync(x.w.ledgerFile, 'utf8'), tipOfB(x.w, 'integration')], before);
});

test('tracker: a damaged store with the flag off warns once a verb and stops nothing', (t) => {
  const x = tracked(t, { broken: true });
  assert.equal(x.open('item/fee'), 0);
  assert.equal(x.said.length, 1);
  assert.match(x.said[0], /NOT recorded/);
  x.fix('item/fee');
  assert.equal(x.ready('item/fee'), 0);
  assert.equal(x.join('item/fee'), 0);
  assert.equal(x.said.length, 3);
});

test('tracker: a store locked by another process delays an open by about its one-second wait, and the branch opens', (t) => {
  const x = tracked(t);
  const lock = new DatabaseSync(x.db);
  lock.exec('BEGIN IMMEDIATE');
  t.after(() => { lock.exec('ROLLBACK'); lock.close(); });
  const from = Date.now();
  assert.equal(x.open('item/fee'), 0);
  assert.ok(Date.now() - from < 4000, `${Date.now() - from} ms`);
  assert.match(x.said[0], /NOT recorded/);
});
