// node --test init.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { install, plan, skillPlan, PLUGIN } from './init.mjs';

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-init-'));
const run = (cwd, ...args) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });

test('a fresh install writes the entry files, the skills, the methods and the tools', () => {
  const target = fresh();
  const { written, kept } = install(target);
  assert.equal(kept.length, 0);
  assert.equal(written.length, plan().length);
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'factory/tools/gate.mjs', 'factory/tools/seal.mjs', 'factory/tools/preflight.mjs', 'factory/tools/tickets.mjs', 'factory/methods/slice-tickets.md', 'factory/tools/tokens.mjs', 'factory/methods/every-step.md', 'factory/methods/throughput.md',
    'factory/council/SEATS.md', 'factory/decisions/README.md', 'work/README.md', 'work/.gitignore', '.claude/skills/council/SKILL.md', '.claude/skills/factory/references/build.md',
    '.claude/skills/project-manager/SKILL.md', '.claude/skills/coding/references/backend.md', '.claude/skills/coding/references/frontend.md',
    '.claude/skills/builder/SKILL.md', 'factory/skills/builder/SKILL.md', 'factory/skills/coding/references/deep-modules-and-ports.md', 'factory/skills/coding/references/contracts.md', 'factory/skills/coding/references/domain-glossary.md']) {
    assert.ok(fs.existsSync(path.join(target, f)), f);
  }
  assert.ok(!written.some((f) => f.endsWith('.test.mjs')), 'the kit keeps its own tests');
  // The skills fold: the council, eleven scenario skills and the factory skill, in both destinations; the steps and the layers are the factory skill's references.
  for (const dest of ['factory/skills', '.claude/skills']) {
    assert.deepEqual(fs.readdirSync(path.join(target, dest)).sort(), ['builder', 'coding', 'council', 'data-coordinator', 'design', 'factory', 'planning', 'product-manager', 'project-manager', 'review', 'testing', 'verify', 'writing-for-agents']);
    assert.deepEqual(fs.readdirSync(path.join(target, dest, 'factory/references')).sort(), ['backend', 'backend.md', 'build.md', 'business-logic.md', 'integrate.md', 'migrations.md', 'onboard', 'onboard.md', 'orchestrate.md', 'process.md', 'release.md', 'review.md', 'sealed-tests.md', 'seams.md', 'slice-tickets.md', 'spec.md']);
    assert.equal(fs.readdirSync(path.join(target, dest, 'factory/references/backend')).length, 5);
  }
});

test('every skill AGENTS.md routes to is installed', () => {
  const agents = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'core', 'AGENTS.template.md'), 'utf8');
  const routed = [...agents.matchAll(/\| `([a-z-]+)` \|$/gm)].map((m) => m[1]);
  assert.ok(routed.length >= 8);
  const installed = new Set(plan().map(([to]) => to));
  for (const name of routed) assert.ok(installed.has(`.claude/skills/${name}/SKILL.md`), `${name} is routed but not installed`);
});

test('a second install changes nothing, and an existing AGENTS.md is kept', () => {
  const target = fresh();
  fs.writeFileSync(path.join(target, 'AGENTS.md'), 'mine\n');
  const first = install(target);
  assert.deepEqual(first.kept, ['AGENTS.md']);
  assert.equal(fs.readFileSync(path.join(target, 'AGENTS.md'), 'utf8'), 'mine\n');
  const second = install(target);
  assert.equal(second.written.length, 0);
  assert.equal(second.kept.length, plan().length);
});

test('a dry run writes nothing', () => {
  const target = fresh();
  assert.equal(install(target, { dryRun: true }).written.length, plan().length);
  assert.deepEqual(fs.readdirSync(target), []);
});

test('portable and selected host installs include complete skills and their references', t => {
  for (const profile of ['light', 'harness']) {
    for (const skillsDir of ['none', '.agents/skills', 'factory/skills']) {
      const target = fresh();
      t.after(() => fs.rmSync(target, { recursive: true, force: true }));
      const result = install(target, { profile, skillsDir });
      assert.equal(new Set(result.written).size, result.written.length, 'no duplicate destinations');
      assert.ok(fs.existsSync(path.join(target, 'factory/project.md')));
      for (const relative of ['factory/SKILL.md', 'council/SKILL.md', 'factory/references/process.md', 'factory/references/orchestrate.md',
        'factory/references/onboard.md', 'factory/references/onboard/interview.md', 'factory/references/onboard/council-selection.md',
        'factory/references/seams.md', 'factory/references/integrate.md', 'factory/references/migrations.md', 'factory/references/slice-tickets.md',
        'factory/references/business-logic.md', 'factory/references/backend.md', 'factory/references/backend/data-and-consistency.md']) {
        const canonical = fs.readFileSync(path.join(target, 'factory/skills', relative));
        if (skillsDir !== 'none') assert.deepEqual(fs.readFileSync(path.join(target, skillsDir, relative)), canonical);
      }
      assert.equal(fs.existsSync(path.join(target, '.claude/skills')), false);
      const profileFile = path.join(target, 'factory/project.md');
      fs.writeFileSync(profileFile, 'recipient answers\n');
      assert.equal(install(target, { profile, skillsDir }).written.length, 0);
      assert.equal(fs.readFileSync(profileFile, 'utf8'), 'recipient answers\n');
      // Relative reference links must work from the installed folder, not just this checkout.
      for (const [destination] of plan({ profile, skillsDir }).filter(([f]) => f.startsWith('factory/skills/') && f.endsWith('.md'))) {
        const file = path.join(target, destination);
        for (const match of fs.readFileSync(file, 'utf8').matchAll(/\]\((references\/[^)]+\.md)\)/g)) {
          assert.ok(fs.existsSync(path.resolve(path.dirname(file), match[1])), `${destination} -> ${match[1]}`);
        }
      }
    }
  }
});

test('discovery destinations reject path traversal and malformed CLI options write nothing', t => {
  for (const skillsDir of ['../skills', '/skills', 'C:/skills', 'x/../skills', '.', 'x\\skills', '']) {
    assert.throws(() => skillPlan(skillsDir), /relative folder/);
  }
  const target = fresh();
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'init.mjs');
  for (const args of [['--skills-dir'], ['--skills-dir', '--dry-run'], ['--skills-dir', '../skills']]) {
    assert.equal(run(target, cli, '.', ...args).status, 2);
    assert.deepEqual(fs.readdirSync(target), []);
  }
  const r = run(target, cli, '.', '--skills-dir', 'none');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /references\/onboard\.md/);
  assert.ok(fs.existsSync(path.join(target, 'factory/skills/factory/SKILL.md')));
});

