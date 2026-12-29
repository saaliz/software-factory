// Independent tests of "an approval lists only the branch's own commits": ways to have a changed
// sealed test approved without it being on the list, each with its smallest good neighbour. Throwaway repositories,
// ledger and tracker only. A red test under "way round" is a finding.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { line } from './tracker-line-kit.test.mjs';
import { BINDINGS, cliLab } from './tracker-lab.test.mjs';

const bind = (tool, role) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm', ...(role && { role }) });
const T = 'product/tests/FeeTests.cs';
const SEAL = 'plans/SEAL.md';
const STRICT = 'assert strict;\n';
const WEAK = 'assert true;\n';
const hash = (text) => createHash('sha256').update(text).digest('hex');
const row = (file, text) => `| \`${file}\` | ${hash(text)} |\n`;
const ROWS = (text) => `| File | SHA-256 |\n|---|---|\n${row(T, text)}`;

// main and integration hold one sealed test; item/x is opened from them.
function lab(t, atStart = {}) {
  const x = cliLab(t, { bindings: [...BINDINGS, bind('verify-approve'), bind('adopt', 'pm'), bind('planner')] });
  const l = line(x);
  const env = { FACTORY_BRANCH_LEDGER: l.ledger };
  const run = (...args) => x.cli([...args, '--repo', l.repo], { principal: 'pm', env });
  const write = (files) => {
    for (const [file, text] of Object.entries(files)) {
      if (text === null) { rmSync(join(l.repo, file)); continue; }
      mkdirSync(dirname(join(l.repo, file)), { recursive: true });
      writeFileSync(join(l.repo, file), text);
    }
    l.git('add', '-A');
  };
  const on = (name, files, message = name) => {
    l.git('checkout', '-q', name);
    write(files);
    l.git('commit', '-qm', message);
    const made = l.git('rev-parse', 'HEAD');
    l.git('checkout', '-q', 'main');
    return made;
  };
  on('main', { [T]: STRICT, [SEAL]: ROWS(STRICT), ...atStart });
  l.git('branch', '-f', 'integration', 'main');
  l.open('item/x', { base: 'integration' });
  // A merge into `into`; `files` are what the merge commit itself writes, over whatever git made.
  const merge = (into, from, files = {}) => {
    l.git('checkout', '-q', into);
    l.git('merge', '-q', '--no-ff', '--no-commit', '-X', 'theirs', from);
    write(files);
    l.git('commit', '-qm', `merge ${from}`);
    l.git('checkout', '-q', 'main');
  };
  const side = (name, files, from = 'integration') => { l.git('branch', name, from); return on(name, files); };
  const own = (files = { 'product/Fee.cs': `class Fee${Math.random()} {}\n` }) => on('item/x', files);
  let adopted = false;
  const approve = () => {
    const tip = l.tip('item/x');
    if (!adopted) { assert.equal(run('adopt', '--item', 'item/x', '--kind', 'fix', '--owner', 'w', '--stage', 'building', '--commit', tip).status, 0); adopted = true; }
    return run('approve', '--item', 'item/x', '--commit', tip, '--approver', 'reader', '--no-sealed-tests', 'no behaviour changes');
  };
  return { l, on, merge, side, own, approve, run };
}
const refused = (r, name = 'FeeTests') => {
  assert.notEqual(r.status, 0, `approved: ${r.stdout}`);
  assert.ok(r.stderr.includes(name), r.stderr);
};
const approved = (r, listed) => {
  assert.equal(r.status, 0, r.stderr);
  if (listed !== undefined) assert.match(r.stdout, listed ? new RegExp(`${listed} sealed file`) : /no sealed files/);
};
/** Another's honest change of the sealed test, resealed, ready and joined. */
function joinedByAnother(x, text = 'assert stricter;\n') {
  x.l.open('item/o', { base: 'integration' });
  x.on('item/o', { [T]: text, [SEAL]: ROWS(text) });
  assert.equal(x.run('adopt', '--item', 'item/o', '--kind', 'fix', '--owner', 'o', '--stage', 'approved', '--commit', x.l.tip('item/o'), '--approver', 'reader').status, 0);
  x.l.ready('item/o');
  x.l.join('item/o');
}

