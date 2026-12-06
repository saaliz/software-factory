// The plan check: what a script can check of an activity plan before anything is dispatched from it.
//   node factory/tools/plan.mjs <plan.md>                  "plan holds", or the problems (exit 1)
//   node factory/tools/plan.mjs <plan.md> --verify         also runs every premise's own check command and compares its output
//   node factory/tools/plan.mjs <plan.md> --can-start <n>  may step n be dispatched: the form holds, a major plan has a clear
//                                                          independent check, no open owner decision blocks the step, and
//                                                          every premise that names a command still holds, and each
//                                                          step it says it comes after is checked off. The step that
//                                                          is the plan check itself needs no earlier check. A step whose
//                                                          newest record is an unexpected FAIL may not start again until
//                                                          a line that is not a record is added under Updates
//   node factory/tools/plan.mjs <plan.md> --record <n> PASS|FAIL <result-file> [--expected FAIL]
//                                                          append "- <date>: record step <n> PASS|FAIL[ (expected)]: <result-file>"
//                                                          to Updates; a step that is not in Steps is refused (exit 1)
// The form and the reasons are in the planning skill (factory/skills/planning/SKILL.md and its references/plan-form.md).
// It checks form and what a command can show, never whether the plan is wise: that is the independent check's job.
// A premise's check is run through the shell, like the commands a seal names: run it only on plans your own project wrote.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const SIZES = ['small', 'medium', 'major'];
// A section is found by the first words of its heading, at any level from ## to ####.
const NAMES = [
  ['goal', /^goal\b/i], ['premises', /^premises\b/i], ['requirements', /^requirements\b/i], ['notInScope', /^not in scope\b/i],
  ['decisions', /^owner decisions\b/i], ['risks', /^risks\b/i], ['landings', /^landings\b/i], ['steps', /^steps\b/i], ['updates', /^updates\b/i],
];
const NEEDED = {
  small: ['goal'],
  medium: ['goal', 'premises', 'requirements', 'decisions', 'steps'],
  major: ['goal', 'premises', 'requirements', 'notInScope', 'decisions', 'risks', 'landings', 'steps', 'updates'],
};
const TITLES = { goal: 'Goal and done', premises: 'Premises', requirements: 'Requirements checklist', notInScope: 'Not in scope',
  decisions: 'Owner decisions', risks: 'Risks', landings: 'Landings', steps: 'Steps', updates: 'Updates' };

