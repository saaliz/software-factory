// Independent tests, : ways to break the tracker's reading of the branch ledger. Temporary folders only.
// A test whose name starts with FINDING fails today and is a fault in the tool: do not weaken or skip it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import * as branch from './branch.mjs';
import { appendTracker, closeDiary, openDiary, transaction } from './tracker-store.mjs';
import { trackerGate, trackerHook } from './tracker-hook.mjs';
import { line } from './tracker-line-kit.test.mjs';
import { isTest } from './tracker-ledger.mjs';
import { ROLE_BINDINGS, cliLab } from './tracker-lab.test.mjs';

const TOOLS = ['planner', 'adopt', 'hold'];
const SEALER = { transport: 'local', principal: 'pm', tool: 'sealer', actor: 'pm' };
const PEOPLE = ['pm', 'writer-a', 'writer-b'].flatMap((principal) => TOOLS.map((tool) => ({ transport: 'local', principal, tool,
  actor: principal, ...(tool !== 'planner' && { role: principal === 'pm' ? 'pm' : 'builder' }) })));

function lab(t) {
  t.mock.method(console, 'error', () => {});
  t.after(() => { process.exitCode = 0; });
  const x = cliLab(t, { bindings: [...ROLE_BINDINGS, ...PEOPLE, SEALER] });
  const l = line(x);
  const ledger = { FACTORY_BRANCH_LEDGER: l.ledger };
  const env = (principal = 'writer-a', extra = {}) => ({ ...x.environment({ principal }), ...ledger, ...extra });
  const run = (args, principal = 'pm') => x.cli(args, { principal, env: ledger });
  const list = () => {
    const done = run(['list', '--json', '--repo', l.repo]);
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout).items;
  };
  const row = (name) => list().find((entry) => entry.item === name);
  const pick = (name, kind = 'tooling', owner = 'writer-a') => trackerHook('open', name, { owner, kind }, env(owner));
  // ENFORCE ON: what the gate says about a join of the branch as it is now.
  const join_ = (name, readBy = 'reader') => {
    x.enforce();
    return trackerGate('join', { name, tip: l.tip(name), readBy, repo: l.repo }, env('pm'));
  };
  // an approval names its approver and its sealed files. The list is the test files the branch holds
  // up to the approved commit, named by hand; a fixture with none says so.
  const adopt = (name, stage, commit, ...more) => {
    const tests = l.git('diff', '--name-only', `main...${commit}`).split('\n').filter((file) => isTest(file));
    const listed = more.length ? more : tests.length ? tests.flatMap((file) => ['--file', file]) : ['--no-sealed-tests', 'this fixture has no test'];
    const done = run(['adopt', '--item', name, '--kind', 'fix', '--owner', 'writer-a', '--stage', stage, '--commit', commit,
      '--approver', 'reader', '--repo', l.repo, ...listed]);
    assert.equal(done.status, 0, done.stderr);
  };
  return { ...x, l, env, run, list, row, pick, gate: join_, adopt };
}

test('FINDING: new work under a shipped name that the tracker did not pick again borrows the old approval', (t) => {
  const x = lab(t);
  x.l.open('item/fee');
  const first = x.l.commit('item/fee', 'product/a.cs');
  x.adopt('item/fee', 'approved', first);
  x.l.ready('item/fee');
  x.l.join('item/fee');
  x.l.ship('item/fee');
  x.l.open('item/fee');
  x.l.commit('item/fee', 'product/b.cs', 'class NeverSealed {}');
  assert.match(x.gate('item/fee') ?? '', /refuses join/, 'open: the old approval is not lent');
  x.l.ready('item/fee');
  assert.match(x.gate('item/fee') ?? '', /refuses join/, 'ready: the old approval is not lent either');
});

test('FINDING: a branch opened on another unshipped branch carries its product code past the gate', (t) => {
  const x = lab(t);
  x.l.open('item/base');
  x.l.commit('item/base', 'product/a.cs', 'class NeverSealed {}');
  x.pick('tool/top');
  x.l.open('tool/top', { base: 'item/base' });
  x.l.commit('tool/top', 'tooling/t.txt');
  x.l.ready('tool/top');
  assert.match(x.gate('tool/top') ?? '', /refuses join/, 'the join brings product/a.cs into integration');
});

test('FINDING: a branch closed unmerged and opened again loses sight of the product code it kept', (t) => {
  const x = lab(t);
  x.pick('tool/kept');
  x.l.open('tool/kept');
  x.l.commit('tool/kept', 'product/a.cs', 'class NeverSealed {}');
  x.l.close('tool/kept');
  x.pick('tool/kept');
  x.l.open('tool/kept');
  x.l.commit('tool/kept', 'tooling/t.txt');
  x.l.ready('tool/kept');
  assert.match(x.gate('tool/kept') ?? '', /refuses join/, 'the join brings product/a.cs into integration');
});

