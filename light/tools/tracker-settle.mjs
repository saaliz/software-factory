// Ends finished work in the tracker (TRACKER.md "Settle"): a verdict, a reason, the proof git gave at that moment, and
// who. It removes nothing. `judge` reads; the writing is the tracker writer's, `adopt` first for a branch with no item.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { nameKey } from './tracker-rules.mjs';

export const VERDICTS = Object.freeze(['in-main', 'replaced', 'nothing-there', 'record', 'open']);
const need = (condition, message) => { if (!condition) throw new Error(message); };
const short = (sha) => sha.slice(0, 9);
const git = (cwd, ...args) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 });
  return run.status === 0 ? run.stdout.trim() : null;
};

// What the rows are judged against. `repos`: the server first (its main is the one asked), then the working clone.
export function world({ repos, state, ledger, rows, folders }) {
  const dirs = [...new Set(repos.filter((repo) => repo && existsSync(repo)))];
  need(dirs.length && git(dirs[0], 'rev-parse', '--verify', '--quiet', 'main^{commit}'), 'settle needs a repository with a main branch (--repo)');
  const trees = new Map(); // branch -> folders that hold it
  const tree = (branch, path) => trees.set(nameKey(branch), (trees.get(nameKey(branch)) ?? new Set()).add(path));
  for (const dir of dirs) {
    for (const block of git(dir, 'worktree', 'list', '--porcelain')?.split(/\r?\n\r?\n/) ?? []) {
      const path = /^worktree (.+)$/m.exec(block)?.[1];
      const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
      if (path && branch) tree(branch.trim(), path.trim());
    }
  }
  for (const life of folders) if (life.state !== 'removed' && life.branch) tree(life.branch, life.path);
  let chain;
  return { state, ledger, trees,
    // The lines still being joined into.
    lines: new Set(rows.filter((row) => row.into && ledger.get(nameKey(row.branch))?.state === 'joined').map((row) => nameKey(row.into))),
    tips: (branch) => [...new Set(dirs.map((dir) => git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`)).filter(Boolean))],
    commit: (id) => git(dirs[0], 'rev-parse', '--verify', '--quiet', `${id}^{commit}`),
    inMain: (sha) => git(dirs[0], 'merge-base', '--is-ancestor', sha, 'main') !== null,
    onMainChain: (sha) => (chain ??= new Set(git(dirs[0], 'rev-list', '--first-parent', 'main').split(/\r?\n/))).has(sha),
  };
}

// Files not committed in the folders that hold `branch`; a folder that cannot be asked counts as one.
function uncommitted(seen, branch) {
  let count = 0;
  for (const path of seen.trees.get(nameKey(branch)) ?? []) {
    if (!existsSync(join(path, '.git'))) continue;
    const out = git(path, '--no-optional-locks', 'status', '--porcelain');
    count += out === null ? 1 : out.split(/\r?\n/).filter(Boolean).length;
  }
  return count;
}

// What would be recorded for one row, or a refusal. `done` marks a row the record already answers.
export function judge(seen, { name, verdict, reason, commit, owner, kind }) {
  need(name, 'no item or branch named');
  need(VERDICTS.includes(verdict), `the verdict is one of ${VERDICTS.join(', ')}`);
  need(reason?.trim(), 'a reason is required');
  const items = [...seen.state.items.values()];
  const item = items.find((entry) => nameKey(entry.id) === nameKey(name)) ?? items.find((entry) => entry.branch && nameKey(entry.branch) === nameKey(name));
  const branch = item?.branch ?? name;
  const row = seen.ledger.get(nameKey(item?.id ?? name)) ?? seen.ledger.get(nameKey(branch));
  const id = item?.id ?? row?.name ?? name;
  if (item?.stage === 'settled') {
    need(item.settled.verdict === verdict, `already settled as ${item.settled.verdict}`);
    return { done: `already settled as ${verdict}`, id };
  }
  need(!['shipped', 'closed'].includes(row?.stage), `the branch ledger already ended it (${row?.stage})`);
  need(!item?.hold, `open work: held (${item?.hold?.class}) until ${item?.hold?.releaseWhen}`);
  const live = seen.tips(branch);
  const recorded = row?.tip ?? item?.tip ?? item?.adopted?.evidence ?? item?.base ?? null;
  const heads = live.length ? live : [recorded].filter(Boolean);
  need(item || row || live.length, 'no item, no ledger row and no branch of that name');
  if (verdict === 'open') {
    if (item) return { done: 'already on record as open work', id };
    need(owner?.trim(), 'open work needs an owner');
    need(heads.length, 'no commit is known for it');
    return { id, branch, adopt: { owner, kind, commit: heads[0] } };
  }
  need(!seen.lines.has(nameKey(branch)), 'open work: it is a line that items are joined into');
  const landed = heads.length > 0 && heads.every(seen.inMain);
  const busy = ['ready', 'joined'].includes(row?.state) ? row.state : item?.stage === 'building' ? 'building' : null;
  need(!busy || landed, `open work: ${busy}, and not in main`);
  const dirty = uncommitted(seen, branch);
  const tips = heads.map(short).join(', ');
  let proof;
  let by;
  if (verdict === 'in-main') {
    need(heads.length, 'no commit is known for it, so nothing shows it is in main');
    need(landed, `${tips} is not in main`);
    need(!dirty, `open work: ${dirty} uncommitted file(s) in its folder`);
    proof = `${tips} is in main${live.length ? '' : ' (the recorded commit; the branch is gone)'}`;
  } else if (verdict === 'replaced') {
    need(commit?.trim(), 'replaced needs the commit that replaces it (--by-commit)');
    by = seen.commit(commit.trim());
    need(by && seen.inMain(by), `the replacing commit ${commit} is not in main`);
    proof = `replaced by ${short(by)}, which is in main${dirty ? `; ${dirty} uncommitted file(s) stay in its folder` : ''}`;
  } else if (verdict === 'nothing-there') {
    need(heads.length, 'no commit is known for it, so nothing shows it is empty');
    need(!dirty, `${dirty} uncommitted file(s) in its folder`);
    // No commit of its own: still where it was opened, or a point main itself passed through.
    const opened = row?.from ?? (item && !item.adopted ? item.base : null);
    const own = heads.filter((sha) => sha !== opened && !seen.onMainChain(sha));
    need(!own.length, `the branch has commits of its own (${own.map(short).join(', ')})`);
    proof = `no commit of its own at ${tips}`;
  } else proof = `kept on purpose at ${tips || 'no known commit'}${dirty ? `; ${dirty} uncommitted file(s) in its folder` : ''}`;
  return { id, branch, adopt: item ? null : { owner: owner?.trim() || row?.owner || 'pm', kind, commit: heads[0] },
    entry: { item: id, verdict, reason: reason.trim(), proof, ...(by && { byCommit: by }) } };
}

// One row per line: item <tab> verdict <tab> reason <tab> commit [<tab> owner]. A header, blank and # lines are passed over.
export const table = (text) => text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim() && !/^(#|item\t)/.test(line))
  .map((line) => {
    const [name, verdict, reason, commit, owner] = line.split('\t').map((cell) => cell.trim());
    return { name, verdict, reason, commit, owner };
  });

// The history of one item, as `status --item` prints it under its first line once it is settled.
export const historyText = (events, id) => events.filter(({ body }) => body.item === id || body.settle?.item === id)
  .map(({ at, type, actor, body }) => (body.settle
    ? `${at} settled ${body.settle.verdict} by ${actor}: ${body.settle.reason} [${body.settle.proof}]`
    : `${at} ${type === 'stage' ? body.stage : type} by ${actor}${body.tip || body.evidence || body.commit ? ` ${short(body.tip ?? body.evidence ?? body.commit)}` : ''}`)).join('\n');
