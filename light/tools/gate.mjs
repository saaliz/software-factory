// The gate: whether a work item may take its next step. A session's report is a claim; this is the check.
//   node factory/tools/gate.mjs work/<item>                                        where it stands and what is next
//   node factory/tools/gate.mjs work/<item> --can-start tests|build|review|release   exit 0 yes; exit 1 no, with the reasons
//   node factory/tools/gate.mjs --checks                                           the project's own checks that --prove will run (none: says so)
//   node factory/tools/gate.mjs work/<item> --prove                                the gate itself runs the commands the seal names and keeps the result in proof.json
//                                                                                  (the whole command only on a machine factory/full-run-host names, where it names one)
// A seal written with "form": 2 (every seal now) is relied on only once it holds a red proof (seal.mjs --red): in the tests-first
// order the build waits for it, in the layered order --prove and review do. A seal with no form is older and is not asked.
// A review also waits for the build note (3-build.md) to hold a line for each port the item delivers, written
// "Real path: <command> => <its last line>", or "Real path: none - <reason>" for an item with no port (skills/builder/SKILL.md, rung 4). A line still holding <command>, <its last line> or <reason> is malformed.
// The gate checks that the line is there and well formed; it does not run the command. The line is the builder's claim, read by the reviewer.
// In state(), an item held only by that goes back to `next: build`, with the reason.
// Where the seal names the real path instead (seal.mjs --real, --denied: the test writer's line, one call for each port and one denied call
// for each port with an access rule), --prove runs each call and compares the last line it prints ("kind": "real" and "denied" in proof.json:
// a real call must exit 0 and end in its line; a denied call must end in its line, whatever it exits). The build note's line is then not asked.
// A review waits until every port the seal names has its command (none still "not built") and its denied line, and the proof holds their runs.
// A project makes this the rule with factory/real-path holding `sealed`: every seal must then say something about the real path before it is
// relied on (a command, "not built", or "none - <reason>"). Without the file, or with `noted`, nothing changes for a seal that names none.
// A project may list wiring pairs in factory/wiring.json (wiring.mjs: two commands that each print names). --prove runs each pair after the
// real path and keeps its counts in proof.json ("kind": "wiring"); a name declared and not registered is red. No file: nothing changes.
// A project may list its own checks in factory/checks.json ({"checks":[{"name","command","expect"?}]}, core/checks.template.json). --prove runs
// each one after the sealed tests and keeps its name, command and exit code apart in proof.json (runs[] with "kind":"check"). A check that
// exits 0 but did not print its "expect" text is red ("missingOutput": true), not clean. No file, or an empty list: nothing changes.
// A proof holds only if it has a sealed run, was made at a commit, and that commit still fits the code: a proof with no sealed run, or
// with no commit in a git repository, is refused (the kit's own tests plant both: light/tools/gate-self.test.mjs).
// Review and release may not start without a green proof that still fits: the same seal, and no code changed since.
// A build note is a claim. The proof is the gate's own run, with the commit and the seal it ran on.
// A work item is a folder holding item.md with four headings: Criteria, Seal, Review, Release. An item that also has
// "## Objective" must pass factory/tools/criteria.mjs (factory/methods/objectives-and-criteria.md) before any step.
// A project may name the machine, or machines, its full run may run on: factory/full-run-host, one name per line (blank lines and lines
// starting with # are ignored). No file, or an empty one, means no limit and nothing below applies. This machine is os.hostname(), or
// FACTORY_HOST when that is set (how a container or a test says which machine it is); names are compared without case and without any
// domain part (studio.local is studio). On a machine that is not named, --prove runs the sealed tests' command, does not start the
// seal's whole command, prints one line saying where it must be run, and records "whole": "held" with a "held" object { host, hosts, command }
// in proof.json. A review may start on such a proof; a release may not until --prove has run on a named machine and the whole run is done.
// The build order is factory/build-order: `layered` (build first, tests sealed after, factory/methods/layered-build.md)
// or `tests-first` (tests sealed before the build). Without the file the order is tests-first, as before.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { check } from './seal.mjs';
import { criteriaProblems } from './criteria.mjs';
import { wiringPairs, runPair, pairRed, pairWhy } from './wiring.mjs';