test('FINDING: a tooling branch that took in the latest integration is read as a product fix', (t) => {
  const x = lab(t);
  x.pick('tool/mine');
  x.l.open('tool/mine');
  x.l.commit('tool/mine', 'tooling/t.txt');
  x.l.commit('integration', 'product/theirs.cs');
  x.l.git('checkout', '-q', 'tool/mine');
  x.l.git('merge', '-q', '--no-ff', '-m', 'take integration', 'integration');
  x.l.git('checkout', '-q', 'main');
  x.l.ready('tool/mine');
  assert.equal(x.row('tool/mine').kind, 'tooling', 'the join brings only tooling/t.txt');
});

test('FINDING: an owner hold is gone once the branch is closed and opened again', (t) => {
  const x = lab(t);
  x.pick('tool/held');
  x.l.open('tool/held');
  x.l.commit('tool/held', 'tooling/t.txt');
  const placed = x.run(['record', '--event', x.eventFile({ eventId: 'h', kind: 'hold', tool: 'hold', principal: 'pm',
    ref: 'tool/held', holdClass: 'dependency', releaseWhen: 'the other ships', reason: 'waits' }, 'h')]);
  assert.equal(placed.status, 0, placed.stderr);
  x.l.ready('tool/held');
  assert.match(x.gate('tool/held') ?? '', /is held/);
  x.l.close('tool/held');
  x.pick('tool/held', 'tooling', 'writer-b');
  x.l.open('tool/held');
  x.l.commit('tool/held', 'tooling/more.txt');
  x.l.ready('tool/held');
  assert.match(x.gate('tool/held') ?? '', /is held/, 'the same unmerged commits, and nobody released the hold');
});

test('a half-written last ledger line is reported by every reader and never read as empty', (t) => {
  const x = lab(t);
  x.pick('tool/a');
  x.l.open('tool/a');
  appendFileSync(x.l.ledger, '{"at":"2026-12-26T01:00:00Z","verb":"ship","bran');
  const listed = x.run(['list', '--repo', x.l.repo]);
  assert.notEqual(listed.status, 0, listed.stdout);
  assert.match(x.run(['measures']).stdout, /not measured: the branch ledger/);
  process.exitCode = 0;
  assert.equal(x.pick('tool/b'), 'lost');
  assert.equal(process.exitCode, 1);
  x.enforce();
  assert.match(trackerGate('join', { name: 'tool/a', tip: 'a'.repeat(40), readBy: 'reader' }, x.env('pm')), /refuses join/);
});

test('a ledger that is not there is reported and never read as empty', (t) => {
  const x = lab(t);
  x.pick('tool/a');
  const env = x.env('pm', { FACTORY_BRANCH_LEDGER: join(x.L.dir, 'no-such.jsonl') });
  const done = x.cli(['list'], { principal: 'pm', env });
  assert.notEqual(done.status, 0, done.stdout);
});

test('a ship-failed row, rows out of time order and a branch the tracker never saw are read as written', (t) => {
  const x = lab(t);
  x.l.open('tool/unseen', { owner: 'writer-b' });
  x.pick('tool/picked-only');
  x.l.ready('tool/unseen');
  appendFileSync(x.l.ledger, `${JSON.stringify({ at: '2020-01-01T00:00:00Z', verb: 'ship-failed', branch: null, reason: 'x' })}\n`);
  appendFileSync(x.l.ledger, `${JSON.stringify({ at: '2020-01-01T00:00:00Z', verb: 'join', state: 'joined', branch: 'tool/unseen', tip: x.l.tip('tool/unseen') })}\n`);
  assert.deepEqual([x.row('tool/unseen').stage, x.row('tool/unseen').owner], ['joined', 'writer-b']);
  assert.equal(x.row('tool/picked-only').stage, 'picked');
});

test('other capitals in the ledger are the same branch', (t) => {
  const x = lab(t);
  x.pick('tool/case');
  appendFileSync(x.l.ledger, `${JSON.stringify({ at: new Date().toISOString(), verb: 'open', state: 'open', branch: 'Tool/Case', owner: 'w' })}\n`);
  appendFileSync(x.l.ledger, `${JSON.stringify({ at: new Date().toISOString(), verb: 'join', state: 'joined', branch: 'Tool/Case' })}\n`);
  assert.deepEqual(x.list().map((entry) => [entry.item, entry.stage]), [['tool/case', 'joined']]);
});

