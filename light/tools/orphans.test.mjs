// node --test light/tools/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findings, removeWorktree, mountsIn, mainBranch } from './orphans.mjs';
import { fileURLToPath } from 'node:url';

const sh = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};
const commit = (cwd, file) => { fs.writeFileSync(path.join(cwd, file), file); sh(cwd, 'add', '.'); sh(cwd, 'commit', '-q', '-m', file); };

const repo = () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-orphans-')));
  sh(root, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(root, 'factory'));
  fs.mkdirSync(path.join(root, 'work', '01-done'), { recursive: true });
  fs.writeFileSync(path.join(root, 'work', '01-done', 'item.md'), '# Done\n\n## Release\nVersion: v1\n');
  commit(root, 'a');
  for (const [b, f] of [['merged', 'm'], ['released', 'r'], ['stray', 's'], ['ghost', 'g'], ['fine', 'f']]) {
    sh(root, 'switch', '-q', '-c', b, 'main'); commit(root, f); sh(root, 'switch', '-q', 'main');
  }
  sh(root, 'merge', '-q', '--no-edit', 'merged');
  fs.writeFileSync(path.join(root, 'factory', 'branches.json'), JSON.stringify({
    released: { item: 'work/01-done', session: 's1' }, ghost: { item: 'work/99-none', session: 's2' }, fine: { item: 'work/02-open', session: 's3' },
  }));
  fs.mkdirSync(path.join(root, 'work', '02-open'));
  fs.writeFileSync(path.join(root, 'work', '02-open', 'item.md'), '# Open\n\n## Release\n<!-- later -->\n');
  return root;
};

test('each kind of orphan is found, and a registered open branch is not', () => {
  const root = repo();
  const f = findings(root, { now: Date.now() });
  const kinds = (b) => f.filter((x) => x.name === b).map((x) => x.kind).sort();
  assert.deepEqual(kinds('merged'), ['merged, not deleted']);
  assert.deepEqual(kinds('released'), ['released, not merged']);
  assert.deepEqual(kinds('stray'), ['unregistered']);
  assert.deepEqual(kinds('ghost'), ['no item']);
  assert.deepEqual(kinds('fine'), []);
  assert.deepEqual(kinds('main'), []);
});

test('a branch with no commit for longer than the idle days is idle', () => {
  const root = repo();
  const f = findings(root, { now: Date.now() + 5 * 86_400_000, idleDays: 3 });
  assert.ok(f.some((x) => x.name === 'fine' && x.kind === 'idle'));
  assert.ok(!f.some((x) => x.name === 'merged' && x.kind === 'idle'));
});

test('a detached worktree is a review copy left behind; nothing is deleted', () => {
  const root = repo();
  const copy = path.join(fs.realpathSync.native(os.tmpdir()), `factory-orphans-copy-${process.pid}-${Date.now()}`);
  sh(root, 'worktree', 'add', '-q', '--detach', copy, 'main');
  const f = findings(root, { now: Date.now() });
  assert.ok(f.some((x) => x.kind === 'worktree detached' && path.resolve(x.name) === copy));
  assert.ok(fs.existsSync(copy));
  assert.match(sh(root, 'branch', '--list', 'merged'), /merged/);
  sh(root, 'worktree', 'remove', '--force', copy);
});


// ---------------------------------------------------------------- removing a worktree

const quiet = { processesIn: () => ({ checked: true, found: [] }), mountsIn: () => ({ checked: true, absent: false, found: [] }) };

function withWorktree(branch, { merge = false } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-wt-')));
  sh(root, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(root, 'factory'));
  fs.writeFileSync(path.join(root, '.gitignore'), '.local/\nnode_modules/\n');
  commit(root, 'a');
  const wt = path.join(root, '..', `${path.basename(root)}-wt`);
  sh(root, 'worktree', 'add', '-q', '-b', branch, wt, 'main');
  commit(wt, 'work');
  fs.mkdirSync(path.join(wt, '.local'), { recursive: true });
  fs.writeFileSync(path.join(wt, '.local', 'journal.md'), 'notes a running service needs\n');
  fs.mkdirSync(path.join(wt, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'node_modules', 'x', 'big.js'), 'build output');
  fs.writeFileSync(path.join(root, 'factory', 'branches.json'), JSON.stringify({ [branch]: { item: 'work/01', session: 's1', worktree: wt } }));
  if (merge) sh(root, 'merge', '-q', '--no-edit', branch);
  return { root, wt };
}