const plain = (s) => s.replace(/\*\*/g, '').trim();
const short = (s, n = 70) => { const t = plain(s).replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n - 3)}...` : t; };

/** The plan as { head: the lines before the first section, sections: { name: its lines, sub-headings included }, ranges: { name: [first line, end] }, lines }. */
export function parse(text) {
  const lines = text.split(/\r?\n/);
  const heads = [];
  lines.forEach((line, i) => { const m = line.match(/^(#{2,4})\s+(.+?)\s*$/); if (m) heads.push({ i, level: m[1].length, title: plain(m[2]) }); });
  const sections = {};
  const ranges = {};
  let first = lines.length;
  heads.forEach((h, k) => {
    const name = NAMES.find(([, re]) => re.test(h.title))?.[0];
    if (!name || name in sections) return;
    first = Math.min(first, h.i);
    const end = heads.slice(k + 1).find((x) => x.level <= h.level)?.i ?? lines.length;
    sections[name] = lines.slice(h.i + 1, end);
    ranges[name] = [h.i + 1, end];
  });
  return { head: lines.slice(0, first), sections, ranges, lines };
}

/** Top-level list items of a section, each with the lines under it. */
export function bullets(lines = []) {
  const out = [];
  for (const line of lines) {
    if (/^#{2,4}\s/.test(line)) { out.push(null); continue; } // a sub-heading ends the item above it
    if (/^([-*]|\d+\.)\s+\S/.test(line)) out.push([line]);
    else if (out.at(-1) && line.trim()) out.at(-1).push(line);
  }
  return out.filter(Boolean).map((b) => b.join('\n'));
}
const said = (lines = []) => lines.some((l) => l.trim() && !/^<!--.*-->$/.test(l.trim()));
const none = (lines = []) => lines.some((l) => /^([-*]\s+)?none\b/i.test(plain(l)));

/** A premise's own check: { command, expect } when it names a command and what it prints, { read: true } when it is a reading. */
export function premiseCheck(bullet) {
  const m = bullet.match(/check(?:ed)?(?: by)?\**\s*:?\**\s*`([^`]+)`\s*(?:=>|->|→)\s*([^\n]+)/i);
  if (m) return { command: m[1].trim(), expect: m[2].trim().replace(/[`.;]+$/g, '').replace(/^`/, '').trim() };
  return /\bcheck(?:ed)?(?: by)?\b\**\s*:?/i.test(bullet) ? { read: true } : null;
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => plain(c));
/** The owner decisions table as rows of { id, decision, recommendation, blocks, answer, open }. */
export function decisions(lines = []) {
  const rows = lines.filter((l) => /^\s*\|/.test(l));
  if (rows.length < 2) return { rows: [], columns: null };
  const head = cells(rows[0]).map((c) => c.toLowerCase());
  const col = (word) => head.findIndex((c) => c.includes(word));
  const columns = { decision: col('decision'), recommendation: col('recommend'), blocks: col('block'), answer: col('answer') };
  const out = rows.slice(1).filter((l) => !/^\s*\|[\s:|-]+\|?\s*$/.test(l)).map((l) => {
    const c = cells(l);
    const at = (k) => (columns[k] >= 0 ? c[columns[k]] ?? '' : '');
    const answer = at('answer');
    return { id: c[0], decision: at('decision'), recommendation: at('recommendation'), blocks: at('blocks'), answer,
      open: !answer || /^(pending|open|asked|not asked|to ask|-+|—)\b/i.test(answer) || /^[-—]+$/.test(answer) };
  });
  return { rows: out, columns };
}
// A record of the owner's words: a file path or a decision id, not a retelling.
const RECORD = /[\w./-]+\.(json|md|ya?ml|txt)\b|\b[A-Z]{2,}(-[A-Z0-9]+)*-\d[\w-]*/;
const SOURCE = /`[^`]+`|[\w./-]+\.(md|json|ya?ml|mjs|cjs|js|ts|cs|py|sql|txt|toml|sh)\b|\b[A-Z][A-Z0-9]+(-[A-Z0-9]+)*-\d[\w.-]*|\bsource\s*:|\b(rule|section|§)\s*\d/i;

/** The steps as { id, done, hasDoneWhen, text }. */
export function steps(lines = []) {
  return bullets(lines).map((b) => {
    const m = b.match(/^[-*]\s+\[( |x|X)\]\s*\**\s*([0-9]+[a-z]?)\b/);
    return m ? { id: m[2], done: m[1] !== ' ', hasDoneWhen: /done when/i.test(b), text: b } : null;
  }).filter(Boolean);
}

// A step's result, as --record writes it under Updates.
const RECORD_LINE = /^[-*]\s+(?:\d{4}-\d{2}-\d{2}:?\s+)?record step (\d+[a-z]?) (PASS|FAIL)( \(expected\))?/i;

/** The Updates section's lines, oldest first: { step, pass, expected, text } for a record, null for any other line (a plan change). */
export function timeline(lines = []) {
  return bullets(lines).map((b) => {
    const text = b.split('\n')[0];
    const m = text.match(RECORD_LINE);
    return m ? { step: m[1], pass: m[2].toUpperCase() === 'PASS', expected: Boolean(m[3]), text } : null;
  });
}

/** The independent checks an Updates section records, oldest first: each { clear }. */
export function checks(lines = []) {
  return bullets(lines).filter((b) => !RECORD_LINE.test(b) && /\b(plan|independent|delta)\s+check\b/i.test(b.split('\n')[0]))
    .map((b) => { const first = b.split('\n')[0]; return { clear: /\bCLEAR\b/.test(first) && !/\bNOT CLEAR\b/.test(first), text: first }; });
}

/** Every problem with the plan's form. { size, problems, summary }. */
export function planProblems(text) {
  const { head, sections: s } = parse(text);
  const problems = [];
  const headText = head.join('\n');
  const size = headText.match(/^\**size\**\s*:\**\s*(\w+)/im)?.[1]?.toLowerCase();
  if (!size) problems.push('no size: write "Size: small|medium|major - <the reason>" under the title, before any section');
  else if (!SIZES.includes(size)) problems.push(`size "${size}": one of ${SIZES.join(', ')}`);
  if (!/\bstatus\**\s*:\**\s*\S/i.test(headText)) problems.push('no status: write "Status: plan | in progress | done" under the title');
  const needed = NEEDED[SIZES.includes(size) ? size : 'major'];
  for (const name of needed) if (!(name in s)) problems.push(`no "${TITLES[name]}" section`);

  if ('goal' in s) {
    if (!said(s.goal)) problems.push('Goal and done is empty: one sentence, then what evidence shows it is done');
    else if (!/done when/i.test(s.goal.join('\n'))) problems.push('Goal and done names no "done when": the evidence that will show it is finished');
  }
  const premises = bullets(s.premises).map((b) => ({ text: b, check: premiseCheck(b) }));
  if ('premises' in s) {
    if (!premises.length && !none(s.premises)) problems.push('Premises is empty: one line per fact the plan relies on, each with its check, or "- none"');
    for (const p of premises) if (!p.check && !/^[-*]\s+none\b/i.test(plain(p.text))) problems.push(`a premise has no check: ${short(p.text)} (add "check: \`<command>\` => <what it prints>", or "check: <what was read, with file and line>")`);
  }
  if ('requirements' in s) {
    const items = bullets(s.requirements).filter((b) => /^[-*]\s+\[( |x|X)\]/.test(b));
    if (!items.length) problems.push('Requirements checklist has no "- [ ]" item: list everything the work must satisfy, each with its source');
    for (const b of items) if (!SOURCE.test(b)) problems.push(`a requirement names no source: ${short(b)} (a file, a rule number or a record id)`);
  }
  if ('notInScope' in s && !bullets(s.notInScope).length && !none(s.notInScope)) problems.push('Not in scope is empty: what a reader might expect here, each with its reason, or "- none"');

  const table = decisions(s.decisions);
  if ('decisions' in s) {
    if (!table.columns) { if (!none(s.decisions)) problems.push('Owner decisions has no table: columns #, Decision, Recommendation, Blocks steps, Answer (record); or the line "none"'); }
    else {
      for (const [k, label] of [['decision', 'Decision'], ['recommendation', 'Recommendation'], ['blocks', 'Blocks steps'], ['answer', 'Answer (record)']]) {
        if (table.columns[k] < 0) problems.push(`the Owner decisions table has no "${label}" column`);
      }
      for (const r of table.rows) {
        if (table.columns.recommendation >= 0 && !r.recommendation) problems.push(`decision ${r.id}: no recommendation`);
        if (table.columns.blocks >= 0 && !r.blocks) problems.push(`decision ${r.id}: say which steps it blocks, or "none"`);
        if (table.columns.answer >= 0 && !r.open && !RECORD.test(r.answer)) problems.push(`decision ${r.id}: the answer names no record (a decision file or id); an answer with no record is a claim`);
      }
    }
  }
  if ('risks' in s) {
    const risks = bullets(s.risks);
    if (!risks.length && !none(s.risks)) problems.push('Risks is empty: what could stop this halfway, each turned into a premise or a decision, or "- none"');
    for (const b of risks) if (!/->|→|=>|\bpremise|\bdecision|\bstep\s*\d|\b[A-Z]{1,3}-?\d+\b/i.test(b) && !/^[-*]\s+none\b/i.test(plain(b))) problems.push(`a risk leads nowhere: ${short(b)} (end it "-> premise ...", "-> decision ..." or "-> step ...")`);
  }
  if ('landings' in s) {
    const landings = bullets(s.landings);
    if (!landings.length) problems.push('Landings is empty: one line per landing, with its one review and its one full run');
    for (const b of landings) if (!/review/i.test(b) || !/\b(run|suite|tests?)\b/i.test(b)) problems.push(`a landing does not name its review and its run: ${short(b)}`);
  }
  const list = steps(s.steps);
  if ('steps' in s) {
    if (!list.length) problems.push('Steps has no "- [ ] <n>. ..." item: fixed steps, each with a done check');
    const seen = new Set();
    for (const st of list) {
      if (seen.has(st.id)) problems.push(`step ${st.id} is written twice`);
      seen.add(st.id);
      if (!st.hasDoneWhen) problems.push(`step ${st.id} has no "done when": ${short(st.text, 50)}`);
    }
    const ids = new Set(list.map((x) => x.id.replace(/[a-z]$/, '')));
    for (const r of table.rows) for (const n of r.blocks.match(/\d+/g) ?? []) if (list.length && !ids.has(n)) problems.push(`decision ${r.id} blocks step ${n}, which is not in Steps`);
  }
  if ('updates' in s && !bullets(s.updates).length) problems.push('Updates is empty: one dated line when the plan was written, then one per change');

  const open = table.rows.filter((r) => r.open);
  const runnable = premises.filter((p) => p.check?.command).length;
  const summary = `${size ?? 'unsized'}: ${premises.length} premises (${runnable} with a command), ${table.rows.length} owner decisions (${open.length} open), ${list.length} steps (${list.filter((x) => x.done).length} done)`;
  return { size, problems, summary, premises, table, list, checks: checks(s.updates), timeline: timeline(s.updates) };
}

/** Run each premise's command and compare what it prints. One problem per premise that no longer holds. */
export function verifyPremises(premises, cwd, run = spawnSync) {
  const out = [];
  for (const p of premises.filter((x) => x.check?.command)) {
    const { command, expect } = p.check;
    const r = run(command, { cwd, shell: true, encoding: 'utf8', timeout: Number(process.env.FACTORY_PLAN_SECONDS ?? 60) * 1000 });
    const printed = `${r.stdout ?? ''}`.trim();
    const m = expect.match(/^exit\s+(\d+)$/i);
    const holds = m ? r.status === Number(m[1]) : r.status === 0 && printed.includes(expect);
    if (!holds) out.push(`a premise no longer holds: \`${command}\` should give ${expect}; it exited ${r.status ?? 'on a signal'} and printed ${printed ? `"${short(printed, 80)}"` : 'nothing'}`);
  }
  return out;
}

