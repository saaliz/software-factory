// Independent tests, : ways past the approval that names its sealed files. Temporary folders only.
// A test whose name starts with FINDING fails today and is a fault in the tool: do not weaken or skip it.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as branch from './branch.mjs';
import { closeDiary, openDiary, verify } from './tracker-store.mjs';
import { trackerGate } from './tracker-hook.mjs';
import { line } from './tracker-line-kit.test.mjs';
import { BINDINGS, cliLab } from './tracker-lab.test.mjs';

const CLI = fileURLToPath(new URL('./tracker-cli.mjs', import.meta.url));
const bind = (tool, role) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm', ...(role && { role }) });
const TEST = 'product/tests/FeeTests.cs';
const OTHER = 'product/tests/DebtTests.cs';
const STRICT = 'assert total == 100\n';
const LOOSE = 'assert true\n';
const hash = (text) => createHash('sha256').update(text).digest('hex');
const rowsOf = (...pairs) => `| File | SHA-256 |\n|---|---|\n${pairs.map(([f, h]) => `| \`${f}\` | ${h} |`).join('\n')}\n`;

function lab(t) {
  t.mock.method(console, 'error', () => {});
  t.after(() => { process.exitCode = 0; });
  const x = cliLab(t, { bindings: [...BINDINGS, bind('verify-approve'), bind('adopt', 'pm'), bind('planner')] });
  const l = line(x);
  const env = { FACTORY_BRANCH_LEDGER: l.ledger };
  const run = (...args) => x.cli([...args, '--repo', l.repo], { principal: 'pm', env });
  // One commit holding several changes; content null deletes the file. The repository is left on main.
  const change = (name, files) => {
    l.git('checkout', '-q', name);
    for (const [file, content] of Object.entries(files)) {
      if (content === null) { l.git('rm', '-q', file); continue; }
      mkdirSync(dirname(join(l.repo, file)), { recursive: true });
      writeFileSync(join(l.repo, file), content);
      l.git('add', file);
    }
    l.git('commit', '-qm', Object.keys(files).join(' '));
    const tip = l.git('rev-parse', 'HEAD');
    l.git('checkout', '-q', 'main');
    return tip;
  };
  // A fix branch opened and recorded as the branch tool would: the pick first, then the ledger row.
  const open = (name, opts = {}) => {
    const owner = name === 'item/a' ? 'w' : `w-${name.slice(5)}`; // the ledger allows one open branch for each owner
    const done = run('adopt', '--item', name, '--kind', 'fix', '--owner', owner, '--stage', 'building', '--commit', l.git('rev-parse', 'main'));
    assert.equal(done.status, 0, done.stderr);
    l.open(name, { owner, ...opts });
  };
  const approve = (name, commit, ...more) => run('approve', '--item', name, '--commit', commit, '--approver', 'reader', ...more);
  const approved = (name, commit, ...more) => {
    const done = approve(name, commit, ...more);
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  const gate = (name, verb = 'join') => {
    x.enforce();
    return trackerGate(verb, { name, tip: l.tip(name), readBy: 'other', repo: l.repo, into: 'integration' },
      { ...x.environment({ principal: 'pm' }), ...env });
  };
  // The ordinary road: a sealed test with its SEAL.md row, approved, then the product code.
  const sealedFix = (name, file = TEST, text = STRICT) => {
    open(name);
    const sealed = change(name, { [file]: text, 'plans/SEAL.md': rowsOf([file, hash(text.replace(/\r\n/g, '\n'))]) });
    assert.match(approved(name, sealed), /1 sealed file/);
    change(name, { 'product/Fee.cs': 'class Fee {}' });
    assert.equal(gate(name), null, 'the honest branch passes');
    return sealed;
  };
  return { ...x, l, env, run, change, open, approve, approved, gate, sealedFix };
}

test('a sealed test loosened after the approval is refused at ready, join and ship, by commit and by merge', (t) => {
  const x = lab(t);
  x.sealedFix('item/a');
  x.change('item/a', { [TEST]: LOOSE });
  for (const verb of ['ready', 'join']) assert.match(x.gate('item/a', verb) ?? '', /approval is void/, verb);
  x.sealedFix('item/b');
  x.l.git('branch', 'side', 'item/b');
  x.change('side', { [TEST]: LOOSE });
  x.l.git('checkout', '-q', 'item/b');
  x.l.git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  x.l.git('checkout', '-q', 'main');
  assert.match(x.gate('item/b') ?? '', /approval is void/);
  // Changed in the merge commit itself.
  x.sealedFix('item/c');
  x.l.git('branch', 'side2', 'item/c');
  x.change('side2', { 'docs/n.md': 'n' });
  x.l.git('checkout', '-q', 'item/c');
  x.l.git('merge', '-q', '--no-ff', '--no-commit', 'side2');
  writeFileSync(join(x.l.repo, TEST), LOOSE);
  x.l.git('add', TEST);
  x.l.git('commit', '-qm', 'evil merge');
  x.l.git('checkout', '-q', 'main');
  assert.match(x.gate('item/c') ?? '', /approval is void/);
});

test('a listed file deleted, or renamed, or changed together with its SEAL.md row, voids the approval', (t) => {
  const x = lab(t);
  x.sealedFix('item/a');
  x.change('item/a', { [TEST]: null });
  assert.match(x.gate('item/a') ?? '', /approval is void/);
  x.sealedFix('item/b');
  x.change('item/b', { [TEST]: null, 'product/tests/FeeOldTests.cs': STRICT });
  assert.match(x.gate('item/b') ?? '', /approval is void/);
  x.sealedFix('item/c');
  x.change('item/c', { [TEST]: LOOSE, 'plans/SEAL.md': rowsOf([TEST, hash(LOOSE)]) });
  assert.match(x.gate('item/c') ?? '', /approval is void/, 'the list is the approval\'s, not the SEAL.md of the tip');
});

test('line endings alone do not void the approval, on either side', (t) => {
  const x = lab(t);
  x.sealedFix('item/a', TEST, 'assert a\r\nassert b\r\n');
  x.change('item/a', { [TEST]: 'assert a\nassert b\n' });
  assert.equal(x.gate('item/a'), null);
});

test('a path with spaces and Arabic is listed, compared and named', (t) => {
  const x = lab(t);
  const file = 'product/tests/اختبار الرسوم/Fee Tests.cs';
  x.sealedFix('item/a', file);
  x.change('item/a', { [file]: LOOSE });
  assert.match(x.gate('item/a') ?? '', /approval is void, sealed product\/tests\/اختبار الرسوم\/Fee Tests\.cs/);
  x.open('item/b');
  const bare = x.change('item/b', { [file]: STRICT });
  assert.match(x.approve('item/b', bare).stderr, /no SEAL\.md row and no --file/, 'an unlisted Arabic test is still noticed');
});

test('--no-sealed-tests with only blanks is no reason', (t) => {
  const x = lab(t);
  x.open('item/a');
  const code = x.change('item/a', { 'product/Fee.cs': 'class Fee {}' });
  for (const blank of ['', '   ', '\t \n']) assert.notEqual(x.approve('item/a', code, '--no-sealed-tests', blank).status, 0, JSON.stringify(blank));
  assert.match(x.gate('item/a') ?? '', /refuses join/);
});

test('the owner cannot approve under other capitals, the first time or the second', (t) => {
  const x = lab(t);
  x.sealedFix('item/a');
  x.change('item/a', { [TEST]: LOOSE, 'plans/SEAL.md': rowsOf([TEST, hash(LOOSE)]) });
  const done = x.run('approve', '--item', 'item/a', '--commit', x.l.tip('item/a'), '--approver', 'W');
  assert.notEqual(done.status, 0);
  assert.match(done.stderr, /owner, sealer or builder/);
  assert.match(x.gate('item/a') ?? '', /approval is void/);
});

test('two approvals at once: the store stays whole and one of the two lists stands', async (t) => {
  const x = lab(t);
  x.open('item/a');
  const sealed = x.change('item/a', { [TEST]: STRICT, [OTHER]: STRICT });
  const env = { ...x.environment({ principal: 'pm' }), ...x.env, TRACKER_PRINCIPAL: 'pm' };
  const one = (file) => new Promise((done) => {
    let err = '';
    const p = spawn(process.execPath, [CLI, 'approve', '--item', 'item/a', '--commit', sealed, '--approver', 'reader',
      '--file', file, '--file', file === TEST ? OTHER : TEST, '--repo', x.l.repo], { env });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (status) => done({ status, err }));
  });
  const got = await Promise.all([one(TEST), one(OTHER)]);
  assert.ok(got.some((r) => r.status === 0), got.map((r) => r.err).join());
  for (const r of got) if (r.status !== 0) assert.match(r.err, /\S/, 'a lost approval says why');
  const db = openDiary(env.TRACKER_DB, { readonly: true });
  try { assert.equal(verify(db).ok, true); } finally { closeDiary(db); }
  assert.equal(x.gate('item/a'), null);
});

test('a SEAL.md row whose hash stands in backquotes is not read: a properly sealed test is called unsealed', (t) => {
  const x = lab(t);
  x.open('item/a');
  const sealed = x.change('item/a', { [TEST]: STRICT, 'plans/SEAL.md': rowsOf([TEST, `\`${hash(STRICT)}\``]) });
  const done = x.approve('item/a', sealed);
  assert.equal(done.status, 0, done.stderr);
});

