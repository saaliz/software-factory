// node --test factory/tools/kitcheck.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { harnessCheck, harnessVersion, smoke, folderDigest } from './kitcheck.mjs';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kitcheck.mjs');
const sh = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const put = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };

/** A project on main with the three harness folders, plus clones of it as writers. */
function fixture() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kitcheck-')));
  const main = path.join(base, 'main');
  fs.mkdirSync(main);
  sh(main, 'init', '-q', '-b', 'main');
  put(main, 'factory/a.txt', 'a\n'); put(main, '.claude/skills/s/SKILL.md', 's\n'); put(main, 'ops/line/o.mjs', 'o\n');
  put(main, 'AGENTS.md', 'rules\n'); put(main, 'factory/harness.json', '{"smoke":{"registry":"reg.json"},"harnessPaths":["factory",".claude/skills","ops/line"]}\n'); put(main, 'reg.json', '{"x":1,"y":2}\n');
  sh(main, 'add', '-A'); sh(main, 'commit', '-q', '-m', 'one');
  const clone = (name) => { const d = path.join(base, name); sh(base, 'clone', '-q', main, d); return d; };
  return { base, main, clone };
}
const run = (cwd, ...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd, encoding: 'utf8' });

test('every writer on the same harness: one line each, HARNESS CURRENT, exit 0', () => {
  const { main, clone } = fixture();
  const codex = clone('codex'); const opencode = clone('opencode');
  const r = run(main, '--harness', '--writers', `codex=${codex},opencode=${opencode}`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 5); // reference, claude, codex, opencode, verdict
  assert.equal(lines.at(-1), 'HARNESS CURRENT');
  const ids = lines.slice(1, 4).map((l) => l.match(/factory=(\w+)\s+\.claude\/skills=(\w+)\s+ops\/line=(\w+)/).slice(1).join('/'));
  assert.equal(new Set(ids).size, 1);
});

test('a deliberate one-line change in one writer: HARNESS BEHIND names that writer, exit 1', () => {
  const { main, clone } = fixture();
  const codex = clone('codex'); const opencode = clone('opencode');
  sh(opencode, 'checkout', '-q', '-b', 'scratch');
  put(opencode, 'ops/line/o.mjs', 'o changed\n');
  sh(opencode, 'commit', '-q', '-am', 'one line');
  const r = run(main, '--harness', '--writers', `codex=${codex},opencode=${opencode}`);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^HARNESS BEHIND opencode$/m);
  assert.match(r.stdout, /opencode .*DIFFERS: ops\/line/);
  assert.doesNotMatch(r.stdout, /HARNESS BEHIND.*codex/);
});

test('a writer behind main (main moved on) is behind, and a writer ahead of an old --ref too', () => {
  const { main, clone } = fixture();
  const codex = clone('codex');
  put(main, 'factory/a.txt', 'a2\n'); sh(main, 'commit', '-q', '-am', 'two');
  const r = run(main, '--harness', '--writers', `codex=${codex}`);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^HARNESS BEHIND codex$/m);
  assert.match(r.stdout, /codex .*DIFFERS: factory/);
  // against the older commit the main checkout is the one that differs
  const old = sh(main, 'rev-parse', 'HEAD~1');
  const r2 = run(main, '--harness', '--ref', old, '--writers', `codex=${codex}`);
  assert.match(r2.stdout, /^HARNESS BEHIND claude$/m);
});

test('an uncommitted change under a harness path counts as a difference; one outside does not', () => {
  const { main, clone } = fixture();
  const codex = clone('codex');
  put(codex, 'product/x.txt', 'outside\n');
  assert.equal(run(main, '--harness', '--writers', `codex=${codex}`).status, 0);
  put(codex, 'factory/new.txt', 'inside\n');
  const r = run(main, '--harness', '--writers', `codex=${codex}`);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /uncommitted: factory/);
});

test('a checkout that is not a git checkout is NOT COMPARABLE and behind; the check writes nothing', () => {
  const { main, base } = fixture();
  const nogit = path.join(base, 'plain'); fs.mkdirSync(nogit);
  const before = sh(main, 'status', '--porcelain');
  const r = run(main, '--harness', '--writers', `plain=${nogit}`);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /plain .*NOT COMPARABLE/);
  assert.match(r.stdout, /^HARNESS BEHIND plain$/m);
  assert.equal(sh(main, 'status', '--porcelain'), before);
  assert.deepEqual(fs.readdirSync(nogit), []);
});

test('--paths names other harness folders (no harness folder is built in)', () => {
  const { main, clone } = fixture();
  const codex = clone('codex');
  sh(codex, 'checkout', '-q', '-b', 's'); put(codex, 'ops/line/o.mjs', 'x\n'); sh(codex, 'commit', '-q', '-am', 'x');
  assert.equal(run(main, '--harness', '--paths', 'factory,.claude/skills', '--writers', `codex=${codex}`).status, 0);
  assert.equal(run(main, '--harness', '--paths', 'ops/line', '--writers', `codex=${codex}`).status, 1);
});

