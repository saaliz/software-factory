// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planProblems, canStart, verifyPremises, premiseCheck, decisions, steps, parse, recordStep } from './plan.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OK = 'node -e "console.log(\'head abc123\')"';
const MAJOR = ({
  size = 'major - two repositories and a contract change',
  premises = `- The branch head is abc123 - check: \`${OK}\` => abc123\n- The contract names the 429 - check: read api/openapi.yaml:212`,
  decisions: table = '| D1 | Who builds the store | The owning lane | 3 | pending |\n| D2 | The rule text | As drafted | none | factory/decisions/2026-12-03-rule-text.md |',
  stepsText = '- [x] 1. Seal the journey - test author, high tier - criteria -> sealed tests - done when the seal holds\n- [ ] 2. Build - builder, middle tier - done when the gate proves it\n- [ ] 3. Wire the store - builder - done when the route answers',
  updates = '- 2026-12-03: plan written.\n- 2026-12-03: independent plan check (another model, read-only): CLEAR.',
  risks = '- The store may not exist -> decision D1\n- Two lanes edit the contract -> premise 2',
} = {}) => `# Cited answers plan (3 Dec 2026)
Size: ${size}.
Owner direction: factory/decisions/2026-12-01-scope.md. Status: plan.

## Goal and done
A member gets a cited answer; landings: 1; done when: the journey J-05 passes on the main branch and the owner has signed the walkthrough.

## Premises (each verified, with the check)
${premises}

## Requirements checklist (source per line)
- [ ] Every answer cites its source - \`requirements.md\` FR-5.1
- [ ] Another tenant sees nothing - AGENTS.md rule 4
### Not in scope (and why)
- Compare mode - excluded by factory/decisions/2026-12-01-scope.md

## Owner decisions (asked before dispatch)
| # | Decision | Recommendation | Blocks steps | Answer (record) |
| --- | --- | --- | --- | --- |
${table}

## Risks (each checked)
${risks}

## Landings
- Landing 1 = the whole item; one review at the end, one full run, the owner's merge.

## Steps (fixed; at most one fix round each)
${stepsText}

## Updates
${updates}
`;

test('a complete major plan holds, and its summary counts what it found', () => {
  const r = planProblems(MAJOR());
  assert.deepEqual(r.problems, []);
  assert.equal(r.size, 'major');
  assert.match(r.summary, /2 premises \(1 with a command\), 2 owner decisions \(1 open\), 3 steps \(1 done\)/);
});

