// What a project says about its branch commands and work tracker: "branches" in factory/harness.json. The section itself
// switches them on (an empty one will do): without it the commands refuse and nothing is read or written. Its keys are all optional.
//   "ledger": the branch ledger file           default <git dir>/factory/branches.jsonl
//   "trackerDir": the work tracker's folder    default <git dir>/factory/tracker
//   "bundleDir": where unmerged work is kept   default <git dir>/factory/bundles
//   "mainMaxAgeHours": hours main may stand still with work waiting; default 24
//   "linePatterns": ["candidate/*"]            more branches work is joined into; `status` judges each as a line, not as an orphan,
//                                              and an installed line lock lets only the branch tool move them
//   "lines": {"stable": {"follows": true}, "next": {"from": "main"}}   more standing lines beside main. One that follows main is
//                                              moved by each ship, with main and to the same commit. Any other has its own batches
//                                              (integration-<line>), cap, red and ship (`--line <line>`), never moves main, and takes
//                                              in what `from` (default main) holds by `forward --line <line>`. The lock guards them all
//   "cap": {"items": 10, "hours": 4}           when a batch freezes, and what the line lock refuses above; else what the signal file says, else 10 and 4. Two batches at most
//   "repairsPerBatch": 3                       how many repairs the oldest, frozen batch may take (join --repair); 0 switches the route off
//   "plainText": ["^web/.*/strings\\.json$"]    files, as regular expressions, that need no line-by-line read
//   "server": the shared bare repository       for the tracker's `folders`; FACTORY_SERVER in the environment goes first
//   "serverRepo" beside "branches", at the top of the file: the same repository for a project's own tools too. Read where
//                                              "server" is not set, and only when that folder is on this machine
//   "remote": shared remote whose local tracking branches are checked for line health
//   "approval": "warn" (default) or "refuse"   whether a missing or void approval stops a join and a ship
//   "removeFolders": true                      close and ship may remove the work folder of a branch that is in main; default false
//   "workRoot": where `open` makes a work folder; with none, `open` makes a folder only when asked with --folder
//   "diskSettings": a disk settings file for the clean-up of work folders (disk.mjs); default none, nothing is cleaned
//   "product": ["src/"]                        path prefixes of product code; default: all but factory, tooling, docs and dot folders
//   "writers": ["pm", "builder"]               the principals `tracker-cli.mjs init` writes into the actor list
// Relative paths are from the main checkout, so every worktree reads one ledger. "mainBranch" is the harness's own setting.
// The section is read from one file only: factory/harness.json at the top of the main checkout. A copy nearer the call
// (in a subfolder, in a worktree, or in a folder above the repository) neither switches the commands on nor sets a key.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, filled } from './settings.mjs';

export const DEFAULT_MAIN_MAX_AGE_HOURS = 24;

/** Whether the project has switched the branch commands and the work tracker on: a "branches" section in
 *  factory/harness.json, which may be empty. Without it the project has no ledger and no store of its own, and a
 *  command that would make or use one refuses, so a kit that was only installed never writes or removes anything. */
export function switchedOn(cwd = process.cwd()) {
  return project(cwd).section !== null;
}

/** The repository the call is in, and its "branches" section (null when it has none).
 *  In a git repository the section comes from the top of the main checkout and nowhere else: the ledger and the store are
 *  the repository's, so a settings file nearer the call must not be able to switch them on. Outside one (or in a bare
 *  one) there is no main checkout, and the nearest factory/harness.json at or above the call is the project's, as for every tool. */
function project(cwd) {
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' });
  const common = git.status === 0 ? git.stdout.trim() : null;
  const near = loadConfig(cwd);
  const top = common && path.basename(common) === '.git' ? path.dirname(common) : null;
  const config = top ? read(path.join(top, 'factory', 'harness.json')) : near.config;
  const b = config?.branches;
  return { common, near, top: top ?? near.root, section: b && typeof b === 'object' && !Array.isArray(b) ? b : null };
}

const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };

export const NOT_SWITCHED_ON = 'this project has not switched the branch commands and the work tracker on: factory/harness.json at the top of the main checkout has no "branches" section. Add "branches": {} to it (the keys are listed in factory/tools/branch-settings.mjs), then run tracker-cli.mjs init.';

const strings = (value, key) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string' && entry.trim())) throw new Error(`factory/harness.json: "branches.${key}" must be a list of texts`);
  return value;
};
/** A limit that cannot be read is refused: read as none, it would let a batch grow without end. */
function capOf(cap) {
  if (cap === undefined) return null;
  for (const [key, value] of Object.entries(cap && typeof cap === 'object' ? cap : { cap })) {
    if (!['items', 'hours'].includes(key) || !Number.isFinite(value) || value <= 0) throw new Error(`factory/harness.json: "branches.cap" takes "items" and "hours", each a number above 0; found "${key}": ${JSON.stringify(value)}`);
  }
  return cap;
}

/** Refused when it cannot be read, as the cap is. */
function repairsOf(limit) {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) throw new Error(`factory/harness.json: "branches.repairsPerBatch" must be a whole number, 0 or more; found ${JSON.stringify(limit)}`);
  return limit;
}

/** Whether a branch name is one of the project's lines: `*` in a pattern stands for any text. */
export const isLine = (name, patterns = []) => patterns.some((pattern) =>
  new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(name));