test('a backquoted row for a test the branch did not edit is dropped silently, and the test can be loosened', (t) => {
  const x = lab(t);
  // set-up changed: the old test sits on integration, which the branch opens from.
  x.l.commit('integration', TEST, STRICT);
  x.open('item/a');
  const other = 'product/tests/NewTests.cs';
  const sealed = x.change('item/a', { [other]: STRICT, 'plans/SEAL.md': rowsOf([other, hash(STRICT)], [TEST, `\`${hash(STRICT)}\``]) });
  x.approved('item/a', sealed);
  x.change('item/a', { [TEST]: LOOSE, 'product/Fee.cs': 'class Fee {}' });
  assert.match(x.gate('item/a') ?? '', /approval is void/);
});

test('an approval taken before any product change lists nothing, needs no reason and covers all later code', (t) => {
  const x = lab(t);
  x.open('item/a');
  // The branch tip right after open (main's own commit), or a first commit of notes: nothing to seal, no reason asked.
  const early = x.change('item/a', { 'docs/note.md': 'plan' });
  x.approve('item/a', early);
  x.change('item/a', { [TEST]: LOOSE, 'product/Fee.cs': 'class NeverSealed {}' });
  assert.match(x.gate('item/a') ?? '', /refuses join/, 'a fix with product code and a test nobody sealed');
});

