// Disk budget for a machine that builds and tests: measure it, list what may go, and (only when the project says so) remove it.
// factory/methods/machine-capacity.md ("Disk") is the method. Everything is "show only" unless the project's setting says
// "applyEnabled": true AND --apply is given. Settings: the "disk" part of factory/harness.json (or --settings <file>):
//   { "floorGb": 25, "targetGb": 40, "needGb": 5, "applyEnabled": false, "noDocker": false, "stateDir": "<folder>",
//     "roots": [ { "path": "<folder>", "class": "worktree", "buildOutput": ["bin","obj","dist"], "keepNewest": 2, "keepDays": 1 },
//                { "path": "<folder>", "class": "cache", "maxGb": 5 }, { "path": "<folder>", "class": "evidence" } ],
//     "mayGo": ["**/bin/**/*.dll", "**/obj/**/*.json"],     the generated files: build output that holds any other file stays
//     "protected": ["<path or name pattern>"] }
//   node factory/tools/disk.mjs report                     free space, size per class, growth since the last report (one line appended to
//                                                          <stateDir>/report.jsonl), days until the floor
//   node factory/tools/disk.mjs clean [--json]             the list: what the rules would remove, oldest first, with size and reason
//   node factory/tools/disk.mjs clean --apply              removes exactly that list (refuses while applyEnabled is not true)
//   node factory/tools/disk.mjs release <worktree> [--apply]   one finished work folder, after orphans.mjs's checks (the merge step's call)
//   node factory/tools/disk.mjs release <worktree> --builds [--apply]   only that folder's build output (after a join)
//   node factory/tools/disk.mjs trim [--apply]            old build output only (after a new full build: the newest keep theirs)
//   node factory/tools/disk.mjs record removing|removed|kept --path <p> --what whole|build-output --by <who> ...
//                                                          for a removal made by another script; see folder-tracker.mjs
//   node factory/tools/disk.mjs reconcile                  counts of where the tracker's record and the disk differ
//   node factory/tools/disk.mjs content <worktree> [--save <commit>]         exit 1 when it holds a file that is never removed, or a slot or walk names it
//   node factory/tools/disk.mjs gate --need <GB>           exit 0 when floor + need is free; else exit 1 and the five largest removable items.
//                                                          With applyEnabled it cleans once and looks again before it refuses.
// Exit: 0 done / enough room; 1 refused or not enough room; 2 bad usage or settings (an unknown class is an error, never a default).
// The classes: worktree (a folder of work folders: build output by name, and whole finished work folders through orphans.mjs),
// cache (listed above maxGb; never removed by --apply), evidence (measured only). A folder in no root is never touched.
// Safety: a link or junction is never followed, and an item that is one, or holds one, is refused. Removal stays inside its root.
// "In use" is a process naming the folder, a container mounting it, or a slot lock or ticket naming it; a check that cannot run
// counts as in use. "Stored" is the work folder's commit being on a branch of the shared repository; a commit stored nowhere
// is refused. A whole work folder also needs its commit in main, no changed or untracked file, no ignored database, dump,
// mail, *_before_*, evidence/ or secrets/ file, and gets an archive/<day>/<folder> tag first. A folder that cannot be renamed
// is in use. Tracked files, databases, dumps, mail and anything protected are refused. One lock: two sessions never clean at
// once. Every removal leaves a line in <stateDir>/receipts.jsonl: path, size, commit, rule, time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Worker, MessageChannel, receiveMessageOnPort, isMainThread, workerData } from 'node:worker_threads';
import { processesIn, mountsIn, containers, removeWorktree, mainBranch } from './orphans.mjs';
import { windowsProcesses, processesNaming } from './windows-processes.mjs';
import { folderName, standing, tell, tellKept, removeTold, reconcileLine, records, settledItems } from './folder-tracker.mjs';
import { sorter, saveResults } from './folder-results.mjs';

const GB = 1024 ** 3;
const DAY = 86_400_000;
export const CLASSES = ['worktree', 'cache', 'evidence'];
const DEFAULT_PROBES = { processesIn, mountsIn };
const RISKY = /\.(sql|dump|bak|backup|mdf|ldf|sqlite3?|db|mbox|eml|pst|pgdump)$/i;

/** Secret files by name, protected in every project beside what its setting lists. */
const SECRET_NAMES = ['.env*', '*.pem', '*.key', '*.pfx'];

const fmt = (b) => `${(b / GB).toFixed(2)} GB`;
const fold = (p) => { const s = p.split(path.sep).join('/'); return process.platform === 'linux' ? s : s.toLowerCase(); };
const real = (p) => { try { return fs.realpathSync.native(path.resolve(p)); } catch { return path.resolve(p); } };
/**
 * Is `p` below the root `dir`, however either is written (a Windows short name, /var for /private/var)? Walks up from `p` to the
 * folder that really is `dir`. A link on the way answers no, wherever it leads; a link above the root does not matter.
 */
function below(dir, p) {
  const top = fold(real(dir));
  if (fold(real(p)) === top || !inside(real(dir), real(p))) return false;
  for (let at = path.resolve(p), up; ; at = up) {
    if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink() !== false) return false;
    if (fold(real(at)) === top) return true;
    up = path.dirname(at);
    if (up === at) return false;
  }
}
const inside = (dir, p) => { const r = path.relative(dir, p); return r === '' || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };
const git = (cwd, args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout ?? '').trim() }; };

// ------------------------------------------------------------------ settings

/** The "disk" setting: { root, disk, stateDir }. Throws a usage error (exit 2) when it is missing or wrong. */
export function loadSettings({ cwd = process.cwd(), file } = {}) {
  let root = null, text;
  if (file) { root = path.dirname(path.resolve(file)); text = fs.readFileSync(file, 'utf8'); }
  else {
    for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
      const f = path.join(d, 'factory', 'harness.json');
      if (fs.existsSync(f)) { root = d; text = fs.readFileSync(f, 'utf8'); break; }
      if (path.dirname(d) === d) throw new Error('no factory/harness.json here or above: put the "disk" part there (factory/methods/machine-capacity.md, Disk), or in a file of its own in the top folder of the project, named with --settings <file> (its paths are read from the folder of that file)');
    }
  }
  const disk = JSON.parse(text).disk;
  if (!disk || typeof disk !== 'object') throw new Error('the project has no "disk" setting');
  validate(disk);
  const roots = disk.roots.map((r) => ({ ...r, abs: path.resolve(root, r.path) }));
  return { root, disk: { ...disk, protected: [...SECRET_NAMES, ...(disk.protected ?? [])], roots }, stateDir: path.resolve(root, disk.stateDir ?? path.join('.local', 'factory', 'disk')) };
}

