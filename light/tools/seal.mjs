// Seal a work item's tests, so a builder cannot change them unseen.
//   node factory/tools/seal.mjs work/<item> <file-or-folder>...   seal these paths, written to work/<item>/seal.json
//   node factory/tools/seal.mjs work/<item> --reseal "<why>" <file-or-folder>...   seal again; the reason and what changed are kept in seal.json
//   node factory/tools/seal.mjs work/<item> --command "<the sealed tests' command>" [--whole "<the project's whole test command>"] <file-or-folder>...
//       the commands are kept in seal.json, so the gate's --prove runs what the test writer named and not what a builder wrote later
//   node factory/tools/seal.mjs work/<item> --red "<kind> :: <command> :: <broken copy> :: <failing line>" [--red "..."] [--command ...] <file-or-folder>...
//       a red proof, once for each kind of step the tests cover (entry, denial, data rule): what was run, what was broken to make
//       the test fail, and the line of output that shows it failing. All four parts are required; only a "::" with a space on both sides parts them, and the failing line is everything after the third. Written to seal.json as red.
//       Repeat the flag for each kind. It also goes with --reseal and the paths.
//       A reseal that changes a sealed file drops the red proofs held (a test that changed has not been seen to fail): give new ones with it.
//       A reseal that changes only the commands keeps them.
//   node factory/tools/seal.mjs work/<item> --red "<kind> :: <command> :: <broken copy> :: <failing line>" [--red "..."]
//       with no paths, on an item already sealed: adds the proofs to the seal. Nothing is resealed: the files and commands
//       are unchanged, so the seal's stamp does not change and a green proof.json still counts.
//   node factory/tools/seal.mjs work/<item> --check               exit 1 if a sealed file changed or vanished, or a file was added to a sealed folder;
//                                                                 says how many red proofs the seal holds, and for which kinds
// Sealing or resealing runs the project's accepted rule cards (factory/decisions/rules.json) over the files being sealed, with the
// check of decisions.mjs. A violation refuses the seal: nothing is written, exit 1, and each is printed as file:line and the card's message.
// This is how a test that cannot fail (a skip, a non-strict expected failure) is stopped; the example cards are factory/decisions/cannot-fail.example.json.
// No rules.json, or no card that matches a sealed file: sealing is as before. A rules.json that cannot be read, or a pattern that is not a
// regular expression, is an error (exit 2), never a seal. --red with no paths seals no files and does not run it. --check does not run it.
// Every seal is written with "form": 2, and the gate relies on a form 2 seal only once it holds a red proof (a seal with no form is older and is not asked).
// A second seal without --reseal is refused: a seal that can be rewritten in silence proves nothing about who changed a test.
// Line endings are read as one, so a checkout on another computer does not break a seal.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { load, inForce, check as checkRules, RULES } from './decisions.mjs';

const walk = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).sort().flatMap((n) => walk(path.join(p, n))) : [p]);
const rel = (root, f) => path.relative(root, f).split(path.sep).join('/');
const isText = (buf) => !buf.subarray(0, 8000).includes(0);

/** A file's hash; a text file's CRLF counts as LF. */
export function hash(file) {
  const buf = fs.readFileSync(file);
  const data = isText(buf) ? Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8') : buf;
  return crypto.createHash('sha256').update(data).digest('hex');
}

const RED_FORM = '--red "<kind> :: <command> :: <broken copy> :: <failing line>"';
/** One --red value as { kind, command, broken, fails }; all four parts must say something. Only a "::" with a space on both sides parts them, and only the first three do: the failing line may hold "::" (pytest's). */
export function parseRed(text) {
  const parts = [];
  let rest = String(text ?? '');
  for (let m; parts.length < 3 && (m = /\s::\s/.exec(rest)); rest = rest.slice(m.index + m[0].length)) parts.push(rest.slice(0, m.index));
  const [kind, command, broken, fails] = [...parts, rest].map((x) => x.trim());
  if (parts.length < 3 || !kind || !command || !broken || !fails) throw new Error(`a red proof has four parts, none empty: ${RED_FORM}`);
  return { kind, command, broken, fails };
}
const redList = (red) => red.map((r) => (typeof r === 'string' ? parseRed(r) : parseRed([r.kind, r.command, r.broken, r.fails].join(' :: '))));

