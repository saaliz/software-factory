// Disk budget for a machine that builds and tests: measure it, list what may go, and (only when the project says so) remove it.
// factory/methods/machine-capacity.md ("Disk") is the method. Everything is "show only" unless the project's setting says
// "applyEnabled": true AND --apply is given. Settings: the "disk" part of factory/harness.json (or --settings <file>):
//   { "floorGb": 25, "targetGb": 40, "needGb": 5, "applyEnabled": false, "noDocker": false, "stateDir": "<folder>",
//     "roots": [ { "path": "<folder>", "class": "worktree", "buildOutput": ["bin","obj","dist"], "keepNewest": 2, "keepDays": 1 },
//                { "path": "<folder>", "class": "cache", "maxGb": 5 }, { "path": "<folder>", "class": "evidence" } ],
//     "protected": ["<path or name pattern>"] }
//   node factory/tools/disk.mjs report                     free space, size per class, growth since the last report (one line appended to
//                                                          <stateDir>/report.jsonl), days until the floor
//   node factory/tools/disk.mjs clean [--json]             the list: what the rules would remove, oldest first, with size and reason
//   node factory/tools/disk.mjs clean --apply              removes exactly that list (refuses while applyEnabled is not true)
//   node factory/tools/disk.mjs release <worktree> [--apply]   one finished work folder, after orphans.mjs's checks (the merge step's call)
//   node factory/tools/disk.mjs gate --need <GB>           exit 0 when floor + need is free; else exit 1 and the five largest removable items.
//                                                          With applyEnabled it cleans once and looks again before it refuses.
// Exit: 0 done / enough room; 1 refused or not enough room; 2 bad usage or settings (an unknown class is an error, never a default).
// The classes: worktree (a folder of work folders: build output by name, and whole finished work folders through orphans.mjs),
// cache (listed above maxGb; never removed by --apply), evidence (measured only). A folder in no root is never touched.
// Safety: a link or junction is never followed, and an item that is one, or holds one, is refused. Removal stays inside its root.
// "In use" is a process naming the folder, a container mounting it, or a slot lock or ticket naming it; a check that cannot run
// counts as in use. "Stored" is the work folder's commit being on a branch of the shared repository; a commit stored nowhere
// is refused. Tracked files, databases, dumps, mail and anything protected are refused. One lock: two sessions never clean at
// once. Every removal leaves a line in <stateDir>/receipts.jsonl: path, size, commit, rule, time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { processesIn, mountsIn, removeWorktree } from './orphans.mjs';

const GB = 1024 ** 3;
const DAY = 86_400_000;
export const CLASSES = ['worktree', 'cache', 'evidence'];
const DEFAULT_PROBES = { processesIn, mountsIn };
const RISKY = /\.(sql|dump|bak|backup|mdf|ldf|sqlite3?|db|mbox|eml|pst|pgdump)$/i;

const fmt = (b) => `${(b / GB).toFixed(2)} GB`;
const fold = (p) => { const s = p.split(path.sep).join('/'); return process.platform === 'linux' ? s : s.toLowerCase(); };
const real = (p) => { try { return fs.realpathSync.native(path.resolve(p)); } catch { return path.resolve(p); } };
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
      if (path.dirname(d) === d) throw new Error('no factory/harness.json here or above: name a settings file with --settings');
    }
  }
  const disk = JSON.parse(text).disk;
  if (!disk || typeof disk !== 'object') throw new Error('the project has no "disk" setting');
  validate(disk);
  const roots = disk.roots.map((r) => ({ ...r, abs: path.resolve(root, r.path) }));
  return { root, disk: { ...disk, roots }, stateDir: path.resolve(root, disk.stateDir ?? path.join('.local', 'factory', 'disk')) };
}

