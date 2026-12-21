// Release A, item 23: the gate tests itself. Each case plants a wrong result that the gate, or the kit's verdict, must refuse. Release B adds cases (d) and (e).
// A case that passes here would be a real gap; each is a test that goes red if the gate lets the planted case through.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { seal } from './seal.mjs';
import { prove, proofFile, proofProblems, canStart } from './gate.mjs';
import { decide, stateRows } from './verify-rules.mjs';

const item = 'work/01-sign-in';
const GREEN = 'node -e "process.exit(0)"';
const PROOF = 'entry :: node --test tests/sealed :: the check removed :: not ok 1 - a wrong password is refused';
const ITEM = `# Sign in\n\n## Criteria\n- A teacher signs in\n- A wrong password is refused\n\n## Seal\n\n## Review\nclear\n\n## Release\n`;
const git = (root, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: root, encoding: 'utf8' });
/** A git project with built code, a seal and an honest proof; the proof's record is returned for planting. */
const proven = (withSeal = { command: GREEN }, reds = [PROOF], paths = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-self-'));
  fs.mkdirSync(path.join(root, 'work', '01-sign-in'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'sealed'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'x\n');
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(root, item, 'item.md'), ITEM);
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\nReal path: none - no port\n');
  const ok = git(root, 'init', '-q').status === 0;
  if (ok) { git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'build'); }
  seal(root, item, ['tests/sealed'], new Date(), null, withSeal, reds, paths);
  return { root, git: ok };
};
const plant = (root, change) => {
  const file = proofFile(root, item);
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify(change(rec)));
};

test('control: an honest proof is accepted, so the planted cases below fail for their own reason', () => {
  const { root } = proven();
  assert.equal(prove(root, item).ok, true);
  assert.deepEqual(proofProblems(root, item), []);
});

test('planted (a) a proof that scored no criterion: no sealed run in it, or a sealed run of zero rows, is refused', () => {
  const { root } = proven();
  prove(root, item);
  plant(root, (r) => ({ ...r, runs: [], ok: true }));
  assert.match(proofProblems(root, item).join(), /holds no sealed run, so it scored no criterion/);
  assert.equal(canStart(root, item, 'review').ok, false);
  // the verdict path: a sealed result with no criterion row is 0 of 0 and must never be a PASS
  const none = decide({ sealed: { rows: stateRows([]), totals: { criteria: 0, passed: 0 } }, quick: { result: 'green' }, qa: { first: 'CLEAR' }, counterfactual: { needed: 1, recorded: 1, green: [] } });
  assert.equal(none.verdict, 'FAIL');
  assert.match(none.reasons.join(), /scored no criterion/);
});

test('planted (b) a result from another commit: a proof of an older commit, an unknown commit, or no commit is refused', () => {
  const { root, git: hasGit } = proven();
  if (!hasGit) return;
  prove(root, item);
  const first = JSON.parse(fs.readFileSync(proofFile(root, item), 'utf8')).commit;
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'export const a = 2;\n');
  git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'a later change');
  assert.match(proofProblems(root, item).join(), /the code changed since the proof/);
  plant(root, (r) => ({ ...r, commit: '0'.repeat(40) }));
  assert.match(proofProblems(root, item).join(), /names a commit this repository does not hold/);
  plant(root, (r) => ({ ...r, commit: null }));
  assert.match(proofProblems(root, item).join(), /names no commit/);
  assert.equal(canStart(root, item, 'release').ok, false);
  assert.match(first, /^[0-9a-f]{40}$/);
  // the verdict path: a sealed result that is not on the tip is rerun, never a pass
  const stale = decide({ sealed: { rows: stateRows([{ code: 'T-1', result: 'passed' }]), stale: true }, quick: { result: 'green' }, qa: { first: 'CLEAR' }, counterfactual: { needed: 1, recorded: 1, green: [] } });
  assert.notEqual(stale.verdict, 'PASS');
});

