import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { install } from '../../../init.mjs';
import { openInbox } from './inbox.mjs';
import { dispatchOnce, watchInbox } from './inbox-dispatch.mjs';

const kind = 'stage.completed';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-inbox-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('publish deduplicates stable event IDs, rejects conflicting payloads and preserves the acknowledgement on restart', t => {
  const root = fixture(t);
  let inbox = openInbox(root);
  const event = { kind, key: 'delivery/42', payload: { z: { b: 2, a: 1 }, a: true } };
  const id = inbox.publish(event);
  assert.equal(inbox.publish({ ...event, payload: { a: true, z: { a: 1, b: 2 } } }), id);
  assert.throws(() => inbox.publish({ ...event, payload: {} }), /Conflicting payload/);
  assert.throws(() => inbox.publish({ ...event, kind: 'Untrusted command' }), /Invalid inbox event kind/);
  assert.throws(() => inbox.publish({ ...event, payload: 'x'.repeat(65536) }), /64 KiB/);
  const claim = inbox.claim([kind]);
  assert.deepEqual(claim.event, { id, ...event });
  assert.equal(inbox.ack(claim, { accepted: id }), true);
  inbox.close();
  inbox = openInbox(root);
  try {
    assert.equal(inbox.publish(event), id);
    assert.equal(inbox.claim([kind]), null);
    assert.equal(inbox.status(id).state, 'acknowledged');
    assert.equal(inbox.status(id).attempts, 1);
    assert.deepEqual(inbox.status(id).receipt, { accepted: id });
    assert.equal(Object.hasOwn(inbox.status(id), 'payload'), false);
  } finally { inbox.close(); }
});

test('only one claim owns an event, renewal preserves ownership, and expired claims are fenced', t => {
  const root = fixture(t);
  let clock = 1000;
  const options = { leaseMs: 50 };
  const writer = openInbox(root, { now: () => clock });
  const other = openInbox(root, { now: () => clock });
  try {
    const id = writer.publish({ kind, key: 'test' });
    const first = writer.claim([kind], options);
    assert.equal(other.claim([kind], options), null);
    clock = 1040;
    assert.ok(writer.renew(first, 50));
    clock = 1051;
    assert.equal(other.claim([kind], options), null);
    clock = 1090;
    assert.equal(writer.ack(first), false);
    const second = other.claim([kind], options);
    assert.equal(second.event.id, id);
    assert.equal(second.attempts, 2);
    assert.equal(writer.renew(first, 50), false);
    assert.equal(writer.retry(first, 'stale retry', 50), false);
    assert.ok(other.ack(second));
  } finally { other.close(); writer.close(); }
});

test('independent publishers and dispatchers converge on one acknowledgement in a new inbox', async t => {
  const root = fixture(t);
  const program = path.join(root, 'participant.mjs');
  fs.writeFileSync(program, `
    import { openInbox } from ${JSON.stringify(new URL('./inbox.mjs', import.meta.url).href)};
    import { dispatchOnce } from ${JSON.stringify(new URL('./inbox-dispatch.mjs', import.meta.url).href)};
    const inbox = openInbox(process.cwd());
    const kind = ${JSON.stringify(kind)};
    const id = inbox.publish({ kind, key: 'one-shared-event' });
    const counts = await dispatchOnce(inbox, { [kind]: ({ id }) => ({ id }) });
    inbox.close();
    console.log(JSON.stringify({ id, ...counts }));
  `);
  const run = promisify(execFile);
  const results = await Promise.all(Array.from({ length: 6 }, () => run(process.execPath, [program], { cwd: root, timeout: 10_000 })));
  const receipts = results.map(({ stdout }) => JSON.parse(stdout));
  assert.equal(new Set(receipts.map(row => row.id)).size, 1);
  assert.equal(receipts.reduce((sum, row) => sum + row.claimed, 0), 1);
  assert.equal(receipts.reduce((sum, row) => sum + row.acknowledged, 0), 1);
});

test('dispatch routes only configured kinds and retries a failed handler with the same key', async t => {
  const root = fixture(t);
  let clock = 1000;
  const inbox = openInbox(root, { now: () => clock });
  try {
    const unknown = inbox.publish({ kind: 'shell.command', key: 'unsafe', payload: { executable: 'calc' } });
    const accepted = inbox.publish({ kind, key: 'ready' });
    const observed = [];
    const handlers = { [kind]: event => {
      observed.push(event.id);
      if (observed.length === 1) throw Error('temporary adapter failure');
      return { run: event.id };
    } };
    assert.deepEqual(await dispatchOnce(inbox, handlers, { retryMs: 25 }), { claimed: 1, acknowledged: 0, retried: 1, lost: 0 });
    assert.match(inbox.status(accepted).lastError, /temporary adapter failure/);
    assert.equal((await dispatchOnce(inbox, handlers)).claimed, 0);
    clock += 25;
    assert.equal((await dispatchOnce(inbox, handlers)).acknowledged, 1);
    assert.deepEqual(observed, [accepted, accepted]);
    assert.equal(inbox.status(accepted).lastError, null);
    assert.equal(inbox.status(unknown).state, 'pending');
    assert.equal(inbox.status(unknown).attempts, 0);
  } finally { inbox.close(); }
});

