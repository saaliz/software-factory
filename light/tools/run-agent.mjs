// One runner for any model CLI, with the same record for all of them.
//   node factory/tools/run-agent.mjs --cli cursor|codex|claude|gemini|opencode --model <m> --cwd <dir> --brief <file> --name <run-name>
//        [--resume <session-id>] [--read-only] [--dry-run]
//        (--plan <plan.md> --step <n> [--result <file>] | --no-plan "<reason>")
//        [--review-of <branch> [--base <ref>] [--owner-override <record>] | --no-review "<reason>"] [--ledger <usage.jsonl>] [--report-form]
// A run names the plan step it serves, or says why it has none. With --plan and --step it first asks plan.mjs --can-start and
// refuses with exit 4 when the step may not start (an unexpected FAIL not yet answered by a plan change is one reason). After
// the run it records PASS or FAIL against the step: the first line of --result, or of the answer when there is no such file,
// must read "RESULT: PASS" or "RESULT: FAIL"; a failed run, or no such line, records FAIL, and a sign-in failure an expected FAIL.
// --no-plan "<reason>" is the only way to run without a plan: the reason is written to the record and the ledger.
// Every answer is read against the report form (report.mjs: RESULT, SKILLS, RAN, CHANGED, NOT DONE, QUESTIONS), and its CHANGED field against
// the files git says changed during the run; what is wrong is kept in the record and the ledger as `report`. --report-form makes it count:
// an answer that is not in the form, or names the wrong files, records FAIL against the step and the run exits 1.
// --review-of <branch> marks the run as a review of that branch. Before it starts, reviewcap.mjs classifies the branch (docs or
// code, from factory/review-cap.json as committed at the base ref) and counts its earlier review records in the project ledger (the
// top of the git common dir, shared by every worktree, or --ledger): a docs branch with two is refused with exit 4 unless
// --owner-override <record> names the owner's words. Branch spellings (origin/x, refs/heads/x) count as one. The record and the ledger
// line then carry kind "review", reviewOf <branch>, changeKind docs|code and the override; a review run is also written to the project ledger.
// A --read-only run is a review or says it is not: --review-of <branch>, or --no-review "<reason>" (kept in the record); without either, exit 4.
// Runs the CLI in --cwd with the brief as its prompt and writes, under <cwd>/.local/factory/:
//   runs/<name>.running.json      { name, cli, model, pid, cwd, started } while it runs (the monitor reads it), removed at the end
//   runs/<name>-<timestamp>.json  { name, cli, model, session, started, finished, exit, result, usage, readOnly }
//   usage.jsonl                   the same record, one line per run
// usage is { input, output, cacheRead, cacheWrite }; a number the CLI does not give is null, never 0.
// input is the tokens read fresh, without the cache reads: codex counts cache reads inside its input, so they are taken out.
// --dry-run prints the command, with the prompt shown as <brief>, and runs nothing.
// The gemini adapter is written from gemini's documented JSON output; gemini was not installed where this was written,
// so it is untested against a real run. The claude adapter's success shape is the documented one; only its error output was seen.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { canStart, recordStep } from './plan.mjs';
import { checkReport, markOf } from './report.mjs';
import { reviewCap, normBranch, sharedLedger, realDir } from './reviewcap.mjs';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const usageOf = (input, output, cacheRead, cacheWrite) => ({ input: num(input), output: num(output), cacheRead: num(cacheRead), cacheWrite: num(cacheWrite) });
const NO_USAGE = usageOf();

/** The last line of text that parses as a JSON object, or null. */
function lastJson(stdout) {
  const lines = String(stdout ?? '').trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    try { const o = JSON.parse(line); if (o && typeof o === 'object') return o; } catch { /* not JSON */ }
  }
  try { const o = JSON.parse(String(stdout ?? '')); if (o && typeof o === 'object') return o; } catch { /* not JSON */ }
  return null;
}

