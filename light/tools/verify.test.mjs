// verify end to end on the toy project (trials/toy-line): copied into fresh Git repositories, so every name verify reads comes from
// that project's factory/line.json. Two copies with the same job names never read each other's state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERIFY = path.join(HERE, 'verify.mjs');
const TOY = path.join(HERE, '..', '..', 'trials', 'toy-line');
const BROKEN_SUB = '// The toy product: a calculator. Source: plans/calc/cut-1.md T1, T2.\nexport const add = (a, b) => a + b;\nexport const sub = (a, b) => a + b;\n';
const BROKEN_ADD = '// The toy product: a calculator. Source: plans/calc/cut-1.md T1, T2.\nexport const add = (a, b) => a * 3;\nexport const sub = (a, b) => a - b;\n';
// a nested node --test must not inherit the outer runner's context, or it reports in the runner's own format
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !['NODE_TEST_CONTEXT', 'FACTORY_ROOT', 'VERIFY_STATE'].includes(k)));
const STUB = (why) => `// The toy product before the build: nothing is there yet.\nexport const add = () => { throw new Error('${why}'); };\nexport const sub = () => { throw new Error('${why}'); };\n`;
const GOOD = fs.readFileSync(path.join(TOY, 'src', 'calc.mjs'), 'utf8');

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toy-line-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(TOY, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'tmp/\n');
  const git = (...a) => { const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'toy@example.com'); git('config', 'user.name', 'Sam Sealer'); git('config', 'core.autocrlf', 'false');
  git('add', '-A'); git('commit', '-q', '-m', 'sealed tests and plan of calc cut 1');
  const commit = (msg, files, author = 'Bob Builder') => { for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text); git('add', '-A'); git('-c', `user.name=${author}`, 'commit', '-q', '-m', msg); return git('rev-parse', 'HEAD'); };
  const verify = (...args) => { const r = spawnSync(process.execPath, [VERIFY, ...args], { cwd: dir, encoding: 'utf8', env: ENV }); return { code: r.status, out: `${r.stdout}${r.stderr}`, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() }; };
  const state = (rel, data) => { const f = path.join(dir, 'tmp', 'state', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2)); };
  /** The toy's sealed run into a gate job's folder, plus a green quick and a CLEAR QA. */
  const gate = (job, qa = 'CLEAR\nTOY-001 | CLEAR | fine\nTOY-002 | CLEAR | fine\n') => {
    const g = path.join(dir, 'tmp', 'state', 'gate', job);
    const r = spawnSync(process.execPath, ['scripts/sealed.mjs', 'plans/calc/cut-1', path.join(g, 'sealed')], { cwd: dir, encoding: 'utf8', env: ENV });
    assert.equal(r.status, 0, r.stderr);
    state(`gate/${job}/quick/quick.json`, { commit: git('rev-parse', 'HEAD'), result: 'green', steps: [{ step: 'build', result: 'green' }] });
    state(`gate/${job}/qa/last.md`, qa);
    return g;
  };
  return { dir, git, commit, verify, state, gate };
}

test('the line is read from the project: a placeholder left is a config error, exit 2', (t) => {
  const p = project(t);
  const line = JSON.parse(fs.readFileSync(path.join(p.dir, 'factory/line.json'), 'utf8'));
  fs.writeFileSync(path.join(p.dir, 'factory/line.json'), JSON.stringify({ ...line, criterion: { ...line.criterion, id: '<a regular expression>' }, typo: 1 }));
  const r = p.verify('verdict', 'calc-1');
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /criterion\.id: still a placeholder/);
  assert.match(r.out, /typo: not a known field/);
});

