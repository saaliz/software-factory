// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan, report, items, itemBlocks, planBlocks } from './blocked.mjs';
import { canStart, gaps, sections, prove } from './gate.mjs';
import { seal } from './seal.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-blocked-')));
  fs.mkdirSync(path.join(root, 'tests', 'sealed'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(total())\n');
  return root;
};
const write = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const ITEM = ({ gapLines = '', answers = '', review = '', release = '' } = {}) => `# Total

## Criteria
- A clerk sees the total

## Gaps
${gapLines}

## Answers
${answers}

## Seal

## Review
${review}

## Release
${release}
`;
const GREEN = 'node -e "process.exit(0)"', RED = 'node -e "process.exit(3)"';
const kinds = (blocks) => blocks.map((b) => [b.kind, b.route]);

test('a gap holds the first step until a decision file that exists answers it', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM({ gapLines: '- G1: is the total rounded up or to nearest?\n- G2 (owner): may a refund show as a negative total?' }));
  const r = canStart(root, 'work/01-total', 'tests');
  assert.equal(r.ok, false);
  assert.match(r.reasons.join('\n'), /gap G1 is open \(no answer\): is the total rounded[^\n]* - the council skill answers it\ngap G2 is open \(no answer\)[^\n]* - the owner decides it/);
  write(root, 'work/01-total/item.md', ITEM({ gapLines: '- G1: rounding?', answers: '- G1: to nearest, said the panel' }));
  assert.match(canStart(root, 'work/01-total', 'tests').reasons[0], /its answer names no decision file/);
  write(root, 'work/01-total/item.md', ITEM({ gapLines: '- G1: rounding?', answers: '- G1: factory/decisions/2026-12-03-rounding.md' }));
  assert.match(canStart(root, 'work/01-total', 'tests').reasons[0], /names factory\/decisions\/2026-12-03-rounding\.md, which is not there/);
  write(root, 'factory/decisions/2026-12-03-rounding.md', '# Rounding\nTo nearest.\n');
  assert.equal(canStart(root, 'work/01-total', 'tests').ok, true);
  assert.deepEqual(gaps(root, sections(ITEM())), []);
});

test('open gaps go to the council, a ruling for one and a panel for several; the owner\'s go to the owner', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM({ gapLines: '- G1: rounding?' }));
  write(root, 'work/lane-a/02-refund/item.md', ITEM({ gapLines: '- G1: sign of a refund?\n- G2: currency of a refund?\n- G3 (owner): refunds in this release?' }));
  assert.deepEqual(items(root), ['work/01-total', 'work/lane-a/02-refund']);
  const one = itemBlocks(root, 'work/01-total', { hours: 0 });
  assert.deepEqual(one.map((b) => [b.kind, b.route, b.size]), [['gap', 'council', 'ruling']]);
  const two = itemBlocks(root, 'work/lane-a/02-refund', { hours: 0 });
  assert.deepEqual(two.map((b) => [b.kind, b.route, b.size, b.ids]), [['gap', 'council', 'panel', ['G1', 'G2']], ['owner-gap', 'owner', undefined, ['G3']]]);
  const text = report(scan(root, { hours: 0 })).join('\n');
  assert.match(text, /^3 blocked \(2 work items and 0 plans read\)\nfor the council[^\n]*:\n {2}work\/01-total \[gap, ruling\][^\n]*\n {2}work\/lane-a\/02-refund \[gap, panel\] 2 open gaps[^\n]*\nfor the owner[^\n]*:\n {2}work\/lane-a\/02-refund \[owner-gap\]/);
});

test('a broken seal goes to a test writer, a red proof to the builder, and a bad item to the spec step', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM());
  seal(root, 'work/01-total', ['tests/sealed'], new Date(), null, { command: RED }, ['entry :: c :: b :: f']);
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none - no port\n');
  prove(root, 'work/01-total');
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['red-proof', 'builder']]);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(true)\n');
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['broken-seal', 'test-writer']]);
  write(root, 'work/02-empty/item.md', '# Empty\n\n## Criteria\n\n## Seal\n\n## Review\n\n## Release\n');
  assert.deepEqual(kinds(itemBlocks(root, 'work/02-empty', { hours: 0 })), [['item-form', 'spec']]);
});

