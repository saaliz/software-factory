// What a project says about its branch commands and work tracker: "branches" in factory/harness.json. The section itself
// switches them on (an empty one will do): without it the commands refuse and nothing is read or written. Its keys are all optional.
//   "ledger": the branch ledger file           default <git dir>/factory/branches.jsonl
//   "trackerDir": the work tracker's folder    default <git dir>/factory/tracker
//   "bundleDir": where unmerged work is kept   default <git dir>/factory/bundles
//   "mainMaxAgeHours": hours main may stand still with work waiting; default 24
//   "remote": shared remote whose local tracking branches are checked for line health
//   "approval": "warn" (default) or "refuse"   whether a missing or void approval stops a join and a ship
//   "removeFolders": true                      close and ship may remove the work folder of a branch that is in main; default false
//   "workRoot": where `open` makes a work folder; with none, `open` makes a folder only when asked with --folder
//   "diskSettings": a disk settings file for the clean-up of work folders (disk.mjs); default none, nothing is cleaned
//   "product": ["src/"]                        path prefixes of product code; default: all but factory, tooling, docs and dot folders
//   "writers": ["pm", "builder"]               the principals `tracker-cli.mjs init` writes into the actor list
// Relative paths are from the main checkout, so every worktree reads one ledger. "mainBranch" is the harness's own setting.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, filled } from './settings.mjs';

export const DEFAULT_MAIN_MAX_AGE_HOURS = 24;

/** Whether the project has switched the branch commands and the work tracker on: a "branches" section in
 *  factory/harness.json, which may be empty. Without it the project has no ledger and no store of its own, and a
 *  command that would make or use one refuses, so a kit that was only installed never writes or removes anything. */
export function switchedOn(cwd = process.cwd()) {
  const section = loadConfig(cwd).config?.branches;
  return Boolean(section) && typeof section === 'object' && !Array.isArray(section);
}

export const NOT_SWITCHED_ON = 'this project has not switched the branch commands and the work tracker on: factory/harness.json has no "branches" section. Add "branches": {} to it (the keys are listed in factory/tools/branch-settings.mjs), then run tracker-cli.mjs init.';

export function branchSettings(cwd = process.cwd()) {
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' });
  const { root, config } = loadConfig(cwd);
  const common = git.status === 0 ? git.stdout.trim() : null;
  const home = common ? path.join(common, 'factory') : path.join(root, '.local', 'factory');
  const top = common && path.basename(common) === '.git' ? path.dirname(common) : root;
  const b = config.branches ?? {};
  const at = (value, or) => (filled(value) ? path.resolve(top, value) : or);
  return {
    mainBranch: filled(config.mainBranch) ? config.mainBranch : 'main',
    mainMaxAgeHours: Number.isFinite(b.mainMaxAgeHours) && b.mainMaxAgeHours > 0 ? b.mainMaxAgeHours : DEFAULT_MAIN_MAX_AGE_HOURS,
    sharedRemote: typeof b.remote === 'string' && filled(b.remote) ? b.remote.trim() : null,
    ledger: at(b.ledger, path.join(home, 'branches.jsonl')),
    trackerDir: at(b.trackerDir, path.join(home, 'tracker')),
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
