// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cursor, codex, claude, gemini, opencode, opencodeBin, opencodeModel, ADAPTERS, AUTH, display, record, runAgent, checkAuth, redact, verdictOf, parseArgs } from './run-agent.mjs';

// Real outputs, ids shortened. The claude success and the gemini outputs follow their documented shapes.
const CURSOR_OK = '{"type":"result","subtype":"success","is_error":false,"duration_ms":3133,"result":"OK","session_id":"fa786376","usage":{"inputTokens":8078,"outputTokens":33,"cacheReadTokens":4416,"cacheWriteTokens":0}}';
const CODEX_OK = [
  '{"type":"thread.started","thread_id":"01a22c5d"}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"OK"}}',
  '{"type":"turn.completed","usage":{"input_tokens":23079,"cached_input_tokens":15232,"cache_write_input_tokens":0,"output_tokens":5,"reasoning_output_tokens":0}}',
].join('\n');
const CODEX_ERROR = [
  '{"type":"thread.started","thread_id":"01a22c5c"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Configured service tier `priority` is not advertised as supported for model `gpt-5.1-codex-mini` and will be omitted from requests."}}',
  '{"type":"turn.started"}',
  '{"type":"error","message":"The \'gpt-5.1-codex-mini\' model is not supported when using Codex with a ChatGPT account."}',
  '{"type":"turn.failed","error":{"message":"The \'gpt-5.1-codex-mini\' model is not supported when using Codex with a ChatGPT account."}}',
].join('\n');
const CLAUDE_OK = '{"type":"result","subtype":"success","is_error":false,"result":"OK","session_id":"87afad0a","usage":{"input_tokens":4,"cache_creation_input_tokens":1200,"cache_read_input_tokens":15000,"output_tokens":5}}';
const CLAUDE_ERROR = '{"duration_api_ms":0,"session_id":"87afad0a","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":0},"terminal_reason":"api_error","is_error":true,"num_turns":1,"subtype":"success","result":"Failed to authenticate: OAuth session expired and could not be refreshed","type":"result"}';
const GEMINI_OK = '{"session_id":"g-1","response":"OK","stats":{"models":{"gemini-2.5-flash":{"tokens":{"prompt":9000,"candidates":3,"total":9003,"cached":6000,"thoughts":0,"tool":0}}}}}';
const GEMINI_ERROR = '{"error":{"type":"ApiError","message":"quota exceeded","code":429}}';

const O = { model: 'm1', cwd: '/w', prompt: 'P' };

test('cursor builds its command for write, read-only and resume', () => {
  assert.deepEqual(cursor.command(O).args, ['-p', '--trust', '--model', 'm1', '--output-format', 'json', '--workspace', '/w', '--force', 'P']);
  assert.deepEqual(cursor.command({ ...O, readOnly: true, resume: 's1' }).args, ['-p', '--trust', '--model', 'm1', '--output-format', 'json', '--workspace', '/w', '--resume', 's1', '--sandbox', 'enabled', 'P']);
  assert.equal(cursor.command(O).bin, 'cursor-agent');
});

test('codex builds its command for write, read-only and resume', () => {
  assert.deepEqual(codex.command(O).args, ['exec', '--json', '--skip-git-repo-check', '-m', 'm1', '-C', '/w', '-s', 'workspace-write', 'P']);
  assert.deepEqual(codex.command({ ...O, readOnly: true }).args, ['exec', '--json', '--skip-git-repo-check', '-m', 'm1', '-C', '/w', '-s', 'read-only', 'P']);
  assert.deepEqual(codex.command({ ...O, readOnly: true, resume: 's1' }).args, ['exec', 'resume', '--json', '--skip-git-repo-check', '-m', 'm1', '-c', 'sandbox_mode="read-only"', 's1', 'P']);
});

test('claude builds its command for write, read-only and resume', () => {
  assert.deepEqual(claude.command(O).args, ['-p', '--output-format', 'json', '--model', 'm1', '--permission-mode', 'acceptEdits', 'P']);
  assert.deepEqual(claude.command({ ...O, readOnly: true, resume: 's1' }).args, ['-p', '--output-format', 'json', '--model', 'm1', '--resume', 's1', '--permission-mode', 'plan', 'P']);
});

test('gemini builds its command for write, read-only and resume', () => {
  assert.deepEqual(gemini.command(O).args, ['-p', 'P', '-m', 'm1', '--output-format', 'json', '--approval-mode', 'yolo']);
  assert.deepEqual(gemini.command({ ...O, readOnly: true, resume: 's1' }).args, ['-p', 'P', '-m', 'm1', '--output-format', 'json', '--resume', 's1', '--approval-mode', 'default']);
});

