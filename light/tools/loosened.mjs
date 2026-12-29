// Lists what became weaker in test files between two commits: removed or changed assertion lines, removed tests, added skips
// and deleted test files. It lists; it does not judge: a changed line may be stronger. The method: the testing skill,
// "Loosened tests".
//   node factory/tools/loosened.mjs <base> <head> [--json]      exit 0 nothing listed, 1 something listed, 2 cannot tell
// Patterns (regular expressions) are settings in factory/line.json: "loosened": { "tests": "<test paths>",
// "assertion": "...", "declaration": "<a line that declares a test or a row>", "skip": "..." }; each one left out keeps its default.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DEFAULTS = {
  tests: '(^|/)(tests?|__tests__|spec)/|\\.(test|spec)\\.[cm]?[jt]sx?$|Tests?\\.(cs|java|kt)$|(^|/)test_[^/]*\\.py$|_test\\.(py|go)$',
  assertion: '\\b[Aa]ssert\\w*\\s*[.(<]|^\\s*assert\\s|\\bexpect\\w*\\s*\\(|\\.(should|Should)\\w*\\b|\\bverify\\w*\\s*\\(|\\bt\\.(Error|Fatal)f?\\(',
  declaration: '\\b(it|test)(\\.each\\b.*)?\\s*\\(\\s*[\'"`]|\\[\\s*(Fact|Theory|Test|TestCase|TestMethod|InlineData|DataRow)\\b|@(Test|ParameterizedTest)\\b|^\\s*(async\\s+)?def\\s+test_|^func\\s+Test',
  skip: '\\b(it|test|describe)\\.(skip|todo|only|fixme)\\b|\\b(xit|xdescribe|fit|fdescribe)\\s*\\(|\\bskip\\s*:|\\bSkip\\s*=|\\[\\s*(Ignore|Explicit)\\b|@(Disabled|Ignore)\\b|pytest\\.(mark\\.)?(skip|skipif|xfail)\\b|\\bt\\.Skip',
};

const flat = (line) => line.replace(/\s+/g, ' ').trim();

/** [{ file, line, what, text }] from `git diff -U0 --no-renames` text. A line removed and added back unchanged has only moved. */
export function loosened(diff, patterns = {}) {
  const p = Object.fromEntries(Object.entries({ ...DEFAULTS, ...patterns }).map(([k, v]) => [k, new RegExp(v)]));
  const out = [];
  for (const part of diff.split(/^diff --git /m).slice(1)) {
    const head = part.split(/^@@/m)[0];
    const file = (/^--- a\/(.*?)\t?$/m.exec(head) ?? /^\+\+\+ b\/(.*?)\t?$/m.exec(head))?.[1];
    if (!file || !p.tests.test(file)) continue;
    if (/^deleted file mode/m.test(head)) { out.push({ file, line: 0, what: 'deleted test file', text: '' }); continue; }
    const removed = [];
    const added = [];
    let from = 0;
    let to = 0;
    let inside = false;
    for (const l of part.split(/\r?\n/)) {
      const at = /^@@ -(\d+)\S* \+(\d+)/.exec(l);
      if (at) { [from, to, inside] = [Number(at[1]), Number(at[2]), true]; continue; }
      if (!inside) continue;
      if (l.startsWith('-')) removed.push({ line: from++, text: l.slice(1) });
      else if (l.startsWith('+')) added.push({ line: to++, text: l.slice(1) });
    }
    const came = new Map();
    for (const a of added) came.set(flat(a.text), (came.get(flat(a.text)) ?? 0) + 1);
    for (const r of removed) {
      const what = p.assertion.test(r.text) ? 'removed or changed assertion' : p.declaration.test(r.text) ? 'removed or changed test' : null;
      if (!what) continue;
      const n = came.get(flat(r.text));
      if (n) came.set(flat(r.text), n - 1);
      else out.push({ file, line: r.line, what, text: r.text.trim() });
    }
    const went = new Set(removed.map((r) => flat(r.text)));
    for (const a of added) if (p.skip.test(a.text) && !went.has(flat(a.text))) out.push({ file, line: a.line, what: 'added skip or focus', text: a.text.trim() });
  }
  return out;
}

export function main(argv, { cwd = process.cwd(), say = console.log } = {}) {
  const [base, head] = argv.filter((a) => !a.startsWith('--'));
  if (!base || !head) { say('usage: loosened.mjs <base> <head> [--json]'); return 2; }
  let patterns = {};
  try { patterns = JSON.parse(fs.readFileSync(path.join(cwd, 'factory', 'line.json'), 'utf8')).loosened ?? {}; } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const r = spawnSync('git', ['-C', cwd, '-c', 'core.quotepath=false', 'diff', '-U0', '--no-renames', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', base, head, '--'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) { say(`git cannot compare ${base} and ${head}: ${(r.stderr ?? '').trim()}`); return 2; }
  const found = loosened(r.stdout, patterns);
  if (argv.includes('--json')) say(JSON.stringify(found, null, 2));
  else {
    for (const f of found) say(`${f.file}:${f.line} | ${f.what} | ${f.text}`);
    say(`${found.length} to restore or have the owner approve by name, in ${new Set(found.map((f) => f.file)).size} files`);
  }
  return found.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