test('harnessVersion gives the commit, the three tree ids and no dirty paths for a clean checkout', () => {
  const { main } = fixture();
  const v = harnessVersion(main);
  assert.equal(v.commit, sh(main, 'rev-parse', 'HEAD'));
  assert.equal(v.trees['ops/line'], sh(main, 'rev-parse', 'HEAD:ops/line'));
  assert.deepEqual(v.dirty, []);
  assert.ok(harnessCheck(main).ok);
});

test('smoke claude prints writer, machine, harness version, both sha256 and the registry result', () => {
  const { main } = fixture();
  const r = run(main, '--smoke', 'claude', '--machine', 'laptop');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout.trim(), /^writer=claude machine=laptop harness=factory=\w+ \.claude\/skills=\w+ ops\/line=\w+ agents\.sha256=[0-9a-f]{64} skills\.sha256=[0-9a-f]{64} registry=ok \(reg\.json: 2 keys\)$/);
});

test('smoke fails (exit 1) when AGENTS.md is missing or the registry cannot be read', () => {
  const { main } = fixture();
  assert.equal(smoke(main, 'claude', { registry: 'nope.json' }).ok, false);
  assert.match(smoke(main, 'claude', { registry: 'nope.json' }).line, /registry=FAILED/);
  fs.rmSync(path.join(main, 'AGENTS.md'));
  assert.equal(smoke(main, 'claude').ok, false);
});

test('smoke codex and opencode print n/a (run on the other machine) with no --ssh', () => {
  const { main } = fixture();
  for (const w of ['codex', 'opencode']) {
    const r = run(main, '--smoke', w);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), `writer=${w} n/a (run on the other machine)`);
  }
  assert.equal(run(main, '--smoke', 'gemini').status, 2);
});

test('folderDigest changes with one byte and ignores line endings', () => {
  const { main } = fixture();
  const dir = path.join(main, '.claude/skills');
  const a = folderDigest(dir);
  put(main, '.claude/skills/s/SKILL.md', 's\r\n');
  assert.equal(folderDigest(dir), a);
  put(main, '.claude/skills/s/SKILL.md', 't\n');
  assert.notEqual(folderDigest(dir), a);
});

test('--ref-repo reads the reference from another repository (a bare repository on another machine)', () => {
  const { base, main, clone } = fixture();
  const bare = path.join(base, 'bare.git');
  sh(base, 'clone', '-q', '--bare', main, bare);
  const codex = clone('codex');
  const r = run(codex, '--harness', '--ref-repo', bare);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  put(main, 'ops/line/o.mjs', 'o2\n'); sh(main, 'commit', '-q', '-am', 'two'); sh(bare, 'fetch', '-q', main, 'main:main');
  assert.equal(run(codex, '--harness', '--ref-repo', bare).status, 1);
});

// --generic, on two made-up projects with nothing in common: the script is the same, only the settings differ.
const SAMPLES = {
  orchard: { words: { project: ['Orchard Ledger', 'orchard'], product: ['Pippin'], database: ['orchard_main'], folder: ['Q:/trees'], machine: ['BARN-PC'], person: ['Marigold'] },
    bad: { project: 'the Orchard rules', product: 'ship Pippin today', database: 'psql -d orchard_main_2', folder: "const at = 'q:\\\\\\\\Trees\\\\\\\\x';", machine: 'run it on barn-pc.', person: "Marigold's ruling" } },
  lighthouse: { words: { project: ['lighthouse'], product: ['Beamer'], database: ['lamp_db'], folder: ['/srv/keeper'], machine: ['rock-host'], person: ['Ferdinand'] },
    bad: { project: 'LIGHTHOUSE_HOME=1', product: 'beamer', database: 'lamp_db', folder: 'cd /srv/keeper/now', machine: 'ssh rock-host', person: '(Ferdinand, Monday)' } },
};
function kit(sample, { baseline, more = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'generic-'));
  put(dir, 'factory/tools/a.mjs', '// reads the settings it is given\n');
  put(dir, '.claude/skills/s/SKILL.md', 'Build one item. Orchards, lighthouses and barns are other words.\n'.replace(/Orchards, lighthouses and barns/, 'Plain'));
  put(dir, 'factory/kit-generic.json', JSON.stringify({ schema: 'factory/kit-generic@1', words: SAMPLES[sample].words, projectFiles: [], ...(baseline && { baseline: 'factory/baseline.json' }), ...more }));
  if (baseline) put(dir, 'factory/baseline.json', JSON.stringify(baseline));
  return dir;
}
const generic = (dir, ...more) => run(dir, '--generic', ...more);

