// A builder and a test writer do not commit into each other's paths: the hook refuses it at the commit.
//   node factory/tools/rolehook.mjs install --role builder|test-writer --item work/<item> [--enable-worktree-config]
//       sets core.hooksPath for THIS worktree only, to a folder under the worktree's own git directory that holds
//       a pre-commit (this rule, then the repository's own pre-commit if it has one) and a wrapper for every other
//       hook in the repository's hooks folder (symlinks followed; a global or system core.hooksPath too), so those
//       (a task-ID commit-msg hook, say) keep firing; the hook runs a copy of this script kept in that folder
//   node factory/tools/rolehook.mjs remove     unsets the worktree's core.hooksPath: the shared hooks apply again
//   node <orchestrator checkout>/factory/tools/rolehook.mjs check --role builder|test-writer --item work/<item> --base <ref>
//       the same rule over the commits in <base>..HEAD, run with the cwd in the worktree and the orchestrator's own copy of
//       this script (the builder may edit the worktree's copy); <base> is the commit the role's run started from, because
//       the other role's legitimate commits sit on the same branch; the check straight after a run: a hook is skipped by --no-verify
//   node factory/tools/rolehook.mjs check --role ... --item ... --staged     the same rule over what is staged (what the hook runs)
// The rule, from the item's seal.json: the sealed files and folders are the test writer's, and so is seal.json itself;
// everything else is the builder's. A builder may not commit a sealed path or seal.json. A test writer may commit only the
// sealed paths and the item's own folder (its notes). Until the item is sealed there is nothing to refuse.
// The seal is read from the commit being built on (HEAD), then the tip of a range, then the working tree, never from what
// is being committed, so a builder cannot widen its own room by editing seal.json in the same commit.
// Per-worktree config needs `extensions.worktreeConfig` on in the repository; without it `git config --worktree` would change
// the shared config, so install stops and says so (or turns it on with --enable-worktree-config).
// A merge commit is checked against its first parent: what it changes there counts, so a sealed test edited inside a merge is found.
// A builder with no seal is an error (exit 2), not a pass: a builder only runs after sealing. The project root is the repository's top folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROLES = ['builder', 'test-writer'];
const FOLDER = 'rolehooks';
const MARK = 'rolehook.json';

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};
const gitOrThrow = (cwd, ...args) => {
  const r = git(cwd, ...args);
  if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err || 'failed'}`);
  return r.out;
};
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** The sealed paths of a seal.json record: { files, roots }. */
const sealed = (record) => ({ files: new Set(Object.keys(record?.files ?? {})), roots: record?.roots ?? [] });
const under = (p, dir) => p === dir || p.startsWith(`${dir.replace(/\/$/, '')}/`);

/** The item as a clean relative path inside the repository: no leading ./, no trailing /, not absolute, no .. segment. */
export function normItem(item) {
  const bad = () => new Error(`--item must be a relative path inside the repository, like work/<item> (got "${item}")`);
  if (typeof item !== 'string' || !item.trim()) throw bad();
  const clean = path.posix.normalize(item.trim().replace(/\\/g, '/')).replace(/\/+$/, '');
  if (!clean || clean === '.' || clean.startsWith('/') || /^[A-Za-z]:/.test(clean) || clean.split('/').includes('..')) throw bad();
  return clean;
}

/** The staged or committed paths this role may not touch. `record` is the item's seal.json, or null when it is not sealed. */
export function violations(role, item, record, paths) {
  if (!ROLES.includes(role)) throw new Error(`--role is one of ${ROLES.join(', ')}`);
  item = normItem(item);
  const sealPath = `${item}/seal.json`;
  const s = sealed(record);
  const isSealed = (p) => s.files.has(p) || s.roots.some((r) => under(p, r));
  if (role === 'builder') return paths.filter((p) => p === sealPath || isSealed(p));
  if (!record) return []; // the sealed paths are not known yet: nothing to hold the test writer to
  return paths.filter((p) => !(p === sealPath || isSealed(p) || under(p, item)));
}

const sealAt = (cwd, item, ref) => {
  const r = git(cwd, 'show', `${ref}:${item}/seal.json`);
  if (!r.ok) return null;
  try { return JSON.parse(r.out); } catch { return null; }
};
function sealFor(cwd, item, refs, role) {
  const rec = findSeal(cwd, item, refs);
  if (!rec && role === 'builder') throw new Error(`no seal.json for ${item} at ${refs.join(' or ')}: a builder runs only after the item is sealed (check --item, it is relative to the repository's top folder)`);
  return rec;
}
function findSeal(cwd, item, refs) {
  for (const ref of refs) { const rec = sealAt(cwd, item, ref); if (rec) return rec; }
  const file = path.join(cwd, item, 'seal.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

const names = (out) => out.split('\0').filter(Boolean);

/** The rule over what is staged. { paths: offending staged paths }. */
export function checkStaged(cwd, role, item) {
  item = normItem(item);
  const top = gitOrThrow(cwd, 'rev-parse', '--show-toplevel');
  const staged = names(gitOrThrow(top, 'diff', '--cached', '--name-only', '-z', '--no-renames'));
  const rec = sealFor(top, item, ['HEAD'], role);
  return { paths: violations(role, item, rec, staged) };
}

/** The rule over each commit in base..HEAD. { commits: [{ commit, subject, paths }] }, the offending ones only. */
export function checkRange(cwd, role, item, base) {
  item = normItem(item);
  const top = gitOrThrow(cwd, 'rev-parse', '--show-toplevel');
  const rec = sealFor(top, item, [base, 'HEAD'], role);
  const out = [];
  for (const line of gitOrThrow(top, 'rev-list', '--parents', '--reverse', `${base}..HEAD`).split('\n').filter(Boolean)) {
    const [c, first, second] = line.split(' ');
    // a merge: what it changes against its first parent; any other commit: what it changes against its parent
    const paths = second
      ? names(gitOrThrow(top, 'diff-tree', '--no-commit-id', '--name-only', '-r', '-z', '--no-renames', first, c))
      : names(gitOrThrow(top, 'diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', '--no-renames', c));
    const bad = violations(role, item, rec, paths);
    if (bad.length) out.push({ commit: c, subject: gitOrThrow(top, 'log', '-1', '--format=%s', c), paths: bad });
  }
  return { commits: out };
}

const RULE = {
  builder: 'a builder does not commit the test writer\'s paths: the sealed tests and the item\'s seal.json (factory/skills/testing; the seal is changed only by a reseal that says why)',
  'test-writer': 'a test writer commits only the sealed tests, the item\'s seal.json and the item\'s own folder; everything else is the builder\'s (factory/skills/testing)',
};
/** The refusal as the lines a person reads. */
export const refusal = (role, paths, where = '') => [`role rule (${role}${where}): ${RULE[role]}`, ...paths.map((p) => `  ${p}`)].join('\n');

const exec = (p) => { try { return fs.statSync(p).isFile() && (fs.accessSync(p, fs.constants.X_OK), true); } catch { return false; } };

/** Where the repository's own hooks are: the core.hooksPath of the local, global or system config (never this worktree's own), else <common git dir>/hooks. */
export function sharedHooks(cwd) {
  const common = gitOrThrow(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const set = git(cwd, 'config', '--show-scope', '--get-all', 'core.hooksPath');
  const lines = (set.ok ? set.out.split('\n') : []).map((l) => [l.split(/\s/, 1)[0], l.replace(/^\S+\s+/, '')]).filter(([scope, v]) => scope !== 'worktree' && v);
  if (lines.length) {
    const v = lines[lines.length - 1][1];
    const abs = v === '~' || v.startsWith('~/') ? path.join(os.homedir(), v.slice(1)) : v;
    return path.resolve(path.isAbsolute(abs) ? abs : path.join(gitOrThrow(cwd, 'rev-parse', '--show-toplevel'), abs));
  }
  return path.join(common, 'hooks');
}

/** Install the role's hooks for this worktree. Returns { folder, chained: the hook names it wraps }. */
export function install(cwd, role, item, { enableWorktreeConfig = false, script = fileURLToPath(import.meta.url), node = process.execPath } = {}) {
  if (!ROLES.includes(role)) throw new Error(`--role is one of ${ROLES.join(', ')}`);
  item = normItem(item);
  const top = gitOrThrow(cwd, 'rev-parse', '--show-toplevel');
  sealFor(top, item, ['HEAD'], role); // a builder with no seal is refused here, not held to nothing
  if (git(cwd, 'config', '--local', '--get', 'extensions.worktreeConfig').out !== 'true') {
    if (!enableWorktreeConfig) throw new Error('extensions.worktreeConfig is off, so a hooks path could not be set for this worktree alone: run "git config extensions.worktreeConfig true" in the repository, or pass --enable-worktree-config');
    gitOrThrow(cwd, 'config', '--local', 'extensions.worktreeConfig', 'true');
  }
  const shared = sharedHooks(cwd);
  const folder = path.join(gitOrThrow(cwd, 'rev-parse', '--absolute-git-dir'), FOLDER);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const put = (name, body) => { fs.writeFileSync(path.join(folder, name), `#!/bin/sh\n${body}`, { mode: 0o755 }); };
  const chained = [];
  for (const e of fs.existsSync(shared) ? fs.readdirSync(shared, { withFileTypes: true }) : []) {
    if (e.name.endsWith('.sample') || e.name === 'pre-commit' || !exec(path.join(shared, e.name))) continue;
    put(e.name, `exec ${sq(path.join(shared, e.name))} "$@"\n`);
    chained.push(e.name);
  }
  const own = path.join(shared, 'pre-commit');
  // the hook runs this copy, kept beside it in the git directory: not the worktree's script, which the builder can edit
  const copy = path.join(folder, 'rolehook.mjs');
  fs.copyFileSync(script, copy);
  put('pre-commit', `${sq(node)} ${sq(copy)} check --role ${sq(role)} --item ${sq(item)} --staged || exit 1\n${exec(own) ? `exec ${sq(own)} "$@"` : 'exit 0'}\n`);
  if (exec(own)) chained.push('pre-commit');
  fs.writeFileSync(path.join(folder, MARK), `${JSON.stringify({ role, item, shared, top, installedAt: new Date().toISOString() }, null, 2)}\n`);
  gitOrThrow(cwd, 'config', '--worktree', 'core.hooksPath', folder);
  return { folder, chained: chained.sort() };
}

/** Unset this worktree's hooks path, so the shared hooks apply again. Returns { removed, note }. */
export function remove(cwd) {
  const folder = path.join(gitOrThrow(cwd, 'rev-parse', '--absolute-git-dir'), FOLDER);
  const set = git(cwd, 'config', '--worktree', '--get', 'core.hooksPath');
  if (!set.ok) return { removed: false, note: 'no hooks path is set for this worktree' };
  if (path.resolve(set.out) !== path.resolve(folder)) return { removed: false, note: `this worktree's hooks path is ${set.out}, which rolehook did not set: left alone` };
  gitOrThrow(cwd, 'config', '--worktree', '--unset', 'core.hooksPath');
  fs.rmSync(folder, { recursive: true, force: true });
  return { removed: true, note: 'the shared hooks apply again' };
}

function flags(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(.+)$/);
    if (!m) throw new Error(`unexpected argument "${argv[i]}"`);
    if (['staged', 'enable-worktree-config'].includes(m[1])) o[m[1]] = true;
    else if (['role', 'item', 'base'].includes(m[1]) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) o[m[1]] = argv[++i];
    else throw new Error(`--${m[1]} is not an option here, or it is missing its value`);
  }
  return o;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const usage = 'usage: rolehook.mjs install --role builder|test-writer --item work/<item> [--enable-worktree-config] | remove | check --role ... --item ... --base <ref> | --staged';
  let o;
  try { o = flags(rest); } catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
  if (!['install', 'remove', 'check'].includes(cmd) || (cmd !== 'remove' && (!ROLES.includes(o.role) || !o.item))) { console.error(usage); process.exit(2); }
  const cwd = process.cwd();
  try {
    if (cmd === 'install') {
      const r = install(cwd, o.role, o.item, { enableWorktreeConfig: o['enable-worktree-config'] });
      console.log(`${o.role} hooks installed for this worktree only: ${r.folder}${r.chained.length ? `\nthe repository's own hooks still fire: ${r.chained.join(', ')}` : ''}`);
    } else if (cmd === 'remove') {
      const r = remove(cwd);
      console.log(r.note);
    } else if (o.staged) {
      const r = checkStaged(cwd, o.role, o.item);
      if (r.paths.length) { console.error(refusal(o.role, r.paths, ', staged')); process.exit(1); }
    } else {
      const base = o.base;
      if (!base) { console.error('check needs --base <the commit the run started from> (or --staged): the other role\'s legitimate commits are on the same branch'); process.exit(2); }
      const r = checkRange(cwd, o.role, o.item, base);
      if (r.commits.length) {
        console.error(`${r.commits.length} commit(s) in ${base.slice(0, 12)}..HEAD break the role rule`);
        for (const c of r.commits) console.error(`${c.commit.slice(0, 8)} ${c.subject}\n${refusal(o.role, c.paths).split('\n').slice(1).join('\n')}`);
        console.error(`rule: ${RULE[o.role]}`);
        process.exit(1);
      }
      console.log(`no commit in ${base.slice(0, 12)}..HEAD touches the other role's paths (${o.role}, ${o.item})`);
    }
  } catch (e) { console.error(e.message); process.exit(2); }
}