test('each adapter reads its success output into the same shape', () => {
  assert.deepEqual(cursor.parse(CURSOR_OK), { session: 'fa786376', result: 'OK', error: false, usage: { input: 8078, output: 33, cacheRead: 4416, cacheWrite: 0 } });
  // codex counts the cache reads inside its input; they are taken out.
  assert.deepEqual(codex.parse(CODEX_OK), { session: '01a22c5d', result: 'OK', error: false, usage: { input: 7847, output: 5, cacheRead: 15232, cacheWrite: 0 } });
  assert.deepEqual(claude.parse(CLAUDE_OK), { session: '87afad0a', result: 'OK', error: false, usage: { input: 4, output: 5, cacheRead: 15000, cacheWrite: 1200 } });
  assert.deepEqual(gemini.parse(GEMINI_OK), { session: 'g-1', result: 'OK', error: false, usage: { input: 3000, output: 3, cacheRead: 6000, cacheWrite: null } });
});

test('a number the CLI does not give stays null, never 0', () => {
  assert.deepEqual(cursor.parse('{"result":"OK","session_id":"x","usage":{"inputTokens":10}}').usage, { input: 10, output: null, cacheRead: null, cacheWrite: null });
  assert.deepEqual(codex.parse(CODEX_ERROR).usage, { input: null, output: null, cacheRead: null, cacheWrite: null });
  assert.deepEqual(claude.parse('{"result":"OK","session_id":"x"}').usage, { input: null, output: null, cacheRead: null, cacheWrite: null });
  assert.deepEqual(gemini.parse(GEMINI_ERROR).usage, { input: null, output: null, cacheRead: null, cacheWrite: null });
  assert.deepEqual(claude.parse('not json at all').usage, { input: null, output: null, cacheRead: null, cacheWrite: null });
});

test('a CLI error gives a record with exit not 0 and its message kept', () => {
  const base = { name: 'r', model: 'm', started: 'a', finished: 'b', stderr: '' };
  const c = record({ ...base, cli: 'codex', exit: 1, stdout: CODEX_ERROR });
  assert.equal(c.exit, 1);
  assert.match(c.result, /not supported when using Codex/);
  assert.equal(c.session, '01a22c5c');
  // claude says is_error even when it would exit 0: the record still says it failed.
  // That error is a sign-in failure: an auth failure, never a result.
  const k = record({ ...base, cli: 'claude', exit: 0, stdout: CLAUDE_ERROR });
  assert.notEqual(k.exit, 0);
  assert.equal(k.authFailed, true);
  assert.match(k.result, /Failed to authenticate/);
  const g = record({ ...base, cli: 'gemini', exit: 0, stdout: GEMINI_ERROR });
  assert.equal(g.exit, 1);
  assert.equal(g.result, 'quota exceeded');
  // No JSON at all: the text, else stderr, is the result.
  const n = record({ ...base, cli: 'cursor', exit: 2, stdout: '', stderr: 'boom\nsecond line' });
  assert.equal(n.exit, 2);
  assert.equal(n.result, 'boom\nsecond line');
});

test('--dry-run prints the command with <brief> and runs nothing', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const said = [];
  let spawned = false;
  await runAgent({ cli: 'codex', model: 'm1', cwd, prompt: 'the secret brief', name: 'r', readOnly: true, noReview: 'a dry run, no branch', dryRun: true },
    { spawnImpl: () => { spawned = true; }, log: (s) => said.push(s) });
  assert.equal(spawned, false);
  // A Windows path has backslashes, so the printed command quotes it; a POSIX temp path prints bare.
  const shown = /^[\w@%+=:,./-]+$/.test(cwd) ? cwd : `'${cwd}'`;
  assert.deepEqual(said, [`codex exec --json --skip-git-repo-check -m m1 -C ${shown} -s read-only <brief>`]);
  assert.equal(fs.existsSync(path.join(cwd, '.local')), false);
});

test('a run writes its record and a usage line, and removes its running file', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  let runningSeen = null;
  const spawnImpl = (bin, args, opts) => {
    assert.equal(opts.cwd, cwd);
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    setImmediate(() => {
      runningSeen = JSON.parse(fs.readFileSync(path.join(cwd, '.local/factory/runs/r1.running.json'), 'utf8'));
      child.stdout.emit('data', CURSOR_OK);
      child.emit('close', 0);
    });
    return child;
  };
  const times = ['2026-11-30T10:00:00.000Z', '2026-11-30T10:01:00.000Z'];
  const { record: rec, file } = await runAgent({ cli: 'cursor', model: 'm1', cwd, prompt: 'P', name: 'r1' }, { spawnImpl, spawnSyncImpl: () => ({ stdout: '✓ Logged in as someone\n' }), now: () => times.shift() });
  assert.deepEqual(runningSeen, { name: 'r1', cli: 'cursor', model: 'm1', pid: 4242, cwd, started: '2026-11-30T10:00:00.000Z' });
  assert.equal(path.basename(file), 'r1-2026-11-30T10-00-00-000Z.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), rec);
  assert.deepEqual(Object.keys(rec), ['name', 'cli', 'model', 'session', 'started', 'finished', 'exit', 'result', 'usage', 'readOnly', 'report']);
  assert.equal(rec.report.ok, false, 'the answer "OK" is not a report; without --report-form that is kept and not counted');
  assert.equal(rec.exit, 0);
  assert.equal(rec.readOnly, false);
  const lines = fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim().split('\n');
  const { result: _answer, ...counted } = rec;
  assert.deepEqual(JSON.parse(lines[0]), { ...counted, report: { ok: false, problems: rec.report.problems.length, files: rec.report.files } }); // the ledger keeps the counts, never the answer
  assert.equal(fs.existsSync(path.join(cwd, '.local/factory/runs/r1.running.json')), false);
});

