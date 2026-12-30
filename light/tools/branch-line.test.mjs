// `proof` and the tracker's view of a line; and what join, ship and close owe the line and the ledger's lock.
//   node --test light/tools/branch-line.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as branch from './branch.mjs';
import { run as tracker } from './tracker-cli.mjs';

function lab(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'branch-line-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = path.join(dir, 'repo');
  const at = (name) => path.join(dir, name);
  const file = (name, value) => { fs.writeFileSync(at(name), typeof value === 'string' ? value : JSON.stringify(value)); return at(name); };
  fs.mkdirSync(repo); fs.mkdirSync(at('store'));
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const put = (name, text) => { fs.writeFileSync(path.join(repo, name), text); git('add', name); git('commit', '-qm', name); };
  git('init', '-q', '-b', 'main');
  put('a.test', 'start\n');
  git('branch', 'integration');
  const ledger = file('branches.jsonl', '');
  const env = { TRACKER_DB: at('store/t.db'), TRACKER_FLAG: at('store/FLAG'), TRACKER_ACTORS: at('store/actors.json'),
    TRACKER_PRINCIPAL: 'pm', FACTORY_BRANCH_LEDGER: ledger, FACTORY_REPO: repo, NODE_TEST_CONTEXT: 'child' };
  tracker(['init'], env);
  file('store/actors.json', ['adopt', 'planner'].map((tool) => ({ transport: 'local', principal: 'pm', tool, actor: 'pm-a' })));
  const run = (args, options = {}) => {
    const said = [];
    const { log, error } = console;
    console.log = console.error = (line) => said.push(String(line));
    try { return { code: branch.main(args, { cwd: repo, env, ...options }), text: said.join('\n') }; } finally { console.log = log; console.error = error; }
  };
  const on = (name, name2, text) => { git('checkout', '-q', name); put(name2, text); git('checkout', '-q', 'main'); };
  const open = (name) => assert.equal(run(['open', name, '--reason', 'test', '--owner', `w-${name}`, '--tests', 'a.test', '--no-folder', 'test']).code, 0);
  const join = (name, options) => run(['join', name, '--as', 'pm', '--read-by', 'reader', '--read-lines', '--no-record', 'test', '--skills-checked', 'test', '--no-receipt', 'test'], options);
  assert.equal(run(['owner', 'pm']).code, 0);
  return { dir, repo, ledger, env, git, file, run, on, open, join, status: (...more) => tracker(['status', ...more], env).split('\n') };
}

