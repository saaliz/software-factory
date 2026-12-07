// The ticket-set check: what a script can check of a milestone's tickets read together, before the one review reads them.
//   node factory/tools/tickets.mjs <folder | ticket.md ...>   "tickets hold" and the waves they can run in, or the problems (exit 1)
//       Name the set and nothing else: a folder of ticket files, or each of the milestone's work item folders (work/NN-words ...).
//       A folder of work items is read whole, so `work` alone reads every item the project has.
//   node factory/tools/tickets.mjs <folder> --verify          also runs each outside blocker's check command: has it landed?
//   node factory/tools/tickets.mjs <folder> --covers <sheet>  also checks the set is complete against the milestone's list
// A ticket is a work item's item.md (work/NN-words/item.md) or a Markdown file with a Blocked by, Carries or Writable paths
// part. A part is a heading ("## Blocked by") or a bold label at the start of a line ("**Writable paths:** ..."). A ticket
// is named by the id that opens its title ("# MS-V3-01 · ...") and by its file name, or its folder for an item.md. A file name
// that is one plain word names its ticket only when written with ".md".
// It checks, across the set (factory/methods/slice-tickets.md, sections 2 and 3):
//   - every ticket has the three parts, and Blocked by says "none" or names what it waits for;
//   - a blocker that is no ticket of this set carries a check that shows it has landed, as a plan's premise does:
//     "check: `<command>` => <what it prints>", or "check: <what was read, with file and line>";
//   - what a ticket says it needs from a blocker, in backticks, is in that blocker's Carries;
//   - no loop in Blocked by; nothing is carried whole by two tickets (each says "(part)" where it is shared);
//   - no two tickets that can run at once share a writable path.
// With --covers it reads two parts of the pre-flight fact sheet (or any Markdown file): "Delivers", every operation, table,
// event, screen and job the milestone must deliver, in backticks; and "Not in this milestone", each name with its reason
// after it. Then also:
//   - every delivered name is in a ticket's Carries, and no ticket carries a name the sheet leaves out;
//   - a listed name in a ticket's Criteria or Done when is carried by that ticket or by one it waits for, and is not left out.
// It cannot tell whether the list itself is complete, or whether a dependency nobody wrote down is missing: the review reads for those.
// A check command is run through the shell, like a plan's premises: run --verify only on tickets your own project wrote.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { premiseCheck, verifyPremises } from './plan.mjs';

