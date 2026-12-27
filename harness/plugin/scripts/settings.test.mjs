// node --test harness/plugin/scripts/settings.test.mjs
// A setting a tool cannot work without is refused by its name, never guessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { required } from './config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
function project(settings, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-'));
  const all = { ...(settings ? { 'factory/harness.json': JSON.stringify(settings) } : {}), ...files };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

test('a setting is read from the project; a missing or unfilled one is refused by name', () => {
  assert.equal(required('a.b', project({ a: { b: 'x' } })), 'x');
  for (const settings of [{}, { a: {} }, { a: { b: '' } }, { a: { b: '<fill in>' } }]) assert.throws(() => required('a.b', project(settings)), /the setting "a\.b" is missing/);
});

test('signals: the source guard is named or said to be none; a named one is really loaded; with no harness settings there is none', () => {
  const tool = (settings, files) => {
    const dir = project(settings, files);
    fs.mkdirSync(path.join(dir, 'factory', 'tools'), { recursive: true });
    for (const f of ['signals.mjs', 'config.mjs']) fs.copyFileSync(path.join(HERE, f), path.join(dir, 'factory', 'tools', f));
    return spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(path.join(dir, 'factory', 'tools', 'signals.mjs')).href)}); console.log(m.sourceAdmission);`], { encoding: 'utf8' });
  };
  assert.match(tool({}).stderr, /the setting "sourceAdmission" is missing/);
  assert.equal(tool({ sourceAdmission: 'none' }).stdout.trim(), 'false');
  assert.equal(tool(null).stdout.trim(), 'false');
  assert.match(tool({ sourceAdmission: 'own/guard.mjs' }, { 'own/guard.mjs': 'export const nothing = 1;\n' }).stderr, /Invalid source admission adapter/);
  assert.match(tool({ sourceAdmission: 'own/absent.mjs' }).stderr, /ERR_MODULE_NOT_FOUND/);
});
