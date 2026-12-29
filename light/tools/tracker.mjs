import { appendTracker, trackerHistory, transaction } from './tracker-store.mjs';
import { folderEntry } from './tracker-folders.mjs';

import { PROFILE_VERSION, checkOwnerWords, digest, gateTools, HOLD_TOOL, isCriterion, isId, isTip, json, need, ownerHoldClasses,
  pmHoldClasses, profiles, stageProfiles, stages, text, validateReceipt, checkFile, same } from './tracker-rules.mjs';

export { PROFILE_VERSION, digest, isCriterion, isId, isTip, producers, stageProfiles, stages, subjects } from './tracker-rules.mjs';

const ledgerStages = Object.freeze(['ready', 'joined', 'shipped']);
export const ADOPTED_NOTE = 'adopted, earlier stages not recorded';
const without = (receipts, ...names) => Object.fromEntries(Object.entries(receipts).filter(([name]) => !names.includes(name)));
// A reseal voids the approval, an adopted one too, until a new approval names the new commit.
const resealed = (item, body, { at, producer, actor, machine, identity }) => ({ ...item, stage: 'sealed', tip: body.tip, at,
  ...(item.adopted && { adopted: { ...item.adopted, stage: 'sealed' } }),
  receipts: { ...without(item.receipts, 'approved'),
    sealed: { ...body.receipt, tip: body.tip, producer, actor, machine, identity } } });
// The writer's composition root supplies these bindings and the authenticated
// principal/tool. Event fields never select a binding or supply its permissions.
export function createActorRegistry(bindings) {
  const actors = new Map();
  for (const { transport, principal, tool, actor, role } of bindings) {
    need(['local', 'ssh'].includes(transport) && text(principal) && isId(tool) && isId(actor) &&
      (role === undefined || ['pm', 'owner', 'builder'].includes(role)),
      'Invalid tracker actor binding');
    const key = JSON.stringify([transport, principal, tool]);
    need(!actors.has(key), 'Duplicate tracker actor binding');
    actors.set(key, Object.freeze({ transport, principal, tool, actor, ...(role && { role }) }));
  }
  return Object.freeze({
    resolve(identity) {
      return actors.get(JSON.stringify([identity?.transport, identity?.principal, identity?.tool]));
    },
  });
}

