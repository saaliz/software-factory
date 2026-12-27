// Is this project working from the kit it thinks it has? Run at the start of a turn, before anything is dispatched.
//   node factory/tools/kitcheck.mjs [--kit <kit checkout>] [--ref <kit ref>] [--main <ref>] [--skills-dir <folder>]
// Run from the project's top folder. factory/KIT_VERSION holds the kit commit the project was synced from (init.mjs writes it;
// a sync writes it by hand). With the kit checkout (--kit, or FACTORY_KIT) it compares every kit-owned file the installer
// would write, in factory/ and in the skills' host copies, with the kit at that commit and at the kit's master (--ref, default
// origin/master: fetch the kit first). The checkout's own HEAD is not what is compared: a checkout on a feature branch, or one
// that is behind, would report "current" for files that are behind master. A note says when the checkout's HEAD is not --ref:
//   behind   the project's file is the version at KIT_VERSION and the kit has changed it since
//   local    the project's file is neither: edited in the project, or from a commit KIT_VERSION does not name
//   missing  a kit-owned file under factory/ the installer would write, which the project does not have
//   differs  the project has no KIT_VERSION, so a file that is not the kit's cannot be told behind from local: it is listed as differing
// A file that already equals the kit at --ref is current, whatever KIT_VERSION says. Files a project fills in (AGENTS.md, project.md,
// affected.json, review-cap.json, council seats, the harness settings) are the project's and are never compared.
// Without the kit checkout the files are not compared, and it says so.
// It also reports the session's own skills: any file under the skills folder (default .claude/skills) that is untracked, or
// differs from the project's own main branch (--main, else the local main or master, else origin/HEAD: a remote can be far
// behind the main branch the project works on). A session reading those is not working from the skills the project has agreed.
// Exit 0 when nothing is behind, local or missing; exit 1 otherwise; exit 2 on bad usage or an unreadable kit.
//
//   node factory/tools/kitcheck.mjs --harness [--writers <name=checkout,...>] [--ssh <host>] [--ref <ref>] [--ref-repo <repo>] [--paths <a,b,c>]
// Read-only. Is every writer working from the harness the reference has? The harness version is the tree id of each harness path
// ("harnessPaths" of factory/harness.json, else factory and .claude/skills: git rev-parse <commit>:<path>) at the writer's HEAD; uncommitted changes under those
// paths also count as a difference. --ref is the reference in this checkout (default main, else master); tree ids are content
// addresses, so a writer needs no copy of the ref to be compared. --writers lists name=checkout (a bare checkout is named by its
// folder); this checkout is always the writer "claude" unless it is listed. With --ssh, the listed checkouts are read on that host.
// One line per writer, then HARNESS CURRENT, or HARNESS BEHIND <writer...>; exit 1 when any is behind or cannot be compared.
//
//   node factory/tools/kitcheck.mjs --smoke <claude|codex|opencode> [--ssh <host> --pc-repo <checkout>] [--machine <name>]
// A no-op through the writer's real path: prints writer, machine, harness version, the sha256 of AGENTS.md and of the skills folder
// it read, and the registry read result (the file named by "smoke.registry" in factory/harness.json, or --registry). The claude cell
// runs where it is started. The codex and opencode cells run on the machine they belong to: here they print "n/a (run on the other machine)",
// unless --ssh names that machine and --pc-repo its checkout, when the same check is run there over ssh (nothing is written).
//
//   node factory/tools/kitcheck.mjs --generic [--root <folder>] [--settings <file>]
// Does the kit hold facts of one project? Every text file of the kit folders is searched, without regard to case, for the
// words of the project's settings (default factory/kit-generic.json, factory/schemas/kit-generic.v1.schema.json): names of the
// project and its products, databases, folders, machines and persons. A word counts when no letter or digit touches it; a
// backslash counts as a slash. What is known today is listed once in the settings' baseline file, one row a line:
// { file, line, text, reason, owner }. A finding with no row is NEW, a row whose line is no longer found is STALE (the row's
// text is compared, not its number, so an edit above it changes nothing). The settings' "projectFiles" are not searched; "folders" replaces the folders and files searched.
// Exit 0 nothing new and nothing stale; 1 something is; 2 refused (no or wrong settings or baseline, or nothing to search).
import { skillDrift, driftLine, SOURCE } from './skills.mjs';
import { loadConfig, filled } from './settings.mjs';
import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The schema checker: factory/schemas/validate.mjs in a project, core/schemas/validate.mjs in the kit.
const beside = new URL('../schemas/validate.mjs', import.meta.url);
const { validate } = await import((fs.existsSync(beside) ? beside : new URL('../../core/schemas/validate.mjs', import.meta.url)).href);