test('fail-first: the sealed tests run on the base, red for the expected reason; a premature pass or a wrong reason is refused', (t) => {
  const p = project(t);
  const good = p.git('rev-parse', 'HEAD');
  const stub = p.commit('calc: not built yet', { 'src/calc.mjs': STUB('calc is not built') });
  const fixture = p.commit('calc: a broken fixture', { 'src/calc.mjs': STUB('fixture missing: numbers.json') });
  p.commit('calc: back to main', { 'src/calc.mjs': GOOD });
  // the base where the code is not there yet: every criterion fails, for the expected reason, and approve reads the record
  let r = p.verify('fail-first', 'calc-1', '--base', stub, '--json');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.json.counts, { expectedFail: 2, wrongReason: 0, prematurePass: 0, noResult: 0 });
  assert.equal(fs.existsSync(path.join(p.dir, 'tmp', 'state', 'fail-first', 'build-calc-1.wt')), false, 'the scratch worktree is removed');
  const rec = JSON.parse(fs.readFileSync(path.join(p.dir, 'tmp', 'state', 'fail-first', 'build-calc-1.json'), 'utf8'));
  assert.equal(rec.base, stub);
  assert.equal(rec.testsTree, p.git('rev-parse', 'HEAD:tests'));
  assert.equal(rec.rows.find((x) => x.code === 'TOY-001').test, 'adds two numbers');
  r = p.verify('approve', 'calc-1');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /fail-first: every test failed on the base for the expected reason/);
  // a base where the code already works: the tests prove nothing, so approve is refused
  r = p.verify('fail-first', 'calc-1', '--base', good);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^FAIL-FIRST REFUSED {2}build-calc-1 {2}0 expected-fail, 0 wrong-reason, 2 premature-pass, 0 no-result/);
  assert.match(r.out, /premature-pass {2}TOY-001/);
  r = p.verify('approve', 'calc-1');
  assert.equal(r.code, 1);
  assert.match(r.out, /REFUSE {2}fail-first: 0 wrong-reason, 2 premature pass, 0 no result/);
  // red, but for a setup reason (line.json failFirst.wrong): refused too
  r = p.verify('fail-first', 'calc-1', '--base', fixture);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /2 wrong-reason/);
  assert.match(r.out, /wrong-reason {4}TOY-002 \(subtracts two numbers\): .*fixture missing/);
  // a record from before the sealed tests changed is stale
  p.verify('fail-first', 'calc-1', '--base', stub);
  p.commit('tests: clearer name', { 'tests/calc/cut-1/calc.test.mjs': fs.readFileSync(path.join(TOY, 'tests/calc/cut-1/calc.test.mjs'), 'utf8').replace('adds two numbers', 'adds two small numbers') }, 'Sam Sealer');
  r = p.verify('approve', 'calc-1');
  assert.equal(r.code, 1);
  assert.match(r.out, /fail-first is stale: the sealed tests changed since it ran/);
  // without a base there is nothing to run on
  r = p.verify('fail-first', 'calc-1');
  assert.equal(r.code, 2);
  assert.match(r.out, /no base: pass --base/);
});

