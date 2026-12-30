// Shared fixtures for the tracker tests (not a test itself): tracker.test.mjs, tracker-cli.test.mjs and
// tracker-holds.test.mjs import this file. Temporary SQLite and receipt files only.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDiary, openDiary, trackerHistory } from './tracker-store.mjs';
import { createActorRegistry, readTracker, trackerWriter } from './tracker.mjs';

export const TIP_A = 'a'.repeat(40); // the sealed and approved tip
export const TIP_B = 'b'.repeat(40);
export const TIP_C = 'c'.repeat(40);
export const BASE = 'd'.repeat(40);
export const JOIN_TIP = 'e'.repeat(40);
export const BATCH_TIP = 'f'.repeat(40);

const bind = (tool, actor) => ({ transport: 'local', principal: `principal-${actor}`, tool, actor });
export const BINDINGS = [
  bind('register', 'registrar-a'), bind('architecture', 'architect-a'), bind('design-gate', 'design-reviewer-a'),
  bind('planner', 'planner-a'), bind('sealer', 'sealer-a'), bind('sealer', 'dual-a'),
  bind('verify-approve', 'verifier-a'), bind('verify-approve', 'dual-a'),
  bind('pc-submit', 'builder-a'), bind('branch-ready', 'builder-a'),
  bind('branch-join', 'reader-a'), bind('branch-join', 'builder-a'), bind('branch-ship', 'shipper-a'),
  bind('adopt', 'adopter-a'), bind('branch-ledger', 'ledger-a'),
  bind('branch-signal', 'owner-a'), bind('merge-owner', 'owner-a'),
  bind('branch-signal', 'impostor-a'), bind('merge-owner', 'impostor-a'),
  bind('auditor', 'auditor-a'), bind('auditor', 'builder-a'), bind('auditor', 'sealer-a'),
  bind('pc-submit', 'dual-a'), bind('branch-ready', 'dual-a'),
  bind('pc-submit', 'sealer-a'), bind('branch-ready', 'sealer-a'),
  bind('pc-submit', 'verifier-a'), bind('branch-ready', 'verifier-a'),
];
export const DEFAULT_ACTOR = {
  register: 'registrar-a', architecture: 'architect-a', 'design-gate': 'design-reviewer-a', planner: 'planner-a',
  sealer: 'sealer-a', 'verify-approve': 'verifier-a', 'pc-submit': 'builder-a', 'branch-ready': 'builder-a',
  'branch-join': 'reader-a', 'branch-ship': 'shipper-a', adopt: 'adopter-a', 'branch-ledger': 'ledger-a',
  'branch-signal': 'owner-a', 'merge-owner': 'owner-a', auditor: 'auditor-a',
};
export const STAGE_TOOL = {
  picked: 'planner', sealed: 'sealer', approved: 'verify-approve', building: 'pc-submit',
  ready: 'branch-ready', joined: 'branch-join', shipped: 'branch-ship',
};
export const PATH = {
  cut: ['picked', 'sealed', 'approved', 'building', 'ready', 'joined', 'shipped'],
  fix: ['picked', 'sealed', 'approved', 'building', 'ready', 'joined', 'shipped'],
  'test-change': ['picked', 'sealed', 'approved', 'ready', 'joined', 'shipped'],
  tooling: ['picked', 'ready', 'joined', 'shipped'],
};
export const CUT = PATH.cut;
export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function lab(t, { bindings = BINDINGS, defaults = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tracker-test-'));
  const dbFile = join(dir, 'registry.sqlite');
  const db = openDiary(dbFile);
  const actors = createActorRegistry(bindings);
  const who = { ...DEFAULT_ACTOR, ...defaults };
  let counter = 0;
  let tips = 0;
  let seeded = false;
  t.after(() => {
    try { closeDiary(db); } catch { /* already closed */ }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  const L = {
    dir, db, dbFile, actors, bindings, who,
    // A real receipt file with the right hash; `extra` adds the stage's own fields.
    rc(extra = {}) {
      const file = join(dir, `receipt-${++counter}.txt`);
      const bytes = `receipt number ${counter}\n`;
      writeFileSync(file, bytes);
      return { artifact: sha(bytes), file, ...extra };
    },
    // A fresh, valid tip that is not one of the named tips: what a new build commit looks like.
    nextTip: () => (0x1000 + ++tips).toString(16).padStart(40, '9'),
    run(tool, action, actor = who[tool]) {
      const identity = { transport: 'local', principal: `principal-${actor}`, tool };
      return trackerWriter(db, (a) => action(a, actor), { actors, identity });
    },
    state: () => readTracker(db),
    item: (id) => readTracker(db).items.get(id),
    rows: () => trackerHistory(db).length,
    design() {
      if (seeded) return;
      seeded = true;
      L.run('register', (a, me) => a.subject('register', me, { id: 'req-1', stage: 'requirement', receipt: L.rc() }));
      L.run('architecture', (a, me) => a.subject('architecture', me,
        { id: 'arch-1', stage: 'architecture', parent: 'req-1', receipt: L.rc() }));
      L.run('design-gate', (a, me) => a.subject('design-gate', me, { id: 'design-1', stage: 'design-gated',
        parent: 'arch-1', receipt: L.rc({ verdict: 'PASS', reviewer: me, author: 'architect-a' }) }));
    },
  };
  return L;
}

// The ready receipt of a finished build: it names the approved tip and the build tip, and the calling tool
// measured that the first is an ancestor of the second and that the sealed files are unchanged.
export function readyReceipt(L, approvedTip, buildTip, extra = {}) {
  return L.rc({ exitCode: 0, tip: buildTip, approvedTip, buildTip, ancestorOfApproved: true,
    sealedFilesUnchanged: true, ...extra });
}

export function receiptFor(L, stage, me, current, tip) {
  switch (stage) {
    case 'sealed': return L.rc({ author: me });
    case 'approved': return L.rc({ verdict: 'APPROVED', reviewer: me, author: current.receipts.sealed.author,
      failFirst: { verdict: 'PASS', tip, base: BASE, ...L.rc() } });
    case 'ready': return readyReceipt(L, current?.tip, tip);
    case 'joined': return L.rc({ integrationTip: JOIN_TIP, reader: me, batch: 'batch-1' });
    case 'shipped': return L.rc({ batchTip: BATCH_TIP, testTip: BATCH_TIP, verdict: 'PASS' });
    default: return L.rc();
  }
}

export function pick(L, id, { kind = 'cut', tip = TIP_A, receipt, details = {} } = {}) {
  L.design();
  const linked = kind !== 'tooling';
  return L.run('planner', (a, me) => a.move('planner', me, {
    ref: id, expectedStage: null, expectedTip: null, stage: 'picked', tip, receipt: receipt ?? L.rc(),
    details: { kind, owner: me, branch: `item/${id}`, criteria: linked ? ['REQ-000001-01'] : [],
      designs: linked ? ['design-1'] : [], ...details },
  }));
}

// The tip a stage normally carries: sealed, approved and building the sealed tip; ready the new build tip of a
// cut or fix (the same tip for kinds that build nothing); joined and shipped the exact ready tip.
function defaultTip(L, stage, current) {
  if (stage === 'ready') return ['cut', 'fix'].includes(current?.kind) ? L.nextTip() : TIP_A;
  if (stage === 'joined' || stage === 'shipped') return current?.tip ?? TIP_A;
  return TIP_A;
}

// The event a tool would send for one move, as plain JSON.
export function eventFor(L, id, stage, o = {}) {
  const current = L.item(id);
  const tool = STAGE_TOOL[stage];
  const tip = 'tip' in o ? o.tip : defaultTip(L, stage, current);
  const me = o.actor ?? L.who[tool];
  return {
    eventId: o.eventId ?? `evt-${id}-${stage}`, tool, ref: id,
    expectedStage: 'expectedStage' in o ? o.expectedStage : current?.stage ?? null,
    expectedTip: 'expectedTip' in o ? o.expectedTip : current?.tip ?? null,
    stage, tip, details: {},
    receipt: o.receipt ?? receiptFor(L, stage, me, current, tip),
  };
}

// One move by the stage's own tool. Overrides: tip, expectedStage, expectedTip, receipt, actor, eventId.
export function step(L, id, stage, o = {}) {
  const e = eventFor(L, id, stage, o);
  return L.run(e.tool, (a, me) => a.move(e.tool, me, { ...e, eventId: o.eventId }), o.actor);
}

export function make(L, id, upTo, kind = 'cut') {
  pick(L, id, { kind });
  for (const stage of PATH[kind].slice(1, PATH[kind].indexOf(upTo) + 1)) step(L, id, stage);
}

// A refusal is a decision: an Error, never a coding fault, optionally with a reason.
export function refused(fn, pattern) {
  let error;
  try { fn(); } catch (caught) { error = caught; }
  assert.ok(error, 'the tracker accepted a change that it must refuse');
  assert.ok(!(error instanceof TypeError || error instanceof ReferenceError || error instanceof SyntaxError),
    `a coding fault, not a refusal: ${error.message}`);
  if (pattern) assert.match(error.message, pattern);
}

// A refusal also leaves the registry untouched.
export function refusedClean(L, fn, pattern) {
  const before = L.rows();
  refused(fn, pattern);
  assert.equal(L.rows(), before, 'a refused change must add no event row');
}

export function call(a, name, ...args) {
  assert.equal(typeof a[name], 'function', `writer.${name} is missing (see "Contract for the builder")`);
  return a[name](...args);
}

// Role bindings for the hold tool, and the CLI harness shared by the CLI tests.
const holdBinding = (actor, role) => ({ transport: 'local', principal: `principal-${actor}`, tool: 'hold', actor, role });
export const ROLE_BINDINGS = [...BINDINGS, holdBinding('pm-a', 'pm'), holdBinding('pm-b', 'pm'),
  holdBinding('owner-b', 'owner'), holdBinding('builder-a', 'builder')];
export const CLI_PATH = fileURLToPath(new URL('./tracker-cli.mjs', import.meta.url));
const ENV_KEYS = ['TRACKER_DB', 'TRACKER_SPOOL', 'TRACKER_FLAG', 'TRACKER_ACTORS', 'TRACKER_PRINCIPAL'];

// A lab plus a way to run tracker-cli.mjs as a child process with every path in the environment.
// cli(args, o): o.tool picks the principal, o.principal overrides it, o.env sets variables, o.omit removes some,
// o.down points the registry at a missing directory, o.script runs another path to the CLI, o.cwd the folder.
export function cliLab(t, { bindings = ROLE_BINDINGS, defaults = { hold: 'pm-a' } } = {}) {
  const L = lab(t, { bindings, defaults });
  const paths = { db: L.dbFile, spool: join(L.dir, 'spool.jsonl'), flag: join(L.dir, 'enforce.flag'),
    actors: join(L.dir, 'actors.json'), down: join(L.dir, 'no-such-dir', 'registry.sqlite') };
  writeFileSync(paths.actors, JSON.stringify(L.bindings));
  const environment = (o = {}) => {
    const env = { ...process.env };
    for (const key of ENV_KEYS) delete env[key];
    Object.assign(env, { TRACKER_DB: o.down ? paths.down : paths.db, TRACKER_SPOOL: paths.spool, TRACKER_FLAG: paths.flag,
      TRACKER_ACTORS: paths.actors, TRACKER_PRINCIPAL: o.principal ?? `principal-${L.who[o.tool ?? 'planner']}`, ...o.env });
    for (const key of o.omit ?? []) delete env[key];
    return env;
  };
  const cli = (args, o = {}) => {
    assert.ok(existsSync(CLI_PATH), 'tracker-cli.mjs does not exist yet: the CLI is the missing piece');
    const run = spawnSync(process.execPath, [o.script ?? CLI_PATH, ...args],
      { encoding: 'utf8', timeout: 30000, env: environment(o), cwd: o.cwd });
    assert.equal(run.error, undefined, `the CLI did not start: ${run.error?.message}`);
    return run;
  };
  // The same run, left going: resolves with { status, stdout, stderr } when the child ends.
  cli.start = (args, o = {}) => new Promise((done) => {
    const child = spawn(process.execPath, [o.script ?? CLI_PATH, ...args], { env: environment(o), cwd: o.cwd });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => done({ status, stdout, stderr }));
  });
  const eventFile = (event, name = event.eventId) => {
    const file = join(L.dir, `${name}.json`);
    writeFileSync(file, JSON.stringify(event));
    return file;
  };
  const spooled = () => existsSync(paths.spool)
    ? readFileSync(paths.spool, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  const enforce = () => writeFileSync(paths.flag, 'ON\n');
  return { L, paths, cli, eventFile, spooled, enforce, environment };
}

/** A throw-away project whose own store is where the settings put it: what an override must never reach. */
export function projectStore(t) {
  const repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'project-')));
  t.after(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  spawnSync('git', ['init', '-q', '-b', 'main', repo]);
  // A project has a store of its own only once it has switched the tracker on.
  mkdirSync(join(repo, 'factory'));
  writeFileSync(join(repo, 'factory', 'harness.json'), '{"branches":{}}\n');
  const db = join(repo, '.git', 'factory', 'tracker', 'tracker.db');
  return { repo, db, env: { FACTORY_REPO: repo } };
}

/** The same file under other spellings. */
export const spellings = (file) => {
  const slashed = file.replaceAll('\\', '/');
  const last = slashed.lastIndexOf('/');
  return [slashed, `${slashed.slice(0, last)}/./${slashed.slice(last + 1)}`, `${slashed.slice(0, last)}/../tracker/${slashed.slice(last + 1)}`,
    slashed.toUpperCase(), `${slashed.slice(0, last)}//${slashed.slice(last + 1)}`, `//?/${slashed}`];
};
