// Decisions in force, cheaply: which accepted decisions govern the files you are about to change, and whether
// a change breaks one a script can check. Reads factory/decisions/rules.json; never calls a model.
//   node factory/tools/decisions.mjs --paths <file|glob> [...]   the decisions governing these paths, one line each
//   node factory/tools/decisions.mjs --check [<file> ...]         mechanical checks; files default to every file changed since
//                                                                 this branch left main, committed or not
//   node factory/tools/decisions.mjs --check --base <ref>         compare against another base (a review: the reviewed base)
//   node factory/tools/decisions.mjs --list                       every decision in force, one line each
// rules.json: { "decisions": [ { "id", "title", "status", "file", "scope": [globs], "rule": "one line",
//   "forbid": [ { "pattern": "regex", "in": [globs], "message" } ], "require": [ { "pattern", "in": [globs], "message" } ] } ] }
// Only status "accepted" is in force; superseded, proposed and withdrawn decisions are listed by --list only.
// Exit 1 only on a --check violation, so a gate can run it; exit 2 when the check cannot run (bad rules.json, a bad
// pattern, git failing); --paths and --list exit 0. A pattern's "in" narrows the card's scope, never widens it.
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
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') { re += '(?:.*/)?'; i++; } else re += '.*';
    }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 's'); // s: a path with a newline in it is still one path
}

export const matches = (file, globs = []) => globs.some((g) => globToRegExp(g).test(file.split(path.sep).join('/')));

/** The part of a glob before its first wildcard, up to a folder boundary: "web/**\/*.ts" gives "web/". */
const staticPrefix = (g) => { const i = g.search(/[*?]/); const head = i < 0 ? g : g.slice(0, i); return i < 0 ? head : head.slice(0, head.lastIndexOf('/') + 1); };

/**
 * A queried path or glob governs where its files and a card's scope can overlap. A literal on either side is
 * tested exactly; two globs are compared by their fixed prefixes, which may list a card that cannot apply but
 * never misses one that can.
 */
function touches(p, globs) {
  const q = p.replace(/\/+$/, '');
  const qGlob = /[*?]/.test(q);
  return globs.some((g) => {
    const gGlob = /[*?]/.test(g);
    if (!qGlob) return matches(q, [g]) || (gGlob ? staticPrefix(g).startsWith(`${q}/`) || matches(`${q}/x`, [g]) : g.startsWith(`${q}/`));
    if (!gGlob) return globToRegExp(q).test(g);
    const qp = staticPrefix(q); const gp = staticPrefix(g);
    return gp.startsWith(qp) || qp.startsWith(gp);
  });
}

export function load(root) {
  const file = path.join(root, RULES);
  if (!fs.existsSync(file)) return [];
  return (JSON.parse(fs.readFileSync(file, 'utf8')).decisions ?? []).map((d) => ({ ...d, status: String(d.status ?? '').toLowerCase() }));
}

export const inForce = (decisions) => decisions.filter((d) => d.status === 'accepted');

/** The accepted decisions whose scope covers any of the paths: what a coder must keep. */
export function governing(decisions, paths) {
  return inForce(decisions).filter((d) => paths.some((p) => touches(p, d.scope ?? ['**'])));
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
      const governed = matches(f, d.scope ?? ['**']);
      for (const rule of d.forbid ?? []) {
        if (!governed || !matches(f, rule.in ?? ['**'])) continue;
        const rx = new RegExp(rule.pattern, 'm');
        text.split(/\r?\n/).forEach((l, i) => { if (rx.test(l)) out.push({ id: d.id, file: f, line: i + 1, message: rule.message ?? `forbidden: ${rule.pattern}` }); });
      }
      for (const rule of d.require ?? []) {
        if (!governed || !matches(f, rule.in ?? ['**'])) continue;
        if (!new RegExp(rule.pattern, 'm').test(text)) out.push({ id: d.id, file: f, line: 0, message: rule.message ?? `required: ${rule.pattern}` });
      }
    }
  }
  return out;
}

/** Changed files since base, committed or not; NUL-separated so no file name is quoted or split. */
export function changed(root, base) {
  const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).split('\0').filter(Boolean);
  return [...new Set([...run('diff', '-z', '--name-only', base), ...run('diff', '-z', '--name-only', '--cached'), ...run('ls-files', '-z', '--others', '--exclude-standard')])];
}

/** The default base: where this branch left main or master, local or remote, so committed work is checked too. */
export function defaultBase(root) {
  for (const trunk of ['main', 'master', 'origin/main', 'origin/master']) {
    try { return execFileSync('git', ['-C', root, 'merge-base', 'HEAD', trunk], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not there */ }
  }
  throw new Error('no main or master branch to compare with: pass --base <ref>');
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // A check that cannot run is not a breach: it exits 2, never 1, and says why.
  process.on('uncaughtException', (e) => { console.error(`decisions check could not run: ${e.message}`); process.exit(2); });
  const args = process.argv.slice(2);
  const root = process.cwd();
  const decisions = load(root);
  const after = (flag) => { const i = args.indexOf(flag); return i < 0 ? [] : args.slice(i + 1).filter((a) => !a.startsWith('--')); };
  const bi = args.indexOf('--base');
  if (bi >= 0 && (!args[bi + 1] || args[bi + 1].startsWith('--'))) { console.error('--base needs a ref'); process.exit(2); }
  if (!decisions.length) {
    const why = fs.existsSync(path.join(root, RULES)) ? `${RULES} has no cards` : `no ${RULES}`;
    console.log(`${why}: no decision is checked. Cards are added with the owner's word (see the product-manager skill).`);
    process.exit(0);
  }
  if (args.includes('--list')) {
    for (const d of decisions) console.log(`${d.status.padEnd(10)} ${line(d)}`);
  } else if (args.includes('--paths')) {
    const found = governing(decisions, after('--paths'));
    console.log(found.length ? found.map(line).join('\n') : 'no accepted decision governs these paths');
  } else if (args.includes('--check')) {
    const explicit = bi >= 0 ? args[bi + 1] : null;
    const named = after('--check').filter((a) => a !== explicit);
    const files = named.length ? named : changed(root, explicit ?? defaultBase(root));
    const bad = check(root, decisions, files);
    for (const v of bad) console.log(`${v.id} ${v.file}${v.line ? `:${v.line}` : ''}: ${v.message}`);
    console.log(bad.length ? `${bad.length} violation(s) of accepted decisions` : `decisions hold (${files.length} file(s), ${inForce(decisions).length} decision(s) in force)`);
    process.exit(bad.length ? 1 : 0);
  } else {
    console.error('usage: decisions.mjs --paths <path...> | --check [--base <ref>] [<file...>] | --list');
    process.exit(2);
  }
}
