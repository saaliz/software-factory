// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { watch, newestChange } from './monitor.mjs';
import { validate } from '../../core/schemas/validate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString();

function folder() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-'));
  fs.mkdirSync(path.join(cwd, '.local/factory/runs'), { recursive: true });
  return cwd;
}
const running = (cwd, r) => fs.writeFileSync(path.join(cwd, `.local/factory/runs/${r.name}.running.json`), JSON.stringify({ cli: 'codex', model: 'm', cwd, ...r }));
const finished = (cwd, r) => fs.writeFileSync(path.join(cwd, `.local/factory/runs/${r.name}-${r.started.replace(/[:.]/g, '-')}.json`), JSON.stringify({ cli: 'codex', model: 'm', session: 's', result: '', usage: {}, readOnly: false, ...r }));
const used = (cwd, rows) => fs.writeFileSync(path.join(cwd, '.local/factory/usage.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
// A file changed just now, so a live run is not stalled unless a test says so.
const touch = (cwd, file = 'work.txt', min = 0) => { const p = path.join(cwd, file); fs.writeFileSync(p, 'x'); const t = new Date(NOW - min * 60000); fs.utimesSync(p, t, t); };
const ALIVE = new Set([101, 102]);
const isAlive = (pid) => ALIVE.has(pid);

test('an idle slot is an alarm', () => {
  const cwd = folder(); touch(cwd);
  running(cwd, { name: 'a', pid: 101, started: ago(1) });
  const { pulse } = watch(cwd, { now: NOW, isAlive, slots: 3 });
  assert.deepEqual(pulse.alarms, ['2 of 3 slots are idle: 1 run going.']);
  assert.deepEqual(watch(cwd, { now: NOW, isAlive, slots: 1 }).pulse.alarms, []);
});

test('a run whose process is gone without a record died', () => {
  const cwd = folder(); touch(cwd);
  running(cwd, { name: 'gone', pid: 999, started: ago(5) });
  assert.deepEqual(watch(cwd, { now: NOW, isAlive }).pulse.alarms, ['gone died: its process 999 is gone and it left no finished record.']);
  // With its record written, it finished; only the running file was left behind.
  finished(cwd, { name: 'gone', started: ago(5), finished: ago(1), exit: 0 });
  assert.deepEqual(watch(cwd, { now: NOW, isAlive }).pulse.alarms, []);
});

test('a live run with no file change for the stall time is stalled', () => {
  const cwd = folder();
  touch(cwd, 'old.txt', 40);
  fs.mkdirSync(path.join(cwd, 'node_modules')); touch(cwd, 'node_modules/new.js', 0);
  running(cwd, { name: 'slow', pid: 101, started: ago(60) });
  assert.equal(newestChange(cwd), NOW - 40 * 60000);
  assert.deepEqual(watch(cwd, { now: NOW, isAlive, stallMinutes: 25 }).pulse.alarms, [`slow may be stalled: no file under ${cwd} changed for 40 minutes.`]);
  assert.deepEqual(watch(cwd, { now: NOW, isAlive, stallMinutes: 45 }).pulse.alarms, []);
});

test('a finished run with exit not 0 failed; a later success clears it', () => {
  const cwd = folder();
  finished(cwd, { name: 'b', started: ago(30), finished: ago(29), exit: 1, result: 'model not supported\nmore' });
  assert.deepEqual(watch(cwd, { now: NOW, isAlive }).pulse.alarms, ['b failed with exit 1: model not supported.']);
  finished(cwd, { name: 'b', started: ago(10), finished: ago(9), exit: 0 });
  assert.deepEqual(watch(cwd, { now: NOW, isAlive }).pulse.alarms, []);
});

test('a run name over the token budget is an alarm; unknown counts add nothing', () => {
  const cwd = folder();
  used(cwd, [
    { name: 'c', usage: { input: 600, output: 100, cacheRead: 400, cacheWrite: null } },
    { name: 'c', usage: { input: 100, output: null, cacheRead: null, cacheWrite: null } },
    { name: 'd', usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0 } },
  ]);
  assert.deepEqual(watch(cwd, { now: NOW, isAlive, budgetTokens: 1000 }).pulse.alarms, ['c used 1200 tokens, over the budget of 1000.']);
});

test('--write writes a pulse that holds against the pulse schema, and the monitor exits 0', () => {
  // This test runs the CLI, which reads the real clock: its times must be real, not the fixed NOW above.
  const real = (min) => new Date(Date.now() - min * 60000).toISOString();
  const cwd = folder(); fs.writeFileSync(path.join(cwd, 'work.txt'), 'x');
  running(cwd, { name: 'a', pid: process.pid, started: real(2) });
  running(cwd, { name: 'gone', pid: 999999, started: real(2) });
  finished(cwd, { name: 'b', started: real(30), finished: real(29), exit: 2 });
  const out = path.join(cwd, 'tmp/ci/pulse.json');
  const r = spawnSync(process.execPath, [path.join(HERE, 'monitor.mjs'), '--cwd', cwd, '--slots', '2', '--write', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Alarms:/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(validate('pulse', doc), []);
  assert.equal(doc.schema, 'factory/pulse@1');
  assert.deepEqual(doc.cuts, [{ name: 'a', step: 'running' }]);
  assert.equal(doc.running[0].pid, process.pid);
  assert.equal(doc.alarms.length, 3);
});
