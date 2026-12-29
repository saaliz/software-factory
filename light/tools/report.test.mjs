// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FIELDS, readReport, ranOf, pathsOf, formProblems, markOf, changedSince, changeProblems, checkReport } from './report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const GOOD = [
  'RESULT: PASS the two criteria are green',
  'SKILLS: testing, builder',
  'RAN: npm test => 0; node factory/tools/gate.mjs item-1 --prove => 0',
  'CHANGED: src/a.js, tests/a.test.js',
  'NOT DONE: nothing',
  'QUESTIONS: none',
].join('\n');
const without = (label) => GOOD.split('\n').filter((l) => !l.startsWith(`${label}:`)).join('\n');
const withLine = (label, value) => GOOD.split('\n').map((l) => (l.startsWith(`${label}:`) ? `${label}: ${value}` : l)).join('\n');

function repo() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'report-'));
  const g = (...a) => assert.equal(spawnSync('git', a, { cwd, encoding: 'utf8' }).status, 0, a.join(' '));
  g('init', '-q'); g('config', 'user.email', 't@example.com'); g('config', 'user.name', 't');
  fs.mkdirSync(path.join(cwd, 'src'));
  fs.writeFileSync(path.join(cwd, 'src', 'a.js'), '1\n'); fs.writeFileSync(path.join(cwd, 'old.txt'), '1\n');
  g('add', '-A'); g('commit', '-q', '-m', 'first');
  return { cwd, g };
}

test('a report in the form has no problems, and its six fields are read in order', () => {
  assert.deepEqual(formProblems(GOOD), []);
  const r = readReport(GOOD);
  assert.deepEqual(r.order, FIELDS);
  assert.equal(r.fields['NOT DONE'], 'nothing');
  assert.deepEqual(ranOf(r.fields.RAN).runs, [{ command: 'npm test', exit: 0 }, { command: 'node factory/tools/gate.mjs item-1 --prove', exit: 0 }]);
  assert.deepEqual(pathsOf(r.fields.CHANGED), ['src/a.js', 'tests/a.test.js']);
});

test('a field may run on to the lines below it, and markup around a label is read through', () => {
  const text = ['**RESULT:** FAIL the build is red', 'SKILLS: none', 'RAN:', '- `npm run build` => 2', '- npm test => exit 1', 'CHANGED: none', 'NOT DONE: the second criterion,', 'because the port is not built', 'QUESTIONS: none'].join('\n');
  assert.deepEqual(formProblems(text), []);
  assert.deepEqual(ranOf(readReport(text).fields.RAN).runs, [{ command: 'npm run build', exit: 2 }, { command: 'npm test', exit: 1 }]);
  assert.match(readReport(text).fields['NOT DONE'], /second criterion,\nbecause the port/);
});