export function validate(d) {
  const bad = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (!num(d.floorGb)) bad.push('floorGb must be a number of GB');
  if (d.targetGb !== undefined && (!num(d.targetGb) || d.targetGb < d.floorGb)) bad.push('targetGb must be a number not under floorGb');
  if (d.needGb !== undefined && !num(d.needGb)) bad.push('needGb must be a number of GB');
  for (const k of ['applyEnabled', 'noDocker']) if (d[k] !== undefined && typeof d[k] !== 'boolean') bad.push(`${k} must be true or false`);
  if (d.protected !== undefined && !(Array.isArray(d.protected) && d.protected.every((x) => typeof x === 'string' && x))) bad.push('protected must be a list of strings');
  for (const x of Array.isArray(d.protected) ? d.protected : []) {
    const parts = String(x).split(/[\\/]/), star = parts.findIndex((s) => s.includes('*'));
    if (/\*\*|[?[\]{}]/.test(x) || (star >= 0 && parts.lastIndexOf('..') > star)) bad.push(`protected "${x}" cannot be matched: only * is a wildcard, within one name, and no ".." may follow it`);
  }
  for (const k of ['results', 'mayGo']) if (d[k] !== undefined && !(Array.isArray(d[k]) && d[k].every((x) => typeof x === 'string' && x))) bad.push(`${k} must be a list of paths`);
  for (const k of ['protectedBranches', 'protectedWhileListRuns']) if (d[k] !== undefined && !(Array.isArray(d[k]) && d[k].every((x) => typeof x === 'string' && x))) bad.push(`${k} must be a list of branch names`);
  if (d.ownership !== undefined && !(typeof d.ownership?.ledger === 'string' && ['whole', 'builds'].every((k) => Array.isArray(d.ownership[k])))) bad.push('ownership needs a ledger and the finished states "whole" and "builds"');
  if (d.evidenceDir !== undefined && !(typeof d.evidenceDir === 'string' && d.evidenceDir)) bad.push('evidenceDir must be a folder');
  if (!Array.isArray(d.roots) || !d.roots.length) bad.push('roots must be a list with at least one root');
  for (const [i, r] of (Array.isArray(d.roots) ? d.roots : []).entries()) {
    const at = `roots[${i}]`;
    if (typeof r?.path !== 'string' || !r.path || r.path.startsWith('<')) { bad.push(`${at}.path is not set`); continue; }
    if (!CLASSES.includes(r.class)) { bad.push(`${at}.class "${r.class}" is not one of ${CLASSES.join(', ')}`); continue; }
    if (r.class === 'worktree') {
      if (!Array.isArray(r.buildOutput) || !r.buildOutput.length || !r.buildOutput.every((n) => typeof n === 'string' && /^[^/\\]+$/.test(n) && !['.', '..', '.git'].includes(n))) bad.push(`${at}.buildOutput must be a list of folder names (no path, not .git)`);
      for (const k of ['keepNewest', 'keepDays']) if (r[k] !== undefined && !num(r[k])) bad.push(`${at}.${k} must be a number`);
    }
    if (r.class === 'cache' && !(num(r.maxGb) && r.maxGb > 0)) bad.push(`${at}.maxGb must be a number of GB above 0`);
  }
  if (bad.length) throw new Error(`the "disk" setting is wrong: ${bad.join('; ')}`);
}

// ------------------------------------------------------------------ measuring

/** Free bytes on the volume holding p. */
export const freeBytes = (p) => { const s = fs.statfsSync(p); return s.bavail * s.bsize; };

/**
 * One walk of a folder, never following a link: { bytes, newest, links, risky, unreadable, hit, builds }.
 * builds (a Set of names) makes each folder of that name an item of its own, with the same counts, outside .git and node_modules.
 * nameMatch(name) finds an entry the project protects.
 */
export function walk(dir, { builds = null, nameMatch = null } = {}) {
  const fresh = (p) => ({ path: p, bytes: 0, newest: 0, links: [], risky: [], unreadable: [], hit: null });
  const top = { ...fresh(dir), builds: [] };
  const stack = [[dir, null, false]];
  const add = (acc, f) => { for (const t of acc ? [top, acc] : [top]) f(t); };
  while (stack.length) {
    const [d, acc, skip] = stack.pop();
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { add(acc, (t) => t.unreadable.push(d)); continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      let st;
      try { st = fs.lstatSync(p); } catch { add(acc, (t) => t.unreadable.push(p)); continue; }
      if (nameMatch && nameMatch(e.name)) add(acc, (t) => { t.hit ??= p; });
      if (st.isSymbolicLink()) {
        add(acc, (t) => t.links.push(p));
        if (!acc && !skip && builds?.has(e.name)) { const b = fresh(p); b.links.push(p); top.builds.push(b); }
        continue;
      }
      add(acc, (t) => { t.newest = Math.max(t.newest, st.mtimeMs); });
      if (st.isDirectory()) {
        let cur = acc;
        if (!acc && !skip && builds?.has(e.name)) { cur = fresh(p); cur.newest = st.mtimeMs; top.builds.push(cur); }
        stack.push([p, cur, skip || e.name === '.git' || e.name === 'node_modules']);
      } else {
        add(acc, (t) => { t.bytes += st.size; if (RISKY.test(e.name)) t.risky.push(p); });
      }
    }
  }
  return top;
}

