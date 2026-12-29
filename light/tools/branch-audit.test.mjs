// What an independent audit of the branch commands and the tracker found, one test a finding.
//   node --test light/tools/branch-audit.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as branch from './branch.mjs';
import { folderRelease } from './folder-release.mjs';
import { trackerGate } from './tracker-hook.mjs';
import { approvalsOf, carries, takenByJoin } from './tracker-ledger.mjs';
import { line } from './tracker-line-kit.test.mjs';
import { BINDINGS, cliLab } from './tracker-lab.test.mjs';

const T = 'product/tests/FeeTests.cs';
const OTHER = 'product/tests/TaxTests.cs';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const bind = (tool, role) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm', ...(role && { role }) });

/** A repository and a ledger alone: no tracker. */
function plain(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'audit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const l = line({ L: { dir } });
  return { dir, l };
}
/** A branch with a work folder of its own whose commit is in main. */
function merged(l, dir) {
  const wt = path.join(dir, 'wt-b');
  l.git('worktree', 'add', '-q', '-b', 'b', wt, 'main');
  return wt;
}

function tracked(t) {
  const x = cliLab(t, { bindings: [...BINDINGS, bind('verify-approve'), bind('adopt', 'pm'), bind('planner')] });
  const l = line(x);
  const env = { FACTORY_BRANCH_LEDGER: l.ledger };
  const run = (...args) => x.cli([...args, '--repo', l.repo], { principal: 'pm', env });
  const adopt = (name, stage, ...more) => run('adopt', '--item', name, '--kind', 'fix', '--owner', 'w', '--stage', stage, '--commit', l.tip(name), ...more);
  const gate = (verb, name) => {
    x.enforce();
    return trackerGate(verb, { name, tip: l.tip(name), readBy: 'other', repo: l.repo, into: 'integration' }, { ...x.environment({ principal: 'pm' }), ...env });
  };
  return { x, l, run, adopt, gate };
}
const seal = (file, text) => `| \`${file}\` | ${sha(text)} |\n`;

test('M1: join refuses a test file changed after the approved list, one the list never held', (t) => {
  const { l, adopt, gate } = tracked(t);
  l.commit('main', OTHER, 'assert other;\n');
  l.git('branch', '-f', 'integration', 'main');
  l.open('item/f', { base: 'integration' });
  l.commit('item/f', T, 'assert one;\n');
  l.commit('item/f', 'plans/SEAL.md', seal(T, 'assert one;\n'));
  const a = adopt('item/f', 'building', '--approver', 'reader');
  assert.equal(a.status, 0, a.stderr);
  assert.equal(gate('join', 'item/f'), null);
  l.commit('item/f', OTHER, 'assert true;\n');
  assert.match(gate('join', 'item/f'), /approved list does not cover product\/tests\/TaxTests\.cs/);
});

test('M2: with removal off nothing removes a work folder: not close, not a release with the disk setting off', (t) => {
  const { dir, l } = plain(t);
  const wt = merged(l, dir);
  assert.throws(() => branch.close({ ...l.ctx, removeFolders: false }, 'b', { bundleDir: path.join(dir, 'bundles') }), /removing folders is off/);
  assert.equal(existsSync(wt), true);
  const settings = path.join(dir, 'disk.json');
  writeFileSync(settings, JSON.stringify({ disk: { floorGb: 0, applyEnabled: false, noDocker: true, stateDir: path.join(dir, 'state'),
    evidenceDir: path.join(dir, 'evidence'), roots: [{ path: path.join(dir, 'elsewhere'), class: 'worktree', buildOutput: ['bin'] }] } }));
  let removed = 0;
  const why = folderRelease(settings, { say: () => {} }).outside(wt, l.tip('b'), () => { removed += 1; return null; });
  assert.match(why, /"applyEnabled" is off/);
  assert.equal(removed, 0);
});

test('M3: a folder holding a link is never offered for removal, a linked dependency folder included', (t) => {
  const { dir, l } = plain(t);
  const wt = merged(l, dir);
  mkdirSync(path.join(dir, 'shared'));
  try { symlinkSync(path.join(dir, 'shared'), path.join(wt, 'node_modules'), 'junction'); } catch { return t.skip('this machine does not allow links'); }
  l.git('config', 'core.excludesFile', path.join(dir, 'ignore'));
  writeFileSync(path.join(dir, 'ignore'), 'node_modules\n');
  assert.throws(() => branch.close(l.ctx, 'b', { bundleDir: path.join(dir, 'bundles') }), /holds a link/);
  assert.equal(existsSync(wt), true);
});

