// node --test light/tools/lockfile.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withLock, writeAtomic } from './lockfile.mjs';

const here = fileURLToPath(new URL('./lockfile.mjs', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-lock-'));

test('two writers at once lose no update', async () => {
  const dir = tmp(), file = path.join(dir, 'ledger.json');
  fs.writeFileSync(file, '{"n":0}\n');
  const code = `import fs from 'node:fs'; import { withLock, writeAtomic } from ${JSON.stringify(`file:///${here.replace(/\\/g, '/')}`)};
    for (let i = 0; i < 40; i++) withLock(${JSON.stringify(file)}, () => { const d = JSON.parse(fs.readFileSync(${JSON.stringify(file)}, 'utf8')); d.n++; writeAtomic(${JSON.stringify(file)}, JSON.stringify(d) + '\\n'); });`;
  const run = () => new Promise((res) => { const c = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit' }); c.on('exit', res); });
  const codes = await Promise.all([run(), run()]);
  assert.deepEqual(codes, [0, 0]);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 80);
  assert.equal(fs.existsSync(`${file}.lock`), false, 'the lock is released');
});

test('a held lock times out; a stale lock is taken over', () => {
  const dir = tmp(), file = path.join(dir, 'state.json');
  fs.writeFileSync(`${file}.lock`, 'someone\n');
  assert.throws(() => withLock(file, () => {}, { timeoutMs: 100, staleMs: 60_000 }), /locked by another writer/);
  const old = new Date(Date.now() - 120_000); fs.utimesSync(`${file}.lock`, old, old);
  assert.equal(withLock(file, () => 'ran', { timeoutMs: 100, staleMs: 60_000 }), 'ran');
  assert.equal(fs.existsSync(`${file}.lock`), false);
});

test('the lock is released when the work throws; writeAtomic leaves no temp file', () => {
  const dir = tmp(), file = path.join(dir, 'x.json');
  assert.throws(() => withLock(file, () => { throw new Error('boom'); }), /boom/);
  assert.equal(fs.existsSync(`${file}.lock`), false);
  writeAtomic(file, 'a\n'); writeAtomic(file, 'b\n');
  assert.equal(fs.readFileSync(file, 'utf8'), 'b\n');
  assert.deepEqual(fs.readdirSync(dir), ['x.json']);
});