test('sections are found at any heading level and with bold labels, as real plans write them', () => {
  const text = MAJOR().replace(/^## /gm, '### ').replace('Size: major', '**Size:** major').replace('Status: plan', '**Status:** plan');
  assert.deepEqual(planProblems(text).problems, []);
  assert.deepEqual(Object.keys(parse(text).sections).sort(), ['decisions', 'goal', 'landings', 'notInScope', 'premises', 'requirements', 'risks', 'steps', 'updates']);
});

test('no size, an unknown size and no status are refused', () => {
  assert.match(planProblems(MAJOR().replace(/^Size:.*\n/m, '')).problems.join('\n'), /no size/);
  assert.match(planProblems(MAJOR({ size: 'huge - everything' })).problems.join('\n'), /size "huge"/);
  assert.match(planProblems(MAJOR().replace(' Status: plan.', '')).problems.join('\n'), /no status/);
});

test('each size needs its own sections: a small plan a goal, a medium plan five, a major plan all nine', () => {
  const small = '# Fix the label\nSize: small - one file.\nStatus: plan.\n\n## Goal and done\nThe label reads Save; done when the strings check passes.\n';
  assert.deepEqual(planProblems(small).problems, []);
  const medium = MAJOR({ size: 'medium - one ticket' }).replace(/## Risks[\s\S]*?(?=## Steps)/, '').replace(/## Updates[\s\S]*$/, '').replace(/### Not in scope[\s\S]*?(?=## Owner)/, '');
  assert.deepEqual(planProblems(medium).problems, []);
  const cut = planProblems(medium.replace('Size: medium - one ticket', 'Size: major - grew')).problems.join('\n');
  for (const name of ['Not in scope', 'Risks', 'Landings', 'Updates']) assert.match(cut, new RegExp(`no "${name}" section`));
});

test('a goal with no "done when" is refused', () => {
  assert.match(planProblems(MAJOR().replace(/done when: the journey[^\n]*/, 'it works.')).problems.join('\n'), /names no "done when"/);
});

test('a premise must carry its check; a command with its expected output, or a reading, both count', () => {
  const r = planProblems(MAJOR({ premises: '- The store exists and is wired\n- The head is abc123 - checked by `git log -1` => abc123' }));
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /a premise has no check: - The store exists and is wired/);
  assert.deepEqual(premiseCheck('- x - check: `git rev-parse HEAD` => abc123.'), { command: 'git rev-parse HEAD', expect: 'abc123' });
  assert.deepEqual(premiseCheck('- x. Check: `test -f a.txt` -> exit 0'), { command: 'test -f a.txt', expect: 'exit 0' });
  assert.deepEqual(premiseCheck('- x - check: read src/a.js:14'), { read: true });
  assert.equal(premiseCheck('- x is true'), null);
  assert.deepEqual(planProblems(MAJOR({ premises: '- none' })).problems, []);
});

test('--verify runs each premise command and names the one that no longer holds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-plan-'));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'version 3\n');
  const read = 'node -e "process.stdout.write(require(\'fs\').readFileSync(\'a.txt\',\'utf8\'))"';
  const premises = (expect) => planProblems(MAJOR({ premises: `- The file says version 3 - check: \`${read}\` => ${expect}\n- A file is there - check: \`node -e "process.exit(require('fs').existsSync('b.txt')?0:1)"\` => exit 1` })).premises;
  assert.deepEqual(verifyPremises(premises('version 3'), dir), []);
  const stale = verifyPremises(premises('version 4'), dir);
  assert.equal(stale.length, 1);
  assert.match(stale[0], /should give version 4; it exited 0 and printed "version 3"/);
  fs.writeFileSync(path.join(dir, 'b.txt'), '');
  assert.match(verifyPremises(premises('version 3'), dir)[0], /should give exit 1; it exited 0/);
});

test('a requirement names its source', () => {
  const bad = MAJOR().replace('- [ ] Another tenant sees nothing - AGENTS.md rule 4', '- [ ] It should be secure');
  assert.match(planProblems(bad).problems[0], /a requirement names no source: - \[ \] It should be secure/);
  assert.match(planProblems(MAJOR().replace(/- \[ \] Every[^\n]*\n- \[ \] Another[^\n]*\n/, '')).problems.join('\n'), /no "- \[ \]" item/);
});

