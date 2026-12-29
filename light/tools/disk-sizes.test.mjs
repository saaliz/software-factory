import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadSettings, scan, sizes } from './disk.mjs';

const tool = path.join(path.dirname(fileURLToPath(import.meta.url)), 'disk.mjs');

/** Two roots: work folders (with a loose file, a link and a protected name) and evidence. */
function fixture(t) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'disk-sizes-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const put = (name, size) => { const f = path.join(top, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'.repeat(size)); };
  put('wt/loose.txt', 3);
  put('wt/a/src/one.txt', 10);
  put('wt/a/bin/two.dll', 200);
  put('wt/a/node_modules/p/i.js', 40);
  put('wt/b/backup-1/x.dump', 500);
  put('logs/top.log', 7);
  put('logs/run/deep/r.log', 70);
  put('outside/big.bin', 9000);
  fs.symlinkSync(path.join(top, 'outside'), path.join(top, 'wt', 'a', 'link'), 'junction');
  fs.symlinkSync(path.join(top, 'outside'), path.join(top, 'logs', 'link'), 'junction');
  const settings = path.join(top, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ disk: { floorGb: 0, stateDir: 'state', protected: ['backup*'], roots: [
    { path: 'wt', class: 'worktree', buildOutput: ['bin'] }, { path: 'logs', class: 'evidence' }] } }));
  return { top, settings };
}

for (const threads of [1, 4])
  test(`sizes() answers the bytes of scan() for every root, with ${threads} thread(s)`, (t) => {
    const S = loadSettings({ file: fixture(t).settings });
    assert.deepEqual(sizes(S, { threads }).map((s) => s.bytes), [753, 77]);
    assert.deepEqual(sizes(S, { threads }).map((s) => s.bytes), scan(S).map((s) => s.bytes));
  });

test('sizes() refuses a root that does not exist', (t) => {
  const { top, settings } = fixture(t);
  const S = loadSettings({ file: settings });
  fs.rmSync(path.join(top, 'logs'), { recursive: true });
  assert.throws(() => sizes(S), /does not exist/);
});

test('the report command prints the totals, appends one line and removes nothing', (t) => {
  const { top, settings } = fixture(t);
  const r = spawnSync(process.execPath, [tool, 'report', '--settings', settings], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /worktree: 0\.00 GB/);
  assert.match(r.stdout, /evidence: 0\.00 GB/);
  const log = fs.readFileSync(path.join(top, 'state', 'report.jsonl'), 'utf8').trim().split('\n');
  assert.equal(log.length, 1);
  assert.deepEqual(JSON.parse(log[0]).classes, { worktree: 753, evidence: 77 });
  assert.ok(fs.existsSync(path.join(top, 'wt', 'a', 'bin', 'two.dll')));
});
