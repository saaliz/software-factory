// Work folders and their branches, recorded in the tracker's chained events (TRACKER.md "Folders").
// The events are of the store's old `branch` type, which every installed version reads and passes over.
// A folder has lives: it is added, its removal is announced (`removing`) and then said done (`removed`) or not (`kept`);
// added again after that, it starts a new life. Nothing is rewritten and nothing here touches a folder.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { nameKey } from './tracker-rules.mjs';

const need = (condition, message) => { if (!condition) throw new Error(message); };
const WHAT = ['whole', 'build-output'];

// The one spelling of a path: absolute, forward slashes, no \\?\ prefix, no doubled or trailing slash.
export function folderPath(path) {
  need(typeof path === 'string' && path.trim(), 'A folder needs --path');
  const slashed = path.replace(/\\/g, '/').replace(/^\/\/\?\//, '');
  // On Windows /e/work or \wt has no drive: it would be read as a folder of whatever drive one stands on.
  need(process.platform !== 'win32' || !/^\/(?!\/)/.test(slashed), `${path}: give the path with its drive letter`);
  const full = /^([a-z]:\/|\/)/i.test(slashed) ? slashed : resolve(slashed).replace(/\\/g, '/');
  return posix.normalize(full).replace(/(?<![:/])\/+$/, '');
}
export const folderKey = (path) => folderPath(path).toLowerCase();

// Every life of every folder, oldest first; `current` maps a path to its latest one.
export function foldersOf(events) {
  const lives = [];
  const current = new Map();
  for (const { type, body, at } of events) {
    const entry = type === 'branch' ? body.folder : null;
    if (!entry) continue;
    const key = folderKey(entry.path);
    let life = current.get(key);
    if (entry.op === 'add' && (!life || life.state === 'removed')) {
      life = { path: entry.path, state: 'present', added_at: at, added_by: entry.by, branch: null, commit: null,
        item: null, removed_at: null, removed_by: null, what: null, bytes: null, archive: null, kept_reason: null,
        cleaning: false };
      lives.push(life);
      current.set(key, life);
    }
    for (const name of ['branch', 'commit', 'item', 'archive']) if (entry[name]) life[name] = entry[name];
    if (entry.op === 'removing') {
      if (entry.what === 'whole') life.state = 'removing'; else life.cleaning = true;
    } else if (entry.op === 'removed') {
      Object.assign(life, { removed_at: at, removed_by: entry.by, what: entry.what, bytes: entry.bytes ?? null });
      if (entry.what === 'whole') life.state = 'removed';
      life.cleaning = false;
    } else if (entry.op === 'kept') {
      life.kept_reason = entry.reason;
      if (entry.what === 'whole') life.state = 'present'; else life.cleaning = false;
    }
  }
  return { lives, current };
}

// The entry to store for one command, or null when the record already says it (a repeat). Refusals throw.
export function folderEntry(events, input) {
  const { op, path, by, what, branch, commit, item, bytes, archive, rule, reason } = input;
  need(['add', 'removing', 'removed', 'kept'].includes(op), 'Expected folder add, removing, removed or kept');
  need(typeof by === 'string' && by.trim(), 'A folder record needs --by');
  need(!commit || /^[0-9a-f]{40}$/.test(commit), '--commit is the full 40-hex id');
  need(bytes === undefined || (Number.isSafeInteger(bytes) && bytes >= 0), '--bytes is a whole number');
  const entry = Object.fromEntries(Object.entries({ op, path: folderPath(path), by, what, branch, commit, item, bytes,
    archive, rule, reason }).filter(([, value]) => value !== undefined));
  const life = foldersOf(events).current.get(folderKey(path));
  if (op === 'add') {
    need(life?.state !== 'removing', `${entry.path} is being removed: say removed or kept before adding it`);
    const same = life && life.state === 'present' && ['branch', 'commit', 'item'].every((name) => !entry[name] || entry[name] === life[name]);
    return same ? null : entry;
  }
  need(WHAT.includes(what), `folder ${op} needs --what ${WHAT.join('|')}`);
  need(life, `${entry.path} has no record: add or import it first; no record, no removal`);
  if (life.state === 'removed') {
    need(op === 'removed' && what === 'whole', `${entry.path} is recorded as removed; a folder made again is added again`);
    return null;
  }
  if (op === 'removing') {
    need(what === 'whole' || life.state === 'present', `${entry.path} is being removed as a whole`);
    return (what === 'whole' ? life.state === 'removing' : life.cleaning) ? null : entry;
  }
  if (op === 'kept') { need(typeof reason === 'string' && reason.trim(), 'folder kept needs --reason'); return entry; }
  need(what === 'whole' ? life.state === 'removing' : life.cleaning,
    `${entry.path}: folder removing --what ${what} was not recorded before this`);
  return entry;
}

const git = (cwd, ...args) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 });
  return run.status === 0 ? run.stdout.trim() : null;
};

