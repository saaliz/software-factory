import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { batchAgainst, capOfBatch, fileLedger } from './branch-store.mjs';
import { derive } from './branch.mjs';
import { ledgerStates } from './tracker-ledger.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const branchTool = path.join(here, 'branch.mjs');
const supervisor = path.resolve(here, '../../harness/plugin/scripts/supervise.mjs');
const absent = '0'.repeat(40);

function run(cwd, command, args, extraEnv) {
  const result = spawnSync(command, args, {
    cwd, encoding: 'utf8', env: { ...process.env, ...extraEnv },
    timeout: 30_000, windowsHide: true,
  });
  if (result.error) throw result.error;
  return { code: result.status, out: result.stdout.trim(), err: result.stderr.trim() };
}

function ok(result) {
  assert.equal(result.code, 0, result.out + '\n' + result.err);
  return result.out;
}

function rejected(result, reason) {
  assert.notEqual(result.code, 0, result.out + '\n' + result.err);
  assert.match(result.out + '\n' + result.err, reason);
}

function fixture(t, { install = true, copyTools = false } = {}) {
  const root = fs.mkdtempSync(path.join(path.resolve(here, '../..'), '.line-lock-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const env = { GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@invalid', TMP: root, TEMP: root, TMPDIR: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'no-global-config') };
  const work = path.join(root, 'work');
  const shared = path.join(root, 'shared repo.git');
  const git = (...args) => run(work, 'git', args, env);
  const remoteGit = (...args) => run(shared, 'git', args, env);
  const g = (...args) => ok(git(...args));
  const setRef = (...args) => ok(remoteGit('-c', 'core.hooksPath=' + path.join(root, 'no-hooks'), 'update-ref', ...args)); // set-up only: round the hook
  const tools = copyTools ? path.join(root, 'tools') : here;
  if (copyTools) fs.cpSync(here, tools, { recursive: true, filter: (file) => !file.endsWith('.test.mjs') });
  const branch = (...args) => run(work, process.execPath, [copyTools ? path.join(tools, 'branch.mjs') : branchTool, ...args], env);
  const lock = (verb) => branch('lock', verb, '--repo', shared);
  const config = path.join(work, 'factory', 'harness.json');
  const ledger = path.join(work, '.git', 'factory', 'branches.jsonl');
  const hook = path.join(shared, 'hooks', 'pre-receive');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  fs.writeFileSync(config, JSON.stringify({ branches: { linePatterns: ['candidate/*'] } }));
  g('init', '--object-format=sha1', '-b', 'main');
  ok(run(root, 'git', ['init', '--bare', '--object-format=sha1', '-b', 'main', shared], env));
  g('config', 'user.name', 'test');
  g('config', 'user.email', 'test@invalid');
  fs.writeFileSync(path.join(work, 'base.md'), 'base\n');
  g('add', 'base.md');
  g('commit', '-m', 'base');
  const base = g('rev-parse', 'HEAD');
  g('branch', 'integration');
  g('remote', 'add', 'shared', shared);
  g('push', 'shared', 'main', 'integration');
  if (install) ok(lock('install'));

  const remoteTip = (name) => remoteGit('rev-parse', '--verify', 'refs/heads/' + name).out || null;
  const push = (tip, name, ...flags) => git('push', ...flags, 'shared', tip + ':refs/heads/' + name);
  const append = (row) => fileLedger(ledger).append(row);
  const intent = (name, oldId, newId, { when = Date.now(), verb = 'record' } = {}) => {
    const journal = fileLedger(ledger + '.intents');
    journal.locked(() => journal.writeState({ intents: [...(journal.readState()?.intents ?? []),
      { ref: 'refs/heads/' + name, oldId, newId, verb, who: 'owner', at: when, until: when + 120_000, id: randomUUID() }] }));
  };
  const merge = (from, item, time) => {
    const tree = g('rev-parse', base + '^{tree}');
    const other = g('commit-tree', tree, '-p', base, '-m', item);
    const args = ['commit-tree', tree, '-p', from, '-p', other, '-m', 'Join ' + item + ': integration'];
    return time
      ? ok(run(work, 'git', args, { ...env, GIT_COMMITTER_DATE: time, GIT_AUTHOR_DATE: time }))
      : g(...args);
  };
  const batch = (n, time, start = base, offset = 0) => {
    const tips = [start];
    for (let i = 1; i <= n; i++) {
      const branch = 'item-' + (offset + i);
      const commit = merge(tips.at(-1), branch, time);
      append({ verb: 'record', branch, into: 'integration', mergeCommit: commit, at: time ?? new Date().toISOString() });
      tips.push(commit);
    }
    return tips;
  };
  const workItem = (name) => {
    ok(branch('open', name, '--owner', 'writer-' + name, '--reason', 'update docs', '--tests', 'base.md', '--base', 'main', '--no-folder', 'fixture'));
    g('switch', name);
    fs.writeFileSync(path.join(work, name + '.md'), 'docs\n');
    g('add', name + '.md');
    g('commit', '-m', 'docs for ' + name);
    g('switch', 'main');
  };
  const join = (name, ...flags) => branch('join', name, '--as', 'owner', '--read-by', 'reviewer',
    '--no-record', 'fixture', '--no-receipt', 'docs only', '--push', 'shared', ...flags);

  const seed = (tip, name) => {
    ok(push(tip, 'fixture-objects', '--force'));
    setRef('refs/heads/' + name, tip);
  };
  return { work, shared, git, g, remoteGit, branch, lock, base, config, ledger, hook, remoteTip, push, append, intent, merge, batch, workItem, join, env, seed, setRef, tools, refHook: path.join(path.dirname(hook), 'reference-transaction') };
}

