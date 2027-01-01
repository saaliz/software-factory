// One ledger of why each branch exists, and the commands that make, join, ship and end it. State: in pilot (docs/status.md).
//   node factory/tools/branch.mjs open <name> --reason "<text>" --owner <id> --tests <file,file> [--base integration] [--folder <path> | --no-folder "<reason>"]
//   node factory/tools/branch.mjs adopt <name> --reason "<text>" --owner <id>
//   node factory/tools/branch.mjs status [--json] [--remote <r>]                      exit 1 when any flag is set
//   node factory/tools/branch.mjs close <name> [--remote <r>] [--bundle-dir <folder>]   <r> is a remote of this repository by name, never a path or a URL
//   node factory/tools/branch.mjs join <name> --read-by <who> (--record <transcript.jsonl> [--record ...] | --no-record "<reason>") [--skills-checked "<how>"] [--read-lines] [--into integration]
//        merge an open branch into the line (no fast-forward); for code the writer's record must plainly show builder+coding (product code) or testing (tests) loaded first, else --skills-checked "<how it was checked>"; --read-lines for every file that must be read
//        --into <the oldest, frozen batch> --repair "<why>" --evidence <the failing result>   a fix or test-change for a batch whose own run showed a
//        fault, with no second batch open; every other check of a join stays, the batch stays frozen, and it ships only on a receipt for its new tip
//   node factory/tools/branch.mjs takeout <name> --reason "<text>" [--into integration]   rebuild the line without this branch
//   node factory/tools/branch.mjs ship [--into integration] --verdict <file|text> [--no-close] [--note "<text>"]   main fast-forwards to the line; each joined branch has its own verdict
//        --push <remote> moves <remote>'s main and integration together (never forced) before local main; --compile <receipt> is required when plain-git joins ship with no test receipt
//   node factory/tools/branch.mjs proof <line> --compile <receipt> | --started <file> | --test-receipt <file>   the tracker's record of where the line's exact commit stands; `tracker-cli.mjs status` shows it
//   node factory/tools/branch.mjs record --line <branch> --since <commit> --remote <r> --as <owner> [--transcripts <dir>] [--direct <branch>] [--dry-run]   joins already made by plain git, recorded as such
//   node factory/tools/branch.mjs read <name> --read-by <who> --read-lines --as <owner>   a recorded join's line-by-line read; ship refuses without it
//   node factory/tools/branch.mjs forward --line <line> --as <owner> [--push <remote>]   merges what the line comes from (main) into its batch, as one item with a row
//   Standing lines ("branches.lines"): open, adopt, join, takeout, ship, signal, red and clear take --line <line>. A branch keeps the line it was opened for.
//   The line's signal, kept beside the ledger in <ledger>.signal.json:
//   node factory/tools/branch.mjs signal [--json]                          colour, batch size and age, red cause, ready queue, merge owner; exit 1 when red
//   node factory/tools/branch.mjs owner <name> [--as <current owner>]      who may join and ship (changing it needs the current owner's --as)
//   node factory/tools/branch.mjs ready <name> --compile <receipt> [--as <who>]   a writer marks work ready: the receipt must show rc=0 for exactly the branch tip
//   node factory/tools/branch.mjs red --cause "<text>" [--as <who>]        the line is red: every join is refused, on both batches
//   node factory/tools/branch.mjs clear --fix <commit> [--as <who>]        back to green, naming the fix commit
//   join also needs --as <merge owner> and a ready branch (or --no-receipt "<reason>"); ship also needs --as <merge owner> and --test-receipt <verdict.json> (or --no-test-receipt "<reason>").
//   A batch freezes at 10 items or 4 hours (amber); further joins go to integration-next, cut from the frozen tip; two batches at most, and
//   integration itself goes along with every ship: the batch after integration-next is integration-next-2, then integration-next again.
// Settings: "branches" in factory/harness.json (branch-settings.mjs). Every verb takes --ledger <file> (else env
// FACTORY_BRANCH_LEDGER, else the setting) and --main <branch>. Another machine reads and writes the one ledger with
// --ledger-ssh <host>:<path> (the remote shell must offer sh, cat and mkdir -p).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { worktrees } from './orphans.mjs';
import { judgeRecords, readTranscript, tokensOf, transcriptsIn, writersOf } from './branch-skills.mjs';
import { changedFiles, conflictMarkers, debtKeys, debts, handEdited, isMigration, readFromSubject, toRead } from './branch-read.mjs';
import { checkCompile, checkTests, readReceipt } from './branch-proof.mjs';
import { Refusal, refuse } from './branch-refusal.mjs';
import { workFolder } from './branch-folder.mjs';
import { lineProof } from './branch-line.mjs';
import { batchNames, branchSettings, isLine, batchLineOf, standingNames, switchedOn, NOT_SWITCHED_ON, DEFAULT_MAIN_MAX_AGE_HOURS } from './branch-settings.mjs';
import { trackerGate, trackerHook, trackerKind } from './tracker-hook.mjs';
import { toArchive } from './orphans.mjs';
import { folderRelease } from './folder-release.mjs';
import { walk } from './disk.mjs';
import { fileLedger, withFileLock, pidRuns, ageOf, holderText, sleepMs, LOCK_DEFAULTS, LOCK_SUFFIX, SIGNAL_SUFFIX, DEFAULT_CAP, batchAgainst, capOfBatch, repairLimit } from './branch-store.mjs';
import { indexLines, lockCommand, lockHealth, nextBatchName, pushWithIntent } from './line-lock.mjs';
export { checkCompile, checkTests, readReceipt, fileLedger, withFileLock };

const DAY = 86_400_000;
const bundlesOf = (ctx) => ctx.bundleDir ?? path.join(path.resolve(ctx.cwd, ctx.git('rev-parse', '--git-common-dir').out), 'factory', 'bundles');
const EXEMPT = new Set(['main', ...batchNames('integration')]);
const LINE_VERBS = new Set(['ready', 'red', 'clear', 'owner', 'ship-failed', 'lock-open']); // signal rows: in the ledger for the record, never a branch's state
const MUTATING = new Set(['record', 'read', 'open', 'adopt', 'close', 'join', 'takeout', 'ship', 'ready', 'owner', 'red', 'clear', 'forward']); // every verb that reads state and then writes the ledger or the signal
const BOOLEAN = new Set(['--json', '--read-lines', '--no-close', '--dry-run']);

// The work tracker, fed from the live ledger only (a trial or test ledger needs its own TRACKER_* store). Its calls are
// made by the command line, never by a caller of these functions. A test run stays one for it, whatever env was handed in.
const sameFile = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
// A project that names no tracker folder and has none is not asked. One that does is asked also when its store is missing:
// the gate then warns, and refuses when the flag or the setting says so.
const trackerEnv = (env, ledger, S, cwd) => (ledger && (env.TRACKER_DB || (sameFile(ledger, S.ledger) && (S.refuse || S.trackerNamed || fs.existsSync(S.trackerDir))))
  ? { TRACKER_PRINCIPAL: 'pm', TRACKER_WAIT_MS: '1000', FACTORY_REPO: cwd, ...env, FACTORY_BRANCH_LEDGER: ledger,
    NODE_TEST_CONTEXT: env.NODE_TEST_CONTEXT ?? process.env.NODE_TEST_CONTEXT } : null);
// Refuses only with the tracker's flag ON; otherwise it warns in one line and the verb goes on.
function gate(ctx, verb, items) {
  const no = ctx.tracker && trackerGate(verb, [items].flat().map((item) => ({ ...item, repo: ctx.cwd })), ctx.tracker);
  if (no) refuse(no);
}
// The pick of a branch being opened. Lost, it is said loudly and the branch opens all the same.
function picked(ctx, name, o, tip) {
  if (!ctx.tracker) return;
  const was = process.exitCode;
  const list = (text) => text?.split(',').map((entry) => entry.trim()).filter(Boolean);
  trackerHook('open', name, { tip, owner: o.owner, kind: o.kind, criteria: list(o.criteria), designs: list(o.designs) }, ctx.tracker);
  process.exitCode = was;
}

export const gitIn = (cwd) => (...args) => {
  const options = typeof args.at(-1) === 'object' ? args.pop() : undefined;
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', ...options });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() || r.error?.message || '' };
};

/** The same ledger on another machine, read and appended over ssh. `run(args, input)` is spawnSync-like and replaceable in tests. */
export function sshLedger(spec, run = (args, input) => spawnSync('ssh', args, { input, encoding: 'utf8' }), { atomicState = false } = {}) {
  const at = spec.indexOf(':');
  if (at < 1 || at === spec.length - 1) refuse('--ledger-ssh must look like <host>:<path>');
  const host = spec.slice(0, at);
  const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const file = quote(spec.slice(at + 1));
  const dir = quote(path.posix.dirname(spec.slice(at + 1)));
  const sfile = quote(`${spec.slice(at + 1)}${SIGNAL_SUFFIX}`);
  const call = (cmd, input) => {
    const r = run([host, cmd], input);
    if (r.status !== 0) refuse(`ledger over ssh failed (${host}): ${(r.stderr ?? '').trim() || `exit ${r.status}`}`);
    return r.stdout ?? '';
  };
  const lock = quote(`${spec.slice(at + 1)}${LOCK_SUFFIX}`);
  /** The remote twin of withFileLock: a shell that will not overwrite (set -C) makes the lock file, so two writers cannot both hold it. */
  const locked = (fn) => {
    const started = Date.now();
    const here = `ssh from ${os.hostname()}`;
    const mine = JSON.stringify({ pid: process.pid, at: new Date().toISOString(), cmd: here });
    const takeOverDead = () => {
      const raw = (run([host, `cat ${lock} 2>/dev/null`], undefined).stdout ?? '').trim();
      let h = null;
      try { h = JSON.parse(raw); } catch { /* unreadable: left alone */ }
      if (h?.cmd === here && !pidRuns(h.pid) && run([host, `rm -f ${lock}`], undefined).status === 0) console.error(`branch lock: took over the dead lock of ${holderText(raw)}; that process is gone`);
    };
    takeOverDead();
    while (run([host, `mkdir -p ${dir} && (set -C; printf %s ${quote(mine)} > ${lock}) 2>/dev/null`], undefined).status !== 0) {
      if (Date.now() - started >= LOCK_DEFAULTS.timeoutMs) {
        const held = (run([host, `cat ${lock} 2>/dev/null`], undefined).stdout ?? '').trim();
        refuse(`could not lock the ledger over ssh (${host}): ${spec.slice(at + 1)}${LOCK_SUFFIX} is held (${ageOf(held, Date.now())}, ${holderText(held)}), or the host cannot be reached; nothing written. If its owner is gone, remove it with: ssh ${host} "rm -f ${lock}"`);
      }
      sleepMs(LOCK_DEFAULTS.retryMs * 5);
    }
    try { return fn(); } finally { run([host, `rm -f ${lock}`], undefined); }
  };
  return {
    locked,
    read: () => call(`if [ -f ${file} ]; then cat ${file}; fi`).split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)),
    append: (r) => { call(`mkdir -p ${dir} && cat >> ${file}`, `${JSON.stringify(r)}\n`); },
    readState: () => { const t = call(`if [ -f ${sfile} ]; then cat ${sfile}; fi`).trim(); return t ? JSON.parse(t) : null; },
    writeState: (st) => {
      if (!atomicState) {
        call(`mkdir -p ${dir} && cat > ${sfile}`, `${JSON.stringify(st, null, 2)}\n`);
        return;
      }
      const tmp = quote(spec.slice(at + 1) + SIGNAL_SUFFIX + '.' + randomUUID() + '.tmp');
      call(`mkdir -p ${dir} && cat > ${tmp} && mv -f ${tmp} ${sfile}`, `${JSON.stringify(st, null, 2)}\n`);
    },
  };
}

/** Per branch, its first row, its last row that changes state, and the last test result recorded. */
export function derive(rows) {
  const by = new Map();
  for (const r of rows) {
    if (LINE_VERBS.has(r.verb)) continue;
    const b = by.get(r.branch) ?? { branch: r.branch, first: r, last: r, run: null };
    if (r.verb === 'test') b.run = { at: r.at, result: r.result };
    else b.last = r;
    by.set(r.branch, b);
  }
  return by;
}

const row = (ctx, verb, branch, f) => {
  const r = { at: new Date(ctx.now()).toISOString(), verb, branch, reason: null, owner: null, base: null, tests: [], state: null, bundle: null, tip: null, by: f.by ?? f.owner ?? null, ...(ctx.line ? { line: ctx.line } : {}), ...f, id: randomUUID(), v: 2 }; // older rows have neither and are never rewritten
  ctx.ledger.append(r);
  return r;
};
const heads = (ctx) => ctx.git('for-each-ref', 'refs/heads', '--format=%(refname:short)').out.split(/\r?\n/).filter(Boolean);
const tipOf = (ctx, b) => ctx.git('rev-parse', `refs/heads/${b}`).out;

/** A test entry is a file in the base tree, or `Project/path/Class`: a file `<Class>.<any extension>` somewhere under `Project/path`. Read from the base commit, no checkout needed. */
function testExists(ctx, base, entry) {
  if (ctx.git('cat-file', '-e', `${base}:${entry}`).ok) return true;
  const at = entry.lastIndexOf('/');
  if (at < 1) return false;
  const dir = entry.slice(0, at);
  const name = entry.slice(at + 1);
  return ctx.git('ls-tree', '-r', '--name-only', base, '--', `${dir}/`).out.split(/\r?\n/).some((f) => f.split('/').pop().replace(/\.[^.]+$/, '') === name);
}

// ---- Standing lines beside main ("branches.lines"). On such a line every verb works as on main: the line stands in main's
// place, it has a first batch of its own, and its batches and red are kept apart in the one signal file.

