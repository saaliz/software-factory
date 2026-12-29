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
//   node factory/tools/seal.mjs work/<item> --real "<port> :: <command> :: <its last line>" [--denied "<port> :: <command> :: <its last line>"] ... <file-or-folder>...
//       the real path, named by the test writer: one call for each port the item delivers, through the program's real entry point, and the last
//       line it must print; and one denied call for each port with an access rule, with the last line the refusal prints. A port with no access
//       rule says so: --denied "<port> :: none - <reason>". A port that cannot be called yet: --real "<port> :: not built" (the gate starts no
//       review until its command is named). An item with no port at all: --real "none - <reason>". The command may drive a screen where the project gives one.
//       The gate's --prove runs each and compares the last line: a builder's own line is a claim, this is the check. Repeat the flags for each port.
//   node factory/tools/seal.mjs work/<item> --real "<...>" [--denied "<...>"]
//       with no paths, on an item already sealed: adds a port, or names the command of one that said "not built" or had no denied line.
//       It does not change a command already named: that is a reseal, with its reason. The seal's stamp changes, so the proof is run again.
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

const REAL_FORM = '--real "<port> :: <command> :: <its last line>", or --real "<port> :: not built", or --real "none - <reason>"';
const DENIED_FORM = '--denied "<port> :: <command> :: <its last line>", or --denied "<port> :: none - <reason>"';
const parts3 = (text) => {
  const parts = [];
  let rest = String(text ?? '');
  for (let m; parts.length < 2 && (m = /\s::\s/.exec(rest)); rest = rest.slice(m.index + m[0].length)) parts.push(rest.slice(0, m.index));
  return [...parts, rest].map((x) => x.trim());
};
const NONE = /^none\s+-\s+(\S.*)$/i;
/** One --real value: { port, command, last }, { port, built: false } for "not built", or { none: reason } for an item with no port. */
export function parseReal(text) {
  const whole = String(text ?? '').trim();
  if (NONE.test(whole)) return { none: whole.match(NONE)[1].trim() };
  const [port, command, last] = parts3(whole);
  if (port && /^not built$/i.test(command ?? '') && last === undefined) return { port, built: false };
  if (!port || !command || !last || /^<.*>$/.test(command) || /^<.*>$/.test(last)) throw new Error(`a real path names its port, its command and the last line it prints: ${REAL_FORM}`);
  return { port, command, last };
}
/** One --denied value: { port, command, last }, or { port, none: reason } for a port with no access rule. */
export function parseDenied(text) {
  const [port, command, last] = parts3(text);
  if (port && NONE.test(command ?? '') && last === undefined) return { port, none: command.match(NONE)[1].trim() };
  if (!port || !command || !last || /^<.*>$/.test(command) || /^<.*>$/.test(last)) throw new Error(`a denied call names its port, its command and the last line the refusal prints: ${DENIED_FORM}`);
  return { port, command, last };
}
const named = (e) => Boolean(e?.command) || Boolean(e?.none);
/**
 * The real and denied lines a seal holds, with new ones put in: a new port is added, and one that said "not built" (or had no denied line) is named.
 * A line that would change what is already named is refused unless `replace` is set (a reseal, which says why).
 */
