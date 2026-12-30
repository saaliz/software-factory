// The harness's six guards, one script for every hook and every agent.
//   guard.mjs pre|post [--host claude|codex|cursor|gemini|any]   a hook: the call as JSON on stdin, the answer in that agent's form
//       (claude is the default: the plugin's hooks.json runs `guard.mjs pre` and `guard.mjs post`; guard-hosts.mjs writes the other agents' hook files;
//        --host any answers with the exit code alone: 0 the call may go on, 2 it is refused, with the reason on stderr)
//   guard.mjs check --command "<shell command>" | --write <path> | --read <path> [--cwd <dir>] [--session <id>]
//       the same question with no hook: for an agent that has none, a wrapper script or a person; exit 0 or 2 as above
// Each guard has a switch: `hooks.<name>` in factory/harness.json, and the environment variable FACTORY_HOOK_<NAME>=off.
//   sealedTests    refuse an edit to a file a work item's seal.json holds
//   mainBranch     refuse a merge into, or a push to, the main branch from any session but the super's
//   ciThroughSlot  refuse the CI command unless it runs through the slot script
//   forbiddenPaths refuse any tool call that names a path the project lists as forbidden
//   largeContext   warn the session, once per step of the threshold, when its context passes largeContextTokens
//                  (read from the session's transcript: Claude Code's and Codex's are read; another agent's is not, so it gets no warning)
//   skillForJob    remind the session, once for each job, when it starts a job the project lists in factory/skill-jobs.json and has not read that job's skill
//                  (a skill counts as read when the session opens its SKILL.md, loads it by name, or, in Claude Code, calls it by slash command)
// A project without factory/harness.json is left alone by the first five; the reminder needs only factory/skill-jobs.json, so it also runs
// on the light profile. A guard that errors lets the call through: a hook is a net, not the gate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOSTS, readCall, denyReply, allowReply, noteReply } from './guard-hosts.mjs';

export const SWITCHES = { sealedTests: 'SEALED', mainBranch: 'MAIN', ciThroughSlot: 'CI', forbiddenPaths: 'FORBIDDEN', largeContext: 'CONTEXT', skillForJob: 'SKILL' };
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const slash = (p) => p.replace(/\\/g, '/');
const fold = (p) => (process.platform === 'win32' ? slash(p).toLowerCase() : slash(p));

export const SKILL_JOBS = 'factory/skill-jobs.json';
const LIGHT_ONLY = { sealedTests: false, mainBranch: false, ciThroughSlot: false, forbiddenPaths: false, largeContext: false };

/**
 * The nearest project at or above dir: { root, config }, or null. A project is a folder with factory/harness.json, or, on the light
 * profile, with factory/skill-jobs.json alone: then every guard but the skill reminder is off. The jobs are read from that file into config.skillJobs.
 */
export function loadConfig(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const file = path.join(d, 'factory', 'harness.json');
    const jobsFile = path.join(d, SKILL_JOBS);
    const jobs = fs.existsSync(jobsFile) ? { skillJobs: JSON.parse(fs.readFileSync(jobsFile, 'utf8')).jobs ?? [] } : {};
    if (fs.existsSync(file)) return { root: d, config: { ...JSON.parse(fs.readFileSync(file, 'utf8')), ...jobs } };
    if (jobs.skillJobs) return { root: d, config: { hooks: LIGHT_ONLY, ...jobs } };
    if (path.dirname(d) === d) return null;
  }
}

export const isOn = (name, config, env = process.env) =>
  config?.hooks?.[name] !== false && String(env[`FACTORY_HOOK_${SWITCHES[name]}`] ?? '').toLowerCase() !== 'off';

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

/** Where the super's claim is kept: inside git's common folder, so every worktree sees one claim and none commits it. */
export function claimFile(cwd) {
  const common = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  return common ? path.join(common, 'factory-super.json') : null;
}
export function readClaim(cwd) {
  const f = claimFile(cwd);
  try { return f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; } catch { return null; }
}

/** Every path a work item has sealed: { files: Set, roots: [] }, relative to root, folded for comparison. */
export function sealedPaths(root, config) {
  const files = new Set(), roots = [];
  const walk = (d) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'tmp' && e.name !== 'node_modules') walk(p); }
      else if (e.name === 'seal.json') {
        try {
          const s = JSON.parse(fs.readFileSync(p, 'utf8'));
          Object.keys(s.files ?? {}).forEach((f) => files.add(fold(f)));
          (s.roots ?? []).forEach((r) => roots.push(fold(r).replace(/\/$/, '')));
        } catch { /* a broken seal is the gate's to report */ }
      }
    }
  };
  walk(path.join(root, config.work ?? 'work'));
  return { files, roots };
}

