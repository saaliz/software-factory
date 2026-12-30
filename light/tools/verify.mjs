#!/usr/bin/env node
// verify: one driver for the gated jobs on a work item (a cut): test, approve (seal), verdict (pass or fail a build), and their records.
// Lifted from the first project's own verify driver (proven there 1-8 Dec 2026). Every project name comes from factory/line.json
// (factory/tools/line.mjs); the rules are factory/tools/verify-rules.mjs, the causes factory/tools/verify-causes.mjs. The skill is skills/verify/SKILL.md.
//   node factory/tools/verify.mjs verdict <item> [--dir <folder>] [--tip <sha>] [--all]
//   node factory/tools/verify.mjs fail-first <item> [--base <sha>] | --record <collected run dir>
//   node factory/tools/verify.mjs approve <item> [--tree <dir>] [--ff-job <fail-first job>]
//   node factory/tools/verify.mjs approve --change <commit> [--author <name>] [--rows <quick step>,...] [--quick <new quick.json> --previous <old quick.json>] [--record-approve <reviewer>]
//   node factory/tools/verify.mjs test <item> [--criterion <id>] [--run [--tip <sha>] [--submit]]
//   node factory/tools/verify.mjs triage <item> [--run-out <run.out>]
//   node factory/tools/verify.mjs dispute <item> <test> <not-built|wiring|code|suspect-test> <evidence...> [--by arbiter]
//   node factory/tools/verify.mjs dispute <item> <criterion> qa-false|fail-first-override --by arbiter --evidence "<...>" --reviewer "<APPROVE line>" [--arbiter <name>] [--change <sha>]
//   node factory/tools/verify.mjs counterfactual <item> <criterion> --patch <file> | --record <result-dir> [--tip <sha>]
//   node factory/tools/verify.mjs audit <item> --record <file> --by <reader> [--author <name>,...]
//   node factory/tools/verify.mjs brief <brief.md>
//   node factory/tools/verify.mjs qa-precision
// <item> = a gate job, its short form (line.json items.short) or the item's folder (items.folder). --json: one object on stdout, nothing else.
// Exit codes: 0 PASS/APPROVED/RECORDED, 1 FAIL/REFUSED, 75 INFRA-RETRY or PENDING (or results not on this machine), 2 usage or config error.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withLock, writeAtomic } from './lockfile.mjs';
import { fill, loadLine, mainRoot, LINE_FILE } from './line.mjs';
import { failBlocks, isInfraText, makeClassifier } from './verify-causes.mjs';
import {
  applyFfOverrides, approvalsFor, authorsOf, cfStampTip, checkReseal, classCounts, criterionClass, decide, ffRecordName, gateInfraReason, heldOnlyChange,
  judgedTip, makeRules, parseBootReport, parseDisputes, qaFirstLine, quickDiff, reviewerIndependent, roundState, ROUND_LIMIT, stageText, stateRows,
} from './verify-rules.mjs';

const sh = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 27 });
const shell = (line, cwd) => spawnSync(line, { cwd, encoding: 'utf8', maxBuffer: 1 << 27, shell: true });
const die = (m, c = 2) => { console.error(m); process.exit(c); };
// this checkout: the project the tool is installed in (factory/tools/ next to factory/line.json), else the checkout of the current folder (the kit's own copy)
const HERE = path.dirname(fileURLToPath(import.meta.url));
const mine = fs.existsSync(path.join(HERE, '..', 'line.json')) ? path.resolve(HERE, '..', '..') : (() => { const r = sh('git', ['rev-parse', '--show-toplevel'], process.cwd()); return r.status === 0 ? path.resolve(r.stdout.trim()) : process.cwd(); })();
const root = path.resolve(process.env.FACTORY_ROOT || mainRoot(mine));   // the main checkout: the line's state lives there, shared by every worktree
let L;
try { L = await loadLine(root, [path.join(mine, LINE_FILE), path.join(root, LINE_FILE)].find((f) => fs.existsSync(f)) ?? path.join(mine, LINE_FILE)); } catch (e) { die(e.message, 2); }
const R = makeRules(L);
const STATE = path.resolve(root, process.env.VERIFY_STATE || L.state);
const OWN = path.join(STATE, 'verify');                                    // verify's own records: rounds, counterfactuals, disputes, approvals
const P = (tpl, vars = {}) => path.resolve(root, fill(tpl, { state: STATE, ...vars }));
const TESTS_REF = L.tests.ref || L.mainRef;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const short = (s) => String(s ?? '?').slice(0, 8);
const rel = (p) => path.relative(root, p).replace(/\\/g, '/');
const [cmd, ...rest] = process.argv.slice(2);
const VALUED = ['--base', '--dir', '--tree', '--criterion', '--tip', '--patch', '--record', '--change', '--reviewer', '--author', '--rows', '--quick', '--previous', '--record-approve', '--by', '--run-out', '--evidence', '--arbiter', '--ff-job'];
const flag = (n) => { const i = rest.indexOf(n); return i < 0 ? null : (rest[i + 1] ?? true); };
const strFlag = (n) => { const v = flag(n); return typeof v === 'string' ? v : null; };
const positional = rest.filter((a, i) => !a.startsWith('--') && !VALUED.includes(rest[i - 1]));
const target = positional[0];
const EXIT = { PASS: 0, APPROVED: 0, RECORDED: 0, FAIL: 1, REFUSED: 1, 'INFRA-RETRY': 75, PENDING: 75 };
const JSON_OUT = process.argv.includes('--json');
function emit(obj, text, code) { if (JSON_OUT) console.log(JSON.stringify(obj)); else console.log(text); process.exit(code); }
const table = (head, rows) => [head, head.map((h) => '-'.repeat(h.length)), ...rows].map((r) => r.join(' | ')).join('\n');
const command = (name, vars) => { const c = L.commands?.[name]; return c ? fill(c, vars) : null; };

/** { job, entry, pkg, names } for a job name, a short name or an item folder. */
function resolveItem(arg) {
  if (!arg) die(`usage: verify.mjs ${cmd ?? 'verdict'} <item>`);
  const jobs = readJson(P(L.items.gateState), { jobs: {} }).jobs ?? {};
  const parts = L.folderParts(arg) ?? (() => { const m = L.rx.short.exec(arg); return m?.groups?.module && m.groups.k ? { module: m.groups.module, k: m.groups.k } : null; })();
  const names = parts ? L.item(parts.module, parts.k) : null;
  const job = [arg, names?.job].find((j) => j && jobs[j]);
  if (job) { const pkg = jobs[job].package ?? names?.folder ?? null; const n = names ?? (L.folderParts(pkg ?? '') ? L.item(L.folderParts(pkg).module, L.folderParts(pkg).k) : null); return { job, entry: jobs[job], pkg, names: n }; }
  if (!names) die(`no gate job or item named ${arg} (line.json items.short, items.folder)`);
  return { job: names.job, entry: null, pkg: names.folder, names };
}
/** The checkout that holds the sealed tests and plans: --tree, else the worktree on tests.ref, else this one. */
function treeOf() {
  const t = strFlag('--tree'); if (t) return path.resolve(t);
  if (TESTS_REF === L.mainRef) return mine;
  const wt = sh('git', ['worktree', 'list', '--porcelain'], mine).stdout.split(/\n\n/).find((b) => b.includes(`branch refs/heads/${TESTS_REF}`));
  return wt ? path.resolve(/^worktree (.+)$/m.exec(wt)[1]) : mine;
}
/** The item's plan: { text, module, tasks, codes } or null. */
function planOf(tree, names) {
  if (!names) return null;
  const text = readText(path.join(tree, names.plan));
  if (text == null) return null;
  const tasks = R.parseTasks(text);
  return { text, module: names.module, tasks, codes: [...new Set(tasks.flatMap((t) => t.codes))] };
}

