import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, lineHealth, lineHealthReport, status, statusLines } from './branch.mjs';

const HOUR = 3_600_000;
const NOW = Date.UTC(2030, 0, 1);
const secondsAgo = (hours) => (NOW - hours * HOUR) / 1000;

const entry = (id, hours = 1, merge = true) => ({
  hash: `commit-${id}`, parents: merge ? `previous tip-${id}` : 'previous',
  subject: `work ${id}`, timestamp: secondsAgo(hours),
});

function fixture({ history = [], rows = [], mainHours = 2, mainCommitHours = mainHours, cap, mainMaxAgeHours } = {}) {
  const git = (...args) => {
    const ok = (out) => ({ ok: true, out });
    if (args[0] === 'for-each-ref') return ok(args.includes('--no-merged=refs/heads/main') ? '' : 'main\nintegration\ncandidate');
    if (args[0] === 'rev-parse') return ok(args.at(-1));
    if (args[0] === 'rev-list') return ok('0');
    if (args[0] === 'reflog') return ok(`main@{${secondsAgo(mainHours)}}`);
    if (args[0] === 'log' && args.includes('-1')) return ok(String(secondsAgo(mainCommitHours)));
    if (args[0] === 'log' && args[1] === '--first-parent') {
      assert.equal(args.at(-1), 'refs/heads/main..refs/heads/integration');
      return ok(history.map(({ hash, parents, timestamp, subject }) =>
        `${hash}\t${parents}\t${timestamp}\t${hash} ${subject}`).join('\n'));
    }
    if (args[0] === 'merge-base') return { ok: false, out: '' };
    assert.fail(`Unexpected Git call: ${args.join(' ')}`);
  };
  return {
    git, now: () => NOW, main: 'main', mainMaxAgeHours,
    ledger: {
      read: () => [{ verb: 'open', branch: 'candidate', state: 'open', at: new Date(NOW).toISOString() }, ...rows],
      readState: () => ({ owner: 'owner', ...(cap ? { cap } : {}) }),
    },
  };
}

const health = (setup) => status(fixture(setup)).find((row) => row.name === 'integration');
const report = (setup) => statusLines([health(setup)])[0];
const recorded = (id) => ({ verb: 'record', branch: 'item', into: 'integration', tip: `tip-${id}` });

test('status is RED for uncovered merges and commits, naming only the newest three', () => {
  const history = [entry(4), entry(3, 1, false), entry(2), entry(1)];
  const line = report({ history });
  assert.match(line, /RED.*4 uncovered.*work 4.*work 3.*work 2/);
  assert.doesNotMatch(line, /work 1/);
});

test('status is RED when covered work exceeds the configured item cap', () => {
  const history = [entry(2), entry(1)];
  const rows = [recorded(1), recorded(2)];
  assert.match(report({ history, rows, cap: { items: 1, hours: 4 } }), /RED.*2 items.*limit 1/);
  assert.match(report({ history, rows, cap: { items: 2, hours: 4 } }), /GREEN/);
});

test('status is RED when covered work exceeds the batch age cap', () => {
  const setup = { history: [entry(1, 5)], rows: [recorded(1)] };
  assert.match(report(setup), /RED.*5\.0h.*limit 4h/);
  assert.match(report({ ...setup, cap: { items: 10, hours: 5 } }), /GREEN/);
});

test('status is RED when main is overdue with work waiting', () => {
  const setup = { history: [entry(1)], rows: [recorded(1)], mainHours: 25 };
  assert.match(report(setup), /RED.*main.*25\.0h.*limit 24h/);
  assert.match(report({ ...setup, mainMaxAgeHours: 25 }), /GREEN/);
  assert.match(report({ ...setup, mainHours: 1, mainCommitHours: 25 }), /GREEN/);
});

test('status is GREEN for work covered by join, record and direct rows', () => {
  const history = [entry(3), entry(2), entry(1, 1, false)];
  const rows = [
    { ...recorded(3), verb: 'join' },
    recorded(2),
    { ...recorded(1), tip: 'commit-1', commits: ['commit-1'] },
  ];
  assert.match(report({ history, rows }), /GREEN/);
});

test('status is GREEN with an old main and no work waiting', () => {
  assert.deepEqual(lineHealth(fixture({ mainHours: 96 })), [{ name: 'integration', colour: 'GREEN', flags: [] }]);
});

const branchRef = (name, tip, symref = '') => `${name}\t${tip}\t${symref}`;

function discoveryFixture({ refs, histories, rows, cap, mainHours = 96 }) {
  const ctx = fixture({ mainHours, rows, cap });
  const calls = [];
  return {
    ...ctx, calls, sharedRemote: 'shared',
    git: (...args) => {
      const ok = (out) => ({ ok: true, out });
      calls.push(args);
      if (args[0] === 'for-each-ref' && args.includes('--no-merged=refs/heads/main')) {
        assert.deepEqual(args.slice(-5), ['--sort=refname', '--sort=-committerdate',
          '--format=%(refname)%09%(objectname)%09%(symref)', 'refs/heads/', 'refs/remotes/shared/']);
        return ok(refs.join('\n'));
      }
      if (args.includes('--merges')) {
        assert.ok(args.includes('--first-parent'));
        const range = args.at(-1);
        assert.ok(range.startsWith('refs/heads/main..'));
        const tip = range.split('..').at(-1);
        assert.ok(Object.hasOwn(histories, tip), `Unexpected walk of ${tip}`);
        const merges = histories[tip];
        if (args[0] === 'rev-list') {
          assert.ok(args.includes('--count'));
          return ok(String(merges.length));
        }
        const max = Number(args.find((arg) => arg.startsWith('--max-count=')).split('=')[1]);
        return ok(merges.slice(0, max).join('\n'));
      }
      return ctx.git(...args);
    },
  };
}

