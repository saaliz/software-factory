// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { kitcheck, showAll, localSkills } from './kitcheck.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(here, 'kitcheck.mjs');
const sh = (cwd, ...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const write = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const tmp = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kitcheck-')));

// A small kit: an init.mjs that lists what it installs, three kit files and one template, in two commits.
const KIT_INIT = `export const plan = ({ skillsDir = '.claude/skills' } = {}) => [
  ['AGENTS.md', { from: 'core/AGENTS.template.md' }],
  ['factory/tools/plan.mjs', { from: 'light/tools/plan.mjs' }],
  ['factory/methods/review.md', { from: 'core/methods/review.md' }],
  ['factory/skills/planning/SKILL.md', { from: 'skills/planning/SKILL.md' }],
  ...(skillsDir === 'none' ? [] : [[skillsDir + '/planning/SKILL.md', { from: 'skills/planning/SKILL.md' }]]),
  ['factory/KIT_VERSION', { text: 'x\\n' }],
];\n`;
function kit() {
  const dir = tmp();
  sh(dir, 'init', '-q', '-b', 'main');
  write(dir, 'init.mjs', KIT_INIT);
  write(dir, 'core/AGENTS.template.md', 'agents v1\n');
  write(dir, 'light/tools/plan.mjs', 'plan v1\n');
  write(dir, 'core/methods/review.md', 'review v1\n');
  write(dir, 'skills/planning/SKILL.md', 'planning v1\n');
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'v1');
  const v1 = sh(dir, 'rev-parse', 'HEAD');
  write(dir, 'light/tools/plan.mjs', 'plan v2\n');
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'v2');
  return { dir, v1, v2: sh(dir, 'rev-parse', 'HEAD') };
}
/** A project synced from `version` (files as at that commit), on main with its skills committed. */
function project(version, files = {}) {
  const dir = tmp();
  sh(dir, 'init', '-q', '-b', 'main');
  const base = { 'AGENTS.md': 'my own agents file\n', 'factory/tools/plan.mjs': 'plan v1\n', 'factory/methods/review.md': 'review v1\n', 'factory/skills/planning/SKILL.md': 'planning v1\n', '.claude/skills/planning/SKILL.md': 'planning v1\n', 'factory/KIT_VERSION': `${version}\n`, ...files };
  for (const [f, t] of Object.entries(base)) if (t !== null) write(dir, f, t);
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'sync');
  return dir;
}
const cli = (cwd, ...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd, encoding: 'utf8' });

test('a project synced from the kit\'s HEAD is current, and its own AGENTS.md is never compared', async () => {
  const k = kit();
  const dir = project(k.v2, { 'factory/tools/plan.mjs': 'plan v2\n' });
  const r = await kitcheck(dir, { kit: k.dir, ref: 'main' });
  assert.deepEqual(r.problems, []);
  assert.match(r.summary, /^4 kit files current with kit /);
  const run = cli(dir, '--kit', k.dir, '--ref', 'main');
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^current: 4 kit files current with kit .*; no skill is local to this checkout/);
});

test('a file the kit has changed since KIT_VERSION is behind, a file edited in the project is local, and either is exit 1', async () => {
  const k = kit();
  const dir = project(k.v1, { 'factory/methods/review.md': 'review, edited here\n' });
  const r = await kitcheck(dir, { kit: k.dir, ref: 'main' });
  assert.deepEqual(r.problems, [
    `behind: factory/tools/plan.mjs (the kit has changed it since ${k.v1.slice(0, 8)})`,
    `local: factory/methods/review.md differs from the kit at ${k.v1.slice(0, 8)} and from main ${k.v2.slice(0, 8)}`,
  ]);
  const run = cli(dir, '--kit', k.dir, '--ref', 'main');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /behind: factory\/tools\/plan\.mjs[\s\S]*local: factory\/methods\/review\.md[\s\S]*2 thing\(s\) behind or local/);
});

test('a file already at the kit\'s HEAD is current even when KIT_VERSION is old; a kit file the project lacks is missing, a host copy it never installed is not', async () => {
  const k = kit();
  const dir = project(k.v1, { 'factory/tools/plan.mjs': 'plan v2\n', 'factory/methods/review.md': null, '.claude/skills/planning/SKILL.md': null });
  const r = await kitcheck(dir, { kit: k.dir, ref: 'main' });
  assert.deepEqual(r.problems, ['missing: factory/methods/review.md (the kit installs it)']);
});

