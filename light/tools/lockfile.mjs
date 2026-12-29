// An exclusive lock for a shared ledger or state file that more than one writer updates, and an atomic write.
// factory/methods/branch-lifecycle.md ("Shared ledgers") is the method.
//   withLock(file, fn, { timeoutMs, staleMs })  runs fn() holding <file>.lock, created with exclusive create (flag wx).
//       A lock older than staleMs is taken over (its owner crashed); waiting past timeoutMs throws.
//   writeAtomic(file, text)  writes a temp file beside it, then renames it over: a crash never leaves half a file.
// A read-modify-write on a shared file is: withLock(file, () => { read; change; writeAtomic }).
import fs from 'node:fs';
import path from 'node:path';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
}

export function withLock(file, fn, { timeoutMs = 10_000, staleMs = 30_000 } = {}) {
  const lock = `${file}.lock`;
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const start = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lock, 'wx');
      fs.writeSync(fd, `${process.pid} ${new Date().toISOString()}\n`); fs.closeSync(fd);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; } // released between the two calls: try again
      if (age > staleMs) { try { fs.renameSync(lock, `${lock}.stale.${process.pid}`); fs.rmSync(`${lock}.stale.${process.pid}`, { force: true }); } catch { /* another writer took it over first */ } continue; }
      if (Date.now() - start > timeoutMs) throw new Error(`${path.basename(file)} is locked by another writer (${lock}); waited ${timeoutMs} ms. If no writer runs, delete the lock file`);
      sleep(20 + Math.floor(Math.random() * 30));
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { force: true }); }
}