test('display quotes what needs it and hides the prompt', () => {
  assert.equal(display({ bin: 'claude', args: ['-p', 'a b', 'PROMPT'] }, 'PROMPT'), "claude -p 'a b' <brief>");
});

test('a signed-out CLI is recorded as an auth failure and never started', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  let spawned = false;
  const { record: rec } = await runAgent({ cli: 'claude', model: 'm', cwd, prompt: 'P', name: 'rv' },
    { spawnImpl: () => { spawned = true; }, spawnSyncImpl: () => ({ stdout: '{"loggedIn": false}' }) });
  assert.equal(spawned, false);
  assert.equal(rec.authFailed, true);
  assert.equal(rec.exit, 3);
  assert.match(rec.result, /^AUTH FAILED: claude CLI not authenticated/);
  assert.equal(rec.usage.output, null);
  assert.ok(!fs.existsSync(path.join(cwd, '.local/factory/usage.jsonl')), 'no tokens were spent, so no usage line');
});

test('an auth error in the output is a failed run, never a result, even with exit 0', () => {
  const rec = record({ name: 'r', cli: 'claude', model: 'm', started: 's', finished: 'f', exit: 0,
    stdout: '{"type":"result","is_error":true,"result":"Failed to authenticate: OAuth session expired and could not be refreshed"}', stderr: '' });
  assert.equal(rec.authFailed, true);
  assert.notEqual(rec.exit, 0);
  assert.match(rec.result, /^AUTH FAILED/);
});

test('checkAuth reads each CLI status, and gemini is not checkable', () => {
  assert.equal(checkAuth('codex', { spawnSyncImpl: () => ({ stdout: 'Logged in using ChatGPT' }) }).ok, true);
  assert.equal(checkAuth('codex', { spawnSyncImpl: () => ({ stdout: 'Not logged in' }) }).ok, false);
  assert.equal(checkAuth('cursor', { spawnSyncImpl: () => ({ stdout: '✓ Logged in as a@b.c' }) }).detail.includes('a@b.c'), false);
  assert.equal(checkAuth('codex', { spawnSyncImpl: () => ({ stdout: 'Logged in as somebody' }) }).detail.includes('somebody'), false);
  assert.equal(checkAuth('gemini').ok, null);
});

test('a sign-in error on stderr fails the run even with exit 0 and usage; a review that discusses auth does not', () => {
  const ok = '{"type":"result","is_error":false,"result":"Finding: the API returns 401 Unauthorized when not authenticated","session_id":"s","usage":{"inputTokens":1,"outputTokens":2,"cacheReadTokens":0,"cacheWriteTokens":0}}';
  const r1 = record({ name: 'r', cli: 'cursor', model: 'm', started: 's', finished: 'f', exit: 0, stdout: ok, stderr: '' });
  assert.equal(r1.exit, 0);
  assert.equal(r1.authFailed, undefined);
  const r2 = record({ name: 'r', cli: 'cursor', model: 'm', started: 's', finished: 'f', exit: 0, stdout: ok, stderr: 'Error: OAuth session expired' });
  assert.equal(r2.authFailed, true);
  assert.notEqual(r2.exit, 0);
});

test('a CLI whose sign-in cannot be checked starts only when allowed, and says so', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  await assert.rejects(runAgent({ cli: 'gemini', model: 'm', cwd, prompt: 'P', name: 'g' }, { spawnImpl: () => { throw new Error('must not start'); } }), /allow-unchecked-auth/);
});

test('stored text is redacted', () => {
  assert.equal(redact('Logged in as alice'), 'Logged in as <account>');
  assert.equal(redact('token ghp_abcdefghijklmnopqrstuvwxyz0123'), 'token <secret>');
  assert.equal(redact('mail a.b@c.io'), 'mail <account>');
});

test('a bare "please sign in" answer with exit 0 and no output tokens is an auth failure', () => {
  const rec = record({ name: 'r', cli: 'cursor', model: 'm', started: 's', finished: 'f', exit: 0, stdout: '{"type":"result","result":"Please sign in"}', stderr: '' });
  assert.equal(rec.authFailed, true);
  assert.notEqual(rec.exit, 0);
});