const PARTS = [['blockedBy', /^(blocked by|depends on)\b/i], ['carries', /^carries\b/i], ['writable', /^writable paths?\b/i]];
const READ = [...PARTS, ['criteria', /^(criteria|done when)\b/i]];
const COVER = [['delivers', /^(delivers|what (this|the) milestone delivers)\b/i], ['leftOut', /^not in (this|the) milestone\b/i]];
const TITLES = { blockedBy: 'Blocked by', carries: 'Carries', writable: 'Writable paths' };
const plain = (s) => s.replace(/\*\*/g, '').trim();
const short = (s, n = 70) => { const t = plain(s).replace(/^[-*]\s+/, '').replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n - 3)}...` : t; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ticks = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => ({ name: m[1].trim(), after: s.slice(m.index + m[0].length) }));
const isNone = (s) => /^([-*]\s+)?none\b|:\s*none\.?\s*$/i.test(plain(s));
const list = (ids) => (ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : ids[0]);

/** The named parts of a ticket's text (or, with other names, of a fact sheet), each as its lines; the first of a name wins. */
export function parts(text, defs = READ) {
  const out = {};
  let at = null, level = 0, label = false;
  const open = (title, lvl, isLabel, rest) => {
    const name = defs.find(([, re]) => re.test(title.replace(/^\d+[.)]\s+/, '')))?.[0];
    at = name && !(name in out) ? name : null; level = lvl; label = isLabel;
    if (at) out[at] = rest ? [rest] : [];
  };
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    const b = line.match(/^\*\*([^*:]{2,40})(?::\*\*|\*\*:)\s*(.*)$/);
    if (h) { if (!at || label || h[1].length <= level) open(plain(h[2]), h[1].length, false); }
    else if (b) open(b[1], level, true, b[2]);
    else if (at && label && !line.trim() && out[at].some((l) => l.trim())) at = null; // a label's part ends at the blank line after it
    else if (at) out[at].push(line);
  }
  return out;
}

/** A part's entries: its list items, each with the lines under it; or, with no list, each line of prose. */
export function entries(lines = []) {
  const kept = lines.filter((l) => l.trim() && !/^<!--.*-->$/.test(l.trim()));
  if (!kept.some((l) => /^\s*[-*]\s+\S/.test(l))) return kept.map((l) => l.trim());
  const out = [];
  for (const l of kept) { if (/^[-*]\s+\S/.test(l) || !out.length) out.push(l.trim()); else out[out.length - 1] += `\n${l.trim()}`; }
  return out;
}

/** A writable path as a plain prefix: no glob, no trailing slash. */
export const prefix = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/?\*.*$/, '').replace(/\/+$/, '');
const overlap = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/** One ticket: { id, aliases, file, has, blockers: the Blocked by entries, carries: Map name -> part?, writable: [prefix], uses: the names its criteria write in backticks }. */
export function parseTicket(text, file) {
  const p = parts(text);
  const stem = path.basename(file) === 'item.md' ? path.basename(path.dirname(path.resolve(file))) : path.basename(file).replace(/\.md$/i, '');
  const first = text.match(/^#\s+(\S+)/m)?.[1]?.replace(/[:.,]+$/, '');
  const titled = first && /^[A-Za-z0-9]+([-.][A-Za-z0-9]+)*$/.test(first) && /\d[a-z]?$/.test(first) ? first : null;
  const carries = new Map();
  for (const e of entries(p.carries)) for (const t of ticks(e)) carries.set(t.name, (carries.get(t.name) ?? true) && /^\s*\((part|shared)\b/i.test(t.after));
  const said = entries(p.writable).join('\n');
  const named = ticks(said).map((t) => t.name);
  const writable = [...new Set((named.length ? named : said.match(/[\w.@-]+(?:\/[\w.*@-]+)+/g) ?? []).map(prefix).filter(Boolean))];
  return { id: titled ?? stem, aliases: [...new Set([titled, /[\d-]/.test(stem) ? stem : `${stem}.md`].filter(Boolean))], file, has: Object.fromEntries(PARTS.map(([n]) => [n, n in p])),
    blockers: entries(p.blockedBy), carries, writable, uses: new Set(entries(p.criteria).flatMap((e) => ticks(e).map((x) => x.name))), noCarries: entries(p.carries).some(isNone), noWritable: entries(p.writable).some(isNone) };
}

const looksLikeTicket = (text) => PARTS.some(([n]) => n in parts(text));

/** The milestone's list: { delivers: Set of names, leftOut: Map name -> has a reason, problems }. */
export function parseCovers(text) {
  const p = parts(text, COVER);
  const problems = [];
  if (!('delivers' in p)) problems.push('the sheet has no "Delivers" part: every operation, table, event, screen and job the milestone must deliver, each in backticks');
  const delivers = new Set(entries(p.delivers).flatMap((e) => ticks(e).map((x) => x.name)));
  if ('delivers' in p && !delivers.size) problems.push('Delivers names nothing in backticks');
  const leftOut = new Map();
  for (const e of entries(p.leftOut)) {
    const named = ticks(e);
    if (named.length && !/[A-Za-z]{2}/.test(named.at(-1).after)) problems.push(`a line under Not in this milestone gives no reason: ${short(e)} (write the reason or its record after the name)`);
    for (const n of named) leftOut.set(n.name, true);
  }
  for (const n of delivers) if (leftOut.has(n)) problems.push(`\`${n}\` is under Delivers and under Not in this milestone: it is one or the other`);
  return { delivers, leftOut, problems };
}
/** The tickets under the given folders and files. A named file is always a ticket; in a folder, item.md and every Markdown file with a ticket's part. */
export function readSet(paths) {
  const files = [];
  for (const p of paths) {
    if (!fs.existsSync(p)) throw new Error(`nothing at ${p}`);
    if (!fs.statSync(p).isDirectory()) { files.push(p); continue; }
    if (fs.existsSync(path.join(p, 'item.md'))) { files.push(path.join(p, 'item.md')); continue; }
    for (const name of fs.readdirSync(p).sort()) {
      const at = path.join(p, name);
      if (fs.statSync(at).isDirectory()) { if (fs.existsSync(path.join(at, 'item.md'))) files.push(path.join(at, 'item.md')); }
      else if (/\.md$/i.test(name) && looksLikeTicket(fs.readFileSync(at, 'utf8'))) files.push(at);
    }
  }
  return files.map((f) => parseTicket(fs.readFileSync(f, 'utf8'), f));
}

const names = (t, text) => t.aliases.some((a) => new RegExp(`(?<![\\w-])${esc(a)}(?![\\w-])`).test(text));
// A check as a blocker writes it: the command form of a plan's premise, or the words "check:" and what was read.
const blockerCheck = (e) => { const c = premiseCheck(e); return c?.command ? c : /\bcheck(ed)?(\s+by)?\**\s*:|\bchecked by\b/i.test(e) ? { read: true } : null; };