export function validate(d) {
  const bad = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (!num(d.floorGb)) bad.push('floorGb must be a number of GB');
  if (d.targetGb !== undefined && (!num(d.targetGb) || d.targetGb < d.floorGb)) bad.push('targetGb must be a number not under floorGb');
  if (d.needGb !== undefined && !num(d.needGb)) bad.push('needGb must be a number of GB');
  for (const k of ['applyEnabled', 'noDocker']) if (d[k] !== undefined && typeof d[k] !== 'boolean') bad.push(`${k} must be true or false`);
  if (d.protected !== undefined && !(Array.isArray(d.protected) && d.protected.every((x) => typeof x === 'string' && x))) bad.push('protected must be a list of strings');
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

/** The protected pattern that covers p (the item or anything above or under it), or null. */
export function protectedBy(p, S) {
  const np = fold(p);
  for (const pat of S.disk.protected ?? []) {
    if (/[\\/]/.test(pat) || path.isAbsolute(pat)) {
      const abs = fold(path.resolve(S.root, pat));
      if (np === abs || np.startsWith(`${abs}/`) || abs.startsWith(`${np}/`)) return pat;
    } else if (np.split('/').some((seg) => nameMatcher([pat])(seg))) return pat;
  }
  return null;
}

/** Measures every root, once: [{ root, bytes, kids: [{ name, path, link, info }] }]. */
export function scan(S) {
  return S.disk.roots.map((r) => {
    const out = { root: r, bytes: 0, kids: [] };
    const st = fs.lstatSync(r.abs, { throwIfNoEntry: false });
    if (!st) throw new Error(`root ${r.abs} does not exist`);
    if (st.isSymbolicLink()) throw new Error(`root ${r.abs} is a link: name the real folder`);
    const opts = r.class === 'worktree' ? { builds: new Set(r.buildOutput), nameMatch: nameMatcher(S.disk.protected ?? []) } : { nameMatch: nameMatcher(S.disk.protected ?? []) };
    if (r.class === 'evidence') { out.bytes = walk(r.abs).bytes; return out; }
    for (const e of fs.readdirSync(r.abs, { withFileTypes: true })) {
      const p = path.join(r.abs, e.name);
      const s = fs.lstatSync(p);
      if (s.isSymbolicLink()) out.kids.push({ name: e.name, path: p, link: true, info: null });
      else if (s.isDirectory()) { const info = walk(p, opts); out.bytes += info.bytes; out.kids.push({ name: e.name, path: p, link: false, info }); }
      else out.bytes += s.size;
    }
    return out;
  });
}

// ------------------------------------------------------------------ the rules

/** Slot locks and tickets (the slot script's folder) that name this folder. */
function slotNames(dir, S) {
  const base = process.env.FACTORY_SLOTS ?? S.disk.slots ?? path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'software-factory', 'slots');
  const want = fold(dir);
  const hits = [];
  const look = (d) => {
    let names; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && /-queue$/.test(e.name)) look(f);
      else if (e.isFile() && /\.(lock|json)$/.test(e.name) && e.name !== 'log.jsonl') { try { if (fold(fs.readFileSync(f, 'utf8').replace(/\\\\/g, '/')).includes(want)) hits.push(e.name); } catch { /* unreadable: ignored, the process check still stands */ } }
    }
  };
  look(base);
  return hits;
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
  for (const s of slotNames(dir, S)) out.push(`slot file ${s} names it`);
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

/**
 * What the rules would remove and what they refuse: { items, refused, kept }. An item: { kind, path, bytes, mtime, reason, rule,
 * folder, commit, listOnly }. Oldest first. Nothing is removed. probes replace the process and container checks (tests).
 */
