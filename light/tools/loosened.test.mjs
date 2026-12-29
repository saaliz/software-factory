import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from './loosened.mjs';

test('lists a weaker assertion, a removed test, an added skip and a deleted file, and not a moved line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loose-'));
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', '-C', dir, ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
  git('init', '-q', '-b', 'main');
  put('tests/a.test.js', "test('one', () => {\n  assert.equal(total, 3);\n  assert.ok(seen);\n});\ntest('two', () => {});\n");
  put('tests/gone.test.js', 'assert.ok(1);\n');
  put('src/a.js', 'assert(x);\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'start');
  put('tests/a.test.js', "test('one', () => {\n  assert.ok(total);\n\n  assert.ok(seen);\n});\ntest.skip('three', () => {});\n");
  fs.rmSync(path.join(dir, 'tests/gone.test.js'));
  put('src/a.js', '\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'weaker');
  const said = [];
  const run = (...a) => main(a, { cwd: dir, say: (l) => said.push(l) });
  assert.equal(run('HEAD~1', 'HEAD', '--json'), 1);
  assert.deepEqual(JSON.parse(said[0]).map((f) => `${f.file}:${f.line} ${f.what}`), [
    'tests/a.test.js:2 removed or changed assertion', 'tests/a.test.js:5 removed or changed test',
    'tests/a.test.js:6 added skip or focus', 'tests/gone.test.js:0 deleted test file']);
  assert.equal(run('HEAD', 'HEAD'), 0);
  assert.equal(run('nothing', 'HEAD'), 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