test('1: installs in a bare or .git directory, detects edits and removal, and preserves other hooks', (t) => {
  const f = fixture(t, { install: false });
  fs.mkdirSync(path.dirname(f.hook), { recursive: true });
  const other = path.join(path.dirname(f.hook), 'post-receive');
  fs.writeFileSync(other, '#!/bin/sh\nexit 0\n');
  fs.writeFileSync(f.hook, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  rejected(f.lock('install'), /pre-receive already exists.*move it aside/);
  assert.equal(fs.readFileSync(f.hook, 'utf8'), '#!/bin/sh\nexit 0\n');
  const unprotected = f.merge(f.base, 'before installation');
  ok(f.push(unprotected, 'integration'));
  fs.unlinkSync(f.hook);
  const gitDir = path.join(f.work, '.git');
  ok(f.branch('lock', 'install', '--repo', gitDir));
  ok(f.branch('lock', 'remove', '--repo', gitDir));
  ok(f.lock('install'));
  ok(f.lock('status'));
  const original = fs.readFileSync(f.hook, 'utf8');
  fs.appendFileSync(f.hook, '# edited\n');
  rejected(f.lock('status'), /RED.*hook changed/);
  rejected(f.branch('status'), /RED.*hook changed/);
  rejected(f.lock('remove'), /hook changed/);
  rejected(f.lock('install'), /pre-receive already exists/);
  fs.unlinkSync(f.hook);
  rejected(f.lock('status'), /RED.*hook missing/);
  ok(f.lock('install'));
  assert.equal(fs.readFileSync(f.hook, 'utf8'), original);
  ok(f.lock('remove'));
  assert.equal(fs.existsSync(f.hook), false);
  assert.equal(fs.readFileSync(other, 'utf8'), '#!/bin/sh\nexit 0\n');
});

test('2: hand merges cannot move main, integration, a pattern line or a ledger-named line', (t) => {
  const f = fixture(t, { install: false });
  f.append({ verb: 'join', branch: 'item', into: 'named-line' });
  ok(f.lock('install'));
  const tip = f.merge(f.base, 'hand merge');
  for (const name of ['main', 'integration', 'candidate/one', 'named-line']) {
    rejected(f.push(tip, name), /fresh exact intent/);
    assert.equal(f.remoteTip(name), ['main', 'integration'].includes(name) ? f.base : null);
  }
  ok(f.push(tip, 'candidate-other'));
  assert.equal(f.remoteTip('candidate-other'), tip);
  const dynamic = f.merge(f.base, 'manual/dynamic');
  f.g('branch', 'dynamic-line', dynamic);
  ok(f.branch('owner', 'owner'));
  ok(f.branch('record', '--line', 'dynamic-line', '--since', f.base, '--remote', 'shared', '--as', 'owner'));
  rejected(f.push(dynamic, 'dynamic-line'), /fresh exact intent/);
  assert.equal(f.remoteTip('dynamic-line'), null);
});

test('3: branch join and atomic ship publish their own exact intents', (t) => {
  const f = fixture(t);
  ok(f.branch('owner', 'owner'));
  f.workItem('docs');
  rejected(f.join('docs', '--as', 'other'), /merge owner/);
  assert.equal(f.remoteTip('integration'), f.base);
  ok(f.join('docs'));
  const first = f.g('rev-parse', 'integration');
  assert.equal(f.remoteTip('integration'), first);
  assert.equal(f.remoteTip('main'), f.base);
  f.workItem('more');
  ok(f.branch('join', 'more', '--as', 'owner', '--read-by', 'reviewer', '--no-record', 'fixture', '--no-receipt', 'docs only'));
  const line = f.g('rev-parse', 'integration');
  assert.notEqual(line, first);
  assert.equal(f.remoteTip('integration'), first);
  ok(f.branch('ship', '--as', 'owner', '--verdict', 'docs: pass\nmore: pass', '--no-test-receipt', 'docs only', '--no-close', '--push', 'shared'));
  assert.equal(f.remoteTip('main'), line);
  assert.equal(f.remoteTip('integration'), line);
});

test('3: intents must match both tips and the ref, must be fresh, and can only be used once', (t) => {
  const f = fixture(t);
  const tip = f.batch(1)[1];
  f.intent('integration', f.base, tip, { when: Date.now() - 180_000 });
  f.intent('integration', absent, tip);
  f.intent('integration', f.base, f.base);
  f.intent('candidate/elsewhere', f.base, tip);
  rejected(f.push(tip, 'integration'), /fresh exact intent/);
  assert.equal(f.remoteTip('integration'), f.base);
  f.intent('integration', f.base, tip);
  ok(f.push(tip, 'integration'));
  assert.equal(f.remoteTip('integration'), tip);
  f.setRef('refs/heads/integration', f.base, tip);
  rejected(f.push(tip, 'integration'), /fresh exact intent/);
  assert.equal(f.remoteTip('integration'), f.base);
});

test('3: main remains forward-only and protected deletion requires an intent', (t) => {
  const f = fixture(t);
  const tip = f.batch(1)[1];
  f.intent('main', f.base, tip, { verb: 'ship' });
  ok(f.push(tip, 'main'));
  f.intent('main', tip, f.base, { verb: 'ship' });
  rejected(f.push(f.base, 'main', '--force'), /forward-only/);
  rejected(f.push('', 'main'), /forward-only/);
  assert.equal(f.remoteTip('main'), tip);
  f.intent('integration', f.base, tip);
  ok(f.push(tip, 'integration'));
  rejected(f.push('', 'integration'), /fresh exact intent/);
  const other = f.merge(f.base, 'rewritten integration');
  rejected(f.push(other, 'integration', '--force'), /fresh exact intent/);
  assert.equal(f.remoteTip('integration'), tip);
  f.intent('integration', tip, absent, { verb: 'close' });
  ok(f.push('', 'integration'));
  assert.equal(f.remoteTip('integration'), null);
});

test('4: exact intents cannot approve an uncovered merge, an 11th item or an old batch', (t) => {
  const f = fixture(t);
  const unknown = f.merge(f.base, 'uncovered');
  f.intent('integration', f.base, unknown);
  rejected(f.push(unknown, 'integration'), /uncovered first-parent merge/);
  assert.equal(f.remoteTip('integration'), f.base);
  const tips = f.batch(11);
  f.intent('integration', f.base, tips[10]);
  ok(f.push(tips[10], 'integration'));
  f.intent('integration', tips[10], tips[11]);
  rejected(f.push(tips[11], 'integration'), /11 items, limit 10/);
  assert.equal(f.remoteTip('integration'), tips[10]);
  const [base, old] = f.batch(1, new Date(Date.now() - 5 * 3_600_000).toISOString());
  f.intent('candidate/old', absent, old);
  rejected(f.push(old, 'candidate/old'), /5\.0h, limit 4h/);
  assert.equal(f.remoteTip('candidate/old'), null);
  assert.equal(base, f.base);
});

test('8: a second batch inherits the frozen tip without gaining another slot by renaming', (t) => {
  const f = fixture(t);
  const tips = f.batch(11);
  f.intent('integration', f.base, tips[10]);
  ok(f.push(tips[10], 'integration'));
  const openedAt = new Date().toISOString();
  fileLedger(f.ledger).writeState({ batches: [
    { branch: 'integration', frozen: true, openedAt },
    { branch: 'integration-next', frozen: false, openedAt },
  ] });
  f.intent('integration-next', absent, tips[11], { verb: 'join' });
  ok(f.push(tips[11], 'integration-next'));
  assert.equal(f.remoteTip('integration-next'), tips[11]);
  f.intent('candidate/renamed', absent, tips[11], { verb: 'join' });
  rejected(f.push(tips[11], 'candidate/renamed'), /11 items, limit 10/);
  assert.equal(f.remoteTip('candidate/renamed'), null);
  f.intent('candidate/within-limit', absent, tips[10]);
  ok(f.push(tips[10], 'candidate/within-limit'));
  assert.equal(f.remoteTip('candidate/within-limit'), tips[10]);
});

test('5: missing settings or a broken ledger fail closed while an ordinary branch still pushes', (t) => {
  const f = fixture(t);
  const tip = f.batch(1)[1];
  const config = fs.readFileSync(f.config);
  const ledger = fs.readFileSync(f.ledger);
  f.intent('integration', f.base, tip);
  fs.unlinkSync(f.config);
  rejected(f.push(tip, 'integration'), /restore readable ledger and branches settings, then run node factory\/tools\/branch\.mjs lock install --repo/);
  assert.equal(f.remoteTip('integration'), f.base);
  ok(f.push(tip, 'ordinary/missing-settings'));
  fs.writeFileSync(f.config, config);
  fs.writeFileSync(f.ledger, 'broken ledger\n');
  rejected(f.push(tip, 'integration'), /restore readable ledger and branches settings/);
  assert.equal(f.remoteTip('integration'), f.base);
  ok(f.push(tip, 'ordinary/broken-ledger'));
  assert.equal(f.remoteTip('ordinary/broken-ledger'), tip);
  fs.writeFileSync(f.ledger, ledger);
  ok(f.push(tip, 'integration'));
});

test('6: the named emergency opening is recorded, shown RED in both checks, and expires', (t) => {
  const f = fixture(t);
  const args = ['lock', 'open', '--reason', 'restore the line', '--as', 'owner'];
  rejected(f.branch(...args, '--minutes', '61'), /1-60/);
  const tip = f.merge(f.base, 'emergency repair');
  rejected(f.push(tip, 'integration'), /fresh exact intent/);
  ok(f.branch(...args, '--minutes', '5'));
  const rows = fileLedger(f.ledger).read();
  assert.match(rows.at(-1).reason, /restore the line/);
  assert.equal(rows.at(-1).by, 'owner');
  assert.equal(Date.parse(rows.at(-1).until) - Date.parse(rows.at(-1).at), 300_000);
  ok(f.push(tip, 'integration'));
  assert.equal(f.remoteTip('integration'), tip);
  rejected(f.push('', 'main'), /forward-only/);
  rejected(f.branch('status'), /RED.*emergency open.*owner.*restore the line/);
  const tools = path.join(f.work, 'factory', 'tools');
  fs.cpSync(here, tools, { recursive: true, filter: (file) => !file.endsWith('.test.mjs') });
  fs.copyFileSync(path.resolve(here, '../../harness/plugin/scripts/config.mjs'), path.join(tools, 'config.mjs'));
  const check = () => {
    const result = run(f.work, process.execPath, [supervisor, 'check'], f.env);
    assert.ok(result.code === 0 || result.code === 1, result.err);
    const report = JSON.parse(result.out);
    assert.equal(result.code, report.total ? 1 : 0);
    return report;
  };
  assert.ok(check().actions.some((action) => action.colour === 'RED' && action.reason.includes('emergency open')));
  const start = Date.now() - 120_000;
  f.append({ verb: 'lock-open', branch: null, by: 'owner', reason: 'expired', at: new Date(start).toISOString(), until: new Date(start + 60_000).toISOString() });
  const after = f.merge(tip, 'after expiry');
  rejected(f.push(after, 'integration'), /fresh exact intent/);
  assert.equal(f.remoteTip('integration'), tip);
  assert.doesNotMatch(f.branch('status').out, /emergency open/);
  assert.ok(!check().actions.some((action) => action.reason.includes('emergency open')));
  fs.unlinkSync(f.hook);
  assert.ok(check().actions.some((action) => action.colour === 'RED' && action.reason.includes('hook missing')));
});

test('7: deleting the client hooks has no effect on a direct push to the server', (t) => {
  const f = fixture(t);
  f.g('config', 'core.hooksPath', path.join(f.work, 'no-client-hooks'));
  const tip = f.merge(f.base, 'hand merge');
  rejected(f.push(tip, 'integration'), /fresh exact intent/);
  ok(f.push(tip, 'ordinary'));
  assert.equal(f.remoteTip('integration'), f.base);
  assert.equal(f.remoteTip('ordinary'), tip);
});

test('3: record can publish a recorded merge and takeout can publish the covered rebuild', (t) => {
  const f = fixture(t);
  ok(f.branch('owner', 'owner'));
  const tip = f.merge(f.base, 'manual/fixture');
  f.g('update-ref', 'refs/heads/integration', tip, f.base);
  ok(f.branch('record', '--line', 'integration', '--since', f.base, '--remote', 'shared', '--as', 'owner', '--push', 'shared'));
  assert.equal(f.remoteTip('integration'), tip);
  f.workItem('keep');
  ok(f.join('keep'));
  f.workItem('remove');
  ok(f.join('remove'));
  const before = f.remoteTip('integration');
  ok(f.branch('takeout', 'remove', '--reason', 'remove from this batch', '--as', 'owner', '--push', 'shared'));
  const after = f.g('rev-parse', 'integration');
  assert.notEqual(after, before);
  assert.equal(f.remoteTip('integration'), after);
  assert.equal(f.git('merge-base', '--is-ancestor', 'keep', after).code, 0);
  assert.equal(f.git('merge-base', '--is-ancestor', 'remove', after).code, 1);
});

const aged = () => new Date(Date.now() - 30 * 3_600_000).toISOString();
const frozen = (f, openedAt, second = false) => fileLedger(f.ledger).writeState({
  batches: [{ branch: 'integration', frozen: true, openedAt },
    ...(second ? [{ branch: 'integration-next', frozen: true, openedAt }] : [])],
});

test('R2-1: ship accepts ten frozen items after 30 hours and still refuses an uncovered merge', (t) => {
  const f = fixture(t);
  const time = aged();
  const tip = f.batch(10, time).at(-1);
  f.seed(tip, 'integration');
  frozen(f, time);
  const uncovered = f.merge(tip, 'uncovered');
  f.intent('main', f.base, uncovered, { verb: 'ship' });
  rejected(f.push(uncovered, 'main'), /uncovered first-parent merge/);
  assert.equal(f.remoteTip('main'), f.base);
  f.intent('main', f.base, tip, { verb: 'ship' });
  ok(f.push(tip, 'main'));
  assert.equal(f.remoteTip('main'), tip);
});

test('R2-1: ship publishes two ten-item batches together and close can delete an over-limit line', (t) => {
  const f = fixture(t);
  const first = f.batch(10).at(-1);
  const second = f.batch(10, undefined, first, 10).at(-1);
  f.seed(first, 'integration');
  f.seed(second, 'integration-next');
  frozen(f, new Date().toISOString(), true);
  f.intent('integration-next', second, absent, { verb: 'close' });
  ok(f.push('', 'integration-next'));
  assert.equal(f.remoteTip('integration-next'), null);
  f.intent('main', f.base, second, { verb: 'ship' });
  f.intent('integration', first, second, { verb: 'ship' });
  ok(f.git('push', '--atomic', 'shared', second + ':refs/heads/main', second + ':refs/heads/integration'));
  assert.equal(f.remoteTip('main'), second);
  assert.equal(f.remoteTip('integration'), second);
});

for (const verb of ['join', 'record', 'takeout']) {
  for (const limit of ['age', 'size']) {
    test(`R2-2: ${verb} only enforces the ${limit} limit when adding an item`, (t) => {
      const f = fixture(t);
      const time = limit === 'age' ? aged() : undefined;
      const tips = f.batch(limit === 'size' ? 12 : 2, time);
      const old = tips.at(-1);
      f.seed(old, 'integration');
      const repaired = verb === 'takeout' ? tips.at(-2) : f.merge(old, 'repair');
      if (verb !== 'takeout') f.append({ verb, branch: 'item-1', into: 'integration', mergeCommit: repaired });
      const added = f.merge(repaired, 'added');
      f.append({ verb: 'record', branch: 'added', into: 'integration', mergeCommit: added });
      const reason = limit === 'age' ? /batch has waited/ : /items, limit 10/;
      f.intent('integration', old, added, { verb });
      rejected(f.push(added, 'integration', '--force'), reason);
      assert.equal(f.remoteTip('integration'), old);
      f.intent('candidate/copied', absent, repaired, { verb });
      rejected(f.push(repaired, 'candidate/copied'), reason);
      assert.equal(f.remoteTip('candidate/copied'), null);
      f.intent('integration', old, repaired, { verb });
      ok(f.push(repaired, 'integration', '--force'));
      assert.equal(f.remoteTip('integration'), repaired);
    });
  }
}

test('R2-3: a first-parent merge bringing in main needs no ledger row', (t) => {
  const f = fixture(t);
  const tree = f.g('rev-parse', f.base + '^{tree}');
  const parent = (label) => f.g('commit-tree', tree, '-p', f.base, '-m', label);
  const mainParent = parent('main parent');
  const main = f.g('commit-tree', tree, '-p', mainParent, '-m', 'main advanced again');
  const tip = f.batch(1)[1];
  f.seed(main, 'main');
  f.seed(tip, 'integration');
  const merge = (second) => f.g('commit-tree', tree, '-p', tip, '-p', second, '-m', 'Merge into the line');
  const outside = merge(parent('outside main'));
  f.intent('integration', tip, outside);
  rejected(f.push(outside, 'integration'), /uncovered first-parent merge/);
  assert.equal(f.remoteTip('integration'), tip);
  const fromMain = merge(mainParent);
  f.intent('integration', tip, fromMain);
  ok(f.push(fromMain, 'integration'));
  assert.equal(f.remoteTip('integration'), fromMain);
});

test('R2-4: a missing hook tool lets ordinary pushes through and names the file on protected pushes', (t) => {
  const f = fixture(t, { install: false, copyTools: true });
  f.append({ verb: 'join', branch: 'item', into: 'named-line' });
  ok(f.lock('install'));
  const tool = path.join(f.tools, 'line-lock.mjs');
  fs.renameSync(tool, tool + '.missing');
  const tip = f.batch(1)[1];
  ok(f.push(tip, 'ordinary'));
  assert.equal(f.remoteTip('ordinary'), tip);
  for (const name of ['main', 'integration', 'integration-next', 'candidate/nested/one', 'named-line']) {
    const result = f.push(tip, name);
    rejected(result, /remote: line lock: [^\r\n]*line-lock\.mjs[^\r\n]*\./);
    assert.equal(result.err.split(/\r?\n/).filter((line) => line.startsWith('remote:')).length, 1);
    assert.equal(f.remoteTip(name), ['main', 'integration'].includes(name) ? f.base : null);
  }
});

test('R2-5: branches.linePatterns protects its matches', (t) => {
  const f = fixture(t, { install: false });
  fs.writeFileSync(f.config, JSON.stringify({ branches: { linePatterns: ['release/*'] } }));
  ok(f.lock('install'));
  rejected(f.push(f.base, 'release/one'), /fresh exact intent/);
  assert.equal(f.remoteTip('release/one'), null);
  ok(f.push(f.base, 'release-other'));
  assert.equal(f.remoteTip('release-other'), f.base);
});

test('R2-6: line-lock source has no byte order mark', () => {
  assert.notDeepEqual(fs.readFileSync(path.join(here, 'line-lock.mjs')).subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
});

test('R2-7: the method documents shipping limits and the status walk for server-side writes', () => {
  const doc = fs.readFileSync(path.resolve(here, '../../core/methods/join-and-ship.md'), 'utf8');
  const required = [
    /item and age limits apply only when an update adds an item.*never hold back a ship/,
    /inside the server repository itself.*update-ref.*worktrees.*fetch.*reference-transaction.*refuses/,
    /branch -C.*without asking any hook.*Status shows RED/,
  ];
  assert.deepEqual(required.filter((text) => !text.test(doc)).map(String), []);
});

test('the lock and join read one cap: the project\'s "cap" setting goes before the signal file, and a cap that cannot be read refuses', (t) => {
  const f = fixture(t);
  const set = (cap) => fs.writeFileSync(f.config, JSON.stringify({ branches: { linePatterns: ['candidate/*'], cap } }));
  const tips = f.batch(3);
  set({ items: 2 });
  f.intent('integration', f.base, tips[2]);
  ok(f.push(tips[2], 'integration'));
  f.intent('integration', tips[2], tips[3]);
  rejected(f.push(tips[3], 'integration'), /3 items, limit 2/);
  set({ items: '2' });
  f.intent('integration', tips[2], tips[3]);
  rejected(f.push(tips[3], 'integration'), /restore readable ledger and branches settings/);
  set({ items: 3 });
  f.intent('integration', tips[2], tips[3]);
  ok(f.push(tips[3], 'integration'));
  assert.equal(f.remoteTip('integration'), tips[3]);
});

test('batchAgainst: full at the cap, over above it, and never without a cap it can read', () => {
  const cap = capOfBatch({ cap: { items: 3, hours: 2 } }, { items: 2 });
  assert.deepEqual(cap, { items: 2, hours: 2 });
  assert.deepEqual(batchAgainst(cap, 1, 0), { full: null, over: [] });
  assert.deepEqual(batchAgainst(cap, 2, 0), { full: '2 items', over: [] });
  assert.deepEqual(batchAgainst(cap, 3, 3 * 3_600_000).over, ['batch has 3 items, limit 2', 'batch has waited 3.0h, limit 2h']);
  assert.throws(() => batchAgainst({ items: 'x', hours: 2 }, 1, 0), /cannot be read/);
});

test('an emergency opening is no branch\'s state, for the branch commands and for the tracker', (t) => {
  const f = fixture(t);
  f.workItem('docs');
  const states = () => { const rows = fileLedger(f.ledger).read(); return { rows, derived: [...derive(rows)].map(([name, b]) => [name, b.last.verb]), tracked: [...ledgerStates(rows).values()].map((s) => [s.name, s.state]) }; };
  const before = states();
  ok(f.branch('lock', 'open', '--minutes', '5', '--reason', 'emergency', '--as', 'owner'));
  const after = states();
  assert.equal(after.rows.length, before.rows.length + 1);
  assert.deepEqual([after.derived, after.tracked], [before.derived, before.tracked]);
  assert.deepEqual(after.derived, [['docs', 'open']]);
});

// ---- A move made inside the server repository itself: the reference-transaction hook.
const inside = (f, ...args) => f.remoteGit(...args);
const objects = (f, tip) => ok(f.push(tip, 'fixture-objects', '--force'));
const locked = /line lock: refs\/heads\/[^ ]+ requires a fresh exact intent/;

test('inside the server: update-ref on main, a line, a pattern name and a ledger-named line is refused; an ordinary name passes', (t) => {
  const f = fixture(t, { install: false });
  f.append({ verb: 'join', branch: 'item', into: 'named-line' });
  ok(f.lock('install'));
  const tip = f.merge(f.base, 'moved inside');
  objects(f, tip);
  for (const name of ['main', 'integration', 'candidate/one', 'named-line']) {
    rejected(inside(f, 'update-ref', 'refs/heads/' + name, tip), locked);
    rejected(inside(f, 'update-ref', 'refs/heads/' + name, tip, f.remoteTip(name) ?? absent), locked);
    assert.equal(f.remoteTip(name), ['main', 'integration'].includes(name) ? f.base : null);
  }
  ok(inside(f, 'update-ref', 'refs/heads/ordinary', tip));
  ok(inside(f, 'update-ref', 'refs/heads/candidate-other', tip));
  ok(inside(f, 'update-ref', '-d', 'refs/heads/ordinary'));
});

test('inside the server: a line the ledger names after the installation is refused too', (t) => {
  const f = fixture(t);
  const dynamic = f.merge(f.base, 'manual/dynamic');
  f.g('branch', 'dynamic-line', dynamic);
  ok(f.branch('owner', 'owner'));
  ok(f.branch('record', '--line', 'dynamic-line', '--since', f.base, '--remote', 'shared', '--as', 'owner'));
  objects(f, dynamic);
  rejected(inside(f, 'update-ref', 'refs/heads/dynamic-line', dynamic), locked);
  assert.equal(f.remoteTip('dynamic-line'), null);
});

test('inside the server: deleting, renaming, a symbolic ref, a fetch and a commit in a worktree cannot move main', (t) => {
  const f = fixture(t);
  const tip = f.merge(f.base, 'moved inside');
  objects(f, tip);
  for (const packed of [false, true]) {
    if (packed) ok(inside(f, 'pack-refs', '--all'));
    rejected(inside(f, 'update-ref', '-d', 'refs/heads/main'), /forward-only/);
    rejected(inside(f, 'update-ref', '-d', 'refs/heads/main', f.base), /forward-only/);
    rejected(inside(f, 'branch', '-m', 'main', 'old-main'), /forward-only/);
    rejected(inside(f, 'branch', '-M', 'fixture-objects', 'main'), /forward-only/);
    f.setRef('refs/heads/fixture-objects', tip); // git drops the renamed branch's name before it asks about the target, and does not put it back
    rejected(inside(f, 'branch', '-D', 'integration'), locked);
    assert.equal(f.remoteTip('main'), f.base);
    assert.equal(f.remoteTip('integration'), f.base);
    assert.equal(f.remoteTip('fixture-objects'), tip);
  }
  rejected(inside(f, 'symbolic-ref', 'refs/heads/main', 'refs/heads/fixture-objects'), /symbolic/);
  ok(inside(f, 'symbolic-ref', 'refs/heads/alias', 'refs/heads/main'));
  rejected(inside(f, 'update-ref', 'refs/heads/alias', tip), locked);
  f.g('branch', '-f', 'elsewhere', tip);
  rejected(inside(f, 'fetch', f.work, 'elsewhere:main'), locked);
  const tree = path.join(path.dirname(f.shared), 'on-main');
  ok(inside(f, 'worktree', 'add', tree, 'main'));
  rejected(run(tree, 'git', ['commit', '--allow-empty', '-m', 'straight on main'], f.env), locked);
  assert.equal(f.remoteTip('main'), f.base);
});

test('inside the server: other letters for a protected name are refused, by push too', (t) => {
  const f = fixture(t);
  const tip = f.merge(f.base, 'other letters');
  objects(f, tip);
  ok(inside(f, 'pack-refs', '--all'));
  for (const name of ['MAIN', 'Integration', 'Candidate/one']) {
    rejected(inside(f, 'update-ref', 'refs/heads/' + name, tip), /other letters/);
    rejected(f.push(tip, name), /other letters/);
  }
  assert.equal(f.remoteTip('main'), f.base);
});

test('ordinary work in the server repository goes on: worktrees, commits, renames, fetch, pack-refs and gc, and none of it starts the tool', (t) => {
  const f = fixture(t, { copyTools: true });
  const tip = f.batch(1)[1];
  f.intent('integration', f.base, tip);
  ok(f.push(tip, 'integration'));
  const before = ['main', 'integration'].map(f.remoteTip);
  // A tool that says so when it is started: an ordinary ref must not cost a start.
  const tool = path.join(f.tools, 'line-lock.mjs');
  const started = path.join(path.dirname(f.shared), 'started');
  const real = fs.readFileSync(tool, 'utf8');
  fs.writeFileSync(tool, "import { appendFileSync as mark } from 'node:fs'; mark(" + JSON.stringify(started) + ", 'x');\n" + real);
  const tree = path.join(path.dirname(f.shared), 'on-item');
  ok(inside(f, 'worktree', 'add', '-b', 'item/one', tree, 'main'));
  fs.writeFileSync(path.join(tree, 'one.md'), 'one\n');
  ok(run(tree, 'git', ['add', 'one.md'], f.env));
  ok(run(tree, 'git', ['commit', '-m', 'one'], f.env));
  ok(run(tree, 'git', ['commit', '--amend', '-m', 'one again'], f.env));
  ok(run(tree, 'git', ['merge', '--no-ff', '-m', 'from the line', 'integration'], f.env));
  ok(run(tree, 'git', ['reset', '--hard', 'HEAD~1'], f.env));
  ok(run(tree, 'git', ['switch', '-c', 'item/two'], f.env));
  ok(inside(f, 'branch', '-m', 'item/one', 'item/three'));
  ok(inside(f, 'branch', '-D', 'item/three'));
  ok(inside(f, 'fetch', f.work, 'main:refs/remotes/work/main', '+integration:item/fetched'));
  assert.equal(fs.existsSync(started), false);
  // git tidies every ref in one go, the protected ones too: their value stays, so it is let through.
  ok(inside(f, 'pack-refs', '--all'));
  assert.equal(fs.existsSync(path.join(f.shared, 'refs', 'heads', 'main')), false);
  assert.equal(fs.existsSync(started), true); // so the mark would have shown a start above
  ok(inside(f, 'gc'));
  ok(inside(f, 'worktree', 'remove', '--force', tree));
  ok(inside(f, 'worktree', 'prune'));
  assert.deepEqual(['main', 'integration'].map(f.remoteTip), before);
  assert.doesNotMatch(f.branch('status').out, /line-lock/);
});

test('the tool\'s own push passes both hooks with one intent: a join, a ship of two refs, a takeout and a closed line, loose and packed', (t) => {
  const f = fixture(t);
  assert.equal(fs.existsSync(f.refHook), true);
  ok(f.branch('owner', 'owner'));
  f.workItem('keep');
  ok(f.join('keep'));
  ok(inside(f, 'pack-refs', '--all'));
  f.workItem('out');
  ok(f.join('out'));
  ok(f.branch('takeout', 'out', '--reason', 'not this time', '--as', 'owner', '--push', 'shared'));
  assert.equal(f.remoteTip('integration'), f.g('rev-parse', 'integration'));
  ok(f.branch('ship', '--as', 'owner', '--verdict', 'keep: pass', '--no-test-receipt', 'docs only', '--no-close', '--push', 'shared'));
  assert.equal(f.remoteTip('main'), f.g('rev-parse', 'integration'));
  assert.doesNotMatch(f.branch('status').out, /line-lock/);
  for (const packed of [false, true]) {
    f.seed(f.base, 'candidate/done');
    if (packed) { ok(inside(f, 'pack-refs', '--all')); f.seed(f.remoteTip('main'), 'candidate/done'); }
    f.intent('candidate/done', f.remoteTip('candidate/done'), absent, { verb: 'close' });
    ok(f.push('', 'candidate/done'));
    assert.equal(f.remoteTip('candidate/done'), null);
  }
  const journal = fileLedger(f.ledger + '.intents').readState();
  assert.deepEqual(journal.intents, []);
});

test('what one push was let through for does not serve another move', (t) => {
  const f = fixture(t);
  const [, one, two] = f.batch(2);
  objects(f, two);
  f.intent('integration', f.base, one);
  ok(f.push(one, 'integration'));
  rejected(inside(f, 'update-ref', 'refs/heads/integration', two), locked);
  f.setRef('refs/heads/integration', f.base);
  rejected(inside(f, 'update-ref', 'refs/heads/integration', one), locked);
  f.intent('integration', f.base, one);
  rejected(inside(f, 'update-ref', 'refs/heads/integration', one), locked);
  assert.equal(f.remoteTip('integration'), f.base);
});

test('an emergency opening lets a move inside the server through; main stays forward-only', (t) => {
  const f = fixture(t);
  const tip = f.merge(f.base, 'emergency');
  objects(f, tip);
  ok(f.branch('lock', 'open', '--minutes', '5', '--reason', 'emergency', '--as', 'owner'));
  ok(inside(f, 'update-ref', 'refs/heads/integration', tip));
  ok(inside(f, 'update-ref', 'refs/heads/main', tip));
  rejected(inside(f, 'update-ref', 'refs/heads/main', f.base), /forward-only/);
  assert.equal(f.remoteTip('main'), tip);
});

test('a missing tool or ledger refuses protected names inside the server and lets the rest pass', (t) => {
  const f = fixture(t, { copyTools: true });
  const tip = f.merge(f.base, 'moved inside');
  objects(f, tip);
  const tool = path.join(f.tools, 'line-lock.mjs');
  fs.renameSync(tool, tool + '.missing');
  rejected(inside(f, 'update-ref', 'refs/heads/main', tip), /cannot start [^\r\n]*line-lock\.mjs/);
  ok(inside(f, 'update-ref', 'refs/heads/ordinary', tip));
  fs.renameSync(tool + '.missing', tool);
  const ledger = fs.readFileSync(f.ledger);
  fs.writeFileSync(f.ledger, 'broken ledger\n');
  rejected(inside(f, 'update-ref', 'refs/heads/main', tip), /restore readable ledger and branches settings/);
  ok(inside(f, 'update-ref', 'refs/heads/ordinary-two', tip));
  fs.writeFileSync(f.ledger, ledger);
  assert.equal(f.remoteTip('main'), f.base);
});

test('install, status and remove handle both hooks, and a foreign one of either name is kept', (t) => {
  const f = fixture(t, { install: false });
  fs.mkdirSync(path.dirname(f.refHook), { recursive: true });
  fs.writeFileSync(f.refHook, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  rejected(f.lock('install'), /reference-transaction already exists.*move it aside/);
  assert.equal(fs.existsSync(f.hook), false);
  fs.unlinkSync(f.refHook);
  ok(f.lock('install'));
  assert.match(ok(f.lock('status')), /installed.*pre-receive.*reference-transaction/);
  fs.appendFileSync(f.refHook, '# edited\n');
  rejected(f.lock('status'), /RED.*reference-transaction hook changed/);
  rejected(f.lock('remove'), /reference-transaction hook changed/);
  assert.equal(fs.existsSync(f.hook), true);
  fs.unlinkSync(f.refHook);
  rejected(f.branch('status'), /RED.*reference-transaction hook missing/);
  ok(f.lock('install'));
  ok(f.lock('status'));
  ok(f.lock('remove'));
  assert.deepEqual([f.hook, f.refHook].map(fs.existsSync), [false, false]);
});

test('status is RED when main moved in a way no hook sees, until the lock is installed again', (t) => {
  const f = fixture(t);
  assert.doesNotMatch(f.branch('status').out, /line-lock/);
  const tip = f.merge(f.base, 'copied over');
  objects(f, tip);
  ok(inside(f, 'branch', '-C', 'fixture-objects', 'main')); // git tells no hook about a copy
  assert.equal(f.remoteTip('main'), tip);
  rejected(f.branch('status'), /RED.*main moved round the lock/);
  rejected(f.lock('status'), /RED.*main moved round the lock/);
  ok(f.lock('install'));
  ok(f.lock('status'));
});

test('a line pattern added after the installation is shown until the lock is installed again', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.config, JSON.stringify({ branches: { linePatterns: ['candidate/*', 'release/*'] } }));
  rejected(f.lock('status'), /RED.*line patterns changed/);
  ok(f.lock('install'));
  objects(f, f.base);
  rejected(inside(f, 'update-ref', 'refs/heads/release/one', f.base), locked);
});

test('an open lock window still deletes no permanent branch and no open batch, by push or inside the server', (t) => {
  const f = fixture(t, { install: false });
  fs.writeFileSync(f.config, JSON.stringify({ branches: { lines: { future: { from: 'main' } } } }));
  const openedAt = new Date().toISOString();
  fileLedger(f.ledger).writeState({ owner: 'owner', batches: [{ branch: 'repair', items: ['x'], frozen: false, openedAt }], lines: { future: { batches: [{ branch: 'repair-future', items: ['y'], frozen: false, openedAt }] } } });
  const kept = ['integration', 'integration-next', 'integration-next-2', 'future', 'integration-future', 'integration-future-next', 'repair', 'repair-future'];
  for (const name of [...kept, 'old-line']) f.seed(f.base, name);
  f.append({ verb: 'join', branch: 'item', into: 'old-line' });
  ok(f.lock('install'));
  ok(f.branch('lock', 'open', '--minutes', '5', '--reason', 'emergency', '--as', 'owner'));
  for (const name of kept) {
    rejected(f.push('', name), /never deleted|forward-only/);
    assert.equal(f.remoteTip(name), f.base, name);
  }
  ok(f.push('', 'old-line'));
  assert.equal(f.remoteTip('old-line'), null);
});

const letters = (f) => {
  const tip = f.merge(f.base, 'other letters');
  objects(f, tip);
  return tip;
};
test('a protected branch in other letters is refused wherever the letters differ: the folder, a line, a name the ledger gave later', (t) => {
  const f = fixture(t, { install: false });
  fs.writeFileSync(f.config, JSON.stringify({ branches: { linePatterns: ['candidate/*'], lines: { 'version-2': { follows: true } } } }));
  f.seed(f.base, 'version-2');
  ok(f.lock('install'));
  const index = fileLedger(f.ledger + '.line-index');
  ok(f.branch('owner', 'owner'));
  const dynamic = f.merge(f.base, 'manual/dynamic');
  f.g('branch', 'dynamic-line', dynamic);
  ok(f.branch('record', '--line', 'dynamic-line', '--since', f.base, '--remote', 'shared', '--as', 'owner'));
  assert.ok(index.readState().lines.includes('dynamic-line'));
  const tip = letters(f);
  for (const ref of ['refs/heads/Main', 'refs/HEADS/main', 'refs/Heads/Integration', 'refs/heads/Version-2', 'refs/heads/CANDIDATE/one', 'refs/HEADS/dynamic-line', 'refs/heads/Dynamic-Line']) {
    rejected(inside(f, 'update-ref', ref, tip), /other letters/);
    rejected(f.git('push', 'shared', tip + ':' + ref), /other letters|cannot be resolved|not a full refname|failed to push/);
  }
  assert.equal(f.remoteTip('main'), f.base);
  assert.equal(f.remoteTip('version-2'), f.base);
  ok(inside(f, 'update-ref', 'refs/heads/item/REQ-7', tip));
  ok(f.push(tip, 'item/REQ-8'));
});

test('without a whole signal file no protected branch moves or goes, also in an open lock window; an ordinary one does', (t) => {
  const f = fixture(t);
  const file = f.ledger + '.signal.json';
  const good = fs.readFileSync(file, 'utf8');
  assert.deepEqual(JSON.parse(good), { batches: [] }, 'the first installation starts it');
  const tip = letters(f);
  f.seed(tip, 'integration-next');
  for (const open of [false, true]) {
    if (open) ok(f.branch('lock', 'open', '--minutes', '5', '--reason', 'emergency', '--as', 'owner'));
    for (const bad of [null, '', '{ broken', 'null', '{}', '{"batches":[{}]}', '{"batches":[],"lines":{"future":{}}}']) {
      if (bad === null) fs.rmSync(file); else fs.writeFileSync(file, bad);
      for (const act of [() => f.push(tip, 'integration'), () => f.push('', 'integration'), () => f.push(tip, 'main'), () => inside(f, 'update-ref', 'refs/heads/integration', tip), () => inside(f, 'update-ref', '-d', 'refs/heads/integration')])
        rejected(act(), /signal file .* is missing, empty or damaged/);
      assert.match(f.lock('status').out, /RED.*signal file/);
      ok(f.push(tip, 'ordinary/one', '--force'));
    }
    assert.equal(f.remoteTip('integration'), f.base);
    assert.equal(f.remoteTip('main'), f.base);
    fs.writeFileSync(file, good);
  }
  ok(f.push(tip, 'integration')); // the window is still open, and the file is back
  fs.rmSync(file);
  ok(f.lock('install'));
  assert.equal(fs.existsSync(file), false, 'a later installation does not start a new one over a lost one');
});

test('a signal file written anew does not free a batch the ledger still has work in', (t) => {
  const f = fixture(t);
  const tip = f.merge(f.base, 'work');
  f.seed(tip, 'candidate/one');
  f.append({ verb: 'join', branch: 'work', state: 'joined', into: 'candidate/one', mergeCommit: tip, at: new Date().toISOString() });
  ok(f.branch('lock', 'open', '--minutes', '5', '--reason', 'emergency', '--as', 'owner'));
  rejected(f.push('', 'candidate/one'), /the ledger has work waiting in candidate\/one/);
  assert.equal(f.remoteTip('candidate/one'), tip);
  f.append({ verb: 'takeout', branch: 'work', state: 'open', into: 'candidate/one', at: new Date().toISOString() });
  ok(f.push('', 'candidate/one'));
});

test('a repair is held to its own conditions before the push of the same items passes, and never gets the room of an ordinary item', (t) => {
  const f = fixture(t);
  const signal = (...batches) => fileLedger(f.ledger).writeState({ batches });
  const openedAt = new Date(Date.now() - 60_000).toISOString();
  const first = { branch: 'integration', items: [], frozen: true, openedAt };
  const repair = (from, item, at = new Date().toISOString()) => { const commit = f.merge(from, item); f.append({ verb: 'join', branch: item, into: 'integration', repair: 'why', mergeCommit: commit, at }); return commit; };
  const one = f.batch(1)[1];
  f.intent('integration', f.base, one, { verb: 'join' });
  ok(f.push(one, 'integration'));
  const mend = repair(one, 'mend');
  const publish = (from, to) => { f.intent('integration', from, to, { verb: 'join' }); return f.push(to, 'integration'); };
  const only = /a repair goes only into the oldest batch, frozen and with no second one open/;
  signal({ ...first, frozen: false }); rejected(publish(one, mend), only);
  signal(first, { branch: 'integration-next', items: [], frozen: false, openedAt }); rejected(publish(one, mend), only);
  signal({ ...first, branch: 'candidate/older' }, first); rejected(publish(one, mend), only);
  signal(); rejected(publish(one, mend), only);
  assert.equal(f.remoteTip('integration'), one);
  signal(first); ok(publish(one, mend));
  // Two repairs taken out again are still two of the three; with another they are the limit, and the fourth is one too many, of a known item too.
  for (const gone of ['gone-1', 'gone-2']) f.append({ verb: 'join', branch: gone, into: 'integration', repair: 'why', mergeCommit: f.merge(mend, gone), at: new Date().toISOString() });
  for (const gone of ['gone-1', 'gone-2']) f.append({ verb: 'takeout', branch: gone, into: 'integration', state: 'open', at: new Date().toISOString() });
  const again = repair(mend, 'mend');
  rejected(publish(mend, again), /4 repairs, limit 3/);
  assert.equal(f.remoteTip('integration'), mend);
  signal({ ...first, openedAt: new Date(Date.now() + 1000).toISOString() });
  ok(publish(mend, again)); // the rows are of an earlier batch of this name
});
