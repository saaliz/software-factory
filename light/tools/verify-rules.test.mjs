// The verify rules, with a made-up toy project's names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileLine, lineProblems } from './line.mjs';
import {
  approvalsFor, authorsOf, checkReseal, classCounts, criterionClass, decide, findBrief, heldOnlyChange, makeRules, parseBootReport, parseDisputes,
  planLinesOutsideHeld, quickDiff, reviewerIndependent, sealHash, stateRows, gateInfraReason,
} from './verify-rules.mjs';
import { nodeTapBlocks, xunitShardedBlocks, junitXmlBlocks, failBlocks, isInfraText } from './verify-causes.mjs';

// A toy line: criteria TOY-nnn, tests under tests/, a marker comment above each test.
const toy = compileLine({
  schema: 'factory/line@1', project: 'toy', mainRef: 'main', state: 'tmp/state',
  criterion: { id: 'TOY-\\d{3}', marker: 'criterion:\\s*(TOY-\\d{3})' },
  items: { job: 'build-{module}-{k}', short: '^(?<module>[a-z0-9-]+?)-(?<k>\\d+)r?$', folder: 'plans/{module}/cut-{k}', plan: '{folder}.md', suite: 'tests/{module}/cut-{k}', name: '{module}-cut-{k}' },
  tests: { dir: 'tests', ext: ['.test.mjs'], paths: ['(^|/)tests/', '\\.test\\.mjs$'], method: "\\btest\\(\\s*['\"]([^'\"]+)['\"]", log: 'node-tap' },
  results: { gate: '{state}/gate/{job}', flat: ['tmp/ci'], sealed: 'sealed-{name}.json' },
  records: { paths: ['^factory/decisions/[^/]+\\.md$'], seals: ['(^|/)SEAL\\.md$'], plans: ['^plans/[^/]+/[^/]+\\.md$'] },
  freshness: { stale: ['^src/', '(^|/)package\\.json$'] },
  infra: { test: 'timed? ?out|ECONNREFUSED', gate: 'no space left' },
  triage: {
    moduleOfTest: ['^(\\w+) '],
    classes: [
      { name: 'not-built', owner: null, needsBoot: true, patterns: ['NotBuilt', 'not-built'] },
      { name: 'wiring', owner: 'the integrator', patterns: ['is not registered', 'missing config'] },
      { name: 'suspect-test', owner: 'the sealer', patterns: ['seed', 'fixture'] },
    ],
    default: { name: 'code', owner: 'the builder' },
  },
  counterfactual: { product: '^src/', tests: '(^|/)tests/', doubles: 'Fake|Stub|Mock' },
  failFirst: { expected: 'is not built|Expected values', wrong: 'fixture missing|ECONNREFUSED', notBuilt: 'NotBuilt\\w*' },
  commands: {},
});
const R = makeRules(toy);

const rows = stateRows([{ code: 'TOY-101', result: 'passed' }, { code: 'TOY-102', result: 'not run' }, { code: 'TOY-103', result: 'deferred' }, { code: 'TOY-104', result: 'failed' }], new Set(['TOY-104']));
const cf = { needed: 1, recorded: 1, green: [] };
const ok = { quick: { result: 'green' }, qa: { first: 'CLEAR' }, counterfactual: cf };

