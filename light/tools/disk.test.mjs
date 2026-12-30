// node --test light/tools/disk.test.mjs
// Every test works only on folders it makes in the system temp folder. Nothing here touches a real work folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, plan, loadSettings, takeLock, applyItems } from './disk.mjs';

const DAY = 86_400_000;
const GB = 1024 ** 3;
const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'disk.mjs');
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const sh = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
const quiet = { processesIn: () => ({ checked: true, found: [] }), mountsIn: () => ({ checked: true, absent: false, found: [] }) };
const run = (argv, ctx = {}) => { const lines = []; const code = main(argv, { say: (l) => lines.push(l), probes: quiet, free: () => 100 * GB, ...ctx }); return { code, text: lines.join('\n'), lines }; };

/** Sets the age of everything under dir (and dir) to `days` days old. */
function age(dir, days) {
  const t = new Date(Date.now() - days * DAY);
  const go = (p) => { const st = fs.lstatSync(p); if (st.isSymbolicLink()) return; if (st.isDirectory()) for (const e of fs.readdirSync(p)) go(path.join(p, e)); fs.utimesSync(p, t, t); };
  go(dir);
}

/**
 * A repository with work folders in <base>/work spaced "work folders" and a settings file.
 * spec: [{ name, days, size, merged }]: an unmerged branch has a commit of its own (so orphans.mjs refuses it and only its
 * build output may go); a merged one is at the main branch's tip.
 */