test('approve: seal lint, fail-first and one test per criterion, all read through the line', (t) => {
  const p = project(t);
  let r = p.verify('approve', 'calc-1');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^REFUSED {2}build-calc-1 {2}plans\/calc\/cut-1 {2}\(2 criteria/);
  assert.match(r.out, /ok {6}seal-lint clean for this item/);
  assert.match(r.out, /REFUSE {2}fail-first NOT RUN: .*node factory\/tools\/verify\.mjs fail-first calc-1/);
  assert.match(r.out, /ok {6}2 criteria, exactly one test each, in 1 file\(s\) from the tasks' sealed tests fields/);
  const stub = p.commit('calc: not built yet', { 'src/calc.mjs': STUB('calc is not built') });
  p.commit('calc: back', { 'src/calc.mjs': GOOD });
  assert.equal(p.verify('fail-first', 'calc-1', '--base', stub).code, 0);
  r = p.verify('approve', 'plans/calc/cut-1', '--json');
  assert.equal(r.code, 0, r.out);
  assert.equal(r.json.verdict, 'APPROVED');
  assert.deepEqual(r.json.criteria.map((c) => [c.id, c.status]), [['TOY-001', 'ok'], ['TOY-002', 'ok']]);
  // a focused test is a seal-lint finding; a second test for one criterion fails the count
  fs.appendFileSync(path.join(p.dir, 'tests/calc/cut-1/calc.test.mjs'), "\n// criterion: TOY-002\ntest.only('subtracts again', () => {});\n");
  r = p.verify('approve', 'calc-1');
  assert.equal(r.code, 1);
  assert.match(r.out, /seal-lint: 1 findings in this item/);
  assert.match(r.out, /1 with more than one \(TOY-002 x2/);
});

test('verdict: a red build is round 1 to the builder; fixed, it needs a counterfactual; recorded red, it is PASS', (t) => {
  const p = project(t);
  const base = p.git('rev-parse', 'HEAD');
  let tip = p.commit('calc: add and sub', { 'src/calc.mjs': BROKEN_SUB });
  p.state('gate-state.json', { jobs: { 'build-calc-1': { tip, base, package: 'plans/calc/cut-1' } } });
  // no results here yet: never guessed
  let r = p.verify('verdict', 'calc-1');
  assert.equal(r.code, 75, r.out);
  assert.match(r.out, /NO LOCAL RESULTS for build-calc-1.*Nothing was guessed.*collect it: copy the job's sealed/s);
  p.gate('build-calc-1');
  r = p.verify('verdict', 'calc-1', '--json');
  assert.equal(r.code, 1, r.out);
  assert.equal(r.json.verdict, 'FAIL');
  assert.equal(r.json.round, 1);
  assert.deepEqual(r.json.criteria.find((c) => c.id === 'TOY-002'), { id: 'TOY-002', status: 'MISS', class: 'code', triage: 'code', owner: 'the builder' });
  assert.match(r.json.next, /resume the builder with these failures \(1 code misses\)/);
  // the same commit judged again adds no round
  assert.equal(p.verify('verdict', 'calc-1', '--json').json.round, 1);
  // triage of the same run
  r = p.verify('triage', 'calc-1');
  assert.match(r.out, /TRIAGE build-calc-1: 1 failing tests {2}0 not-built, 0 wiring, 1 code/);
  assert.match(r.out, /subtracts two numbers \| code \| the builder/);
  // test reads the collected result and names the failing line
  r = p.verify('test', 'calc-1', '--criterion', 'TOY-002');
  assert.equal(r.code, 1);
  assert.match(r.out, /TOY-002 \| MISS \| 1 \| subtracts two numbers \| Expected values to be strictly equal/);
  // fixed
  tip = p.commit('calc: sub subtracts', { 'src/calc.mjs': GOOD });
  p.state('gate-state.json', { jobs: { 'build-calc-1': { tip, base, package: 'plans/calc/cut-1' } } });
  p.gate('build-calc-1');
  r = p.verify('verdict', 'calc-1', '--json');
  assert.equal(r.code, 1, r.out);
  assert.match(r.json.next, /^run counterfactual/);
  // the counterfactual: a patch that edits a test or flips a double is refused; a product patch is accepted
  const patch = (file, line) => { const f = path.join(p.dir, 'tmp', 'cf.diff'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-x\n+${line}\n`); return f; };
  r = p.verify('counterfactual', 'calc-1', 'TOY-001', '--patch', patch('tests/calc/cut-1/calc.test.mjs', 'x'));
  assert.equal(r.code, 1); assert.match(r.out, /edits a test file/);
  r = p.verify('counterfactual', 'calc-1', 'TOY-001', '--patch', patch('src/calc.mjs', 'const add = FakeAdd'));
  assert.equal(r.code, 1); assert.match(r.out, /test-double or feature flag/);
  r = p.verify('counterfactual', 'calc-1', 'TOY-001', '--patch', patch('src/calc.mjs', 'export const add = (a, b) => a * 3;'));
  assert.equal(r.code, 0, r.out); assert.match(r.out, /patch ok for TOY-001/);
  // run the broken candidate (it contains the tip), record that TOY-001 went red, back to the tip
  p.commit('counterfactual: add broken', { 'src/calc.mjs': BROKEN_ADD });
  const cfRun = path.join(p.dir, 'tmp', 'cf-run');
  assert.equal(spawnSync(process.execPath, ['scripts/sealed.mjs', 'plans/calc/cut-1', cfRun], { cwd: p.dir, env: ENV }).status, 0);
  p.git('reset', '-q', '--hard', tip);
  r = p.verify('counterfactual', 'calc-1', 'TOY-001', '--record', cfRun);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /TOY-001: RED with the real input broken/);
  r = p.verify('verdict', 'calc-1', '--json');
  assert.equal(r.code, 0, r.out);
  assert.equal(r.json.verdict, 'PASS');
  assert.equal(r.json.round, 0);
  assert.equal(r.json.next, 'ready to merge');
  // a records-only commit after the run keeps it fresh; a product commit makes it stale (rerun, never red)
  const records = p.commit('register wording', { 'register.md': `${fs.readFileSync(path.join(p.dir, 'register.md'), 'utf8')}\n` });
  assert.equal(p.verify('verdict', 'calc-1', '--tip', records, '--json').json.verdict, 'PASS');
  const product = p.commit('calc: comment', { 'src/calc.mjs': `${GOOD}// x\n` });
  r = p.verify('verdict', 'calc-1', '--tip', product, '--json');
  assert.equal(r.json.verdict, 'INFRA-RETRY', r.out);
  assert.match(r.json.next, /rerun it once/);
});

test('two projects with the same job names never read each other: each verdict reads its own main checkout', (t) => {
  const a = project(t), b = project(t);
  const tipA = a.commit('calc', { 'src/calc.mjs': BROKEN_SUB });
  a.state('gate-state.json', { jobs: { 'build-calc-1': { tip: tipA, package: 'plans/calc/cut-1' } } });
  a.gate('build-calc-1');
  assert.equal(a.verify('verdict', 'calc-1', '--json').json.verdict, 'FAIL');
  const rb = b.verify('verdict', 'calc-1', '--json');
  assert.equal(rb.code, 75, rb.out);
  assert.equal(rb.json.verdict, 'INFRA-RETRY');
  assert.ok(rb.json.next.includes(path.basename(b.dir)) && !rb.json.next.includes(path.basename(a.dir)), rb.json.next);
  assert.equal(fs.existsSync(path.join(b.dir, 'tmp', 'state', 'verify')), false);
  // a worktree of A reads A's state (the main checkout), not its own folder
  const wt = path.join(a.dir, '..', `${path.basename(a.dir)}-wt`);
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }));
  a.git('worktree', 'add', '-q', wt, 'HEAD');
  const r = spawnSync(process.execPath, [VERIFY, 'verdict', 'calc-1', '--json'], { cwd: wt, encoding: 'utf8', env: ENV });
  assert.equal(JSON.parse(r.stdout).verdict, 'FAIL', r.stdout + r.stderr);
});

test('approve --change: tests and records only, an independent reviewer, quick moves only the named rows', (t) => {
  const p = project(t);
  const sha = p.commit('tests: clearer name', { 'tests/calc/cut-1/calc.test.mjs': fs.readFileSync(path.join(TOY, 'tests/calc/cut-1/calc.test.mjs'), 'utf8').replace('adds two numbers', 'adds two small numbers') }, 'Sam Sealer');
  const q = (rows) => ({ steps: Object.entries(rows).map(([step, result]) => ({ step, result })) });
  p.state('q-prev.json', q({ build: 'green', 'TOY-001': 'green' })); p.state('q-next.json', q({ build: 'green', 'TOY-001': 'green' }));
  const qs = ['--quick', path.join(p.dir, 'tmp/state/q-next.json'), '--previous', path.join(p.dir, 'tmp/state/q-prev.json')];
  let r = p.verify('approve', '--change', sha, ...qs);
  assert.equal(r.code, 1); assert.match(r.out, /no recorded APPROVE line/);
  r = p.verify('approve', '--change', sha, '--record-approve', 'Sam Sealer', ...qs);
  assert.equal(r.code, 1); assert.match(r.out, /the only reviewer Sam Sealer is an author/);
  r = p.verify('approve', '--change', sha, '--record-approve', 'Rae Reviewer', ...qs, '--json');
  assert.equal(r.code, 0, r.out); assert.equal(r.json.verdict, 'APPROVED');
  const bad = p.commit('tests and code', { 'tests/calc/cut-1/calc.test.mjs': '// x\n', 'src/calc.mjs': GOOD.replace('sum', 'sum') + '// y\n' }, 'Sam Sealer');
  r = p.verify('approve', '--change', bad, '--record-approve', 'Rae Reviewer', ...qs);
  assert.equal(r.code, 1); assert.match(r.out, /neither tests nor behaviour-free records: src\/calc\.mjs/);
});

test('audit after three rounds (a fourth is refused), and the QA override, keep their independence checks', (t) => {
  const p = project(t);
  const base = p.git('rev-parse', 'HEAD');
  for (const n of [1, 2, 3]) {
    const tip = p.commit(`calc try ${n}`, { 'src/calc.mjs': `${BROKEN_SUB}// try ${n}\n` });
    p.state('gate-state.json', { jobs: { 'build-calc-1': { tip, base, package: 'plans/calc/cut-1' } } });
    p.gate('build-calc-1');
    const r = p.verify('verdict', 'calc-1', '--json');
    assert.equal(r.json.round, n, r.out);
  }
  const r2 = p.verify('verdict', 'calc-1', '--json');
  assert.equal(r2.json.auditRequired, true);
  assert.match(r2.json.next, /^audit, no fourth round to the builder: failing TOY-002/);
  p.state('audit.md', 'TOY-002 | code | sub must subtract\n');
  let r = p.verify('audit', 'calc-1', '--record', path.join(p.dir, 'tmp/state/audit.md'), '--by', 'Bob Builder');
  assert.equal(r.code, 1); assert.match(r.out, /the reader Bob Builder is a builder, sealer or approver/);
  r = p.verify('audit', 'calc-1', '--record', path.join(p.dir, 'tmp/state/audit.md'), '--by', 'Noor Reader');
  assert.equal(r.code, 0, r.out); assert.match(r.out, /the round count is 0 again/);
  // QA says NOT CLEAR on TOY-001; an override by the builder as reviewer is refused, an independent one is recorded
  p.gate('build-calc-1', 'NOT CLEAR\nTOY-001 | NOT CLEAR | the sum of what?\n');
  r = p.verify('dispute', 'calc-1', 'TOY-001', 'qa-false', '--by', 'arbiter', '--evidence', 'register TOY-001', '--reviewer', 'Bob Builder: APPROVE', '--arbiter', 'Lee Lead');
  assert.equal(r.code, 1); assert.match(r.out, /is an author of the change QA flagged/);
  r = p.verify('dispute', 'calc-1', 'TOY-001', 'qa-false', '--by', 'arbiter', '--evidence', 'register TOY-001', '--reviewer', 'Rae Reviewer: APPROVE', '--arbiter', 'Lee Lead');
  assert.equal(r.code, 0, r.out);
  assert.match(p.verify('verdict', 'calc-1').out, /QA overridden: TOY-001 \(arbiter, Rae Reviewer\)/);
  // QA precision: QA said NOT CLEAR on TOY-001, the sealed run on the same tip failed only TOY-002
  r = p.verify('qa-precision', '--json');
  assert.equal(r.code, 0, r.out);
  assert.deepEqual([r.json.used, r.json.notClear, r.json.confirmed], [1, 1, 0]);
  assert.match(fs.readFileSync(path.join(p.dir, 'tmp', 'state', 'qa-precision.txt'), 'utf8'), /build-calc-1: QA NOT CLEAR 1, confirmed 0, precision 0\.0%/);
});

test('brief: the register is quoted word for word, and every code fact points at a line that exists', (t) => {
  const p = project(t);
  const brief = (register, facts) => { const f = path.join(p.dir, 'tmp', 'brief.md'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `# Build calc cut 1\n\nONE GOAL. Build TOY-001 and TOY-002.\n\nREGISTER, word for word.\n${register}\n\nCODE FACTS.\n${facts}\n\nLEAVE. Commits on your branch.\n`); return f; };
  const good = brief('> TOY-001: Adding two numbers gives their sum.\n> TOY-002: Subtracting a number gives the difference.', '- add and sub are exported from one module (src/calc.mjs:2)');
  let r = p.verify('brief', good);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /2 of 2 quotes equal the register/);
  r = p.verify('brief', brief('> TOY-001: Adding numbers gives a sum.', '- add lives here (src/calc.mjs:99)'));
  assert.equal(r.code, 1);
  assert.match(r.out, /TOY-001: the quote is not the register's text word for word/);
  assert.match(r.out, /1 criteria named but not quoted in REGISTER: TOY-002/);
  assert.match(r.out, /code facts point at lines that do not exist here: src\/calc\.mjs:99/);
  r = p.verify('brief', brief('> TOY-001: Something else.\n> TOY-001: Adding two numbers gives their sum.\n> TOY-002:', '- add lives here (src/calc.mjs:2)'));
  assert.equal(r.code, 1, 'a second quote does not hide the first, and an empty one is no quote');
  assert.match(r.out, /TOY-001: quoted more than once/);
  assert.match(r.out, /TOY-002: the quote is empty/);
});