test('nothing from a status line is kept, results are redacted, and the ledger keeps no answer', async () => {
  assert.equal(checkAuth('codex', { spawnSyncImpl: () => ({ stdout: 'Not logged in {"account":"alice"}' }) }).detail, 'not signed in');
  assert.equal(redact('{"account":"alice","user":"bob"}'), '{"account":"<account>","user":"<account>"}');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const out = '{"type":"result","result":"done, mail me at a.b@c.io","session_id":"s","usage":{"inputTokens":1,"outputTokens":2,"cacheReadTokens":0,"cacheWriteTokens":0}}';
  const spawnImpl = () => { const c = new (EventEmitter)(); c.stdout = new (EventEmitter)(); c.stderr = new (EventEmitter)(); setTimeout(() => { c.stdout.emit('data', out); c.emit('close', 0); }, 1); return c; };
  const { record: rec } = await runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'x' }, { spawnImpl, spawnSyncImpl: () => ({ stdout: 'Logged in as z' }) });
  assert.match(rec.result, /<account>/);
  const line = JSON.parse(fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim());
  assert.equal(line.result, undefined);
  assert.equal(line.usage.output, 2);
});

test('a long answer that mentions signing in is a result, even with no usage field', () => {
  const answer = 'Review: the login screen should show "Please sign in" when the session has ended, and the button text must come from the screen contract. ' .repeat(2);
  const rec = record({ name: 'r', cli: 'claude', model: 'm', started: 's', finished: 'f', exit: 0, stdout: JSON.stringify({ type: 'result', is_error: false, result: answer }), stderr: '' });
  assert.equal(rec.exit, 0);
  assert.equal(rec.authFailed, undefined);
  assert.equal(redact('Logged in as Ann Smith (pro)'), 'Logged in as <account>');
});

const here = path.dirname(fileURLToPath(import.meta.url));
const PLAN = `# Small job (6 Dec 2026)
Size: medium - one ticket. Status: in progress.

## Goal and done
Fix the label; done when the strings check passes.

## Premises (each verified, with the check)
- none

## Requirements checklist (source per line)
- [ ] The label reads Save - requirements.md FR-1

## Owner decisions (asked before dispatch)
none

## Steps (fixed; at most one fix round each)
- [ ] 1. Build - builder - done when green
- [ ] 2. Review - reviewer - done when CLEAR

## Updates
- 2026-12-06: plan written.
`;
const okRun = (answer) => () => {
  const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
  setTimeout(() => { c.stdout.emit('data', JSON.stringify({ type: 'result', result: answer, session_id: 's', usage: { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 } })); c.emit('close', 0); }, 1);
  return c;
};
const signedIn = () => ({ stdout: 'Logged in as z' });

test('the first line of a result is its verdict', () => {
  assert.equal(verdictOf('RESULT: PASS\nthe rest'), 'PASS');
  assert.equal(verdictOf('\n**RESULT: FAIL**\nwhy'), 'FAIL');
  assert.equal(verdictOf('I think it passed\nRESULT: PASS'), null);
  assert.equal(verdictOf(''), null);
});

test('a run for a plan step records its PASS or FAIL from the result file, and a fail blocks the re-brief until the plan changes', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const plan = path.join(cwd, 'plan.md');
  const result = path.join(cwd, 'result.md');
  fs.writeFileSync(plan, PLAN);
  const go = (name, answer, extra = {}) => runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name, plan, step: '1', ...extra }, { spawnImpl: okRun(answer), spawnSyncImpl: signedIn });
  fs.writeFileSync(result, 'RESULT: FAIL\nthe build is red\n');
  const failed = await go('s1', 'done', { result });
  assert.deepEqual(failed.recorded, { step: '1', verdict: 'FAIL', expected: false, resultFile: result });
  assert.match(fs.readFileSync(plan, 'utf8'), /record step 1 FAIL: .*result\.md\n$/);
  assert.equal(failed.record.plan, plan);
  const line = JSON.parse(fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim());
  assert.equal(line.step, '1');
  // The re-brief of the same step is refused with exit 4, and no process starts.
  await assert.rejects(go('s2', 'done', { result }), (e) => e.exitCode === 4 && /step 1 may not start:\n {2}step 1's newest record is an unexpected FAIL/.test(e.message) && /--no-plan/.test(e.message));
  // The next step is not blocked; a plan change unblocks the failed one.
  fs.appendFileSync(plan, '- 2026-12-06: the brief named the wrong path; corrected.\n');
  fs.writeFileSync(result, 'RESULT: PASS\n');
  const passed = await go('s3', 'done', { result });
  assert.equal(passed.recorded.verdict, 'PASS');
  assert.match(fs.readFileSync(plan, 'utf8'), /record step 1 PASS: .*result\.md\n$/);
});

