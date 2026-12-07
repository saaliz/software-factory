// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { seal, check, stamp, parseRed } from './seal.mjs';
import { canStart, state, criteria, sections, prove, proofProblems, proofFile, buildOrder, realPathProblems, fullRunHosts, isFullRunHost } from './gate.mjs';
import { calls, claudeCall, claudeFolder, report, overBudget } from './tokens.mjs';

const project = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-'));
  fs.mkdirSync(path.join(root, 'work', '01-sign-in'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'sealed'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(signIn("x"))\n');
  return root;
};
const item = 'work/01-sign-in';
const write = (root, text) => fs.writeFileSync(path.join(root, item, 'item.md'), text);
const GREEN = 'node -e "process.exit(0)"';
const PROOF = 'entry :: node --test tests/sealed :: the sign-in check removed from signIn :: not ok 1 - a wrong password is refused';
const RED = 'node -e "console.log(\'1 failed\'); process.exit(3)"';
const ITEM = (review = '', release = '') => `# Sign in\n\n## Criteria\n- A teacher signs in with her email\n- A wrong password is refused\n\n## Seal\n\n## Review\n${review}\n\n## Release\n${release}\n`;

test('a seal holds until a sealed file changes, vanishes or gains a neighbour', () => {
  const root = project();
  seal(root, item, ['tests/sealed']);
  assert.deepEqual(check(root, item).problems, []);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(true)\n');
  assert.match(check(root, item).problems[0], /^changed: tests\/sealed\/a\.test\.js/);
  seal(root, item, ['tests/sealed'], new Date(), 'the first assertion tested nothing');
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'b.test.js'), 'x\n');
  assert.match(check(root, item).problems[0], /^added after the seal/);
  fs.rmSync(path.join(root, 'tests', 'sealed', 'b.test.js'));
  fs.rmSync(path.join(root, 'tests', 'sealed', 'a.test.js'));
  assert.match(check(root, item).problems[0], /^gone/);
});

test('a second seal is refused unless it says why, and the reason and the change are kept', () => {
  const root = project();
  assert.throws(() => seal(root, item, ['tests/sealed'], new Date(), 'too early'), /not sealed yet/);
  const first = seal(root, item, ['tests/sealed'], new Date('2026-01-01T00:00:00Z'));
  assert.equal(first.reseals, undefined);
  assert.deepEqual(check(root, item).reseals, []);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(true)\n');
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'b.test.js'), 'assert(refused("y"))\n');
  assert.throws(() => seal(root, item, ['tests/sealed']), /already sealed 2026-01-01T00:00:00\.000Z.*--reseal/);
  assert.throws(() => seal(root, item, ['tests/sealed'], new Date(), '  '), /says why/);
  // The refused attempts wrote nothing: the first seal still stands, and it is broken.
  assert.equal(check(root, item).problems.length, 2);
  seal(root, item, ['tests/sealed'], new Date('2026-01-02T00:00:00Z'), 'the refusal had no test');
  const held = check(root, item);
  assert.deepEqual(held.problems, []);
  assert.deepEqual(held.reseals, [{ at: '2026-01-02T00:00:00.000Z', why: 'the refusal had no test', was: '2026-01-01T00:00:00.000Z',
    changed: ['tests/sealed/a.test.js', 'tests/sealed/b.test.js'] }]);
  seal(root, item, ['tests/sealed'], new Date('2026-01-03T00:00:00Z'), 'nothing changed');
  assert.deepEqual(check(root, item).reseals.map((x) => [x.why, x.changed.length]), [['the refusal had no test', 2], ['nothing changed', 0]]);
});

test('a seal reads CRLF and LF as the same file', () => {
  const root = project();
  seal(root, item, ['tests/sealed']);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(signIn("x"))\r\n');
  assert.deepEqual(check(root, item).problems, []);
});

test('sealing nothing, or a path that is not there, is refused', () => {
  const root = project();
  assert.throws(() => seal(root, item, []), /at least one/);
  assert.throws(() => seal(root, item, ['tests/none']), /nothing at/);
  assert.equal(check(root, item).sealed, false);
});

test('the gate reads criteria and refuses a bad item file', () => {
  const root = project();
  assert.match(canStart(root, item, 'tests').reasons[0], /no item\.md/);
  write(root, '# Sign in\n\n## Criteria\n\n## Seal\n');
  const r = canStart(root, item, 'tests');
  assert.equal(r.ok, false);
  assert.ok(r.reasons.some((x) => /lacks the heading "## Review"/.test(x)));
  assert.ok(r.reasons.some((x) => /no criteria/.test(x)));
  write(root, ITEM().replace('- A wrong password is refused', '- A teacher signs in with her email'));
  assert.match(canStart(root, item, 'tests').reasons[0], /written twice/);
  write(root, `## Criteria\n${Array.from({ length: 16 }, (_, i) => `- criterion ${i}`).join('\n')}\n## Seal\n## Review\n## Release\n`);
  assert.match(canStart(root, item, 'tests').reasons[0], /16 criteria/);
  assert.deepEqual(criteria(sections(ITEM())), ['A teacher signs in with her email', 'A wrong password is refused']);
});