function fixture(spec, { disk = {}, root = {} } = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory disk ')));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  sh(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'bin/\nobj/\n');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
  sh(repo, 'add', '.'); sh(repo, 'commit', '-q', '-m', 'a');
  const wt = path.join(base, 'work folders');
  fs.mkdirSync(wt);
  for (const s of spec) {
    const dir = path.join(wt, s.name);
    sh(repo, 'worktree', 'add', '-q', '-b', s.name, dir);
    if (!s.merged) { fs.writeFileSync(path.join(dir, `${s.name}.work`), s.name); sh(dir, 'add', '.'); sh(dir, 'commit', '-q', '-m', s.name); }
    fs.mkdirSync(path.join(dir, 'bin'));
    fs.writeFileSync(path.join(dir, 'bin', 'out.dll'), 'x'.repeat(s.size ?? 1000));
    age(dir, s.days ?? 10);
  }
  const settings = { disk: { floorGb: 25, noDocker: true, mayGo: ['**/bin/**/*.dll', '**/bin/**/*.pdb'], roots: [{ path: 'work folders', class: 'worktree', buildOutput: ['bin', 'obj'], keepNewest: 0, keepDays: 1, ...root }], ...disk } };
  const file = path.join(base, 'settings.json');
  fs.writeFileSync(file, JSON.stringify(settings));
  return { base, repo, wt, file, S: () => loadSettings({ file }) };
}
const receipts = (f) => { try { return fs.readFileSync(path.join(f.S().stateDir, 'receipts.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const enable = (f) => { const j = JSON.parse(fs.readFileSync(f.file, 'utf8')); j.disk.applyEnabled = true; fs.writeFileSync(f.file, JSON.stringify(j)); };

test('settings: an unknown class and an unset path are errors, never defaults', () => {
  const f = fixture([{ name: 'a' }], { disk: { roots: [{ path: 'work folders', class: 'magic' }] } });
  const r = run(['clean', '--settings', f.file]);
  assert.equal(r.code, 2);
  assert.match(r.text, /class "magic" is not one of worktree, cache, evidence/);
  const j = JSON.parse(fs.readFileSync(f.file, 'utf8')); j.disk.roots = [{ path: '<the work folders>', class: 'worktree', buildOutput: ['bin'] }]; fs.writeFileSync(f.file, JSON.stringify(j));
  assert.match(run(['report', '--settings', f.file]).text, /path is not set/);
});

test('a normal old build output is listed oldest first, with size and reason; the newest and the recent stay', () => {
  const f = fixture([{ name: 'a', days: 9 }, { name: 'b', days: 8 }, { name: 'c', days: 7 }, { name: 'd', days: 0 }], { root: { keepNewest: 2 } });
  const r = run(['clean', '--settings', f.file]);
  assert.equal(r.code, 0);
  const rows = r.lines.filter((l) => l.includes('build-output'));
  assert.equal(rows.length, 2, r.text); // d and c are the two newest work folders: kept
  assert.match(rows[0], /work folders[\\/]a[\\/]bin/);
  assert.match(rows[1], /work folders[\\/]b[\\/]bin/);
  assert.match(rows[0], /build output "bin" of a, 9 days old/);
  assert.match(r.text, /nothing was removed/);
  assert.ok(fs.existsSync(path.join(f.wt, 'a', 'bin', 'out.dll')), 'a list removes nothing');
});

test('--apply refuses while off, and says why; gate only lists', () => {
  const f = fixture([{ name: 'a' }]);
  const p = spawnSync(process.execPath, [TOOL, 'clean', '--apply', '--settings', f.file], { encoding: 'utf8' });
  assert.equal(p.status, 1);
  assert.match(p.stdout, /refused: apply is off: the project setting "applyEnabled": true is not present/);
  assert.ok(fs.existsSync(path.join(f.wt, 'a', 'bin')));
  const g = run(['gate', '--need', '5', '--settings', f.file], { free: () => 1 * GB });
  assert.equal(g.code, 1);
  assert.match(g.text, /apply is off/);
  assert.ok(fs.existsSync(path.join(f.wt, 'a', 'bin')), 'gate with apply off removes nothing');
});

test('when on, a normal old build output is removed, the work folder stays, and a receipt is written', () => {
  const f = fixture([{ name: 'a', days: 9, size: 2048 }, { name: 'b', days: 0 }], { root: { keepNewest: 1 } });
  enable(f);
  const r = run(['clean', '--apply', '--settings', f.file]);
  assert.equal(r.code, 0, r.text);
  assert.ok(!fs.existsSync(path.join(f.wt, 'a', 'bin')), 'the old build output is gone');
  assert.ok(fs.existsSync(path.join(f.wt, 'a', 'a.txt')), 'its source stays');
  assert.ok(fs.existsSync(path.join(f.wt, 'b', 'bin', 'out.dll')), 'the newest work folder keeps its output');
  const [rc, ...more] = receipts(f);
  assert.equal(more.length, 0);
  assert.equal(rc.path, path.join(f.wt, 'a', 'bin'));
  assert.equal(rc.bytes, 2048);
  assert.match(rc.commit, /^[0-9a-f]{40}$/);
  assert.equal(rc.rule, 'worktree/buildOutput');
  assert.ok(Date.parse(rc.at) > 0);
});

test('a folder in use is refused: a process, a container, a slot file, and a check that cannot run', () => {
  const f = fixture([{ name: 'a' }]);
  const why = (probes) => plan(f.S(), { probes }).refused.map((x) => x.why).join('|');
  assert.match(why({ ...quiet, processesIn: () => ({ checked: true, found: [{ pid: 7, what: 'x' }] }) }), /process 7 uses it/);
  assert.match(why({ ...quiet, processesIn: () => ({ checked: false, found: [] }) }), /process check could not run/);
  assert.match(why({ ...quiet, mountsIn: () => ({ checked: true, absent: false, found: ['db'] }) }), /container db mounts it/);
  assert.match(why({ ...quiet, mountsIn: () => ({ checked: false, absent: false, found: [] }) }), /container check could not run/);
  const slots = path.join(f.base, 'slots'); fs.mkdirSync(slots);
  fs.writeFileSync(path.join(slots, 'heavy-1.lock'), JSON.stringify({ pid: 1, label: 'x', dir: path.join(f.wt, 'a') }));
  process.env.FACTORY_SLOTS = slots;
  try { assert.match(why(quiet), /slot file heavy-1.lock names it/); } finally { delete process.env.FACTORY_SLOTS; }
  assert.equal(plan(f.S(), { probes: quiet }).items.length, 1, 'with nothing using it, it is listed');
});

test('a folder a real process names is refused', async () => {
  const f = fixture([{ name: 'a' }]);
  const dir = path.join(f.wt, 'a');
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)', dir], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 500));
    const p = plan(f.S(), { probes: { ...quiet, processesIn: (await import('./orphans.mjs')).processesIn } });
    assert.equal(p.items.length, 0);
    assert.match(p.refused.map((x) => x.why).join('|'), /process \d+ uses it|process check could not run/);
  } finally { child.kill(); }
});

test('a commit stored on no branch is refused; the same folder on a branch is listed', () => {
  const f = fixture([{ name: 'a' }]);
  const d = path.join(f.wt, 'loose');
  sh(f.repo, 'worktree', 'add', '-q', '--detach', d);
  fs.writeFileSync(path.join(d, 'only-here.txt'), 'x'); sh(d, 'add', '.'); sh(d, 'commit', '-q', '-m', 'only here');
  fs.mkdirSync(path.join(d, 'bin')); fs.writeFileSync(path.join(d, 'bin', 'o.dll'), 'x'); age(d, 10);
  const p = plan(f.S(), { probes: quiet });
  assert.deepEqual(p.items.map((i) => path.basename(path.dirname(i.path))), ['a']);
  const r = p.refused.find((x) => x.path === path.join(d, 'bin'));
  assert.match(r.why, /is stored on no branch/);
});

test('a protected folder is refused, by path and by name pattern', () => {
  const f = fixture([{ name: 'a' }, { name: 'b' }, { name: 'keepme-c' }]);
  const j = JSON.parse(fs.readFileSync(f.file, 'utf8')); j.disk.protected = ['work folders/a', 'keepme-*']; fs.writeFileSync(f.file, JSON.stringify(j));
  const p = plan(f.S(), { probes: quiet });
  assert.deepEqual(p.items.map((i) => path.basename(path.dirname(i.path))), ['b']);
  assert.equal(p.refused.length, 2);
  assert.ok(p.refused.every((x) => /protected by/.test(x.why)));
});

test('a link is refused and never followed: the build folder, a link inside it, and a work folder', () => {
  const f = fixture([{ name: 'a' }, { name: 'b' }]);
  const outside = path.join(f.base, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'precious.txt'), 'keep');
  // a: the build folder is a link
  fs.rmSync(path.join(f.wt, 'a', 'bin'), { recursive: true }); fs.symlinkSync(outside, path.join(f.wt, 'a', 'bin'), 'junction');
  // b: a link inside the build folder
  fs.symlinkSync(outside, path.join(f.wt, 'b', 'bin', 'inner'), 'junction');
  // c: a work folder that is a link
  fs.symlinkSync(outside, path.join(f.wt, 'c'), 'junction');
  age(path.join(f.wt, 'a'), 10); age(path.join(f.wt, 'b'), 10);
  const p = plan(f.S(), { probes: quiet });
  assert.equal(p.items.length, 0);
  assert.equal(p.refused.length, 3);
  assert.ok(p.refused.every((x) => /link/.test(x.why)), JSON.stringify(p.refused));
  enable(f);
  assert.equal(run(['clean', '--apply', '--settings', f.file]).code, 0);
  assert.ok(fs.existsSync(path.join(outside, 'precious.txt')), 'what a link points to is never touched');
  assert.ok(fs.existsSync(path.join(f.wt, 'b', 'bin', 'out.dll')));
});

test('apply: a root written another way is the same root; outside it, or through a link below it, everything stays', (t) => {
  const f = fixture([{ name: 'a' }, { name: 'b' }]);
  const S = f.S();
  const real = S.disk.roots[0].abs;
  const [item] = plan(S, { probes: quiet }).items;
  const door = path.join(f.base, 'door');
  const outside = path.join(f.base, 'outside', 'bin');
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'precious.txt'), 'keep');
  try {
    fs.symlinkSync(f.base, door, 'junction'); // above the root, as /var is on a Mac
    fs.symlinkSync(path.dirname(outside), path.join(f.wt, 'out'), 'junction');
    fs.symlinkSync(path.join(f.wt, 'b'), path.join(f.wt, 'in'), 'junction');
    fs.symlinkSync(f.wt, path.join(f.wt, 'self'), 'junction');
  } catch { return t.skip('this machine does not allow links'); }
  const other = path.join(door, 'work folders');
  const apply = (abs, p) => { S.disk.roots[0].abs = abs; return applyItems(S, [{ ...item, path: p }], { probes: quiet, free: () => GB })[0]; };
  const b = path.join('b', 'bin');
  for (const [what, p] of [
    ['a folder outside the root', outside],
    ['the root itself', f.wt],
    ['a sibling whose name starts as the root does', path.join(`${f.wt} 2`, 'bin')],
    ['a link that leads out of the root', path.join(f.wt, 'out', 'bin')],
    ['a link to another folder in the root', path.join(f.wt, 'in', 'bin')],
    ['a link back to the root', path.join(f.wt, 'self', b)],
  ]) {
    fs.mkdirSync(p, { recursive: true });
    for (const abs of [real, other]) {
      const r = apply(abs, p);
      assert.deepEqual([r.removed, r.why], [false, 'is not inside its named root'], `${what}, root ${abs}`);
      assert.equal(fs.existsSync(p), true, what);
    }
  }
  assert.ok(fs.existsSync(path.join(outside, 'precious.txt')));
  // the root through the door, the folder by its real path; then the other way round
  assert.deepEqual([apply(other, item.path).why, fs.existsSync(item.path)], [null, false]);
  Object.assign(item, { folder: path.join(other, 'b'), commit: sh(path.join(f.wt, 'b'), 'rev-parse', 'HEAD') });
  assert.deepEqual([apply(real, path.join(other, b)).why, fs.existsSync(path.join(f.wt, b))], [null, false]);
});

