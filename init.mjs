// Install the software factory into a project. It never overwrites a file that is already there.
//   node init.mjs <project folder>            install the light profile
//   node init.mjs <project folder> --dry-run  print what it would write
//   node init.mjs <project folder> --profile harness [--marketplace <owner/repo>]
//       the light profile plus the harness: factory/harness.json, factory/harness/ (the super's rules, the lane brief and
//       handover, the step briefs, the lessons), the slot, side-by-side, heartbeat, claim, merge-check, merge, merge-main,
//       package-tests and sweep scripts, factory/records/, and .claude/settings.json
//       naming the factory-harness plugin (only if absent; otherwise it prints what to add)
// What it writes: AGENTS.md and CLAUDE.md (if absent), factory/ (methods, tools, forms, council seats, decisions),
// factory/review-cap.json (the review cap's docs roots and protected paths), factory/KIT_VERSION (the kit commit it came from),
// factory/skills/ (portable: the council, the scenario skills AGENTS.md routes to, the onboarding skill and the factory skill,
// each with its references; the factory skill's references hold the steps, the process and the layers), optional host
// copies, and work/ with a .gitignore for each item's tmp folder.
// --skills-dir <relative folder|none> chooses host copies; default .claude/skills.
//   node init.mjs <project folder> --upgrade [--dry-run] [--from <kit commit>] [--skills-dir <folder|none>]
//       take the kit as it is now into a project that already has it. A kit file is replaced only where the project's copy
//       still equals the kit's file at the commit the project came from (factory/KIT_VERSION, or --from): a file the project
//       changed is kept and listed, a file the kit no longer ships is listed, by the upgrade that crosses its removal, and never deleted, and what the project fills
//       in (AGENTS.md, the profile, the settings) is never touched. With no commit to compare with, nothing is replaced.
//       It then writes factory/KIT_VERSION: the kit's commit and its release (the VERSION file; CHANGELOG.md says what each
//       release asks of a project).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { showAll } from './light/tools/kitcheck.mjs';

