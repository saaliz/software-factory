// node --test harness/plugin/hooks/guard-hosts.test.mjs
// The hook calls below are in the form each agent's own documentation gives (read 21 December 2026). Cursor's (Read, Write, Shell) also match
// what its terminal agent sent in a live run that day; Codex's and Gemini's were not captured from a live run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, checkCall } from './guard.mjs';
import { HOSTS, HOOK_FILES, readCall, patchPaths, denyReply, allowReply, noteReply, wire, isWired, install } from './guard-hosts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-guard-hosts-'));
const config = { mainBranch: 'main', work: 'work', ciPattern: 'scripts/ci\\.mjs', forbiddenPaths: ['private'], largeContextTokens: 1000, hooks: {} };

function project() {
  const root = fresh();
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'harness.json'), JSON.stringify(config));
  const item = path.join(root, 'work', '01-sign-in');
  fs.mkdirSync(item, { recursive: true });
  fs.writeFileSync(path.join(item, 'seal.json'), JSON.stringify({ roots: ['tests/sealed'], files: { 'tests/other.test.js': 'y' } }));
  return root;
}
const ctxOf = (root, extra = {}) => () => ({ root, config, env: {}, branch: () => 'feature', readClaim: () => null, ...extra });
const PATCH = '*** Begin Patch\n*** Update File: src/sign-in.js\n@@\n-a\n+b\n*** Add File: tests/sealed/new.test.js\n+x\n*** End Patch\n';

// One sealed-file change, as each agent sends it.
const sealedEdit = (root) => ({
  codex: { session_id: 's1', cwd: root, hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: PATCH } },
  cursor: { conversation_id: 's1', session_id: 's1', hook_event_name: 'preToolUse', workspace_roots: [root], tool_name: 'Write', tool_input: { file_path: path.join(root, 'tests', 'other.test.js'), content: 'x' } },
  gemini: { session_id: 's1', cwd: root, hook_event_name: 'BeforeTool', tool_name: 'replace', tool_input: { file_path: path.join(root, 'tests', 'other.test.js'), old_string: 'a', new_string: 'b' } },
  any: { cwd: root, tool_name: 'write', tool_input: { path: 'tests/sealed/a.test.js' } },
});
// One push to the main branch, as each agent sends it.
const mainPush = (root) => ({
  codex: { session_id: 's1', cwd: root, tool_name: 'Bash', tool_input: { command: 'git push origin main' } },
  cursor: { conversation_id: 's1', session_id: 's1', hook_event_name: 'preToolUse', workspace_roots: [root], cwd: root, tool_name: 'Shell', tool_input: { command: 'git push origin main', cwd: root, timeout: 30000 } },
  gemini: { session_id: 's1', cwd: root, tool_name: 'run_shell_command', tool_input: { command: 'git push origin main', dir_path: '.' } },
  any: { sessionId: 's1', workspaceRoot: root, toolName: 'shell', toolInput: { command: 'git push origin main' } },
});
const denied = (host, reply) => {
  if (host === 'codex') return JSON.parse(reply.stdout).hookSpecificOutput.permissionDecision === 'deny' && reply.code === 0;
  if (host === 'gemini') return JSON.parse(reply.stdout).decision === 'deny' && reply.code === 0;
  if (host === 'cursor') { const o = JSON.parse(reply.stdout); return o.permission === 'deny' && o.decision === 'deny' && reply.code === 2 && Boolean(reply.stderr); }
  return reply.code === 2 && Boolean(reply.stderr) && !reply.stdout;
};

