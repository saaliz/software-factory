// node --test harness/plugin/hooks/guard.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pre, post, touchesMain, sealedPaths, contextTokens, isOn, skillJobs, skillsReadBy, skillNote, calledBySlash, skillFile, loadConfig, run as runGuard } from './guard.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-guard-'));
const base = { mainBranch: 'main', work: 'work', ciPattern: 'scripts/ci\\.mjs', forbiddenPaths: ['private', 'C:/elsewhere/secret'], hooks: {} };

function project(config = base) {
  const root = fresh();
  fs.mkdirSync(path.join(root, 'factory'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'harness.json'), JSON.stringify(config));
  const item = path.join(root, 'work', 'lane-a', '01-sign-in');
  fs.mkdirSync(item, { recursive: true });
  fs.writeFileSync(path.join(item, 'seal.json'), JSON.stringify({ roots: ['tests/sealed/sign-in'], files: { 'tests/sealed/sign-in/a.test.js': 'x', 'tests/other.test.js': 'y' } }));
  return root;
}
const ctxOf = (root, extra = {}) => ({ root, config: JSON.parse(fs.readFileSync(path.join(root, 'factory', 'harness.json'), 'utf8')), env: {}, branch: () => 'feature', readClaim: () => null, ...extra });
const call = (root, tool, tool_input, more = {}) => ({ tool_name: tool, tool_input, cwd: root, session_id: 'lane-1', ...more });

test('an edit to a sealed file, or to a new file in a sealed folder, is refused; other edits pass', () => {
  const root = project();
  const ctx = ctxOf(root);
  assert.match(pre(call(root, 'Edit', { file_path: path.join(root, 'tests', 'sealed', 'sign-in', 'a.test.js') }), ctx).deny, /sealed test/);
  assert.match(pre(call(root, 'Write', { file_path: 'tests/sealed/sign-in/new.test.js' }), ctx).deny, /sealed test/);
  assert.match(pre(call(root, 'MultiEdit', { file_path: 'tests\\other.test.js' }), ctx).deny, /sealed test/);
  assert.deepEqual(pre(call(root, 'Edit', { file_path: 'src/sign-in.js' }), ctx), {});
  assert.deepEqual(pre(call(root, 'Read', { file_path: 'tests/other.test.js' }), ctx), {});
});

test('a shell command that writes a sealed file is refused; one that only reads it passes', () => {
  const root = project();
  const ctx = ctxOf(root);
  assert.ok(pre(call(root, 'Bash', { command: "sed -i 's/a/b/' tests/other.test.js" }), ctx).deny);
  assert.ok(pre(call(root, 'Bash', { command: 'echo x > tests/sealed/sign-in/a.test.js' }), ctx).deny);
  assert.ok(pre(call(root, 'Bash', { command: 'git checkout -- tests/other.test.js' }), ctx).deny);
  assert.deepEqual(pre(call(root, 'Bash', { command: 'node --test tests/sealed/sign-in' }), ctx), {});
});

test('sealedPaths reads every seal under the work folder', () => {
  const s = sealedPaths(project(), base);
  assert.ok(s.files.has('tests/other.test.js'));
  assert.deepEqual(s.roots, ['tests/sealed/sign-in']);
});

test('touchesMain finds merges into and pushes to the main branch, and nothing else', () => {
  assert.match(touchesMain('git merge candidate/a-p01', 'main', 'main'), /merge on main/);
  assert.match(touchesMain('git checkout main && git merge x', 'feature', 'main'), /merge on main/);
  assert.match(touchesMain('git push origin main', 'feature', 'main'), /push to main/);
  assert.match(touchesMain('git push origin HEAD:refs/heads/main', 'feature', 'main'), /push to main/);
  assert.match(touchesMain('git push', 'main', 'main'), /push from main/);
  assert.match(touchesMain('git push --force origin +main', 'x', 'main'), /push to main/);
  assert.match(touchesMain('gh pr merge 12 --squash', 'x', 'main'), /gh pr merge/);
  assert.equal(touchesMain('git merge main', 'feature', 'main'), null, 'merging main into a branch is fine');
  assert.equal(touchesMain('git push origin build/a-p01', 'main', 'main'), null);
  assert.equal(touchesMain('git checkout -b main-fix && git merge x', 'main', 'main') === null, false, 'still on main until a plain switch');
  assert.equal(touchesMain('git switch build/x && git merge main', 'main', 'main'), null);
  assert.equal(touchesMain('git merge --abort', 'main', 'main'), null);
});

