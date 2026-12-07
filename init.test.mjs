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
  // The skills fold: ten skills and the council, in both destinations; the steps and the layers are the factory skill's references.
  for (const dest of ['factory/skills', '.claude/skills']) {
    assert.deepEqual(fs.readdirSync(path.join(target, dest)).sort(), ['builder', 'coding', 'council', 'factory', 'factory-onboard', 'planning', 'product-manager', 'project-manager', 'review', 'testing', 'writing-for-agents']);
    assert.deepEqual(fs.readdirSync(path.join(target, dest, 'factory/references')).sort(), ['backend', 'backend.md', 'build.md', 'business-logic.md', 'integrate.md', 'migrations.md', 'orchestrate.md', 'process.md', 'release.md', 'review.md', 'sealed-tests.md', 'seams.md', 'slice-tickets.md', 'spec.md']);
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
        'factory-onboard/references/interview.md', 'factory-onboard/references/council-selection.md',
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
  assert.match(r.stdout, /factory-onboard/);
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
  // Words from the projects the kit grew on. Add a project's own nouns here when it joins.
  const nouns = /\b(schools?|school erp|erp|tenant-a|bayan|documentintelligence|identityaccess)\b/i;
  const found = [];
  for (const [to] of plan().filter(([f]) => f.startsWith('factory/skills/') && f.endsWith('SKILL.md'))) {
    fs.readFileSync(path.join(target, to), 'utf8').split(/\r?\n/).forEach((line, i) => { const m = line.match(nouns); if (m) found.push(`${to}:${i + 1} "${m[0]}"`); });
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
    `# Sign in\n\n## Criteria\n\n- A teacher signs in with her email\n\n## Seal\n\n## Review\n\n${review}\n\n## Release\n\n${release}\n`);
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
    'factory/tools/slots.mjs', 'factory/tools/side-by-side.mjs', 'factory/tools/throughput.mjs', 'factory/tools/waits.mjs', 'factory/tools/sources.mjs', 'factory/council/process-change.md', 'factory/methods/throughput.md', 'factory/methods/nobody-waits.md', 'factory/tools/heartbeat.mjs', 'factory/tools/claim-super.mjs', 'factory/tools/config.mjs', 'factory/tools/merge-check.mjs', 'factory/tools/merge.mjs', 'factory/tools/merge-main.mjs', 'factory/tools/package-tests.mjs', 'factory/tools/sweep.mjs', 'factory/harness/lessons.md', 'factory/records/.gitignore', '.claude/settings.json']) {
    assert.ok(fs.existsSync(path.join(target, f)), f);
  }
  assert.ok(!written.some((f) => f.endsWith('.test.mjs')));
  const cfg = JSON.parse(fs.readFileSync(path.join(target, 'factory', 'harness.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg.sources), ['product', 'design', 'architecture', 'decisions']);
  assert.deepEqual(Object.keys(cfg.hooks), ['sealedTests', 'mainBranch', 'ciThroughSlot', 'forbiddenPaths', 'largeContext']);
  assert.deepEqual(Object.keys(cfg.slots), ['ci', 'heavy', 'laneHeavy']);
  for (const k of ['mergeCheck', 'generated', 'merge', 'sweep', 'lanes']) assert.ok(cfg[k], k);
  const settings = JSON.parse(fs.readFileSync(path.join(target, '.claude', 'settings.json'), 'utf8'));
  assert.equal(settings.enabledPlugins[PLUGIN], true);
  assert.equal(settings.extraKnownMarketplaces['software-factory'].source.source, 'directory');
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
  const again = install(target, { profile: 'harness' });
  assert.equal(again.written.length, 0);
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

test('an install writes the review cap config from the kit and the kit commit it came from, and the new tools', () => {
  const kit = path.dirname(fileURLToPath(import.meta.url));
  const target = fresh();
  install(target);
  assert.equal(fs.readFileSync(path.join(target, 'factory/review-cap.json'), 'utf8'), fs.readFileSync(path.join(kit, 'core/review-cap.json'), 'utf8'));
  for (const tool of ['plan', 'run-agent', 'rolehook', 'reviewcap', 'kitcheck']) assert.ok(fs.existsSync(path.join(target, `factory/tools/${tool}.mjs`)), tool);
  const head = spawnSync('git', ['-C', kit, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (head.status === 0) assert.equal(fs.readFileSync(path.join(target, 'factory/KIT_VERSION'), 'utf8'), `${head.stdout.trim()}\n`);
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
