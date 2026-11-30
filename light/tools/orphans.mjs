// Orphaned branches and worktrees: every branch and worktree with no owner or no end. Listing deletes nothing.
// factory/methods/branch-lifecycle.md is the method. The ledger is factory/branches.json:
//   { "<branch>": { item, session, opened, worktree?, closed? } }
//   node factory/tools/orphans.mjs [--main main] [--idle 3] [--json]   one line per finding; exit 1 when there is any
//   node factory/tools/orphans.mjs --remove <worktree> [--main main] [--dry-run]
//       removes ONE worktree, only when all hold: its branch has ended (merged, closed or archived in the ledger,
//       or it is a detached review copy); no process runs inside it; no container mounts it. Its ignored and
//       untracked files (not build output) are first copied to .local/archive/worktrees/<date>-<name>/.
//       Exit 0 removed (or would remove, with --dry-run); exit 1 refused, with every reason.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sections } from './criteria.mjs';

const DAY = 86_400_000;
const git = (root, args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
};

export function mainBranch(root, named) {
  for (const b of named ? [named] : ['main', 'master']) if (git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]).ok) return b;
  throw new Error(named ? `no branch "${named}"` : 'no main or master branch: pass --main <branch>');
}

export function ledger(root) {
  const f = path.join(root, 'factory', 'branches.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
}

const released = (root, item) => {
  const f = path.join(root, item, 'item.md');
  if (!fs.existsSync(f)) return null;
  const rel = (sections(fs.readFileSync(f, 'utf8')).Release ?? []).map((l) => l.trim()).filter((l) => l && !/^<!--.*-->$/.test(l));
  return rel.length > 0;
};

/** git worktree list --porcelain as [{ path, branch, detached, prunable }]. */
export function worktrees(root) {
  const out = [];
  let w = null;
  for (const line of git(root, ['worktree', 'list', '--porcelain']).out.split('\n')) {
    if (line.startsWith('worktree ')) { w = { path: line.slice(9), branch: null, detached: false, prunable: false }; out.push(w); }
    else if (w && line.startsWith('branch ')) w.branch = line.slice(7).replace(/^refs\/heads\//, '');
    else if (w && line === 'detached') w.detached = true;
    else if (w && line.startsWith('prunable')) w.prunable = true;
  }
  return out;
}

/** Every finding: { kind, name, suggest }. */
export function findings(root, { main, idleDays = 3, now = Date.now() } = {}) {
  const trunk = mainBranch(root, main);
  const book = ledger(root);
  const out = [];
  const refs = git(root, ['for-each-ref', 'refs/heads', '--format=%(refname:short)\t%(committerdate:unix)']).out.split('\n').filter(Boolean);
  for (const line of refs) {
    const [b, t] = line.split('\t');
    if (b === trunk) continue;
    const merged = git(root, ['merge-base', '--is-ancestor', b, trunk]).ok;
    const entry = book[b];
    if (merged) { out.push({ kind: 'merged, not deleted', name: b, suggest: `delete it (git branch -d ${b})` }); continue; }
    if (!entry) out.push({ kind: 'unregistered', name: b, suggest: 'register it in factory/branches.json, or give it an end' });
    if (entry?.closed) out.push({ kind: 'closed, not deleted', name: b, suggest: `archive or delete it; closed: ${entry.closed}` });
    if (entry?.item && released(root, entry.item) === null) out.push({ kind: 'no item', name: b, suggest: `${entry.item} does not exist: correct the ledger or close the branch` });
    if (entry?.item && released(root, entry.item) === true) out.push({ kind: 'released, not merged', name: b, suggest: `merge it: ${entry.item} is released` });
    if (now - Number(t) * 1000 > idleDays * DAY) out.push({ kind: 'idle', name: b, suggest: `no commit in ${Math.floor((now - Number(t) * 1000) / DAY)} days: merge, close or archive (the owner's word)` });
  }
  const top = path.resolve(git(root, ['rev-parse', '--show-toplevel']).out || root);
  for (const w of worktrees(root)) {
    if (path.resolve(w.path) === top) continue;
    if (w.prunable) out.push({ kind: 'worktree prunable', name: w.path, suggest: 'git worktree prune, after archiving its ignored files' });
    else if (w.detached) out.push({ kind: 'worktree detached', name: w.path, suggest: 'a review copy left behind: archive its ignored files, then remove it' });
  }
  return out;
}

// ---------------------------------------------------------------- removing one worktree, safely

/** Folders that are build output: not archived. */
const BUILD = /(^|\/)(node_modules|\.venv|venv|__pycache__|bin|obj|dist|build|target|coverage|\.angular|\.next|\.pytest_cache|\.mypy_cache|\.gradle)(\/|$)/;

const inside = (dir, p) => { const r = path.relative(dir, p); return r === '' || (!!r && !r.startsWith('..') && !path.isAbsolute(r)); };

/** Processes whose working directory, or whose command line, is inside dir: [{ pid, what }]. */
export function processesIn(dir) {
  const out = [];
  const l = spawnSync('lsof', ['-a', '-d', 'cwd', '-F', 'pn'], { encoding: 'utf8' });
  let pid = null;
  for (const line of (l.stdout ?? '').split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== process.pid && inside(dir, line.slice(1))) out.push({ pid, what: `working directory ${line.slice(1)}` });
  }
  const ps = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
  for (const line of (ps.stdout ?? '').split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/);
    if (m && Number(m[1]) !== process.pid && m[2].includes(dir) && !m[2].includes('orphans.mjs') && !out.some((o) => o.pid === Number(m[1]))) out.push({ pid: Number(m[1]), what: m[2].slice(0, 120) });
  }
  return out;
}