test('no KIT_VERSION, an unknown commit and a path that is no kit are each said plainly', async () => {
  const k = kit();
  const none = project('x', { 'factory/KIT_VERSION': null });
  assert.match((await kitcheck(none, { kit: k.dir, ref: 'main' })).problems[0], /no factory\/KIT_VERSION/);
  assert.equal(cli(none).status, 1);
  const unknown = project('0123456789abcdef0123456789abcdef01234567');
  await assert.rejects(kitcheck(unknown, { kit: k.dir, ref: 'main' }), /is not a commit in the kit checkout/);
  assert.equal(cli(unknown, '--kit', k.dir, '--ref', 'main').status, 2);
  await assert.rejects(kitcheck(project(k.v1), { kit: tmp(), ref: 'main' }), /not a git repository|not a commit|is not a kit checkout|has no main/);
});

test('without a kit checkout the files are not compared, and it says so', async () => {
  const dir = project('abcdef1234567890');
  const r = await kitcheck(dir, {});
  assert.deepEqual(r.problems, []);
  assert.match(r.notes[0], /kit files were not compared: no kit checkout given/);
  const run = cli(dir);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^note: kit files were not compared[\s\S]*no skill is local to this checkout \(kit files were not compared\)/);
});

test('an untracked or modified skill in the session\'s checkout is reported against main, one line a skill', async () => {
  const dir = project('abcdef1234');
  write(dir, '.claude/skills/orchestrate/SKILL.md', 'mine\n');
  write(dir, '.claude/skills/orchestrate/references/a.md', 'mine\n');
  write(dir, '.claude/skills/planning/SKILL.md', 'planning, edited in this session\n');
  const s = localSkills(dir, '.claude/skills');
  assert.equal(s.ref, 'main');
  assert.deepEqual(s.skills, [
    { skill: 'orchestrate', untracked: 2, modified: 0, added: 0, deleted: 0 },
    { skill: 'planning', untracked: 0, modified: 1, added: 0, deleted: 0 },
  ]);
  const run = cli(dir);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /skills: \.claude\/skills\/orchestrate is local to this checkout \(2 untracked\) against main/);
  assert.match(run.stderr, /skills: \.claude\/skills\/planning is local to this checkout \(1 modified\) against main/);
  // A skill committed on a branch but not on main differs from main too; on main with a clean tree nothing is reported.
  sh(dir, 'checkout', '-q', '-b', 'feature');
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'skills on a branch');
  assert.deepEqual(localSkills(dir, '.claude/skills').skills.map((e) => [e.skill, e.added, e.modified]), [['orchestrate', 2, 0], ['planning', 0, 1]]);
  sh(dir, 'checkout', '-q', 'main');
  assert.deepEqual(localSkills(dir, '.claude/skills').skills, []);
});

test('a checkout with no git or no main branch says so instead of failing, and --main names the base', () => {
  const plain = tmp();
  assert.match(localSkills(plain, '.claude/skills').note, /not a git checkout/);
  const dir = tmp();
  sh(dir, 'init', '-q', '-b', 'trunk'); write(dir, 'a.txt', 'x\n'); sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'a');
  assert.match(localSkills(dir, '.claude/skills').note, /no main, master or origin\/HEAD/);
  write(dir, '.claude/skills/s/SKILL.md', 'x\n');
  assert.equal(localSkills(dir, '.claude/skills', 'trunk').skills[0].untracked, 1);
});

test('showAll reads many files at a commit in one go, and a file that is not there is null', () => {
  const k = kit();
  const got = showAll(k.dir, k.v1, ['light/tools/plan.mjs', 'nope.txt', 'core/methods/review.md']);
  assert.equal(got['light/tools/plan.mjs'].toString(), 'plan v1\n');
  assert.equal(got['nope.txt'], null);
  assert.equal(got['core/methods/review.md'].toString(), 'review v1\n');
});

test('the command line refuses an unknown option (exit 2)', () => {
  assert.equal(cli(tmp(), '--frob', 'x').status, 2);
  assert.equal(cli(tmp(), '--kit').status, 2);
});