// ---------------------------------------------------------------- triage
const TRIAGE_CLASSES = ['not-built', 'wiring', 'code', 'suspect-test'];
function bootReport() {
  const b = L.triage?.bootReport; if (!b?.name) return null;
  let best = null;
  const walk = (d, depth) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isFile() && e.name === b.name) { const m = fs.statSync(p).mtimeMs; if (!best || m > best.m) best = { p, m }; } else if (e.isDirectory() && depth < 3) walk(p, depth + 1); } };
  for (const d of b.dirs ?? []) walk(path.resolve(root, fill(d, { state: STATE })), 0);
  return best?.p ?? null;
}
function triageRun(job, runOut) {
  const log = readText(runOut);
  const blocks = log ? failBlocks(L, log) : [];
  const bp = bootReport();
  const disputes = parseDisputes(readText(path.join(OWN, 'disputes.log')), job);
  const rows = R.triage(blocks, bp ? parseBootReport(readText(bp)) : null, { isInfra: (m) => isInfraText(m, L.rx.infraTest), disputes });
  return { rows, blocks, boot: bp };
}
function triageCmd() {
  const { job } = resolveItem(target);
  const runOut = strFlag('--run-out') ? path.resolve(strFlag('--run-out')) : path.join(P(L.results.gate, { job }), 'sealed', 'run.out');
  if (!fs.existsSync(runOut)) emit({ verdict: 'PENDING', cut: job, rows: [], next: `no run.out here: ${runOut}` }, `NO LOCAL run.out for ${job}: ${runOut}. Collect the sealed job first; nothing was guessed.`, EXIT.PENDING);
  const t = triageRun(job, runOut);
  const counts = classCounts(t.rows);
  const text = [
    `TRIAGE ${job}: ${t.rows.length} failing tests  ${[...TRIAGE_CLASSES, 'infra'].map((c) => `${counts[c] ?? 0} ${c}`).join(', ')}  (boot report: ${t.boot ? rel(t.boot) : 'none found'})`,
    table(['test', 'class', 'owner', 'evidence (error key | boot row)'], t.rows.map((r) => [(r.evidence.test || r.test).slice(0, 48), r.class + (r.disputed ? (r.disputed.open ? ` (disputed, open: claims ${r.disputed.to})` : ` (ruled, was ${r.disputed.from})`) : '') + (r.unconfirmed ? ' (unconfirmed)' : ''), r.owner ?? `none, waits on ${r.waitsOn ?? '?'}`, `${r.evidence.key} | ${r.evidence.boot}`.slice(0, 150)]))].join('\n');
  emit({ cut: job, counts, rows: t.rows }, text, 0);
}

// ---------------------------------------------------------------- disputes and overrides
function appendDispute(line) { fs.mkdirSync(OWN, { recursive: true }); fs.appendFileSync(path.join(OWN, 'disputes.log'), `${JSON.stringify(line)}\n`); }
function overrideCmd() {
  const [itemArg, criterion, cls] = positional;
  if (!itemArg || !R.isId(criterion) || !['qa-false', 'fail-first-override'].includes(cls)) die('usage: verify.mjs dispute <item> <criterion> qa-false|fail-first-override --by arbiter --evidence "<design line or seal record>" --reviewer "<reviewer APPROVE line>" [--arbiter <name>] [--change <sha>]');
  const { job, entry } = resolveItem(itemArg);
  const change = strFlag('--change') ?? entry?.tip ?? null;
  const a = change ? sh('git', ['-C', root, 'log', '-1', '--format=%an%n%B', change]) : null;
  const authors = a?.status === 0 ? authorsOf(a.stdout.split('\n')[0], a.stdout.split('\n').slice(1).join('\n')) : [];
  const o = { criterion, by: strFlag('--by'), evidence: strFlag('--evidence'), reviewer: strFlag('--reviewer') };
  const r = R.checkQaOverride(o, { arbiterName: strFlag('--arbiter') ?? process.env.VERIFY_ARBITER ?? '', authors });
  const what = cls === 'qa-false' ? 'QA' : 'FAIL-FIRST';
  if (!r.ok) emit({ verdict: 'REFUSED', cut: job, criterion, reasons: r.reasons }, `${what} OVERRIDE REFUSED for ${criterion} on ${job}: ${r.reasons.join('; ')}`, EXIT.REFUSED);
  const line = { at: new Date().toISOString(), kind: cls, cut: job, criterion, by: 'arbiter', evidence: o.evidence, reviewer: o.reviewer, reviewerName: r.reviewer, arbiter: strFlag('--arbiter') ?? null, change };
  appendDispute(line);
  emit({ verdict: 'RECORDED', ...line }, cls === 'qa-false' ? `QA OVERRIDE recorded for ${criterion} on ${job}: QA's NOT CLEAR on it is dropped (arbiter, reviewer ${r.reviewer}). Only this criterion: the verdict lists it as "QA overridden".` : `FAIL-FIRST OVERRIDE recorded for ${criterion} on ${job}: its WRONG-REASON fail-first row counts as expected-fail (arbiter, reviewer ${r.reviewer}). Only this criterion.`, 0);
}
function disputeCmd() {
  if (rest.includes('qa-false') || rest.includes('fail-first-override')) return overrideCmd();
  const [itemArg, test, cls, ...ev] = positional;
  if (!itemArg || !test || !TRIAGE_CLASSES.includes(cls) || !ev.length) die(`usage: verify.mjs dispute <item> <test> <${TRIAGE_CLASSES.join('|')}> <evidence...> [--by arbiter]`);
  const { job } = resolveItem(itemArg);
  const line = { at: new Date().toISOString(), cut: job, test, class: cls, evidence: ev.join(' '), by: flag('--by') === 'arbiter' ? 'arbiter' : 'owner' };
  appendDispute(line);
  emit({ verdict: 'RECORDED', ...line }, `DISPUTE recorded for ${job}: ${test} is ${cls} (${line.by}). The row stays where triage put it, and the item cannot merge on it, until the arbiter rules (recorded with --by arbiter, final).`, 0);
}