/** Why step n is held after an unexpected FAIL, or null. A step that failed without the plan expecting it is not briefed again, and no later record of it counts, until a line that is not a record is added under Updates. */
function failBlock(tl, n) {
  const at = tl.findLastIndex((t) => t?.step === String(n));
  const last = tl[at];
  if (last && !last.pass && !last.expected && tl.slice(at + 1).every(Boolean)) {
    return `step ${n}'s newest record is an unexpected FAIL (${short(last.text.replace(/^[-*]\s+/, ''), 90)}) and the plan has not changed since: add a line under Updates saying what changed, for example "- ${today()}: step ${n} re-briefed after the FAIL: <what changed in the plan or the brief>"`;
  }
  return null;
}

/** May step n be dispatched from this plan? */
export function canStart(text, n, cwd, run = spawnSync) {
  const r = planProblems(text);
  const reasons = [...r.problems];
  const step = r.list.find((x) => x.id === String(n));
  if (!reasons.length && !step) reasons.push(`no step ${n} in Steps`);
  if (step?.done) reasons.push(`step ${n} is already checked off`);
  // The step that is the plan check itself may start before any check exists: it is what records one.
  const isCheck = step && /\b(plan|independent|delta)\s+check\b/i.test(step.text.split('\n')[0]);
  // A step that names the steps it comes after ("after steps 1 and 2", "Input: steps 1, 2 and 3") waits for them.
  for (const m of step?.text.matchAll(/\b(?:after|input:)\s+steps?\s+((?:\d+[a-z]?(?:\s*,\s*|\s+and\s+)?)+)/gi) ?? []) {
    for (const id of m[1].match(/\d+[a-z]?/g) ?? []) {
      const before = r.list.find((x) => x.id === id);
      if (before && !before.done) reasons.push(`step ${n} comes after step ${id}, which is not checked off`);
    }
  }
  if (r.size === 'major' && !isCheck) {
    const last = r.checks.at(-1);
    if (!last) reasons.push('a major plan needs an independent check before anything is dispatched: none is recorded under Updates');
    else if (!last.clear) reasons.push(`the last independent check is not CLEAR: ${short(last.text, 90)}`);
  }
  const base = String(n).replace(/[a-z]$/, '');
  for (const d of r.table.rows.filter((x) => x.open)) {
    if ((d.blocks.match(/\d+[a-z]?/g) ?? []).some((b) => b === String(n) || b === base)) reasons.push(`owner decision ${d.id} is open and blocks step ${n}: ${short(d.decision, 60)}`);
  }
  const blocked = failBlock(r.timeline, n);
  if (blocked) reasons.push(blocked);
  if (!r.problems.length) reasons.push(...verifyPremises(r.premises, cwd, run));
  return { ok: reasons.length === 0, reasons, summary: r.summary };
}