test('the owner decisions table needs its columns, a recommendation, what it blocks, and a record behind every answer', () => {
  const noAnswer = MAJOR().replace('| # | Decision | Recommendation | Blocks steps | Answer (record) |\n| --- | --- | --- | --- | --- |', '| # | Decision | Recommendation | Blocks steps |\n| --- | --- | --- | --- |')
    .replace(' | pending |', ' |').replace(' | factory/decisions/2026-12-03-rule-text.md |', ' |');
  assert.match(planProblems(noAnswer).problems.join('\n'), /no "Answer \(record\)" column/);
  const said = planProblems(MAJOR({ decisions: '| D1 | Who builds the store |  | 3 | ANSWERED 2 Dec: the owning lane |' })).problems.join('\n');
  assert.match(said, /decision D1: no recommendation/);
  assert.match(said, /decision D1: the answer names no record/);
  assert.match(planProblems(MAJOR({ decisions: '| D1 | Who builds | The lane | 9 | pending |' })).problems.join('\n'), /blocks step 9, which is not in Steps/);
  const t = decisions(['| # | Decision | Recommendation | Blocks steps | Answer (record) |', '|---|---|---|---|---|', '| D1 | a | b | 2, 3a | OR-2026-12-02-STORE |', '| D2 | c | d | none | asked at step 8 |']);
  assert.deepEqual(t.rows.map((r) => [r.id, r.open]), [['D1', false], ['D2', true]]);
  assert.deepEqual(planProblems(MAJOR({ decisions: 'none' }).replace(/\| # \|[^\n]*\n\| --- [^\n]*\n/, '')).problems, []);
});

test('a risk ends in a premise, a decision or a step; a landing names its review and its run', () => {
  assert.match(planProblems(MAJOR({ risks: '- It might be slow' })).problems[0], /a risk leads nowhere/);
  assert.match(planProblems(MAJOR().replace('one review at the end, one full run, ', '')).problems[0], /does not name its review and its run/);
});

test('every step has a done check, no step is written twice, and steps under sub-headings are read', () => {
  const r = planProblems(MAJOR({ stepsText: '### Phase A\n- [ ] 1. Seal - done when the seal holds\n### Phase B\n- [ ] 2. Build the thing\n- [ ] 2. Build it again - done when green\n- [ ] 3. Wire - done when it answers' }));
  assert.match(r.problems.join('\n'), /step 2 has no "done when"/);
  assert.match(r.problems.join('\n'), /step 2 is written twice/);
  assert.deepEqual(steps(['- [x] **1.** Build, gate and land.', '  - Done when: CLEAR.', '- [ ] **9a.** Seal the harness - done when sealed']).map((s) => [s.id, s.done, s.hasDoneWhen]), [['1', true, true], ['9a', false, true]]);
  assert.match(planProblems(MAJOR({ stepsText: '1. Design\n2. Build' })).problems.join('\n'), /no "- \[ \] <n>\. \.\.\." item/);
});

test('a step may start only on a held form, a clear check for a major plan, no open decision that blocks it, and premises that still hold', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-plan-'));
  assert.equal(canStart(MAJOR(), '2', dir).ok, true);
  assert.match(canStart(MAJOR(), '3', dir).reasons[0], /owner decision D1 is open and blocks step 3/);
  assert.match(canStart(MAJOR(), '1', dir).reasons[0], /already checked off/);
  assert.match(canStart(MAJOR(), '7', dir).reasons[0], /no step 7/);
  assert.match(canStart(MAJOR({ updates: '- 2026-12-03: plan written.' }), '2', dir).reasons[0], /needs an independent check/);
  const notClear = MAJOR({ updates: '- 2026-12-03: plan written.\n- 2026-12-03: independent plan check: CLEAR.\n- 2026-12-04: delta check after the scope grew: NOT CLEAR, 2 findings.' });
  assert.match(canStart(notClear, '2', dir).reasons[0], /last independent check is not CLEAR/);
  const stale = MAJOR({ premises: '- The head is abc123 - check: `node -e "console.log(\'head def456\')"` => abc123' });
  assert.match(canStart(stale, '2', dir).reasons[0], /a premise no longer holds/);
  // A medium plan needs no independent check; a sub-step is held by a decision on its step.
  const medium = MAJOR({ size: 'medium - one ticket', updates: '- 2026-12-03: plan written.', stepsText: '- [ ] 3a. Seal - done when sealed\n- [ ] 3b. Build - done when green' });
  assert.match(canStart(medium, '3a', dir).reasons[0], /D1 is open and blocks step 3a/);
  assert.equal(canStart(medium.replace('| 3 | pending |', '| 3 | factory/decisions/2026-12-04-store.md |'), '3a', dir).ok, true);
});

test('the plan check step may start before any check exists, and a step waits for the steps it names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-plan-'));
  const stepsText = '- [ ] 1. Independent plan check - another model, read-only - done when Updates reads CLEAR\n- [ ] 2. Build - done when green\n- [ ] 3. Land it. Input: steps 1, 2 and 9 checked off - done when it is on main\n- [ ] 4. Tidy, after step 2 - done when clean';
  const unchecked = MAJOR({ stepsText, updates: '- 2026-12-03: plan written.', decisions: 'none' }).replace(/\| # \|[^\n]*\n\| --- [^\n]*\n/, '');
  assert.equal(canStart(unchecked, '1', dir).ok, true);
  assert.match(canStart(unchecked, '2', dir).reasons[0], /needs an independent check/);
  const checked = unchecked.replace('- 2026-12-03: plan written.', '- 2026-12-03: plan written.\n- 2026-12-03: independent plan check: CLEAR.');
  assert.equal(canStart(checked, '2', dir).ok, true);
  assert.deepEqual(canStart(checked, '3', dir).reasons, ['step 3 comes after step 1, which is not checked off', 'step 3 comes after step 2, which is not checked off']);
  assert.match(canStart(checked, '4', dir).reasons[0], /step 4 comes after step 2/);
  const done = checked.replace('- [ ] 1.', '- [x] 1.').replace('- [ ] 2.', '- [x] 2.');
  assert.equal(canStart(done, '3', dir).ok, true);
  assert.equal(canStart(done, '4', dir).ok, true);
});

