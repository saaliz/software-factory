// The heartbeat's script half: is the line merging? It costs no tokens, so a scheduler can run it often and wake a model
// only when there is something to act on (factory/harness/heartbeat.md). It judges by merges, not activity: on the first
// project an earlier heartbeat that counted commits and live slots said "moving" through nine hours with one merge.
//   node factory/tools/heartbeat.mjs                      prints "ok: <why>" (exit 0), or "act:" and one line per finding (exit 1)
//   node factory/tools/heartbeat.mjs --then "<command>"   when there is something to act on, runs the command (the super's beat)
// Findings, each with its threshold in factory/harness.json "heartbeat":
//   no merge on the main branch in noMergeHours (default 2): find why
//   a CI running past ciHungMinutes (default 40): check it, and stop it if it is hung
//   a job waiting for slots past waitHours (default 1): name its cause
//   a green CI logged after the last merge: chase its merge
//   a stale slot (its process gone): stuck
//   a lane named in factory/harness.json "lanes" with no slot held, no job waiting and no job ended in idleLaneMinutes
//   (default 60): nudge it, with its next package or what blocks it. One heartbeat, the super's, nudges; lanes run none.
import { need } from './config.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { laneOf, laneWords, list, slotDir, SUPER, waitingJobs } from './slots.mjs';

import { signals } from './signals.mjs';
import { readMergeQueue } from './handoffs.mjs';
import { supervision } from './supervise.mjs';

const MIN = 60_000, HOUR = 60 * MIN;

function config(cwd) {
  try { return JSON.parse(fs.readFileSync(path.join(cwd, 'factory', 'harness.json'), 'utf8')); } catch { return {}; }
}

export function thresholds(cfg = {}) {
  const h = cfg.heartbeat ?? {};
  return { noMergeHours: h.noMergeHours ?? 2, ciHungMinutes: h.ciHungMinutes ?? 40, waitHours: h.waitHours ?? 1, idleLaneMinutes: h.idleLaneMinutes ?? 60 };
}

/** When the main branch last moved, in ms: its newest first-parent commit (a merge, or a commit the super made there). */
export function lastMerge(cwd, main) {
  const r = spawnSync('git', ['log', main, '--first-parent', '-1', '--format=%ct'], { cwd, encoding: 'utf8' });
  const s = Number(r.stdout?.trim());
  return r.status === 0 && s ? s * 1000 : null;
}