test('a patch names its files; a call is read from its field names, whichever agent sent it', () => {
  assert.deepEqual(patchPaths(PATCH), ['src/sign-in.js', 'tests/sealed/new.test.js']);
  assert.deepEqual(patchPaths('*** Update File: a.js\n*** Move to: b.js\n'), ['a.js', 'b.js']);
  const codex = readCall({ session_id: 's', cwd: '/p', tool_name: 'apply_patch', tool_input: { command: PATCH } });
  assert.deepEqual(codex.calls.map((c) => [c.tool_name, c.tool_input.file_path, c.cwd, c.session_id]), [['Edit', 'src/sign-in.js', '/p', 's'], ['Edit', 'tests/sealed/new.test.js', '/p', 's']]);
  const shell = readCall({ conversation_id: 'c', workspace_roots: ['/p'], tool_name: 'Shell', tool_input: { command: 'ls', cwd: '/p/sub', timeout: 30000 } }).calls;
  // The command's own folder is made whole against the session's, as the operating system writes it.
  assert.deepEqual(shell, [{ session_id: 'c', transcript_path: undefined, cwd: path.resolve('/p', '/p/sub'), tool_name: 'Bash', tool_input: { command: 'ls' } }]);
  const camel = readCall({ sessionId: 'g', workspaceRoot: '/p', transcriptPath: '/t', toolName: 'Edit', toolInput: { file_path: 'a.js' } });
  assert.deepEqual([camel.base.session_id, camel.base.cwd, camel.base.transcript_path, camel.calls[0].tool_input.file_path], ['g', '/p', '/t', 'a.js']);
  // A patch sent through the shell is read as the file changes it makes, as well as the command.
  assert.deepEqual(readCall({ cwd: '/p', tool_name: 'Bash', tool_input: { command: `apply_patch <<'EOF'\n${PATCH}EOF` } }).calls.map((c) => c.tool_name), ['Bash', 'Edit', 'Edit']);
  assert.deepEqual(readCall({ cwd: '/p', tool_name: 'exec_command', tool_input: { command: ['git', 'status'] } }).calls[0].tool_input, { command: 'git status' });
  // A read, or a tool the reading does not know, keeps its paths, so a forbidden path is still seen.
  assert.deepEqual(readCall({ cwd: '/p', tool_name: 'read_file', tool_input: { file_path: 'private/keys' } }).calls[0].tool_input.file_path, 'private/keys');
  assert.deepEqual(readCall({ cwd: '/p', tool_name: 'mcp__files__list', tool_input: { path: 'private' } }).calls[0].tool_input.path, 'private');
  // Nothing to read: no call, and nothing is refused.
  assert.deepEqual(readCall({ cwd: '/p', tool_name: 'Write', tool_input: { contents: 'x' } }).calls, []);
  assert.deepEqual(readCall({ cwd: '/p', tool_name: 'update_plan', tool_input: { plan: [] } }).calls, []);
  assert.deepEqual(readCall().calls, []);
});

test('every agent: a sealed file is not changed, a forbidden path is not read, and only the super pushes to main', () => {
  const root = project();
  for (const host of ['codex', 'cursor', 'gemini', 'any']) {
    assert.ok(denied(host, run('pre', host, sealedEdit(root)[host], ctxOf(root))), `${host}: sealed`);
    assert.ok(denied(host, run('pre', host, mainPush(root)[host], ctxOf(root))), `${host}: main`);
    assert.ok(denied(host, run('pre', host, { cwd: root, tool_name: 'read_file', tool_input: { file_path: 'private/keys.txt' } }, ctxOf(root))), `${host}: forbidden`);
    assert.ok(denied(host, run('pre', host, { cwd: root, tool_name: 'Shell', tool_input: { command: 'node scripts/ci.mjs' } }, ctxOf(root))), `${host}: ci`);
    // The same push from the session that holds the super's claim goes on, and so does an ordinary edit.
    assert.deepEqual(run('pre', host, mainPush(root)[host], ctxOf(root, { readClaim: () => ({ session: 's1' }) })), allowReply(host), `${host}: super`);
    assert.deepEqual(run('pre', host, { cwd: root, tool_name: 'Write', tool_input: { file_path: 'src/sign-in.js' } }, ctxOf(root)), allowReply(host), `${host}: edit`);
  }
  // A guard switched off refuses nothing, on any agent.
  const off = ctxOf(root, { env: { FACTORY_HOOK_SEALED: 'off' } });
  assert.deepEqual(run('pre', 'codex', sealedEdit(root).codex, off), allowReply('codex'));
});

test('each agent gets the answer in its own form', () => {
  assert.deepEqual(JSON.parse(denyReply('codex', 'no').stdout), { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'no' } });
  assert.deepEqual(denyReply('claude', 'no'), denyReply('codex', 'no'));
  assert.deepEqual(JSON.parse(denyReply('gemini', 'no').stdout), { decision: 'deny', reason: 'no' });
  assert.deepEqual(JSON.parse(denyReply('cursor', 'no').stdout), { permission: 'deny', user_message: 'no', agent_message: 'no', decision: 'deny', reason: 'no' });
  assert.deepEqual(denyReply('any', 'no'), { stderr: 'no', code: 2 });
  assert.deepEqual(JSON.parse(allowReply('cursor').stdout), { permission: 'allow' });
  for (const host of ['claude', 'codex', 'gemini', 'any']) assert.deepEqual(allowReply(host), { code: 0 });
  assert.equal(JSON.parse(noteReply('codex', 'big').stdout).hookSpecificOutput.additionalContext, 'big');
  assert.equal(JSON.parse(noteReply('gemini', 'big').stdout).hookSpecificOutput.hookEventName, 'AfterTool');
  assert.deepEqual(JSON.parse(noteReply('cursor', 'big').stdout), { additional_context: 'big' });
  assert.equal(noteReply('any', 'big').stdout, 'big\n');
  for (const host of HOSTS) assert.equal(noteReply(host, 'big').code, 0);
});

