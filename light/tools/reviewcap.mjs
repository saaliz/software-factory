// The cap on review rounds for a docs or process branch: one full review and one delta, then the owner.
//   node factory/tools/reviewcap.mjs --ledger <usage.jsonl> --branch <b> --repo <dir> [--base <ref>] [--config <file>]
//        [--owner-override <record>] [--json]
// A branch is DOCS only when every path it changes is under a docRoot AND none matches a protected pattern; anything else is CODE,
// and so is a branch that changes nothing. A code branch is never capped here. A docs branch that already has 2 or more review
// records in the ledger (kind "review", reviewOf <branch>) is refused with exit 4: a third round needs the owner's words, named
// with --owner-override <record> (a decision file or id), which a runner keeps in the review's ledger line.
// Prints the classification (and as JSON with --json: { changeKind, earlier, ... }); exit 2 on bad usage or a bad config.
// The config is factory/review-cap.json (the kit's default is core/review-cap.json): { "docRoots": [...], "protected": [...] }.
// A protected pattern matches whole path segments, in any case, from any depth: `*` is any run of characters inside a segment,
// `**` any run across segments, a trailing `/` a folder. "*acl*" also matches "oracle": the doubt goes to CODE, never to the cap.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The kit's default config; core/review-cap.json says the same, and a test holds the two together. */
export const DEFAULTS = {
  docRoots: ['docs/', 'factory/', 'work/', '.claude/'],
  protected: ['*contract*', 'schema.sql', 'openapi*.yaml', 'events*.yaml', 'screens.yaml', 'docs/adr/', '*migration*', '*access*', '*tenant*', '*acl*'],
};
export const CAP = 2;
export const DEFAULT_CONFIG = path.join('factory', 'review-cap.json');

/** The config's problems; empty when it is usable. */
export function configProblems(c) {
  const out = [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['the config is not a JSON object with "docRoots" and "protected"'];
  for (const key of Object.keys(c)) if (!['docRoots', 'protected'].includes(key)) out.push(`unknown key "${key}": only docRoots and protected`);
  for (const key of ['docRoots', 'protected']) {
    if (!Array.isArray(c[key])) { out.push(`"${key}" is missing or not a list of strings`); continue; }
    c[key].forEach((v, i) => {
      if (typeof v !== 'string' || !v.trim()) out.push(`${key}[${i}] is not a non-empty string`);
      else if (/^[/\\]|\.\.|\\|:/.test(v)) out.push(`${key}[${i}] "${v}" must be a relative path with forward slashes and no ".."`);
    });
  }
  if (Array.isArray(c.docRoots) && !c.docRoots.length) out.push('"docRoots" is empty: no path could ever be docs, so no branch is capped; list the folders that hold docs');
  return out;
}

/** The config at `file`, else the kit defaults when there is no file. Throws with every problem when it is not valid. */
export function loadConfig(file) {
  if (!file || !fs.existsSync(file)) return structuredClone(DEFAULTS);
  let c;
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file} is not valid JSON: ${e.message}`); }
  const problems = configProblems(c);
  if (problems.length) throw new Error(`${file}:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return c;
}

const escape = (s) => s.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
/** A protected pattern as a regular expression over a lower-case path. */
const matcher = (pattern) => {
  const body = pattern.toLowerCase().replace(/^\.\//, '').replace(/\/+$/, '').split('**').map((part) => part.split('*').map(escape).join('[^/]*')).join('.*');
  return new RegExp(`(^|/)${body}(/|$)`);
};

/** { changeKind: 'docs' | 'code', why } for a list of changed paths. */
export function classify(paths, config = DEFAULTS) {
  if (!paths.length) return { changeKind: 'code', why: 'it changes no path' };
  const roots = config.docRoots.map((r) => r.replace(/^\.\//, '').replace(/\/?$/, '/'));
  const guards = config.protected.map((p) => [p, matcher(p)]);
  for (const p of paths) {
    const hit = guards.find(([, re]) => re.test(p.toLowerCase()));
    if (hit) return { changeKind: 'code', why: `${p} matches the protected pattern "${hit[0]}"` };
  }
  const outside = paths.find((p) => !roots.some((r) => p.startsWith(r)));
  if (outside) return { changeKind: 'code', why: `${outside} is not under a docRoot (${roots.join(', ')})` };
  return { changeKind: 'docs', why: `every path is under ${roots.join(', ')} and none is protected` };
}

const git = (repo, ...args) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });

/** The paths the branch changes against its base (the merge base with it). Renames list both names. */
export function changedPaths(repo, branch, base) {
  let b = base;
  if (!b) {
    for (const ref of ['origin/HEAD', 'main', 'master']) if (git(repo, 'rev-parse', '--verify', '-q', `${ref}^{commit}`).status === 0) { b = ref; break; }
    if (!b) throw new Error('no --base given and no origin/HEAD, main or master to compare with');
  }
  const r = git(repo, 'diff', '--name-only', '-z', '--no-renames', `${b}...${branch}`);
  if (r.status !== 0) throw new Error(`git diff ${b}...${branch}: ${(r.stderr ?? '').trim() || 'failed'}`);
  return r.stdout.split('\0').filter(Boolean);
}

/** The review records the ledger holds for the branch. */
export function earlierReviews(ledger, branch) {
  if (!ledger || !fs.existsSync(ledger)) return [];
  return fs.readFileSync(ledger, 'utf8').split(/\r?\n/).flatMap((line) => {
    try { const o = JSON.parse(line); return o?.kind === 'review' && o.reviewOf === branch ? [o] : []; } catch { return []; }
  });
}

// A record of the owner's words: a decision id, or a file that is there.
const RECORD = /^[A-Z]{2,}(-[A-Z0-9]+)*-\d[\w.-]*$/;

/** The ruling for a review of `branch`. { changeKind, why, earlier, refused, reason, ownerOverride }. */
export function reviewCap({ ledger, branch, repo, base, config, ownerOverride }) {
  if (!branch) throw new Error('--branch is needed');
  if (!repo) throw new Error('--repo is needed');
  const cfg = typeof config === 'object' && config ? config : loadConfig(config ?? path.join(repo, DEFAULT_CONFIG));
  if (ownerOverride !== undefined && !(RECORD.test(String(ownerOverride).trim()) || fs.existsSync(path.resolve(repo, String(ownerOverride))))) {
    throw new Error(`--owner-override "${ownerOverride}" names no record: give the decision id or the file that holds the owner's words`);
  }
  const { changeKind, why } = classify(changedPaths(repo, branch, base), cfg);
  const earlier = earlierReviews(ledger, branch).length;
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
  const usage = 'usage: reviewcap.mjs --ledger <usage.jsonl> --branch <b> --repo <dir> [--base <ref>] [--config <file>] [--owner-override <record>] [--json]';
  let o;
  try { o = flags(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
  if (!o.ledger || !o.branch || !o.repo) { console.error(usage); process.exit(2); }
  try {
    const r = reviewCap(o);
    if (o.json) console.log(JSON.stringify(r));
    else console.log(`${o.branch}: ${r.changeKind} (${r.why}); ${r.earlier} earlier review record${r.earlier === 1 ? '' : 's'}${r.ownerOverride ? `; owner override ${r.ownerOverride}` : ''}`);
    if (r.refused) { console.error(r.reason); process.exit(4); }
  } catch (e) { console.error(e.message); process.exit(2); }
}