const kit = path.dirname(fileURLToPath(import.meta.url));
const files = (dir) => fs.readdirSync(path.join(kit, dir), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
const tree = (dir) => fs.readdirSync(path.join(kit, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? tree(`${dir}/${e.name}`) : e.isFile() ? [`${dir}/${e.name}`] : []);
export function skillPlan(skillsDir = '.claude/skills') {
  if (typeof skillsDir !== 'string' || !skillsDir || /[\\:]/.test(skillsDir) || path.isAbsolute(skillsDir) || skillsDir.split('/').some((p) => !p || p === '.' || p === '..')) {
    throw new Error('skills directory must be a relative folder using forward slashes, or none');
  }
  const destinations = [...new Set(['factory/skills', ...(skillsDir === 'none' ? [] : [skillsDir])])];
  // The council, the factory and onboarding skills, and the scenario skills AGENTS.md routes to, each with its references.
  const skills = [
    ['council/SKILL.md', 'council/SKILL.md'],
    ...tree('light/skills').map((f) => [f.slice('light/skills/'.length), f]),
    ...tree('skills').map((f) => [f.slice('skills/'.length), f]),
  ];
  return destinations.flatMap((dest) => skills.map(([relative, from]) => [`${dest}/${relative}`, { from }]));
}
/** The kit commit this install comes from, which `factory/tools/kitcheck.mjs` compares the project's kit files with; null outside a git checkout. */
export function kitVersion() {
  const r = spawnSync('git', ['-C', kit, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 && /^[0-9a-f]{7,64}$/.test(r.stdout.trim()) ? r.stdout.trim() : null;
}
/** The kit's release, from its VERSION file; null where it has none. */
export function kitRelease() {
  const file = path.join(kit, 'VERSION');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() || null : null;
}
/** What factory/KIT_VERSION holds: the kit commit, then its release. The commit comes first: it is what the drift check reads. */
export const versionLine = (commit, release = kitRelease()) => `${commit}${release ? ` ${release}` : ''}\n`;
const WORK_README = `# work — the work items

One folder per work item, \`NN-words\`, holding \`item.md\` (the form is \`factory/item.md\`), \`seal.json\` once its tests are sealed, and one short note per step.
What is next for an item: \`node factory/tools/gate.mjs work/NN-words\`.
`;
const DECISIONS_README = `# decisions — what was decided

One file per sitting or decision, \`<date>-<words>.md\`, in a form from \`factory/council/decision.md\`. What is not written here was not decided. \`rules.json\` holds one short card per accepted decision (scope, the rule in one line, optional checks), which \`factory/tools/decisions.mjs\` reads for coders and reviewers.
`;

const RECORDS_README = `# records — what the super and the lanes keep

The forms, and who writes each: \`factory/harness/records.md\`. The super creates \`NOW.md\` and \`QUEUE.md\` at its first start.
`;
export const PLUGIN = 'factory-harness@software-factory';

/** .claude/settings.json for the harness: the kit as a marketplace, and its plugin on. */
export function harnessSettings(marketplace) {
  const source = marketplace ? { source: 'github', repo: marketplace } : { source: 'directory', path: kit.split(path.sep).join('/') };
  return `${JSON.stringify({ extraKnownMarketplaces: { 'software-factory': { source } }, enabledPlugins: { [PLUGIN]: true } }, null, 2)}\n`;
}

/** What the harness profile adds to the light one. */
export function harnessPlan({ marketplace } = {}) {
  const out = [
    ['factory/harness.json', { from: 'harness/templates/harness.json' }],
    ['factory/records/README.md', { text: RECORDS_README }],
    ['factory/records/.gitignore', { text: "# the heartbeat's own log; never committed, so a beat does not read as work moving\nheartbeat.log\n" }],
    ['.claude/settings.json', { text: harnessSettings(marketplace) }],
  ];
  for (const f of files('harness/templates').filter((n) => n.endsWith('.md'))) out.push([`factory/harness/${f}`, { from: `harness/templates/${f}` }]);
  for (const f of files('harness/templates/briefs')) out.push([`factory/harness/briefs/${f}`, { from: `harness/templates/briefs/${f}` }]);
  for (const f of files('harness/plugin/scripts').filter((n) => !n.endsWith('.test.mjs'))) out.push([`factory/tools/${f}`, { from: `harness/plugin/scripts/${f}` }]);
  return out;
}

export const PROFILES = ['light', 'harness'];

/** Every file a profile installs: [where it goes, where it comes from, or its text]. */
export function plan({ profile = 'light', marketplace, skillsDir = '.claude/skills' } = {}) {
  if (!PROFILES.includes(profile)) throw new Error(`unknown profile "${profile}": ${PROFILES.join(' or ')}`);
  const out = [
    ['AGENTS.md', { from: 'core/AGENTS.template.md' }],
    ['CLAUDE.md', { from: 'core/CLAUDE.template.md' }],
    ['factory/build-order', { text: 'layered\n' }],
    ['factory/journeys.json', { text: '{\n  "requiredDenials": [],\n  "known": {},\n  "release": []\n}\n' }],
    ['factory/branches.json', { text: '{}\n' }],
    ['factory/process.json', { from: 'core/process.template.json' }],
    ['factory/brief.md', { from: 'core/brief.template.md' }],
    ['factory/item.md', { from: 'core/item.template.md' }],
    ['factory/project.md', { from: 'core/project.template.md' }],
    ['factory/THIRD-PARTY.md', { from: 'THIRD-PARTY.md' }],
    ['factory/LICENSE', { from: 'LICENSE' }],
    ['factory/token-economy.md', { from: 'core/token-economy.md' }],
    ['factory/affected.json', { from: 'core/affected.template.json' }],
    ['factory/affected.example.json', { from: 'core/affected.example.json' }],
    ['factory/decisions/cannot-fail.example.json', { from: 'core/cannot-fail.example.json' }],
    ['factory/review-cap.json', { from: 'core/review-cap.json' }],
    ['factory/council/SEATS.md', { from: 'council/SEATS.template.md' }],
    ['factory/council/decision.md', { from: 'council/decision.template.md' }],
    ['factory/council/process-change.md', { from: 'council/process-change.template.md' }],
    ['factory/decisions/README.md', { text: DECISIONS_README }],
    ['factory/decisions/rules.json', { text: '{\n  "decisions": []\n}\n' }],
    ['work/README.md', { text: WORK_README }],
    ['work/.gitignore', { text: '# long output a step sends to a file; never committed\n*/tmp/\n' }],
  ];
  for (const f of files('core/methods')) out.push([`factory/methods/${f}`, { from: `core/methods/${f}` }]);
  for (const f of files('council/seats')) out.push([`factory/council/seats/${f}`, { from: `council/seats/${f}` }]);
  for (const f of files('light/tools').filter((n) => !n.endsWith('.test.mjs'))) out.push([`factory/tools/${f}`, { from: `light/tools/${f}` }]);
  out.push(...skillPlan(skillsDir));
  const version = kitVersion();
  if (version) out.push(['factory/KIT_VERSION', { text: versionLine(version) }]);
  if (profile === 'harness') out.push(...harnessPlan({ marketplace }));
  else {
    for (const name of ['config', 'handoffs', 'project-heartbeat', 'signals', 'supervise']) {
      out.push([`factory/tools/${name}.mjs`, { from: `harness/plugin/scripts/${name}.mjs` }]);
    }
  }
  return out;
}

/** Write the plan into the target; a file already there is kept and reported. */
export function install(target, { dryRun = false, profile, marketplace, skillsDir } = {}) {
  if (path.resolve(target) === kit) throw new Error('that is the kit itself: name your project folder');
  const written = [], kept = [];
  for (const [to, src] of plan({ profile, marketplace, skillsDir })) {
    const dest = path.join(target, to);
    if (fs.existsSync(dest)) { kept.push(to); continue; }
    written.push(to);
    if (dryRun) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, src.text ?? fs.readFileSync(path.join(kit, src.from)));
  }
  return { written, kept };
}

// What the installer writes from a template for the project to fill in or own: an upgrade never touches these.
const PROJECT_OWNED = new Set(['AGENTS.md', 'CLAUDE.md', 'factory/project.md', 'factory/affected.json', 'factory/process.json', 'factory/council/SEATS.md',
  'factory/review-cap.json', 'factory/harness.json', '.claude/settings.json']);
const norm = (buf) => (buf && !buf.subarray(0, 8000).includes(0) ? Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n')) : buf);
const same = (a, b) => Boolean(a && b) && Buffer.compare(norm(a), norm(b)) === 0;
const kitGit = (...args) => { const r = spawnSync('git', ['-C', kit, ...args], { encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout ?? '').trim() }; };
/** Lines the project's copy has that the kit's does not, and the other way round: enough to say how far apart they are. */
function apart(mine, theirs) {
  const count = (buf) => { const m = new Map(); for (const l of norm(buf).toString('utf8').split('\n')) m.set(l, (m.get(l) ?? 0) + 1); return m; };
  const a = count(mine), b = count(theirs);
  const over = (x, y) => [...x].reduce((n, [l, c]) => n + Math.max(0, c - (y.get(l) ?? 0)), 0);
  return { here: over(a, b), kit: over(b, a) };
}
/** Where a kit source file was installed, for the files an older kit shipped: used to find what the kit has since removed. */
function oldDests(from, profile, skillsDir) {
  const hosts = ['factory/skills', ...(skillsDir === 'none' ? [] : [skillsDir])];
  const under = (prefix) => (from.startsWith(prefix) ? from.slice(prefix.length) : null);
  let rest;
  if ((rest = under('core/methods/')) && !rest.includes('/')) return [`factory/methods/${rest}`];
  if ((rest = under('light/tools/')) && !rest.includes('/') && !rest.endsWith('.test.mjs')) return [`factory/tools/${rest}`];
  if ((rest = under('light/skills/')) || (rest = under('skills/'))) return hosts.map((h) => `${h}/${rest}`);
  if (from === 'council/SKILL.md') return hosts.map((h) => `${h}/council/SKILL.md`);
  if ((rest = under('council/seats/')) && !rest.includes('/')) return [`factory/council/seats/${rest}`];
  if (profile === 'harness') {
    if ((rest = under('harness/templates/briefs/'))) return [`factory/harness/briefs/${rest}`];
    if ((rest = under('harness/templates/')) && !rest.includes('/') && rest.endsWith('.md')) return [`factory/harness/${rest}`];
    if ((rest = under('harness/plugin/scripts/')) && !rest.includes('/') && !rest.endsWith('.test.mjs')) return [`factory/tools/${rest}`];
  }
  return [];
}

/**
 * Take the kit as it is now into a project that already has it. Returns what it did, by destination:
 * { from, to, release, added, updated, current, kept: [{ dest, why, here, kit }], removed }.
 */
export function upgrade(target, { dryRun = false, from, skillsDir } = {}) {
  const root = path.resolve(target);
  if (root === kit) throw new Error('that is the kit itself: name your project folder');
  if (!fs.existsSync(path.join(root, 'factory'))) throw new Error('no factory/ folder there: install the kit first (node init.mjs <project folder>)');
  const head = kitVersion();
  if (!head) throw new Error('the kit folder is not a git checkout: an upgrade compares with the kit\'s own history');
  const vFile = path.join(root, 'factory', 'KIT_VERSION');
  const recorded = fs.existsSync(vFile) ? fs.readFileSync(vFile, 'utf8').trim().split(/\s+/)[0] : '';
  const named = from ?? recorded;
  let old = '';
  if (named) {
    const r = kitGit('rev-parse', '--verify', '-q', `${named}^{commit}`);
    if (!r.ok) throw new Error(`${named} is not a commit in the kit checkout: fetch the kit, or name the commit the project came from with --from`);
    old = r.out;
  }
  const profile = fs.existsSync(path.join(root, 'factory', 'harness.json')) ? 'harness' : 'light';
  const hosts = skillsDir ?? (fs.existsSync(path.join(root, '.claude', 'skills')) ? '.claude/skills' : 'none');
  // A project that keeps its skills in one place (a host folder, and no factory/skills) keeps that layout: no second copy is added.
  const oneCopy = hosts !== 'none' && !fs.existsSync(path.join(root, 'factory', 'skills'));
  const entries = plan({ profile, skillsDir: hosts }).filter(([dest, src]) => src.from && !PROJECT_OWNED.has(dest) && !(oneCopy && dest.startsWith('factory/skills/')));
  const atOld = old ? showAll(kit, old, [...new Set(entries.map(([, src]) => src.from))]) : {};
  const r = { from: old, to: head, release: kitRelease(), skills: oneCopy ? hosts : `factory/skills${hosts === 'none' ? '' : ` and ${hosts}`}`, added: [], updated: [], current: [], kept: [], removed: [] };
  const put = (dest, content) => { if (dryRun) return; fs.mkdirSync(path.dirname(path.join(root, dest)), { recursive: true }); fs.writeFileSync(path.join(root, dest), content); };
  for (const [dest, src] of entries) {
    const now = fs.readFileSync(path.join(kit, src.from));
    const file = path.join(root, dest);
    if (!fs.existsSync(file)) { r.added.push(dest); put(dest, now); continue; }
    const mine = fs.readFileSync(file);
    if (same(mine, now)) r.current.push(dest);
    else if (old && same(mine, atOld[src.from])) { r.updated.push(dest); put(dest, now); }
    else r.kept.push({ dest, why: old ? `changed in this project since ${old.slice(0, 8)}` : 'no kit commit to compare with (--from <commit>)', ...apart(mine, now) });
  }
  if (old) {
    const shipped = new Set(entries.map(([dest]) => dest));
    const before = kitGit('ls-tree', '-r', '--name-only', old).out.split('\n').filter(Boolean);
    for (const dest of new Set(before.flatMap((f) => oldDests(f, profile, hosts)))) {
      if (oneCopy && dest.startsWith('factory/skills/')) continue;
      if (!shipped.has(dest) && fs.existsSync(path.join(root, dest))) r.removed.push(dest);
    }
    r.removed.sort();
  }
  put('factory/KIT_VERSION', versionLine(head));
  return r;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const valued = ['--profile', '--marketplace', '--skills-dir', '--from'];
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const profile = opt('--profile') ?? 'light', marketplace = opt('--marketplace');
  const skillsDir = opt('--skills-dir') ?? '.claude/skills';
  const target = args.find((a, i) => !a.startsWith('--') && !valued.includes(args[i - 1]));
  const unknown = args.filter((a, i) => a.startsWith('--') && a !== '--dry-run' && a !== '--upgrade' && !valued.includes(a));
  let invalidSkills = false;
  try { skillPlan(skillsDir); } catch { invalidSkills = true; }
  const missingValue = valued.some((n) => args.includes(n) && (!opt(n) || opt(n).startsWith('--')));
  if (!target || !fs.existsSync(target) || !fs.statSync(target).isDirectory() || !PROFILES.includes(profile) || unknown.length || missingValue || invalidSkills || path.resolve(target) === kit) {
    console.error('usage: node init.mjs <project folder> [--dry-run] [--profile light|harness] [--marketplace <owner/repo>] [--skills-dir <relative folder|none>]\n       node init.mjs <project folder> --upgrade [--dry-run] [--from <kit commit>] [--skills-dir <relative folder|none>]  (not the kit itself)');
    process.exit(2);
  }
  const dryRun = args.includes('--dry-run');
  if (args.includes('--upgrade')) {
    let r;
    try { r = upgrade(path.resolve(target), { dryRun, from: opt('--from'), skillsDir: args.includes('--skills-dir') ? skillsDir : undefined }); } catch (e) { console.error(e.message); process.exit(2); }
    const did = dryRun ? 'would be ' : '';
    const list = (title, items) => { if (items.length) console.log(`${title} (${items.length}):\n  ${items.join('\n  ')}`); };
    console.log(`${dryRun ? 'would upgrade' : 'upgraded'} to kit ${r.to.slice(0, 8)}${r.release ? ` (${r.release})` : ''}, from ${r.from ? r.from.slice(0, 8) : 'no recorded commit'}; ${r.current.length} files already current; skills in ${r.skills}`);
    list(`${did}updated: the project had not changed them`, r.updated);
    list(`${did}added: the kit ships them and the project had none`, r.added);
    list('kept: changed here, so not replaced (lines only here / only in the kit)', r.kept.map((k) => `${k.dest}  ${k.why}; ${k.here} / ${k.kit}`));
    list('no longer shipped by the kit: kept, remove them yourself if unused', r.removed);
    if (!r.from) console.log('Nothing was replaced: with no kit commit to compare with, a changed file cannot be told from an old one. Name the commit the project came from: --from <commit>.');
    console.log('CHANGELOG.md in the kit says what each release asks of a project.');
    process.exit(0);
  }
  const { written, kept } = install(path.resolve(target), { dryRun, profile, marketplace, skillsDir });
  console.log(`${dryRun ? 'would write' : 'wrote'} ${written.length} files${written.length ? `:\n  ${written.join('\n  ')}` : ''}`);
  if (kept.length) console.log(`kept ${kept.length} already there, untouched:\n  ${kept.join('\n  ')}`);
  if (kept.includes('AGENTS.md')) console.log('AGENTS.md was already there: merge in the rules from core/AGENTS.template.md by hand.');
  if (!dryRun && written.length) console.log('\nNext: ask your agent to read factory/skills/factory-onboard/SKILL.md and start the interview. It captures factory/project.md, selects your council and prepares the first journey. Existing files are kept: review the kept list when upgrading.');
  if (!dryRun) console.log('At first start or takeover, the project orchestration chat registers and verifies its own heartbeat using factory/methods/project-heartbeat.md.');
  if (profile === 'harness') {
    if (kept.includes('.claude/settings.json')) console.log(`.claude/settings.json was already there: add these keys to it by hand:\n${harnessSettings(marketplace)}`);
    console.log('Harness: fill in every <...> in factory/harness.json. In Claude Code, trust the folder, run /plugin and install factory-harness from the software-factory marketplace, then start the super with /factory-harness:factory-super. Set the heartbeat by factory/harness/heartbeat.md.');
  }
}
