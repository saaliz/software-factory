// Release A, item 12 (a project's own checks inside the proof) and item 21 (a finding carries its kind).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { seal } from './seal.mjs';
import { prove, proofProblems, canStart, reviewFindings, sections, KINDS } from './gate.mjs';
import { count, report } from './findings.mjs';

const item = 'work/01-sign-in';
const GREEN = 'node -e "process.exit(0)"';
const PROOF = 'entry :: node --test tests/sealed :: the check removed :: not ok 1 - a wrong password is refused';
const ITEM = (review = '') => `# Sign in\n\n## Criteria\n- A teacher signs in\n- A wrong password is refused\n\n## Seal\n\n## Review\n${review}\n\n## Release\n`;
const project = (review) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-checks-'));
  fs.mkdirSync(path.join(root, 'work', '01-sign-in'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'sealed'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'x\n');
  fs.writeFileSync(path.join(root, item, 'item.md'), ITEM(review));
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF]);
  return root;
};
const checks = (root, list) => { fs.mkdirSync(path.join(root, 'factory'), { recursive: true }); fs.writeFileSync(path.join(root, 'factory', 'checks.json'), JSON.stringify({ checks: list })); };
const say = (text) => `node -e "console.log('${text}')"`;

test('item 12: no checks file leaves the proof as it was; each listed check is kept apart with its own exit code', () => {
  const root = project();
  const plain = prove(root, item);
  assert.equal(plain.ok, true);
  assert.deepEqual(plain.record.runs.map((r) => r.name), ['sealed']);
  checks(root, [{ name: 'types', command: GREEN }, { name: 'lint', command: 'node -e "process.exit(4)"' }]);
  const r = prove(root, item);
  assert.equal(r.ok, false);
  assert.deepEqual(r.record.runs.map((x) => [x.name, x.kind ?? null, x.exitCode]), [['sealed', null, 0], ['check:types', 'check', 0], ['check:lint', 'check', 4]]);
  assert.equal(r.record.runs[2].command, 'node -e "process.exit(4)"');
  assert.match(r.reasons[0], /the check:lint command exited 4/);
  assert.match(proofProblems(root, item)[0], /the proof is red: the check:lint command exited 4/);
});

test('item 12: a check that exits 0 but did not print what it declares is red; one that printed it is clean', () => {
  const root = project();
  checks(root, [{ name: 'lint', command: say('0 files linted'), expect: '12 files linted' }]);
  const quiet = prove(root, item);
  assert.equal(quiet.ok, false);
  assert.equal(quiet.record.runs[1].exitCode, 0);
  assert.equal(quiet.record.runs[1].missingOutput, true);
  assert.match(quiet.reasons[0], /exited 0 but did not print "12 files linted"/);
  assert.match(proofProblems(root, item)[0], /did not print "12 files linted"/);
  assert.equal(canStart(root, item, 'review').ok, false);
  checks(root, [{ name: 'lint', command: say('12 files linted'), expect: '12 files linted' }]);
  assert.equal(prove(root, item).ok, true);
});

test('item 12: a checks file that cannot be read, or lists a check with no command, stops the proof; it is never skipped', () => {
  const root = project();
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'checks.json'), '{ not json');
  assert.match(prove(root, item).reasons[0], /checks\.json cannot be read/);
  checks(root, [{ name: 'x' }]);
  assert.match(prove(root, item).reasons[0], /needs a "name" and a "command"/);
  checks(root, [{ name: 'x', command: GREEN }, { name: 'x', command: GREEN }]);
  assert.match(prove(root, item).reasons[0], /used twice/);
  assert.equal(fs.existsSync(path.join(root, item, 'proof.json')), false);
});

test('item 21: a finding ends in one kind word; an unkinded one only warns at release in this release', () => {
  const review = 'clear\n- can follow: a long name in the total [readability]\n- can follow: a missing denial case [tests]\n- must fix: a route never registered';
  const s = sections(`## Review\n${review}\n`);
  assert.deepEqual(reviewFindings(s).map((f) => [f.kind, f.severity]), [['readability', 'can-follow'], ['tests', 'can-follow'], [null, 'must-fix']]);
  assert.ok(KINDS.includes('readability') && KINDS.length === 9);
  const root = project(review);
  assert.equal(prove(root, item).ok, true);
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\nReal path: none - no port\n');
  const r = canStart(root, item, 'release');
  assert.equal(r.ok, true, 'a missing kind does not refuse in release A');
  assert.match(r.warnings[0], /1 review finding not ending in a kind word/);
  const kinded = project('clear\n- can follow: x [wiring]');
  prove(kinded, item); fs.writeFileSync(path.join(kinded, item, '3-build.md'), 'built\nReal path: none - no port\n');
  assert.deepEqual(canStart(kinded, item, 'release').warnings, []);
});

test('item 21: the counter counts findings by kind over the work items, must-fix and can-follow alike', () => {
  const root = project('not clear: a route never registered [wiring]\n- must fix: a route never registered [wiring]\n- can follow: a name [readability]\n- can follow: one more [readability]\n- can follow: no kind here');
  fs.mkdirSync(path.join(root, 'work', '02-other'), { recursive: true });
  fs.writeFileSync(path.join(root, 'work', '02-other', 'item.md'), ITEM('clear\n1. can follow: slow loop [errors]'));
  const c = count(root);
  assert.equal(c.items, 2);
  assert.equal(c.total, 5);
  assert.deepEqual(c.kinds.wiring, { 'must-fix': 1, 'can-follow': 0 });
  assert.deepEqual(c.kinds.readability, { 'must-fix': 0, 'can-follow': 2 });
  assert.deepEqual(c.kinds.errors, { 'must-fix': 0, 'can-follow': 1 });
  assert.deepEqual(c.kinds.unkinded, { 'must-fix': 0, 'can-follow': 1 });
  assert.match(report(c), /5 findings in 2 work items/);
  const cli = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'findings.mjs'), '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).total, 5);
});

test('item 12: gate.mjs --checks says whether the project\'s checks are active', () => {
  const root = project();
  const run = () => spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'gate.mjs'), '--checks'], { cwd: root, encoding: 'utf8' });
  assert.match(run().stdout, /no project checks/);
  checks(root, [{ name: 'lint', command: GREEN, expect: 'ok' }]);
  assert.match(run().stdout, /1 project checks run by --prove:\n {2}lint: .*\(must print: ok\)/);
  fs.writeFileSync(path.join(root, 'factory', 'checks.json'), '{');
  assert.equal(run().status, 1);
});