test('planted (c) a sealed test with no recorded red proof or counterfactual: the gate refuses the proof, the verdict refuses the pass', () => {
  // What exists: seal.mjs --red (the red proof, form 2 seals) and verify.mjs counterfactual / fail-first (the verdict path).
  const { root } = proven({ command: GREEN }, []);
  assert.equal(prove(root, item).ok, false);
  assert.match(prove(root, item).reasons.join(), /the seal holds no red proof/);
  const passed = { rows: stateRows([{ code: 'T-1', result: 'passed' }]) };
  const base = { sealed: passed, quick: { result: 'green' }, qa: { first: 'CLEAR' } };
  for (const cf of [null, { needed: 1, recorded: 0, green: [] }]) {
    const d = decide({ ...base, counterfactual: cf });
    assert.equal(d.verdict, 'FAIL');
    assert.match(d.reasons.join(), /no recorded counterfactual/);
  }
  const green = decide({ ...base, counterfactual: { needed: 1, recorded: 1, green: ['T-1'] } });
  assert.equal(green.verdict, 'FAIL');
  assert.match(green.reasons.join(), /counterfactual stayed green/);
});

// Release B. A stand-in for a project's own command: prints lines, then exits with a code.
const say = (lines, code = 0) => `node -e "${[].concat(lines).map((l) => `console.log('${l}');`).join('')}process.exit(${code})"`;

test('planted (d) a proof that never made the call the seal names, or made another, or says green over a wrong last line, is refused', () => {
  const real = `sign-in :: ${say('200 signed in')} :: 200 signed in`;
  const denied = `sign-in :: ${say('403 not allowed', 1)} :: 403 not allowed`;
  const { root } = proven({ command: GREEN }, [PROOF], { real: [real], denied: [denied] });
  assert.equal(prove(root, item).ok, true);
  assert.deepEqual(proofProblems(root, item), []);
  const honest = fs.readFileSync(proofFile(root, item), 'utf8');
  const again = () => fs.writeFileSync(proofFile(root, item), honest);
  // the calls taken out of the record, which still says ok
  plant(root, (r) => ({ ...r, runs: r.runs.filter((x) => x.name === 'sealed'), ok: true }));
  assert.match(proofProblems(root, item).join(), /holds no run of the real path of "sign-in", which the seal names/);
  assert.match(proofProblems(root, item).join(), /holds no run of the denied call of "sign-in"/);
  assert.equal(canStart(root, item, 'review').ok, false);
  // an easier command run in the real call's name
  again();
  plant(root, (r) => ({ ...r, runs: r.runs.map((x) => (x.kind === 'real' ? { ...x, command: 'echo 200 signed in' } : x)) }));
  assert.match(proofProblems(root, item).join(), /holds no run of the real path of "sign-in"/);
  // a denied call that was let through, recorded under "ok": true
  again();
  plant(root, (r) => ({ ...r, ok: true, runs: r.runs.map((x) => (x.kind === 'denied' ? { ...x, last: '200 signed in', missingOutput: true } : x)) }));
  assert.match(proofProblems(root, item).join(), /the proof is red: the denied call of "sign-in" ended in "200 signed in", not in "403 not allowed"/);
  assert.equal(canStart(root, item, 'review').ok, false);
  // a port left "not built" is never proven, whatever is in the item's folder
  const waiting = proven({ command: GREEN }, [PROOF], { real: ['sign-in :: not built'] });
  assert.equal(prove(waiting.root, item).ok, false);
  fs.writeFileSync(proofFile(waiting.root, item), honest);
  assert.equal(canStart(waiting.root, item, 'review').ok, false);
  assert.match(canStart(waiting.root, item, 'review').reasons.join(), /the seal says "sign-in" is not built/);
});

test('planted (e) a wiring pair that compared nothing, or that left a declared name out, recorded under "ok": true, is refused', () => {
  const { root } = proven();
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  const wiring = (declared, registered) => fs.writeFileSync(path.join(root, 'factory', 'wiring.json'), JSON.stringify({ pairs: [{ name: 'handlers', declared, registered }] }));
  // the declared list printed nothing: 0 missing of 0 is not a pass
  wiring(say([]), say(['sign-in']));
  const none = prove(root, item);
  assert.equal(none.ok, false);
  assert.match(none.reasons.join(), /compared nothing: its declared command printed no name/);
  plant(root, (r) => ({ ...r, ok: true }));
  assert.match(proofProblems(root, item).join(), /the proof is red: the wiring pair "handlers" compared nothing/);
  // a declared name with no registration
  wiring(say(['sign-in', 'sign-out']), say(['sign-in']));
  assert.equal(prove(root, item).ok, false);
  plant(root, (r) => ({ ...r, ok: true }));
  assert.match(proofProblems(root, item).join(), /the wiring pair "handlers" has 1 declared and not registered: sign-out/);
  assert.equal(canStart(root, item, 'review').ok, false);
});
