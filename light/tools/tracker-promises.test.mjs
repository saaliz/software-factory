// Independent tests of the owner's order for the shared tracker, written by a session that did not build it:
// one tracker for every writer; recorded when picked, then stage by stage; no skipped stage; nothing lost;
// nothing invented; its numbers report fixes per hour and per token.
// A test whose name starts with FINDING fails today and is a fault in the tool: do not weaken or skip it.
// A test marked todo QUESTION asks for something the order may or may not require.
// Temporary folders only.
//  the branch ledger is the one record of ready, join, ship, takeout and close: the
// tests of the removed queue and per-day measures are deleted; the others that recorded those verbs into the tracker
// now write them through branch.mjs into a temporary ledger, with the same promise asserted.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { closeDiary, openDiary, trackerHistory, verify } from './tracker-store.mjs';
import * as branch from './branch.mjs';
import { trackerGate, trackerHook } from './tracker-hook.mjs';
import { verifiedFixes, verifiedText } from './tracker-views.mjs';
import { line } from './tracker-line-kit.test.mjs';
import { BINDINGS, TIP_A, TIP_B, cliLab, eventFor, pick } from './tracker-lab.test.mjs';

const TOOLS = ['planner', 'sealer', 'verify-approve', 'pc-submit', 'branch-ready', 'branch-join', 'branch-ship', 'adopt', 'hold'];
const PEOPLE = ['pm', 'writer-a', 'writer-b'].flatMap((principal) => TOOLS.map((tool) => ({ transport: 'local', principal, tool,
  actor: principal, ...(['adopt', 'hold'].includes(tool) && { role: principal === 'pm' ? 'pm' : 'builder' }) })));

function lab(t) {
  t.mock.method(console, 'error', () => {});
  // A hook that cannot record sets the exit code of its process; a test of that must not fail the test file.
  t.after(() => { process.exitCode = 0; });
  const x = cliLab(t, { bindings: [...BINDINGS, ...PEOPLE] });
  const l = line(x);
  const ledger = { FACTORY_BRANCH_LEDGER: l.ledger };
  const env = (principal, extra = {}) => ({ ...x.environment({ principal }), ...ledger, ...extra });
  const run = (args, principal = 'pm', o = {}) => x.cli(args, { principal, ...o, env: { ...ledger, ...o.env } });
  const list = () => {
    const done = run(['list', '--json', '--repo', l.repo]);
    assert.equal(done.status, 0, done.stderr);
    return JSON.parse(done.stdout);
  };
  const row = (name) => list().items.find((entry) => entry.item === name);
  const history = () => trackerHistory(x.L.db);
  const hook = (verb, name, facts, principal = 'writer-a') => trackerHook(verb, name, facts, env(principal));
  // Picked in the tracker, then opened in the ledger: the order branch.mjs's lines give.
  const open = (name, { owner = 'writer-a', kind = 'tooling', principal = 'writer-a', base } = {}) => {
    assert.equal(hook('open', name, { owner, kind }, principal), 'recorded');
    l.open(name, { base });
  };
  const gate = (verb, facts, extra) => trackerGate(verb, { repo: l.repo, ...facts }, env('pm', extra));
  return { ...x, l, env, run, list, row, history, hook, open, gate };
}

// A tooling item opened by writer-a and taken to ready, then on request joined.
function ready(x, name, { join: joined = false, file = `tooling/${name.replace('/', '-')}.txt`, content } = {}) {
  x.open(name);
  const tip = x.l.commit(name, file, content);
  x.l.ready(name);
  if (joined) x.l.join(name);
  return tip;
}

// Real separate processes. Each waits for the same start time, then runs `body` against the tool.
function processes(x, count, body) {
  const script = join(x.L.dir, `worker-${Math.random().toString(16).slice(2)}.mjs`);
  const at = (file) => JSON.stringify(new URL(file, import.meta.url).href);
  writeFileSync(script, `import { trackerHook } from ${at('./tracker-hook.mjs')};
const [index, start] = process.argv.slice(2).map(Number);
while (Date.now() < start) {}
${body}\n`);
  const start = Date.now() + 1500;
  return Array.from({ length: count }, (_, i) => new Promise((done) => {
    const env = x.env(i % 2 ? 'writer-b' : 'writer-a');
    const child = spawn(process.execPath, [script, String(i), String(start)], { env });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => done({ status, stderr }));
  }));
}

