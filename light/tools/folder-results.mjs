// What a work folder holds that git does not: test evidence is never removed. Before a whole folder goes,
// its test results are copied to a lasting place and read back; what is neither a result nor listed as free to go keeps it.
// The disk setting names all three, the paths relative to the work folder ("*" stays within one name, "**/" is any depth,
// and a path covers what is under it):
//   "results": ["tmp/ci", "**/TestResults", "**/*.log"], "mayGo": ["tests/tmp/files"], "evidenceDir": "<outside the work folders>"
// The copy lands in <evidenceDir>/<folder>-<commit>/ under the same relative paths, with saved-results.json (size and SHA-256
// of every file). An earlier, different copy of the same folder and commit is never overwritten: -2, -3, ... are used.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const matcher = (patterns) => {
  const res = (patterns ?? []).map((p) => new RegExp(`^${p.split('**/').map((part) => part.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*/g, '[^/]*')).join('(?:.*/)?')}(?:/.*)?$`,
    process.platform === 'linux' ? '' : 'i'));
  return (rel) => res.some((r) => r.test(rel));
};

/** A sorter of relative paths: 'results' | 'mayGo' | 'unknown'. */
export function sorter(disk) {
  const results = matcher(disk.results), mayGo = matcher(disk.mayGo);
  return (rel) => (results(rel) ? 'results' : mayGo(rel) ? 'mayGo' : 'unknown');
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sizeAndHash = (file) => ({ bytes: fs.statSync(file).size, sha256: sha(file) });

/**
 * Copies dir's result files (relative paths) out and reads every copy back: { to, count, why }. why set: not saved, so the
 * folder must stay. Nothing to save: to is null. copy is replaceable so a test can spoil one.
 */
export function saveResults(dir, commit, rels, evidenceDir, { copy = fs.copyFileSync } = {}) {
  if (!rels.length) return { to: null, count: 0, why: null };
  const no = (why) => ({ to: null, count: 0, why: `its test results were not saved: ${why}` });
  if (!evidenceDir) return no('the disk setting names no "evidenceDir"');
  try {
    const files = rels.map((rel) => ({ path: rel, ...sizeAndHash(path.join(dir, rel)) }));
    const same = (to, f) => { const at = path.join(to, f.path); if (!fs.existsSync(at)) return true; const got = sizeAndHash(at); return got.bytes === f.bytes && got.sha256 === f.sha256; };
    const base = path.join(evidenceDir, `${path.basename(dir)}-${String(commit).slice(0, 12)}`);
    let to = base;
    for (let n = 2; !files.every((f) => same(to, f)); n++) to = `${base}-${n}`;
    for (const f of files) {
      const at = path.join(to, f.path);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      copy(path.join(dir, f.path), at);
    }
    const bad = files.filter((f) => { const at = path.join(to, f.path); if (!fs.existsSync(at)) return true; const got = sizeAndHash(at); return got.bytes !== f.bytes || got.sha256 !== f.sha256; });
    if (bad.length) return no(`${bad.length} of ${files.length} copies do not match (${bad[0].path})`);
    // A later save into the same place (build output first, the folder later) adds to the list, it does not replace it.
    let earlier = [];
    try { earlier = JSON.parse(fs.readFileSync(path.join(to, 'saved-results.json'), 'utf8')).files; } catch { /* the first save */ }
    const all = [...earlier.filter((e) => !files.some((f) => f.path === e.path)), ...files];
    fs.writeFileSync(path.join(to, 'saved-results.json'), JSON.stringify({ folder: path.resolve(dir).split(path.sep).join('/'), commit, count: all.length, files: all }, null, 1));
    return { to: to.split(path.sep).join('/'), count: files.length, why: null };
  } catch (e) { return no(e.message.split('\n')[0]); }
}