test('the layered order builds first, then seals the tests, and still refuses review and release without a seal', () => {
  const root = project();
  write(root, ITEM());
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'build-order'), 'layered\n');
  assert.equal(buildOrder(root), 'layered');
  assert.equal(state(root, item).next, 'build');
  assert.equal(canStart(root, item, 'build').ok, true);
  assert.match(canStart(root, item, 'tests').reasons[0], /build comes first/);
  assert.match(canStart(root, item, 'review').reasons[0], /not sealed/);
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\nReal path: none - no port\n');
  assert.equal(state(root, item).next, 'tests');
  assert.equal(canStart(root, item, 'tests').ok, true);
  assert.match(canStart(root, item, 'release').reasons[0], /not sealed/);
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF]);
  // Layered or not, the review waits for the gate's own green run on the seal.
  assert.equal(state(root, item).next, 'prove');
  assert.match(canStart(root, item, 'review').reasons[0], /not proven/);
  assert.equal(prove(root, item).ok, true);
  assert.equal(state(root, item).next, 'review');
  assert.equal(canStart(root, item, 'review').ok, true);
  write(root, ITEM('clear'));
  assert.equal(canStart(root, item, 'release').ok, true);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(true)\n');
  assert.equal(state(root, item).next, 'stopped');
  assert.equal(canStart(root, item, 'build').ok, false);
  fs.writeFileSync(path.join(root, 'factory', 'build-order'), 'tests-later\n');
  assert.throws(() => buildOrder(root), /layered, tests-first/);
});

test('the gate walks an item from tests to done, and stops on a broken seal', () => {
  const root = project();
  write(root, ITEM());
  assert.equal(canStart(root, item, 'tests').ok, true);
  assert.equal(state(root, item).next, 'tests');
  assert.match(canStart(root, item, 'build').reasons[0], /not sealed/);
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF]);
  assert.equal(canStart(root, item, 'build').ok, true);
  assert.equal(state(root, item).next, 'build');
  // A build note is a claim: the review waits for the gate's own run.
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built, all green\nReal path: none - no port\n');
  assert.equal(state(root, item).next, 'prove');
  assert.match(canStart(root, item, 'review').reasons[0], /not proven: no proof\.json/);
  assert.match(canStart(root, item, 'release').reasons[0], /not proven/);
  assert.equal(prove(root, item).ok, true);
  assert.equal(canStart(root, item, 'review').ok, true);
  assert.equal(state(root, item).next, 'review');
  assert.match(canStart(root, item, 'release').reasons[0], /no review yet/);
  write(root, ITEM('Principle: a failed save is shown as saved (src/save.js:14)'));
  assert.match(canStart(root, item, 'release').reasons[0], /not clear/);
  assert.equal(state(root, item).next, 'build');
  write(root, ITEM('clear'));
  assert.equal(canStart(root, item, 'release').ok, true);
  assert.equal(state(root, item).next, 'release');
  write(root, ITEM('clear', 'Version: v0.1.0'));
  assert.equal(state(root, item).next, 'done');
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(true)\n');
  assert.equal(state(root, item).next, 'stopped');
  assert.equal(canStart(root, item, 'release').ok, false);
  assert.match(canStart(root, item, 'ship').reasons[0], /unknown step/);
});

test('the seal keeps the commands, and the gate proves by running them itself', () => {
  const root = project();
  write(root, ITEM());
  seal(root, item, ['tests/sealed'], new Date(), null, {}, [PROOF]);
  assert.match(prove(root, item).reasons[0], /names no command/);
  assert.equal(fs.existsSync(proofFile(root, item)), false);
  const again = seal(root, item, ['tests/sealed'], new Date(), 'the seal named no command', { command: RED, whole: GREEN });
  assert.deepEqual(again.reseals[0].changed, ['the sealed command', 'the whole command']);
  const red = prove(root, item);
  assert.equal(red.ok, false);
  assert.match(red.reasons[0], /the sealed command exited 3/);
  assert.deepEqual(red.record.runs.map((r) => [r.name, r.exitCode]), [['sealed', 3], ['whole', 0]]);
  assert.match(red.record.runs[0].tail.join(' '), /1 failed/);
  assert.match(canStart(root, item, 'review').reasons[0], /the proof is red: the sealed command exited 3/);
  // A reseal that names nothing new keeps the commands; one that changes them makes an old proof stale.
  const kept = seal(root, item, ['tests/sealed'], new Date(), 'a wrong expected value', {});
  assert.equal(kept.command, RED);
  seal(root, item, ['tests/sealed'], new Date(), 'the command was wrong', { command: GREEN });
  assert.equal(prove(root, item).ok, true);
  assert.deepEqual(proofProblems(root, item), []);
  seal(root, item, ['tests/sealed'], new Date(), 'a second fault in the tests', { whole: RED });
  assert.match(proofProblems(root, item)[0], /the seal changed since the proof/);
  assert.match(canStart(root, item, 'release').reasons[0], /the seal changed since the proof/);
});