export const HEADINGS = ['Criteria', 'Seal', 'Review', 'Release'];
export const STEPS = ['tests', 'build', 'review', 'release'];
const maxCriteria = () => Number(process.env.FACTORY_MAX_CRITERIA ?? 15);
export const ORDERS = ['layered', 'tests-first'];

/** The project's build order, read from factory/build-order. */
export function buildOrder(root) {
  const file = path.join(root, 'factory', 'build-order');
  if (!fs.existsSync(file)) return 'tests-first';
  const order = fs.readFileSync(file, 'utf8').trim();
  if (!ORDERS.includes(order)) throw new Error(`factory/build-order holds "${order}": write one of ${ORDERS.join(', ')}`);
  return order;
}
/** The machines the project's full run may run on, as written in factory/full-run-host; [] where the file is missing or empty (no limit). */
export function fullRunHosts(root) {
  const file = path.join(root, 'factory', 'full-run-host');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}
const hostName = (name) => String(name).trim().toLowerCase().split('.')[0];
/** This machine's name: FACTORY_HOST when set, else the computer's own. */
export const thisHost = (env = process.env) => (env.FACTORY_HOST?.trim() || os.hostname());
/** May this machine start the project's full run? True where no machine is named. */
export function isFullRunHost(root, env = process.env) {
  const hosts = fullRunHosts(root);
  return !hosts.length || hosts.some((h) => hostName(h) === hostName(thisHost(env)));
}
/** The project's own checks, from factory/checks.json; [] where there is no file. Throws on a file that cannot be read, never skips it. */
export function projectChecks(root) {
  const file = path.join(root, 'factory', 'checks.json');
  if (!fs.existsSync(file)) return [];
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`factory/checks.json cannot be read: ${e.message}`); }
  const list = data?.checks ?? [];
  if (!Array.isArray(list)) throw new Error('factory/checks.json: "checks" must be a list');
  const names = new Set();
  return list.map((c, i) => {
    if (!c || typeof c.name !== 'string' || !c.name.trim() || typeof c.command !== 'string' || !c.command.trim()) throw new Error(`factory/checks.json: check ${i + 1} needs a "name" and a "command"`);
    if (c.expect !== undefined && (typeof c.expect !== 'string' || !c.expect)) throw new Error(`factory/checks.json: check "${c.name}": "expect" must be a non-empty string`);
    if (names.has(c.name)) throw new Error(`factory/checks.json: the check name "${c.name}" is used twice`);
    names.add(c.name);
    return { name: c.name.trim(), command: c.command, ...(c.expect && { expect: c.expect }) };
  });
}
/** How the real path is held: `noted` (the builder's line in the build note, as before) or `sealed` (the test writer's line in the seal, run by the gate). */
export const REAL_MODES = ['noted', 'sealed'];
export function realPathMode(root) {
  const file = path.join(root, 'factory', 'real-path');
  if (!fs.existsSync(file)) return 'noted';
  const mode = fs.readFileSync(file, 'utf8').trim();
  if (!REAL_MODES.includes(mode)) throw new Error(`factory/real-path holds "${mode}": write one of ${REAL_MODES.join(', ')}`);
  return mode;
}
/**
 * A run that does not count as clean: a non-zero exit, or a check that exited 0 without printing what it must print.
 * A denied call is judged by its last line alone (a refusal may exit with any code); a wiring pair by its counts.
 */
export const runRed = (r) => (r.kind === 'wiring' ? pairRed(r) : (r.kind !== 'denied' && r.exitCode !== 0) || r.missingOutput === true);
/** Why a run is red, in a few words. */
const redWhy = (r) => {
  if (r.kind === 'wiring') return pairWhy(r);
  if (r.kind === 'real' || r.kind === 'denied') {
    const what = `the ${r.kind === 'real' ? 'real path' : 'denied call'} of "${r.name.slice(r.kind.length + 1)}"`;
    return r.kind === 'real' && r.exitCode !== 0 ? `${what} exited ${r.exitCode}` : `${what} ended in "${r.last}", not in "${r.expect}"`;
  }
  return r.exitCode !== 0 ? `the ${r.name} command exited ${r.exitCode}` : `the ${r.name} exited 0 but did not print "${r.expect}"`;
};
const runWhy = (r) => (r.kind === 'wiring' ? redWhy(r) : `${redWhy(r)}: ${r.command}`);

