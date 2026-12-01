// Pre-flight collision scan, before a milestone's slice tickets are written. Read-only: it never checks out, writes or fetches.
// factory/methods/slice-tickets.md is the method; this is its mechanical part (steps 1 and 3 of the fact sheet).
//   node factory/tools/preflight.mjs --paths <path> [<path> ...] [--base main] [--repo .] [--remotes]
//        [--migrations <dir>] [--successors '<glob>'] [--lock-words lock,pin,...] [--json]
// For every branch ahead of the base (local; with --remotes, remote-tracking too) it reports:
//   - which of the given paths the branch changes (against its merge base with the base);
//   - with --migrations: migration numbers (the leading digits of each file name) per ref, and every number held by
//     more than one file name across the refs, the base included;
//   - JSON files whose name holds a lock word (lock, pin, inventory, manifest, seal, digest by default) and that name a
//     given path by its file name, since inventories often leave out the folder;
//   - with --successors: files matching the glob (* stays inside a folder, ** crosses folders), for example
//     'contracts/*-r*.yaml', on every ref.
// Output is Markdown to paste into the fact sheet, or with --json the same data. Exit 0 with a report, 2 on a usage error.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const LOCK_WORDS = ['lock', 'pin', 'inventory', 'manifest', 'seal', 'digest'];

const git = (repo, args) => {
  const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? (r.stdout ?? '').trim() : '';
};
const lines = (s) => s.split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean);
const baseName = (p) => p.split('/').pop();

/** A path glob as a regular expression: ** crosses folders, * and ? stay inside one. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** The leading number of a migration file name ("0012_add_users.sql" gives 12), or null. */
export function migrationNumber(name) {
  const m = baseName(name).match(/^(\d+)(?=[_\-.])/);
  return m ? Number(m[1]) : null;
}

export function resolveBase(repo, named) {
  for (const b of named ? [named] : ['main', 'master']) if (git(repo, ['rev-parse', '--verify', '--quiet', `${b}^{commit}`])) return b;
  throw new Error(named ? `unknown base "${named}"` : 'no main or master branch: pass --base <ref>');
}