// A CLI that printed no JSON still leaves its text as the result.
const unparsed = (stdout) => ({ session: null, result: String(stdout ?? '').trim(), usage: NO_USAGE, error: true });

export const cursor = {
  command({ model, cwd, prompt, resume, readOnly }) {
    const args = ['-p', '--trust', '--model', model, '--output-format', 'json', '--workspace', cwd];
    if (resume) args.push('--resume', resume);
    args.push(...(readOnly ? ['--sandbox', 'enabled'] : ['--force']), prompt);
    return { bin: 'cursor-agent', args };
  },
  parse(stdout) {
    const o = lastJson(stdout);
    if (!o) return unparsed(stdout);
    const u = o.usage ?? {};
    return {
      session: o.session_id ?? null, result: String(o.result ?? ''), error: o.is_error === true || o.subtype === 'error',
      usage: usageOf(u.inputTokens, u.outputTokens, u.cacheReadTokens, u.cacheWriteTokens),
    };
  },
};

export const codex = {
  command({ model, cwd, prompt, resume, readOnly }) {
    const sandbox = readOnly ? 'read-only' : 'workspace-write';
    // "exec resume" takes no -C or -s: the process runs in cwd, and the sandbox goes in as a setting.
    if (resume) return { bin: 'codex', args: ['exec', 'resume', '--json', '--skip-git-repo-check', '-m', model, '-c', `sandbox_mode="${sandbox}"`, resume, prompt] };
    return { bin: 'codex', args: ['exec', '--json', '--skip-git-repo-check', '-m', model, '-C', cwd, '-s', sandbox, prompt] };
  },
  parse(stdout) {
    let session = null; let result = ''; let failure = ''; let seen = false;
    let input = null; let output = null; let cacheRead = null; let cacheWrite = null;
    const add = (a, b) => (num(b) === null ? a : (a ?? 0) + b);
    for (const line of String(stdout ?? '').split(/\r?\n/)) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      seen = true;
      if (e.type === 'thread.started') session = e.thread_id ?? session;
      else if (e.type === 'item.completed' && e.item?.type === 'agent_message') result = e.item.text ?? result;
      else if (e.type === 'turn.failed') failure = e.error?.message ?? failure;
      else if (e.type === 'error' && !failure) failure = e.message ?? '';
      else if (e.type === 'turn.completed' && e.usage) {
        const u = e.usage;
        const cached = num(u.cached_input_tokens);
        input = add(input, num(u.input_tokens) === null ? null : u.input_tokens - (cached ?? 0));
        output = add(output, u.output_tokens);
        cacheRead = add(cacheRead, u.cached_input_tokens);
        cacheWrite = add(cacheWrite, u.cache_write_input_tokens);
      }
    }
    if (!seen) return unparsed(stdout);
    return { session, result: result || failure, error: Boolean(failure), usage: usageOf(input, output, cacheRead, cacheWrite) };
  },
};

export const claude = {
  command({ model, prompt, resume, readOnly }) {
    const args = ['-p', '--output-format', 'json', '--model', model];
    if (resume) args.push('--resume', resume);
    // Headless, the default mode refuses every edit, so a writer may edit files; Bash still asks and is refused.
    args.push('--permission-mode', readOnly ? 'plan' : 'acceptEdits', prompt);
    return { bin: 'claude', args };
  },
  parse(stdout) {
    const o = lastJson(stdout);
    if (!o) return unparsed(stdout);
    const u = o.usage ?? {};
    return {
      session: o.session_id ?? null, result: String(o.result ?? ''), error: o.is_error === true,
      usage: usageOf(u.input_tokens, u.output_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens),
    };
  },
};