/** The kinds a review finding may end in: the classes of the quality-adherence record, and readability. */
export const KINDS = ['tests', 'contract', 'scope', 'design', 'wiring', 'errors', 'access', 'concurrency', 'readability'];
/** The finding lines under "## Review" (after the verdict line: "- ", "* " or "1." lines), each with the kind it ends in, if any. */
export function reviewFindings(s) {
  return body(s.Review).slice(1).filter((l) => /^([-*]|\d+[.)])\s+\S/.test(l)).map((l) => {
    const m = l.match(/\[([a-z-]+)\]\W*$/i);
    const kind = m && KINDS.includes(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
    return { line: l, kind, severity: /can follow/i.test(l) ? 'can-follow' : 'must-fix' };
  });
}
const built = (root, item) => fs.existsSync(path.join(path.resolve(root, item), '3-build.md'));

/** item.md as { heading: its lines }, for second-level headings only. */
export function sections(text) {
  const out = {};
  let at = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) { at = m[1]; out[at] = []; continue; }
    if (at) out[at].push(line);
  }
  return out;
}

// A line that is only an HTML comment is the form's own guidance, not content.
const body = (lines = []) => lines.map((l) => l.trim()).filter((l) => l && !/^<!--.*-->$/.test(l));
export const criteria = (s) => body(s.Criteria).filter((l) => /^[-*]\s+\S/.test(l)).map((l) => l.replace(/^[-*]\s+/, ''));

/**
 * The gaps a work item lists under "## Gaps" ("- G1: ..." or "- G2 (owner): ..."), each answered only by a line
 * under "## Answers" that starts with its id and names a decision file that exists. [] where the item lists none.
 */
export function gaps(root, s) {
  const answers = new Map();
  for (const l of body(s.Answers)) { const m = l.match(/^[-*]\s+(G\d+)\s*:\s*(.+)$/); if (m) answers.set(m[1], m[2].trim()); }
  return body(s.Gaps).map((l) => l.match(/^[-*]\s+(G\d+)\s*(\(owner\))?\s*:\s*(.+)$/i)).filter(Boolean).map((m) => {
    const id = m[1], said = answers.get(id);
    const file = said?.match(/[\w./-]+\.(md|json)\b/)?.[0];
    const there = file ? fs.existsSync(path.resolve(root, file)) : false;
    return { id, owner: Boolean(m[2]), text: m[3].trim(), answered: there,
      why: !said ? 'no answer' : !file ? 'its answer names no decision file' : there ? null : `its answer names ${file}, which is not there` };
  });
}
/** Why the open gaps hold the first step; empty when every gap has its decision. */
export const gapProblems = (root, s) => gaps(root, s).filter((g) => !g.answered)
  .map((g) => `gap ${g.id} is open (${g.why}): ${g.text.length > 70 ? `${g.text.slice(0, 67)}...` : g.text}${g.owner ? ' - the owner decides it' : ' - the council skill answers it'}`);

/** What the item file itself must hold before any test is written. */
export function itemProblems(root, item) {
  const file = path.join(path.resolve(root, item), 'item.md');
  if (!fs.existsSync(file)) return { problems: [`no item.md in ${item}`], s: {} };
  const s = sections(fs.readFileSync(file, 'utf8'));
  const problems = HEADINGS.filter((h) => !(h in s)).map((h) => `item.md lacks the heading "## ${h}"`);
  const list = criteria(s);
  if (!list.length) problems.push('no criteria: write each as a line starting "- " under "## Criteria"');
  if (list.length > maxCriteria()) problems.push(`${list.length} criteria: at most ${maxCriteria()} in one work item, cut it in two`);
  const repeated = list.filter((c, i) => list.indexOf(c) !== i);
  if (repeated.length) problems.push(`a criterion is written twice: ${repeated[0]}`);
  problems.push(...criteriaProblems(s));
  return { problems, s };
}