test('every file a skill or the entry file points to is installed', () => {
  const target = fresh();
  install(target);
  const texts = plan().map(([to]) => to).filter((f) => f.endsWith('.md')).map((f) => [f, fs.readFileSync(path.join(target, f), 'utf8')]);
  const missing = [];
  const lightFiles = new Set(plan().map(([f]) => f));
  const harnessOnly = new Set(plan({ profile: 'harness' }).map(([f]) => f).filter(f => !lightFiles.has(f)));
  for (const [f, text] of texts) {
    for (const m of text.matchAll(/`((?:factory|\.claude)\/[A-Za-z0-9_./-]+\.(?:md|mjs))`/g)) {
      // Portable skills also document a conditional harness path. Its actual files are checked by the harness install test.
      if (!fs.existsSync(path.join(target, m[1])) && !harnessOnly.has(m[1])) missing.push(`${f} -> ${m[1]}`);
    }
    // A path that exists only in the kit's own layout (core/, light/, harness/templates, council/) leads nowhere once installed.
    // The credits file is the kit's own licence record and names the kit's source files on purpose.
    if (f === 'factory/THIRD-PARTY.md') continue;
    for (const m of text.matchAll(/`((?:core|light|council|harness\/(?:templates|plugin))\/[A-Za-z0-9_./-]+\.(?:md|mjs|json))`/g)) missing.push(`${f} -> ${m[1]} (a kit path: name where it is installed)`);
  }
  assert.deepEqual(missing, []);
});

test('a skill names no one project: its nouns belong in that project, a method may cite it as evidence', () => {
  const target = fresh();
  install(target);
  // No real project is named in the kit. A project checks for its own nouns with KIT_NOUNS (comma separated), or with
  // `kitcheck.mjs --generic`, which reads them from its own settings.
  const MADE_UP_NOUNS = ['crumb book', 'rye pilot', 'crumb_db'];
  const nouns = [...MADE_UP_NOUNS, ...(process.env.KIT_NOUNS ?? '').split(',').filter(Boolean)];
  const noun = new RegExp(`\\b(${nouns.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i');
  const found = [];
  for (const [to] of plan().filter(([f]) => f.startsWith('factory/skills/') && f.endsWith('SKILL.md'))) {
    fs.readFileSync(path.join(target, to), 'utf8').split(/\r?\n/).forEach((line, i) => { const m = line.match(noun); if (m) found.push(`${to}:${i + 1} "${m[0]}"`); });
  }
  assert.deepEqual(found, []);
});

// The check above reads the installed skills only. This one reads every tracked file of the kit (proposals, tests and this file too),
// and runs only where the words are given: KIT_NOUNS, comma separated, set in a shell or as a CI secret, so the kit never lists them itself.
// KIT_NOUNS_SKIP names files to leave out (comma separated); LICENSE is always left out.
test('the whole kit holds no word of KIT_NOUNS', { skip: !process.env.KIT_NOUNS && 'KIT_NOUNS is not set: nothing to look for' }, () => {
  const kitRoot = path.dirname(fileURLToPath(import.meta.url));
  const list = (v) => (v ?? '').split(',').map((w) => w.trim()).filter(Boolean);
  const words = list(process.env.KIT_NOUNS);
  const skip = new Set(['LICENSE', ...list(process.env.KIT_NOUNS_SKIP)]);
  const rx = new RegExp(`(?<![\\p{L}\\p{N}])(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
  const tracked = spawnSync('git', ['-C', kitRoot, 'ls-files', '-z'], { encoding: 'utf8' });
  assert.equal(tracked.status, 0, 'the kit is read through git: run this in a git checkout');
  const found = [];
  for (const f of tracked.stdout.split('\0').filter((x) => x && !skip.has(x))) {
    const buf = fs.readFileSync(path.join(kitRoot, f));
    if (buf.subarray(0, 8000).includes(0)) continue;
    buf.toString('utf8').split(/\r?\n/).forEach((line, i) => { const m = line.match(rx); if (m) found.push(`${f}:${i + 1} "${m[0]}"`); });
  }
  assert.deepEqual(found, []);
});

test('the installed tools walk one work item from the unfilled form to done', () => {
  const target = fresh();
  install(target);
  const item = path.join(target, 'work', '01-sign-in');
  fs.mkdirSync(item, { recursive: true });
  fs.copyFileSync(path.join(target, 'factory', 'item.md'), path.join(item, 'item.md'));
  const gate = (...a) => run(target, 'factory/tools/gate.mjs', 'work/01-sign-in', ...a);
  let r = gate('--can-start', 'tests');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no criteria/);

  const fill = (review, release) => fs.writeFileSync(path.join(item, 'item.md'),
    `# Sign in\n\n## Criteria\n\n- A member signs in with her email\n\n## Seal\n\n## Review\n\n${review}\n\n## Release\n\n${release}\n`);
  fill('<!-- empty -->', '<!-- empty -->');
  // A new install builds in layers: the build first, then the sealed tests.
  assert.equal(fs.readFileSync(path.join(target, 'factory', 'build-order'), 'utf8').trim(), 'layered');
  assert.match(gate().stdout, /next: build/);
  assert.match(gate('--can-start', 'build').stdout, /build may start/);
  assert.equal(gate('--can-start', 'tests').status, 1);
  assert.equal(gate('--can-start', 'review').status, 1);
  fs.writeFileSync(path.join(item, '3-build.md'), 'built\n');
  assert.match(gate().stdout, /next: tests/);
  assert.match(gate('--can-start', 'tests').stdout, /tests may start/);

  fs.mkdirSync(path.join(target, 'tests', 'sealed'), { recursive: true });
  fs.writeFileSync(path.join(target, 'tests', 'sealed', 'sign-in.test.js'), 'assert(signIn())\n');
  assert.match(run(target, 'factory/tools/seal.mjs', 'work/01-sign-in', '--command', 'node -e "process.exit(0)"', '--red', 'entry :: c :: b :: f', 'tests/sealed').stdout, /sealed 1 files/);
  // The review waits for the gate's own run of the command the seal names; a build note alone is a claim.
  r = gate('--can-start', 'review');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not proven/);
  assert.equal(gate('--can-start', 'release').status, 1);
  assert.match(gate().stdout, /next: prove/);
  assert.match(gate('--prove').stdout, /sealed: exit 0[\s\S]*proven at/);
  // A proven item still waits for the builder's real-path line.
  assert.match(gate('--can-start', 'review').stderr, /holds no line starting "Real path:"/);
  assert.match(gate().stdout, /next: build/);
  fs.writeFileSync(path.join(item, '3-build.md'), 'built\nReal path: none - no port\n');
  assert.match(gate('--can-start', 'review').stdout, /review may start/);
  assert.match(gate().stdout, /next: review/);

  fill('clear', '<!-- empty -->');
  assert.match(gate('--can-start', 'release').stdout, /release may start/);
  fill('clear', 'Version: v0.1.0');
  assert.match(gate().stdout, /next: done/);

  fs.writeFileSync(path.join(target, 'tests', 'sealed', 'sign-in.test.js'), 'assert(true)\n');
  r = run(target, 'factory/tools/seal.mjs', 'work/01-sign-in', '--check');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /changed: tests\/sealed\/sign-in\.test\.js/);
  assert.equal(gate().status, 1);
});