/** A pattern list as a test of a name: * matches any run of characters, other characters match themselves. */
function nameMatcher(patterns) {
  const res = patterns.filter((p) => !/[\\/]/.test(p) && !path.isAbsolute(p))
    .map((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*/g, '.*')}$`, process.platform === 'linux' ? '' : 'i'));
  return res.length ? (n) => res.some((r) => r.test(n)) : null;
}

/** Do a path and a protected path pattern lie on one line: the item, something above it or something under it? "*" is within one name. */
function onPath(np, pattern) {
  const have = np.split('/'), want = pattern.split('/');
  return want.slice(0, have.length).every((w, i) => (w === '' ? have[i] === '' : nameMatcher([w])?.(have[i]) ?? w === have[i]));
}

/** The protected pattern that covers p (the item or anything above or under it), or null. */
export function protectedBy(p, S) {
  const np = fold(p);
  for (const pat of S.disk.protected ?? []) {
    if (/[\\/]/.test(pat) || path.isAbsolute(pat)) {
      if (onPath(np, fold(path.resolve(S.root, pat)))) return pat;
    } else if (np.split('/').some((seg) => nameMatcher([pat])(seg))) return pat;
  }
  return null;
}

/** walk() of many folders off the main thread, with a time limit: the results in order. */
function walkAll(jobs, { threads = 1, timeoutMs = 60 * 60_000 } = {}) { // one worker: the runs beside it need the processor
  const out = new Array(jobs.length);
  if (!jobs.length) return out;
  // counters: the next folder to take, the threads finished, the threads that failed
  const counters = new Int32Array(new SharedArrayBuffer(12));
  const n = Math.max(1, Math.min(threads, jobs.length));
  const running = Array.from({ length: n }, () => {
    const { port1, port2 } = new MessageChannel();
    return { port: port1, worker: new Worker(new URL(import.meta.url), { workerData: { diskWalk: { jobs, counters, port: port2 } }, transferList: [port2] }) };
  });
  const until = Date.now() + timeoutMs;
  try {
    for (let done = 0; (done = Atomics.load(counters, 1)) < n; ) {
      if (Date.now() > until) throw new Error('measuring the folders did not finish in time');
      Atomics.wait(counters, 1, done, 1000);
    }
    for (const { port } of running) for (let m; (m = receiveMessageOnPort(port)); ) out[m.message.k] = m.message.info;
  } finally { for (const { worker } of running) worker.terminate(); }
  if (Atomics.load(counters, 2) || out.includes(undefined)) throw new Error('a folder could not be measured');
  return out;
}

/** Measures every root, once: [{ root, bytes, kids: [{ name, path, link, info }] }]. A protected work folder is not walked. */
export function scan(S, { candidatesOnly = false } = {}) {
  const jobs = [], waiting = [];
  const out = S.disk.roots.map((r) => {
    const sc = { root: r, bytes: 0, kids: [] };
    const st = fs.lstatSync(r.abs, { throwIfNoEntry: false });
    if (!st) throw new Error(`root ${r.abs} does not exist`);
    if (st.isSymbolicLink()) throw new Error(`root ${r.abs} is a link: name the real folder`);
    const opts = { builds: r.class === 'worktree' ? r.buildOutput : null, patterns: S.disk.protected ?? [] };
    if (r.class === 'evidence') { jobs.push({ dir: r.abs }); waiting.push((info) => { sc.bytes = info.bytes; }); return sc; }
    for (const e of fs.readdirSync(r.abs, { withFileTypes: true })) {
      const p = path.join(r.abs, e.name);
      const s = fs.lstatSync(p);
      const kid = { name: e.name, path: p, link: s.isSymbolicLink(), info: null };
      if (kid.link) sc.kids.push(kid);
      else if (!s.isDirectory()) sc.bytes += s.size;
      else {
        sc.kids.push(kid);
        const pat = r.class === 'worktree' ? protectedBy(p, S) : null;
        const skip = !pat && candidatesOnly && r.class === 'worktree' ? ownerRefusal(S, p, { whole: false }) : null;
        if (pat) kid.pat = pat;
        else if (skip) kid.skip = skip; // nothing of it may go, so it is not measured
        else { jobs.push({ dir: p, ...opts }); waiting.push((info) => { kid.info = info; sc.bytes += info.bytes; }); }
      }
    }
    return sc;
  });
  walkAll(jobs).forEach((info, k) => waiting[k](info));
  return out;
}

/**
 * The size of every root and nothing else (all a report needs): [{ root, bytes }], the same bytes as scan(S). The folders
 * directly under the roots are walked by several threads, because one walk at a time takes minutes on a large disk.
 */
export function sizes(S, { threads, timeoutMs } = {}) {
  const out = S.disk.roots.map((r) => ({ root: r, bytes: 0 }));
  const dirs = [], owner = [];
  for (const [i, r] of S.disk.roots.entries()) {
    const st = fs.lstatSync(r.abs, { throwIfNoEntry: false });
    if (!st) throw new Error(`root ${r.abs} does not exist`);
    if (st.isSymbolicLink()) throw new Error(`root ${r.abs} is a link: name the real folder`);
    let ents;
    try { ents = fs.readdirSync(r.abs, { withFileTypes: true }); } catch (e) { if (r.class === 'evidence') continue; throw e; }
    for (const e of ents) {
      const p = path.join(r.abs, e.name);
      const s = fs.lstatSync(p, { throwIfNoEntry: false });
      if (!s || s.isSymbolicLink()) continue;
      if (s.isDirectory()) { dirs.push(p); owner.push(i); } else out[i].bytes += s.size;
    }
  }
  walkAll(dirs.map((dir) => ({ dir })), { threads, timeoutMs }).forEach((info, k) => { out[owner[k]].bytes += info.bytes; });
  return out;
}

/** One thread of walkAll(): takes the next folder until none is left. */
function measure({ jobs, counters, port }) {
  try {
    for (let k; (k = Atomics.add(counters, 0, 1)) < jobs.length; ) {
      const { dir, builds, patterns = [] } = jobs[k];
      port.postMessage({ k, info: walk(dir, { builds: builds ? new Set(builds) : null, nameMatch: nameMatcher(patterns) }) });
    }
  } catch { Atomics.add(counters, 2, 1); }
  Atomics.add(counters, 1, 1);
  Atomics.notify(counters, 1);
}

// ------------------------------------------------------------------ the rules

/** Slot locks and tickets (the slot script's folder) that name this folder. */
function slotNames(dir, S) {
  const base = process.env.FACTORY_SLOTS ?? S.disk.slots ?? path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'software-factory', 'slots');
  const want = fold(dir);
  const hits = [];
  // What cannot be read may name this folder: it counts as in use. Only what is not there is free.
  const unread = (what, e) => { if (e.code !== 'ENOENT') hits.push(`${what} cannot be read (${e.code ?? e.message}): counted as in use`); };
  const look = (d) => {
    let names; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { unread(`the slot folder ${d}`, e); return; }
    for (const e of names) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && /-queue$/.test(e.name)) look(f);
      else if (e.isFile() && /\.(lock|json)$/.test(e.name) && e.name !== 'log.jsonl') { try { if (fold(fs.readFileSync(f, 'utf8').replace(/\\\\/g, '/')).includes(want)) hits.push(`slot file ${e.name} names it`); } catch (x) { unread(`slot file ${e.name}`, x); } }
    }
  };
  look(base);
  return hits;
}

/** The probes for a listing: the process list is asked once. A removal asks again with the live probes. */
export function listingProbes() {
  let list, running;
  return {
    processesIn: process.platform === 'win32' ? (dir) => processesNaming(dir, (list ??= windowsProcesses())) : processesIn,
    mountsIn: (dir, o) => mountsIn(dir, o, (running ??= containers(o))),
  };
}

/** Why a walk holds the folder (tmp/ci/walk.lock), or null. A lock that cannot be read holds it. */
function walking(dir) {
  const torn = (why) => `tmp/ci/walk.lock cannot be read (${why}): counted as in use`;
  let pid;
  try { ({ pid } = JSON.parse(fs.readFileSync(path.join(dir, 'tmp', 'ci', 'walk.lock'), 'utf8'))); }
  catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : torn(e.code ?? 'not JSON'); }
  if (!Number.isInteger(pid) || pid <= 0) return torn('it names no process');
  try { process.kill(pid, 0); return `a walk runs in it (process ${pid})`; }
  catch (e) { return e.code === 'ESRCH' ? null : `a walk runs in it (process ${pid} of another user)`; }
}

/** A folder that cannot be renamed and renamed back has an open file or a working directory in it (Windows). */
export function held(dir, { rename = fs.renameSync } = {}) {
  const away = `${dir}.closing`;
  if (fs.existsSync(away)) return `${path.basename(away)} already exists: an earlier check did not finish`;
  try { rename(dir, away); } catch (e) { return `in use: the folder cannot be renamed (${e.code ?? e.message})`; }
  rename(away, dir);
  return null;
}

/** Why a work folder is in use, as a list of reasons (empty: not in use). A check that cannot run is a reason. */
function busy(dir, S, probes) {
  const out = [];
  const procs = probes.processesIn(dir);
  if (!procs.checked) out.push('the process check could not run, so nothing is known about who uses it');
  for (const p of procs.found) out.push(`process ${p.pid} uses it`);
  const m = probes.mountsIn(dir, { noDocker: S.disk.noDocker === true });
  if (!m.absent && !m.checked) out.push('the container check could not run (docker did not answer; set "noDocker": true where there is none)');
  for (const c of m.found ?? []) out.push(`container ${c} mounts it`);
  out.push(...slotNames(dir, S));
  const walker = walking(dir);
  if (walker) out.push(walker);
  return out;
}

/** The primary checkout of the repository a work folder belongs to: orphans.mjs removes a folder from outside it, never from within. */
function primary(dir) {
  const first = git(dir, ['worktree', 'list', '--porcelain']).out.split(/\r?\n/).find((l) => l.startsWith('worktree '));
  return first ? real(first.slice(9)) : dir;
}

/** Is the work folder's commit on a branch of the shared repository? { ok, commit, why }. */
function stored(dir) {
  const head = git(dir, ['rev-parse', 'HEAD']);
  if (!head.ok) return { ok: false, commit: null, why: 'git could not name its commit: stored or not is unknown' };
  const on = git(dir, ['for-each-ref', '--contains', head.out, '--format=%(refname)', 'refs/heads', 'refs/remotes']);
  if (!on.ok) return { ok: false, commit: head.out, why: 'git could not say where its commit is stored' };
  return on.out ? { ok: true, commit: head.out } : { ok: false, commit: head.out, why: `its commit ${head.out.slice(0, 8)} is stored on no branch` };
}

// ------------------------------------------------------------------ what may never go

/** Every file under p (p itself when it is one), links included and never followed. */
function filesUnder(p, out = []) {
  const st = fs.lstatSync(p, { throwIfNoEntry: false });
  if (!st?.isDirectory()) out.push({ path: p, link: Boolean(st?.isSymbolicLink()) });
  else for (const e of fs.readdirSync(p)) filesUnder(path.join(p, e), out);
  return out;
}

/**
 * Why a folder is not the project's to clean: the root names its repository ("repo", and "clones": the git folders of the
 * clones that make work folders under it too) and this folder is of none of them.
 */
function foreign(S, dir) {
  const root = S.disk.roots.find((r) => r.repo && r.class === 'worktree' && fold(real(r.abs)) === fold(path.dirname(real(dir))));
  if (!root) return null;
  const common = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const ours = [root.repo, ...(root.clones ?? [])].some((repo) => common.ok && fold(real(common.out)) === fold(real(repo)));
  return ours ? null : `is not registered with ${root.repo}: only listed`;
}

/** The database-like files of a build folder, without the byte-identical copies of .sql files git tracks (migrations, init scripts). */
function riskyInBuild(dir, files) {
  if (!files.some((f) => /\.sql$/i.test(f))) return files;
  const tracked = new Map();
  for (const p of git(dir, ['ls-files', '-z', '--', '*.sql']).out.split('\0').filter(Boolean)) {
    const name = path.basename(p).toLowerCase();
    tracked.set(name, [...(tracked.get(name) ?? []), path.join(dir, p)]);
  }
  const copy = (f) => {
    if (!/\.sql$/i.test(f)) return false;
    const bytes = fs.readFileSync(f);
    return (tracked.get(path.basename(f).toLowerCase()) ?? []).some((t) => fs.existsSync(t) && fs.readFileSync(t).equals(bytes));
  };
  return files.filter((f) => !copy(f));
}

/**
 * One build folder, file by file: { why, results }. why: it holds something no removal may take. results: its test results
 * (relative to the work folder), to be saved first. Files git tracks are in the repository and are not judged.
 */
export function judgeBuild(S, dir, build) {
  const no = (why) => ({ why, results: [], seen: null });
  const tracked = git(dir, ['ls-files', '-z', '--', path.relative(dir, build)]);
  if (!tracked.ok) return no('git could not say whether it holds tracked files');
  const have = new Set(tracked.out.split('\0').filter(Boolean).map((p) => fold(path.join(dir, p))));
  let files;
  try { files = filesUnder(build).filter((f) => !have.has(fold(f.path))); } catch { return no('holds a folder that could not be read'); }
  const named = files.map((f) => f.path).filter((p) => RISKY.test(path.basename(p)));
  const risky = riskyInBuild(dir, named);
  const copies = new Set(named.filter((p) => !risky.includes(p))); // what git tracks byte for byte needs no place on the list
  if (risky.length) return no(`holds a database, dump or mail file (${path.relative(dir, risky[0]).split(path.sep).join('/')})`);
  const matches = nameMatcher(S.disk.protected ?? []), sort = sorter(S.disk), results = [];
  for (const f of files) {
    const rel = path.relative(dir, f.path).split(path.sep).join('/');
    if (f.link) return no(`holds a link (${rel}): never followed`);
    if (/(^|\/)\.git(\/|$)/i.test(rel)) return no(`holds a nested git repository (${rel})`);
    if (/_before_/i.test(rel)) return no(`holds a "_before_" copy (${rel})`);
    if (/(^|\/)(secrets|evidence)\//i.test(rel)) return no(`holds secrets or evidence (${rel})`);
    if (matches && rel.split('/').some(matches)) return no(`holds a protected name (${rel})`);
    // Only what the project listed as generated ("mayGo") or as a result goes: a file nobody named may be somebody's only copy.
    const kind = sort(rel);
    if (kind === 'unknown' && !copies.has(f.path)) return no(`holds ${rel}, which is not on the list of generated files ("mayGo")`);
    if (kind === 'results') results.push(rel);
  }
  return { why: null, results, seen: files.map((f) => { const s = fs.statSync(f.path); return `${f.path} ${s.size} ${s.mtimeMs}`; }).sort().join('\n') };
}

/** Why the folder holds something that no removal may take, among its build, ignored and untracked files, or null. */
export function folderContent(S, dir) {
  const names = [...new Set([...S.disk.roots.flatMap((r) => r.buildOutput ?? []), 'node_modules'])];
  const listed = spawnSync('git', ['status', '--porcelain', '-z', '--ignored', '--untracked-files=all', '--', '.', ...names.map((n) => `:(exclude,glob)**/${n}/**`)],
    { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  const results = [], unknown = [], sort = sorter(S.disk), no = (why) => ({ why, results: [] });
  if (listed.status !== 0) return no('git could not list its ignored files');
  const matches = nameMatcher(S.disk.protected ?? []);
  for (const entry of (listed.stdout ?? '').split('\0').filter((l) => l.startsWith('!! ') || l.startsWith('?? '))) {
    for (const f of filesUnder(path.join(dir, entry.slice(3)))) {
      const rel = path.relative(dir, f.path).split(path.sep).join('/');
      if (f.link) return no(`holds a link (${rel}): never followed`);
      if (RISKY.test(rel)) return no(`holds a database, dump or mail file (${rel})`);
      if (/_before_/i.test(rel)) return no(`holds a "_before_" copy (${rel})`);
      if (/(^|\/)(secrets|evidence)\//i.test(rel)) return no(`holds secrets or evidence (${rel})`);
      if (matches && rel.split('/').some(matches)) return no(`holds a protected name (${rel})`);
      const kind = sort(rel);
      if (kind === 'results') results.push(rel);
      else if (kind === 'unknown') unknown.push(rel);
    }
  }
  // git status leaves the build folders out above, so each is walked here: nothing in one goes unseen.
  const outputs = walk(dir, { builds: new Set(S.disk.roots.flatMap((r) => r.buildOutput ?? [])) }).builds;
  for (const b of outputs) {
    const inner = judgeBuild(S, dir, b.path);
    if (inner.why) return no(inner.why);
    results.push(...inner.results);
  }
  return unknown.length ? no(`holds ignored files the settings do not know (${unknown.slice(0, 3).join(', ')}${unknown.length > 3 ? `, ${unknown.length} in all` : ''})`) : { why: null, results };
}

const seen = new WeakMap();
function ledgerRows(S, rule) {
  try { return fs.readFileSync(path.resolve(S.root, rule.ledger), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)); } catch { return null; } // unreadable: nobody's owner is known
}
/**
 * Who made a branch and where its work stands: the ledger's last row that says each, or the PM's settle in the tracker when
 * no later row moved the branch. Settled "in-main" is finished. Any other verdict is never automatic: aside says which.
 */
function onRecord(rows, settled, branch) {
  const mine = rows.filter((r) => r.branch === branch && r.verb !== 'test');
  const owner = mine.findLast((r) => r.owner)?.owner, state = mine.findLast((r) => r.state)?.state;
  const end = settled.find((e) => e.branch === branch);
  if (!end || mine.some((r) => r.state && Date.parse(r.at) > Date.parse(end.at))) return { owner, state, ended: false };
  return end.verdict === 'in-main' ? { owner: end.owner ?? owner, state, ended: true } : { owner: end.owner ?? owner, state, ended: false, aside: end.verdict };
}

/** The branches the record shows as made by somebody and finished: the only ones the daily clean-up may close. ['*'] without the rule. */
export function finishedBranches(S) {
  const rule = S.disk.ownership;
  if (!rule) return ['*'];
  const rows = ledgerRows(S, rule), settled = S.disk.tracker ? settledItems(S) : [];
  if (!rows || !settled) return [];
  return [...new Set([...rows, ...settled].map((r) => r.branch).filter(Boolean))].filter((b) => {
    const { owner, state, ended, aside } = onRecord(rows, settled, b);
    return owner && !aside && (ended || rule.whole.includes(state));
  });
}

/**
 * Before anything of a work folder is removed: the record must say who made it and that the work is finished. Setting
 * "ownership": { "ledger": "<branch ledger, one JSON row a line>", "whole": [states], "builds": [states] }. With a tracker
 * the folder must be in it too. A folder nobody expected, or whose owner is unknown, stays and is listed. ended: the
 * harness itself is ending this work now (join, ship, close), which is what "finished" means; the rest is still asked.
 */
export function ownerRefusal(S, dir, { whole = true, ended = false } = {}) {
  const rule = S.disk.ownership;
  if (!rule) return null;
  let known = seen.get(S);
  if (!known) {
    const folders = S.disk.tracker ? records(S) : null;
    seen.set(S, known = { rows: ledgerRows(S, rule), settled: S.disk.tracker ? settledItems(S) : [], folders: folders && new Set(standing(folders).map((f) => folderName(f.path))) });
  }
  if (S.disk.tracker && !known.folders) return 'the tracker\'s folder records cannot be read';
  if (known.folders && !known.folders.has(folderName(dir))) return 'was not expected: the tracker has no record of this folder';
  if (!known.rows) return 'the branch ledger cannot be read: who owns it is unknown';
  const head = git(dir, ['symbolic-ref', '-q', '--short', 'HEAD']);
  if (!head.ok) return 'its owner is unknown: it is on no branch, so the ledger cannot say who made it';
  if (!known.settled) return 'the tracker\'s settled items cannot be read';
  const { owner, state = 'none', ended: settled, aside } = onRecord(known.rows, known.settled, head.out);
  if (aside) return `settled as "${aside}": never removed automatically, the PM decides`;
  if (!owner) return `its owner is unknown: the ledger names nobody for ${head.out}`;
  const done = (whole ? rule.whole : rule.builds) ?? [];
  return ended || settled || done.includes(state) ? null : `${owner} has not finished ${head.out} (state: ${state})`;
}

/** When anything in a run folder or in its booking folders last changed. */
function lastChange(run) {
  let at = 0;
  for (const e of fs.readdirSync(run, { withFileTypes: true })) {
    const p = path.join(run, e.name);
    for (const f of e.isDirectory() ? [p, ...fs.readdirSync(p).map((n) => path.join(p, n))] : [p]) at = Math.max(at, fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  }
  return at;
}

/** Does a process drive this run: one that names it, or one started with the driver's arguments for it? A running task is such a process. */
function driven(l, name, list) {
  const has = (value, text) => new RegExp(`${text.toLowerCase().replaceAll('/', '\\').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(value);
  const parts = l.driver && new RegExp(l.driver.run).exec(name);
  const args = parts && l.driver.args.map((a) => a.replace(/\$(\d)/g, (_, i) => parts[i]));
  return list.some((p) => p.values.some((v) => has(v, name) || (args && args.every((a) => has(v, a)))));
}

/**
 * The test lists with a plan and no end record: [{ name, stopped }]. Stopped: nothing drives it and nothing in it changed
 * for quietMinutes (60). Where the processes cannot be read, a list counts as running for withinHours (12) from its plan.
 */
export function openLists(S, { now = Date.now(), processes = windowsProcesses } = {}) {
  const l = S.disk.listRuns;
  if (!l) return [];
  let seenProcesses;
  return fs.readdirSync(path.resolve(S.root, l.dir)).filter((n) => new RegExp(l.match).test(n)).flatMap((name) => {
    const run = path.join(path.resolve(S.root, l.dir), name);
    const plan = fs.statSync(path.join(run, l.plan), { throwIfNoEntry: false });
    if (!plan || fs.existsSync(path.join(run, l.end))) return [];
    if (now - lastChange(run) < (l.quietMinutes ?? 60) * 60_000) return [{ name, stopped: false }];
    const { checked, list } = seenProcesses ??= processes();
    const stopped = checked ? !driven(l, name, list) : now - plan.mtimeMs >= (l.withinHours ?? 12) * 3_600_000;
    return [{ name, stopped }];
  });
}

/** Is a test list running now? A folder that cannot be read counts as running. */
export function listRunning(S, options) {
  try { return openLists(S, options).some((n) => !n.stopped); } catch { return true; }
}

/** The branch names whose folders (and branches) are never removed now; "*" matches any run of characters. */
export const heldBranches = (S) => [...(S.disk.protectedBranches ?? []), ...(listRunning(S) ? S.disk.protectedWhileListRuns ?? [] : [])];

/** Before a whole folder goes, by any route: its content is judged and its test results are copied out: { to, count, why }. */
export function keepResults(S, dir, commit) {
  const content = folderContent(S, dir);
  return content.why ? { to: null, count: 0, why: content.why } : saveTo(S, dir, commit, content.results);
}

/** Copies result files to the evidence place and reads them back: { to, count, why }. */
function saveTo(S, dir, commit, rels) {
  const to = S.disk.evidenceDir ? path.resolve(S.root, S.disk.evidenceDir) : null;
  if (to && S.disk.roots.some((r) => r.class === 'worktree' && inside(real(r.abs), real(to)))) return { to: null, count: 0, why: 'the evidence place is inside the work folders' };
  return saveResults(dir, commit, rels, to);
}

/** One work folder directly under a worktree root, measured, as { name, path, info }; null when it is not one. */
export function folderAt(S, target) {
  const wt = real(target);
  const root = S.disk.roots.find((r) => r.class === 'worktree' && fold(real(r.abs)) === fold(path.dirname(wt)));
  const st = fs.lstatSync(path.resolve(target), { throwIfNoEntry: false });
  if (!root || !st?.isDirectory()) return null;
  return { name: path.basename(wt), path: wt, info: walk(wt, { builds: new Set(root.buildOutput), nameMatch: nameMatcher(S.disk.protected ?? []) }) };
}

/** What protects the folder by its path, its links or the evidence roots, or null. */
function pathRefusal(S, p, info) {
  const pat = protectedBy(p, S); if (pat) return `protected by "${pat}"`;
  if (info?.links.length) return `holds a link (${path.basename(info.links[0])}): never followed`;
  const ev = S.disk.roots.filter((r) => r.class === 'evidence').map((r) => real(r.abs));
  if (ev.some((e) => inside(e, real(p)) || inside(real(p), e))) return 'is or holds evidence';
  return null;
}

/** Why a whole work folder stays, or null when it may go. The one set of rules for the listing, the release and the removal. */
export function wholeRefusal(S, f, { probes = DEFAULT_PROBES } = {}) {
  const early = pathRefusal(S, f.path, f.info) ?? foreign(S, f.path) ?? (f.info.unreadable.length ? 'holds a folder that could not be read' : null);
  if (early) return early;
  const own = git(f.path, ['rev-parse', '--show-toplevel']);
  if (!own.ok || fold(real(own.out)) !== fold(f.path)) return 'is not a git work folder of its own';
  const st = stored(f.path);
  if (!st.ok) return st.why;
  const branch = git(f.path, ['symbolic-ref', '-q', '--short', 'HEAD']);
  const kept = branch.ok && heldBranches(S).find((p) => nameMatcher([p.replaceAll('/', ':')])(branch.out.replaceAll('/', ':')));
  if (kept) return `its branch ${branch.out} has a protected name ("${kept}")`;
  const theirs = ownerRefusal(S, f.path, { ended: f.ended });
  if (theirs) return theirs;
  let trunk;
  try { trunk = mainBranch(f.path, S.disk.mainBranch); } catch (e) { return e.message; }
  if (!git(f.path, ['merge-base', '--is-ancestor', st.commit, `refs/heads/${trunk}`]).ok) return `its commit ${st.commit.slice(0, 8)} is not in ${trunk}`;
  const gitDir = git(f.path, ['rev-parse', '--absolute-git-dir']);
  if (!gitDir.ok || fs.existsSync(path.join(gitDir.out, 'locked'))) return 'git has it locked';
  const changed = git(f.path, ['status', '--porcelain', '--untracked-files=normal']);
  if (!changed.ok) return 'git could not read its status';
  if (changed.out) return 'has changed or untracked files';
  const content = folderContent(S, f.path);
  if (content.why) return content.why;
  f.results = content.results.length;
  const use = busy(f.path, S, probes);
  if (use.length) return use.join('; ');
  let res;
  try { res = removeWorktree(primary(f.path), f.path, { dryRun: true, noDocker: S.disk.noDocker === true, main: S.disk.mainBranch, probes }); } catch (e) { return `orphans.mjs could not run: ${e.message}`; }
  return res.refused.length ? `orphans.mjs refuses: ${res.refused.join('; ')}` : null;
}

/** Why one build folder of a work folder stays whatever its age, or null. */
function buildRefusal(S, f, b) {
  if (b.links.length) return `holds a link (${path.basename(b.links[0])}): never followed`;
  const bad = pathRefusal(S, f.path, null) ?? foreign(S, f.path) ?? (f.info.hit && inside(b.path, f.info.hit) ? `holds a protected name (${path.basename(f.info.hit)})` : null);
  if (bad) return bad;
  const own = git(f.path, ['rev-parse', '--show-toplevel']);
  if (!own.ok || fold(real(own.out)) !== fold(f.path)) return 'is not a git work folder of its own';
  const theirs = ownerRefusal(S, f.path, { whole: false, ended: f.ended });
  if (theirs) return theirs;
  if (b.unreadable.length) return 'holds a folder that could not be read';
  const inner = judgeBuild(S, f.path, b.path);
  if (inner.why) return inner.why;
  const tracked = git(f.path, ['ls-files', '-z', '--', path.relative(f.path, b.path)]);
  if (!tracked.ok) return 'git could not say whether it holds tracked files';
  return tracked.out ? 'holds files git tracks: it is source, not build output' : null;
}

/** An archive tag on the folder's commit before the folder goes: { tag }, or { why } not. */
function archiveTag(dir, commit, at) {
  const tag = `refs/tags/archive/${at.toISOString().slice(0, 10)}/${path.basename(dir).replace(/[^\w.-]/g, '_').replace(/^\.+|\.+$|\.lock$/g, '_')}`;
  const have = git(dir, ['rev-parse', '--verify', '--quiet', tag]);
  if (have.ok) return have.out === commit ? { tag } : { why: `the archive tag ${tag} exists on another commit` };
  return git(dir, ['update-ref', tag, commit]).ok ? { tag } : { why: 'the archive tag could not be written' };
}

/**
 * What the rules would remove and what they refuse: { items, refused, kept }. An item: { kind, path, bytes, mtime, reason, rule,
 * folder, commit, listOnly }. Oldest first. Nothing is removed. probes replace the process and container checks (tests).
 */
export function plan(S, { probes = listingProbes(), now = Date.now(), scanned = scan(S) } = {}) {
  const items = [], refused = [], stays = [];
  let kept = 0, unfinished = 0;
  const evidence = S.disk.roots.filter((r) => r.class === 'evidence').map((r) => real(r.abs));
  const refuse = (p, bytes, why) => refused.push({ path: p, bytes, why });
  const commonRefusal = (p, info) => {
    const pat = protectedBy(p, S); if (pat) return `protected by "${pat}"`;
    if (info?.hit) return `holds a protected name (${path.basename(info.hit)})`;
    if (evidence.some((e) => inside(e, real(p)) || inside(real(p), e))) return 'is or holds evidence';
    return null;
  };
  for (const sc of scanned) {
    const r = sc.root;
    if (r.class === 'worktree') {
      const keepNewest = r.keepNewest ?? 2, keepDays = r.keepDays ?? 1;
      const folders = sc.kids.filter((k) => {
        if (k.link) refuse(k.path, 0, 'is a link: never followed');
        else if (k.pat || k.skip) { const why = k.skip ?? `protected by "${k.pat}"`; refuse(k.path, 0, why); stays.push({ path: k.path, reason: why }); }
        return !k.link && !k.pat && !k.skip;
      });
      const rank = new Map([...folders].sort((a, b) => b.info.newest - a.info.newest).map((f, i) => [f.path, i]));
      // A full build holds output under the first buildOutput name; the newest keepNewest of those keep all their build output.
      const built = (f) => Math.max(0, ...f.info.builds.filter((b) => path.basename(b.path) === r.buildOutput[0] && b.bytes > 0).map((b) => b.newest));
      const newestBuilds = new Set(folders.filter((f) => built(f) > 0).sort((a, b) => built(b) - built(a)).slice(0, keepNewest).map((f) => f.path));
      const memo = new Map();
      const inUse = (f) => { if (!memo.has(f.path)) memo.set(f.path, busy(f.path, S, probes)); return memo.get(f.path); };
      for (const f of folders.sort((a, b) => a.info.newest - b.info.newest)) {
        const old = (t) => (now - t) / DAY >= keepDays;
        const when = Math.floor((now - f.info.newest) / DAY);
        if (rank.get(f.path) >= keepNewest && old(f.info.newest)) {
          const why = wholeRefusal(S, f, { probes });
          if (!why) {
            items.push({ kind: 'worktree', path: f.path, bytes: f.info.bytes, mtime: f.info.newest, reason: `finished work folder, its commit is in main, untouched for ${when} days`, rule: 'worktree/finished', folder: f.path, commit: stored(f.path).commit });
            continue;
          }
          stays.push({ path: f.path, reason: why });
          // A refusal that its build folders show again is not listed twice; an ordinary "not finished yet" is only counted.
          if (/^orphans\.mjs|changed or untracked|is not in /.test(why)) unfinished++;
          else if (!f.info.builds.length) refuse(f.path, f.info.bytes, why);
        }
        for (const b of f.info.builds.sort((a, c) => a.newest - c.newest)) {
          const fail = (why) => refuse(b.path, b.bytes, why);
          const never = buildRefusal(S, f, b);
          if (never) { fail(never); continue; }
          if (newestBuilds.has(f.path) || !old(b.newest)) { kept++; continue; }
          const st = stored(f.path);
          if (!st.ok) { fail(st.why); continue; }
          const use = inUse(f);
          if (use.length) { fail(use.join('; ')); continue; }
          items.push({ kind: 'build-output', path: b.path, bytes: b.bytes, mtime: b.newest, reason: `build output "${path.basename(b.path)}" of ${f.name}, ${Math.floor((now - b.newest) / DAY)} days old, the ${keepNewest} newest full builds are kept`, rule: 'worktree/buildOutput', folder: f.path, commit: st.commit });
        }
      }
    } else if (r.class === 'cache') {
      const limit = r.maxGb * GB;
      let left = sc.bytes;
      if (left <= limit) continue;
      for (const k of [...sc.kids].sort((a, b) => (a.info?.newest ?? 0) - (b.info?.newest ?? 0))) {
        if (left <= limit) break;
        if (k.link) { refuse(k.path, 0, 'is a link: never followed'); continue; }
        const bad = commonRefusal(k.path, k.info);
        if (bad) { refuse(k.path, k.info.bytes, bad); continue; }
        if (k.info.links.length) { refuse(k.path, k.info.bytes, 'holds a link: never followed'); continue; }
        const use = busy(k.path, S, probes);
        if (use.length) { refuse(k.path, k.info.bytes, use.join('; ')); continue; }
        items.push({ kind: 'cache', path: k.path, bytes: k.info.bytes, mtime: k.info.newest, reason: `the cache holds ${fmt(sc.bytes)}, over its ${r.maxGb} GB; a later build may need the network`, rule: 'cache/maxGb', folder: k.path, commit: null, listOnly: true });
        left -= k.info.bytes;
      }
    }
  }
  items.sort((a, b) => a.mtime - b.mtime);
  return { items, refused, stays, kept, unfinished };
}

// ------------------------------------------------------------------ removing

function lockFile(S) { return path.join(S.stateDir, 'disk.lock'); }

/** Takes the one lock; answers a release function, or throws when another live session holds it. */
export function takeLock(S, { staleMs = 6 * 3_600_000 } = {}) {
  fs.mkdirSync(S.stateDir, { recursive: true });
  const f = lockFile(S);
  for (let tries = 0; tries < 3; tries++) {
    try {
      fs.writeFileSync(f, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
      return () => { try { fs.unlinkSync(f); } catch { /* gone */ } };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let held = null; try { held = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* unreadable: treated as dead */ }
      let alive = false;
      if (held?.pid) { try { process.kill(held.pid, 0); alive = true; } catch (k) { alive = k.code === 'EPERM'; } }
      const age = Date.now() - (fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0);
      if (alive && age < staleMs) throw new Error(`another session is cleaning (process ${held.pid} since ${held.at}); two sessions never clean at once`);
      try { fs.unlinkSync(f); } catch { /* another session took it over first */ }
    }
  }
  throw new Error('could not take the disk lock');
}

const receipt = (S, line) => fs.appendFileSync(path.join(S.stateDir, 'receipts.jsonl'), `${JSON.stringify(line)}\n`);

/** Removes the items (a cache is never removed). Each is re-checked first. Answers [{ item, removed, why }]. */
export function applyItems(S, items, { probes = DEFAULT_PROBES, free = freeBytes, now = () => new Date(), by = 'disk.mjs clean' } = {}) {
  const out = [];
  fs.mkdirSync(S.stateDir, { recursive: true });
  for (const item of items) {
    const done = (removed, why) => out.push({ item, removed, why });
    if (item.listOnly) { done(false, 'listed only: the kit never removes a cache'); continue; }
    const named = S.disk.roots.find((r) => below(r.abs, item.path));
    const st = fs.lstatSync(item.path, { throwIfNoEntry: false });
    if (!st) { done(false, 'is already gone'); continue; }
    if (st.isSymbolicLink()) { done(false, 'is a link: never followed'); continue; }
    // Every step between the named root and the item must be a real folder.
    if (!named) { done(false, 'is not inside its named root'); continue; }
    const root = named.abs;
    const before = free(root);
    let why = null, note = null, saved = null;
    const what = item.kind === 'worktree' ? 'whole' : 'build-output';
    // The tracker records work folders: build output is told under its folder, with the part in the rule.
    const folder = what === 'whole' ? item.path : item.folder;
    const fields = { path: folder, what, by, bytes: item.bytes, commit: item.commit, rule: what === 'whole' ? item.rule : `${item.rule} ${path.relative(folder, item.path).split(path.sep).join('/')}` };
    try {
      let remove;
      if (item.kind === 'worktree') {
        const f = folderAt(S, item.path);
        why = !f ? 'is not a work folder directly under a worktree root' : wholeRefusal(S, f, { probes }) ?? held(f.path);
        if (!why) { saved = keepResults(S, f.path, item.commit); why = saved.why; }
        // The record of the removal names where the results went.
        if (saved?.to) fields.rule = `${fields.rule}; ${saved.count} result files saved in ${saved.to}`;
        if (!why) ({ tag: fields.archive, why = null } = archiveTag(f.path, item.commit, now()));
        remove = () => {
          // orphans.mjs copies what is ignored before it removes: into the same place as the results, not a second one.
          const r = removeWorktree(primary(item.path), item.path, { noDocker: S.disk.noDocker === true, main: S.disk.mainBranch, probes, archiveDir: saved?.to });
          return r.removed ? null : `orphans.mjs refuses: ${r.refused.slice(0, 2).join('; ')}`;
        };
      } else {
        const w = walk(item.path);
        const use = busy(item.folder, S, probes);
        if (w.links.length) why = 'now holds a link: never followed';
        else if (w.unreadable.length) why = 'now holds an unreadable folder';
        else if (use.length) why = use.join('; ');
        else why = held(item.path);
        const inner = why ? null : judgeBuild(S, item.folder, item.path);
        why ??= inner.why;
        if (!why) { saved = saveTo(S, item.folder, item.commit, inner.results); why = saved.why; }
        if (saved?.to) fields.rule = `${fields.rule}; ${saved.count} result files saved in ${saved.to}`;
        remove = () => {
          const now = judgeBuild(S, item.folder, item.path); // saving the results took time: looked at once more, right before it goes
          if (now.why || now.seen !== inner.seen) return now.why ?? 'its files changed while it was being cleaned';
          fs.rmSync(item.path, { recursive: true, force: true, maxRetries: 2 });
          return null;
        };
      }
      if (!why) ({ why, note } = removeTold(S, fields, remove));
    } catch (e) { why = `removal failed: ${e.message}`; }
    if (why) { tellKept(S, { path: folder, what, by, reason: why }); done(false, why); continue; }
    receipt(S, { at: now().toISOString(), path: item.path, bytes: item.bytes, commit: item.commit, rule: item.rule, kind: item.kind, reason: item.reason, results: saved?.to ?? undefined, freeBefore: before, freeAfter: free(root), by: process.pid });
    out.push({ item, removed: true, why: null, note });
  }
  return out;
}

// ------------------------------------------------------------------ commands

const volume = (S) => S.disk.roots[0].abs;
const off = 'apply is off: the project setting "applyEnabled": true is not present, so nothing is removed';

/** The report; appends one line to the log. */
export function report(S, { free = freeBytes, now = Date.now(), scanned = sizes(S), log = true } = {}) {
  const f = free(volume(S));
  const classes = {};
  for (const sc of scanned) classes[sc.root.class] = (classes[sc.root.class] ?? 0) + sc.bytes;
  const file = path.join(S.stateDir, 'report.jsonl');
  let last = null;
  try { last = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).at(-1) ?? null; } catch { /* no log yet */ }
  const entry = { at: new Date(now).toISOString(), freeBytes: f, classes };
  if (log) { fs.mkdirSync(S.stateDir, { recursive: true }); fs.appendFileSync(file, `${JSON.stringify(entry)}\n`); }
  const lines = [`free ${fmt(f)} on the volume of ${volume(S)}; floor ${S.disk.floorGb} GB${f < S.disk.floorGb * GB ? ' (BELOW THE FLOOR)' : ''}`];
  for (const [c, b] of Object.entries(classes)) {
    const was = last?.classes?.[c];
    lines.push(`  ${c}: ${fmt(b)}${was === undefined ? '' : `, ${b - was >= 0 ? '+' : '-'}${fmt(Math.abs(b - was))} since the last report`}`);
  }
  const hours = last ? (now - Date.parse(last.at)) / 3_600_000 : 0;
  if (!last) lines.push('growth: no earlier report, so none is measured yet');
  else if (hours < 1) lines.push('days until the floor: not measured, the last report is under an hour old');
  else {
    const perDay = (last.freeBytes - f) / (hours / 24);
    lines.push(`free space changed ${last.freeBytes - f >= 0 ? '-' : '+'}${fmt(Math.abs(last.freeBytes - f))} in ${hours.toFixed(1)} h`);
    lines.push(perDay <= 0 ? 'days until the floor: not falling' : `days until the floor: ${Math.max(0, (f - S.disk.floorGb * GB) / perDay).toFixed(1)}`);
  }
  return { lines, entry };
}

/**
 * Releases one work folder (or only its build output): [{ path, bytes, removed, why }]. why: it stays, and the reason.
 * Without apply, or while the setting is off, nothing is removed and each line says what would go. Every answer is recorded
 * in <stateDir>/releases.txt. The one call of the steps that end a piece of work.
 */
export function release(S, target, { builds = false, apply = true, probes, free = freeBytes, now = Date.now(), by = 'disk.mjs release', ended = false } = {}) {
  const look = probes ?? listingProbes();
  const enabled = S.disk.applyEnabled === true;
  const live = apply && enabled;
  // The tracker is the record; releases.txt is only a printout of what was said.
  const done = (rows) => {
    fs.mkdirSync(S.stateDir, { recursive: true });
    for (const r of rows) {
      if (live && r.why && !r.told && !r.outside) tellKept(S, { path: f.path, what: builds ? 'build-output' : 'whole', by, reason: r.why });
      fs.appendFileSync(path.join(S.stateDir, 'releases.txt'), `${new Date(now).toISOString()} ${releaseLine(r)}\n`);
    }
    return rows;
  };
  const stays = (p, bytes, why) => ({ path: p, bytes, removed: false, why });
  const f = folderAt(S, target);
  if (f) f.ended = ended; // join, ship and close end the work themselves
  if (!f) return done([{ ...stays(path.resolve(target), 0, 'is not a work folder directly under a worktree root of the disk setting'), outside: true }]);
  let items, rows = [];
  if (builds) {
    const st = stored(f.path);
    const use = busy(f.path, S, look);
    items = [];
    for (const b of f.info.builds) {
      const why = buildRefusal(S, f, b) ?? (st.ok ? null : st.why) ?? (use.length ? use.join('; ') : null);
      if (why) rows.push(stays(b.path, b.bytes, why));
      else items.push({ kind: 'build-output', path: b.path, bytes: b.bytes, mtime: b.newest, reason: 'its work was joined', rule: 'worktree/release-build', folder: f.path, commit: st.commit });
    }
  } else {
    const why = wholeRefusal(S, f, { probes: look });
    if (why) return done([stays(f.path, f.info.bytes, why)]);
    items = [{ kind: 'worktree', path: f.path, bytes: f.info.bytes, mtime: f.info.newest, reason: 'its branch was merged', rule: 'worktree/release', folder: f.path, commit: stored(f.path).commit }];
  }
  if (!live) return done([...rows, ...items.map((i) => ({ path: i.path, bytes: i.bytes, removed: false, why: null }))]);
  const unlock = takeLock(S);
  try { rows = [...rows, ...applyItems(S, items, { probes: probes ?? DEFAULT_PROBES, free, now: () => new Date(now), by }).map((r) => ({ path: r.item.path, bytes: r.item.bytes, removed: r.removed, why: r.why, note: r.note, told: true }))]; } finally { unlock(); }
  return done(rows);
}

export const releaseLine = (r) => (r.why ? `kept: ${r.path}: ${r.why}` : `${r.removed ? 'removed' : 'would remove (list only: the setting is off or --apply was not given)'} ${fmt(r.bytes)}: ${r.path}${r.note ? ` (${r.note})` : ''}`);

const printItems = (items, say) => items.forEach((i) => say(`${new Date(i.mtime).toISOString().slice(0, 10)}\t${fmt(i.bytes)}\t${i.kind}\t${i.path}\t${i.reason}${i.listOnly ? ' (listed only)' : ''}`));

/** Runs one command; answers the exit code. ctx: { cwd, say, probes, free, now } (tests replace them). */
export function main(argv, ctx = {}) {
  const say = ctx.say ?? ((l) => console.log(l));
  const [cmd, ...rest] = argv;
  const val = (f) => { const i = rest.indexOf(f); return i >= 0 ? rest[i + 1] : undefined; };
  const has = (f) => rest.includes(f);
  const probes = ctx.probes ?? DEFAULT_PROBES, free = ctx.free ?? freeBytes, now = ctx.now ?? Date.now();
  const fields = ['--path', '--what', '--by', '--bytes', '--commit', '--archive', '--rule', '--reason'];
  const known = ['--settings', '--apply', '--json', '--need', '--builds', '--save', ...fields];
  const bad = rest.filter((a, i) => a.startsWith('--') && !known.includes(a) && !(rest[i - 1] === '--settings' || fields.includes(rest[i - 1])));
  if (!['report', 'clean', 'trim', 'gate', 'release', 'content', 'record', 'reconcile', 'branches', 'finished', 'listing'].includes(cmd) || bad.length) { say('usage: disk.mjs report | clean [--apply] [--json] | trim [--apply] | release <worktree> [--builds] [--apply] | content <worktree> [--save <commit>] | gate --need <GB>   [--settings <file>]'); return 2; }
  let S;
  try { S = loadSettings({ cwd: ctx.cwd, file: val('--settings') }); } catch (e) { say(`disk.mjs: ${e.message}`); return 2; }
  const enabled = S.disk.applyEnabled === true;
  if (['report', 'clean', 'trim', 'release', 'content'].includes(cmd)) os.setPriority(os.constants.priority.PRIORITY_LOW);
  try {
    if (cmd === 'report') { report(S, { free, now }).lines.forEach(say); return 0; }
    if (cmd === 'branches') { heldBranches(S).forEach((p) => say(p)); return 0; }
    if (cmd === 'finished') { finishedBranches(S).forEach((b) => say(b)); return 0; }
    if (cmd === 'listing') { say(listRunning(S) ? 'a test list is running' : 'no test list is running'); return 0; }
    if (cmd === 'reconcile') { say(reconcileLine(S) ?? 'no tracker is set'); return 0; }
    if (cmd === 'record') {
      const verb = rest[0];
      const given = Object.fromEntries(fields.filter((f) => val(f) !== undefined).map((f) => [f.slice(2), val(f)]));
      if (!['removing', 'removed', 'kept'].includes(verb) || !given.path || !given.what) { say('usage: disk.mjs record removing|removed|kept --path <p> --what whole|build-output ...'); return 2; }
      if (verb !== 'kept' && given.bytes === undefined && fs.existsSync(given.path)) given.bytes = walk(given.path).bytes;
      const t = verb === 'kept' ? tellKept(S, given) : tell(S, verb, given);
      if (!t.ok) say(t.why);
      return t.ok ? 0 : 1;
    }
    if (cmd === 'release' || cmd === 'content') {
      const target = rest.find((a, i) => !a.startsWith('--') && rest[i - 1] !== '--settings');
      if (!target) { say(`usage: disk.mjs ${cmd} <worktree>`); return 2; }
      if (cmd === 'content') {
        const commit = rest[rest.indexOf('--save') + 1];
        // Any work folder of the repository, wherever it is: the daily clean-up asks before it removes one.
        const named = path.resolve(target);
        // A link is never read through; a folder reached through a link above it is judged by its real path too.
        if (fs.lstatSync(named, { throwIfNoEntry: false })?.isSymbolicLink()) { say('is a link: never followed'); return 1; }
        const dir = real(named);
        const used = slotNames(named, S)[0] ?? slotNames(dir, S)[0] ?? walking(dir);
        const info = walk(dir);
        let why = pathRefusal(S, named, info) ?? pathRefusal(S, dir, info) ?? (info.unreadable.length ? 'holds a folder that could not be read' : null) ?? folderContent(S, dir).why
          ?? ownerRefusal(S, dir) ?? used;
        let saved = null;
        if (!why && has('--save')) { saved = keepResults(S, dir, commit); why = saved.why; }
        say(why ?? (saved?.to ? `${saved.count} result files saved in ${saved.to}` : 'nothing in it is protected'));
        return why ? 1 : 0;
      }
      const results = release(S, target, { builds: has('--builds'), apply: has('--apply'), probes: ctx.probes, free, now });
      results.forEach((r) => say(releaseLine(r)));
      return results.some((r) => r.why) ? 1 : 0;
    }
    if (cmd === 'clean' || cmd === 'trim') {
      if (has('--apply') && !enabled) { say(`refused: ${off}`); return 1; }
      if (has('--apply') && listRunning(S)) { say('not started: a test list is running'); return 1; }
      const release = has('--apply') ? takeLock(S) : null;
      try {
        const p = plan(S, { probes: ctx.probes, now, scanned: scan(S, { candidatesOnly: true }) });
        if (cmd === 'trim') p.items = p.items.filter((i) => i.kind === 'build-output');
        if (has('--json')) say(JSON.stringify(p, null, 2));
        else { printItems(p.items, say); say(`${p.items.length} to remove (${fmt(p.items.reduce((s, i) => s + i.bytes, 0))}); ${p.refused.length} refused; ${p.kept} build folders kept by the newest-and-recent rules; ${p.unfinished} old work folders not finished${has('--apply') ? '' : '; nothing was removed'}`); }
        if (!has('--apply')) return 0;
        const by = val('--by') ?? `disk.mjs ${cmd}`;
        if (cmd === 'clean') for (const s of p.stays) { const t = tellKept(S, { path: s.path, what: 'whole', by, reason: s.reason }); if (!t.ok) { say(t.why); break; } }
        const results = applyItems(S, p.items, { probes, free, now: () => new Date(now), by });
        results.forEach((r) => say(`${r.removed ? 'removed' : 'kept'}\t${fmt(r.item.bytes)}\t${r.item.path}${r.why ? `\t${r.why}` : ''}${r.note ? `\t${r.note}` : ''}`));
        say(`removed ${results.filter((r) => r.removed).length} of ${results.length}; free now ${fmt(free(volume(S)))}`);
        return results.some((r) => !r.removed && !r.item.listOnly) ? 1 : 0;
      } finally { release?.(); }
    }
    // gate
    const need = Number(val('--need') ?? S.disk.needGb ?? 0);
    if (!Number.isFinite(need) || need < 0) { say('usage: disk.mjs gate --need <GB>'); return 2; }
    const want = (S.disk.floorGb + need) * GB;
    if (free(volume(S)) >= want) { say(`ok: ${fmt(free(volume(S)))} free, ${S.disk.floorGb + need} GB wanted (floor ${S.disk.floorGb} + need ${need})`); return 0; }
    if (enabled) {
      const release = takeLock(S);
      try { const r = applyItems(S, plan(S, { probes: ctx.probes, now }).items, { probes, free, now: () => new Date(now) }); say(`cleaned ${r.filter((x) => x.removed).length} item(s)`); } finally { release(); }
      if (free(volume(S)) >= want) { say(`ok after cleaning: ${fmt(free(volume(S)))} free`); return 0; }
    }
    const left = plan(S, { probes: ctx.probes, now }).items.sort((a, b) => b.bytes - a.bytes).slice(0, 5);
    say(`refused: ${fmt(free(volume(S)))} free, ${S.disk.floorGb + need} GB wanted (floor ${S.disk.floorGb} + need ${need})${enabled ? '' : `; ${off}`}`);
    say(left.length ? 'the five largest removable items:' : 'nothing the rules allow is removable');
    printItems(left, say);
    return 1;
  } catch (e) { say(`disk.mjs: ${e.message}`); return /another session/.test(e.message) ? 1 : 2; }
}

if (!isMainThread) { if (workerData?.diskWalk) measure(workerData.diskWalk); }
else if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
