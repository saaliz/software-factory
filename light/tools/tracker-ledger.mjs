// The branch ledger (branch.mjs writes it) is the one record of ready, join, ship, takeout and close. The tracker
// reads it here and never copies it into its own store. An item's kind is read from the files its work changes.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { nameKey } from './tracker-rules.mjs';
import { branchSettings, isProduct } from './branch-settings.mjs';

export const readLedger = (file) => readFileSync(file, 'utf8').split('\n').filter((line) => line.trim())
  .map((line) => JSON.parse(line));

// Per branch, where the ledger has it now. `open` means the tracker's own stage applies. A name opened again is new
// work; a branch closed after its ship stays shipped.
export function ledgerStates(rows) {
  const by = new Map();
  for (const row of rows) {
    if (!row.branch || row.verb === 'test') continue;
    const key = nameKey(row.branch);
    const fresh = ['open', 'adopt'].includes(row.verb);
    const before = by.get(key);
    const was = fresh ? undefined : before;
    // When the work last done under this name ended.
    const ended = fresh && ['shipped', 'closed'].includes(before?.stage) ? before.at : before?.ended;
    const state = row.verb === 'ready' ? 'ready' : row.state ?? was?.state ?? 'open';
    const shipped = state === 'shipped' || Boolean(was?.shipped);
    // Where the branch started, and the commit ranges its joins brought in.
    const from = row.verb === 'open' ? row.tip : row.verb === 'adopt' ? row.base : was?.from;
    const joined = row.verb === 'join' || (row.verb === 'record' && ['joined', 'shipped'].includes(row.state));
    const brought = !joined ? [] : row.commits?.length ? row.commits.map((commit) => [`${commit}^`, commit])
      : [[row.mergeCommit ? `${row.mergeCommit}^1` : from ?? 'main', row.tip]];
    by.set(key, { name: row.branch, state, stage: state === 'closed' && shipped ? 'shipped' : state, shipped,
      ended, from, ranges: [...(was?.ranges ?? []), ...brought],
      at: row.at, owner: row.owner ?? was?.owner ?? null, tip: row.tip ?? was?.tip ?? null });
  }
  return by;
}

// Whether the tracker's entry is for work the ledger says is over: shipped, closed, or picked before the name's last ending.
export const endedIn = (ledger) => (item) => {
  const row = ledger.get(nameKey(item.id)) ?? ledger.get(nameKey(item.branch ?? item.id));
  return Boolean(row && (['shipped', 'closed'].includes(row.stage) || (row.ended && item.pickedAt <= row.ended)));
};

// The tracker's items with the ledger laid over them: the ledger wins, and a branch the tracker never saw is listed.
export function withLedger(state, ledger) {
  const items = new Map();
  const seen = new Set();
  const left = new Map(); // entries of ended work whose name was opened again
  for (const [id, item] of state.items) {
    const row = ledger.get(nameKey(id)) ?? ledger.get(nameKey(item.branch ?? id));
    if (row) seen.add(row);
    const seenAs = row && { ...item, from: row.from, ranges: row.ranges };
    // An entry left from ended work lends the new work under its name none of its receipts.
    if (row?.ended && item.pickedAt <= row.ended) { seen.delete(row); left.set(row, item); }
    else items.set(id, !row ? item : row.state === 'open' || (item.stage === 'settled' && row.at <= item.at) ? seenAs : { ...seenAs, stage: row.stage, tip: row.tip, at: row.at });
  }
  for (const row of ledger.values()) {
    if (seen.has(row)) continue;
    const old = left.get(row);
    items.set(row.name, { id: row.name, branch: row.name, stage: row.state === 'open' ? 'picked' : row.stage,
      owner: row.owner, tip: row.tip, at: row.at, receipts: {}, from: row.from, ranges: row.ranges,
      // A hold stays with the name until it is released; an approval does not.
      hold: old?.hold, voided: Boolean(old?.receipts.approved || old?.adopted) });
  }
  return { ...state, items };
}

