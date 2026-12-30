// The rules of an automatic folder removal, one input at a time, against throw-away repositories in the temp folder: the same
// folder without that input goes. A join releases build output, a branch in main the whole folder, and after a new full build
// the newest two keep theirs.
//   node --test light/tools/disk-release.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { loadSettings, main as disk, ownerRefusal, plan, release } from './disk.mjs';
import { processesNaming } from './windows-processes.mjs';
import { saveResults } from './folder-results.mjs';
import { folderRelease } from './folder-release.mjs';
import { fileLedger, gitIn, loadSignal, main, open } from './branch.mjs';
const made = [];
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
const git = (cwd, ...a) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const put = (dir, file, text = 'x') => { const f = path.join(dir, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const commit = (cwd, file, text) => { put(cwd, file, text); git(cwd, 'add', file); git(cwd, 'commit', '-qm', file); return git(cwd, 'rev-parse', 'HEAD'); };

const nobody = { processesIn: () => ({ checked: true, found: [] }), mountsIn: () => ({ checked: true, absent: false, found: [] }) };

/** A bare repository (main), a worktree root beside it, a slot folder and a settings file with the setting on. */
function world({ enabled = true, keepNewest = 2 } = {}) {
  const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'release-')));
  made.push(top);
  const seed = path.join(top, 'seed');
  fs.mkdirSync(seed);
  git(seed, 'init', '-q', '-b', 'main');
  git(seed, 'config', 'core.autocrlf', 'false');
  put(seed, '.gitignore', 'bin/\nobj/\ndist/\ntmp/\nignored/\n.local/\nTestResults/\n');
  put(seed, 'db/init.sql', 'create table a;');
  put(seed, 'tools/backup-common.ps1', 'tracked file whose name matches a protected pattern');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'seed');
  const bare = path.join(top, 'repo.git');
  git(top, 'clone', '-q', '--bare', seed, bare);
  git(bare, 'config', 'core.autocrlf', 'false');
  const wt = path.join(top, 'wt');
  fs.mkdirSync(wt);
  fs.mkdirSync(path.join(top, 'slots'));
  const settings = path.join(top, 'settings.json');
  const set = (patch = {}) => fs.writeFileSync(settings, JSON.stringify({ disk: {
    floorGb: 0, applyEnabled: enabled, noDocker: true, stateDir: path.join(top, 'state'), slots: path.join(top, 'slots'),
    protected: ['keepme*', 'backup*'],
    evidenceDir: path.join(top, 'evidence'), results: ['tmp/ci', 'work/*/tmp', '**/TestResults', '**/*.log'], mayGo: ['tmp/made-up', '**/bin/**/*.dll', '**/obj/**/*.dll', '**/obj/**/*.cache', '**/dist/**/*.js'],
    roots: [{ path: wt, class: 'worktree', buildOutput: ['bin', 'obj', 'dist'], keepNewest, keepDays: 0, repo: bare }], ...patch } }));
  set();
  /** A work folder on a new branch from main. */
  const folder = (name, { detach = false } = {}) => {
    const dir = path.join(wt, name);
    git(bare, 'worktree', 'add', '-q', ...(detach ? ['--detach', dir, 'main'] : ['-b', `item/${name}`, dir, 'main']));
    return dir;
  };
  return { top, seed, bare, wt, settings, set, folder, S: () => loadSettings({ file: settings }) };
}
const go = (w, dir, o = {}) => release(w.S(), dir, { probes: nobody, ...o });

