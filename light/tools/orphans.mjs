// Orphaned branches and worktrees: every branch and worktree with no owner or no end. Listing deletes nothing.
// factory/methods/branch-lifecycle.md is the method. The ledger is factory/branches.json:
//   { "<branch>": { item, session, opened, worktree?, closed? } }
//   node factory/tools/orphans.mjs [--main main] [--idle 3] [--json]   one line per finding; exit 1 when there is any
//   node factory/tools/orphans.mjs --remove <worktree> [--main main] [--dry-run] [--no-docker]
//       removes ONE worktree, only when all hold: its branch has ended (merged; closed in the ledger; or archived by
//       an archive/<branch> tag that holds its tip; or it is a detached review copy); no process uses it (lsof: open
//       files and working directories; command lines); no container mounts it or a folder above it. A probe that
//       cannot run refuses. Ignored and untracked files (not build output) are first copied to
//       .local/archive/worktrees/<date>-<name>/ and read back, and the process and container checks run again before
//       removal. Never: the main checkout, a symbolic link, or a worktree the ledger marks "protected". The branch is kept.
//       Exit 0 removed (or would remove, with --dry-run); exit 1 refused, with every reason.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sections } from './criteria.mjs';
import { windowsProcessesIn } from './windows-processes.mjs';
import { withLock, writeAtomic } from './lockfile.mjs';
import { loadConfig, filled } from './settings.mjs';

const DAY = 86_400_000;
// One spelling per folder: a path through a link (macOS /var), in a Windows short name (RUNNER~1) or in another case is the same folder.
const real = (p) => { try { return fs.realpathSync.native(path.resolve(p)); } catch { return path.resolve(p); } };
const git = (root, args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
};

/** The main branch: --main, else the project's "mainBranch" setting, else main or master. */
export function mainBranch(root, named) {
  const set = named ?? settingMain(root);
  for (const b of set ? [set] : ['main', 'master']) if (git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]).ok) return b;
  throw new Error(set ? `no branch "${set}"${named ? '' : ' (the "mainBranch" setting in factory/harness.json)'}` : 'no main or master branch: pass --main <branch>, or set "mainBranch" in factory/harness.json');
}
const settingMain = (root) => { try { const v = loadConfig(root).config.mainBranch; return filled(v) ? v : undefined; } catch { return undefined; } };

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