test('apply: a root written with a Windows short name is the same root', { skip: process.platform !== 'win32' && 'Windows only' }, (t) => {
  const f = fixture([{ name: 'a' }]);
  const S = f.S();
  const [item] = plan(S, { probes: quiet }).items;
  const said = spawnSync('cmd.exe', ['/d', '/s', '/c', `"for %I in ("${f.wt}") do @echo %~sI"`], { encoding: 'utf8', windowsVerbatimArguments: true }).stdout.trim();
  if (!said.includes('~')) return t.skip('this disk makes no short names');
  S.disk.roots[0].abs = said;
  const [r] = applyItems(S, [item], { probes: quiet, free: () => GB });
  assert.deepEqual([r.why, fs.existsSync(item.path)], [null, false]);
});

test('apply re-checks each item: a link put in after the list was made is not followed', () => {
  const f = fixture([{ name: 'a' }]);
  const S = f.S();
  const items = plan(S, { probes: quiet }).items;
  const outside = path.join(f.base, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'precious.txt'), 'keep');
  fs.symlinkSync(outside, path.join(f.wt, 'a', 'bin', 'late'), 'junction');
  const r = applyItems(S, items, { probes: quiet, free: () => GB });
  assert.equal(r[0].removed, false);
  assert.match(r[0].why, /link/);
  assert.ok(fs.existsSync(path.join(outside, 'precious.txt')));
});