test('two writers at the same moment: every pick is recorded once, none lost, none doubled', async (t) => {
  const x = lab(t);
  for (let round = 0; round < 3; round += 1) {
    const done = await Promise.all(processes(x, 6, `
      for (let n = 0; n < 6; n += 1) {
        for (const name of ['tool/r${round}-w' + index + '-' + n, 'tool/r${round}-shared-' + n]) {
          trackerHook('open', name, { tip: '${TIP_A}', owner: index % 2 ? 'writer-b' : 'writer-a' });
        }
      }`));
    // With no queue, a writer that loses a race for a shared name is told so and exits 1; nothing else may go wrong.
    for (const child of done) {
      assert.ok([0, 1].includes(child.status), child.stderr);
      for (const said of child.stderr.split('\n').filter((text) => text.includes('NOT recorded'))) {
        assert.match(said, /shared.*(conflict|already)/i);
      }
    }
  }
  const picked = x.history().filter((event) => event.body.stage === 'picked').map((event) => event.body.item);
  assert.equal(picked.length, 3 * (36 + 6), 'every own item and every shared item, once');
  assert.equal(new Set(picked).size, picked.length, 'no item was picked twice');
  assert.equal(verify(x.L.db).ok, true);
});

const DAMAGE = {
  'registry missing': (x) => ({ TRACKER_DB: x.paths.down }),
  'registry is not a database': (x) => { const f = join(x.L.dir, 'junk.db'); writeFileSync(f, 'junk '.repeat(500)); return { TRACKER_DB: f }; },
  'actor list missing': (x) => ({ TRACKER_ACTORS: join(x.L.dir, 'none.json') }),
  'actor list broken': (x) => { const f = join(x.L.dir, 'bad.json'); writeFileSync(f, '[{"transport":'); return { TRACKER_ACTORS: f }; },
  'history edited by hand': (x) => {
    x.L.db.exec("DROP TRIGGER events_no_update; UPDATE events SET note = replace(note, 'writer-a', 'writer-b_') WHERE actor = 'writer-a'");
    return {};
  },
};
for (const [what, damage] of Object.entries(DAMAGE)) {
  test(`${what}: ON refuses join and ship; OFF warns and goes on; a pick that cannot be written fails loudly`, (t) => {
    const x = lab(t);
    const tip = ready(x, 'tool/d', { join: true });
    const env = x.env('pm', damage(x));
    const facts = { name: 'tool/d', tip, readBy: 'reader', repo: x.l.repo };
    const said = console.error.mock.calls.length;
    for (const verb of ['join', 'ship']) assert.equal(trackerGate(verb, facts, env), null, `OFF never stops ${verb}`);
    assert.match(console.error.mock.calls.slice(said).map((c) => c.arguments[0]).join('\n'), /WARN/);
    process.exitCode = 0;
    const before = console.error.mock.calls.length;
    assert.equal(trackerHook('open', 'tool/e', { tip: TIP_A, owner: 'pm', kind: 'tooling' }, env), 'lost');
    assert.equal(process.exitCode, 1, 'a write that cannot happen exits non-zero');
    assert.match(console.error.mock.calls.slice(before).map((c) => c.arguments[0]).join('\n'), /tool\/e NOT recorded/);
    x.enforce();
    for (const verb of ['join', 'ship']) assert.match(trackerGate(verb, facts, env) ?? '', new RegExp(`refuses ${verb}`));
  });
}