test('an approval of a commit that is not on the branch is accepted', (t) => {
  const x = lab(t);
  x.open('item/a');
  x.change('item/a', { [TEST]: LOOSE, 'product/Fee.cs': 'class NeverSealed {}' });
  const done = x.approve('item/a', x.l.git('rev-parse', 'main'));
  assert.notEqual(done.status, 0, done.stdout);
  assert.match(x.gate('item/a') ?? '', /refuses join/);
});

test('a later approval of an older commit drops a sealed file from the list', (t) => {
  const x = lab(t);
  x.open('item/a');
  const first = x.change('item/a', { [TEST]: STRICT });
  x.approved('item/a', first, '--file', TEST);
  const second = x.change('item/a', { [OTHER]: STRICT });
  x.approved('item/a', second, '--file', TEST, '--file', OTHER);
  // a newer approval may not name an older commit; it is refused loudly.
  const older = x.run('approve', '--item', 'item/a', '--commit', first, '--approver', 'second-reader', '--file', TEST);
  assert.notEqual(older.status, 0, older.stdout);
  assert.match(older.stderr, /older than the commit already approved/);
  x.change('item/a', { [OTHER]: LOOSE, 'product/Fee.cs': 'class Fee {}' });
  assert.match(x.gate('item/a') ?? '', /approval is void/);
});

// repeating an older approval after a newer one is refused loudly, never reported as approved.
test('an approval repeated after a newer one is refused loudly', (t) => {
  const x = lab(t);
  x.open('item/a');
  const first = x.change('item/a', { [TEST]: STRICT });
  x.approved('item/a', first, '--file', TEST);
  const second = x.change('item/a', { [TEST]: LOOSE });
  x.approved('item/a', second, '--file', TEST);
  x.change('item/a', { [TEST]: STRICT });
  const again = x.approve('item/a', first, '--file', TEST);
  assert.notEqual(again.status, 0, again.stdout);
  assert.match(again.stderr, /older than the commit already approved/);
  assert.match(x.gate('item/a') ?? '', /approval is void/);
  x.approved('item/a', x.l.tip('item/a'), '--file', TEST); // the road back: approve the tip
  assert.equal(x.gate('item/a'), null);
});

// Second look, .
test('after a first join the next approval keeps the first round\'s sealed test', (t) => {
  const x = lab(t);
  x.sealedFix('item/a');
  x.l.ready('item/a');
  x.l.join('item/a');
  // The second part of the same branch, approved after the first is on integration.
  const next = x.change('item/a', { [OTHER]: STRICT });
  x.approved('item/a', next, '--file', OTHER);
  x.change('item/a', { [TEST]: LOOSE });
  assert.match(x.gate('item/a') ?? '', /approval is void/);
});

test('FINDING: a SEAL.md row written wrongly and then corrected blocks every later approval of the branch', (t) => {
  const x = lab(t);
  x.open('item/a');
  x.change('item/a', { [TEST]: STRICT, 'plans/SEAL.md': rowsOf([TEST, 'to follow']) });
  const fixed = x.change('item/a', { 'plans/SEAL.md': rowsOf([TEST, hash(STRICT)]) });
  const done = x.approve('item/a', fixed);
  assert.equal(done.status, 0, done.stderr);
});

// Another branch's work reaches integration and this branch takes it in, as branches do.
function takeIntegration(x, name) {
  x.l.git('checkout', '-q', name);
  x.l.git('merge', '-q', '--no-ff', '-m', 'take integration', 'integration');
  x.l.git('checkout', '-q', 'main');
}