/** Each ticket's blockers, sorted: { inside: [{ ticket, entry }], outside: [{ entry, check }] }, with the form's problems. */
export function edges(tickets) {
  const problems = [];
  const of = new Map();
  for (const t of tickets) {
    const inside = [], outside = [];
    for (const e of t.blockers) {
      const hit = tickets.filter((o) => names(o, e));
      if (hit.includes(t)) problems.push(`${t.id} is blocked by itself: ${short(e)}`);
      const others = hit.filter((o) => o !== t);
      for (const o of others) inside.push({ ticket: o, entry: e });
      if (others.length || hit.length || isNone(e)) {
        const check = premiseCheck(e);
        const skip = new Set([check?.command, ...tickets.flatMap((o) => o.aliases)]);
        for (const n of ticks(e).map((x) => x.name).filter((x) => others.length && !skip.has(x) && !/\s|\.md$/i.test(x))) {
          if (!others.some((o) => o.carries.has(n))) problems.push(`${t.id} needs \`${n}\` from ${others.map((o) => o.id).join(' or ')}, which does not carry it: add it to that ticket's Carries, or name the ticket that does`);
        }
        if (blockerCheck(e)) outside.push({ entry: e, check: blockerCheck(e) }); // the line also waits for something outside the set
        continue;
      }
      const check = blockerCheck(e);
      if (!check) problems.push(`${t.id}: a blocker names no ticket of this set and has no check: ${short(e)} (name the ticket, or add "check: \`<command>\` => <what it prints>" that shows it has landed)`);
      outside.push({ entry: e, check });
    }
    of.set(t, { inside, outside });
  }
  return { of, problems };
}

/** The tickets in waves: each wave can start once the waves before it have landed. { waves, loops }. */
export function waves(tickets, of) {
  const left = new Set(tickets), out = [];
  while (left.size) {
    const ready = [...left].filter((t) => of.get(t).inside.every((b) => !left.has(b.ticket)));
    if (!ready.length) break;
    out.push(ready); ready.forEach((t) => left.delete(t));
  }
  const loops = [];
  const inLoop = new Set();
  for (const start of left) {
    if (inLoop.has(start)) continue;
    const trail = [start];
    for (let at = start; ;) {
      at = of.get(at).inside.map((b) => b.ticket).find((b) => left.has(b));
      const i = trail.indexOf(at);
      if (i >= 0) { const loop = trail.slice(i); if (!loop.some((t) => inLoop.has(t))) loops.push([...loop, at].map((t) => t.id).join(' -> ')); loop.forEach((t) => inLoop.add(t)); break; }
      trail.push(at);
    }
  }
  return { waves: out, loops };
}