test('a process exit after a real downstream launch replays acceptance without a duplicate launch', t => {
  const root = fixture(t);
  const run = (filename, ...args) => spawnSync(process.execPath, [path.join(root, filename), ...args], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  // The local test launcher durably accepts the stable run ID. An exclusive receipt represents its single launch.
  fs.writeFileSync(path.join(root, 'launcher.mjs'), `
    import fs from 'node:fs';
    import { DatabaseSync } from 'node:sqlite';
    const id = process.argv[2];
    const target = new DatabaseSync('local-launcher.sqlite');
    target.exec('CREATE TABLE IF NOT EXISTS launches (id TEXT PRIMARY KEY)');
    target.prepare('INSERT INTO launches VALUES (?)').run(id);
    target.close();
    fs.appendFileSync('launch-count.txt', id + '\\n');
  `);
  fs.writeFileSync(path.join(root, 'dispatcher.mjs'), `
    import { spawnSync } from 'node:child_process';
    import { DatabaseSync } from 'node:sqlite';
    import { openInbox } from ${JSON.stringify(new URL('./inbox.mjs', import.meta.url).href)};
    import { dispatchOnce } from ${JSON.stringify(new URL('./inbox-dispatch.mjs', import.meta.url).href)};
    const crash = process.argv[2] === 'crash';
    const inbox = openInbox(process.cwd(), { now: () => crash ? 1000 : 1100 });
    const result = await dispatchOnce(inbox, {
      ${JSON.stringify(kind)}: ({ id }) => {
        const target = new DatabaseSync('local-launcher.sqlite');
        target.exec('CREATE TABLE IF NOT EXISTS launches (id TEXT PRIMARY KEY)');
        const accepted = target.prepare('SELECT id FROM launches WHERE id = ?').get(id);
        target.close();
        if (!accepted) {
          const launch = spawnSync(process.execPath, ['launcher.mjs', id], { encoding: 'utf8' });
          if (launch.status !== 0) throw Error(launch.stderr);
        }
        if (crash) process.exit(73);
        return { run: id };
      },
    }, { leaseMs: 100 });
    inbox.close();
    console.log(JSON.stringify(result));
  `);

  const original = openInbox(root, { now: () => 1000 });
  const id = original.publish({ kind, key: 'accept-to-build' });
  original.close();
  const crash = run('dispatcher.mjs', 'crash');
  assert.equal(crash.status, 73, crash.stderr);
  const stopped = openInbox(root, { now: () => 1000 });
  try {
    assert.equal(stopped.status(id).state, 'claimed');
    assert.equal(stopped.status(id).receipt, null);
  } finally { stopped.close(); }
  const replay = run('dispatcher.mjs', 'retry');
  assert.equal(replay.status, 0, replay.stderr);
  assert.equal(JSON.parse(replay.stdout).acknowledged, 1);
  const recovered = openInbox(root, { now: () => 1100 });
  try {
    assert.equal(recovered.status(id).attempts, 2);
    assert.deepEqual(recovered.status(id).receipt, { run: id });
    assert.equal(fs.readFileSync(path.join(root, 'launch-count.txt'), 'utf8'), id + '\n');
  } finally { recovered.close(); }
});

test('the watcher wakes on a publish and also rescans events whose wake hint failed', { timeout: 6000 }, async t => {
  const root = fixture(t);
  const inbox = openInbox(root);
  const publisher = openInbox(root);
  const errors = [];
  const handlers = { [kind]: ({ id }) => ({ id }) };
  const wake = watchInbox(inbox, handlers, { pollMs: 60_000, onError: error => errors.push(error) });
  let fallback;
  try {
    await delay(25);
    const first = publisher.publish({ kind, key: 'file-wake' });
    for (let i = 0; i < 40 && inbox.status(first).state !== 'acknowledged'; i++) await delay(25);
    assert.equal(inbox.status(first).state, 'acknowledged');
    await wake.close();

    const wakeFile = path.join(inbox.directory, 'wake');
    fs.unlinkSync(wakeFile);
    fs.mkdirSync(wakeFile);
    fallback = watchInbox(inbox, handlers, { pollMs: 20, onError: error => errors.push(error) });
    await delay(25);
    const second = publisher.publish({ kind, key: 'poll-fallback' });
    for (let i = 0; i < 40 && inbox.status(second).state !== 'acknowledged'; i++) await delay(25);
    assert.equal(inbox.status(second).state, 'acknowledged');
    assert.deepEqual(errors, []);
  } finally {
    await fallback?.close();
    await wake.close();
    publisher.close();
    inbox.close();
  }
});

test('the harness profile installs a working publisher and dispatcher with host discovery disabled', t => {
  const root = fixture(t);
  const { written } = install(root, { profile: 'harness', skillsDir: 'none' });
  assert.ok(written.includes('factory/harness/inbox.md'));
  assert.ok(written.includes('factory/tools/inbox.mjs'));
  assert.ok(written.includes('factory/tools/inbox-dispatch.mjs'));
  fs.writeFileSync(path.join(root, 'adapter.mjs'), `export const handlers = { '${kind}': ({ id }) => ({ run: id }) };\n`);
  const cli = (name, args, input) => spawnSync(process.execPath, [`factory/tools/${name}.mjs`, ...args], { cwd: root, input, encoding: 'utf8' });
  const published = cli('inbox', ['publish', '-'], JSON.stringify({ kind, key: 'cli-event' }));
  assert.equal(published.status, 0, published.stderr);
  const { id } = JSON.parse(published.stdout);
  const dispatched = cli('inbox-dispatch', ['once', 'adapter.mjs']);
  assert.equal(dispatched.status, 0, dispatched.stderr);
  assert.equal(JSON.parse(dispatched.stdout).acknowledged, 1);
  const status = cli('inbox', ['status', id]);
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual(JSON.parse(status.stdout).receipt, { run: id });
});
