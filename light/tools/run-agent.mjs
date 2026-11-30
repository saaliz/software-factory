// One runner for any model CLI, with the same record for all of them.
//   node factory/tools/run-agent.mjs --cli cursor|codex|claude|gemini --model <m> --cwd <dir> --brief <file> --name <run-name>
//        [--resume <session-id>] [--read-only] [--dry-run]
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
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

export const ADAPTERS = { cursor, codex, claude, gemini };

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
  return { name, cli, model, session: p.session, started, finished, exit: exit === 0 && p.error ? 1 : exit, result, usage: p.usage, readOnly: Boolean(readOnly) };
}

export const stamp = (iso) => iso.replace(/[:.]/g, '-');
export const runsDir = (cwd) => path.join(cwd, '.local', 'factory', 'runs');

/** Runs one agent and writes its files. spawnImpl is node's spawn unless a test passes another. */
export async function runAgent(opts, { spawnImpl = spawn, log = console.log, now = () => new Date().toISOString() } = {}) {
  const { cli, model, name, resume, readOnly, dryRun } = opts;
  const cwd = path.resolve(opts.cwd);
  const adapter = ADAPTERS[cli];
  if (!adapter) throw new Error(`unknown --cli "${cli}"; one of ${Object.keys(ADAPTERS).join(', ')}`);
  const prompt = opts.prompt ?? fs.readFileSync(opts.brief, 'utf8');
  const cmd = adapter.command({ model, cwd, prompt, resume, readOnly });
  if (dryRun) { log(display(cmd, prompt)); return null; }

  const dir = runsDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  const started = now();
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
  const rec = record({ name, cli, model, started, finished: now(), exit, stdout, stderr, readOnly });
  const file = path.join(dir, `${name}-${stamp(started)}.json`);
  fs.writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
  fs.appendFileSync(path.join(cwd, '.local', 'factory', 'usage.jsonl'), `${JSON.stringify(rec)}\n`);
  fs.rmSync(runningFile, { force: true });
  return { record: rec, file };
}

/** --flag value pairs and bare switches. */
export function parseArgs(argv) {
  const out = {};
  const bare = new Set(['read-only', 'dry-run']);
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(.+)$/);
    if (!m) throw new Error(`unexpected argument "${argv[i]}"`);
    const key = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase());
    out[key] = bare.has(m[1]) ? true : argv[++i];
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  const missing = ['cli', 'model', 'cwd', 'brief', 'name'].filter((k) => !o[k]);
  if (missing.length) {
    console.error(`missing --${missing.join(', --')}\nusage: run-agent.mjs --cli cursor|codex|claude|gemini --model <m> --cwd <dir> --brief <file> --name <run-name> [--resume <id>] [--read-only] [--dry-run]`);
    process.exit(2);
  }
  try {
    const r = await runAgent(o);
    if (r) {
      const u = r.record.usage;
      console.log(`${r.record.name}: exit ${r.record.exit}, session ${r.record.session ?? 'none'}, in ${u.input ?? '?'} out ${u.output ?? '?'} cache read ${u.cacheRead ?? '?'}`);
      console.log(r.file);
      process.exit(r.record.exit === 0 ? 0 : 1);
    }
  } catch (e) { console.error(e.message); process.exit(2); }
}