test('the large-context warning reads a Codex session log; an agent whose log is not read gets no warning', () => {
  const root = project();
  const dir = fresh();
  const log = path.join(dir, 'rollout.jsonl');
  const line = (input) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 99999 }, last_token_usage: { input_tokens: input, cached_input_tokens: input - 10 } } } });
  fs.writeFileSync(log, `${line(200)}\n${line(2500)}\n`);
  const ctx = ctxOf(root, { stateDir: path.join(dir, 'state') });
  const r = run('post', 'codex', { session_id: 'c1', cwd: root, transcript_path: log, tool_name: 'Bash', tool_input: { command: 'ls' } }, ctx);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /about 2,500 tokens/);
  assert.deepEqual(run('post', 'codex', { session_id: 'c1', cwd: root, transcript_path: log }, ctx), { code: 0 }); // once per step
  const other = path.join(dir, 'other.jsonl');
  fs.writeFileSync(other, '{"role":"assistant","text":"hello"}\n');
  assert.deepEqual(run('post', 'cursor', { conversation_id: 'c2', workspace_roots: [root], transcript_path: other }, ctx), { code: 0 });
});

test('run as a hook by each agent, and as a plain check by anything else', () => {
  const root = project();
  const hook = (host, input, phase = 'pre') => spawnSync(process.execPath, [path.join(here, 'guard.mjs'), phase, '--host', host], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', cwd: root });
  for (const host of ['codex', 'cursor', 'gemini', 'any']) {
    const r = hook(host, sealedEdit(root)[host]);
    assert.ok(denied(host, { stdout: r.stdout, stderr: r.stderr.trim(), code: r.status }), `${host}: ${r.stdout}${r.stderr}`);
    const ok = hook(host, { cwd: root, tool_name: 'Write', tool_input: { file_path: 'src/a.js' } });
    assert.deepEqual([ok.status, ok.stdout], [0, allowReply(host).stdout ?? ''], host);
  }
  // A project with no harness.json is left alone; so is a call the script cannot read, in the form the agent takes as "go on".
  assert.deepEqual([hook('codex', sealedEdit(fresh()).codex).status, hook('codex', sealedEdit(fresh()).codex).stdout], [0, '']);
  const broken = hook('cursor', '{not json');
  assert.deepEqual([broken.status, JSON.parse(broken.stdout)], [0, { permission: 'allow' }]);
  assert.match(broken.stderr, /factory harness guard/);
  const unknown = spawnSync(process.execPath, [path.join(here, 'guard.mjs'), 'pre', '--host', 'nobody'], { input: JSON.stringify(sealedEdit(root).codex), encoding: 'utf8' });
  assert.deepEqual([unknown.status, unknown.stdout], [0, '']);
  assert.match(unknown.stderr, /--host nobody is not known/);

  const check = (...args) => spawnSync(process.execPath, [path.join(here, 'guard.mjs'), 'check', ...args], { encoding: 'utf8', cwd: root });
  let r = check('--command', 'git push origin main');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /only the super orchestrator/);
  assert.equal(check('--write', 'tests/other.test.js').status, 2);
  assert.equal(check('--read', 'private/keys.txt').status, 2);
  assert.equal(check('--write', 'src/a.js').status, 0);
  assert.equal(check('--read', 'tests/other.test.js').status, 0); // a sealed test may be read
  assert.equal(check('--command', 'git status', '--cwd', root).status, 0);
  r = check();
  assert.equal(r.status, 64);
  assert.match(r.stderr, /usage: guard\.mjs check/);
  assert.deepEqual(checkCall(['--write', 'a.js', '--session', 's9'], '/p'), { cwd: '/p', session_id: 's9', tool_name: 'Edit', tool_input: { file_path: 'a.js' } });
});