test('with no result file the answer\'s first line is the verdict; a failed run or a missing line records FAIL; a sign-in failure an expected FAIL', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const plan = path.join(cwd, 'plan.md');
  const run = (step, answer, spawnSyncImpl = signedIn) => runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: `n${step}`, plan, step }, { spawnImpl: okRun(answer), spawnSyncImpl });
  fs.writeFileSync(plan, PLAN);
  const pass = await run('1', 'RESULT: PASS\nall green');
  assert.equal(pass.recorded.verdict, 'PASS');
  assert.equal(pass.recorded.resultFile, pass.file); // the run's own record stands in for the result file
  const silent = await run('2', 'all green, I think');
  assert.equal(silent.recorded.verdict, 'FAIL');
  assert.equal(silent.recorded.expected, false);
  fs.writeFileSync(plan, PLAN);
  const out = await run('1', 'x', () => ({ stdout: 'Not logged in' }));
  assert.deepEqual([out.record.authFailed, out.recorded.verdict, out.recorded.expected], [true, 'FAIL', true]);
  assert.match(fs.readFileSync(plan, 'utf8'), /record step 1 FAIL \(expected\)/);
  assert.equal((await run('1', 'RESULT: PASS')).recorded.verdict, 'PASS'); // an expected FAIL never blocks
});

test('a step that is not in the plan is refused before anything runs, and a plan with no step is a usage error', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const plan = path.join(cwd, 'plan.md');
  fs.writeFileSync(plan, PLAN);
  const never = () => { throw new Error('must not start'); };
  await assert.rejects(runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'x', plan, step: '9' }, { spawnImpl: never, spawnSyncImpl: signedIn }), (e) => e.exitCode === 4 && /no step 9 in Steps/.test(e.message));
  await assert.rejects(runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'x', plan }, { spawnImpl: never }), /--plan needs --step/);
  await assert.rejects(runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'x', plan, step: '1', noPlan: 'why' }, { spawnImpl: never }), /not both/);
  assert.equal(fs.existsSync(path.join(cwd, '.local')), false);
});

test('--no-plan runs without a plan and keeps its reason in the record and the ledger; an empty reason is refused', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const r = await runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'np', noPlan: 'a one-off question, no plan exists' }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn });
  assert.equal(r.record.noPlan, 'a one-off question, no plan exists');
  assert.equal(r.recorded, undefined);
  const line = JSON.parse(fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim());
  assert.equal(line.noPlan, 'a one-off question, no plan exists');
  await assert.rejects(runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'np2', noPlan: '  ' }), /says why/);
});

test('the command line refuses a run that names neither a plan step nor a reason (exit 4), and a refused step (exit 4)', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-'));
  const brief = path.join(cwd, 'brief.md');
  const plan = path.join(cwd, 'plan.md');
  fs.writeFileSync(brief, 'P');
  fs.writeFileSync(plan, `${PLAN}- 2026-12-06: record step 1 FAIL: r.md\n`);
  const run = (...a) => spawnSync(process.execPath, [path.join(here, 'run-agent.mjs'), '--cli', 'cursor', '--model', 'm', '--cwd', cwd, '--brief', brief, '--name', 'x', '--dry-run', ...a], { encoding: 'utf8' });
  const bare = run();
  assert.equal(bare.status, 4);
  assert.match(bare.stderr, /no plan step named/);
  const refused = run('--plan', plan, '--step', '1');
  assert.equal(refused.status, 4);
  assert.match(refused.stderr, /unexpected FAIL/);
  assert.equal(run('--plan', plan, '--step', '2').status, 0);
  assert.equal(run('--no-plan', 'a one-off').status, 0);
  assert.equal(run('--no-plan', '').status, 2);
});

function reviewRepo() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-')));
  const sh = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  sh('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(dir, 'README.md'), 'x\n'); sh('add', '-A'); sh('commit', '-q', '-m', 'start');
  for (const [b, p] of [['docs-b', 'docs/b.md'], ['docs-contract', 'docs/contracts/c.md']]) {
    sh('checkout', '-q', '-b', b, 'main'); fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), 'x\n'); sh('add', '-A'); sh('commit', '-q', '-m', b);
  }
  sh('checkout', '-q', 'main');
  return dir;
}

