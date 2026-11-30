// Decisions in force, cheaply: which accepted decisions govern the files you are about to change, and whether
// a change breaks one a script can check. Reads factory/decisions/rules.json; never calls a model.
//   node factory/tools/decisions.mjs --paths <file|glob> [...]   the decisions governing these paths, one line each
//   node factory/tools/decisions.mjs --check [<file> ...]         mechanical checks; files default to `git diff --name-only <base>`
//   node factory/tools/decisions.mjs --check --base main          compare against another base (default HEAD, plus staged and unstaged)
//   node factory/tools/decisions.mjs --list                       every decision in force, one line each
// rules.json: { "decisions": [ { "id", "title", "status", "file", "scope": [globs], "rule": "one line",
//   "forbid": [ { "pattern": "regex", "in": [globs], "message" } ], "require": [ { "pattern", "in": [globs], "message" } ] } ] }
// Only status "accepted" is in force; superseded, proposed and withdrawn decisions are listed by --list only.
// Exit 1 on a --check violation, so a gate can run it; --paths and --list always exit 0.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RULES = 'factory/decisions/rules.json';

/** A glob (**, *, ?) as a regular expression over forward-slash paths relative to the project. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export const matches = (file, globs = []) => globs.some((g) => globToRegExp(g).test(file.split(path.sep).join('/')));

export function load(root) {
  const file = path.join(root, RULES);
  if (!fs.existsSync(file)) return [];
  return (JSON.parse(fs.readFileSync(file, 'utf8')).decisions ?? []).map((d) => ({ ...d, status: String(d.status ?? '').toLowerCase() }));
}

export const inForce = (decisions) => decisions.filter((d) => d.status === 'accepted');

/** The accepted decisions whose scope covers any of the paths: what a coder must keep. */
export function governing(decisions, paths) {
  return inForce(decisions).filter((d) => paths.some((p) => matches(p, d.scope ?? ['**'])));
}

export const line = (d) => `${d.id}: ${d.rule}${d.file ? ` (${d.file})` : ''}`;

/** Violations of the mechanical checks in the given files: [{ id, file, line, message }]. */
export function check(root, decisions, files) {
  const out = [];
  for (const d of inForce(decisions)) {
    for (const f of files) {
      const abs = path.join(root, f);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      const text = fs.readFileSync(abs, 'utf8');
      for (const rule of d.forbid ?? []) {
        if (!matches(f, rule.in ?? d.scope ?? ['**'])) continue;
        const rx = new RegExp(rule.pattern, 'm');
        text.split(/\r?\n/).forEach((l, i) => { if (rx.test(l)) out.push({ id: d.id, file: f, line: i + 1, message: rule.message ?? `forbidden: ${rule.pattern}` }); });
      }
      for (const rule of d.require ?? []) {
        if (!matches(f, rule.in ?? d.scope ?? ['**'])) continue;
        if (!new RegExp(rule.pattern, 'm').test(text)) out.push({ id: d.id, file: f, line: 0, message: rule.message ?? `required: ${rule.pattern}` });
      }
    }
  }
  return out;
}

function changed(root, base) {
  const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const files = new Set([...run('diff', '--name-only', base), ...run('diff', '--name-only', '--cached'), ...run('ls-files', '--others', '--exclude-standard')]);
  return [...files];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const root = process.cwd();
  const decisions = load(root);
  const after = (flag) => { const i = args.indexOf(flag); return i < 0 ? [] : args.slice(i + 1).filter((a) => !a.startsWith('--')); };
  if (!decisions.length) {
    console.log(`no ${RULES}: no decision is checked. Add one entry per accepted decision (see the coding skill).`);
    process.exit(0);
  }
  if (args.includes('--list')) {
    for (const d of decisions) console.log(`${d.status.padEnd(10)} ${line(d)}`);
  } else if (args.includes('--paths')) {
    const found = governing(decisions, after('--paths'));
    console.log(found.length ? found.map(line).join('\n') : 'no accepted decision governs these paths');
  } else if (args.includes('--check')) {
    const i = args.indexOf('--base');
    const base = i >= 0 ? args[i + 1] : 'HEAD';
    const named = after('--check').filter((a) => a !== base);
    const files = named.length ? named : changed(root, base);
    const bad = check(root, decisions, files);
    for (const v of bad) console.log(`${v.id} ${v.file}${v.line ? `:${v.line}` : ''}: ${v.message}`);
    console.log(bad.length ? `${bad.length} violation(s) of accepted decisions` : `decisions hold (${files.length} file(s), ${inForce(decisions).length} decision(s) in force)`);
    process.exit(bad.length ? 1 : 0);
  } else {
    console.error('usage: decisions.mjs --paths <path...> | --check [--base <ref>] [<file...>] | --list');
    process.exit(2);
  }
}