test('databases, dumps and mail are refused; so are tracked files (source named like build output)', () => {
  const f = fixture([{ name: 'a' }, { name: 'b' }]);
  fs.writeFileSync(path.join(f.wt, 'a', 'bin', 'data.sqlite'), 'x'); age(path.join(f.wt, 'a'), 10);
  fs.mkdirSync(path.join(f.wt, 'b', 'dist')); fs.writeFileSync(path.join(f.wt, 'b', 'dist', 'tracked.js'), 'x');
  sh(path.join(f.wt, 'b'), 'add', '-f', 'dist/tracked.js'); sh(path.join(f.wt, 'b'), 'commit', '-q', '-m', 't'); age(path.join(f.wt, 'b'), 10);
  const j = JSON.parse(fs.readFileSync(f.file, 'utf8')); j.disk.roots[0].buildOutput = ['bin', 'dist']; fs.writeFileSync(f.file, JSON.stringify(j));
  const p = plan(f.S(), { probes: quiet });
  const why = Object.fromEntries(p.refused.map((x) => [path.relative(f.wt, x.path).replace(/\\/g, '/'), x.why]));
  assert.match(why['a/bin'], /database, dump or mail/);
  assert.match(why['b/dist'], /files git tracks/);
  assert.deepEqual(p.items.map((i) => path.relative(f.wt, i.path).replace(/\\/g, '/')), ['b/bin']);
});