test('a review not clear goes to the builder once; after a fix round that did not clear it, to a panel', () => {
  const root = project();
  const named = 'Principle: a refund shows as a positive total (src/total.js:9)';
  write(root, 'work/01-total/item.md', ITEM());
  seal(root, 'work/01-total', ['tests/sealed'], new Date(), null, { command: GREEN }, ['entry :: c :: b :: f']);
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none - no port\n');
  prove(root, 'work/01-total');
  assert.deepEqual(itemBlocks(root, 'work/01-total', { hours: 0 }), []);
  write(root, 'work/01-total/item.md', ITEM({ review: named }));
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['review-not-clear', 'builder']]);
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none - no port\nAfter the review:\nfixed the sign\n');
  const loop = itemBlocks(root, 'work/01-total', { hours: 0 });
  assert.deepEqual(loop.map((b) => [b.kind, b.route, b.size]), [['fix-loop', 'council', 'panel']]);
  assert.match(loop[0].what, /not clear after 1 fix round[\s\S]*fix, split the item, or send it back to its plan/);
  write(root, 'work/01-total/item.md', ITEM({ review: 'clear', release: 'Version: v1' }));
  assert.deepEqual(itemBlocks(root, 'work/01-total', { hours: 0 }), []);
});

test('an item nothing has touched for the set hours is listed, unless it is done or already listed for a cause', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM());
  const later = Date.now() + 30.5 * 3600000;
  assert.deepEqual(itemBlocks(root, 'work/01-total', { hours: 24 }), []);
  const idle = itemBlocks(root, 'work/01-total', { hours: 24, now: later });
  assert.deepEqual(kinds(idle), [['idle', 'orchestrator']]);
  assert.match(idle[0].what, /nothing has moved for 30 hours; next is "tests"/);
  assert.deepEqual(itemBlocks(root, 'work/01-total', { hours: 0, now: later }), []);
  write(root, 'work/01-total/item.md', ITEM({ gapLines: '- G1: rounding?' }));
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 24, now: later })), [['gap', 'council']]);
});

const PLAN = ({ size = 'medium - one work item', answer = 'pending', premise = '- The file is there - check: `node -e "process.exit(require(\'fs\').existsSync(\'requirements.md\')?0:1)"` => exit 0', done = ' ', status = 'in progress', updates = '' } = {}) => `# Total plan
Size: ${size}.
Status: ${status}.

## Goal and done
A clerk sees the total; done when the item is released.

## Premises
${premise}

## Requirements checklist
- [ ] The total is the sum - \`requirements.md\` R1
### Not in scope
- none

## Owner decisions
| # | Decision | Recommendation | Blocks steps | Answer (record) |
|---|---|---|---|---|
| D1 | Round to two places | Yes | 2 | ${answer} |

## Risks
- none

## Landings
- Landing 1 = the item; one review, one full run.

## Steps
- [x] 1. Spec - done when criteria hold
- [${done}] 2. Build - done when proven

## Updates
- 2026-12-03: plan written.
${updates}`;

test('a plan lists its open owner decision that holds an open step, a missing check, a broken form and a stale premise', () => {
  const root = project();
  write(root, 'requirements.md', 'R1\n');
  write(root, 'plans/total.md', PLAN());
  let b = planBlocks(root, 'plans/total.md');
  assert.deepEqual(b.map((x) => [x.kind, x.route, x.ids]), [['owner-decision', 'owner', ['D1']]]);
  assert.match(b[0].what, /decision D1 is open and holds step 2: Round to two places \(recommended: Yes\)/);
  write(root, 'plans/total.md', PLAN({ answer: 'factory/decisions/2026-12-03-rounding.md' }));
  assert.deepEqual(planBlocks(root, 'plans/total.md', { verify: true }), []);
  fs.rmSync(path.join(root, 'requirements.md'));
  assert.deepEqual(kinds(planBlocks(root, 'plans/total.md')), []);
  assert.deepEqual(kinds(planBlocks(root, 'plans/total.md', { verify: true })), [['stale-premise', 'orchestrator']]);
  write(root, 'plans/total.md', PLAN({ size: 'major - two repositories', answer: 'OR-2026-12-03-ROUNDING' }));
  assert.match(planBlocks(root, 'plans/total.md')[0].what, /a major plan with no independent check/);
  write(root, 'plans/total.md', PLAN({ size: 'major - two repositories', answer: 'OR-2026-12-03-ROUNDING', updates: '- 2026-12-03: independent plan check: NOT CLEAR, 2 findings.\n' }));
  assert.match(planBlocks(root, 'plans/total.md')[0].what, /last independent check is not CLEAR/);
  write(root, 'plans/total.md', PLAN({ premise: '- The file is there' }));
  assert.deepEqual(kinds(planBlocks(root, 'plans/total.md')), [['plan-form', 'orchestrator']]);
  // A plan that is done, or whose steps are all ticked, blocks nothing.
  write(root, 'plans/total.md', PLAN({ status: 'done', premise: '- The file is there' }));
  assert.deepEqual(planBlocks(root, 'plans/total.md'), []);
  write(root, 'plans/total.md', PLAN({ done: 'x' }));
  assert.deepEqual(planBlocks(root, 'plans/total.md'), []);
});

