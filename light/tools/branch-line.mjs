// `branch.mjs proof <line>`: records in the tracker that the line's exact commit was built, that its tests started, or how
// they ended. Every value is read from the file given; nothing is typed. It records a FAIL as well: ship is what refuses one.
import path from 'node:path';
import { checkCompile, checkTests, readReceipt } from './branch-proof.mjs';
import { refuse } from './branch-refusal.mjs';
import { storeEntry } from './tracker-cli.mjs';

const short = (sha) => String(sha).slice(0, 9);
const count = (x) => (Array.isArray(x) ? x.length : Number(x ?? 0));

/** The file as a receipt for exactly this commit. */
function forTip(file, tip, what) {
  const r = readReceipt(file);
  if (r.sha !== tip) refuse(`proof: ${what} ${file} is for commit ${short(r.sha ?? 'none')}, but the line is at ${short(tip)}: the commit differs`);
  return r;
}

const read = {
  compile: (file, tip) => ({ kind: 'built', sha256: checkCompile(file, tip).fileSha256 }),
  started(file, tip) {
    const r = forTip(file, tip, 'the start record');
    if (!(Number.isInteger(r.lists) && r.lists >= 1)) refuse(`proof: the start record ${file} does not say how many test lists started (lists)`);
    return { kind: 'started', sha256: r.fileSha256, lists: r.lists, startedAt: r.startedAt ?? null };
  },
  testReceipt(file, tip) {
    const r = forTip(file, tip, 'the test receipt');
    const verdict = String(r.verdict ?? '').trim().toUpperCase().replace(/[\s_]+/g, '-');
    if (!['PASS', 'NOT-WORSE', 'FAIL'].includes(verdict)) refuse(`proof: the test receipt ${file} has no verdict PASS, NOT-WORSE or FAIL`);
    if (verdict !== 'FAIL') checkTests(file, tip); // a pass must be one that ship would take
    else if (!(Number.isInteger(Number(r.ran)) && Number(r.ran) >= 1)) refuse(`proof: the test receipt ${file} does not say that at least one test ran (ran)`);
    const newlyFailing = count(r.newlyFailing);
    return { kind: 'tested', sha256: r.fileSha256, verdict, expected: r.expected ?? null, received: Number(r.ran),
      failed: Math.max(count(r.failing), newlyFailing), newlyFailing, notRun: count(r.notRun), endedAt: r.endedAt ?? null };
  },
};

export function lineProof(ctx, line, o) {
  const given = Object.keys(read).filter((name) => o[name]);
  if (!line || given.length !== 1) refuse('proof: a line and exactly one of --compile <receipt>, --started <file {commit, lists, startedAt}>, --test-receipt <file>');
  if (!ctx.tracker) refuse('proof: there is no tracker store for this ledger to record into');
  const at = ctx.git('rev-parse', '--verify', '--quiet', `refs/heads/${line}`);
  if (!at.ok) refuse(`proof: no branch ${line}`);
  const entry = { file: path.resolve(o[given[0]]), ...read[given[0]](o[given[0]], at.out) };
  let stored;
  try { stored = storeEntry('proof', { line, commit: at.out, ...entry }, ctx.tracker); }
  catch (error) { refuse(`proof: NOT recorded: ${error.message}`); }
  const said = { built: '', started: ` ${entry.lists} list(s)`,
    tested: ` ${entry.verdict}: expected ${entry.expected ?? 'not measured'}, received ${entry.received}, failed ${entry.failed}, not run ${entry.notRun}` }[entry.kind];
  return `proof ${line} ${short(at.out)}: ${entry.kind}${said}${stored === null ? ' (already recorded)' : ''}`;
}