/** Every problem with the set; with the milestone's list, also whether the set is complete against it. { problems, summary, waves, of }. */
export function setProblems(tickets, covers = null) {
  const problems = [];
  const seen = new Map();
  for (const t of tickets) { if (seen.has(t.id)) problems.push(`two tickets are named ${t.id}: ${seen.get(t.id)} and ${t.file}`); seen.set(t.id, t.file); }
  for (const t of tickets) {
    for (const [n] of PARTS) if (!t.has[n]) problems.push(`${t.id} has no "${TITLES[n]}" part${n === 'blockedBy' ? ': the tickets and outside things it waits for, or "none"' : ''}`);
    if (t.has.blockedBy && !t.blockers.length) problems.push(`${t.id}: Blocked by is empty: name what it waits for, or write "none"`);
    if (t.has.carries && !t.carries.size && !t.noCarries) problems.push(`${t.id}: Carries names nothing in backticks: the ports, classes, tables and contract files it delivers, or "none"`);
    if (t.has.writable && !t.writable.length && !t.noWritable) problems.push(`${t.id}: Writable paths names no path`);
  }
  const { of, problems: form } = edges(tickets);
  problems.push(...form);
  const w = waves(tickets, of);
  for (const loop of w.loops) problems.push(`a loop in Blocked by: ${loop}: one of them must not wait for the other (a Blocked by line names only what the ticket waits for; who waits for it is said in that ticket)`);

  const whole = new Map();
  for (const t of tickets) for (const [n, part] of t.carries) whole.set(n, [...(whole.get(n) ?? []), { t, part }]);
  for (const [n, who] of whole) if (who.length > 1 && who.some((x) => !x.part)) problems.push(`\`${n}\` is carried by ${list(who.map((x) => x.t.id))}: one ticket delivers it, or each says "(part)" after it`);

  const reach = new Map(tickets.map((t) => [t, new Set()]));
  const walk = (from, t) => { for (const b of of.get(t).inside) if (!reach.get(from).has(b.ticket)) { reach.get(from).add(b.ticket); walk(from, b.ticket); } };
  tickets.forEach((t) => walk(t, t));
  tickets.forEach((a, i) => tickets.slice(i + 1).forEach((b) => {
    if (reach.get(a).has(b) || reach.get(b).has(a)) return;
    const shared = [...new Set(a.writable.flatMap((x) => b.writable.filter((y) => overlap(x, y)).map((y) => (x.length <= y.length ? x : y))))];
    if (shared.length) problems.push(`${a.id} and ${b.id} can run at once and both write ${shared.slice(0, 3).map((x) => `\`${x}\``).join(', ')}${shared.length > 3 ? ` and ${shared.length - 3} more` : ''}: order them with a Blocked by line, or narrow the paths`);
  }));

  if (covers) {
    problems.push(...covers.problems);
    const by = (n) => tickets.filter((t) => t.carries.has(n));
    for (const n of covers.delivers) if (!by(n).length) problems.push(`\`${n}\` is in the milestone's list and no ticket carries it: add it to a ticket's Carries, or list it under Not in this milestone with its reason`);
    for (const n of covers.leftOut.keys()) if (by(n).length) problems.push(`\`${n}\` is listed as not in this milestone and ${list(by(n).map((t) => t.id))} ${by(n).length > 1 ? 'carry' : 'carries'} it: take it out of the ticket, or out of that list`);
    for (const t of tickets) for (const n of t.uses) {
      if (t.carries.has(n)) continue;
      if (covers.leftOut.has(n)) problems.push(`${t.id}'s criteria name \`${n}\`, which is not in this milestone: the criterion leans on work that is left out`);
      else if (covers.delivers.has(n) && by(n).length && !by(n).some((o) => reach.get(t).has(o))) problems.push(`${t.id}'s criteria name \`${n}\`, which ${list(by(n).map((o) => o.id))} ${by(n).length > 1 ? 'carry' : 'carries'}: add a Blocked by line for it, or the criterion cannot be shown`);
    }
  }

  const count = (k) => tickets.reduce((n, t) => n + of.get(t)[k].length, 0);
  const summary = `${tickets.length} tickets, ${count('inside')} blocking edges, ${count('outside')} outside blockers${covers ? `, ${covers.delivers.size} delivered names` : ''}`;
  return { problems, summary, waves: w.waves, of };
}

/** Run each outside blocker's check command. One problem per blocker that has not landed. */
export function verifyOutside(tickets, of, cwd, run = spawnSync) {
  return tickets.flatMap((t) => verifyPremises(of.get(t).outside, cwd, run).map((p) => p.replace(/^a premise no longer holds:/, `${t.id} waits on an outside blocker that has not landed:`)));
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const paths = [];
  let verify = false, sheet = null, bad = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--verify') verify = true;
    else if (args[i] === '--covers' && args[i + 1] && !args[i + 1].startsWith('--')) sheet = args[++i];
    else if (args[i].startsWith('--')) bad = true;
    else paths.push(args[i]);
  }
  if (!paths.length || bad) { console.error('usage: tickets.mjs <folder | ticket.md ...> [--verify] [--covers <fact sheet.md>]'); process.exit(2); }
  if (sheet && !fs.existsSync(sheet)) { console.error(`no fact sheet at ${sheet}`); process.exit(2); }
  let tickets;
  try { tickets = readSet(paths.filter((p) => !sheet || path.resolve(p) !== path.resolve(sheet))); } catch (e) { console.error(e.message); process.exit(2); }
  if (!tickets.length) { console.error(`no tickets under ${paths.join(', ')}: a ticket is an item.md, or a Markdown file with a Blocked by, Carries or Writable paths part`); process.exit(2); }
  const r = setProblems(tickets, sheet ? parseCovers(fs.readFileSync(sheet, 'utf8')) : null);
  const late = verify && !r.problems.length ? verifyOutside(tickets, r.of, process.cwd()) : [];
  const all = [...r.problems, ...late];
  if (all.length) { all.forEach((p) => console.error(p)); process.exit(1); }
  console.log(`tickets hold (${r.summary})${verify ? '; every outside blocker with a command has landed' : ''}`);
  r.waves.forEach((w, i) => console.log(`  wave ${i + 1}: ${w.map((t) => t.id).join(', ')}`));
}
