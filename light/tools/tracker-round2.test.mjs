// The builder's own proofs for the second round: own store, adopt, branch hook and gate, views, backup.
// an independent session rewrote their set-up once the branch ledger is the one record of
// ready, join, ship, takeout and close: branch.mjs writes those rows into a temporary ledger; the tests of the removed
// queue and per-day measures are gone.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import test from 'node:test';
import { liveFlag, paths } from './tracker-cli.mjs';
import { trackerGate, trackerHook } from './tracker-hook.mjs';
import { line } from './tracker-line-kit.test.mjs';
import { verifiedFixes } from './tracker-views.mjs';
import { BINDINGS, TIP_A, cliLab, eventFor, pick, projectStore } from './tracker-lab.test.mjs';

const bind = (principal, tool, role) => ({ transport: 'local', principal, tool, actor: principal, ...(role && { role }) });
const TOOLS = ['planner', 'sealer', 'verify-approve', 'pc-submit', 'branch-ready', 'branch-join', 'branch-ship', 'adopt', 'register', 'architecture', 'design-gate'];
const PEOPLE = ['pm', 'writer-a'].flatMap((p) => TOOLS.map((t) => bind(p, t, t === 'adopt' ? (p === 'pm' ? 'pm' : 'builder') : undefined)));

function lab(t) {
  // A hook that cannot record sets the exit code of its process; a test of that must not fail the test file.
  t.after(() => { process.exitCode = 0; });
  const x = cliLab(t, { bindings: [...BINDINGS, ...PEOPLE] });
  const l = line(x);
  const ledger = { FACTORY_BRANCH_LEDGER: l.ledger };
  const env = (principal) => ({ ...x.environment({ principal }), ...ledger });
  const run = (args, principal = 'pm') => x.cli(args, { principal, env: ledger });
  const gate = (verb, facts, principal = 'pm') => trackerGate(verb, { repo: l.repo, ...facts }, env(principal));
  return { ...x, l, env, run, gate };
}