/** git worktree list --porcelain as [{ path, branch, detached, prunable }]. The path is in the machine's own form: on Windows git prints C:/a/b, and this gives C:\a\b. */
export function worktrees(root) {
  const out = [];
  let w = null;
  for (const line of git(root, ['worktree', 'list', '--porcelain']).out.split('\n')) {
    if (line.startsWith('worktree ')) { w = { path: real(line.slice(9)), branch: null, detached: false, prunable: false }; out.push(w); }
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
  const top = real(git(root, ['rev-parse', '--show-toplevel']).out || root);
  for (const w of worktrees(root)) {
    if (w.path === top) continue;
    if (w.prunable) out.push({ kind: 'worktree prunable', name: w.path, suggest: 'git worktree prune, after archiving its ignored files' });
    else if (w.detached) out.push({ kind: 'worktree detached', name: w.path, suggest: 'a review copy left behind: archive its ignored files, then remove it' });
  }
  return out;
}

// ---------------------------------------------------------------- removing one worktree, safely

/** Folders that are build output: not archived. */
const BUILD = /(^|\/)(node_modules|\.venv|venv|__pycache__|bin|obj|dist|build|target|coverage|\.angular|\.next|\.pytest_cache|\.mypy_cache|\.gradle)(\/|$)/;

const inside = (dir, p) => { const r = path.relative(dir, p); return r === '' || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };

/**
 * Processes using dir: a working directory, an open file or a command line inside it.
 * { checked, found: [{ pid, what }] }: checked is false when lsof could not run, and then nothing is known.
 */
export function processesIn(dir) {
  if (process.platform === 'win32') return windowsProcessesIn(dir);
  const out = [];
  const l = spawnSync('lsof', ['-nP', '-F', 'pn'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (l.error || !l.stdout) return { checked: false, found: [] };
  let pid = null;
  for (const line of l.stdout.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== process.pid && inside(dir, line.slice(1)) && !out.some((o) => o.pid === pid)) out.push({ pid, what: `has ${line.slice(1)} open` });
  }
  const ps = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
  // Both halves must run: a process seen only by its command line is missed when ps fails.
  if (ps.error || ps.status !== 0 || !ps.stdout) return { checked: false, found: out };
  for (const line of ps.stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/);
    if (m && Number(m[1]) !== process.pid && m[2].includes(dir) && !m[2].includes('orphans.mjs') && !out.some((o) => o.pid === Number(m[1]))) out.push({ pid: Number(m[1]), what: m[2].slice(0, 120) });
  }
  return { checked: true, found: out };
}

/**
 * Containers mounting dir, a path inside it, or a folder above it: { checked, absent, found: [name] }.
 * absent: docker is not installed, so no container can use it. checked false: docker is there but did not answer.
 */
export function mountsIn(dir, { noDocker = false } = {}, running = containers({ noDocker })) {
  const found = running.list.filter((c) => c.sources.some((s) => s && (inside(dir, s) || inside(s, dir)))).map((c) => c.name);
  return { checked: running.checked, absent: running.absent, found };
}

/** Every running container and what it mounts, asked once: { checked, absent, list: [{ name, sources }] }. */
export function containers({ noDocker = false, run = spawnSync } = {}) {
  const v = run('docker', ['--version'], { encoding: 'utf8' });
  // Not installed only if the command is missing AND no docker socket exists; anything else is a failed check.
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const socket = [
    '/var/run/docker.sock', '/run/docker.sock',
    path.join(process.env.HOME ?? '', '.docker', 'run', 'docker.sock'),
    path.join(process.env.HOME ?? '', '.docker', 'desktop', 'docker.sock'),
    path.join(process.env.HOME ?? '', '.colima', 'default', 'docker.sock'),
    process.env.XDG_RUNTIME_DIR && path.join(process.env.XDG_RUNTIME_DIR, 'docker.sock'),
    uid !== null && `/run/user/${uid}/docker.sock`,
  ].filter(Boolean).some((s) => fs.existsSync(s));
  // A daemon can listen on a socket no list knows, so a missing command is "absent" only on the caller's word.
  if (v.error) return { checked: false, absent: noDocker && v.error.code === 'ENOENT' && !socket && !process.env.DOCKER_HOST, list: [] };
  const ids = run('docker', ['ps', '-q'], { encoding: 'utf8' });
  if (ids.status !== 0) return { checked: false, absent: false, list: [] };
  const list = [];
  for (const id of (ids.stdout ?? '').split('\n').filter(Boolean)) {
    const r = run('docker', ['inspect', '-f', '{{.Name}}{{range .Mounts}}|{{.Source}}{{end}}', id], { encoding: 'utf8' });
    // A container removed since the list was read mounts nothing: test runs start and drop them all the time.
    if (r.status !== 0 && /no such (object|container)/i.test(r.stderr ?? '')) continue;
    if (r.status !== 0) return { checked: false, absent: false, list };
    const [name, ...sources] = (r.stdout ?? '').trim().split('|');
    list.push({ name: name.replace(/^\//, ''), sources });
  }
  return { checked: true, absent: false, list };
}

/** Ignored and untracked paths in the worktree that are not build output, relative to it; null when git failed. */
export function toArchive(wt) {
  const r = spawnSync('git', ['status', '--porcelain', '-z', '--ignored', '--untracked-files=all'], { cwd: wt, encoding: 'utf8' });
  if (r.status !== 0) return null;
  return (r.stdout ?? '').split('\0').filter((l) => l.startsWith('?? ') || l.startsWith('!! '))
    .map((l) => l.slice(3)).filter((p) => p && !BUILD.test(p));
}

function copyInto(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    for (const e of fs.readdirSync(src)) if (!BUILD.test(e)) copyInto(path.join(src, e), path.join(dest, e));
  } else if (st.isFile()) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); }
}

/**
 * Remove one worktree after its checks: { removed, refused: [reason], archived: [path], archiveDir, notes: [note] }.
 * probes lets a test replace the process and container checks, and act after the copy (afterCopy).
 * noDocker: the caller says docker is not installed; without it a missing docker command refuses.
 */
export function removeWorktree(root, wtPath, { main, dryRun = false, noDocker = false, now = new Date(), probes = { processesIn, mountsIn }, archiveDir = null } = {}) {
  // A link is refused before its path is made real, so the worktree it points to is never removed through it.
  if (fs.lstatSync(wtPath, { throwIfNoEntry: false })?.isSymbolicLink()) return { removed: false, refused: [`${wtPath} is a symbolic link: remove the worktree it points to, by its own path`], archived: [], archiveDir: null, notes: [] };
  const wt = real(wtPath);
  // The primary checkout is the first worktree git lists, whichever checkout runs this; the ledger and archive live there.
  const all = worktrees(root);
  const top = all[0]?.path ?? real(git(root, ['rev-parse', '--show-toplevel']).out || root);
  const res = { removed: false, refused: [], archived: [], archiveDir: null, notes: [] };
  const w = all.find((x) => x.path === wt);
  if (!w) { res.refused.push(`${wt} is not a worktree of this project`); return res; }
  if (wt === top) { res.refused.push('that is the main checkout'); return res; }
  if (w.branch && w.branch === mainBranch(root, main)) { res.refused.push(`it has ${w.branch} checked out: the trunk's checkout is never removed`); return res; }
  // Every ledger entry naming this path counts: an old unprotected entry must not hide a protected one.
  const book = ledger(top); // the primary checkout's ledger: the one this removal reads and updates
  const entry = Object.values(book).find((e) => e && e.worktree && e.protected && real(path.resolve(top, e.worktree)) === wt);
  if (entry) { res.refused.push(`the ledger marks this worktree protected (${entry.protected}): integration, merge and mirror checkouts are never removed`); return res; }
  const trunk = mainBranch(root, main);
  if (!w.detached && w.branch) {
    const b = w.branch;
    const merged = git(root, ['merge-base', '--is-ancestor', b, trunk]).ok;
    // An archive tag counts only if it holds the branch's current tip: newer commits are not archived.
    const archivedTag = git(root, ['rev-parse', '--verify', '--quiet', `refs/tags/archive/${b}`]).ok
      && git(root, ['merge-base', '--is-ancestor', b, `refs/tags/archive/${b}`]).ok;
    const closed = Boolean(book[b]?.closed);
    if (!merged && !closed && !archivedTag) {
      res.refused.push(`branch ${b} has work not on ${trunk} and no end in the ledger: merging, closing or archiving it is the owner's word, first`);
    }
  }
  const busy = () => {
    const out = [];
    const procs = probes.processesIn(wt);
    if (!procs.checked) out.push('the process check could not run (lsof or ps): nothing is known about who uses it');
    for (const p of procs.found) out.push(`process ${p.pid} uses it (${p.what})`);
    const mounts = probes.mountsIn(wt, { noDocker });
    if (mounts.absent) res.notes.push('containers not checked: docker is not installed (--no-docker), so none can mount it');
    else if (!mounts.checked) out.push('the container check could not run: docker did not answer, or is not installed and --no-docker was not given');
    for (const m of mounts.found) out.push(`container ${m} mounts it, a path inside it, or a folder above it`);
    return out;
  };
  res.refused.push(...busy());
  // Tracked changes, staged or not, are not archived and a forced removal would lose them: commit or discard first.
  const dirty = spawnSync('git', ['status', '--porcelain', '-z', '--untracked-files=no'], { cwd: wt, encoding: 'utf8' });
  if (dirty.status !== 0) res.refused.push('could not read its tracked changes');
  else if (dirty.stdout) { const d = dirty.stdout.split('\0').filter(Boolean).map((l) => l.slice(3)); res.refused.push(`it has uncommitted changes to tracked files (${d.slice(0, 3).join(', ')}${d.length > 3 ? ', ...' : ''}): commit or discard them first`); }
  const files = toArchive(wt);
  if (files === null) res.refused.push('could not list its ignored and untracked files, so nothing could be archived');
  res.archived = files ?? [];
  if (res.refused.length) return res;
  const stampDay = now.toISOString().slice(0, 10);
  res.archiveDir = archiveDir ?? path.join(top, '.local', 'archive', 'worktrees', `${stampDay}-${path.basename(wt)}`);
  if (dryRun) return res;
  for (const f of files) copyInto(path.join(wt, f), path.join(res.archiveDir, f));
  probes.afterCopy?.(); // a test acts here, between the copy and the read-back
  // Read the archive back before removing anything: every archived file must be there with the same bytes.
  const missing = [];
  const verify = (src, dest) => {
    let st;
    try { st = fs.statSync(src); } catch { missing.push(path.relative(wt, src)); return; }
    if (st.isDirectory()) { for (const e of fs.readdirSync(src)) if (!BUILD.test(e)) verify(path.join(src, e), path.join(dest, e)); }
    else if (st.isFile() && (!fs.existsSync(dest) || !fs.statSync(dest).isFile() || !fs.readFileSync(dest).equals(fs.readFileSync(src)))) missing.push(path.relative(wt, src));
  };
  for (const f of files) verify(path.join(wt, f), path.join(res.archiveDir, f));
  if (missing.length) { res.refused.push(`the archive does not read back (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', ...' : ''}): nothing removed`); return res; }
  // Last, is anything using it now? Then list and read back once more: a writer that came and went during the
  // copy left a new or changed file. After this only the removal runs; a process that starts after the probe is
  // a race no check can close.
  const late = busy();
  if (late.length) { res.refused.push(...late, `nothing removed; the archive is at ${res.archiveDir}`); return res; }
  const after = toArchive(wt);
  if (after === null) { res.refused.push(`could not list its files again before removing; nothing removed, the archive is at ${res.archiveDir}`); return res; }
  const fresh = after.filter((f) => !files.some((g) => f === g || f.startsWith(g.endsWith('/') ? g : `${g}/`)));
  for (const f of files) verify(path.join(wt, f), path.join(res.archiveDir, f));
  // A tracked file edited during the copy is not in the archive either.
  const tracked = spawnSync('git', ['status', '--porcelain', '-z', '--untracked-files=no'], { cwd: wt, encoding: 'utf8' });
  if (tracked.status !== 0 || tracked.stdout) missing.push(...(tracked.status !== 0 ? ['(tracked changes could not be read)'] : tracked.stdout.split('\0').filter(Boolean).map((l) => l.slice(3))));
  if (fresh.length || missing.length) {
    const what = [...fresh, ...missing];
    res.refused.push(`files appeared or changed while archiving (${what.slice(0, 3).join(', ')}${what.length > 3 ? ', ...' : ''}); nothing removed, the archive is at ${res.archiveDir}`);
    return res;
  }
  const rm = git(root, ['worktree', 'remove', '--force', wt]);
  if (!rm.ok) { res.refused.push(`git worktree remove failed; the archive is at ${res.archiveDir}`); return res; }
  res.removed = true;
  if (w.branch && book[w.branch]) {
    // The ledger is shared: re-read it under the lock, change one entry, write by temp file and rename.
    const file = path.join(top, 'factory', 'branches.json');
    withLock(file, () => {
      const fresh = ledger(top);
      if (fresh[w.branch]) writeAtomic(file, `${JSON.stringify({ ...fresh, [w.branch]: { ...fresh[w.branch], worktree_removed: stampDay, worktree_archive: path.relative(top, res.archiveDir) } }, null, 2)}\n`);
    });
  }
  return res;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
    if (args.includes('--remove')) {
      const r = removeWorktree(process.cwd(), opt('--remove'), { main: opt('--main'), dryRun: args.includes('--dry-run'), noDocker: args.includes('--no-docker') });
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
  } catch (e) { console.error(`orphans: ${e.message}`); process.exit(2); }
}