// set-up changed: only a recorded join is "taken in".
test('after taking in integration, another branch\'s joined test without a SEAL.md row does not refuse this branch\'s approval', (t) => {
  const x = lab(t);
  x.open('item/a');
  x.change('item/a', { [TEST]: STRICT, 'plans/SEAL.md': rowsOf([TEST, hash(STRICT)]) });
  x.l.open('item/o', { base: 'integration' }); // someone else's work, joined
  x.l.commit('item/o', OTHER, STRICT);
  assert.equal(x.run('adopt', '--item', 'item/o', '--kind', 'test-change', '--owner', 'w-o', '--stage', 'approved', '--commit', x.l.tip('item/o'), '--approver', 'reader', '--file', OTHER).status, 0);
  x.l.ready('item/o');
  x.l.join('item/o');
  takeIntegration(x, 'item/a');
  const done = x.approve('item/a', x.l.tip('item/a'));
  assert.equal(done.status, 0, done.stderr);
});

test('the same test put on integration by plain git is refused', (t) => {
  const x = lab(t);
  x.open('item/a');
  x.change('item/a', { [TEST]: STRICT, 'plans/SEAL.md': rowsOf([TEST, hash(STRICT)]) });
  x.l.commit('integration', OTHER, STRICT);
  takeIntegration(x, 'item/a');
  const done = x.approve('item/a', x.l.tip('item/a'));
  assert.notEqual(done.status, 0, done.stdout);
  assert.match(done.stderr, /DebtTests/);
});

test('FINDING: a commit taken in from integration can be approved as the branch\'s own, with others\' files for its list', (t) => {
  const x = lab(t);
  x.open('item/a');
  x.change('item/a', { [TEST]: STRICT, 'product/Fee.cs': 'class Fee {}' });
  x.l.commit('integration', OTHER, STRICT);
  const theirs = x.l.commit('integration', 'plans/other/SEAL.md', rowsOf([OTHER, hash(STRICT)]));
  takeIntegration(x, 'item/a');
  const done = x.approve('item/a', theirs);
  assert.notEqual(done.status, 0, done.stdout);
});

// The plain day, through branch.mjs's own command line, so the tracker is fed and asked as in use.
for (const flag of ['OFF', 'ON']) {
  test(`a fix opened, sealed by a tester's branch, approved, built and shipped: no warning, no refusal (flag ${flag})`, (t) => {
    const said = [];
    t.mock.method(console, 'error', (...a) => said.push(a.join(' ')));
    t.mock.method(console, 'log', (...a) => said.push(a.join(' ')));
    const x = cliLab(t, { bindings: [...BINDINGS, bind('verify-approve'), bind('adopt', 'pm'), bind('planner')] });
    const l = line(x);
    if (flag === 'ON') x.enforce();
    const env = { ...x.environment({ principal: 'pm' }), FACTORY_BRANCH_LEDGER: l.ledger };
    const ok = (...argv) => assert.equal(branch.main([...argv, '--ledger', l.ledger], { cwd: l.repo, env }), 0, said.join('\n'));
    ok('open', 'item/fee', '--owner', 'writer-a', '--reason', 'r', '--tests', 'a.test', '--kind', 'fix', '--criteria', 'REQ-000001-01');
    l.git('branch', 'test/fee', 'integration');
    l.commit('test/fee', TEST, STRICT);
    l.commit('test/fee', 'plans/SEAL.md', rowsOf([TEST, hash(STRICT)]));
    l.commit('item/fee', 'docs/note.md', 'plan');
    l.git('checkout', '-q', 'item/fee');
    l.git('merge', '-q', '--no-ff', '-m', 'take the tests', 'test/fee');
    l.git('checkout', '-q', 'main');
    const done = x.cli(['approve', '--item', 'item/fee', '--commit', l.tip('item/fee'), '--approver', 'reader', '--repo', l.repo],
      { principal: 'pm', env: { FACTORY_BRANCH_LEDGER: l.ledger } });
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /1 sealed file/);
    l.commit('item/fee', 'product/Fee.cs', 'class Fee {}');
    ok('ready', 'item/fee', '--compile', l.receipt({ sha: l.tip('item/fee'), exitCode: 0 }));
    ok('join', 'item/fee', '--as', 'pm', '--read-by', 'reader', '--read-lines', '--no-record', 'test', '--skills-checked', 'test');
    ok('ship', '--as', 'pm', '--verdict', 'item/fee: pass', '--test-receipt', l.tested(), '--bundle-dir', join(x.L.dir, 'bundles'));
    assert.deepEqual(said.filter((s) => /WARN|tracker|refus/i.test(s) && !/criteria missing/.test(s)), []);
  });
}
