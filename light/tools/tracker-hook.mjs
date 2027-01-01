// What branch.mjs calls for the tracker: trackerHook records a pick at `open`; trackerGate is asked before an open,
// a ready, a join or a ship. Ready, join, ship, takeout and close are the ledger's and are never written here. A pick that
// cannot be recorded says so and sets the exit code. With ENFORCE OFF the gate only warns. Neither throws.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { branchSettings } from './branch-settings.mjs';
import { closeDiary, verify } from './tracker-store.mjs';
import { liveFlag as projectFlag, apply, caller, current, loadActors, measure, openStore, paths, readFlag } from './tracker-cli.mjs';
import { approvalsOf, bringsSealed, changedFiles, endedIn, kindOf, kindOfFiles, ledgerStates, readLedger,
  sealedHash, uncovered } from './tracker-ledger.mjs';
import { createActorRegistry, readTracker } from './tracker.mjs';
import { digest, gateTools, isId, isTip, json, nameKey, same } from './tracker-rules.mjs';

const need = (condition, message) => { if (!condition) throw new Error(message); };
const warn = (message) => console.error(`WARN: tracker: ${message.replace(/\s+/g, ' ')}`);
const over = (item) => ['shipped', 'closed', 'settled'].includes(item.stage);
// One branch, however its name is spelled: Windows holds tool/case and Tool/Case as one.
const find = (state, name) => state.items.get(name) ??
  [...state.items.values()].find((item) => nameKey(item.id) === nameKey(name));
const heldByAnother = (item, owner) => Boolean(item && !over(item) && owner && item.owner && !same(item.owner, owner));
const heldText = (item) => `${item.id} is already held by ${item.owner} (stage ${item.stage})`;

