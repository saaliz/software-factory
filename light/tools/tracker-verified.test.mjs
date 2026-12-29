import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join as at_ } from 'node:path';
import { test } from 'node:test';
import { kindOf, kindOfFiles, ledgerStates, withLedger } from './tracker-ledger.mjs';
import { verifiedFixes, verifiedText } from './tracker-views.mjs';

const repo = mkdtempSync(at_(tmpdir(), 'verified-'));
process.on('exit', () => rmSync(repo, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo }).toString().trim();
git('init', '-q');
// One commit of one file, on the one before it: [parent, commit].
const commit = (file) => {
  mkdirSync(at_(repo, dirname(file)), { recursive: true });
  writeFileSync(at_(repo, file), file);
  git('add', file);
  git('commit', '-qm', file);
  return git('rev-parse', 'HEAD');
};
commit('start');
const product = commit('product/a.cs');
const other = commit('product/b.cs');
const tool = commit('tooling/c.mjs');

const period = { from: Date.parse('2026-12-26T00:00:00Z'), to: Date.parse('2026-12-26T10:00:00Z') };
const used = (n) => ({ session: 's', input: n, output: n, cacheWrite: n, cacheRead: 100 * n });
const join = (branch, tokens, tip = product, at = '2026-12-26T01:00:00Z') =>
  ({ at, verb: 'join', state: 'joined', branch, tokens, tip, mergeCommit: tip });
const ship = (branch, more = {}, at = '2026-12-26T02:00:00Z') =>
  ({ at, verb: 'ship', state: 'shipped', branch, verdict: 'pass', testReceiptSha256: 'ab', ...more });
const measured = (rows, items = []) => verifiedFixes(rows, items, period, repo);

test('a transcript shared by several branches counts once, at its latest total', () => {
  const m = measured([
    join('item/a', { '/w.jsonl': used(1000) }), join('item/b', { '/w.jsonl': used(2000) }, other),
    join('tool/c', { '/x.jsonl': used(500) }, tool), ship('item/a'), ship('item/b'), ship('tool/c', { verdict: 'not-worse' }),
    join('item/later', { '/w.jsonl': used(9000) }, product, '2026-12-26T11:00:00Z'),
  ]);
  assert.deepEqual(m.shipped, { fix: 2, cut: 0, 'tooling and tests': 1, unknown: 0 });
  assert.deepEqual([m.transcripts, m.rateTokens, m.tokens.cacheRead], [2, 7500, 250000]);
  assert.equal(m.perHour, 0.2);
  assert.equal(m.perMillion, 2 / 0.0075);
});

test('no ship in the period reads not measured, never zero', () => {
  const m = measured([join('item/a', { '/w.jsonl': used(1) }), ship('item/a', {}, '2026-12-25T02:00:00Z')]);
  assert.match(m.perHour.notMeasured, /no verified ship/);
  assert.match(verifiedText(m), /fixes per hour: not measured: no verified ship[^]*per million[^\n]*not measured/);
  assert.match(verifiedText(m), /writer tokens: not measured/);
  assert.equal(m.tokens, null);
});

test('a ship without a receipt is not counted; old or missing tokens stop the token rate only', () => {
  const m = measured([
    join('item/a', { 'session-1': used(5) }), ship('item/a'), ship('item/b', { testReceiptSha256: null }),
    ship('item/unheard'), { at: '2026-12-26T03:00:00Z', verb: 'record', state: 'shipped', branch: 'item/plain' },
  ]);
  assert.deepEqual([m.shipped.fix, m.shipped.unknown, m.unverified], [1, 1, 2]);
  assert.equal(m.perHour, 0.1);
  assert.match(m.perMillion.notMeasured, /2 of 2 shipped: item\/a, item\/unheard/);
});

test('with no readable tracker or no known fix the rates are not measured', () => {
  const rows = [join('item/a', { '/w.jsonl': used(1) }), ship('item/a')];
  assert.match(verifiedFixes(rows, null, period, repo).perHour.notMeasured, /tracker/);
  assert.match(measured([ship('item/a')]).perMillion.notMeasured, /no kind/);
});

test('the kind is what the changed files say, never the name; a cut is a fix only the pick can name', () => {
  assert.equal(kindOfFiles(['product/web/الرسوم.html'], 'tooling'), 'fix');
  assert.equal(kindOfFiles(['product/a.cs'], 'cut'), 'cut');
  assert.equal(kindOfFiles(['product/platform/tests/X/ATests.cs', 'bites/note.md'], 'fix'), 'test-change');
  assert.equal(kindOfFiles(['factory/tools/a.test.mjs'], 'fix'), 'test-change');
  assert.equal(kindOfFiles(['factory/tools/a.mjs', 'factory/tools/a.test.mjs'], 'fix'), 'tooling');
  assert.equal(kindOfFiles([], 'fix'), null);
  assert.equal(measured([join('tool/quiet', {}), ship('tool/quiet')]).shipped.fix, 1);
});

test('the ledger wins over the tracker, an open branch keeps the tracker stage, and an unseen branch is listed', () => {
  const state = { items: new Map([['item/a', { id: 'item/a', stage: 'approved' }], ['Item/B', { id: 'Item/B', stage: 'sealed' }]]) };
  const row = (verb, branch, more) => ({ at: '2026-12-26T00:00:00Z', verb, branch, state: null, ...more });
  const { items } = withLedger(state, ledgerStates([
    row('open', 'item/a', { state: 'open' }), row('join', 'item/a', { state: 'joined' }),
    row('ship', 'item/a', { state: 'shipped' }), row('close', 'item/a', { state: 'closed' }),
    row('open', 'item/b', { state: 'open' }), row('open', 'item/c', { state: 'open' }), row('ready', 'item/c'),
  ]));
  assert.deepEqual([...items].map(([id, item]) => [id, item.stage]),
    [['item/a', 'shipped'], ['Item/B', 'sealed'], ['item/c', 'ready']]);
});

test('git names a move out of product/, a deletion and a non-ASCII path as they are', () => {
  const kind = (from) => kindOf(repo, { from, kind: 'fix', branch: git('rev-parse', 'HEAD') }, '4b825dc642cb6eb9a060e54bf8d69288fbee4904');
  let base = git('rev-parse', 'HEAD');
  git('mv', 'product/a.cs', 'tooling/a.cs');
  git('commit', '-qm', 'moved');
  assert.equal(kind(base), 'fix');
  base = git('rev-parse', 'HEAD');
  git('rm', '-q', 'product/b.cs');
  git('commit', '-qm', 'deleted');
  assert.equal(kind(base), 'fix');
  base = git('rev-parse', 'HEAD');
  commit('product/web/الرسوم.html');
  assert.equal(kind(base), 'fix');
  assert.equal(kind('no-such-commit'), null);
});
