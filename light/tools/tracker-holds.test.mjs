// The holds half of test 12 of the tracker plan. Temporary SQLite and receipt files only.
//
// Contract for the builder
// ------------------------
// Actor bindings gain an optional `role`: 'pm', 'owner' or 'builder' (createActorRegistry keeps it).
// Two writer calls inside trackerWriter, both through the tool name 'hold':
//   hold(producer 'hold', actor, { eventId?, ref, holdClass, releaseWhen, reason })
//        places a hold on an item at any open stage. item.hold = { class, releaseWhen, reason, by, role } after it.
//        holdClass is required (refusal message says "class") and one of
//          PM classes:         'dependency', 'capacity', 'test-failure'
//          owner-only classes: 'safety', 'legal', 'money', 'security', 'named-expert'
//        releaseWhen is required: non-empty text (refusal message says "release"). A role 'pm' may place PM classes
//        only (refusal for an owner class says "owner"); role 'owner' may place any class; role 'builder' places none
//        (refusal says "builder"). An item with a hold takes no second hold.
//   release(producer 'hold', actor, { eventId?, ref, reason, ownerSaid?, saidAt?, source? })
//        clears item.hold (null or absent after). Who may release:
//          a PM-class hold placed by a pm: any role 'pm';
//          an owner-only class hold, or any hold placed by role 'owner': only role 'pm', and only with ownerSaid
//          (the owner's exact words), saidAt (when) and source (where), all three non-empty. Without them the
//          refusal says "owner". The three are kept in the release event in history.
//          Role 'builder' never releases (refusal says "builder"), with or without the words; role 'owner' does not
//          release at all (the owner's word comes through the pm).
//        An item with no hold cannot be released (refusal says "no hold").
// While item.hold is set, every move of that item (move, rework, reseal, takeout, close) is refused and the
// message contains the word "held". Other items are not affected.

import assert from 'node:assert/strict';
import test from 'node:test';
import { trackerHistory } from './tracker-store.mjs';
import { ROLE_BINDINGS as BINDS, call, lab, pick, refusedClean, step } from './tracker-lab.test.mjs';



const WORDS = { ownerSaid: 'release it, the review is done', saidAt: new Date(Date.now() - 3_600_000).toISOString(), source: 'chat 22 Dec' };
const setup = (t) => {
  const L = lab(t, { bindings: BINDS, defaults: { hold: 'pm-a' } });
  const hold = (id, o = {}, actor) => L.run('hold', (a, me) => call(a, 'hold', 'hold', me, {
    ref: id, holdClass: 'dependency', releaseWhen: 'batch-7 is shipped', reason: 'waits for batch 7', ...o }), actor);
  const release = (id, actor, o = {}) => L.run('hold', (a, me) => call(a, 'release', 'hold', me,
    { ref: id, reason: 'condition met', ...o }), actor);
  return { L, hold, release };
};