/** The accepted rule cards run over the files being sealed. Throws, with `refused` set, when a file breaks one; throws plainly when the cards cannot be read. */
export function checkSealRules(root, files) {
  let cards;
  try {
    cards = inForce(load(root));
    for (const d of cards) for (const r of [...(d.forbid ?? []), ...(d.require ?? [])]) new RegExp(r.pattern, 'm');
  } catch (e) { throw new Error(`${RULES} could not be checked, so nothing was sealed: ${e.message}`); }
  const bad = checkRules(root, cards, files);
  if (!bad.length) return;
  const e = new Error(`${bad.map((v) => `${v.file}${v.line ? `:${v.line}` : ''} ${v.message} (${v.id})`).join('\n')}\nnot sealed: ${bad.length} violation(s) of accepted decisions. Fix the test; do not loosen the card.`);
  e.refused = true;
  throw e;
}

export const sealFile = (root, item) => path.join(path.resolve(root, item), 'seal.json');

/** Seal the named files and folders for a work item. `why` is the reason for a reseal; a first seal has none. */
export function seal(root, item, roots, now = new Date(), why = null, commands = {}, red = []) {
  if (!fs.existsSync(path.resolve(root, item))) throw new Error(`no work item at ${item}`);
  if (!roots.length) throw new Error('name at least one file or folder to seal');
  const proofs = redList(red);
  const file = sealFile(root, item);
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (why !== null && !String(why).trim()) throw new Error('a reseal says why: --reseal "<the fault found in the tests>"');
  if (before && why === null) throw new Error(`already sealed ${before.sealedAt}: to seal again, say why with --reseal "<why>"; the reason is kept`);
  if (!before && why !== null) throw new Error('not sealed yet: seal it first, without --reseal');
  const files = {};
  for (const r of roots) {
    const abs = path.resolve(root, r);
    if (!fs.existsSync(abs)) throw new Error(`nothing at ${r}`);
    for (const f of walk(abs)) files[rel(root, f)] = hash(f);
  }
  if (!Object.keys(files).length) throw new Error('nothing to seal: the paths hold no files');
  checkSealRules(root, Object.keys(files));
  const record = { sealedAt: now.toISOString(), form: 2, roots: roots.map((r) => rel(root, path.resolve(root, r))), files };
  // The commands that prove the work item, named by whoever sealed it. A reseal keeps them unless it names new ones.
  for (const k of ['command', 'whole']) {
    const v = String(commands[k] ?? before?.[k] ?? '').trim();
    if (v) record[k] = v;
  }
  // A reseal that changes a sealed file has not seen that test fail: it drops the red proofs held, and keeps only the ones it is given.
  // A reseal that changes only the commands keeps them and adds the new ones.
  const names = before ? [...new Set([...Object.keys(before.files), ...Object.keys(files)])] : [];
  const filesChanged = names.some((f) => before.files[f] !== files[f]);
  const held = before?.red ?? [];
  const dropped = filesChanged ? held.length : 0;
  const red2 = [...(filesChanged ? [] : held), ...proofs];
  if (red2.length) record.red = red2;
  if (before) {
    // What the reseal changed, so a reader need not compare two files of hashes.
    const changed = names.sort().filter((f) => before.files[f] !== files[f]);
    for (const k of ['command', 'whole']) if ((before[k] ?? '') !== (record[k] ?? '')) changed.push(`the ${k === 'command' ? 'sealed' : 'whole'} command`);
    record.reseals = [...(before.reseals ?? []), { at: now.toISOString(), why: String(why).trim(), was: before.sealedAt, changed, ...(dropped ? { droppedRed: dropped } : {}) }];
  }
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

/** Add red proofs to a seal that stands. The files and commands are untouched, so the stamp is the same. */
export function addRed(root, item, red) {
  const file = sealFile(root, item);
  if (!fs.existsSync(file)) throw new Error('not sealed yet: seal it first, with the paths');
  const proofs = redList(red);
  if (!proofs.length) throw new Error(`no red proof given: ${RED_FORM}`);
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  record.red = [...(record.red ?? []), ...proofs];
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

/** One value for the whole seal: its files' hashes and its commands. A proof names it, so a reseal makes the proof stale. */
export const stamp = (record) => crypto.createHash('sha256')
  .update(JSON.stringify([Object.keys(record.files).sort().map((f) => [f, record.files[f]]), record.command ?? '', record.whole ?? ''])).digest('hex');

/** Does the seal still hold? `problems` is empty when it does. */
export function check(root, item) {
  const file = sealFile(root, item);
  if (!fs.existsSync(file)) return { sealed: false, count: 0, reseals: [], problems: ['not sealed: no seal.json'] };
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problems = [];
  for (const [f, h] of Object.entries(record.files)) {
    const abs = path.resolve(root, f);
    if (!fs.existsSync(abs)) problems.push(`gone: ${f}`);
    else if (hash(abs) !== h) problems.push(`changed: ${f}`);
  }
  for (const r of record.roots) {
    const abs = path.resolve(root, r);
    if (!fs.existsSync(abs)) continue;
    for (const f of walk(abs)) if (!(rel(root, f) in record.files)) problems.push(`added after the seal: ${rel(root, f)}`);
  }
  return { sealed: true, sealedAt: record.sealedAt, count: Object.keys(record.files).length, reseals: record.reseals ?? [], problems, command: record.command ?? null, whole: record.whole ?? null, form: record.form ?? null, red: record.red ?? [], stamp: stamp(record) };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [item, ...rest] = process.argv.slice(2);
  const root = process.cwd();
  try {
    if (!item) throw new Error('usage: seal.mjs work/<item> [--command "<cmd>"] [--whole "<cmd>"] [--red "<kind> :: <command> :: <broken copy> :: <failing line>"] <file-or-folder>... | seal.mjs work/<item> --red "<...>" | seal.mjs work/<item> --reseal "<why>" [--command "<cmd>"] [--whole "<cmd>"] <file-or-folder>... | seal.mjs work/<item> --check');
    if (rest[0] === '--check') {
      const r = check(root, item);
      if (r.problems.length) { r.problems.forEach((p) => console.error(p)); process.exit(1); }
      console.log(`the seal holds: ${r.count} files, sealed ${r.sealedAt}`);
      if (r.form >= 2 || r.red.length) console.log(`red proofs: ${r.red.length}${r.red.length ? ` (${r.red.map((x) => x.kind).join(', ')})` : ''}`);
      r.reseals.forEach((x) => console.log(`resealed ${x.at}: ${x.why} (${x.changed.length} changed)`));
    } else {
      // Flags and their values may stand anywhere before the paths.
      const flags = {};
      const roots = [];
      const red = [];
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--red') red.push(rest[++i] ?? '');
        else if (['--reseal', '--command', '--whole'].includes(rest[i])) flags[rest[i].slice(2)] = rest[++i] ?? '';
        else roots.push(rest[i]);
      }
      const again = 'reseal' in flags;
      if (red.length && !roots.length && !again && !flags.command && !flags.whole) {
        const r = addRed(root, item, red);
        console.log(`added ${red.length} red proofs to ${rel(root, sealFile(root, item))}: ${r.red.length} held`);
      } else {
        const r = seal(root, item, roots, new Date(), again ? flags.reseal : null, { command: flags.command, whole: flags.whole }, red);
        console.log(`${again ? 'resealed' : 'sealed'} ${Object.keys(r.files).length} files into ${rel(root, sealFile(root, item))}`);
        const lost = r.reseals?.at(-1)?.droppedRed;
        if (lost) console.log(`dropped ${lost} red proofs, because a sealed file changed${r.red ? '; the ones given now are kept' : ''}: show the item red again with --red`);
      }
    }
  } catch (e) { console.error(e.message); process.exit(e.refused ? 1 : 2); }
}