test('a held store lock fails loudly with a non-zero exit and writes nothing', (t) => {
  const x = lab(t);
  const holder = new DatabaseSync(x.paths.db);
  holder.exec('BEGIN IMMEDIATE');
  try {
    process.exitCode = 0;
    assert.equal(x.pick('tool/locked'), 'lost');
    assert.equal(process.exitCode, 1);
    assert.match(console.error.mock.calls.at(-1).arguments[0], /tool\/locked NOT recorded: .*locked/);
  } finally { holder.exec('ROLLBACK'); holder.close(); }
  assert.equal(x.list().length, 0);
  assert.equal(x.pick('tool/locked'), 'recorded');
});

// the loser of a race may be told only "not recorded"; running it again names the holder.
test('two writers picking one name at once: one pick each, and a loser who runs it again learns the holder', async (t) => {
  const x = lab(t);
  const script = join(x.L.dir, 'race.mjs');
  writeFileSync(script, `import { trackerHook } from ${JSON.stringify(new URL('./tracker-hook.mjs', import.meta.url).href)};
const [who, start] = process.argv.slice(2);
let said = '';
console.error = (m) => { said += m + '\\n'; };
const out = [];
for (let n = 0; n < 40; n += 1) {
  while (Date.now() < Number(start) + n * 40) {}
  said = '';
  const answer = trackerHook('open', 'tool/race-' + n, { owner: who, kind: 'tooling' });
  if (answer === 'lost') out.push(said.trim());
}
process.stdout.write(JSON.stringify(out));
process.exitCode = 0;\n`);
  const start = String(Date.now() + 1500);
  const lost = (await Promise.all(['writer-a', 'writer-b'].map((who) => new Promise((done) => {
    const child = spawn(process.execPath, [script, who, start], { env: x.env(who) });
    let out = ''; child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => done(JSON.parse(out)));
  })))).flat();
  assert.equal(x.list().length, 40);
  for (const said of lost) assert.match(said, /NOT recorded: .*(conflict|already)/i);
  const { item, owner } = x.list()[0];
  const other = owner === 'writer-a' ? 'writer-b' : 'writer-a';
  assert.equal(x.pick(item, 'tooling', other), 'already');
  assert.match(console.error.mock.calls.at(-1).arguments[0], new RegExp(`already held by ${owner}`));
});

test('copies of join, takeout and close held by an older store are passed over, and the ledger decides', (t) => {
  const x = lab(t);
  x.pick('tool/old');
  const db = openDiary(x.paths.db);
  try {
    transaction(db, () => {
      const copy = (type, body) => appendTracker(db, 'pm', { version: 2, key: `${type}-${body.stage}`, type, body: { profileVersion: 1, ...body },
        producer: 'branch-join', identity: {} });
      for (const stage of ['ready', 'joined', 'shipped']) copy('stage', { item: 'tool/old', stage, tip: 'a'.repeat(40), receipt: {}, details: {} });
      copy('takeout', { item: 'tool/old' });
      copy('close', { item: 'tool/old' });
    });
  } finally { closeDiary(db); }
  assert.deepEqual(x.list().map((entry) => [entry.item, entry.stage]), [['tool/old', 'picked']]);
  x.l.open('tool/old');
  x.l.commit('tool/old', 'tooling/t.txt');
  x.l.ready('tool/old');
  assert.equal(x.row('tool/old').stage, 'ready');
});

// ---- Second round, on the repairs ----

// A fix picked, its test committed on its branch and approved there.
function approvedFix(x, name, test = 'product/tests/FeeTests.cs') {
  x.l.open(name);
  const tip = x.l.commit(name, test, 'assert total == 100');
  x.adopt(name, 'approved', tip);
  x.l.commit(name, 'product/Fee.cs', 'class Fee {}');
  return tip;
}
const onBranch = (x, name, work) => {
  x.l.git('checkout', '-q', name);
  work();
  x.l.git('commit', '-qm', 'changed');
  x.l.git('checkout', '-q', 'main');
};
const gateNow = (x, verb, name) => {
  x.enforce();
  return trackerGate(verb, { name, tip: x.l.tip(name), readBy: 'reader', repo: x.l.repo, into: 'integration' }, x.env('pm'));
};

