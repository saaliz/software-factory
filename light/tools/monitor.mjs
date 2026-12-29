// Watches the agent runs from the runner's files alone; it calls no model.
//   node factory/tools/monitor.mjs [--cwd <dir>] [--slots N] [--stall-minutes 25] [--budget-tokens N] [--json] [--write <pulse.json>]
// Reads <cwd>/.local/factory/runs/*.running.json, the run records beside them and <cwd>/.local/factory/usage.jsonl,
// all written by run-agent.mjs. Prints a short table and one plain sentence per alarm; --json prints the pulse instead;
// --write also writes it as a factory/pulse@1 document. Exit 0 always: it reports, it does not gate.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = new Set(['.git', 'node_modules', '.local']);
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** True when a process with this pid is alive (one we may not signal still counts). */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** The newest modification time (ms) of any file under dir, skipping .git, node_modules and .local; null when none. */
export function newestChange(dir) {
  let newest = null;
  const walk = (d) => {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { try { const t = fs.statSync(p).mtimeMs; if (newest === null || t > newest) newest = t; } catch { /* gone meanwhile */ } }
    }
  };
  walk(dir);
  return newest;
}

/** What the runner left in cwd: the running files, the newest record per run name, and the usage lines. */
export function read(cwd) {
  const dir = path.join(cwd, '.local', 'factory', 'runs');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  const running = files.filter((f) => f.endsWith('.running.json')).map((f) => readJson(path.join(dir, f))).filter(Boolean);
  const latest = new Map();
  for (const f of files.filter((x) => !x.endsWith('.running.json'))) {
    const r = readJson(path.join(dir, f));
    if (!r?.name) continue;
    const had = latest.get(r.name);
    if (!had || String(r.started) > String(had.started)) latest.set(r.name, r);
  }
  const usageFile = path.join(cwd, '.local', 'factory', 'usage.jsonl');
  const usage = fs.existsSync(usageFile)
    ? fs.readFileSync(usageFile, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
    : [];
  return { running, records: [...latest.values()], usage };
}

const tokens = (u = {}) => ['input', 'output', 'cacheRead', 'cacheWrite'].reduce((s, k) => s + (typeof u[k] === 'number' ? u[k] : 0), 0);

/**
 * The pulse from what was read. Each running entry carries alive (its pid lives) and lastChange (ms, newest file under its cwd).
 * Pure: the caller supplies now, the liveness and the change times.
 */
export function pulse({ running = [], records = [], usage = [], now = Date.now(), slots = null, stallMinutes = 25, budgetTokens = null }) {
  const alarms = [];
  const byName = new Map(records.map((r) => [r.name, r]));
  const alive = running.filter((r) => r.alive);
  for (const r of running.filter((x) => !x.alive)) {
    const rec = byName.get(r.name);
    if (!rec || String(rec.started) < String(r.started)) alarms.push(`${r.name} died: its process ${r.pid} is gone and it left no finished record.`);
  }
  if (slots !== null && alive.length < slots) {
    const idle = slots - alive.length;
    alarms.push(`${idle} of ${slots} slot${slots === 1 ? '' : 's'} ${idle === 1 ? 'is' : 'are'} idle: ${alive.length} run${alive.length === 1 ? '' : 's'} going.`);
  }
  for (const r of alive) {
    const last = Math.max(r.lastChange ?? 0, Date.parse(r.started) || 0);
    const quiet = (now - last) / 60000;
    if (quiet >= stallMinutes) alarms.push(`${r.name} may be stalled: no file under ${r.cwd ?? 'its folder'} changed for ${Math.floor(quiet)} minutes.`);
  }
  for (const rec of records) {
    if (rec.exit !== 0 && !alive.some((r) => r.name === rec.name)) alarms.push(`${rec.name} failed with exit ${rec.exit}${rec.result ? `: ${String(rec.result).split(/\r?\n/)[0].slice(0, 120)}` : ''}.`);
  }
  const spent = new Map();
  for (const u of usage) if (u?.name) spent.set(u.name, (spent.get(u.name) ?? 0) + tokens(u.usage));
  if (budgetTokens !== null) {
    for (const [name, total] of spent) if (total > budgetTokens) alarms.push(`${name} used ${total} tokens, over the budget of ${budgetTokens}.`);
  }
  return {
    schema: 'factory/pulse@1',
    at: new Date(now).toISOString(),
    cuts: alive.map((r) => ({ name: r.name, step: 'running' })),
    running: alive.map((r) => ({ kind: r.cli ?? 'agent', ...(Number.isInteger(r.pid) ? { pid: r.pid } : {}), ...(Date.parse(r.started) ? { started: r.started } : {}), what: `${r.name} (${r.cli ?? '?'} ${r.model ?? '?'})` })),
    alarms,
    spent: Object.fromEntries(spent),
  };
}

/** Reads cwd and builds its pulse. */
export function watch(cwd, { now = Date.now(), isAlive = pidAlive, ...limits } = {}) {
  const { running, records, usage } = read(cwd);
  const changes = new Map();
  const changeOf = (dir) => { if (!changes.has(dir)) changes.set(dir, newestChange(dir)); return changes.get(dir); };
  const marked = running.map((r) => {
    const alive = isAlive(r.pid);
    return { ...r, alive, lastChange: alive ? changeOf(r.cwd ?? cwd) : null };
  });
  return { pulse: pulse({ running: marked, records, usage, now, ...limits }), records };
}

/** The table and the alarms as text. */
export function render(p, records) {
  const rows = [['run', 'state', 'cli', 'model', 'tokens']];
  const going = new Set(p.cuts.map((c) => c.name));
  for (const r of p.running) { const name = r.what.split(' (')[0]; rows.push([name, 'running', r.kind ?? '', r.what.match(/ (\S+)\)$/)?.[1] ?? '', String(p.spent[name] ?? 0)]); }
  for (const rec of records) if (!going.has(rec.name)) rows.push([rec.name, rec.exit === 0 ? 'done' : `exit ${rec.exit}`, rec.cli ?? '', rec.model ?? '', String(p.spent[rec.name] ?? 0)]);
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const lines = rows.map((r) => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd());
  lines.push('', p.alarms.length ? 'Alarms:' : 'No alarms.', ...p.alarms.map((a) => `- ${a}`));
  return lines.join('\n');
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k, d = null) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const n = (k, d = null) => { const v = opt(k); return v === null ? d : Number(v); };
  const cwd = path.resolve(opt('--cwd', process.cwd()));
  const { pulse: p, records } = watch(cwd, { slots: n('--slots'), stallMinutes: n('--stall-minutes', 25), budgetTokens: n('--budget-tokens') });
  const out = opt('--write');
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, `${JSON.stringify(p, null, 2)}\n`); }
  console.log(args.includes('--json') ? JSON.stringify(p, null, 2) : render(p, records));
  process.exit(0);
}