test('the project\'s store is its own folder and a test cannot reach it', (t) => {
  const home = homedir(); // outside the temp folder: its store counts as a real one; nothing is written
  assert.throws(() => paths({ NODE_TEST_CONTEXT: 'child', FACTORY_REPO: home }), /test run/);
  const project = projectStore(t);
  const flag = join(dirname(project.db), 'TRACKER-ENFORCE');
  assert.equal(paths(project.env).flag, flag);
  assert.equal(liveFlag(project.env), flag);
  assert.throws(() => paths({ ...project.env, TRACKER_DB: 'x', TRACKER_FLAG: flag, TRACKER_ACTORS: 'a' }), /project's store/);
  assert.equal(paths({ ...project.env, TRACKER_DB: 'x', TRACKER_FLAG: 'f', TRACKER_ACTORS: 'a' }).ledger, undefined, 'never the real ledger by forgetting');
});

test('adopt is pm only, writes no earlier stage, and later stages are checked', (t) => {
  const x = lab(t);
  // an approval names its approver and lists its sealed files, so the branch and commit are real.
  x.l.open('item/a');
  const tip = x.l.commit('item/a', 'product/A.cs');
  const args = ['adopt', '--item', 'item/a', '--kind', 'fix', '--owner', 'writer-a', '--stage', 'building', '--commit', tip,
    '--approver', 'reader', '--repo', x.l.repo, '--no-sealed-tests', 'this fixture has no test'];
  assert.notEqual(x.run(args, 'writer-a').status, 0);
  assert.notEqual(x.run(args.with(8, 'ready')).status, 0, 'ready is the ledger\'s, never adopted into the tracker');
  const done = x.run(args);
  assert.equal(done.status, 0, done.stderr);
  const item = x.L.item('item/a');
  assert.deepEqual([item.stage, Object.keys(item.receipts), item.adopted.note], ['building', ['approved'], 'adopted, earlier stages not recorded']);
  assert.notEqual(x.run(args.with(8, 'approved')).status, 0, 'an adopted item is not adopted again at another stage');
  x.enforce();
  assert.match(x.gate('join', { name: 'item/a', tip, readBy: 'writer-a' }), /author/);
  assert.equal(x.gate('join', { name: 'item/a', tip, readBy: 'reader' }), null);
});

test('a tooling branch is fed by the hook from open to shipped, and measured', (t) => {
  const x = lab(t);
  const facts = { owner: 'writer-a', kind: 'tooling' };
  assert.equal(trackerHook('open', 'tool/x', facts, x.env('writer-a')), 'recorded');
  assert.equal(trackerHook('open', 'tool/x', facts, x.env('writer-a')), 'already');
  x.l.open('tool/x');
  const tip = x.l.commit('tool/x', 'tooling/a.txt');
  x.l.ready('tool/x');
  x.enforce();
  assert.equal(x.gate('join', { name: 'tool/x', tip, readBy: 'reader' }), null);
  x.l.join('tool/x');
  x.l.takeout('tool/x');
  x.l.ready('tool/x');
  x.l.join('tool/x');
  assert.equal(x.gate('ship', { name: 'tool/x', tip }), null);
  x.l.ship('tool/x');
  assert.equal(JSON.parse(x.run(['list', '--json', '--repo', x.l.repo]).stdout).items.length, 0);
  const m = JSON.parse(x.run(['measures', '--json', '--repo', x.l.repo]).stdout);
  assert.deepEqual(m.shipped, { fix: 0, cut: 0, 'tooling and tests': 1, unknown: 0 });
});

test('a fix is checked for its build proof at ready', (t) => {
  const x = lab(t);
  x.l.open('item/f');
  const approved = x.l.commit('item/f', 'product/SealedTests.cs', 'assert');
  assert.equal(x.run(['adopt', '--item', 'item/f', '--kind', 'fix', '--owner', 'writer-a', '--stage', 'building', '--commit', approved,
    '--approver', 'reader', '--repo', x.l.repo, '--file', 'product/SealedTests.cs']).status, 0);
  x.l.commit('item/f', 'product/Code.cs', 'built');
  const bad = x.l.commit('item/f', 'product/SealedTests.cs', 'loosened');
  x.l.ready('item/f');
  x.enforce();
  assert.match(x.gate('join', { name: 'item/f', tip: bad, readBy: 'reader' }) ?? '', /refuses join/,
    'the sealed test was loosened after the approval');
});

test('off warns and goes on; a pick that cannot be written fails loudly; on refuses join and ship when broken', (t) => {
  const x = lab(t);
  const down = { ...x.environment({ principal: 'writer-a', down: true }), FACTORY_BRANCH_LEDGER: x.l.ledger };
  assert.equal(trackerGate('join', { name: 'tool/y', tip: TIP_A }, down), null);
  process.exitCode = 0;
  assert.equal(trackerHook('open', 'tool/y', { tip: TIP_A, owner: 'writer-a' }, down), 'lost');
  assert.equal(process.exitCode, 1);
  assert.equal(trackerHook('open', 'tool/y', { tip: TIP_A, owner: 'writer-a' }, x.env('writer-a')), 'recorded');
  assert.match(x.run(['list', '--repo', x.l.repo]).stdout, /tool\/y \| picked \| writer-a \| .*\n1 open/);
  x.enforce();
  assert.match(trackerGate('join', { name: 'tool/y', tip: TIP_A }, down), /refuses join/);
  assert.match(trackerGate('ship', { name: 'tool/y', tip: TIP_A }, down), /refuses ship/);
});

test('backup copies a verified store; init never touches an existing one', (t) => {
  const x = lab(t);
  pick(x.L, 'item-1');
  const to = join(x.L.dir, 'copy');
  const done = x.run(['backup', '--to', to]);
  assert.equal(done.status, 0, done.stderr);
  assert.ok(existsSync(join(to, 'registry.sqlite')) && readFileSync(join(to, 'actors.json'), 'utf8'));
  assert.notEqual(x.run(['backup', '--to', to]).status, 0);
  assert.notEqual(x.run(['init']).status, 0);
  const fresh = { TRACKER_DB: join(x.L.dir, 'n', 't.db'), TRACKER_ACTORS: join(x.L.dir, 'n', 'a.json') };
  const made = x.cli(['init'], { principal: 'pm', env: fresh });
  assert.equal(made.status, 0, made.stderr);
  assert.equal(x.cli(['list'], { principal: 'pm', env: fresh }).status, 0);
});

// A tooling item taken to ready, then (on request) joined, for the refusal tests below.
function readyItem(x, name, { join: joined = false } = {}) {
  assert.equal(trackerHook('open', name, { owner: 'builder-x', kind: 'tooling' }, x.env('writer-a')), 'recorded');
  x.l.open(name);
  const tip = x.l.commit(name, `tooling/${name.replace('/', '-')}.txt`);
  x.l.ready(name, { as: 'writer-a' });
  if (joined) x.l.join(name);
  return tip;
}

test('a test receipt without a readable verdict never ships an item', (t) => {
  const x = lab(t);
  readyItem(x, 'tool/s', { join: true });
  const batch = x.l.tip('integration');
  const none = x.l.receipt({ commit: batch, ran: 1 });
  const odd = x.l.tested(batch, 'mostly fine');
  const elsewhere = x.l.tested('d'.repeat(40));
  for (const testReceipt of [none, odd, elsewhere, undefined]) {
    assert.throws(() => x.l.ship('tool/s', { testReceipt }), /ship:/);
  }
  assert.equal(x.l.rows().filter((row) => row.verb === 'ship').length, 0);
  x.l.ship('tool/s', { testReceipt: x.l.tested(batch, 'Not worse') });
  const m = JSON.parse(x.run(['measures', '--json', '--repo', x.l.repo]).stdout);
  assert.equal(m.shipped['tooling and tests'], 1);
});

test('the reader of a join is the person who read it, not the one who ran it', (t) => {
  // running `ready` is not writing, so whoever ran it may read; the owner and a commit's writer may
  // not. Before, this test also refused writer-a for having run ready.
  const x = lab(t);
  const tip = readyItem(x, 'tool/r');
  x.enforce();
  // a commit's git name is no longer read (every writer here commits under the same one).
  for (const readBy of [undefined, 'builder-x']) {
    assert.match(x.gate('join', { name: 'tool/r', tip, readBy }) ?? '', /refuses join/, `reader ${readBy}`);
  }
  for (const readBy of ['writer-a', 'reader']) assert.equal(x.gate('join', { name: 'tool/r', tip, readBy }, 'writer-a'), null, readBy);
});

test('a gate that cannot find its store refuses when the live flag is ON and warns when OFF', (t) => {
  const x = lab(t);
  const flag = join(x.L.dir, 'live-flag');
  const broken = { TRACKER_PRINCIPAL: 'pm', TRACKER_DB: join(x.L.dir, 'only-one') };
  const items = { name: 'tool/g', tip: TIP_A };
  const said = t.mock.method(console, 'error', () => {});
  assert.equal(trackerGate('join', items, broken, flag), null);
  assert.match(String(said.mock.calls.at(-1)?.arguments[0]), /WARN/);
  writeFileSync(flag, 'ON\n');
  assert.match(trackerGate('join', items, broken, flag), /refuses join/);
  x.enforce();
  assert.match(trackerGate('ship', items, { ...broken, TRACKER_FLAG: x.paths.flag }, join(x.L.dir, 'none')), /refuses ship/);
});

test('a missing fact is never taken for a good one', (t) => {
  const x = lab(t);
  trackerHook('open', 'tool/m', { owner: 'builder-x', kind: 'tooling' }, x.env('writer-a'));
  x.l.open('tool/m');
  const tip = x.l.commit('tool/m', 'tooling/m.txt');
  for (const compile of [x.l.receipt({ sha: tip, exitCode: 1 }), x.l.receipt({ exitCode: 0 }), x.l.receipt({ sha: tip }), undefined]) {
    assert.throws(() => x.l.ready('tool/m', { compile }), /ready:|receipt/);
  }
  assert.equal(x.L.item('tool/m').stage, 'picked');
  assert.equal(x.l.rows().filter((row) => row.verb === 'ready').length, 0);
  assert.equal(trackerHook('open', 'tool/n', { tip, owner: 'o', kind: 'tooling' }, { ...x.env('writer-a'), TRACKER_PRINCIPAL: undefined }), 'lost');
  assert.equal(x.L.item('tool/n'), undefined);
});

test('verify reports a compile or test file changed after it was recorded', (t) => {
  const x = lab(t);
  readyItem(x, 'tool/q', { join: true });
  x.l.ship('tool/q', { noClose: true });
  assert.equal(x.run(['verify']).status, 0);
  const { testReceipt } = x.l.rows().find((row) => row.verb === 'ship');
  writeFileSync(testReceipt, JSON.stringify({ commit: 'x', verdict: 'FAIL' }));
  const out = x.run(['verify']);
  assert.equal(out.status, 1);
  assert.match(out.stdout, /changed .*proof-/);
});

// Ledger rows as branch.mjs writes them: a join with its transcript totals (none when left out) and a ship.
const NIGHT = { from: Date.parse('2026-12-26T00:00:00Z'), to: Date.parse('2026-12-26T10:00:00Z') };
function shippedRows(x, name, file, tokens) {
  x.l.git('checkout', '-q', '-B', name, 'main');
  const tip = x.l.put(file, name);
  x.l.git('checkout', '-q', 'main');
  return [{ at: '2026-12-26T01:00:00Z', verb: 'join', state: 'joined', branch: name, tip, mergeCommit: tip,
    ...(tokens && { tokens: { [`/${name.replace('/', '-')}.jsonl`]: { input: tokens, output: 0, cacheWrite: 0, cacheRead: 0 } } }) },
  { at: '2026-12-26T02:00:00Z', verb: 'ship', state: 'shipped', branch: name, verdict: 'pass', testReceiptSha256: 'ab' }];
}

test('an item is measured only when its joins carry tokens, else it is shown as missing', (t) => {
  const x = lab(t);
  const m = verifiedFixes([...shippedRows(x, 'item/all', 'product/a.cs', 6), ...shippedRows(x, 'item/part', 'product/b.cs')],
    [], NIGHT, x.l.repo);
  assert.deepEqual([m.rateTokens, m.missing], [6, ['item/part']]);
  assert.match(m.perMillion.notMeasured, /1 of 2/);
});

test('fixes and tooling are counted apart and the fix rates count fixes only', (t) => {
  const x = lab(t);
  const m = verifiedFixes([...shippedRows(x, 'tool/t', 'tooling/t.txt', 1), ...shippedRows(x, 'item/f', 'product/a.cs', 9)],
    [], NIGHT, x.l.repo);
  assert.deepEqual(m.shipped, { fix: 1, cut: 0, 'tooling and tests': 1, unknown: 0 });
  assert.deepEqual([m.perHour, m.perMillion], [1 / 10, 1 / (10 / 1e6)]);
});

test('a pick with criteria missing is not sealed until its criteria are linked', (t) => {
  const x = lab(t);
  const send = (event, principal = 'writer-a') => x.run(['record', '--event', x.eventFile({ principal, ...event }, event.eventId)], principal);
  assert.equal(trackerHook('open', 'item/fee', { tip: TIP_A, owner: 'writer-a' }, x.env('writer-a')), 'recorded');
  assert.equal(x.L.item('item/fee').criteriaMissing, true);
  assert.match(x.run(['list', '--repo', x.l.repo]).stdout, /item\/fee .*criteria missing/);
  const seal = { eventId: 'evt-seal', tool: 'sealer', ref: 'item/fee', expectedStage: 'picked', expectedTip: null,
    stage: 'sealed', tip: TIP_A, receipt: x.L.rc({ author: 'writer-a' }) };
  assert.match(send(seal).stderr, /criteria missing/);
  assert.equal(x.L.item('item/fee').stage, 'picked');
  send({ eventId: 'evt-req', kind: 'subject', tool: 'register', id: 'req-1', stage: 'requirement', receipt: x.L.rc() });
  send({ eventId: 'evt-arch', kind: 'subject', tool: 'architecture', id: 'arch-1', stage: 'architecture', parent: 'req-1', receipt: x.L.rc() });
  send({ eventId: 'evt-design', kind: 'subject', tool: 'design-gate', id: 'design-1', stage: 'design-gated', parent: 'arch-1',
    receipt: x.L.rc({ verdict: 'PASS', reviewer: 'writer-a', author: 'architect-a' }) });
  const link = { eventId: 'evt-link', kind: 'link', tool: 'planner', ref: 'item/fee', expectedStage: 'picked', expectedTip: null,
    criteria: ['REQ-000001-01'], designs: ['design-1'] };
  send(link);
  const item = x.L.item('item/fee');
  assert.deepEqual([item.criteriaMissing, item.stage, item.tip, item.criteria], [false, 'picked', null, ['REQ-000001-01']]);
  assert.equal(send({ ...seal, eventId: 'evt-seal-2' }).stderr, '');
  assert.equal(x.L.item('item/fee').stage, 'sealed');
});

test('with ENFORCE ON a second writer is refused a held item, and is told who holds it', (t) => {
  const x = lab(t);
  trackerHook('open', 'tool/w', { tip: TIP_A, owner: 'writer-a' }, x.env('writer-a'));
  assert.equal(trackerGate('open', { name: 'tool/w', owner: 'pm' }, x.env('pm')), null, 'OFF only warns');
  x.enforce();
  assert.match(trackerGate('open', { name: 'Tool/W', owner: 'pm' }, x.env('pm')), /held by writer-a/);
  assert.equal(trackerGate('open', { name: 'tool/w', owner: 'writer-a' }, x.env('writer-a')), null);
  assert.equal(trackerGate('open', { name: 'tool/new', owner: 'pm' }, x.env('pm')), null);
  assert.equal(trackerHook('open', 'tool/w', { tip: TIP_A, owner: 'pm' }, x.env('pm')), 'refused');
  assert.equal(x.L.item('tool/w').owner, 'writer-a');
});