/** The same call, on a standing line. No name, or main's: the call as it is. */
export function onLine(ctx, name) {
  if (!name || name === ctx.main) return ctx;
  const line = ctx.lines?.[name];
  if (!line) refuse(`unknown line ${name}; "branches.lines" in factory/harness.json has ${Object.keys(ctx.lines ?? {}).join(', ') || 'none'}`);
  if (line.follows) refuse(`${name} follows ${ctx.main}: it has no work of its own. Work on ${ctx.main}'s line; its ship moves ${name} too`);
  const { ledger } = ctx;
  const whole = () => ledger.readState?.() ?? {};
  return { ...ctx, whole, trunkMain: ctx.main, line: name, main: name, home: line.batch, from: line.from, ledger: {
    ...ledger, append: (r) => ledger.append(r),
    readState: () => { const { lines, shipping, ...all } = whole(); return { ...all, batches: [], red: null, ...lines?.[name] }; },
    writeState({ batches, red, shipping, ...shared }) { // the merge owner, the cap and the ready queue are one for all lines
      const was = whole();
      ledger.writeState({ ...was, cap: shared.cap, ready: shared.ready, owner: shared.owner, lines: { ...was.lines, [name]: { batches, red, ...(shipping ? { shipping } : {}) } } });
    },
  } };
}
const homeOf = (ctx) => ctx.home ?? 'integration';
const trunkOf = (ctx) => ctx.trunkMain ?? ctx.main;
/** The open batches of every line, main's under main's name: a batch can have a name of its own. */
function openBatches(ctx) {
  const all = ctx.whole ? ctx.whole() : ctx.ledger.readState?.() ?? {};
  return Object.entries({ ...all.lines, [trunkOf(ctx)]: all }).flatMap(([line, { batches } = {}]) => (batches ?? []).map((b) => ({ line, branch: b.branch })));
}
/** --into names a batch of the line in hand: another line's name would carry this work there with that line's next ship. */
function ownBatch(ctx, sig, verb, into) {
  if (!into) return;
  const own = lineNames(ctx, sig);
  // In other letters it is the same branch on some disks; and X-next is a batch of X.
  const taken = [...standingNames({ mainBranch: trunkOf(ctx), lines: ctx.lines }), ...openBatches(ctx).map((b) => b.branch)].filter((name) => !own.has(name)).map((name) => name.toLowerCase());
  const wrong = (name) => !own.has(name) && taken.includes(name.toLowerCase());
  if (wrong(into) || (!own.has(into) && [...own].some((name) => name.toLowerCase() === into.toLowerCase())) || wrong(into.replace(/-next(-2)?$/i, '')) || wrong(nextBatchName(into)))
    refuse(`${verb}: ${into} is no batch of ${ctx.main}; its batches are ${homeOf(ctx)} and ${nextBatchName(homeOf(ctx))}. Nothing moved`);
}
const ownLines = (ctx) => Object.keys(ctx.lines ?? {}).filter((name) => !ctx.lines[name].follows);
const followers = (ctx) => (ctx.line ? [] : Object.keys(ctx.lines ?? {}).filter((name) => ctx.lines[name].follows));
/** The line a branch was opened for; null is main's. */
const lineOfItem = (rows, name) => rows.findLast((r) => r.branch === name && ['open', 'adopt'].includes(r.verb))?.line ?? null;
/** The line of a new branch: as asked, else its base's. */
const lineOfBase = (ctx, o) => o.line ?? (o.base ? lineOfBatch(ctx, o.base) ?? lineOfItem(ctx.ledger.read(), o.base) : null);
/** An open batch can have a name of its own; the signal file says whose it is. */
const lineOfBatch = (ctx, name) => batchLineOf(name, ctx.lines, (ctx.whole ?? ctx.ledger.readState)?.());
/** The line a verb works on: as asked, else the branch's own, else that of the batch named; a join goes by the branch alone. */
function lineFor(ctx, verb, name, o) {
  if (['open', 'adopt'].includes(verb)) return lineOfBase(ctx, o);
  if (verb === 'record') return lineOfBatch(ctx, o.line ?? '');
  const own = name && ['join', 'takeout', 'close'].includes(verb) ? lineOfItem(ctx.ledger.read(), name) : null;
  if (own && o.line && o.line !== own) refuse(`${verb}: ${name} was opened for ${own}, not ${o.line}`);
  if (verb === 'join' && !own && o.line && o.line !== ctx.main) refuse(`join: ${name} was opened for ${ctx.main}, not ${o.line}`);
  return own ?? o.line ?? (['takeout', 'ship'].includes(verb) && o.into ? lineOfBatch(ctx, o.into) : null);
}
/** Where a new branch starts: { base, at }, the name and the commit. A base this checkout has no branch of is taken from the
 *  server ("branches.remote"); asked once, so that the folder made before the lock and the branch are at one commit. */
function baseFor(ctx, o) {
  if (ctx.startsAt) return ctx.startsAt;
  const local = heads(ctx);
  const names = o.base ? [o.base] : [homeOf(ctx), ...(ctx.line ? [ctx.line] : [])];
  const here = names.find((name) => local.includes(name));
  if (here) return { base: here, at: tipOf(ctx, here) };
  if (!ctx.sharedRemote) refuse(`open: base ${names[0]} does not exist`);
  const far = serverTips(ctx, 'open', ctx.sharedRemote, names);
  const base = names.find((name) => far.has(name));
  if (!base) refuse(`open: base ${names[0]} does not exist, here or on ${ctx.sharedRemote}`);
  return (ctx.startsAt = { base, at: far.get(base) });
}