const TEST = /(^|\/)(tests?|__tests__)\/|\.(test|spec|e2e|walk)\.[cm]?[jt]sx?$|Tests?\.(cs|java|kt)$|(^|\/)test_[^/]*\.py$|_test\.(py|go)$/i;

export const isTest = (file) => TEST.test(file);
// Whether `commit` is `of` (a branch or a commit) or one of its ancestors.
export const within = (repo, commit, of) => git(repo, 'merge-base', '--is-ancestor', commit, end(repo, of)).status === 0;

// Product code is a fix, or a cut when the pick said so; only tests is a test change; the rest is tooling.
export function kindOfFiles(files, declared, prefixes = null) {
  if (!files?.length) return null;
  const product = files.filter((file) => isProduct(file, prefixes));
  if (product.some((file) => !TEST.test(file))) return declared === 'cut' ? 'cut' : 'fix';
  return product.length || files.every((file) => TEST.test(file)) ? 'test-change' : 'tooling';
}

const git = (repo, ...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 });

// A branch name is read here or on a remote.
const end = (repo, to) => [`refs/heads/${to}`, ...git(repo, 'remote').stdout.split('\n').filter(Boolean).map((remote) => `refs/remotes/${remote}/${to}`)]
  .find((ref) => git(repo, 'rev-parse', '--verify', '-q', ref).status === 0) ?? to;

// What git prints NUL-separated, once each, unquoted; null when git cannot tell.
function listed(repo, ...args) {
  const run = git(repo, ...args, '--');
  return run.status === 0 ? [...new Set(run.stdout.split('\0').map((entry) => entry.replace(/^\n+/, '')).filter(Boolean))] : null;
}

// Every path the ranges changed, a move as its old and its new path.
export function changedFiles(repo, ranges) {
  const found = ranges.map(([from, to]) => listed(repo, 'diff', '--name-only', '-z', '--no-renames', `${from}...${end(repo, to)}`));
  return found.includes(null) ? null : [...new Set(found.flat())];
}

// Every path the commits of a range themselves touched, merges aside.
const touched = (repo, ...range) => listed(repo, 'log', '--no-merges', '--no-renames', '--name-only', '--format=', '-z', ...range);

// The kind of an item's work, or null when git shows no change. Joined work: what its joins brought. Work still on its
// branch: its own commits, without what the line already holds.
export function kindOf(repo, item, line) {
  const files = ['joined', 'shipped'].includes(item.stage) && item.ranges?.length ? changedFiles(repo, item.ranges)
    : touched(repo, `${item.from ?? 'main'}..${end(repo, item.branch ?? item.id)}`, `^${line}`);
  return kindOfFiles(files, item.kind, branchSettings(repo).product);
}

const lfHash = (latin1) => createHash('sha256').update(latin1.replace(/\r\n/g, '\n'), 'latin1').digest('hex');
// The SHA-256 SEAL.md writes: of the file's LF text at a commit; null when the commit holds no such file.
export function sealedHash(repo, commit, file) {
  const run = spawnSync('git', ['cat-file', 'blob', `${commit}:${file}`], { cwd: repo, encoding: 'latin1', maxBuffer: 1 << 26 });
  return run.status === 0 ? lfHash(run.stdout) : null;
}

