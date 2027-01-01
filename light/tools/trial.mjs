// A short trial before any large test list: a fault in the shared set-up is found in minutes, not after hours.
//   node factory/tools/trial.mjs record --commit <40hex> --list <name> --result <json file> --ran <n> --setup-failed <n> --by <name>
//   node factory/tools/trial.mjs may-start --commit <40hex> --tests <n> [--covers <40hex>]
// exit 0 recorded or may start, 1 refused, 2 wrong command line or not set up. No flag overrides a refusal.
// Settings, in factory/harness.json. Without the section both commands exit 2.
//   "trial": {
//     "records": "<file, from the project's top folder>",   one JSON line a trial
//     "limit": 50,                                          a list this long or shorter needs no trial
//     "tests": ["<globs of paths that are only tests>"],    what --covers may differ in
//     "command": "<how this project runs a trial>"          optional: shown with a refusal
//   }
// may-start passes a longer list only with a recorded trial of that commit in which tests ran and none failed in set-up.
// --covers <commit> accepts that commit's trial when git shows the two differ only in "tests" paths.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { matches } from './decisions.mjs';
import { withLock } from './lockfile.mjs';
import { loadConfig, filled, gitIn } from './settings.mjs';

const USAGE = [
  'usage: trial.mjs record --commit <40hex> --list <name> --result <json file> --ran <n> --setup-failed <n> --by <name>',
  '       trial.mjs may-start --commit <40hex> --tests <n> [--covers <40hex>]',
].join('\n');
const FLAGS = { record: ['commit', 'list', 'result', 'ran', 'setup-failed', 'by'], 'may-start': ['commit', 'tests', 'covers'] };
const HEX = /^[0-9a-f]{40}$/;

class Refused extends Error {}

function options(argv) {
  const [command, ...rest] = argv;
  if (!Object.hasOwn(FLAGS, command ?? '')) return null;
  const o = { command };
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i].replace(/^--/, '');
    const value = rest[i + 1];
    if (!rest[i].startsWith('--') || !FLAGS[command].includes(name) || Object.hasOwn(o, name) || !value?.trim() || value.startsWith('--')) return null;
    o[name] = value;
  }
  if (FLAGS[command].some((f) => f !== 'covers' && !Object.hasOwn(o, f))) return null;
  for (const k of ['commit', 'covers']) if (k in o) { o[k] = o[k].toLowerCase(); if (!HEX.test(o[k])) return null; }
  for (const k of ['ran', 'setup-failed', 'tests']) if (k in o) { if (!/^\d+$/.test(o[k])) return null; o[k] = Number(o[k]); }
  return o;
}

function settings(config) {
  const s = config.trial;
  if (!s) throw Error('factory/harness.json has no "trial" section (or is not JSON)');
  if (typeof s.records !== 'string' || !filled(s.records)) throw Error('factory/harness.json: the setting "trial.records" is missing');
  const limit = s.limit ?? 50;
  if (!(Number.isInteger(limit) && limit >= 0)) throw Error('factory/harness.json: "trial.limit" is not a whole number');
  const tests = s.tests ?? [];
  if (!Array.isArray(tests) || !tests.every((g) => typeof g === 'string' && filled(g))) throw Error('factory/harness.json: "trial.tests" is not a list of globs');
  return { records: s.records, limit, tests, command: filled(s.command) ? s.command : null };
}

const whole = (n) => Number.isInteger(n) && n >= 0;

/** Every record, or a refusal: one damaged line means the file cannot be trusted. A file not yet written holds none. */
export function records(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw new Refused(`the trial records cannot be read (${file}): ${e.code}`);
  }
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.pop() !== '') throw new Refused(`the trial records are damaged (${file}): the last line is cut off`);
  return lines.map((line, i) => {
    let r = null;
    try { r = JSON.parse(line); } catch { /* refused below */ }
    if (!r || !HEX.test(r.commit) || !whole(r.ran) || !whole(r.setupFailed)) throw new Refused(`the trial records are damaged (${file}, line ${i + 1})`);
    return r;
  });
}

function record(root, file, o) {
  const result = path.resolve(root, o.result);
  let bytes;
  try { bytes = fs.readFileSync(result); JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); } catch (e) {
    throw new Refused(`not recorded: ${o.result} is not a readable JSON result file (${e.code ?? 'not JSON'})`);
  }
  const row = { commit: o.commit, list: o.list, result: o.result, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), ran: o.ran, setupFailed: o['setup-failed'], by: o.by, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  withLock(file, () => { records(file); fs.appendFileSync(file, `${JSON.stringify(row)}\n`); });
  return `recorded: trial of ${o.commit}, ${o.ran} ran, ${o['setup-failed']} failed in set-up`;
}

/** Refuses unless every path in which the two commits differ is a test path. Git is asked; the caller is not believed. */
function onlyTestsDiffer(root, from, to, tests) {
  if (!tests.length) throw new Refused('--covers needs the "trial.tests" setting: without it no path counts as a test');
  const r = gitIn(root)('--no-replace-objects', 'diff', '--name-only', '--no-renames', '--ignore-submodules=none', '--no-relative', '-z', `${from}^{commit}`, `${to}^{commit}`, '--');
  if (r.status !== 0) throw new Refused(`git cannot compare ${from} and ${to}: ${(r.stderr ?? '').trim()}`);
  const other = r.stdout.split('\0').filter((f) => f && !matches(f, tests));
  if (other.length) throw new Refused(`the trial of ${from} does not cover ${to}: they differ outside the tests in ${other.slice(0, 5).join(', ')}${other.length > 5 ? ` and ${other.length - 5} more` : ''}`);
}

function mayStart(root, file, s, o) {
  if (o.tests <= s.limit) return `may start: ${o.tests} test(s), and up to ${s.limit} need no trial`;
  const of = o.covers ?? o.commit;
  const again = [
    `Run a trial of at most ${s.limit} tests${s.command ? ` (${s.command})` : ''}, then:`,
    `  node factory/tools/trial.mjs record --commit ${o.commit} --list <name> --result <json file> --ran <n> --setup-failed <n> --by <name>`,
  ].join('\n');
  try {
    const seen = records(file).filter((r) => r.commit === of);
    const clean = seen.find((r) => r.ran > 0 && r.setupFailed === 0);
    if (!clean) throw new Refused(seen.length ? `no trial of ${of} ran tests with none failing in set-up (${seen.length} recorded)` : `no trial of ${of} is recorded`);
    if (o.covers) onlyTestsDiffer(root, o.covers, o.commit, s.tests);
    return `may start: ${o.tests} tests; trial of ${of} by ${clean.by}, ${clean.ran} ran, none failed in set-up`;
  } catch (e) {
    if (e instanceof Refused) e.message = `refused: ${o.tests} tests is more than ${s.limit}, and ${e.message}\n${again}`;
    throw e;
  }
}

export function main(argv, { cwd = process.cwd(), say = console.log } = {}) {
  const o = options(argv);
  if (!o) { say(USAGE); return 2; }
  try {
    const { root, config } = loadConfig(cwd);
    const s = settings(config);
    const file = path.resolve(root, s.records);
    say(o.command === 'record' ? record(root, file, o) : mayStart(root, file, s, o));
    return 0;
  } catch (e) {
    say(e.message);
    return e instanceof Refused ? 1 : 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