export function plan(S, { probes = DEFAULT_PROBES, now = Date.now(), scanned = scan(S) } = {}) {
  const items = [], refused = [];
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
      const folders = sc.kids.filter((k) => { if (k.link) refuse(k.path, 0, 'is a link: never followed'); return !k.link; });
      const rank = new Map([...folders].sort((a, b) => b.info.newest - a.info.newest).map((f, i) => [f.path, i]));
      const memo = new Map();
      const inUse = (f) => { if (!memo.has(f.path)) memo.set(f.path, busy(f.path, S, probes)); return memo.get(f.path); };
      for (const f of folders.sort((a, b) => a.info.newest - b.info.newest)) {
        const old = (t) => (now - t) / DAY >= keepDays;
        const bad = commonRefusal(f.path, f.info);
        const when = Math.floor((now - f.info.newest) / DAY);
        let wholeGone = false;
        if (rank.get(f.path) >= keepNewest && old(f.info.newest)) {
          // A refusal that its build folders show again is not listed twice; an ordinary "not finished yet" is only counted.
          const safety = (why) => { if (!f.info.builds.length) refuse(f.path, f.info.bytes, why); };
          const unsafe = bad || (f.info.links.length ? `holds a link (${path.basename(f.info.links[0])}): never followed` : null) || (f.info.unreadable.length ? 'holds a folder that could not be read' : null);
          const st = unsafe ? null : stored(f.path);
          if (unsafe) safety(unsafe);
          else if (!st.ok) safety(st.why);
          else {
            let res;
            try { res = removeWorktree(primary(f.path), f.path, { dryRun: true, noDocker: S.disk.noDocker === true, main: S.disk.mainBranch, probes }); } catch (e) { res = { removed: false, refused: [`orphans.mjs could not run: ${e.message}`] }; }
            if (res.refused.length) unfinished++;
            else { items.push({ kind: 'worktree', path: f.path, bytes: f.info.bytes, mtime: f.info.newest, reason: `finished work folder, untouched for ${when} days; orphans.mjs accepts it`, rule: 'worktree/finished', folder: f.path, commit: st.commit }); wholeGone = true; }
          }
        }
        if (wholeGone) continue;
        for (const b of f.info.builds.sort((a, c) => a.newest - c.newest)) {
          const fail = (why) => refuse(b.path, b.bytes, why);
          if (b.links.length) { fail(`holds a link (${path.basename(b.links[0])}): never followed`); continue; }
          if (bad) { fail(bad); continue; }
          if (b.risky.length) { fail(`holds a database, dump or mail file (${path.basename(b.risky[0])})`); continue; }
          if (b.unreadable.length) { fail('holds a folder that could not be read'); continue; }
          if (b.hit) { fail(`holds a protected name (${path.basename(b.hit)})`); continue; }
          if (rank.get(f.path) < keepNewest || !old(b.newest)) { kept++; continue; }
          const tracked = git(f.path, ['ls-files', '-z', '--', path.relative(f.path, b.path)]);
          if (!tracked.ok) { fail('git could not say whether it holds tracked files'); continue; }
          if (tracked.out) { fail('holds files git tracks: it is source, not build output'); continue; }
          const st = stored(f.path);
          if (!st.ok) { fail(st.why); continue; }
          const use = inUse(f);
          if (use.length) { fail(use.join('; ')); continue; }
          items.push({ kind: 'build-output', path: b.path, bytes: b.bytes, mtime: b.newest, reason: `build output "${path.basename(b.path)}" of ${f.name}, ${Math.floor((now - b.newest) / DAY)} days old, ${keepNewest} newer work folders are kept`, rule: 'worktree/buildOutput', folder: f.path, commit: st.commit });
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
  return { items, refused, kept, unfinished };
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
export function applyItems(S, items, { probes = DEFAULT_PROBES, free = freeBytes, now = () => new Date() } = {}) {
  const out = [];
  fs.mkdirSync(S.stateDir, { recursive: true });
  for (const item of items) {
    const done = (removed, why) => out.push({ item, removed, why });
    if (item.listOnly) { done(false, 'listed only: the kit never removes a cache'); continue; }
    const named = S.disk.roots.find((r) => inside(r.abs, item.path) && fold(r.abs) !== fold(item.path));
    const st = fs.lstatSync(item.path, { throwIfNoEntry: false });
    if (!st) { done(false, 'is already gone'); continue; }
    if (st.isSymbolicLink()) { done(false, 'is a link: never followed'); continue; }
    // Every step between the named root and the item must be a real folder: the real path is the root's real path plus the rest.
    if (!named || fold(real(item.path)) !== fold(path.join(real(named.abs), path.relative(named.abs, item.path)))) { done(false, 'is not inside its named root'); continue; }
    const root = named.abs;
    const before = free(root);
    let why = null;
    try {
      if (item.kind === 'worktree') {
        const r = removeWorktree(primary(item.path), item.path, { noDocker: S.disk.noDocker === true, main: S.disk.mainBranch, probes });
        if (!r.removed) why = `orphans.mjs refuses: ${r.refused.slice(0, 2).join('; ')}`;
      } else {
        const w = walk(item.path);
        const use = busy(item.folder, S, probes);
        if (w.links.length) why = 'now holds a link: never followed';
        else if (w.risky.length || w.unreadable.length) why = 'now holds a database file or an unreadable folder';
        else if (use.length) why = use.join('; ');
        else fs.rmSync(item.path, { recursive: true, force: true, maxRetries: 2 });
      }
    } catch (e) { why = `removal failed: ${e.message}`; }
    if (why) { done(false, why); continue; }
    receipt(S, { at: now().toISOString(), path: item.path, bytes: item.bytes, commit: item.commit, rule: item.rule, kind: item.kind, reason: item.reason, freeBefore: before, freeAfter: free(root), by: process.pid });
    done(true, null);
  }
  return out;
}

// ------------------------------------------------------------------ commands

const volume = (S) => S.disk.roots[0].abs;
const off = 'apply is off: the project setting "applyEnabled": true is not present, so nothing is removed';

/** The report; appends one line to the log. */
export function report(S, { free = freeBytes, now = Date.now(), scanned = scan(S), log = true } = {}) {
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

const printItems = (items, say) => items.forEach((i) => say(`${new Date(i.mtime).toISOString().slice(0, 10)}\t${fmt(i.bytes)}\t${i.kind}\t${i.path}\t${i.reason}${i.listOnly ? ' (listed only)' : ''}`));

/** Runs one command; answers the exit code. ctx: { cwd, say, probes, free, now } (tests replace them). */
export function main(argv, ctx = {}) {
  const say = ctx.say ?? ((l) => console.log(l));
  const [cmd, ...rest] = argv;
  const val = (f) => { const i = rest.indexOf(f); return i >= 0 ? rest[i + 1] : undefined; };
  const has = (f) => rest.includes(f);
  const probes = ctx.probes ?? DEFAULT_PROBES, free = ctx.free ?? freeBytes, now = ctx.now ?? Date.now();
  const known = ['--settings', '--apply', '--json', '--need'];
  const bad = rest.filter((a, i) => a.startsWith('--') && !known.includes(a) && !(rest[i - 1] === '--settings'));
  if (!['report', 'clean', 'gate', 'release'].includes(cmd) || bad.length) { say('usage: disk.mjs report | clean [--apply] [--json] | release <worktree> [--apply] | gate --need <GB>   [--settings <file>]'); return 2; }
  let S;
  try { S = loadSettings({ cwd: ctx.cwd, file: val('--settings') }); } catch (e) { say(`disk.mjs: ${e.message}`); return 2; }
  const enabled = S.disk.applyEnabled === true;
  try {
    if (cmd === 'report') { report(S, { free, now }).lines.forEach(say); return 0; }
    if (cmd === 'release') {
      const target = rest.find((a, i) => !a.startsWith('--') && rest[i - 1] !== '--settings');
      if (!target) { say('usage: disk.mjs release <worktree> [--apply]'); return 2; }
      const sc = scan(S);
      const wt = real(target);
      const top = sc.find((s) => s.root.class === 'worktree' && s.kids.some((k) => !k.link && fold(real(k.path)) === fold(wt)));
      const kid = top?.kids.find((k) => fold(real(k.path)) === fold(wt));
      if (!kid) { say(`refused: ${target} is not a work folder directly under a worktree root of the disk setting`); return 1; }
      const why = commonRefusalFor(S, kid);
      if (why) { say(`refused: ${why}`); return 1; }
      const st = stored(kid.path);
      if (!st.ok) { say(`refused: ${st.why}`); return 1; }
      let res; try { res = removeWorktree(primary(kid.path), kid.path, { dryRun: true, noDocker: S.disk.noDocker === true, main: S.disk.mainBranch, probes }); } catch (e) { res = { refused: [e.message] }; }
      if (res.refused.length) { say(`refused: orphans.mjs refuses: ${res.refused.join('; ')}`); return 1; }
      const item = { kind: 'worktree', path: kid.path, bytes: kid.info.bytes, mtime: kid.info.newest, reason: 'its branch was merged', rule: 'worktree/release', folder: kid.path, commit: st.commit };
      if (!has('--apply')) { say(`would remove ${fmt(item.bytes)}: ${kid.path} (list only)`); return 0; }
      if (!enabled) { say(`refused: ${off}`); return 1; }
      const release = takeLock(S);
      try { const r = applyItems(S, [item], { probes, free })[0]; say(r.removed ? `removed ${fmt(item.bytes)}: ${kid.path}` : `refused: ${r.why}`); return r.removed ? 0 : 1; } finally { release(); }
    }
    if (cmd === 'clean') {
      if (has('--apply') && !enabled) { say(`refused: ${off}`); return 1; }
      const release = has('--apply') ? takeLock(S) : null;
      try {
        const p = plan(S, { probes, now });
        if (has('--json')) say(JSON.stringify(p, null, 2));
        else { printItems(p.items, say); say(`${p.items.length} to remove (${fmt(p.items.reduce((s, i) => s + i.bytes, 0))}); ${p.refused.length} refused; ${p.kept} build folders kept by the newest-and-recent rules; ${p.unfinished} old work folders not finished${has('--apply') ? '' : '; nothing was removed'}`); }
        if (!has('--apply')) return 0;
        const results = applyItems(S, p.items, { probes, free, now: () => new Date(now) });
        results.forEach((r) => say(`${r.removed ? 'removed' : 'kept'}\t${fmt(r.item.bytes)}\t${r.item.path}${r.why ? `\t${r.why}` : ''}`));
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
      try { const r = applyItems(S, plan(S, { probes, now }).items, { probes, free, now: () => new Date(now) }); say(`cleaned ${r.filter((x) => x.removed).length} item(s)`); } finally { release(); }
      if (free(volume(S)) >= want) { say(`ok after cleaning: ${fmt(free(volume(S)))} free`); return 0; }
    }
    const left = plan(S, { probes, now }).items.sort((a, b) => b.bytes - a.bytes).slice(0, 5);
    say(`refused: ${fmt(free(volume(S)))} free, ${S.disk.floorGb + need} GB wanted (floor ${S.disk.floorGb} + need ${need})${enabled ? '' : `; ${off}`}`);
    say(left.length ? 'the five largest removable items:' : 'nothing the rules allow is removable');
    printItems(left, say);
    return 1;
  } catch (e) { say(`disk.mjs: ${e.message}`); return /another session/.test(e.message) ? 1 : 2; }
}

function commonRefusalFor(S, kid) {
  const pat = protectedBy(kid.path, S); if (pat) return `protected by "${pat}"`;
  if (kid.info.hit) return `holds a protected name (${path.basename(kid.info.hit)})`;
  if (kid.info.links.length) return `holds a link (${path.basename(kid.info.links[0])}): never followed`;
  const ev = S.disk.roots.filter((r) => r.class === 'evidence').map((r) => real(r.abs));
  if (ev.some((e) => inside(e, real(kid.path)) || inside(real(kid.path), e))) return 'is or holds evidence';
  return null;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
