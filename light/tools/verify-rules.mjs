// The verify rules: the one verdict the line applies to a gated item, and the checks behind approve, audit and the overrides.
// Lifted from the first project's verdict library (proven there on its gated cuts, 1-8 Dec 2026). Pure: no git, no machine, no clock;
// verify.mjs feeds it data and prints what it returns. Rules that read a project name (a criterion id, a test path, a records
// path, a test's module) are made by makeRules(line), line being loadLine()'s compiled factory/line.json; the rest need none.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------- rules that need no project name

/** The first line of a QA answer is the verdict: CLEAR or NOT CLEAR (anything else counts as not clear). */
export const qaFirstLine = (text) => (String(text).replace(/^﻿/, '').split(/\r?\n/).find((l) => l.trim()) ?? '').trim();

/** The text of a collected gate-job folder (last 400 KB of each file) and whether it holds any output besides the receipt. */
export function stageText(dir) {
  let text = '', hasOutput = false;
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f); let st; try { st = fs.statSync(p); } catch { continue; }
      if (!st.isFile()) { hasOutput = true; continue; }
      const buf = fs.readFileSync(p);
      if (!/^receipt-/.test(f) && buf.length) hasOutput = true;
      text += `${buf.subarray(Math.max(0, buf.length - 400_000)).toString('utf8')}\n`;
    }
  } catch { /* unreadable folder: no output */ }
  return { text, hasOutput };
}

/** Why a failed gate job is infrastructure ('' when it is not): killed by a watchdog, no output at all, or its text matches the line's infra.gate. */
export function gateInfraReason({ text = '', killed = false, hasOutput = true } = {}, gateRe = null) {
  if (killed) return 'watchdog JOB-KILLED';
  if (!hasOutput) return 'no output at all';
  const m = gateRe?.exec(String(text));
  return m ? m[0].slice(0, 80) : '';
}

/** Rows of one sealed result -> [{ code, state, name, tests }], state PASS | MISS | NOT RUN | DEFERRED | HELD. NOT RUN is never PASS; deferred and held are not misses. */
export function stateRows(rows, held = new Set()) {
  return (rows ?? []).map((r) => {
    const res = String(r.result);
    const state = res === 'passed' ? 'PASS' : res === 'deferred' ? 'DEFERRED' : held.has(r.code) ? 'HELD' : res === 'not run' ? 'NOT RUN' : 'MISS';
    return { code: r.code, state, name: String(r.name ?? '').slice(0, 70), tests: r.tests ?? 0 };
  });
}

const qaBad = (qa) => qa && !qa.stale && !qa.infra && !qa.pending && !/^CLEAR\b/.test(qa.first);
const TRIAGE_WAITS = ['not-built', 'wiring', 'suspect-test'];

/**
 * The verdict. in: { sealed: { rows, infra, stale, pending }, quick: { result, steps[], infra, stale, pending }, qa: { first, notClear[], infra, stale, pending },
 * classes: {code: class}, secondInfra, counterfactual: { needed, recorded, green[] }, triage: {code: { class, owner, waitsOn }} }.
 * out: { verdict: PASS | FAIL | INFRA-RETRY | PENDING, reasons[], rerun[], action, failing[], noCounterfactual? }.
 * A stale or infrastructure stage is rerun, never red. A stage not run yet is PENDING, never PASS; real evidence on the other stages still decides.
 * Every stage clean: PASS needs a recorded counterfactual on the built candidate (a test goes red when the real input is broken).
 */