function project(events) {
  const state = { events, subjects: new Map(), items: new Map(), observations: new Map(),
    failures: new Map(), exceptions: [], branches: [], signal: null };
  for (const event of events) {
    const { type, body, at, producer, actor, machine, identity } = event;
    need(event.version === 1 || event.version === 2, 'Unsupported tracker event version');
    if (event.version === 2 && (type === 'subject' || type === 'stage')) profiles(body.profileVersion);
    switch (type) {
      case 'subject':
        state.subjects.set(body.id, { ...body, at, producer, actor, machine, identity });
        break;
      case 'stage': {
        // A copy of what the branch ledger records still reads, and is passed over.
        if (ledgerStages.includes(body.stage)) break;
        // A branch name used again after it shipped or closed is a new item.
        const item = (body.details.reuse ? null : state.items.get(body.item)) ?? { id: body.item, receipts: {}, hold: state.items.get(body.item)?.hold };
        // The details are the pick's: a later move cannot rewrite the owner or the sealed criteria.
        state.items.set(body.item, { ...item, ...(!item.stage && body.details), id: body.item, kind: body.kind ?? item.kind ?? body.details.kind,
          profileVersion: body.profileVersion ?? item.profileVersion ?? 1, stage: body.stage, tip: body.tip, at,
          approvedTip: body.stage === 'approved' ? body.tip : item.approvedTip,
          approvedTips: body.stage === 'approved' ? [...(item.approvedTips ?? []), body.tip] : item.approvedTips,
          ...(body.stage === 'picked' && { pickedAt: at }),
          receipts: { ...item.receipts, [body.stage]: { ...body.receipt, tip: body.tip, producer, actor, machine, identity } } });
        break;
      }
      // Work already under way: only the stage reached and its evidence. No earlier stage gets a receipt.
      case 'adopt':
        state.items.set(body.item, { id: body.item, kind: body.kind, owner: body.owner, branch: body.branch,
          profileVersion: body.profileVersion, pickedAt: at, stage: ledgerStages.includes(body.stage) ? 'picked' : body.stage,
          tip: body.stage === 'picked' || ledgerStages.includes(body.stage) ? null : body.evidence,
          approvedTip: body.stage === 'approved' ? body.evidence : undefined,
          approvedTips: body.files ? [body.evidence] : [], receipts: body.files ? { approved: { files: body.files, noSealedTests: body.noSealedTests, actor: body.approver, tip: body.evidence } } : {}, at,
          base: body.evidence, criteriaMissing: body.stage === 'picked' && body.kind !== 'tooling',
          adopted: { stage: body.stage, evidence: body.evidence, note: body.note, by: actor, at } });
        break;
      // Criteria and designs supplied after the pick, or a tooling item that turned out to need the seal.
      case 'link': {
        const item = state.items.get(body.item);
        state.items.set(body.item, { ...item, kind: body.kind, criteria: body.criteria, designs: body.designs, at,
          criteriaMissing: !(body.criteria.length && body.designs.length), stage: 'picked', tip: null,
          receipts: item.receipts.picked ? { picked: item.receipts.picked } : {} });
        break;
      }
      case 'observation': {
        const bySource = state.observations.get(body.item) ?? new Map();
        bySource.set(body.source, body);
        state.observations.set(body.item, bySource);
        break;
      }
      case 'failure':
        state.failures.set(body.id, body);
        break;
      case 'exception':
        state.exceptions.push({ ...body, at });
        break;
      // A settled item is the one thing a branch record changes: work said to be finished, with why and on what proof.
      case 'branch':
        state.branches.push(body);
        if (body.settle) state.items.set(body.settle.item, { ...state.items.get(body.settle.item), stage: 'settled', at, settled: body.settle });
        break;
      case 'signal':
        state.signal = body;
        break;
      // An approval in one step, with the list of sealed files it covers.
      case 'approval': {
        const item = state.items.get(body.item);
        const seal = { files: body.files, noSealedTests: body.noSealedTests, tip: body.commit, producer, machine, identity };
        state.items.set(body.item, { ...item, stage: 'approved', tip: body.commit, approvedTip: body.commit, approvedTips: [...(item.approvedTips ?? []), body.commit], at,
          receipts: { ...item.receipts, sealed: item.receipts.sealed ?? seal,
            approved: { ...seal, actor: body.approver, reviewer: body.approver } } });
        break;
      }
      case 'reseal':
        state.items.set(body.item, resealed(state.items.get(body.item), body, event));
        break;
      case 'hold': {
        const { item: id, class: holdClass, releaseWhen, reason, by, role } = body;
        state.items.set(id, { ...state.items.get(id), hold: { class: holdClass, releaseWhen, reason, by, role } });
        break;
      }
      case 'release':
        state.items.set(body.item, { ...state.items.get(body.item), hold: null });
        break;
      case 'close':
      case 'takeout': break; // copies: the branch ledger says these
      default: throw new Error('Unknown tracker event type');
    }
  }
  return state;
}

export function readTracker(db) {
  return project(trackerHistory(db));
}

function findItem(state, ref, field) {
  if (!field && state.items.has(ref)) return state.items.get(ref);
  const matches = [...state.items.values()].filter((item) => field ? item[field] === ref : item.branch === ref || item.cut === ref);
  need(matches.length <= 1, 'Ambiguous tracker item');
  return matches[0];
}

const legacyObservation = (state, ref) => [...state.observations.entries()].find(([item, sources]) =>
  item === ref || [...sources.values()].some((row) => row.branch === ref));

export function trackerAdmission(state, { ref, field, stage, tip, now = Date.now() }) {
  const item = ref ? findItem(state, ref, field) : null;
  const profile = item && profiles(item.profileVersion ?? PROFILE_VERSION).work[item.kind];
  const sequence = profile?.stages ?? stages;
  const prior = sequence[sequence.indexOf(stage) - 1];
  const sameTip = ['approved', 'building', 'joined', 'shipped'].includes(stage);
  if (item?.stage === stage && item.tip === tip && stage !== 'building' && stage !== 'shipped') return { item };
  if (item && item.stage === prior && (!sameTip || item.tip === tip)) return { item };
  const legacy = ref ? legacyObservation(state, item?.id ?? ref) : null;
  const exceptionItem = item?.id ?? legacy?.[0];
  const exception = legacy && state.exceptions.find((entry) => entry.item === exceptionItem && entry.gate === stage &&
    Date.parse(entry.expires) > now && entry.owner === state.signal?.owner);
  if (exception) return { item, exception };
  if (!item) throw new Error('Tracker has no work item for this gate');
  throw new Error(`Tracker requires ${prior} before ${stage}${sameTip ? ' at the exact tip' : ''}; current stage is ${item.stage}`);
}

