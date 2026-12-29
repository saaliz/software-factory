import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cut, incomplete, main } from './readpacks.mjs';

test('every file is in exactly one pack, by kind and size; a long file stands alone', () => {
  const files = [['src/a.js', 3000], ['src/b.js', 2000], ['src/long.js', 9000], ['db/migrations/1.sql', 5], ['tests/a.test.js', 7], ['web/page.tsx', 1], ['logo.png', 0]]
    .map(([file, lines]) => ({ file, lines }));
  const packs = cut(files);
  assert.deepEqual(packs.flatMap((p) => p.files).sort(), files.map((f) => f.file).sort());
  assert.deepEqual(packs.map((p) => p.name).sort(), ['migrations-1', 'other-1', 'server-1', 'server-2', 'server-3', 'tests-1', 'web-1']);
});

test('a report is complete only when it names every file of its pack and a verdict', () => {
  assert.equal(incomplete('FILES READ WHOLE: 2 of 2\nVERDICT: PASS\n', 2), null);
  assert.match(incomplete('FILES READ WHOLE: 1 of 2\nVERDICT: PASS\n', 2), /read 1 of 2/);
  assert.match(incomplete('FILES READ WHOLE: 2 of 2\n', 2), /VERDICT/);
  assert.equal(incomplete(null, 2), 'no report');
});

test('cuts the unread files of a real difference, then names the packs with no report', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-C', dir, ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
  git('init', '-q', '-b', 'main');
  put('readme.txt', 'a\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'start');
  git('checkout', '-q', '-b', 'version');
  put('src/read.js', 'x\n');
  put('src/unread.js', 'x\ny\n');
  put('gen/out.js', 'x\n');
  put('factory/line.json', JSON.stringify({ reading: { skip: '^(gen|factory)/' } }));
  git('add', '-A');
  git('commit', '-q', '-m', 'work');
  put('already.txt', 'src/read.js\n');
  const said = [];
  const run = (...a) => main(a, { cwd: dir, say: (l) => said.push(l) });
  assert.equal(run('main', 'version', '--read', 'already.txt', '--out', 'packs'), 0);
  assert.equal(fs.readFileSync(path.join(dir, 'packs', 'server-1.txt'), 'utf8'), 'src/unread.js\n');
  assert.match(said.join('\n'), /1 packs, 1 unread files of 4 changed, 2 changed lines, 2 skipped/);
  assert.equal(run('--check', '--out', 'packs'), 1);
  put('packs/server-1.md', 'FILES READ WHOLE: 1 of 1\nVERDICT: FAIL\nMUST | src/unread.js:1 | x | y\n');
  assert.equal(run('--check', '--out', 'packs'), 0);
  assert.equal(run('main', 'version', '--read', 'already.txt', '--out', 'packs'), 2, 'an old cut is never written over');
  fs.rmSync(dir, { recursive: true, force: true });
});