function decideCore({ sealed, quick, qa, classes = {}, secondInfra = false, counterfactual = null, triage = {}, limit = ROUND_LIMIT }) {
  const stages = [['sealed', sealed], ['quick', quick], ['qa', qa]];
  const usable = (st) => st && !st.stale && !st.infra && !st.pending;
  const allMisses = usable(sealed) ? sealed.rows.filter((r) => r.state === 'MISS' || r.state === 'NOT RUN') : [];
  // Triage: only class code is the builder's miss. Not-built waits (PENDING); wiring and suspect-test name their owner.
  const tri = (r) => triage[r.code]?.class;
  const misses = allMisses.filter((r) => !TRIAGE_WAITS.includes(tri(r)));
  const rerun = [], pending = [];
  for (const [cls, label] of [['not-built', 'not built yet'], ['wiring', 'wiring or setup'], ['suspect-test', 'suspect test']]) {
    const rs = allMisses.filter((r) => tri(r) === cls);
    if (!rs.length) continue;
    const t0 = triage[rs[0].code];
    pending.push(cls === 'not-built' ? `${rs.length} criteria wait on ${[...new Set(rs.map((r) => triage[r.code].waitsOn).filter(Boolean))].slice(0, 3).join(', ')} (${label})` : `${rs.length} criteria are ${label}: owner ${t0.owner ?? 'none'}`);
  }
  for (const [n, st] of stages) {
    if (!st || st.pending) pending.push(st?.pending ?? `submit the ${n} run`);
    else if (st.stale) rerun.push(`${n} result is not on the tip`);
    else if (st.infra) rerun.push(`${n}: ${st.infra}`);
  }
  const infraMisses = misses.length && misses.every((r) => classes[r.code] === 'infra');
  if (infraMisses) rerun.push(`all ${misses.length} sealed misses are infrastructure messages`);
  const reasons = [];
  // A sealed run that scored no criterion at all is not a pass: 0 of 0 is nothing proven.
  if (usable(sealed) && !(sealed.rows ?? []).length) reasons.push('the sealed run scored no criterion (0 of 0): it proves nothing');
  if (misses.length && !infraMisses) reasons.push(`${misses.length} sealed criteria missed (${misses.filter((r) => r.state === 'NOT RUN').length} not run)`);
  if (usable(quick) && quick.result !== 'green') reasons.push(`quick is ${quick.result}${quick.steps?.length ? ` at ${quick.steps.join(', ')}` : ''}`);
  if (qaBad(qa)) reasons.push(`QA says "${(qa.first || 'nothing').slice(0, 40)}"${qa.notClear?.length ? ` (${qa.notClear.length} criteria NOT CLEAR)` : ''}`);
  const retry = secondInfra ? 'second infrastructure failure on this tip: report to the orchestrator, no third run' : 'rerun it once (job name -ir1); infrastructure and stale results are never red';
  if (reasons.length) {
    const by = (c) => misses.filter((r) => classes[r.code] === c).length;
    const code = by('code'), input = by('seal') + by('requirement'), unsure = misses.filter((r) => !['code', 'seal', 'requirement', 'infra'].includes(classes[r.code])).length;
    const quickBad = usable(quick) && quick.result !== 'green';
    const steps = [];
    if (code || quickBad || qaBad(qa)) steps.push(`resume the builder with these failures (${code} code misses${quickBad ? ', the red quick steps' : ''}${qaBad(qa) ? ', the QA NOT CLEAR lines' : ''}); closed loop, at most ${limit} rounds`);
    if (input) steps.push(`repair the input first for the ${input} seal/requirement misses: the sealer reseals or the planner re-plans, then rerun sealed`);
    if (unsure) steps.push(`${unsure} misses are code? (uncertain): reproduce one by hand before resuming the builder`);
    if (rerun.length) steps.push(`also rerun: ${rerun.join('; ')}`);
    if (pending.length) steps.push(`also pending: ${pending.join('; ')}`);
    const failing = [...new Set([...(infraMisses ? [] : misses.filter((r) => classes[r.code] !== 'infra').map((r) => r.code)), ...(qaBad(qa) ? qa.notClear ?? [] : [])])];
    return { verdict: 'FAIL', reasons, rerun, action: steps.join('; ') || 'the sealed run must score at least one criterion: the sealer repairs the tests or their command, then rerun sealed', failing };
  }
  if (rerun.length) return { verdict: 'INFRA-RETRY', reasons: rerun, rerun, action: retry };
  if (pending.length) return { verdict: 'PENDING', reasons: pending, rerun, action: pending.join('; ') };
  const cf = counterfactual ?? { needed: 1, recorded: 0, green: [] };
  if (cf.green?.length) return { verdict: 'FAIL', reasons: [`counterfactual stayed green for ${cf.green.join(', ')}: those tests prove nothing`], rerun, action: 'repair the input: the sealer reseals those tests, then run counterfactual again', failing: [...cf.green] };
  if (cf.recorded < cf.needed) return { verdict: 'FAIL', reasons: [`no recorded counterfactual on the built candidate (${cf.recorded} of ${cf.needed})`], rerun, action: 'run counterfactual: break the real input for a sampled criterion and record that its test goes red', noCounterfactual: true };
  return { verdict: 'PASS', reasons: ['sealed all passed or held/deferred, quick green, QA CLEAR, counterfactual recorded'], rerun, action: 'ready to merge' };
}

/** Author names of a commit: its git author plus every Co-Authored-By trailer (names only, lower-cased). */
export function authorsOf(authorName, body = '') {
  const names = [authorName, ...[...String(body).matchAll(/^Co-Authored-By:\s*(.+?)\s*(?:<[^>]*>)?\s*$/gim)].map((m) => m[1])];
  return [...new Set(names.filter(Boolean).map((n) => n.trim().toLowerCase()))];
}

/** The recorded APPROVE lines of a commit: lines "APPROVE <sha-or-prefix> <reviewer>" in the approvals log. -> [reviewer] */
export function approvalsFor(logText, sha) {
  const out = [];
  for (const l of String(logText).split(/\r?\n/)) {
    const m = /^APPROVE\s+([0-9a-f]{7,40})\s+(.+?)(?:\s+at\s+\S+)?\s*$/.exec(l.trim());
    if (m && (sha.startsWith(m[1]) || m[1].startsWith(sha))) out.push(m[2].trim());
  }
  return out;
}

/** { ok, reasons[] }: an approval exists, and not every approving reviewer is one of the change's authors. */
export function reviewerIndependent(authors, reviewers) {
  const au = new Set((authors ?? []).map((a) => a.toLowerCase()));
  if (!reviewers?.length) return { ok: false, reasons: ['no recorded APPROVE line for this commit'] };
  const same = reviewers.filter((r) => au.has(r.toLowerCase()));
  return same.length === reviewers.length ? { ok: false, reasons: [`the only reviewer ${same[0]} is an author of the change`] } : { ok: true, reasons: [] };
}