const auxiliaryTools = Object.freeze({
  observation: 'adopt',
  failure: 'adopt',
  branch: 'branch-ledger',
  signal: 'branch-signal',
  exception: 'merge-owner',
});

const tipStages = Object.freeze(['approved', 'building']);

// Compare-and-set: the caller names the stage and tip it saw, and both must still be current.
function expectCurrent(current, request) {
  const { ref, expectedStage, expectedTip } = request;
  need(Object.hasOwn(request, 'expectedStage') && Object.hasOwn(request, 'expectedTip'),
    'expectedStage and expectedTip are required (null when the item holds none)');
  const stage = current?.stage ?? null;
  const tip = current?.tip ?? null;
  need(expectedStage === stage && expectedTip === tip,
    `Tracker conflict for ${ref}: expected stage ${expectedStage} at tip ${expectedTip}, but it is at stage ${stage} at tip ${tip}; stage ${expectedStage} is required before this move`);
}

function needOpen(current) {
  need(!current?.hold, `${current?.id} is held (${current?.hold?.class}): ${current?.hold?.releaseWhen}`);
}

class DryRun { constructor(result) { this.result = result; } }

const digestsOf = (receipt) => [receipt?.artifact, receipt?.failFirst?.artifact].filter(Boolean);
const reused = (events, body) => digestsOf(body.receipt).some((hash) => events.some((row) => digestsOf(row.body?.receipt).includes(hash)));

export function trackerWriter(db, action, options = {}) {
  try { return writeOnce(db, action, options); } catch (error) {
    if (error instanceof DryRun) return error.result;
    throw error;
  }
}