test('only the super, by its claim or FACTORY_ROLE=super, may merge into main', () => {
  const root = project();
  const merge = call(root, 'Bash', { command: 'git merge candidate/a' });
  const onMain = { branch: () => 'main' };
  assert.match(pre(merge, ctxOf(root, onMain)).deny, /only the super/);
  assert.deepEqual(pre(merge, ctxOf(root, { ...onMain, readClaim: () => ({ session: 'lane-1' }) })), {});
  assert.deepEqual(pre(merge, ctxOf(root, { ...onMain, env: { FACTORY_ROLE: 'super' } })), {});
  let claimed = null;
  assert.deepEqual(pre(call(root, 'Bash', { command: 'node factory/tools/claim-super.mjs' }), ctxOf(root, { claim: (s) => { claimed = s; } })), {});
  assert.equal(claimed, 'lane-1');
});

test('CI outside the slot script is refused, through it passes', () => {
  const root = project();
  const ctx = ctxOf(root);
  assert.match(pre(call(root, 'Bash', { command: 'node scripts/ci.mjs work/a/01' }), ctx).deny, /slots\.mjs ci --label/);
  assert.deepEqual(pre(call(root, 'Bash', { command: 'node factory/tools/slots.mjs ci --label p01 -- node scripts/ci.mjs work/a/01' }), ctx), {});
});

test('a forbidden path is refused to every tool, written relative or absolute', () => {
  const root = project();
  const ctx = ctxOf(root);
  assert.match(pre(call(root, 'Read', { file_path: path.join(root, 'private', 'x.md') }), ctx).deny, /forbidden/);
  assert.ok(pre(call(root, 'Grep', { pattern: 'x', path: 'private' }), ctx).deny);
  assert.ok(pre(call(root, 'Bash', { command: 'cat private/notes.md' }), ctx).deny);
  assert.ok(pre(call(root, 'Bash', { command: 'ls C:\\elsewhere\\secret\\a' }), ctx).deny);
  assert.deepEqual(pre(call(root, 'Read', { file_path: 'src/x.js' }), ctx), {});
});

test('every guard has a switch in the config and in the environment', () => {
  const root = project({ ...base, hooks: { sealedTests: false } });
  assert.deepEqual(pre(call(root, 'Edit', { file_path: 'tests/other.test.js' }), ctxOf(root)), {});
  const root2 = project();
  assert.deepEqual(pre(call(root2, 'Bash', { command: 'node scripts/ci.mjs' }), ctxOf(root2, { env: { FACTORY_HOOK_CI: 'off' } })), {});
  assert.equal(isOn('mainBranch', {}, { FACTORY_HOOK_MAIN: 'OFF' }), false);
  assert.equal(isOn('largeContext', { hooks: { largeContext: true } }, {}), true);
});

function transcript(tokens) {
  const f = path.join(fresh(), 't.jsonl');
  fs.writeFileSync(f, [
    JSON.stringify({ type: 'user', message: { content: 'hi' } }),
    JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 } } }),
    JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 2, cache_read_input_tokens: tokens - 2, cache_creation_input_tokens: 0 } } }),
  ].join('\n'));
  return f;
}

test('a large context warns once per step of the threshold', () => {
  const stateDir = fresh();
  const ctx = { config: { largeContextTokens: 1000 }, env: {}, stateDir };
  assert.equal(contextTokens(transcript(1500)), 1500);
  assert.deepEqual(post({ session_id: 's', transcript_path: transcript(900) }, ctx), {});
  assert.match(post({ session_id: 's', transcript_path: transcript(1500) }, ctx).context, /Large context: about 1,500/);
  assert.deepEqual(post({ session_id: 's', transcript_path: transcript(1700) }, ctx), {}, 'said once');
  assert.ok(post({ session_id: 's', transcript_path: transcript(2100) }, ctx).message, 'said again past twice the limit');
  assert.deepEqual(post({ session_id: 's', transcript_path: transcript(5000) }, { ...ctx, env: { FACTORY_HOOK_CONTEXT: 'off' } }), {});
});