test('the command line groups by who unblocks, exits 1 when something is blocked and 0 when nothing is', () => {
  const root = project();
  const run = (...a) => spawnSync(process.execPath, [path.join(here, 'blocked.mjs'), ...a], { cwd: root, encoding: 'utf8' });
  let r = run();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^nothing is blocked \(0 work items and 0 plans read\)/);
  write(root, 'requirements.md', 'R1\n');
  write(root, 'plans/total.md', PLAN());
  write(root, 'work/01-total/item.md', ITEM({ gapLines: '- G1: rounding?' }));
  r = run('--hours', '0');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^2 blocked \(1 work items and 1 plans read\)\nfor the council[^\n]*\n {2}work\/01-total \[gap, ruling\][^\n]*\nfor the owner[^\n]*\n {2}plans\/total\.md \[owner-decision\]/);
  const j = JSON.parse(run('--json', '--plans', 'plans/total.md').stdout);
  assert.deepEqual(j.blocks.map((b) => b.kind).sort(), ['gap', 'owner-decision']);
  assert.equal(run('--hours').status, 2);
  assert.equal(run('--what').status, 2);
});

test('an item held only by a missing red proof waits on a test writer, in either build order', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM());
  seal(root, 'work/01-total', ['tests/sealed'], new Date(), null, { command: GREEN });
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['no-red-proof', 'test-writer']]);
  write(root, 'factory/build-order', 'layered\n');
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none - no port\n');
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['no-red-proof', 'test-writer']]);
  seal(root, 'work/01-total', ['tests/sealed'], new Date(), 'the proof was missing', {}, ['entry :: c :: b :: f']);
  assert.deepEqual(itemBlocks(root, 'work/01-total', { hours: 0 }), []);
});

test('an item held only by a missing real-path line waits on the builder, in either build order', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM());
  seal(root, 'work/01-total', ['tests/sealed'], new Date(), null, { command: GREEN }, ['entry :: c :: b :: f']);
  assert.equal(prove(root, 'work/01-total').ok, true);
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['no-real-path', 'builder']]);
  assert.match(itemBlocks(root, 'work/01-total', { hours: 0 })[0].what, /Real path:/);
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none\n');
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['no-real-path', 'builder']]);
  write(root, 'factory/build-order', 'layered\n');
  assert.deepEqual(kinds(itemBlocks(root, 'work/01-total', { hours: 0 })), [['no-real-path', 'builder']]);
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none - no port\n');
  assert.deepEqual(itemBlocks(root, 'work/01-total', { hours: 0 }), []);
});

test('an item whose release waits for the whole run on a named machine is listed for the orchestrator, under its own kind', () => {
  const root = project();
  write(root, 'work/01-total/item.md', ITEM({ review: 'clear - nothing found' }));
  write(root, 'work/01-total/3-build.md', 'built\nReal path: none - no port\n');
  write(root, 'factory/full-run-host', 'studio\n');
  seal(root, 'work/01-total', ['tests/sealed'], new Date(), null, { command: GREEN, whole: GREEN }, ['entry :: c :: b :: f']);
  const was = process.env.FACTORY_HOST;
  process.env.FACTORY_HOST = 'laptop';
  try { prove(root, 'work/01-total'); } finally { if (was === undefined) delete process.env.FACTORY_HOST; else process.env.FACTORY_HOST = was; }
  const b = itemBlocks(root, 'work/01-total', { hours: 0 });
  assert.deepEqual(b.map((x) => [x.kind, x.route]), [['whole-run-held', 'orchestrator']]);
  assert.match(b[0].what, /limited to studio: prove the item there with node factory\/tools\/gate\.mjs work\/01-total --prove/);
  assert.match(report(scan(root, { hours: 0 })).join('\n'), /for the orchestrator:\n {2}work\/01-total \[whole-run-held\]/);
});
