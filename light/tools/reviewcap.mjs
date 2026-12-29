// The cap on review rounds for a docs or process branch: one full review and one delta, then the owner.
//   node factory/tools/reviewcap.mjs [--ledger <usage.jsonl>] --branch <b> --repo <dir> [--base <ref>] [--config <file>]
//        [--owner-override <record>] [--json]
// A branch is DOCS only when every path it changes has a docExtensions extension (default .md and .txt), is under a docRoot, is not
// executable and matches no protected pattern; anything else is CODE, and so is a branch that changes nothing. A code branch is never capped here. A docs branch that already has 2 or more review
// records in the ledger (kind "review", reviewOf <branch>) is refused with exit 4: a third round needs the owner's words, named
// with --owner-override <record> (a decision file or id), which a runner keeps in the review's ledger line.
// Prints the classification (and as JSON with --json: { changeKind, earlier, ... }); exit 2 on bad usage or a bad config.
// The config is factory/review-cap.json (the kit's default is core/review-cap.json): { "docRoots": [...], "protected": [...] }.
// The kit's protected list is always merged in (a config can add to it, never empty it), docExtensions can only be narrowed, and the
// config is read from the BASE ref, not the branch under review: the branch cannot choose its own class. The ledger is one per project,
// the top of the git common dir (shared by every worktree), unless --ledger names one; branch names are compared without refs/heads/ or origin/.
// A protected pattern matches whole path segments, in any case, from any depth: `*` is any run of characters inside a segment,
// `**` any run across segments, a trailing `/` a folder. "*acl*" also matches "oracle": the doubt goes to CODE, never to the cap.
import { loadConfig as loadSettings, filled } from './settings.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The kit's default config; core/review-cap.json says the same, and a test holds the two together. */
export const DEFAULTS = {
  docRoots: ['docs/', 'factory/', 'work/', '.claude/'],
  docExtensions: ['.md', '.txt'],
  protected: ['*contract*', 'schema.sql', 'openapi*.y*ml', 'events*.y*ml', 'screens.y*ml', '*adr*', '*migration*', '*access*', '*tenant*', '*acl*',
    'review-cap.json', '.claude/settings*', 'settings*.json', '.claude/hooks/'],
};
export const CAP = 2;
export const DEFAULT_CONFIG = path.join('factory', 'review-cap.json');