/** The standing lines beside main. A setting that cannot be read is refused: read as none, a ship of that line would move main. */
function standing(lines, main) {
  if (lines === undefined) return {};
  const no = (what) => { throw new Error(`factory/harness.json: "branches.lines" ${what}`); };
  if (!lines || typeof lines !== 'object' || Array.isArray(lines)) no('must name each line with its setting');
  const read = Object.fromEntries(Object.entries(lines).map(([name, set]) => {
    if (!/^[\w][\w./-]*$/.test(name) || [main, 'main', ...batchNames('integration')].includes(name)) no(`cannot take "${name}" as a line`);
    const { follows, from, ...other } = set && typeof set === 'object' && !Array.isArray(set) ? set : { other: set };
    if (Object.keys(other).length || (follows !== undefined && (follows !== true || from !== undefined)) || (from !== undefined && !filled(from)))
      no(`takes {"follows": true} or {"from": "<branch>"} for a line; "${name}" has ${JSON.stringify(set)}`);
    return [name, follows ? { follows } : { from: from ?? main, batch: `integration-${name}` }];
  }));
  // One name for two things would put one line's work into the other's ship. In other letters it is the same branch on some disks.
  const taken = new Map([main, 'main', ...batchNames('integration')].map((name) => [name.toLowerCase(), main]));
  for (const [line, set] of Object.entries(read)) for (const name of [line, ...batchesOf(set)]) {
    const other = taken.get(name.toLowerCase());
    if (other !== undefined) no(`cannot take "${line}": "${name}" is already a name of "${other}" or of its batches`);
    taken.set(name.toLowerCase(), line);
  }
  return read;
}
/** The names a line's batches take in turn. Two are open at most; the first goes along with every ship, so an open second one never has its name. */
export const batchNames = (first) => [first, `${first}-next`, `${first}-next-2`];
/** Every name that stands for good: main, its batches, each standing line and its batches. No command ends one. */
export const standingNames = ({ mainBranch, lines = {} }) => ['main', mainBranch, ...batchNames('integration'), ...Object.entries(lines).flatMap(([name, line]) => [name, ...batchesOf(line)])];
const batchesOf = (line) => (line.batch ? batchNames(line.batch) : []);
/** The standing line a branch name belongs to: the line itself or one of its batches. */
export const standingLineOf = (name, lines = {}) => Object.keys(lines).find((line) => line === name || batchesOf(lines[line]).includes(name)) ?? null;
/** The same, and also for an open batch with a name of its own, as the signal file has it. */
export const batchLineOf = (name, lines = {}, signal = null) => standingLineOf(name, lines)
  ?? Object.entries(signal?.lines ?? {}).find(([line, own]) => lines[line]?.batch && own?.batches?.some((b) => b.branch === name))?.[0] ?? null;

/** The settings that say what a line is and how much it may hold: read here for the branch commands and for the line lock alike. */
export function lineRules(branches, main = 'main') {
  const lines = standing(branches.lines, main);
  return { linePatterns: [...strings(branches.linePatterns, 'linePatterns'), ...Object.entries(lines).flatMap(([name, line]) => [name, ...batchesOf(line)])], lines, cap: capOf(branches.cap), repairsPerBatch: repairsOf(branches.repairsPerBatch) };
}

/** A folder that is on this machine, or null: a path of another machine is no setting here. */
const existing = (dir) => (dir && fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ? dir : null);

export function branchSettings(cwd = process.cwd()) {
  const { common, near: { root, config }, top, section } = project(cwd);
  const home = common ? path.join(common, 'factory') : path.join(root, '.local', 'factory');
  const b = section ?? {};
  const at = (value, or) => (filled(value) ? path.resolve(top, value) : or);
  return {
    settingsFile: section ? path.join(top, 'factory', 'harness.json') : null, // what an installed line lock reads at each push
    mainBranch: filled(config.mainBranch) ? config.mainBranch : 'main',
    mainMaxAgeHours: Number.isFinite(b.mainMaxAgeHours) && b.mainMaxAgeHours > 0 ? b.mainMaxAgeHours : DEFAULT_MAIN_MAX_AGE_HOURS,
    sharedRemote: typeof b.remote === 'string' && filled(b.remote) ? b.remote.trim() : null,
    ...lineRules(b, filled(config.mainBranch) ? config.mainBranch : 'main'),
    plainText: strings(b.plainText, 'plainText').map((text) => new RegExp(text, 'i')),
    server: at(b.server, existing(at(config.serverRepo, null))),
    ledger: at(b.ledger, path.join(home, 'branches.jsonl')),
    trackerDir: at(b.trackerDir, path.join(home, 'tracker')),
    trackerNamed: filled(b.trackerDir),
    bundleDir: at(b.bundleDir, path.join(home, 'bundles')),
    refuse: b.approval === 'refuse',
    removeFolders: b.removeFolders === true,
    workRoot: at(b.workRoot, null),
    diskSettings: at(b.diskSettings, null),
    product: Array.isArray(b.product) && b.product.length ? b.product : null,
    writers: Array.isArray(b.writers) && b.writers.length ? b.writers : ['pm', 'builder'],
  };
}

const NOT_PRODUCT = /^(factory|tooling|tools|scripts|work|docs|plans|\.[^/]+)\/|\.md$/i;

/** Whether a path is product code, by the project's "branches.product" prefixes where it names them. */
export function isProduct(file, prefixes = null) {
  return prefixes ? prefixes.some((p) => file.toLowerCase().startsWith(p.toLowerCase())) : !NOT_PRODUCT.test(file);
}