test('NOT RUN is a miss, deferred and held are not', () => {
  assert.deepEqual(rows.map((r) => r.state), ['PASS', 'NOT RUN', 'DEFERRED', 'HELD']);
  assert.equal(decide({ ...ok, sealed: { rows }, classes: { 'TOY-102': 'code' } }).verdict, 'FAIL');
  assert.equal(decide({ ...ok, sealed: { rows: rows.filter((r) => r.state !== 'NOT RUN') } }).verdict, 'PASS');
});
test('infrastructure is never red', () => {
  assert.equal(decide({ ...ok, sealed: { rows: [], infra: 'no output at all' } }).verdict, 'INFRA-RETRY');
  assert.equal(decide({ ...ok, sealed: { rows }, classes: { 'TOY-102': 'infra' } }).verdict, 'INFRA-RETRY');
  assert.match(decide({ ...ok, sealed: { rows: [], stale: true }, secondInfra: true }).action, /no third run/);
  assert.equal(gateInfraReason({ text: 'write: no space left on device' }, toy.rx.infraGate), 'no space left');
  assert.equal(gateInfraReason({ hasOutput: false }, toy.rx.infraGate), 'no output at all');
  assert.equal(isInfraText(['connect ECONNREFUSED 127.0.0.1:5432'], toy.rx.infraTest), true);
});
test('held lines name criteria and tasks; QA lines; task lines', () => {
  const plan = '## Held\nT2 waits-on X · criteria TOY-901\n\n## Release\n';
  assert.deepEqual([...R.heldCodes(plan, [{ id: 'T2', codes: ['TOY-902'] }])].sort(), ['TOY-901', 'TOY-902']);
  assert.deepEqual(R.parseQa('TOY-101 | NOT CLEAR | x\nTOY-102 | CLEAR | y\nREQ-000001-01 | NOT CLEAR | another project'), [{ code: 'TOY-101', notClear: true }, { code: 'TOY-102', notClear: false }]);
  const t = R.parseTasks('T3 Gap closed · size S · criteria TOY-301, TOY-302, nonsense · sealed tests tests/calc/a.test.mjs#adds, tests/calc/b.test.mjs · files src/a.mjs');
  assert.deepEqual(t, [{ id: 'T3', codes: ['TOY-301', 'TOY-302'], sealed: [{ file: 'tests/calc/a.test.mjs', token: 'adds' }, { file: 'tests/calc/b.test.mjs', token: '' }] }]);
  assert.deepEqual(R.parseTasks('T4 no criteria field · files x'), []);
});
test('verdict PASS needs a recorded counterfactual', () => {
  const clean = { sealed: { rows: rows.filter((r) => r.state === 'PASS') }, quick: ok.quick, qa: ok.qa };
  const none = decide({ ...clean, counterfactual: { needed: 1, recorded: 0, green: [] } });
  assert.equal(none.verdict, 'FAIL');
  assert.match(none.action, /run counterfactual/);
  assert.equal(decide({ ...clean }).verdict, 'FAIL');
  assert.equal(decide({ ...clean, counterfactual: { needed: 1, recorded: 1, green: ['TOY-101'] } }).verdict, 'FAIL');
  assert.equal(decide({ ...clean, counterfactual: cf }).verdict, 'PASS');
});
test('a stage not run yet is PENDING, not INFRA-RETRY', () => {
  const sealed = { rows: rows.filter((r) => r.state === 'PASS') };
  const d = decide({ sealed, quick: { pending: 'submit x-quick' }, qa: undefined, counterfactual: cf, secondInfra: true });
  assert.equal(d.verdict, 'PENDING');
  assert.match(d.action, /submit x-quick/);
  assert.match(d.action, /submit the qa run/);
  assert.doesNotMatch(d.action, /third run/);
  assert.equal(decide({ sealed: { rows }, classes: { 'TOY-102': 'code' }, quick: { pending: 'wait' }, counterfactual: cf }).verdict, 'FAIL');
  assert.equal(decide({ sealed, quick: { infra: 'no output at all' }, qa: ok.qa, counterfactual: cf }).verdict, 'INFRA-RETRY');
});
test('a test-only change: test files by the line, records ride along, behaviour files are refused', () => {
  assert.equal(R.splitChange(['tests/calc/a.test.mjs', 'tests/helpers.mjs']).ok, true);
  const a = R.splitChange(['tests/calc/a.test.mjs', 'factory/decisions/2026-12-01-x.md', 'plans/calc/SEAL.md']);
  assert.deepEqual(a.records, ['factory/decisions/2026-12-01-x.md', 'plans/calc/SEAL.md']);
  assert.equal(a.ok, true);
  assert.deepEqual(R.splitChange(['tests/a.test.mjs', 'src/calc.mjs']).offenders, ['src/calc.mjs']);
  assert.equal(R.splitChange(['factory/decisions/x.md']).ok, false);
  assert.equal(R.splitChange([]).ok, false);
  assert.equal(R.isSealRecord('plans\\calc\\SEAL.md'), true);
  assert.equal(R.isPlanRecord('plans/calc/cut-1.md'), true);
  assert.deepEqual(planLinesOutsideHeld('+- T3 · waits on seam\n-- T3 · waits on seam\n+Merge: abc1234\n+T21 A new outcome · criteria TOY-101'), ['+T21 A new outcome · criteria TOY-101']);
});
test('the reviewer is not the author, from a recorded APPROVE line', () => {
  const authors = authorsOf('Ana Builder', 'x\n\nCo-Authored-By: Some Model <noreply@example.com>');
  assert.deepEqual(authors, ['ana builder', 'some model']);
  const log = 'APPROVE d81bde192aa reviewer-x at 2026-12-01T10:00:00Z\nAPPROVE 0000000 other\n';
  assert.deepEqual(approvalsFor(log, 'd81bde192aabc'), ['reviewer-x']);
  assert.equal(reviewerIndependent(authors, []).ok, false);
  assert.equal(reviewerIndependent(authors, ['Some Model']).ok, false);
  assert.equal(reviewerIndependent(authors, ['reviewer-x']).ok, true);
});
test('quick moves only the rows the change names', () => {
  const q = (o) => ({ steps: Object.entries(o).map(([step, result]) => ({ step, result })) });
  const prev = q({ build: 'green', contracts: 'red', sources: 'green' });
  assert.deepEqual(quickDiff(prev, q({ build: 'green', contracts: 'green', sources: 'green' }), ['contracts']), { moved: ['contracts'], unexpected: [], idle: [] });
  assert.deepEqual(quickDiff(prev, q({ build: 'red', contracts: 'green', sources: 'green' }), ['contracts']).unexpected, ['build']);
  assert.deepEqual(quickDiff(prev, prev, ['contracts']).idle, ['contracts']);
});
test('targeted quick record: criteria from the commit by the line marker, same scope both sides, no row outside', () => {
  const src = "// criterion: TOY-202\ntest('a', () => {});\n// criterion: TOY-201\ntest('b', () => {});\n//criterion:TOY-201\ntest('c', () => {});";
  const touched = R.criteriaOfText(src);
  assert.deepEqual(touched, ['TOY-201', 'TOY-202']);
  const rec = (criteria, rs, scope = 'targeted') => ({ scope, criteria, steps: rs.map(([step, result]) => ({ step, result })) });
  const rs = (a, b) => [['build', 'green'], ['TOY-201', a], ['TOY-202', b]];
  const before = rec(touched, rs('red', 'red')), after = rec(touched, rs('green', 'green'));
  assert.deepEqual(R.targetedCheck(before, after, touched), { targeted: true, ok: true, reasons: [] });
  assert.deepEqual(R.targetedCheck({ steps: [] }, { steps: [] }, touched), { targeted: false, ok: true, reasons: [] });
  assert.equal(R.targetedCheck({ steps: [] }, after, touched).ok, false);
  assert.match(R.targetedCheck(rec(['TOY-201'], rs('red', 'red')), rec(['TOY-201'], rs('green', 'green')), touched).reasons.join(), /do not cover 1 criteria.*TOY-202/);
  assert.match(R.targetedCheck(before, rec([...touched, 'TOY-999'], rs('green', 'green')), touched).reasons.join(), /different criteria/);
  assert.match(R.targetedCheck(before, rec(touched, [...rs('green', 'green'), ['TOY-999', 'green']]), touched).reasons.join(), /outside the change's criteria appear: TOY-999/);
  assert.equal(R.targetedCheck(rec([], []), rec([], []), []).ok, false);
});
test('a brief is found by its job name, never a .hold or .prev', () => {
  assert.equal(findBrief(['04-build-calc-1.md.hold', 'sent/53-build-calc-2.md'], 'build-calc-2'), 'sent/53-build-calc-2.md');
  assert.equal(findBrief(['04-build-calc-1.md.hold'], 'build-calc-1'), null);
  assert.equal(findBrief(['53-build-calc-22.md'], 'build-calc-2'), null);
});

// Triage: every failing test into one class, by the line's patterns.
const boot = parseBootReport('Calc: built 1, stubbed 3, absent 0\nClock: built 4, stubbed 0, absent 0\n');
const blk = (name, ...msgs) => ({ name, method: name, msgs });
const one = (b, opts = {}) => R.triage([b], boot, opts)[0];
test('triage: not-built against the boot report, wiring, suspect-test, code, infra', () => {
  const nb = one(blk('Calc adds', 'NotBuilt: Calc.add'));
  assert.equal(nb.class, 'not-built');
  assert.equal(nb.owner, null);
  assert.equal(nb.waitsOn, 'Calc Calc.add');
  assert.match(nb.evidence.boot, /stubbed 3/);
  assert.equal(one(blk('Clock ticks', 'NotBuilt: Clock.tick')).class, 'code');   // the boot report says Clock is fully built
  assert.equal(one(blk('Calc adds', 'service Calc is not registered')).owner, 'the integrator');
  assert.equal(one(blk('Calc adds', 'the seed has no row 3')).class, 'suspect-test');
  assert.equal(one(blk('Calc adds', 'Expected 4, got 5')).owner, 'the builder');
  assert.equal(one(blk('Calc adds', 'ECONNREFUSED'), { isInfra: (m) => isInfraText(m, toy.rx.infraTest) }).class, 'infra');
  assert.deepEqual(classCounts([{ class: 'code' }, { class: 'code' }, { class: 'wiring' }]), { code: 2, wiring: 1 });
  assert.equal(criterionClass(['wiring', 'code']), 'code');
});
test("an open dispute leaves the row red; only the arbiter's line moves it, and it is final", () => {
  const log = [{ cut: 'j', test: 'Calc adds', class: 'suspect-test', evidence: 'x' }, { cut: 'j', test: 'Calc adds', class: 'code', by: 'arbiter', evidence: 'y' }, { cut: 'j', test: 'Calc adds', class: 'wiring' }].map((x) => JSON.stringify(x)).join('\n');
  const r = one(blk('Calc adds', 'Expected 4, got 5'), { disputes: parseDisputes(log, 'j') });
  assert.equal(r.class, 'code');
  assert.equal(r.disputed.by, 'arbiter');
  const open = one(blk('Calc adds', 'Expected 4, got 5'), { disputes: parseDisputes(log.split('\n')[0], 'j') });
  assert.equal(open.class, 'code');
  assert.equal(open.disputed.open, true);
});
test('verdict: only code counts toward FAIL; not-built is PENDING; wiring and suspect-test name their owner', () => {
  const sealed = (codes) => ({ rows: codes.map((c) => ({ code: c, state: 'MISS', name: '', tests: 1 })) });
  const tri = { 'TOY-101': { class: 'wiring', owner: 'the integrator' }, 'TOY-102': { class: 'not-built', owner: null, waitsOn: 'Calc add' }, 'TOY-103': { class: 'suspect-test', owner: 'the sealer' } };
  const d = decide({ ...ok, sealed: sealed(Object.keys(tri)), classes: {}, triage: tri });
  assert.equal(d.verdict, 'PENDING');
  assert.match(d.action, /wait on Calc add/);
  assert.match(d.action, /owner the integrator/);
  const f = decide({ ...ok, sealed: sealed([...Object.keys(tri), 'TOY-104']), classes: { 'TOY-104': 'code' }, triage: { ...tri, 'TOY-104': { class: 'code', owner: 'the builder' } } });
  assert.equal(f.verdict, 'FAIL');
  assert.match(f.reasons[0], /^1 sealed criteria missed/);
});
test('a reseal may change only hash rows that equal the real hash of the named test file', () => {
  const text = 'test()\r\n';
  const old = 'a'.repeat(64), good = sealHash('test()\n');
  const row = (f, h) => `| \`${f}\` | ${h} |`;
  const at = (f) => (f === 'tests/a.test.mjs' ? text : null);
  const valid = [`-${row('tests/a.test.mjs', old)}`, `+${row('tests/a.test.mjs', good)}`].join('\n');
  assert.deepEqual(checkReseal(valid, at), { ok: true, verified: ['tests/a.test.mjs'], problems: [] });
  assert.match(checkReseal([`-${row('tests/a.test.mjs', old)}`, `+${row('tests/a.test.mjs', 'b'.repeat(64))}`].join('\n'), at).problems[0], /not the actual hash/);
  assert.equal(checkReseal(`${valid}\n+Resealed 1 December 2026: cut 3.\n+`, at).ok, true);
  assert.match(checkReseal(`${valid}\n-Sealed on 30 Nov\n+Sealed on 1 Dec`, at).problems[0], /other than a hash row/);
  assert.equal(checkReseal(`-${row('tests/a.test.mjs', old)}`, at).ok, false);
  assert.equal(checkReseal('', at).ok, false);
});
test('a plan file may change only inside its Held section, plus Merge and Version lines', () => {
  const plan = (held, crit = 'criteria TOY-101') => `## Overview\nx\n\n## Tasks\nT1 Outcome · ${crit} · sealed tests a.test.mjs#A · files f.mjs\n\n## Held\n${held}\n`;
  assert.deepEqual(heldOnlyChange(plan('- T16 · sealed tests being written'), plan('')), { ok: true, problems: [] });
  assert.equal(heldOnlyChange(plan(''), plan('').replace('## Held', 'Merge: abc1234\n\n## Held')).ok, true);
  assert.equal(heldOnlyChange(plan('- T16 · x'), plan('- T16 · x', 'criteria TOY-101, TOY-102')).ok, false);
  assert.match(heldOnlyChange(plan(''), plan('').replace('a.test.mjs#A', 'b.test.mjs#B')).problems[0], /Tasks/);
});

// Rounds and the audit: after 3 FAIL rounds the audit, never a fourth round to the builder.
const A = 'TOY-701', B = 'TOY-702';
const failRows = [{ code: A, state: 'MISS', name: '', tests: 1 }, { code: B, state: 'PASS', name: '', tests: 1 }];
const failRun = (commit, history = [], extra = {}) => decide({ ...ok, sealed: { rows: failRows, commit }, classes: { [A]: 'code' }, history, cut: 'j', ...extra });
const past = (commit) => ({ commit, date: '2026-12-08T00:00:00Z', failing: [A], classes: { [A]: 'code' } });
const audited = { date: '2026-12-08T01:00:00Z', audit: { by: 'reader', lines: [{ id: A, class: 'code', repair: 'save the row' }] } };
test('rounds: 1 and 2 go back to the builder, 3 asks for the audit, a rerun on the same commit adds nothing', () => {
  const d1 = failRun('c1');
  assert.deepEqual([d1.round, d1.auditRequired], [1, false]);
  assert.deepEqual(d1.record, { commit: 'c1', failing: [A], classes: { [A]: 'code' } });
  assert.match(d1.action, /resume the builder/);
  const d2 = failRun('c2', [past('c1')]);
  assert.deepEqual([d2.round, d2.auditRequired], [2, false]);
  assert.match(d2.action, /resume the builder/, 'round 3 is still allowed');
  const d3 = failRun('c3', [past('c1'), past('c2')]);
  assert.deepEqual([d3.round, d3.auditRequired], [3, true]);
  assert.match(d3.action, /^audit, no fourth round to the builder: failing TOY-701/);
  assert.equal(failRun('c1', [past('c1')]).record, null);
});
test('INFRA-RETRY, PENDING and a FAIL only for no counterfactual are not rounds', () => {
  const infra = decide({ ...ok, sealed: { rows: [], infra: 'x', commit: 'c2' }, history: [past('c1')] });
  const pending = decide({ ...ok, sealed: { rows: [], pending: 'wait', commit: 'c2' }, history: [past('c1')] });
  const noCf = decide({ ...ok, sealed: { rows: failRows.slice(1), commit: 'c3' }, counterfactual: { needed: 1, recorded: 0, green: [] }, history: [past('c1'), past('c2')] });
  for (const d of [infra, pending, noCf]) assert.equal(d.record, null, d.verdict);
  assert.equal(noCf.auditRequired, false);
});
test('an audit resets the count; 3 more failed rounds go to the orchestrator; a PASS ends the count', () => {
  assert.match(failRun('c3', [past('c1'), past('c2'), past('c3'), audited]).action, /audit recorded/);
  assert.equal(failRun('c4', [past('c1'), past('c2'), past('c3'), audited]).round, 1);
  assert.match(failRun('c7', [past('c1'), past('c2'), past('c3'), audited, past('c4'), past('c5'), past('c6')]).action, /to the orchestrator with the audit lines, no further round: TOY-701 \| code \| save the row/);
  const p = decide({ ...ok, sealed: { rows: failRows.slice(1), commit: 'c2' }, history: [past('c1')] });
  assert.deepEqual([p.verdict, p.round, p.record], ['PASS', 0, { commit: 'c2', pass: true }]);
});
test('audit record: a classed line per failing criterion, by a reader who is none of builder, sealer, approver', () => {
  const history = [past('c1'), past('c2'), { ...past('c3'), failing: [A, B] }];
  const who = { builder: ['the builder bot'], sealer: ['ana sealer'], approver: ['lead'] };
  const text = `# audit\n${A} | code | save the row\n- ${B} | seal | the test asks for more than the requirement\n`;
  const good = R.checkAudit({ text, history, reader: 'noor', identities: who });
  assert.deepEqual(good.reasons, []);
  assert.deepEqual(good.lines.map((l) => [l.id, l.class]), [[A, 'code'], [B, 'seal']]);
  const bad = (o) => R.checkAudit({ text, history, reader: 'noor', identities: who, ...o }).reasons.join('; ');
  assert.match(bad({ text: `${A} | code | save the row` }), new RegExp(`no line for ${B}`));
  assert.match(bad({ text: text.replace('| seal |', '| flaky |') }), /cause class/);
  for (const reader of ['The Builder Bot', 'Ana Sealer', 'lead']) assert.match(bad({ reader }), /builder, sealer or approver/, reader);
  assert.match(bad({ identities: { builder: [], sealer: ['x'], approver: [] } }), /cannot be resolved/);
  assert.match(bad({ history: [past('c1'), past('c2')] }), /no audit is due/);
});
test('a QA override needs the arbiter, evidence and an independent APPROVE line', () => {
  const base = { criterion: 'TOY-101', by: 'arbiter', evidence: 'design 3.2', reviewer: 'noor: APPROVE the design rules it' };
  assert.equal(R.checkQaOverride(base, { arbiterName: 'lead', authors: ['ana builder'] }).ok, true);
  assert.match(R.checkQaOverride({ ...base, criterion: 'REQ-000001-01' }, { arbiterName: 'lead', authors: ['x'] }).reasons[0], /TOY-/);
  assert.match(R.checkQaOverride({ ...base, reviewer: 'Ana Builder APPROVE' }, { arbiterName: 'lead', authors: ['ana builder'] }).reasons.join(), /author/);
  assert.match(R.checkQaOverride(base, { arbiterName: '', authors: [] }).reasons.join(), /arbiter name cannot be resolved.*authors/);
  const log = JSON.stringify({ kind: 'qa-false', cut: 'j', criterion: 'TOY-101', by: 'arbiter', evidence: 'e', reviewer: 'r APPROVE' });
  assert.deepEqual([...R.parseQaOverrides(log, 'j').keys()], ['TOY-101']);
  const d = decide({ ...ok, sealed: { rows: rows.filter((r) => r.state === 'PASS') }, qa: { first: 'NOT CLEAR', notClear: ['TOY-101'] }, qaOverrides: [...R.parseQaOverrides(log, 'j').values()] });
  assert.equal(d.verdict, 'PASS');
  assert.match(d.reasons.join(), /QA overridden: TOY-101/);
});

// Failure logs, both formats.
test('failure blocks: xunit sharded and node TAP', () => {
  const x = xunitShardedBlocks('[s1]     Ns.Calc.Adds [FAIL]\n[s1]       Assert.Equal() Failure\n[s1]       Expected: 4\n[s1]       Stack Trace:\n[s1]         at x\n[s2]     Ns.Calc.Subs [FAIL]\n[s2]       boom\n');
  assert.deepEqual(x.map((b) => [b.method, b.msgs]), [['Adds', ['Assert.Equal() Failure', 'Expected: 4']], ['Subs', ['boom']]]);
  const tap = ['TAP version 13', '# Subtest: adds two numbers', 'not ok 1 - adds two numbers', '  ---', '  duration_ms: 1', "  failureType: 'testCodeFailure'", '  error: |-', '    Expected values to be strictly equal:', '    ', '    5 !== 4', '  code: ERR_ASSERTION', '  ...', '# Subtest: subtracts', 'ok 2 - subtracts', 'not ok 3 - times out', '  ---', "  failureType: 'testTimeoutFailure'", "  error: 'test timed out after 10ms'", '  ...'].join('\n');
  assert.deepEqual(nodeTapBlocks(tap).map((b) => [b.method, b.msgs]), [['adds two numbers', ['Expected values to be strictly equal:', '5 !== 4']], ['times out', ['test timed out after 10ms']]]);
});
test('failure blocks: a JUnit XML report gives each failed or errored case, and leaves out the skipped and the passing', () => {
  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<testsuites><testsuite name="suite" errors="1" failures="2" skipped="1" tests="5">',
    '<testcase classname="tests.test_total" name="test_three_parcels" time="0.001"><failure message="assert 1 == 6&#10; +  where 1 = total([1, 2, 3])">def test_three_parcels():',
    '&gt;       assert total([1, 2, 3]) == 6',
    'E       assert 1 == 6</failure></testcase>',
    '<testcase classname="tests.test_total" name="test_weights[3-kg]" time="0.001"><failure message="boom"><![CDATA[boom',
    '  at <line 4> & more]]></failure></testcase>',
    "<testcase name='opens(int)' classname='com.x.DoorTest'><error type='java.io.IOException' message='Connection refused'/></testcase>",
    '<testcase classname="tests.test_total" name="test_skipped"><skipped message="later"/></testcase>',
    '<testcase classname="tests.test_total" name="test_ok" time="0.001"/>',
    '</testsuite></testsuites>'].join('\n');
  const b = junitXmlBlocks(xml);
  assert.deepEqual(b.map((x) => [x.name, x.method]), [
    ['tests.test_total.test_three_parcels', 'test_three_parcels'], ['tests.test_total.test_weights[3-kg]', 'test_weights'], ['com.x.DoorTest.opens(int)', 'opens']]);
  assert.deepEqual(b[0].msgs, ['assert 1 == 6', '+  where 1 = total([1, 2, 3])', 'def test_three_parcels():', '>       assert total([1, 2, 3]) == 6']);
  assert.deepEqual(b[1].msgs, ['boom', 'at <line 4> & more']);
  assert.deepEqual(b[2].msgs, ['Connection refused']);
  assert.equal(isInfraText(b[2].msgs, /Connection refused/), true);
  assert.deepEqual(junitXmlBlocks('<testsuite tests="1"><testcase name="a"/></testsuite>'), []);
  assert.equal(failBlocks({ tests: { log: 'junit-xml' } }, xml).length, 3);
  assert.throws(() => failBlocks({ tests: { log: 'other' } }, xml), /unknown format other \(xunit-sharded, node-tap, junit-xml\)/);
});
test('the line: item names from a short form or a folder, and freshness by its stale paths', () => {
  assert.deepEqual(toy.item('calc', 2), { module: 'calc', k: '2', job: 'build-calc-2', folder: 'plans/calc/cut-2', plan: 'plans/calc/cut-2.md', suite: 'tests/calc/cut-2', name: 'calc-cut-2' });
  assert.deepEqual(toy.folderParts('plans/calc/cut-2'), { module: 'calc', k: '2' });
  assert.equal(toy.folderParts('plans/calc/cut-x'), null);
  assert.equal(toy.isFreshChange(['factory/decisions/a.md', 'plans/calc/cut-1.md']), true);
  assert.equal(toy.isFreshChange(['src/calc.mjs']), false);
  assert.equal(R.moduleOfTest('Calc adds'), 'Calc');
});

