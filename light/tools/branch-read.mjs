// What must be read before it reaches main, and what is still owed. Every changed file needs a line read except a short list of
// plainly harmless kinds; whoever reads, reads all of it. Also: the exact words that record a read, unread plain-git joins and
// merges whose result is not the automatic one.
import { refuse } from './branch-refusal.mjs';

// Documents outside skills, rules and rulings, and style sheets, are harmless as text; pictures as they are.
const DOCUMENT = /\.md$/i;
const INSTRUCTIONS = /(^|\/)(skills|seats|factory|governance|decisions|\.[^/]*)\/|(^|\/)(AGENTS|CLAUDE)\.md$|rul(es|ings?)|(prompt|instructions)[^/]*$/i;
const PLAIN_TEXT = /\.(css|scss|less)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|ico|bmp)$/i;
export const isMigration = (f) => /(^|\/)migrations\//i.test(f);

/** Changed paths of a range; a rename shows as both its old and its new path, and any script's name comes through unquoted. */
export const changedFiles = (ctx, range, ...extra) => ctx.git('diff', '--name-only', '-z', '--no-renames', ...extra, range).out.split('\0').filter(Boolean);

/** The changed files of a range that need a line read. A harmless kind still does when it is a link, executable, binary or unreadable. */
export function toRead(ctx, range) {
  const parts = ctx.git('diff', '--raw', '-z', '--no-renames', '--abbrev=40', range).out.split('\0').filter(Boolean);
  const unreadable = (sha) => !/^0+$/.test(sha) && /\0|\uFFFD/.test(ctx.git('cat-file', 'blob', sha).out);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const [was, is, oldSha, newSha] = parts[i].slice(1).split(' ');
    const file = parts[i + 1];
    const plain = [was, is].every((m) => m === '100644' || m === '000000');
    const text = PLAIN_TEXT.test(file) || (ctx.plainText ?? []).some((pattern) => pattern.test(file)) || (DOCUMENT.test(file) && !INSTRUCTIONS.test(file));
    if (!(plain && (PICTURE.test(file) || (text && !unreadable(oldSha) && !unreadable(newSha))))) out.push(file);
  }
  return out;
}

// A read is taken only from a whole, finished clause: "read and approved by the PM". "still to do: read ..." is not one.
const READ_CLAUSE = /^(?:each )?read(?: whole| line by line)?(?: and approved)? by the (?:PM|product manager)(?= \(|,|$)/i;
export function readFromSubject(subject) {
  const words = subject.replace(/^Join \S+(?: \([^)]*\))?(?: into [^:;]*)?:?\s*/, '');
  const read = words.split(/[;.]/).map((c) => READ_CLAUSE.exec(c.trim())?.[0]).find(Boolean);
  return { readBy: read ? 'pm (from the merge subject)' : null, lines: Boolean(read && /line by line/i.test(read)) };
}

const debtKey = (r) => r.mergeCommit ?? r.tip;
/** Recorded plain-git joins on the line `into` that nobody has read yet, per branch. Only that very read, a ship or a take-out ends a debt. */
export function debts(rows, into) {
  const owed = new Map();
  for (const r of rows) {
    if (r.verb === 'ship' || r.verb === 'takeout') owed.delete(r.branch);
    else if (r.verb === 'record' && r.state === 'joined' && r.into === into && (!r.readBy || (r.readFiles.length && !r.readLines) || r.handMerges.length)) owed.set(r.branch, [...(owed.get(r.branch) ?? []), r]);
    else if (r.verb === 'read') owed.set(r.branch, (owed.get(r.branch) ?? []).filter((x) => !r.readMerges.includes(debtKey(x))));
  }
  for (const [k, v] of owed) if (!v.length) owed.delete(k);
  return owed;
}
export const debtKeys = (list) => list.map(debtKey);

const MARKER = '^(<{7}|>{7}|[|]{7})( |$)';
/** The files of `commit`, among these, that still hold a conflict marker. A merge's exit code alone does not show one. */
export function conflictMarkers(ctx, commit, files) {
  const found = [];
  for (let i = 0; i < files.length; i += 100) {
    const r = ctx.git('--literal-pathspecs', 'grep', '-I', '-z', '-l', '-E', MARKER, commit, '--', ...files.slice(i, i + 100));
    found.push(...r.out.split('\0').filter(Boolean).map((name) => name.slice(name.indexOf(':') + 1)));
  }
  return found;
}

/** Paths whose content in a merge commit is not what git would have produced alone: written by hand, or a side's work thrown away. */
export function handEdited(ctx, commit) {
  const [, p1, p2, more] = ctx.git('rev-list', '--parents', '-n', '1', commit).out.split(' ');
  if (more) return [`${commit.slice(0, 9)} has more than two parents`];
  const auto = ctx.git('merge-tree', '--write-tree', '--no-messages', p1, p2).out.split('\n')[0]; // exit 1 means conflicts: the tree then holds markers
  if (!/^[0-9a-f]{40,}$/.test(auto)) refuse(`cannot recompute the merge ${commit.slice(0, 9)}; it cannot be checked for hand edits`);
  return ctx.git('diff-tree', '-r', '--name-only', '-z', '--no-renames', auto, `${commit}^{tree}`).out.split('\0').filter(Boolean);
}
