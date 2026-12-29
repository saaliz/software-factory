// What the branch commands do with work folders when work ends, only where a disk settings file is named (branches.diskSettings):
// join -> the joined folder's build output; main -> the whole folder; a new full build (ready, with its compile receipt)
// -> only the newest builds keep their compiled files. The rules and the one on/off setting are disk.mjs's ("applyEnabled").
// Nothing here ever fails a join, a ship or a ready: what stays is printed with its reason and recorded in <stateDir>/releases.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSettings, release, releaseLine, keepResults, ownerRefusal, walk } from './disk.mjs';
import { removeTold } from './folder-tracker.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(here, 'disk.mjs');

/** { folder(path), builds(path), trim() } for one settings file. An unusable setting keeps every folder, with the reason. */
export function folderRelease(file, { say = (l) => console.log(l), probes, by = 'branch.mjs' } = {}) {
  const attempt = (target, builds) => {
    try { return release(loadSettings({ file }), target, { builds, probes, by, ended: true }); }
    catch (e) { return [{ path: target, bytes: 0, removed: false, why: `the clean-up check failed: ${e.message}` }]; }
  };
  const print = (rows) => { for (const r of rows) say(releaseLine(r)); return rows; };
  return {
    folder: (target) => print(attempt(target, false))[0],
    builds: (target) => print(attempt(target, true)),
    /** A work folder outside the setting's roots, removed by the harness's own way (remove() answers null, or why not): told
     *  to the tracker first, as every removal is. Nothing is told while the setting is off. */
    outside(target, commit, remove) {
      try {
        const S = loadSettings({ file });
        // Nothing is removed here while the setting is off.
        const theirs = ownerRefusal(S, target, { ended: true });
        if (theirs) return theirs;
        const saved = keepResults(S, target, commit);
        if (saved.why) return saved.why;
        if (S.disk.applyEnabled !== true) return 'the disk setting "applyEnabled" is off';
        const rule = saved.to ? `worktree/close; ${saved.count} result files saved in ${saved.to}` : 'worktree/close';
        const r = removeTold(S, { path: target, what: 'whole', by, bytes: walk(target).bytes, commit, rule }, remove);
        if (r.note) say(r.note);
        return r.why;
      } catch (e) { return `the clean-up check failed: ${e.message}`; }
    },
    /** Started on its own, so nobody waits for the walk of every folder. */
    trim() {
      try {
        const S = loadSettings({ file });
        fs.mkdirSync(S.stateDir, { recursive: true });
        const log = fs.openSync(path.join(S.stateDir, 'trim.log'), 'a');
        const args = [TOOL, 'trim', '--settings', file, ...(S.disk.applyEnabled === true ? ['--apply'] : [])];
        spawn(process.execPath, args, { detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
        fs.closeSync(log);
        say(`old build output is being checked; see ${path.join(S.stateDir, 'trim.log')}`);
      } catch (e) { say(`old build output was not checked: ${e.message}`); }
    },
  };
}