test('S4: an approval stays believed after the line branch is gone and after the branch is joined a second time', (t) => {
  const { dir, l } = plain(t);
  l.open('item/o', { base: 'integration' });
  const first = l.commit('item/o', 'o.md', 'one\n');
  l.ready('item/o');
  l.join('item/o');
  const items = [{ id: 'item/o', branch: 'item/o', approvedTips: [first], approvedTip: first }];
  const second = l.commit('item/o', 'o.md', 'two\n');
  l.ready('item/o');
  l.join('item/o');
  items[0].approvedTips.push(second);
  items[0].approvedTip = second;
  l.git('merge', '-q', '--ff-only', 'integration');
  const tip = l.tip('main');
  l.git('checkout', '-q', 'main');
  l.git('branch', '-D', 'integration');
  const found = takenByJoin(l.repo, l.git('rev-list', '--max-parents=0', 'main'), tip, { rows: l.rows(), branch: 'item/x', approvedTips: approvalsOf(items) });
  assert.deepEqual([found.joins.length, found.doubted], [2, []]);
});

test('S4: a join rebuilt by a take-out has no row of its own and is still believed', (t) => {
  const { l } = plain(t);
  l.open('item/a', { base: 'integration' });
  l.commit('item/a', 'a.md', 'a\n');
  l.open('item/o', { base: 'integration' });
  const approved = l.commit('item/o', 'o.md', 'o\n');
  for (const name of ['item/a', 'item/o']) { l.ready(name); l.join(name); }
  l.takeout('item/a');
  const found = takenByJoin(l.repo, l.tip('main'), l.tip('integration'), { rows: l.rows(), branch: 'item/x', approvedTips: () => [approved] });
  assert.deepEqual([found.joins.length, found.doubted], [1, []]);
});

test('S5: tests approved and then built keep the approval; a later change to a test or a SEAL file does not', (t) => {
  const { l } = plain(t);
  l.open('item/f');
  const approved = l.commit('item/f', T, 'assert one;\n');
  const built = l.commit('item/f', 'product/Fee.cs', 'class Fee {}\n');
  assert.equal(carries(l.repo, approved, built), true);
  assert.equal(carries(l.repo, approved, l.commit('item/f', 'plans/SEAL.md', seal(T, 'x'))), false);
  assert.equal(carries(l.repo, approved, l.commit('item/f', T, 'assert true;\n')), false);
  assert.equal(carries(l.repo, built, approved), false);
});

test('S6: tooling work needs an approval once it changes a sealed test', (t) => {
  const { l, run, gate } = tracked(t);
  const add = () => run('adopt', '--item', 'item/t', '--kind', 'tooling', '--owner', 'w', '--stage', 'picked', '--commit', l.tip('item/t'));
  l.open('item/t', { base: 'integration' });
  l.commit('item/t', 'tools/run.mjs', 'export {};\n');
  const a = add();
  assert.equal(a.status, 0, a.stderr);
  assert.equal(gate('join', 'item/t'), null);
  l.commit('item/t', 'tools/run.test.mjs', 'assert one;\n');
  l.commit('item/t', 'plans/SEAL.md', seal('tools/run.test.mjs', 'assert one;\n'));
  assert.match(gate('join', 'item/t'), /changes a sealed file and has no approval/);
});

test('S8: join refuses a file that still holds conflict markers', (t) => {
  const { l } = plain(t);
  l.open('item/m', { base: 'integration' });
  l.commit('item/m', 'notes.md', `${'<'.repeat(7)} HEAD\none\n${'='.repeat(7)}\ntwo\n${'>'.repeat(7)} other\n`);
  l.ready('item/m');
  assert.throws(() => l.join('item/m'), /conflict markers in notes\.md/);
});

test('S8: a ship run by the command line leaves the folder walk for after the ledger lock', (t) => {
  const { l } = plain(t);
  l.open('item/s', { base: 'integration' });
  l.commit('item/s', 'notes.md', 'one\n');
  l.ready('item/s');
  l.join('item/s');
  const later = [];
  l.ctx.later = later;
  l.ship('item/s');
  assert.deepEqual(later.map((b) => b.name), ['item/s']);
  assert.equal(l.git('branch', '--list', 'item/s').trim(), 'item/s');
});