// Files at commits, asked of git together: `load` takes [commit, file] pairs and costs two calls however many there are.
function blobs(repo) {
  const ids = new Map(); // "commit:file" to blob id, null when the commit holds no such file
  const texts = new Map(); // blob id to its bytes as latin1
  const batch = (how, names) => {
    const run = spawnSync('git', ['cat-file', how], { cwd: repo, input: names.map((name) => `${name}\n`).join(''), maxBuffer: 1 << 30 });
    if (run.status !== 0) throw new Error(`the files of ${names.length} commits cannot be read: ${run.stderr ?? run.error?.message}`);
    return run.stdout;
  };
  const load = (pairs) => {
    const asked = [...new Set(pairs.map(([commit, file]) => `${commit}:${file}`))].filter((name) => !ids.has(name) && !name.includes('\n'));
    if (!asked.length) return;
    batch('--batch-check=%(objectname) %(objecttype)', asked).toString('utf8').split('\n').slice(0, asked.length)
      .forEach((line, at) => ids.set(asked[at], /^([0-9a-f]{40,64}) blob$/.exec(line)?.[1] ?? null));
    const wanted = [...new Set(asked.map((name) => ids.get(name)))].filter((id) => id && !texts.has(id));
    if (!wanted.length) return;
    const out = batch('--batch', wanted);
    for (let at = 0; at < out.length;) {
      const end = out.indexOf(10, at);
      const [id, , size] = out.toString('latin1', at, end).split(' ');
      texts.set(id, out.toString('latin1', end + 1, end + 1 + Number(size)));
      at = end + 2 + Number(size);
    }
  };
  const text = (commit, file) => { load([[commit, file]]); return texts.get(ids.get(`${commit}:${file}`)) ?? null; };
  const hashes = new Map();
  return { load, text, hash(commit, file) {
    const name = `${commit}:${file}`;
    if (name.includes('\n')) return sealedHash(repo, commit, file); // git's list is one name a line
    load([[commit, file]]);
    const id = ids.get(name);
    if (!id) return null;
    if (!hashes.has(id)) hashes.set(id, lfHash(texts.get(id)));
    return hashes.get(id);
  } };
}

// Whether `commit` is another's work this branch only took in: held by the line and not on the branch's own chain.
// Such a commit cannot be named for an approval.
export function isTakenIn(repo, from, line, branch, commit) {
  if (!line || git(repo, 'rev-parse', '--verify', '-q', end(repo, line)).status !== 0) return false;
  const chain = git(repo, 'rev-list', '--first-parent', `${from}..${end(repo, branch)}`);
  if (chain.status !== 0) throw new Error(`the commits of ${branch} cannot be read`);
  const full = git(repo, 'rev-parse', `${commit}^{commit}`).stdout.trim();
  return !chain.stdout.split('\n').includes(full) && within(repo, full, line);
}

