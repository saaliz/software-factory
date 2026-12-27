// node --test light/tools/skills.test.mjs
// One source for the skills: a hand edit, a missing or left-over file and an unknown folder are each refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
function project(skills = { hosts: ['host/skills'], own: ['mine'] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
  put(dir, 'factory/harness.json', JSON.stringify(skills ? { skills } : {}));
  put(dir, 'factory/skills/one/SKILL.md', 'one\nrule\n');
  put(dir, 'factory/skills/one/references/r.md', 'r\n');
  return dir;
}
const run = (cwd, tool, ...args) => spawnSync(process.execPath, [path.join(HERE, tool), ...args], { cwd, encoding: 'utf8' });

test('the host folder is made from the source, and every hand change is named', () => {
  const dir = project();
  assert.equal(run(dir, 'skills.mjs', '--check').status, 1);
  assert.equal(run(dir, 'skills.mjs').status, 0);
  assert.equal(run(dir, 'skills.mjs', '--check').status, 0);
  put(dir, 'host/skills/one/SKILL.md', 'one\r\nrule\r\n');
  assert.equal(run(dir, 'skills.mjs', '--check').status, 0, 'line endings are not a difference');
  for (const [rel, kind] of [['host/skills/one/SKILL.md', 'differs'], ['host/skills/one/extra.md', 'extra']]) {
    put(dir, rel, 'edited by hand\n');
    const r = run(dir, 'skills.mjs', '--check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, new RegExp(`${path.basename(rel)}  ${kind}`));
    assert.equal(run(dir, 'skills.mjs').status, 0);
  }
  assert.equal(fs.existsSync(path.join(dir, 'host/skills/one/extra.md')), false);
  fs.rmSync(path.join(dir, 'host/skills/one/references/r.md'));
  assert.match(run(dir, 'skills.mjs', '--check').stdout, /references\/r\.md  missing/);
});

test("the project's own skill is left alone; a folder with no source is named and never removed", () => {
  const dir = project();
  put(dir, 'host/skills/mine/SKILL.md', 'mine\n');
  put(dir, 'host/skills/stray/SKILL.md', 'stray\n');
  const r = run(dir, 'skills.mjs');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /host\/skills\/stray  unknown-skill/);
  assert.doesNotMatch(r.stdout, /mine/);
  assert.equal(fs.existsSync(path.join(dir, 'host/skills/stray/SKILL.md')), true);
});

test('without the hosts setting nothing is written: refused by name', () => {
  const r = run(project(null), 'skills.mjs');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /the setting "skills\.hosts" is missing/);
});

test('the kit check refuses a difference between a skill and its source', () => {
  const dir = project();
  put(dir, 'factory/kit-generic.json', JSON.stringify({ schema: 'factory/kit-generic@1', words: { project: ['zz1'], product: ['zz2'], database: ['zz3'], folder: ['zz4'], machine: ['zz5'], person: ['zz6'] }, projectFiles: [] }));
  run(dir, 'skills.mjs');
  assert.equal(run(dir, 'kitcheck.mjs', '--generic').status, 0, run(dir, 'kitcheck.mjs', '--generic').stdout);
  put(dir, 'host/skills/one/SKILL.md', 'another rule\n');
  const r = run(dir, 'kitcheck.mjs', '--generic');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^SKILL  host\/skills\/one\/SKILL\.md  differs/m);
  assert.match(r.stdout, /1 skill difference/);
  put(dir, 'factory/harness.json', '{}');
  assert.match(run(dir, 'kitcheck.mjs', '--generic').stdout, /REFUSED: .*"skills\.hosts" is missing/);
});