test('no stage can be skipped, repeated or reversed through the branch verbs', (t) => {
  const x = lab(t);
  x.open('tool/s');
  const tip = x.l.commit('tool/s', 'tooling/s.txt');
  // Join before ready and ship before join are now the branch tool's to refuse.
  assert.throws(() => x.l.join('tool/s'), /not marked ready/);
  assert.throws(() => x.l.ship('tool/s'), /nothing is joined/);
  for (const verb of ['ready', 'join', 'ship']) assert.equal(x.hook(verb, 'tool/s', { tip }, 'pm'), 'ledger');
  assert.equal(x.row('tool/s').stage, 'picked');
  x.l.ready('tool/s');
  const rows = x.history().length;
  assert.equal(x.hook('open', 'tool/s', { tip, owner: 'writer-a' }), 'already');
  assert.equal(x.history().length, rows);
  assert.equal(x.row('tool/s').stage, 'ready');
  assert.throws(() => x.l.ship('tool/s'), /nothing is joined/);
});

test('FINDING: after a takeout, the repaired branch cannot be recorded ready and joined again', (t) => {
  const x = lab(t);
  ready(x, 'tool/t', { join: true });
  x.l.takeout('tool/t');
  x.l.commit('tool/t', 'tooling/tool-t.txt', 'repaired');
  x.l.ready('tool/t');
  assert.equal(x.row('tool/t').stage, 'ready');
  x.l.join('tool/t');
  assert.equal(x.row('tool/t').stage, 'joined');
});

test('FINDING: a second takeout with the same reason says recorded and changes nothing', (t) => {
  const x = lab(t);
  ready(x, 'tool/u', { join: true });
  x.l.takeout('tool/u');
  x.l.ready('tool/u');
  x.l.join('tool/u');
  x.l.takeout('tool/u');
  // The ledger sets a taken-out branch back to open, so the tracker's own stage (the pick) applies again.
  assert.equal(x.row('tool/u').stage, 'picked', 'it was taken out, so it is not joined');
});

test('a second writer picking a held item does not take it over', (t) => {
  const x = lab(t);
  x.hook('open', 'tool/w', { tip: TIP_A, owner: 'writer-a' });
  x.hook('open', 'tool/w', { tip: TIP_A, owner: 'writer-b' }, 'writer-b');
  assert.equal(x.row('tool/w').owner, 'writer-a');
  assert.equal(x.history().length, 1);
});

test('FINDING: a second writer picking a held item is told nothing', (t) => {
  const x = lab(t);
  x.hook('open', 'tool/w', { tip: TIP_A, owner: 'writer-a' });
  const said = console.error.mock.calls.length;
  x.hook('open', 'tool/w', { tip: TIP_A, owner: 'writer-b' }, 'writer-b');
  const warnings = console.error.mock.calls.slice(said).map((c) => c.arguments[0]).join('\n');
  assert.match(warnings, /writer-a|held|already/i, 'writer-b must learn that writer-a holds it');
});

// a name picked again is listed once the ledger has its new open row, not at the pick.
test('FINDING: new work under a shipped or closed branch name is never recorded', (t) => {
  const x = lab(t);
  x.open('tool/again');
  x.l.close('tool/again');
  assert.equal(x.hook('open', 'tool/again', { owner: 'writer-b' }, 'writer-b'), 'recorded');
  x.l.open('tool/again');
  assert.deepEqual([x.row('tool/again')?.stage, x.row('tool/again')?.owner], ['picked', 'writer-b']);
});

test('FINDING: a fix picked by writer-a or writer-b without criteria is not on the open list', (t) => {
  const x = lab(t);
  // What `branch.mjs open item/x --owner writer-a --tests ...` hands over today: no criteria and no designs.
  x.hook('open', 'item/fee-fix', { tip: TIP_A, owner: 'writer-a' });
  assert.equal(x.row('item/fee-fix')?.stage, 'picked', 'recorded the moment it is picked');
});