test('proof records built, started and the verdict from the files; status and list say where the line stands and the next step', (t) => {
  const x = lab(t);
  x.open('item/a'); x.on('item/a', 'a.md', 'a\n');
  assert.deepEqual(x.status(), ['OFF'], 'no line to speak of');
  assert.equal(x.join('item/a').code, 0);
  const tip = x.git('rev-parse', 'integration');
  const ok = (...args) => { const r = x.run(['proof', 'integration', ...args]); assert.equal(r.code, 0, r.text); return r.text; };
  assert.match(x.status().join('\n'), /line integration [0-9a-f]{9}: 1 item\(s\) joined[^]*next: build this commit/);
  ok('--compile', x.file('c.json', { commit: tip, exitCode: 0 }));
  assert.match(x.status().at(-1), /next: start the tests.*--started/);
  assert.match(ok('--started', x.file('s.json', { commit: tip, lists: 2, startedAt: '2026-01-01T01:00:00Z' })), /started 2 list/);
  assert.match(x.status().join('\n'), /2 list\(s\) started 2026-01-01T01:00:00Z, no end recorded/);
  const receipt = x.file('r.json', { commit: tip, verdict: 'PASS', ran: 3, expected: 3, newlyFailing: [], notRun: [], endedAt: '2026-01-01T02:00:00Z' });
  assert.match(ok('--test-receipt', receipt), /PASS: expected 3, received 3, failed 0, not run 0/);
  assert.match(ok('--test-receipt', receipt), /already recorded/);
  assert.match(x.status().at(-1), /next: branch\.mjs ship --into integration --test-receipt/);
  assert.match(tracker(['list'], x.env), /built: yes[^\n]*\ntested: ended 2026-01-01T02:00:00Z\nverdict: PASS/);
  assert.equal(JSON.parse(tracker(['list', '--json'], x.env)).line.tested.received, 3);
  x.on('integration', 'more.md', 'more\n');
  assert.match(x.status().join('\n'), /built: no record for this commit \(there is one for/, 'a proof is of one commit only');
  assert.match(x.status('--line', 'main').join('\n'), /line main[^]*next: nothing/);
});

test('proof refuses another commit, a failed build, no start count and a receipt ship would not take; a FAIL is recorded', (t) => {
  const x = lab(t);
  const old = x.git('rev-parse', 'main');
  x.on('integration', 'w.md', 'w\n');
  const tip = x.git('rev-parse', 'integration');
  let n = 0;
  const refused = (pattern, flag, value) => {
    const r = x.run(['proof', 'integration', ...(flag ? [flag, x.file(`f${n++}.json`, value)] : [])]);
    assert.equal(r.code, 1, r.text);
    assert.match(r.text, pattern);
  };
  refused(/exactly one of/);
  refused(/differs/, '--compile', { commit: old, exitCode: 0 });
  refused(/did not pass/, '--compile', { commit: tip, exitCode: 1 });
  refused(/differs/, '--started', { commit: old, lists: 1 });
  refused(/how many test lists/, '--started', { commit: tip });
  const good = { commit: tip, verdict: 'PASS', ran: 2, newlyFailing: [], notRun: [] };
  refused(/differs/, '--test-receipt', { ...good, commit: old });
  refused(/no verdict/, '--test-receipt', { ...good, verdict: 'fine' });
  refused(/did not run/, '--test-receipt', { ...good, notRun: ['x'] });
  refused(/newly failing/, '--test-receipt', { ...good, newlyFailing: ['x'] });
  refused(/at least one test ran/, '--test-receipt', { ...good, ran: 0 });
  refused(/at least one test ran/, '--test-receipt', { ...good, verdict: 'FAIL', ran: 0 });
  assert.deepEqual(x.status(), ['OFF'], 'nothing was recorded');
  const red = x.run(['proof', 'integration', '--test-receipt', x.file('red.json', { ...good, verdict: 'FAIL', failing: ['a', 'b'], newlyFailing: ['b'] })]);
  assert.match(red.text, /FAIL: expected not measured, received 2, failed 2, not run 0/);
  assert.match(x.status().at(-1), /next: fix what failed \(1 new, 0 not run\)/);
  assert.match(x.run(['proof', 'integration', '--compile', x.file('c.json', { commit: tip, exitCode: 0 })], { env: { FACTORY_BRANCH_LEDGER: x.ledger, NODE_TEST_CONTEXT: 'child' } }).text, /no tracker store/);
});

const LEFT = `${'<'.repeat(7)} HEAD\nmine\n${'='.repeat(7)}\ntheirs\n${'>'.repeat(7)} side\n`;

test('conflict markers: a refused join does not move the line, and ship refuses a line that holds them however they got there', (t) => {
  const x = lab(t);
  x.open('item/a'); x.on('item/a', 'notes.md', LEFT);
  const was = x.git('rev-parse', 'integration');
  const no = x.join('item/a');
  assert.equal(no.code, 1);
  assert.match(no.text, /conflict markers/);
  assert.equal(x.git('rev-parse', 'integration'), was);
  x.open('item/b'); x.on('item/b', 'b.md', 'clean\n');
  assert.equal(x.join('item/b').code, 0);
  // Committed straight on the line and recorded as such: the one way onto it that is not a join.
  x.on('integration', 'other.md', LEFT);
  const tip = x.git('rev-parse', 'integration');
  branch.fileLedger(x.ledger).append({ verb: 'record', branch: 'item/direct', into: 'integration', state: 'joined', tip, commits: [tip], readFiles: [], readBy: 'reader', readLines: true, handEdited: [], handMerges: [], at: new Date().toISOString() });
  const main = x.git('rev-parse', 'main');
  const ship = x.run(['ship', '--as', 'pm', '--verdict', 'item/b: pass\nitem/direct: pass', '--no-test-receipt', 'test']);
  assert.equal(ship.code, 1);
  assert.match(ship.text, /conflict markers.*other\.md|other\.md.*conflict markers/s);
  assert.equal(x.git('rev-parse', 'main'), main);
});

test('the folder walks of join, ship and close run with the ledger lock let go', (t) => {
  const x = lab(t);
  fs.mkdirSync(path.join(x.repo, 'factory'));
  fs.writeFileSync(path.join(x.repo, 'factory', 'harness.json'), JSON.stringify({ branches: { removeFolders: true } }));
  const locked = [];
  const look = () => { locked.push(fs.existsSync(`${x.ledger}.lock`)); };
  const release = { folder: (dir) => { look(); x.git('worktree', 'remove', dir); return { removed: true }; }, builds: look, trim: () => {},
    outside: (dir, commit, remove) => { look(); return remove(); } };
  for (const name of ['item/a', 'item/b']) {
    x.open(name);
    if (name === 'item/a') x.on(name, 'a.md', 'clean\n'); // item/b has no commit of its own, so close removes it with its folder
    x.git('worktree', 'add', '-q', path.join(x.dir, name.slice(5)), name);
  }
  const done = (r) => assert.equal(r.code, 0, r.text);
  done(x.join('item/a', { release }));
  done(x.run(['ship', '--as', 'pm', '--verdict', 'item/a: pass', '--no-test-receipt', 'documents only'], { release }));
  done(x.run(['close', 'item/b'], { release }));
  assert.ok(locked.length >= 3, 'join, ship and close each looked at a folder');
  assert.ok(!locked.includes(true), locked.join());
  assert.equal(x.git('branch', '--list', 'item/a'), '', 'the shipped branch is closed');
});
