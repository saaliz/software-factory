// The wiring check: is everything that is declared also joined to the running program?
//   node factory/tools/wiring.mjs [--json]     run each pair and print its counts; exit 1 when a pair is red, 2 when the file cannot be read
// A project lists pairs of commands in factory/wiring.json (core/wiring.template.json; three examples in core/wiring.example.json):
//   { "pairs": [ { "name": "handlers", "declared": "<command>", "registered": "<command>" } ] }
// Each command is the project's own and prints one name on a line. `declared` prints what should be there (the handlers written, the
// operations in the contracts, the ports declared); `registered` prints what the running program holds (the handlers it registers,
// the routes its host maps, the ports with an implementation outside the test folders). The kit knows no language, framework or
// contract format: it compares two lists of names.
// For each pair it counts:
//   missing   declared and not registered. This is red: built and never joined.
//   twice     registered more than once (a route, job or listener mapped twice). Counted and printed; it does not refuse.
//   extra     registered and not declared. Counted only.
// A command that fails, or a `declared` command that prints no name, is red: a comparison that compared nothing is not a pass.
// gate.mjs --prove runs the pairs with the sealed tests and keeps each one's counts in proof.json (runs[] with "kind": "wiring"),
// so a name declared and not registered refuses the review. No file, or an empty list: nothing runs and nothing changes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const WIRING = 'factory/wiring.json';
const SHOWN = 20;

/** The project's wiring pairs, from factory/wiring.json; [] where there is no file. Throws on a file that cannot be read, never skips it. */
export function wiringPairs(root) {
  const file = path.join(root, 'factory', 'wiring.json');
  if (!fs.existsSync(file)) return [];
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${WIRING} cannot be read: ${e.message}`); }
  const list = data?.pairs ?? [];
  if (!Array.isArray(list)) throw new Error(`${WIRING}: "pairs" must be a list`);
  const names = new Set();
  return list.map((p, i) => {
    const text = (k) => (typeof p?.[k] === 'string' ? p[k].trim() : '');
    if (!text('name') || !text('declared') || !text('registered')) throw new Error(`${WIRING}: pair ${i + 1} needs a "name", a "declared" command and a "registered" command`);
    for (const k of ['declared', 'registered']) if (/^<.*>$/.test(text(k))) throw new Error(`${WIRING}: pair "${text('name')}": "${k}" still holds its placeholder; write the project's own command`);
    if (names.has(text('name'))) throw new Error(`${WIRING}: the pair name "${text('name')}" is used twice`);
    names.add(text('name'));
    return { name: text('name'), declared: p.declared, registered: p.registered };
  });
}

/** The names a command printed: one on a line, blank lines left out. */
export const namesIn = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Two lists of names compared: what is declared and not registered, registered twice, and registered and not declared. */
export function compare(declared, registered) {
  const want = [...new Set(declared)], have = new Set(registered);
  const seen = new Set(), twice = new Set();
  for (const n of registered) { if (seen.has(n)) twice.add(n); seen.add(n); }
  const wanted = new Set(want);
  return { declared: want.length, registered: have.size, missing: want.filter((n) => !have.has(n)), twice: [...twice], extra: [...have].filter((n) => !wanted.has(n)).length };
}

/** A pair's result that does not count as clean. */
export const pairRed = (r) => Boolean(r.failed) || r.empty === true || (r.missingCount ?? 0) > 0;
/** Why, in one line. */
export function pairWhy(r) {
  if (r.failed) return `the wiring pair "${r.pair}" could not be compared: its ${r.failed} command exited ${r.exitCode}: ${r[r.failed === 'declared' ? 'declaredCommand' : 'registeredCommand']}`;
  if (r.empty) return `the wiring pair "${r.pair}" compared nothing: its declared command printed no name: ${r.declaredCommand}`;
  const n = r.missingCount;
  return `the wiring pair "${r.pair}" has ${n} declared and not registered: ${r.missing.slice(0, 5).join(', ')}${n > 5 ? ', ...' : ''}`;
}

/** Run one pair. `run(command)` answers { exitCode, stdout }; the default starts the command in a shell at the project's root. */
export function runPair(root, pair, run = shell(root)) {
  const base = { pair: pair.name, declaredCommand: pair.declared, registeredCommand: pair.registered };
  const d = run(pair.declared);
  if (d.exitCode !== 0) return { ...base, failed: 'declared', exitCode: d.exitCode };
  const r = run(pair.registered);
  if (r.exitCode !== 0) return { ...base, failed: 'registered', exitCode: r.exitCode };
  const c = compare(namesIn(d.stdout), namesIn(r.stdout));
  // The lists can be long: the record keeps the counts, and the first names of each.
  return { ...base, declared: c.declared, registered: c.registered, ...(c.declared === 0 && { empty: true }),
    missingCount: c.missing.length, missing: c.missing.slice(0, SHOWN), twiceCount: c.twice.length, twice: c.twice.slice(0, SHOWN), extra: c.extra };
}

const shell = (root, env = process.env, minutes = Number(process.env.FACTORY_PROVE_MINUTES ?? 60)) => (command) => {
  const r = spawnSync(command, { cwd: root, shell: true, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: minutes * 60000 });
  return { exitCode: r.status ?? -1, stdout: r.stdout ?? '' };
};

/** Every pair, run: [] where the project lists none. */
export const runWiring = (root, run) => wiringPairs(root).map((p) => runPair(root, p, run));

/** The report, as lines. */
export function report(results) {
  if (!results.length) return [`no wiring pairs: ${WIRING} is missing or lists none`];
  return results.map((r) => (pairRed(r) && (r.failed || r.empty) ? `${r.pair}: RED  ${pairWhy(r)}`
    : `${r.pair}: ${pairRed(r) ? 'RED ' : 'ok  '} declared ${r.declared}, registered ${r.registered}, missing ${r.missingCount}${r.missingCount ? ` (${r.missing.slice(0, 5).join(', ')}${r.missingCount > 5 ? ', ...' : ''})` : ''}, twice ${r.twiceCount}${r.twiceCount ? ` (${r.twice.slice(0, 5).join(', ')}${r.twiceCount > 5 ? ', ...' : ''})` : ''}, extra ${r.extra}`));
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--json')) { console.error('usage: wiring.mjs [--json]'); process.exit(2); }
  try {
    const results = runWiring(process.cwd());
    console.log(args.includes('--json') ? JSON.stringify(results, null, 2) : report(results).join('\n'));
    process.exit(results.some(pairRed) ? 1 : 0);
  } catch (e) { console.error(e.message); process.exit(2); }
}