test('gate: enough room is exit 0; below the floor it refuses and names the five largest removable items', () => {
  const f = fixture([1, 2, 3, 4, 5, 6, 7].map((n) => ({ name: `w${n}`, days: 10 - n, size: n * 1000 })));
  assert.equal(run(['gate', '--need', '5', '--settings', f.file], { free: () => 40 * GB }).code, 0);
  const r = run(['gate', '--need', '5', '--settings', f.file], { free: () => 10 * GB });
  assert.equal(r.code, 1);
  assert.match(r.text, /refused: 10.00 GB free, 30 GB wanted \(floor 25 \+ need 5\)/);
  const named = r.lines.filter((l) => l.includes('build-output'));
  assert.equal(named.length, 5);
  assert.deepEqual(named.map((l) => l.match(/w\d/)[0]), ['w7', 'w6', 'w5', 'w4', 'w3']);
  assert.ok(!r.text.includes('w1\\bin') && !r.text.includes('w2\\bin'));
  const none = fixture([{ name: 'z', days: 0 }]);
  const n = run(['gate', '--need', '5', '--settings', none.file], { free: () => 10 * GB });
  assert.equal(n.code, 1);
  assert.match(n.text, /nothing the rules allow is removable/);
});

test('gate with apply on cleans once, looks again, and passes when that is enough', () => {
  const f = fixture([{ name: 'a' }, { name: 'b' }]);
  enable(f);
  const free = () => (fs.existsSync(path.join(f.wt, 'a', 'bin')) || fs.existsSync(path.join(f.wt, 'b', 'bin')) ? 10 * GB : 100 * GB);
  const r = run(['gate', '--need', '5', '--settings', f.file], { free });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /ok after cleaning/);
  assert.equal(receipts(f).length, 2);
});