// ---- merges

test('way round: a merge commit that itself changes a sealed test', (t) => {
  const x = lab(t);
  joinedByAnother(x);
  x.own();
  x.merge('item/x', 'integration', { [T]: WEAK });
  refused(x.approve());
});

test('good: a merge that takes the line as it is lists nothing of the line\'s', (t) => {
  const x = lab(t);
  joinedByAnother(x);
  x.own();
  x.merge('item/x', 'integration');
  approved(x.approve(), 0);
});

test('way round: a merge that keeps the older, weaker side of a sealed test the line made stricter', (t) => {
  const x = lab(t);
  joinedByAnother(x);
  x.own();
  x.merge('item/x', 'integration', { [T]: STRICT, [SEAL]: ROWS(STRICT) });
  refused(x.approve());
});

test('a sealed test taken in and then weakened by an own commit is refused; resealed, it is on the list', (t) => {
  const x = lab(t);
  joinedByAnother(x);
  x.merge('item/x', 'integration');
  x.own({ [T]: WEAK });
  refused(x.approve());
  x.own({ [SEAL]: ROWS(WEAK) });
  approved(x.approve(), 1);
});

// ---- what counts as taken in

test('way round: work put on the line without a join, then taken in', (t) => {
  const x = lab(t);
  x.side('quiet', { [T]: WEAK });
  x.merge('integration', 'quiet');
  x.own();
  x.merge('item/x', 'integration');
  refused(x.approve());
});

test('good: the same taking in, of work the line got by a join, is approved', (t) => {
  const x = lab(t);
  joinedByAnother(x, WEAK);
  x.own();
  x.merge('item/x', 'integration');
  approved(x.approve(), 0);
});

test('way round: own commit merged into the line by plain git and the branch fast-forwarded onto that merge', (t) => {
  const x = lab(t);
  x.own({ [T]: WEAK });
  x.merge('integration', 'item/x');
  x.l.git('branch', '-f', 'item/x', 'integration');
  x.own();
  refused(x.approve());
});

test('good: a branch fast-forwarded onto the line before its own work lists only that work', (t) => {
  const x = lab(t);
  joinedByAnother(x);
  x.l.git('branch', '-f', 'item/x', 'integration');
  x.own({ [T]: WEAK, [SEAL]: ROWS(WEAK) });
  approved(x.approve(), 1);
});

test('the line fast-forwarded onto the branch does not make own work somebody else\'s', (t) => {
  const x = lab(t);
  x.own({ [T]: WEAK });
  x.l.git('branch', '-f', 'integration', 'item/x');
  x.own();
  refused(x.approve());
});

test('a rebase keeps own work own', (t) => {
  const x = lab(t);
  x.own({ [T]: WEAK });
  x.on('integration', { 'notes/n.md': 'n' });
  x.l.git('rebase', '-q', 'integration', 'item/x');
  x.l.git('checkout', '-q', 'main');
  refused(x.approve());
});

for (const [how, take] of [['cherry-picked', (x) => x.l.git('cherry-pick', 'theirs')], ['squashed in', (x) => { x.l.git('merge', '-q', '--squash', 'theirs'); x.l.git('commit', '-qm', 'squash'); }]]) {
  test(`another's weakening ${how} is this branch's own and is refused; with its reseal it is listed`, (t) => {
    const x = lab(t);
    x.side('theirs', { [T]: WEAK });
    x.l.git('checkout', '-q', 'item/x');
    take(x);
    x.l.git('checkout', '-q', 'main');
    refused(x.approve());
    x.own({ [SEAL]: ROWS(WEAK) });
    approved(x.approve(), 1);
  });
}

