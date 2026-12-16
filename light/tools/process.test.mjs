// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mapProblems, describe, readMap } from './process.mjs';
import { install, PROFILES } from '../../init.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '..', '..');
const kitMap = () => JSON.parse(fs.readFileSync(path.join(kit, 'core', 'process.template.json'), 'utf8'));
const yes = { skillExists: () => true, toolExists: () => true };
const fresh = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-process-')));
const run = (cwd, tool, ...args) => spawnSync(process.execPath, [path.join(cwd, 'factory', 'tools', tool), ...args], { cwd, encoding: 'utf8' });

test('the kit\'s own map holds: every station has a skill, a doer and an exit, and every gate answer has a station', () => {
  const map = kitMap();
  assert.deepEqual(mapProblems(map, yes), []);
  assert.deepEqual(map.stations.map((s) => s.id), ['plan', 'tickets', 'spec', 'seal', 'build', 'review', 'release']);
  assert.match(describe(map).join('\n'), /1\. plan - [\s\S]*done when: node factory\/tools\/plan\.mjs <plan> {3}\(prints "plan holds"\)/);
});

test('a map that names a missing skill or tool, repeats a station, or leaves a gate answer with no station is refused', () => {
  const map = kitMap();
  const missing = mapProblems(map, { skillExists: (n) => n !== 'testing', referenceExists: (n, r) => !(n === 'factory' && r === 'review'), toolExists: (t) => !t.endsWith('seal.mjs') }).join('\n');
  assert.match(missing, /station "review": the reference "review" of the skill "factory" is not installed \(factory\/skills\/factory\/references\/review\.md\)/);
  assert.match(missing, /anytime: the skill "testing" is not installed/);
  assert.match(mapProblems({ ...map, stations: map.stations.map((s) => (s.id === 'spec' ? { ...s, reference: 'Spec File' } : s)) }, yes).join('\n'), /station "spec": a "reference" is a name in lower case/);
  assert.match(missing, /station "seal", exit: factory\/tools\/seal\.mjs is not installed/);
  const bad = kitMap();
  bad.stations[2].id = 'plan';
  bad.stations[4].gate = ['build'];
  delete bad.stations[5].exit;
  bad.stations[6].exit = { command: 'node factory/tools/gate.mjs <item>' };
  bad.anytime.push({ when: 'always' });
  const said = mapProblems(bad, yes).join('\n');
  for (const re of [/station "plan": written twice/, /no station takes the gate's "prove"/, /station "review": no exit/, /station "release", exit: the command names nothing it "prints"/, /an "anytime" line needs "when" and "skill"/]) assert.match(said, re);
  assert.match(mapProblems({ version: 2, stations: [] }, yes).join('\n'), /version 2[\s\S]*no stations/);
});

test('a station with no "reference" reads as before: an older map names only its skill', () => {
  const old = kitMap();
  for (const s of old.stations) if (s.reference) { s.skill = `factory-${s.reference}`; delete s.reference; }
  assert.deepEqual(mapProblems(old, yes), []);
  const said = describe(old).join('\n');
  assert.match(said, /3\. spec - .*\n {3}skill: factory\/skills\/factory-spec\/SKILL\.md\n {3}who:/);
  assert.doesNotMatch(said, /reference:/);
  assert.match(describe(kitMap()).join('\n'), /3\. spec - .*\n {3}skill: factory\/skills\/factory\/SKILL\.md\n {3}reference: factory\/skills\/factory\/references\/spec\.md\n {3}who:/);
});

for (const profile of PROFILES) {
  test(`a fresh ${profile} install has a process whose every skill and tool is there`, () => {
    const target = fresh();
    install(target, { profile });
    const r = run(target, 'process.mjs', '--check');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /the process holds: 7 stations, every skill, reference and tool installed/);
    assert.match(run(target, 'process.mjs').stdout, /5\. build - [\s\S]*skill: factory\/skills\/factory\/SKILL\.md\n {3}reference: factory\/skills\/factory\/references\/build\.md[\s\S]*At any station:/);
    fs.rmSync(path.join(target, 'factory', 'skills', 'factory', 'references', 'build.md'));
    assert.match(run(target, 'process.mjs', '--check').stderr, /station "build": the reference "build" of the skill "factory" is not installed/);
    fs.rmSync(path.join(target, 'factory', 'skills', 'factory'), { recursive: true });
    assert.match(run(target, 'process.mjs', '--check').stderr, /the skill "factory" is not installed/);
  });
}

// End to end: a fresh install, a real small product, real tests, and every station's own command.
test('end to end: an installed kit takes one work item from a plan to released, by the process map alone', () => {
  const target = fresh();
  install(target);
  const p = (...a) => run(target, 'process.mjs', ...a);
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(target, rel)), { recursive: true }); fs.writeFileSync(path.join(target, rel), text); };
  assert.equal(readMap(target).stations.length, 7);

  // 1. Plan. A plan with a premise that has no check does not hold; fixed, it holds and names its next step.
  const plan = (premise, answer, done = [' ', ' ']) => `# Invoice total plan (3 Dec 2026)
Size: medium - one work item in one module.
Status: plan.

## Goal and done
A clerk sees an invoice's total; done when work/01-invoice-total is released and its sealed tests pass.

## Premises (each verified, with the check)
${premise}

## Requirements checklist (source per line)
- [ ] The total is the sum of quantity times price - \`requirements.md\` R1
- [ ] A quantity that is not a number is refused - \`requirements.md\` R2

## Owner decisions (asked before dispatch)
| # | Decision | Recommendation | Blocks steps | Answer (record) |
|---|---|---|---|---|
| D1 | Round totals to two places | Yes | 2 | ${answer} |

## Steps (fixed; at most one fix round each)
- [${done[0]}] 1. Write the work item - spec session - requirements -> item.md - done when criteria hold
- [${done[1]}] 2. Build, seal, prove, review and release it - done when the gate prints next: done
`;
  write('requirements.md', '# Requirements\n- R1 the total is the sum\n- R2 a bad quantity is refused\n');
  write('plans/invoice.md', plan('- The requirements name two rules', 'pending'));
  let r = p('--plan', 'plans/invoice.md');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /the plan does not hold yet \(1\):\n {2}a premise has no check/);
  const premise = '- The requirements name two rules - check: `node -e "console.log(require(\'fs\').readFileSync(\'requirements.md\',\'utf8\').split(\'- R\').length-1)"` => 2';
  write('plans/invoice.md', plan(premise, 'pending'));
  r = p('--plan', 'plans/invoice.md');
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /next open step: 1\nbefore dispatching it: node factory\/tools\/plan\.mjs plans\/invoice\.md --can-start 1/);
  assert.match(run(target, 'plan.mjs', 'plans/invoice.md', '--can-start', '1').stdout, /step 1 may start/);
  // The owner's open decision holds step 2, and a premise that goes stale holds every step.
  assert.match(run(target, 'plan.mjs', 'plans/invoice.md', '--can-start', '2').stderr, /owner decision D1 is open and blocks step 2/);
  write('requirements.md', '# Requirements\n- R1 the total is the sum\n');
  assert.match(run(target, 'plan.mjs', 'plans/invoice.md', '--can-start', '1').stderr, /a premise no longer holds/);
  write('requirements.md', '# Requirements\n- R1 the total is the sum\n- R2 a bad quantity is refused\n');

  // 2. Spec. The unfilled form stands at the spec station; a build-step criterion is refused; a good item passes.
  const item = 'work/01-invoice-total';
  fs.mkdirSync(path.join(target, item), { recursive: true });
  fs.copyFileSync(path.join(target, 'factory', 'item.md'), path.join(target, item, 'item.md'));
  assert.match(p(item).stdout, /station spec - [\s\S]*skill: factory\/skills\/factory\/SKILL\.md\nreference: factory\/skills\/factory\/references\/spec\.md[\s\S]*done when: node factory\/tools\/criteria\.mjs work\/01-invoice-total/);
  const itemText = (criterion, review = '', release = '') => `# See an invoice's total

## Objective
A clerk opens an invoice and sees its total.

## Criteria
- ${criterion}
- Given a line whose quantity is not a number, when the clerk opens the invoice, then the invoice is refused with the line named.

## Counterfactuals
- C1: with the multiplication removed, the total shows 0
- C2: with the number check removed, a total is shown

## Seal

## Review
${review}

## Release
${release}
`;
  write(`${item}/item.md`, itemText('Given two lines, when the builder works, then it implements the total function.'));
  assert.match(run(target, 'criteria.mjs', item).stderr, /implementation word|build step/);
  const good = 'Given lines of 2 at 3.50 and 1 at 4.00, when the clerk opens the invoice, then the total shows 11.00.';
  write(`${item}/item.md`, itemText(good));
  assert.match(run(target, 'criteria.mjs', item).stdout, /criteria hold/);
  write('plans/invoice.md', plan(premise, 'factory/decisions/2026-12-03-rounding.md', ['x', ' ']));
  assert.match(run(target, 'plan.mjs', 'plans/invoice.md', '--can-start', '2').stdout, /step 2 may start/);

  // 3. Build (the default order builds first). The station names the build reference and the gate lets it start.
  r = p(item);
  assert.match(r.stdout, /station build - [\s\S]*before starting: node factory\/tools\/gate\.mjs work\/01-invoice-total --can-start build/);
  assert.match(run(target, 'gate.mjs', item, '--can-start', 'build').stdout, /build may start/);
  write('package.json', '{ "type": "module" }\n');
  const code = (body) => `export function total(lines) {\n  let sum = 0;\n  for (const l of lines) {\n    ${body}\n    sum += l.quantity * l.price;\n  }\n  return sum.toFixed(2);\n}\n`;
  write('src/total.mjs', code('// no check yet'));
  write(`${item}/3-build.md`, 'built: seams, logic\nReal path: none - no port\n');

  // 4. Seal. A session that did not build writes real tests; the seal names the command the gate will run.
  assert.match(p(item).stdout, /station seal - [\s\S]*who: a session that does not build this item/);
  write('tests/sealed/total.test.mjs', `import test from 'node:test';
import assert from 'node:assert/strict';
import { total } from '../../src/total.mjs';
test('C1 the total is the sum of quantity times price', () => { assert.equal(total([{ quantity: 2, price: 3.5 }, { quantity: 1, price: 4 }]), '11.00'); });
test('C2 a quantity that is not a number is refused, and a number beside it is not', () => {
  assert.throws(() => total([{ quantity: 'two', price: 1 }]), /line 1/);
  assert.equal(total([{ quantity: 2, price: 1 }]), '2.00');
});
`);
  const sealed = `node --test tests/sealed/total.test.mjs`;
  assert.match(run(target, 'seal.mjs', item, '--command', sealed, 'tests/sealed').stdout, /sealed 1 files/);
  assert.match(p(item).stdout, /the gate says:\n {2}the seal holds no red proof: run node factory\/tools\/seal\.mjs work\/01-invoice-total --red/);
  // Shown red first: the test was run against a broken copy and failed. The gate waits for that proof.
  assert.match(run(target, 'gate.mjs', item, '--can-start', 'review').stderr, /the seal holds no red proof: run node factory\/tools\/seal\.mjs work\/01-invoice-total --red/);
  assert.match(run(target, 'seal.mjs', item, '--red', `entry :: ${sealed} :: the number check removed from total :: not ok 2 - C2 a quantity that is not a number is refused`).stdout, /added 1 red proofs/);
  assert.match(run(target, 'seal.mjs', item, '--check').stdout, /the seal holds/);

  // 5. Prove. The gate runs the sealed tests itself: red on the unfinished code, green once the builder fixes it.
  assert.match(p(item).stdout, /station build - [\s\S]*done when: node factory\/tools\/gate\.mjs work\/01-invoice-total --prove/);
  r = run(target, 'gate.mjs', item, '--prove');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the sealed command exited 1/);
  assert.equal(run(target, 'gate.mjs', item, '--can-start', 'review').status, 1);
  write('src/total.mjs', code('if (typeof l.quantity !== \'number\') throw new Error(`line ${lines.indexOf(l) + 1}: the quantity is not a number`);'));
  assert.match(run(target, 'gate.mjs', item, '--prove').stdout, /sealed: exit 0[\s\S]*proven at/);

  // A proven item with no real-path line in its build note is not let into review.
  write(`${item}/3-build.md`, 'built: seams, logic\n');
  assert.match(run(target, 'gate.mjs', item, '--can-start', 'review').stderr, /holds no line starting "Real path:"/);
  write(`${item}/3-build.md`, 'built: seams, logic\nReal path: none - no port\n');

  // 6. Review, by a session that did not build; then 7. release.
  assert.match(p(item).stdout, /station review - [\s\S]*skill: factory\/skills\/factory\/SKILL\.md\nreference: factory\/skills\/factory\/references\/review\.md/);
  assert.match(run(target, 'gate.mjs', item, '--can-start', 'review').stdout, /review may start/);
  write(`${item}/item.md`, itemText(good, 'Principle: the error names no line (src/total.mjs:4)'));
  assert.match(p(item).stdout, /station build - [\s\S]*the review named/);
  write(`${item}/item.md`, itemText(good, 'clear'));
  assert.match(p(item).stdout, /station release - [\s\S]*done when: node factory\/tools\/gate\.mjs work\/01-invoice-total {3}\(prints "next: done"\)/);
  write(`${item}/item.md`, itemText(good, 'clear', 'Version: v0.1.0 - a clerk sees an invoice\'s total'));
  assert.match(run(target, 'gate.mjs', item).stdout, /next: done/);
  assert.match(p(item).stdout, /is released: nothing is next/);
  write('plans/invoice.md', plan(premise, 'factory/decisions/2026-12-03-rounding.md', ['x', 'x']));
  assert.match(p('--plan', 'plans/invoice.md').stdout, /every step is checked off: the plan is done/);

  // A sealed test edited after release stops the item, and the process says so.
  write('tests/sealed/total.test.mjs', 'import test from \'node:test\';\ntest(\'nothing\', () => {});\n');
  r = p(item);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /is stopped: the seal is broken/);
});

test('a tool run through a linked folder still runs: it does not exit silently with nothing printed', (t) => {
  const target = fresh();
  install(target, { profile: 'harness' });
  const link = path.join(fresh(), 'linked');
  try { fs.symlinkSync(target, link, 'dir'); } catch { return t.skip('this machine does not allow links'); }
  for (const [tool, args, says] of [['process.mjs', ['--check'], /the process holds/], ['gate.mjs', ['work/none'], /next: item/], ['seal.mjs', [], /usage/], ['criteria.mjs', [], /usage/], ['supervise.mjs', ['takeover'], /\S/]]) {
    const r = spawnSync(process.execPath, [path.join(link, 'factory', 'tools', tool), ...args], { cwd: link, encoding: 'utf8' });
    assert.match(`${r.stdout}${r.stderr}`, says, `${tool} printed nothing through a link`);
  }
});
