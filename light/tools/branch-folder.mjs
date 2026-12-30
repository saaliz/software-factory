// The work folder `branch.mjs open` makes with a branch: a git worktree at <root>/<branch>, recorded in the tracker.
// Either both happen or neither: what this call made is taken back and the reason said. Root per machine: FACTORY_WORK_ROOT.
import fs from 'node:fs';
import path from 'node:path';
import { main as disk } from './disk.mjs';
import { loadConfig } from './settings.mjs';
import { refuse } from './branch-refusal.mjs';
import { run } from './tracker-cli.mjs';

// The disk gate is asked before a folder is made: "openDiskGate": "<disk settings file>" in factory/harness.json names one
// for `open` alone, else the "disk" setting's. With neither there is no gate; one that cannot run refuses nothing.
function diskRefuses(ctx) {
  const { root, config } = loadConfig(ctx.cwd);
  if (!config.openDiskGate && !config.disk) return false;
  const settings = config.openDiskGate ? ['--settings', path.resolve(root, config.openDiskGate)] : [];
  return disk(['gate', ...settings], { cwd: ctx.cwd, say: (line) => console.error(line) }) === 1;
}

// The checkout is the slow part, so `prepare` makes it detached before the ledger is locked; `make`, under the lock,
// only switches it to the new branch and records it. `takeBack` removes only what this call made.
export function workFolder(ctx, name, o) {
  const none = { row: {}, prepare() {}, make() {}, takeBack() {} };
  if (o.noFolder !== undefined) {
    if (!o.noFolder?.trim() || o.noFolder.startsWith('--')) refuse('open: --no-folder needs a reason');
    if (o.folder) refuse('open: --folder and --no-folder exclude each other');
    return { ...none, row: { noFolder: o.noFolder } };
  }
  const wanted = o.folder ?? (ctx.workRoot && name ? path.join(ctx.workRoot, name.replace(/\//g, '-')) : null);
  if (!wanted) return none; // no root set on this machine and none asked for
  const folder = path.resolve(ctx.cwd, wanted).replace(/\\/g, '/');
  const tracker = (...args) => run(args, { ...ctx.tracker, TRACKER_PRINCIPAL: 'pm' });
  const record = (op, ...more) => tracker('folder', op, '--path', folder, '--by', o.by ?? o.owner, ...more);
  let made = false;
  let recorded = false;
  const remove = () => {
    if (!made) return;
    ctx.git('worktree', 'remove', '--force', folder);
    fs.rmSync(folder, { recursive: true, force: true });
    ctx.git('worktree', 'prune');
    made = false;
  };
  const prepare = (commit) => {
    if (made) return;
    if (!ctx.tracker) refuse('open: there is no tracker store to record the folder in; use --no-folder "<reason>"');
    if (fs.existsSync(folder) && (!fs.statSync(folder).isDirectory() || fs.readdirSync(folder).length)) refuse(`open: the folder ${folder} is already in use`);
    if (diskRefuses(ctx)) refuse('open: the disk gate refused a new work folder (see above); nothing made');
    const added = ctx.git('worktree', 'add', '--detach', folder, commit);
    // A failed add takes nothing back: between the check above and here another open may have made this folder, and it is that one's.
    if (!added.ok) { ctx.git('worktree', 'prune'); refuse(`open: the work folder ${folder} could not be made: ${added.err}`); }
    made = true;
    // A main checkout that leaves folders out hands that on to every new one; tests of tools read the whole repository.
    if (o.kind === 'tooling' && ctx.gitAt(folder)('config', '--get', 'core.sparseCheckout').out === 'true') {
      const whole = ctx.gitAt(folder)('sparse-checkout', 'disable');
      if (!whole.ok) { remove(); refuse(`open: the work folder could not be made whole: ${whole.err}`); }
    }
  };
  return {
    row: { folder },
    prepare,
    make(tip) {
      prepare(tip);
      const switched = ctx.gitAt(folder)('switch', name);
      if (!switched.ok) refuse(`open: the work folder could not take ${name}: ${switched.err}`);
      try { record('add', '--branch', name, '--commit', tip, '--item', name); }
      catch (error) { refuse(`open: the folder could not be recorded in the tracker (${error.message}); it was taken back`); }
      recorded = true;
    },
    takeBack() {
      if (recorded) record('removing', '--what', 'whole');
      remove();
      if (recorded) record('removed', '--what', 'whole');
      recorded = false;
    },
  };
}
