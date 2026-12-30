// Where a line stands: built, tested, verdict, and the next step. Reads only. The facts are the proof events that
// `branch.mjs proof` records from the files themselves; the items waiting are the branch ledger's.
import { spawnSync } from 'node:child_process';

const proofsOf = (events) => events.filter((event) => event.type === 'branch' && event.body.proof)
  .map((event) => ({ ...event.body.proof, recordedAt: event.at }));

// The branches joined into a line and not yet shipped or taken out, by the ledger's latest row of each.
function waiting(rows) {
  const last = new Map();
  for (const row of rows) if (row.branch && row.state) last.set(row.branch, row);
  return [...last.values()].filter((row) => row.state === 'joined' && row.into);
}

const git = (cwd, ...args) => (cwd ? spawnSync('git', args, { cwd, encoding: 'utf8' }) : { status: 1 });

/** The line asked for, else the one last proved, else the one last joined into. Null when there is none to speak of. */
export function lineState(events, rows, repo, { line: asked, main = 'main', mainOf = () => main } = {}) {
  const proofs = proofsOf(events);
  const joined = waiting(rows);
  const line = asked ?? proofs.at(-1)?.line ?? joined.at(-1)?.into;
  if (!line) return null;
  const at = git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${line}`);
  const mine = proofs.filter((proof) => proof.line === line);
  const commit = at.status === 0 ? at.stdout.trim() : mine.at(-1)?.commit ?? null;
  const of = (kind) => mine.findLast((proof) => proof.kind === kind && proof.commit === commit) ?? null;
  return { line, commit, waiting: joined.filter((row) => row.into === line).length,
    shipped: Boolean(commit) && git(repo, 'merge-base', '--is-ancestor', commit, mainOf(line)).status === 0,
    built: of('built'), started: of('started'), tested: of('tested'),
    earlier: mine.findLast((proof) => proof.commit !== commit)?.commit ?? null };
}

function next({ line, shipped, built, started, tested }) {
  const proof = `branch.mjs proof ${line}`;
  if (shipped) return 'nothing: this commit is shipped; join the next items';
  if (tested?.verdict === 'FAIL') return `fix what failed (${tested.newlyFailing} new, ${tested.notRun} not run), join, build again`;
  if (tested) return `branch.mjs ship --into ${line} --test-receipt ${tested.file}`;
  if (started) return `when the tests end: ${proof} --test-receipt <file>`;
  if (built) return `start the tests, then ${proof} --started <file>`;
  return `build this commit, then ${proof} --compile <receipt>`;
}

export function lineLines(state) {
  if (!state) return [];
  const { built, started, tested, earlier } = state;
  const short = (commit) => commit?.slice(0, 9) ?? 'unknown';
  const running = started && `${started.lists} list(s) started ${started.startedAt ?? 'at a time not recorded'}, no end recorded`;
  return [`line ${state.line} ${short(state.commit)}: ${state.waiting} item(s) joined, not shipped`,
    `built: ${built ? `yes, recorded ${built.recordedAt}` : `no record for this commit${earlier ? ` (there is one for ${short(earlier)})` : ''}`}`,
    `tested: ${tested ? `ended ${tested.endedAt ?? 'at a time not recorded'}` : running || 'not started on record'}`,
    `verdict: ${tested ? `${tested.verdict}; expected ${tested.expected ?? 'not measured'}, received ${tested.received}, failed ${tested.failed} (${tested.newlyFailing} new), not run ${tested.notRun}` : 'none'}`,
    `next: ${next(state)}`];
}
