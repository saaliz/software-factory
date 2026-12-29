// The tracker's store: one SQLite file (node:sqlite, so Node 23.4 or newer) of append-only, hash-chained events. SQLite cannot
// stop DROP TABLE or deleting the file; the chain makes edits visible, verify() finds them.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function openDiary(file, { readonly = false, wait } = {}) {
  const db = new DatabaseSync(file, { readOnly: readonly });
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA busy_timeout=' + (Number(wait) || 5000));
    if (!readonly) db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('cut', 'fix', 'test-change', 'tooling')),
        cut TEXT, task TEXT, fixes TEXT REFERENCES items(id), criteria TEXT NOT NULL, fingerprint TEXT NOT NULL,
        owner TEXT NOT NULL, stage TEXT NOT NULL, round INTEGER NOT NULL DEFAULT 1,
        branch TEXT, worktree TEXT, machine TEXT, base TEXT, tip TEXT,
        opened TEXT NOT NULL, updated TEXT NOT NULL, closed TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS open_fingerprint ON items(fingerprint) WHERE closed IS NULL;
      CREATE TABLE IF NOT EXISTS item_criteria (
        item TEXT NOT NULL REFERENCES items(id), criterion TEXT NOT NULL,
        PRIMARY KEY (criterion, item)
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item TEXT NOT NULL REFERENCES items(id), stage TEXT NOT NULL,
        actor TEXT NOT NULL, at TEXT NOT NULL, "commit" TEXT, verdict TEXT, note TEXT,
        prev_hash TEXT NOT NULL, hash TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_by_item ON events(item, id);
      CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
      BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
      BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS events_no_replace BEFORE INSERT ON events
      WHEN EXISTS (SELECT 1 FROM events WHERE id = NEW.id)
      BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
    `);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function closeDiary(db) {
  db.close();
}

export function transaction(db, action, begin = 'BEGIN IMMEDIATE') {
  db.exec(begin);
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function timestamp(at = new Date()) {
  return new Date(at).toISOString();
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function eventHash(previous, fields) {
  return sha256(`${previous}\n${JSON.stringify(fields)}`);
}

function appendEvent(db, item, stage, actor, at, commit, verdict, note) {
  const previous = db.prepare('SELECT hash FROM events ORDER BY id DESC LIMIT 1').get()?.hash ?? '';
  const fields = [item, stage, actor, at, commit, verdict, note];
  const storedFields = fields.map((value) => typeof value === 'number' || typeof value === 'bigint'
    ? db.prepare('SELECT CAST(? AS TEXT) AS value').get(value).value : value);
  return db.prepare(`INSERT INTO events (item, stage, actor, at, "commit", verdict, note, prev_hash, hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...fields, previous, eventHash(previous, storedFields)).lastInsertRowid;
}

// A closed stream leaves the legacy work queue unchanged and travels in diary exports.
const TRACKER_STREAM = '@tracker-v1';

export function trackerHistory(db) {
  return history(db, TRACKER_STREAM).map(({ id, actor, at, note }) => ({ ...JSON.parse(note), id, actor, at }));
}

// Receipt and transition share one event row under the writer's transaction.
export function appendTracker(db, actor, event) {
  if (!db.isTransaction) throw new Error('Tracker append requires a diary transaction');
  const at = timestamp();
  const { changes } = db.prepare(`INSERT INTO items (id, kind, criteria, fingerprint, owner, stage, opened, updated, closed)
    VALUES (?, 'tooling', '[]', ?, 'tracker', 'criterion-ready', ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
    .run(TRACKER_STREAM, TRACKER_STREAM, at, at, at);
  if (!changes && !db.prepare(`SELECT 1 FROM items
    WHERE id = ? AND fingerprint = ? AND owner = 'tracker' AND closed IS NOT NULL`).get(TRACKER_STREAM, TRACKER_STREAM)) {
    throw new Error('Reserved tracker stream id is already in use');
  }
  const id = appendEvent(db, TRACKER_STREAM, 'tracker-v1', actor, at, null, null, JSON.stringify(event));
  return { id, at };
}

export function verify(db) {
  let previous = '';
  let checked = 0;
  for (const event of db.prepare('SELECT * FROM events ORDER BY id').iterate()) {
    const { id, item, stage, actor, at, commit, verdict, note, prev_hash: storedPrevious, hash } = event;
    checked += 1;
    if (storedPrevious !== previous || hash !== eventHash(previous, [item, stage, actor, at, commit, verdict, note])) {
      return { ok: false, checked, firstBroken: id };
    }
    previous = hash;
  }
  return { ok: true, checked, firstBroken: null };
}

export function history(db, item) {
  return db.prepare('SELECT * FROM events WHERE item = ? ORDER BY id').all(item);
}