/** The slot script's job log, oldest first. */
export function jobLog(dir = slotDir()) {
  try {
    return fs.readFileSync(path.join(dir, 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

const ago = (ms) => (ms >= HOUR ? `${(ms / HOUR).toFixed(1)} hours` : `${Math.round(ms / MIN)} minutes`);

/** { ok, findings, stuck } for a project at cwd. Every input can be given, for tests. */
export function beat(cwd, { now = Date.now(), dir = slotDir(), locks = list({ dir }), waits = waitingJobs({ dir }), log = jobLog(dir), mergeAt, cfg = config(cwd), words = laneWords(cwd) } = {}) {
  const t = thresholds(cfg);
  const main = need(cfg, 'mainBranch');
  const merged = mergeAt === undefined ? lastMerge(cwd, main) : mergeAt;
  const findings = [], stuck = [];
  if (!merged || now - merged > t.noMergeHours * HOUR) findings.push(`no merge on ${main} in ${merged ? ago(now - merged) : 'its history'}: find why`);
  for (const l of locks) {
    if (!l.live) { stuck.push(`stale slot ${l.slot} ${l.label ?? ''}`.trim()); continue; }
    if (l.slot.startsWith('ci-') && l.at && now - Date.parse(l.at) > t.ciHungMinutes * MIN) findings.push(`CI ${l.label ?? l.slot} running ${ago(now - Date.parse(l.at))}: check it, and stop it if it is hung`);
  }
  for (const w of waits) if (w.live && w.since && now - Date.parse(w.since) > t.waitHours * HOUR) findings.push(`${w.label ?? 'a job'} waiting ${ago(now - Date.parse(w.since))} for a ${w.kind} slot: name its cause`);
  const green = [...new Set(log.filter((e) => e.kind === 'ci' && e.code === 0 && e.ended && Date.parse(e.ended) > (merged ?? 0)).map((e) => e.label))];
  for (const g of green) findings.push(`green CI ${g}, not merged since: chase its merge`);
  findings.push(...stuck.map((s) => `${s}: stuck`));
  const accounted = new Set();
  const queue = readMergeQueue(cwd);
  if (fs.existsSync(path.join(cwd, 'tmp/ci/factory-signals')) || queue.problem ||
      queue.items.some(item => item.state !== 'merged' && (item.handoff || item.state === 'ready'))) {
    const status = signals(cwd, { now: () => now, staleMinutes: cfg.heartbeat?.supervisorStaleMinutes ?? 30 }).refresh();
    const {actions, holds} = supervision(status, {queue});
    for (const hold of holds) if (hold.state === 'held') accounted.add(hold.lane);
    for (const run of status.runs) if (run.state === 'running') accounted.add(run.lane);
    for (const job of status.jobs) {
      const age = now - Date.parse(job.observedAt);
      if (age >= 0 && age <= status.staleMinutes * MIN) accounted.add(job.lane);
    }
    for (const action of actions) {
      accounted.add(action.lane);
      const label = action.lane ? 'lane ' + action.lane : 'merge queue';
      if (action.action === 'reconcile_unclaimed_successor') findings.push(label + ' · ' + action.item + ': verify the successor claim or record the hold');
      if (action.action === 'inspect_merge_queue') findings.push('inspect merge queue: ' + action.reason);
      if (action.action === 'review_completed_work') findings.push(label + ' · ' + action.run + ': review completed work and hand it on');
      if (action.action === 'prepare_next_step') findings.push(label + ': ready for its next step: ' + action.next);
    }
    if (status.supervisor === 'stale') findings.push('supervisor heartbeat stale: resume supervision');
    for (const i of status.incidents.filter(i => !i.acknowledged)) findings.push(i.lane + ' ' + i.kind + ': ' + i.owner + ' to acknowledge');
    for (const q of status.questions.filter(q => q.state === 'needs_answer')) findings.push(q.run + ' needs answer: ' + q.id);
    for (const r of status.runs.filter(r => r.state === 'stale')) findings.push(r.run + ' worker lease expired: check its process');
    for (const e of status.errors) findings.push(e.run + ' signal relay: ' + e.message);
    for (const r of status.runs.filter(r => !r.acknowledged)) for (const p of r.proofs.filter(p => p.failed)) findings.push(r.run + ' ' + p.gate + ' failed at ' + p.revision);
  }
  const laneOfJob = (j) => j.lane ?? laneOf(j.label, words);
  for (const lane of [...new Set(Object.values(words))].filter((l) => l !== SUPER).sort()) {
    const busy = accounted.has(lane) || locks.some((l) => l.live && laneOfJob(l) === lane) || waits.some((w) => w.live && laneOfJob(w) === lane);
    const last = Math.max(0, ...log.filter((e) => laneOfJob(e) === lane && e.ended).map((e) => Date.parse(e.ended)));
    if (!busy && now - last > t.idleLaneMinutes * MIN) findings.push(`lane ${lane} idle ${last ? `${ago(now - last)} since its last job` : 'with no job in the log'}: nudge it, with its next package or what blocks it`);
  }
  return { ok: findings.length === 0, findings, sinceMerge: merged ? now - merged : null };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--then');
  const then = i >= 0 ? args[i + 1] : undefined;
  const r = beat(process.cwd());
  if (r.ok) { console.log(`ok: last merge ${ago(r.sinceMerge)} ago, nothing waiting or hung`); process.exit(0); }
  console.log('act:');
  r.findings.forEach((f) => console.log(`  ${f}`));
  if (!then) process.exit(1);
  const child = spawn(then, { stdio: 'inherit', shell: true });
  child.on('exit', (c) => process.exit(c ?? 1));
}