export const gemini = {
  command({ model, prompt, resume, readOnly }) {
    const args = ['-p', prompt, '-m', model, '--output-format', 'json'];
    if (resume) args.push('--resume', resume);
    // Headless, the default approval mode leaves out the tools that change files, so it reads only.
    args.push('--approval-mode', readOnly ? 'default' : 'yolo');
    return { bin: 'gemini', args };
  },
  parse(stdout) {
    const o = lastJson(stdout);
    if (!o) return unparsed(stdout);
    // stats.models is { <model>: { tokens: { prompt, candidates, cached, ... } } }; prompt counts the cached tokens too.
    let input = null; let output = null; let cacheRead = null;
    for (const m of Object.values(o.stats?.models ?? {})) {
      const t = m?.tokens ?? {};
      if (num(t.prompt) !== null) input = (input ?? 0) + t.prompt - (num(t.cached) ?? 0);
      if (num(t.candidates) !== null) output = (output ?? 0) + t.candidates;
      if (num(t.cached) !== null) cacheRead = (cacheRead ?? 0) + t.cached;
    }
    const error = Boolean(o.error);
    return { session: o.session_id ?? null, result: String(o.response ?? o.error?.message ?? ''), error, usage: usageOf(input, output, cacheRead, null) };
  },
};

// OpenCode on OpenRouter: one key and one bill for many vendors' models. A bare model name is OpenAI's on OpenRouter; any
// other name is read under openrouter/. The key comes from OPENROUTER_API_KEY; opencode's own config sets each model's effort.
export const opencodeModel = (m) => (m.includes('/') ? (m.startsWith('openrouter/') ? m : `openrouter/${m}`) : `openrouter/openai/${m}`);

/** npm's opencode.cmd needs cmd.exe, which re-reads the brief on its command line; the package's own exe is started directly. */
export function opencodeBin({ platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  if (env.OPENCODE_BIN) return env.OPENCODE_BIN;
  const exe = path.join(env.APPDATA ?? '', 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
  return platform === 'win32' && exists(exe) ? exe : 'opencode';
}

export const opencode = {
  command({ model, cwd, prompt, resume, readOnly }) {
    // Headless, opencode refuses every permission that would ask: an edit outside --dir is refused, never waited on.
    // Read-only runs its plan agent, which edits nothing. Its shell is not sandboxed the way codex's workspace-write is.
    const args = ['run', prompt, '--format', 'json', '--model', opencodeModel(model), '--dir', cwd];
    if (readOnly) args.push('--agent', 'plan');
    if (resume) args.push('--session', resume);
    return { bin: opencodeBin(), args };
  },
  parse(stdout) {
    // One JSON event a line, each with sessionID: text parts carry part.messageID, and each step_finish its tokens and cost.
    let session = null; let failure = ''; let seen = false; let message = null; let parts = [];
    let input = null; let output = null; let cacheRead = null; let cacheWrite = null; let cost = null;
    const add = (a, b) => (num(b) === null ? a : (a ?? 0) + b);
    for (const line of String(stdout ?? '').split(/\r?\n/)) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (!e || typeof e !== 'object') continue;
      seen = true;
      if (e.sessionID) session = e.sessionID;
      if (e.type === 'text' && e.part?.text) {
        if (e.part.messageID !== message) { parts = []; message = e.part.messageID; }
        parts.push(e.part.text);
      } else if (e.type === 'error') failure = e.error?.data?.message ?? e.error?.message ?? 'opencode reported an error';
      else if (e.type === 'step_finish' && e.part?.tokens) {
        const t = e.part.tokens;
        input = add(input, t.input);
        output = add(add(output, t.output), t.reasoning);
        cacheRead = add(cacheRead, t.cache?.read);
        cacheWrite = add(cacheWrite, t.cache?.write);
        cost = add(cost, e.part.cost);
      }
    }
    if (!seen) return unparsed(stdout);
    return { session, result: parts.join('\n') || failure, error: Boolean(failure), usage: usageOf(input, output, cacheRead, cacheWrite), cost };
  },
};

export const ADAPTERS = { cursor, codex, claude, gemini, opencode };

/** How each CLI says whether it is signed in. gemini has no status command known here: not checked. */
export const AUTH = {
  cursor: { bin: 'cursor-agent', args: ['status'], ok: (out) => /logged in/i.test(out) && !/not logged in/i.test(out) },
  codex: { bin: 'codex', args: ['login', 'status'], ok: (out) => /logged in/i.test(out) && !/not logged in/i.test(out) },
  claude: { bin: 'claude', args: ['auth', 'status'], ok: (out) => /"loggedIn"\s*:\s*true/.test(out) },
  // opencode lists the provider keys it can see; the line's key is the OPENROUTER_API_KEY variable. An expired key fails the run itself.
  opencode: { get bin() { return opencodeBin(); }, args: ['auth', 'list'], ok: (out) => /OPENROUTER_API_KEY/.test(out) },
};

/** Text that means the CLI could not sign in, whatever its exit code. Such a run is never a result or a verdict. */
export const AUTH_FAILURE = /OAuth session expired|not authenticated|not logged in|failed to authenticate|401 unauthorized|invalid api key|api key expired|please (log|sign) in/i;

/** Accounts, emails and anything token-like, removed from text the runner stores. */
export function redact(text) {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<account>')
    .replace(/(logged in (?:as|using)\s+)[^\n]*/gi, '$1<account>')
    .replace(/("(?:account|user|username|email|login)"\s*:\s*")[^"]*/gi, '$1<account>')
    .replace(/\b(?:sk|gh[pousr]|xox[abp]|AKIA)[-_A-Za-z0-9]{8,}/g, '<secret>')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '<secret>');
}