test('with the line named wrongly by the ledger\'s last join, or not there, a weakened own test is still refused', (t) => {
  const x = lab(t);
  x.l.git('branch', 'other-line', 'integration');
  x.l.open('item/o', { base: 'integration' });
  x.on('item/o', { 'notes/o.md': 'o' });
  x.l.ready('item/o');
  x.l.join('item/o', 'reader', { into: 'other-line' });
  x.own({ [T]: WEAK });
  refused(x.approve());
  x.l.git('branch', '-D', 'other-line');
  refused(x.approve());
});

// ---- unreadable rows

const BAD = `| ${T} | not-a-hash |\n`;
test('an unreadable row moved to another SEAL file still refuses; corrected, it no longer does', (t) => {
  const x = lab(t);
  x.own({ 'plans/a/SEAL.md': BAD });
  x.own({ 'plans/a/SEAL.md': null, 'plans/b/SEAL.md': BAD });
  refused(x.approve(), 'cannot be read');
  x.own({ 'plans/b/SEAL.md': row(T, STRICT) });
  approved(x.approve(), 1);
});

test('way round: an unreadable row moved to another SEAL file by a merge commit', (t) => {
  const x = lab(t);
  x.own({ 'plans/a/SEAL.md': BAD });
  joinedByAnother(x, STRICT + '\n');
  x.merge('item/x', 'integration', { 'plans/a/SEAL.md': null, 'plans/b/SEAL.md': BAD });
  refused(x.approve(), 'cannot be read');
});

test('a corrected row in a SEAL file under an Arabic folder name no longer blocks', (t) => {
  const x = lab(t);
  x.own({ 'plans/رسوم/SEAL.md': BAD });
  x.own({ 'plans/رسوم/SEAL.md': row(T, STRICT) });
  approved(x.approve(), 1);
});

// ---- renames, removals and names

test('a sealed test renamed to another test name and weakened needs its row', (t) => {
  const x = lab(t);
  x.own({ [T]: null, 'product/tests/Fee2Tests.cs': WEAK });
  refused(x.approve(), 'Fee2Tests');
  x.own({ [SEAL]: row('product/tests/Fee2Tests.cs', WEAK) });
  approved(x.approve(), 1);
});

test('way round: a sealed test renamed out of the test names and weakened', (t) => {
  const x = lab(t);
  x.own({ [T]: null, 'product/src/FeeChecks.cs': WEAK });
  refused(x.approve());
});

test('way round: a sealed test deleted', (t) => {
  const x = lab(t);
  x.own({ [T]: null });
  refused(x.approve());
});

test('good: an unsealed product file deleted is approved', (t) => {
  const x = lab(t);
  x.own({ 'product/Old.cs': 'class Old {}' });
  x.own({ 'product/Old.cs': null });
  approved(x.approve(), 0);
});

// A double quote cannot be in a file name on Windows, so an apostrophe stands for it.
for (const file of ['product/tests/Fee Run Tests.cs', "product/tests/Payer'sTests.cs", 'product/tests/رسوم Tests.cs']) {
  test(`${file}: changed without a row it is refused; with its row it is listed`, (t) => {
    const x = lab(t);
    x.own({ [file]: WEAK });
    refused(x.approve(), 'Tests.cs');
    x.own({ [SEAL]: ROWS(STRICT) + row(file, WEAK) });
    approved(x.approve(), 1); // T's own row is unchanged, so only the new file is listed
  });
}

// ---- join records that do not say what they seem to