export function mergePaths(before = {}, given = {}, replace = false) {
  const real = [...(before.real ?? [])], denied = [...(before.denied ?? [])];
  for (const e of (given.real ?? []).map((x) => (typeof x === 'string' ? parseReal(x) : x))) {
    if (e.none) {
      if (real.some((x) => x.port)) throw new Error('the seal already names a port, so the item is not one with none: leave --real "none - ..." out');
      real.splice(0, real.length, e);
      continue;
    }
    const i = real.findIndex((x) => x.port === e.port);
    if (i >= 0 && real[i].command && !replace && (real[i].command !== e.command || real[i].last !== e.last)) throw new Error(`the seal already names the real path of "${e.port}": to change it, reseal with --reseal "<why>"`);
    const rest = real.filter((x) => !x.none);
    if (i >= 0) rest[rest.findIndex((x) => x.port === e.port)] = e; else rest.push(e);
    real.splice(0, real.length, ...rest);
  }
  for (const e of (given.denied ?? []).map((x) => (typeof x === 'string' ? parseDenied(x) : x))) {
    if (!real.some((x) => x.port === e.port)) throw new Error(`a denied call is for a port the seal names: no --real line for "${e.port}"`);
    const i = denied.findIndex((x) => x.port === e.port);
    if (i >= 0 && named(denied[i]) && !replace && JSON.stringify(denied[i]) !== JSON.stringify(e)) throw new Error(`the seal already holds the denied call of "${e.port}": to change it, reseal with --reseal "<why>"`);
    if (i >= 0) denied[i] = e; else denied.push(e);
  }
  return { real, denied };
}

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
export function seal(root, item, roots, now = new Date(), why = null, commands = {}, red = [], paths = {}) {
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
  // The real path and the denied call for each port, named by the test writer. A reseal keeps them, and may change them: it says why.
  const { real, denied } = mergePaths(before ?? {}, paths, why !== null);
  if (real.length) record.real = real;
  if (denied.length) record.denied = denied;
  if (before) {
    // What the reseal changed, so a reader need not compare two files of hashes.
    const changed = names.sort().filter((f) => before.files[f] !== files[f]);
    for (const k of ['command', 'whole']) if ((before[k] ?? '') !== (record[k] ?? '')) changed.push(`the ${k === 'command' ? 'sealed' : 'whole'} command`);
    for (const k of ['real', 'denied']) if (JSON.stringify(before[k] ?? []) !== JSON.stringify(record[k] ?? [])) changed.push(k === 'real' ? 'the real path' : 'the denied call');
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

/** Add real and denied lines to a seal that stands: a new port, or the command of one that had none. The files are untouched; the stamp changes. */
export function addPaths(root, item, paths) {
  const file = sealFile(root, item);
  if (!fs.existsSync(file)) throw new Error('not sealed yet: seal it first, with the paths');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { real, denied } = mergePaths(record, paths);
  if (real.length) record.real = real;
  if (denied.length) record.denied = denied;
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

/**
 * One value for the whole seal: its files' hashes, its commands and, where it names them, its real and denied lines.
 * A proof names it, so a reseal, or a real path named later, makes the proof stale. A seal with no such line has the stamp it always had.
 */
export const stamp = (record) => crypto.createHash('sha256')
  .update(JSON.stringify([Object.keys(record.files).sort().map((f) => [f, record.files[f]]), record.command ?? '', record.whole ?? '',
    ...(record.real?.length || record.denied?.length ? [record.real ?? [], record.denied ?? []] : [])])).digest('hex');

/** Does the seal still hold? `problems` is empty when it does. */
export function check(root, item) {
  const file = sealFile(root, item);
  if (!fs.existsSync(file)) return { sealed: false, count: 0, reseals: [], real: [], denied: [], problems: ['not sealed: no seal.json'] };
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
  return { sealed: true, sealedAt: record.sealedAt, count: Object.keys(record.files).length, reseals: record.reseals ?? [], problems, command: record.command ?? null, whole: record.whole ?? null, form: record.form ?? null, red: record.red ?? [], real: record.real ?? [], denied: record.denied ?? [], stamp: stamp(record) };
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [item, ...rest] = process.argv.slice(2);
  const root = process.cwd();
  try {
    if (!item) throw new Error('usage: seal.mjs work/<item> [--command "<cmd>"] [--whole "<cmd>"] [--red "<kind> :: <command> :: <broken copy> :: <failing line>"] [--real "<port> :: <command> :: <its last line>"] [--denied "<port> :: <command> :: <its last line>"] <file-or-folder>... | seal.mjs work/<item> --red "<...>" | seal.mjs work/<item> --real "<...>" [--denied "<...>"] | seal.mjs work/<item> --reseal "<why>" [--command "<cmd>"] [--whole "<cmd>"] <file-or-folder>... | seal.mjs work/<item> --check');
    if (rest[0] === '--check') {
      const r = check(root, item);
      if (r.problems.length) { r.problems.forEach((p) => console.error(p)); process.exit(1); }
      console.log(`the seal holds: ${r.count} files, sealed ${r.sealedAt}`);
      if (r.form >= 2 || r.red.length) console.log(`red proofs: ${r.red.length}${r.red.length ? ` (${r.red.map((x) => x.kind).join(', ')})` : ''}`);
      if (r.real.length) console.log(`real paths: ${r.real.map((x) => (x.none ? `none - ${x.none}` : `${x.port}${x.command ? '' : ' (not built)'}`)).join(', ')}; denied calls: ${r.denied.filter((x) => x.command).length}`);
      r.reseals.forEach((x) => console.log(`resealed ${x.at}: ${x.why} (${x.changed.length} changed)`));
    } else {
      // Flags and their values may stand anywhere before the paths.
      const flags = {};
      const roots = [];
      const red = [], real = [], denied = [];
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--red') red.push(rest[++i] ?? '');
        else if (rest[i] === '--real') real.push(rest[++i] ?? '');
        else if (rest[i] === '--denied') denied.push(rest[++i] ?? '');
        else if (['--reseal', '--command', '--whole'].includes(rest[i])) flags[rest[i].slice(2)] = rest[++i] ?? '';
        else roots.push(rest[i]);
      }
      const again = 'reseal' in flags;
      if ((red.length || real.length || denied.length) && !roots.length && !again && !flags.command && !flags.whole) {
        // Checked before anything is written, so a bad line leaves the seal as it was.
        if (!fs.existsSync(sealFile(root, item))) throw new Error('not sealed yet: seal it first, with the paths');
        if (real.length || denied.length) mergePaths(JSON.parse(fs.readFileSync(sealFile(root, item), 'utf8')), { real, denied });
        if (red.length) { const r = addRed(root, item, red); console.log(`added ${red.length} red proofs to ${rel(root, sealFile(root, item))}: ${r.red.length} held`); }
        if (real.length || denied.length) {
          const r = addPaths(root, item, { real, denied });
          console.log(`named ${real.length} real and ${denied.length} denied lines in ${rel(root, sealFile(root, item))}: ${(r.real ?? []).filter((x) => x.port).length} ports; the proof is run again`);
        }
      } else {
        const r = seal(root, item, roots, new Date(), again ? flags.reseal : null, { command: flags.command, whole: flags.whole }, red, { real, denied });
        console.log(`${again ? 'resealed' : 'sealed'} ${Object.keys(r.files).length} files into ${rel(root, sealFile(root, item))}`);
        const lost = r.reseals?.at(-1)?.droppedRed;
        if (lost) console.log(`dropped ${lost} red proofs, because a sealed file changed${r.red ? '; the ones given now are kept' : ''}: show the item red again with --red`);
      }
    }
  } catch (e) { console.error(e.message); process.exit(e.refused ? 1 : 2); }
}