/** Containers with a mount inside dir: { checked, found: [name] }. Without docker, checked is false. */
export function mountsIn(dir) {
  const ids = spawnSync('docker', ['ps', '-q'], { encoding: 'utf8' });
  if (ids.status !== 0) return { checked: false, found: [] };
  const found = [];
  for (const id of (ids.stdout ?? '').split('\n').filter(Boolean)) {
    const r = spawnSync('docker', ['inspect', '-f', '{{.Name}}{{range .Mounts}}|{{.Source}}{{end}}', id], { encoding: 'utf8' });
    const [name, ...sources] = (r.stdout ?? '').trim().split('|');
    if (sources.some((s) => inside(dir, s))) found.push(name.replace(/^\//, ''));
  }
  return { checked: true, found };
}

/** Ignored and untracked paths in the worktree that are not build output, relative to it. */
export function toArchive(wt) {
  const r = spawnSync('git', ['status', '--porcelain', '--ignored', '--untracked-files=all'], { cwd: wt, encoding: 'utf8' });
  return (r.stdout ?? '').split('\n').filter((l) => l.startsWith('?? ') || l.startsWith('!! '))
    .map((l) => l.slice(3).replace(/^"|"$/g, '')).filter((p) => !BUILD.test(p));
}

function copyInto(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    for (const e of fs.readdirSync(src)) if (!BUILD.test(e)) copyInto(path.join(src, e), path.join(dest, e));
  } else if (st.isFile()) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); }
}

/**
 * Remove one worktree after its checks: { removed, refused: [reason], archived: [path], archiveDir, notes: [note] }.
 * probes lets a test replace the process and container checks.
 */
export function removeWorktree(root, wtPath, { main, dryRun = false, now = new Date(), probes = { processesIn, mountsIn } } = {}) {
  const wt = path.resolve(wtPath);
  const top = path.resolve(git(root, ['rev-parse', '--show-toplevel']).out || root);
  const res = { removed: false, refused: [], archived: [], archiveDir: null, notes: [] };
  const w = worktrees(root).find((x) => path.resolve(x.path) === wt);
  if (!w) { res.refused.push(`${wt} is not a worktree of this project`); return res; }
  if (wt === top) { res.refused.push('that is the main checkout'); return res; }
  const trunk = mainBranch(root, main);
  const book = ledger(root);
  if (!w.detached && w.branch) {
    const b = w.branch;
    const merged = git(root, ['merge-base', '--is-ancestor', b, trunk]).ok;
    const archivedTag = git(root, ['rev-parse', '--verify', '--quiet', `refs/tags/archive/${b}`]).ok;
    const closed = Boolean(book[b]?.closed);
    if (!merged && !closed && !archivedTag) {
      res.refused.push(`branch ${b} has work not on ${trunk} and no end in the ledger: merging, closing or archiving it is the owner's word, first`);
    }
  }
  const procs = probes.processesIn(wt);
  for (const p of procs) res.refused.push(`process ${p.pid} runs inside it (${p.what})`);
  const mounts = probes.mountsIn(wt);
  if (!mounts.checked) res.notes.push('containers not checked: docker is not available');
  for (const m of mounts.found) res.refused.push(`container ${m} mounts a path inside it`);
  const files = toArchive(wt);
  res.archived = files;
  if (res.refused.length) return res;
  const stampDay = now.toISOString().slice(0, 10);
  res.archiveDir = path.join(top, '.local', 'archive', 'worktrees', `${stampDay}-${path.basename(wt)}`);
  if (dryRun) return res;
  for (const f of files) copyInto(path.join(wt, f), path.join(res.archiveDir, f));
  const rm = git(root, ['worktree', 'remove', '--force', wt]);
  if (!rm.ok) { res.refused.push(`git worktree remove failed; the archive is at ${res.archiveDir}`); return res; }
  res.removed = true;
  if (w.branch && book[w.branch]) {
    book[w.branch] = { ...book[w.branch], worktree_removed: stampDay, worktree_archive: path.relative(top, res.archiveDir) };
    fs.writeFileSync(path.join(top, 'factory', 'branches.json'), `${JSON.stringify(book, null, 2)}\n`);
  }
  return res;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  if (args.includes('--remove')) {
    const r = removeWorktree(process.cwd(), opt('--remove'), { main: opt('--main'), dryRun: args.includes('--dry-run') });
    r.notes.forEach((n) => console.log(`note: ${n}`));
    if (r.refused.length) { console.log('refused:'); r.refused.forEach((x) => console.log(`- ${x}`)); process.exit(1); }
    console.log(`${args.includes('--dry-run') ? 'would archive' : 'archived'} ${r.archived.length} file(s) to ${r.archiveDir}`);
    console.log(args.includes('--dry-run') ? 'would remove the worktree (dry run: nothing changed)' : 'removed');
    process.exit(0);
  }
  const f = findings(process.cwd(), { main: opt('--main'), idleDays: Number(opt('--idle') ?? 3) });
  if (args.includes('--json')) console.log(JSON.stringify(f, null, 2));
  else if (!f.length) console.log('no orphans');
  else { f.forEach((x) => console.log(`${x.kind}\t${x.name}\t${x.suggest}`)); console.log(`\n${f.length} findings; nothing was deleted`); }
  process.exit(f.length ? 1 : 0);
}
