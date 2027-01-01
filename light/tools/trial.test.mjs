// node --test light/tools/trial.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './trial.mjs';

const SETTINGS = { records: 'records/trials.jsonl', command: 'run-trial' };
const HEAD = 'a'.repeat(40);
const OTHER = 'f'.repeat(40);

function project(t, settings = SETTINGS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  put('result.json', '{"ok":true}\n');
  if (settings) put('factory/harness.json', JSON.stringify({ trial: settings }));
  const run = (...argv) => { const said = []; const code = main(argv, { cwd: dir, say: (l) => said.push(l) }); return { code, text: said.join('\n') }; };
  const record = (sha, ran = 5, failed = 0, result = 'result.json') => run('record', '--commit', sha, '--list', 'smoke', '--result', result, '--ran', String(ran), '--setup-failed', String(failed), '--by', 'tester');
  const may = (sha, tests = 500) => run('may-start', '--commit', sha, '--tests', String(tests));
  return { dir, put, head: HEAD, run, record, may, file: path.join(dir, 'records', 'trials.jsonl') };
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

test('the newest trial of the commit decides', (t) => {
  const p = project(t);
  for (const [ran, failed, code] of [[0, 0, 1], [9, 1, 1], [5, 0, 0], [9, 1, 1], [5, 0, 0], [0, 0, 1]]) {
    p.record(p.head, ran, failed);
    p.record(OTHER);
    const r = p.may(p.head);
    assert.equal(r.code, code, `${ran} ran, ${failed} failed`);
    if (code) assert.match(r.text, new RegExp(`newest trial of .* had ${ran} ran, ${failed} failed`));
  }
});

test('a trial of another commit does not count', (t) => {
  const p = project(t);
  p.record(OTHER);
  assert.equal(p.may(p.head).code, 1);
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
  for (const s of [null, {}, { records: 'r', limit: '50' }]) {
    const p = project(t, s);
    assert.equal(p.may(p.head, 1).code, 2, JSON.stringify(s));
    assert.equal(p.record(p.head).code, 2);
  }
});

test('a wrong command line is exit 2, and there is no override flag', (t) => {
  const p = project(t);
  const ok = ['may-start', '--commit', p.head, '--tests', '500'];
  for (const argv of [[], ['start'], [...ok, '--force'], [...ok, '--override', 'x'], [...ok, '--covers', OTHER], [...ok, '--tests', '1'], ok.slice(0, 3),
    ['may-start', '--commit', 'abc', '--tests', '500'], ['may-start', '--commit', p.head, '--tests', '-1']]) {
    assert.equal(p.run(...argv).code, 2, argv.join(' '));
  }
});
