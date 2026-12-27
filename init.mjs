// Install the software factory into a project. It never overwrites a file that is already there.
//   node init.mjs <project folder>            install the light profile
//   node init.mjs <project folder> --dry-run  print what it would write
//   node init.mjs <project folder> --profile harness [--marketplace <owner/repo>]
//       the light profile plus the harness: factory/harness.json, factory/harness/ (the super's rules, the lane brief and
//       handover, the step briefs, the lessons), the slot, side-by-side, heartbeat, claim, merge-check, merge, merge-main,
//       package-tests and sweep scripts, factory/records/, .claude/settings.json (shared) and, without --marketplace,
//       .claude/settings.local.json (this machine's kit folder, ignored by git)
//       naming the factory-harness plugin (only if absent; otherwise it prints what to add)
// What it writes: AGENTS.md and CLAUDE.md (if absent), factory/ (methods, tools, forms, council seats, decisions),
// factory/review-cap.json (the review cap's docs roots and protected paths), factory/line.json (the line's project names, which
// factory/tools/verify.mjs and the other line tools read; fill in every <...>), factory/schemas/ (the JSON schemas and their checker),
// factory/KIT_VERSION (the kit commit it came from),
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

/** .claude/settings.json for the harness, the file a team shares: the plugin on, and the kit as a marketplace only where a repository names it. */
export function harnessSettings(marketplace) {
  const market = marketplace ? { extraKnownMarketplaces: { 'software-factory': { source: { source: 'github', repo: marketplace } } } } : {};
  return `${JSON.stringify({ ...market, enabledPlugins: { [PLUGIN]: true } }, null, 2)}\n`;
}
/** .claude/settings.local.json, this machine's own file: the kit's folder here as the marketplace. A machine's path never goes in the shared file. */
export function harnessLocalSettings() {
  return `${JSON.stringify({ extraKnownMarketplaces: { 'software-factory': { source: { source: 'directory', path: kit.split(path.sep).join('/') } } } }, null, 2)}\n`;
}
export const LOCAL_SETTINGS = '.claude/settings.local.json';
const LOCAL_IGNORE = '.claude/.gitignore';
const LOCAL_IGNORE_TEXT = "# this machine's own settings (the folder of its kit checkout); never committed\nsettings.local.json\n";

export const GUARD_FILES = ['guard.mjs', 'guard-hosts.mjs'];

