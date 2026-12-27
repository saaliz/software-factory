// One source for the skills: factory/skills. The folders a host reads ("skills.hosts" of factory/harness.json) are made
// from it by this script and never edited by hand; a folder the project keeps itself is named in "skills.own".
//   node factory/tools/skills.mjs           write the host folders from factory/skills
//   node factory/tools/skills.mjs --check   list the differences; exit 1 when there is one, 2 when a setting is missing
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { required, loadConfig, KIT_ROOT } from './settings.mjs';

export const SOURCE = 'factory/skills';

const files = (dir) => fs.existsSync(dir)
  ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort()
  : [];
const folders = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
const text = (f) => fs.readFileSync(f, 'latin1').replaceAll('\r\n', '\n');

/** Every difference between the source and the host folders: { host, file, kind: missing|differs|extra|unknown-skill }. */
export function skillDrift(root = KIT_ROOT) {
  // a project with harness settings names its host folders; without them it is the installer's default, where it exists
  const hosts = fs.existsSync(path.join(root, 'factory', 'harness.json')) ? required('skills.hosts', root) : ['.claude/skills'].filter((h) => fs.existsSync(path.join(root, h)));
  const own = loadConfig(root).config.skills?.own ?? [];
  const source = path.join(root, SOURCE);
  const made = folders(source).filter((s) => !own.includes(s));
  const drift = [];
  for (const host of hosts) {
    for (const skill of made) {
      const from = files(path.join(source, skill));
      const to = files(path.join(root, host, skill));
      for (const f of from) {
        if (!to.includes(f)) drift.push({ host, file: `${skill}/${f}`, kind: 'missing' });
        else if (text(path.join(source, skill, f)) !== text(path.join(root, host, skill, f))) drift.push({ host, file: `${skill}/${f}`, kind: 'differs' });
      }
      for (const f of to) if (!from.includes(f)) drift.push({ host, file: `${skill}/${f}`, kind: 'extra' });
    }
    for (const s of folders(path.join(root, host))) if (!made.includes(s) && !own.includes(s)) drift.push({ host, file: s, kind: 'unknown-skill' });
  }
  return drift;
}

/** Writes what differs. A skill the source does not have is only reported: nobody's folder is removed for them. */
export function writeSkills(root = KIT_ROOT) {
  const drift = skillDrift(root);
  for (const d of drift) {
    const to = path.join(root, d.host, d.file);
    if (d.kind === 'extra') fs.rmSync(to);
    else if (d.kind !== 'unknown-skill') { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(root, SOURCE, d.file), to); }
  }
  return drift;
}

export const driftLine = (d) => `SKILL  ${d.host}/${d.file}  ${d.kind}: edit ${SOURCE} and run node factory/tools/skills.mjs`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const check = process.argv[2] === '--check';
    if (process.argv.length > (check ? 3 : 2)) throw Error('usage: skills.mjs [--check]');
    const root = process.cwd();
    const drift = check ? skillDrift(root) : writeSkills(root);
    const left = check ? drift : drift.filter((d) => d.kind === 'unknown-skill');
    for (const d of left) console.log(driftLine(d));
    console.log(check ? `skills: ${drift.length} difference(s)` : `skills: ${drift.length - left.length} file(s) written, ${left.length} folder(s) with no source`);
    process.exitCode = left.length ? 1 : 0;
  } catch (e) { console.error(e.message); process.exitCode = 2; }
}