// The branches the server holds, or null when it cannot be read.
export const serverBranches = (repo) => {
  const out = repo && existsSync(repo) ? git(repo, 'for-each-ref', 'refs/heads', '--format=%(refname:short)') : null;
  return out === null ? null : out.split(/\r?\n/).filter(Boolean);
};

// Each life with where its branch stands: the server says whether it is there, the ledger whether it was closed.
export function withBranches(lives, server, ledger) {
  const there = server && new Set(server);
  return lives.map((life) => ({ ...life,
    branch_state: !life.branch || !there ? null : there.has(life.branch) ? 'present' : 'removed',
    branch_closed: Boolean(life.branch) && ledger.get(nameKey(life.branch))?.state === 'closed' }));
}

// The folders directly under `root`, with the branch and commit git holds for each.
export function onDisk(root, repo) {
  const registered = new Map();
  for (const block of (repo && git(repo, 'worktree', 'list', '--porcelain'))?.split(/\r?\n\r?\n/) ?? []) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (path) registered.set(folderKey(path), { commit: /^HEAD (\S+)/m.exec(block)?.[1], branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1]?.trim() });
  }
  const base = folderPath(root);
  return readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => {
    const path = `${base}/${entry.name}`;
    let held = registered.get(folderKey(path));
    // A clone of its own. Only a folder with its own .git is asked, so git never answers for a parent folder.
    if (!held && existsSync(join(path, '.git'))) {
      const branch = git(path, 'symbolic-ref', '-q', '--short', 'HEAD');
      held = { commit: git(path, 'rev-parse', 'HEAD') ?? undefined, branch: branch ?? undefined };
    }
    return { path, registered: registered.has(folderKey(path)), ...(held?.branch && { branch: held.branch }), ...(held?.commit && { commit: held.commit }) };
  });
}

// Where the record and the disk (and the server) differ. Reads only.
export function reconcile(events, root, repo, known = []) {
  const { current, lives } = foldersOf(events);
  const base = `${folderKey(root)}/`;
  const disk = onDisk(root, repo);
  const there = new Set(disk.map((folder) => folderKey(folder.path)));
  const under = [...current].filter(([key]) => key.startsWith(base) && !key.slice(base.length).includes('/'));
  const recorded = new Set([...lives.map((life) => life.branch).filter(Boolean), ...known].map((name) => name.toLowerCase()));
  const itemed = new Set(known.map((name) => name.toLowerCase()));
  const server = serverBranches(repo) ?? [];
  const foldered = new Set(lives.map((life) => life.branch).filter(Boolean).map((name) => name.toLowerCase()));
  return {
    // A folder record says where a branch was checked out, not what the work is: these have no item and no ledger row.
    folderOnly: server.filter((name) => foldered.has(name.toLowerCase()) && !itemed.has(name.toLowerCase())),
    uncommitted: disk.filter((folder) => existsSync(join(folder.path, '.git')))
      .map((folder) => ({ path: folder.path, out: git(folder.path, '--no-optional-locks', 'status', '--porcelain') }))
      .filter(({ out }) => out !== '').map(({ path, out }) => `${path} (${out === null ? 'cannot be asked' : `${out.split(/\r?\n/).length} file(s)`})`),
    unrecorded: disk.filter((folder) => !current.has(folderKey(folder.path))).map((folder) => folder.path),
    gone: under.filter(([key, life]) => life.state === 'present' && !there.has(key)).map(([, life]) => life.path),
    back: under.filter(([key, life]) => life.state === 'removed' && there.has(key)).map(([, life]) => life.path),
    unfinished: under.filter(([, life]) => life.state === 'removing' || life.cleaning).map(([, life]) => life.path),
    branches: server.filter((name) => !recorded.has(name.toLowerCase())),
  };
}

export const reconcileText = (found) => Object.entries({ unrecorded: 'on disk, no record', gone: 'recorded present, gone',
  back: 'recorded removed, there', unfinished: 'removing left over', branches: 'server branches with no record',
  folderOnly: 'branches with only a folder record', uncommitted: 'folders with uncommitted files' })
  .flatMap(([key, label]) => [`${label}: ${found[key].length}`, ...found[key].map((name) => `  ${name}`)]).join('\n');

export const foldersText = (lives) => [...lives.map((life) => [life.state, life.path, life.branch ?? '-',
  life.commit?.slice(0, 9) ?? '-', ...(life.branch_state === 'removed' ? ['branch removed'] : []),
  ...(life.branch_closed ? ['branch closed'] : []), ...(life.removed_at ? [`${life.what} removed ${life.removed_at} by ${life.removed_by}`] : []),
  ...(life.kept_reason ? [`kept: ${life.kept_reason}`] : [])].join(' | ')), `${lives.length} folder record(s)`].join('\n');