test("the guards go into each agent's hook file beside what is there, once, and come out again", () => {
  for (const host of Object.keys(HOOK_FILES)) {
    const fresh1 = wire(host, undefined);
    assert.ok(isWired(host, fresh1), host);
    assert.deepEqual(wire(host, fresh1), fresh1, `${host}: a second install changes nothing`);
    assert.ok(!isWired(host, wire(host, fresh1, { remove: true })), host);
    assert.ok(JSON.stringify(fresh1).includes(`pre --host ${host}`) && JSON.stringify(fresh1).includes(`post --host ${host}`), host);
  }
  assert.deepEqual(Object.keys(wire('cursor', undefined)), ['version', 'hooks']);
  assert.equal(wire('cursor', { version: 2, hooks: {} }).version, 2);
  assert.equal(wire('codex', undefined).hooks.PreToolUse[0].hooks[0].timeout, 10); // seconds
  assert.equal(wire('gemini', undefined).hooks.BeforeTool[0].hooks[0].timeout, 10000); // milliseconds
  assert.throws(() => wire('nobody', undefined), /no hook file is known/);

  // The project's own hooks and settings stay, in their place.
  const theirs = { theme: 'dark', hooks: { BeforeTool: [{ matcher: 'write_file', hooks: [{ name: 'format', type: 'command', command: 'fmt.sh' }] }], SessionStart: [{ hooks: [{ type: 'command', command: 'hello.sh' }] }] } };
  const both = wire('gemini', theirs);
  assert.equal(both.theme, 'dark');
  assert.deepEqual(both.hooks.SessionStart, theirs.hooks.SessionStart);
  assert.deepEqual(both.hooks.BeforeTool[0], theirs.hooks.BeforeTool[0]);
  assert.equal(both.hooks.BeforeTool.length, 2);
  assert.deepEqual(wire('gemini', both, { remove: true }), theirs);
  assert.deepEqual(theirs.hooks.BeforeTool.length, 1, 'the object passed in is not changed');

  const root = fresh();
  fs.mkdirSync(path.join(root, '.cursor'));
  fs.writeFileSync(path.join(root, '.cursor', 'hooks.json'), JSON.stringify({ version: 1, hooks: { afterFileEdit: [{ command: '.cursor/hooks/format.sh' }] } }));
  assert.deepEqual(install(root, ['codex', 'cursor']).map((r) => [r.host, r.file, r.changed]), [['codex', '.codex/hooks.json', true], ['cursor', '.cursor/hooks.json', true]]);
  assert.deepEqual(install(root, ['codex', 'cursor']).map((r) => r.changed), [false, false]);
  const cursor = JSON.parse(fs.readFileSync(path.join(root, '.cursor', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(cursor.hooks), ['afterFileEdit', 'preToolUse', 'postToolUse']);
  assert.deepEqual(install(root, ['cursor', 'gemini'], { remove: true }).map((r) => r.changed), [true, false]);
  assert.ok(!fs.existsSync(path.join(root, '.gemini')), 'removing from an agent with no hook file writes none');
  // A hook file that cannot be read is left as it is.
  fs.writeFileSync(path.join(root, '.codex', 'hooks.json'), '{broken');
  assert.throws(() => install(root, ['codex']), /left as it is/);
  assert.equal(fs.readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8'), '{broken');
});

test('the installer runs from the project, names the trust step, and refuses where the guard script is not installed', () => {
  const script = path.join(here, 'guard-hosts.mjs');
  const root = fresh();
  const cli = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: root });
  let r = cli('install', 'codex');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /factory\/tools\/guard\.mjs is not here/);
  fs.mkdirSync(path.join(root, 'factory', 'tools'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'tools', 'guard.mjs'), '');
  r = cli('install', 'codex', 'cursor');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /codex: \.codex\/hooks\.json now holds the guards\n {2}Codex runs a project hook only after it is reviewed and trusted/);
  assert.match(cli('status').stdout, /codex: the guards are in \.codex\/hooks\.json\ncursor: the guards are in \.cursor\/hooks\.json\ngemini: not in \.gemini\/settings\.json/);
  assert.match(cli('remove', 'codex').stdout, /no longer holds the guards/);
  assert.equal(cli('install').status, 2);
  assert.equal(cli('install', 'nobody').status, 2);
});

test('claude: a project without the plugin gets the guards in .claude/settings.json, its own hooks kept; --post-only adds the one after each call', async () => {
  const { wire, wiredPhases, isWired } = await import('./guard-hosts.mjs');
  const own = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'python3 mine.py' }] }], PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'python3 after.py' }] }] }, enabledPlugins: { x: false } };
  const post = wire('claude', own, { postOnly: true });
  assert.deepEqual(post.hooks.PreToolUse, own.hooks.PreToolUse, 'nothing is added before a call');
  assert.deepEqual(post.hooks.PostToolUse[1], { matcher: '*', hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/factory/tools/guard.mjs" post --host claude', timeout: 10 }] });
  assert.deepEqual(post.enabledPlugins, { x: false });
  assert.deepEqual(wiredPhases('claude', post), ['post']);
  assert.equal(isWired('claude', post), false);
  const both = wire('claude', post);
  assert.deepEqual(wiredPhases('claude', both), ['pre', 'post']);
  assert.equal(both.hooks.PostToolUse.length, 2, 'installing again does not add it twice');
  assert.match(both.hooks.PreToolUse[1].matcher, /^Edit\|Write/);
  assert.deepEqual(wire('claude', both, { remove: true }), own);
});