// The harness profile.
const guard = path.join(path.dirname(fileURLToPath(import.meta.url)), 'harness', 'plugin', 'hooks', 'guard.mjs');

test('the harness profile installs the light one and the harness, and the light profile installs no harness file', () => {
  const target = fresh();
  const { written, kept } = install(target, { profile: 'harness' });
  assert.equal(kept.length, 0);
  assert.equal(written.length, plan({ profile: 'harness' }).length);
  for (const f of ['AGENTS.md', 'factory/tools/gate.mjs', 'factory/harness.json', 'factory/harness/super-rules.md', 'factory/harness/lane-brief.md',
    'factory/harness/lane-handover.md', 'factory/harness/briefs/sealed-tests.md', 'factory/harness/briefs/build.md', 'factory/harness/briefs/review.md',
    'factory/tools/slots.mjs', 'factory/tools/guard.mjs', 'factory/tools/guard-hosts.mjs', 'factory/tools/side-by-side.mjs', 'factory/tools/throughput.mjs', 'factory/tools/waits.mjs', 'factory/tools/sources.mjs', 'factory/council/process-change.md', 'factory/methods/throughput.md', 'factory/methods/nobody-waits.md', 'factory/tools/heartbeat.mjs', 'factory/tools/claim-super.mjs', 'factory/tools/config.mjs', 'factory/tools/merge-check.mjs', 'factory/tools/merge.mjs', 'factory/tools/merge-main.mjs', 'factory/tools/package-tests.mjs', 'factory/tools/sweep.mjs', 'factory/harness/lessons.md', 'factory/records/.gitignore', '.claude/settings.json']) {
    assert.ok(fs.existsSync(path.join(target, f)), f);
  }
  assert.ok(!written.some((f) => f.endsWith('.test.mjs')));
  const cfg = JSON.parse(fs.readFileSync(path.join(target, 'factory', 'harness.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg.sources), ['product', 'design', 'architecture', 'decisions']);
  assert.deepEqual(Object.keys(cfg.hooks), ['sealedTests', 'mainBranch', 'ciThroughSlot', 'forbiddenPaths', 'largeContext', 'skillForJob']);
  assert.deepEqual(Object.keys(cfg.slots), ['ci', 'heavy', 'laneHeavy']);
  for (const k of ['mergeCheck', 'generated', 'merge', 'sweep', 'lanes']) assert.ok(cfg[k], k);
  const settings = JSON.parse(fs.readFileSync(path.join(target, '.claude', 'settings.json'), 'utf8'));
  assert.equal(settings.enabledPlugins[PLUGIN], true);
  // The shared file holds no machine's path: the kit's folder here is in the local file, which git ignores.
  assert.equal(settings.extraKnownMarketplaces, undefined);
  const kitHere = path.dirname(fileURLToPath(import.meta.url)).split(path.sep).join('/');
  assert.ok(!fs.readFileSync(path.join(target, '.claude', 'settings.json'), 'utf8').includes(kitHere));
  const local = JSON.parse(fs.readFileSync(path.join(target, '.claude', 'settings.local.json'), 'utf8'));
  assert.deepEqual(local.extraKnownMarketplaces['software-factory'].source, { source: 'directory', path: kitHere });
  assert.match(fs.readFileSync(path.join(target, '.claude', '.gitignore'), 'utf8'), /^settings\.local\.json$/m);
  assert.ok(!plan().some(([to]) => to.startsWith('factory/harness')));
});

test('a harness install never overwrites: an existing settings.json is kept, and a second install writes nothing', () => {
  const target = fresh();
  fs.mkdirSync(path.join(target, '.claude'));
  fs.writeFileSync(path.join(target, '.claude', 'settings.json'), '{"mine":true}\n');
  install(target);
  const r = run(target, path.join(path.dirname(guard), '..', '..', '..', 'init.mjs'), '.', '--profile', 'harness', '--marketplace', 'someone/factory');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /settings\.json was already there[\s\S]*"repo": "someone\/factory"/);
  assert.equal(fs.readFileSync(path.join(target, '.claude', 'settings.json'), 'utf8'), '{"mine":true}\n');
  const again = install(target, { profile: 'harness', marketplace: 'someone/factory' });
  assert.equal(again.written.length, 0);
});

test('a harness named by repository writes no local file; a second machine gets only its own local file', () => {
  const byRepo = fresh();
  install(byRepo, { profile: 'harness', marketplace: 'someone/factory' });
  assert.ok(!fs.existsSync(path.join(byRepo, '.claude', 'settings.local.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(byRepo, '.claude', 'settings.json'), 'utf8')).extraKnownMarketplaces['software-factory'].source.repo, 'someone/factory');
  const target = fresh();
  install(target, { profile: 'harness' });
  spawnSync('git', ['init', '-q'], { cwd: target });
  const ignored = spawnSync('git', ['check-ignore', '.claude/settings.local.json'], { cwd: target, encoding: 'utf8' });
  assert.equal(ignored.status, 0, 'git ignores the local settings file');
  fs.rmSync(path.join(target, '.claude', 'settings.local.json')); // what a fresh clone on another machine lacks
  assert.deepEqual(install(target, { profile: 'harness' }).written, ['.claude/settings.local.json']);
});

test('the guards are project files too: an agent other than Claude Code runs the installed copy from its own hook file', () => {
  const target = fresh();
  install(target, { profile: 'harness' });
  let r = run(target, 'factory/tools/guard-hosts.mjs', 'install', 'codex', 'cursor', 'gemini');
  assert.equal(r.status, 0, r.stderr);
  for (const f of ['.codex/hooks.json', '.cursor/hooks.json', '.gemini/settings.json']) assert.match(fs.readFileSync(path.join(target, f), 'utf8'), /factory\/tools\/guard\.mjs/, f);
  // The command Cursor's hook file holds, run as Cursor runs it: from the project's folder, the call on stdin.
  const command = JSON.parse(fs.readFileSync(path.join(target, '.cursor', 'hooks.json'), 'utf8')).hooks.preToolUse[0].command.split(' ');
  assert.equal(command[0], 'node');
  const hook = (call) => spawnSync(process.execPath, command.slice(1), { cwd: target, input: JSON.stringify(call), encoding: 'utf8' });
  r = hook({ conversation_id: 'lane-1', workspace_roots: [target], tool_name: 'Shell', tool_input: { command: 'git push origin main' } });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).permission, 'deny');
  assert.deepEqual(JSON.parse(hook({ conversation_id: 'lane-1', workspace_roots: [target], tool_name: 'Shell', tool_input: { command: 'git status' } }).stdout), { permission: 'allow' });
  // And with no hook at all.
  assert.equal(run(target, 'factory/tools/guard.mjs', 'check', '--command', 'git push origin main').status, 2);
  assert.equal(run(target, 'factory/tools/guard.mjs', 'check', '--command', 'git status').status, 0);
});

test('an unknown profile, or the kit itself as the target, is refused', () => {
  assert.throws(() => plan({ profile: 'heavy' }), /unknown profile/);
  const kit = path.dirname(path.dirname(path.dirname(path.dirname(guard))));
  assert.throws(() => install(kit, { profile: 'harness', dryRun: true }), /the kit itself/);
  assert.equal(run(fresh(), path.join(kit, 'init.mjs'), '.', '--profile', 'heavy').status, 2);
});

test('every file a harness template, agent or skill points to is installed, or is a record the super creates', () => {
  const target = fresh();
  install(target, { profile: 'harness' });
  const kit = path.dirname(path.dirname(path.dirname(path.dirname(guard))));
  const plugin = path.join(kit, 'harness', 'plugin');
  const texts = plan({ profile: 'harness' }).map(([to]) => to).filter((f) => f.endsWith('.md')).map((f) => [f, fs.readFileSync(path.join(target, f), 'utf8')]);
  for (const d of ['agents', 'skills']) {
    for (const f of fs.readdirSync(path.join(plugin, d), { recursive: true }).filter((n) => n.endsWith('.md'))) texts.push([`plugin/${d}/${f}`, fs.readFileSync(path.join(plugin, d, f), 'utf8')]);
  }
  const missing = [];
  for (const [f, text] of texts) {
    for (const m of text.matchAll(/`((?:factory|\.claude)\/[A-Za-z0-9_./-]+\.(?:md|mjs|json))`/g)) {
      if (!m[1].startsWith('factory/records/') && !fs.existsSync(path.join(target, m[1]))) missing.push(`${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('both profiles install an importable affected planner with valid fail-closed mappings and its method', t => {
  for (const profile of ['light', 'harness']) {
    const target = fresh(); t.after(() => fs.rmSync(target, { recursive: true, force: true }));
    install(target, { profile });
    assert.ok(fs.existsSync(path.join(target, 'factory/methods/affected-testing.md')));
    assert.ok(fs.existsSync(path.join(target, 'factory/tools/affected-node-reporter.mjs')));
    const registry = JSON.parse(fs.readFileSync(path.join(target, 'factory/affected.json'), 'utf8'));
    assert.deepEqual(registry, { version: 1, targets: [], contracts: [], areas: [], records: [] });
    const example = JSON.parse(fs.readFileSync(path.join(target, 'factory/affected.example.json'), 'utf8'));
    const tool = pathToFileURL(path.join(target, 'factory/tools/affected.mjs')).href;
    fs.writeFileSync(path.join(target, 'probe.test.mjs'), "import test from 'node:test'; test('installed reporter discovers a real test', () => {});\n");
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', 'const m = await import(process.argv[1]); m.validateRegistry(JSON.parse(process.argv[2])); m.validateRegistry(JSON.parse(process.argv[3])); const r = m.nodeResult(m.runNode(process.cwd(), { file: "probe.test.mjs" }), process.argv[4]); if (r.status !== "passed" || r.total !== 1) throw new Error(JSON.stringify(r)); console.log(m.SCOPE)', tool, JSON.stringify(registry), JSON.stringify(example), path.join(target, 'probe.test.mjs')], { cwd: target, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /affected-only; full\/E2E not run/);
    assert.equal(run(target, 'factory/tools/affected.mjs', 'plan').status, 1);
  }
});

test('a profile upgrade preserves project-owned affected mappings and tools byte for byte', t => {
  const target = fresh(); t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  install(target);
  const owned = ['factory/affected.json', 'factory/affected.example.json', 'factory/tools/affected.mjs', 'factory/tools/affected-node-reporter.mjs', 'factory/methods/affected-testing.md'];
  for (const file of owned) fs.writeFileSync(path.join(target, file), `project owns ${file}\n`);
  const result = install(target, { profile: 'harness' });
  for (const file of owned) {
    assert.ok(result.kept.includes(file), file);
    assert.equal(fs.readFileSync(path.join(target, file), 'utf8'), `project owns ${file}\n`);
  }
  assert.equal(install(target, { profile: 'harness' }).written.length, 0);
});

test('installed, the harness guard refuses an edit to a test the installed seal sealed', () => {
  const target = fresh();
  install(target, { profile: 'harness' });
  const item = path.join(target, 'work', 'lane-a', '01-sign-in');
  fs.mkdirSync(item, { recursive: true });
  fs.mkdirSync(path.join(target, 'tests', 'sealed'), { recursive: true });
  fs.writeFileSync(path.join(target, 'tests', 'sealed', 'sign-in.test.js'), 'assert(signIn())\n');
  assert.equal(run(target, 'factory/tools/seal.mjs', 'work/lane-a/01-sign-in', 'tests/sealed').status, 0);
  const hook = (tool_input) => spawnSync(process.execPath, [guard, 'pre'], { input: JSON.stringify({ tool_name: 'Edit', tool_input, cwd: target, session_id: 's' }), encoding: 'utf8' }).stdout;
  assert.match(hook({ file_path: 'tests/sealed/sign-in.test.js' }), /"permissionDecision":"deny"/);
  assert.match(hook({ file_path: 'tests/sealed/new.test.js' }), /"permissionDecision":"deny"/, 'a new file in a sealed folder');
  assert.equal(hook({ file_path: 'src/sign-in.js' }), '');
});

test('installed, the merge tools import what they need from factory/tools and print their usage', () => {
  const target = fresh();
  install(target, { profile: 'harness' });
  for (const [tool, code] of [['merge.mjs', 2], ['package-tests.mjs', 2], ['sweep.mjs', 0]]) {
    const r = run(target, `factory/tools/${tool}`);
    assert.equal(r.status, code, `${tool}: ${r.stderr}`);
    assert.match(r.stderr, /usage: node factory\/tools\//, tool);
  }
});

test('installed, verify reads factory/line.json through the installed schema checker, and refuses the unfilled template', () => {
  const kit = path.dirname(fileURLToPath(import.meta.url));
  const target = fresh();
  install(target);
  for (const f of ['factory/line.json', 'factory/schemas/validate.mjs', 'factory/schemas/line.v1.schema.json', 'factory/tools/verify.mjs', 'factory/tools/verify-rules.mjs', 'factory/tools/verify-causes.mjs', 'factory/skills/verify/SKILL.md']) assert.ok(fs.existsSync(path.join(target, f)), f);
  let r = run(target, 'factory/tools/line.mjs', target);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /criterion\.id: still a placeholder/);
  r = run(target, 'factory/tools/verify.mjs', 'verdict', 'calc-1');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /factory[\\/]line\.json does not hold/);
  fs.copyFileSync(path.join(kit, 'trials/toy-line/factory/line.json'), path.join(target, 'factory/line.json'));
  r = run(target, 'factory/tools/line.mjs', target);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^line holds: toy/);
});

test('an install writes the review cap config from the kit and the kit commit it came from, and the new tools', () => {
  const kit = path.dirname(fileURLToPath(import.meta.url));
  const target = fresh();
  install(target);
  assert.equal(fs.readFileSync(path.join(target, 'factory/review-cap.json'), 'utf8'), fs.readFileSync(path.join(kit, 'core/review-cap.json'), 'utf8'));
  for (const tool of ['plan', 'run-agent', 'rolehook', 'reviewcap', 'kitcheck']) assert.ok(fs.existsSync(path.join(target, `factory/tools/${tool}.mjs`)), tool);
  const head = spawnSync('git', ['-C', kit, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  // The commit comes first, since the drift check reads it; the kit's release follows it.
  if (head.status === 0) assert.equal(fs.readFileSync(path.join(target, 'factory/KIT_VERSION'), 'utf8'), `${head.stdout.trim()} ${fs.readFileSync(path.join(kit, 'VERSION'), 'utf8').trim()}\n`);
  else assert.ok(!fs.existsSync(path.join(target, 'factory/KIT_VERSION')), 'outside a git checkout the kit commit is not known, so none is written');
  // A project's own copy is kept on a second install, and the installed tools import from where they are installed.
  fs.writeFileSync(path.join(target, 'factory/review-cap.json'), '{"docRoots":["manual/"],"protected":[]}\n');
  assert.ok(install(target).kept.includes('factory/review-cap.json'));
  assert.match(fs.readFileSync(path.join(target, 'factory/review-cap.json'), 'utf8'), /manual/);
  for (const tool of ['run-agent', 'reviewcap', 'kitcheck', 'rolehook']) {
    const r = run(target, path.join(target, `factory/tools/${tool}.mjs`), ...(tool === 'kitcheck' ? ['--frob', 'x'] : []));
    assert.equal(r.status, 2, `${tool}: ${r.stderr}`);
    assert.match(r.stderr, /usage|missing/i, tool);
  }
});

test('a fresh install holds the example cannot-fail cards where the testing skill says they are', () => {
  const target = fresh();
  install(target);
  const cards = JSON.parse(fs.readFileSync(path.join(target, 'factory/decisions/cannot-fail.example.json'), 'utf8')).decisions;
  assert.ok(cards.length >= 2);
  assert.match(fs.readFileSync(path.join(target, 'factory/skills/factory/references/sealed-tests.md'), 'utf8'), /factory\/decisions\/cannot-fail\.example\.json/);
});

// Releases and the upgrade.
const KIT = path.dirname(fileURLToPath(import.meta.url));

test('the kit has a release: a VERSION, and a CHANGELOG entry that says what it asks of a project', () => {
  const version = fs.readFileSync(path.join(KIT, 'VERSION'), 'utf8').trim();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const log = fs.readFileSync(path.join(KIT, 'CHANGELOG.md'), 'utf8');
  const entry = log.split(/^## /m).find((part) => part.startsWith(`${version} `) || part.startsWith(`${version}\n`));
  assert.ok(entry, `CHANGELOG.md has no "## ${version}" entry`);
  assert.match(entry, /What a project must do/);
});

/** A throwaway copy of the kit with its own git history, so an upgrade can be tried between two of its commits. */
async function kitCopy(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-kit-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(KIT, dir, { recursive: true, filter: (src) => !['.git', '.claude', 'node_modules', '.local'].includes(path.basename(src)) });
  const git = (...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git('init', '-q', '-b', 'master'); git('add', '-A'); git('commit', '-q', '-m', 'v1');
  const v1 = git('rev-parse', 'HEAD');
  const mod = await import(`${pathToFileURL(path.join(dir, 'init.mjs')).href}?copy=${path.basename(dir)}`);
  return { dir, git, v1, mod };
}
const text = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('an upgrade replaces what the project left alone, keeps what it changed, adds what is new and lists what the kit dropped', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  assert.equal(text(target, 'factory/KIT_VERSION').split(' ')[0], k.v1);
  // The project edits one kit file and leaves the rest alone. Its own profile is its own.
  fs.appendFileSync(path.join(target, 'factory/tools/seal.mjs'), '\n// changed in this project\n');
  fs.writeFileSync(path.join(target, 'factory/project.md'), '# Our profile\n');
  // The kit moves on: one tool changes, one method goes, one tool is new.
  fs.appendFileSync(path.join(k.dir, 'light/tools/gate.mjs'), '\n// the KIT, version two\n');
  fs.appendFileSync(path.join(k.dir, 'light/tools/seal.mjs'), '\n// the KIT, version two\n');
  fs.rmSync(path.join(k.dir, 'core/methods/retro.md'));
  fs.writeFileSync(path.join(k.dir, 'light/tools/newtool.mjs'), '// new in version two\n');
  fs.writeFileSync(path.join(k.dir, 'VERSION'), '9.9.9\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v2');
  const v2 = k.git('rev-parse', 'HEAD');

  // A dry run says what would happen and writes nothing.
  const dry = k.mod.upgrade(target, { dryRun: true });
  assert.deepEqual(dry.updated.filter((d) => d.startsWith('factory/tools/')), ['factory/tools/gate.mjs']);
  assert.doesNotMatch(text(target, 'factory/tools/gate.mjs'), /version two/);
  assert.equal(text(target, 'factory/KIT_VERSION').split(' ')[0], k.v1);
  assert.equal(fs.existsSync(path.join(target, 'factory/tools/newtool.mjs')), false);

  // The command line prints the same lists, and in a dry run writes nothing either.
  const cli = run(k.dir, path.join(k.dir, 'init.mjs'), target, '--upgrade', '--dry-run');
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^would upgrade to kit [0-9a-f]{8} \(9\.9\.9\), from [0-9a-f]{8}; \d+ files already current/);
  assert.match(cli.stdout, /would be updated[^\n]*\n(?: {2}[^\n]*\n)* {2}factory\/tools\/gate\.mjs/);
  assert.match(cli.stdout, /would be added[^\n]*\n {2}factory\/tools\/newtool\.mjs/);
  assert.match(cli.stdout, /kept: changed here[^\n]*\n {2}factory\/tools\/seal\.mjs/);
  assert.match(cli.stdout, /the kit once shipped a file at each of these paths[^\n]*\n {2}factory\/methods\/retro\.md/);
  assert.equal(text(target, 'factory/KIT_VERSION').split(' ')[0], k.v1);

  const r = k.mod.upgrade(target);
  assert.equal(r.from, k.v1);
  assert.equal(r.to, v2);
  assert.match(text(target, 'factory/tools/gate.mjs'), /version two/, 'an untouched file is replaced');
  assert.deepEqual(r.kept.map((x) => x.dest), ['factory/tools/seal.mjs']);
  assert.match(r.kept[0].why, new RegExp(`changed in this project since ${k.v1.slice(0, 8)}`));
  assert.ok(r.kept[0].here >= 1 && r.kept[0].kit >= 1, 'it says how far apart the two copies are');
  assert.match(text(target, 'factory/tools/seal.mjs'), /changed in this project/);
  assert.doesNotMatch(text(target, 'factory/tools/seal.mjs'), /version two/, 'a changed file is kept');
  assert.deepEqual(r.added, ['factory/tools/newtool.mjs']);
  assert.deepEqual(r.removed, ['factory/methods/retro.md']);
  assert.ok(fs.existsSync(path.join(target, 'factory/methods/retro.md')), 'a file the kit dropped is listed, never deleted');
  assert.equal(text(target, 'factory/project.md'), '# Our profile\n', 'what the project fills in is never touched');
  assert.equal(text(target, 'factory/KIT_VERSION'), `${v2} 9.9.9\n`);
  // A second upgrade finds nothing to do but the file the project keeps as its own.
  const again = k.mod.upgrade(target);
  assert.deepEqual([again.updated, again.added, again.kept.map((x) => x.dest)], [[], [], ['factory/tools/seal.mjs']]);
  assert.deepEqual(again.removed, [], 'a dropped file is reported by the upgrade that crosses its removal, once');

});

test('an upgrade keeps a project\'s layout: one that holds its skills in a host folder only gets no second copy', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  fs.rmSync(path.join(target, 'factory/skills'), { recursive: true });
  fs.appendFileSync(path.join(k.dir, 'skills/planning/SKILL.md'), '\nA line from version two.\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v2');
  const r = k.mod.upgrade(target);
  assert.equal(r.skills, '.claude/skills');
  assert.deepEqual(r.updated, ['.claude/skills/planning/SKILL.md']);
  assert.deepEqual(r.added.filter((d) => d.startsWith('factory/skills/')), []);
  assert.equal(fs.existsSync(path.join(target, 'factory/skills')), false);
  // A project with both copies has both kept in step.
  const both = fresh();
  k.mod.install(both);
  fs.appendFileSync(path.join(k.dir, 'skills/planning/SKILL.md'), 'And one from version three.\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v3');
  assert.deepEqual(k.mod.upgrade(both).updated.sort(), ['.claude/skills/planning/SKILL.md', 'factory/skills/planning/SKILL.md']);
});

test('an upgrade names a file the project fills in and does not have, and writes neither it nor one the project has', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  // A project from before the line's config: no factory/line.json. Its review cap is its own.
  fs.rmSync(path.join(target, 'factory/line.json'));
  fs.writeFileSync(path.join(target, 'factory/review-cap.json'), '{"docRoots":["handbook/"],"protected":[]}\n');
  fs.appendFileSync(path.join(k.dir, 'core/line.template.json'), '\n');
  fs.appendFileSync(path.join(k.dir, 'core/review-cap.json'), '\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v2');
  const r = k.mod.upgrade(target);
  assert.deepEqual(r.fillIn, ["factory/line.json  (the kit's core/line.template.json)"]);
  assert.equal(fs.existsSync(path.join(target, 'factory/line.json')), false);
  assert.match(text(target, 'factory/review-cap.json'), /handbook/);
  assert.ok(![...r.added, ...r.updated, ...r.kept.map((x) => x.dest)].some((d) => /line\.json|review-cap\.json/.test(d)));
});

test('with no recorded version an upgrade replaces nothing, until the commit the project came from is named', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  fs.rmSync(path.join(target, 'factory/KIT_VERSION'));
  fs.appendFileSync(path.join(k.dir, 'light/tools/gate.mjs'), '\n// the KIT, version two\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v2');
  const blind = k.mod.upgrade(target);
  assert.equal(blind.from, '');
  assert.deepEqual(blind.updated, []);
  // Nothing was compared, and a file differs: recording this kit as the project's version would be false.
  assert.equal(blind.versionWritten, false);
  assert.equal(fs.existsSync(path.join(target, 'factory/KIT_VERSION')), false);
  assert.doesNotMatch(text(target, 'factory/tools/gate.mjs'), /version two/);
  assert.ok(blind.kept.some((x) => x.dest === 'factory/tools/gate.mjs' && /no kit commit to compare with/.test(x.why)));
  const cli = run(k.dir, path.join(k.dir, 'init.mjs'), target, '--upgrade', '--dry-run');
  assert.match(cli.stdout, /from no recorded commit/);
  assert.match(cli.stdout, /Nothing was replaced/);
  assert.match(cli.stdout, /factory\/KIT_VERSION would not be written: the project's files are not known to equal this kit/);
  const named = k.mod.upgrade(target, { from: k.v1 });
  assert.ok(named.updated.includes('factory/tools/gate.mjs'));
  assert.match(text(target, 'factory/tools/gate.mjs'), /version two/);
  assert.throws(() => k.mod.upgrade(target, { from: '0123456789abcdef0123456789abcdef01234567' }), /is not a commit in the kit checkout/);
  assert.throws(() => k.mod.upgrade(fresh()), /install the kit first/);
  assert.equal(run(k.dir, path.join(k.dir, 'init.mjs'), target, '--upgrade', '--from').status, 2);
});

test('an upgrade never writes through a link or over a folder, never installs an uncommitted kit edit, and never goes backwards', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  const outside = fs.realpathSync(fresh());
  const kitGate = text(k.dir, 'light/tools/gate.mjs');
  // gate.mjs in the project is a link to a file outside it, holding exactly the old kit's text; a folder stands where a tool should be.
  let linked = true;
  fs.writeFileSync(path.join(outside, 'gate.mjs'), kitGate);
  fs.rmSync(path.join(target, 'factory/tools/gate.mjs'));
  try { fs.symlinkSync(path.join(outside, 'gate.mjs'), path.join(target, 'factory/tools/gate.mjs')); } catch { linked = false; fs.writeFileSync(path.join(target, 'factory/tools/gate.mjs'), kitGate); }
  fs.rmSync(path.join(target, 'factory/tools/seal.mjs'));
  fs.mkdirSync(path.join(target, 'factory/tools/seal.mjs'));
  fs.appendFileSync(path.join(k.dir, 'light/tools/gate.mjs'), '\n// the kit, version two\n');
  fs.appendFileSync(path.join(k.dir, 'light/tools/seal.mjs'), '\n// the kit, version two\n');
  fs.appendFileSync(path.join(k.dir, 'light/tools/plan.mjs'), '\n// the kit, version two\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v2');
  const v2 = k.git('rev-parse', 'HEAD');
  // An edit in the kit's working folder that was never committed is not part of the version being installed.
  fs.appendFileSync(path.join(k.dir, 'light/tools/plan.mjs'), '\n// DIRTY, never committed\n');
  const r = k.mod.upgrade(target);
  const kept = Object.fromEntries(r.kept.map((x) => [x.dest, x.why]));
  assert.match(kept['factory/tools/seal.mjs'], /not a regular file/);
  assert.ok(fs.statSync(path.join(target, 'factory/tools/seal.mjs')).isDirectory());
  if (linked) {
    assert.match(kept['factory/tools/gate.mjs'], /a link: not followed/);
    assert.equal(text(outside, 'gate.mjs'), kitGate, 'the file outside the project is as it was');
  }
  assert.match(text(target, 'factory/tools/plan.mjs'), /version two/);
  assert.doesNotMatch(text(target, 'factory/tools/plan.mjs'), /DIRTY/);
  assert.equal(text(target, 'factory/KIT_VERSION').split(' ')[0], v2);
  // A whole folder that is a link is not written through either.
  if (linked) {
    const other = fresh();
    k.mod.install(other);
    fs.cpSync(path.join(other, 'factory/methods'), path.join(outside, 'methods'), { recursive: true });
    fs.rmSync(path.join(other, 'factory/methods'), { recursive: true });
    fs.symlinkSync(path.join(outside, 'methods'), path.join(other, 'factory/methods'));
    fs.appendFileSync(path.join(k.dir, 'core/methods/review.md'), '\nA line from version three.\n');
    k.git('add', '-A'); k.git('commit', '-q', '-m', 'v3');
    const viaLink = k.mod.upgrade(other, { from: v2 });
    assert.ok(viaLink.kept.some((x) => x.dest === 'factory/methods/review.md' && /a link: not followed/.test(x.why)));
    assert.doesNotMatch(text(outside, 'methods/review.md'), /version three/);
  }
  // A second hard link to a file outside the project is another name for it: it is not written either.
  const hard = fresh();
  k.mod.install(hard);
  const before = text(hard, 'factory/tools/criteria.mjs');
  let hardLinked = true;
  try { fs.linkSync(path.join(hard, 'factory/tools/criteria.mjs'), path.join(outside, 'criteria.mjs')); } catch { hardLinked = false; }
  fs.appendFileSync(path.join(k.dir, 'light/tools/criteria.mjs'), '\n// the kit, one more version\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'one more');
  const viaHard = k.mod.upgrade(hard);
  if (hardLinked) {
    assert.ok(viaHard.kept.some((x) => x.dest === 'factory/tools/criteria.mjs' && /another hard link/.test(x.why)));
    assert.equal(text(outside, 'criteria.mjs'), before);
  }
  // The version file itself reached through a link is not written, and the reason given is that one.
  const vlink = fresh();
  k.mod.install(vlink);
  fs.writeFileSync(path.join(outside, 'version'), 'ORIG\n');
  fs.rmSync(path.join(vlink, 'factory/KIT_VERSION'));
  let vLinked = true;
  try { fs.symlinkSync(path.join(outside, 'version'), path.join(vlink, 'factory/KIT_VERSION')); } catch { vLinked = false; }
  if (vLinked) {
    const rv = k.mod.upgrade(vlink, { from: k.v1 });
    assert.equal(rv.versionWritten, false);
    assert.match(rv.versionWhy, /factory\/KIT_VERSION is a link/);
    assert.equal(text(outside, 'version'), 'ORIG\n');
  }
  // The kit checkout goes back to version one while the project is at version two: that is no upgrade.
  k.git('checkout', '-q', '--', '.'); k.git('checkout', '-q', k.v1);
  const older = await import(`${pathToFileURL(path.join(k.dir, 'init.mjs')).href}?older=${path.basename(k.dir)}`);
  assert.throws(() => older.upgrade(target), /is not behind this kit's HEAD/);
  assert.match(text(target, 'factory/tools/plan.mjs'), /version two/, 'and nothing was put back');
});

test('told the skills have no host folder while one exists, an upgrade leaves the skills alone; with none at all it adds the portable copy', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  fs.rmSync(path.join(target, 'factory/skills'), { recursive: true });
  const r = k.mod.upgrade(target, { skillsDir: 'none' });
  assert.match(r.skills, /no folder this upgrade manages/);
  assert.deepEqual(r.added.filter((d) => d.includes('skills/')), []);
  assert.equal(fs.existsSync(path.join(target, 'factory/skills')), false);
  const bare = fresh();
  k.mod.install(bare, { skillsDir: 'none' });
  fs.rmSync(path.join(bare, 'factory/skills'), { recursive: true });
  assert.ok(k.mod.upgrade(bare).added.includes('factory/skills/planning/SKILL.md'));
  // A light project is told when the kit drops one of the five supervision scripts it installs under factory/tools.
  fs.rmSync(path.join(k.dir, 'harness/plugin/scripts/handoffs.mjs'));
  fs.rmSync(path.join(k.dir, 'harness/plugin/scripts/handoffs.test.mjs'));
  const init = text(k.dir, 'init.mjs').replace("'config', 'handoffs', 'project-heartbeat'", "'config', 'project-heartbeat'");
  fs.writeFileSync(path.join(k.dir, 'init.mjs'), init);
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'the kit drops a script');
  const dropped = await import(`${pathToFileURL(path.join(k.dir, 'init.mjs')).href}?dropped=${path.basename(k.dir)}`);
  assert.deepEqual(dropped.upgrade(bare).removed, ['factory/tools/handoffs.mjs']);
});

test('the kit\'s own copy of the drift check runs against the kit: the installer imports no tool, so there is no cycle', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  const r = spawnSync(process.execPath, [path.join(k.dir, 'light/tools/kitcheck.mjs'), '--kit', k.dir, '--ref', 'master'], { cwd: target, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /kit files current with kit master/);
  assert.doesNotMatch(text(KIT, 'init.mjs'), /^import .* from '\.\/light\/tools\//m);
});

test('the profile asks what applies, the entry file says a rule follows its setting, and CI names three systems', () => {
  const profile = text(KIT, 'core/project.template.md');
  assert.match(profile, /^## What applies here$/m);
  for (const q of ['Several lanes working at once:', 'A database, or any stored data with migrations:', 'Releases to users']) assert.ok(profile.includes(`- ${q}`), q);
  assert.match(text(KIT, 'core/AGENTS.template.md'), /A rule that names a setting applies only where that setting is on/);
  const ci = text(KIT, '.github/workflows/test.yml');
  for (const os of ['ubuntu-latest', 'macos-latest', 'windows-latest']) assert.ok(ci.includes(os), os);
  assert.match(ci, /pull_request/);
});

// Every method says how far it has been tried.

const STATE = /^State: (?:proposed, not yet run, review by (\d{4}-\d{2}-\d{2})|trial on one project since \d{4}-\d{2}-\d{2}, review by (\d{4}-\d{2}-\d{2})|proven on one project|proven on two projects)(?=$|[ .;(])/;
/** What is wrong with the methods' state lines on a given day; [] when each has one and none is past its review date. */
function methodStateProblems(methods, today) {
  const out = [];
  for (const [name, body] of methods) {
    const line = body.split(/\r?\n/).slice(0, 4).find((l) => l.startsWith('State:'));
    if (!line) { out.push(`${name}: no "State:" line under its title`); continue; }
    const m = line.match(STATE);
    if (!m) { out.push(`${name}: "${line}" is not one of: proposed, not yet run, review by <date>; trial on one project since <date>, review by <date>; proven on one project; proven on two projects`); continue; }
    const due = m[1] ?? m[2];
    if (due && due < today) out.push(`${name}: its review was due ${due}. Say what it showed and re-date it, promote it, or remove it`);
  }
  return out;
}

test('a method with no state, a state that is none of the four, and a proposal or trial past its review date are each refused', () => {
  const p = (state) => methodStateProblems([['x.md', `# X\n\n${state}\n\nText.\n`]], '2026-12-08');
  assert.deepEqual(p('State: proven on one project (in use since November)'), []);
  assert.deepEqual(p('State: proven on two projects'), []);
  assert.deepEqual(p('State: trial on one project since 2026-12-07, review by 2026-12-22'), []);
  assert.deepEqual(p('State: proposed, not yet run, review by 2026-12-08'), [], 'due today is not yet past');
  assert.match(p('For the orchestrator.')[0], /no "State:" line/);
  assert.match(p('State: works fine')[0], /is not one of/);
  assert.match(p('State: proven on three projects')[0], /is not one of/);
  assert.match(p('State: trial on one project since 2026-11-01, review by 2026-12-07')[0], /its review was due 2026-12-07/);
  assert.match(p('State: proposed, not yet run, review by 2026-12-01')[0], /its review was due 2026-12-01/);
});

test('every method the kit ships says its state, and none is past its review date', () => {
  const dir = path.join(KIT, 'core', 'methods');
  const methods = fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n !== 'README.md').map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]);
  assert.ok(methods.length >= 30);
  assert.deepEqual(methodStateProblems(methods, new Date().toISOString().slice(0, 10)), []);
});

test('a light project that keeps a few settings in factory/harness.json is upgraded as light; --profile harness says otherwise', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('no git on this machine');
  const k = await kitCopy(t);
  const target = fresh();
  k.mod.install(target);
  fs.writeFileSync(path.join(target, 'factory/harness.json'), '{"mainBranch":"trunk"}\n');
  fs.appendFileSync(path.join(k.dir, 'light/tools/gate.mjs'), '\n// the KIT, version two\n');
  k.git('add', '-A'); k.git('commit', '-q', '-m', 'v2');
  const r = k.mod.upgrade(target);
  assert.equal(r.profile, 'light');
  assert.equal(r.settingsOnly, true);
  assert.ok(r.updated.includes('factory/tools/gate.mjs'));
  assert.ok(!fs.existsSync(path.join(target, 'factory/harness')), 'no harness folder was added');
  assert.ok(!fs.existsSync(path.join(target, 'factory/tools/slots.mjs')), 'no harness tool was added');
  assert.equal(text(target, 'factory/harness.json'), '{"mainBranch":"trunk"}\n');
  const asked = k.mod.upgrade(target, { profile: 'harness', dryRun: true });
  assert.equal(asked.profile, 'harness');
  assert.ok(asked.added.includes('factory/tools/slots.mjs'));
  const full = fresh();
  k.mod.install(full, { profile: 'harness' });
  const h = k.mod.upgrade(full, { dryRun: true });
  assert.equal(h.profile, 'harness');
  assert.equal(h.settingsOnly, false);
});