test('F10: the comparison is with the kit at --ref (default origin/master), not the checkout\'s HEAD, and a note says when they differ', async () => {
  const k = kit();
  // the kit checkout sits on a feature branch with a newer plan.mjs than master
  sh(k.dir, 'checkout', '-q', '-b', 'feature');
  write(k.dir, 'light/tools/plan.mjs', 'plan v3, on a feature branch\n');
  sh(k.dir, 'add', '-A'); sh(k.dir, 'commit', '-q', '-m', 'v3');
  const v3 = sh(k.dir, 'rev-parse', 'HEAD');
  const dir = project(k.v1, { 'factory/tools/plan.mjs': 'plan v3, on a feature branch\n' });
  const r = await kitcheck(dir, { kit: k.dir, ref: 'main' });
  assert.deepEqual(r.problems, [`local: factory/tools/plan.mjs differs from the kit at ${k.v1.slice(0, 8)} and from main ${k.v2.slice(0, 8)}`], 'a file that matches the feature branch is not "current"');
  assert.match(r.summary, new RegExp(`current with kit main ${k.v2.slice(0, 8)}`));
  assert.match(r.notes[0], new RegExp(`the kit checkout is on feature at ${v3.slice(0, 8)}, not at main \\(${k.v2.slice(0, 8)}\\): the files were compared with main`));
  const run = cli(dir, '--kit', k.dir, '--ref', 'main');
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^note: the kit checkout is on feature/);
  // on master itself there is no note
  sh(k.dir, 'checkout', '-q', 'main');
  assert.deepEqual((await kitcheck(project(k.v2, { 'factory/tools/plan.mjs': 'plan v2\n' }), { kit: k.dir, ref: 'main' })).notes.filter((n) => /kit checkout is on/.test(n)), []);
  // the default ref is origin/master: a checkout that never fetched it is an error, not a guess
  await assert.rejects(kitcheck(dir, { kit: k.dir }), /has no origin\/master: fetch the kit/);
  assert.equal(cli(dir, '--kit', k.dir).status, 2);
  assert.match(cli(dir, '--kit', k.dir).stderr, /has no origin\/master/);
});

test('with no KIT_VERSION the kit files are still compared: what the project lacks is missing, what is not the kit\'s differs', async () => {
  const k = kit();
  // Synced by hand long ago: plan.mjs is the old version, review.md was edited here, and no version was ever written.
  const dir = project('x', { 'factory/KIT_VERSION': null, 'factory/methods/review.md': 'review, edited here\n', 'factory/skills/planning/SKILL.md': null });
  const r = await kitcheck(dir, { kit: k.dir, ref: 'main' });
  assert.match(r.problems[0], /no factory\/KIT_VERSION/);
  assert.ok(r.problems.some((p) => /^differs: factory\/tools\/plan\.mjs is not the kit's file at main/.test(p)), r.problems.join('\n'));
  assert.ok(r.problems.some((p) => /^differs: factory\/methods\/review\.md/.test(p)));
  assert.ok(r.problems.some((p) => /^missing: factory\/skills\/planning\/SKILL\.md/.test(p)));
  assert.match(r.summary, /1 kit files current with kit main [0-9a-f]{8}; no version recorded/);
  const run = cli(dir, '--kit', k.dir, '--ref', 'main');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /4 thing\(s\) behind or local/);
});

test('skills are compared with the project\'s own main branch, not with a remote that is behind it', () => {
  const remote = tmp();
  sh(remote, 'init', '-q', '--bare', '-b', 'main');
  const dir = project('x');
  sh(dir, 'remote', 'add', 'origin', remote); sh(dir, 'push', '-q', 'origin', 'main'); sh(dir, 'remote', 'set-head', 'origin', 'main');
  // The project's main moves on; nothing is pushed. The checkout holds exactly what main holds.
  write(dir, '.claude/skills/planning/SKILL.md', 'planning v2, agreed on main\n');
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'skills move on main');
  const s = localSkills(dir, '.claude/skills');
  assert.equal(s.ref, 'main');
  assert.deepEqual(s.skills, []);
  assert.equal(localSkills(dir, '.claude/skills', 'origin/HEAD').skills[0].modified, 1);
});
