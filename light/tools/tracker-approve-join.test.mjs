// The builder's own: a join whose every fact reads true is taken in, and the same join without its approval is not.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { line } from './tracker-line-kit.test.mjs';
import { BINDINGS, cliLab } from './tracker-lab.test.mjs';

const bind = (tool, role) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm', ...(role && { role }) });
const T = 'product/tests/FeeTests.cs';
const row = (text) => `| \`${T}\` | ${createHash('sha256').update(text).digest('hex')} |\n`;

for (const approved of [true, false]) {
  test(`another's joined change of a sealed test, ${approved ? 'approved at its tip, lists nothing' : 'not approved, needs --file and says why'}`, (t) => {
    const x = cliLab(t, { bindings: [...BINDINGS, bind('verify-approve'), bind('adopt', 'pm'), bind('planner')] });
    const l = line(x);
    const env = { FACTORY_BRANCH_LEDGER: l.ledger };
    const run = (...args) => x.cli([...args, '--repo', l.repo], { principal: 'pm', env });
    const adopt = (item, stage, ...more) => run('adopt', '--item', item, '--kind', 'fix', '--owner', 'w', '--stage', stage, '--commit', l.tip(item), ...more);
    l.commit('main', T, 'assert strict;\n');
    l.git('branch', '-f', 'integration', 'main');
    l.open('item/x', { base: 'integration' });
    l.open('item/o', { base: 'integration' });
    l.commit('item/o', T, 'assert stricter;\n');
    l.commit('item/o', 'plans/SEAL.md', row('assert stricter;\n'));
    if (approved) assert.equal(adopt('item/o', 'approved', '--approver', 'reader').status, 0);
    l.ready('item/o');
    l.join('item/o');
    l.git('checkout', '-q', 'item/x');
    l.git('merge', '-q', '--no-ff', '-m', 'take the line', 'integration');
    l.git('checkout', '-q', 'main');
    l.commit('item/x', 'product/Fee.cs', 'class Fee {}');
    assert.equal(adopt('item/x', 'building').status, 0);
    const approve = (...more) => run('approve', '--item', 'item/x', '--commit', l.tip('item/x'), '--approver', 'reader', '--no-sealed-tests', 'r', ...more);
    const first = approve();
    if (approved) assert.match(first.stdout, /no sealed files/, first.stderr);
    else {
      assert.match(first.stderr, /FeeTests.*join of item\/o \(\w+\) is not believed: item\/o has no approval of its own for that tip.*--file/);
      assert.match(approve('--file', T).stdout, /1 sealed file/);
    }
  });
}