export const proofFile = (root, item) => path.join(path.resolve(root, item), 'proof.json');
const posix = (p) => p.split(path.sep).join('/');
const lastLines = (text, n = 15) => String(text ?? '').split(/\r?\n/).filter((l) => l.trim()).slice(-n).map((l) => l.slice(0, 300));
const lines = (text) => (text ? text.split(/\r?\n/).filter(Boolean) : []);
const git = (root, ...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
// Everything but the work item's own folder: the proof, the seal and the notes live there and are not the code.
const outside = (item) => ['--', '.', `:(exclude)${posix(item)}`];
/** The commit and the uncommitted changes outside the work item; null where the folder is not a git repository. */
const gitState = (root, item) => {
  const commit = git(root, 'rev-parse', 'HEAD');
  return commit ? { commit, uncommitted: lines(git(root, 'status', '--porcelain', ...outside(item))).length } : null;
};

/** Why a form 2 seal is not relied on yet; empty for a seal that holds a red proof, and for one written before the form. */
export function redProblems(root, item) {
  const c = check(root, item);
  if (!c.sealed || c.form < 2 || c.red.length) return [];
  return [`the seal holds no red proof: run node factory/tools/seal.mjs ${posix(item)} --red "<kind> :: <command> :: <broken copy> :: <failing line>"`];
}

const REAL = /^\s*(?:[-*+]\s+)?\**\s*Real path(?:\*\*)?:\**\s*(.*?)\s*$/i;
const REAL_FORMS = 'write "Real path: <command> => <its last line>" for each port, or "Real path: none - <reason>" when the item delivers none';
/** Why the build note does not yet hold a well formed real-path line; empty when it does. */
export function realPathProblems(root, item) {
  const file = path.join(path.resolve(root, item), '3-build.md');
  const found = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : []).map((l) => [l, l.match(REAL)]).filter(([, m]) => m);
  if (!found.length) return [`3-build.md holds no line starting "Real path:": ${REAL_FORMS}`];
  const bad = found.filter(([, m]) => /<(?:command|its last line|reason)>/.test(m[1]) || (!/^none\s+-\s+\S/i.test(m[1]) && !/^[^=\s].*=>\s*\S/.test(m[1])));
  return bad.length ? [`a real-path line is malformed: "${bad[0][0].trim().slice(0, 120)}"; ${REAL_FORMS}`] : [];
}

const sealWith = (item) => `node factory/tools/seal.mjs ${posix(item)}`;
/**
 * What the seal must still say about the real path; empty when nothing is owed.
 * Always: under factory/real-path `sealed`, a seal that says nothing. With `forReview`: a port still "not built", and a port with no denied line.
 */
export function sealedPathProblems(root, item, forReview = false) {
  const c = check(root, item);
  if (!c.sealed) return [];
  if (!c.real.length) {
    return realPathMode(root) === 'sealed'
      ? [`the seal names no real path: the test writer adds one for each port the item delivers: ${sealWith(item)} --real "<port> :: <command> :: <its last line>" (or "<port> :: not built" until it can be called, or "none - <reason>")`]
      : [];
  }
  if (!forReview) return [];
  const out = [];
  for (const e of c.real.filter((x) => x.port)) {
    if (!e.command) out.push(`the seal says "${e.port}" is not built: the test writer names its real path: ${sealWith(item)} --real "${e.port} :: <command> :: <its last line>"`);
    if (!c.denied.some((d) => d.port === e.port)) out.push(`the seal holds no denied call for "${e.port}": ${sealWith(item)} --denied "${e.port} :: <command> :: <its last line>" (or "${e.port} :: none - <reason>" where no access rule applies)`);
  }
  return out;
}