test('a review run is recorded as kind review with its branch and change kind; the third docs review is refused (exit 4) and a contracts branch is not capped', async () => {
  const cwd = reviewRepo();
  const go = (name, branch, extra = {}) => runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name, noPlan: 'a review outside any plan', reviewOf: branch, readOnly: true, ...extra }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn });
  const first = await go('rv1', 'docs-b');
  assert.deepEqual([first.record.kind, first.record.reviewOf, first.record.changeKind], ['review', 'docs-b', 'docs']);
  await go('rv2', 'docs-b');
  const ledger = () => fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(ledger().map((l) => [l.kind, l.reviewOf, l.changeKind]), [['review', 'docs-b', 'docs'], ['review', 'docs-b', 'docs']]);
  await assert.rejects(go('rv3', 'docs-b'), (e) => e.exitCode === 4 && /docs branch .* with 2 earlier review records/.test(e.message));
  assert.equal(ledger().length, 2, 'the refused run left no line');
  // The owner's words let it through, and the ledger keeps them.
  const third = await go('rv3', 'docs-b', { ownerOverride: 'OR-2026-12-06-THIRD-ROUND' });
  assert.equal(third.record.ownerOverride, 'OR-2026-12-06-THIRD-ROUND');
  assert.equal(ledger().at(-1).ownerOverride, 'OR-2026-12-06-THIRD-ROUND');
  // A branch that touches contracts is code: never capped.
  for (const n of ['c1', 'c2', 'c3']) assert.equal((await go(n, 'docs-contract')).record.changeKind, 'code');
  // Without --review-of the record is the plain one, and the review flags alone are refused.
  const plain = await runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'p', noPlan: 'x' }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn });
  assert.equal(plain.record.kind, undefined);
  await assert.rejects(runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'p', noPlan: 'x', ownerOverride: 'OR-1' }), /belong to --review-of/);
});

test('a review run from a folder reached by another name writes its line once', async () => {
  const dir = reviewRepo();
  const cwd = `${dir}-link`;
  fs.symlinkSync(dir, cwd, 'junction');
  await runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: 'rv1', noPlan: 'a review outside any plan', reviewOf: 'docs-b', readOnly: true }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn });
  fs.rmSync(cwd, { force: true });
  assert.equal(fs.readFileSync(path.join(dir, '.local/factory/usage.jsonl'), 'utf8').trim().split('\n').length, 1);
});

test('the command line refuses a third docs review with exit 4 and names --owner-override', () => {
  const cwd = reviewRepo();
  fs.mkdirSync(path.join(cwd, '.local/factory'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.local/factory/usage.jsonl'), `${JSON.stringify({ kind: 'review', reviewOf: 'docs-b' })}\n${JSON.stringify({ kind: 'review', reviewOf: 'docs-b' })}\n`);
  fs.writeFileSync(path.join(cwd, 'brief.md'), 'P');
  const run = (...a) => spawnSync(process.execPath, [path.join(here, 'run-agent.mjs'), '--cli', 'cursor', '--model', 'm', '--cwd', cwd, '--brief', path.join(cwd, 'brief.md'), '--name', 'x', '--no-plan', 'review', '--dry-run', ...a], { encoding: 'utf8' });
  const refused = run('--review-of', 'docs-b');
  assert.equal(refused.status, 4);
  assert.match(refused.stderr, /--owner-override <record>/);
  assert.equal(run('--review-of', 'docs-b', '--owner-override', 'OR-2026-12-06-X').status, 0);
  assert.equal(run('--review-of', 'docs-contract').status, 0);
  assert.equal(run('--review-of', 'no-such-branch').status, 2);
});

test('F9: a read-only run names the branch it reviews or says it is not a review; the reason is kept', async () => {
  const cwd = reviewRepo();
  const base = { cli: 'cursor', model: 'm', cwd, prompt: 'P', noPlan: 'x', readOnly: true };
  const run = (name, extra) => runAgent({ ...base, name, ...extra }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn });
  await assert.rejects(run('ro1', {}), (e) => e.exitCode === 4 && /--review-of <branch>, or --no-review/.test(e.message));
  await assert.rejects(run('ro2', { reviewOf: 'docs-b', noReview: 'both' }), /not both/);
  await assert.rejects(run('ro3', { noReview: '  ' }), /--no-review says why/);
  const ok = await run('ro4', { noReview: 'a read of the logs' });
  assert.equal(ok.record.noReview, 'a read of the logs');
  assert.equal(ok.record.kind, undefined, 'not counted as a review');
  // a run that is not read-only needs neither
  assert.equal((await runAgent({ ...base, readOnly: false, name: 'rw' }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn })).record.noReview, undefined);
  const brief = path.join(cwd, 'brief.md'); fs.writeFileSync(brief, 'P');
  const cli = (...a) => spawnSync(process.execPath, [path.join(here, 'run-agent.mjs'), '--cli', 'cursor', '--model', 'm', '--cwd', cwd, '--brief', brief, '--name', 'x', '--no-plan', 'r', '--read-only', '--dry-run', ...a], { encoding: 'utf8' });
  assert.equal(cli().status, 4);
  assert.match(cli().stderr, /--no-review/);
  assert.equal(cli('--no-review', 'not a branch review').status, 0);
  assert.equal(cli('--review-of', 'docs-b').status, 0);
});

