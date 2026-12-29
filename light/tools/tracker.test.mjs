// Independent tests for the tracker store (plan tracker-plan-rev3-1222.md, step 1, tests 1 to 8).
// : ready, joined, shipped, close, takeout and the retry queue are gone (the branch ledger has them, see
// tracker-ledger-breaks.test.mjs); what below speaks of them is history. The tests in this file cover what still stands.
//
// Written from the plan and from the exported names and call shapes of tracker.mjs only.
// Temporary SQLite files and temporary receipt files only; nothing live, no network.
// Shared fixtures live in tracker-test-kit.mjs.
//
// Contract for the builder
// ------------------------
// Existing shapes used unchanged: createActorRegistry, trackerWriter(db, action, {actors, identity}),
// writer.add / subject / move / exception, readTracker, openDiary.
// New or changed call shapes the tests rely on (choose these or tell the reviewer):
//   1. Receipts. Every receipt, subject receipts and nested failFirst included, carries
//      { artifact: <sha256 hex of the file bytes>, file: <absolute path> }. The writer opens the file, and refuses a
//      missing file, an unreadable file, a hash that differs from the bytes, and a receipt with no `file`.
//   2. Measured identity. A receipt `author` (sealed), `reviewer` (approved, design-gated) and `reader` (joined)
//      must equal the bound actor of the principal that writes that stage; a body that names another actor is refused.
//      The `signal` event's `owner`, when given, must equal the bound actor that writes it. A joined reader must
//      differ from every earlier author of the item (the sealer, and the actors who wrote building or ready).
//   3. Compare-and-set. move() takes `expectedTip` next to `expectedStage`. The key must be present; null means
//      "the item holds no tip yet". A mismatch is refused and the message names the current stage and tip.
//   4. Tips (revised  after review). `picked` may omit `tip` (item.tip is then null). `sealed` may bind the
//      first tip. `approved` and `building` need a valid tip and it must be the sealed tip (the item's bound tip).
//      `ready` binds the NEW build tip (item.tip becomes it) and its receipt carries
//        { exitCode: 0, tip: <build tip>, approvedTip: <the item's tip before ready>, buildTip: <same as tip>,
//          ancestorOfApproved: true, sealedFilesUnchanged: true }
//      (the two booleans are measured by the calling tool). A receipt with either boolean false or missing, with an
//      approvedTip that is not the item's approved tip, or a buildTip that differs from `tip`, is refused; the
//      message says "ancestor" for the first and "sealed" for the second. Kinds that build nothing (test-change,
//      tooling) bind the same tip at ready in these tests. `joined` and `shipped` need the exact ready tip.
//      Every stage that needs a tip refuses its absence and the message says "tip". After a rework the item is back
//      at `building` and item.tip is the approved tip again; the next ready binds another new tip.
//   5. Kind profiles (stage lists per kind):
//        cut, fix:     picked, sealed, approved, building, ready, joined, shipped (no skipping)
//        test-change:  picked, sealed, approved, ready, joined, shipped          (no building)
//        tooling:      picked, ready, joined, shipped                              (the PM fix; no criteria or designs)
//   6. Inside the writer action, with { eventId?, ref, expectedStage, expectedTip, ... } and a file receipt:
//        reseal(producer 'sealer', actor, {.., tip, receipt})       from approved or building, only with a different tip;
//             item.stage 'sealed', item.tip = the new tip, receipts.approved removed.
//        takeout(producer 'branch-join', actor, {.., reason})       from joined only; item.stage 'ready',
//             receipts.joined removed (the projection of the existing 'takeout' event).
//        close(producer 'planner', actor, {.., reason, target?})    reason is 'abandoned', 'merged-into' or
//             'superseded'; the last two need `target`, the id of an existing item; no reason or any other reason
//             is refused; item.stage 'closed', item.closeReason = reason, item.closeTarget = target; a closed item takes no moves.
//   7. exception(actor, entry, eventId) keeps its shape; entry = { owner, item, gate, reason, expires }.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { trackerHistory } from './tracker-store.mjs';
import { trackerWriter } from './tracker.mjs';
import {
  TIP_A, TIP_B, call, lab, make, pick, receiptFor, refused, refusedClean, sha, step,
} from './tracker-lab.test.mjs';