// What the installer writes from a template, for the project to fill in or own: never "behind" the kit.
const PROJECT_OWNED = new Set(['AGENTS.md', 'CLAUDE.md', 'factory/project.md', 'factory/affected.json', 'factory/checks.json', 'factory/wiring.json', 'factory/skill-jobs.json', 'factory/process.json', 'factory/line.json', 'factory/council/SEATS.md',
  'factory/review-cap.json', 'factory/harness.json', 'factory/kit-generic.json', '.claude/settings.json', '.claude/settings.local.json', '.claude/.gitignore']);

const DEFAULT_REF = 'origin/master';
const git = (cwd, ...args) => { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout ?? '').trim() }; };
const norm = (buf) => (buf && !buf.subarray(0, 8000).includes(0) ? Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n')) : buf);
const same = (a, b) => a && b && Buffer.compare(norm(a), norm(b)) === 0;

/** The files at a commit: { path: Buffer | null } through one git process. */
export function showAll(repo, commit, paths) {
  const out = {};
  if (!paths.length) return out;
  const r = spawnSync('git', ['-C', repo, 'cat-file', '--batch'], { input: paths.map((p) => `${commit}:${p}\n`).join(''), maxBuffer: 1 << 28 });
  const buf = r.stdout ?? Buffer.alloc(0);
  let at = 0;
  for (const p of paths) {
    const nl = buf.indexOf(10, at);
    if (nl < 0) { out[p] = null; continue; }
    const head = buf.subarray(at, nl).toString('utf8');
    const m = head.match(/^\S+ (\w+) (\d+)$/);
    if (!m) { out[p] = null; at = nl + 1; continue; } // "<spec> missing"
    const size = Number(m[2]);
    out[p] = m[1] === 'blob' ? buf.subarray(nl + 1, nl + 1 + size) : null;
    at = nl + 1 + size + 1;
  }
  return out;
}

const firstRef = (repo, refs) => refs.find((ref) => git(repo, 'rev-parse', '--verify', '-q', `${ref}^{commit}`).ok) ?? null;

/** Kit-owned files the project differs on, by kind. { behind, local, missing, current, differs } as lists of destinations. With no version, what is not current differs. */
export async function compareFiles(root, kit, version, hostSkills = '.claude/skills', ref = DEFAULT_REF) {
  const target = git(kit, 'rev-parse', '--verify', '-q', `${ref}^{commit}`);
  if (!target.ok) throw new Error(`the kit checkout ${kit} has no ${ref}: fetch the kit (git fetch), or name the ref with --ref`);
  const head = target.out;
  const checkout = { head: git(kit, 'rev-parse', 'HEAD').out, branch: git(kit, 'rev-parse', '--abbrev-ref', 'HEAD').out };
  const commit = version ? git(kit, 'rev-parse', '--verify', '-q', `${version}^{commit}`) : { ok: true, out: '' };
  if (!commit.ok) throw new Error(`KIT_VERSION ${version} is not a commit in the kit checkout ${kit}: fetch the kit, or sync from a commit it has`);
  const init = path.join(kit, 'init.mjs');
  if (!fs.existsSync(init)) throw new Error(`${kit} is not a kit checkout: no init.mjs`);
  const { plan } = await import(pathToFileURL(init).href);
  if (typeof plan !== 'function') throw new Error(`${init} exports no plan(): the kit is too old for this check`);
  const profile = fs.existsSync(path.join(root, 'factory', 'harness.json')) ? 'harness' : 'light';
  const skillsDir = fs.existsSync(path.join(root, hostSkills)) ? hostSkills : 'none';
  const owned = plan({ profile, skillsDir }).filter(([dest, src]) => src.from && !PROJECT_OWNED.has(dest));
  const froms = [...new Set(owned.map(([, src]) => src.from))];
  const atVersion = commit.out ? showAll(kit, commit.out, froms) : {};
  const atHead = showAll(kit, head, froms);
  const r = { version: commit.out, ref, head, checkout, behind: [], local: [], missing: [], current: [], differs: [] };
  for (const [dest, { from }] of owned) {
    const file = path.join(root, dest);
    if (!fs.existsSync(file)) { if (dest.startsWith('factory/')) r.missing.push(dest); continue; }
    const mine = fs.readFileSync(file);
    if (same(mine, atHead[from])) r.current.push(dest);
    else if (!commit.out) r.differs.push(dest);
    else if (same(mine, atVersion[from])) r.behind.push(dest);
    else r.local.push(dest);
  }
  return r;
}

/** Files under the skills folder that are untracked or differ from the main branch, as one entry per skill. */
export function localSkills(root, skillsDir, main) {
  if (!git(root, 'rev-parse', '--is-inside-work-tree').ok) return { note: 'not a git checkout: the skills were not compared with a main branch', skills: [] };
  const ref = main ?? firstRef(root, ['main', 'master', 'origin/HEAD']);
  if (!ref) return { note: 'no main, master or origin/HEAD to compare the skills with (--main <ref>)', skills: [] };
  const by = new Map();
  const note = (file, how) => {
    const rest = file.slice(skillsDir.replace(/\/$/, '').length + 1);
    const skill = rest.split('/')[0] || rest;
    const e = by.get(skill) ?? { skill, untracked: 0, modified: 0, added: 0, deleted: 0 };
    e[how]++;
    by.set(skill, e);
  };
  for (const f of git(root, 'ls-files', '--others', '--exclude-standard', '-z', '--', skillsDir).out.split('\0').filter(Boolean)) note(f, 'untracked');
  for (const line of git(root, 'diff', '--name-status', '--no-renames', '-z', ref, '--', skillsDir).out.split('\0').reduce((acc, x, i, a) => (i % 2 === 0 && x ? [...acc, [x, a[i + 1]]] : acc), [])) {
    note(line[1], { M: 'modified', A: 'added', D: 'deleted' }[line[0][0]] ?? 'modified');
  }
  return { ref, skills: [...by.values()].sort((a, b) => a.skill.localeCompare(b.skill)) };
}

const words = (e) => ['untracked', 'modified', 'added', 'deleted'].filter((k) => e[k]).map((k) => `${e[k]} ${k}`).join(', ');

/** The whole check. { problems: lines that fail it, notes: lines that do not, summary }. */
export async function kitcheck(root, { kit, ref = DEFAULT_REF, main, skillsDir = '.claude/skills' } = {}) {
  const problems = []; const notes = [];
  const vFile = path.join(root, 'factory', 'KIT_VERSION');
  const version = fs.existsSync(vFile) ? fs.readFileSync(vFile, 'utf8').trim().split(/\s+/)[0] : '';
  let summary = '';
  if (!version) problems.push('no factory/KIT_VERSION: the kit commit this project was synced from is not recorded (init.mjs writes it; after a sync, write it by hand)');
  if (kit) {
    const r = await compareFiles(root, kit, version, skillsDir, ref);
    r.behind.forEach((d) => problems.push(`behind: ${d} (the kit has changed it since ${r.version.slice(0, 8)})`));
    r.local.forEach((d) => problems.push(`local: ${d} differs from the kit at ${r.version.slice(0, 8)} and from ${r.ref} ${r.head.slice(0, 8)}`));
    r.differs.forEach((d) => problems.push(`differs: ${d} is not the kit's file at ${r.ref} ${r.head.slice(0, 8)} (with no KIT_VERSION it cannot be told whether the kit or the project changed it)`));
    r.missing.forEach((d) => problems.push(`missing: ${d} (the kit installs it)`));
    summary = `${r.current.length} kit files current with kit ${r.ref} ${r.head.slice(0, 8)}; ${r.version ? `synced from ${r.version.slice(0, 8)}` : 'no version recorded'}`;
    if (r.checkout.head !== r.head) notes.push(`the kit checkout is on ${r.checkout.branch} at ${r.checkout.head.slice(0, 8)}, not at ${r.ref} (${r.head.slice(0, 8)}): the files were compared with ${r.ref}`);
  } else if (version) notes.push(`kit files were not compared: no kit checkout given (--kit <dir> or FACTORY_KIT); the project says it was synced from ${version.slice(0, 8)}`);
  const s = localSkills(root, skillsDir, main);
  if (s.note) notes.push(s.note);
  for (const e of s.skills) problems.push(`skills: ${skillsDir}/${e.skill} is local to this checkout (${words(e)}) against ${s.ref}`);
  return { problems, notes, summary, ok: problems.length === 0 };
}

const HARNESS_PATHS = ['factory', '.claude/skills'];
/** The folders that make up a project's harness: "harnessPaths" of its factory/harness.json, else the kit's own two. */
export function harnessPaths(root) {
  try {
    const paths = JSON.parse(fs.readFileSync(path.join(root, 'factory', 'harness.json'), 'utf8').replace(/^\uFEFF/, '')).harnessPaths;
    return Array.isArray(paths) && paths.length ? paths : HARNESS_PATHS;
  } catch { return HARNESS_PATHS; }
}

/** A git runner for a checkout, here or (with ssh) on another machine. Read-only commands only. */
export function gitAt(ssh) {
  if (!ssh) return git;
  return (cwd, ...args) => {
    const q = (a) => `"${String(a).replace(/"/g, '')}"`;
    const r = spawnSync('ssh', ['-n', ssh, `git -C ${q(cwd)} ${args.map(q).join(' ')}`], { encoding: 'utf8' });
    return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
  };
}

/** The harness version of a checkout: { commit, trees: { path: id | null }, dirty: [paths] } or { error }. */
export function harnessVersion(dir, paths = harnessPaths(dir), run = git) {
  const head = run(dir, 'rev-parse', '--verify', '-q', 'HEAD^{commit}');
  if (!head.ok || !head.out) return { error: `${dir} is not a git checkout with a commit` };
  const trees = {};
  for (const p of paths) { const t = run(dir, 'rev-parse', '--verify', '-q', `HEAD:${p}`); trees[p] = t.ok && t.out ? t.out : null; }
  const status = run(dir, 'status', '--porcelain', '--untracked-files=all', '--', ...paths);
  const files = status.out.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const dirty = paths.filter((p) => files.some((f) => f === p || f.startsWith(`${p}/`)));
  return { commit: head.out, trees, dirty };
}

const short = (x) => (x ? x.slice(0, 7) : '-');

/** The whole harness check. { lines, behind: [writer], ok } */
export function harnessCheck(root, { ref, paths = harnessPaths(root), writers = [], ssh, refRepo } = {}) {
  const home = refRepo ?? root; // the repository the reference is read from (default: this checkout)
  let named; try { named = loadConfig(root).config.mainBranch; } catch { /* no settings: main or master */ }
  const refName = ref ?? firstRef(home, filled(named) ? [named] : ['main', 'master']);
  if (!refName) throw new Error(filled(named) ? `the main branch "${named}" (the "mainBranch" setting) is not in this repository: name the reference with --ref <ref>` : 'no main or master to compare the harness with: name it with --ref <ref>, or set "mainBranch" in factory/harness.json');
  const target = {};
  for (const p of paths) { const t = git(home, 'rev-parse', '--verify', '-q', `${refName}:${p}`); target[p] = t.ok && t.out ? t.out : null; }
  const parsed = writers.map((w) => {
    const i = w.indexOf('=');
    return i > 0 ? { name: w.slice(0, i), dir: w.slice(i + 1), remote: !!ssh } : { name: path.basename(w.replace(/[\\/]+$/, '')), dir: w, remote: !!ssh };
  });
  const list = parsed.some((w) => w.name === 'claude' && !w.remote) ? parsed : [{ name: 'claude', dir: root, remote: false }, ...parsed];
  const lines = [`reference ${refName} ${short(git(home, 'rev-parse', refName).out)}: ${paths.map((p) => `${p}=${short(target[p])}`).join('  ')}`];
  const behind = [];
  for (const w of list) {
    const v = harnessVersion(w.dir, paths, w.remote ? gitAt(ssh) : git);
    const where = w.remote ? `${ssh}:${w.dir}` : w.dir;
    if (v.error) { behind.push(w.name); lines.push(`${w.name}  ${where}  NOT COMPARABLE: ${v.error}`); continue; }
    const diff = paths.filter((p) => v.trees[p] !== target[p]);
    const bad = diff.length || v.dirty.length;
    if (bad) behind.push(w.name);
    lines.push(`${w.name}  ${short(v.commit)}  ${paths.map((p) => `${p}=${short(v.trees[p])}`).join('  ')}  ${where}${bad ? `  DIFFERS: ${diff.join(', ') || 'none committed'}${v.dirty.length ? ` (uncommitted: ${v.dirty.join(', ')})` : ''}` : ''}`);
  }
  lines.push(behind.length ? `HARNESS BEHIND ${behind.join(' ')}` : 'HARNESS CURRENT');
  return { lines, behind, ok: behind.length === 0 };
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
/** One digest for a folder: every file's relative path and bytes, in path order. */
export function folderDigest(dir) {
  if (!fs.existsSync(dir)) return 'missing';
  const h = crypto.createHash('sha256');
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) { h.update(`${r}\0`); h.update(norm(fs.readFileSync(path.join(d, e.name)))); }
    }
  };
  walk(dir, '');
  return h.digest('hex');
}

