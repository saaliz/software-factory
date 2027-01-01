// The one way into a frozen batch (join --repair): what it takes, each refusal with the case that passes, and the server lock's part.
//   node --test factory/tools/branch-repair.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { branchSettings } from './branch-settings.mjs';

const tool = path.join(path.dirname(fileURLToPath(import.meta.url)), 'branch.mjs');

/** A clone and its shared repository, everything through the command line. The batch holds `items` and is frozen by its cap of as many. */
function world(t, { lock = false, items = 1, repairsPerBatch, line } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'repair-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const work = path.join(root, 'work'), shared = path.join(root, 'shared.git');
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'none'), TMP: root, TEMP: root, TMPDIR: root };
  for (const key of Object.keys(env)) if (/^(FACTORY|TRACKER)_/.test(key)) delete env[key];
  const run = (cwd, cmd, args) => { const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', windowsHide: true }); return { code: r.status, out: `${r.stdout}\n${r.stderr}`.trim() }; };
  const g = (...a) => { const r = run(work, 'git', a); assert.equal(r.code, 0, r.out); return r.out; };
  fs.mkdirSync(path.join(work, 'factory'), { recursive: true });
  const config = (more = {}) => fs.writeFileSync(path.join(work, 'factory', 'harness.json'), JSON.stringify({ branches: { linePatterns: ['candidate/*'], cap: { items, hours: 4 }, ...(repairsPerBatch === undefined ? {} : { repairsPerBatch }), ...(line ? { lines: { [line]: { from: 'main' } } } : {}), ...more } }));
  config();
  run(root, 'git', ['init', '-q', '--bare', '-b', 'main', shared]);
  g('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(work, '.gitignore'), 'factory/\n*.log\n');
  fs.writeFileSync(path.join(work, 'a.md'), 'a\n');
  g('add', '.'); g('commit', '-qm', 'base'); g('branch', 'integration');
  g('remote', 'add', 'hub', shared); g('push', '-q', 'hub', 'main', 'integration');
  if (line) { g('branch', line); g('push', '-q', 'hub', line); }
  g('switch', '-q', '--detach');
  const branch = (...a) => run(work, process.execPath, [tool, ...a]);
  const ok = (...a) => { const r = branch(...a); assert.equal(r.code, 0, r.out); return r.out; };
  ok('owner', 'pm');
  if (lock) ok('lock', 'install', '--repo', shared);
  const push = lock ? ['--push', 'hub'] : [];
  const evidence = path.join(work, 'red.log');
  fs.writeFileSync(evidence, 'one test failed\n');
  const ledger = path.join(work, '.git', 'factory', 'branches.jsonl');
  const tip = (name) => g('rev-parse', `refs/heads/${name}`);
  const signal = (...a) => JSON.parse(run(work, process.execPath, [tool, 'signal', '--json', ...a]).out); // a red line answers too, with another exit code
  const w = {
    root, work, g, branch, ok, config, evidence, tip, signal,
    far: (name) => run(shared, 'git', ['rev-parse', '--verify', '-q', `refs/heads/${name}`]).out,
    rows: () => fs.readFileSync(ledger, 'utf8').trim().split('\n').map((line) => JSON.parse(line)),
    item(name, kind, ...more) {
      ok('open', name, '--reason', 'r', '--owner', `o-${name}`, '--tests', 'a.md', ...(kind ? ['--kind', kind] : []), ...more);
      g('switch', '-q', name); fs.writeFileSync(path.join(work, `${name}.md`), `${name}\n`); g('add', `${name}.md`); g('commit', '-qm', name); g('switch', '-q', '--detach');
    },
    join: (name, ...more) => branch('join', name, '--read-by', 'r', '--no-record', 't', '--no-receipt', 't', '--as', 'pm', ...push, ...more),
    repair: (name, { into = 'integration', why = 'the run found a fault', log = evidence } = {}, ...more) =>
      w.join(name, ...(into ? ['--into', into] : []), ...(why === null ? [] : ['--repair', why]), ...(log === null ? [] : ['--evidence', log]), ...more),
    /** Refused, in these words, and nothing moved or written. */
    no(re, act) {
      const state = () => [g('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads'), w.rows().length, JSON.stringify(signal().batches), w.far('integration')];
      const was = state(); const r = act();
      assert.notEqual(r.code, 0, r.out); assert.match(r.out, re); assert.deepEqual(state(), was);
    },
    yes(r) { assert.equal(r.code, 0, r.out); return r.out; },
    receipt(sha) { const file = path.join(root, `run-${sha.slice(0, 9)}.json`); fs.writeFileSync(file, JSON.stringify({ commit: sha, ran: 5, verdict: 'NOT WORSE' })); return file; },
    ship: (names, sha) => branch('ship', '--as', 'pm', '--test-receipt', w.receipt(sha), '--verdict', names.map((n) => `${n}: pass`).join('\n'), ...push),
  };
  for (let i = 1; i <= items; i++) { w.item(`w${i}`); w.yes(w.join(`w${i}`)); }
  assert.equal(signal().batches[0].frozen, true);
  return w;
}

test('a repair joins the oldest, frozen batch: it stays frozen, its age stands, and the ledger holds the reason and the evidence', (t) => {
  const w = world(t);
  const [before] = w.signal().batches;
  w.item('mend', 'fix');
  w.yes(w.repair('mend'));
  assert.equal(w.g('show', 'integration:mend.md'), 'mend');
  const batches = w.signal().batches;
  assert.equal(batches.length, 1, 'no second batch was cut');
  assert.deepEqual({ ...batches[0], ageHours: 0 }, { ...before, ageHours: 0, items: ['w1', 'mend'], count: 2, repairs: ['mend'] });
  const row = w.rows().at(-1);
  assert.deepEqual([row.verb, row.branch, row.into, row.repair, row.evidence, row.evidenceSha256, row.repairNumber],
    ['join', 'mend', 'integration', 'the run found a fault', w.evidence, createHash('sha256').update('one test failed\n').digest('hex'), 1]);
  assert.match(w.ok('signal'), /repaired by mend/);
});

test('an ordinary join, of a fix too, still does not enter a frozen batch', (t) => {
  const w = world(t);
  w.item('mend', 'fix');
  w.no(/integration is full/, () => w.join('mend', '--into', 'integration'));
  w.no(/--evidence goes with --repair/, () => w.repair('mend', { why: null }));
  w.yes(w.join('mend'));
  assert.deepEqual(w.signal().batches.map((b) => [b.branch, b.items]), [['integration', ['w1']], ['integration-next', ['mend']]]);
});

test('a batch that is not frozen takes no repair; the same branch is taken once it is', (t) => {
  const w = world(t);
  w.config({ cap: { items: 1, hours: 4 } });
  w.yes(w.ship(['w1'], w.tip('integration')));
  w.item('mend', 'fix'); w.item('w2');
  w.no(/the oldest batch is not open/, () => w.repair('mend'));
  w.config({ cap: { items: 2, hours: 4 } });
  w.yes(w.join('w2'));
  w.no(/not frozen/, () => w.repair('mend'));
  w.config({ cap: { items: 1, hours: 4 } });
  w.yes(w.repair('mend'));
});

test('with a second batch open no batch takes a repair, also when its last item is taken out: its branch still lacks the repair', (t) => {
  const w = world(t);
  w.item('w2'); w.yes(w.join('w2'));
  w.item('mend', 'fix');
  w.no(/integration-next is cut from it/, () => w.repair('mend'));
  w.no(/the oldest batch is integration\b/, () => w.repair('mend', { into: 'integration-next' }));
  w.ok('takeout', 'w2', '--reason', 'waits', '--as', 'pm', '--into', 'integration-next');
  w.no(/integration-next is cut from it/, () => w.repair('mend'));
});

test('only a fix or a test-change is a repair: a cut, tooling or work of no recorded kind is not', (t) => {
  const w = world(t);
  w.item('slice', 'cut'); w.item('tool', 'tooling'); w.item('plain');
  w.no(/its kind is cut/, () => w.repair('slice'));
  w.no(/its kind is tooling/, () => w.repair('tool'));
  w.no(/its kind is not recorded/, () => w.repair('plain'));
  w.item('sealed', 'test-change');
  w.yes(w.repair('sealed'));
});

test('without a reason, a batch by name or an evidence file that holds something it is refused', (t) => {
  const w = world(t);
  w.item('mend', 'fix');
  const empty = path.join(w.work, 'empty.log'); fs.writeFileSync(empty, '');
  w.no(/needs the reason/, () => w.repair('mend', { why: '  ' }));
  w.no(/needs the reason/, () => w.join('mend', '--into', 'integration', '--evidence', w.evidence, '--repair'));
  w.no(/needs the reason/, () => w.join('mend', '--into', 'integration', '--repair', '--evidence', w.evidence));
  w.no(/--into <the oldest, frozen batch> is required/, () => w.repair('mend', { into: null }));
  w.no(/--evidence <the failing result> is required/, () => w.repair('mend', { log: null }));
  w.no(/is no file, or empty/, () => w.repair('mend', { log: path.join(w.work, 'none.log') }));
  w.no(/is no file, or empty/, () => w.repair('mend', { log: w.work }));
  w.no(/is no file, or empty/, () => w.repair('mend', { log: empty }));
  w.yes(w.repair('mend'));
});

test('three repairs to a batch, or as many as the settings say; a takeout gives none back', (t) => {
  const w = world(t);
  for (const n of ['m1', 'm2', 'm3', 'm4']) w.item(n, 'fix');
  for (const n of ['m1', 'm2', 'm3']) w.yes(w.repair(n));
  w.no(/3 of 3 repairs/, () => w.repair('m4'));
  w.ok('takeout', 'm3', '--reason', 'did not help', '--as', 'pm');
  w.no(/3 of 3 repairs/, () => w.repair('m4'));
  w.config({ repairsPerBatch: 4 });
  w.yes(w.repair('m4'));
  assert.equal(w.rows().at(-1).repairNumber, 4);
});

test('a limit of 0 closes the route, and one that cannot be read is refused', (t) => {
  const w = world(t, { repairsPerBatch: 0 });
  w.item('mend', 'fix');
  w.no(/0 of 0 repairs/, () => w.repair('mend'));
  for (const bad of ['3', -1, 1.5, null]) { w.config({ repairsPerBatch: bad }); assert.throws(() => branchSettings(w.work), /repairsPerBatch/); }
  w.config({ repairsPerBatch: 1 });
  w.yes(w.repair('mend'));
});

test('every other check of a join stays: owner, reader, red line, ready mark and conflict markers', (t) => {
  const w = world(t);
  w.item('mend', 'fix');
  const args = ['--into', 'integration', '--repair', 'why', '--evidence', w.evidence];
  w.no(/only the merge owner/, () => w.branch('join', 'mend', '--read-by', 'r', '--no-record', 't', '--no-receipt', 't', '--as', 'other', ...args));
  w.no(/--read-by/, () => w.branch('join', 'mend', '--no-record', 't', '--no-receipt', 't', '--as', 'pm', ...args));
  w.no(/ready/, () => w.branch('join', 'mend', '--read-by', 'r', '--no-record', 't', '--as', 'pm', ...args));
  w.item('marks', 'fix');
  w.g('switch', '-q', 'marks'); fs.writeFileSync(path.join(w.work, 'marks.md'), '<<<<<<< a\nb\n=======\nc\n>>>>>>> d\n'); w.g('commit', '-qam', 'marks'); w.g('switch', '-q', '--detach');
  w.no(/marker/, () => w.repair('marks'));
  w.ok('red', '--cause', 'the run failed', '--as', 'pm');
  w.no(/RED/, () => w.repair('mend'));
  w.ok('clear', '--fix', 'mend', '--as', 'pm');
  w.yes(w.repair('mend'));
});

test('after a repair the receipt of the old tip ships nothing; one for the new tip does', (t) => {
  const w = world(t);
  const old = w.tip('integration');
  w.item('mend', 'fix'); w.yes(w.repair('mend'));
  const main = w.tip('main');
  w.no(/the commit differs/, () => w.ship(['w1', 'mend'], old));
  assert.equal(w.tip('main'), main);
  w.yes(w.ship(['w1', 'mend'], w.tip('integration')));
  assert.equal(w.g('show', 'main:mend.md'), 'mend');
});

test('the server lock lets a recorded repair of a full batch through, and no unrecorded item, nor one above the limit', (t) => {
  const w = world(t, { lock: true, items: 2 });
  w.item('mend', 'fix');
  w.yes(w.repair('mend'));
  assert.equal(w.far('integration'), w.tip('integration'), 'the third item of a batch of two is on the server');
  // The same push with the row's repair taken away is an item too many.
  const ledger = path.join(w.work, '.git', 'factory', 'branches.jsonl');
  w.item('late', 'fix');
  w.config({ repairsPerBatch: 2 });
  const held = w.far('integration');
  w.yes(w.branch('join', 'late', '--read-by', 'r', '--no-record', 't', '--no-receipt', 't', '--as', 'pm', '--into', 'integration', '--repair', 'why', '--evidence', w.evidence));
  const rows = fs.readFileSync(ledger, 'utf8');
  const publish = () => w.branch('record', '--line', 'integration', '--since', held, '--remote', 'hub', '--as', 'pm', '--push', 'hub');
  fs.writeFileSync(ledger, rows.split('\n').map((line) => { if (!line) return line; const row = JSON.parse(line); if (row.branch === 'late') delete row.repair; return JSON.stringify(row); }).join('\n'));
  let r = publish();
  assert.notEqual(r.code, 0, r.out); assert.match(r.out, /4 items, limit 2/); assert.equal(w.far('integration'), held);
  fs.writeFileSync(ledger, rows);
  w.config({ repairsPerBatch: 1 });
  r = publish();
  assert.notEqual(r.code, 0, r.out); assert.match(r.out, /2 repairs, limit 1/); assert.equal(w.far('integration'), held);
  w.config({ repairsPerBatch: 2 });
  w.yes(publish());
  assert.equal(w.far('integration'), w.tip('integration'));
});

// A standing line with batches of its own ('branches.lines'): its repairs are its own, in the branch tool and in the server lock.
const FUTURE = ['--line', 'future'];
const inFuture = { into: 'integration-future' };

test('a line with batches of its own counts its repairs apart from main\'s batch, in both directions', (t) => {
  const w = world(t, { lock: true, repairsPerBatch: 1, line: 'future' });
  w.item('f1', null, ...FUTURE); w.yes(w.join('f1', ...FUTURE));
  for (const n of ['fa', 'fb']) w.item(n, 'fix', ...FUTURE);
  for (const n of ['ma', 'mb']) w.item(n, 'fix');
  w.yes(w.repair('fa', inFuture, ...FUTURE));
  assert.equal(w.far('integration-future'), w.tip('integration-future'), 'the server took it');
  assert.equal(w.rows().at(-1).repairNumber, 1);
  assert.deepEqual(w.signal().batches[0].repairs, [], 'main\'s batch has had none');
  w.yes(w.repair('ma'));
  assert.equal(w.far('integration'), w.tip('integration'), 'and main\'s batch still takes its own');
  assert.equal(w.rows().at(-1).repairNumber, 1);
  assert.deepEqual([w.signal().batches[0].repairs, w.signal(...FUTURE).batches[0].repairs], [['ma'], ['fa']]);
  w.no(/1 of 1 repairs/, () => w.repair('fb', inFuture, ...FUTURE));
  w.no(/1 of 1 repairs/, () => w.repair('mb'));
});

test('no repair crosses from one line to another, and a line\'s batch keeps every condition', (t) => {
  const w = world(t, { line: 'future' });
  w.item('ff', 'fix', ...FUTURE); w.item('mf', 'fix'); w.item('slice', 'cut', ...FUTURE);
  w.no(/the oldest batch is not open/, () => w.repair('ff', inFuture, ...FUTURE));
  w.item('f1', null, ...FUTURE); w.yes(w.join('f1', ...FUTURE));
  const held = w.tip('integration-future');
  w.no(/integration is no batch of future/, () => w.repair('ff', {}, ...FUTURE));
  w.no(/integration-future is no batch of main/, () => w.repair('mf', inFuture));
  w.no(/its kind is cut/, () => w.repair('slice', inFuture, ...FUTURE));
  w.no(/--evidence <the failing result> is required/, () => w.repair('ff', { ...inFuture, log: null }, ...FUTURE));
  assert.equal(w.tip('integration-future'), held);
  w.yes(w.repair('ff', inFuture, ...FUTURE));
});

test('the server lock holds a line\'s own batch to the repair limit, counted from that line\'s tip', (t) => {
  const w = world(t, { lock: true, repairsPerBatch: 1, line: 'future' });
  w.item('f1', null, ...FUTURE); w.yes(w.join('f1', ...FUTURE));
  w.item('fa', 'fix', ...FUTURE); w.item('fb', 'fix', ...FUTURE);
  w.yes(w.repair('fa', inFuture, ...FUTURE));
  const held = w.far('integration-future');
  assert.equal(held, w.tip('integration-future'));
  w.config({ repairsPerBatch: 2 });
  w.yes(w.branch('join', 'fb', '--read-by', 'r', '--no-record', 't', '--no-receipt', 't', '--as', 'pm', ...FUTURE, '--into', 'integration-future', '--repair', 'why', '--evidence', w.evidence));
  const publish = () => w.branch('record', '--line', 'integration-future', '--since', held, '--remote', 'hub', '--as', 'pm', '--push', 'hub');
  w.config({ repairsPerBatch: 1 });
  const r = publish();
  assert.notEqual(r.code, 0, r.out); assert.match(r.out, /2 repairs, limit 1/); assert.equal(w.far('integration-future'), held);
  w.config({ repairsPerBatch: 2 });
  w.yes(publish());
  assert.equal(w.far('integration-future'), w.tip('integration-future'));
});

test('a repair that also carries another pending item is refused, naming it; its own work and what was cut from it pass', (t) => {
  const w = world(t);
  const into = (name, from) => { w.g('switch', '-q', name); w.g('merge', '-q', '--no-edit', from); w.g('switch', '-q', '--detach'); };
  w.item('other', 'cut'); w.item('merged', 'fix'); into('merged', 'other');
  w.no(/it also carries other, which is an item of its own/, () => w.repair('merged'));
  // Cut from the middle of the other's work: not all of it, but no less its work.
  w.item('part', 'fix'); into('part', 'other');
  w.g('switch', '-q', 'other'); fs.writeFileSync(path.join(w.work, 'more.md'), 'more\n'); w.g('add', 'more.md'); w.g('commit', '-qm', 'more'); w.g('switch', '-q', '--detach');
  w.no(/it also carries other/, () => w.repair('part'));
  // Work taken out of the batch comes back by no repair cut from the batch before.
  w.item('mend', 'fix'); w.item('second', 'fix', '--base', 'mend');
  w.yes(w.repair('mend'));
  assert.equal(w.rows().at(-1).branch, 'mend', 'an item cut from the repair is no work it carries');
});

test('the tracker lists its work beside the batch signal, also when that file is damaged', (t) => {
  const w = world(t);
  const at = (name) => path.join(w.root, name);
  const env = { ...process.env, TRACKER_DB: at('t.db'), TRACKER_FLAG: at('FLAG'), TRACKER_ACTORS: at('actors.json'), TRACKER_PRINCIPAL: 'pm',
    FACTORY_BRANCH_LEDGER: path.join(w.work, '.git', 'factory', 'branches.jsonl'), FACTORY_REPO: w.work, NODE_TEST_CONTEXT: 'child' };
  const tracker = (...a) => { const r = spawnSync(process.execPath, [path.join(path.dirname(tool), 'tracker-cli.mjs'), ...a], { cwd: w.work, env, encoding: 'utf8', windowsHide: true }); return { code: r.status, out: `${r.stdout}\n${r.stderr}`.trim() }; };
  w.yes(tracker('init'));
  const good = w.yes(tracker('status')); w.yes(tracker('list', '--json'));
  fs.writeFileSync(`${env.FACTORY_BRANCH_LEDGER}.signal.json`, '{"batches": [');
  assert.equal(w.yes(tracker('status')), good); w.yes(tracker('list', '--json'));
});

test('a repair cut from the batch does not bring back what was taken out of it', (t) => {
  const w = world(t, { items: 2 });
  w.item('mend', 'fix'); w.g('switch', '-q', 'mend'); w.g('merge', '-q', '--no-edit', 'integration'); w.g('switch', '-q', '--detach');
  w.ok('takeout', 'w2', '--reason', 'faulty', '--as', 'pm');
  assert.equal(w.signal().batches[0].frozen, true);
  w.no(/it also carries w2/, () => w.repair('mend'));
});