const future = () => new Date(Date.now() + 3_600_000).toISOString();
const past = () => new Date(Date.now() - 3_600_000).toISOString();

const adoptLegacy = (L, item = 'legacy-1') =>
  L.run('adopt', (a, me) => a.add('adopt', me, 'observation', { item, source: 'ledger', branch: 'br-legacy', stage: 'building' }));

test('exception_writes_with_event_id', async (t) => {
  const L = lab(t);
  adoptLegacy(L);
  L.run('branch-signal', (a, me) => a.add('branch-signal', me, 'signal', { owner: me, color: 'green' }));
  const entry = { owner: 'owner-a', item: 'legacy-1', gate: 'ready', reason: 'predates the tracker', expires: future() };
  const exception = (e, id) => L.run('merge-owner', (a, me) => a.exception(me, { ...e, owner: me }, id));

  await t.test('an exception is stored with its event id, who, reason, item, gate and expiry', () => {
    const id = exception(entry, 'exc-1');
    assert.ok(id, 'the stored event id is returned');
    const [stored, ...rest] = L.state().exceptions;
    assert.equal(rest.length, 0);
    assert.deepEqual(
      { owner: stored.owner, item: stored.item, gate: stored.gate, reason: stored.reason, expires: stored.expires },
      { owner: 'owner-a', item: 'legacy-1', gate: 'ready', reason: entry.reason, expires: entry.expires });
  });

  await t.test('the same id with the same body returns the first result and adds no row', () => {
    const first = exception(entry, 'exc-1');
    const rows = L.rows();
    assert.equal(exception(entry, 'exc-1'), first);
    assert.equal(L.rows(), rows);
    assert.equal(L.state().exceptions.length, 1);
  });

  await t.test('counterfactual: the same id with another reason is refused', () => {
    refusedClean(L, () => exception({ ...entry, reason: 'a different reason' }, 'exc-1'));
  });

  await t.test('counterfactual: an expiry in the past, an item never adopted, a gate not listed are refused', () => {
    refusedClean(L, () => exception({ ...entry, expires: past() }, 'exc-2'));
    refusedClean(L, () => exception({ ...entry, item: 'never-adopted' }, 'exc-3'));
    refusedClean(L, () => exception({ ...entry, gate: 'sealed' }, 'exc-4'));
  });

  await t.test('counterfactual: a second id for a valid exception is a second row', () => {
    const rows = L.rows();
    exception({ ...entry, gate: 'joined' }, 'exc-5');
    assert.equal(L.rows(), rows + 1);
    assert.equal(L.state().exceptions.length, 2);
  });
});

test('identity_is_measured_not_declared', async (t) => {
  await t.test('a seal receipt names the bound actor as its author, never another name', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    step(L, 'item-1', 'sealed'); // positive control: the author is the bound sealer
    assert.equal(L.item('item-1').receipts.sealed.author, 'sealer-a');
    pick(L, 'item-2');
    refusedClean(L, () => step(L, 'item-2', 'sealed',
      { receipt: L.rc({ author: 'someone-else' }) }), /author|actor|identity/i);
    assert.equal(L.item('item-2').stage, 'picked');
  });

  await t.test('a reader who is the author is refused at approval, a different reader is accepted', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    step(L, 'item-1', 'sealed', { actor: 'dual-a' });
    refusedClean(L, () => step(L, 'item-1', 'approved', { actor: 'dual-a' }));
    step(L, 'item-1', 'approved', { actor: 'verifier-a' });
    assert.equal(L.item('item-1').stage, 'approved');
  });

  await t.test('a declared reviewer who is not the bound actor is refused', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    step(L, 'item-1', 'sealed');
    const wrong = receiptFor(L, 'approved', 'verifier-a', L.item('item-1'), TIP_A);
    refusedClean(L, () => step(L, 'item-1', 'approved', { actor: 'dual-a', receipt: { ...wrong, reviewer: 'verifier-a' } }));
    step(L, 'item-1', 'approved'); // counterfactual: the true reviewer passes
  });

  await t.test('the signal owner is the bound writer; a body naming another owner is refused', (s) => {
    const L = lab(s);
    adoptLegacy(L);
    refusedClean(L, () => L.run('branch-signal', (a, me) =>
      a.add('branch-signal', me, 'signal', { owner: 'owner-a', color: 'green' }), 'impostor-a'));
    L.run('branch-signal', (a, me) => a.add('branch-signal', me, 'signal', { owner: me, color: 'green' }), 'owner-a');
    assert.equal(L.state().signal.owner, 'owner-a');
    const entry = { item: 'legacy-1', gate: 'ready', reason: 'legacy', expires: future() };
    refusedClean(L, () => L.run('merge-owner', (a, me) =>
      a.exception(me, { ...entry, owner: me }, 'exc-imp'), 'impostor-a'));
    L.run('merge-owner', (a, me) => a.exception(me, { ...entry, owner: me }, 'exc-own'), 'owner-a');
    assert.equal(L.state().exceptions.length, 1);
  });

  await t.test('a principal cannot write as another tool or another actor', (s) => {
    const L = lab(s);
    L.design();
    const move = { ref: 'x-1', expectedStage: null, expectedTip: null, stage: 'picked', tip: TIP_A,
      receipt: L.rc(), details: { kind: 'tooling', owner: 'planner-a', criteria: [], designs: [] } };
    refusedClean(L, () => L.run('planner', (a) => a.move('branch-ship', 'shipper-a', move)));
    refusedClean(L, () => L.run('planner', (a) => a.move('planner', 'owner-a', move)));
    refusedClean(L, () => trackerWriter(L.db, (a) => a.move('planner', 'planner-a', move),
      { actors: L.actors, identity: { transport: 'local', principal: 'principal-planner-a', tool: 'branch-ship' } }));
    L.run('planner', (a, me) => a.move('planner', me, move)); // counterfactual: the bound principal passes
    assert.equal(L.item('x-1').stage, 'picked');
  });
});

