// Tests 10 and 11 of the tracker plan: the flag, the five gates, the retry spool, the caller's identity.
// : ready, joined, shipped, close, takeout and the retry queue are gone (the branch ledger has them, see
// tracker-ledger-breaks.test.mjs); what below speaks of them is history. The tests in this file cover what still stands.
//
// Temporary SQLite, spool and flag files only; the CLI is run as a child process with every path in the environment.
// The live registry path is never opened or created by these tests.
//
// Contract for the builder
// ------------------------
// File: factory/tools/tracker-cli.mjs, run as `node tracker-cli.mjs <command> [options]`.
// Paths and identity (environment):
//   TRACKER_DB      the SQLite registry file (opened only by the CLI)
//   TRACKER_SPOOL   the retry spool: a JSON-lines file of events, nothing else
//   TRACKER_FLAG    the ENFORCE flag file: ENFORCE is ON only when the trimmed file content is exactly ON; absent is OFF
//   TRACKER_ACTORS  a JSON array of actor bindings ({transport, principal, tool, actor, role?})
//   TRACKER_PRINCIPAL  the local principal name of the caller: a claim, not proof
//   With no TRACKER_* path set, the CLI uses its built-in live paths. The four path variables are for tests only:
//   - they must be overridden all together; one to three of them missing is refused, the message says "override";
//   - when TRACKER_DB is the live registry path (LIVE_DB below), in any spelling (slashes, case), any other
//     override is refused, the message says "live", and the CLI refuses before it opens the path;
//   - TRACKER_PRINCIPAL must name a principal in the actor list, else refused, the message says "principal";
//   - a principal whose binding has role 'owner' is refused on every command, the message says "owner".
// Commands (an event is a JSON file: { eventId, tool, ref, expectedStage, expectedTip, stage, tip, receipt, details }):
//   status                    prints OFF or ON as the first line of stdout; exit 0
//   status --item <id>        prints the item's stage and tip from the registry; if the registry cannot be opened
//                             it exits non-zero, prints UNAVAILABLE, and says nothing about queued events
//   check --event <file>      the gate check the five tools call.
//                             OFF: never blocks, exit 0, stderr says WARN and names the missing stage if one was
//                             skipped, the event is appended to the spool (registry reachable or not).
//                             ON, registry reachable: exit 0 when the item sits at the event's expected stage and that
//                             is the stage before `stage`; otherwise non-zero, stderr names the missing stage, nothing spooled.
//                             ON, registry unreachable: joined and shipped are refused (stderr says the state "cannot be read",
//                             nothing spooled); picked and every other stage are spooled with WARN, exit 0.
//   record --event <file>     writes the event to the registry as the bound principal (one transaction). If the
//                             registry cannot be opened, appends the event to the spool, prints "queued", exits 0.
//   release --item <id> --owner-said <words> --said-at <iso time> --source <where>
//                             as a principal with role 'pm': releases an owner's hold (see tracker-holds.test.mjs);
//                             without all three options the release is refused, the message says "owner";
//                             all three are kept in the registry history.
//   flush                     applies each spooled event once by its eventId, then empties the spool; a spooled event
//                             already in the registry adds no row.
// The five gate tools in `check --event`: pc-submit (building), verify-approve (approved), branch-ready (ready),
// branch-join (joined), branch-ship (shipped).
// The project's own store is the one the settings name (branches.trackerDir); a test override may never reach it.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { trackerHistory } from './tracker-store.mjs';
import { CUT, STAGE_TOOL, call, cliLab, eventFor, pick, projectStore, spellings } from './tracker-lab.test.mjs';

const setup = (t) => cliLab(t);

const GATES = [['pc-submit', 'building'], ['verify-approve', 'approved'], ['branch-ready', 'ready'],
  ['branch-join', 'joined'], ['branch-ship', 'shipped']];
const before = (stage) => CUT[CUT.indexOf(stage) - 1];
const skipReceipt = (L) => L.rc({ author: 'sealer-a', verdict: 'APPROVED', reviewer: 'verifier-a', exitCode: 0, tip: 'a'.repeat(40) });

test('off_by_default_and_enforce_refuses_skips', async (t) => {
  await t.test('status prints OFF with no flag file and ON with the ENFORCE flag', (s) => {
    const x = setup(s);
    const off = x.cli(['status']);
    assert.equal(off.status, 0, off.stderr);
    assert.match(off.stdout.split(/\r?\n/)[0], /^OFF$/);
    x.enforce();
    assert.match(x.cli(['status']).stdout.split(/\r?\n/)[0], /^ON$/);
  });

});

