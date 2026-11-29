import fs from 'node:fs';
import path from 'node:path';

// The merge queue is optional. A malformed publication must stay visible until repaired.
export function readMergeQueue(root) {
  try {
    const file = path.join(root, 'tmp/ci/main-merge-queue.json');
    const queue = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (!Array.isArray(queue?.items) || queue.items.some(item =>
      !nonblank(item?.name) || !['waiting', 'ready', 'merged'].includes(item.state))) {
      throw Error('Expected named merge queue items with a release state');
    }
    return {items: queue.items};
  } catch (error) {
    if (error.code === 'ENOENT') return {items: []};
    return {items: [], problem: error.message};
  }
}

const nonblank = value => typeof value === 'string' && value.trim().length > 0;

/** Recompute each item's disposition from observed evidence on every check. */
export function handoffChecks(snapshot, items) {
  const now = Date.parse(snapshot.at);
  const fresh = stamp => {
    const age = now - Date.parse(stamp);
    return age >= 0 && age <= snapshot.staleMinutes * 60_000;
  };
  const runs = new Map(snapshot.runs.map(run => [run.run, run]));
  const assignedLane = item => item.lane ?? item.handoff?.lane ?? runs.get(item.handoff?.run)?.lane;
  const pending = items.filter(item => item.state !== 'merged' && (item.handoff || item.state === 'ready'));
  const slotKey = item => JSON.stringify([assignedLane(item), item.handoff?.slotLabel]);
  const slots = new Map();
  for (const item of pending) {
    if (nonblank(item.handoff?.slotLabel)) slots.set(slotKey(item), (slots.get(slotKey(item)) ?? 0) + 1);
  }
  const checks = [];
  for (const item of pending) {
    const handoff = item.handoff ?? {};
    const run = runs.get(handoff.run);
    const lane = assignedLane(item);
    const worker = run && run.lane === lane && run.state === 'running' && fresh(run.leaseAt);
    const job = lane && slots.get(slotKey(item)) === 1 && snapshot.jobs?.find(job =>
      job.lane === lane && job.label === handoff.slotLabel && fresh(job.observedAt) &&
      ['queued', 'running'].includes(job.state));
    const hold = handoff.hold;
    const holdTime = hold?.since === null ? hold.observedSince : hold?.since;
    const held = hold && [hold.owner, hold.reason, hold.resumeOn].every(nonblank) &&
      nonblank(holdTime) && Date.parse(holdTime) <= now &&
      (hold.retryAt === undefined || Date.parse(hold.retryAt) > now);
    checks.push({
      lane, item: item.name, owner: handoff.owner ?? item.owner, run: handoff.run,
      slotLabel: handoff.slotLabel, next: handoff.next ?? item.next,
      state: worker ? 'running' : job ? job.state : held ? 'held' : 'unclaimed',
      ...(held ? {hold} : {}),
    });
  }
  return checks;
}