test('a proof goes stale when the code changes after it, committed or not', () => {
  const root = project();
  write(root, ITEM());
  const g = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: root, encoding: 'utf8' });
  if (g('init', '-q').status !== 0) return; // no git on this machine: the commit checks are skipped by the gate too
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'sign-in.js'), 'export const signIn = () => true;\n');
  g('add', '-A'); g('commit', '-q', '-m', 'the build');
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF]);
  const first = prove(root, item);
  assert.equal(first.ok, true);
  assert.match(first.record.commit, /^[0-9a-f]{40}$/);
  assert.equal(first.record.uncommitted, 0);
  // The seal, the proof and the notes live in the work item's folder and do not count as code.
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\nReal path: none - no port\n');
  assert.equal(canStart(root, item, 'review').ok, true);
  assert.deepEqual(proofProblems(root, item), []);
  fs.writeFileSync(path.join(root, 'src', 'sign-in.js'), 'export const signIn = () => false;\n');
  assert.match(proofProblems(root, item).join(' '), /1 uncommitted changes outside the work item since the proof/);
  g('add', '-A'); g('commit', '-q', '-m', 'a repair');
  assert.match(proofProblems(root, item).join(' '), /the code changed since the proof \(1 files\)/);
  assert.equal(canStart(root, item, 'review').ok, false);
  assert.equal(prove(root, item).ok, true);
  assert.equal(canStart(root, item, 'review').ok, true);
});

const usage = (id, model, day, input, create, read, output) => JSON.stringify({
  type: 'assistant', timestamp: `${day}T10:00:00Z`, sessionId: 's1',
  message: { id, model, usage: { input_tokens: input, cache_creation_input_tokens: create, cache_read_input_tokens: read, output_tokens: output } },
});

test('the counter reads a call once, skips program-written lines, and filters by day', async () => {
  assert.equal(claudeCall('{"type":"user"}'), null);
  assert.equal(claudeCall(usage('m0', '<synthetic>', '2026-01-02', 1, 1, 1, 1)), null);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-home-'));
  const proj = path.join(home, 'code', 'my-app');
  const dir = path.join(home, '.claude', 'projects', claudeFolder(proj));
  fs.mkdirSync(path.join(dir, 'abc', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'abc.jsonl'), [
    '{"type":"custom-title","customTitle":"Build sign in","sessionId":"s1"}',
    usage('m1', 'big', '2026-01-02', 10, 90, 1000, 5),
    usage('m1', 'big', '2026-01-02', 10, 90, 1000, 5),
    usage('m2', 'big', '2026-01-03', 20, 0, 2000, 7),
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'abc', 'subagents', 'agent-1.jsonl'), usage('m3', 'small', '2026-01-03', 5, 0, 300, 2));
  const sibling = path.join(home, '.claude', 'projects', claudeFolder(path.join(home, 'code', 'my-app-2')));
  fs.mkdirSync(sibling, { recursive: true });
  fs.writeFileSync(path.join(sibling, 'zzz.jsonl'), [
    JSON.stringify({ type: 'user', cwd: path.join(home, 'code', 'my-app-2'), message: { content: 'hi' } }),
    usage('m9', 'big', '2026-01-03', 999, 0, 999, 999),
  ].join('\n'));
  const codex = path.join(home, '.codex', 'sessions', '2026', '01', '03');
  fs.mkdirSync(codex, { recursive: true });
  fs.writeFileSync(path.join(codex, 'r.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-01-03T09:00:00Z', payload: { id: 'cx1', cwd: proj } }),
    JSON.stringify({ type: 'turn_context', payload: { model: 'other' } }),
    JSON.stringify({ payload: { info: { total_token_usage: { input_tokens: 500, cached_input_tokens: 400, output_tokens: 30 } } } }),
  ].join('\n'));
  fs.writeFileSync(path.join(codex, 'elsewhere.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-01-03T09:00:00Z', payload: { id: 'cx2', cwd: path.join(home, 'code', 'my-app-2') } }),
    JSON.stringify({ payload: { info: { total_token_usage: { input_tokens: 9, cached_input_tokens: 0, output_tokens: 9 } } } }),
  ].join('\n'));

  const all = await calls(proj, { home });
  assert.equal(all.length, 4);
  const byModel = Object.fromEntries(report(all, 'model').map((r) => [r.model, r]));
  assert.equal(byModel.big.calls, 2);
  assert.equal(byModel.big['new input'], 120);
  assert.equal(byModel.big['sent again'], 3000);
  assert.equal(byModel.small['helpers share'], '100%');
  assert.equal(byModel['codex other']['new input'], 100);
  assert.equal(report(all, 'session').find((r) => r.session === 'Build sign in').calls, 3);
  assert.equal((await calls(proj, { home, from: '2026-01-03' })).length, 3);
  assert.deepEqual(report(all, 'day').map((r) => r.day), ['2026-01-02', '2026-01-03']);
});