/** What the harness profile adds to the light one. */
export function harnessPlan({ marketplace } = {}) {
  const out = [
    ['factory/harness.json', { from: 'harness/templates/harness.json' }],
    ['factory/records/README.md', { text: RECORDS_README }],
    ['factory/records/.gitignore', { text: "# the heartbeat's own log; never committed, so a beat does not read as work moving\nheartbeat.log\n" }],
    ['.claude/settings.json', { text: harnessSettings(marketplace) }],
    ...(marketplace ? [] : [[LOCAL_SETTINGS, { text: harnessLocalSettings() }], [LOCAL_IGNORE, { text: LOCAL_IGNORE_TEXT }]]),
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
    ['factory/report.md', { from: 'core/report.template.md' }],
    ['factory/item.md', { from: 'core/item.template.md' }],
    ['factory/project.md', { from: 'core/project.template.md' }],
    ['factory/THIRD-PARTY.md', { from: 'THIRD-PARTY.md' }],
    ['factory/LICENSE', { from: 'LICENSE' }],
    ['factory/token-economy.md', { from: 'core/token-economy.md' }],
    ['factory/profile.md', { from: 'skills/project-manager/profile-template.md' }],
    ['factory/affected.json', { from: 'core/affected.template.json' }],
    ['factory/affected.example.json', { from: 'core/affected.example.json' }],
    ['factory/checks.json', { from: 'core/checks.template.json' }],
    ['factory/checks.example.json', { from: 'core/checks.example.json' }],
    ['factory/wiring.json', { from: 'core/wiring.template.json' }],
    ['factory/wiring.example.json', { from: 'core/wiring.example.json' }],
    ['factory/skill-jobs.json', { from: 'core/skill-jobs.template.json' }],
    ['factory/skill-jobs.example.json', { from: 'core/skill-jobs.example.json' }],
    ['factory/line.json', { from: 'core/line.template.json' }],
    ['factory/kit-generic.json', { from: 'core/kit-generic.template.json' }],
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
  for (const f of files('core/schemas').filter((n) => !n.endsWith('.test.mjs'))) out.push([`factory/schemas/${f}`, { from: `core/schemas/${f}` }]);
  for (const f of files('council/seats')) out.push([`factory/council/seats/${f}`, { from: `council/seats/${f}` }]);
  for (const f of files('light/tools').filter((n) => !n.endsWith('.test.mjs'))) out.push([`factory/tools/${f}`, { from: `light/tools/${f}` }]);
  // The guards as project files on both profiles: the harness's plugin runs its own copy in Claude Code; any other agent, and a
  // light-profile project that wants the skill reminder, runs this one (factory/tools/guard-hosts.mjs install <agent>).
  for (const f of GUARD_FILES) out.push([`factory/tools/${f}`, { from: `harness/plugin/hooks/${f}` }]);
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
const PROJECT_OWNED = new Set(['AGENTS.md', 'CLAUDE.md', 'factory/project.md', 'factory/affected.json', 'factory/checks.json', 'factory/wiring.json', 'factory/skill-jobs.json', 'factory/process.json', 'factory/line.json', 'factory/council/SEATS.md',
  'factory/review-cap.json', 'factory/harness.json', 'factory/kit-generic.json', '.claude/settings.json', LOCAL_SETTINGS, LOCAL_IGNORE]);
const norm = (buf) => (buf && !buf.subarray(0, 8000).includes(0) ? Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n')) : buf);
const same = (a, b) => Boolean(a && b) && Buffer.compare(norm(a), norm(b)) === 0;
const kitGit = (...args) => { const r = spawnSync('git', ['-C', kit, ...args], { encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout ?? '').trim() }; };
/** The kit's files at a commit, { path: Buffer | null }, through one git process. Kept here so the installer imports no tool. */
function filesAt(commit, paths) {
  const out = {};
  if (!paths.length) return out;
  const r = spawnSync('git', ['-C', kit, 'cat-file', '--batch'], { input: paths.map((p) => `${commit}:${p}\n`).join(''), maxBuffer: 1 << 28 });
  const buf = r.stdout ?? Buffer.alloc(0);
  let at = 0;
  for (const p of paths) {
    const nl = buf.indexOf(10, at);
    if (nl < 0) { out[p] = null; continue; }
    const m = buf.subarray(at, nl).toString('utf8').match(/^\S+ (\w+) (\d+)$/);
    if (!m) { out[p] = null; at = nl + 1; continue; }
    const size = Number(m[2]);
    out[p] = m[1] === 'blob' ? buf.subarray(nl + 1, nl + 1 + size) : null;
    at = nl + 1 + size + 1;
  }
  return out;
}
/**
 * Why a destination must not be written, or null. An upgrade writes only a regular file, or a new file, reached through
 * real folders inside the project: a link anywhere on the way could lead outside it.
 */
function unsafe(root, dest) {
  let at = root;
  const parts = dest.split('/');
  for (let i = 0; i < parts.length; i++) {
    at = path.join(at, parts[i]);
    const st = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!st) return null; // nothing there yet: it and what is under it will be made inside the project
    if (st.isSymbolicLink()) return 'a link: not followed, so nothing is written through it';
    if (i < parts.length - 1 && !st.isDirectory()) return 'a file stands where a folder is needed';
    if (i === parts.length - 1 && !st.isFile()) return 'not a regular file';
    // A second name for the same file may lie outside the project, and writing here would change it there too.
    if (i === parts.length - 1 && st.nlink > 1) return 'a file with another hard link: not written, since its other name would change too';
  }
  return null;
}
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
  if ((rest = under('core/schemas/')) && !rest.includes('/') && !rest.endsWith('.test.mjs')) return [`factory/schemas/${rest}`];
  if ((rest = under('light/skills/')) || (rest = under('skills/'))) return hosts.map((h) => `${h}/${rest}`);
  if (from === 'council/SKILL.md') return hosts.map((h) => `${h}/council/SKILL.md`);
  if ((rest = under('council/seats/')) && !rest.includes('/')) return [`factory/council/seats/${rest}`];
  const light = ['config', 'handoffs', 'project-heartbeat', 'signals', 'supervise'];
  if ((rest = under('harness/plugin/scripts/')) && light.includes(rest.replace(/\.mjs$/, '')) && rest.endsWith('.mjs')) return [`factory/tools/${rest}`];
  if ((rest = under('harness/plugin/hooks/')) && GUARD_FILES.includes(rest)) return [`factory/tools/${rest}`];
  if (profile === 'harness') {
    if ((rest = under('harness/templates/briefs/'))) return [`factory/harness/briefs/${rest}`];
    if ((rest = under('harness/templates/')) && !rest.includes('/') && rest.endsWith('.md')) return [`factory/harness/${rest}`];
    if ((rest = under('harness/plugin/scripts/')) && !rest.includes('/') && !rest.endsWith('.test.mjs')) return [`factory/tools/${rest}`];
  }
  return [];
}

/**
 * Take the kit as it is now into a project that already has it. Returns what it did, by destination:
 * { from, to, release, added, updated, current, kept: [{ dest, why, here, kit }], removed, fillIn }.
 * fillIn: the files under factory/ a project fills in from a kit template and does not have. They are named, never written:
 * an upgrade writes no file the project owns.
 */
export function upgrade(target, { dryRun = false, from, skillsDir, profile: namedProfile } = {}) {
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
  // The project must have come from a commit this kit has behind it: otherwise "upgrading" would put older files back.
  if (old && !kitGit('merge-base', '--is-ancestor', old, head).ok) {
    throw new Error(`the project came from kit commit ${old.slice(0, 8)}, which is not behind this kit's HEAD (${head.slice(0, 8)}): update the kit checkout first (git pull), or name an earlier commit with --from`);
  }
  const there = (rel) => fs.existsSync(path.join(root, rel));
  // A harness install holds both its settings and its folder of rules. The settings file alone is a light project that
  // keeps a few settings there (its main branch, its disk budget): it stays light unless --profile says otherwise.
  const settingsOnly = there('factory/harness.json') && !there('factory/harness');
  const profile = namedProfile ?? (there('factory/harness.json') && !settingsOnly ? 'harness' : 'light');
  const known = ['.claude/skills', '.agents/skills'];
  const hosts = skillsDir ?? known.find(there) ?? 'none';
  // A project keeps its skills where it keeps them. With no factory/skills and a host folder, the host folder is the one
  // copy and no second is added; told "none" while a host folder exists, the upgrade leaves skills alone altogether.
  const portable = there('factory/skills');
  const oneCopy = !portable && hosts !== 'none';
  const unmanaged = !portable && hosts === 'none' && known.some(there);
  const entries = plan({ profile, skillsDir: hosts }).filter(([dest, src]) => src.from && !PROJECT_OWNED.has(dest) && !((oneCopy || unmanaged) && dest.startsWith('factory/skills/')));
  const froms = [...new Set(entries.map(([, src]) => src.from))];
  // The new content is the kit at HEAD, the commit that is then recorded: an uncommitted edit in the kit is never installed.
  const atHead = filesAt(head, froms);
  const atOld = old ? filesAt(old, froms) : {};
  const r = { from: old, to: head, release: kitRelease(), skills: unmanaged ? 'no folder this upgrade manages (--skills-dir none)' : oneCopy ? hosts : `factory/skills${hosts === 'none' ? '' : ` and ${hosts}`}`,
    added: [], updated: [], current: [], kept: [], removed: [], versionWritten: false, versionWhy: '',
    profile, settingsOnly: settingsOnly && !namedProfile,
    fillIn: plan({ profile, skillsDir: hosts }).filter(([dest, src]) => src.from && PROJECT_OWNED.has(dest) && dest.startsWith('factory/') && !there(dest)).map(([dest, src]) => `${dest}  (the kit's ${src.from})`) };
  // Decide everything first, reading only; write afterwards, so a surprise half-way leaves the project as it was.
  const writes = [];
  for (const [dest, src] of entries) {
    const now = atHead[src.from];
    if (!now) continue; // in the kit's working folder but not committed: not part of the version being installed
    const why = unsafe(root, dest);
    if (why) { r.kept.push({ dest, why, here: 0, kit: 0 }); continue; }
    const file = path.join(root, dest);
    if (!fs.existsSync(file)) { r.added.push(dest); writes.push([dest, now]); continue; }
    const mine = fs.readFileSync(file);
    if (same(mine, now)) r.current.push(dest);
    else if (old && same(mine, atOld[src.from])) { r.updated.push(dest); writes.push([dest, now]); }
    else r.kept.push({ dest, why: old ? `changed in this project since ${old.slice(0, 8)}` : 'no kit commit to compare with (--from <commit>)', ...apart(mine, now) });
  }
  if (old) {
    const shipped = new Set(entries.map(([dest]) => dest));
    const before = kitGit('ls-tree', '-r', '--name-only', old).out.split('\n').filter(Boolean);
    for (const dest of new Set(before.flatMap((f) => oldDests(f, profile, hosts)))) {
      if ((oneCopy || unmanaged) && dest.startsWith('factory/skills/')) continue;
      if (!shipped.has(dest) && there(dest)) r.removed.push(dest);
    }
    r.removed.sort();
  }
  // The recorded version says which kit the project's untouched files equal. With nothing to compare with, that is only
  // true when no file differs; otherwise the record would be false, and the next upgrade would keep every old file.
  const versionPath = unsafe(root, 'factory/KIT_VERSION');
  r.versionWritten = !versionPath && (Boolean(old) || r.kept.length === 0);
  r.versionWhy = versionPath ? `factory/KIT_VERSION is ${versionPath}` : r.versionWritten ? '' : 'the project\'s files are not known to equal this kit: name the commit with --from';
  if (r.versionWritten) writes.push(['factory/KIT_VERSION', Buffer.from(versionLine(head))]);
  if (!dryRun) {
    const top = fs.realpathSync(root);
    for (const [dest, content] of writes) {
      const file = path.join(root, dest);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const parent = fs.realpathSync(path.dirname(file));
      if (parent !== top && !parent.startsWith(top + path.sep)) throw new Error(`${dest} would be written outside the project (${parent}): nothing more was written`);
      fs.writeFileSync(file, content);
    }
  }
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
    console.error('usage: node init.mjs <project folder> [--dry-run] [--profile light|harness] [--marketplace <owner/repo>] [--skills-dir <relative folder|none>]\n       node init.mjs <project folder> --upgrade [--dry-run] [--from <kit commit>] [--profile light|harness] [--skills-dir <relative folder|none>]  (not the kit itself; name --skills-dir again where the host copies are not in .claude/skills or .agents/skills)');
    process.exit(2);
  }
  const dryRun = args.includes('--dry-run');
  if (args.includes('--upgrade')) {
    let r;
    try { r = upgrade(path.resolve(target), { dryRun, from: opt('--from'), skillsDir: args.includes('--skills-dir') ? skillsDir : undefined, profile: args.includes('--profile') ? profile : undefined }); } catch (e) { console.error(e.message); process.exit(2); }
    const did = dryRun ? 'would be ' : '';
    const list = (title, items) => { if (items.length) console.log(`${title} (${items.length}):\n  ${items.join('\n  ')}`); };
    console.log(`${dryRun ? 'would upgrade' : 'upgraded'} to kit ${r.to.slice(0, 8)}${r.release ? ` (${r.release})` : ''}, from ${r.from ? r.from.slice(0, 8) : 'no recorded commit'}; ${r.current.length} files already current; skills in ${r.skills}`);
    list(`${did}updated: the project had not changed them`, r.updated);
    list(`${did}added: the kit ships them and the project had none`, r.added);
    list('kept: changed here, so not replaced (lines only here / only in the kit)', r.kept.map((k) => `${k.dest}  ${k.why}; ${k.here} / ${k.kit}`));
    list('the kit once shipped a file at each of these paths and no longer does: kept, remove them yourself if unused', r.removed);
    list('the project fills these in and has none: not written; copy each from the kit and fill it in if the project uses what reads it', r.fillIn);
    if (r.settingsOnly) console.log('factory/harness.json is here without factory/harness/: read as the light profile keeping some settings there. To install or upgrade the harness too, add --profile harness.');
    if (!r.from) console.log('Nothing was replaced: with no kit commit to compare with, a changed file cannot be told from an old one. Name the commit the project came from: --from <commit>.');
    if (!r.versionWritten) console.log(`factory/KIT_VERSION ${dryRun ? 'would not be' : 'was not'} written: ${r.versionWhy}.`);
    console.log('CHANGELOG.md in the kit says what each release asks of a project.');
    process.exit(0);
  }
  const { written, kept } = install(path.resolve(target), { dryRun, profile, marketplace, skillsDir });
  console.log(`${dryRun ? 'would write' : 'wrote'} ${written.length} files${written.length ? `:\n  ${written.join('\n  ')}` : ''}`);
  if (kept.length) console.log(`kept ${kept.length} already there, untouched:\n  ${kept.join('\n  ')}`);
  if (kept.includes('AGENTS.md')) console.log('AGENTS.md was already there: merge in the rules from core/AGENTS.template.md by hand.');
  if (!dryRun && written.length) console.log('\nNext: ask your agent to read factory/skills/factory/references/onboard.md and start the interview. It captures factory/project.md, selects your council and prepares the first journey. Existing files are kept: review the kept list when upgrading.');
  if (!dryRun) console.log('At first start or takeover, the project orchestration chat registers and verifies its own heartbeat using factory/methods/project-heartbeat.md.');
  if (profile === 'harness') {
    if (kept.includes('.claude/settings.json')) console.log(`.claude/settings.json was already there: add these keys to it by hand:\n${harnessSettings(marketplace)}`);
    if (!marketplace) {
      const wrote = written.includes(LOCAL_SETTINGS);
      if (!wrote && !dryRun && fs.existsSync(path.join(path.resolve(target), LOCAL_SETTINGS))) console.log(`${LOCAL_SETTINGS} was already there: add these keys to it by hand:\n${harnessLocalSettings()}`);
      if (kept.includes(LOCAL_IGNORE)) console.log(`${LOCAL_IGNORE} was already there: make sure git ignores ${LOCAL_SETTINGS} (a line "settings.local.json" in it).`);
      console.log(`The kit's folder on this machine is named only in ${LOCAL_SETTINGS}, which git ignores. On another machine, run this installer there too (it adds that one file), or install with --marketplace <owner/repo> so the shared file names the kit by its repository.`);
    }
    console.log('Harness: fill in factory/harness.json, starting with mainBranch, work, sources and sourcesCheck.code (harness/README.md in the kit lists what each part needs; a value left as <...> is skipped, never run). In Claude Code, trust the folder, run /plugin and install factory-harness from the software-factory marketplace, then start the super with /factory-harness:factory-super. With another agent, put the same guards in its hook file: node factory/tools/guard-hosts.mjs install codex|cursor|gemini. Set the heartbeat by factory/harness/heartbeat.md.');
  }
}