test('each thing the form asks for is refused when it is missing', () => {
  assert.match(formProblems(`All done.\n${GOOD}`).join('\n'), /the first line is not "RESULT: PASS" or "RESULT: FAIL"/);
  for (const f of FIELDS.slice(1)) assert.match(formProblems(without(f)).join('\n'), new RegExp(`${f}: is missing`));
  assert.match(formProblems(withLine('RESULT', 'DONE all of it')).join('\n'), /RESULT: is not PASS or FAIL/);
  assert.match(formProblems(withLine('RESULT', 'PASS')).join('\n'), /no sentence on what is now true/);
  assert.match(formProblems(withLine('SKILLS', '')).join('\n'), /SKILLS: is empty; write none/);
  assert.match(formProblems(withLine('NOT DONE', '')).join('\n'), /NOT DONE: is empty; write nothing/);
  assert.match(formProblems(withLine('RAN', 'the tests, all green')).join('\n'), /RAN: "the tests, all green" has no exit code/);
  assert.match(formProblems(`${GOOD}\nSKILLS: one more`).join('\n'), /SKILLS: is given twice/);
  const swapped = GOOD.split('\n'); [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
  assert.match(formProblems(swapped.join('\n')).join('\n'), /out of order/);
  assert.match(formProblems('it went fine').join('\n'), /QUESTIONS: is missing/);
});

test('CHANGED is held to the files git says changed: committed, not committed, and not what was already changed before', () => {
  const { cwd, g } = repo();
  fs.writeFileSync(path.join(cwd, 'old.txt'), 'already changed before the run\n');
  const mark = markOf(cwd);
  assert.deepEqual(changedSince(cwd, mark), []);
  fs.writeFileSync(path.join(cwd, 'src', 'a.js'), '2\n'); g('commit', '-q', '-am', 'second'); // commits old.txt too: a commit made in the run is the run's
  fs.mkdirSync(path.join(cwd, 'src', 'new')); fs.writeFileSync(path.join(cwd, 'src', 'new', 'b.js'), '1\n');
  fs.mkdirSync(path.join(cwd, '.local')); fs.writeFileSync(path.join(cwd, '.local', 'run.log'), 'x\n');
  assert.deepEqual(changedSince(cwd, mark), ['old.txt', 'src/a.js', 'src/new/b.js'], '.local/ is run output, never the work');
  assert.deepEqual(changedSince(cwd, 'HEAD~1'), ['old.txt', 'src/a.js', 'src/new/b.js'], 'a ref works as a mark');
  assert.deepEqual(changeProblems('old.txt, `src/a.js` and src/new/ (a new folder).', changedSince(cwd, mark)), [], 'a folder covers its files');
  assert.match(changeProblems('src/a.js', changedSince(cwd, mark)).join(), /does not name 2 files that changed: old\.txt, src\/new\/b\.js/);
  assert.match(changeProblems('old.txt, src/a.js, src/new/b.js, docs/plan.md', changedSince(cwd, mark)).join(), /names docs\/plan\.md, which did not change/);
  assert.match(changeProblems('none', changedSince(cwd, mark)).join(), /does not name 3 files/);
  assert.match(changeProblems('none', ['x.js'], { readOnly: true }).join(), /was to change nothing, and these changed: x\.js/);
  assert.match(changeProblems('x.js', [], { readOnly: true }).join(), /writes none/);
  assert.equal(markOf(fs.mkdtempSync(path.join(os.tmpdir(), 'report-nogit-'))), null);
  assert.equal(checkReport(GOOD, { cwd, base: 'no-such-ref' }).checked.files, 'git could not say');
});

test('the command line: exit 0 in the form, 1 with what is wrong, 2 when the file cannot be read; --base compares the files', () => {
  const { cwd } = repo();
  const run = (text, ...args) => spawnSync(process.execPath, [path.join(here, 'report.mjs'), '-', ...args], { input: text, cwd, encoding: 'utf8' });
  const ok = run(GOOD);
  assert.equal(ok.status, 0); assert.match(ok.stdout, /in the form \(files: not compared\)/);
  const bad = run(without('RAN'));
  assert.equal(bad.status, 1); assert.match(bad.stdout, /1 problem[\s\S]*RAN: is missing/);
  fs.writeFileSync(path.join(cwd, 'src', 'a.js'), '2\n');
  const files = run(GOOD, '--base', 'HEAD', '--json');
  assert.equal(files.status, 1);
  assert.match(JSON.parse(files.stdout).problems.join(), /names tests\/a\.test\.js, which did not change/);
  assert.doesNotMatch(JSON.parse(files.stdout).problems.join(), /does not name/, 'a file changed and not staged is read by its path');
  assert.equal(run(withLine('CHANGED', 'src/a.js'), '--base', 'HEAD').status, 0);
  assert.equal(spawnSync(process.execPath, [path.join(here, 'report.mjs'), path.join(cwd, 'missing.md')], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [path.join(here, 'report.mjs')], { encoding: 'utf8' }).status, 2);
});