test('--over lists a session past its context or call budget, ignores helpers, and rejects a bad value', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-home-'));
  const proj = path.join(home, 'code', 'my-app');
  const dir = path.join(home, '.claude', 'projects', claudeFolder(proj));
  fs.mkdirSync(path.join(dir, 'busy', 'subagents'), { recursive: true });
  const title = (t) => JSON.stringify({ type: 'custom-title', customTitle: t, sessionId: 's1' });
  fs.writeFileSync(path.join(dir, 'big.jsonl'), [title('Big one'), usage('a1', 'm', '2026-01-02', 10, 0, 90, 1), usage('a2', 'm', '2026-01-02', 10, 0, 400000, 1)].join('\n'));
  fs.writeFileSync(path.join(dir, 'small.jsonl'), [title('Small one'), usage('b1', 'm', '2026-01-02', 10, 0, 90, 1), usage('b2', 'm', '2026-01-02', 10, 0, 1000, 1)].join('\n'));
  fs.writeFileSync(path.join(dir, 'busy.jsonl'), [title('Busy one'), ...[1, 2, 3].map((i) => usage(`c${i}`, 'm', '2026-01-02', 10, 0, 100, 1))].join('\n'));
  // A helper with a huge context and many calls must not push its parent over.
  fs.writeFileSync(path.join(dir, 'helped.jsonl'), [title('Helped one'), usage('d1', 'm', '2026-01-02', 10, 0, 100, 1)].join('\n'));
  fs.mkdirSync(path.join(dir, 'helped', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'helped', 'subagents', 'agent-1.jsonl'), [1, 2, 3, 4].map((i) => usage(`e${i}`, 'm', '2026-01-02', 10, 0, 900000, 1)).join('\n'));
  const run = (...a) => spawnSync(process.execPath, [path.resolve('light/tools/tokens.mjs'), '--project', proj, ...a], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } });

  let r = run('--over', '300000');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Big one: 2 calls, latest context 400,010, context over 300,000/);
  assert.doesNotMatch(r.stdout, /Small one|Busy one|Helped one/);

  r = run('--over', '500000');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /no session is over the budget/);

  r = run('--over', '500000', '--calls', '2');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Busy one: 3 calls, latest context 110, calls over 2/);
  assert.doesNotMatch(r.stdout, /Helped one/);

  // A session that runs across days: --from picks it by a call on or after that day, and then every main-thread call counts.
  fs.writeFileSync(path.join(dir, 'long.jsonl'), [title('Long one'), ...['2026-01-01', '2026-01-02', '2026-01-03'].map((d, i) => usage(`f${i}`, 'm', d, 10, 0, 100, 1))].join('\n'));
  r = run('--over', '500000', '--calls', '2', '--from', '2026-01-03');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Long one: 3 calls/);
  assert.doesNotMatch(r.stdout, /Busy one/); // its calls are all on 2026-01-02: not a session of that window
  assert.match(run('--over', '500000', '--calls', '2', '--from', '2026-01-04').stdout, /no session is over the budget/);
  assert.match(run('--from', '2026-01-03').stdout, /total: 1 calls/); // the other forms still drop earlier calls

  assert.deepEqual(overBudget([{ session: 'x', helper: true, newInput: 9e9, sentAgain: 0 }], { tokens: 1 }), []);
  for (const bad of [['--over'], ['--over', 'lots'], ['--over', '10', '--calls', 'x'], ['--calls', '5']]) assert.equal(run(...bad).status, 2, bad.join(' '));
});

const sealJson = (root) => JSON.parse(fs.readFileSync(path.join(root, item, 'seal.json'), 'utf8'));
const cli = (root, ...args) => spawnSync('node', [path.resolve('light/tools/seal.mjs'), item, ...args], { cwd: root, encoding: 'utf8' });

test('a seal with --red records the four fields, and a malformed --red is refused with nothing written', () => {
  const root = project();
  const r = seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF, 'denial :: cmd :: the tenant filter removed from ListTags :: not ok 2']);
  assert.equal(r.form, 2);
  assert.deepEqual(r.red[0], { kind: 'entry', command: 'node --test tests/sealed', broken: 'the sign-in check removed from signIn', fails: 'not ok 1 - a wrong password is refused' });
  assert.deepEqual(sealJson(root).red.map((x) => x.kind), ['entry', 'denial']);
  const text = check(root, item);
  assert.deepEqual(text.red.map((x) => x.kind), ['entry', 'denial']);
  const other = project();
  for (const bad of ['entry :: cmd :: broken', 'entry :: cmd :: broken :: ', ' :: cmd :: broken :: line', 'no separators']) {
    assert.throws(() => seal(other, item, ['tests/sealed'], new Date(), null, {}, [bad]), /four parts, none empty: --red "<kind> :: <command> :: <broken copy> :: <failing line>"/);
    const c = cli(other, '--red', bad, 'tests/sealed');
    assert.equal(c.status, 2);
    assert.match(c.stderr, /four parts/);
    assert.equal(fs.existsSync(path.join(other, item, 'seal.json')), false);
  }
  const shown = cli(root, '--check');
  assert.match(shown.stdout, /red proofs: 2 \(entry, denial\)/);
  assert.match(cli(project(), '--red', PROOF, 'tests/sealed').stdout, /sealed 1 files/);
});