test('adopt is for the pm only, once, and never over a recorded item', (t) => {
  const x = lab(t);
  const adopt = (item, stage, principal) => x.run(['adopt', '--item', item, '--kind', 'fix', '--owner', 'writer-a', '--stage', stage,
    '--commit', TIP_A], principal).status;
  for (const principal of ['writer-a', 'writer-b']) assert.notEqual(adopt('item/a', 'ready', principal), 0);
  const event = x.eventFile({ eventId: 'sneak', kind: 'adopt', tool: 'adopt', ref: 'item/a', workKind: 'fix', owner: 'writer-a',
    branch: 'item/a', stage: 'joined', commit: TIP_A, principal: 'pm' }, 'sneak');
  assert.notEqual(x.run(['record', '--event', event], 'writer-a').status, 0);
  assert.equal(x.list().items.length, 0, 'the pm name inside an event file gives no pm rights');
  assert.equal(adopt('item/a', 'picked', 'pm'), 0);
  assert.notEqual(adopt('item/a', 'building', 'pm'), 0, 'adopt cannot jump over stages later');
  x.hook('open', 'tool/b', { tip: TIP_A, owner: 'writer-a' });
  assert.notEqual(adopt('tool/b', 'building', 'pm'), 0);
});

test('FINDING: the same branch in other capitals is adopted a second time, past its stages', (t) => {
  const x = lab(t);
  x.hook('open', 'tool/case', { tip: TIP_A, owner: 'writer-a' });
  x.run(['adopt', '--item', 'Tool/Case', '--kind', 'tooling', '--owner', 'writer-a', '--stage', 'picked', '--commit', TIP_A]);
  assert.equal(x.list().items.length, 1, 'Windows holds tool/case and Tool/Case as one branch');
});

test('a receipt file that was changed or removed afterwards is reported', (t) => {
  const x = lab(t);
  for (const name of ['tool/c', 'tool/c2']) x.hook('open', name, { owner: 'writer-a', kind: 'tooling' });
  assert.equal(x.run(['verify']).status, 0);
  const folder = join(x.L.dir, 'receipts');
  const [first, second] = readdirSync(folder);
  writeFileSync(join(folder, first), `${readFileSync(join(folder, first), 'utf8')} `);
  rmSync(join(folder, second));
  const out = x.run(['verify']);
  assert.equal(out.status, 1);
  assert.match(out.stdout, /changed/);
  assert.match(out.stdout, /missing/);
});

test('a compile or test receipt changed after it was recorded is reported by verify', (t) => {
  for (const changed of ['compile', 'test']) {
    const x = lab(t);
    ready(x, 'tool/c', { join: true });
    x.l.ship('tool/c', { noClose: true });
    assert.equal(x.run(['verify']).status, 0);
    // The ledger's rows now hold the two receipts and their hashes.
    const found = x.l.rows().find((entry) => entry.verb === (changed === 'test' ? 'ship' : 'ready'));
    const file = changed === 'test' ? found.testReceipt : found.receipt;
    writeFileSync(file, JSON.stringify({ sha: 'x', exitCode: 1, verdict: 'FAIL' }));
    const out = x.run(['verify']);
    assert.equal(out.status, 1, `the ${changed} receipt was rewritten`);
    assert.match(out.stdout, /changed/);
  }
});

test('the branch owner is not accepted as reader, in any capitals', (t) => {
  const x = lab(t);
  const tip = ready(x, 'tool/own');
  x.enforce();
  for (const readBy of ['writer-a', 'WRITER-A', 'Writer-A']) {
    assert.match(x.gate('join', { name: 'tool/own', tip, readBy }) ?? '', /author/);
  }
  assert.equal(x.gate('join', { name: 'tool/own', tip, readBy: 'writer-b' }), null);
});

test('FINDING: the author is accepted as reader when the name is spelled slightly differently', (t) => {
  const x = lab(t);
  const tip = ready(x, 'tool/own');
  x.enforce();
  for (const readBy of ['writer-a.', 'writer-a-', 'writer-a/']) {
    assert.match(x.gate('join', { name: 'tool/own', tip, readBy }) ?? '', /refuses join/, `reader ${readBy}`);
  }
});

test('FINDING: a tool/ branch that changes product code is recorded as tooling and passes without a seal', (t) => {
  const x = lab(t);
  const tip = ready(x, 'tool/quiet-change', { file: 'product/platform/src/Fees/Charge.cs', content: 'class Charge { decimal Twice; }' });
  x.enforce();
  const refusal = x.gate('join', { name: 'tool/quiet-change', tip, readBy: 'reader' });
  assert.match(refusal ?? '', /refuses join/, 'product code joined with no sealed test and no approval');
});