test('fail-first: the line decides the reason; a wrong signal wins unless the text says not-built in the line\'s words', () => {
  assert.equal(R.ffLine(['add is not built']).kind, 'expected-fail');
  assert.equal(R.ffLine(['fixture missing: numbers.json']).kind, 'wrong-reason');
  assert.equal(R.ffLine(['fixture missing', 'NotBuiltException: calc']).kind, 'expected-fail');
  assert.match(R.ffLine(['TypeError: boom']).why, /^unrecognised failure: TypeError: boom/);
  const methodsFor = (code) => ({ 'TOY-001': ['adds'], 'TOY-002': ['subs'], 'TOY-003': ['muls'] })[code] ?? [];
  const sealed = { rows: [{ code: 'TOY-001', result: 'failed' }, { code: 'TOY-002', result: 'passed' }, { code: 'TOY-003', result: 'failed' }, { code: 'TOY-004', result: 'deferred' }] };
  const blocks = [{ method: 'adds', msgs: ['add is not built'] }, { method: 'muls', msgs: ['ECONNREFUSED 127.0.0.1'] }];
  const r = R.classifyFailFirst({ sealed, blocks, methodsFor });
  assert.deepEqual(r.rows.map((x) => [x.code, x.kind]), [['TOY-001', 'expected-fail'], ['TOY-002', 'premature-pass'], ['TOY-003', 'wrong-reason']]);
  assert.deepEqual(r.counts, { expectedFail: 1, wrongReason: 1, prematurePass: 1, noResult: 0 });
  assert.deepEqual(R.classifyFailFirst({ sealed: null, blocks: [], methodsFor }).counts, { expectedFail: 0, wrongReason: 0, prematurePass: 0, noResult: 1 });
});