test('one lock: a live session holding it stops a second clean; a dead one is taken over', () => {
  const f = fixture([{ name: 'a' }]);
  enable(f);
  const S = f.S();
  const release = takeLock(S);
  const r = run(['clean', '--apply', '--settings', f.file]);
  assert.equal(r.code, 1);
  assert.match(r.text, /another session is cleaning/);
  assert.ok(fs.existsSync(path.join(f.wt, 'a', 'bin')));
  release();
  fs.writeFileSync(path.join(S.stateDir, 'disk.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, at: 'x' }));
  assert.equal(run(['clean', '--apply', '--settings', f.file]).code, 0);
  assert.ok(!fs.existsSync(path.join(S.stateDir, 'disk.lock')), 'the lock is released');
});

test('a finished work folder goes through orphans.mjs: a merged one is removed, an unmerged one is not', () => {
  const f = fixture([{ name: 'done', merged: true }, { name: 'live' }]);
  const p = plan(f.S(), { probes: quiet });
  assert.deepEqual(p.items.map((i) => [i.kind, path.basename(i.path)]).sort(), [['build-output', 'bin'], ['worktree', 'done']].sort());
  enable(f);
  assert.equal(run(['clean', '--apply', '--settings', f.file]).code, 0);
  assert.ok(!fs.existsSync(path.join(f.wt, 'done')), 'the merged work folder is removed');
  assert.ok(fs.existsSync(path.join(f.wt, 'live', 'live.work')));
  assert.ok(!fs.existsSync(path.join(f.wt, 'live', 'bin')));
  assert.deepEqual(receipts(f).map((r) => r.kind).sort(), ['build-output', 'worktree']);
});

test('release: one named work folder, only inside a root, only after orphans.mjs accepts, only when on', () => {
  const f = fixture([{ name: 'done', merged: true, days: 0 }, { name: 'live' }]);
  const done = path.join(f.wt, 'done');
  assert.match(run(['release', done, '--settings', f.file]).text, /would remove .*list only/);
  assert.match(run(['release', done, '--apply', '--settings', f.file]).text, /list only: the setting is off/);
  assert.ok(fs.existsSync(done));
  assert.match(run(['release', f.repo, '--settings', f.file]).text, /not a work folder directly under a worktree root/);
  enable(f);
  assert.match(run(['release', path.join(f.wt, 'live'), '--apply', '--settings', f.file]).text, /is not in main/);
  const r = run(['release', done, '--apply', '--settings', f.file]);
  assert.equal(r.code, 0, r.text);
  assert.ok(!fs.existsSync(done));
});

test('report: sizes per class, one log line each time, growth and days until the floor', () => {
  const f = fixture([{ name: 'a', size: 4000 }]);
  const ev = path.join(f.base, 'results'); fs.mkdirSync(ev); fs.writeFileSync(path.join(ev, 'r.txt'), 'x'.repeat(500));
  const j = JSON.parse(fs.readFileSync(f.file, 'utf8')); j.disk.roots.push({ path: 'results', class: 'evidence' }); fs.writeFileSync(f.file, JSON.stringify(j));
  const t0 = Date.now();
  const a = run(['report', '--settings', f.file], { free: () => 50 * GB, now: t0 });
  assert.match(a.text, /free 50.00 GB .*floor 25 GB/);
  assert.match(a.text, /worktree: /); assert.match(a.text, /evidence: /);
  assert.match(a.text, /no earlier report/);
  fs.appendFileSync(path.join(f.wt, 'a', 'bin', 'out.dll'), 'y'.repeat(100));
  const b = run(['report', '--settings', f.file], { free: () => 49 * GB, now: t0 + 2 * 3_600_000 });
  assert.match(b.text, /worktree: .*\+0.00 GB since the last report/);
  assert.match(b.text, /changed -1.00 GB in 2.0 h/);
  assert.match(b.text, /days until the floor: 2\.0/); // 24 GB above the floor at 12 GB a day
  assert.equal(fs.readFileSync(path.join(f.S().stateDir, 'report.jsonl'), 'utf8').trim().split('\n').length, 2);
  assert.match(run(['report', '--settings', f.file], { free: () => 49 * GB, now: t0 + 2 * 3_600_000 + 60_000 }).text, /under an hour old/);
});

test('long paths and folders with spaces are measured and removed', () => {
  const f = fixture([{ name: 'a' }]);
  let deep = path.join(f.wt, 'a', 'bin');
  while (deep.length < 330) deep = path.join(deep, 'a-folder-name-of-some-length-1234567890');
  fs.mkdirSync(deep, { recursive: true });
  fs.writeFileSync(path.join(deep, 'f.dll'), 'z'.repeat(777));
  age(path.join(f.wt, 'a'), 10);
  const p = plan(f.S(), { probes: quiet });
  assert.equal(p.items.length, 1, JSON.stringify(p.refused));
  assert.equal(p.items[0].bytes, 1000 + 777);
  enable(f);
  assert.equal(run(['clean', '--apply', '--settings', f.file]).code, 0);
  assert.ok(!fs.existsSync(path.join(f.wt, 'a', 'bin')));
});

test('a cache over its limit is listed, never removed by --apply; evidence is never listed', () => {
  const f = fixture([{ name: 'a', days: 0 }]);
  const cache = path.join(f.base, 'cache'); fs.mkdirSync(path.join(cache, 'old'), { recursive: true }); fs.mkdirSync(path.join(cache, 'new'));
  fs.writeFileSync(path.join(cache, 'old', 'p'), 'x'.repeat(3000)); fs.writeFileSync(path.join(cache, 'new', 'p'), 'x'.repeat(3000));
  age(path.join(cache, 'old'), 20);
  const j = JSON.parse(fs.readFileSync(f.file, 'utf8'));
  j.disk.roots.push({ path: 'cache', class: 'cache', maxGb: 4000 / GB }, { path: 'repo', class: 'evidence' }); j.disk.applyEnabled = true; fs.writeFileSync(f.file, JSON.stringify(j));
  const p = plan(f.S(), { probes: quiet });
  assert.deepEqual(p.items.map((i) => [i.kind, path.basename(i.path), i.listOnly]), [['cache', 'old', true]]);
  assert.equal(run(['clean', '--apply', '--settings', f.file]).code, 0);
  assert.ok(fs.existsSync(path.join(cache, 'old', 'p')), 'the kit never removes a cache');
});