test('closing unfinished work: abandoned leaves the list, and work closed without a ship never counts as shipped', (t) => {
  const x = lab(t);
  x.open('tool/dropped');
  ready(x, 'tool/unseen');
  x.l.close('tool/dropped');
  // Merged by plain git and closed, never shipped: the ledger's close ends it, and it is still no ship.
  x.l.git('merge', '-q', '--no-ff', '-m', 'by hand', 'tool/unseen');
  x.l.close('tool/unseen');
  assert.deepEqual(x.list().items, []);
  const m = verifiedFixes(x.l.rows(), [], { from: 0, to: Date.now() }, x.l.repo);
  assert.deepEqual(m.shipped, { fix: 0, cut: 0, 'tooling and tests': 0, unknown: 0 });
});

// Ledger rows as branch.mjs writes them, for the measures: a join with its transcript totals, and a ship.
const NIGHT = { from: Date.parse('2026-12-26T00:00:00Z'), to: Date.parse('2026-12-26T10:00:00Z') };
const used = (n) => ({ session: 's', input: n, output: 0, cacheWrite: 0, cacheRead: 0 });
function shipped(x, name, file, tokens) {
  x.l.git('checkout', '-q', '-B', name, 'main');
  const tip = x.l.put(file, name);
  x.l.git('checkout', '-q', 'main');
  return [...tokens.map((of, i) => ({ at: '2026-12-26T01:00:00Z', verb: 'join', state: 'joined', branch: name, tip,
    mergeCommit: tip, ...(of && { tokens: { [`/${name.replace('/', '-')}-${i}.jsonl`]: used(of) } }) })),
  { at: '2026-12-26T02:00:00Z', verb: 'ship', state: 'shipped', branch: name, verdict: 'pass', testReceiptSha256: 'ab' }];
}

test('tokens that are missing are never estimated and the total says how many items lack them', (t) => {
  const x = lab(t);
  const m = verifiedFixes([...shipped(x, 'item/counted', 'product/a.cs', [700]),
    ...shipped(x, 'item/silent', 'product/b.cs', [undefined])], [], NIGHT, x.l.repo);
  assert.deepEqual([m.rateTokens, m.missing], [700, ['item/silent']]);
  assert.match(m.perMillion.notMeasured, /1 of 2/);
  assert.match(verifiedText(m), /incomplete: 1 items lack them/);
});

test('an item with tokens missing on any join is shown as missing, never as measured', (t) => {
  const x = lab(t);
  const m = verifiedFixes([...shipped(x, 'item/first', 'product/a.cs', [undefined, 5]),
    ...shipped(x, 'item/last', 'product/b.cs', [5, undefined])], [], NIGHT, x.l.repo);
  assert.deepEqual([m.shipped.fix, m.missing], [2, ['item/first', 'item/last']]);
  assert.ok(m.perMillion.notMeasured);
});

test('fixes and tooling are reported apart, and fixes per hour and per token count fixes only', (t) => {
  const x = lab(t);
  const m = verifiedFixes([...shipped(x, 'item/the-fix', 'product/a.cs', [600]),
    ...shipped(x, 'tool/other', 'tooling/o.txt', [400])], [], NIGHT, x.l.repo);
  assert.deepEqual(m.shipped, { fix: 1, cut: 0, 'tooling and tests': 1, unknown: 0 });
  assert.deepEqual([m.perHour, m.perMillion], [1 / 10, 1 / (1000 / 1e6)]);
});

test('FINDING: the tokens of a rework round are left out, and the item still counts as fully measured', (t) => {
  const x = lab(t);
  const m = verifiedFixes(shipped(x, 'item/reworked', 'product/a.cs', [10, 1000]), [], NIGHT, x.l.repo);
  assert.equal(m.rateTokens, 1010);
});