/** The gate runs the commands the seal names, and writes what happened. Nothing a session says stands in for this. */
export function prove(root, item, now = new Date()) {
  const { problems } = itemProblems(root, item);
  if (problems.length) return { ok: false, reasons: problems };
  const seal = check(root, item);
  if (seal.problems.length) return { ok: false, reasons: seal.problems };
  const noRed = redProblems(root, item);
  if (noRed.length) return { ok: false, reasons: noRed };
  const unnamed = sealedPathProblems(root, item, true);
  if (unnamed.length) return { ok: false, reasons: unnamed };
  if (!seal.command) return { ok: false, reasons: ['the seal names no command to run: seal with --command "<the sealed tests\' command>", or reseal with --reseal "<why>" --command "<it>"'] };
  const at = gitState(root, item);
  const minutes = Number(process.env.FACTORY_PROVE_MINUTES ?? 60);
  // A test runner that starts the gate marks its children as its own (Node sets NODE_TEST_CONTEXT), and a marked
  // `node --test` reports to its parent and exits 0 even when a test fails. The proof must never inherit that.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  // The whole run is held on a machine the project does not name: the sealed tests still run here.
  const hosts = fullRunHosts(root);
  const held = seal.whole && !isFullRunHost(root) ? { host: thisHost(), hosts, command: seal.whole } : null;
  let checks, pairs;
  try { checks = projectChecks(root); pairs = wiringPairs(root); } catch (e) { return { ok: false, reasons: [e.message] }; }
  const start = (command) => {
    const r = spawnSync(command, { cwd: root, shell: true, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: minutes * 60000 });
    return { exitCode: r.status ?? -1, stdout: r.stdout ?? '', out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
  };
  const plain = ([name, command, chk]) => {
    const { exitCode, out } = start(command);
    return { name, ...(chk && { kind: 'check' }), command, exitCode, ...(chk?.expect && { expect: chk.expect, missingOutput: exitCode === 0 && !out.includes(chk.expect) }), tail: lastLines(out) };
  };
  // The real path and the denied call, as the seal names them: the last line printed is compared (the last on stdout; on stderr where stdout is empty).
  const call = (kind) => (e) => {
    const r = start(e.command);
    const last = lastLines(r.stdout, 1)[0] ?? lastLines(r.out, 1)[0] ?? '';
    const off = !last.includes(e.last);
    return { name: `${kind}:${e.port}`, kind, command: e.command, exitCode: r.exitCode, expect: e.last, last, missingOutput: kind === 'real' ? r.exitCode === 0 && off : off, tail: lastLines(r.out) };
  };
  const runs = [
    ...[['sealed', seal.command], ...(seal.whole && !held ? [['whole', seal.whole]] : [])].map(plain),
    ...seal.real.filter((e) => e.command).map(call('real')),
    ...seal.denied.filter((e) => e.command).map(call('denied')),
    ...pairs.map((p) => ({ name: `wiring:${p.name}`, kind: 'wiring', ...runPair(root, p, start) })),
    ...checks.map((c) => [`check:${c.name}`, c.command, c]).map(plain),
  ];
  const record = {
    at: now.toISOString(), commit: at?.commit ?? null, uncommitted: at?.uncommitted ?? null,
    sealedAt: seal.sealedAt, seal: seal.stamp, whole: held ? 'held' : seal.whole ? 'run' : 'not named in the seal', ...(held && { held }),
    runs, ok: runs.every((r) => !runRed(r)),
  };
  fs.writeFileSync(proofFile(root, item), `${JSON.stringify(record, null, 2)}\n`);
  return { ok: record.ok, record, reasons: runs.filter(runRed).map(runWhy) };
}

/** Why the proof does not stand; empty when it does. */
export function proofProblems(root, item) {
  const file = proofFile(root, item);
  const how = `run: node factory/tools/gate.mjs ${posix(item)} --prove`;
  if (!fs.existsSync(file)) return [`not proven: no proof.json; ${how}`];
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const red = (record.runs ?? []).filter(runRed);
  if (!record.ok || red.length) return red.length ? red.map((r) => `the proof is red: ${redWhy(r)}`) : ['the proof is red'];
  // A proof that ran nothing proves nothing: it must hold the sealed tests' own run.
  if (!(record.runs ?? []).some((r) => r.name === 'sealed')) return [`the proof holds no sealed run, so it scored no criterion; ${how}`];
  const problems = [];
  const sealNow = check(root, item);
  if (sealNow.stamp !== record.seal) problems.push(`the seal changed since the proof; ${how}`);
  // A call the seal names and the proof never ran is not proven, whatever the proof says of itself.
  for (const [kind, what] of [['real', 'real path'], ['denied', 'denied call']]) {
    for (const e of sealNow[kind].filter((x) => x.command)) if (!record.runs.some((r) => r.name === `${kind}:${e.port}` && r.command === e.command)) problems.push(`the proof holds no run of the ${what} of "${e.port}", which the seal names; ${how}`);
  }
  const now = gitState(root, item);
  if (now && !record.commit) problems.push(`the proof names no commit, so it cannot be tied to this code; ${how}`);
  if (now && record.commit) {
    if (record.uncommitted) problems.push(`proved on ${record.uncommitted} uncommitted changes outside the work item: commit them; ${how}`);
    const since = git(root, 'diff', '--name-only', record.commit, 'HEAD', ...outside(item));
    if (since === null) problems.push(`the proof names a commit this repository does not hold; ${how}`);
    else if (lines(since).length) problems.push(`the code changed since the proof (${lines(since).length} files); ${how}`);
    if (now.uncommitted) problems.push(`${now.uncommitted} uncommitted changes outside the work item since the proof: commit them; ${how}`);
  }
  return problems;
}

/** Why a release waits: the proof holds the whole run back, because it was made on a machine the project does not name. Empty otherwise. */
export function wholeProblems(root, item) {
  const file = proofFile(root, item);
  const record = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (record?.whole !== 'held') return [];
  const h = record.held ?? {};
  return [`the whole run has not run: the proof was made on ${h.host}, and the full run is limited to ${(h.hosts ?? []).join(', ')}; run on one of them: node factory/tools/gate.mjs ${posix(item)} --prove`];
}

/** May the step start? */
export function canStart(root, item, step) {
  if (!STEPS.includes(step)) return { ok: false, reasons: [`unknown step "${step}": one of ${STEPS.join(', ')}`] };
  const { problems, s } = itemProblems(root, item);
  const reasons = [...problems], warnings = [];
  const layered = buildOrder(root) === 'layered';
  // Nothing is built or sealed on an open gap: the answer comes first (factory/skills/council/SKILL.md).
  if ((step === 'tests' || step === 'build') && !reasons.length) reasons.push(...gapProblems(root, s));
  if (layered && step === 'tests' && !reasons.length && !built(root, item)) reasons.push('layered order: the build comes first; no 3-build.md yet');
  if (layered && step === 'build') {
    // Building before the seal is the layered order; once sealed, the seal must still hold.
    if (!reasons.length && check(root, item).sealed) reasons.push(...check(root, item).problems);
  } else if (step !== 'tests' && !reasons.length) reasons.push(...check(root, item).problems);
  // The first step that relies on the seal: the build in tests-first, the proof and so the review in layered.
  // Where the project keeps the real path in the seal, the seal must say something about it by then too.
  if (!reasons.length && (layered ? step === 'review' || step === 'release' : step !== 'tests')) reasons.push(...redProblems(root, item), ...sealedPathProblems(root, item));
  // A review waits for the test writer to name each port's call, and its denied one.
  if ((step === 'review' || step === 'release') && !reasons.length) reasons.push(...sealedPathProblems(root, item, true));
  // In either order, review and release wait for the gate's own green run on the same seal.
  if ((step === 'review' || step === 'release') && !reasons.length) reasons.push(...proofProblems(root, item));
  // The builder's claim about each port, read by the reviewer; the gate only checks that it is there.
  if (step === 'release' && !reasons.length) reasons.push(...wholeProblems(root, item));
  // Where the seal names the real path the gate has run it, and the builder's line is not asked.
  if (step === 'review' && !reasons.length && !check(root, item).real.length) reasons.push(...realPathProblems(root, item));
  if (step === 'release' && !reasons.length) {
    const verdict = body(s.Review)[0] ?? '';
    if (!/^clear\b/i.test(verdict)) reasons.push(verdict ? `the review is not clear: ${verdict}` : 'no review yet: "## Review" is empty');
    // Release A only warns about a finding with no kind; a later release may refuse it (CHANGELOG.md).
    const bare = reviewFindings(s).filter((f) => !f.kind);
    if (bare.length) warnings.push(`${bare.length} review finding${bare.length === 1 ? '' : 's'} not ending in a kind word; end each in one of [${KINDS.join('|')}]: ${bare[0].line.slice(0, 80)}`);
  }
  return { ok: reasons.length === 0, reasons, warnings };
}

/** Where the item stands: the next step, or done. */
export function state(root, item) {
  const { problems, s } = itemProblems(root, item);
  if (problems.length) return { next: 'item', reasons: problems };
  const seal = check(root, item);
  const layered = buildOrder(root) === 'layered';
  if (!seal.sealed) return { next: layered && !built(root, item) ? 'build' : 'tests', reasons: [] };
  if (seal.problems.length) return { next: 'stopped', reasons: seal.problems };
  if (body(s.Release).length) return { next: 'done', reasons: [] };
  // A form 2 seal with no red proof is not relied on: back to the test writer, or in the layered order on to the proof, which says so.
  const noRed = redProblems(root, item);
  if (noRed.length) return layered ? { next: 'prove', reasons: [...noRed, ...proofProblems(root, item)] } : { next: 'tests', reasons: noRed };
  // The same for a seal that owes a word on the real path; once the item is built, a port still "not built" or with no denied line is the test writer's to name.
  const owed = sealedPathProblems(root, item, built(root, item));
  if (owed.length) return { next: 'tests', reasons: owed };
  const verdict = body(s.Review)[0] ?? '';
  const proof = proofProblems(root, item);
  if (/^clear\b/i.test(verdict)) {
    const hold = proof.length ? proof : wholeProblems(root, item);
    return hold.length ? { next: 'prove', reasons: hold } : { next: 'release', reasons: [] };
  }
  if (verdict) return { next: 'build', reasons: [`the review named: ${verdict}`] };
  // The build's note says it is done; that is a claim. The review waits for the gate's own run.
  // Layered: the build came before the seal, so a sealed item goes on to that run the same way.
  if (!proof.length) { const real = seal.real.length ? [] : realPathProblems(root, item); return real.length ? { next: 'build', reasons: real } : { next: 'review', reasons: [] }; }
  if (built(root, item)) return { next: 'prove', reasons: proof };
  return { next: 'build', reasons: [] };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [item, flag, step] = process.argv.slice(2);
  const root = process.cwd();
  if (item === '--checks') {
    try {
      const list = projectChecks(root);
      console.log(list.length ? `${list.length} project checks run by --prove:` : 'no project checks: factory/checks.json is missing or lists none');
      list.forEach((c) => console.log(`  ${c.name}: ${c.command}${c.expect ? `  (must print: ${c.expect})` : ''}`));
      const pairs = wiringPairs(root);
      console.log(pairs.length ? `${pairs.length} wiring pairs run by --prove:` : 'no wiring pairs: factory/wiring.json is missing or lists none');
      pairs.forEach((p) => console.log(`  ${p.name}: ${p.declared}  <>  ${p.registered}`));
      console.log(realPathMode(root) === 'sealed' ? 'the real path: sealed (the test writer names it in the seal; --prove runs it)' : 'the real path: noted (the builder\'s line in 3-build.md; --prove runs it only where a seal names it)');
    } catch (e) { console.error(e.message); process.exit(1); }
    process.exit(0);
  }
  if (!item || (flag && !['--can-start', '--prove'].includes(flag))) { console.error('usage: gate.mjs work/<item> [--can-start tests|build|review|release | --prove]'); process.exit(2); }
  if (flag === '--prove') {
    const r = prove(root, item);
    (r.record?.runs ?? []).forEach((x) => console.log(x.kind === 'wiring' ? `${x.name}: ${x.failed ? `its ${x.failed} command exited ${x.exitCode}` : `declared ${x.declared}, registered ${x.registered}, missing ${x.missingCount}, twice ${x.twiceCount}, extra ${x.extra}`}`
      : `${x.name}: exit ${x.exitCode}  ${x.command}${x.kind === 'real' || x.kind === 'denied' ? `  => ${x.last}` : ''}`));
    if (r.record?.held) console.log(`the full run is limited to ${r.record.held.hosts.join(', ')}: not started on ${r.record.held.host}; run it there with the same command (node factory/tools/gate.mjs ${item} --prove)`);
    if (r.ok) console.log(`proven at ${r.record.commit ?? 'no commit (not a git repository)'}; the whole command: ${r.record.whole}`);
    else { console.error('not proven:'); r.reasons.forEach((x) => console.error(`  ${x}`)); process.exit(1); }
  } else if (flag) {
    const r = canStart(root, item, step);
    (r.warnings ?? []).forEach((x) => console.error(`warning: ${x}`));
    if (r.ok) console.log(`${step} may start`);
    else { console.error(`${step} may not start:`); r.reasons.forEach((x) => console.error(`  ${x}`)); process.exit(1); }
  } else {
    const r = state(root, item);
    console.log(`next: ${r.next}`);
    r.reasons.forEach((x) => console.log(`  ${x}`));
    if (r.next === 'stopped' || r.next === 'item') process.exit(1);
  }
}