test('F9: reviews are counted by branch whatever the spelling, and from one ledger shared by the worktrees', async () => {
  const cwd = reviewRepo();
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git('worktree', 'add', '-q', '-b', 'wt-a', path.join(cwd, '..', `${path.basename(cwd)}-a`), 'main');
  git('worktree', 'add', '-q', '-b', 'wt-b', path.join(cwd, '..', `${path.basename(cwd)}-b`), 'main');
  const wtA = fs.realpathSync.native(path.join(cwd, '..', `${path.basename(cwd)}-a`));
  const wtB = fs.realpathSync.native(path.join(cwd, '..', `${path.basename(cwd)}-b`));
  const go = (where, name, branch) => runAgent({ cli: 'cursor', model: 'm', cwd: where, prompt: 'P', name, noPlan: 'r', reviewOf: branch, readOnly: true }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn });
  await go(wtA, 'a1', 'docs-b');
  await go(wtB, 'b1', 'refs/heads/docs-b'); // another worktree, another spelling: still the second review
  const shared = path.join(cwd, '.local/factory/usage.jsonl');
  assert.equal(fs.readFileSync(shared, 'utf8').trim().split('\n').length, 2, 'both runs are in the project ledger');
  assert.equal(JSON.parse(fs.readFileSync(shared, 'utf8').trim().split('\n')[1]).reviewOf, 'docs-b', 'the spelling is normalised in the record');
  await assert.rejects(go(wtA, 'a2', 'docs-b'), (e) => e.exitCode === 4 && /with 2 earlier review records/.test(e.message));
  await assert.rejects(go(cwd, 'm2', 'docs-b'), (e) => e.exitCode === 4);
  // an explicit --ledger is the one counted
  const other = path.join(cwd, 'other.jsonl');
  fs.writeFileSync(other, `${JSON.stringify({ kind: 'review', reviewOf: 'docs-b' })}\n${JSON.stringify({ kind: 'review', reviewOf: 'docs-b' })}\n`);
  await assert.rejects(runAgent({ cli: 'cursor', model: 'm', cwd: wtA, prompt: 'P', name: 'l1', noPlan: 'r', reviewOf: 'docs-b', readOnly: true, ledger: other }, { spawnImpl: okRun('ok'), spawnSyncImpl: signedIn }), (e) => e.exitCode === 4);
});

// The opencode adapter: OpenCode on OpenRouter.
const events = [
  { type: 'step_start', sessionID: 'ses_1', part: {} },
  { type: 'text', sessionID: 'ses_1', part: { messageID: 'msg_1', text: 'Reading the brief.' } },
  { type: 'step_finish', sessionID: 'ses_1', part: { tokens: { total: 130, input: 100, output: 10, reasoning: 5, cache: { read: 10, write: 5 } }, cost: 0.25 } },
  { type: 'text', sessionID: 'ses_1', part: { messageID: 'msg_2', text: 'RESULT: PASS' } },
  { type: 'text', sessionID: 'ses_1', part: { messageID: 'msg_2', text: 'Fixed the guard.' } },
  { type: 'step_finish', sessionID: 'ses_1', part: { tokens: { total: 30, input: 20, output: 10, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0.5 } },
].map((e) => JSON.stringify(e)).join('\n');

test('opencode is a CLI the runner knows, with a sign-in check that reads the OpenRouter key', () => {
  assert.equal(ADAPTERS.opencode, opencode);
  assert.equal(AUTH.opencode.ok('Environment\n  OpenRouter OPENROUTER_API_KEY\n1 environment variable'), true);
  assert.equal(AUTH.opencode.ok('0 credentials\n0 environment variables'), false);
});

test('a model name is read under openrouter/, a bare one as OpenAI on OpenRouter', () => {
  assert.equal(opencodeModel('gpt-x'), 'openrouter/openai/gpt-x');
  assert.equal(opencodeModel('vendor/model-z'), 'openrouter/vendor/model-z');
  assert.equal(opencodeModel('openrouter/vendor/model-z'), 'openrouter/vendor/model-z');
});

test('the command runs the exe directly, the brief as one argument; read-only uses the plan agent; resume by session', () => {
  const env = { APPDATA: 'D:/roaming' };
  assert.match(opencodeBin({ platform: 'win32', env, exists: () => true }), /opencode-ai[\\/]bin[\\/]opencode\.exe$/);
  assert.equal(opencodeBin({ platform: 'win32', env, exists: () => false }), 'opencode');
  assert.equal(opencodeBin({ env: { OPENCODE_BIN: '/opt/oc' } }), '/opt/oc');
  const brief = '# Fix\nUse "a" & del x %PATH%';
  const write = opencode.command({ model: 'gpt-x', cwd: '/work/wt/a', prompt: brief });
  assert.deepEqual(write.args, ['run', brief, '--format', 'json', '--model', 'openrouter/openai/gpt-x', '--dir', '/work/wt/a']);
  const read = opencode.command({ model: 'gpt-y', cwd: '/work/wt/a', prompt: brief, readOnly: true, resume: 'ses_1' });
  assert.deepEqual(read.args.slice(-4), ['--agent', 'plan', '--session', 'ses_1']);
});

test('the record takes the last message, tokens with reasoning in output, and the cost in dollars', () => {
  const rec = record({ name: 'n', cli: 'opencode', model: 'm', started: 's', finished: 'f', exit: 0, stdout: events, stderr: '' });
  assert.equal(rec.session, 'ses_1');
  assert.equal(rec.result, 'RESULT: PASS\nFixed the guard.');
  assert.deepEqual(rec.usage, { input: 120, output: 25, cacheRead: 10, cacheWrite: 5 });
  assert.equal(rec.cost, 0.75);
  assert.equal(rec.exit, 0);
});

test('an error event fails the run, and an expired key is a sign-in failure', () => {
  const failed = record({ name: 'n', cli: 'opencode', model: 'm', started: 's', finished: 'f', exit: 0, stderr: '',
    stdout: JSON.stringify({ type: 'error', sessionID: 'ses_1', error: { name: 'APIError', data: { message: 'Key limit exceeded (total limit)' } } }) });
  assert.equal(failed.exit, 1);
  assert.equal(failed.result, 'Key limit exceeded (total limit)');
  const expired = record({ name: 'n', cli: 'opencode', model: 'm', started: 's', finished: 'f', exit: 1, stdout: '', stderr: 'Error: API key expired.' });
  assert.equal(expired.authFailed, true);
  assert.equal('cost' in record({ name: 'n', cli: 'claude', model: 'm', started: 's', finished: 'f', exit: 0, stdout: '{"result":"ok","usage":{}}', stderr: '' }), false);
});


// ---- the report form ----
const REPORT = (changed = 'none', result = 'PASS the step is done') => [`RESULT: ${result}`, 'SKILLS: none', 'RAN: none', `CHANGED: ${changed}`, 'NOT DONE: nothing', 'QUESTIONS: none'].join('\n');
const gitRepo = () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'run-agent-report-'));
  const g = (...a) => assert.equal(spawnSync('git', a, { cwd, encoding: 'utf8' }).status, 0, a.join(' '));
  g('init', '-q'); g('config', 'user.email', 't@example.com'); g('config', 'user.name', 't');
  fs.writeFileSync(path.join(cwd, '.gitignore'), '.local/\n'); fs.writeFileSync(path.join(cwd, 'a.txt'), '1\n');
  g('add', '-A'); g('commit', '-q', '-m', 'first');
  return cwd;
};
// A run that writes a file while it runs, then answers.
const writingRun = (cwd, file, answer) => () => {
  const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
  setTimeout(() => { if (file) fs.writeFileSync(path.join(cwd, file), 'changed\n'); c.stdout.emit('data', JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: answer, session_id: 's', usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } })); c.emit('close', 0); }, 1);
  return c;
};