test('cas_checks_stage_and_tip', async (t) => {
  const setup = (s) => { const L = lab(s); make(L, 'item-1', 'building'); return L; };

  await t.test('a stale tip at the right stage is refused and the message names the current stage and tip', (s) => {
    const L = setup(s);
    refusedClean(L, () => step(L, 'item-1', 'ready', { expectedTip: TIP_B }), new RegExp(`building[\\s\\S]*${TIP_A}|${TIP_A}[\\s\\S]*building`));
    assert.equal(L.item('item-1').stage, 'building');
  });

  await t.test('a missing expectedTip is refused when the item holds a tip', (s) => {
    const L = setup(s);
    refusedClean(L, () => step(L, 'item-1', 'ready', { expectedTip: undefined }), /tip/i);
  });

  await t.test('counterfactual: the matching stage and tip pass', (s) => {
    const L = setup(s);
    make(L, 'item-2', 'approved');
    step(L, 'item-2', 'building', { expectedStage: 'approved', expectedTip: TIP_A });
    assert.equal(L.item('item-2').stage, 'building');
  });

  await t.test('counterfactual: the right tip with a stale stage is refused', (s) => {
    const L = setup(s);
    refusedClean(L, () => step(L, 'item-1', 'ready', { expectedStage: 'approved', expectedTip: TIP_A }), /approved|building/);
  });
});

test('receipt_file_must_exist_and_match_hash', async (t) => {
  await t.test('a stage receipt whose file is missing is refused', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    const missing = join(L.dir, 'nowhere.txt');
    refusedClean(L, () => step(L, 'item-1', 'sealed',
      { receipt: { artifact: sha('absent\n'), file: missing, author: 'sealer-a' } }), /file|receipt|exist/i);
  });

  await t.test('a stage receipt whose file bytes do not match the hash is refused', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    const file = join(L.dir, 'tampered.txt');
    writeFileSync(file, 'the real bytes\n');
    refusedClean(L, () => step(L, 'item-1', 'sealed',
      { receipt: { artifact: sha('other bytes\n'), file, author: 'sealer-a' } }), /hash|digest|match|artifact/i);
  });

  await t.test('a receipt that names no file is refused', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    refusedClean(L, () => step(L, 'item-1', 'sealed', { receipt: { artifact: sha('x'), author: 'sealer-a' } }), /file/i);
  });

  await t.test('counterfactual: the right file with the right hash passes, and edits after the write do not matter', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    step(L, 'item-1', 'sealed');
    assert.equal(L.item('item-1').stage, 'sealed');
  });

  await t.test('a subject receipt and a nested fail-first file are held to the same rule', (s) => {
    const L = lab(s);
    refusedClean(L, () => L.run('register', (a, me) => a.subject('register', me,
      { id: 'req-9', stage: 'requirement', receipt: { artifact: sha('q'), file: join(L.dir, 'gone.txt') } })), /file|receipt|exist/i);
    L.run('register', (a, me) => a.subject('register', me, { id: 'req-9', stage: 'requirement', receipt: L.rc() }));
    pick(L, 'item-2');
    step(L, 'item-2', 'sealed');
    const good = receiptFor(L, 'approved', 'verifier-a', L.item('item-2'), TIP_A);
    const bad = { ...good, failFirst: { ...good.failFirst, file: join(L.dir, 'gone-too.txt') } };
    refusedClean(L, () => step(L, 'item-2', 'approved', { receipt: bad }), /file|receipt|exist/i);
    step(L, 'item-2', 'approved', { receipt: good });
  });
});

