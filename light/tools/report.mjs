// One form for what a session sends back, and its check. A report is a claim; this checks the claim's form and, where git can say, its files.
//   node factory/tools/report.mjs <file|-> [--base <ref>] [--cwd <dir>] [--read-only] [--json]
//       exit 0 the report is in the form (and, with --base, names the files that changed), 1 it is not, 2 it cannot be read
// The form is six fields, in this order, each starting its own line. A field may run on to the lines below it.
//   RESULT: PASS|FAIL <one sentence: what is now true>
//   SKILLS: <each skill read, by name; or none>
//   RAN: <command> => <exit code>; <command> => <exit code>   (or none)
//   CHANGED: <each file changed, by path from the project's top; or none>
//   NOT DONE: <what is half-done or skipped, and why; or nothing>
//   QUESTIONS: <what the reader must answer before the work can go on; or none>
// --base <ref> compares CHANGED with git: every file changed since the ref (committed or not) is named, and no file is named that did not change.
// --read-only says the session was to change nothing: CHANGED is none and nothing changed.
// What it does not check: that a command in RAN was run, or that a skill in SKILLS was read. Those stay claims.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FIELDS = ['RESULT', 'SKILLS', 'RAN', 'CHANGED', 'NOT DONE', 'QUESTIONS'];
const LABEL = new RegExp(`^\\W*(${FIELDS.join('|')})\\s*:\\**\\s*(.*)$`, 'i');
const isNone = (v) => /^\W*(none|nothing|no|n\/a|-)\W*$/i.test(v);

/** The report's fields as written: { fields: { RESULT, ... }, order: [...], extra: [...] }. A field's text runs to the next field's line. */
export function readReport(text) {
  const fields = {}; const order = []; const extra = [];
  let at = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = line.match(LABEL);
    if (m) {
      at = m[1].toUpperCase().replace(/\s+/g, ' ');
      if (at in fields) extra.push(at); else { fields[at] = m[2].trim(); order.push(at); }
    } else if (at) fields[at] = `${fields[at]}\n${line}`.trim();
    else if (line.trim()) extra.push(line.trim());
  }
  return { fields, order, extra };
}

/** Each "<command> => <exit code>" in RAN: [{ command, exit }], and the entries that are not in that form. */
export function ranOf(value) {
  const runs = []; const odd = [];
  for (const part of String(value ?? '').split(/[;\n]/).map((p) => p.replace(/^[\s\-*]+/, '').trim()).filter(Boolean)) {
    const m = part.match(/^(.+?)\s*=>\s*(?:exit\s*)?(-?\d+)\b/i);
    if (m) runs.push({ command: m[1].replace(/^`|`$/g, ''), exit: Number(m[2]) }); else odd.push(part);
  }
  return { runs, odd };
}