test('reports one RED finding with the exact 555-merge count for a recorded line', () => {
  const ctx = discoveryFixture({
    refs: [
      branchRef('refs/heads/closed', 'closed-tip'),
      branchRef('refs/heads/integration', 'known-tip'),
      branchRef('refs/remotes/other/ignored', 'ignored-tip'),
      branchRef('refs/remotes/shared/HEAD', 'alias-tip', 'refs/remotes/shared/overflow'),
      branchRef('refs/heads/ordinary', 'ordinary-tip'),
      branchRef('refs/remotes/shared/ordinary', 'ordinary-tip'),
      branchRef('refs/heads/overflow', 'merge-555'),
      branchRef('refs/heads/later-work', 'later-tip'),
      branchRef('refs/heads/frozen', 'merge-554'),
    ],
    histories: {
      'ordinary-tip': [],
      'merge-555': Array.from({ length: 555 }, (_, i) => `merge-${555 - i} work ${555 - i}`),
    },
    rows: [
      { verb: 'close', branch: 'closed', state: 'closed' },
      { ...recorded(1), into: 'overflow' },
      { ...recorded(2), verb: 'join', into: 'overflow' },
    ],
  });
  assert.deepEqual(lineHealth(ctx), [
    { name: 'integration', colour: 'GREEN', flags: [] },
    { name: 'overflow', colour: 'RED', flags: [
      'unregistered line has 555 merges, limit 10: merge-555 work 555, merge-554 work 554, merge-553 work 553',
      'main age: 96.0h',
      'later branches cut from it are not listed',
    ] },
  ]);
  assert.deepEqual(ctx.calls.filter((args) => args.includes('--merges')).map((args) => args.at(-1)), [
    'refs/heads/main..ordinary-tip', 'refs/heads/main..merge-555', 'refs/heads/main..merge-555',
  ]);
});

test('finds a line that exists only on the configured remote in status', () => {
  const ctx = discoveryFixture({
    refs: [branchRef('refs/remotes/shared/overflow', 'tip')],
    histories: { tip: ['tip third merge', 'base second merge', 'ancestor first merge'] },
    cap: { items: 1, hours: 4 }, mainHours: 2,
  });
  const line = statusLines(status(ctx).filter((row) => row.name === 'overflow'))[0];
  assert.match(line, /overflow.*RED.*3 merges.*tip third merge.*base second merge.*ancestor first merge.*main age: 2\.0h/);
});

const manyRefs = Array.from({ length: 700 }, (_, i) => branchRef(`refs/heads/work-${i}`, `tip-${i}`));

test('stops at the first over-limit branch among 700 recent branches', () => {
  const ctx = discoveryFixture({
    refs: manyRefs,
    histories: { 'tip-0': ['at the limit'], 'tip-1': ['latest', 'earlier'] },
    cap: { items: 1, hours: 4 },
  });
  assert.deepEqual(lineHealth(ctx).map(({ name, colour }) => [name, colour]), [['integration', 'GREEN'], ['work-1', 'RED']]);
  assert.equal(ctx.calls.filter((args) => args[0] === 'for-each-ref' && args.includes('--no-merged=refs/heads/main')).length, 1);
  assert.equal(ctx.calls.length, 7);
});

test('checks only the first 60 branches and reports the unchecked count when quiet', () => {
  const ctx = discoveryFixture({
    refs: manyRefs,
    histories: Object.fromEntries(manyRefs.slice(0, 60).map((_, i) => [`tip-${i}`, ['at the limit']])),
    cap: { items: 1, hours: 4 },
  });
  assert.deepEqual(lineHealthReport(ctx), {
    lines: [{ name: 'integration', colour: 'GREEN', flags: [] }],
    uncheckedBranches: 640,
  });
  assert.equal(ctx.calls.filter((args) => args.includes('--merges')).length, 60);
  assert.equal(ctx.calls.length, 64);
});

test('join refuses an uncovered merge and gives the record command before changing the line', () => {
  assert.throws(() => join(fixture({ history: [entry(1)] }), 'candidate', {
    as: 'owner', noReceipt: 'fixture', readBy: 'reader', noRecord: 'fixture',
  }), /join:.*work 1.*branch\.mjs record --line integration --since main --remote <remote> --as <owner>/s);
});

test('the light check-in reports a RED line even without queue or worker activity', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-health-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, 'factory', 'tools');
  fs.mkdirSync(folder, { recursive: true });
  const tool = path.join(folder, 'branch.mjs');
  const supervise = fileURLToPath(new URL('../../harness/plugin/scripts/supervise.mjs', import.meta.url));
  function check(ctx, code) {
    const health = JSON.stringify(lineHealthReport(ctx));
    fs.writeFileSync(tool, `export const projectLineHealth = (_root, { report }) => report ? ${health} : [];`);
    const result = spawnSync(process.execPath, [supervise, 'check'], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, code, result.stderr);
    return JSON.parse(result.stdout);
  }
  assert.deepEqual(check(fixture({ history: [entry(1)] }), 1), {
    total: 1,
    uncheckedBranches: 0,
    actions: [{ action: 'inspect_line', branch: 'integration', colour: 'RED', reason: '1 uncovered line entry: commit-1 work 1' }],
  });
  const quiet = discoveryFixture({
    refs: manyRefs,
    histories: Object.fromEntries(manyRefs.slice(0, 60).map((_, i) => [`tip-${i}`, []])),
  });
  assert.deepEqual(check(quiet, 0), { total: 0, actions: [], uncheckedBranches: 640 });
});