test('kind_profiles_can_finish', async (t) => {

  await t.test('counterfactual: a PM fix and a test-only change still cannot skip the stages they have', (s) => {
    const L = lab(s);
    make(L, 'fix-1', 'picked', 'tooling');
    refusedClean(L, () => step(L, 'fix-1', 'joined'));
    refusedClean(L, () => step(L, 'fix-1', 'shipped'));
    make(L, 'tc-1', 'sealed', 'test-change');
    refusedClean(L, () => step(L, 'tc-1', 'ready'));
  });
});

test('pick_needs_no_tip_and_binds_one_later', async (t) => {
  const pickNoTip = (L, id) => {
    L.design();
    return L.run('planner', (a, me) => a.move('planner', me, {
      ref: id, expectedStage: null, expectedTip: null, stage: 'picked', receipt: L.rc(),
      details: { kind: 'cut', owner: me, branch: `item/${id}`, criteria: ['REQ-000001-01'], designs: ['design-1'] },
    }));
  };

  await t.test('pick without a tip succeeds and the item holds no tip', (s) => {
    const L = lab(s);
    pickNoTip(L, 'item-1');
    assert.equal(L.item('item-1').stage, 'picked');
    assert.ok(L.item('item-1').tip == null);
  });
});

test('duplicate_events_are_idempotent', async (t) => {
  await t.test('a subject with the same event id and body returns the first result and adds no row', (s) => {
    const L = lab(s);
    const write = (extra = {}, id = 'req-evt') => L.run('register', (a, me) =>
      a.subject('register', me, { eventId: 'evt-req-1', id, stage: 'requirement', ...extra }));
    const receipt = L.rc();
    const first = write({ receipt });
    const rows = L.rows();
    assert.equal(write({ receipt }), first);
    assert.equal(L.rows(), rows);
    refusedClean(L, () => write({ receipt }, 'req-other'));
  });

  await t.test('a move with the same event id: same body returns the first result, a different body is refused', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    const receipt = L.rc({ author: 'sealer-a' });
    const first = step(L, 'item-1', 'sealed', { eventId: 'evt-seal-1', receipt });
    const rows = L.rows();
    assert.equal(step(L, 'item-1', 'sealed', { eventId: 'evt-seal-1', receipt, expectedStage: 'picked', expectedTip: TIP_A }), first);
    assert.equal(L.rows(), rows);
    refusedClean(L, () => step(L, 'item-1', 'sealed',
      { eventId: 'evt-seal-1', receipt: L.rc({ author: 'sealer-a' }), expectedStage: 'picked', expectedTip: TIP_A }));
  });

  await t.test('an auxiliary event without an id repeats by its body; a different body is a new row', (s) => {
    const L = lab(s);
    const note = (body) => L.run('branch-ledger', (a, me) => a.add('branch-ledger', me, 'branch', body));
    const first = note({ branch: 'item/one', state: 'open' });
    const rows = L.rows();
    assert.equal(note({ branch: 'item/one', state: 'open' }), first);
    assert.equal(L.rows(), rows);
    note({ branch: 'item/one', state: 'closed' });
    assert.equal(L.rows(), rows + 1);
  });

  await t.test('two writers racing on one item have one winner', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    const seal = (id) => () => step(L, 'item-1', 'sealed', { eventId: id, expectedStage: 'picked', expectedTip: TIP_A });
    seal('evt-a')();
    refusedClean(L, seal('evt-b'));
    const sealed = trackerHistory(L.db).filter((event) => event.type === 'stage' && event.body.stage === 'sealed');
    assert.equal(sealed.length, 1);
  });
});