test('a run keeps what its report gets wrong: the form, and CHANGED against the files that changed while it ran', async () => {
  const cwd = gitRepo();
  const go = (name, file, answer, extra = {}) => runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name, noPlan: 'a test', ...extra }, { spawnImpl: writingRun(cwd, file, answer), spawnSyncImpl: signedIn });
  const good = await go('good', 'b.txt', REPORT('b.txt'));
  assert.deepEqual(good.record.report, { ok: true, problems: [], files: '1 changed' });
  const silent = await go('silent', 'c.txt', REPORT('none'));
  assert.match(silent.record.report.problems.join(), /does not name 1 file that changed: c\.txt/);
  const invented = await go('invented', null, REPORT('src/never.js'));
  assert.match(invented.record.report.problems.join(), /names src\/never\.js, which did not change/);
  const reader = await go('reader', 'd.txt', REPORT('none'), { readOnly: true, noReview: 'a test' });
  assert.match(reader.record.report.problems.join(), /was to change nothing, and these changed: d\.txt/);
  const ledger = fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(ledger.map((l) => l.report.ok), [true, false, false, false], 'the ledger counts reports in the form');
  assert.deepEqual(ledger.map((l) => l.report.problems), [0, 1, 1, 1], 'and how many problems each had, never their words, which quote the answer');
  assert.doesNotMatch(JSON.stringify(ledger), /never\.js|c\.txt|d\.txt/);
});

test('--report-form makes the report count: a step whose answer is not in the form records FAIL, and one in the form PASS', async () => {
  const cwd = gitRepo();
  const plan = path.join(cwd, 'plan.md');
  fs.writeFileSync(plan, PLAN);
  const go = (step, answer, extra = {}) => runAgent({ cli: 'cursor', model: 'm', cwd, prompt: 'P', name: `s${step}`, plan, step, ...extra }, { spawnImpl: writingRun(cwd, null, answer), spawnSyncImpl: signedIn });
  assert.equal((await go('1', 'RESULT: PASS done')).recorded.verdict, 'PASS', 'not counted without the flag');
  assert.equal((await go('2', 'RESULT: PASS done', { reportForm: true })).recorded.verdict, 'FAIL');
  assert.equal(parseArgs(['--report-form', '--cli', 'x']).reportForm, true);
});
