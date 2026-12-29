// The guards for agents other than Claude Code. guard.mjs holds the rules; this file reads each agent's hook call into the
// one form the rules read, writes the answer in the form that agent reads, and writes the hook file that agent loads.
//   node factory/tools/guard-hosts.mjs install codex|cursor|gemini|claude ... [--post-only]   add the guards to that agent's hook file, keeping its other hooks
//   node factory/tools/guard-hosts.mjs remove  codex|cursor|gemini|claude ...                 take them out again
//       claude is for a project that does not use the harness's plugin, which already runs the guards: never both.
//       --post-only adds the hook after each call and not the one before: enough for the warnings (the skill reminder, the large context),
//       and all a light-profile project needs, since the guards that refuse are off there.
//   node factory/tools/guard-hosts.mjs status                            which hook files hold the guards
// The hook files: .codex/hooks.json (Codex), .cursor/hooks.json (Cursor, its app and its terminal agent), .gemini/settings.json (Gemini CLI),
// .claude/settings.json (Claude Code without the plugin).
// Each agent asks the person to trust a project's hooks before it runs them; install prints that step and never takes it.
// An agent with no hook file of its own (or a wrapper script, or a person) asks the same question with `guard.mjs check`.
// The call's form is read from its field names, not from the agent's name, so one reading serves every agent; only the answer differs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOSTS = ['claude', 'codex', 'cursor', 'gemini', 'any'];
export const HOOK_FILES = { codex: '.codex/hooks.json', cursor: '.cursor/hooks.json', gemini: '.gemini/settings.json', claude: '.claude/settings.json' };
const TRUST = {
  codex: 'Codex runs a project hook only after it is reviewed and trusted: open Codex in this project once and run /hooks. A changed hook file needs it again.',
  cursor: 'Cursor runs project hooks only in a trusted workspace: trust it in the app, or run /hooks-trust (or start with --trust) in the terminal agent.',
  gemini: 'Gemini CLI warns before it runs a new or changed project hook: check it once with /hooks panel.',
  claude: 'Claude Code reads a project\'s hooks when a session starts: start a new session, and check them once with /hooks. Not for a project that uses the harness\'s plugin, which already runs the guards.',
};

const SHELL = new Set(['bash', 'powershell', 'shell', 'run_shell_command', 'exec_command', 'local_shell']);
const EDIT = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'write_file', 'replace', 'delete']);
const PATCH = new Set(['apply_patch', 'patch']);
const str = (v) => (typeof v === 'string' && v ? v : undefined);
const first = (...vs) => vs.map(str).find(Boolean);