const isSealed = (rel, { files, roots }) => files.has(rel) || roots.some((r) => rel === r || rel.startsWith(`${r}/`));
const relTo = (root, cwd, p) => fold(path.relative(root, path.resolve(cwd, p)));
const WRITES = /(^|[\s;&|])(>|>>|tee|rm|mv|cp|del|erase|move|copy|truncate)\s|sed\s+(-\w*\s+)*-i|perl\s+-\w*i|Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|git\s+(checkout|restore|rm|mv)\s|>\s*\S/i;

/** Bash split into its simple commands, each as its words. */
export const segments = (cmd) => cmd.split(/&&|\|\||[;\n|]/).map((s) => s.trim().split(/\s+/).filter(Boolean)).filter((w) => w.length);

/** Does this Bash command merge into or push to the main branch? Answers the reason, or null. */
export function touchesMain(command, branchNow, main) {
  let branch = branchNow;
  const isMain = (ref) => ref.replace(/^\+/, '').replace(/^refs\/heads\//, '') === main;
  for (const words of segments(command)) {
    const g = words.indexOf('git');
    if (words[0] === 'gh' && words[1] === 'pr' && words[2] === 'merge') return 'gh pr merge merges into the main branch';
    if (g < 0) continue;
    let i = g + 1;
    while (words[i] === '-C' || words[i] === '-c') i += 2;
    const [verb, ...rest] = words.slice(i);
    const args = rest.filter((a) => !a.startsWith('-'));
    if ((verb === 'checkout' || verb === 'switch') && args.length === 1 && !rest.some((a) => /^-(b|B|c|C)$/.test(a))) branch = args[0];
    if (verb === 'merge' && branch === main && !rest.includes('--abort')) return `git merge on ${main}`;
    if (verb === 'push') {
      if (rest.includes('--all') || rest.includes('--mirror')) return 'git push --all or --mirror reaches the main branch';
      const refspecs = args.slice(1);
      if (!refspecs.length && branch === main) return `git push from ${main}`;
      for (const r of refspecs) {
        const dest = r.includes(':') ? r.split(':')[1] : r === 'HEAD' ? branch : r;
        if (isMain(dest)) return `git push to ${main}`;
      }
    }
  }
  return null;
}

/** Every path a tool call names, as written. */
function namedPaths(tool, input) {
  if (tool === 'Bash' || tool === 'PowerShell') return [];
  return [input.file_path, input.notebook_path, input.path, input.pattern].filter((p) => typeof p === 'string');
}

/** The PreToolUse decision: { deny: reason } or {}. Pure apart from what ctx reads. */
export function pre(input, ctx) {
  const { root, config, env = process.env } = ctx;
  const tool = input.tool_name, ti = input.tool_input ?? {}, cwd = input.cwd ?? root;
  const command = typeof ti.command === 'string' ? ti.command : null;
  const deny = (why) => ({ deny: `factory harness: ${why}` });

  if (isOn('forbiddenPaths', config, env) && (config.forbiddenPaths ?? []).length) {
    const forbidden = config.forbiddenPaths.map((f) => fold(path.resolve(root, f)).replace(/\/$/, ''));
    const asWritten = config.forbiddenPaths.filter((f) => !path.isAbsolute(f)).map((f) => fold(f).replace(/^\.\//, '').replace(/\/$/, ''));
    const hit = (s, isCommand) => forbidden.find((f) => fold(s).includes(f) || (!isCommand && fold(path.resolve(cwd, s)).startsWith(f)))
      ?? (isCommand ? asWritten.find((f) => fold(s).includes(f)) : undefined);
    for (const p of command ? [command] : namedPaths(tool, ti)) {
      const f = hit(p, Boolean(command));
      if (f) return deny(`${f} is forbidden to every session on this project (forbiddenPaths in factory/harness.json).`);
    }
  }

  if (isOn('sealedTests', config, env)) {
    const sealed = ctx.sealed ?? sealedPaths(root, config);
    if (EDIT_TOOLS.has(tool)) {
      const p = ti.file_path ?? ti.notebook_path;
      if (p && isSealed(relTo(root, cwd, p), sealed)) return deny(`${slash(p)} is a sealed test. A builder never edits one; a sealed test that looks wrong is a question for the super, with the file, the line and what the requirement says.`);
    }
    if (command && WRITES.test(command)) {
      const c = fold(command);
      const all = [...sealed.files, ...sealed.roots];
      const p = all.find((s) => c.includes(s));
      if (p) return deny(`this command may change ${p}, which is sealed. A sealed test is never changed; ask the super.`);
    }
  }

  if (command && isOn('mainBranch', config, env)) {
    if (/claim-super\.mjs/.test(command)) { ctx.claim?.(input.session_id); return {}; }
    const main = config.mainBranch;
    const named = typeof main === 'string' && main.trim() !== '' && !main.startsWith('<');
    // with no main branch named nothing can be told apart: every merge and push is refused until it is
    if (!named && /\bgit\b[^|;&]*\b(merge|push)\b/.test(command)) return deny('factory/harness.json: the setting "mainBranch" is missing: a merge or push cannot be judged without it');
    const why = named ? touchesMain(command, ctx.branch?.(cwd) ?? null, main) : null;
    if (why) {
      const claim = ctx.readClaim?.(cwd);
      const isSuper = String(env.FACTORY_ROLE ?? '').toLowerCase() === 'super' || (claim && claim.session === input.session_id);
      if (!isSuper) return deny(`${why}: only the super orchestrator merges or pushes to ${main}. Ask it to merge, naming your candidate branch, its commit and its CI summary.`);
    }
  }

  if (command && isOn('ciThroughSlot', config, env) && config.ciPattern && !config.ciPattern.startsWith('<')) {
    if (new RegExp(config.ciPattern).test(command) && !/slots\.mjs\s+ci\b/.test(command)) {
      return deny(`CI runs only through the slot script, so the machine runs one CI at a time: node factory/tools/slots.mjs ci --label <package> -- ${command}`);
    }
  }
  return {};
}

/** The context in tokens at the last assistant turn of a transcript, or null. Reads only the file's tail. */
export function contextTokens(transcriptPath, tailBytes = 400_000) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return null;
  const size = fs.statSync(transcriptPath).size;
  const fd = fs.openSync(transcriptPath, 'r');
  const buf = Buffer.alloc(Math.min(size, tailBytes));
  fs.readSync(fd, buf, 0, buf.length, size - buf.length);
  fs.closeSync(fd);
  const lines = buf.toString('utf8').split('\n').reverse();
  for (const l of lines) {
    if (!l.includes('usage"')) continue; // "usage" in Claude Code's log, "last_token_usage" in Codex's
    try {
      const o = JSON.parse(l);
      const u = o.message?.usage;
      if (u) return (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      const c = o.payload?.info?.last_token_usage; // Codex: the last call's input already counts what was cached
      if (c) return c.input_tokens ?? 0;
    } catch { /* the tail's first line may be cut */ }
  }
  return null;
}

/** The PostToolUse output: a warning once per step of the threshold, per session (and per subagent). */
export function post(input, ctx) {
  const { config, env = process.env, stateDir = path.join(os.tmpdir(), 'software-factory-hooks') } = ctx;
  if (!isOn('largeContext', config, env)) return {};
  const limit = Number(config.largeContextTokens ?? 250_000);
  const tokens = contextTokens(input.transcript_path);
  if (!tokens || tokens < limit) return {};
  const step = Math.floor(tokens / limit);
  fs.mkdirSync(stateDir, { recursive: true });
  const key = `${input.session_id ?? 'unknown'}${input.agent_id ? `-${input.agent_id}` : ''}`.replace(/[^\w-]/g, '_');
  const file = path.join(stateDir, `${key}.json`);
  let last = 0;
  try { last = JSON.parse(fs.readFileSync(file, 'utf8')).step; } catch { /* first warning */ }
  if (step <= last) return {};
  fs.writeFileSync(file, JSON.stringify({ step, tokens }));
  const text = `Large context: about ${tokens.toLocaleString('en')} tokens, past ${limit.toLocaleString('en')}. Every call re-sends it. Finish the current step, write the records, and hand the next step to a fresh session or subagent (factory/token-economy.md).`;
  return { context: text, message: text };
}

const SKILL_FILE = /skills\/([\w.-]+)\/SKILL\.md/gi;
const SKILL_FOLDERS = ['factory/skills', '.claude/skills', '.agents/skills'];

/** The jobs a project lists in factory/skill-jobs.json: [{ name, command?, path?, skills, needs? }], each pattern a regular expression. One of the skills is enough, unless the job says "needs": "all". A job with no pattern or no skill is left out. */
export function skillJobs(config) {
  return (Array.isArray(config?.skillJobs) ? config.skillJobs : [])
    .filter((j) => j && typeof j.name === 'string' && !j.name.startsWith('<') && Array.isArray(j.skills) && j.skills.length && (j.command || j.path))
    .map((j) => ({ name: j.name, skills: j.skills.map(String), all: j.needs === 'all', command: j.command ? new RegExp(j.command) : null, path: j.path ? new RegExp(j.path) : null }));
}

/** The skills one tool call reads: a SKILL.md it opens or prints, or a skill it loads by name. */
export function skillsReadBy(call) {
  const ti = call.tool_input ?? {};
  const names = new Set();
  if (call.tool_name === 'Skill' && typeof ti.skill === 'string') names.add(ti.skill.split(':').pop());
  for (const v of [ti.file_path, ti.path, ti.command]) {
    if (typeof v === 'string') for (const m of slash(v).matchAll(SKILL_FILE)) names.add(m[1]);
  }
  return [...names];
}

/** Is this call the start of the job? A shell command the job's `command` matches, or a file change the job's `path` matches. */
function startsJob(call, job, root) {
  const ti = call.tool_input ?? {};
  if (job.command && typeof ti.command === 'string' && (call.tool_name === 'Bash' || call.tool_name === 'PowerShell')) return job.command.test(ti.command);
  const file = ti.file_path ?? ti.notebook_path;
  return Boolean(job.path && EDIT_TOOLS.has(call.tool_name) && typeof file === 'string' && job.path.test(relTo(root, call.cwd ?? root, file)));
}

/** Did the person call the skill by slash command? Claude Code writes that in the transcript and sends no tool call for it. Read in pieces. */
export function calledBySlash(transcriptPath, skills, chunk = 1 << 20) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return false;
  const want = new RegExp(`<command-name>/?(?:[\\w.-]+:)?(?:${skills.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})</command-name>`);
  const fd = fs.openSync(transcriptPath, 'r');
  try {
    const buf = Buffer.alloc(chunk);
    let kept = '';
    for (let n; (n = fs.readSync(fd, buf, 0, chunk, null)) > 0;) {
      const text = kept + buf.toString('utf8', 0, n);
      if (want.test(text)) return true;
      kept = text.slice(-300); // a name cut by the edge of a piece is read whole in the next
    }
  } finally { fs.closeSync(fd); }
  return false;
}

/** Where a skill's file is on this project, as a path from its root, or null when no folder holds it. */
export const skillFile = (root, name) => SKILL_FOLDERS.map((d) => `${d}/${name}/SKILL.md`).find((f) => fs.existsSync(path.join(root, f))) ?? null;

/**
 * The skillForJob guard, run after each call: keeps the skills the session has read, and answers { context } the first time
 * the session starts a listed job with none of that job's skills read. It never refuses: the call has already run.
 */
export function skillNote(calls, base, ctx) {
  const { root, config, env = process.env, stateDir = path.join(os.tmpdir(), 'software-factory-hooks') } = ctx;
  if (!isOn('skillForJob', config, env)) return {};
  const jobs = skillJobs(config);
  if (!jobs.length) return {};
  const read = calls.flatMap(skillsReadBy);
  const started = jobs.filter((j) => calls.some((c) => startsJob(c, j, root)));
  if (!read.length && !started.length) return {};
  const key = `${base.session_id ?? 'unknown'}${base.agent_id ? `-${base.agent_id}` : ''}`.replace(/[^\w-]/g, '_');
  const file = path.join(stateDir, `${key}-skills.json`);
  let state = { read: [], reminded: [] };
  try { state = { ...state, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* the session's first */ }
  const before = JSON.stringify(state);
  for (const n of read) if (!state.read.includes(n)) state.read.push(n);
  const notes = [];
  for (const job of started) {
    if (state.reminded.includes(job.name)) continue;
    const enough = () => job.skills[job.all ? 'every' : 'some']((n) => state.read.includes(n));
    if (!enough() && !base.agent_id) state.read.push(...job.skills.filter((n) => !state.read.includes(n) && calledBySlash(base.transcript_path, [n])));
    if (enough()) continue;
    state.reminded.push(job.name);
    const files = job.skills.filter((n) => !state.read.includes(n)).map((n) => skillFile(root, n) ?? `${n} (no SKILL.md for it in ${SKILL_FOLDERS.join(', ')}: correct ${SKILL_JOBS})`);
    notes.push(`Skill reminder: this session started the job "${job.name}" without reading its skill. Read ${files.join(job.all ? ' and ' : ' or ')} now, check what you have just done against it, then go on. This is said once.`);
  }
  if (JSON.stringify(state) !== before) { fs.mkdirSync(stateDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(state)); }
  return notes.length ? { context: notes.join('\n') } : {};
}

function ctxFor(input) {
  const e = process.env;
  const loaded = loadConfig(input.cwd ?? e.CLAUDE_PROJECT_DIR ?? e.GEMINI_PROJECT_DIR ?? e.CURSOR_PROJECT_DIR ?? e.GROK_WORKSPACE_ROOT ?? process.cwd());
  if (!loaded) return null;
  return {
    ...loaded,
    branch: (cwd) => git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD'),
    readClaim,
    claim: (session) => {
      const f = claimFile(input.cwd ?? loaded.root);
      if (f && session) fs.writeFileSync(f, JSON.stringify({ session, at: new Date().toISOString() }));
    },
  };
}

/** One run of a hook: what to write and how to exit, { stdout?, stderr?, code }. Claude Code's call is read as it is; another agent's through readCall. */
export function run(phase, host, raw, ctxOf = ctxFor) {
  const { base, calls } = host === 'claude' ? { base: raw, calls: [raw] } : readCall(raw);
  const ctx = ctxOf(calls[0] ?? base);
  if (phase === 'post') {
    const notes = ctx ? [post(base, ctx).context, skillNote(calls, base, ctx).context].filter(Boolean) : [];
    return notes.length ? noteReply(host, notes.join('\n')) : { code: 0 };
  }
  for (const c of ctx ? calls : []) {
    const r = pre(c, ctx);
    if (r.deny) return denyReply(host, r.deny);
  }
  return allowReply(host);
}

/** `check`'s flags as the call they ask about. */
export function checkCall(args, cwd = process.cwd()) {
  const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const base = { cwd: flag('cwd') ?? cwd, session_id: flag('session') };
  if (flag('command')) return { ...base, tool_name: 'Bash', tool_input: { command: flag('command') } };
  if (flag('write')) return { ...base, tool_name: 'Edit', tool_input: { file_path: flag('write') } };
  if (flag('read')) return { ...base, tool_name: 'Read', tool_input: { file_path: flag('read') } };
  return null;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [phase, ...args] = process.argv.slice(2);
  const named = args.indexOf('--host') >= 0 ? args[args.indexOf('--host') + 1] : 'claude';
  const host = phase === 'check' ? 'any' : named;
  const answer = (reply) => {
    if (reply.stdout) process.stdout.write(reply.stdout);
    if (reply.stderr) process.stderr.write(`${reply.stderr}\n`);
    process.exitCode = reply.code;
  };
  // A guard that errors lets the call through, in the form the agent reads as "go on".
  const guarded = (fn) => {
    try { answer(fn()); } catch (e) { process.stderr.write(`factory harness guard: ${e.message}\n`); answer(phase === 'pre' && HOSTS.includes(host) ? allowReply(host) : { code: 0 }); }
  };
  if (phase === 'check') {
    const call = checkCall(args);
    if (!call) { process.stderr.write('usage: guard.mjs check --command "<shell command>" | --write <path> | --read <path> [--cwd <dir>] [--session <id>]\n'); process.exitCode = 64; }
    else guarded(() => run('pre', 'any', call));
  } else if (phase === 'pre' || phase === 'post') {
    let raw = '';
    process.stdin.on('data', (d) => { raw += d; }).on('end', () => guarded(() => {
      if (!HOSTS.includes(host)) throw new Error(`--host ${host} is not known (${HOSTS.join(', ')}); the call is let through`);
      return run(phase, host, JSON.parse(raw || '{}'));
    }));
  }
}
