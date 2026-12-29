// The builder's own tests of the one approval command: its list, its refusals, and what the gate compares.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { trackerGate } from './tracker-hook.mjs';
import { line } from './tracker-line-kit.test.mjs';
import { BINDINGS, cliLab } from './tracker-lab.test.mjs';

const bind = (tool, role) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm', ...(role && { role }) });
const TEST = 'product/tests/FeeTests.cs';

function lab(t) {
  const x = cliLab(t, { bindings: [...BINDINGS, bind('verify-approve'), bind('adopt', 'pm'), bind('planner')] });
  const l = line(x);
  const env = { FACTORY_BRANCH_LEDGER: l.ledger };
  const run = (...args) => x.cli([...args, '--repo', l.repo], { principal: 'pm', env });
  const put = (name, file, text) => {
    l.git('checkout', '-q', name);
    mkdirSync(dirname(join(l.repo, file)), { recursive: true });
    writeFileSync(join(l.repo, file), text);
    l.git('add', file);
    l.git('commit', '-qm', file);
    const tip = l.git('rev-parse', 'HEAD');
    l.git('checkout', '-q', 'main');
    return tip;
  };
  const adopt = (name, commit, ...more) => run('adopt', '--item', name, '--kind', 'fix', '--owner', 'w', '--stage', 'building', '--commit', commit, ...more);
  const approve = (name, commit, ...more) => run('approve', '--item', name, '--commit', commit, '--approver', 'reader', ...more);
  const gate = (verb, name) => {
    x.enforce();
    return trackerGate(verb, { name, tip: l.tip(name), readBy: 'other', repo: l.repo, into: 'integration' }, { ...x.environment({ principal: 'pm' }), ...env });
  };
  const row = (file, text) => `| File | SHA-256 |\n|---|---|\n| \`${file}\` | ${createHash('sha256').update(text).digest('hex')} |\n`;
  return { l, run, put, adopt, approve, gate, row };
}

test('the list is the branch\'s own SEAL.md rows; a stale row and a test without one are refused', (t) => {
  const x = lab(t);
  x.l.open('item/f');
  const bare = x.put('item/f', TEST, 'assert 1\r\n');
  assert.equal(x.adopt('item/f', bare).status, 0);
  assert.match(x.gate('ready', 'item/f'), /without a list of sealed files/);
  assert.match(x.approve('item/f', bare).stderr, /no SEAL.md row and no --file for product\/tests\/FeeTests.cs/);
  const stale = x.put('item/f', 'plans/SEAL.md', x.row(TEST, 'other\n'));
  assert.match(x.approve('item/f', stale).stderr, /does not match/);
  const good = x.put('item/f', 'plans/SEAL.md', x.row(TEST, 'assert 1\n'));
  assert.match(x.approve('item/f', good).stdout, /1 sealed file/);
  assert.equal(x.gate('ready', 'item/f'), null);
  x.put('item/f', TEST, 'assert true\n');
  for (const verb of ['ready', 'join']) assert.match(x.gate(verb, 'item/f'), /approval is void, sealed product\/tests\/FeeTests.cs/);
});

test('product code with an empty list needs a reason; --file names a test the branch start already holds; the owner cannot approve', (t) => {
  const x = lab(t);
  x.l.open('item/g');
  const code = x.put('item/g', 'product/Fee.cs', 'class Fee {}');
  assert.match(x.adopt('item/g', code, '--approver', 'reader').stderr, /changes product code and its list is empty.*between main and \w+: none/);
  const said = x.adopt('item/g', code, '--approver', 'reader', '--no-sealed-tests', 'no behaviour changes');
  assert.match(said.stdout, /no sealed files/, said.stderr);
  assert.equal(x.gate('join', 'item/g'), null);
  assert.equal(JSON.parse(x.run('list', '--json').stdout).items.find((i) => i.item === 'item/g').noSealedTests, 'no behaviour changes');
  assert.match(x.run('approve', '--item', 'item/g', '--commit', code, '--approver', 'w', '--no-sealed-tests', 'r').stderr, /owner, sealer or builder/);
  x.l.open('test/h');
  const held = x.put('test/h', TEST, 'assert 1');
  x.l.open('item/h', { base: 'test/h' });
  assert.match(x.adopt('item/h', held, '--approver', 'reader', '--file', TEST).stderr, /not item\/h's own/);
  const own = x.put('item/h', 'product/Fee.cs', 'class Fee {}');
  assert.equal(x.adopt('item/h', own, '--approver', 'reader', '--file', TEST).status, 0);
  x.put('item/h', TEST, 'assert true');
  assert.match(x.gate('join', 'item/h'), /approval is void/);
});