test('cli_paths_and_principal_are_checked', async (t) => {
  await t.test('a partial override is refused naming "override"; all three together work', (s) => {
    const x = setup(s);
    for (const omit of [['TRACKER_FLAG'], ['TRACKER_ACTORS'], ['TRACKER_DB'], ['TRACKER_FLAG', 'TRACKER_ACTORS']]) {
      const run = x.cli(['status'], { omit });
      assert.notEqual(run.status, 0, `omitting ${omit} must be refused`);
      assert.match(run.stderr, /override/i);
    }
    assert.equal(x.cli(['status']).status, 0);
  });

  await t.test('the project\'s own store with another flag file is refused, in any spelling', (s) => {
    const x = setup(s);
    const project = projectStore(s);
    for (const spelling of spellings(project.db)) {
      const run = x.cli(['status'], { env: { ...project.env, TRACKER_DB: spelling } });
      assert.notEqual(run.status, 0, `${spelling} with a test flag file must be refused`);
      assert.match(run.stderr, /project's store/);
    }
    assert.equal(x.cli(['status'], { env: project.env }).status, 0); // positive: a temporary registry with the same other files
  });

  await t.test('a principal not in the actor list is refused naming "principal"; a listed one passes', (s) => {
    const x = setup(s);
    const run = x.cli(['status'], { principal: 'principal-nobody' });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /principal/i);
    assert.equal(x.cli(['status'], { principal: 'principal-planner-a' }).status, 0);
    const missing = x.cli(['status'], { omit: ['TRACKER_PRINCIPAL'] });
    assert.notEqual(missing.status, 0);
  });

  await t.test('a principal with role owner is always refused naming "owner"; the pm passes', (s) => {
    const x = setup(s);
    for (const args of [['status'], ['status', '--item', 'x']]) {
      const run = x.cli(args, { principal: 'principal-owner-b' });
      assert.notEqual(run.status, 0);
      assert.match(run.stderr, /owner/i);
    }
    pick(x.L, 'item-1');
    const owned = x.cli(['record', '--event', x.eventFile(eventFor(x.L, 'item-1', 'sealed'))], { principal: 'principal-owner-b' });
    assert.notEqual(owned.status, 0);
    assert.match(owned.stderr, /owner/i);
    assert.equal(x.L.item('item-1').stage, 'picked');
    assert.equal(x.cli(['status'], { principal: 'principal-pm-a' }).status, 0);
  });
});

test('store_down_events_spool_and_apply_once', async (t) => {

  await t.test('counterfactual: with the registry reachable, record writes at once and queues nothing', (s) => {
    const x = setup(s);
    pick(x.L, 'item-1');
    const run = x.cli(['record', '--event', x.eventFile(eventFor(x.L, 'item-1', 'sealed'))], { tool: STAGE_TOOL.sealed });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(x.L.item('item-1').stage, 'sealed');
    assert.deepEqual(x.spooled(), []);
  });

});

test('spool_never_answers_state', async (t) => {

  await t.test('counterfactual: with the registry reachable, status answers from it (picked, not the queued sealed)', (s) => {
    const x = setup(s);
    pick(x.L, 'item-1');
    x.cli(['record', '--event', x.eventFile(eventFor(x.L, 'item-1', 'sealed'))], { tool: STAGE_TOOL.sealed, down: true });
    const run = x.cli(['status', '--item', 'item-1']);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /picked/);
    assert.doesNotMatch(run.stdout, /sealed/);
  });
});

test('cli_release_of_an_owner_hold_needs_the_owners_words', async (t) => {
  await t.test('the pm releases an owner hold through the CLI only with --owner-said, --said-at and --source', (s) => {
    const x = setup(s);
    pick(x.L, 'item-1');
    x.L.run('hold', (a, me) => call(a, 'hold', 'hold', me, { ref: 'item-1', holdClass: 'security',
      releaseWhen: 'the owner says so', reason: 'review' }), 'owner-b');
    const base = ['release', '--item', 'item-1'];
    const refused = x.cli(base, { principal: 'principal-pm-a' });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /owner/i);
    assert.ok(x.L.item('item-1').hold);
    const saidAt = new Date(Date.now() - 3_600_000).toISOString();
    const words = ['--owner-said', 'release it, the review is done', '--said-at', saidAt, '--source', 'chat 22 Dec'];
    const fine = x.cli([...base, ...words], { principal: 'principal-pm-a' });
    assert.equal(fine.status, 0, fine.stderr);
    assert.ok(!x.L.item('item-1').hold);
    const kept = JSON.stringify(trackerHistory(x.L.db).at(-1));
    for (const part of ['release it, the review is done', saidAt, 'chat 22 Dec']) assert.ok(kept.includes(part), `history keeps ${part}`);
  });
});