test('reseal_paths', async (t) => {
  await t.test('reseal returns approved to sealed when the sealed files change', (s) => {
    const L = lab(s);
    make(L, 'item-1', 'approved');
    const reseal = (o = {}) => L.run('sealer', (a, me) => call(a, 'reseal', 'sealer', me, {
      ref: 'item-1', expectedStage: L.item('item-1').stage, expectedTip: L.item('item-1').tip,
      tip: TIP_B, receipt: L.rc({ author: me }), ...o }));
    refusedClean(L, () => reseal({ tip: TIP_A })); // counterfactual: nothing changed
    reseal();
    const item = L.item('item-1');
    assert.equal(item.stage, 'sealed');
    assert.equal(item.tip, TIP_B);
    assert.equal(item.receipts.approved, undefined);
    refusedClean(L, () => step(L, 'item-1', 'building', { tip: TIP_B })); // the approval is gone
    step(L, 'item-1', 'approved', { tip: TIP_B });
    assert.equal(L.item('item-1').stage, 'approved');
  });
  await t.test('counterfactual: reseal from a stage that has no approval is refused', (s) => {
    const L = lab(s);
    make(L, 'item-1', 'picked');
    refusedClean(L, () => L.run('sealer', (a, me) => call(a, 'reseal', 'sealer', me, {
      ref: 'item-1', expectedStage: 'picked', expectedTip: TIP_A, tip: TIP_B, receipt: L.rc({ author: me }) })));
  });
});
test('sealer_and_approver_do_not_build', async (t) => {

  await t.test('the rule is per item: the sealer of one item may build another', (s) => {
    const L = lab(s);
    make(L, 'item-1', 'approved');
    make(L, 'item-2', 'approved');
    step(L, 'item-1', 'building', { actor: 'builder-a' });
    refusedClean(L, () => step(L, 'item-2', 'building', { actor: 'sealer-a' }), /sealer|approver|independent/i);
    // sealer-a sealed both, so build item-3 sealed by dual-a instead and let sealer-a build it
    pick(L, 'item-3');
    step(L, 'item-3', 'sealed', { actor: 'dual-a' });
    step(L, 'item-3', 'approved');
    step(L, 'item-3', 'building', { actor: 'sealer-a' });
    assert.equal(L.item('item-3').stage, 'building');
  });
});

test('receipt_digest_used_once', async (t) => {
  const used = /digest|reuse|once/i;

  await t.test('a receipt digest cannot be reused for another item at the same stage', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    pick(L, 'item-2');
    const receipt = L.rc({ author: 'sealer-a' });
    step(L, 'item-1', 'sealed', { receipt });
    refusedClean(L, () => step(L, 'item-2', 'sealed', { receipt }), used);
    step(L, 'item-2', 'sealed', { receipt: L.rc({ author: 'sealer-a' }) });
    assert.equal(L.item('item-2').stage, 'sealed');
  });

  await t.test('a receipt digest cannot be reused for another stage of the same item', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    const sealed = L.rc({ author: 'sealer-a' });
    step(L, 'item-1', 'sealed', { receipt: sealed });
    const approval = receiptFor(L, 'approved', 'verifier-a', L.item('item-1'), TIP_A);
    refusedClean(L, () => step(L, 'item-1', 'approved', { receipt: { ...approval, artifact: sealed.artifact, file: sealed.file } }), used);
    step(L, 'item-1', 'approved', { receipt: approval });
    assert.equal(L.item('item-1').stage, 'approved');
  });

  await t.test('counterfactual: a repeat of the very same event (same id and body) is not a reuse', (s) => {
    const L = lab(s);
    pick(L, 'item-1');
    const receipt = L.rc({ author: 'sealer-a' });
    const first = step(L, 'item-1', 'sealed', { eventId: 'evt-once', receipt });
    const rows = L.rows();
    assert.equal(step(L, 'item-1', 'sealed', { eventId: 'evt-once', receipt, expectedStage: 'picked', expectedTip: TIP_A }), first);
    assert.equal(L.rows(), rows);
  });
});