test('a red proof splits only on "::" with a space each side, and only three times: a pytest failing line keeps its own "::"', () => {
  const pytest = 'entry :: pytest tests/sealed/test_a.py::test_entry :: the tenant filter removed :: FAILED tests/sealed/test_a.py::test_entry - assert 1 == 0';
  assert.deepEqual(parseRed(pytest), { kind: 'entry', command: 'pytest tests/sealed/test_a.py::test_entry', broken: 'the tenant filter removed', fails: 'FAILED tests/sealed/test_a.py::test_entry - assert 1 == 0' });
  assert.equal(parseRed('a :: b :: c :: d :: e').fails, 'd :: e');
  for (const bad of ['entry :: cmd :: broken', 'a::b::c::d', 'entry :: cmd :: broken ::']) assert.throws(() => parseRed(bad), /four parts/, bad);
  const root = project();
  assert.equal(seal(root, item, ['tests/sealed'], new Date(), null, {}, [pytest]).red[0].fails, 'FAILED tests/sealed/test_a.py::test_entry - assert 1 == 0');
});

test('--red alone on a sealed item adds the proof, keeps the stamp, and a proof.json for the seal still counts', () => {
  const root = project();
  write(root, ITEM());
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\nReal path: none - no port\n');
  write(root, ITEM());
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, ['entry :: cmd :: a check removed :: not ok 1']);
  const was = check(root, item).stamp;
  assert.equal(prove(root, item).ok, true);
  const c = cli(root, '--red', 'denial :: cmd :: a grant removed :: not ok 2', '--red', 'data rule :: cmd :: a limit removed :: not ok 3');
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /added 2 red proofs/);
  assert.equal(check(root, item).stamp, was);
  assert.deepEqual(sealJson(root).red.map((x) => x.kind), ['entry', 'denial', 'data rule']);
  assert.deepEqual(proofProblems(root, item), []);
  assert.equal(sealJson(root).reseals, undefined);
  // Not sealed yet, or a bad proof: nothing is written.
  assert.match(cli(project(), '--red', PROOF).stderr, /not sealed yet/);
  assert.equal(cli(root, '--red', 'entry :: cmd').status, 2);
  assert.equal(sealJson(root).red.length, 3);
  // A reseal keeps the proofs held and adds new ones.
  const again = seal(root, item, ['tests/sealed'], new Date(), 'a wrong expected value', {}, ['denial :: cmd :: x removed :: not ok 4']);
  assert.deepEqual(again.red.map((x) => x.kind), ['entry', 'denial', 'data rule', 'denial']);
});

test('tests-first: a form 2 seal with no red proof does not start a build; a seal with no form is let through as before', () => {
  const root = project();
  write(root, ITEM());
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  const said = canStart(root, item, 'build');
  assert.equal(said.ok, false);
  assert.equal(said.reasons.length, 1);
  assert.equal(said.reasons[0], `the seal holds no red proof: run node factory/tools/seal.mjs ${item} --red "<kind> :: <command> :: <broken copy> :: <failing line>"`);
  assert.equal(cli(root, '--red', PROOF).status, 0);
  assert.equal(canStart(root, item, 'build').ok, true);
  // A seal written before the form: no form field, no red, no reason.
  const old = project();
  write(old, ITEM());
  seal(old, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  const record = sealJson(old);
  delete record.form;
  fs.writeFileSync(path.join(old, item, 'seal.json'), JSON.stringify(record));
  assert.equal(canStart(old, item, 'build').ok, true);
  assert.equal(check(old, item).form, null);
  assert.doesNotMatch(cli(old, '--check').stdout, /red proofs/);
  fs.writeFileSync(path.join(old, item, '3-build.md'), 'built\nReal path: none - no port\n');
  assert.equal(prove(old, item).ok, true);
  assert.equal(canStart(old, item, 'review').ok, true);
});

test('layered: the reason waits for --prove and review, and the build is let start', () => {
  const root = project();
  write(root, ITEM());
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'build-order'), 'layered\n');
  fs.writeFileSync(path.join(root, item, '3-build.md'), 'built\nReal path: none - no port\n');
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  assert.equal(canStart(root, item, 'build').ok, true);
  assert.equal(canStart(root, item, 'tests').ok, true);
  assert.match(canStart(root, item, 'review').reasons[0], /the seal holds no red proof: run node factory\/tools\/seal\.mjs work\/01-sign-in --red/);
  const p = prove(root, item);
  assert.equal(p.ok, false);
  assert.match(p.reasons[0], /holds no red proof/);
  assert.equal(fs.existsSync(proofFile(root, item)), false);
  assert.equal(cli(root, '--red', PROOF).status, 0);
  assert.equal(prove(root, item).ok, true);
  assert.equal(canStart(root, item, 'review').ok, true);
});

test('a reseal that changes a file drops the red proofs; one that changes only the commands keeps them', () => {
  const root = project();
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF, 'denial :: cmd :: x removed :: not ok 2']);
  const kept = seal(root, item, ['tests/sealed'], new Date(), 'the command was wrong', { command: RED });
  assert.deepEqual(kept.red.map((x) => x.kind), ['entry', 'denial']);
  assert.equal(kept.reseals[0].droppedRed, undefined);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(signIn("y"))\n');
  const dropped = seal(root, item, ['tests/sealed'], new Date(), 'a wrong expected value', {});
  assert.equal(dropped.red, undefined);
  assert.equal(dropped.reseals[1].droppedRed, 2);
  const out = cli(root, '--reseal', 'again', 'tests/sealed');
  assert.doesNotMatch(out.stdout, /dropped/);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(signIn("z"))\n');
  cli(root, '--red', PROOF);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(signIn("w"))\n');
  const said = cli(root, '--reseal', 'changed again', 'tests/sealed');
  assert.match(said.stdout, /dropped 1 red proofs.*show the item red again with --red/);
  assert.equal(sealJson(root).red, undefined);
  // Given new ones with the reseal, only those are held.
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'assert(signIn("v"))\n');
  const again = seal(root, item, ['tests/sealed'], new Date(), 'and again', {}, ['data rule :: c :: b :: f']);
  assert.deepEqual(again.red.map((x) => x.kind), ['data rule']);
});