/** Every file a patch names, in the "*** Add File: x" form Codex and others write. */
export const patchPaths = (text) => [...String(text ?? '').matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map((m) => m[1].trim());

/**
 * One hook call, from any agent, as the calls guard.mjs reads: { base, calls }.
 * base holds the session, the folder and the transcript; each call is a shell command ("Bash"), a file change ("Edit") or anything else, with its paths.
 * A patch becomes one file change per file it names. A change with no path the reading knows gives no call: the guards are a net, not the gate.
 */
export function readCall(raw = {}) {
  const tool = first(raw.tool_name, raw.toolName) ?? '';
  const ti = raw.tool_input ?? raw.toolInput ?? {};
  const cwd = first(raw.cwd, raw.workspaceRoot, raw.workspace_roots?.[0]);
  const base = {
    session_id: first(raw.session_id, raw.sessionId, raw.conversation_id),
    transcript_path: first(raw.transcript_path, raw.transcriptPath),
    ...(str(raw.agent_id) && { agent_id: raw.agent_id }),
    cwd,
  };
  const at = first(ti.cwd, ti.working_directory, ti.workdir, ti.dir_path);
  const one = (tool_name, tool_input, where = cwd) => ({ ...base, cwd: where, tool_name, tool_input });
  const edits = (paths) => paths.map((p) => one('Edit', { file_path: p }));
  const t = tool.toLowerCase();

  if (PATCH.has(t)) return { base, calls: edits(patchPaths(first(ti.command, ti.patchText, ti.patch, ti.input))) };
  if (SHELL.has(t)) {
    const command = Array.isArray(ti.command) ? ti.command.join(' ') : first(ti.command, ti.cmd);
    if (!command) return { base, calls: [] };
    const where = at ? path.resolve(cwd ?? '', at) : cwd;
    return { base, calls: [one('Bash', { command }, where), ...edits(patchPaths(command))] };
  }
  const file = first(ti.file_path, ti.notebook_path, ti.filePath, ti.target_file, ti.absolute_path);
  if (EDIT.has(t)) return { base, calls: edits([file ?? str(ti.path)].filter(Boolean)) };
  const named = { file_path: file, path: first(ti.path, ti.dir_path), pattern: str(ti.pattern) };
  return { base, calls: Object.values(named).some(Boolean) ? [one(tool || 'Other', named)] : [] };
}

const json = (o) => JSON.stringify(o);

/** What the script writes and how it exits when a guard refuses: { stdout, stderr, code }, in the form the agent reads. */
export function denyReply(host, why) {
  if (host === 'claude' || host === 'codex') return { stdout: json({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } }), code: 0 };
  if (host === 'gemini') return { stdout: json({ decision: 'deny', reason: why }), code: 0 };
  // Cursor's app reads "permission", its terminal agent reads "decision"; both take exit 2 as a refusal, so all three are sent.
  if (host === 'cursor') return { stdout: json({ permission: 'deny', user_message: why, agent_message: why, decision: 'deny', reason: why }), stderr: why, code: 2 };
  return { stderr: why, code: 2 };
}

/** What the script writes when no guard refuses. Cursor's app blocks a call whose hook wrote nothing it can read, so it gets an answer. */
export const allowReply = (host) => (host === 'cursor' ? { stdout: json({ permission: 'allow' }), code: 0 } : { code: 0 });

/** What the script writes after a call when a guard has a warning for the session. */
export function noteReply(host, text) {
  if (host === 'claude' || host === 'codex') return { stdout: json({ systemMessage: text, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }), code: 0 };
  if (host === 'gemini') return { stdout: json({ systemMessage: text, hookSpecificOutput: { hookEventName: 'AfterTool', additionalContext: text } }), code: 0 };
  if (host === 'cursor') return { stdout: json({ additional_context: text }), code: 0 };
  return { stdout: `${text}\n`, code: 0 };
}

const OURS = 'factory/tools/guard.mjs';
const commandFor = {
  // Codex starts a hook in the session's folder, which may be below the project's: the path is taken from the repository's top.
  codex: (phase) => `node "$(git rev-parse --show-toplevel)/${OURS}" ${phase} --host codex`,
  // Cursor starts a project hook in the project's folder.
  cursor: (phase) => `node ${OURS} ${phase} --host cursor`,
  gemini: (phase) => `node "$GEMINI_PROJECT_DIR/${OURS}" ${phase} --host gemini`,
  claude: (phase) => `node "$CLAUDE_PROJECT_DIR/${OURS}" ${phase} --host claude`,
};
const isOurs = (entry) => json(entry).includes(OURS);
const EVENTS = { codex: { pre: 'PreToolUse', post: 'PostToolUse' }, cursor: { pre: 'preToolUse', post: 'postToolUse' }, gemini: { pre: 'BeforeTool', post: 'AfterTool' }, claude: { pre: 'PreToolUse', post: 'PostToolUse' } };
// The tools the plugin's own hooks.json names before a call; after a call, every tool.
const CLAUDE_MATCH = { pre: 'Edit|Write|MultiEdit|NotebookEdit|Read|Glob|Grep|Bash|PowerShell', post: '*' };