for (const [what, work] of [
  ['deleted', (x) => x.l.git('rm', '-q', 'product/tests/FeeTests.cs')],
  ['renamed', (x) => x.l.git('mv', 'product/tests/FeeTests.cs', 'product/tests/OtherTests.cs')],
  ['replaced', (x) => { x.l.git('rm', '-q', 'product/tests/FeeTests.cs'); writeFileSync(join(x.l.repo, 'product/Anew.test.mjs'), 'ok'); x.l.git('add', 'product/Anew.test.mjs'); }],
]) {
  test(`a sealed test ${what} after the approval voids it at ready and join`, (t) => {
    const x = lab(t);
    approvedFix(x, 'item/fee');
    onBranch(x, 'item/fee', () => work(x));
    for (const verb of ['ready', 'join']) assert.match(gateNow(x, verb, 'item/fee') ?? '', /approval is void/, verb);
  });
}

test('an approval on a tip that was rebased away still holds only while the sealed files are the same', (t) => {
  const x = lab(t);
  const approved = approvedFix(x, 'item/fee');
  x.l.commit('integration', 'tooling/other.txt', 'moved');
  x.l.git('checkout', '-q', 'item/fee');
  x.l.git('rebase', '-q', 'integration');
  x.l.git('checkout', '-q', 'main');
  assert.notEqual(x.l.git('merge-base', approved, 'item/fee'), approved, 'the approved commit is no longer on the branch');
  assert.equal(gateNow(x, 'join', 'item/fee'), null);
  onBranch(x, 'item/fee', () => { writeFileSync(join(x.l.repo, 'product/tests/FeeTests.cs'), 'assert true'); x.l.git('add', '.'); });
  assert.match(gateNow(x, 'join', 'item/fee') ?? '', /approval is void/);
});

test('FINDING: once a branch has been joined, loosening its sealed test and joining again passes', (t) => {
  const x = lab(t);
  approvedFix(x, 'item/fee');
  x.l.ready('item/fee');
  x.l.join('item/fee');
  onBranch(x, 'item/fee', () => { writeFileSync(join(x.l.repo, 'product/tests/FeeTests.cs'), 'assert true'); x.l.git('add', 'product/tests/FeeTests.cs'); });
  for (const verb of ['ready', 'join']) assert.match(gateNow(x, verb, 'item/fee') ?? '', /approval is void/, verb);
});

test('FINDING: once the line holds the approved commit, its sealed test can be loosened', (t) => {
  const x = lab(t);
  const approved = approvedFix(x, 'item/fee');
  // Test-first on a shared line: the approved tests reach integration before the build is joined.
  x.l.git('branch', '-f', 'integration', approved);
  onBranch(x, 'item/fee', () => { writeFileSync(join(x.l.repo, 'product/tests/FeeTests.cs'), 'assert true'); x.l.git('add', 'product/tests/FeeTests.cs'); });
  assert.match(gateNow(x, 'join', 'item/fee') ?? '', /approval is void/);
});

test('a tooling branch that carries a test file: with code it is tooling, a product test alone needs an approval', (t) => {
  const x = lab(t);
  for (const [name, files] of [['tool/both', ['tooling/a.mjs', 'tooling/a.test.mjs']], ['tool/test', ['product/tests/A.cs']]]) {
    x.pick(name);
    x.l.open(name);
    for (const file of files) x.l.commit(name, file);
  }
  assert.equal(gateNow(x, 'join', 'tool/both'), null);
  assert.match(gateNow(x, 'join', 'tool/test') ?? '', /is test-change and has no approval/);
});

test('a line that the repository does not have refuses the gate and lists unknown, never tooling', (t) => {
  const x = lab(t);
  x.pick('tool/a');
  x.l.open('tool/a');
  x.l.commit('tool/a', 'tooling/a.txt');
  appendFileSync(x.l.ledger, `${JSON.stringify({ at: new Date().toISOString(), verb: 'read', branch: 'tool/z', into: 'gone/line' })}\n`);
  assert.equal(x.row('tool/a').kind, 'unknown');
  x.enforce();
  assert.match(trackerGate('ready', { name: 'tool/a', tip: x.l.tip('tool/a'), repo: x.l.repo }, x.env('pm')) ?? '', /refuses ready/);
});

// removed: a commit's git name is not read, so there is no test of a writer's git name.

// removed: rework and audit are deleted, so no item can be in audit.