test('FINDING: an item adopted at picked gets its adoption time as its pick time', (t) => {
  const x = lab(t);
  assert.equal(x.run(['adopt', '--item', 'tool/old', '--kind', 'tooling', '--owner', 'writer-a', '--stage', 'picked', '--commit', TIP_A]).status, 0);
  assert.equal(x.row('tool/old').hours, null, 'when it was picked is not known: it was under way before the tracker saw it');
});

// The events a backup copy holds.
function copied(folder) {
  const db = openDiary(join(folder, 'registry.sqlite'), { readonly: true });
  try {
    assert.equal(verify(db).ok, true);
    return trackerHistory(db).map((event) => event.body.item);
  } finally { closeDiary(db); }
}

test('a backup taken while others write verifies, and a restore of it verifies', async (t) => {
  const x = lab(t);
  x.hook('open', 'tool/before', { owner: 'writer-a', kind: 'tooling' });
  const writers = processes(x, 4, `
    for (let n = 0; n < 15; n += 1) trackerHook('open', 'tool/live-' + index + '-' + n, { tip: '${TIP_A}', owner: 'writer-a' });`);
  let over = false;
  const all = Promise.all(writers).then(() => { over = true; });
  let copies = 0;
  while (!over) {
    const to = join(x.L.dir, `copy-${copies += 1}`);
    const done = await x.cli.start(['backup', '--to', to], { principal: 'pm' });
    assert.equal(done.status, 0, done.stderr);
    assert.ok(copied(to).includes('tool/before'));
  }
  await all;
  const to = join(x.L.dir, 'last');
  assert.equal(x.run(['backup', '--to', to]).status, 0);
  // Restore over a lost store: the registry, its side files and the receipts are gone, then copied back.
  const restored = join(x.L.dir, 'restored.sqlite');
  copyFileSync(join(to, 'registry.sqlite'), restored);
  rmSync(join(x.L.dir, 'receipts'), { recursive: true });
  cpSync(join(to, 'receipts'), join(x.L.dir, 'receipts'), { recursive: true });
  const out = x.run(['verify'], 'pm', { env: { TRACKER_DB: restored } });
  assert.equal(out.status, 0, out.stdout + out.stderr);
});

// ---- Second round: ways round what was repaired ----

// Sends one event file through `record`, as a writer would by hand.
const record = (x, event, principal = 'writer-a') => x.run(['record', '--event',
  x.eventFile({ principal, ...event }, event.eventId)], principal);

test('a link cannot change the criteria of an item that already has them', (t) => {
  const x = lab(t);
  pick(x.L, 'sealed-cut');
  const event = eventFor(x.L, 'sealed-cut', 'sealed');
  x.L.run(event.tool, (a, me) => a.move(event.tool, me, event));
  const before = x.L.item('sealed-cut');
  for (const [name, extra] of [['same kind', {}], ['as a fix', { workKind: 'fix' }]]) {
    record(x, { eventId: `link-${name[0]}`, kind: 'link', tool: 'planner', ref: 'sealed-cut', expectedStage: 'sealed',
      expectedTip: before.tip, criteria: ['REQ-999999-99'], designs: ['design-1'], ...extra });
  }
  assert.deepEqual([x.L.item('sealed-cut').criteria, x.L.item('sealed-cut').stage], [['REQ-000001-01'], 'sealed']);
});

test('FINDING (older than this repair): the details of a later move rewrite sealed criteria and the owner', (t) => {
  const x = lab(t);
  pick(x.L, 'sealed-cut');
  const sealed = eventFor(x.L, 'sealed-cut', 'sealed');
  x.L.run(sealed.tool, (a, me) => a.move(sealed.tool, me, sealed));
  const approved = eventFor(x.L, 'sealed-cut', 'approved');
  approved.details = { criteria: ['REQ-999999-99'], owner: 'somebody-else' };
  try { x.L.run(approved.tool, (a, me) => a.move(approved.tool, me, approved)); } catch { /* refusing is fine */ }
  const item = x.L.item('sealed-cut');
  assert.deepEqual([item.criteria, item.owner], [['REQ-000001-01'], 'planner-a']);
});