/** The agent's hook file with the guards in it (or out of it), every other hook and setting kept. `existing` is the parsed file, or undefined. */
export function wire(host, existing, { remove = false, postOnly = false } = {}) {
  if (!commandFor[host]) throw new Error(`no hook file is known for "${host}"; the agents are ${Object.keys(commandFor).join(', ')}`);
  const out = { ...(host === 'cursor' && !remove && { version: 1 }), ...structuredClone(existing ?? {}) };
  out.hooks = out.hooks ?? {};
  const entry = {
    codex: (phase) => ({ hooks: [{ type: 'command', command: commandFor.codex(phase), timeout: 10 }] }),
    cursor: (phase) => ({ command: commandFor.cursor(phase), timeout: 10 }),
    gemini: (phase) => ({ matcher: '*', hooks: [{ name: `factory-guard-${phase}`, type: 'command', command: commandFor.gemini(phase), timeout: 10000 }] }),
    claude: (phase) => ({ matcher: CLAUDE_MATCH[phase], hooks: [{ type: 'command', command: commandFor.claude(phase), timeout: 10 }] }),
  }[host];
  const events = EVENTS[host];
  for (const [phase, event] of Object.entries(events)) {
    const kept = (Array.isArray(out.hooks[event]) ? out.hooks[event] : []).filter((e) => !isOurs(e));
    if (!remove && !(postOnly && phase === 'pre')) kept.push(entry(phase));
    if (kept.length) out.hooks[event] = kept; else delete out.hooks[event];
  }
  return out;
}

/** Which of the two hooks this parsed hook file holds: ['pre', 'post'], one of them, or none. */
export const wiredPhases = (host, existing) => Object.entries(EVENTS[host]).filter(([, event]) => (Array.isArray(existing?.hooks?.[event]) ? existing.hooks[event] : []).some(isOurs)).map(([phase]) => phase);
/** Does this parsed hook file hold both guards? */
export const isWired = (host, existing) => wiredPhases(host, existing).length === 2;

function readJson(file) {
  if (!fs.existsSync(file)) return undefined;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file} cannot be read as JSON, so it is left as it is: ${e.message}`); }
}

/** Write (or take out) the guards in each named agent's hook file under root. Answers [{ host, file, changed }]. */
export function install(root, hosts, { remove = false, postOnly = false } = {}) {
  return hosts.map((host) => {
    if (!HOOK_FILES[host]) throw new Error(`no hook file is known for "${host}"; the agents are ${Object.keys(HOOK_FILES).join(', ')}`);
    const file = path.join(root, HOOK_FILES[host]);
    const before = readJson(file);
    if (remove && before === undefined) return { host, file: HOOK_FILES[host], changed: false };
    const after = wire(host, before, { remove, postOnly });
    const changed = json(after) !== json(before ?? null);
    if (changed) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`); }
    return { host, file: HOOK_FILES[host], changed };
  });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [verb, ...rest] = process.argv.slice(2);
  const hosts = rest.filter((a) => !a.startsWith('--'));
  const postOnly = rest.includes('--post-only');
  const root = process.cwd();
  try {
    if (verb === 'status') {
      for (const [host, file] of Object.entries(HOOK_FILES)) {
        const phases = wiredPhases(host, readJson(path.join(root, file)));
        console.log(`${host}: ${phases.length === 2 ? `the guards are in ${file}` : phases.length ? `only the hook ${phases[0] === 'post' ? 'after' : 'before'} each call is in ${file}` : `not in ${file}`}`);
      }
    } else if ((verb === 'install' || verb === 'remove') && hosts.length) {
      if (verb === 'install' && !fs.existsSync(path.join(root, OURS))) throw new Error(`${OURS} is not here: run this from the project's top folder, after init.mjs`);
      for (const r of install(root, hosts, { remove: verb === 'remove', postOnly })) {
        console.log(`${r.host}: ${r.file} ${r.changed ? (verb === 'remove' ? 'no longer holds the guards' : 'now holds the guards') : 'already as asked'}`);
        if (verb === 'install') console.log(`  ${TRUST[r.host]}`);
      }
    } else {
      console.error(`usage: guard-hosts.mjs install|remove ${Object.keys(HOOK_FILES).join('|')} ... [--post-only]\n       guard-hosts.mjs status`);
      process.exit(2);
    }
  } catch (e) { console.error(`guard-hosts: ${e.message}`); process.exit(2); }
}