test('holds_class_release_condition_and_roles', async (t) => {
  await t.test('a hold has a class and a release condition, and is stored on the item', (s) => {
    const { L, hold } = setup(s);
    pick(L, 'item-1');
    hold('item-1');
    const stored = L.item('item-1').hold;
    assert.equal(stored.class, 'dependency');
    assert.equal(stored.releaseWhen, 'batch-7 is shipped');
    assert.equal(stored.by, 'pm-a');
  });

  await t.test('a hold with no class, an unknown class or no release condition is refused, each for its own reason', (s) => {
    const { L, hold } = setup(s);
    pick(L, 'item-1');
    refusedClean(L, () => hold('item-1', { holdClass: undefined }), /class/i);
    refusedClean(L, () => hold('item-1', { holdClass: 'because' }), /class/i);
    refusedClean(L, () => hold('item-1', { releaseWhen: undefined }), /release/i);
    refusedClean(L, () => hold('item-1', { releaseWhen: '   ' }), /release/i);
    assert.ok(!L.item('item-1').hold);
    hold('item-1'); // positive: the same call with both present succeeds
    assert.ok(L.item('item-1').hold);
  });

  await t.test('a held item cannot move on (message says "held"); an unheld item can; release lets it move', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    pick(L, 'item-2');
    hold('item-1');
    refusedClean(L, () => step(L, 'item-1', 'sealed'), /held/i);
    step(L, 'item-2', 'sealed'); // the other item is not affected
    release('item-1', 'pm-a');
    assert.ok(!L.item('item-1').hold);
    step(L, 'item-1', 'sealed');
    assert.equal(L.item('item-1').stage, 'sealed');
  });

  await t.test('the PM places PM classes only; an owner class is refused naming "owner"; the owner may; a builder places none', (s) => {
    const { L, hold } = setup(s);
    pick(L, 'item-1');
    for (const holdClass of ['safety', 'legal', 'money', 'security', 'named-expert']) {
      refusedClean(L, () => hold('item-1', { holdClass }, 'pm-a'), /owner/i);
    }
    for (const holdClass of ['dependency', 'capacity', 'test-failure']) {
      pick(L, `ok-${holdClass}`);
      hold(`ok-${holdClass}`, { holdClass }, 'pm-a');
      assert.equal(L.item(`ok-${holdClass}`).hold.class, holdClass);
    }
    hold('item-1', { holdClass: 'safety' }, 'owner-b');
    assert.equal(L.item('item-1').hold.class, 'safety');
    pick(L, 'item-3');
    refusedClean(L, () => hold('item-3', {}, 'builder-a'), /builder/i);
    hold('item-3', {}, 'pm-a'); // positive: the same hold from the pm
    assert.ok(L.item('item-3').hold);
  });

  await t.test('an owner-class hold is released only by the pm with the owner\'s words, when and where', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    hold('item-1', { holdClass: 'security' }, 'owner-b');
    refusedClean(L, () => release('item-1', 'pm-a'), /owner/i); // no words
    for (const missing of ['ownerSaid', 'saidAt', 'source']) {
      refusedClean(L, () => release('item-1', 'pm-a', { ...WORDS, [missing]: undefined }), /owner/i);
    }
    refusedClean(L, () => release('item-1', 'builder-a', WORDS), /builder/i); // a builder, even with the words
    refusedClean(L, () => release('item-1', 'owner-b', WORDS), /owner|role/i); // the owner's word comes through the pm
    assert.equal(L.item('item-1').hold.class, 'security');
    release('item-1', 'pm-a', WORDS); // positive: pm with all three
    assert.ok(!L.item('item-1').hold);
    const kept = JSON.stringify(trackerHistory(L.db).at(-1));
    for (const part of Object.values(WORDS)) assert.ok(kept.includes(part), `history keeps ${part}`);
  });

  await t.test('a PM hold is released by another PM without words; a builder is refused', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    hold('item-1');
    refusedClean(L, () => release('item-1', 'builder-a'), /builder/i);
    release('item-1', 'pm-b');
    assert.ok(!L.item('item-1').hold);
  });

  await t.test('the owner\'s own hold, even in a PM class, needs the owner\'s words from the pm; a pm alone is refused', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    hold('item-1', { holdClass: 'dependency' }, 'owner-b');
    refusedClean(L, () => release('item-1', 'pm-a'), /owner/i);
    refusedClean(L, () => release('item-1', 'pm-b'), /owner/i);
    refusedClean(L, () => release('item-1', 'builder-a', WORDS), /builder/i);
    assert.equal(L.item('item-1').hold.by, 'owner-b');
    release('item-1', 'pm-b', WORDS);
    assert.ok(!L.item('item-1').hold);
  });

  await t.test('releasing an item with no hold is refused naming "no hold"; a held item releases', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    refusedClean(L, () => release('item-1', 'pm-a'), /no hold/i);
    hold('item-1');
    release('item-1', 'pm-a');
    assert.ok(!L.item('item-1').hold);
  });
});

// Review round: what the owner's release words must look like.
test('owner_release_words_are_checked', async (t) => {
  const SAID = { ownerSaid: 'release it, the review is done', source: 'chat 22 Dec' };
  const at = (offsetHours) => new Date(Date.now() + offsetHours * 3_600_000).toISOString();

  await t.test('a release needs a source, a parseable date not in the future, and words of two letters or more', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    hold('item-1', { holdClass: 'security' }, 'owner-b');
    refusedClean(L, () => release('item-1', 'pm-a', { ...SAID, saidAt: at(-1), source: '   ' }), /source/i);
    refusedClean(L, () => release('item-1', 'pm-a', { ...SAID, saidAt: 'last tuesday-ish' }), /date/i);
    refusedClean(L, () => release('item-1', 'pm-a', { ...SAID, saidAt: at(+24) }), /future/i);
    refusedClean(L, () => release('item-1', 'pm-a', { ...SAID, saidAt: at(-1), ownerSaid: 'x' }), /words|letters/i);
    refusedClean(L, () => release('item-1', 'pm-a', { ...SAID, saidAt: at(-1), ownerSaid: '12 --' }), /words|letters/i);
    assert.equal(L.item('item-1').hold.class, 'security');
    release('item-1', 'pm-a', { ...SAID, saidAt: at(-1) }); // positive: all three are good
    assert.ok(!L.item('item-1').hold);
  });

  await t.test('counterfactual: the shortest words that pass are two letters, and a date a minute ago passes', (s) => {
    const { L, hold, release } = setup(s);
    pick(L, 'item-1');
    hold('item-1', { holdClass: 'legal' }, 'owner-b');
    release('item-1', 'pm-a', { ownerSaid: 'ok', saidAt: new Date(Date.now() - 60_000).toISOString(), source: 'chat' });
    assert.ok(!L.item('item-1').hold);
  });
});