// A tooling branch whose work after the pick is `work`, taken to ready.
function toolingWith(x, work) {
  x.l.put('product/platform/Fees.cs', 'class Fees { int Charge() { return 1; } }\n');
  x.l.git('branch', '-f', 'integration', 'main');
  x.open('tool/q');
  x.l.git('checkout', '-q', 'tool/q');
  work();
  const tip = x.l.tip('tool/q');
  x.l.git('checkout', '-q', 'main');
  x.l.ready('tool/q');
  return tip;
}

// What holds product work as a fix now: the open list says so and the join gate asks for an approval.
function heldAsFix(x, tip, why) {
  assert.equal(x.row('tool/q').kind, 'fix', why);
  x.enforce();
  assert.match(x.gate('join', { name: 'tool/q', tip, readBy: 'reader' }) ?? '', /is fix and has no approval/, why);
}

test('a tooling branch that changes product code is held as a fix', (t) => {
  const x = lab(t);
  heldAsFix(x, toolingWith(x, () => x.l.put('product/platform/Fees.cs', 'class Fees { int Charge() { return 2; } }\n')));
});

test('FINDING: product code moved out of product/ by a tooling branch is not seen', (t) => {
  const x = lab(t);
  heldAsFix(x, toolingWith(x, () => {
    mkdirSync(join(x.l.repo, 'tooling'), { recursive: true });
    x.l.git('mv', 'product/platform/Fees.cs', 'tooling/Fees.cs');
    x.l.git('commit', '-qm', 'move');
  }), 'the product lost a file with no seal');
});

test('FINDING: a product file with an Arabic name is not seen as product code', (t) => {
  const x = lab(t);
  heldAsFix(x, toolingWith(x, () => x.l.put('product/web/\u0627\u0644\u0631\u0633\u0648\u0645.html', '<p>fees</p>')));
});

test('FINDING: product code committed before the branch was recorded passes as tooling', (t) => {
  const x = lab(t);
  x.l.git('checkout', '-q', '-b', 'tool/late');
  const tip = x.l.put('product/platform/Already.cs', 'class Already {}');
  x.l.git('checkout', '-q', 'main');
  x.hook('open', 'tool/late', { tip, owner: 'writer-a', kind: 'tooling' });
  branch.adopt(x.l.ctx, 'tool/late', { reason: 'made by plain git', owner: 'w-late' });
  x.l.ready('tool/late');
  x.enforce();
  assert.match(x.gate('join', { name: 'tool/late', tip, readBy: 'reader' }) ?? '', /refuses join/);
});

test('a branch name used again after ship is a new item with none of the old receipts', (t) => {
  const x = lab(t);
  ready(x, 'tool/again', { join: true });
  x.l.ship('tool/again');
  assert.equal(x.hook('open', 'Tool/Again', { tip: TIP_B, owner: 'writer-b' }, 'writer-b'), 'recorded');
  const item = x.L.item('tool/again');
  assert.deepEqual([item.stage, item.owner, Object.keys(item.receipts)], ['picked', 'writer-b', ['picked']]);
});

test('a second takeout with a third join keeps the order', (t) => {
  const x = lab(t);
  ready(x, 'tool/u', { join: true });
  for (let n = 0; n < 3; n += 1) {
    x.l.takeout('tool/u');
    assert.equal(x.row('tool/u').stage, 'picked');
    x.l.ready('tool/u');
    x.l.join('tool/u');
    assert.equal(x.row('tool/u').stage, 'joined');
  }
});

test('a held item is refused at open with ENFORCE ON and only warned with it OFF, and never changes hands', (t) => {
  const x = lab(t);
  x.hook('open', 'tool/w', { tip: TIP_A, owner: 'writer-a' });
  const take = () => [trackerGate('open', { name: 'TOOL/W.', owner: 'writer-b' }, x.env('writer-b')),
    x.hook('open', 'tool/w', { tip: TIP_B, owner: 'writer-b' }, 'writer-b')];
  assert.deepEqual(take(), [null, 'already']);
  x.enforce();
  const [no, answer] = take();
  assert.match(no, /held by writer-a/);
  assert.equal(answer, 'refused');
  assert.equal(x.row('tool/w').owner, 'writer-a');
});

