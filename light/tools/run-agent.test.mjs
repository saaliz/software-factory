// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { cursor, codex, claude, gemini, display, record, runAgent, checkAuth, redact } from './run-agent.mjs';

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
  await runAgent({ cli: 'codex', model: 'm1', cwd, prompt: 'the secret brief', name: 'r', readOnly: true, dryRun: true },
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
  assert.deepEqual(Object.keys(rec), ['name', 'cli', 'model', 'session', 'started', 'finished', 'exit', 'result', 'usage', 'readOnly']);
  assert.equal(rec.exit, 0);
  assert.equal(rec.readOnly, false);
  const lines = fs.readFileSync(path.join(cwd, '.local/factory/usage.jsonl'), 'utf8').trim().split('\n');
  const { result: _answer, ...counted } = rec;
  assert.deepEqual(JSON.parse(lines[0]), counted); // the ledger keeps the counts, never the answer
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
