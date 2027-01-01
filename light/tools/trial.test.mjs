// node --test light/tools/trial.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from './trial.mjs';

const SETTINGS = { records: 'records/trials.jsonl', tests: ['tests/**'], command: 'run-trial' };
const OTHER = 'f'.repeat(40);

function project(t, settings = SETTINGS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-C', dir, ...a], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  const commit = (files) => {
    for (const [f, text] of Object.entries(files)) text === null ? fs.rmSync(path.join(dir, f)) : put(f, text);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'c');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  if (settings) put('factory/harness.json', JSON.stringify({ trial: settings }));
  const head = commit({ '.gitignore': 'records/\n', 'src/a.js': 'a\n', 'tests/a.test.js': 'a\n', 'result.json': '{"ok":true}\n' });
  const run = (...argv) => { const said = []; const code = main(argv, { cwd: dir, say: (l) => said.push(l) }); return { code, text: said.join('\n') }; };
  const record = (sha, ran = 5, failed = 0, result = 'result.json') => run('record', '--commit', sha, '--list', 'smoke', '--result', result, '--ran', String(ran), '--setup-failed', String(failed), '--by', 'tester');
  const may = (sha, tests = 500, ...more) => run('may-start', '--commit', sha, '--tests', String(tests), ...more);
  return { dir, git, put, commit, head, run, record, may, file: path.join(dir, 'records', 'trials.jsonl') };
}

test('record writes one line, with the result file\'s hash', (t) => {
  const p = project(t);
  assert.equal(p.record(p.head).code, 0);
  assert.equal(p.record(p.head.toUpperCase()).code, 0);
  const rows = fs.readFileSync(p.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[1].commit, rows[1].list, rows[1].ran, rows[1].setupFailed, rows[1].by, rows[1].sha256.length], [p.head, 'smoke', 5, 0, 'tester', 64]);
});

test('a result file that is missing or not JSON is not recorded', (t) => {
  const p = project(t);
  p.put('bad.txt', 'PASS');
  assert.equal(p.record(p.head, 5, 0, 'none.json').code, 1);
  assert.equal(p.record(p.head, 5, 0, 'bad.txt').code, 1);
  assert.ok(!fs.existsSync(p.file));
});

test('a list up to the limit needs no trial; one more does, and the refusal says what to run', (t) => {
  const p = project(t);
  assert.equal(p.may(p.head, 50).code, 0);
  const r = p.may(p.head, 51);
  assert.equal(r.code, 1);
  assert.match(r.text, /no trial of .* is recorded[\s\S]*run-trial[\s\S]*trial\.mjs record --commit/);
  const q = project(t, { ...SETTINGS, limit: 3 });
  assert.equal(q.may(q.head, 3).code, 0);
  assert.equal(q.may(q.head, 4).code, 1);
});

test('a trial counts when tests ran and none failed in set-up', (t) => {
  const p = project(t);
  p.record(p.head, 0, 0);
  p.record(p.head, 9, 1);
  const r = p.may(p.head);
  assert.equal(r.code, 1);
  assert.match(r.text, /none failing in set-up \(2 recorded\)/);
  p.record(p.head);
  assert.equal(p.may(p.head).code, 0);
});

test('a trial of another commit does not count', (t) => {
  const p = project(t);
  p.record(OTHER);
  assert.equal(p.may(p.head).code, 1);
});

test('--covers accepts a trial when only test paths differ, as git shows', (t) => {
  const p = project(t);
  p.record(p.head);
  const next = p.commit({ 'tests/a.test.js': 'b\n', 'tests/new.test.js': 'n\n' });
  assert.equal(p.may(next).code, 1);
  assert.equal(p.may(next, 500, '--covers', p.head).code, 0);
});

test('--covers refuses a changed, removed or moved file outside the tests', (t) => {
  const p = project(t);
  p.record(p.head);
  for (const change of [{ 'src/a.js': 'b\n' }, { 'src/a.js': null }, { 'src/a.js': null, 'tests/moved.js': 'a\n' }]) {
    p.git('reset', '-q', '--hard', p.head);
    const r = p.may(p.commit(change), 500, '--covers', p.head);
    assert.equal(r.code, 1);
    assert.match(r.text, /differ outside the tests in src\/a\.js/);
  }
});

test('--covers still needs a clean trial of that commit, a commit git knows, and the tests setting', (t) => {
  const p = project(t);
  const next = p.commit({ 'tests/a.test.js': 'b\n' });
  assert.match(p.may(next, 500, '--covers', p.head).text, /no trial of/);
  p.record(OTHER);
  const unknown = p.may(next, 500, '--covers', OTHER);
  assert.equal(unknown.code, 1);
  assert.match(unknown.text, /git cannot compare/);
  const q = project(t, { records: 'records/trials.jsonl' });
  q.record(q.head);
  const r = q.may(q.commit({ 'tests/a.test.js': 'b\n' }), 500, '--covers', q.head);
  assert.equal(r.code, 1);
  assert.match(r.text, /trial\.tests/);
});

test('damaged records refuse, both to start and to record', (t) => {
  const p = project(t);
  p.record(p.head);
  const good = fs.readFileSync(p.file, 'utf8');
  for (const bad of [`${good}not json\n`, `${good}{"commit":"${p.head}"}\n`, `${good}\n`, `${good}null\n`, good.trimEnd()]) {
    fs.writeFileSync(p.file, bad);
    const r = p.may(p.head);
    assert.equal(r.code, 1, bad);
    assert.match(r.text, /damaged/);
    assert.equal(p.record(p.head).code, 1);
    assert.equal(fs.readFileSync(p.file, 'utf8'), bad);
  }
  fs.rmSync(p.file);
  fs.mkdirSync(p.file);
  assert.match(p.may(p.head).text, /cannot be read/);
});

test('without settings, or with wrong ones, both commands exit 2', (t) => {
  for (const s of [null, {}, { records: 'r', limit: '50' }, { records: 'r', tests: 'tests/**' }]) {
    const p = project(t, s);
    assert.equal(p.may(p.head, 1).code, 2, JSON.stringify(s));
    assert.equal(p.record(p.head).code, 2);
  }
});

test('a wrong command line is exit 2, and there is no override flag', (t) => {
  const p = project(t);
  const ok = ['may-start', '--commit', p.head, '--tests', '500'];
  for (const argv of [[], ['start'], [...ok, '--force'], [...ok, '--override', 'x'], [...ok, '--tests', '1'], ok.slice(0, 3),
    ['may-start', '--commit', 'abc', '--tests', '500'], ['may-start', '--commit', p.head, '--tests', '-1'], [...ok, '--covers', 'main']]) {
    assert.equal(p.run(...argv).code, 2, argv.join(' '));
  }
});