test('state: a form 2 seal with no red proof goes back to the tests in tests-first, and on to the proof in layered; no form is as before', () => {
  const root = project();
  write(root, ITEM());
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  const s1 = state(root, item);
  assert.equal(s1.next, 'tests');
  assert.match(s1.reasons[0], /the seal holds no red proof/);
  cli(root, '--red', PROOF);
  assert.equal(state(root, item).next, 'build');
  const lay = project();
  write(lay, ITEM());
  fs.mkdirSync(path.join(lay, 'factory'));
  fs.writeFileSync(path.join(lay, 'factory', 'build-order'), 'layered\n');
  fs.writeFileSync(path.join(lay, item, '3-build.md'), 'built\nReal path: none - no port\n');
  seal(lay, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  const s2 = state(lay, item);
  assert.equal(s2.next, 'prove');
  assert.match(s2.reasons.join(' '), /holds no red proof/);
  const old = project();
  write(old, ITEM());
  seal(old, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  const rec = sealJson(old);
  delete rec.form;
  fs.writeFileSync(path.join(old, item, 'seal.json'), JSON.stringify(rec));
  assert.deepEqual(state(old, item), { next: 'build', reasons: [] });
});

// Rule cards at seal time: a test that cannot fail is refused.
const CARD = (extra = {}) => ({ decisions: [{ id: 'no-skip', title: 'No skipped tests', status: 'accepted', scope: ['tests/sealed/**'], rule: 'a sealed test is never skipped',
  forbid: [{ pattern: '\\.skip\\(', in: ['**/*.js'], message: 'a skipped test cannot fail' }], ...extra }] });
const withCards = (root, cards) => {
  fs.mkdirSync(path.join(root, 'factory', 'decisions'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'decisions', 'rules.json'), typeof cards === 'string' ? cards : JSON.stringify(cards));
};
const SKIPPED = 'test("a", () => {});\ntest.skip("b", () => {});\n';
const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'seal.mjs');

test('a sealed file with a skip marker is refused at seal time, naming file:line and the card message; nothing is written', () => {
  const root = project();
  withCards(root, CARD());
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), SKIPPED);
  assert.throws(() => seal(root, item, ['tests/sealed']), (e) => e.refused && /tests\/sealed\/a\.test\.js:2 a skipped test cannot fail \(no-skip\)/.test(e.message));
  assert.equal(fs.existsSync(path.join(root, item, 'seal.json')), false);
  const r = spawnSync(process.execPath, [TOOL, item, 'tests/sealed'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /tests\/sealed\/a\.test\.js:2 a skipped test cannot fail/);
  assert.equal(fs.existsSync(path.join(root, item, 'seal.json')), false);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), 'test("a", () => {});\ntest("b", () => {});\n');
  assert.equal(seal(root, item, ['tests/sealed']).form, 2);
});

test('with no rules.json, or no card that matches the sealed files, sealing is as before', () => {
  const root = project();
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), SKIPPED);
  seal(root, item, ['tests/sealed']);
  const other = project();
  withCards(other, CARD({ scope: ['web/**'] }));
  fs.writeFileSync(path.join(other, 'tests', 'sealed', 'a.test.js'), SKIPPED);
  seal(other, item, ['tests/sealed']);
  const proposed = project();
  withCards(proposed, CARD({ status: 'proposed' }));
  fs.writeFileSync(path.join(proposed, 'tests', 'sealed', 'a.test.js'), SKIPPED);
  seal(proposed, item, ['tests/sealed']);
});

test('a rules.json that cannot be read, or holds a bad pattern, stops the seal with an error', () => {
  const root = project();
  withCards(root, CARD({ forbid: [{ pattern: '(unclosed', message: 'x' }] }));
  assert.throws(() => seal(root, item, ['tests/sealed']), (e) => !e.refused && /rules\.json could not be checked, so nothing was sealed/.test(e.message));
  assert.equal(fs.existsSync(path.join(root, item, 'seal.json')), false);
  withCards(root, '{ not json');
  assert.throws(() => seal(root, item, ['tests/sealed']), /could not be checked/);
  const r = spawnSync(process.execPath, [TOOL, item, 'tests/sealed'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('a reseal runs the check too, and --red alone does not', () => {
  const root = project();
  withCards(root, CARD());
  seal(root, item, ['tests/sealed']);
  fs.writeFileSync(path.join(root, 'tests', 'sealed', 'a.test.js'), SKIPPED);
  assert.throws(() => seal(root, item, ['tests/sealed'], new Date(), 'the first test tested nothing'), (e) => e.refused);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, item, 'seal.json'), 'utf8')).reseals, undefined);
  // --red alone seals no files: the held seal is not checked, so a file that changed since is not this check's business.
  const r = spawnSync(process.execPath, [TOOL, item, '--red', PROOF], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /added 1 red proofs/);
  assert.equal(check(root, item).problems.length, 1); // the changed file, as --check says; not this check
});