test('QA precision: only jobs whose sealed run is on the QA tip count', () => {
  const sealed = { commit: 'abc', rows: [{ code: 'TOY-001', result: 'failed' }, { code: 'TOY-002', result: 'passed' }] };
  const qaText = 'NOT CLEAR\nTOY-001 | NOT CLEAR | x\nTOY-002 | NOT CLEAR | y\n';
  const r = R.qaPrecision([{ job: 'a', tip: 'abc', qaText, sealed }, { job: 'b', tip: 'def', qaText, sealed }, { job: 'c', tip: 'abc', qaText: 'CLEAR', sealed }]);
  assert.deepEqual([r.used, r.skipped, r.notClear, r.confirmed], [1, 2, 2, 1]);
  assert.match(r.lines.at(-1), /precision 50\.0%/);
});

test('the line refuses to run unsafe: freshness, infra, triage, counterfactual and failFirst are required; patterns that are read by group need one', async () => {
  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const toyLine = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'trials', 'toy-line', 'factory', 'line.json'), 'utf8'));
  assert.deepEqual((await lineProblems(toyLine)), []);
  for (const k of ['freshness', 'infra', 'triage', 'counterfactual', 'failFirst']) {
    const { [k]: _, ...rest } = toyLine;
    assert.ok((await lineProblems(rest)).some((p) => p.includes(k)), `${k} missing is refused`);
  }
  assert.ok((await lineProblems({ ...toyLine, freshness: { stale: [] } })).length, 'an empty freshness list is refused');
  assert.ok((await lineProblems({ ...toyLine, infra: { test: 'x' } })).some((p) => p.includes('gate')), 'infra.gate is required');
  const noGroup = (await lineProblems({ ...toyLine, criterion: { ...toyLine.criterion, marker: 'criterion:\\s*TOY-\\d{3}' } }));
  assert.ok(noGroup.some((p) => /criterion\.marker: needs a capture group/.test(p)), noGroup.join('; '));
});