test('main -> whole folder: a finished folder goes, with an archive tag, its run logs kept and a record', () => {
  const w = world();
  const dir = w.folder('done');
  put(dir, 'tmp/ci/run.log', 'the run');
  put(dir, 'bin/a.dll', 'bytes');
  const head = git(dir, 'rev-parse', 'HEAD');
  const [r] = go(w, dir);
  assert.equal(r.why, null, r.why);
  assert.equal(r.removed, true);
  assert.equal(fs.existsSync(dir), false);
  const tags = git(w.bare, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/tags/archive');
  assert.match(tags, new RegExp(`refs/tags/archive/\\d{4}-\\d\\d-\\d\\d/done ${head}`));
  assert.equal(fs.readFileSync(path.join(w.top, 'evidence', `done-${head.slice(0, 12)}`, 'tmp', 'ci', 'run.log'), 'utf8'), 'the run');
  assert.match(fs.readFileSync(path.join(w.top, 'state', 'releases.txt'), 'utf8'), /removed .*done/);
});

const never = [
  ['a changed tracked file', /changed or untracked/, (w, d) => put(d, 'db/init.sql', 'changed')],
  ['an untracked file', /changed or untracked/, (w, d) => put(d, 'new.cs')],
  ['a commit on its branch that is not in main', /is not in main/, (w, d) => commit(d, 'work.cs', 'w')],
  ['a detached commit on no branch', /stored on no branch/, (w, d) => { git(d, 'checkout', '-q', '--detach'); commit(d, 'work.cs', 'w'); }],
  ['a slot file that names it', /slot file heavy-1\.lock/, (w, d) => put(w.top, 'slots/heavy-1.lock', JSON.stringify({ cwd: d }))],
  ['a live walk lock', /a walk runs in it/, (w, d) => put(d, 'tmp/ci/walk.lock', JSON.stringify({ pid: process.pid }))],
  ['a git worktree lock', /git has it locked/, (w, d) => git(w.bare, 'worktree', 'lock', d)],
  ['an ignored dump', /database, dump or mail/, (w, d) => put(d, 'ignored/data.dump')],
  ['an ignored mail file', /database, dump or mail/, (w, d) => put(d, 'ignored/a.eml')],
  ['a "_before_" copy', /_before_/, (w, d) => put(d, 'ignored/rows_before_fix.csv')],
  ['a secrets/ file', /secrets or evidence/, (w, d) => put(d, 'ignored/secrets/key.txt')],
  ['an evidence/ file', /secrets or evidence/, (w, d) => put(d, 'ignored/evidence/shot.png')],
  ['a protected name among ignored files', /protected name/, (w, d) => put(d, 'ignored/keepme.txt')],
  ['a dump in build output', /database, dump or mail/, (w, d) => put(d, 'bin/data.dump')],
  ['a "_before_" copy in build output', /_before_/, (w, d) => put(d, 'bin/rows_before_fix.csv')],
  ['a walk lock that cannot be read', /counted as in use/, (w, d) => put(d, 'tmp/ci/walk.lock', '{')],
  ['a link', /holds a link/, (w, d) => { fs.mkdirSync(path.join(w.top, 'outside'), { recursive: true }); fs.mkdirSync(path.join(d, 'ignored')); fs.symlinkSync(path.join(w.top, 'outside'), path.join(d, 'ignored', 'l'), 'junction'); }],
];
for (const [what, why, offend] of never)
  test(`never removed: ${what}`, () => {
    const w = world();
    const dir = w.folder('item');
    offend(w, dir);
    const [r] = go(w, dir);
    assert.equal(r.removed, false);
    assert.match(r.why ?? '', why);
    assert.ok(fs.existsSync(path.join(dir, 'db', 'init.sql')), 'the folder stays');
  });

test('never removed: a folder a process uses (the process check), a protected folder, a folder of another clone', () => {
  const w = world();
  const used = w.folder('used');
  const inUse = { ...nobody, processesIn: () => ({ checked: true, found: [{ pid: 4711, what: 'x' }] }) };
  assert.match(go(w, used, { probes: inUse })[0].why, /process 4711 uses it/);
  assert.match(go(w, used, { probes: { ...nobody, processesIn: () => ({ checked: false, found: [] }) } })[0].why, /process check could not run/);
  const kept = w.folder('keepme-baseline');
  assert.match(go(w, kept)[0].why, /protected by "keepme\*"/);
  const other = path.join(w.wt, 'other-clone');
  git(w.top, 'clone', '-q', w.seed, other);
  assert.match(go(w, other)[0].why, /not registered with/);
  put(other, 'bin/a.dll');
  assert.ok(go(w, other, { builds: true }).every((r) => !r.removed && /not registered/.test(r.why)));
  for (const d of [used, kept, other]) assert.ok(fs.existsSync(d));
  assert.equal(go(w, used)[0].removed, true, 'the same folder with nobody in it goes');
});

test('never removed: a folder with an open handle or a working directory in it (the rename check, no process list)', { skip: process.platform !== 'win32' }, async (t) => {
  const w = world();
  const dir = w.folder('busy');
  const child = spawn(process.execPath, ['-e', 'console.log("up"); setInterval(() => {}, 1000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  await new Promise((done) => child.stdout.once('data', done));
  const [r] = go(w, dir);
  assert.equal(r.removed, false);
  assert.match(r.why, /cannot be renamed/);
  assert.ok(fs.existsSync(path.join(dir, 'db', 'init.sql')), 'nothing in it was touched');
});

test('the process list matches a folder written as a shell path too', () => {
  const list = { checked: true, list: [{ pid: 9, values: ['bash -c cd /e/proj/wt/x && make'.replaceAll('/', '\\')] }] };
  if (process.platform === 'win32') assert.equal(processesNaming('E:\\proj\\wt\\x', list).found.length, 1);
  assert.equal(processesNaming('E:\\proj\\wt\\y', list).found.length, 0);
});

test('the setting off: the same call lists what would go, with its size, and removes nothing', () => {
  const w = world({ enabled: false });
  const dir = w.folder('done');
  put(dir, 'bin/a.dll', 'x'.repeat(100));
  for (const builds of [false, true]) {
    const rows = go(w, dir, { builds });
    assert.ok(rows.length && rows.every((r) => !r.removed && !r.why && r.bytes >= 100));
  }
  const said = [];
  assert.equal(disk(['release', dir, '--apply', '--settings', w.settings], { say: (l) => said.push(l), probes: nobody }), 0);
  assert.match(said.join('\n'), /would remove/);
  assert.ok(fs.existsSync(path.join(dir, 'bin', 'a.dll')));
});

test('join -> build output only: copies of tracked .sql files go with it, another .sql or a tracked bin stays', () => {
  const w = world();
  const dir = w.folder('item');
  put(dir, 'work.cs'); // untracked work does not stop build output, and stays
  put(dir, 'app/bin/init.sql', 'create table a;');
  put(dir, 'app/obj/o.cache');
  put(dir, 'other/bin/init.sql', 'insert into parcels values (1);');
  commit(dir, 'script.cs', 's');
  put(dir, 'scripts/dist/run.ps1');
  git(dir, 'add', '-f', 'scripts/dist/run.ps1');
  git(dir, 'commit', '-qm', 'tracked dist');
  const rows = go(w, dir, { builds: true });
  const at = (p) => rows.find((r) => r.path === path.join(dir, p));
  assert.equal(at('app/bin').removed, true, at('app/bin').why);
  assert.equal(at('app/obj').removed, true);
  assert.match(at('other/bin').why, /database, dump or mail/);
  assert.match(at('scripts/dist').why, /git tracks/);
  assert.ok(fs.existsSync(path.join(dir, 'work.cs')) && fs.existsSync(path.join(dir, 'other/bin/init.sql')));
});

test('new full build -> only the newest two keep compiled files; the folders stay', () => {
  const w = world();
  const age = (dir, hours) => { const t = new Date(Date.now() - hours * 3_600_000); for (const p of [path.join(dir, 'bin', 'a.dll'), path.join(dir, 'bin')]) fs.utimesSync(p, t, t); };
  const dirs = ['one', 'two', 'three'].map((n) => { const d = w.folder(n); put(d, 'bin/a.dll'); put(d, 'work.cs'); return d; });
  dirs.forEach((d, i) => age(d, 10 - i)); // "one" is the oldest build
  const restored = w.folder('restored'); // obj alone is not a full build: it takes no place among the newest two
  put(restored, 'obj/o.cache');
  assert.equal(disk(['trim', '--apply', '--settings', w.settings], { say: () => {}, probes: nobody, now: Date.now() + 1000 }), 0);
  assert.deepEqual(dirs.map((d) => fs.existsSync(path.join(d, 'bin'))), [false, true, true]);
  assert.equal(fs.existsSync(path.join(restored, 'obj')), false);
  for (const d of [...dirs, restored]) assert.ok(fs.existsSync(path.join(d, 'db', 'init.sql')), 'no folder goes in a trim');
});

test('the morning listing: finished folders whole, unfinished ones keep everything but old build output, a protected one is not walked', () => {
  const w = world({ keepNewest: 0 });
  const done = w.folder('done');
  const open = w.folder('open');
  commit(open, 'w.cs', 'w');
  put(open, 'bin/a.dll');
  const kept = w.folder('keepme');
  put(kept, 'bin/a.dll');
  const p = plan(w.S(), { probes: nobody, now: Date.now() + 1000 });
  assert.deepEqual(p.items.map((i) => [i.kind, path.relative(w.wt, i.path).replaceAll('\\', '/')]).sort(), [['build-output', 'open/bin'], ['worktree', 'done']]);
  assert.ok(p.refused.some((r) => r.path === kept && /protected/.test(r.why)));
  assert.ok(fs.existsSync(done), 'a listing removes nothing');
});

// ------------------------------------------------------------------ the harness verbs

/** The branch harness on the same bare repository, run the way a session runs it. */
function standIn(w) {
  const tool = put(w.top, 'tracker/cli.mjs', `import fs from 'node:fs';
const here = new URL('.', import.meta.url);
const [, verb, ...rest] = process.argv.slice(2);
const args = Object.fromEntries(rest.flatMap((a, i) => (a.startsWith('--') ? [[a.slice(2), rest[i + 1]]] : [])));
fs.appendFileSync(new URL('calls.jsonl', here), JSON.stringify({ verb, ...args }) + '\\n');
const refuse = fs.existsSync(new URL('refuse.txt', here)) ? fs.readFileSync(new URL('refuse.txt', here), 'utf8').split(',') : [];
if (refuse.includes(verb)) { console.error('no such item on the tracker'); process.exit(3); }
`);
  w.set({ tracker: tool });
  const log = path.join(path.dirname(tool), 'calls.jsonl');
  return {
    calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    refuse: (...verbs) => put(w.top, 'tracker/refuse.txt', verbs.join(',')),
  };
}

test('tracker: told before and after each removal, with the path, size, commit, tag and rule', () => {
  const w = world();
  const t = standIn(w);
  const dir = w.folder('done');
  put(dir, 'bin/a.dll', 'x'.repeat(50));
  const head = git(dir, 'rev-parse', 'HEAD');
  go(w, dir, { builds: true, by: 'a test' });
  go(w, dir, { by: 'a test' });
  const calls = t.calls();
  assert.deepEqual(calls.map((c) => [c.verb, c.what]), [['removing', 'build-output'], ['removed', 'build-output'], ['removing', 'whole'], ['removed', 'whole']]);
  assert.equal(calls[2].path, dir);
  assert.equal(calls[2].commit, head);
  assert.match(calls[2].archive, /^refs\/tags\/archive\/.*\/done$/);
  assert.equal(calls[2].by, 'a test');
  assert.equal(calls[0].bytes, '50');
  assert.ok(calls.every((c) => c.rule && c.bytes !== undefined));
});

test('tracker: a refusal or a missing tracker keeps the folder and says why', () => {
  const w = world();
  const t = standIn(w);
  t.refuse('removing');
  const dir = w.folder('done');
  put(dir, 'bin/a.dll');
  for (const builds of [true, false]) {
    const [r] = go(w, dir, { builds });
    assert.equal(r.removed, false);
    assert.match(r.why, /tracker refused .*exit 3.*no such item/);
  }
  assert.ok(fs.existsSync(path.join(dir, 'bin', 'a.dll')));
  w.set({ tracker: path.join(w.top, 'not-there.mjs') });
  assert.match(go(w, dir)[0].why, /tracker refused or could not be called/);
  assert.ok(fs.existsSync(dir));
});

test('tracker: the owner check knows a recorded folder by its other name; a record that is itself a link stands for nothing', (t) => {
  const w = world();
  const dir = w.folder('done');
  const door = path.join(w.top, 'door'), alias = path.join(w.top, 'alias');
  try { fs.symlinkSync(w.wt, door, 'junction'); fs.symlinkSync(dir, alias, 'junction'); } catch { return t.skip('this machine does not allow links'); }
  put(w.top, 'ledger.jsonl', `${JSON.stringify({ branch: 'item/done', owner: 'somebody', state: 'open' })}\n`);
  const recorded = put(w.top, 'recorded.json', '');
  const tool = put(w.top, 'names.mjs', `import fs from 'node:fs';
console.log(process.argv[2] === 'list' ? '{"settled":[]}' : JSON.stringify({ folders: [{ path: fs.readFileSync(${JSON.stringify(recorded)}, 'utf8'), state: 'present' }] }));`);
  w.set({ tracker: tool, ownership: { ledger: path.join(w.top, 'ledger.jsonl'), whole: [], builds: [] } });
  const why = (name) => { put(w.top, 'recorded.json', name); return ownerRefusal(w.S(), dir, { ended: true }); };
  assert.equal(why(dir), null);
  assert.equal(why(path.join(door, 'done')), null);
  assert.match(why(alias), /no record of this folder/);
  assert.match(why(path.join(door, 'other')), /no record of this folder/);
});

test('tracker: "removed" failing is said but the removal stands', () => {
  const w = world();
  standIn(w).refuse('removed');
  const dir = w.folder('done');
  const [r] = go(w, dir);
  assert.equal(r.removed, true);
  assert.match(r.note, /folder removed/);
});

test('tracker: kept is told only when the reason changes, and nothing is told while the setting is off', () => {
  const w = world();
  const t = standIn(w);
  const dir = w.folder('item');
  put(dir, 'new.cs');
  const inUse = (pid) => ({ ...nobody, processesIn: () => ({ checked: true, found: [{ pid, what: 'x' }] }) });
  go(w, dir); go(w, dir);
  assert.deepEqual(t.calls().map((c) => c.verb), ['kept']);
  assert.match(t.calls()[0].reason, /changed or untracked/);
  fs.rmSync(path.join(dir, 'new.cs'));
  go(w, dir, { probes: inUse(1) }); go(w, dir, { probes: inUse(2) });
  assert.equal(t.calls().length, 2, 'another process id is not another reason');
  const off = world({ enabled: false });
  const t2 = standIn(off);
  go(off, off.folder('done'));
  assert.deepEqual(t2.calls(), []);
});

const RESULTS = { 'tmp/ci/one/a/results.json': '{"passed":3}', 'tmp/ci/one/a/run.xml': '<run/>', 'work/item-1/tmp/step.txt': 'long output', 'tools/TestResults/r.trx': 'trx', 'ignored/deep/walk.log': 'log' };
const evidenceOf = (w, dir, commit) => path.join(w.top, 'evidence', `${path.basename(dir)}-${commit.slice(0, 12)}`);
const readAll = (base) => Object.fromEntries(Object.keys(RESULTS).map((rel) => [rel, fs.readFileSync(path.join(base, rel), 'utf8')]));

test('results: every result file is copied out, equal, before the folder goes, and the tracker record names the place', () => {
  const w = world();
  const tool = path.join(w.top, 'tracker.mjs');
  put(w.top, 'tracker.mjs', "import fs from 'node:fs'; fs.appendFileSync(new URL('told.txt', import.meta.url), process.argv.slice(2).join(' ') + '\\n');");
  w.set({ tracker: tool });
  const dir = w.folder('tested');
  for (const [rel, body] of Object.entries(RESULTS)) put(dir, rel, body);
  put(dir, 'tmp/made-up/attachment.txt', 'made up');
  const head = git(dir, 'rev-parse', 'HEAD');
  const [r] = go(w, dir);
  assert.equal(r.why, null, r.why);
  assert.equal(fs.existsSync(dir), false);
  const to = evidenceOf(w, dir, head);
  assert.deepEqual(readAll(to), RESULTS);
  const list = JSON.parse(fs.readFileSync(path.join(to, 'saved-results.json'), 'utf8'));
  assert.equal(list.count, Object.keys(RESULTS).length);
  assert.ok(list.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)));
  const told = fs.readFileSync(path.join(w.top, 'told.txt'), 'utf8');
  for (const verb of ['removing', 'removed']) assert.match(told, new RegExp(`folder ${verb} .*5 result files saved in ${to.split(path.sep).join('/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.equal(fs.existsSync(path.join(w.bare, '.local', 'archive')), false, 'no second place');
});

test('results: a copy that cannot be made keeps the folder, with the reason; so does a missing or misplaced evidence folder', () => {
  const w = world();
  const dir = w.folder('tested');
  put(dir, 'tmp/ci/run.log', 'the run');
  for (const [patch, why] of [[{ evidenceDir: path.join(w.top, 'seed', '.gitignore') }, /test results were not saved/], [{ evidenceDir: undefined }, /names no "evidenceDir"/], [{ evidenceDir: path.join(w.wt, 'evidence') }, /inside the work folders/]]) {
    w.set(patch);
    const [r] = go(w, dir);
    assert.match(r.why, why);
    assert.equal(fs.existsSync(path.join(dir, 'tmp', 'ci', 'run.log')), true);
  }
});

test('results: a copy that does not match is not accepted; an earlier different copy is never written over', () => {
  const w = world();
  const dir = w.folder('tested');
  put(dir, 'tmp/ci/a.json', 'the whole result');
  put(dir, 'tmp/ci/b.json', 'another');
  const out = path.join(w.top, 'evidence');
  const short = (from, to) => fs.writeFileSync(to, fs.readFileSync(from).subarray(0, 4));
  const bad = saveResults(dir, 'a'.repeat(40), ['tmp/ci/a.json', 'tmp/ci/b.json'], out, { copy: short });
  assert.match(bad.why, /2 of 2 copies do not match/);
  const sameSize = (from, to) => fs.writeFileSync(to, 'x'.repeat(fs.statSync(from).size));
  assert.match(saveResults(dir, 'b'.repeat(40), ['tmp/ci/a.json'], out, { copy: sameSize }).why, /do not match/);
  assert.match(saveResults(dir, 'c'.repeat(40), ['tmp/ci/a.json'], out, { copy: () => {} }).why, /do not match/);
  const first = saveResults(dir, 'd'.repeat(40), ['tmp/ci/a.json'], out);
  put(dir, 'tmp/ci/a.json', 'a later run');
  const second = saveResults(dir, 'd'.repeat(40), ['tmp/ci/a.json'], out);
  assert.equal(second.to, `${first.to}-2`);
  assert.equal(fs.readFileSync(path.join(first.to, 'tmp', 'ci', 'a.json'), 'utf8'), 'the whole result');
});

test('unknown ignored content keeps the folder, by every way through disk.mjs; what is listed as free to go does not', () => {
  const w = world();
  const dir = w.folder('odd');
  put(dir, 'ignored/notes.bin', 'whose is this');
  const [r] = go(w, dir);
  assert.match(r.why, /ignored files the settings do not know \(ignored\/notes\.bin\)/);
  const p = plan(w.S(), { probes: nobody, now: Date.now() + 1000 });
  assert.equal(p.items.some((i) => i.kind === 'worktree'), false);
  const said = [];
  assert.equal(disk(['content', dir, '--save', 'e'.repeat(40), '--settings', w.settings], { say: (l) => said.push(l) }), 1);
  assert.equal(fs.existsSync(path.join(dir, 'ignored', 'notes.bin')), true);
  w.set({ mayGo: ['ignored'] });
  const [gone] = go(w, dir);
  assert.equal(gone.why, null, gone.why);
});

// ------------------------------------------------------------------ what a build folder, a setting or an unreadable check may hide

const inBuild = [
  ['an .sql dump', 'bin/customers.sql', /database, dump or mail/],
  ['a secrets folder', 'bin/secrets/key.pem', /secrets or evidence/],
  ['an evidence folder', 'obj/evidence/shot.png', /secrets or evidence/],
  ['a _before_ copy', 'dist/users_before_fix.csv', /_before_/],
  ['a protected name', 'bin/x/keepme.txt', /protected/],
];
inBuild.push(['a settings file nobody listed', 'bin/local.settings', /not on the list of generated files/], ['notes somebody left', 'obj/notes.md', /not on the list/]);
for (const [what, file, why] of inBuild) {
  test(`build folder: ${what} under it keeps the whole folder`, () => {
    const w = world();
    const dir = w.folder('hid');
    put(dir, file);
    const [r] = go(w, dir);
    assert.match(String(r.why), why);
    assert.equal(fs.existsSync(path.join(dir, file)), true);
  });
}

test('build folder: its test results are saved before the folder goes, whole or build output only', () => {
  for (const builds of [false, true]) {
    const w = world();
    const dir = w.folder('logs');
    put(dir, 'bin/TestResults/run.log', 'the run');
    put(dir, 'obj/other.log', 'another');
    const head = git(dir, 'rev-parse', 'HEAD');
    const rows = go(w, dir, { builds });
    assert.deepEqual(rows.map((r) => r.why), rows.map(() => null));
    const kept = path.join(w.top, 'evidence', `logs-${head.slice(0, 12)}`);
    assert.equal(fs.readFileSync(path.join(kept, 'bin', 'TestResults', 'run.log'), 'utf8'), 'the run');
    assert.equal(JSON.parse(fs.readFileSync(path.join(kept, 'saved-results.json'), 'utf8')).files.length, 2);
  }
});

const contentOf = (w, dir) => { const said = []; return { code: disk(['content', dir, '--settings', w.settings], { say: (l) => said.push(l) }), said: said.join('\n') }; };

test('content: a folder protected by its path is not free', () => {
  const w = world();
  const dir = w.folder('mine');
  w.set({ protected: [dir] });
  const r = contentOf(w, dir);
  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /protected by/);
});

test('content: a folder with a link in it is not free', (t) => {
  const w = world();
  const dir = w.folder('linked');
  fs.mkdirSync(path.join(w.top, 'outside'));
  fs.mkdirSync(path.join(dir, 'tmp'));
  try { fs.symlinkSync(path.join(w.top, 'outside'), path.join(dir, 'tmp', 'out'), 'junction'); } catch { return t.skip('this machine does not allow links'); }
  const r = contentOf(w, dir);
  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /link/);
});

test('content: a folder that cannot be read is not free', () => {
  const w = world();
  const r = contentOf(w, path.join(w.wt, 'not-there'));
  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /could not be read/);
});

test('protected: a path with a wildcard is matched, and a pattern that cannot be matched is refused', () => {
  const w = world();
  const dir = w.folder('wild');
  w.set({ protected: [`${w.wt}/wi*`] });
  const [r] = go(w, dir);
  assert.match(String(r.why), /protected by/);
  assert.equal(fs.existsSync(dir), true);
  for (const bad of ['../wt/**/x', 'a?b', '../wt/[ab]', '../w*/../x', '{a,b}']) {
    w.set({ protected: [bad] });
    assert.throws(() => w.S(), /protected/, bad);
  }
});

test('in use: a slot folder that cannot be read, or a walk.lock that cannot be read, keeps the folder', () => {
  const env = process.env.FACTORY_SLOTS;
  delete process.env.FACTORY_SLOTS;
  try {
    const w = world();
    const a = w.folder('slotted');
    w.set({ slots: put(w.top, 'not-a-folder') });
    assert.match(String(go(w, a)[0].why), /slot folder .* cannot be read/);
    w.set();
    for (const [name, make] of [['torn', (d) => put(d, 'tmp/ci/walk.lock', '{"pi')], ['folder', (d) => fs.mkdirSync(path.join(d, 'tmp', 'ci', 'walk.lock'), { recursive: true })]]) {
      const dir = w.folder(name);
      make(dir);
      assert.match(String(go(w, dir)[0].why), /walk\.lock cannot be read/, name);
    }
  } finally { if (env !== undefined) process.env.FACTORY_SLOTS = env; }
});

test('build output only: a folder that is not a git work folder of its own keeps it', () => {
  const w = world();
  git(w.wt, 'init', '-q'); // the root itself is a repository: a plain folder in it answers git, but with another top
  const dir = path.join(w.wt, 'plain');
  put(dir, 'bin/a.dll');
  w.set({ roots: [{ path: w.wt, class: 'worktree', buildOutput: ['bin'], keepNewest: 0, keepDays: 0 }] });
  const [r] = go(w, dir, { builds: true });
  assert.match(String(r.why), /not a git work folder of its own/);
  assert.equal(fs.existsSync(path.join(dir, 'bin', 'a.dll')), true);
});

test('build output only: a nested repository in it keeps it', () => {
  const w = world();
  const dir = w.folder('nest');
  const inner = path.join(dir, 'bin', 'pages');
  fs.mkdirSync(inner, { recursive: true });
  git(inner, 'init', '-q');
  git(inner, 'commit', '-qm', 'unpushed', '--allow-empty');
  const [r] = go(w, dir, { builds: true });
  assert.match(String(r.why), /nested git repository/);
  assert.equal(fs.existsSync(inner), true);
});

test('content: a link, or a folder reached through one, is never called free', (t) => {
  const w = world();
  const dir = w.folder('target');
  const link = path.join(w.top, 'alias');
  const parent = path.join(w.top, 'door');
  try { fs.symlinkSync(dir, link, 'junction'); fs.symlinkSync(w.wt, parent, 'junction'); } catch { return t.skip('this machine does not allow links'); }
  const own = contentOf(w, link);
  assert.equal(own.code, 1, own.said);
  assert.match(own.said, /is a link/);
  w.set({ protected: [dir] });
  const through = contentOf(w, path.join(parent, 'target'));
  assert.equal(through.code, 1, through.said);
  assert.match(through.said, /protected by/);
});

test('secret file names are protected without being listed: .env, key and certificate files keep the folder', () => {
  const w = world();
  w.set({ protected: [] });
  for (const [i, file] of ['bin/.env', 'bin/.env.local', 'obj/server.pem', 'dist/a.key', 'bin/a.pfx'].entries()) {
    const dir = w.folder(`sec${i}`);
    put(dir, file);
    for (const builds of [false, true]) assert.match(String(go(w, dir, { builds })[0].why), /protected/, file);
    assert.equal(fs.existsSync(path.join(dir, file)), true);
  }
});

test('a folder of a listed clone counts as ours; a folder of any other clone is only listed', () => {
  const w = world();
  const other = path.join(w.top, 'other.git');
  git(w.top, 'clone', '-q', '--bare', w.seed, other);
  const dir = path.join(w.wt, 'from-clone');
  git(other, 'worktree', 'add', '-q', '-b', 'item/from-clone', dir, 'main');
  assert.match(go(w, dir)[0].why, /is not registered with/);
  w.set({ roots: [{ path: w.wt, class: 'worktree', buildOutput: ['bin'], keepNewest: 2, keepDays: 0, repo: w.bare, clones: [other] }] });
  assert.doesNotMatch(go(w, dir)[0].why ?? '', /is not registered with/);
});

test('a finished folder of a clone the settings name goes; the clone keeps its branch', () => {
  const w = world();
  const clone = path.join(w.top, 'clone');
  git(w.top, 'clone', '-q', w.bare, clone);
  const dir = path.join(w.wt, 'of-clone');
  git(clone, 'worktree', 'add', '-q', '-b', 'item/of-clone', dir, 'main');
  assert.match(go(w, dir)[0].why, /not registered with/, 'a clone the settings do not name');
  w.set({ roots: [{ path: w.wt, class: 'worktree', buildOutput: ['bin'], keepNewest: 0, keepDays: 0, repo: w.bare, clones: [path.join(clone, '.git')] }] });
  const [r] = go(w, dir);
  assert.equal(r.removed, true, r.why);
  assert.equal(fs.existsSync(dir), false);
  assert.match(git(clone, 'branch', '--list', 'item/of-clone'), /item\/of-clone/);
});

// ------------------------------------------------------------------ the branch commands

/** The branch harness on the same bare repository, run the way a session runs it. */
function harness(w) {
  const main_ = path.join(w.top, 'main-checkout');
  git(w.bare, 'worktree', 'add', '-q', main_, 'main');
  git(w.bare, 'branch', 'integration', 'main');
  put(main_, 'factory/harness.json', JSON.stringify({ branches: { removeFolders: true } })); // a bare repository: the nearest file is the project's
  fs.appendFileSync(path.join(git(main_, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'info', 'exclude'), 'factory/harness.json\n');
  const ledgerFile = path.join(w.top, 'ledger', 'branches.jsonl');
  const ledger = fileLedger(ledgerFile);
  const ctx = { git: gitIn(main_), gitAt: gitIn, ledger, now: Date.now, cwd: main_, main: 'main' };
  ledger.writeState({ ...loadSignal(ctx), owner: 'pm' });
  const run = (...argv) => {
    const said = [];
    const log = console.log, error = console.error;
    console.log = console.error = (l) => said.push(String(l));
    try {
      const code = main([...argv, '--ledger', ledgerFile], { cwd: main_, env: {}, release: folderRelease(w.settings, { say: (l) => said.push(l), probes: nobody }) });
      return { code, said: said.join('\n') };
    } finally { console.log = log; console.error = error; }
  };
  /** A branch with one committed document, checked out in its work folder, with build output. */
  const item = (name) => {
    open(ctx, name, { reason: 'r', owner: name, tests: 'db/init.sql' });
    const dir = path.join(w.wt, name);
    git(w.bare, 'worktree', 'add', '-q', dir, name);
    commit(dir, `notes/${name}.md`, name);
    put(dir, 'bin/a.dll');
    return dir;
  };
  const join = (name) => run('join', name, '--as', 'pm', '--read-by', 'pm', '--read-lines', '--no-record', 'test', '--no-receipt', 'test', '--skills-checked', 'test');
  const ship = (names, ...more) => run('ship', '--as', 'pm', '--no-test-receipt', 'test', '--verdict', names.map((n) => `${n}: pass`).join('\n'), ...more);
  return { ctx, run, item, join, ship };
}

test('join releases the joined folder\'s build output; ship releases the whole folder and closes the branch', () => {
  const w = world();
  const h = harness(w);
  const dir = h.item('b1');
  const j = h.join('b1');
  assert.equal(j.code, 0, j.said);
  assert.equal(fs.existsSync(path.join(dir, 'bin')), false, j.said);
  assert.ok(fs.existsSync(path.join(dir, 'notes', 'b1.md')), 'the folder stays until its work is in main');
  const s = h.ship(['b1']);
  assert.equal(s.code, 0, s.said);
  assert.equal(fs.existsSync(dir), false, s.said);
  assert.match(s.said, /closed b1/);
});

test('a refusal never fails a join or a ship: it is printed and recorded, and the folder stays', () => {
  const w = world();
  const h = harness(w);
  const dir = h.item('b1');
  put(w.top, 'slots/heavy-1.lock', JSON.stringify({ cwd: dir }));
  const j = h.join('b1');
  assert.equal(j.code, 0, j.said);
  assert.match(j.said, /kept: .*slot file/);
  const s = h.ship(['b1']);
  assert.equal(s.code, 0, s.said);
  assert.match(s.said, /kept: .*slot file/);
  assert.ok(fs.existsSync(path.join(dir, 'bin', 'a.dll')));
  assert.match(fs.readFileSync(path.join(w.top, 'state', 'releases.txt'), 'utf8'), /slot file/);
  assert.equal(git(w.bare, 'rev-parse', 'main'), git(w.bare, 'rev-parse', 'integration'), 'main moved all the same');
});

test('the setting off: join and ship succeed, print the list and remove nothing', () => {
  const w = world({ enabled: false });
  const h = harness(w);
  const dir = h.item('b1');
  assert.match(h.join('b1').said, /would remove/);
  const s = h.ship(['b1']);
  assert.equal(s.code, 0, s.said);
  assert.match(s.said, /would remove/);
  assert.ok(fs.existsSync(path.join(dir, 'bin', 'a.dll')));
});

test('ship --no-close keeps the branch and releases its folder; an unusable setting keeps every folder', () => {
  const w = world();
  const h = harness(w);
  const dir = h.item('b1');
  h.join('b1');
  const s = h.ship(['b1'], '--no-close');
  assert.equal(s.code, 0, s.said);
  assert.equal(fs.existsSync(dir), false, s.said);
  assert.equal(git(w.bare, 'branch', '--list', 'b1').trim(), 'b1');
  const dir2 = w.folder('b2');
  w.set({ roots: [] });
  assert.match(folderRelease(w.settings, { say: () => {} }).folder(dir2).why, /clean-up check failed/);
  assert.ok(fs.existsSync(dir2));
});

test('ready with a compile receipt starts the trim', () => {
  const w = world();
  const h = harness(w);
  let trims = 0;
  h.item('b1');
  const stub = { folder: () => ({ removed: false }), builds: () => [], trim: () => { trims++; } };
  const receipt = put(w.top, 'r.json', JSON.stringify({ commit: git(w.bare, 'rev-parse', 'b1'), exitCode: 0, warnings: 0, errors: 0 }));
  const log = console.log, error = console.error;
  const said = [];
  console.log = console.error = (l) => said.push(l);
  try {
    const code = main(['ready', 'b1', '--compile', receipt, '--ledger', h.ctx.ledger.file ?? path.join(w.top, 'ledger', 'branches.jsonl')], { cwd: h.ctx.cwd, env: {}, release: stub });
    assert.equal(trims, code === 0 ? 1 : 0, said.join('\n'));
    assert.equal(code, 0, said.join('\n'));
  } finally { console.log = log; console.error = error; }
});

test('a folder outside the roots: results are saved first, and unknown content keeps it', () => {
  const w = world();
  const dir = w.folder('far');
  put(dir, 'ignored/x.bin', '?');
  const release_ = folderRelease(w.settings, { say: () => {} });
  let ran = 0;
  const remove = () => { ran++; return null; };
  const head = git(dir, 'rev-parse', 'HEAD');
  assert.match(release_.outside(dir, head, remove), /settings do not know/);
  assert.equal(ran, 0);
  fs.rmSync(path.join(dir, 'ignored'), { recursive: true });
  put(dir, 'tmp/ci/run.log', 'the run');
  assert.equal(release_.outside(dir, head, remove), null);
  assert.equal(ran, 1);
  assert.equal(fs.readFileSync(path.join(evidenceOf(w, dir, head), 'tmp', 'ci', 'run.log'), 'utf8'), 'the run');
});

test('close without the clean-up setting: a folder that holds ignored files stays, since nobody would save them', () => {
  const w = world();
  const h = harness(w);
  const dir = w.folder('plain');
  put(dir, 'tmp/ci/run.log', 'the run');
  const log = console.log, error = console.error;
  const said = [];
  console.log = console.error = (l) => said.push(l);
  const close = () => main(['close', 'item/plain', '--ledger', path.join(w.top, 'ledger', 'branches.jsonl')], { cwd: h.ctx.cwd, env: {} });
  try {
    assert.notEqual(close(), 0);
    assert.match(said.join('\n'), /holds files git ignores/);
    assert.ok(fs.existsSync(path.join(dir, 'tmp', 'ci', 'run.log')));
    fs.rmSync(path.join(dir, 'tmp'), { recursive: true });
    assert.equal(close(), 0, said.join('\n'));
    assert.equal(fs.existsSync(dir), false);
  } finally { console.log = log; console.error = error; }
});

test('tracker: a folder outside the roots is told before it is removed; a removal that then fails is told as kept', () => {
  const w = world();
  const t = standIn(w);
  const dir = path.join(w.top, 'outside-wt');
  git(w.bare, 'worktree', 'add', '-q', '-b', 'item/outside', dir, 'main');
  const release_ = folderRelease(w.settings, { say: () => {}, by: 'close' });
  let removed = 0;
  const remove = () => { removed++; return null; };
  t.refuse('removing');
  assert.match(release_.outside(dir, 'abc', remove), /tracker refused/);
  assert.equal(removed, 0);
  t.refuse();
  assert.equal(release_.outside(dir, 'abc', () => 'git said no'), 'git said no');
  assert.deepEqual([t.calls().at(-1).verb, t.calls().at(-1).reason], ['kept', 'git said no'], 'nothing stays as "removing"');
  assert.equal(release_.outside(dir, 'abc', remove), null);
  assert.equal(removed, 1);
});