const today = () => new Date().toISOString().slice(0, 10);

/** The plan text with one record line appended to Updates. Throws when the step is not in Steps, the plan has no Updates section, or the step is blocked by an unexpected FAIL (only a plan change unblocks it, not another record). */
export function recordStep(text, n, verdict, resultFile, { expected = false, date = today() } = {}) {
  const { sections, ranges, lines } = parse(text);
  if (!steps(sections.steps).some((x) => x.id === String(n))) throw new Error(`no step ${n} in Steps`);
  if (!ranges.updates) throw new Error('the plan has no Updates section to record in');
  if (!['PASS', 'FAIL'].includes(verdict)) throw new Error('the verdict is PASS or FAIL');
  if (expected && verdict !== 'FAIL') throw new Error('--expected applies to a FAIL only');
  const blocked = failBlock(timeline(sections.updates), n);
  if (blocked) throw new Error(`refused to record: ${blocked}`);
  const [from, end] = ranges.updates;
  let at = end;
  while (at > from && !lines[at - 1].trim()) at--;
  const line = `- ${date}: record step ${n} ${verdict}${expected ? ' (expected)' : ''}: ${resultFile}`;
  return [...lines.slice(0, at), line, ...lines.slice(at)].join('\n');
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, flag, step, ...more] = process.argv.slice(2);
  const usage = 'usage: plan.mjs <plan.md> [--verify | --can-start <step> | --record <step> PASS|FAIL <result-file> [--expected FAIL]]';
  const [verdict, resultFile, ...tail] = more;
  const recordOk = flag !== '--record' || (step && ['PASS', 'FAIL'].includes(verdict) && resultFile && (!tail.length || (verdict === 'FAIL' && tail.length === 2 && tail[0] === '--expected' && tail[1] === 'FAIL')));
  if (!file || (flag && !['--verify', '--can-start', '--record'].includes(flag)) || (flag === '--can-start' && !step) || !recordOk) { console.error(usage); process.exit(2); }
  if (!fs.existsSync(file)) { console.error(`no plan at ${file}`); process.exit(2); }
  const text = fs.readFileSync(file, 'utf8');
  const cwd = process.cwd();
  if (flag === '--record') {
    if (!fs.existsSync(resultFile)) { console.error(`no result file at ${resultFile}`); process.exit(2); }
    try {
      fs.writeFileSync(file, recordStep(text, step, verdict, resultFile, { expected: tail.length > 0 }));
    } catch (e) { console.error(e.message); process.exit(1); }
    console.log(`recorded step ${step} ${verdict}${tail.length ? ' (expected)' : ''} in ${file}`);
    process.exit(0);
  }
  if (flag === '--can-start') {
    const r = canStart(text, step, cwd);
    if (r.ok) { console.log(`step ${step} may start (${r.summary})`); process.exit(0); }
    console.error(`step ${step} may not start:`); r.reasons.forEach((x) => console.error(`  ${x}`)); process.exit(1);
  }
  const r = planProblems(text);
  const stale = flag === '--verify' && !r.problems.length ? verifyPremises(r.premises, cwd) : [];
  const all = [...r.problems, ...stale];
  if (!all.length) { console.log(`plan holds (${r.summary})${flag === '--verify' ? '; every premise with a command still holds' : ''}`); process.exit(0); }
  all.forEach((p) => console.error(p));
  process.exit(1);
}
