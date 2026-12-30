// The project's tracker is the record of what is removed and what is kept. The disk setting
// "tracker": "<path of tracker-cli.mjs>" turns it on; without the setting a project has no tracker and nothing is called.
//   <tracker> folder removing --path --what whole|build-output --by --bytes --commit [--archive] --rule   before a removal:
//       any answer but exit 0 (also a missing or hanging tracker) means that folder is not removed
//   <tracker> folder removed <the same>                                                              after it succeeded
//   <tracker> folder kept --path --what --by --reason          a removal that did not happen after "removing", always;
//                                                              any other folder that stays, when the reason changed
//   <tracker> folders --json                                   the record: a folder that is not in it is never removed
//   <tracker> folders reconcile --root --repo --json           where the record and the disk differ
// What is remembered here is only the last reason told per folder, so that an unchanged one is not told again.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function run(S, words, fields) {
  const args = Object.entries(fields).flatMap(([k, v]) => (v === undefined || v === null || v === '' || v === false ? [] : v === true ? [`--${k}`] : [`--${k}`, String(v)]));
  return spawnSync(process.execPath, [path.resolve(S.root, S.disk.tracker), ...words, ...args], { encoding: 'utf8', timeout: 30_000, windowsHide: true, maxBuffer: 1 << 26 });
}

const said = (r) => (r.stderr || r.stdout || r.error?.message || '').trim().split(/\r?\n/).find((l) => /\S/.test(l) && !/ExperimentalWarning|--trace-warnings/.test(l)) ?? 'no message';

const slashed = (p) => { const s = p.split(path.sep).join('/'); return process.platform === 'linux' ? s : s.toLowerCase(); };
/** One key for a folder however its path is written (a Windows short name, a link above it); one that is gone keeps its written path. */
export const folderName = (p) => { try { return slashed(fs.realpathSync.native(path.resolve(p))); } catch { return slashed(path.resolve(p)); } };
/** The records of folders that are there, without those whose path is itself a link: such a one says nothing about what it points to. */
export const standing = (all) => all.filter((f) => f.state !== 'removed' && !fs.lstatSync(f.path, { throwIfNoEntry: false })?.isSymbolicLink());

/** One call: { ok, why, path }: the path is as the tracker holds it. A locked store is asked again; so is a folder recorded under another name. */
export function tell(S, verb, fields) {
  if (!S.disk.tracker) return { ok: true, path: fields.path };
  const asked = fields.path;
  let r;
  for (let tries = 0; ; tries++) {
    r = run(S, ['folder', verb], fields);
    if (r.status === 0) break;
    const text = said(r);
    if (/locked|busy/i.test(text) && tries < 3) { pause(500); continue; }
    const other = fields.path === asked && / has no record/.test(text) && standing(records(S) ?? []).find((f) => f.path !== fields.path && folderName(f.path) === folderName(fields.path));
    if (other) { fields = { ...fields, path: other.path }; continue; }
    return { ok: false, why: `the tracker refused or could not be called (folder ${verb}, ${r.status === null ? 'no exit' : `exit ${r.status}`}): ${text}` };
  }
  if (verb === 'removing') forget(S, asked, fields.what);
  return { ok: true, path: fields.path };
}

const toldFile = (S) => path.join(S.stateDir, 'told-kept.json');
const readTold = (S) => { try { return JSON.parse(fs.readFileSync(toldFile(S), 'utf8')); } catch { return {}; } };
const writeTold = (S, told) => { fs.mkdirSync(S.stateDir, { recursive: true }); fs.writeFileSync(toldFile(S), JSON.stringify(told, null, 1)); };

/** "folder kept", only when the reason is not the one told last (process ids do not make a new reason). */
export function tellKept(S, { path: folder, what, by, reason }) {
  if (!S.disk.tracker) return { ok: true };
  const key = `${what} ${folder}`, same = reason.replace(/process \d+/g, 'process');
  if (readTold(S)[key] === same) return { ok: true };
  const answer = tell(S, 'kept', { path: folder, what, by, reason });
  if (answer.ok) writeTold(S, { ...readTold(S), [key]: same });
  return answer;
}

/** The last reason is forgotten once a removal is announced: what follows it is always told. */
function forget(S, folder, what) {
  const told = readTold(S);
  if (!(`${what} ${folder}` in told)) return;
  delete told[`${what} ${folder}`];
  writeTold(S, told);
}

/** removing -> remove() -> removed or kept, the one way a folder goes. remove() answers null, or why it did not happen. */
export function removeTold(S, fields, remove) {
  const before = tell(S, 'removing', fields);
  if (!before.ok) return { why: before.why };
  let why;
  try { why = remove(); } catch (e) { why = `removal failed: ${e.message}`; }
  if (why) { tellKept(S, { path: fields.path, what: fields.what, by: fields.by, reason: why }); return { why }; }
  // The folder is gone, so its other name could no longer be found out: said under the name that was announced.
  const after = tell(S, 'removed', { ...fields, path: before.path });
  return { why: null, note: after.ok ? null : after.why };
}

/** Every folder the tracker records, or null when it cannot be read (then nothing counts as recorded). */
export function records(S) {
  const r = run(S, ['folders'], { json: true });
  try {
    const all = JSON.parse(r.stdout);
    return Array.isArray(all) ? all : all.folders;
  } catch { return null; }
}

/** The items the PM has settled: [{ branch, verdict, owner, at }], or null when the tracker cannot say. */
export function settledItems(S) {
  const r = run(S, ['list'], { settled: true, json: true });
  try { return r.status === 0 ? JSON.parse(r.stdout).settled ?? null : null; } catch { return null; }
}

/** Where the tracker's record and the disk differ, as one line of counts; null without a tracker. */
export function reconcileLine(S) {
  const root = S.disk.roots.find((r) => r.class === 'worktree');
  if (!S.disk.tracker || !root) return null;
  const r = run(S, ['folders', 'reconcile'], { root: root.abs, repo: root.repo, json: true });
  try {
    const found = JSON.parse(r.stdout);
    return `tracker differences: ${Object.entries(found).map(([k, v]) => `${k} ${v.length}`).join(', ')}`;
  } catch { return `tracker differences not read (exit ${r.status}): ${said(r)}`; }
}