/** Two quick records' steps compared: moved rows (colour changed, appeared or vanished), unexpected = moved and not named, idle = named and not moved. */
export function quickDiff(previous, next, named = []) {
  const colour = (q) => new Map((q?.steps ?? []).map((s) => [s.step, s.result]));
  const a = colour(previous), b = colour(next);
  const moved = [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));
  const nm = new Set(named);
  return { moved, unexpected: moved.filter((k) => !nm.has(k)), idle: named.filter((k) => !moved.includes(k)) };
}

const uniqSorted = (xs) => [...new Set((xs ?? []).map((x) => String(x).trim()).filter(Boolean))].sort();

/** The brief file of a job among file names (NN-<job>.md); .hold and .prev files never match. Earlier names win. */
export const findBrief = (names, job) => names.find((n) => /^\d+-/.test(n.split('/').pop()) && n.split('/').pop().replace(/^\d+-/, '') === `${job}.md`) ?? null;

/** A plan may change only its Held task lines, Merge and Version lines: the changed lines of a --unified=0 diff that break that. */
export const planLinesOutsideHeld = (diff) => String(diff).split(/\r?\n/).filter((l) => /^[+-][^+-]/.test(l) && !/^[+-](- T\d+\b|Merge: |Version: |## Held)/.test(l));

/** Boot report lines "<Module>: built N, stubbed M, absent K" -> Map(normalised module -> { module, built, stubbed, absent }). Null when there is no text. */
export function parseBootReport(text) {
  if (text == null) return null;
  const out = new Map();
  for (const m of String(text).matchAll(/^([A-Za-z][\w .-]*?):\s*built\s+(\d+),\s*stubbed\s+(\d+)(?:,\s*absent\s+(\d+))?/gm)) out.set(norm(m[1]), { module: m[1].trim(), built: +m[2], stubbed: +m[3], absent: +(m[4] ?? 0) });
  return out;
}
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** The latest triage dispute for each test of an item (JSON lines { cut, test, class, evidence, by }); a line by "arbiter" is final. -> Map(test -> line) */
export function parseDisputes(text, cut) {
  const out = new Map();
  for (const l of String(text ?? '').split(/\r?\n/)) {
    let d; try { d = JSON.parse(l); } catch { continue; }
    if (!d || d.cut !== cut || !d.test || d.kind === 'qa-false' || d.kind === 'fail-first-override') continue;
    if (out.get(d.test)?.by === 'arbiter' && d.by !== 'arbiter') continue;
    out.set(d.test, d);
  }
  return out;
}

/** Class counts of triage rows. */
export const classCounts = (rows) => rows.reduce((a, r) => (a[r.class] = (a[r.class] ?? 0) + 1, a), {});

/** One class per criterion from the classes of its tests: code beats wiring beats suspect-test beats not-built (the strictest owner decides). */
export const criterionClass = (classes) => ['code', 'wiring', 'suspect-test', 'not-built', 'infra'].find((c) => classes.includes(c)) ?? null;

/** A seal record's hash of a test file's text: sha256 with line endings normalised. */
export const sealHash = (text) => crypto.createHash('sha256').update(String(text).replace(/\r\n/g, '\n')).digest('hex');

const SEAL_ROW = /^\|\s*`([^`]+)`\s*\|\s*([0-9a-f]{64})\s*\|\s*$/;
/**
 * A reseal (a test fix moves a seal record's hash). diff = --unified=0 diff of the seal record; textAt(file) = the file's text at the commit, or null.
 * Accepted only when every changed line is a hash row (or a "Resealed ..." note, or blank), every removed row has an added row for the same file,
 * and every added hash equals the real hash of its file at the commit. -> { ok, verified[], problems[] }
 */
export function checkReseal(diff, textAt) {
  const removed = new Map(), added = new Map(), problems = [];
  for (const l of String(diff).split(/\r?\n/)) {
    if (!/^[+-]/.test(l) || /^(\+\+\+|---)/.test(l)) continue;
    const m = SEAL_ROW.exec(l.slice(1));
    if (!m && (/^\s*$/.test(l.slice(1)) || (l[0] === '+' && /^(Resealed |### Reseal)/.test(l.slice(1))))) continue;
    if (!m) { problems.push(`a line other than a hash row changes: ${l.slice(0, 60)}`); continue; }
    (l[0] === '+' ? added : removed).set(m[1].replace(/\\/g, '/'), m[2]);
  }
  for (const f of removed.keys()) if (!added.has(f)) problems.push(`the row of ${f} is removed`);
  const verified = [];
  for (const [f, h] of added) {
    const t = textAt(f);
    if (t == null) problems.push(`${f} does not exist at the commit`);
    else if (sealHash(t) !== h) problems.push(`hash of ${f} is not the actual hash`);
    else verified.push(f);
  }
  if (!added.size && !problems.length) problems.push('no hash row changes');
  return { ok: !problems.length, verified, problems };
}

/** A plan file may change only inside its "## Held" section, plus Merge and Version lines; every other section must be identical. -> { ok, problems[] } */
export function heldOnlyChange(before, after) {
  const split = (t) => {
    const out = [{ head: '', lines: [] }];
    for (const l of String(t).replace(/\r\n/g, '\n').split('\n')) { if (/^## /.test(l)) out.push({ head: l.trim(), lines: [] }); else out[out.length - 1].lines.push(l); }
    return out;
  };
  const strip = (lines) => lines.filter((l) => !/^(Merge: |Version: )/.test(l));
  const keep = (x) => x.filter((s) => !/^## Held\b/.test(s.head));
  const A = keep(split(before)), B = keep(split(after)), problems = [];
  if (A.length !== B.length || A.some((s, i) => s.head !== B[i].head)) problems.push('a section other than Held was added, removed or renamed');
  else for (let i = 0; i < A.length; i++) if (strip(A[i].lines).join('\n').replace(/\s+$/, '') !== strip(B[i].lines).join('\n').replace(/\s+$/, '')) problems.push(`the section "${A[i].head || 'top'}" changes outside Held, Merge and Version lines`);
  return { ok: !problems.length, problems };
}

const normName = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The reviewer's name from an APPROVE line: "APPROVE <sha> <name>", "<name>: APPROVE ...", "<name> APPROVE ...". '' when none can be read. */
export function reviewerName(line) {
  const s = String(line ?? '').trim();
  const sha = /^APPROVE\s+[0-9a-f]{7,40}\s+(.+?)(?:\s+at\s+\S+)?$/i.exec(s);
  if (sha) return sha[1].trim();
  const before = s.split(/\bAPPROVE\b/i)[0].replace(/[:—–-]+\s*$/, '').trim();
  if (before) return before;
  return s.replace(/^APPROVE\b[:\s]*/i, '').split(/[:;—]/)[0].trim();
}
const sameName = (a, b) => { const x = normName(a), y = normName(b); return !!x && !!y && (x === y || (x.length >= 3 && y.includes(x)) || (y.length >= 3 && x.includes(y))); };

/**
 * decide() with QA overrides: only criteria QA named NOT CLEAR that an override covers are dropped. All covered: QA counts as CLEAR.
 * Then the round rule (withRounds). in: decideCore's input plus { qaOverrides[], history[], cut }.
 */
export function decide(args) {
  const { qa, qaOverrides = [] } = args;
  let qa2 = qa, overridden = [];
  if (qa && qaBad(qa) && qa.notClear?.length && qaOverrides.length) {
    const ov = new Map(qaOverrides.map((o) => [o.criterion, o]));
    overridden = qa.notClear.filter((c) => ov.has(c)).map((c) => ov.get(c));
    const left = qa.notClear.filter((c) => !ov.has(c));
    qa2 = left.length ? { ...qa, notClear: left } : { ...qa, first: 'CLEAR', notClear: [] };
  }
  const r = withRounds(decideCore({ ...args, qa: qa2 }), args);
  if (!overridden.length) return { ...r, overridden: [] };
  const notes = overridden.map((o) => `QA overridden: ${o.criterion} (${o.by}, ${reviewerName(o.reviewer) || o.reviewer})`);
  return { ...r, overridden: overridden.map((o) => ({ criterion: o.criterion, by: o.by, reviewer: reviewerName(o.reviewer) || o.reviewer })), reasons: [...r.reasons, ...notes] };
}

// ---- rounds and the audit: at most three FAIL rounds to the builder, then an independent audit, never a fourth round.
// History entries, oldest first: a FAIL round { commit, date, failing[], classes{} }, an audit { date, audit: { by, lines[] } }, or a pass { commit, date, pass: true }.
/** Failed build rounds before the audit, where factory/line.json names no "rounds". */
export const ROUND_LIMIT = 3;
export const AUDIT_CLASSES = ['requirement', 'seal', 'code', 'brief'];

/** { fails[]: the FAIL rounds of the current count, audit: the audit that started it, or null } */
export function roundState(history = []) {
  let fails = [], audit = null;
  for (const e of history) {
    if (e.pass) { fails = []; audit = null; } else if (e.audit) { fails = []; audit = e.audit; } else fails.push(e);
  }
  return { fails, audit };
}
const auditLine = (l) => `${l.id} | ${l.class} | ${l.repair}`;

/** The round rule on top of a verdict: adds { round, auditRequired, record } and rewrites the action when the builder may not be resumed. */
function withRounds(core, { history = [], sealed, classes = {}, cut = '<item>', limit = ROUND_LIMIT }) {
  const { failing = [], noCounterfactual = false, ...r } = core;
  const commit = sealed && !sealed.stale && !sealed.infra && !sealed.pending ? sealed.commit : null;
  const failed = r.verdict === 'FAIL' && !noCounterfactual;
  const before = roundState(history);
  let record = null;
  if (commit && failed && !history.some((e) => !e.pass && !e.audit && e.commit === commit)) record = { commit, failing, classes: Object.fromEntries(failing.map((c) => [c, classes[c] ?? null])) };
  if (commit && r.verdict === 'PASS' && (before.fails.length || before.audit)) record = { commit, pass: true };
  const { fails, audit } = record ? roundState([...history, record]) : before;
  const due = fails.length >= limit && !noCounterfactual && r.verdict !== 'PASS';
  let action = r.action;
  if (due && audit) action = `to the orchestrator with the audit lines, no further round: ${audit.lines.map(auditLine).join('; ')}`;
  else if (due) action = `audit, no ${limit === 3 ? 'fourth round' : `round ${limit + 1}`} to the builder: failing ${fails.at(-1).failing.join(', ') || '(no criterion: see why)'}; a reader who did not build, seal or approve this item writes one line each (id | ${AUDIT_CLASSES.join(' or ')} | repair), then: verify.mjs audit ${cut} --record <file> --by <reader>`;
  else if (failed && audit && !fails.length) action = `audit recorded: send each repair to its owner, then the item runs again as round 1: ${audit.lines.map(auditLine).join('; ')}`;
  return { ...r, action, round: fails.length, auditRequired: due && !audit, record };
}

/** --tip <sha>: the commit a verdict judges. Without it, the item's own candidate tip; with it, that commit (an integration tip). */
export function judgedTip(entryTip, tipArg, resolve) {
  if (!tipArg) return { tip: entryTip, integration: false };
  const t = resolve(tipArg);
  if (!t) throw new Error(`--tip ${tipArg} is not a commit here`);
  return { tip: t, integration: !!entryTip && t !== entryTip };
}

/** The job name whose fail-first record approve reads: the item's own, or --ff-job <name> (a plain job name: it becomes a file name). */
export function ffRecordName(job, ffJob) {
  if (ffJob === undefined || ffJob === null || ffJob === false) return job;
  if (typeof ffJob !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,80}$/i.test(ffJob)) throw new Error(`--ff-job must be a job name (letters, digits, - and _), got ${JSON.stringify(ffJob)}`);
  return ffJob;
}

/**
 * The tip a counterfactual record is stamped with. Without --tip: the item's own tip, which the run must contain. With --tip: that commit, which the
 * run must contain too, so a record is never stamped on a tip its run was not built on. resolve(ref) -> sha or null; descends(a, b) -> a is an ancestor of b.
 */
export function cfStampTip(entryTip, tipArg, run, resolve, descends) {
  if (tipArg === undefined || tipArg === null || tipArg === false) {
    if (!entryTip) throw new Error('the item has no tip in the state to check the run against: pass --tip <sha> (the integration tip the run was built on)');
    const tipSha = resolve(entryTip), runSha0 = run ? resolve(run) : null;
    if (!tipSha || !runSha0) throw new Error(`the item tip ${entryTip} or the run commit ${run} is not a commit here: pass --tip <sha> (the integration tip the run was built on)`);
    if (!descends(tipSha, runSha0)) throw new Error(`the run ${runSha0.slice(0, 9)} does not contain the item tip ${tipSha.slice(0, 9)}: pass --tip <sha> (the integration tip the run was built on)`);
    return { tip: tipSha };
  }
  if (typeof tipArg !== 'string' || !tipArg) throw new Error('--tip needs a commit');
  const tip = resolve(tipArg);
  if (!tip) throw new Error(`--tip ${tipArg} is not a commit here`);
  const runSha = run ? resolve(run) : null;
  if (!runSha) throw new Error(`the run commit ${run} is not a commit here, so it cannot be shown to contain --tip ${tipArg}`);
  if (!descends(tip, runSha)) throw new Error(`the run ${runSha.slice(0, 9)} does not contain --tip ${tip.slice(0, 9)}: the record cannot be stamped on a tip the run was not built on`);
  return { tip };
}

/** fail-first-override: an arbiter's line turns ONE criterion's wrong-reason fail-first row into expected-fail; nothing else moves. */
export function applyFfOverrides(ff, overrides) {
  const counts = { ...(ff?.counts ?? {}) };
  const overridden = [];
  for (const r of ff?.rows ?? []) {
    const o = overrides?.get?.(r.code);
    if (r.kind !== 'wrong-reason' || !o) continue;
    counts.wrongReason = Math.max(0, (counts.wrongReason ?? 0) - 1); counts.expectedFail = (counts.expectedFail ?? 0) + 1;
    overridden.push({ criterion: r.code, by: o.by, reviewer: reviewerName(o.reviewer) || o.reviewer, was: String(r.why ?? '').slice(0, 120) });
  }
  return { counts, overridden };
}

// ---------------------------------------------------------------- rules that read the line

/** The rules that read a project name, bound to one line (loadLine()'s compiled factory/line.json). */
export function makeRules(L) {
  const ID = L.criterion.id;
  const isId = (c) => L.rx.id.test(String(c ?? ''));
  const idsIn = (text) => String(text ?? '').match(new RegExp(ID, 'g')) ?? [];
  const slash = (p) => String(p).replace(/\\/g, '/');
  const any = (list, p) => list.some((r) => r.test(slash(p)));

  /** QA answer lines "<id> | CLEAR|NOT CLEAR | why" -> [{ code, notClear }]. */
  const parseQa = (text) => {
    const re = new RegExp(`^\\s*(${ID})\\s*\\|\\s*(NOT CLEAR|CLEAR)\\s*\\|`, 'i');
    return String(text).split(/\r?\n/).map((l) => re.exec(l)).filter(Boolean).map((m) => ({ code: m[1], notClear: /^not/i.test(m[2]) }));
  };

  /**
   * A plan's task lines: `T<n> outcome · criteria a, b · sealed tests path#Token, ... · files ...` (other fields may follow).
   * -> [{ id, codes[], sealed: [{ file, token }] }]; a line without " · criteria " is not a task.
   */
  const parseTasks = (text) => {
    const out = [];
    for (const l of String(text).replace(/\r\n/g, '\n').split('\n')) {
      const head = /^(?:-\s+)?(T\d+)\s+(.*)$/.exec(l);
      if (!head || !/ · criteria /.test(l)) continue;
      const field = (name) => new RegExp(` · ${name} (.*?)(?= · (?:files|depends on|pattern|machine|size|criteria|sealed tests|done when) |$)`).exec(l)?.[1];
      const split = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      const sealed = split(field('sealed tests')).map((s) => { const i = s.lastIndexOf('#'); return i > 0 ? { file: s.slice(0, i), token: s.slice(i + 1) } : { file: s, token: '' }; });
      out.push({ id: head[1], codes: split(field('criteria')).filter(isId), sealed });
    }
    return out;
  };

  /** Criteria a plan holds back: the ids on its `## Held` lines, plus the codes of any task (T12) named there. Held is not a miss. */
  const heldCodes = (planText, tasks = []) => {
    const m = /^## Held[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(String(planText).replace(/\r\n/g, '\n'));
    if (!m) return new Set();
    const out = new Set(idsIn(m[1]));
    for (const line of m[1].split('\n')) {
      const id = /^(?:-\s+)?(T\d+)\b/.exec(line)?.[1];
      if (id) for (const t of tasks.filter((x) => x.id === id)) t.codes.forEach((c) => out.add(c));
    }
    return out;
  };

  const isTestPath = (p) => L.isTestPath(p);
  const isSealRecord = (p) => any(L.rx.seals, p);
  const isPlanRecord = (p) => any(L.rx.plans, p);
  const isRecordsPath = (p) => any(L.rx.records, p) || isPlanRecord(p) || isSealRecord(p);
  /** { tests[], records[], offenders[], ok }: ok when there is a test file and no offender. */
  const splitChange = (files) => {
    const tests = [], records = [], offenders = [];
    for (const f of files ?? []) (isTestPath(f) ? tests : isRecordsPath(f) ? records : offenders).push(f);
    return { tests, records, offenders, ok: tests.length > 0 && !offenders.length };
  };
  /** Criterion ids named by the line's marker in test source text. -> sorted unique list */
  const criteriaOfText = (text) => [...new Set([...String(text ?? '').matchAll(new RegExp(L.rx.marker.source, 'g'))].map((m) => m[1].trim()))].sort();

  /**
   * The quick records of approve --change against the criteria the change's test files touch (read from the commit, never from a record).
   * Untargeted pair: not judged here. Targeted: both say "targeted", declare the same criteria, cover every touched one, and name no row outside them.
   */
  const targetedCheck = (previous, next, touched) => {
    const isT = (q) => q?.scope === 'targeted';
    if (!isT(previous) && !isT(next)) return { targeted: false, ok: true, reasons: [] };
    const reasons = [];
    if (!isT(previous) || !isT(next)) reasons.push(`targeted: the before and after records must both say "scope":"targeted" (before: ${previous?.scope ?? 'none'}, after: ${next?.scope ?? 'none'})`);
    const need = uniqSorted(touched);
    const pc = uniqSorted(previous?.criteria), nc = uniqSorted(next?.criteria);
    if (!need.length) reasons.push("targeted: the change's test files name no criterion, so there is nothing to target; run the whole module");
    if (pc.join('|') !== nc.join('|')) reasons.push('targeted: the before and after records declare different criteria');
    const missing = need.filter((c) => !nc.includes(c) || !pc.includes(c));
    if (missing.length) reasons.push(`targeted: the records do not cover ${missing.length} criteria the change touches: ${missing.slice(0, 5).join(', ')}`);
    const touchedSet = new Set(need);
    const row = new RegExp(ID);
    const outside = uniqSorted([...(previous?.steps ?? []), ...(next?.steps ?? [])].map((s) => row.exec(s?.step ?? '')?.[0]).filter((c) => c && !touchedSet.has(c)));
    if (outside.length) reasons.push(`targeted: rows outside the change's criteria appear: ${outside.slice(0, 5).join(', ')}`);
    return { targeted: true, ok: !reasons.length, reasons };
  };

  /** The module a test belongs to, from its full name by the line's triage.moduleOfTest patterns; '' when none. */
  const moduleOfTest = (name) => { for (const r of L.rx.moduleOfTest) { const m = r.exec(String(name)); if (m) return m[1]; } return ''; };

  /**
   * Every failing test into one class. blocks: [{ name, method, msgs[] }]; boot: parseBootReport(...) or null; opts: { isInfra(msgs), disputes: Map }.
   * Classes and patterns come from the line's triage. Not-built is confirmed only against the boot report: a module it shows fully built is the code's own failure.
   */
  const triage = (blocks, boot = null, opts = {}) => {
    const cfg = { classes: L.triage?.classes ?? [], default: { name: 'code', owner: null, ...L.triage?.default } };
    const rows = [];
    for (const b of blocks) {
      const text = (b.msgs ?? []).join('\n');
      const mod = moduleOfTest(b.name);
      const bootRow = boot?.get(norm(mod)) ?? null;
      const row = { test: b.name, class: cfg.default.name, owner: cfg.default.owner, evidence: { key: (b.msgs?.[0] ?? '').slice(0, 120), boot: bootRow ? `${bootRow.module}: built ${bootRow.built}, stubbed ${bootRow.stubbed}` : (boot ? 'module not in the boot report' : 'no boot report found'), test: b.method || b.name } };
      if (opts.isInfra?.(b.msgs)) { row.class = 'infra'; row.owner = null; rows.push(row); continue; }
      for (const c of cfg.classes) {
        const hit = c.patterns.map((p) => new RegExp(p, 'i').exec(text)).find(Boolean);
        if (!hit) continue;
        if (c.needsBoot && bootRow && bootRow.stubbed === 0) continue;
        row.class = c.name; row.owner = c.owner ?? null; row.evidence.key = hit[0].slice(0, 120);
        if (c.needsBoot) { row.waitsOn = (mod ? `${mod} ` : '') + (/"endpoint"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? /NotBuilt\w*\s*:?\s*([\w.<>]+)/i.exec(text)?.[1] ?? 'an unbuilt part'); row.unconfirmed = !bootRow; }
        break;
      }
      const d = opts.disputes?.get(b.name) ?? opts.disputes?.get(b.method);
      if (d) {   // an open dispute leaves the row where triage put it; only the arbiter's line moves it
        const final = d.by === 'arbiter';
        row.disputed = { from: row.class, to: d.class, by: d.by ?? 'owner', open: !final, evidence: d.evidence };
        if (final) { const c = [...cfg.classes, cfg.default].find((x) => x.name === d.class); row.class = d.class; row.owner = c?.owner ?? row.owner; }
      }
      rows.push(row);
    }
    return rows;
  };

  /**
   * A QA override is accepted only with all three: --by arbiter, evidence, and a reviewer's APPROVE line; refused when the reviewer is the arbiter or an
   * author of the flagged change. Both the arbiter's name and the authors must be known, or the check would silently do nothing. -> { ok, reasons[], reviewer }
   */
  const checkQaOverride = ({ criterion, by, evidence, reviewer }, { arbiterName = '', authors = [] } = {}) => {
    const reasons = [];
    if (!isId(criterion)) reasons.push(`the criterion must be an id matching ${ID}`);
    if (by !== 'arbiter') reasons.push('--by arbiter is required: only the arbiter overrides QA');
    if (!String(evidence ?? '').trim() || evidence === true) reasons.push('--evidence is required: a design line or a seal record');
    const line = typeof reviewer === 'string' ? reviewer.trim() : '';
    if (!line) reasons.push("--reviewer is required: the independent reviewer's APPROVE line");
    else if (!/\bAPPROVE\b/i.test(line)) reasons.push('--reviewer must be an APPROVE line (it says APPROVE)');
    const name = reviewerName(line);
    if (!String(arbiterName ?? '').trim()) reasons.push('the arbiter name cannot be resolved: pass --arbiter <name> (or set VERIFY_ARBITER), so the reviewer can be checked against it');
    if (!authors.length) reasons.push("the authors of the flagged change cannot be resolved: pass --change <sha> (or have the item's tip in the state), so the reviewer can be checked against them");
    if (line && !name) reasons.push("the reviewer's name cannot be read from the line");
    if (name && arbiterName && sameName(name, arbiterName)) reasons.push(`the reviewer (${name}) is the arbiter: nobody approves their own override`);
    const hit = name && authors.find((a) => sameName(name, a));
    if (hit) reasons.push(`the reviewer (${name}) is an author of the change QA flagged (${hit}): an author cannot be the reviewer`);
    return { ok: reasons.length === 0, reasons, reviewer: name };
  };

  /** The override lines of an item in disputes.log: Map criterion -> line. The last line for a criterion wins. */
  const parseQaOverrides = (text, cut, kind = 'qa-false') => {
    const out = new Map();
    for (const l of String(text ?? '').split(/\r?\n/)) {
      let d; try { d = JSON.parse(l); } catch { continue; }
      if (d?.kind === kind && d.cut === cut && isId(d.criterion) && d.by === 'arbiter' && d.evidence && d.reviewer) out.set(d.criterion, d);
    }
    return out;
  };

  /**
   * An audit record: one line per criterion, "<id> | requirement|seal|code|brief | repair". identities: { builder[], sealer[], approver[], declared[] }:
   * the reader may be none of them. -> { ok, reasons[], lines[] }
   */
  const checkAudit = ({ text, history = [], reader, identities = {} }) => {
    const reasons = [], lines = [];
    const { fails, audit } = roundState(history);
    if (fails.length < (L.rounds ?? ROUND_LIMIT)) reasons.push(`no audit is due: ${fails.length} failed round(s) in this count, the audit comes at ${L.rounds ?? ROUND_LIMIT}`);
    else if (audit) reasons.push('this item was audited already and failed again: it goes to the orchestrator with the audit lines, no further round');
    const re = new RegExp(`^\\s*(?:-\\s+)?(${ID})(?![\\w-])(.*)$`);
    for (const l of String(text ?? '').split(/\r?\n/)) {
      const m = re.exec(l);
      if (!m) continue;
      const [, cls = '', ...repair] = m[2].split('|').map((x) => x.trim());
      const line = { id: m[1], class: cls.toLowerCase(), repair: repair.join(' | ') };
      if (!AUDIT_CLASSES.includes(line.class)) reasons.push(`${line.id}: the cause class must be one of ${AUDIT_CLASSES.join(', ')}`);
      else if (!line.repair) reasons.push(`${line.id}: the repair is missing`);
      else lines.push(line);
    }
    if (!lines.length) reasons.push('the record has no valid line');
    for (const c of fails.at(-1)?.failing ?? []) if (!lines.some((l) => l.id === c)) reasons.push(`no line for ${c}, failing in the last round`);
    const { builder = [], sealer = [], approver = [], declared = [] } = identities;
    const name = typeof reader === 'string' ? reader.trim() : '';
    if (!declared.length && (!builder.length || !sealer.length)) reasons.push(`the item's ${[!builder.length && 'builder', !sealer.length && 'sealer'].filter(Boolean).join(' and ')} cannot be resolved: name who built and sealed it with --author <name,...>`);
    if (!name) reasons.push('--by <reader> is required');
    else if (!reviewerIndependent([...builder, ...sealer, ...approver, ...declared], [name]).ok) reasons.push(`the reader ${name} is a builder, sealer or approver of this item`);
    return { ok: !reasons.length, reasons, lines };
  };

  /**
   * Fail-first, one criterion: its failure lines against the line's failFirst patterns. A wrong signal (setup, fixture, infrastructure, a compile error)
   * wins over an expected one unless the text also says not-built in the line's own words (failFirst.notBuilt). -> { kind: expected-fail | wrong-reason, why }
   */
  const ffLine = (lines) => {
    const text = (lines ?? []).join(' | ');
    const ff = L.rx.ffWrong, fe = L.rx.ffExpected, nb = L.rx.ffNotBuilt;
    if (ff.test(text) && !(nb && nb.test(text))) return { kind: 'wrong-reason', why: lines?.[0] ?? '' };
    if (fe.test(text) || (nb && nb.test(text))) return { kind: 'expected-fail', why: lines?.[0] ?? '' };
    return { kind: 'wrong-reason', why: `unrecognised failure: ${lines?.[0] ?? '(no message)'}` };
  };

  /**
   * Fail-first, a whole run on the pre-build base: sealed = its sealed result (or null), blocks = failBlocks of its run.out, methodsFor(code) -> the tests
   * that carry a criterion. Every criterion must fail for the expected reason: a pass is premature-pass, a failure for another reason wrong-reason, a run
   * with no result no-result. -> { rows: [{ code, kind, why, test? }], counts: { expectedFail, wrongReason, prematurePass, noResult } }
   */
  const classifyFailFirst = ({ sealed, blocks = [], methodsFor }) => {
    const rows = [];
    if (!sealed) rows.push({ code: '(run)', kind: 'no-result', why: 'the run on the base left no sealed result' });
    else for (const r of sealed.rows ?? []) {
      if (r.result === 'passed') { rows.push({ code: r.code, kind: 'premature-pass', why: 'passes on the pre-build base' }); continue; }
      if (r.result !== 'failed' && r.result !== 'not run') continue;   // deferred and the like: not scored
      const ms = new Set(methodsFor(r.code));
      const ts = blocks.filter((b) => ms.has(b.method));
      if (!ts.length) { rows.push({ code: r.code, kind: 'wrong-reason', why: `${r.result}: no failing test names this criterion` }); continue; }
      const cls = ts.map((t) => ffLine(t.msgs));
      rows.push({ code: r.code, ...(cls.find((c) => c.kind === 'wrong-reason') ?? cls[0]), test: ts[0].method });
    }
    const counts = { expectedFail: 0, wrongReason: 0, prematurePass: 0, noResult: 0 };
    for (const r of rows) counts[{ 'expected-fail': 'expectedFail', 'wrong-reason': 'wrongReason', 'premature-pass': 'prematurePass', 'no-result': 'noResult' }[r.kind]]++;
    return { rows, counts };
  };

  /**
   * QA precision: of the criteria QA called NOT CLEAR, how many failed in the sealed run on the same tip. jobs: [{ job, qaText, sealed, tip }].
   * A job is skipped when its QA answer has no per-criterion line or its sealed run is not on the QA tip. -> { lines[], used, skipped, notClear, confirmed }
   */
  const qaPrecision = (jobs) => {
    const lines = [];
    const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : 'n/a');
    let used = 0, skipped = 0, notClear = 0, confirmed = 0;
    for (const j of jobs) {
      const qa = parseQa(j.qaText ?? '');
      if (!qa.length) { skipped++; lines.push(`${j.job}: skipped (QA answer has no per-criterion lines)`); continue; }
      if (!j.sealed || !j.tip || j.sealed.commit !== j.tip) { skipped++; lines.push(`${j.job}: skipped (no sealed result on the QA tip)`); continue; }
      const failed = new Set((j.sealed.rows ?? []).filter((r) => r.result === 'failed').map((r) => r.code));
      const nc = qa.filter((q) => q.notClear), ok = nc.filter((q) => failed.has(q.code));
      used++; notClear += nc.length; confirmed += ok.length;
      lines.push(`${j.job}: QA NOT CLEAR ${nc.length}, confirmed ${ok.length}, precision ${pct(ok.length, nc.length)}`);
    }
    lines.push(`overall: ${used} candidates used, ${skipped} skipped; QA NOT CLEAR ${notClear}, confirmed ${confirmed}, precision ${pct(confirmed, notClear)}`);
    return { lines, used, skipped, notClear, confirmed };
  };

  return { ffLine, classifyFailFirst, qaPrecision, isId, parseQa, parseTasks, heldCodes, isTestPath, isSealRecord, isPlanRecord, isRecordsPath, splitChange, criteriaOfText, targetedCheck, moduleOfTest, triage, checkQaOverride, parseQaOverrides, checkAudit };
}