/** The commits a server's branches are at now, each made present here; no branch or tracking ref is moved. Unread is refused. */
function serverTips(ctx, verb, remote, names) {
  const no = (why) => refuse(`${verb}: cannot read ${names.join(', ')} on ${remote}: ${why.split(/\r?\n/)[0]}. Nothing moved`);
  const r = ctx.git('ls-remote', '--refs', remote, ...names.map((name) => `refs/heads/${name}`));
  if (!r.ok) no(r.err);
  const tips = new Map(r.out.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')).map(([sha, ref]) => [ref.replace(/^refs\/heads\//, ''), sha]));
  const missing = () => [...tips].filter(([, sha]) => !ctx.git('cat-file', '-e', `${sha}^{commit}`).ok).map(([name]) => `refs/heads/${name}`);
  const wanted = missing();
  const got = wanted.length ? ctx.git('fetch', '-q', '--no-tags', '--no-write-fetch-head', '--refmap=', remote, ...wanted) : null;
  if (got && (!got.ok || missing().length)) no(got.err || 'a tip could not be fetched');
  return tips;
}

/** Refuses work that is only on another standing line: it never comes in here with a branch that was cut from there or merged it.
 *  `tip` is judged, `what` names it, `here` are the branches whose work is this line's own. The server says what a line holds: this
 *  checkout may have an old copy of it, or none; a server that lacks the line itself cannot say it, and refuses. */
function refuseElsewhere(ctx, verb, what, tip, here, remote) {
  const others = ownLines(ctx).filter((line) => line !== ctx.line);
  if (!others.length) return;
  const namesOf = (line) => [...new Set([line, ...batchNames(ctx.lines[line].batch), ...openBatches(ctx).filter((b) => b.line === line).map((b) => b.branch)])];
  const local = heads(ctx);
  const far = remote ? serverTips(ctx, verb, remote, [...new Set([...here, ...others.flatMap(namesOf)])]) : new Map();
  const gone = others.find((line) => !(remote ? far.has(line) : local.includes(line)));
  if (gone) refuse(`${verb}: ${remote ?? 'this repository'} has no ${gone}, so nobody can say whose work this is. Nothing moved`);
  const tips = (names) => names.flatMap((n) => [local.includes(n) ? tipOf(ctx, n) : null, far.get(n)]).filter(Boolean);
  const held = tips(here);
  const holds = (commit) => held.some((tip) => ctx.git('merge-base', '--is-ancestor', commit, tip).ok);
  const elsewhere = others.find((line) => tips(namesOf(line))
    .some((theirs) => ctx.git('merge-base', '--all', tip, theirs).out.split(/\r?\n/).filter(Boolean).some((commit) => !holds(commit))));
  if (elsewhere) refuse(`${verb}: ${what} holds work that is only in ${elsewhere}; it does not go to ${ctx.main} with a branch`);
}

/** What git would write over in a checked-out folder on the way to `to`: files it does not track, the ignored ones included. */
const inTheWay = (ctx, folder, range, was) => changedFiles(ctx, range, '--diff-filter=A').filter((f) => blocked(ctx, folder, was, f));

/** Moves branches of this repository, all of them or none, each only from the tip that was judged; a checked-out folder follows.
 *  The folders go first: one that cannot follow is put back, and no branch has moved. `old` is null for a branch to be made. */
function moveHere(ctx, verb, moves) {
  const followed = [];
  const back = () => followed.map(({ wt, old, to }) => ctx.gitAt(wt.path)('read-tree', '-m', '-u', to, old)).filter((r) => !r.ok).map((r) => r.err);
  const no = (why) => { const left = back(); refuse(`${verb}: ${why}${left.length ? `; a folder could not be put back, look at it: ${left.join('; ')}` : ''}`); };
  for (const move of moves.filter((m) => m.wt && m.old !== m.to)) {
    const { name, old, to, wt } = move;
    const g = ctx.gitAt(wt.path);
    const files = inTheWay(ctx, wt.path, `${old}..${to}`, old);
    if (files.length) no(`files git does not track are in the way in the ${name} worktree ${wt.path}: ${files.join(', ')}; nothing moved`);
    g('update-index', '-q', '--refresh');
    const r = g('read-tree', '-m', '-u', old, to);
    if (!r.ok) no(`the ${name} worktree ${wt.path} could not follow; no branch moved: ${r.err}${g('status', '--porcelain', '--untracked-files=no').out ? '. Some of its files are at the new state already: look at it, nothing is put back by force' : ''}`);
    followed.push(move);
  }
  const input = moves.map(({ name, old, to }) => `update refs/heads/${name} ${to} ${old ?? '0'.repeat(to.length)}\n`).join('');
  const r = ctx.git('update-ref', '-m', `branch.mjs ${verb}`, '--stdin', { input });
  if (!r.ok) no(`${moves.map((m) => m.name).join(', ')} did not move, not one of them: ${r.err}`);
}

/** With no batch open, the first batch starts where the line is now: made if it is missing, moved up if the line has gone past it. */
function startBatch(ctx, sig, into) {
  if (sig.batches.length || into !== homeOf(ctx)) return;
  const there = heads(ctx).includes(into);
  if (!there && !ctx.line) return; // main's line is made by the project
  const to = tipOf(ctx, ctx.main);
  if (there && (tipOf(ctx, into) === to || !ctx.git('merge-base', '--is-ancestor', `refs/heads/${into}`, to).ok)) return;
  const wt = worktrees(ctx.cwd).find((w) => w.branch === into);
  if (wt && ctx.gitAt(wt.path)('status', '--porcelain').out) refuse(`join: the ${into} worktree ${wt.path} is dirty`);
  moveHere(ctx, 'join', [{ name: into, old: there ? tipOf(ctx, into) : null, to, wt }]);
}

/** Brings what the line comes from into its batch: a branch at that tip, joined like any other, so that it is tested, shipped or taken out with the batch. */
export function forward(ctx, o) {
  if (!ctx.line) refuse('forward: --line <line> is required, a line with batches of its own ("branches.lines")');
  const sig = loadSignal(ctx);
  refuseRed(sig, 'forward');
  requireOwner(sig, o.as, 'forward');
  refuseHalfShipped(ctx, sig, 'forward');
  if (!heads(ctx).includes(ctx.from)) refuse(`forward: no branch ${ctx.from}`);
  const tip = tipOf(ctx, ctx.from);
  const name = `forward/${ctx.from}-${short(tip)}`;
  freezeDue(ctx, sig);
  const { into, from } = pickBatch(ctx, sig, {});
  // All of it is asked before anything is made. With no batch open the first one starts where the line is now.
  const starts = !sig.batches.length && into === homeOf(ctx)
    && (!heads(ctx).includes(into) || ctx.git('merge-base', '--is-ancestor', `refs/heads/${into}`, `refs/heads/${ctx.main}`).ok);
  const on = starts ? ctx.main : from ?? into;
  if (ctx.git('merge-base', '--is-ancestor', tip, `refs/heads/${on}`).ok) refuse(`forward: ${on} already holds ${ctx.from} ${short(tip)}. Nothing was made`);
  // A forward that was refused after its branch was made goes on with that branch: its own item, open, at this tip.
  const mine = derive(ctx.ledger.read()).get(name)?.last;
  const begun = heads(ctx).includes(name);
  if (begun && (tipOf(ctx, name) !== tip || (mine && (mine.state !== 'open' || lineOfItem(ctx.ledger.read(), name) !== ctx.line)))) refuse(`forward: ${name} already exists and is not this forward's own open item at ${short(tip)}; look at it, then join or close it`);
  const trial = ctx.git('merge-tree', '--write-tree', '--name-only', '--no-messages', `refs/heads/${on}`, tip);
  if (!trial.ok) {
    const files = trial.out.split(/\r?\n/).slice(1).filter(Boolean);
    refuse(`forward: ${ctx.from} ${short(tip)} does not merge into ${on}${files.length ? `: conflicts in ${files.join(', ')}` : `: ${trial.err}`}. Nothing changed. Open a branch for ${ctx.line}, merge ${ctx.from} into it, settle these files there, and join it`);
  }
  startBatch(ctx, sig, into);
  if (!begun && !ctx.git('branch', '--no-track', name, tip).ok) refuse(`forward: could not make ${name}`);
  if (!begun || !mine) row(ctx, 'open', name, { reason: `${ctx.from} ${short(tip)} brought into ${ctx.line}`, owner: `forward to ${ctx.line}`, base: ctx.from, state: 'open', tip, forwarded: ctx.from, by: o.as });
  const shipped = `already shipped to ${ctx.from}`;
  return { name, ...join(ctx, name, { as: o.as, push: o.push, forwarded: ctx.from, readBy: shipped, readLines: true, noReceipt: shipped, noRecord: shipped, skillsChecked: shipped }) };
}

export function open(ctx, name, o) {
  if (!name) refuse('open: a branch name is required');
  if (!o.reason) refuse('open: --reason is required');
  if (!o.owner) refuse('open: --owner is required');
  const tests = (o.tests ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  if (!tests.length) refuse('open: --tests is required (a file, or a comma list)');
  const { base, at } = baseFor(ctx, o);
  const d = derive(ctx.ledger.read());
  const kept = heads(ctx).includes(name) && d.get(name)?.last.state === 'closed' && d.get(name).last.kept; // closed unmerged: its work stays on it
  if (heads(ctx).includes(name) && !kept) refuse(`open: branch ${name} already exists`);
  if (d.has(name) && d.get(name).last.state !== 'closed') refuse(`open: ${name} already has a ledger row`);
  const held = [...d.values()].find((b) => b.last.owner === o.owner && ['open', 'joined'].includes(b.last.state));
  if (held) refuse(`open: owner ${o.owner} already has an open branch (${held.branch})`);
  const missing = tests.filter((t) => !testExists(ctx, at, t));
  if (missing.length) refuse(`open: not in ${base}: ${missing.join(', ')}`);
  gate(ctx, 'open', { name, owner: o.owner });
  const folder = ctx.folder ?? workFolder(ctx, name, o);
  const made = kept ? { ok: true } : ctx.git('branch', '--no-track', name, at);
  if (!made.ok) refuse(`open: git branch failed: ${made.err}`);
  try {
    folder.make(tipOf(ctx, name));
    picked(ctx, name, o, tipOf(ctx, name));
    return row(ctx, 'open', name, { reason: o.reason, owner: o.owner, base, tests, state: 'open', tip: tipOf(ctx, name), by: o.by, ...kindRow(o), ...folder.row });
  } catch (error) {
    folder.takeBack();
    if (!kept) ctx.git('branch', '-D', name);
    throw error;
  }
}

export function adopt(ctx, name, o) {
  if (!name) refuse('adopt: a branch name is required');
  if (!o.reason) refuse('adopt: --reason is required');
  if (!o.owner) refuse('adopt: --owner is required');
  if (!heads(ctx).includes(name)) refuse(`adopt: no branch ${name}`);
  const d = derive(ctx.ledger.read());
  if (d.has(name) && d.get(name).last.state !== 'closed') refuse(`adopt: ${name} already has a ledger row`);
  return row(ctx, 'adopt', name, { reason: o.reason, owner: o.owner, base: o.base ?? ctx.main, state: 'open', tip: tipOf(ctx, name), by: o.by, ...kindRow(o) });
}

const remoteHeads = (ctx, remote) => ctx.git('ls-remote', '--heads', remote).out.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')[1].replace(/^refs\/heads\//, ''));

/** The commit a remote holds for a branch; '' when it has none, null when the remote cannot be read. */
function remoteSha(ctx, remote, name) {
  const r = ctx.git('ls-remote', remote, `refs/heads/${name}`);
  return r.ok ? r.out.split('\t')[0] : null;
}

/** One entry per branch with its state and flags; flags are the ones the ten-minute check alarms on. */
function statusReport(ctx, { remote } = {}) {
  const rows = ctx.ledger.read();
  const d = derive(rows);
  const local = new Set(heads(ctx));
  const { lines, uncheckedBranches } = lineHealthReport(ctx, local, rows);
  const health = new Map(lines.map((entry) => [entry.name, entry]));
  const far = new Set(remote ? remoteHeads(ctx, remote) : []);
  const out = [];
  for (const name of new Set([...local, ...far, ...d.keys(), ...health.keys()])) {
    const b = d.get(name);
    const present = local.has(name) || far.has(name);
    if (!present && !health.has(name) && (!b || b.last.state === 'closed')) continue;
    const e = { name, reason: b?.last.reason ?? b?.first.reason ?? null, owner: b?.last.owner ?? null, ageHours: null, ahead: null, state: b?.last.state ?? null, run: b?.run ?? null, migrations: b?.last.state === 'joined' ? b.last.migrations ?? [] : [], flags: [] };
    if (local.has(name)) {
      const line = lineOfBatch(ctx, name) ?? (b && lineOfItem(rows, name));
      const start = line && line !== name && local.has(line) && !ctx.lines?.[line]?.follows ? line : ctx.main; // its own line's, where it has one
      e.ahead = Number(ctx.git('rev-list', '--count', `refs/heads/${start}..refs/heads/${name}`).out);
      const tip = tipOf(ctx, name);
      const moved = b && tip !== b.first.tip;
      if (e.ahead === 0 && moved && e.state !== 'closed') e.state = 'merged';
      const lastCommit = Number(ctx.git('log', '-1', '--format=%ct', `refs/heads/${name}`).out) * 1000;
      if (b) e.ageHours = Math.floor((ctx.now() - Date.parse(b.first.at)) / 3_600_000);
      if (e.state === 'open' && ctx.now() - Math.max(lastCommit, Date.parse(b.last.at)) > DAY) e.flags.push('stale');
    }
    if (health.has(name)) {
      e.line = health.get(name);
      e.flags.push(...e.line.flags);
    } else if (!b && !EXEMPT.has(name) && !isLine(name, ctx.linePatterns)) e.flags.push('orphan');
    if (e.state === 'merged') e.flags.push('merged-not-closed');
    if (b?.last.state === 'closed' && present && !b.last.kept) e.flags.push('closed-but-present');
    if (b || e.line || e.flags.length) out.push(e);
  }
  return { branches: out, uncheckedBranches };
}

export const status = (ctx, options) => statusReport(ctx, options).branches;

export const migrationHint = (files) => `needs lane prepare and a new pin: ${files.join(', ')}`;

export const statusLines = (list) => list.map((e) => [
  e.name, ...(e.line ? [e.line.colour] : []), e.reason ?? '-', e.owner ?? '-', e.ageHours == null ? '-' : `${e.ageHours}h`, `+${e.ahead ?? '?'}`, e.state ?? 'no row',
  e.run ? `${e.run.result}@${e.run.at}` : 'no run', ...(e.migrations?.length ? [migrationHint(e.migrations)] : []), ...e.flags.map((f) => `[${f}]`),
].join(' | '));

/** A line is never closed, however well main holds it: its branch would be deleted, here and on the remote. Lines are the names
 *  that stand for good, those of "branches.linePatterns", and every open batch, whatever its name. */
function refuseLine(ctx, name) {
  if (standingNames({ mainBranch: trunkOf(ctx), lines: ctx.lines }).includes(name)) refuse(`close: ${name} is a line; it stands for good. Nothing was deleted`);
  if (isLine(name, ctx.linePatterns)) refuse(`close: ${name} is a line by "branches.linePatterns". Nothing was deleted`);
  const open = openBatches(ctx).find((b) => b.branch === name);
  if (open) refuse(`close: ${name} is an open batch of ${open.line}. Nothing was deleted`);
}

/** Takes away the folder of a branch that is in main, only with removal on; the branch and the ledger are not touched. The
 *  folder is walked here, so a caller does this before it takes the ledger's lock: others give up on a held lock. */
export function dropFolder(ctx, name) {
  refuseLine(ctx, name);
  const wt = worktrees(ctx.cwd).find((w) => w.branch === name);
  if (!wt || !ctx.git('merge-base', '--is-ancestor', `refs/heads/${name}`, ctx.main).ok) return;
  if (ctx.gitAt(wt.path)('status', '--porcelain').out) refuse(`close: worktree ${wt.path} is dirty`);
  if (!ctx.removeFolders) refuse(`close: worktree ${wt.path} kept: removing folders is off ("branches.removeFolders"); remove it yourself, then close`);
  const { links } = walk(wt.path);
  if (links.length) refuse(`close: worktree ${wt.path} kept: it holds a link (${path.basename(links[0])}), never followed`);
  // With the clean-up wired, the folder goes only through its checks, one outside its roots included.
  const released = ctx.release?.folder(wt.path);
  if (released && !released.removed && !released.outside) refuse(`close: worktree ${wt.path} kept: ${released.why ?? 'the disk setting "applyEnabled" is off'}`);
  if (released?.removed) return;
  const remove = () => { const r = ctx.git('worktree', 'remove', wt.path); return r.ok ? null : r.err; };
  // Without the clean-up setting nobody knows where results go: a folder that holds anything git ignores stays.
  const ignored = released ? [] : toArchive(wt.path);
  if (!ignored || ignored.length) refuse(`close: worktree ${wt.path} kept: it holds files git ignores (${ignored?.slice(0, 3).join(', ') ?? 'not listed'}) and no clean-up setting to save results`);
  const why = released && ctx.release.outside ? ctx.release.outside(wt.path, tipOf(ctx, name), remove) : remove();
  if (why) refuse(`close: worktree not removed: ${why}`);
}

/** --remote must be a remote this repository has by name. A path or a URL can be any repository, and close deletes a
 *  branch there when its tip is in this main: a clone or a fork of the same project would lose a branch it still uses. */
function ownRemote(ctx, remote, verb) {
  const names = ctx.git('remote').out.split(/\r?\n/).filter(Boolean);
  if (!names.includes(remote)) refuse(`${verb}: --remote ${remote} is not a remote of this repository (${names.length ? `it has ${names.join(', ')}` : 'it has none'}). A path or a URL is not taken: add it with git remote add first. Nothing was deleted`);
}

export function close(ctx, name, o) {
  if (!name) refuse('close: a branch name is required');
  refuseLine(ctx, name);
  if (!heads(ctx).includes(name)) refuse(`close: no local branch ${name}`);
  const tip = tipOf(ctx, name);
  // The folder is walked before the lock is taken, and that takes time: what is judged and deleted is the tip seen before it.
  const unmoved = () => { if (tipOf(ctx, name) !== (o.tip ?? tip)) refuse(`close: ${name} moved from ${short(o.tip ?? tip)} to ${short(tipOf(ctx, name))} meanwhile; the branch is kept. Look at it, then close it again`); };
  unmoved();
  if (o.remote) ownRemote(ctx, o.remote, 'close');
  const wt = worktrees(ctx.cwd).find((w) => w.branch === name);
  if (wt && ctx.gitAt(wt.path)('status', '--porcelain').out) refuse(`close: worktree ${wt.path} is dirty`);
  const merged = ctx.git('merge-base', '--is-ancestor', tip, ctx.main).ok;
  const owner = derive(ctx.ledger.read()).get(name)?.last.owner ?? null;
  // An unmerged branch is never deleted, here or on a remote: it is bundled and stays.
  if (!merged) return row(ctx, 'close', name, { owner, state: 'closed', kept: true, bundle: bundleOf(ctx, name, o.bundleDir ?? bundlesOf(ctx)), remote: o.remote ? `kept: ${name} is not in ${ctx.main}` : null, by: o.by });
  dropFolder(ctx, name);
  unmoved();
  if (!ctx.git('merge-base', '--is-ancestor', tip, ctx.main).ok) refuse(`close: ${ctx.main} no longer holds ${name}; nothing deleted`);
  if (worktrees(ctx.cwd).some((w) => w.branch === name)) refuse(`close: ${name} is still checked out; nothing deleted`);
  const del = ctx.git('update-ref', '-d', `refs/heads/${name}`, tip); // only while it is still at that tip
  if (!del.ok) refuse(`close: branch not deleted: ${del.err}`);
  // The local delete has happened, so the close row is always written; a remote problem is recorded in it, never refused after the fact.
  const remote = o.remote ? deleteRemote(ctx, o.remote, name, o.as ?? o.by ?? owner ?? 'branch tool') : null;
  return row(ctx, 'close', name, { owner, state: 'closed', bundle: null, remote, by: o.by });
}

/** A new bundle of the branch's work beside any older one, verified. */
function bundleOf(ctx, name, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const stem = path.join(dir, `${name.replace(/[\\/]/g, '-')}-${new Date(ctx.now()).toISOString().slice(0, 10)}`);
  let file = `${stem}.bundle`;
  for (let n = 2; fs.existsSync(file); n++) file = `${stem}-${n}.bundle`;
  if (!ctx.git('bundle', 'create', file, `${ctx.main}..${name}`).ok) refuse('close: the bundle could not be made');
  if (!ctx.git('bundle', 'verify', file).ok) refuse(`close: the bundle ${file} does not verify; nothing deleted`);
  return file;
}

/** Deletes the remote copy only when what the remote holds is itself in main. */
function deleteRemote(ctx, remote, name, who) {
  const there = remoteSha(ctx, remote, name);
  if (there === null) return `failed: cannot read ${remote}`; // unread is not known to be in main
  if (there === '') return 'absent';
  if (!ctx.git('merge-base', '--is-ancestor', there, ctx.main).ok) return `kept: ${remote} holds ${short(there)}, which is not in ${ctx.main}`;
  const r = pushWithIntent(ctx, remote, 'close', who, [[name, null]], { force: true, expected: there });
  return r.ok ? 'deleted' : `failed: ${r.err.split(/\r?\n/).pop()}`;
}

/** Runs fn(path) in the worktree where `branch` is checked out; if there is none, in a temporary one that is removed afterwards. */
function inWorktree(ctx, branch, fn) {
  const wt = worktrees(ctx.cwd).find((w) => w.branch === branch);
  if (wt) return fn(wt.path);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-wt-'));
  const add = ctx.git('worktree', 'add', dir, branch);
  if (!add.ok) { fs.rmSync(dir, { recursive: true, force: true }); refuse(`cannot check out ${branch}: ${add.err}`); }
  try { return fn(dir); } finally {
    if (!ctx.git('worktree', 'remove', dir).ok) { fs.rmSync(dir, { recursive: true, force: true }); ctx.git('worktree', 'prune'); }
  }
}


/** What a join must be read for: sensitive files of the branch against `into`, and the migration files it adds. */
export function reviewScope(ctx, into, name) {
  const range = `refs/heads/${into}...refs/heads/${name}`;
  return { sensitive: toRead(ctx, range), migrations: changedFiles(ctx, range, '--diff-filter=A').filter(isMigration) };
}

/** A take-out ends the join and direct records for that branch. The second batch inherits the first's records. */
function lineHistory(ctx, verb, into, line, rows, allowMainParents = false) {
  const tips = new Map();
  const direct = new Map();
  for (const r of rows) {
    if (r.verb === 'takeout') { tips.delete(r.branch); direct.delete(r.branch); }
    else if ((r.verb === 'join' || r.verb === 'record') && (r.into === into || (line.has(into) && line.has(r.into)))) {
      tips.set(r.branch, [...(tips.get(r.branch) ?? []), r.tip]);
      direct.set(r.branch, [...(direct.get(r.branch) ?? []), ...(r.commits ?? [])]);
    }
  }
  const joined = new Set([...tips.values()].flat());
  const commits = new Set([...direct.values()].flat());
  const log = ctx.git('log', '--first-parent', '--format=%H%x09%P%x09%ct%x09%h %s', `refs/heads/${ctx.main}..refs/heads/${into}`);
  if (!log.ok) refuse(`${verb}: cannot read ${ctx.main}..${into}: ${log.err.split('\n')[0]}`);
  const entries = log.out.split(/\r?\n/).filter(Boolean).map((line) => {
    const [commit, parents, timestamp, ...words] = line.split('\t');
    const merged = parents.split(' ').slice(1);
    const covered = merged.length
      ? merged.every((tip) => joined.has(tip) || (allowMainParents && ctx.git('merge-base', '--is-ancestor', tip, ctx.main).ok))
      : commits.has(commit);
    return { commit, merged, at: Number(timestamp) * 1000, words: words.join('\t'), covered };
  });
  return { entries, tips };
}

/** Shipping and rebuilding also check covered merges for changes made by hand. */
export function accountFor(ctx, verb, into, leaving) {
  const rows = ctx.ledger.read();
  const { entries, tips } = lineHistory(ctx, verb, into, lineNames(ctx), rows, true);
  const off = entries.filter((entry) => !entry.covered).map((entry) => entry.words);
  const byHand = [];
  for (const { commit, merged, covered } of entries) {
    if (!covered || !merged.length || tips.get(leaving)?.includes(merged[0])) continue;
    const files = handEdited(ctx, commit);
    if (files.length && !rows.some((r) => r.handReadBy && r.handMerges?.includes(commit))) byHand.push(`merge ${short(commit)} was changed by hand (${files.join(', ')})`);
  }
  if (off.length) refuse(`${verb}: ${into} holds ${off.length} commit${off.length > 1 ? 's' : ''} on no ledger branch (no recorded join and no direct row accounts for them):\n${off.map((l) => `  ${l}`).join('\n')}\nThey were committed, hand-merged or fast-forwarded onto the line. Record them (branch.mjs record --line ${into}, with --direct <a branch at its tip> for plain commits), or move ${into} back before them and bring the work in with branch.mjs join. Nothing moved`);
  if (byHand.length) refuse(`${verb}: ${byHand.join('; ')}; a reader does not write code inside a join. Read it and record branch.mjs read <name>, or take it out`);
  return tips;
}

// ---- The traffic signal: one state file beside the ledger, enforced by join and ship.
const HOUR = 3_600_000;
const freshSignal = () => ({ colour: 'green', cap: { ...DEFAULT_CAP }, batches: [], ready: {}, red: null, owner: null });
export const loadSignal = (ctx) => {
  const sig = { ...freshSignal(), ...(ctx.ledger.readState?.() ?? {}) };
  return { ...sig, cap: capOfBatch(sig, ctx.cap) };
};
export const colourOf = (sig) => (sig.red ? 'red' : sig.batches.some((b) => b.frozen) ? 'amber' : 'green');
const saveSignal = (ctx, sig) => { sig.colour = colourOf(sig); ctx.ledger.writeState(sig); };
const lineNames = (ctx, sig = loadSignal(ctx)) => new Set([...batchNames(homeOf(ctx)), ...sig.batches.map((b) => b.branch)]);
const isoNow = (ctx) => new Date(ctx.now()).toISOString();
const short = (sha) => String(sha).slice(0, 9);

function uncoveredLine(entries) {
  const uncovered = entries.filter((entry) => !entry.covered);
  return uncovered.length ? `${uncovered.length} uncovered line ${uncovered.length === 1 ? 'entry' : 'entries'}: ${uncovered.slice(0, 3).map((entry) => entry.words).join(', ')}` : null;
}

function mainMovedAt(ctx) {
  const ref = `refs/heads/${ctx.main}`;
  // A fast-forward can land an old commit today. The local ref log records the move.
  const reflog = ctx.git('reflog', 'show', '-1', '--date=unix', '--format=%gD', ref);
  const moved = reflog.ok && /@\{(\d+)\}$/.exec(reflog.out);
  if (moved) return Number(moved[1]) * 1000;
  const tip = ctx.git('log', '-1', '--format=%ct', ref);
  return tip.ok && tip.out ? Number(tip.out) * 1000 : null;
}

const UNREGISTERED_SCAN_LIMIT = 60;

function scanUnregisteredLines(ctx, excluded, mainAge, limit) {
  const main = `refs/heads/${ctx.main}`;
  const local = 'refs/heads/';
  const remote = ctx.sharedRemote ? `refs/remotes/${ctx.sharedRemote}/` : null;
  const own = ownLines(ctx).map((name) => `refs/heads/${name}`).filter((ref) => ctx.git('rev-parse', '--verify', '--quiet', ref).ok); // each is judged by itself
  const refs = ctx.git('for-each-ref', `--no-merged=${main}`, '--sort=refname', '--sort=-committerdate',
    '--format=%(refname)%09%(objectname)%09%(symref)', local, ...(remote ? [remote] : []));
  if (!refs.ok) refuse(`status: cannot list branches ahead of ${ctx.main}: ${refs.err}`);

  const candidates = new Map();
  for (const row of refs.out.split(/\r?\n/).filter(Boolean)) {
    const [ref, tip, symref] = row.split('\t');
    const prefix = ref.startsWith(local) ? local : remote && ref.startsWith(remote) ? remote : null;
    if (!prefix || symref) continue;
    const name = ref.slice(prefix.length);
    if (!excluded.has(name) && !candidates.has(tip)) candidates.set(tip, name);
  }

  for (const [tip, name] of [...candidates].slice(0, UNREGISTERED_SCAN_LIMIT)) {
    const range = [`${main}..${tip}`, ...own.map((ref) => `^${ref}`)];
    const walk = ctx.git('log', '--first-parent', '--merges', `--max-count=${Math.max(3, limit + 1)}`, '--format=%h %s', ...range);
    if (!walk.ok) refuse(`status: cannot read ${ctx.main}..${name}: ${walk.err}`);
    const merges = walk.out ? walk.out.split(/\r?\n/) : [];
    if (merges.length <= limit) continue;

    const count = ctx.git('rev-list', '--first-parent', '--count', '--merges', ...range);
    if (!count.ok) refuse(`status: cannot count merges in ${ctx.main}..${name}: ${count.err}`);
    const age = mainAge === null ? 'unavailable' : `${mainAge.toFixed(1)}h`;
    const flags = [
      `unregistered line has ${count.out} merges, limit ${limit}: ${merges.slice(0, 3).join(', ')}`,
      `${ctx.main} age: ${age}`,
      'later branches cut from it are not listed',
    ];
    return { finding: { name, colour: 'RED', flags } };
  }
  return { uncheckedBranches: Math.max(0, candidates.size - UNREGISTERED_SCAN_LIMIT) };
}

export function lineHealthReport(ctx, local = new Set(heads(ctx)), rows = ctx.ledger.read()) {
  const locks = lockHealth(ctx, rows);
  if (!local.has(ctx.main)) return { lines: locks };
  const sig = loadSignal(ctx);
  // A line is often cut from the one before it, so what was joined into any of them counts on each.
  // A standing line beside main is judged by itself, below.
  const named = ctx.line ? [] : [...local, ...rows.map((row) => row.into)].filter((name) => name && isLine(name, ctx.linePatterns) && !lineOfBatch(ctx, name));
  const names = new Set([...lineNames(ctx, sig), ...named]);
  const closedNames = new Set([...derive(rows)].filter(([, branch]) => branch.last.state === 'closed').map(([name]) => name));
  const histories = new Map([...names].filter((name) => local.has(name) && name !== ctx.main && !closedNames.has(name)).map((name) =>
    [name, lineHistory(ctx, 'status', name, names, rows).entries]));
  const now = ctx.now();
  const mainAt = mainMovedAt(ctx);
  const mainAge = mainAt === null ? null : (now - mainAt) / HOUR;
  const mainLimit = ctx.mainMaxAgeHours ?? DEFAULT_MAIN_MAX_AGE_HOURS;
  const second = sig.batches[1]?.branch;
  // A valid second batch starts at the first batch's tip and has its own cap.
  const first = new Set(second ? (histories.get(sig.batches[0].branch) ?? []).map((entry) => entry.commit) : []);
  const known = [...histories].map(([name, entries]) => {
    const flags = [];
    const uncovered = uncoveredLine(entries);
    if (uncovered) flags.push(uncovered);
    const batch = name === second ? entries.filter((entry) => !first.has(entry.commit)) : entries;
    flags.push(...batchAgainst(sig.cap, batch.length, batch.length ? now - batch.at(-1).at : 0).over);
    if (entries.length && mainAge !== null && mainAge > mainLimit) {
      flags.push(`${ctx.main} has not moved for ${mainAge.toFixed(1)}h with line work waiting, limit ${mainLimit}h`);
    }
    return { name, colour: flags.length ? 'RED' : 'GREEN', flags };
  });
  if (ctx.line) return { lines: known };
  for (const name of followers(ctx)) if (local.has(name)) {
    const stray = strayed(ctx, name, ctx.main);
    known.push({ name, colour: stray ? 'RED' : 'GREEN', flags: stray ? [stray] : [] });
  }
  for (const line of ownLines(ctx)) known.push(...(local.has(line) ? [{ name: line, colour: 'GREEN', flags: [] }, ...lineHealthReport(onLine(ctx, line), local, rows).lines] : []));
  const excluded = new Set([ctx.main, ...names, ...closedNames, ...[...local].filter((name) => lineOfBatch(ctx, name))]);
  const { finding, uncheckedBranches } = scanUnregisteredLines(ctx, excluded, mainAge, sig.cap.items);
  if (finding) known.push(finding);
  return { lines: [...known, ...locks], uncheckedBranches };
}

/** A line that follows main can only do so while main holds all of it. */
const strayed = (ctx, name, tip) => {
  if (ctx.git('merge-base', '--is-ancestor', `refs/heads/${name}`, tip).ok) return null;
  const list = ctx.git('log', '--format=%h %s', `refs/heads/${name}`, `^${tip}`, `^refs/heads/${ctx.main}`).out.split(/\r?\n/).filter(Boolean);
  const more = list.length > 10 ? `, and ${list.length - 10} more` : '';
  return `${name} holds work that is not in ${ctx.main}, ${list.length} commit${list.length === 1 ? '' : 's'}: ${list.slice(0, 10).join('; ')}${more}. Bring them in as a branch: make one at ${name}, adopt it (branch.mjs adopt <branch> --reason "<why>" --owner <who>), and join it like any other`;
};

export const lineHealth = (...args) => lineHealthReport(...args).lines;

export function projectLineHealth(cwd, { env = process.env, now = Date.now, report = false } = {}) {
  // A project that has not switched the commands on has no line to judge: its branches did not go round a tool it does not use.
  if (!env.FACTORY_BRANCH_LEDGER && !switchedOn(cwd)) return report ? { lines: [] } : [];
  const settings = branchSettings(cwd);
  const file = path.resolve(cwd, env.FACTORY_BRANCH_LEDGER ?? settings.ledger);
  const health = lineHealthReport({
    file, settingsFile: settings.settingsFile, git: gitIn(cwd), now, cap: settings.cap, lines: settings.lines, linePatterns: settings.linePatterns, main: settings.mainBranch, mainMaxAgeHours: settings.mainMaxAgeHours, sharedRemote: settings.sharedRemote,
    ledger: fileLedger(file),
  });
  return report ? health : health.lines;
}

/** Freezes every open batch that has reached the cap (items or hours). Changes sig only; the caller saves it. */
function freezeDue(ctx, sig) {
  for (const b of sig.batches) {
    if (b.frozen) continue;
    const why = batchAgainst(sig.cap, b.items.length, ctx.now() - Date.parse(b.openedAt)).full;
    if (why) Object.assign(b, { frozen: true, frozenAt: isoNow(ctx), frozenWhy: why });
  }
  return sig;
}

function requireOwner(sig, as, verb) {
  if (!sig.owner) refuse(`${verb}: no merge owner is set; run branch.mjs owner <name> first`);
  if (as !== sig.owner) refuse(`${verb}: only the merge owner (${sig.owner}) may ${verb}; ${as ? `you said --as ${as}` : 'pass --as <name>'}`);
}
const refuseRed = (sig, verb) => { if (sig.red) refuse(`${verb}: the line is RED since ${sig.red.since} (${sig.red.cause}; by ${sig.red.by}); nothing moves until branch.mjs clear --fix <commit>`); };

/** Marks work ready: the compile receipt must be for exactly the branch's tip. Writers do this; they never join. */
export function ready(ctx, name, o) {
  if (!name) refuse('ready: a branch name is required');
  if (!o.compile) refuse('ready: --compile <receipt> is required (a passing compile of this branch tip)');
  if (!heads(ctx).includes(name)) refuse(`ready: no branch ${name}`);
  const b = derive(ctx.ledger.read()).get(name);
  if (!b || !['open', 'joined'].includes(b.last.state)) refuse(`ready: ${name} is not open in the ledger`);
  const tip = tipOf(ctx, name);
  gate(ctx, 'ready', { name, tip });
  const r = checkCompile(o.compile, tip);
  const sig = loadSignal(ctx);
  sig.ready[name] = { tip, receipt: path.resolve(o.compile), sha256: r.fileSha256, command: r.command, at: isoNow(ctx), by: o.as ?? o.by ?? b.last.owner };
  saveSignal(ctx, sig);
  return row(ctx, 'ready', name, { owner: b.last.owner, tip, receipt: sig.ready[name].receipt, receiptSha256: r.fileSha256, by: sig.ready[name].by });
}

export function owner(ctx, name, o) {
  if (!name) refuse('owner: a name is required');
  const sig = loadSignal(ctx);
  if (sig.owner && sig.owner !== name && o.as !== sig.owner) refuse(`owner: the merge owner is ${sig.owner}; only they can hand it over (--as ${sig.owner})`);
  const was = sig.owner;
  sig.owner = name;
  saveSignal(ctx, sig);
  return row(ctx, 'owner', null, { owner: name, was, by: o.as ?? o.by ?? name });
}

export function red(ctx, o) {
  if (!o.cause) refuse('red: --cause "<text>" is required');
  const sig = loadSignal(ctx);
  if (sig.red) refuse(`red: the line is already RED (${sig.red.cause}; by ${sig.red.by}); fix it and clear it first`);
  sig.red = { cause: o.cause, by: o.as ?? o.by ?? 'unknown', since: isoNow(ctx) };
  saveSignal(ctx, sig);
  return row(ctx, 'red', null, { reason: o.cause, by: sig.red.by });
}

export function clear(ctx, o) {
  if (!o.fix) refuse('clear: --fix <commit> is required');
  const sig = loadSignal(ctx);
  if (!sig.red) refuse('clear: the line is not red');
  const fix = ctx.git('rev-parse', '--verify', '--quiet', `${o.fix}^{commit}`);
  if (!fix.ok || !fix.out) refuse(`clear: --fix ${o.fix} is not a commit in this repository`);
  const was = sig.red;
  sig.red = null;
  saveSignal(ctx, sig);
  return row(ctx, 'clear', null, { reason: was.cause, fix: fix.out, redSince: was.since, by: o.as ?? o.by ?? 'unknown' });
}

/** What `signal` shows: the colour as of now (a batch past its cap shows frozen even before the next join writes that down). */
export function signalView(ctx) {
  const sig = freezeDue(ctx, loadSignal(ctx));
  return {
    colour: colourOf(sig), cap: sig.cap, owner: sig.owner, red: sig.red,
    batches: sig.batches.map((b) => ({ branch: b.branch, items: b.items, count: b.items.length, openedAt: b.openedAt, ageHours: Math.floor((ctx.now() - Date.parse(b.openedAt)) / HOUR), frozen: Boolean(b.frozen), frozenWhy: b.frozenWhy ?? null, repairs: b.repairs ?? [] })),
    ready: Object.entries(sig.ready).map(([branch, r]) => ({ branch, ...r })),
  };
}

export function signalLines(v) {
  const out = [`signal: ${v.colour.toUpperCase()}`];
  if (!v.batches.length) out.push('batch: none open');
  for (const b of v.batches) out.push(`batch ${b.branch}: ${b.count} of ${v.cap.items} items, ${b.ageHours}h of ${v.cap.hours}h, opened ${b.openedAt}${b.frozen ? `, FROZEN (${b.frozenWhy})` : ''}${b.repairs.length ? `, repaired by ${b.repairs.join(', ')}` : ''}${b.items.length ? ` [${b.items.join(', ')}]` : ''}`);
  out.push(v.red ? `red: ${v.red.cause} (by ${v.red.by}, since ${v.red.since})` : 'red: none');
  out.push(`ready queue: ${v.ready.length ? v.ready.map((r) => `${r.branch} (${short(r.tip)}, by ${r.by})`).join(', ') : 'empty'}`);
  out.push(`merge owner: ${v.owner ?? 'not set'}`);
  for (const [name, line] of Object.entries(v.lines ?? {})) out.push(`line ${name}: ${line.colour.toUpperCase()}${line.red ? ` (${line.red.cause}; by ${line.red.by}, since ${line.red.since})` : ''}${line.batches.length ? '' : ', no batch open'}`,
    ...line.batches.map((b) => `  batch ${b.branch}: ${b.count} of ${v.cap.items} items, ${b.ageHours}h of ${v.cap.hours}h${b.frozen ? `, FROZEN (${b.frozenWhy})` : ''}${b.items.length ? ` [${b.items.join(', ')}]` : ''}`));
  return out;
}

/** The batch a join goes to: the open one; else the other name, cut from the frozen tip; else both are full. */
function pickBatch(ctx, sig, o) {
  const open = sig.batches.find((b) => !b.frozen);
  if (open) {
    if (o.into && o.into !== open.branch) refuse(`join: the open batch is ${open.branch}, not ${o.into}`);
    return { into: open.branch };
  }
  if (sig.batches.length >= 2) refuse('join: both batches full; wait for the ship');
  if (sig.batches.length === 1) {
    const from = sig.batches[0].branch;
    const next = nextBatchName(from);
    if (o.into && o.into !== next) refuse(`join: ${from} is full (${sig.batches[0].frozenWhy}); the next batch is ${next}, not ${o.into}`);
    return { into: next, from };
  }
  return { into: o.into ?? homeOf(ctx) };
}

const kindRow = (o) => (o.kind ? { kind: o.kind } : {});
const REPAIR_KINDS = ['fix', 'test-change'];
/** The one way into a frozen batch: a repair of a fault its own run showed. Without it the batch can neither pass nor take
 *  the repair, and what is cut from it inherits the fault. Null for an ordinary join. It never unfreezes the batch. */
function repairTarget(ctx, sig, name, o, rows) {
  if (!('repair' in o)) { if ('evidence' in o) refuse('join: --evidence goes with --repair "<why>"'); return null; }
  const no = (why) => refuse(`join: ${name} is no repair of ${o.into ?? 'a batch'}: ${why}. Nothing moved`);
  if (!o.repair?.trim() || o.repair.startsWith('--')) no('--repair "<why>" needs the reason');
  if (!o.into) no('--into <the oldest, frozen batch> is required');
  const [batch, second] = sig.batches;
  if (batch?.branch !== o.into) no(`the oldest batch is ${batch?.branch ?? 'not open'}`);
  if (!batch.frozen) no('it is not frozen; join it the ordinary way');
  if (second) no(`${second.branch} is cut from it and would not hold the repair`);
  // The tracker is asked too: work recorded as another kind in either place is no repair.
  const kinds = [rows.findLast((r) => r.branch === name && ['open', 'adopt'].includes(r.verb))?.kind, ctx.tracker && trackerKind(name, ctx.tracker)].filter(Boolean);
  if (!kinds.length || !kinds.every((kind) => REPAIR_KINDS.includes(kind))) no(`its kind is ${kinds.join(' and ') || 'not recorded'}, and only a ${REPAIR_KINDS.join(' or ')} is one`);
  const file = o.evidence && !o.evidence.startsWith('--') ? path.resolve(ctx.cwd, o.evidence) : null;
  if (!file) no('--evidence <the failing result> is required');
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile() || !fs.statSync(file).size) no(`the evidence ${file} is no file, or empty`);
  const done = batch.repairs?.length ?? 0;
  const limit = repairLimit(ctx.repairsPerBatch);
  if (done >= limit) no(`it has had ${done} of ${limit} repairs ("branches.repairsPerBatch"); take the faulty branch out instead`);
  const others = carries(ctx, name, batch.branch, rows);
  if (others.length) no(`it also carries ${others.join(', ')}, which ${others.length > 1 ? 'are items' : 'is an item'} of ${others.length > 1 ? 'their' : 'its'} own and no repair; make the repair without that work`);
  return { into: batch.branch, batch, row: { repair: o.repair.trim(), evidence: file, evidenceSha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'), repairNumber: done + 1 } };
}

/** The other pending items whose work comes in with this branch: a repair has one label, and would bring them in under it. */
function carries(ctx, name, into, rows) {
  const base = [`^refs/heads/${into}`, `^refs/heads/${ctx.main}`];
  const commits = (...of) => { const r = ctx.git('rev-list', ...of, ...base); if (!r.ok) refuse(`join: cannot read what ${name} brings in: ${r.err}. Nothing moved`); return r.out.split(/\r?\n/).filter(Boolean); };
  const mine = new Set(commits(`refs/heads/${name}`));
  const local = new Set(heads(ctx));
  const begun = (item) => rows.findLastIndex((r) => r.branch === item && ['open', 'adopt'].includes(r.verb));
  const start = begun(name);
  return [...derive(rows).values()].filter((b) => b.branch && b.branch !== name && ['open', 'joined'].includes(b.last.state)).filter((b) => {
    const tip = local.has(b.branch) ? `refs/heads/${b.branch}` : b.last.tip;
    if (!tip || !ctx.git('cat-file', '-e', `${tip}^{commit}`).ok) return false; // its work is not in this repository, so not in this branch either
    // An item begun later can have been cut from this branch: what it began with is this branch's work, not its own.
    const later = begun(b.branch) > start ? rows[begun(b.branch)] : null;
    const own = commits(tip, ...(later?.verb === 'open' && later.tip ? [`^${later.tip}`] : []));
    return later?.verb === 'adopt' ? own.length > 0 && own.every((c) => mine.has(c)) : own.some((c) => mine.has(c));
  }).map((b) => b.branch);
}

/** Cuts the second batch from the frozen tip, so it fast-forwards from it. An old copy of that name is moved only if it is behind the tip. */
function cutNext(ctx, next, from) {
  const tip = tipOf(ctx, from);
  const there = heads(ctx).includes(next);
  if (there && !ctx.git('merge-base', '--is-ancestor', `refs/heads/${next}`, tip).ok) refuse(`join: ${next} exists and is not behind ${from}; it cannot start the second batch`);
  const wt = worktrees(ctx.cwd).find((w) => w.branch === next);
  if (wt && ctx.gitAt(wt.path)('status', '--porcelain').out) refuse(`join: the ${next} worktree ${wt.path} is dirty`);
  moveHere(ctx, 'join', [{ name: next, old: there ? tipOf(ctx, next) : null, to: tip, wt }]);
}

export function join(ctx, name, o) {
  if (!name) refuse('join: a branch name is required');
  const sig = loadSignal(ctx);
  if (name === ctx.main || name === o.into || lineNames(ctx).has(name)) refuse(`join: ${name} cannot be joined into the line`);
  refuseRed(sig, 'join');
  requireOwner(sig, o.as, 'join');
  ownBatch(ctx, sig, 'join', o.into);
  refuseHalfShipped(ctx, sig, 'join');
  const local = new Set(heads(ctx));
  if (!local.has(name)) refuse(`join: no branch ${name}`);
  const rows = ctx.ledger.read();
  const lines = lineNames(ctx, sig);
  if (o.into) lines.add(o.into);
  for (const line of lines) {
    if (!local.has(line) || line === ctx.main) continue;
    const { entries } = lineHistory(ctx, 'join', line, lines, rows);
    const uncovered = uncoveredLine(entries.filter((entry) => entry.merged.length));
    if (uncovered) refuse(`join: ${line} holds ${uncovered}. Run branch.mjs record --line ${line} --since ${ctx.main} --remote <remote> --as <owner>`);
  }
  const b = derive(rows).get(name);
  if (!b || !['open', 'joined'].includes(b.last.state)) refuse(`join: ${name} is not open in the ledger${b ? ` (state ${b.last.state})` : ''}`);
  const tip = tipOf(ctx, name);
  const mark = sig.ready[name];
  if (!o.noReceipt) {
    if (!mark) refuse(`join: ${name} is not marked ready; the writer runs branch.mjs ready ${name} --compile <receipt> (or the owner joins with --no-receipt "<reason>")`);
    if (mark.tip !== tip) refuse(`join: ${name} moved after it was marked ready (ready at ${short(mark.tip)}, tip ${short(tip)}); mark it ready again with a compile receipt for the new tip`);
  }
  freezeDue(ctx, sig);
  const repair = repairTarget(ctx, sig, name, o, rows);
  const target = repair ?? pickBatch(ctx, sig, o);
  const into = target.into;
  ownBatch(ctx, sig, 'join', into);
  refuseElsewhere(ctx, 'join', name, tip, [into, ctx.main, ...followers(ctx)], o.push ?? ctx.sharedRemote);
  if (!o.forwarded) gate(ctx, 'join', { name, tip, into: target.from ?? into, readBy: o.readBy }); // before the next batch is cut
  if (target.from) cutNext(ctx, into, target.from);
  else startBatch(ctx, sig, into);
  if (!heads(ctx).includes(into)) refuse(`join: no integration branch ${into}`);
  if (b.last.state === 'joined' && b.last.tip === tip && b.last.into === into) refuse(`join: ${name} is already joined at ${tip.slice(0, 9)}`);
  if (!o.readBy) refuse('join: --read-by <name> is required (who read this branch)');
  const changed = toRead(ctx, `refs/heads/${into}...refs/heads/${name}`);
  const scope = reviewScope(ctx, into, name);
  if (scope.sensitive.length && !o.readLines) refuse(`join: the branch changes files that must be read (${scope.sensitive.join(', ')}); --read-lines is required (read line by line)`);
  const marked = conflictMarkers(ctx, tip, changedFiles(ctx, `refs/heads/${into}...refs/heads/${name}`, '--diff-filter=d'));
  if (marked.length) refuse(`join: ${name} holds conflict markers in ${marked.join(', ')}`);
  const records = [o.record ?? []].flat();
  if (!records.length && !o.noRecord) refuse('join: --record <transcript.jsonl> is required (or --no-record "<reason>")');
  const missing = records.find((f) => !fs.existsSync(f));
  if (missing) refuse(`join: the record ${missing} does not exist`);
  const writers = records.map(readTranscript);
  const commits = ctx.git('log', '--no-merges', '--format=%H%x09%s', `refs/heads/${into}..refs/heads/${name}`).out.split(/\r?\n/).filter(Boolean)
    .map((l) => l.split('\t')).map(([hash, subject]) => ({ subject, files: toRead(ctx, `${hash}^..${hash}`) }));
  const judged = judgeRecords(writers, commits);
  const checked = o.skillsChecked?.trim() || null;
  if (changed.length && judged.why && !checked) refuse(`join: skills are not plainly shown (${judged.why}). The branch changes files that must be read (${changed.slice(0, 3).join(', ')}): check how they were written and join with --skills-checked "<how it was checked>"`);
  const carried = b.last.state === 'joined' ? b.last.migrations ?? [] : [];
  const migrations = [...new Set([...carried, ...scope.migrations])];
  return inWorktree(ctx, into, (wt) => {
    const g = ctx.gitAt(wt);
    if (g('status', '--porcelain').out) refuse(`join: the ${into} worktree ${wt} is dirty`);
    const was = g('rev-parse', 'HEAD').out;
    // The merge itself says where its files go: it follows a moved folder, and git writes over ignored files without a word
    // (--no-overwrite-ignore is for fast-forwards alone).
    const [tree] = ctx.git('merge-tree', '--write-tree', '--no-messages', was, tip).out.split(/\r?\n/);
    if (!/^[0-9a-f]{40,64}$/.test(tree)) refuse(`join: what the merge of ${name} into ${into} would write cannot be read; nothing merged`);
    const files = inTheWay(ctx, wt, `${was}..${tree}`, was);
    if (files.length) refuse(`join: files git does not track are in the way in the ${into} worktree ${wt}: ${files.join(', ')}; nothing merged`);
    const m = g('-c', 'user.name=branch-harness', '-c', 'user.email=branch-harness@invalid', 'merge', '--no-ff', '--no-overwrite-ignore', '-m', `join ${name} into ${into}`, `refs/heads/${name}`);
    if (!m.ok) {
      const aborted = g('merge', '--abort').ok;
      refuse(`join: ${name} does not merge into ${into} (${aborted ? 'merge aborted, nothing changed' : 'abort failed: check the worktree'}): ${(m.out + ' ' + m.err).trim().split(/\r?\n/)[0]}`);
    }
    const head = g('rev-parse', 'HEAD').out;
    const batch = sig.batches.find((x) => x.branch === into) ?? sig.batches[sig.batches.push({ branch: into, items: [], openedAt: isoNow(ctx), frozen: false }) - 1];
    if (!batch.items.includes(name)) batch.items.push(name);
    if (repair) (batch.repairs ??= []).push(name);
    delete sig.ready[name];
    freezeDue(ctx, sig);
    saveSignal(ctx, sig);
    const joined = row(ctx, 'join', name, { owner: b.last.owner, state: 'joined', into, tip, ...repair?.row, ...(o.forwarded ? { forwarded: o.forwarded } : {}), mergeCommit: head === was ? null : head, tokens: tokensOf(writersOf(writers, commits.map((c) => c.subject))), by: o.as ?? o.by, readBy: o.readBy, readLines: Boolean(o.readLines), skills: judged.skills, skillsShown: judged.shown, skillsChecked: checked, records: records.map((f) => path.resolve(f)), noRecord: records.length ? null : o.noRecord, noReceipt: o.noReceipt ?? null, receipt: o.noReceipt ? null : mark.receipt, receiptSha256: o.noReceipt ? null : mark.sha256 ?? null, readFiles: scope.sensitive, migrations });
    if (o.push) pushLine(ctx, o, 'join', into, head);
    return joined;
  });
}

function pushLine(ctx, o, verb, into, tip, options) {
  const result = pushWithIntent(ctx, o.push, verb, o.as ?? o.by ?? 'branch tool', [[into, tip]], options);
  if (!result.ok) refuse(verb + ': local ledger updated; ' + o.push + ' refused ' + into + ':\n' + result.err);
}

/** Rebuilds `into` as main plus every other still-joined branch (fresh no-ff merges at their recorded join tips, in order of join); the named branch goes back to open. */
export function takeout(ctx, name, o) {
  if (!name) refuse('takeout: a branch name is required');
  const sig = loadSignal(ctx);
  const into = o.into ?? sig.batches.find((x) => x.items.includes(name))?.branch ?? homeOf(ctx);
  ownBatch(ctx, sig, 'takeout', into);
  refuseHalfShipped(ctx, sig, 'takeout');
  const at = sig.batches.findIndex((x) => x.branch === into);
  if (at === 0 && sig.batches.length > 1) refuse(`takeout: ${sig.batches[1].branch} is cut from ${into}; take the branch out of ${sig.batches[1].branch} first, or wait for the ship`);
  const base = at === 1 ? sig.batches[0].branch : ctx.main; // the second batch is rebuilt on the frozen first batch, not on main
  if (!o.reason) refuse('takeout: --reason is required');
  if (!heads(ctx).includes(into)) refuse(`takeout: no integration branch ${into}`);
  const rows = ctx.ledger.read();
  const d = derive(rows);
  const b = d.get(name);
  if (!b || b.last.state !== 'joined' || b.last.into !== into) refuse(`takeout: ${name} is not joined into ${into}`);
  const order = (br) => rows.findLastIndex((r) => (r.verb === 'join' || r.verb === 'record') && r.branch === br);
  const keep = [...d.values()].filter((x) => x.last.state === 'joined' && x.last.into === into && x.branch !== name).sort((x, y) => order(x.branch) - order(y.branch));
  const tips = accountFor(ctx, 'takeout', into, name);
  // A kept tip that contains the taken-out work would bring it straight back: that branch has to come out first.
  const inside = (a, c) => ctx.git('merge-base', '--is-ancestor', a, c).ok;
  const gone = (tips.get(name) ?? []).filter((t) => !inside(t, base));
  const holders = keep.filter((k) => gone.some((t) => inside(t, k.last.tip))).map((k) => k.branch).join(', ');
  if (holders) refuse(`takeout: ${holders} holds ${name}'s work, so it would stay on ${into}; take ${holders} out first. Nothing moved`);
  const old = tipOf(ctx, into);
  const checkedOut = worktrees(ctx.cwd).find((w) => w.branch === into);
  if (checkedOut && ctx.gitAt(checkedOut.path)('status', '--porcelain').out) refuse(`takeout: the ${into} worktree ${checkedOut.path} is dirty`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-wt-'));
  const add = ctx.git('worktree', 'add', '--detach', dir, `refs/heads/${base}`);
  if (!add.ok) { fs.rmSync(dir, { recursive: true, force: true }); refuse(`takeout: cannot start from ${base}: ${add.err}`); }
  let built;
  const rebuiltMerges = [];
  try {
    const g = ctx.gitAt(dir);
    for (const k of keep) {
      const before = g('rev-parse', 'HEAD').out;
      const m = g('-c', 'user.name=branch-harness', '-c', 'user.email=branch-harness@invalid', 'merge', '--no-ff', '-m', `join ${k.branch} into ${into}`, k.last.tip);
      if (!m.ok) {
        const aborted = g('merge', '--abort').ok;
        refuse(`takeout: ${k.branch} does not merge into the rebuilt ${into} (${aborted ? 'merge aborted' : 'abort failed'}); ${into} is unchanged: ${(m.out + ' ' + m.err).trim().split(/\r?\n/)[0]}`);
      }
      const commit = g('rev-parse', 'HEAD').out;
      if (commit !== before) rebuiltMerges.push({ commit, branch: k.branch, at: k.last.joinedAt ?? k.last.at });
    }
    built = g('rev-parse', 'HEAD').out;
  } finally {
    if (!ctx.git('worktree', 'remove', dir).ok) { fs.rmSync(dir, { recursive: true, force: true }); ctx.git('worktree', 'prune'); }
  }
  moveHere(ctx, 'takeout', [{ name: into, old, to: built, wt: checkedOut }]);
  if (at >= 0) { sig.batches[at].items = sig.batches[at].items.filter((x) => x !== name); saveSignal(ctx, sig); }
  const removed = row(ctx, 'takeout', name, { reason: b.first.reason, takeout: o.reason, owner: b.last.owner, state: 'open', into, tip: tipOf(ctx, name), rebuilt: built, rebuiltMerges, kept: keep.map((k) => k.branch), by: o.as ?? o.by });
  if (o.push) pushLine(ctx, o, 'takeout', into, built, { force: true, expected: old, allowAncestor: true });
  return removed;
}

const VERDICTS = new Set(['pass', 'not-worse', 'fail']);

/** Verdict text: a JSON object {branch: verdict}, or one `branch: verdict` (or `branch=verdict`) per line. */
export function parseVerdicts(src) {
  const text = fs.existsSync(src) ? fs.readFileSync(src, 'utf8') : src;
  const norm = (v) => String(v).trim().toLowerCase().replace(/[\s_]+/g, '-');
  const out = new Map();
  const t = text.trim();
  if (t.startsWith('{')) { for (const [k, v] of Object.entries(JSON.parse(t))) out.set(k, norm(v)); }
  else for (const line of t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(.+?)\s*[:=]\s*([A-Za-z_ -]+)$/.exec(line);
    if (!m) refuse(`ship: cannot read verdict line "${line}" (use "<branch>: pass|not-worse|fail")`);
    out.set(m[1], norm(m[2]));
  }
  for (const [k, v] of out) if (!VERDICTS.has(v)) refuse(`ship: verdict for ${k} must be pass, not-worse or fail, not "${v}"`);
  return out;
}

/** True when something untracked in the worktree sits where the added path `file`, or one of its folders, must be created. */
function blocked(ctx, root, was, file) {
  const parts = file.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const at = parts.slice(0, i).join('/');
    const stat = fs.lstatSync(path.join(root, at), { throwIfNoEntry: false });
    if (!stat) return false;
    if (i === parts.length || !stat.isDirectory()) return ctx.git('cat-file', '-t', `${was}:${at}`).out !== 'blob'; // a tracked file is git's to replace
  }
  return false;
}

/** What a ship that stopped half way left to finish, or null. It is written down before the push, and taken away with the batch.
 *  Where neither this repository nor the server moved, nothing was shipped and it is dropped. */
function halfShipped(ctx, sig) {
  const begun = sig.shipping;
  if (!begun) return null;
  const moved = (main) => Boolean(main) && ctx.git('merge-base', '--is-ancestor', begun.tip, main).ok;
  if (moved(tipOf(ctx, ctx.main)) || (begun.push && moved(serverTips(ctx, 'ship', begun.push, [ctx.main]).get(ctx.main)))) return begun;
  delete sig.shipping;
  return null;
}
function refuseHalfShipped(ctx, sig, verb) {
  const begun = halfShipped(ctx, sig);
  if (begun) refuse(`${verb}: the ship of ${begun.into} at ${short(begun.tip)} (${begun.items.join(', ')}) is not finished; give the same ship again first, it finishes branches, rows and signal`);
}

export function ship(ctx, o) {
  if (!o.verdict) refuse('ship: --verdict is required (a file, or text)');
  if (o.remote) ownRemote(ctx, o.remote, 'ship'); // before anything moves: ship closes what it shipped, there too
  const sig = loadSignal(ctx);
  requireOwner(sig, o.as, 'ship');
  const begun = halfShipped(ctx, sig);
  if (!begun) refuseRed(sig, 'ship'); // what is on the server already is finished in any colour
  const into = o.into ?? begun?.into ?? sig.batches[0]?.branch ?? homeOf(ctx);
  ownBatch(ctx, sig, 'ship', into);
  if (begun && (begun.into !== into || begun.tip !== tipOf(ctx, into))) refuse(`ship: the ship of ${begun.into} at ${short(begun.tip)} is not finished; ${begun.into !== into ? 'finish that one first' : `${into} has moved since, look at it`}`);
  if (sig.batches.length && sig.batches[0].branch !== into) refuse(`ship: the oldest batch is ${sig.batches[0].branch}; it ships first, not ${into}`);
  if (!heads(ctx).includes(into)) refuse(`ship: no integration branch ${into}`);
  const joined = [...derive(ctx.ledger.read()).values()].filter((b) => b.last.into === into && (b.last.state === 'joined' || (begun?.items.includes(b.branch) && b.last.state === 'shipped')));
  if (!joined.length) refuse(`ship: nothing is joined into ${into}`);
  const verdicts = parseVerdicts(o.verdict);
  const unjudged = joined.filter((b) => !verdicts.has(b.branch)).map((b) => b.branch);
  if (unjudged.length) refuse(`ship: no verdict for joined branch ${unjudged.join(', ')}`);
  const failed = joined.filter((b) => verdicts.get(b.branch) === 'fail').map((b) => b.branch);
  if (failed.length) refuse(`ship: ${failed.join(', ')} failed; take ${failed.length > 1 ? 'them' : 'it'} out of ${into} first. Main is unchanged`);
  const unknown = [...verdicts.keys()].filter((k) => !joined.some((b) => b.branch === k));
  if (unknown.length) refuse(`ship: verdict names a branch that is not joined: ${unknown.join(', ')}`);
  accountFor(ctx, 'ship', into);
  const ledgerRows = ctx.ledger.read();
  const owed = [...debts(ledgerRows, into)];
  if (owed.length) refuse(`ship: joined by plain git with no read on record: ${owed.map(([n, list]) => { const files = [...new Set(list.flatMap((r) => r.readFiles))]; return `${n}${files.length ? ` (${files.join(', ')})` : ''}`; }).join('; ')}. Read each and record it: branch.mjs read <name> --read-by <who> --read-lines --as <owner>`);
  const tip = tipOf(ctx, into);
  if (!begun) gate(ctx, 'ship', joined.filter((entry) => !entry.last.forwarded).map((entry) => ({ name: entry.branch, tip: entry.last.tip, into })));
  let compiled = null;
  let tested = null;
  if (o.compile) {
    try { compiled = checkCompile(o.compile, tip); } catch (e) { if (e instanceof Refusal) refuse(`ship: ${e.message}`); throw e; }
  }
  const marked = conflictMarkers(ctx, tip, changedFiles(ctx, `refs/heads/${ctx.main}...${tip}`, '--diff-filter=d'));
  if (marked.length) refuse(`ship: ${into} holds conflict markers in ${marked.join(', ')}. Nothing shipped`);
  const code = toRead(ctx, `refs/heads/${ctx.main}...${tip}`);
  if (o.noTestReceipt && !o.testReceipt) {
    if (code.length) refuse(`ship: --no-test-receipt is for documents only; this batch changes files that must be read (${code.slice(0, 3).join(', ')}), so --test-receipt is required`);
  } else {
    if (!o.testReceipt) refuse(`ship: --test-receipt <verdict.json> is required: a test run of the batch tip ${short(tip)} showing nothing newly failing`);
    try { tested = checkTests(o.testReceipt, tip, (c) => ctx.git('merge-base', '--is-ancestor', c, ctx.main).ok); } catch (e) { if (e instanceof Refusal) refuse(`ship: ${e.message}`); throw e; }
  }
  const now = tipOf(ctx, ctx.main);
  if (!ctx.git('merge-base', '--is-ancestor', now, tip).ok) refuse(`ship: ${ctx.main} moved on; it is not an ancestor of ${into}. Nothing shipped`);
  refuseElsewhere(ctx, 'ship', into, tip, [ctx.main, ...followers(ctx)], o.push ?? ctx.sharedRemote); // of the exact tip, whatever its rows say
  // Everything the local lines need is checked before the push, so that a refusal has moved nothing anywhere.
  const moveOf = (name) => {
    if (!heads(ctx).includes(name)) refuse(`ship: no branch ${name} here, and it moves with ${ctx.main}; fetch it first. Nothing shipped`);
    const stray = name === ctx.main ? null : strayed(ctx, name, tip);
    if (stray) refuse(`ship: ${stray}. Nothing shipped`);
    const old = tipOf(ctx, name);
    const wt = worktrees(ctx.cwd).find((w) => w.branch === name);
    if (old === tip) return { name, old, to: tip, wt };
    if (wt && ctx.gitAt(wt.path)('status', '--porcelain', '--untracked-files=no').out) refuse(`ship: the ${name} worktree ${wt.path} is dirty (tracked changes)`);
    const files = wt ? inTheWay(ctx, wt.path, `${old}..${tip}`, old) : [];
    if (files.length) refuse(`ship: untracked files in the ${name} worktree ${wt.path} are in the way of the fast-forward: ${files.join(', ')}. Nothing pushed, nothing shipped`);
    return { name, old, to: tip, wt };
  };
  // The first batch's branch goes along, here as on the server. An open batch under that name is of before its names went X, X-next, X-next-2.
  const home = homeOf(ctx);
  const old = sig.batches.find((x) => x.branch === home && x.branch !== into);
  if (old?.items.length) refuse(`ship: ${home} is an open batch (${old.items.join(', ')}), and it moves with ${ctx.main}; take those out, ship, and join them again: they get a batch of their own. Nothing shipped`);
  if (old) sig.batches = sig.batches.filter((x) => x !== old);
  const moves = [...new Set([ctx.main, ...followers(ctx), home])].map(moveOf);
  const pushed = moves.map((move) => move.name);
  const was = begun?.was ?? now;
  if (!begun) { sig.shipping = { into, tip, was, items: joined.map((b) => b.branch), push: o.push ?? null, at: isoNow(ctx), by: o.as ?? o.by }; saveSignal(ctx, sig); }
  const nothing = () => { delete sig.shipping; saveSignal(ctx, sig); };
  // The remote goes first: a push it refuses (it moved on) leaves this machine unchanged too.
  if (o.push) {
    const p = pushWithIntent(ctx, o.push, 'ship', o.as ?? o.by ?? 'branch tool', pushed.map((name) => [name, tip]));
    const there = p.ok ? null : remoteSha(ctx, o.push, ctx.main);
    const landed = p.ok || there === tip; // the answer was lost, the push was not
    if (!landed && there !== null) nothing();
    if (there && !ctx.git('merge-base', '--is-ancestor', there, tip).ok) refuse(`ship: ${o.push} refused the push because its ${ctx.main} has moved since (now ${short(there)}); nothing moved. Fetch, fast-forward ${ctx.main}, merge it into ${into}, then build and test again`);
    if (!landed) refuse(`ship: ${o.push} refused the push of ${pushed.join(' and ')}; ${there === null ? `and it cannot be read now: give the same ship again` : 'nothing moved'}: \n${p.err}`);
  }
  try {
    moveHere(ctx, 'ship', moves);
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    if (!o.push && !begun) { nothing(); refuse(`${e.message}; nothing shipped`); }
    row(ctx, 'ship-failed', null, { reason: e.message, pushed: o.push, tip, was, by: o.as ?? o.by });
    refuse(`${e.message}. ${o.push} ${pushed.join(' and ')} ALREADY moved to ${short(tip)}; local ${ctx.main} is still ${short(tipOf(ctx, ctx.main))}. Recorded as ship-failed; put right what is named here and give the same ship again: it finishes the move`);
  }
  const shippedRow = (name) => ctx.ledger.read().findLast((r) => r.verb === 'ship' && r.branch === name);
  const rows = joined.map((b) => (b.last.state === 'shipped' ? shippedRow(b.branch) : row(ctx, 'ship', b.branch, { owner: b.last.owner, state: 'shipped', into, tip: b.last.tip, verdict: verdicts.get(b.branch), needsPrepare: b.last.migrations ?? [], testReceipt: o.noTestReceipt ? null : path.resolve(o.testReceipt), noTestReceipt: o.noTestReceipt ?? null, compileReceipt: o.compile ? path.resolve(o.compile) : null, testReceiptSha256: tested?.fileSha256 ?? null, compileReceiptSha256: compiled?.fileSha256 ?? null, pushed: o.push ?? null, note: o.note ?? null, by: o.as ?? o.by })));
  // The shipped batch is done; the other one, if any, is now the open batch and the colour follows the state.
  sig.batches = sig.batches.filter((x) => x.branch !== into);
  delete sig.shipping;
  for (const b of joined) delete sig.ready[b.branch];
  freezeDue(ctx, sig);
  saveSignal(ctx, sig);
  const files = [...new Set(rows.flatMap((r) => r.needsPrepare))];
  // Main has moved, so a close problem is reported, never undone or refused: the branch stays and status flags it merged-not-closed.
  const closed = [];
  const closeErrors = [];
  // The command line closes after it has let go of the ledger's lock: a folder walk can take longer than others wait.
  if (ctx.later) ctx.later.push(...joined.map((b) => ({ name: b.branch, tip: b.last.tip, noClose: Boolean(o.noClose) })));
  if (!o.noClose && !ctx.later) for (const b of joined) {
    if (heads(ctx).includes(b.branch) && tipOf(ctx, b.branch) !== b.last.tip) { closeErrors.push(`${b.branch}: it has moved since it was joined; its newer work is not shipped`); continue; }
    try { close(ctx, b.branch, { bundleDir: o.bundleDir, remote: o.remote, by: o.by }); closed.push(b.branch); } catch (e) { if (!(e instanceof Refusal)) throw e; closeErrors.push(`${b.branch}: ${e.message}`); }
  }
  // --no-close keeps the branches; their work is in main all the same, so their folders are released.
  if (o.noClose && ctx.release && ctx.removeFolders && !ctx.later) for (const b of joined) {
    const wt = worktrees(ctx.cwd).find((w) => w.branch === b.branch);
    if (wt && tipOf(ctx, b.branch) === b.last.tip) ctx.release.folder(wt.path);
  }
  return { tip, rows, colour: sig.colour, hint: files.length ? migrationHint(files) : null, closed, closeErrors };
}

const JOIN_SUBJECT = /^Join ([\w.-]+(?:\/[\w.-]+)+)/;

/** Records joins already made on `--line` by plain `git merge`, from the merge commits themselves. Nothing is inferred: who read comes from the
 *  merge subject (else none), there is no receipt and no skill record, the row's time is now and the join's time is the merge commit's.
 *  A merge already in the remote's main is recorded shipped; the rest are joined and enter the line's batch, so the cap and ship apply to them. */
export function record(ctx, o) {
  const writers = o.transcripts ? transcriptsIn(o.transcripts) : [];
  /** Skills of the sessions that committed these subjects; 'not shown' when no transcript can be tied to them. */
  const skillsFrom = (subjects) => {
    const by = writersOf(writers, subjects);
    return by.length
      ? { skills: [...new Set(by.flatMap((t) => t.before))], skillsFrom: 'read from the transcript', records: by.map((t) => t.file), tokens: tokensOf(by) }
      : { skills: null, skillsFrom: 'not shown', records: [] };
  };
  const subjectsOf = (...range) => ctx.git('log', '--no-merges', '--format=%s', ...range).out.split(/\r?\n/).filter(Boolean);
  const absent = 'none was taken at the time';
  for (const k of ['line', 'since', 'remote']) if (!o[k]) refuse(`record: --${k} is required`);
  const sig = loadSignal(ctx);
  requireOwner(sig, o.as, 'record');
  if (!heads(ctx).includes(o.line)) refuse(`record: no branch ${o.line}`);
  const mainSha = remoteSha(ctx, o.remote, ctx.main);
  if (!mainSha || !ctx.git('cat-file', '-e', `${mainSha}^{commit}`).ok) refuse(`record: cannot read ${o.remote}'s ${ctx.main} (fetch it first)`);
  const log = ctx.git('log', '--first-parent', '--merges', '--reverse', '--format=%H%x09%P%x09%cI%x09%s', `${o.since}..refs/heads/${o.line}`);
  if (!log.ok) refuse(`record: cannot read ${o.since}..${o.line}: ${log.err.split(/\r?\n/)[0]}`);
  const unmatched = [];
  const merges = [];
  for (const l of log.out.split(/\r?\n/).filter(Boolean)) {
    const [commit, parents, joinedAt, subject] = l.split('\t');
    const name = JOIN_SUBJECT.exec(subject)?.[1];
    const [p1, p2, more] = parents.split(' ');
    if (!name || more || lineNames(ctx).has(name) || name === o.line) unmatched.push(`${short(commit)} ${subject}`);
    else merges.push({ name, commit, p1, p2, joinedAt, subject });
  }
  const before = ctx.ledger.read();
  const d = derive(before);
  const local = new Set(heads(ctx));
  const moved = new Set(merges.map((m) => m.name).filter((n) => local.has(n) && !ctx.git('merge-base', '--is-ancestor', `refs/heads/${n}`, `refs/heads/${o.line}`).ok));
  const rows = [];
  for (const m of merges) {
    if (before.some((r) => r.mergeCommit === m.commit)) continue;
    const range = `${m.p1}...${m.p2}`;
    const read = readFromSubject(m.subject);
    const hand = handEdited(ctx, m.commit);
    const shipped = ctx.git('merge-base', '--is-ancestor', m.commit, mainSha).ok;
    rows.push({
      branch: m.name, owner: d.get(m.name)?.last.owner ?? null, state: shipped ? 'shipped' : 'joined', into: o.line, tip: m.p2, mergeCommit: m.commit, joinedAt: m.joinedAt,
      afterTheFact: true, reason: `adopted after the fact, joined by plain git at ${short(m.commit)}`, subject: m.subject,
      shippedHow: shipped ? `plain git push, not by ship; ${o.remote} ${ctx.main} was ${mainSha} when recorded` : null,
      readBy: read.readBy, readLines: read.lines,
      readFiles: toRead(ctx, range), laterNotJoined: moved.has(m.name), migrations: changedFiles(ctx, range, '--diff-filter=A').filter(isMigration),
      handEdited: hand, handMerges: hand.length ? [m.commit] : [], ...skillsFrom(subjectsOf(`${m.p1}..${m.p2}`)), receipt: null, testReceipt: null, noRecord: absent, noReceipt: absent, by: o.as,
    });
  }
  if (o.direct && !d.has(o.direct)) {
    if (!local.has(o.direct) || !ctx.git('merge-base', '--is-ancestor', `refs/heads/${o.direct}`, `refs/heads/${o.line}`).ok) refuse(`record: --direct ${o.direct} must be a local branch on ${o.line}`);
    const range = [`refs/heads/${o.direct}`, `^${mainSha}`, `^${o.since}`];
    const commits = ctx.git('rev-list', '--first-parent', '--no-merges', ...range).out.split(/\r?\n/).filter(Boolean);
    if (!commits.length) refuse(`record: ${o.direct} holds no commit made straight on ${o.line} that is not already in main`);
    const files = (of) => [...new Set(commits.flatMap((c) => of(`${c}^...${c}`)))];
    rows.push({
      branch: o.direct, owner: o.as, state: 'joined', into: o.line, tip: tipOf(ctx, o.direct), mergeCommit: null, joinedAt: new Date(ctx.now()).toISOString(),
      afterTheFact: true, reason: `adopted after the fact, ${commits.length} commit(s) made straight on ${o.line}`, subject: null, commits, shippedHow: null,
      readBy: null, readLines: false, readFiles: files((r) => toRead(ctx, r)), migrations: files((r) => changedFiles(ctx, r, '--diff-filter=A').filter(isMigration)),
      handEdited: [], handMerges: [], ...skillsFrom(ctx.git('log', '--no-walk', '--format=%s', ...commits).out.split(/\r?\n/)), receipt: null, testReceipt: null, noRecord: absent, noReceipt: absent, by: o.as,
    });
  }
  for (const r of rows.filter((x) => x.state === 'joined')) refuseElsewhere(ctx, 'record', r.branch, r.tip, [ctx.main, ...followers(ctx)], o.remote ?? ctx.sharedRemote);
  const out = { rows, unmatched, moved: [...moved], mainSha };
  if (o.dryRun) return out;
  const waiting = rows.filter((r) => r.state === 'joined');
  if (waiting.length) {
    let batch = sig.batches.find((x) => x.branch === o.line);
    if (!batch) {
      if (sig.batches.length >= 2) refuse('record: two batches are already open; ship one first. Nothing recorded');
      batch = { branch: o.line, items: [], openedAt: new Date(waiting[0].joinedAt).toISOString(), frozen: false };
      sig.batches.push(batch);
    }
    batch.items = [...new Set([...batch.items, ...waiting.map((r) => r.branch)])];
  }
  for (const r of rows) row(ctx, 'record', r.branch, r);
  freezeDue(ctx, sig);
  saveSignal(ctx, sig);
  if (o.push) pushLine(ctx, o, 'record', o.line, tipOf(ctx, o.line));
  return out;
}

/** The merge owner records that the plain-git joins a branch still owes have been read line by line. */
export function read(ctx, name, o) {
  if (!name) refuse('read: a branch name is required');
  if (!o.readBy) refuse('read: --read-by <name> is required');
  if (!o.readLines) refuse('read: --read-lines is required (it says the files were read line by line)');
  requireOwner(loadSignal(ctx), o.as, 'read');
  const rows = ctx.ledger.read();
  const b = derive(rows).get(name);
  const owed = [...new Set(rows.filter((r) => r.branch === name && r.into).map((r) => r.into))].flatMap((into) => debts(rows, into).get(name) ?? []);
  if (!owed.length) refuse(`read: ${name} owes no read for a plain-git join waiting to ship`);
  const { at, verb, by, ...kept } = b.last;
  const handMerges = owed.flatMap((r) => r.handMerges);
  return row(ctx, 'read', name, { ...kept, readBy: o.readBy, readLines: true, readMerges: debtKeys(owed), handMerges, handReadBy: handMerges.length ? o.readBy : null, by: o.as });
}

/** What a ship leaves for after the lock: each shipped branch is closed, its folder first and outside the lock. */
function endShipped(ctx, later, o) {
  const closed = [];
  const errors = [];
  for (const b of later) {
    if (b.noClose) {
      const wt = ctx.release && ctx.removeFolders && worktrees(ctx.cwd).find((w) => w.branch === b.name);
      if (wt && tipOf(ctx, b.name) === b.tip) ctx.release.folder(wt.path);
      continue;
    }
    try {
      if (heads(ctx).includes(b.name) && tipOf(ctx, b.name) !== b.tip) { errors.push(`${b.name}: it has moved since it was joined; its newer work is not shipped`); continue; }
      dropFolder(ctx, b.name);
      ctx.ledger.locked(() => close(ctx, b.name, { tip: b.tip, bundleDir: o.bundleDir, remote: o.remote, by: o.by }));
      closed.push(b.name);
    } catch (e) { if (!(e instanceof Refusal)) throw e; errors.push(`${b.name}: ${e.message}`); }
  }
  return { closed, errors };
}

const camel = (flag) => flag.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase());

export function parse(argv) {
  const pos = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) pos.push(argv[i]);
    else if (BOOLEAN.has(argv[i])) o[camel(argv[i])] = true;
    else if (argv[i] === '--record') (o.record ??= []).push(argv[++i]); // one per writer
    else o[camel(argv[i])] = argv[++i];
  }
  return { verb: pos[0], name: pos[1], o };
}