// The receipt of a pick: what the verb held, and the id of this one call.
function receipt(where, entry) {
  const content = json(entry);
  const target = resolve(dirname(where.db), 'receipts', `${digest(content)}.json`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  return { artifact: digest(content), file: target };
}

// Writes the pick of `name`, unless it is already recorded as live work. 'recorded', 'already' or 'held'.
function pick(db, actors, name, facts, where, env) {
  const ended = endedIn(ledgerStates(where.ledger && existsSync(where.ledger) ? readLedger(where.ledger) : []));
  const item = find(readTracker(db), name);
  if (item && !ended(item) && item.stage !== 'settled') {
    if (!heldByAnother(item, facts.owner)) return 'already';
    warn(`${heldText(item)}; ${facts.owner} has not taken it`);
    return 'held';
  }
  const ref = item?.id ?? name;
  // Declared or the strictest; what the work is gets read from its changed files.
  const kind = facts.kind ?? 'fix';
  const { criteria = [], designs = [] } = facts;
  const criteriaMissing = kind !== 'tooling' && !(criteria.length && designs.length);
  const eventId = randomUUID();
  apply(db, actors, { principal: env.TRACKER_PRINCIPAL, eventId, tool: gateTools.picked, ref, stage: 'picked',
    expectedStage: item?.stage ?? null, expectedTip: item?.tip ?? null,
    receipt: receipt(where, { verb: 'open', item: name, facts, eventId }),
    details: { kind, owner: facts.owner, branch: ref, criteria, designs, base: facts.tip,
      ...(criteriaMissing && { criteriaMissing }), ...(item && { reuse: true }) } }, { now: measure(env), ended });
  if (criteriaMissing) warn(`${ref} is recorded as a ${kind} with criteria missing: it cannot be sealed until they are linked`);
  return 'recorded';
}

/** Returns 'recorded', 'already', 'refused' (held by another, ENFORCE ON), 'lost' (not written, said loudly), or
 *  'ledger' for a verb the branch ledger alone records. */
export function trackerHook(verb, name, facts = {}, env = process.env) {
  if (verb !== 'open') return 'ledger';
  let db;
  try {
    const where = paths(env);
    const list = loadActors(where);
    caller(env, list);
    db = openStore(where.db, false, env.TRACKER_WAIT_MS);
    need(verify(db).ok, 'the registry is untrusted');
    const result = pick(db, createActorRegistry(list), name, facts, where, env);
    if (result !== 'held') return result;
    return where.refuse || readFlag(where.flag).on ? 'refused' : 'already';
  } catch (error) {
    warn(`${verb} ${name} NOT recorded: ${error.message}; record it again: ${JSON.stringify(facts)}`);
    process.exitCode = 1;
    return 'lost';
  } finally {
    if (db) closeDiary(db);
  }
}

// Why `name` may not be opened, readied, joined or shipped now, or nothing. The ledger's own rules (ready before join, a
// test receipt before ship) are branch.mjs's to check; the gate asks only what the tracker knows.
function missing(state, verb, facts, where) {
  const { name, tip } = facts;
  const item = find(state, name);
  if (verb === 'open') {
    need(!heldByAnother(item, facts.owner), item && heldText(item));
    return;
  }
  need(['ready', 'join', 'ship'].includes(verb) && isTip(tip), `${name}: ${verb} needs the full branch tip`);
  need(item, `${name} was never recorded`);
  need(!item.hold, `${name} is held (${item.hold?.class})`);
  const repo = facts.repo ?? where.repo;
  const line = facts.into ?? state.line;
  // Before a join: what it would bring to the line. Work whose kind cannot be told is treated as product work.
  const kind = verb === 'ship' ? kindOf(repo, item, line) : kindOfFiles(changedFiles(repo, [[line, tip]]), item.kind, branchSettings(repo).product);
  const approval = item.receipts.approved;
  const approved = approval || ['approved', 'building'].includes(item.adopted?.stage);
  // A sealed test is approved work in any kind of item.
  const touches = verb !== 'ship' && kind === 'tooling' && bringsSealed(repo, line, tip);
  if (kind !== 'tooling' || touches) {
    need(approved, `${name} ${touches ? 'changes a sealed file' : `is ${kind ?? 'of unknown kind'}`} and has no approval${item.voided
      ? ': the name was opened again, which voids the earlier one' : ''}`);
  }
  if (approved) {
    need(approval?.files, `${name} is approved without a list of sealed files`);
    need(![item.owner, item.receipts.sealed?.actor, item.receipts.building?.actor].some((who) => same(who, approval.actor)),
      `the approver ${approval.actor} is the owner, sealer or builder of ${name}`);
    need(!['fix', 'cut'].includes(kind) || Object.keys(approval.files).length || approval.noSealedTests,
      `${name} changes product code and its approval lists no sealed file and gives no reason`);
    if (approval.noSealedTests) warn(`${name} is approved with ${Object.values(approval.files).includes(null) ? 'removed' : 'no sealed'} tests: ${approval.noSealedTests}`);
    // At ship the line holds the branch as it was joined, not as other branches have changed it since.
    const held = verb === 'ship' && ['joined', 'shipped'].includes(item.stage) ? item.tip : tip;
    const changed = Object.entries(approval.files).filter(([file, hash]) => sealedHash(repo, held, file) !== hash);
    need(!changed.length, `${name}: the approval is void, sealed ${changed.map(([file]) => file).join(', ')} differs from the approved content`);
  }
  if (verb !== 'join') return;
  if (approval) {
    const taken = { rows: where.ledger && existsSync(where.ledger) ? readLedger(where.ledger) : [], branch: item.branch ?? name, approvedTips: approvalsOf([...state.items.values()]) };
    const extra = uncovered(repo, { line, from: item.from, tip, approvedAt: item.approvedTip, files: approval.files, taken });
    need(!extra.length, `${name}: the approved list does not cover ${extra.join(', ')}; approve again at the new commit (--file for a test with no SEAL row)`);
  }
  need(isId(facts.readBy), 'a join needs --read-by: the name of who read the work, as one word');
  const { sealed, building } = item.receipts;
  // Running `ready` is not writing. A commit's git name says nothing here: every writer commits under the same one.
  need(![sealed?.actor, sealed?.author, building?.actor, item.owner].some((who) => same(who, facts.readBy)),
    `the reader ${facts.readBy} is an author of ${name}`);
}

// The flag as far as it can be told: ON, or a flag that is there and cannot be read, both enforce.
const enforced = (file) => {
  try { return readFlag(file).on; } catch { return true; }
};

/** The kind the tracker holds for a branch, or null when it holds none or cannot be read. It never throws. */
export function trackerKind(name, env = process.env) {
  let db;
  try {
    const where = paths(env);
    db = openStore(where.db, true, env.TRACKER_WAIT_MS);
    return verify(db).ok ? find(current(db, where), name)?.kind ?? null : null;
  } catch { return null; } finally { if (db) closeDiary(db); }
}

/** Before an open, a ready, a join or a ship: null to go on, or the refusal (only with ENFORCE ON). `items` is one or a list
 *  of { name, owner } for an open, else { name, tip } with `readBy` for a join. */
export function trackerGate(verb, items, env = process.env, liveFlag = projectFlag(env)) {
  const refusal = (message) => `tracker refuses ${verb}: ${message}`;
  const passed = (message) => { warn(`${verb} would be refused with ENFORCE ON: ${message}`); return null; };
  let where;
  try { where = paths(env); } catch (error) {
    // Which store was meant cannot be told: any flag that says ON holds. A test run never reads the live one.
    const flags = [env.TRACKER_FLAG, liveFlag];
    const set = branchSettings(env.FACTORY_REPO ?? process.cwd()).refuse;
    return set || flags.some((file) => file && enforced(file)) ? refusal(error.message) : passed(error.message);
  }
  const enforce = where.refuse || enforced(where.flag);
  // The pick that follows an open reports a held item itself: one warning, not two.
  if (verb === 'open' && !enforce) return null;
  let db;
  try {
    const list = loadActors(where);
    caller(env, list);
    db = openStore(where.db, true, env.TRACKER_WAIT_MS);
    need(verify(db).ok, 'the registry is untrusted');
    const state = current(db, where);
    const all = [items].flat();
    need(all.length, 'no item was named');
    for (const facts of all) missing(state, verb, facts, where);
    return null;
  } catch (error) {
    return enforce || error.hard ? refusal(error.message) : passed(error.message);
  } finally {
    if (db) closeDiary(db);
  }
}
