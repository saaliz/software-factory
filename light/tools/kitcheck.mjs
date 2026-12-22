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
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// What the installer writes from a template, for the project to fill in or own: never "behind" the kit.
const PROJECT_OWNED = new Set(['AGENTS.md', 'CLAUDE.md', 'factory/project.md', 'factory/affected.json', 'factory/checks.json', 'factory/wiring.json', 'factory/skill-jobs.json', 'factory/process.json', 'factory/line.json', 'factory/council/SEATS.md',
  'factory/review-cap.json', 'factory/harness.json', '.claude/settings.json']);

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

function flags(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(.+)$/);
    if (!m || !['kit', 'ref', 'main', 'skills-dir'].includes(m[1]) || argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`"${argv[i]}" is not an option here, or it is missing its value`);
    o[m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
  }
  return o;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const usage = 'usage: kitcheck.mjs [--kit <kit checkout>] [--ref <kit ref, default origin/master>] [--main <ref>] [--skills-dir <folder>]  (from the project\'s top folder)';
  let o;
  try { o = flags(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
  try {
    const r = await kitcheck(process.cwd(), { kit: o.kit ?? process.env.FACTORY_KIT, ref: o.ref, main: o.main, skillsDir: o.skillsDir });
    r.notes.forEach((n) => console.log(`note: ${n}`));
    if (r.ok) { console.log(r.summary ? `current: ${r.summary}; no skill is local to this checkout` : 'no skill is local to this checkout (kit files were not compared)'); process.exit(0); }
    r.problems.forEach((p) => console.error(p));
    console.error(`${r.problems.length} thing(s) behind or local${r.summary ? `; ${r.summary}` : ''}`);
    process.exit(1);
  } catch (e) { console.error(e.message); process.exit(2); }
}