// The real-path line in the build note: a review does not start without it.
const NOTE = (root, text) => fs.writeFileSync(path.join(root, item, '3-build.md'), text);
const proven = (root) => { seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF]); assert.equal(prove(root, item).ok, true); };

test('a review is refused with no Real path line, or a malformed one, and allowed with a well formed line or none with a reason', () => {
  const root = project();
  write(root, ITEM());
  proven(root);
  const refused = () => canStart(root, item, 'review');
  assert.deepEqual(refused().reasons, ['3-build.md holds no line starting "Real path:": write "Real path: <command> => <its last line>" for each port, or "Real path: none - <reason>" when the item delivers none']);
  NOTE(root, 'built\n');
  assert.match(refused().reasons[0], /holds no line starting "Real path:"/);
  for (const bad of ['Real path: none', 'Real path: none -', 'Real path: curl localhost/x', 'Real path:', '- Real path: => ok', 'Real path: <command> => <its last line>', 'Real path: curl localhost/x => <its last line>', 'Real path: none - <reason>', '**Real path**: <command> => ok']) {
    NOTE(root, `built\n${bad}\n`);
    assert.match(refused().reasons.join(' '), /a real-path line is malformed: ".*"/, bad);
    assert.equal(refused().ok, false, bad);
  }
  for (const good of ['Real path: curl -s localhost:8080/total => {"total":"11.00"}', '- Real path: none - a library with no port', '**Real path:** npm run job => done 3', '* real path: node cli.mjs => ok', '**Real path**: x => y', 'Real path: curl -s localhost/health => </html>', 'Real path: cmd => <ok/>', '- **Real path**: none - a library']) {
    NOTE(root, `built\n${good}\n`);
    assert.deepEqual(realPathProblems(root, item), [], good);
    assert.equal(refused().ok, true, good);
  }
  NOTE(root, 'Real path: a => b\nReal path: none\n');
  assert.match(refused().reasons[0], /malformed: "Real path: none"/);
});

test('state: an item held only by a missing real-path line goes back to the build, in either order; the red-proof routing is as before', () => {
  const tf = project();
  write(tf, ITEM());
  proven(tf);
  const s1 = state(tf, item);
  assert.equal(s1.next, 'build');
  assert.match(s1.reasons[0], /holds no line starting "Real path:"/);
  NOTE(tf, 'built\nReal path: none - no port\n');
  assert.deepEqual(state(tf, item), { next: 'review', reasons: [] });
  const lay = project();
  write(lay, ITEM());
  fs.mkdirSync(path.join(lay, 'factory'));
  fs.writeFileSync(path.join(lay, 'factory', 'build-order'), 'layered\n');
  NOTE(lay, 'built\nReal path: none\n');
  proven(lay);
  const s2 = state(lay, item);
  assert.equal(s2.next, 'build');
  assert.match(s2.reasons[0], /malformed/);
  NOTE(lay, 'built\nReal path: a => b\n');
  assert.equal(state(lay, item).next, 'review');
  // No red proof still routes as before, and no real-path line does not hide it.
  const nr = project();
  write(nr, ITEM());
  seal(nr, item, ['tests/sealed'], new Date(), null, { command: GREEN });
  assert.equal(state(nr, item).next, 'tests');
  assert.equal(canStart(nr, item, 'review').reasons.some((r) => /no red proof/.test(r)), true);
});

// K11: a project may name the machine its full run may run on (factory/full-run-host).
const WROTE = 'node -e "require(\'fs\').writeFileSync(\'whole.ran\', \'yes\')"';
const HOSTS = (root, text) => { fs.mkdirSync(path.join(root, 'factory'), { recursive: true }); fs.writeFileSync(path.join(root, 'factory', 'full-run-host'), text); };
const asHost = (name, fn) => {
  const was = process.env.FACTORY_HOST;
  if (name === undefined) delete process.env.FACTORY_HOST; else process.env.FACTORY_HOST = name;
  try { return fn(); } finally { if (was === undefined) delete process.env.FACTORY_HOST; else process.env.FACTORY_HOST = was; }
};
const heldProject = () => {
  const root = project();
  write(root, ITEM('clear - nothing found'));
  NOTE(root, 'built\nReal path: none - no port\n');
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN, whole: WROTE }, [PROOF]);
  return root;
};
const ran = (root) => fs.existsSync(path.join(root, 'whole.ran'));