test('a worktree whose branch has merged is archived, then removed, and the ledger says so', () => {
  const { root, wt } = withWorktree('done', { merge: true });
  const r = removeWorktree(root, wt, { probes: quiet, now: new Date('2026-11-30T10:00:00Z') });
  assert.deepEqual(r.refused, []);
  assert.equal(r.removed, true);
  assert.ok(!fs.existsSync(wt));
  assert.equal(fs.readFileSync(path.join(r.archiveDir, '.local', 'journal.md'), 'utf8'), 'notes a running service needs\n');
  assert.ok(!fs.existsSync(path.join(r.archiveDir, 'node_modules')), 'build output is not archived');
  const book = JSON.parse(fs.readFileSync(path.join(root, 'factory', 'branches.json'), 'utf8'));
  assert.equal(book.done.worktree_removed, '2026-11-30');
});

test('unmerged work with no end in the ledger is refused; closing it in the ledger lets it go', () => {
  const { root, wt } = withWorktree('open');
  const r = removeWorktree(root, wt, { probes: quiet });
  assert.equal(r.removed, false);
  assert.match(r.refused.join(' '), /has work not on main.*the owner's word/);
  assert.ok(fs.existsSync(wt));
  const book = JSON.parse(fs.readFileSync(path.join(root, 'factory', 'branches.json'), 'utf8'));
  book.open.closed = 'redone elsewhere';
  fs.writeFileSync(path.join(root, 'factory', 'branches.json'), JSON.stringify(book));
  assert.equal(removeWorktree(root, wt, { probes: quiet }).removed, true);
});

test('a process or a container inside it refuses removal, whatever the branch', () => {
  const { root, wt } = withWorktree('busy', { merge: true });
  const r1 = removeWorktree(root, wt, { probes: { ...quiet, processesIn: () => ({ checked: true, found: [{ pid: 42, what: 'has ' + wt + '/x open' }] }) } });
  assert.match(r1.refused.join(' '), /process 42 uses it/);
  const r2 = removeWorktree(root, wt, { probes: { ...quiet, mountsIn: () => ({ checked: true, absent: false, found: ['test-stack-postgres'] }) } });
  assert.match(r2.refused.join(' '), /container test-stack-postgres mounts it/);
  assert.ok(fs.existsSync(wt));
});

test('dry run changes nothing; the main checkout and unknown paths are refused', () => {
  const { root, wt } = withWorktree('done2', { merge: true });
  const r = removeWorktree(root, wt, { probes: quiet, dryRun: true });
  assert.equal(r.removed, false);
  assert.deepEqual(r.refused, []);
  assert.ok(fs.existsSync(wt));
  assert.ok(r.archived.includes('.local/journal.md'));
  assert.match(removeWorktree(root, root, { probes: quiet }).refused[0], /main checkout/);
  assert.match(removeWorktree(root, os.tmpdir(), { probes: quiet }).refused[0], /not a worktree/);
});

test('a worktree named through a linked folder is the same worktree', () => {
  const { root, wt } = withWorktree('linked', { merge: true });
  // The folder above the worktree reached by another name: a link here, a short name (RUNNER~1) on Windows.
  // The link sits in a folder of its own: beside the temp folder (/tmp on Linux) nothing may be written.
  const above = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-above-')), 'up');
  fs.symlinkSync(path.dirname(wt), above, 'junction');
  const r = removeWorktree(root, path.join(above, path.basename(wt)), { probes: quiet, dryRun: true });
  fs.rmSync(above, { force: true });
  assert.deepEqual(r.refused, []);
  assert.ok(r.archived.includes('.local/journal.md'));
});

test('docker not installed is a note; docker or lsof failing to answer refuses', () => {
  const { root, wt } = withWorktree('nodocker', { merge: true });
  const absent = removeWorktree(root, wt, { probes: { ...quiet, mountsIn: () => ({ checked: false, absent: true, found: [] }) }, dryRun: true });
  assert.deepEqual(absent.refused, []);
  assert.match(absent.notes.join(' '), /docker is not installed/);
  const silent = removeWorktree(root, wt, { probes: { ...quiet, mountsIn: () => ({ checked: false, absent: false, found: [] }) }, dryRun: true });
  assert.match(silent.refused.join(' '), /container check could not run/);
  const nolsof = removeWorktree(root, wt, { probes: { ...quiet, processesIn: () => ({ checked: false, found: [] }) }, dryRun: true });
  assert.match(nolsof.refused.join(' '), /process check could not run/);
});

test('an archive tag counts only while it holds the branch tip', () => {
  const { root, wt } = withWorktree('kept');
  sh(root, 'tag', 'archive/kept', 'kept');
  assert.equal(removeWorktree(root, wt, { probes: quiet, dryRun: true }).refused.length, 0);
  commit(wt, 'later');
  assert.match(removeWorktree(root, wt, { probes: quiet, dryRun: true }).refused.join(' '), /has work not on main/);
});

test('a process that starts using it during the archive copy stops the removal', () => {
  const { root, wt } = withWorktree('late', { merge: true });
  let calls = 0;
  const probes = { ...quiet, processesIn: () => ({ checked: true, found: calls++ ? [{ pid: 7, what: 'started late' }] : [] }) };
  const r = removeWorktree(root, wt, { probes });
  assert.equal(r.removed, false);
  assert.match(r.refused.join(' '), /process 7 uses it.*nothing removed/);
  assert.ok(fs.existsSync(wt));
});

test('a stale archive tag is not shadowed into counting by another ref of the same name', () => {
  const { root, wt } = withWorktree('shadow');
  sh(root, 'tag', 'archive/shadow', 'main');            // a stale tag: it does not hold the branch tip
  sh(root, 'update-ref', 'refs/archive/shadow', 'shadow'); // a decoy that does
  assert.match(removeWorktree(root, wt, { probes: quiet, dryRun: true }).refused.join(' '), /has work not on main/);
});

test('a protected worktree and a symbolic link are never removed', () => {
  const { root, wt } = withWorktree('integ', { merge: true });
  const book = JSON.parse(fs.readFileSync(path.join(root, 'factory', 'branches.json'), 'utf8'));
  book.integ.protected = 'integration branch';
  fs.writeFileSync(path.join(root, 'factory', 'branches.json'), JSON.stringify(book));
  assert.match(removeWorktree(root, wt, { probes: quiet }).refused.join(' '), /protected/);
  const link = `${wt}-link`;
  fs.symlinkSync(wt, link);
  assert.match(removeWorktree(root, link, { probes: quiet }).refused.join(' '), /not a worktree|symbolic link/);
  assert.ok(fs.existsSync(wt));
});

test('the branch is kept after its worktree is removed', () => {
  const { root, wt } = withWorktree('keepme', { merge: true });
  assert.equal(removeWorktree(root, wt, { probes: quiet }).removed, true);
  assert.equal(sh(root, 'branch', '--list', 'keepme').trim().replace(/^\*?\s*/, ''), 'keepme');
});

test('a file written after the archive was listed stops the removal', () => {
  const { root, wt } = withWorktree('newfile', { merge: true });
  const probes = { ...quiet, afterCopy: () => fs.writeFileSync(path.join(wt, 'late-notes.txt'), 'x') };
  const r = removeWorktree(root, wt, { probes });
  assert.equal(r.removed, false);
  assert.match(r.refused.join(' '), /files appeared or changed while archiving \(late-notes\.txt\)/);
  assert.ok(fs.existsSync(wt));
});

test('an older unprotected ledger entry for the same path does not hide a protected one', () => {
  const { root, wt } = withWorktree('reused', { merge: true });
  const book = JSON.parse(fs.readFileSync(path.join(root, 'factory', 'branches.json'), 'utf8'));
  const rel = book.reused.worktree;
  fs.writeFileSync(path.join(root, 'factory', 'branches.json'), JSON.stringify({ old: { worktree: rel, closed: '2026-11-01' }, ...book, now: { worktree: rel, protected: 'merge lane' } }));
  assert.match(removeWorktree(root, wt, { probes: quiet }).refused.join(' '), /protected \(merge lane\)/);
  assert.ok(fs.existsSync(wt));
});

test('a missing docker command refuses unless the caller says --no-docker', () => {
  const real = mountsIn(os.tmpdir(), { noDocker: false });
  if (real.checked) return; // docker is installed here: nothing to show
  assert.equal(real.absent, false);
});

test('uncommitted changes to tracked files refuse removal', () => {
  const { root, wt } = withWorktree('dirty', { merge: true });
  const f = fs.readdirSync(wt).find((n) => !n.startsWith('.') && fs.statSync(path.join(wt, n)).isFile());
  fs.appendFileSync(path.join(wt, f), 'edit');
  const r = removeWorktree(root, wt, { probes: quiet });
  assert.equal(r.removed, false);
  assert.match(r.refused.join(' '), /uncommitted changes to tracked files/);
  assert.ok(fs.existsSync(wt));
});

test('a same-size change during the archive is caught by content, and the trunk checkout is never removed', () => {
  const { root, wt } = withWorktree('samesize', { merge: true });
  fs.writeFileSync(path.join(wt, 'notes.txt'), 'aaaa');
  const probes = { ...quiet, afterCopy: () => fs.writeFileSync(path.join(wt, 'notes.txt'), 'bbbb') };
  const r = removeWorktree(root, wt, { probes });
  assert.equal(r.removed, false);
  assert.match(r.refused.join(' '), /notes\.txt/);
  const side = path.join(path.dirname(root), `${path.basename(root)}-trunk`);
  sh(root, 'switch', '-q', '--detach');
  sh(root, 'worktree', 'add', '-q', side, 'main');
  assert.match(removeWorktree(wt, side, { probes: quiet }).refused.join(' '), /trunk's checkout|main checkout/);
});

test('a tracked file edited during the archive copy stops the removal', () => {
  const { root, wt } = withWorktree('trackedlate', { merge: true });
  const f = fs.readdirSync(wt).find((n) => !n.startsWith('.') && fs.statSync(path.join(wt, n)).isFile());
  const r = removeWorktree(root, wt, { probes: { ...quiet, afterCopy: () => fs.appendFileSync(path.join(wt, f), 'late edit') } });
  assert.equal(r.removed, false);
  assert.match(r.refused.join(' '), new RegExp(f.replace('.', '\\.')));
  assert.ok(fs.existsSync(wt));
});

test('the main branch: --main, else the project\'s "mainBranch" setting, else main or master; none found is a message, not a crash', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-orphans-trunk-')));
  sh(root, 'init', '-q', '-b', 'trunk');
  commit(root, 'a');
  const tool = path.join(path.dirname(fileURLToPath(import.meta.url)), 'orphans.mjs');
  const run = (...args) => spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: 'utf8' });
  const none = run();
  assert.equal(none.status, 2, none.stdout + none.stderr);
  assert.match(none.stderr, /^orphans: no main or master branch: pass --main <branch>, or set "mainBranch" in factory\/harness\.json\n$/);
  assert.equal(run('--main', 'trunk').status, 0);
  fs.mkdirSync(path.join(root, 'factory'));
  fs.writeFileSync(path.join(root, 'factory', 'harness.json'), '{"mainBranch":"trunk"}\n');
  assert.equal(mainBranch(root), 'trunk');
  assert.equal(run().status, 0);
  fs.writeFileSync(path.join(root, 'factory', 'harness.json'), '{"mainBranch":"gone"}\n');
  assert.throws(() => mainBranch(root), /no branch "gone" \(the "mainBranch" setting in factory\/harness\.json\)/);
  assert.equal(mainBranch(root, 'trunk'), 'trunk');
  fs.writeFileSync(path.join(root, 'factory', 'harness.json'), '{"mainBranch":"<your main branch>"}\n');
  assert.throws(() => mainBranch(root), /no main or master branch/);
});