/** The config's problems; empty when it is usable. */
export function configProblems(c) {
  const out = [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['the config is not a JSON object with "docRoots" and "protected"'];
  for (const key of Object.keys(c)) if (!['docRoots', 'protected', 'docExtensions'].includes(key)) out.push(`unknown key "${key}": only docRoots, protected and docExtensions`);
  for (const key of ['docRoots', 'protected', 'docExtensions']) {
    if (key === 'docExtensions' && c[key] === undefined) continue;
    if (!Array.isArray(c[key])) { out.push(`"${key}" is missing or not a list of strings`); continue; }
    c[key].forEach((v, i) => {
      if (typeof v !== 'string' || !v.trim()) out.push(`${key}[${i}] is not a non-empty string`);
      else if (key === 'docExtensions' ? !/^\.\w+$/.test(v) : /^[/\\]|\.\.|\\|:/.test(v)) out.push(`${key}[${i}] "${v}" must be ${key === 'docExtensions' ? 'an extension like ".md"' : 'a relative path with forward slashes and no ".."'}`);
    });
  }
  if (Array.isArray(c.docRoots) && !c.docRoots.length) out.push('"docRoots" is empty: no path could ever be docs, so no branch is capped; list the folders that hold docs');
  return out;
}

/** A config with the kit's protected list merged in (it can add, never empty it) and docExtensions only narrowed. */
export function withDefaults(c) {
  const lower = (list) => list.map((x) => x.toLowerCase());
  return {
    docRoots: c.docRoots,
    docExtensions: c.docExtensions ? DEFAULTS.docExtensions.filter((e) => lower(c.docExtensions).includes(e)) : [...DEFAULTS.docExtensions],
    protected: [...DEFAULTS.protected, ...c.protected.filter((p) => !DEFAULTS.protected.includes(p))],
  };
}

const parseConfig = (text, where) => {
  let c;
  try { c = JSON.parse(text); } catch (e) { throw new Error(`${where} is not valid JSON: ${e.message}`); }
  const problems = configProblems(c);
  if (problems.length) throw new Error(`${where}:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return withDefaults(c);
};

/** The config at `file`, else the kit defaults when there is no file. Throws with every problem when it is not valid. */
export function loadConfig(file) {
  if (!file || !fs.existsSync(file)) return structuredClone(DEFAULTS);
  return parseConfig(fs.readFileSync(file, 'utf8'), file);
}

/** The config as committed at `ref` (the base of the review), else the kit defaults: the branch under review cannot change its own class. */
export function loadConfigAt(repo, ref) {
  const r = git(repo, 'show', `${ref}:${DEFAULT_CONFIG.replace(/\\/g, '/')}`);
  if (r.status !== 0) return structuredClone(DEFAULTS);
  return parseConfig(r.stdout, `${ref}:${DEFAULT_CONFIG}`);
}

const git = (repo, ...args) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

const escape = (s) => s.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
/** A protected pattern as a regular expression over a lower-case path. */
const matcher = (pattern) => {
  const body = pattern.toLowerCase().replace(/^\.\//, '').replace(/\/+$/, '').split('**').map((part) => part.split('*').map(escape).join('[^/]*')).join('.*');
  return new RegExp(`(^|/)${body}(/|$)`);
};

/** { changeKind: 'docs' | 'code', why } for a list of changed paths; `executable` is the set of paths that are, or were, executable files. */
export function classify(paths, config = DEFAULTS, executable = new Set()) {
  if (!paths.length) return { changeKind: 'code', why: 'it changes no path' };
  config = withDefaults(config); // the kit's protected list always applies
  const roots = config.docRoots.map((r) => r.replace(/^\.\//, '').replace(/\/?$/, '/'));
  const guards = config.protected.map((p) => [p, matcher(p)]);
  for (const p of paths) {
    const hit = guards.find(([, re]) => re.test(p.toLowerCase()));
    if (hit) return { changeKind: 'code', why: `${p} matches the protected pattern "${hit[0]}"` };
  }
  const outside = paths.find((p) => !roots.some((r) => p.startsWith(r)));
  if (outside) return { changeKind: 'code', why: `${outside} is not under a docRoot (${roots.join(', ')})` };
  const exts = config.docExtensions.map((e) => e.toLowerCase());
  const notDoc = paths.find((p) => !exts.includes(path.posix.extname(p).toLowerCase()));
  if (notDoc) return { changeKind: 'code', why: `${notDoc} is not a docs file (${exts.join(', ')})` };
  const exe = paths.find((p) => executable.has(p));
  if (exe) return { changeKind: 'code', why: `${exe} is an executable file` };
  return { changeKind: 'docs', why: `every path is under ${roots.join(', ')} and none is protected` };
}


/** The base ref of a review: --base, else the main branch the main checkout's settings name (not the reviewed branch's), else origin/HEAD, main or master. */
export function resolveBase(repo, base) {
  if (base) return base;
  const named = loadSettings(path.dirname(path.dirname(path.dirname(sharedLedger(repo))))).config.mainBranch;
  if (filled(named)) {
    if (git(repo, 'rev-parse', '--verify', '-q', `${named}^{commit}`).status === 0) return named;
    throw new Error(`no --base given, and the main branch "${named}" is not in this repository`);
  }
  for (const ref of ['origin/HEAD', 'main', 'master']) if (git(repo, 'rev-parse', '--verify', '-q', `${ref}^{commit}`).status === 0) return ref;
  throw new Error('no --base given and no origin/HEAD, main or master to compare with');
}

/** The paths the branch changes against its base (the merge base with it). Renames list both names. */
export function changedPaths(repo, branch, base) {
  const b = resolveBase(repo, base);
  const r = git(repo, 'diff', '--name-only', '-z', '--no-renames', `${b}...${branch}`);
  if (r.status !== 0) throw new Error(`git diff ${b}...${branch}: ${(r.stderr ?? '').trim() || 'failed'}`);
  return r.stdout.split('\0').filter(Boolean);
}

/** The changed paths that are, or were, executable files (mode 100755 before or after). */
export function executablePaths(repo, branch, base) {
  const b = resolveBase(repo, base);
  const r = git(repo, 'diff', '--raw', '-z', '--no-renames', `${b}...${branch}`);
  if (r.status !== 0) throw new Error(`git diff ${b}...${branch}: ${(r.stderr ?? '').trim() || 'failed'}`);
  const parts = r.stdout.split('\0').filter(Boolean);
  const out = new Set();
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [oldMode, newMode] = parts[i].slice(1).split(' ');
    if (oldMode === '100755' || newMode === '100755') out.add(parts[i + 1]);
  }
  return out;
}

/** A branch name without refs/heads/, refs/remotes/ or origin/: the spellings of one branch compare equal. */
export const normBranch = (b) => String(b ?? '').trim().replace(/^refs\/(heads|remotes)\//, '').replace(/^origin\//, '');

/** One spelling per folder: through a link, in a Windows short name or in another case it is the same folder. */
export const realDir = (p) => { try { return fs.realpathSync.native(path.resolve(p)); } catch { return path.resolve(p); } };

/** The project's one ledger: <top of the git common dir>/.local/factory/usage.jsonl, shared by every worktree; the repo's own when it is not a git repository. */
export function sharedLedger(repo) {
  const r = git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const top = r.status === 0 && r.stdout.trim() ? path.dirname(r.stdout.trim()) : repo;
  return path.join(realDir(top), '.local', 'factory', 'usage.jsonl');
}

/** The review records the ledger holds for the branch. */
export function earlierReviews(ledger, branch) {
  if (!ledger || !fs.existsSync(ledger)) return [];
  const want = normBranch(branch);
  return fs.readFileSync(ledger, 'utf8').split(/\r?\n/).flatMap((line) => {
    try { const o = JSON.parse(line); return o?.kind === 'review' && normBranch(o.reviewOf) === want ? [o] : []; } catch { return []; }
  });
}

// A record of the owner's words: a decision id, or a file that is there.
const RECORD = /^[A-Z]{2,}(-[A-Z0-9]+)*-\d[\w.-]*$/;

/** The ruling for a review of `branch`. { changeKind, why, earlier, refused, reason, ownerOverride }. */
export function reviewCap({ ledger, branch, repo, base, config, ownerOverride }) {
  if (!branch) throw new Error('--branch is needed');
  if (!repo) throw new Error('--repo is needed');
  const b = resolveBase(repo, base);
  // an object or a file named by the caller is used (merged with the kit's list); otherwise the config at the base ref, never the branch's own
  const cfg = typeof config === 'object' && config ? withDefaults(config) : config ? loadConfig(config) : loadConfigAt(repo, b);
  if (ownerOverride !== undefined && !(RECORD.test(String(ownerOverride).trim()) || fs.existsSync(path.resolve(repo, String(ownerOverride))))) {
    throw new Error(`--owner-override "${ownerOverride}" names no record: give the decision id or the file that holds the owner's words`);
  }
  const { changeKind, why } = classify(changedPaths(repo, branch, b), cfg, executablePaths(repo, branch, b));
  const earlier = earlierReviews(ledger ?? sharedLedger(repo), branch).length;
  const capped = changeKind === 'docs' && earlier >= CAP;
  const override = capped && ownerOverride !== undefined ? String(ownerOverride).trim() : undefined;
  return {
    changeKind, why, earlier, ...(override ? { ownerOverride: override } : {}),
    refused: capped && !override,
    reason: capped && !override
      ? `${branch} is a docs branch (${why}) with ${earlier} earlier review records: the cap is one full review and one delta. A third round needs the owner: ask, record the answer, then run again with --owner-override <record>`
      : undefined,
  };
}

function flags(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(.+)$/);
    if (!m) throw new Error(`unexpected argument "${argv[i]}"`);
    const key = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (m[1] === 'json') o.json = true;
    else if (['ledger', 'branch', 'repo', 'base', 'config', 'owner-override'].includes(m[1]) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) o[key] = argv[++i];
    else throw new Error(`--${m[1]} is not an option here, or it is missing its value`);
  }
  return o;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const usage = 'usage: reviewcap.mjs [--ledger <usage.jsonl>] --branch <b> --repo <dir> [--base <ref>] [--config <file>] [--owner-override <record>] [--json]';
  let o;
  try { o = flags(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
  if (!o.branch || !o.repo) { console.error(usage); process.exit(2); }
  try {
    const r = reviewCap(o);
    if (o.json) console.log(JSON.stringify(r));
    else console.log(`${o.branch}: ${r.changeKind} (${r.why}); ${r.earlier} earlier review record${r.earlier === 1 ? '' : 's'}${r.ownerOverride ? `; owner override ${r.ownerOverride}` : ''}`);
    if (r.refused) { console.error(r.reason); process.exit(4); }
  } catch (e) { console.error(e.message); process.exit(2); }
}