/** The no-op through the real path: read AGENTS.md, the skills folder and the registry. { ok, line }. */
export function smoke(root, writer, { machine = os.hostname(), registry, skillsDir = '.claude/skills', paths = harnessPaths(root) } = {}) {
  const v = harnessVersion(root, paths);
  const version = v.error ? `unknown (${v.error})` : paths.map((p) => `${p}=${short(v.trees[p])}`).join(' ');
  const agents = path.join(root, 'AGENTS.md');
  const agentsSha = fs.existsSync(agents) ? sha256(fs.readFileSync(agents)) : 'missing';
  let reg = registry;
  if (!reg) {
    try { reg = JSON.parse(fs.readFileSync(path.join(root, 'factory', 'harness.json'), 'utf8')).smoke?.registry; } catch { /* no config */ }
  }
  let result = 'n/a (no registry named: --registry <file>, or "smoke.registry" in factory/harness.json)';
  if (reg) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(root, reg), 'utf8'));
      result = `ok (${reg}: ${Array.isArray(j) ? `${j.length} entries` : `${Object.keys(j).length} keys`})`;
    } catch (e) { result = `FAILED (${reg}: ${e.code ?? e.message})`; }
  }
  const ok = agentsSha !== 'missing' && !v.error && !result.startsWith('FAILED');
  return { ok, line: `writer=${writer} machine=${machine} harness=${version} agents.sha256=${agentsSha} skills.sha256=${folderDigest(path.join(root, skillsDir))} registry=${result}` };
}

