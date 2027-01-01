import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Refusal } from './branch-refusal.mjs';

export const DEFAULT_CAP = { items: 10, hours: 4 };
/** How many repairs one frozen batch may take: "branches.repairsPerBatch" says otherwise, 0 none. */
export const DEFAULT_REPAIRS = 3;
export const repairLimit = (setting) => setting ?? DEFAULT_REPAIRS;
/** How much a batch may hold: the project's setting goes before what the signal file says, and that before the default. */
export const capOfBatch = (signal, setting) => ({ ...DEFAULT_CAP, ...signal?.cap, ...setting });
/** Where a batch stands against its cap. `full`: it takes no more, and a join freezes it. `over`: each way it holds more than it may; status shows it and the line lock refuses it. */
export function batchAgainst(cap, items, ageMs) {
  if (![cap.items, cap.hours].every((limit) => Number.isFinite(limit) && limit > 0)) throw Error(`the batch cap cannot be read: ${JSON.stringify(cap)}`); // no limit read is not no limit
  const hours = ageMs / 3_600_000;
  return {
    full: items >= cap.items ? `${items} items` : hours >= cap.hours ? `${cap.hours} hours` : null,
    over: [
      ...(items > cap.items ? [`batch has ${items} items, limit ${cap.items}`] : []),
      ...(hours > cap.hours ? [`batch has waited ${hours.toFixed(1)}h, limit ${cap.hours}h`] : []),
    ],
  };
}
export const SIGNAL_SUFFIX = '.signal.json';

export const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const pidRuns = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } // ESRCH: no such process
};
export const LOCK_SUFFIX = '.lock';
export const LOCK_DEFAULTS = { timeoutMs: 30_000, retryMs: 100, staleMs: 600_000 };
export const ageOf = (raw, now) => { try { const min = Math.floor((now - Date.parse(JSON.parse(raw).at)) / 60_000); return Number.isNaN(min) ? 'of unknown age' : `${min} min old`; } catch { return 'of unknown age'; } };
const readHolder = (lock) => { try { return fs.readFileSync(lock, 'utf8'); } catch { return null; } };
export const holderText = (raw) => { try { const h = JSON.parse(raw); return `pid ${h.pid} since ${h.at}${h.cmd ? ` (${h.cmd})` : ''}`; } catch { return raw ? `unreadable holder "${raw.trim().slice(0, 80)}"` : 'holder unknown'; } };

/** Deletes the lock of a process that is gone, if it is still that one. One at a time: between reading it and deleting it
 *  another waiter may have done so and made its own, and that one must not be deleted. */
function removeDead(lock, raw) {
  const turn = `${lock}.takeover`;
  try { fs.closeSync(fs.openSync(turn, 'wx')); } catch {
    try { if (Date.now() - fs.statSync(turn).mtimeMs > 10_000) fs.unlinkSync(turn); } catch { /* it is gone */ } // left by a run killed in here
    return false;
  }
  try {
    if (readHolder(lock) !== raw) return false;
    fs.unlinkSync(lock);
    return true;
  } catch { return false; } finally { try { fs.unlinkSync(turn); } catch { /* already gone */ } }
}

/** Runs fn while holding the exclusive lock file `lock`: created with 'wx', holder pid and time inside, removed in a finally.
 *  Retries every retryMs for timeoutMs, then fails loudly naming the lock and its holder. A lock whose process no longer runs is taken
 *  over at once and says so; one that does not name this machine only after staleMs, since its pid says nothing here. */
export function withFileLock(lock, fn, opts = {}) {
  const o = { ...LOCK_DEFAULTS, now: Date.now, pidAlive: pidRuns, log: (m) => console.error(m), ...opts };
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const started = o.now();
  const mine = `${JSON.stringify({ pid: process.pid, host: os.hostname(), at: new Date(o.now()).toISOString(), cmd: process.argv.slice(1, 4).map((x) => path.basename(x)).join(' ') })}\n`;
  for (;;) {
    try {
      const fd = fs.openSync(lock, 'wx');
      try { fs.writeSync(fd, mine); } finally { fs.closeSync(fd); }
      break;
    } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM' && e.code !== 'EACCES') throw e; // EPERM/EACCES: Windows while the holder is deleting it
    }
    const raw = readHolder(lock);
    if (raw !== null) {
      let h = null;
      try { h = JSON.parse(raw); } catch { /* half-written: treated as held, below */ }
      if (h && (h.host === os.hostname() || o.now() - Date.parse(h.at) > o.staleMs) && !o.pidAlive(h.pid) && removeDead(lock, raw)) {
        o.log(`branch lock: took over stale lock ${lock} (held by ${holderText(raw)}; that process is gone)`);
        continue;
      }
    }
    if (o.now() - started >= o.timeoutMs) {
      const held = readHolder(lock);
      throw new Refusal(`could not get the ledger lock in ${Math.round(o.timeoutMs / 1000)}s: ${lock} is ${ageOf(held, o.now())}, held by ${holderText(held)}. A killed run leaves it behind: if that process no longer runs, delete that file and run again`);
    }
    sleepMs(o.retryMs);
  }
  try { return fn(); } finally {
    try { if (readHolder(lock) === mine) fs.unlinkSync(lock); } catch { /* already gone */ }
  }
}

/** The local ledger file. `locked(fn)` runs fn under the one exclusive lock (<ledger>.lock); every read-modify-write goes through it. */
export function fileLedger(file, lockOpts = {}) {
  const sfile = file + SIGNAL_SUFFIX;
  const retryIo = (fn) => { for (let i = 0; ; i++) { try { return fn(); } catch (e) { if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; sleepMs(25); } } }; // Windows: a rename can meet a reader
  return {
    locked: (fn) => withFileLock(file + LOCK_SUFFIX, fn, lockOpts),
    read: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)),
    append: (row) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${JSON.stringify(row)}\n`); },
    readState: () => { try { return JSON.parse(retryIo(() => fs.readFileSync(sfile, 'utf8')).replace(/^\uFEFF/, '')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    writeState: (st) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${sfile}.${process.pid}.tmp`; // written whole, then renamed over the real file: a reader sees the old or the new, never half
      fs.writeFileSync(tmp, `${JSON.stringify(st, null, 2)}\n`);
      retryIo(() => fs.renameSync(tmp, sfile));
    },
  };
}
