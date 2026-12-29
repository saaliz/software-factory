import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';

const kindPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const idPattern = /^[a-f0-9]{64}$/;
const maxJsonBytes = 64 * 1024;

export function inboxKind(kind) {
  if (typeof kind !== 'string' || kind.length > 80 || !kindPattern.test(kind)) throw Error('Invalid inbox event kind');
  return kind;
}

function encodeJson(data) {
  const json = JSON.stringify(data, (_, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
    }
    return value;
  });
  if (json === undefined || Buffer.byteLength(json) > maxJsonBytes) throw Error('Inbox JSON must fit within 64 KiB');
  return json;
}

function duration(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647) throw Error('Invalid ' + name);
  return value;
}

function storage(root) {
  let directory = fs.realpathSync(root);
  for (const part of ['tmp', 'ci', 'factory-inbox']) {
    directory = path.join(directory, part);
    try { fs.mkdirSync(directory, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (!fs.lstatSync(directory).isDirectory()) throw Error('Inbox path must use local directories');
  }
  for (const filename of ['inbox.sqlite', 'inbox.sqlite-journal', 'inbox.sqlite-wal', 'inbox.sqlite-shm', 'wake']) {
    if (fs.lstatSync(path.join(directory, filename), { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Inbox path crosses a link');
  }
  try { fs.writeFileSync(path.join(directory, '.gitignore'), '*\n', { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return directory;
}

export function openInbox(root, { now = Date.now } = {}) {
  const directory = storage(root);
  const db = new DatabaseSync(path.join(directory, 'inbox.sqlite'));
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS events (
        sequence INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL,
        event_key TEXT NOT NULL,
        payload TEXT NOT NULL,
        published_at INTEGER NOT NULL,
        available_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        lease_token TEXT,
        lease_until INTEGER,
        last_error TEXT,
        acknowledged_at INTEGER,
        receipt TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_pending ON events(kind, available_at, sequence)
        WHERE acknowledged_at IS NULL;
    `);
  } catch (error) { db.close(); throw error; }

  const insert = db.prepare(`INSERT INTO events (id, kind, event_key, payload, published_at, available_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`);
  const read = db.prepare('SELECT * FROM events WHERE id = ?');
  const list = db.prepare('SELECT * FROM events ORDER BY sequence DESC LIMIT ?');
  const renewLease = db.prepare(`UPDATE events SET lease_until = ?
    WHERE id = ? AND lease_token = ? AND lease_until > ? AND acknowledged_at IS NULL`);
  const acknowledge = db.prepare(`UPDATE events SET acknowledged_at = ?, receipt = ?,
    lease_token = NULL, lease_until = NULL, last_error = NULL
    WHERE id = ? AND lease_token = ? AND lease_until > ? AND acknowledged_at IS NULL`);
  const retryEvent = db.prepare(`UPDATE events SET available_at = ?, last_error = ?, lease_token = NULL, lease_until = NULL
    WHERE id = ? AND lease_token = ? AND lease_until > ? AND acknowledged_at IS NULL`);

  function publish({ kind, key, payload = null }) {
    inboxKind(kind);
    if (typeof key !== 'string' || !key.trim() || Buffer.byteLength(key) > 512 || /[\x00-\x1f\x7f]/.test(key)) throw Error('Invalid inbox event key');
    const id = createHash('sha256').update(JSON.stringify([kind, key])).digest('hex');
    const body = encodeJson(payload);
    const time = now();
    const { changes } = insert.run(id, kind, key, body, time, time);
    if (!changes && read.get(id).payload !== body) throw Error('Conflicting payload for inbox event ' + id);
    // The wake file is only a hint after the durable commit. Polling covers missed writes and notifications.
    try { fs.writeFileSync(path.join(directory, 'wake'), id + '\n'); } catch { /* committed */ }
    return id;
  }

  function claim(kinds, { leaseMs = 30_000 } = {}) {
    if (!Array.isArray(kinds) || kinds.length === 0) throw Error('Expected handled inbox event kinds');
    for (const kind of kinds) inboxKind(kind);
    duration(leaseMs, 'inbox lease');
    const token = randomUUID();
    const time = now();
    const row = db.prepare(`UPDATE events SET lease_token = ?, lease_until = ?, attempts = attempts + 1
      WHERE sequence = (SELECT sequence FROM events
        WHERE acknowledged_at IS NULL AND available_at <= ? AND (lease_until IS NULL OR lease_until <= ?)
          AND kind IN (${kinds.map(() => '?').join(', ')}) ORDER BY sequence LIMIT 1)
      RETURNING id, kind, event_key, payload, attempts`).get(token, time + leaseMs, time, time, ...kinds);
    if (!row) return null;
    return { event: { id: row.id, kind: row.kind, key: row.event_key, payload: JSON.parse(row.payload) }, token, attempts: row.attempts };
  }

  function renew({ event, token }, leaseMs) {
    duration(leaseMs, 'inbox lease');
    const time = now();
    return renewLease.run(time + leaseMs, event.id, token, time).changes === 1;
  }

  function ack({ event, token }, receipt = null) {
    const time = now();
    return acknowledge.run(time, encodeJson(receipt), event.id, token, time).changes === 1;
  }

  function retry({ event, token }, error, delayMs) {
    duration(delayMs, 'inbox retry delay');
    const time = now();
    return retryEvent.run(time + delayMs, String(error?.message ?? error).slice(0, 1000), event.id, token, time).changes === 1;
  }

  function status(id) {
    if (id !== undefined && (typeof id !== 'string' || !idPattern.test(id))) throw Error('Invalid inbox event ID');
    const time = now();
    const view = row => ({
      id: row.id,
      kind: row.kind,
      key: row.event_key,
      state: row.acknowledged_at !== null ? 'acknowledged' : row.lease_until > time ? 'claimed' : 'pending',
      attempts: row.attempts,
      publishedAt: row.published_at,
      availableAt: row.available_at,
      leaseUntil: row.lease_until,
      acknowledgedAt: row.acknowledged_at,
      lastError: row.last_error,
      receipt: row.receipt === null ? null : JSON.parse(row.receipt),
    });
    if (id === undefined) return list.all(100).map(view);
    const row = read.get(id);
    return row ? view(row) : null;
  }

  return { directory, publish, claim, renew, ack, retry, status, close: () => db.close() };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let inbox;
  try {
    const [command, arg, ...extra] = process.argv.slice(2);
    if (extra.length || !(command === 'publish' && arg || command === 'status')) throw Error('Usage: inbox.mjs publish EVENT.json|- or inbox.mjs status [ID]');
    inbox = openInbox(loadConfig().root);
    const result = command === 'publish'
      ? { id: inbox.publish(JSON.parse(fs.readFileSync(arg === '-' ? 0 : arg, 'utf8'))) }
      : inbox.status(arg);
    console.log(JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { inbox?.close(); }
}
