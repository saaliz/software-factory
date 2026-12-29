// node --test light/tools/windows-processes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { windowsProcessesIn } from './windows-processes.mjs';

test('a process that names a folder on its command line is found, and an unused folder is not', { skip: process.platform !== 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wp-'));
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)', dir], { stdio: 'ignore', windowsHide: true });
  try {
    await new Promise((r) => setTimeout(r, 500));
    const used = windowsProcessesIn(dir);
    assert.equal(used.checked, true);
    assert.ok(used.found.some((p) => p.pid === child.pid), 'the child that names the folder is listed');
    const other = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wp-'));
    assert.deepEqual(windowsProcessesIn(other).found, []);
  } finally { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});