test('full-run-host: the names are read without comments and blank lines, and this machine is matched without case or domain; no file means no limit', () => {
  const root = project();
  assert.deepEqual(fullRunHosts(root), []);
  assert.equal(isFullRunHost(root, {}), true);
  HOSTS(root, '\n');
  assert.deepEqual(fullRunHosts(root), []);
  assert.equal(isFullRunHost(root, { FACTORY_HOST: 'anything' }), true);
  HOSTS(root, '# the two machines that hold the data\n\nStudio\r\n  build-pc.corp.example  \n# not this one\n');
  assert.deepEqual(fullRunHosts(root), ['Studio', 'build-pc.corp.example']);
  for (const here of ['studio', 'STUDIO.local', 'Build-PC', 'build-pc.other.net']) assert.equal(isFullRunHost(root, { FACTORY_HOST: here }), true, here);
  for (const here of ['laptop', 'studio2', 'build']) assert.equal(isFullRunHost(root, { FACTORY_HOST: here }), false, here);
  assert.equal(isFullRunHost(root, { FACTORY_HOST: ' ' }), isFullRunHost(root, {}), 'a blank FACTORY_HOST is not set');
});

test('full-run-host: where the file names this machine, in any case or with a domain, the whole command runs', () => {
  for (const [named, here] of [['studio', 'studio'], ['Studio', 'STUDIO'], ['studio', 'studio.local'], ['studio.local', 'Studio']]) {
    const root = heldProject();
    HOSTS(root, `${named}\n`);
    const r = asHost(here, () => prove(root, item));
    assert.equal(r.ok, true, `${named} / ${here}`);
    assert.equal(r.record.whole, 'run');
    assert.equal(r.record.held, undefined);
    assert.equal(ran(root), true);
    assert.deepEqual(r.record.runs.map((x) => x.name), ['sealed', 'whole']);
    assert.equal(asHost(here, () => canStart(root, item, 'release')).ok, true);
  }
});

test('full-run-host: with no file the whole command runs and the proof is as it was', () => {
  const root = heldProject();
  const r = asHost('whatever', () => prove(root, item));
  assert.equal(ran(root), true);
  assert.equal(r.record.whole, 'run');
  assert.equal('held' in r.record, false);
});

test('full-run-host: on another machine the sealed command runs and the whole command is held; review may start, release waits, and a proof on a named machine frees it', () => {
  const root = heldProject();
  HOSTS(root, 'studio\n');
  const r = asHost('laptop', () => prove(root, item));
  assert.equal(r.ok, true);
  assert.equal(ran(root), false, 'the whole command was not started');
  assert.deepEqual(r.record.runs.map((x) => [x.name, x.exitCode]), [['sealed', 0]]);
  assert.equal(r.record.whole, 'held');
  assert.deepEqual(r.record.held, { host: 'laptop', hosts: ['studio'], command: WROTE });
  assert.deepEqual(JSON.parse(fs.readFileSync(proofFile(root, item), 'utf8')).held, r.record.held);
  assert.deepEqual(proofProblems(root, item), []);
  assert.equal(canStart(root, item, 'review').ok, true);
  const release = canStart(root, item, 'release');
  assert.equal(release.ok, false);
  assert.deepEqual(release.reasons, [`the whole run has not run: the proof was made on laptop, and the full run is limited to studio; run on one of them: node factory/tools/gate.mjs ${item} --prove`]);
  assert.deepEqual(state(root, item), { next: 'prove', reasons: release.reasons });
  // The same item, proven again on a named machine: the whole run is done and the release may start.
  const again = asHost('STUDIO.local', () => prove(root, item));
  assert.equal(again.record.whole, 'run');
  assert.equal(ran(root), true);
  assert.equal(canStart(root, item, 'release').ok, true);
  assert.deepEqual(state(root, item), { next: 'release', reasons: [] });
});

test('full-run-host: two names, and the gate prints one line saying where the whole run must be run', () => {
  const root = heldProject();
  HOSTS(root, '# machines\nstudio\n\nbuild-pc\n');
  const gate = (host, ...args) => spawnSync('node', [path.resolve('light/tools/gate.mjs'), item, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, FACTORY_HOST: host } });
  const held = gate('laptop', '--prove');
  assert.equal(held.status, 0, held.stderr);
  assert.equal(held.stdout.split('\n').filter((l) => /limited to/.test(l)).length, 1);
  assert.match(held.stdout, /^the full run is limited to studio, build-pc: not started on laptop; run it there with the same command \(node factory\/tools\/gate\.mjs work\/01-sign-in --prove\)$/m);
  assert.equal(ran(root), false);
  const refused = gate('laptop', '--can-start', 'release');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /release may not start:\n {2}the whole run has not run: the proof was made on laptop, and the full run is limited to studio, build-pc;/);
  assert.equal(gate('laptop', '--can-start', 'review').status, 0);
  assert.equal(gate('build-pc', '--prove').stdout.includes('limited to'), false);
  assert.equal(ran(root), true);
  assert.equal(gate('Build-PC.local', '--can-start', 'release').status, 0);
});

test('full-run-host: a seal that names no whole command is not held on any machine', () => {
  const root = project();
  write(root, ITEM());
  seal(root, item, ['tests/sealed'], new Date(), null, { command: GREEN }, [PROOF]);
  HOSTS(root, 'studio\n');
  const r = asHost('laptop', () => prove(root, item));
  assert.equal(r.record.whole, 'not named in the seal');
  assert.equal('held' in r.record, false);
});