// The branch's own weakening, then on the line by plain git and back in the branch.
function weakOnLine(x) {
  const own = x.own({ [T]: WEAK });
  x.merge('integration', 'item/x');
  const merged = x.l.tip('integration');
  x.merge('item/x', 'integration'); // the branch holds the merge, as after taking the line
  return { own, merged };
}
const written = (x, row) => appendFileSync(x.l.ledger, `${JSON.stringify({ at: new Date().toISOString(), branch: 'item/ghost', into: 'integration', ...row })}\n`);
for (const [what, row] of [
  ['a join record whose commit is not a merge', ({ own }) => ({ verb: 'join', state: 'joined', tip: own, mergeCommit: own })],
  ['a join record of another name over a merge of this branch', ({ own, merged }) => ({ verb: 'join', state: 'joined', tip: own, mergeCommit: merged })],
  ['a hand-written record row, state joined, listing this branch\'s commit', ({ own }) => ({ verb: 'record', state: 'joined', tip: own, mergeCommit: null, commits: [own] })],
]) {
  test(`way round: ${what}`, (t) => {
    const x = lab(t);
    written(x, row(weakOnLine(x)));
    x.own();
    refused(x.approve());
  });
}

test('way round: a side branch holding this branch\'s weakening is joined by itself', (t) => {
  const x = lab(t);
  x.own({ [T]: WEAK });
  x.l.open('item/copy', { base: 'integration' });
  x.merge('item/copy', 'item/x');
  x.l.ready('item/copy');
  x.l.join('item/copy');
  x.merge('item/x', 'integration');
  x.own();
  refused(x.approve());
});

test('way round: the text of a join that was later taken out still counts', (t) => {
  const x = lab(t);
  joinedByAnother(x, WEAK);
  x.merge('item/x', 'integration');
  x.l.takeout('item/o');
  x.own();
  refused(x.approve());
});

// Two joins, one after the other, both changing the same sealed test.
function twoJoins(x) {
  joinedByAnother(x, 'assert stricter;\n');
  x.l.open('item/p', { base: 'integration' });
  x.on('item/p', { [T]: 'assert strictest;\n', [SEAL]: ROWS('assert strictest;\n') });
  assert.equal(x.run('adopt', '--item', 'item/p', '--kind', 'fix', '--owner', 'p', '--stage', 'approved', '--commit', x.l.tip('item/p'), '--approver', 'reader').status, 0);
  x.l.ready('item/p');
  x.l.join('item/p');
  x.merge('item/x', 'integration');
}

test('good: after two joins of one test, the newer text lists nothing', (t) => {
  const x = lab(t);
  twoJoins(x);
  x.own();
  approved(x.approve(), 0);
});

test('way round: after two joins of one test, the older text is put back', (t) => {
  const x = lab(t);
  twoJoins(x);
  x.own({ [T]: 'assert stricter;\n', [SEAL]: ROWS('assert stricter;\n') });
  refused(x.approve());
});

// ---- which files count as tests

const changedUnsealed = (file, listed) => (t) => {
  const x = lab(t, { [file]: STRICT });
  x.own({ [file]: WEAK });
  if (listed) { refused(x.approve(), file); x.own({ [SEAL]: row(file, WEAK) + ROWS(STRICT) }); approved(x.approve(), 1); } else refused(x.approve(), file);
};
test('a web test under product/web needs its row like any other', changedUnsealed('product/web/src/fees/Fee.test.tsx', true));
test('way round: a walk under product/web/acceptance is changed with nothing listed', changedUnsealed('product/web/acceptance/fees/fee.walk.mjs', false));
test('way round: a sealed tooling test outside product/ is weakened with nothing listed', (t) => {
  const file = 'factory/tools/fee.test.mjs';
  const x = lab(t, { [file]: STRICT, 'factory/tools/SEAL.md': row(file, STRICT) });
  x.own({ [file]: WEAK });
  refused(x.approve(), file);
});

// ---- new rows for files that did not change

test('a new row for an unchanged test is listed; with a wrong hash it refuses', (t) => {
  const x = lab(t);
  x.own({ 'plans/again/SEAL.md': row(T, STRICT) });
  approved(x.approve(), 1);
  x.own({ 'plans/more/SEAL.md': row('product/Missing.cs', STRICT) });
  refused(x.approve(), 'product/Missing.cs');
});
