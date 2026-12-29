// Cuts the files nobody but their writer has read into reading packs, and says which packs have no complete report.
// The method: the review skill, "Reading by packs".
//   node factory/tools/readpacks.mjs <base> <head> --read <file of paths already read> --out <folder> [--lines 4500]
//   node factory/tools/readpacks.mjs --check --out <folder>        exit 1 while a pack has no complete report
// Kinds are path patterns in factory/line.json: "reading": { "kinds": { "<kind>": "<regular expression>" }, "skip": "<regexp>" }.
// The first kind that matches takes the file; a file none matches is in "other". "skip" files (generated ones) are counted and named.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const KINDS = {
  tests: '(^|/)(tests?|__tests__|spec)/|\\.(test|spec)\\.[cm]?[jt]sx?$|Tests?\\.(cs|java|kt)$|(^|/)test_[^/]*\\.py$|_test\\.(py|go)$',
  migrations: '(^|/)migrations?/|\\.sql$',
  tooling: '^(tooling|tools|scripts|factory|\\.github)/',
  web: '\\.(tsx|jsx|vue|svelte|css|scss|html)$|(^|/)(web|client|frontend|ui)/.*\\.[cm]?[jt]s$',
  server: '\\.(cs|java|kt|go|py|rb|rs|php|[cm]?[jt]s|swift|scala|ex|c|cc|cpp|h)$',
};

/** [{ kind, name, files, lines }]: every file in exactly one pack, a file longer than the limit alone in its own. */
export function cut(changes, { kinds = KINDS, limit = 4500 } = {}) {
  const rules = Object.entries(kinds).map(([k, v]) => [k, new RegExp(v, 'i')]);
  const by = new Map();
  for (const c of [...changes].sort((a, b) => (a.file < b.file ? -1 : 1))) {
    const kind = rules.find(([, rx]) => rx.test(c.file))?.[0] ?? 'other';
    const list = by.get(kind) ?? by.set(kind, [{ files: [], lines: 0 }]).get(kind);
    let pack = list.at(-1);
    if (pack.files.length && pack.lines + c.lines > limit) list.push(pack = { files: [], lines: 0 });
    pack.files.push(c.file);
    pack.lines += c.lines;
  }
  return [...by].flatMap(([kind, list]) => list.map((p, i) => ({ kind, name: `${kind}-${i + 1}`, ...p })));
}

/** Why a report does not show its pack read, or null. */
export function incomplete(text, count) {
  if (text === null) return 'no report';
  const read = /FILES READ WHOLE:\s*(\d+)\s*of\s*(\d+)/i.exec(text);
  if (!read) return 'no "FILES READ WHOLE: n of n" line';
  if (Number(read[1]) !== count || Number(read[2]) !== count) return `read ${read[1]} of ${read[2]}; the pack holds ${count}`;
  return /^\W*VERDICT:\s*(PASS|FAIL)\b/im.test(text) ? null : 'no "VERDICT: PASS" or "VERDICT: FAIL" line';
}

/** The changed files of base..head with their changed lines; a binary file counts 0 lines and is still read. */
export function changed(cwd, base, head) {
  const r = spawnSync('git', ['-C', cwd, 'diff', '--numstat', '-z', '--no-renames', base, head, '--'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git cannot compare ${base} and ${head}: ${(r.stderr ?? '').trim()}`);
  return r.stdout.split('\0').filter(Boolean).map((row) => {
    const [added, removed, ...file] = row.split('\t');
    return { file: file.join('\t'), lines: (Number(added) || 0) + (Number(removed) || 0) };
  });
}

function settings(cwd) {
  try { return JSON.parse(fs.readFileSync(path.join(cwd, 'factory', 'line.json'), 'utf8')).reading ?? {}; } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}

export function main(argv, { cwd = process.cwd(), say = console.log } = {}) {
  const pos = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') o.check = true;
    else if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  const usage = () => { say('usage: readpacks.mjs <base> <head> --read <file> --out <folder> [--lines 4500] | --check --out <folder>'); return 2; };
  if (!o.out) return usage();
  const out = path.resolve(cwd, o.out);
  const index = path.join(out, 'packs.json');
  if (o.check) {
    const made = JSON.parse(fs.readFileSync(index, 'utf8'));
    let open = 0;
    for (const p of made.packs) {
      const file = path.join(out, `${p.name}.md`);
      const why = incomplete(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null, p.files.length);
      if (why) open++;
      say(`${p.name}: ${why ?? 'complete'}`);
    }
    say(`${made.packs.length - open} of ${made.packs.length} packs have a complete report${open ? ': the version is not read' : ''}`);
    return open ? 1 : 0;
  }
  const limit = Number(o.lines ?? 4500);
  if (pos.length !== 2 || !o.read || !(limit > 0)) return usage();
  // Reports of an earlier cut would pass for this one's.
  if (fs.existsSync(out) && fs.readdirSync(out).length) { say(`${o.out} is not empty: give each cut a folder of its own`); return 2; }
  const already = new Set(fs.readFileSync(path.resolve(cwd, o.read), 'utf8').split(/\r?\n/).map((l) => l.trim().replace(/\\/g, '/')).filter(Boolean));
  const { kinds, skip } = settings(cwd);
  const skipRx = skip ? new RegExp(skip, 'i') : null;
  const all = changed(cwd, pos[0], pos[1]);
  const skipped = all.filter((c) => !already.has(c.file) && skipRx?.test(c.file));
  const unread = all.filter((c) => !already.has(c.file) && !skipRx?.test(c.file));
  const packs = cut(unread, { kinds: kinds ?? KINDS, limit });
  fs.mkdirSync(out, { recursive: true });
  for (const p of packs) fs.writeFileSync(path.join(out, `${p.name}.txt`), `${p.files.join('\n')}\n`);
  fs.writeFileSync(index, `${JSON.stringify({ base: pos[0], head: pos[1], packs }, null, 2)}\n`);
  for (const p of packs) say(`${p.name}: ${p.files.length} files, ${p.lines} changed lines`);
  for (const c of skipped) say(`skipped by the setting "reading.skip": ${c.file}`);
  say(`${packs.length} packs, ${unread.length} unread files of ${all.length} changed, ${packs.reduce((n, p) => n + p.lines, 0)} changed lines, ${skipped.length} skipped`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