/** Branches ahead of the base: [{ ref, ahead, tip }], most commits ahead first. */
export function branchesAhead(repo, base, { remotes = false } = {}) {
  const spaces = remotes ? ['refs/heads', 'refs/remotes'] : ['refs/heads'];
  const out = [];
  for (const full of lines(git(repo, ['for-each-ref', '--format=%(refname)', ...spaces]))) {
    if (full.endsWith('/HEAD')) continue;
    const ref = full.replace(/^refs\/(heads|remotes)\//, '');
    if (ref === base) continue;
    const ahead = Number(git(repo, ['rev-list', '--count', `${base}..${ref}`]) || 0);
    if (ahead) out.push({ ref, ahead, tip: git(repo, ['rev-parse', '--short', ref]) });
  }
  return out.sort((a, b) => b.ahead - a.ahead || a.ref.localeCompare(b.ref));
}

/** The whole scan as data. */
export function scan(repo, { base: named, paths, migrations, successors, remotes = false, lockWords = LOCK_WORDS } = {}) {
  if (!paths?.length) throw new Error('name at least one path with --paths');
  const base = resolveBase(repo, named);
  const branches = branchesAhead(repo, base, { remotes });
  const refs = [base, ...branches.map((b) => b.ref)];
  const report = { repo, base, baseTip: git(repo, ['rev-parse', '--short', base]), branches, touched: [] };

  for (const b of branches) {
    const changed = lines(git(repo, ['diff', '--name-only', `${base}...${b.ref}`, '--', ...paths]));
    if (changed.length) report.touched.push({ ref: b.ref, tip: b.tip, ahead: b.ahead, paths: changed });
  }

  if (migrations) {
    const dir = migrations.replace(/\/+$/, '');
    const files = new Map(); // file name -> { number, refs }
    for (const ref of refs) {
      for (const f of lines(git(repo, ['ls-tree', '--name-only', ref, `${dir}/`]))) {
        const name = baseName(f), number = migrationNumber(name);
        if (number === null) continue;
        if (!files.has(name)) files.set(name, { number, file: name, refs: [] });
        files.get(name).refs.push(ref);
      }
    }
    const all = [...files.values()].sort((a, b) => a.number - b.number || a.file.localeCompare(b.file));
    const onBase = all.filter((m) => m.refs.includes(base));
    const byNumber = new Map();
    for (const m of all) byNumber.set(m.number, [...(byNumber.get(m.number) ?? []), m]);
    report.migrations = {
      dir,
      highestOnBase: onBase.length ? Math.max(...onBase.map((m) => m.number)) : null,
      added: all.filter((m) => !m.refs.includes(base)),
      clashes: [...byNumber].filter(([, ms]) => ms.length > 1).map(([number, ms]) => ({ number, files: ms.map((m) => ({ file: m.file, refs: m.refs })) })),
    };
  }

  const locks = new Map(); // file -> { names: Set, refs: Set }
  for (const ref of refs) {
    for (const p of paths) {
      for (const hit of lines(git(repo, ['grep', '-l', '-F', '-e', baseName(p), ref, '--', '*.json']))) {
        const file = hit.slice(ref.length + 1);
        if (!lockWords.some((w) => baseName(file).toLowerCase().includes(w))) continue;
        if (!locks.has(file)) locks.set(file, { file, names: new Set(), refs: new Set() });
        locks.get(file).names.add(p); locks.get(file).refs.add(ref);
      }
    }
  }
  report.locks = [...locks.values()].sort((a, b) => a.file.localeCompare(b.file)).map((l) => ({ file: l.file, names: [...l.names], refs: [...l.refs] }));

  if (successors) {
    const re = globToRegExp(successors);
    const found = new Map();
    for (const ref of refs) {
      for (const f of lines(git(repo, ['ls-tree', '-r', '--name-only', ref]))) {
        if (re.test(f)) found.set(f, [...(found.get(f) ?? []), ref]);
      }
    }
    report.successors = { glob: successors, files: [...found].sort(([a], [b]) => a.localeCompare(b)).map(([file, inRefs]) => ({ file, refs: inRefs })) };
  }
  return report;
}

const code = (s) => `\`${s}\``;
const codes = (xs) => xs.map(code).join(', ');

export function markdown(r) {
  const out = [`# Pre-flight scan`, '', `Repository ${code(r.repo)}, base ${code(r.base)} ${code(r.baseTip)}, ${r.branches.length} branches ahead.`, ''];
  out.push('## Paths changed on branches ahead of the base', '');
  if (r.touched.length) {
    out.push('| Branch | Tip | Ahead | Paths changed |', '| --- | --- | --- | --- |');
    for (const t of r.touched) out.push(`| ${code(t.ref)} | ${code(t.tip)} | ${t.ahead} | ${codes(t.paths)} |`);
  } else out.push('None.');
  out.push('');
  if (r.migrations) {
    const m = r.migrations;
    out.push(`## Migrations in ${code(m.dir)}`, '', `Highest on ${code(r.base)}: ${m.highestOnBase ?? 'none'}.`, '');
    if (m.added.length) {
      out.push('| Number | File | Branches |', '| --- | --- | --- |');
      for (const a of m.added) out.push(`| ${a.number} | ${code(a.file)} | ${codes(a.refs)} |`);
      out.push('');
    }
    out.push(`Numbers held by more than one file: ${m.clashes.length ? m.clashes.map((c) => `${c.number} (${c.files.map((f) => `${code(f.file)} on ${codes(f.refs)}`).join('; ')})`).join(', ') : 'none'}.`, '');
  }
  out.push('## Lock, pin and inventory files naming the paths', '');
  if (r.locks.length) {
    out.push('| File | Names | Branches |', '| --- | --- | --- |');
    for (const l of r.locks) out.push(`| ${code(l.file)} | ${codes(l.names)} | ${codes(l.refs)} |`);
  } else out.push('None.');
  out.push('');
  if (r.successors) {
    out.push(`## Files matching ${code(r.successors.glob)}`, '');
    if (r.successors.files.length) {
      out.push('| File | Branches |', '| --- | --- |');
      for (const s of r.successors.files) out.push(`| ${code(s.file)} | ${codes(s.refs)} |`);
    } else out.push('None.');
    out.push('');
  }
  return out.join('\n');
}

export function parseArgs(argv) {
  const o = { paths: [], remotes: false, json: false, repo: '.' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`); return v; };
    if (a === '--paths') { while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) o.paths.push(argv[++i]); }
    else if (a === '--base') o.base = value();
    else if (a === '--repo') o.repo = value();
    else if (a === '--migrations') o.migrations = value();
    else if (a === '--successors') o.successors = value();
    else if (a === '--lock-words') o.lockWords = value().split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
    else if (a === '--remotes') o.remotes = true;
    else if (a === '--json') o.json = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.paths.length) throw new Error('name at least one path with --paths');
  return o;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
    const r = scan(path.resolve(o.repo), o);
    console.log(o.json ? JSON.stringify(r, null, 2) : markdown(r));
  } catch (e) {
    console.error(`preflight: ${e.message}`);
    console.error("usage: node factory/tools/preflight.mjs --paths <path> [...] [--base main] [--repo .] [--remotes] [--migrations <dir>] [--successors '<glob>'] [--lock-words lock,pin] [--json]");
    process.exit(2);
  }
}