const SEAL_ROW = /^\|\s*`([^`]+)`\s*\|\s*`?([0-9a-f]{64})`?\s*\|/i;
const LIKE_ROW = /^\|[^|]*\/[^|]*\|[^|]*\|\s*$/; // two cells, the first a path
const SEAL_FILES = ':(glob)**/SEAL*.md';

// Every table line of the SEAL files at a commit, as { seal, text }; `only` limits it to some of them.
function sealLines(repo, commit, only) {
  if (only && !only.length) return [];
  const paths = only ? only.map((path) => `:(literal)${path}`) : [SEAL_FILES];
  const run = git(repo, 'grep', '-z', '-I', '-e', '^|', commit, '--', ...paths);
  if (run.status > 1) throw new Error(`the SEAL.md files of ${commit} cannot be read`);
  return run.stdout.split('\n').filter(Boolean).map((entry) => {
    const [name, text] = entry.split('\0');
    return { seal: name.slice(commit.length + 1), text: text.trimEnd() };
  });
}
// The same lines of some SEAL files, from texts already read.
const linesOf = (read, commit, files) => files.flatMap((seal) => {
  const text = read.text(commit, seal);
  if (text === null || text.slice(0, 8000).includes('\0')) return []; // binary, as git grep -I
  return Buffer.from(text, 'latin1').toString('utf8').split('\n').filter((line) => line.startsWith('|')).map((line) => ({ seal, text: line.trimEnd() }));
});
const rowKey = ({ seal, text }) => {
  const row = SEAL_ROW.exec(text);
  return row && `${seal}\0${row[1]}\0${row[2].toLowerCase()}`;
};
const unreadable = ({ text }) => !SEAL_ROW.test(text) && LIKE_ROW.test(text);
const changedIn = (repo, from, to) => {
  const files = listed(repo, 'diff', '--name-only', '-z', '--no-renames', from, to);
  if (!files) throw new Error(`the change ${from}..${to} cannot be read`);
  return files;
};

/** Every commit an item of this name was ever approved at, by name: a second join of one branch keeps the earlier approvals. */
export const approvalsOf = (items) => (name) => {
  const item = items.find((entry) => [entry.id, entry.branch].some((as) => as && nameKey(as) === nameKey(name)));
  return [...new Set([...(item?.approvedTips ?? []), item?.approvedTip].filter(Boolean))];
};

const isSealFile = (file) => /(^|\/)SEAL[^/]*\.md$/.test(file);
const sealedNames = (repo, ...commits) => new Set(commits.flatMap((at) => sealLines(repo, at)).map((line) => SEAL_ROW.exec(line.text)?.[1]).filter(Boolean));

// Approved tests, then built: `tip` carries an approval given at `approved` when that commit is on its first-parent line and
// no test file, SEAL-named file or SEAL file differs between the two.
export function carries(repo, approved, tip) {
  if (approved === tip) return true;
  const chain = git(repo, 'rev-list', '--first-parent', tip);
  if (chain.status !== 0 || !chain.stdout.split('\n').includes(approved)) return false;
  const files = listed(repo, 'diff', '--name-only', '-z', '--no-renames', approved, tip);
  if (!files) return false;
  const named = sealedNames(repo, approved, tip);
  return !files.some((file) => isSealFile(file) || TEST.test(file) || named.has(file));
}

/** Whether the branch brings a file a SEAL row names: that needs an approval, whatever kind the work is. */
export function bringsSealed(repo, line, tip) {
  const brought = changedFiles(repo, [[line, tip]]);
  if (!brought) return false;
  const named = sealedNames(repo, tip, end(repo, line));
  return brought.some((file) => named.has(file));
}

// What a join would bring that the approval does not cover: a test or SEAL-named file the list does not hold, and a SEAL
// file changed since the approved commit. A file exactly as a believed join of another branch left it is that branch's.
export function uncovered(repo, { line, from, tip, approvedAt, files, taken }) {
  const brought = changedFiles(repo, [[line, tip]]);
  if (!brought) return ['(what the join would bring cannot be read)'];
  const named = sealedNames(repo, tip, end(repo, line));
  const { joins } = takenByJoin(repo, from ?? end(repo, line), tip, taken);
  const read = blobs(repo);
  read.load(brought.flatMap((file) => joins.filter((join) => join.files.has(file)).flatMap((join) => [[join.commit, file], [tip, file]])));
  const theirs = (file) => joins.some((join) => join.files.has(file) && read.hash(join.commit, file) === read.hash(tip, file));
  return brought.filter((file) => !theirs(file) && (isSealFile(file)
    ? Boolean(approvedAt) && sealedHash(repo, tip, file) !== sealedHash(repo, approvedAt, file)
    : (TEST.test(file) || named.has(file)) && !Object.hasOwn(files, file)));
}

// Why the join a row tells of is not believed, or null. `rows` after it may take it out again.
function doubt(repo, row, later, { approvedTips }, merge, { parentsOf, onLine }) {
  if (row.verb !== 'join') return 'it is a "record" row written after the fact, not a join';
  if (later.some((next) => next.verb === 'takeout' && next.branch && nameKey(next.branch) === nameKey(row.branch))) return 'it was taken out again';
  const parents = parentsOf.get(merge);
  if (parents.length !== 2) return 'its commit is not a merge of two';
  // The line it was joined into, or main once that has shipped and the line's branch is gone.
  if (![row.into, null].some((name) => onLine(name, merge))) return `its commit is not on the first-parent line of ${row.into}`;
  if (parents[1] !== row.tip) return 'the branch it merged is not at the tip the row names';
  const approved = approvedTips?.(row.branch) ?? [];
  if (!approved.includes(parents[1]) && !approved.some((at) => carries(repo, at, parents[1]))) return `${row.branch} has no approval of its own for that tip`;
  return null;
}

// The commits `commit` holds and `from` does not, each with its parents: one question to git, whatever the ledger's length.
function rangeOf(repo, from, commit) {
  const run = git(repo, 'rev-list', '--parents', end(repo, commit), `^${end(repo, from)}`, '--');
  const parentsOf = new Map(run.status === 0 ? run.stdout.split('\n').filter(Boolean).map((line) => line.split(' ')).map(([id, ...parents]) => [id, parents]) : []);
  const known = new Map();
  // Whether `older` is `newer` or one of its ancestors, both in the range.
  const holds = (newer, older) => {
    if (!known.has(newer)) {
      const seen = new Set([newer]);
      for (const id of seen) for (const parent of parentsOf.get(id) ?? []) if (parentsOf.has(parent)) seen.add(parent);
      known.set(newer, seen);
    }
    return known.get(newer).has(older);
  };
  return { parentsOf, holds };
}

// Every path each merge changed against its first parent, asked together.
function changedByMerges(repo, merges, parentsOf) {
  const changed = new Map(merges.map((id) => [id, new Set()]));
  if (!changed.size) return changed;
  const run = spawnSync('git', ['diff-tree', '--stdin', '-r', '--name-only', '-z', '--no-renames'],
    { cwd: repo, encoding: 'utf8', input: [...changed.keys()].map((id) => `${id} ${parentsOf.get(id)[0] ?? ''}\n`).join(''), maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`the changes of ${changed.size} joins cannot be read: ${run.stderr ?? run.error?.message}`);
  let files;
  for (const part of run.stdout.split('\0').filter(Boolean)) {
    if (changed.has(part)) files = changed.get(part);
    else files.add(part);
  }
  return changed;
}

// What the commit took in by another branch's join: per join, its line commit and the files it changed. Only a join whose
// every fact reads true counts; the rest come back with why, and their changes are this branch's.
export function takenByJoin(repo, from, commit, { rows = [], ...facts } = {}) {
  const { parentsOf, holds } = rangeOf(repo, from, commit);
  const main = branchSettings(repo).mainBranch;
  const chains = new Map();
  const onLine = (name, merge) => { // null: main's
    const line = name ?? main;
    if (!line) return false;
    if (!chains.has(line)) {
      const chain = git(repo, 'rev-list', '--first-parent', end(repo, line), '--');
      chains.set(line, new Set(chain.status === 0 ? chain.stdout.split('\n') : []));
    }
    return chains.get(line).has(merge);
  };
  const mergeOf = new Map([...parentsOf].filter(([, parents]) => parents.length === 2).reverse().map(([id, parents]) => [parents[1], id]));
  const found = [];
  rows.forEach((row, at) => {
    if (!row.branch || !['join', 'record'].includes(row.verb) || nameKey(row.branch) === nameKey(facts.branch ?? '')) return;
    for (const recorded of row.commits?.length ? row.commits : row.mergeCommit ? [row.mergeCommit] : []) {
      let c = recorded;
      if (!parentsOf.has(c) && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(c)) c = c && ([...parentsOf.keys()].find((id) => id.startsWith(c)) ?? c); // a short name
      if (!parentsOf.has(c)) {
        // A take-out rebuilds the line with new merges of the same tips and no join row of their own.
        const rebuilt = row.commits?.length ? null : mergeOf.get(row.tip);
        if (!rebuilt || within(repo, recorded, commit)) continue;
        c = rebuilt;
      }
      found.push({ commit: c, name: row.branch, why: doubt(repo, row, rows.slice(at + 1), facts, c, { parentsOf, onLine }) });
    }
  });
  const changed = changedByMerges(repo, found.map((join) => join.commit), parentsOf);
  for (const join of found) join.files = changed.get(join.commit);
  return { joins: found.filter((join) => !join.why), doubted: found.filter((join) => join.why), holds };
}

// The list an approval carries, path to hash, decided by content and not by how a commit arrived. A test file under
// the product's code, or one elsewhere that a SEAL.md row names, is on it when its text at `commit` is neither the text a believed
// join gave it nor, where no join changed it, the text the branch was opened with. Each needs a SEAL.md row that is new
// against those, or a --file; one that is gone is listed with null. A test file that a join not believed changed is
// always on it, and a row that join brought does not serve for it. The files of other new rows, and those named by hand, are listed too.
export function sealedList(repo, from, commit, given = [], taken = {}) {
  const { joins, doubted, holds } = takenByJoin(repo, from, commit, taken);
  const read = blobs(repo);
  const baseAt = (file) => {
    const by = joins.filter((join) => join.files.has(file));
    const newest = by.filter((join) => !by.some((other) => other !== join && holds(other.commit, join.commit)));
    return newest.length ? newest.map((join) => join.commit) : [from];
  };

  // The SEAL.md lines a join itself brought.
  const sealsOf = (join) => [...join.files].filter(isSealFile);
  read.load([...joins, ...doubted].flatMap((join) => sealsOf(join).flatMap((file) => [[`${join.commit}^1`, file], [join.commit, file]])));
  const brought = (join) => {
    const before = new Set(linesOf(read, `${join.commit}^1`, sealsOf(join)).map((line) => line.seal + '\0' + line.text));
    return linesOf(read, join.commit, sealsOf(join)).filter((line) => !before.has(line.seal + '\0' + line.text));
  };
  const known = [...sealLines(repo, from), ...joins.flatMap(brought)];
  // Files a join not believed changed, unless a believed join changed them since; and the rows it brought.
  const forced = new Set(doubted.flatMap((not) => [...not.files].filter((file) =>
    !joins.some((join) => join.files.has(file) && holds(join.commit, not.commit)))));
  const tainted = new Set(doubted.flatMap(brought).map(rowKey));
  const knownRows = new Set(known.map(rowKey));
  const knownBad = new Set(known.filter(unreadable).map((line) => line.text));
  const held = sealLines(repo, commit);
  const bad = held.find((line) => unreadable(line) && !knownBad.has(line.text));
  if (bad) throw new Error(`a SEAL.md row cannot be read: ${bad.text}`);

  const rows = new Map();
  const stale = new Set();
  read.load(held.map(rowKey).filter((key) => key && !knownRows.has(key)).map((key) => [commit, key.split('\0')[1]]));
  for (const line of held) {
    const key = rowKey(line);
    if (!key || knownRows.has(key)) continue;
    const [, file, hash] = key.split('\0');
    if (forced.has(file) && tainted.has(key)) continue;
    if (read.hash(commit, file) === hash) rows.set(file, hash);
    else stale.add(file);
  }
  const wrong = [...stale].find((file) => !rows.has(file));
  if (wrong) throw new Error(`the SEAL.md row of ${wrong} does not match the file`);
  for (const file of given) {
    const hash = read.hash(commit, file);
    if (!hash) throw new Error(`${file} does not exist at the approved commit`);
    rows.set(file, hash);
  }

  const sealed = new Set([...sealLines(repo, from), ...held].map((line) => SEAL_ROW.exec(line.text)?.[1]));
  const { product } = branchSettings(repo);
  const tests = new Set([...changedIn(repo, from, commit), ...joins.flatMap((join) => [...join.files]), ...forced]
    .filter((file) => TEST.test(file) && (isProduct(file, product) || sealed.has(file))));
  const bare = [];
  const bases = new Map([...tests].filter((file) => !forced.has(file)).map((file) => [file, baseAt(file)]));
  read.load([...tests].flatMap((file) => [commit, ...(bases.get(file) ?? [])].map((at) => [at, file])));
  for (const file of tests) {
    const now = read.hash(commit, file);
    if (bases.get(file)?.some((at) => read.hash(at, file) === now)) continue;
    if (now === null) rows.set(file, null);
    else if (!rows.has(file)) bare.push(file);
  }
  if (bare.length) {
    const not = doubted.filter((join) => bare.some((file) => join.files.has(file)))
      .map((join) => `; the join of ${join.name} (${join.commit.slice(0, 9)}) is not believed: ${join.why}`);
    throw new Error(`no SEAL.md row and no --file for ${bare.join(', ')} (the row must be new on this branch)${not.join('')}${
      not.length ? '. Its test changes count as this branch\'s own: name those files with --file' : ''}`);
  }
  const named = held.map((line) => SEAL_ROW.exec(line.text)?.[1]).find((file) => file && rows.get(file) === null);
  if (named) throw new Error(`${named} is removed but a SEAL.md row still names it`);
  return Object.fromEntries(rows);
}