// The kit folders and the places a host keeps its copy of the skills.
export const KIT_FOLDERS = ['factory/tools', 'factory/methods', 'factory/skills', 'factory/schemas', 'factory/decisions', '.claude/skills', '.codex/skills', '.agents/skills'];
const GENERIC_SETTINGS = 'factory/kit-generic.json';

function textFiles(root, rel) {
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return [];
  if (fs.statSync(dir).isFile()) return [rel];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = `${rel}/${e.name}`;
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : textFiles(root, at);
    return e.isFile() ? [at] : [];
  });
}

const slashes = (s) => s.toLowerCase().replace(/\\+/g, '/');
/** A word of the settings as a search: no letter or digit may touch an end of it that is one. */
function wordRule(word) {
  const w = slashes(word);
  const bare = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${/^[\p{L}\p{N}]/u.test(w) ? '(?<![\\p{L}\\p{N}])' : ''}${bare}${/[\p{L}\p{N}]$/u.test(w) ? '(?![\\p{L}\\p{N}])' : ''}`, 'u');
}

/** Every line of the kit that holds a word of the settings: [{ file, line, text, words }]. */
export function genericFindings(root, settings) {
  const rules = Object.entries(settings.words).flatMap(([kind, words]) => words.map((word) => ({ kind, word, rx: wordRule(word) })));
  const skip = new Set(settings.projectFiles ?? []);
  const files = (settings.folders ?? KIT_FOLDERS).flatMap((dir) => textFiles(root, dir)).filter((f) => !skip.has(f)).sort();
  const found = [];
  for (const file of files) {
    const buf = fs.readFileSync(path.join(root, file));
    if (buf.subarray(0, 8000).includes(0)) continue;
    buf.toString('utf8').split(/\r?\n/).forEach((raw, i) => {
      const at = slashes(raw);
      const hit = rules.filter((r) => r.rx.test(at));
      if (hit.length) found.push({ file, line: i + 1, text: raw.trim(), words: hit.map((r) => `${r.kind}: ${r.word}`) });
    });
  }
  return { files: files.length, found };
}

/** The check itself: { code, lines }. */
export function genericCheck(root, { settings = GENERIC_SETTINGS } = {}) {
  const refused = (why) => ({ code: 2, lines: [`REFUSED: ${why}`] });
  const read = (file) => JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8').replace(/^\uFEFF/, ''));
  let s, rows = [];
  try { s = read(settings); } catch (e) { return refused(`the settings ${settings} cannot be read (${e.code ?? e.message})`); }
  const wrong = validate('kit-generic', s);
  if (wrong.length) return refused(`the settings ${settings} are wrong: ${wrong.join('; ')}`);
  const blank = Object.values(s.words).flat().find((w) => w.startsWith('<'));
  if (blank) return refused(`the settings ${settings}: fill in the word ${blank}, or remove it`);
  if (s.baseline) {
    try { rows = read(s.baseline); } catch (e) { return refused(`the baseline ${s.baseline} cannot be read (${e.code ?? e.message})`); }
    const bad = Array.isArray(rows) ? rows.findIndex((r) => !(r && ['file', 'text', 'reason', 'owner'].every((k) => typeof r[k] === 'string' && r[k]) && Number.isInteger(r.line))) : 0;
    if (bad >= 0) return refused(`the baseline ${s.baseline}: row ${bad + 1} needs file, line, text, reason and owner`);
  }
  const { files, found } = genericFindings(root, s);
  if (!files) return refused(`no kit file under ${root}: nothing was checked`);
  const key = (f) => `${f.file}\0${f.text}`;
  const listed = new Map();
  for (const r of rows) listed.set(key(r), [...(listed.get(key(r)) ?? []), r]);
  const fresh = found.filter((f) => !listed.get(key(f))?.shift());
  const stale = [...listed.values()].flat();
  // a kit with its skills' source: the host folders must be what skills.mjs makes from it
  let drift = [];
  if (fs.existsSync(path.join(root, SOURCE))) {
    try { drift = skillDrift(root); } catch (e) { return refused(e.message); }
  }
  return { code: fresh.length || stale.length || drift.length ? 1 : 0, lines: [
    ...drift.map(driftLine),
    ...fresh.map((f) => `NEW    ${f.file}:${f.line}  [${f.words.join(', ')}]  ${f.text.slice(0, 160)}`),
    ...stale.map((r) => `STALE  ${r.file}:${r.line}  the baseline row no longer matches: ${r.text.slice(0, 120)}`),
    `${fresh.length || stale.length || drift.length ? 'KIT NOT GENERIC' : 'kit generic'}: ${files} files, ${found.length - fresh.length} known, ${fresh.length} new, ${stale.length} stale${drift.length ? `, ${drift.length} skill difference(s)` : ''}`] };
}

function flags(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(.+)$/);
    if (m && m[1] === 'harness') { o.harness = true; continue; }
    if (!m || !['kit', 'ref', 'main', 'skills-dir', 'writers', 'ssh', 'paths', 'smoke', 'ref-repo', 'pc-repo', 'machine', 'registry'].includes(m[1]) || argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`"${argv[i]}" is not an option here, or it is missing its value`);
    o[m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
  }
  return o;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const usage = 'usage: kitcheck.mjs [--kit <kit checkout>] [--ref <kit ref, default origin/master>] [--main <ref>] [--skills-dir <folder>]  (from the project\'s top folder)';
  if (process.argv[2] === '--generic') {
    const rest = process.argv.slice(3);
    const opt = {};
    for (let i = 0; i < rest.length; i += 2) {
      if (!['--root', '--settings'].includes(rest[i]) || rest[i + 1] === undefined) { console.error(`REFUSED: "${rest[i]}" is not an option here, or it is missing its value`); process.exit(2); }
      opt[rest[i].slice(2)] = rest[i + 1];
    }
    try {
      const r = genericCheck(path.resolve(opt.root ?? '.'), opt);
      for (const line of r.lines) console.log(line);
      process.exit(r.code);
    } catch (e) { console.error(`REFUSED: ${e.message}`); process.exit(2); }
  }
  let o;
  try { o = flags(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n${usage}\n       kitcheck.mjs --harness [--writers <name=checkout,...>] [--ssh <host>] [--ref <ref>] [--ref-repo <repo>] [--paths <a,b,c>]\n       kitcheck.mjs --smoke <claude|codex|opencode> [--ssh <host> --pc-repo <checkout>] [--machine <name>] [--registry <file>]`); process.exit(2); }
  if (o.harness) {
    try {
      const r = harnessCheck(process.cwd(), { ref: o.ref, paths: o.paths ? o.paths.split(',') : undefined, writers: o.writers ? o.writers.split(',').filter(Boolean) : [], ssh: o.ssh, refRepo: o.refRepo });
      r.lines.forEach((l) => console.log(l));
      process.exit(r.ok ? 0 : 1);
    } catch (e) { console.error(e.message); process.exit(2); }
  }
  if (o.smoke) {
    if (!['claude', 'codex', 'opencode'].includes(o.smoke)) { console.error(`--smoke takes claude, codex or opencode, not "${o.smoke}"`); process.exit(2); }
    if (o.smoke !== 'claude' && !o.machine) {
      if (!o.ssh || !o.pcRepo) { console.log(`writer=${o.smoke} n/a (run on the other machine)`); process.exit(0); }
      const r = spawnSync('ssh', ['-n', o.ssh, `cd "${o.pcRepo}"; node factory/tools/kitcheck.mjs --smoke ${o.smoke} --machine ${o.ssh}`], { encoding: 'utf8' });
      process.stdout.write(r.stdout ?? ''); process.stderr.write(r.stderr ?? '');
      process.exit(r.status ?? 1);
    }
    const r = smoke(process.cwd(), o.smoke, { machine: o.machine, registry: o.registry, skillsDir: o.skillsDir });
    console.log(r.line);
    process.exit(r.ok ? 0 : 1);
  }
  try {
    const r = await kitcheck(process.cwd(), { kit: o.kit ?? process.env.FACTORY_KIT, ref: o.ref, main: o.main, skillsDir: o.skillsDir });
    r.notes.forEach((n) => console.log(`note: ${n}`));
    if (r.ok) { console.log(r.summary ? `current: ${r.summary}; no skill is local to this checkout` : 'no skill is local to this checkout (kit files were not compared)'); process.exit(0); }
    r.problems.forEach((p) => console.error(p));
    console.error(`${r.problems.length} thing(s) behind or local${r.summary ? `; ${r.summary}` : ''}`);
    process.exit(1);
  } catch (e) { console.error(e.message); process.exit(2); }
}