// ---------------------------------------------------------------- rounds and the audit (the rule is in verify-rules)
const roundsFile = (job) => path.join(OWN, `rounds-${job}.json`);
function readRounds(file) {
  if (!fs.existsSync(file)) return null;
  const d = readJson(file, null);
  if (!Array.isArray(d?.entries)) die(`${file} is unreadable: repair it; a lost count would allow another round`);
  return d;
}
function roundHistory(job, pkg) {
  const names = fs.existsSync(OWN) ? fs.readdirSync(OWN).filter((f) => /^rounds-.+\.json$/.test(f)).sort() : [];
  return names.map((f) => readRounds(path.join(OWN, f))).filter((d) => d.job === job || (pkg && d.cut === pkg))
    .flatMap((d) => d.entries).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
function addRound(job, pkg, entry) {
  // The round count is shared state: a lost update would allow another round. Read, change and write under the lock.
  fs.mkdirSync(OWN, { recursive: true });
  withLock(roundsFile(job), () => {
    const d = readRounds(roundsFile(job)) ?? { job, cut: pkg ?? null, entries: [] };
    d.entries.push({ ...entry, date: new Date().toISOString() });
    writeAtomic(roundsFile(job), `${JSON.stringify(d, null, 2)}\n`);
  });
}
function commitIdentities(repo, args) {
  const r = sh('git', ['-C', repo, 'log', '--format=%H%x00%an%x00%b%x01', ...args]);
  const commits = (r.status === 0 ? r.stdout : '').split('\x01').map((c) => c.trim().split('\x00')).filter((c) => c.length > 1);
  return { shas: commits.map((c) => c[0]), names: [...new Set(commits.flatMap(([, an, body]) => authorsOf(an, body)))] };
}
/** Who built (every gate job of the item), who sealed (the history of its sealed test files), and who recorded an APPROVE on those commits. */
function itemIdentities(job, pkg, names) {
  const jobs = Object.entries(readJson(P(L.items.gateState), { jobs: {} }).jobs ?? {}).filter(([n, e]) => n === job || (pkg && e.package === pkg));
  const built = jobs.map(([, e]) => [e.base, e.builtTip ?? e.tip]).filter(([, t]) => t).map(([base, t]) => commitIdentities(root, base ? [`${base}..${t}`] : ['-1', t]));
  const tree = treeOf(), plan = planOf(tree, names);
  const fields = plan ? plan.tasks.flatMap((t) => t.sealed.map((s) => s.file.replace(/\\/g, '/'))) : [];
  const files = fields.length ? [...new Set(fields)] : plan ? [names.suite] : [];
  const sealedBy = files.length ? commitIdentities(tree, ['--', ...files]) : { shas: [], names: [] };
  const log = readText(path.join(OWN, 'approvals.log')) ?? '';
  const approver = [...new Set([...built, sealedBy].flatMap((x) => x.shas).flatMap((sha) => approvalsFor(log, sha)))];
  const declared = (strFlag('--author') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return { builder: [...new Set(built.flatMap((x) => x.names))], sealer: sealedBy.names, approver, declared };
}
function auditCmd() {
  const { job, pkg, names } = resolveItem(target);
  const record = strFlag('--record'), by = strFlag('--by');
  const text = record ? readText(path.resolve(record)) : null;
  if (text == null) die('usage: verify.mjs audit <item> --record <file> --by <reader> [--author <name>,...]');
  const r = R.checkAudit({ text, history: roundHistory(job, pkg), reader: by, identities: itemIdentities(job, pkg, names) });
  if (!r.ok) emit({ verdict: 'REFUSED', cut: job, reasons: r.reasons }, [`AUDIT REFUSED for ${job}:`, ...r.reasons.map((x) => `  REFUSE  ${x}`)].join('\n'), EXIT.REFUSED);
  addRound(job, pkg, { audit: { by, lines: r.lines } });
  emit({ verdict: 'RECORDED', cut: job, by, lines: r.lines, round: 0 }, `AUDIT recorded for ${job} by ${by}: ${r.lines.length} line(s), the round count is 0 again. Send each repair to its owner (requirement: product manager; seal: test writer; brief: orchestrator; code: the builder with the line).`, 0);
}

// ---------------------------------------------------------------- verdict
const cfFile = (job) => path.join(OWN, `${job}.counterfactual.json`);
function verdict() {
  const { job, entry, pkg, names } = resolveItem(target);
  // Results are read where they are on THIS machine: --dir, then the collected gate folder, then the flat result folders. Never guessed.
  const gateDir = strFlag('--dir') ? path.resolve(strFlag('--dir')) : P(L.results.gate, { job });
  const sealedName = fill(L.results.sealed, { name: names?.name ?? path.basename(pkg ?? job) });
  const flats = (L.results.flat ?? []).flatMap((d) => [path.resolve(mine, d), path.resolve(root, d)]);
  const ciDir = flats.find((d) => fs.existsSync(path.join(d, sealedName)));
  const useGate = fs.existsSync(gateDir);
  if (!useGate && !ciDir) {
    const hint = L.hints?.collect ? ` If the job ran elsewhere, collect it: ${fill(L.hints.collect, { job, dest: gateDir })}, then run verdict again.` : '';
    const msg = `NO LOCAL RESULTS for ${job}: looked in ${gateDir} and ${[...new Set(flats)].join(', ')} (${sealedName}). Nothing was guessed.${hint}`;
    const st = roundState(roundHistory(job, pkg));
    emit({ verdict: 'INFRA-RETRY', cut: job, commit: entry?.tip ?? null, round: st.fails.length, auditRequired: st.fails.length >= (L.rounds ?? ROUND_LIMIT) && !st.audit, criteria: [], next: msg }, msg, EXIT['INFRA-RETRY']);
  }
  const tipArg = strFlag('--tip');
  let tip = entry?.tip;
  try { tip = judgedTip(entry?.tip, tipArg, (r) => { const v = sh('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${r}^{commit}`]); return v.status === 0 ? v.stdout.trim() : null; }).tip; } catch (e) { die(e.message, 2); }
  const stage = (kind) => (useGate ? path.join(gateDir, kind) : kind === 'qa' ? path.join(gateDir, 'qa') : ciDir);
  const jf = (kind) => { const d = stage(kind); return fs.existsSync(d) ? fs.readdirSync(d).find((f) => (kind === 'sealed' ? (useGate ? /^sealed-.*\.json$/.test(f) : f === sealedName) : f === 'quick.json')) : null; };
  const rc = (kind) => { const t = readText(path.join(stage(kind), 'receipt-failed.txt')) ?? readText(path.join(stage(kind), 'receipt-done.txt')); return t ? Number(/^rc=(\d+)/m.exec(t)?.[1] ?? 0) : null; };
  const finished = (kind) => useGate && ['receipt-done.txt', 'receipt-failed.txt'].some((r) => fs.existsSync(path.join(stage(kind), r)));
  const pendingOf = (kind) => { const j = entry?.jobs?.[kind]; return j?.submitted ? `wait for ${j.ir1?.name ?? j.name} (submitted ${j.submitted})` : `submit ${job}-${kind}`; };
  const infraOf = (kind, usable) => {
    if (usable || !finished(kind) || rc(kind) === 0) return '';
    return gateInfraReason(stageText(stage(kind)), L.rx.infraGate);
  };
  /** A result on commit c is fresh for tip t when c is t, or no commit after c changed a path the line calls stale (freshness.stale). */
  const fresh = (c) => !tip || !c || c === tip || (() => { const d = sh('git', ['-C', root, 'diff', '--name-only', `${c}..${tip}`]); return d.status === 0 && L.isFreshChange(d.stdout.split('\n').map((x) => x.trim()).filter(Boolean)); })();
  const plan = planOf(treeOf(), names);
  const held = R.heldCodes(plan?.text ?? '', plan?.tasks ?? []);
  const sj = jf('sealed') ? readJson(path.join(stage('sealed'), jf('sealed')), null) : null;
  const rows = sj ? stateRows(sj.rows, held) : [];
  const sealed = { rows, infra: infraOf('sealed', !!sj), totals: sj?.totals, commit: sj?.commit, stale: !!sj && !fresh(sj.commit) };
  const inFlight = (kind) => !!entry?.jobs?.[kind]?.submitted && entry?.ran?.[kind]?.tip !== tip && !entry?.jobs?.[kind]?.collected;
  if (sealed.stale && inFlight('sealed')) { sealed.stale = false; sealed.pending = pendingOf('sealed'); }
  if (!sj && !sealed.infra && !finished('sealed')) sealed.pending = pendingOf('sealed');
  const qj = jf('quick') ? readJson(path.join(stage('quick'), 'quick.json'), null) : null;
  const quick = qj ? { stale: !fresh(qj.commit), result: qj.result, steps: (qj.steps ?? []).filter((s) => s.result === 'red').map((s) => s.step) } : { infra: infraOf('quick', false) };
  if (quick.stale && inFlight('quick')) { quick.stale = false; quick.pending = pendingOf('quick'); }
  if (!qj && !quick.infra && !finished('quick')) quick.pending = pendingOf('quick');
  const qt = readText(path.join(stage('qa'), 'last.md'));
  const qa = qt ? { first: qaFirstLine(qt), notClear: R.parseQa(qt).filter((q) => q.notClear).map((q) => q.code) } : { infra: infraOf('qa', false) };
  if (!qt && !qa.infra && !finished('qa')) qa.pending = pendingOf('qa');
  // the counterfactual: PASS needs at least 1 in 10 criteria broken at the real input and recorded red on this candidate
  const cfAll = readJson(cfFile(job), []).filter((x) => !tip || !x.tip || x.tip === tip || fresh(x.tip));
  const needCf = Math.max(1, Math.ceil(rows.filter((r) => r.state !== 'HELD' && r.state !== 'DEFERRED').length / 10));
  const counterfactual = { needed: needCf, recorded: cfAll.filter((x) => x.result === 'red').length, green: cfAll.filter((x) => x.result !== 'red').map((x) => x.criterion) };
  const misses = sealed.stale ? [] : rows.filter((r) => r.state === 'MISS' || r.state === 'NOT RUN');
  let classes = {};
  const triageByCode = {};
  if (misses.length) {
    const cls = makeClassifier(L, root, sh('git', ['-C', root, 'rev-parse', '--verify', '--quiet', TESTS_REF]).status === 0 ? TESTS_REF : L.mainRef);
    const runOut = path.join(stage('sealed'), 'run.out');
    const log = readText(runOut);
    const blocks = log ? failBlocks(L, log) : [];
    const base = entry?.base ?? cls.baseOf(tip);
    classes = cls.classify({ base, pkg, misses: misses.map((r) => { const ms = new Set(cls.methodsFor(r.code)); return { code: r.code, msgs: blocks.filter((b) => ms.has(b.method)).flatMap((b) => b.msgs).slice(0, 4) }; }) });
    if (log != null) {   // triage: only class code counts toward FAIL and goes to the builder
      const t = triageRun(job, runOut);
      for (const r of misses) {
        const ms = new Set(cls.methodsFor(r.code));
        const its = t.rows.filter((x) => ms.has(x.evidence.test));
        const c = criterionClass(its.map((x) => x.class));
        if (c) { const pick = its.find((x) => x.class === c); triageByCode[r.code] = { class: c, owner: pick.owner, waitsOn: pick.waitsOn }; }
      }
    }
  }
  const second = !!(entry?.jobs && Object.values(entry.jobs).some((j) => j?.ir1));
  const qaOverrides = [...R.parseQaOverrides(readText(path.join(OWN, 'disputes.log')), job).values()];
  // the round is keyed on the commit the sealed run was on, so a records-only move of the tip is not a new round
  const d = decide({ limit: L.rounds, sealed: { ...sealed, commit: sj ? sj.commit ?? tip : null }, quick, qa, classes, secondInfra: second, counterfactual, triage: triageByCode, qaOverrides, history: roundHistory(job, pkg), cut: target });
  if (d.record) addRound(job, pkg, d.record);
  const c = {}; for (const r of rows) c[r.state] = (c[r.state] ?? 0) + 1;
  const lines = [];
  const say = (s) => lines.push(s);
  say(`VERDICT: ${d.verdict}  ${job}  ${pkg ?? ''}  tip ${short(tip)}  sealed-run ${short(sealed.commit)}${useGate ? '' : '  (from flat results, no gate folder: no QA verdict)'}`);
  say(`sealed: ${sealed.stale ? '(stale) ' : ''}${sealed.totals ? `${sealed.totals.passed}/${sealed.totals.criteria} passed` : 'no result'} (${Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ')})  quick: ${quick.result ?? (quick.pending ? 'pending' : 'no result')}${quick.stale ? ` (stale: on ${short(qj.commit)})` : ''}${quick.steps?.length ? ` [red: ${quick.steps.join(', ')}]` : ''}  QA: ${qa.first ?? (qa.pending ? 'pending' : 'no verdict')}  counterfactual: ${counterfactual.recorded}/${counterfactual.needed}`);
  say(`round: ${d.round} of ${L.rounds ?? ROUND_LIMIT}${d.auditRequired ? '  AUDIT REQUIRED' : ''}`);
  for (const r of d.reasons) say(`why: ${r}`);
  const show = flag('--all') ? rows : rows.filter((r) => r.state !== 'PASS');
  if (show.length) say(table(['criterion', 'state', 'class', 'triage', 'what'], show.map((r) => [r.code, r.state, classes[r.code] ?? (r.state === 'MISS' || r.state === 'NOT RUN' ? '?' : '-'), triageByCode[r.code]?.class ?? '-', r.name])));
  if (qa.notClear?.length) say(`QA NOT CLEAR: ${qa.notClear.join(', ')}`);
  for (const o of d.overridden ?? []) say(`QA overridden: ${o.criterion} (${o.by}, ${o.reviewer})`);
  if (tipArg && entry?.tip && tip !== entry.tip) say(`judged at integration tip ${short(tip)} (the item's own candidate tip is ${short(entry.tip)})`);
  say(`next: ${d.action}`);
  emit({ verdict: d.verdict, cut: job, overridden: d.overridden ?? [], commit: tip ?? sealed.commit ?? null, round: d.round, auditRequired: d.auditRequired, criteria: rows.map((r) => ({ id: r.code, status: r.state, class: classes[r.code] ?? null, triage: triageByCode[r.code]?.class ?? null, owner: triageByCode[r.code]?.owner ?? null })), next: d.action }, lines.join('\n'), EXIT[d.verdict]);
}

// ---------------------------------------------------------------- approve (seal)
/** A test-only commit that belongs to no item: tests only (or behaviour-free records), an independent recorded reviewer, and a quick run that moves only the rows it names. */
function approveChange() {
  const c = strFlag('--change');
  if (!c) die('--change needs a commit');
  const rev = (cwd) => sh('git', ['rev-parse', '--verify', '--quiet', `${c}^{commit}`], cwd).stdout.trim();
  const sha = rev(root) || rev(mine);
  if (!sha) die(`--change ${c}: no such commit`);
  const g = (...a) => { const r = sh('git', ['-C', root, ...a]); return r.status === 0 ? r.stdout : ''; };
  const files = g('diff-tree', '--no-commit-id', '--name-only', '-r', '-m', '--first-parent', sha).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const authors = authorsOf(g('log', '-1', '--format=%an', sha).trim(), g('log', '-1', '--format=%b', sha));
  if (strFlag('--author')) authors.push(...strFlag('--author').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
  const log = path.join(OWN, 'approvals.log');
  if (strFlag('--record-approve')) { fs.mkdirSync(OWN, { recursive: true }); fs.appendFileSync(log, `APPROVE ${sha} ${strFlag('--record-approve')} at ${new Date().toISOString()}\n`); }
  const refuse = [], ok = [];
  const t = R.splitChange(files);
  const seals = t.records.filter((x) => R.isSealRecord(x));
  const resealNotes = [], resealBad = [];
  for (const x of seals) {   // a reseal: every changed hash equals the real hash of its test file at this commit, and nothing else changes
    const r = checkReseal(g('show', '--unified=0', '--format=', sha, '--', x), (file) => { const o = sh('git', ['-C', root, 'show', `${sha}:${file}`]); return o.status === 0 ? o.stdout : null; });
    if (r.ok) resealNotes.push(`${x} (reseal, verified: ${r.verified.length} hash${r.verified.length === 1 ? '' : 'es'})`); else resealBad.push(`${x} (${r.problems.slice(0, 2).join('; ')})`);
  }
  const planBad = t.records.filter((x) => !seals.includes(x) && R.isPlanRecord(x) && !(() => { const before = sh('git', ['-C', root, 'show', `${sha}^:${x}`]), after = sh('git', ['-C', root, 'show', `${sha}:${x}`]); return before.status === 0 && after.status === 0 && heldOnlyChange(before.stdout, after.stdout).ok; })());
  const offenders = [...t.offenders, ...resealBad, ...planBad.map((x) => `${x} (changes more than Held, Merge or Version lines)`)];
  const okFiles = t.tests.length > 0 && !offenders.length;
  (okFiles ? ok : refuse).push(okFiles ? `${t.tests.length} test file(s)${t.records.length ? ` and ${t.records.length} records file(s) that change no behaviour` : ''}` : (!files.length ? 'the change touches no files' : !t.tests.length && !offenders.length ? 'the change has no test file' : `the change touches files that are neither tests nor behaviour-free records: ${offenders.slice(0, 4).join(', ')}`));
  if (t.records.length) ok.push(`records: ${[...t.records.filter((x) => !seals.includes(x)), ...resealNotes].join(', ')}`);
  const r = reviewerIndependent(authors, approvalsFor(readText(log) ?? '', sha));
  (r.ok ? ok : refuse).push(r.ok ? `reviewer is not an author (authors: ${authors.join(', ')})` : `${r.reasons[0]} (record one: approve --change ${c} --record-approve <reviewer>)`);
  const named = strFlag('--rows') ? strFlag('--rows').split(',').map((x) => x.trim()).filter(Boolean) : [];
  const next = strFlag('--quick') ? readJson(path.resolve(strFlag('--quick')), null) : null, prev = strFlag('--previous') ? readJson(path.resolve(strFlag('--previous')), null) : null;
  if (!next || !prev) refuse.push('quick NOT RUN: pass --quick <the new quick.json> and --previous <the previous quick record>; a missing record is never a pass');
  else {
    const touched = R.criteriaOfText(t.tests.flatMap((x) => [g('show', `${sha}:${x}`), g('show', `${sha}^:${x}`)]).join('\n'));
    const tc = R.targetedCheck(prev, next, touched);
    refuse.push(...tc.reasons);
    if (tc.targeted && tc.ok) ok.push(`targeted quick covers all ${touched.length} criteria of the changed test files; the module's full gate still follows`);
    const dq = quickDiff(prev, next, named);
    if (dq.unexpected.length) refuse.push(`quick moved rows the change does not name: ${dq.unexpected.slice(0, 5).join(', ')}`);
    else ok.push(`quick moved only ${dq.moved.length ? dq.moved.join(', ') : 'nothing'}; every other row is unchanged${dq.idle.length ? ` (named but unmoved: ${dq.idle.join(', ')})` : ''}`);
  }
  const v = refuse.length ? 'REFUSED' : 'APPROVED';
  const nx = refuse.length ? 'fix the reasons above and run approve --change again; the change does not go in before APPROVED' : 'the test change may be merged';
  const out = [`${v}  change ${sha.slice(0, 9)}  (${files.length} files)`, ...ok.map((l) => `  ok      ${l}`), ...refuse.map((l) => `  REFUSE  ${l}`), `next: ${nx}`];
  emit({ verdict: v, cut: `change:${sha.slice(0, 9)}`, commit: sha, criteria: files.map((x) => ({ id: x, status: t.tests.includes(x) ? 'ok' : t.records.includes(x) ? 'records' : 'REFUSED', class: null })), records: t.records, reasons: refuse, next: nx }, out.join('\n'), refuse.length ? 1 : 0);
}

function approve() {
  if (flag('--change')) return approveChange();
  const { job, names } = resolveItem(target);
  const tree = treeOf();
  const plan = planOf(tree, names);
  if (!plan) die(`${names?.plan ?? target}: no plan file in ${tree}; pass --tree <checkout holding the sealed tests>`);
  const refuse = [], ok = [];
  // 0. where the tests are: each task's "sealed tests" field names the files; an item with no such field falls back to its own suite folder
  const held = R.heldCodes(plan.text, plan.tasks);
  const fromField = [...new Set(plan.tasks.flatMap((t) => t.sealed.map((s) => s.file.replace(/\\/g, '/'))))];
  const suite = path.join(tree, names.suite);
  const list = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((x) => String(x).replace(/\\/g, '/')).filter((x) => L.tests.ext.some((e) => x.endsWith(e))) : []);
  let files = [], source = '', own = false;
  if (fromField.length) { files = fromField; source = "the tasks' sealed tests fields"; }
  else if (list(suite).length) { files = list(suite).map((x) => `${names.suite}/${x}`); source = names.suite; own = true; }
  const missingFile = files.filter((x) => !fs.existsSync(path.join(tree, x)));
  // 1. the seal lint, on the files this item's tests live in
  const lint = command('sealLint', { module: plan.module, job, folder: names.folder });
  if (!lint) refuse.push(`seal-lint NOT RUN: no commands.sealLint in ${LINE_FILE}`);
  else {
    const r = shell(lint, tree);
    if (r.status !== 0 && !r.stdout.trim()) refuse.push(`seal-lint did not run: ${(r.stderr || `exit ${r.status}`).trim().split(/\r?\n/).pop().slice(0, 160)}`);
    else {
      const its = r.stdout.split(/\r?\n/).filter((l) => files.some((x) => l.replace(/\\/g, '/').startsWith(`${x}:`)));
      (its.length ? refuse : ok).push(its.length ? `seal-lint: ${its.length} findings in this item:\n    ${its.slice(0, 8).join('\n    ')}` : 'seal-lint clean for this item');
    }
  }
  // 2. fail-first: every sealed test failed on the base, for the expected reason
  let ffName; try { if (flag('--ff-job') === true) throw new Error('--ff-job needs a job name'); ffName = ffRecordName(job, strFlag('--ff-job') ?? undefined); } catch (e) { die(e.message, 2); }
  const ff = readJson(path.join(STATE, 'fail-first', `${ffName}.json`), null);
  const sealedTree = sh('git', ['-C', tree, 'rev-parse', `HEAD:${L.tests.dir}`]).stdout.trim() || null;
  if (!ff) refuse.push(`fail-first NOT RUN: no record ${rel(path.join(STATE, 'fail-first', `${ffName}.json`))}; to run it once (heavy, takes a slot): node factory/tools/verify.mjs fail-first ${target}`);
  else if (ff.testsTree && sealedTree && ff.testsTree !== sealedTree) refuse.push(`fail-first is stale: the sealed tests changed since it ran (${ff.at}); run it again: node factory/tools/verify.mjs fail-first ${target}`);
  else {
    const ffHeld = (ff.rows ?? []).filter((r) => held.has(r.code));
    if (ffHeld.length) {
      ff.counts = { ...(ff.counts ?? {}) };
      for (const r of ffHeld) { const k = { 'wrong-reason': 'wrongReason', 'premature-pass': 'prematurePass', 'no-result': 'noResult' }[r.kind]; if (k) ff.counts[k] = Math.max(0, (ff.counts[k] ?? 0) - 1); }
      ff.rows = (ff.rows ?? []).filter((r) => !held.has(r.code));
      ok.push(`fail-first: ${ffHeld.length} held criteria exempt (${ffHeld.map((r) => `${r.code} ${r.kind}`).join(', ')})`);
    }
    const ffo = applyFfOverrides(ff, R.parseQaOverrides(readText(path.join(OWN, 'disputes.log')), job, 'fail-first-override'));
    const fc = ffo.counts;
    if (fc?.wrongReason || fc?.prematurePass || fc?.noResult) refuse.push(`fail-first: ${fc.wrongReason ?? 0} wrong-reason, ${fc.prematurePass ?? 0} premature pass, ${fc.noResult ?? 0} no result (${ff.at})${ffo.overridden.length ? ` after ${ffo.overridden.length} override(s)` : ''}`);
    else ok.push(`fail-first: every test failed on the base for the expected reason (${ff.at})${ffo.overridden.length ? `; fail-first overridden: ${ffo.overridden.map((o) => `${o.criterion} (arbiter, ${o.reviewer})`).join(', ')}` : ''}`);
  }
  // 3. exactly one test per criterion, counted by the line's marker in the files above
  const count = new Map();
  for (const x of files.filter((y) => !missingFile.includes(y))) for (const code of [...fs.readFileSync(path.join(tree, x), 'utf8').matchAll(new RegExp(L.rx.marker.source, 'g'))].map((m) => m[1].trim()).filter(R.isId)) count.set(code, (count.get(code) ?? 0) + 1);
  const want = plan.codes.filter((c) => !held.has(c));
  const none = want.filter((c) => !count.get(c)), many = want.filter((c) => count.get(c) > 1);
  const extra = own ? [...count.keys()].filter((c) => !plan.codes.includes(c)) : [];   // a shared test file holds other items' criteria
  if (!files.length) refuse.push(`no sealed tests found: no task has a sealed tests field and ${names.suite} is empty`);
  else if (missingFile.length) refuse.push(`sealed test file does not exist: ${missingFile.slice(0, 3).join(', ')}`);
  else if (none.length || many.length || extra.length) refuse.push(`one test per criterion fails: ${none.length} without a test${none.length ? ` (${none.slice(0, 4).join(', ')}...)` : ''}, ${many.length} with more than one${many.length ? ` (${many.slice(0, 4).map((x) => `${x} x${count.get(x)}`).join(', ')}...)` : ''}, ${extra.length} not in the plan${extra.length ? ` (${extra.slice(0, 3).join(', ')})` : ''}`);
  else ok.push(`${want.length} criteria, exactly one test each, in ${files.length} file(s) from ${source} (${held.size} held exempt)`);
  // The counterfactual needs the built candidate, so verdict requires it, not approve.
  const out = [`${refuse.length ? 'REFUSED' : 'APPROVED'}  ${job}  ${names.folder}  (${plan.codes.length} criteria, tests from ${source || 'nowhere'})`, ...ok.map((l) => `  ok      ${l}`), ...refuse.map((l) => `  REFUSE  ${l}`)];
  const nx = refuse.length ? 'the sealer (not the builder) fixes the reasons and runs approve again; the builder does not see the item before APPROVED' : 'release the tests to the builder';
  if (refuse.length) out.push(`next: ${nx}`);
  const bad = new Set([...none, ...many, ...extra]);
  emit({ verdict: refuse.length ? 'REFUSED' : 'APPROVED', cut: job, commit: sh('git', ['rev-parse', 'HEAD'], tree).stdout.trim() || null, criteria: plan.codes.map((x) => ({ id: x, status: held.has(x) ? 'HELD' : bad.has(x) ? 'REFUSED' : 'ok', class: null })), reasons: refuse, next: nx }, out.join('\n'), refuse.length ? 1 : 0);
}

// ---------------------------------------------------------------- counterfactual
// A counterfactual breaks the real input (the product code the criterion names), never a test-double flag or a test file.
function counterfactual() {
  const { job, entry } = resolveItem(target);
  const crit = positional.slice(1).find(R.isId);
  if (!crit) die('usage: verify.mjs counterfactual <item> <criterion> --patch <file> | --record <result-dir>');
  if (strFlag('--record')) {
    const d = path.resolve(strFlag('--record'));
    const f = fs.existsSync(d) ? fs.readdirSync(d).find((x) => /^sealed-.*\.json$/.test(x)) : null;
    const row = f && readJson(path.join(d, f), null)?.rows?.find((r) => r.code === crit);
    if (!row) die(`${d}: no sealed result row for ${crit}`);
    const cf = readJson(cfFile(job), []).filter((x) => x.criterion !== crit);
    const runCommit = readJson(path.join(d, f)).commit;
    const rp = (r) => { const v = sh('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${r}^{commit}`]); return v.status === 0 ? v.stdout.trim() : null; };
    let stamp; try { stamp = cfStampTip(entry?.tip ?? null, flag('--tip') === true ? '' : (strFlag('--tip') ?? undefined), runCommit, rp, (a, b) => sh('git', ['-C', root, 'merge-base', '--is-ancestor', a, b]).status === 0); } catch (e) { die(e.message, 2); }
    cf.push({ criterion: crit, tip: stamp.tip, result: row.result === 'failed' ? 'red' : 'green', run: runCommit, at: new Date().toISOString() });
    fs.mkdirSync(OWN, { recursive: true }); fs.writeFileSync(cfFile(job), `${JSON.stringify(cf, null, 2)}\n`);
    console.log(`${crit}: ${cf.at(-1).result.toUpperCase()} with the real input broken (${cfFile(job)})`);
    return;
  }
  const patch = strFlag('--patch') ? readText(strFlag('--patch')) : null;
  if (!patch) die('--patch <file>: a unified diff of product code that breaks what the criterion names');
  const files = [...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1].trim());
  const changed = patch.split('\n').filter((l) => /^[+-][^+-]/.test(l)).join('\n');
  const bad = [];
  if (!files.length) bad.push('no file in the diff');
  if (files.some((f) => L.isTestPath(f) || L.rx.cfTests?.test(f))) bad.push('it edits a test file: break the code, not the test');
  if (L.rx.cfProduct && files.some((f) => !L.rx.cfProduct.test(f))) bad.push('it edits outside the product (line.json counterfactual.product)');
  if (L.rx.cfDoubles?.test(changed)) bad.push('it flips a test-double or feature flag, not the real input');
  if (bad.length) { console.log(`PATCH REJECTED for ${crit}: ${bad.join('; ')}`); process.exit(1); }
  console.log(`patch ok for ${crit}: breaks ${files.join(', ')}`);
  console.log(`next: apply it on the built tip in a scratch worktree, run the criterion's test (test ${target} --criterion ${crit} --run), then: counterfactual ${target} ${crit} --record <result-dir>`);
}

// ---------------------------------------------------------------- test
function testCmd() {
  const { job, pkg, names } = resolveItem(target);
  const crit = strFlag('--criterion');
  const tree = treeOf();
  const cls = makeClassifier(L, tree, TESTS_REF);
  if (flag('--run')) {   // the heavy path: one run, no retry loop
    const each = L.tests.filter?.each ?? '{method}', join = L.tests.filter?.join ?? '|';
    const methods = crit ? cls.methodsFor(crit) : [];
    if (crit && !methods.length) die(`${crit}: no test names it on ${TESTS_REF}`);
    const run = crit ? command('runCriterion', { filter: methods.map((m) => fill(each, { method: m })).join(join), criterion: crit, folder: pkg }) : command('runItem', { folder: pkg, job, out: path.join(P(L.results.gate, { job }), 'sealed') });
    if (!run) die(`no commands.${crit ? 'runCriterion' : 'runItem'} in ${LINE_FILE}`);
    const name = `verify-${job}${crit ? `-${crit}` : ''}-sealed`;
    const tip = strFlag('--tip');
    console.log(`job ${name} on tip ${tip ?? '<--tip needed>'}: ${run}`);
    if (!flag('--submit')) { console.log('dry run: nothing submitted. Add --tip <sha> --submit to queue it (heavy: it takes a slot, run it once).'); return; }
    if (!tip) die('--submit needs --tip <sha>');
    const submit = command('submit', { name, tip, run, result: fill(L.results.sealed, { name: names?.name ?? job }) });
    if (!submit) die(`no commands.submit in ${LINE_FILE}: run it yourself: ${run}`);
    const r = shell(submit, root);
    console.log(`${r.stdout}${r.stderr}`.trim().split('\n').slice(-3).join('\n')); process.exit(r.status === 0 ? 0 : 1);
  }
  const dir = path.join(P(L.results.gate, { job }), 'sealed');
  const f = fs.existsSync(dir) && fs.readdirSync(dir).find((x) => /^sealed-.*\.json$/.test(x));
  if (!f) die(`${job}: no collected sealed result in ${dir}. Run it: verify.mjs test ${target} --run`, 75);
  const sj = readJson(path.join(dir, f), null);
  const plan = planOf(tree, names);
  const rows = stateRows(sj.rows, R.heldCodes(plan?.text ?? '', plan?.tasks ?? []));
  const log = readText(path.join(dir, 'run.out'));
  const blocks = log ? failBlocks(L, log) : [];
  const pick = crit ? rows.filter((r) => r.code === crit) : rows;
  if (crit && !pick.length) die(`${crit} is not in ${job}'s sealed result`);
  console.log(`sealed ${job} (${sj.package ?? pkg}) on ${short(sj.commit)} at ${sj.at}: ${sj.totals.passed}/${sj.totals.criteria} passed, ${sj.totals.failed} failed, ${sj.totals.notRun} not run, ${sj.totals.deferred ?? 0} deferred`);
  console.log(table(['criterion', 'state', 'tests', 'test', 'first failure line'], pick.map((r) => {
    const ms = cls.methodsFor(r.code); const b = blocks.filter((x) => ms.includes(x.method));
    return [r.code, r.state, r.tests, ms.join(',') || '-', (b[0]?.msgs[0] ?? '-').slice(0, 90)];
  })));
  process.exit(pick.some((r) => r.state === 'MISS' || r.state === 'NOT RUN') ? 1 : 0);
}

// ---------------------------------------------------------------- brief: the register quoted word for word, and the code facts
// A build brief (factory/harness/briefs/build.md) carries a REGISTER block, "> <id>: <text>" per criterion, and a CODE FACTS block, "- <fact> (<file>:<line>)".
function briefCmd() {
  const file = target ? path.resolve(target) : null;
  const text = file ? readText(file) : null;
  if (text == null) die('usage: verify.mjs brief <brief.md>');
  const section = (name) => { const m = new RegExp(`^(?:#+\\s*)?${name}\\b[^\\n]*\\n([\\s\\S]*?)(?=^(?:#+\\s*)?[A-Z][A-Z ]{3,}\\b|$(?![\\s\\S]))`, 'm').exec(text.replace(/\r\n/g, '\n')); return m ? m[1] : null; };
  const reasons = [], ok = [];
  const reg = section('REGISTER');
  const quotes = new Map();
  const idSrc = L.criterion.id;
  for (const l of (reg ?? '').split('\n')) {
    const m = new RegExp(`^>\\s*(${idSrc}):\\s*(.*)$`).exec(l.trim());
    if (!m) continue;
    if (quotes.has(m[1])) reasons.push(`${m[1]}: quoted more than once`);
    else if (!m[2]) reasons.push(`${m[1]}: the quote is empty`);
    else quotes.set(m[1], m[2]);
  }
  const named = [...new Set(text.match(new RegExp(idSrc, 'g')) ?? [])];
  if (reg == null) reasons.push('no REGISTER block: quote each criterion word for word, "> <id>: <text>"');
  const unquoted = named.filter((c) => !quotes.has(c));
  if (unquoted.length) reasons.push(`${unquoted.length} criteria named but not quoted in REGISTER: ${unquoted.slice(0, 5).join(', ')}`);
  const reader = L.commands?.registerText;
  let checked = 0;
  if (reader) for (const [id, q] of quotes) {
    const r = shell(fill(reader, { id }), root);
    const want = (r.stdout ?? '').replace(/\s+/g, ' ').trim();
    if (r.status !== 0 || !want) reasons.push(`${id}: the register has no text for it (${fill(reader, { id })})`);
    else if (want !== q.replace(/\s+/g, ' ').trim()) reasons.push(`${id}: the quote is not the register's text word for word`);
    else checked++;
  }
  if (quotes.size) ok.push(reader ? `${checked} of ${quotes.size} quotes equal the register` : `${quotes.size} quotes (no commands.registerText: not compared)`);
  const facts = section('CODE FACTS');
  const factLines = (facts ?? '').split('\n').map((l) => /^\s*-\s+.+\(([^()\s]+?):(\d+)\)\s*$/.exec(l)).filter(Boolean);
  if (facts == null || !factLines.length) reasons.push('no CODE FACTS block with "- <fact> (<file>:<line>)" lines');
  else {
    const gone = factLines.filter((m) => { const t = readText(path.join(mine, m[1])); return t == null || t.split(/\r?\n/).length < Number(m[2]); });
    if (gone.length) reasons.push(`code facts point at lines that do not exist here: ${gone.slice(0, 3).map((m) => `${m[1]}:${m[2]}`).join(', ')}`);
    else ok.push(`${factLines.length} code facts, each at a line that exists`);
  }
  const v = reasons.length ? 'REFUSED' : 'APPROVED';
  emit({ verdict: v, brief: file, reasons }, [`${v}  brief ${path.basename(file)}`, ...ok.map((l) => `  ok      ${l}`), ...reasons.map((l) => `  REFUSE  ${l}`)].join('\n'), reasons.length ? 1 : 0);
}

// ---------------------------------------------------------------- fail-first: the sealed tests on the pre-build base
// Every criterion must fail, and for the expected reason (line.json failFirst). Runs commands.runItem once in a scratch worktree on the base with the
// sealed tests of tests.ref laid over it, or classifies a run collected from elsewhere (--record <dir>). Writes <state>/fail-first/<job>.json, which approve reads.
function failFirstCmd() {
  const { job, entry, names } = resolveItem(target);
  if (!names) die(`${target}: no item folder to run`);
  const base = strFlag('--base') ?? entry?.base ?? null;
  const out = path.join(STATE, 'fail-first');
  const testsTree = sh('git', ['-C', root, 'rev-parse', `${TESTS_REF}:${L.tests.dir}`]).stdout.trim() || null;
  let runDir = strFlag('--record') ? path.resolve(strFlag('--record')) : null;
  if (!runDir) {
    if (!base) die(`${job}: no base: pass --base <the commit the build starts from>, or record it in ${rel(P(L.items.gateState))}`);
    const baseSha = sh('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`]).stdout.trim();
    if (!baseSha) die(`--base ${base} is not a commit here`);
    runDir = path.join(out, job);
    const wt = path.join(out, `${job}.wt`);
    fs.rmSync(runDir, { recursive: true, force: true });
    sh('git', ['-C', root, 'worktree', 'remove', '--force', wt]); fs.rmSync(wt, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const add = sh('git', ['-C', root, 'worktree', 'add', '-q', '--detach', wt, baseSha]);
    if (add.status !== 0) die(`could not make a scratch worktree on the base: ${add.stderr.trim()}`);
    try {
      const lay = sh('git', ['-C', wt, 'checkout', TESTS_REF, '--', L.tests.dir, names.plan]);   // the sealed tests and the plan as they are sealed
      if (lay.status !== 0) die(`could not lay the sealed tests of ${TESTS_REF} over the base: ${lay.stderr.trim()}`);
      const run = command('runItem', { folder: names.folder, out: runDir, job });
      if (!run) die(`no commands.runItem in ${LINE_FILE}`);
      console.error(`fail-first ${job}: ${run}  (on the base ${baseSha.slice(0, 9)})`);
      shell(run, wt);
    } finally { sh('git', ['-C', root, 'worktree', 'remove', '--force', wt]); }
  }
  const sf = fs.existsSync(runDir) ? fs.readdirSync(runDir).find((f) => /^sealed-.*\.json$/.test(f)) : null;
  const log = readText(path.join(runDir, 'run.out'));
  const cls = makeClassifier(L, root, TESTS_REF);
  const r = R.classifyFailFirst({ sealed: sf ? readJson(path.join(runDir, sf), null) : null, blocks: log ? failBlocks(L, log) : [], methodsFor: cls.methodsFor });
  const rec = { at: new Date().toISOString(), job, base, testsTree, run: rel(runDir), ...r };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${job}.json`), `${JSON.stringify(rec, null, 2)}\n`);
  const c = r.counts, bad = r.rows.filter((x) => x.kind !== 'expected-fail');
  const text = [`FAIL-FIRST ${bad.length ? 'REFUSED' : 'OK'}  ${job}  ${c.expectedFail} expected-fail, ${c.wrongReason} wrong-reason, ${c.prematurePass} premature-pass, ${c.noResult} no-result`,
    ...bad.map((x) => `  ${x.kind.padEnd(15)} ${x.code}${x.test ? ` (${x.test})` : ''}: ${String(x.why).slice(0, 140)}`),
    `next: ${bad.length ? 'the sealer fixes these tests (a premature pass tests nothing; a wrong reason is setup, not the missing code), then fail-first again' : 'approve may read it'}`].join('\n');
  fs.writeFileSync(path.join(out, `${job}.txt`), `${text}\n`);
  emit({ verdict: bad.length ? 'REFUSED' : 'APPROVED', cut: job, base, criteria: r.rows.map((x) => ({ id: x.code, status: x.kind, class: null })), counts: c, next: bad.length ? 'fix the tests' : 'approve' }, text, bad.length ? 1 : 0);
}

// ---------------------------------------------------------------- QA precision: of QA's NOT CLEAR lines, how many the sealed run on the same tip confirmed
function qaPrecision() {
  const jobs = Object.entries(readJson(P(L.items.gateState), { jobs: {} }).jobs ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([job, e]) => {
    const dir = P(L.results.gate, { job });
    const sd = path.join(dir, 'sealed');
    const sf = fs.existsSync(sd) ? fs.readdirSync(sd).find((f) => /^sealed-.*\.json$/.test(f)) : null;
    return { job, tip: e.tip, qaText: readText(path.join(dir, 'qa', 'last.md')), sealed: sf ? readJson(path.join(sd, sf), null) : null };
  }).filter((j) => j.qaText != null);
  const r = R.qaPrecision(jobs);
  fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(path.join(STATE, 'qa-precision.txt'), `${r.lines.join('\n')}\n`);
  emit({ verdict: 'RECORDED', used: r.used, skipped: r.skipped, notClear: r.notClear, confirmed: r.confirmed }, r.lines.join('\n'), 0);
}

const jobs = { verdict, audit: auditCmd, triage: triageCmd, dispute: disputeCmd, approve, counterfactual, test: testCmd, brief: briefCmd, 'fail-first': failFirstCmd, 'qa-precision': qaPrecision };
if (!jobs[cmd]) die('usage: verify.mjs verdict|approve|fail-first|test|triage|dispute|counterfactual|audit|brief|qa-precision <item> ...');
await jobs[cmd]();