test('FINDING: a sealed test loosened on a branch joined by plain git ships', (t) => {
  const x = lab(t);
  approvedFix(x, 'item/fee');
  onBranch(x, 'item/fee', () => { writeFileSync(join(x.l.repo, 'product/tests/FeeTests.cs'), 'assert true'); x.l.git('add', 'product/tests/FeeTests.cs'); });
  x.l.git('checkout', '-q', 'integration');
  x.l.git('merge', '-q', '--no-ff', '-m', 'Join item/fee: by hand', 'item/fee');
  const mergeCommit = x.l.git('rev-parse', 'HEAD');
  x.l.git('checkout', '-q', 'main');
  appendFileSync(x.l.ledger, `${JSON.stringify({ at: new Date().toISOString(), verb: 'record', state: 'joined', into: 'integration',
    branch: 'item/fee', tip: x.l.tip('item/fee'), mergeCommit })}\n`);
  assert.match(gateNow(x, 'ship', 'item/fee') ?? '', /approval is void/);
});

// ---- Third round, on 14d856c32 ----

const loosen = (x, name) => onBranch(x, name, () => {
  writeFileSync(join(x.l.repo, 'product/tests/FeeTests.cs'), 'assert true');
  x.l.git('add', 'product/tests/FeeTests.cs');
});

test('another branch\'s approved change to the same test does not void this branch at ship', (t) => {
  const x = lab(t);
  const file = 'product/tests/FeeTests.cs';
  const lines = (first, last) => [first, 'a', 'b', 'c', 'd', 'e', 'f', last].join('\n');
  x.l.commit('integration', file, lines('one', 'two'));
  for (const [name, content] of [['item/a', lines('ONE', 'two')], ['item/b', lines('one', 'TWO')]]) {
    x.l.git('update-ref', 'refs/heads/main', x.l.tip('integration'));
    x.l.git('reset', '-q', '--hard');
    x.l.open(name);
    x.adopt(name, 'approved', x.l.commit(name, file, content));
    x.l.commit(name, `product/${name.slice(5)}.cs`);
  }
  for (const name of ['item/a', 'item/b']) { x.l.ready(name); x.l.join(name); }
  for (const name of ['item/a', 'item/b']) assert.equal(gateNow(x, 'ship', name), null, name);
});

// such a branch approves its own commit and names the test with --file, never the base's commit.
test('a branch opened on the branch that holds its sealed test cannot loosen it', (t) => {
  const x = lab(t);
  x.l.open('test/fee');
  x.l.commit('test/fee', 'product/tests/FeeTests.cs', 'assert total == 100');
  x.l.open('item/fee', { base: 'test/fee' });
  const own = x.l.commit('item/fee', 'product/Fee.cs', 'class Fee {}');
  x.adopt('item/fee', 'approved', own, '--file', 'product/tests/FeeTests.cs');
  assert.equal(gateNow(x, 'join', 'item/fee'), null);
  loosen(x, 'item/fee');
  assert.match(gateNow(x, 'join', 'item/fee') ?? '', /approval is void/);
});

test('FINDING: an adopted branch whose approved test has reached main can loosen it', (t) => {
  const x = lab(t);
  x.l.git('branch', 'item/fee', 'main');
  branch.adopt(x.l.ctx, 'item/fee', { reason: 'made by plain git', owner: 'w-fee' });
  const approved = x.l.commit('item/fee', 'product/tests/FeeTests.cs', 'assert total == 100');
  x.adopt('item/fee', 'approved', approved);
  // The tests ship by themselves while the build goes on.
  x.l.git('update-ref', 'refs/heads/main', approved);
  x.l.git('reset', '-q', '--hard');
  x.l.git('branch', '-f', 'integration', approved);
  x.l.commit('item/fee', 'product/Fee.cs', 'class Fee {}');
  loosen(x, 'item/fee');
  assert.match(gateNow(x, 'join', 'item/fee') ?? '', /approval is void/);
});

test('a reseal voids the approval of an adopted item until the next one', (t) => {
  const x = lab(t);
  x.l.open('item/fee');
  const approved = x.l.commit('item/fee', 'product/tests/FeeTests.cs', 'assert total == 100');
  x.adopt('item/fee', 'approved', approved);
  x.l.commit('item/fee', 'product/Fee.cs', 'class Fee {}');
  const resealed = x.l.tip('item/fee');
  const file = join(x.L.dir, 'seal.txt');
  writeFileSync(file, 'sealed again');
  const done = x.run(['record', '--event', x.eventFile({ eventId: 'rs', kind: 'reseal', tool: 'sealer', principal: 'pm',
    ref: 'item/fee', expectedStage: 'approved', expectedTip: approved, tip: resealed,
    receipt: { file, author: 'pm', artifact: createHash('sha256').update('sealed again').digest('hex') } }, 'rs')]);
  assert.equal(done.status, 0, done.stderr);
  assert.equal(x.row('item/fee').stage, 'sealed');
  assert.match(gateNow(x, 'join', 'item/fee') ?? '', /has no approval|approval is void/);
});