for (const [name, sample] of Object.entries(SAMPLES)) {
  test(`generic, ${name}: a clean kit passes and one bad line of each kind of word is named`, () => {
    const dir = kit(name);
    const good = generic(dir);
    assert.equal(good.status, 0, good.stdout + good.stderr);
    for (const [kind, text] of Object.entries(sample.bad)) {
      put(dir, 'factory/methods/m.md', `first line\n${text}\n`);
      const r = generic(dir);
      assert.equal(r.status, 1, `${kind}: ${r.stdout}`);
      assert.match(r.stdout, new RegExp(`^NEW    factory/methods/m\\.md:2  \\[[^\\]]*${kind}: `, 'm'), kind);
    }
  });
}

test('generic: a word inside another word is not the word, and a project file is not searched', () => {
  const dir = kit('orchard', { more: { projectFiles: ['factory/decisions/rules.json'] } });
  put(dir, 'factory/methods/m.md', 'orchards and Pippins and Marigolds are other words, and so is a porchard\n');
  put(dir, 'factory/decisions/rules.json', 'Orchard\n');
  assert.equal(generic(dir).status, 0);
});

test('generic: the baseline lists a finding once; a moved line still matches; a second one is new; a row that matches nothing is red', () => {
  const row = { file: 'factory/methods/m.md', line: 1, text: 'ask Marigold', reason: 'kept until reworded', owner: 'pm' };
  const dir = kit('orchard', { baseline: [row] });
  put(dir, 'factory/methods/m.md', 'a new first line\nask Marigold\n');
  assert.equal(generic(dir).status, 0, generic(dir).stdout);
  put(dir, 'factory/methods/m.md', 'ask Marigold\nask Marigold\n');
  assert.match(generic(dir).stdout, /^NEW    factory\/methods\/m\.md:2/m);
  put(dir, 'factory/methods/m.md', 'ask the owner\n');
  const stale = generic(dir);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /^STALE  factory\/methods\/m\.md:1/m);
});

test('generic: missing or wrong settings are refused, never passed', () => {
  const refused = (dir, pattern, ...more) => { const r = generic(dir, ...more); assert.equal(r.status, 2, r.stdout + r.stderr); assert.match(r.stdout + r.stderr, pattern); };
  const none = kit('orchard');
  refused(none, /cannot be read/, '--settings', 'factory/no-such.json');
  fs.rmSync(path.join(none, 'factory/kit-generic.json'));
  refused(none, /cannot be read/);
  const { machine, ...five } = SAMPLES.orchard.words;
  refused(kit('orchard', { more: { words: five } }), /machine/);
  refused(kit('orchard', { more: { words: { ...five, machine, project: [] } } }), /project/);
  refused(kit('orchard', { more: { baseline: 'factory/gone.json' } }), /baseline .* cannot be read/);
  refused(kit('orchard', { baseline: [{ file: 'f', line: 1, text: 't', owner: 'pm' }] }), /row 1 needs/);
  const empty = kit('orchard');
  fs.rmSync(path.join(empty, 'factory/tools'), { recursive: true });
  fs.rmSync(path.join(empty, '.claude'), { recursive: true });
  refused(empty, /nothing was checked/);
  refused(kit('orchard'), /not an option/, '--fix', 'x');
});

test('generic: --root checks another folder', () => {
  const dir = kit('lighthouse');
  put(dir, 'factory/tools/b.mjs', '// Ferdinand\n');
  assert.equal(generic(os.tmpdir(), '--root', dir).status, 1);
});

test('the reference is the project\'s "mainBranch" where it names one; a name that is not there is said, with the flag', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kitcheck-trunk-')));
  sh(base, 'init', '-q', '-b', 'trunk');
  put(base, 'factory/a.txt', 'a\n'); put(base, '.claude/skills/s/SKILL.md', 's\n'); put(base, 'AGENTS.md', 'rules\n');
  put(base, 'factory/harness.json', '{"harnessPaths":["factory",".claude/skills"]}\n');
  sh(base, 'add', '-A'); sh(base, 'commit', '-q', '-m', 'one');
  const none = run(base, '--harness');
  assert.equal(none.status, 2, none.stdout + none.stderr);
  assert.match(none.stdout + none.stderr, /no main or master to compare the harness with: name it with --ref <ref>, or set "mainBranch" in factory\/harness\.json/);
  put(base, 'factory/harness.json', '{"mainBranch":"trunk","harnessPaths":["factory",".claude/skills"]}\n');
  sh(base, 'add', '-A'); sh(base, 'commit', '-q', '-m', 'two');
  const named = run(base, '--harness');
  assert.equal(named.status, 0, named.stdout + named.stderr);
  assert.equal(named.stdout.trim().split('\n').at(-1), 'HARNESS CURRENT');
  put(base, 'factory/harness.json', '{"mainBranch":"gone","harnessPaths":["factory",".claude/skills"]}\n');
  assert.match(run(base, '--harness').stdout + run(base, '--harness').stderr, /the main branch "gone" \(the "mainBranch" setting\) is not in this repository/);
});