/** What `signal` shows of every line: main's, then each standing line's own. */
function signalsOf(ctx) {
  const v = signalView(ctx);
  if (!ctx.line && ownLines(ctx).length) v.lines = Object.fromEntries(ownLines(ctx).map((name) => { const { colour, batches, red } = signalView(onLine(ctx, name)); return [name, { colour, batches, red }]; }));
  return v;
}

export function main(argv, { cwd = process.cwd(), env = process.env, now = Date.now, release } = {}) {
  const { verb, name, o } = parse(argv);
  if (o.dryRun && verb !== 'record') { console.error(`branch.mjs: ${verb} has no --dry-run; it would act for real. Nothing was done.`); return 2; }
  if (o.forwarded) { console.error('branch.mjs: --forwarded is not an option: only the forward command brings a line\'s work in without the gate. Nothing was done.'); return 2; }
  // The project's own ledger exists only where the project switched the commands on. A call that names its ledger
  // (--ledger, --ledger-ssh, FACTORY_BRANCH_LEDGER) is a trial or another machine's, and runs on what it names.
  if (!o.ledger && !o.ledgerSsh && !env.FACTORY_BRANCH_LEDGER && !switchedOn(cwd) && !(verb === 'lock' && ['status', 'remove'].includes(name))) {
    console.error(`branch.mjs: ${NOT_SWITCHED_ON} Nothing was read or written.`);
    return 2;
  }
  const git = gitIn(cwd);
  const S = branchSettings(cwd);
  let ctx = { git, gitAt: gitIn, ledger: null, now, cwd, main: o.main ?? S.mainBranch, mainMaxAgeHours: S.mainMaxAgeHours,
    sharedRemote: S.sharedRemote, bundleDir: S.bundleDir, cap: S.cap, repairsPerBatch: S.repairsPerBatch, lines: S.lines, linePatterns: S.linePatterns, plainText: S.plainText };
  try {
    const file = o.ledgerSsh ? null : path.resolve(cwd, o.ledger ?? env.FACTORY_BRANCH_LEDGER ?? S.ledger);
    const store = (suffix = '') => file ? fileLedger(file + suffix) : sshLedger(o.ledgerSsh + suffix, undefined, { atomicState: Boolean(suffix) });
    ctx.file = file;
    if (o.main && o.main !== S.mainBranch && (!file || sameFile(file, S.ledger))) refuse(`${verb}: --main ${o.main} is refused on the project's own ledger: its main is ${S.mainBranch}. Nothing was done`);
    ctx.settingsFile = S.settingsFile;
    ctx.ledger = store();
    if (verb === 'lock') {
      return lockCommand(ctx, name, o);
    }
    if (o.push || o.remote) ctx.intents = store('.intents');
    if (MUTATING.has(verb)) {
      const index = store('.line-index');
      const { append, writeState } = ctx.ledger;
      ctx.ledger.append = (record) => { indexLines(index, record.into, record.line); append(record); };
      ctx.ledger.writeState = (signal) => { indexLines(index, ...signal.batches.map((b) => b.branch)); writeState(signal); };
    }
    ctx.tracker = trackerEnv(env, file, S, cwd);
    const own = Boolean(file) && sameFile(file, S.ledger); // the project's own ledger, not a trial's
        ctx.env = env;
    ctx.workRoot = env.FACTORY_WORK_ROOT ?? (own ? S.workRoot : null);
    // Work folders are cleaned up only where a disk settings file is named.
    const settings = env.FACTORY_DISK_SETTINGS ?? (own ? S.diskSettings : null);
    ctx.release = release ?? (settings ? folderRelease(settings, { by: `branch.mjs ${verb}${o.as || o.by ? ` (${o.as ?? o.by})` : ''}` }) : null);
    if (verb !== 'lock') ctx = onLine(ctx, lineFor(ctx, verb, name, o));
    const guard = (fn) => (MUTATING.has(verb) && ctx.ledger.locked ? ctx.ledger.locked(fn) : fn()); // decide and write inside one lock, from state read inside it
    if (verb === 'open' && o.reason && o.owner && o.tests) {
      ctx.folder = workFolder(ctx, name, o);
      ctx.folder.prepare(baseFor(ctx, o).at); // before the lock: a checkout takes longer than others wait
    }
    ctx.removeFolders = S.removeFolders;
    ctx.later = [];
    const after = []; // run once the lock is let go
    if (verb === 'close' && name && heads(ctx).includes(name)) { o.tip = tipOf(ctx, name); dropFolder(ctx, name); }
    const code = guard(() => {
    if (verb === 'open') open(ctx, name, o);
    else if (verb === 'join') { const r = join(ctx, name, o); console.log(`join ${name}: merged into ${r.into}\nskills: ${r.skillsShown}${r.skillsChecked ? `; checked by ${r.readBy}: ${r.skillsChecked}` : ''}`);
      after.push(() => { const joined = ctx.release && worktrees(ctx.cwd).find((w) => w.branch === name);
        if (joined) ctx.release.builds(joined.path); });
      return 0; }
    else if (verb === 'record') {
      const r = record(ctx, o);
      for (const x of r.rows) console.log(`${x.state} | ${x.branch} | ${short(x.mergeCommit)} | ${x.joinedAt} | read ${x.readBy ? (x.readLines ? 'line by line' : 'yes') : 'NOT STATED'}${x.readFiles.length && !x.readLines ? ` | ${x.state === 'joined' ? 'needs a line read' : 'ON MAIN with no line read stated'}: ${x.readFiles.join(', ')}` : ''} | skills ${x.skills ? `${x.skills.join('+') || 'none before the first edit'} (read from the transcript)` : 'not shown'}${x.handEdited.length ? ` | CHANGED BY HAND IN THE MERGE: ${x.handEdited.join(', ')}` : ''}`);
      for (const u of r.unmatched) console.log(`not a named join, left out: ${u}`);
      for (const n of r.moved) console.log(`${n} moved after it was joined: its later commits are NOT joined`);
      console.log(`record${o.dryRun ? ' (dry run, nothing written)' : ''}: ${r.rows.filter((x) => x.state === 'shipped').length} shipped, ${r.rows.filter((x) => x.state === 'joined').length} joined and waiting`);
      return 0;
    } else if (verb === 'proof') { console.log(lineProof(ctx, name, o)); return 0; }
    else if (verb === 'read') read(ctx, name, o);
    else if (verb === 'takeout') takeout(ctx, name, o);
    else if (verb === 'forward') { const r = forward(ctx, o); console.log(`forward: ${r.forwarded} ${short(r.tip)} merged into ${r.into} as ${r.name}; it ships with that batch`); return 0; }
    else if (verb === 'ship') { const r = ship(ctx, o); after.push(() => { const ended = endShipped(ctx, ctx.later, o);
      console.log(`ship: ${ctx.main} is now ${r.tip}; shipped ${r.rows.map((x) => x.branch).join(', ')}; closed ${ended.closed.join(', ') || 'none'}`); if (r.hint) console.log(r.hint); for (const e of ended.errors) console.error(`not closed, close it by hand: ${e}`); }); return 0; }
    else if (verb === 'ready') { const r = ready(ctx, name, o); console.log(`ready ${name}: compile receipt for ${short(r.tip)} accepted`); ctx.release?.trim(); return 0; }
    else if (verb === 'owner') { owner(ctx, name, o); console.log(`owner: merge owner is ${name}`); return 0; }
    else if (verb === 'red') { const r = red(ctx, o); console.log(`red: the line is RED (${r.reason})`); return 0; }
    else if (verb === 'clear') { const r = clear(ctx, o); console.log(`clear: the line is ${colourOf(loadSignal(ctx)).toUpperCase()} again; fix ${short(r.fix)}`); return 0; }
    else if (verb === 'signal') { const v = signalsOf(ctx); if (o.json) console.log(JSON.stringify(v, null, 2)); else for (const l of signalLines(v)) console.log(l); return v.colour === 'red' ? 1 : 0; }
    else if (verb === 'adopt') adopt(ctx, name, o);
    else if (verb === 'close') close(ctx, name, o);
    else if (verb === 'status') {
      const { branches: list, uncheckedBranches } = statusReport(ctx, o);
      if (o.json) console.log(JSON.stringify(list, null, 2)); else for (const l of statusLines(list)) console.log(l);
      const flagged = list.filter((e) => e.flags.length);
      if (!o.json) console.log(`${list.length} branches, ${flagged.length} flagged`);
      if (uncheckedBranches !== undefined) {
        const message = `Unregistered line scan: ${uncheckedBranches} eligible branch tips were not looked at`;
        if (o.json) console.error(message); else console.log(message);
      }
      return flagged.length ? 1 : 0;
    } else { console.error('usage: branch.mjs open|adopt|ready|join|forward|record|read|proof|takeout|ship|status|close|signal|owner|red|clear ...'); return 2; }
    console.log(`${verb} ${name}: done`);
    return 0;
    });
    for (const run of after) run();
    return code;
  } catch (e) {
    ctx.folder?.takeBack(); // a refusal before the branch was made leaves no folder either
    if (!(e instanceof Refusal)) throw e;
    console.error(e.message);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