test('run as a hook: a refusal is the documented JSON; a project with no harness.json is left alone', () => {
  const root = project();
  const run = (input, phase = 'pre') => spawnSync(process.execPath, [path.join(here, 'guard.mjs'), phase], { input: JSON.stringify(input), encoding: 'utf8' });
  const r = run(call(root, 'Edit', { file_path: 'tests/other.test.js' }));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  assert.equal(run(call(fresh(), 'Edit', { file_path: 'tests/other.test.js' })).stdout, '');
  assert.equal(run({ cwd: root, session_id: 's', transcript_path: transcript(10) }, 'post').stdout, '');
});

test('hooks.json runs this script for both phases', () => {
  const h = JSON.parse(fs.readFileSync(path.join(here, 'hooks.json'), 'utf8')).hooks;
  assert.match(h.PreToolUse[0].hooks[0].command, /guard\.mjs" pre$/);
  assert.match(h.PostToolUse[0].hooks[0].command, /guard\.mjs" post$/);
  for (const t of ['Edit', 'Write', 'Read', 'Bash', 'Grep', 'Glob']) assert.ok(h.PreToolUse[0].matcher.split('|').includes(t), t);
});

// ---- skillForJob ----
const JOBS = [
  { name: 'sealing tests', command: 'factory/tools/seal\\.mjs(?!.*--check)', skills: ['testing', 'factory'] },
  { name: 'writing tickets', path: '^docs/tickets/', skills: ['planning'] },
  { name: '<a job>', command: '<a pattern>', skills: ['<a skill>'] },
  { name: 'no skill named', command: 'x', skills: [] },
];
function skillProject() {
  const root = fresh();
  fs.mkdirSync(path.join(root, 'factory', 'skills', 'testing'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory', 'skills', 'testing', 'SKILL.md'), '# testing\n');
  fs.mkdirSync(path.join(root, '.claude', 'skills', 'planning'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'skills', 'planning', 'SKILL.md'), '# planning\n');
  return root;
}
const at = (root, session, tool_name, tool_input, more = {}) => ({ cwd: root, session_id: session, tool_name, tool_input, ...more });
const noteOf = (root, stateDir, c, config = { skillJobs: JOBS }, env = {}) => skillNote([c], c, { root, config, env, stateDir });

test('skillForJob: the jobs a project lists are read, and a placeholder or a job with no skill is left out', () => {
  assert.deepEqual(skillJobs({ skillJobs: JOBS }).map((j) => j.name), ['sealing tests', 'writing tickets']);
  assert.deepEqual(skillJobs({}), []);
  assert.deepEqual(skillsReadBy({ tool_name: 'Read', tool_input: { file_path: '/p/.claude/skills/testing/SKILL.md' } }), ['testing']);
  assert.deepEqual(skillsReadBy({ tool_name: 'Read', tool_input: { file_path: 'C:\\p\\factory\\skills\\builder\\SKILL.md' } }), ['builder']);
  assert.deepEqual(skillsReadBy({ tool_name: 'Bash', tool_input: { command: 'cat factory/skills/review/SKILL.md skills/verify/SKILL.md' } }), ['review', 'verify']);
  assert.deepEqual(skillsReadBy({ tool_name: 'Skill', tool_input: { skill: 'kit:planning' } }), ['planning']);
  assert.deepEqual(skillsReadBy({ tool_name: 'Read', tool_input: { file_path: 'docs/skills.md' } }), []);
});

test('skillForJob: a session that starts a job without its skill is reminded once, with the file to read; one that read the skill is not', () => {
  const root = skillProject(); const stateDir = fresh();
  const seal = (s) => at(root, s, 'Bash', { command: 'node factory/tools/seal.mjs item-1 tests/' });
  const first = noteOf(root, stateDir, seal('a')).context;
  assert.match(first, /started the job "sealing tests" without reading its skill\. Read factory\/skills\/testing\/SKILL\.md or factory \(no SKILL\.md for it/);
  assert.deepEqual(noteOf(root, stateDir, seal('a')), {}, 'said once for the job');
  assert.deepEqual(noteOf(root, stateDir, at(root, 'a', 'Bash', { command: 'node factory/tools/seal.mjs item-1 --check' })), {}, 'a check of the seal is not the job');

  assert.deepEqual(noteOf(root, stateDir, at(root, 'b', 'Read', { file_path: path.join(root, 'factory/skills/testing/SKILL.md') })), {});
  assert.deepEqual(noteOf(root, stateDir, seal('b')), {}, 'the skill was read first');
  assert.deepEqual(noteOf(root, stateDir, at(root, 'c', 'Skill', { skill: 'factory' })), {});
  assert.deepEqual(noteOf(root, stateDir, seal('c')), {}, 'either of the job\'s skills will do');
  assert.match(noteOf(root, stateDir, seal('d')).context, /Skill reminder/, 'another session is its own');
  assert.match(noteOf(root, stateDir, { ...seal('b'), agent_id: 'worker-1' }).context, /Skill reminder/, 'a subagent has read nothing its parent read');
});

test('skillForJob: a job can start with a file it writes; reading that file is not the job; the switch and an empty list turn it off', () => {
  const root = skillProject(); const stateDir = fresh();
  const write = (s) => at(root, s, 'Write', { file_path: path.join(root, 'docs/tickets/T-1.md') });
  assert.deepEqual(noteOf(root, stateDir, at(root, 'a', 'Read', { file_path: 'docs/tickets/T-1.md' })), {});
  assert.match(noteOf(root, stateDir, write('a')).context, /job "writing tickets".*Read \.claude\/skills\/planning\/SKILL\.md now/);
  assert.deepEqual(noteOf(root, stateDir, at(root, 'a', 'Edit', { file_path: 'src/a.js' })), {});
  assert.deepEqual(noteOf(root, stateDir, write('off1'), { skillJobs: JOBS, hooks: { skillForJob: false } }), {});
  assert.deepEqual(noteOf(root, stateDir, write('off2'), { skillJobs: JOBS }, { FACTORY_HOOK_SKILL: 'off' }), {});
  assert.deepEqual(noteOf(root, stateDir, write('off3'), {}), {}, 'no job listed: nothing is said and nothing is kept');
  assert.equal(fs.existsSync(path.join(stateDir, 'off3-skills.json')), false);
  assert.equal(skillFile(root, 'planning'), '.claude/skills/planning/SKILL.md');
  assert.equal(skillFile(root, 'gone'), null);
});

test('skillForJob: a skill the person called by slash command counts as read, from the transcript', () => {
  const root = skillProject(); const stateDir = fresh();
  const log = path.join(fresh(), 't.jsonl');
  fs.writeFileSync(log, `${JSON.stringify({ type: 'user', message: { content: 'x'.repeat(5000) } })}\n${JSON.stringify({ type: 'user', message: { content: '<command-name>/kit:testing</command-name>' } })}\n`);
  assert.equal(calledBySlash(log, ['testing'], 1024), true, 'found across the edge of a piece');
  assert.equal(calledBySlash(log, ['planning']), false);
  assert.equal(calledBySlash(path.join(root, 'missing.jsonl'), ['testing']), false);
  const seal = at(root, 's', 'Bash', { command: 'node factory/tools/seal.mjs item-1 tests/' }, { transcript_path: log });
  assert.deepEqual(noteOf(root, stateDir, seal), {});
  // A brief that only names the file is not a read: the worker has to open it.
  const brief = path.join(fresh(), 'b.jsonl');
  fs.writeFileSync(brief, `${JSON.stringify({ type: 'user', message: { content: 'First read factory/skills/testing/SKILL.md.' } })}\n`);
  assert.match(noteOf(root, stateDir, { ...seal, session_id: 'w', transcript_path: brief }).context, /Skill reminder/);
});

test('skillForJob: run as a hook, the reminder reaches each agent in the form it reads, after the call', () => {
  const root = skillProject(); const stateDir = fresh();
  const ctxOf = () => ({ root, config: { skillJobs: JOBS, hooks: { largeContext: false } }, env: {}, stateDir });
  const claude = runGuard('post', 'claude', at(root, 'h1', 'Bash', { command: 'node factory/tools/seal.mjs item-1 tests/' }), ctxOf);
  assert.match(JSON.parse(claude.stdout).hookSpecificOutput.additionalContext, /Skill reminder/);
  const codex = runGuard('post', 'codex', { session_id: 'h2', cwd: root, tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: docs/tickets/T-2.md\n+x\n*** End Patch' } }, ctxOf);
  assert.match(JSON.parse(codex.stdout).hookSpecificOutput.additionalContext, /writing tickets/);
  const cursor = runGuard('post', 'cursor', { conversation_id: 'h3', workspace_roots: [root], tool_name: 'Shell', tool_input: { command: 'node factory/tools/seal.mjs item-1 tests/', cwd: root } }, ctxOf);
  assert.match(JSON.parse(cursor.stdout).additional_context, /sealing tests/);
  assert.deepEqual(runGuard('post', 'cursor', { conversation_id: 'h3', workspace_roots: [root], tool_name: 'Shell', tool_input: { command: 'ls', cwd: root } }, ctxOf), { code: 0 });
  const pre = runGuard('pre', 'claude', at(root, 'h4', 'Bash', { command: 'node factory/tools/seal.mjs item-1 tests/' }), ctxOf);
  assert.deepEqual(pre, { code: 0 }, 'it never refuses a call');
});

test('skillForJob on the light profile: factory/skill-jobs.json alone makes a project, with every other guard off', () => {
  const root = skillProject();
  assert.equal(loadConfig(root), null, 'no harness.json and no job list: left alone');
  fs.writeFileSync(path.join(root, 'factory', 'skill-jobs.json'), JSON.stringify({ jobs: JOBS }));
  const light = loadConfig(path.join(root, 'factory', 'skills'));
  assert.equal(light.root, root);
  assert.deepEqual(light.config.hooks, { sealedTests: false, mainBranch: false, ciThroughSlot: false, forbiddenPaths: false, largeContext: false });
  assert.equal(skillJobs(light.config).length, 2);
  const hook = (phase, input) => spawnSync(process.execPath, [path.join(here, 'guard.mjs'), phase], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, TMPDIR: fresh(), TEMP: fresh(), TMP: fresh() } });
  const seal = at(root, 'light1', 'Bash', { command: 'node factory/tools/seal.mjs item-1 tests/ && git push origin main' });
  assert.equal(hook('pre', seal).stdout, '', 'nothing is refused on the light profile');
  assert.match(JSON.parse(hook('post', seal).stdout).hookSpecificOutput.additionalContext, /Skill reminder/);
  fs.writeFileSync(path.join(root, 'factory', 'harness.json'), JSON.stringify({ mainBranch: 'main', skillJobs: [{ name: 'ignored', command: 'x', skills: ['y'] }] }));
  assert.deepEqual(skillJobs(loadConfig(root).config).map((j) => j.name), ['sealing tests', 'writing tickets'], 'with a harness.json the jobs still come from the one file');
});

test('skillForJob: a job that needs all its skills names only those still unread; by default one of them is enough', () => {
  const root = skillProject(); const stateDir = fresh();
  const jobs = (needs) => ({ skillJobs: [{ name: 'building', path: '^src/', skills: ['testing', 'planning'], ...(needs ? { needs } : {}) }] });
  const read = (s, n) => at(root, s, 'Skill', { skill: n });
  const build = (s) => at(root, s, 'Write', { file_path: 'src/a.js' });
  noteOf(root, stateDir, read('one', 'testing'), jobs('all'));
  const note = noteOf(root, stateDir, build('one'), jobs('all')).context;
  assert.match(note, /\.claude\/skills\/planning\/SKILL\.md/);
  assert.doesNotMatch(note, /testing\/SKILL\.md/, 'the one it read is not asked again');
  assert.deepEqual(noteOf(root, stateDir, build('one'), jobs('all')), {}, 'said once');
  assert.match(noteOf(root, stateDir, build('none'), jobs('all')).context, /testing\/SKILL\.md and \.claude\/skills\/planning/);
  noteOf(root, stateDir, read('both', 'testing'), jobs('all')); noteOf(root, stateDir, read('both', 'planning'), jobs('all'));
  assert.deepEqual(noteOf(root, stateDir, build('both'), jobs('all')), {});
  noteOf(root, stateDir, read('any', 'testing'), jobs());
  assert.deepEqual(noteOf(root, stateDir, build('any'), jobs()), {}, 'without the setting one skill is enough, as before');
});

test('skillForJob: a job that needs all its skills counts only the skill called by slash command', () => {
  const root = skillProject(); const stateDir = fresh();
  const file = path.join(fresh(), 't.jsonl'); fs.writeFileSync(file, '<command-name>/testing</command-name>\n');
  const config = { skillJobs: [{ name: 'building', path: '^src/', skills: ['testing', 'planning'], needs: 'all' }] };
  const note = noteOf(root, stateDir, at(root, 's', 'Write', { file_path: 'src/a.js' }, { transcript_path: file }), config).context;
  assert.match(note, /planning\/SKILL\.md/); assert.doesNotMatch(note, /testing\/SKILL\.md/);
});