/** { ok: true | false | null (not checkable), detail } from the CLI's own status command. */
export function checkAuth(cli, { spawnSyncImpl = spawnSync } = {}) {
  const a = AUTH[cli];
  if (!a) return { ok: null, detail: `${cli}: no status command known; not checked` };
  const r = spawnSyncImpl(a.bin, a.args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.error) return { ok: false, detail: `${cli}: ${r.error.message}` };
  return { ok: a.ok(out), detail: a.ok(out) ? 'signed in' : 'not signed in' }; // nothing from the status output is kept
}

/** The command as one line, with the prompt shown as <brief>. */
export function display({ bin, args }, prompt) {
  const q = (a) => (a === prompt ? '<brief>' : /^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
  return [bin, ...args.map(q)].join(' ');
}

/** The normalised record of a finished run. A CLI that says it failed never records exit 0. */
export function record({ name, cli, model, started, finished, exit, stdout, stderr, readOnly }) {
  const p = ADAPTERS[cli].parse(stdout);
  let result = p.result;
  if (!result && exit !== 0) result = String(stderr ?? '').trim().split(/\r?\n/).slice(-20).join('\n');
  // stderr is the CLI's own voice: a sign-in error there always fails the run. stdout carries the model's answer,
  // which may discuss authentication, so there it counts only when the CLI itself reports an error.
  // A sign-in prompt instead of an answer is short and is the whole answer; a long answer that mentions signing in is a result.
  const promptOnly = !(p.usage && p.usage.output > 0) && String(result ?? '').length < 200 && AUTH_FAILURE.test(String(result ?? ''));
  const authFailed = AUTH_FAILURE.test(String(stderr ?? '')) || (AUTH_FAILURE.test(String(stdout ?? '')) && (exit !== 0 || p.error || promptOnly));
  if (authFailed) result = `AUTH FAILED: ${cli} CLI not authenticated. ${String(result ?? '').slice(0, 300)}`;
  result = redact(result);
  const code = authFailed ? (exit || 3) : (exit === 0 && p.error ? 1 : exit);
  // cost is in dollars, from a CLI that bills each token and reports it (opencode on OpenRouter); the others leave it out.
  return { name, cli, model, session: p.session, started, finished, exit: code, result, usage: p.usage, ...(num(p.cost) !== null ? { cost: p.cost } : {}),
    readOnly: Boolean(readOnly), ...(authFailed ? { authFailed: true } : {}) };
}

/** An error that is a refusal, not a fault: the command line exits 4. */
export class Refused extends Error { exitCode = 4; }

/** "PASS" or "FAIL" from a text whose first line reads "RESULT: PASS|FAIL", else null. */
export const verdictOf = (text) => String(text ?? '').split(/\r?\n/).find((l) => l.trim())?.match(/^\W*RESULT:\s*(PASS|FAIL)\b/i)?.[1].toUpperCase() ?? null;

/** What a run says about its plan: its plan and step, or the reason it has none. Refuses a step that may not start. */
export function planTag(opts, cwd = process.cwd()) {
  if (opts.plan && opts.noPlan !== undefined) throw new Error('give --plan and --step, or --no-plan "<reason>", not both');
  if (opts.noPlan !== undefined) {
    if (!String(opts.noPlan).trim()) throw new Error('--no-plan says why: --no-plan "<the reason this run has no plan step>"');
    return { noPlan: String(opts.noPlan).trim() };
  }
  if (!opts.plan) return {};
  if (opts.step === undefined || opts.step === '') throw new Error('--plan needs --step <n>');
  if (!fs.existsSync(opts.plan)) throw new Error(`no plan at ${opts.plan}`);
  const r = canStart(fs.readFileSync(opts.plan, 'utf8'), opts.step, cwd);
  if (!r.ok) throw new Refused(`step ${opts.step} may not start:\n${r.reasons.map((x) => `  ${x}`).join('\n')}\nrun it with --no-plan "<reason>" only when this run is not that step`);
  return { plan: opts.plan, step: String(opts.step) };
}

/** What a review run says about its branch: the fields for its record. Refuses a third round on a docs branch. */
export function reviewTag(opts, cwd, ledger) {
  if (opts.reviewOf && opts.noReview !== undefined) throw new Error('give --review-of <branch> or --no-review "<reason>", not both');
  if (!opts.reviewOf) {
    if (opts.ownerOverride !== undefined || opts.base !== undefined) throw new Error('--owner-override and --base belong to --review-of <branch>');
    if (opts.noReview !== undefined) {
      if (!String(opts.noReview).trim()) throw new Error('--no-review says why: --no-review "<the reason this read-only run is not a review of a branch>"');
      return { noReview: String(opts.noReview).trim() };
    }
    if (opts.readOnly) throw new Refused('a --read-only run names the branch it reviews, or says it is not a review: give --review-of <branch>, or --no-review "<the reason this run reviews no branch>"');
    return {};
  }
  const r = reviewCap({ ledger, branch: opts.reviewOf, repo: cwd, base: opts.base, ownerOverride: opts.ownerOverride });
  if (r.refused) throw new Refused(r.reason);
  return { kind: 'review', reviewOf: normBranch(opts.reviewOf), changeKind: r.changeKind, ...(r.ownerOverride ? { ownerOverride: r.ownerOverride } : {}) };
}

/** Write the run's PASS or FAIL against its plan step. { step, verdict, expected, resultFile }. */
export function recordRun(opts, rec, file) {
  let resultFile = file;
  let verdict = null;
  if (opts.result && fs.existsSync(opts.result)) { resultFile = opts.result; verdict = verdictOf(fs.readFileSync(opts.result, 'utf8')); }
  else verdict = verdictOf(rec.result);
  const expected = Boolean(rec.authFailed);
  if (rec.exit !== 0 || !verdict || (opts.reportForm && rec.report && !rec.report.ok)) verdict = 'FAIL';
  fs.writeFileSync(opts.plan, recordStep(fs.readFileSync(opts.plan, 'utf8'), opts.step, verdict, resultFile, { expected: expected && verdict === 'FAIL' }));
  return { step: String(opts.step), verdict, expected: expected && verdict === 'FAIL', resultFile };
}

/** What the run's answer (or its --result file) gets wrong as a report: { ok, problems, files }, kept in the record and the ledger. */
export function reportOf(opts, rec, cwd, mark) {
  const text = opts.result && fs.existsSync(opts.result) ? fs.readFileSync(opts.result, 'utf8') : rec.result;
  const r = checkReport(text, { cwd, base: mark, readOnly: Boolean(opts.readOnly) });
  return { ok: r.ok, problems: r.problems, files: r.checked.files };
}

export const stamp = (iso) => iso.replace(/[:.]/g, '-');
export const runsDir = (cwd) => path.join(cwd, '.local', 'factory', 'runs');
/** The runner's own folder, .local/factory: made with a .gitignore of its own, so its records never show as the project's changes. */
export function ownFolder(cwd) {
  const dir = path.join(cwd, '.local', 'factory');
  fs.mkdirSync(dir, { recursive: true });
  const ignore = path.join(dir, '.gitignore');
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n');
  return dir;
}

/** Runs one agent and writes its files. spawnImpl is node's spawn unless a test passes another. */
export async function runAgent(opts, { spawnImpl = spawn, spawnSyncImpl = spawnSync, log = console.log, now = () => new Date().toISOString() } = {}) {
  const { cli, model, name, resume, readOnly, dryRun } = opts;
  const cwd = path.resolve(opts.cwd);
  const adapter = ADAPTERS[cli];
  if (!adapter) throw new Error(`unknown --cli "${cli}"; one of ${Object.keys(ADAPTERS).join(', ')}`);
  const projectLedger = opts.ledger ? path.resolve(opts.ledger) : sharedLedger(cwd);
  const tag = { ...planTag(opts), ...reviewTag(opts, cwd, projectLedger) };
  const prompt = opts.prompt ?? fs.readFileSync(opts.brief, 'utf8');
  const cmd = adapter.command({ model, cwd, prompt, resume, readOnly });
  if (dryRun) { log(display(cmd, prompt)); return null; }

  const dir = runsDir(cwd);
  ownFolder(cwd);
  fs.mkdirSync(dir, { recursive: true });
  const started = now();
  // Signed out: record it and do not start, so a sign-in failure can never read as a result or a verdict.
  // A CLI with no known status command starts only when the caller says so, and the record says it was not checked.
  const auth = checkAuth(cli, { spawnSyncImpl });
  if (auth.ok === null && !opts.allowUncheckedAuth) {
    throw new Error(`${cli}: its sign-in cannot be checked before a run; pass --allow-unchecked-auth to run it anyway`);
  }
  {
    if (auth.ok === false) {
      const rec = { name, cli, model, session: null, started, finished: now(), exit: 3, authFailed: true,
        result: `AUTH FAILED: ${cli} CLI not authenticated (${auth.detail}). Sign in, then run again.`,
        usage: { input: null, output: null, cacheRead: null, cacheWrite: null }, readOnly: Boolean(readOnly) };
      Object.assign(rec, tag);
      const file = path.join(dir, `${name}-${stamp(started)}.json`);
      fs.writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
      return { record: rec, file, ...(tag.plan ? { recorded: recordRun(opts, rec, file) } : {}) };
    }
  }
  const mark = markOf(cwd); // the folder before the run, so the report's CHANGED field can be held to what changed
  const child = spawnImpl(cmd.bin, cmd.args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const runningFile = path.join(dir, `${name}.running.json`);
  fs.writeFileSync(runningFile, `${JSON.stringify({ name, cli, model, pid: child.pid ?? null, cwd, started })}\n`);
  let stdout = ''; let stderr = '';
  child.stdout?.on('data', (d) => { stdout += d; });
  child.stderr?.on('data', (d) => { stderr += d; });
  const exit = await new Promise((resolve) => {
    child.on('error', (e) => { stderr += `${e.message}\n`; resolve(127); });
    child.on('close', (code) => resolve(code ?? 1));
  });
  const rec = { ...record({ name, cli, model, started, finished: now(), exit, stdout, stderr, readOnly }), ...(auth.ok === null ? { authChecked: false } : {}), ...tag };
  if (rec.exit === 0 && !rec.authFailed) rec.report = reportOf(opts, rec, cwd, mark);
  const file = path.join(dir, `${name}-${stamp(started)}.json`);
  fs.writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
  // The ledger counts tokens; it never keeps the answer.
  const { result: _answer, ...line } = rec;
  // A review is counted from the project ledger, so it is written there too (once, when the two are the same file).
  // "The same file" is judged by the real folder: two spellings of one path (a link, a Windows short name) must not write the line twice.
  const ledgers = new Set();
  ownFolder(cwd);
  for (const f of [path.join(cwd, '.local', 'factory', 'usage.jsonl'), ...(tag.kind === 'review' ? [projectLedger] : [])]) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    ledgers.add(path.join(realDir(path.dirname(f)), path.basename(f)));
  }
  for (const f of ledgers) fs.appendFileSync(f, `${JSON.stringify(line)}\n`);
  fs.rmSync(runningFile, { force: true });
  return { record: rec, file, ...(tag.plan ? { recorded: recordRun(opts, rec, file) } : {}) };
}

/** --flag value pairs and bare switches. */
export function parseArgs(argv) {
  const out = {};
  const bare = new Set(['read-only', 'dry-run', 'allow-unchecked-auth', 'report-form']);
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(.+)$/);
    if (!m) throw new Error(`unexpected argument "${argv[i]}"`);
    const key = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase());
    out[key] = bare.has(m[1]) ? true : argv[++i];
  }
  return out;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  const missing = ['cli', 'model', 'cwd', 'brief', 'name'].filter((k) => !o[k]);
  if (missing.length) {
    console.error(`missing --${missing.join(', --')}\nusage: run-agent.mjs --cli cursor|codex|claude|gemini|opencode --model <m> --cwd <dir> --brief <file> --name <run-name> (--plan <plan.md> --step <n> [--result <file>] | --no-plan "<reason>") [--review-of <branch> [--base <ref>] [--owner-override <record>] | --no-review "<reason>"] [--ledger <usage.jsonl>] [--report-form] [--resume <id>] [--read-only] [--dry-run] [--allow-unchecked-auth (gemini: no status command)]`);
    process.exit(2);
  }
  if (!o.plan && o.noPlan === undefined) {
    console.error('no plan step named: give --plan <plan.md> --step <n>, or --no-plan "<the reason this run has no plan step>"; the reason is kept in the ledger');
    process.exit(4);
  }
  try {
    const r = await runAgent(o);
    if (r) {
      const u = r.record.usage;
      console.log(`${r.record.name}: exit ${r.record.exit}, session ${r.record.session ?? 'none'}, in ${u.input ?? '?'} out ${u.output ?? '?'} cache read ${u.cacheRead ?? '?'}`);
      console.log(r.file);
      if (r.recorded) console.log(`recorded step ${r.recorded.step} ${r.recorded.verdict}${r.recorded.expected ? ' (expected)' : ''} in ${o.plan}`);
      const rep = r.record.report;
      if (rep) console.log(rep.ok ? `report: in the form (files: ${rep.files})` : `report: ${rep.problems.length} problem${rep.problems.length === 1 ? '' : 's'}${o.reportForm ? '' : ' (not counted: no --report-form)'}\n${rep.problems.map((p) => `  - ${p}`).join('\n')}`);
      process.exit(r.record.exit === 0 && !(o.reportForm && rep && !rep.ok) ? 0 : 1);
    }
  } catch (e) { console.error(e.message); process.exit(e.exitCode ?? 2); }
}