/** The paths CHANGED names. A word counts as a path when it has a slash or a dot inside it. */
export function pathsOf(value) {
  return [...new Set(String(value ?? '').split(/[\s,;]+/).map((w) => w.replace(/^[`'"(\[]+|[`'")\].:]+$/g, '').replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter((w) => /[\w)]\/|\/[\w(]|\w\.\w/.test(w)))];
}

/** What is wrong with a report's form: a list of sentences, empty when it is in the form. */
export function formProblems(text) {
  const { fields, order, extra } = readReport(text);
  const problems = [];
  const first = String(text ?? '').split(/\r?\n/).find((l) => l.trim()) ?? '';
  if (!/^\W*RESULT\s*:/i.test(first)) problems.push('the first line is not "RESULT: PASS" or "RESULT: FAIL"; nothing comes before the six fields');
  for (const f of FIELDS) if (!(f in fields)) problems.push(`${f}: is missing`);
  for (const f of new Set(extra.filter((e) => FIELDS.includes(e)))) problems.push(`${f}: is given twice`);
  const have = FIELDS.filter((f) => f in fields);
  if (have.join() !== order.join()) problems.push(`the fields are out of order: ${order.join(', ')}; the order is ${FIELDS.join(', ')}`);
  if ('RESULT' in fields) {
    const m = fields.RESULT.match(/^\**\s*(PASS|FAIL)\b\**[\s.:,-]*(.*)$/is);
    if (!m) problems.push('RESULT: is not PASS or FAIL');
    else if (!m[2].trim()) problems.push('RESULT: says PASS or FAIL and no sentence on what is now true');
  }
  for (const f of ['SKILLS', 'RAN', 'CHANGED', 'NOT DONE', 'QUESTIONS']) {
    if (f in fields && !fields[f]) problems.push(`${f}: is empty; write ${f === 'NOT DONE' ? 'nothing' : 'none'} when there is none`);
  }
  if (fields.RAN && !isNone(fields.RAN)) {
    const { runs, odd } = ranOf(fields.RAN);
    for (const o of odd) problems.push(`RAN: "${o.slice(0, 80)}" has no exit code; the form is <command> => <exit code>`);
    if (!runs.length && !odd.length) problems.push('RAN: names no command');
  }
  return problems;
}

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
};
const lines = (out) => String(out ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** A mark of the folder's state before a run: its commit and the files already changed and not committed. Null outside a git repository. */
export function markOf(cwd) {
  const head = git(cwd, 'rev-parse', 'HEAD');
  if (head === null) return null;
  return { head: head.trim(), dirty: dirtyFiles(cwd) };
}
// A status line is two state letters, a space, then the path: the letters may be spaces, so the line is cut by position and never trimmed first.
const dirtyFiles = (cwd) => String(git(cwd, '-c', 'core.quotepath=off', 'status', '--porcelain', '--untracked-files=all') ?? '').split(/\r?\n/).filter((l) => l.length > 3)
  .map((l) => l.slice(3).split(' -> ').pop().replace(/^"|"$/g, ''));

/** The files changed since a mark or a ref: committed since it, or changed and not committed now (less those already so at the mark, and less .local/). Null when git cannot say. */
export function changedSince(cwd, base) {
  const mark = typeof base === 'string' ? { head: base, dirty: [] } : base;
  if (!mark) return null;
  const committed = git(cwd, '-c', 'core.quotepath=off', 'diff', '--name-only', mark.head, 'HEAD');
  if (committed === null) return null;
  const was = new Set(mark.dirty);
  // .local/ is where a run's own output goes (the runner's records among it); it is never the work.
  return [...new Set([...lines(committed), ...dirtyFiles(cwd).filter((f) => !was.has(f))])].filter((f) => !f.startsWith('.local/')).sort();
}

/** What CHANGED gets wrong against the files that changed. A folder the report names covers the files under it. */
export function changeProblems(value, changed, { readOnly = false } = {}) {
  const problems = [];
  const named = isNone(String(value ?? '')) ? [] : pathsOf(value);
  const covers = (n, f) => f === n || f.startsWith(`${n.replace(/\/$/, '')}/`) || f.endsWith(`/${n}`);
  if (readOnly && changed.length) problems.push(`the session was to change nothing, and these changed: ${changed.join(', ')}`);
  if (readOnly && named.length) problems.push(`CHANGED: a session that changes nothing writes none; it names ${named.join(', ')}`);
  if (readOnly) return problems;
  const unnamed = changed.filter((f) => !named.some((n) => covers(n, f)));
  const unchanged = named.filter((n) => !changed.some((f) => covers(n, f)));
  if (unnamed.length) problems.push(`CHANGED: does not name ${unnamed.length} file${unnamed.length === 1 ? '' : 's'} that changed: ${unnamed.slice(0, 10).join(', ')}${unnamed.length > 10 ? ', ...' : ''}`);
  if (unchanged.length) problems.push(`CHANGED: names ${unchanged.join(', ')}, which did not change`);
  return problems;
}

/** The whole check: { ok, problems, fields, checked }. `base` is a ref or a mark from markOf; without one the files are not compared. */
export function checkReport(text, { cwd = process.cwd(), base = null, readOnly = false } = {}) {
  const problems = formProblems(text);
  const { fields } = readReport(text);
  let files = 'not compared';
  if (base && 'CHANGED' in fields) {
    const changed = changedSince(cwd, base);
    if (changed === null) files = 'git could not say';
    else { problems.push(...changeProblems(fields.CHANGED, changed, { readOnly })); files = `${changed.length} changed`; }
  }
  return { ok: problems.length === 0, problems, fields, checked: { form: true, files } };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const valued = ['--base', '--cwd'];
  const file = args.find((a, i) => (a === '-' || !a.startsWith('--')) && !valued.includes(args[i - 1]));
  if (!file) { console.error('usage: report.mjs <file|-> [--base <ref>] [--cwd <dir>] [--read-only] [--json]'); process.exit(2); }
  let text;
  try { text = fs.readFileSync(file === '-' ? 0 : file, 'utf8'); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); process.exit(2); }
  const r = checkReport(text, { cwd: path.resolve(flag('cwd') ?? '.'), base: flag('base') ?? null, readOnly: args.includes('--read-only') });
  if (args.includes('--json')) console.log(JSON.stringify(r, null, 2));
  else {
    console.log(r.ok ? `report: in the form (files: ${r.checked.files})` : `report: ${r.problems.length} problem${r.problems.length === 1 ? '' : 's'} (files: ${r.checked.files})`);
    for (const p of r.problems) console.log(`  - ${p}`);
  }
  process.exit(r.ok ? 0 : 1);
}