function writeOnce(db, action, { actors, identity, measured, dryRun = false, ended } = {}) {
  const binding = actors?.resolve(identity);
  need(binding, 'Unregistered tracker principal or tool');
  return transaction(db, () => {
    const events = trackerHistory(db);
    let state = project(events);
    const keys = new Map(events.map((event) => [event.key, event]));
    let active = true;

    function heldItem(request) {
      need(binding.tool === HOLD_TOOL, 'Holds are written by the hold tool');
      const current = state.items.get(request.ref);
      need(current, `No tracker item ${request.ref}`);
      return current;
    }

    function liveItem(request) {
      const current = state.items.get(request.ref);
      need(current, `No tracker item ${request.ref}`);
      expectCurrent(current, request);
      need(current.stage !== 'settled', `${current.id} is settled`);
      needOpen(current);
      return current;
    }

    function write(producer, actor, type, input, eventId, validate) {
      need(active, 'Tracker writer transaction has ended');
      need(producer === binding.tool && actor === binding.actor, 'Tracker principal cannot write as that actor or tool');
      const request = JSON.parse(json(input));
      const key = eventId === undefined ? digest(json([producer, actor, type, request])) : eventId;
      need(isId(key), 'Invalid tracker event id');
      const existing = keys.get(key);
      if (existing) {
        need(existing.producer === producer && existing.actor === actor && existing.type === type &&
          json(existing.request ?? existing.body) === json(request), 'Tracker event id was already used for another event');
        return existing.id;
      }
      const body = validate(request);
      need(!reused(events, body), 'A receipt digest cannot be used twice, by another item or another stage');
      const event = { version: 2, key, producer, identity: binding, type, body, request, measured };
      const row = { ...event, ...appendTracker(db, actor, event), actor };
      keys.set(key, row);
      events.push(row);
      state = project(events);
      return row.id;
    }

    try {
      const result = action({
        get state() { return structuredClone(state); },
        add(producer, actor, type, body, eventId) {
          need(type !== 'exception' && Object.hasOwn(auxiliaryTools, type) && auxiliaryTools[type] === producer,
            'Invalid tracker event type or tool');
          return write(producer, actor, type, body, eventId, (request) => {
            need(type !== 'signal' || request.owner === undefined || request.owner === actor,
              'The signal owner must be the bound actor');
            return request;
          });
        },
        subject(producer, actor, { eventId, profileVersion = PROFILE_VERSION, ...input }) {
          return write(producer, actor, 'subject', { ...input, profileVersion }, eventId, (body) => {
            const { id, stage, parent, receipt, tip } = body;
            const config = profiles(body.profileVersion);
            const kind = body.kind ?? stage;
            const profile = Object.hasOwn(config.subjects, kind) ? config.subjects[kind] : null;
            need(profile?.stages.includes(stage) && config.tools[stage] === producer && isId(id),
              'Invalid subject profile, stage or tool');
            need(!state.subjects.has(id), 'Subject id already exists');
            if (profile.parent) {
              need(state.subjects.get(parent)?.stage === profile.parent, 'Subject is missing its preceding stage');
            }
            validateReceipt(stage, receipt, tip, actor);
            if (stage === 'light-pm') need(isTip(tip), 'A light Product Manager entry requires its commit tip');
            return { ...body, kind };
          });
        },
        move(producer, actor, { eventId, details = {}, allowException = false, ...input }) {
          return write(producer, actor, 'stage', { ...input, details, allowException }, eventId, (request) => {
            const { ref, field, stage, profileVersion } = request;
            const tip = request.tip ?? null;
            need(isId(ref) && request.details && typeof request.details === 'object' &&
              !Array.isArray(request.details), 'Invalid work reference or details');
            need(tip === null ? !tipStages.includes(stage) : isTip(tip), `A valid tip is required at ${stage}`);
            const current = stage === 'picked' ? state.items.get(ref) : findItem(state, ref, field);
            expectCurrent(current, request);
            need(!ledgerStages.includes(stage), 'ready, joined and shipped are read from the branch ledger, never written here');
            // Only the ledger says that the work under this name has ended.
            const reuse = stage === 'picked' && request.details.reuse === true &&
              Boolean(current && (current.stage === 'settled' || ended?.(current)));
            if (!reuse) needOpen(current);
            const version = current?.profileVersion ?? profileVersion ?? PROFILE_VERSION;
            need(profileVersion === undefined || profileVersion === version, 'Tracker profile version cannot change');
            const config = profiles(version);
            const kind = (reuse ? null : current?.kind) ?? request.details.kind;
            const profile = Object.hasOwn(config.work, kind) ? config.work[kind] : null;
            need(profile?.stages.includes(stage) && config.tools[stage] === producer, 'Invalid work profile, stage or tool');
            const prior = profile.stages[profile.stages.indexOf(stage) - 1] ?? null;
            const item = current?.id ?? (stage === 'picked' ? ref : legacyObservation(state, ref)?.[0]);
            if (stage === 'picked') {
              const { owner, branch, cut, criteria, designs } = request.details;
              need(isId(owner) && (!branch || isId(branch)) && (!cut || isId(cut)), 'Invalid picked item');
              need(!current || reuse, `${ref} is already picked`);
              need(![...state.items.keys()].some((id) => id !== ref && same(id, ref)),
                `${ref} is already recorded under another spelling`);
              // `criteriaMissing` records the pick with the gap in plain sight; such an item is never sealed.
              need(Array.isArray(criteria) && criteria.every(isCriterion) &&
                Array.isArray(designs) && designs.every((id) => state.subjects.get(id)?.stage === 'design-gated') &&
                (!profile.links || request.details.criteriaMissing === true || (criteria.length && designs.length)),
              'Picked item needs criteria and gated designs');
            } else {
              need(stage !== 'sealed' || !current?.criteriaMissing,
                `${ref} has criteria missing: it cannot be sealed until they are linked`);
              need(stage !== 'sealed' || !current?.tip || tip === null || tip === current.tip,
                'The sealed tip differs from the item tip; only a reseal changes it');
              const admission = trackerAdmission(state, { ref, field, stage, tip });
              need(current?.stage !== stage && (current?.stage === prior || admission.exception) &&
                (!admission.exception || request.allowException === true), 'Invalid tracker stage transition');
            }
            need(stage !== 'building' || ![current?.receipts.sealed?.actor, current?.receipts.approved?.actor]
              .some((who) => same(who, actor)), 'The sealer and the approver of an item cannot build it');
            validateReceipt(stage, request.receipt, tip, actor, current);
            return { item, kind, profileVersion: version, stage, tip: tip ?? current?.tip ?? null, receipt: request.receipt,
              details: current || stage === 'picked' ? request.details : { ...request.details, branch: ref, legacy: true } };
          });
        },
        reseal(producer, actor, { eventId, ...input }) {
          return write(producer, actor, 'reseal', input, eventId, (request) => {
            const current = liveItem(request);
            need(producer === gateTools.sealed && ['approved', 'building'].includes(current.stage) && isTip(request.tip) &&
              request.tip !== current.tip, 'Only an approved or building item with changed sealed files can be resealed, at a new tip');
            validateReceipt('sealed', request.receipt, request.tip, actor, current);
            return { item: current.id, tip: request.tip, receipt: request.receipt };
          });
        },
        approve(producer, actor, { eventId, ...input }) {
          return write(producer, actor, 'approval', input, eventId, (request) => {
            const current = state.items.get(request.ref);
            const { commit, approver, files, noSealedTests } = request;
            need(producer === gateTools.approved && current, `No tracker item ${request.ref}`);
            needOpen(current);
            need(current.stage !== 'settled', `${current.id} is settled`);
            need(isTip(commit) && isId(approver) && files, 'An approval needs the full commit, an approver and a list');
            const { sealed, building } = current.receipts;
            need(![current.owner, sealed?.actor, sealed?.author, building?.actor].some((who) => same(who, approver)),
              'The approver may not be the owner, sealer or builder');
            return { item: current.id, commit, approver, files, ...(noSealedTests && { noSealedTests }) };
          });
        },
        // A work folder. A repeat of what the record already says adds nothing and answers null.
        folder(producer, actor, { eventId, receipt, ...input }) {
          need(binding.tool === 'adopt', 'Folder records are written by the adopt tool');
          const entry = folderEntry(events, input);
          if (!entry) return null;
          const written = receipt(entry);
          return write(producer, actor, 'branch', { folder: entry, receipt: written }, eventId, (body) => {
            checkFile(body.receipt);
            return body;
          });
        },
        // What `branch.mjs proof` read about a line's commit. Saying the same again adds nothing and answers null.
        proof(producer, actor, { eventId, receipt, ...entry }) {
          need(binding.tool === 'adopt', 'Line records are written by the adopt tool');
          need(text(entry.line) && isTip(entry.commit) && ['built', 'started', 'tested'].includes(entry.kind), 'Invalid line record');
          const last = events.findLast((event) => event.type === 'branch' && event.body.proof?.line === entry.line &&
            event.body.proof.kind === entry.kind);
          if (last && json(last.body.proof) === json(entry)) return null;
          return write(producer, actor, 'branch', { proof: entry, receipt: receipt(entry) }, eventId, (body) => {
            checkFile(body.receipt);
            return body;
          });
        },
        // Work said to be finished. What git and the ledger show of it is judged by tracker-settle.mjs before this.
        settle(producer, actor, { eventId, receipt, ...entry }) {
          need(binding.tool === 'adopt' && binding.role === 'pm', 'Only the PM settles work');
          const current = state.items.get(entry.item);
          need(current, `No tracker item ${entry.item}`);
          need(current.stage !== 'settled', `${current.id} is already settled`);
          needOpen(current);
          need(['in-main', 'replaced', 'nothing-there', 'record'].includes(entry.verdict) && text(entry.reason) && text(entry.proof),
            'A settle needs a verdict, a reason and its proof');
          return write(producer, actor, 'branch', { settle: entry, receipt: receipt(entry) }, eventId, (body) => {
            checkFile(body.receipt);
            return body;
          });
        },
        // Records work already under way at the stage it has provably reached. PM only.
        adopt(producer, actor, { eventId, ...input }) {
          return write(producer, actor, 'adopt', input, eventId, (request) => {
            need(binding.tool === 'adopt' && binding.role === 'pm', 'Only the PM adopts work');
            const { ref, workKind: kind, owner, branch, stage, commit, approver, files, noSealedTests } = request;
            const profile = profiles(PROFILE_VERSION).work;
            need(isId(ref) && isId(owner) && isId(branch), 'Adopt needs an item, an owner and a branch');
            need(![...state.items.keys()].some((id) => same(id, ref)), `${ref} is already recorded; its stages move one at a time`);
            need(Object.hasOwn(profile, kind) && profile[kind].stages.includes(stage) && !ledgerStages.includes(stage),
              'Invalid kind or stage to adopt');
            need(isTip(commit), 'Adopt needs the full evidence commit');
            need(!files || (isId(approver) && !same(approver, owner)), 'The approver may not be the owner');
            return { item: ref, kind, owner, branch, stage, evidence: commit, profileVersion: PROFILE_VERSION,
              note: ADOPTED_NOTE, ...(files && { approver, files }), ...(noSealedTests && { noSealedTests }) };
          });
        },
        link(producer, actor, { eventId, ...input }) {
          return write(producer, actor, 'link', input, eventId, (request) => {
            const current = liveItem(request);
            const { criteria = [], designs = [], workKind = current.kind } = request;
            need(producer === gateTools.picked, 'Links are written by the planner tool');
            need(workKind === current.kind ? current.criteriaMissing : current.kind === 'tooling' && ['cut', 'fix'].includes(workKind),
              'Only missing criteria are linked, and only tooling becomes a cut or a fix');
            need(criteria.every(isCriterion) && designs.every((id) => state.subjects.get(id)?.stage === 'design-gated') &&
              (workKind !== current.kind || (criteria.length && designs.length)), 'Linking needs criteria and gated designs');
            return { item: current.id, kind: workKind, criteria, designs };
          });
        },
        hold(producer, actor, { eventId, ...input }) {
          return write(producer, actor, 'hold', input, eventId, (request) => {
            const current = heldItem(request);
            const { holdClass, releaseWhen, reason } = request;
            need(!current.hold, `${current.id} is already held`);
            need(['pm', 'owner'].includes(binding.role), 'A builder, or a principal with no role, cannot place a hold');
            need([...pmHoldClasses, ...ownerHoldClasses].includes(holdClass), 'A hold class is required');
            need(binding.role === 'owner' || pmHoldClasses.includes(holdClass), 'This hold class is the owner\'s to place');
            need(text(releaseWhen) && text(reason), 'A release condition and a reason are required');
            return { item: current.id, class: holdClass, releaseWhen, reason, by: actor, role: binding.role };
          });
        },
        // An owner's hold, or any owner-class hold, is released by the PM with the owner's own words.
        release(producer, actor, { eventId, ...input }) {
          return write(producer, actor, 'release', input, eventId, (request) => {
            const current = heldItem(request);
            need(current.hold, `${current.id} has no hold`);
            need(binding.role !== 'builder', 'A builder cannot release a hold');
            need(binding.role === 'pm', 'Only the PM releases a hold; the owner\'s word comes through the PM');
            const { ownerSaid, saidAt, source, reason } = request;
            const ownerHold = current.hold.role === 'owner' || ownerHoldClasses.includes(current.hold.class);
            if (ownerHold) checkOwnerWords({ ownerSaid, saidAt, source });
            need(text(reason), 'A release reason is required');
            return { item: current.id, reason, by: actor, ownerSaid, saidAt, source };
          });
        },
        exception(actor, entry, eventId) {
          return write(auxiliaryTools.exception, actor, 'exception', entry, eventId, (request) => {
            need(state.signal?.owner === actor && request.owner === actor && text(request.reason) &&
              ['building', 'ready', 'joined', 'shipped'].includes(request.gate) &&
              Date.parse(request.expires) > Date.now() && legacyObservation(state, request.item)?.[0] === request.item,
            'An adopted item, current merge owner, gate, reason and future expiry are required');
            return request;
          });
        },
      });
      need(typeof result?.then !== 'function', 'Tracker writer requires a synchronous action');
      if (dryRun) throw new DryRun(result);
      return result;
    } finally {
      active = false;
    }
  });
}