test('the command line prints the verdict and exits 1 on a problem, 2 on bad usage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-plan-'));
  const file = path.join(dir, 'plan.md');
  const run = (...a) => spawnSync(process.execPath, [path.join(here, 'plan.mjs'), ...a], { cwd: dir, encoding: 'utf8' });
  fs.writeFileSync(file, MAJOR());
  assert.match(run(file).stdout, /^plan holds \(major: 2 premises/);
  assert.match(run(file, '--verify').stdout, /every premise with a command still holds/);
  assert.match(run(file, '--can-start', '2').stdout, /^step 2 may start/);
  const held = run(file, '--can-start', '3');
  assert.equal(held.status, 1);
  assert.match(held.stderr, /step 3 may not start:\n {2}owner decision D1 is open/);
  fs.writeFileSync(file, MAJOR({ risks: '- Unknown unknowns' }));
  assert.equal(run(file).status, 1);
  assert.equal(run().status, 2);
  assert.equal(run(file, '--can-start').status, 2);
  assert.equal(run(path.join(dir, 'none.md')).status, 2);
});

const NO_DECISIONS = (o = {}) => MAJOR({ decisions: 'none', ...o }).replace(/\| # \|[^\n]*\n\| --- [^\n]*\n/, '');

test('a record lands at the end of Updates, dated, and a step that is not in Steps is refused', () => {
  const text = recordStep(NO_DECISIONS(), '2', 'FAIL', 'runs/2.md', { date: '2026-12-06' });
  assert.match(text, /independent plan check[^\n]*CLEAR\.\n- 2026-12-06: record step 2 FAIL: runs\/2\.md\n$/);
  assert.deepEqual(planProblems(text).problems, []);
  assert.match(recordStep(NO_DECISIONS(), '2', 'FAIL', 'r.md', { expected: true, date: '2026-12-06' }), /record step 2 FAIL \(expected\): r\.md\n$/);
  assert.throws(() => recordStep(NO_DECISIONS(), '9', 'PASS', 'r.md'), /no step 9 in Steps/);
  assert.throws(() => recordStep(NO_DECISIONS(), '2', 'PASS', 'r.md', { expected: true }), /--expected applies to a FAIL only/);
  // An old plan whose steps carry no number has no step n to record against.
  const old = NO_DECISIONS({ stepsText: '- [ ] Build it - done when green\n- [ ] Wire it - done when it answers' });
  assert.throws(() => recordStep(old, '1', 'PASS', 'r.md'), /no step 1 in Steps/);
  assert.match(canStart(old, '1', os.tmpdir()).reasons.join('\n'), /no step 1|Steps has no/);
});

test('after an unexpected FAIL the step is refused until a plan change is written; a PASS or an expected FAIL recorded after a plan change clears it, and no record without a plan change does', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-plan-'));
  const failed = recordStep(NO_DECISIONS(), '2', 'FAIL', 'runs/2.md', { date: '2026-12-06' });
  const refused = canStart(failed, '2', dir);
  assert.equal(refused.ok, false);
  assert.match(refused.reasons[0], /step 2's newest record is an unexpected FAIL .*runs\/2\.md\) and the plan has not changed since: add a line under Updates saying what changed, for example "- \d{4}-\d{2}-\d{2}: step 2 re-briefed after the FAIL: <what changed/);
  // Another step still starts: the block is per step.
  assert.equal(canStart(failed, '3', dir).ok, true);
  // A record of another step is not a plan change.
  assert.equal(canStart(recordStep(failed, '3', 'PASS', 'runs/3.md'), '2', dir).ok, false);
  // One line that is not a record is.
  const changed = `${failed.trimEnd()}\n- 2026-12-06: the brief for step 2 named the wrong branch; corrected.\n`;
  assert.equal(canStart(changed, '2', dir).ok, true);
  // The change must be newer than the FAIL: an older line does not unblock it.
  const older = NO_DECISIONS({ updates: '- 2026-12-03: plan written.\n- 2026-12-03: independent plan check: CLEAR.\n- 2026-12-04: scope note.' });
  assert.equal(canStart(recordStep(older, '2', 'FAIL', 'r.md'), '2', dir).ok, false);
  // An expected FAIL (the environment, known in advance) does not block.
  assert.equal(canStart(recordStep(NO_DECISIONS(), '2', 'FAIL', 'r.md', { expected: true }), '2', dir).ok, true);
  // F6: no later record of the step unblocks it: --record refuses until a plan change is written
  assert.throws(() => recordStep(failed, '2', 'PASS', 'r2.md'), /refused to record: step 2's newest record is an unexpected FAIL .*add a line under Updates/);
  assert.throws(() => recordStep(failed, '2', 'FAIL', 'r2.md', { expected: true }), /refused to record/);
  assert.throws(() => recordStep(failed, '2', 'FAIL', 'r2.md'), /refused to record/);
  // after the plan change the record is accepted, and a PASS clears the block
  assert.equal(canStart(recordStep(changed, '2', 'PASS', 'r2.md'), '2', dir).ok, true);
  // another step's records are not blocked by step 2
  assert.doesNotThrow(() => recordStep(failed, '3', 'PASS', 'r3.md'));
  // A record line is not read as an independent check.
  assert.equal(planProblems(failed).checks.length, 1);
});

test('the command line records a step, refuses an unknown step, and a refused re-brief names the line to add', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-plan-'));
  const file = path.join(dir, 'plan.md');
  const result = path.join(dir, 'result.md');
  const run = (...a) => spawnSync(process.execPath, [path.join(here, 'plan.mjs'), ...a], { cwd: dir, encoding: 'utf8' });
  fs.writeFileSync(file, NO_DECISIONS());
  fs.writeFileSync(result, 'RESULT: FAIL\n');
  assert.equal(run(file, '--can-start', '2').status, 0);
  const rec = run(file, '--record', '2', 'FAIL', result);
  assert.equal(rec.status, 0);
  assert.match(rec.stdout, /recorded step 2 FAIL in/);
  assert.match(fs.readFileSync(file, 'utf8'), /record step 2 FAIL: .*result\.md\n$/);
  const held = run(file, '--can-start', '2');
  assert.equal(held.status, 1);
  assert.match(held.stderr, /unexpected FAIL .* add a line under Updates/);
  const refused = run(file, '--record', '2', 'PASS', result);
  assert.equal(refused.status, 1, 'F6: --record refuses while the step is blocked');
  assert.match(refused.stderr, /refused to record: step 2's newest record is an unexpected FAIL/);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /record step 2 PASS/);
  const missing = run(file, '--record', '9', 'FAIL', result);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no step 9 in Steps/);
  assert.equal(run(file, '--record', '2', 'FAIL', path.join(dir, 'none.md')).status, 2);
  assert.equal(run(file, '--record', '2', 'MAYBE', result).status, 2);
  assert.equal(run(file, '--record', '2', 'PASS', result, '--expected', 'FAIL').status, 2);
  assert.equal(run(file, '--record', '3', 'FAIL', result, '--expected', 'FAIL').status, 0);
  assert.match(fs.readFileSync(file, 'utf8'), /record step 3 FAIL \(expected\)/);
  assert.equal(run(file, '--can-start', '3').status, 0);
});
