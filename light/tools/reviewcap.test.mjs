// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, classify, configProblems, loadConfig, changedPaths, earlierReviews, reviewCap } from './reviewcap.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(here, 'reviewcap.mjs');
const sh = (cwd, ...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r; };

/** A repository on main with one branch per case, each changing the paths named. */
function repo(branches) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reviewcap-')));
  sh(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n');
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'start');
  for (const [name, paths] of Object.entries(branches)) {
    sh(dir, 'checkout', '-q', '-b', name, 'main');
    for (const p of paths) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), `${name}\n`); }
    sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', name);
  }
  sh(dir, 'checkout', '-q', 'main');
  return dir;
}
const ledger = (dir, lines) => { const f = path.join(dir, 'usage.jsonl'); fs.writeFileSync(f, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')); return f; };
const review = (branch, extra = {}) => ({ name: 'r', kind: 'review', reviewOf: branch, changeKind: 'docs', ...extra });

test('the kit default config is valid and the tool\'s built-in defaults say the same', () => {
  const file = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'core', 'review-cap.json'), 'utf8'));
  assert.deepEqual(configProblems(file), []);
  assert.deepEqual(file, DEFAULTS);
});

test('docs only when every path is under a docRoot and none is protected; anything else is code', () => {
  assert.equal(classify(['docs/plan.md', 'work/01/note.md', 'factory/methods/x.md']).changeKind, 'docs');
  assert.equal(classify(['docs/plan.md', 'src/app.js']).changeKind, 'code');
  assert.match(classify(['docs/plan.md', 'src/app.js']).why, /src\/app\.js is not under a docRoot/);
  assert.equal(classify([]).changeKind, 'code');
  // Protected: contracts, schema, the yaml contracts, ADRs, migrations, and anything naming access, tenant or ACL.
  for (const p of ['docs/contracts/a.md', 'docs/api/openapi.yaml', 'docs/openapi-v2.yaml', 'docs/events.yaml', 'docs/events-billing.yaml', 'docs/screens.yaml', 'docs/schema.sql',
    'docs/adr/0007-queue.md', 'docs/Adr/0007.md', 'work/01/migrations/001.sql', 'docs/access-rules.md', 'docs/tenant/isolation.md', 'docs/ACL-matrix.md', 'factory/decisions/2026-12-01-tenant-model.md']) {
    assert.equal(classify([p]).changeKind, 'code', p);
    assert.match(classify([p]).why, /protected pattern/, p);
  }
  // One protected path among docs paths makes the whole branch code.
  assert.equal(classify(['docs/a.md', 'docs/b.md', 'docs/contracts/c.md']).changeKind, 'code');
  // Plain docs that merely sit near the words are not caught by a segment match.
  assert.equal(classify(['docs/guide.md', 'docs/screens-notes.md', 'docs/adr-process.md']).changeKind, 'docs');
  // A project's own protected pattern, with * across a segment.
  const own = { docRoots: ['docs/'], protected: ['code/modules/*/contracts', 'docs/**/secret'] };
  assert.equal(classify(['docs/x.md'], own).changeKind, 'docs');
  assert.equal(classify(['docs/a/b/secret/c.md'], own).changeKind, 'code');
  assert.equal(classify(['code/modules/billing/contracts/a.yaml'], { ...own, docRoots: ['code/'] }).changeKind, 'code');
});

test('the config is validated, and a missing file means the kit defaults', () => {
  assert.match(configProblems({ docRoots: ['/abs'], protected: [] }).join('\n'), /docRoots\[0\] "\/abs" must be a relative path/);
  assert.match(configProblems({ docRoots: ['../up/'], protected: [] }).join('\n'), /no "\.\."/);
  assert.match(configProblems({ docRoots: [], protected: [] }).join('\n'), /"docRoots" is empty/);
  assert.match(configProblems({ docRoots: ['docs/'] }).join('\n'), /"protected" is missing/);
  assert.match(configProblems({ docRoots: ['docs/'], protected: [''], extra: 1 }).join('\n'), /unknown key "extra"[\s\S]*protected\[0\] is not a non-empty string/);
  assert.match(configProblems([]).join('\n'), /not a JSON object/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reviewcap-'));
  assert.deepEqual(loadConfig(path.join(dir, 'none.json')), DEFAULTS);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{ nope');
  assert.throws(() => loadConfig(path.join(dir, 'bad.json')), /not valid JSON/);
  fs.writeFileSync(path.join(dir, 'wrong.json'), '{"docRoots":"docs"}');
  assert.throws(() => loadConfig(path.join(dir, 'wrong.json')), /"docRoots" is missing or not a list/);
});

test('a docs branch with two earlier review records is refused; the first two rounds, other branches and unrelated lines are not counted against it', () => {
  const dir = repo({ 'docs-a': ['docs/a.md'], 'docs-b': ['docs/b.md'] });
  const one = ledger(dir, [review('docs-a'), review('docs-b'), review('docs-b'), 'not json', { name: 'build', reviewOf: 'docs-a' }, { name: 'x', kind: 'review' }]);
  assert.equal(earlierReviews(one, 'docs-a').length, 1);
  assert.deepEqual(reviewCap({ ledger: one, branch: 'docs-a', repo: dir }), { changeKind: 'docs', why: reviewCap({ ledger: one, branch: 'docs-a', repo: dir }).why, earlier: 1, refused: false, reason: undefined });
  const third = reviewCap({ ledger: one, branch: 'docs-b', repo: dir });
  assert.equal(third.refused, true);
  assert.equal(third.earlier, 2);
  assert.match(third.reason, /docs-b is a docs branch .* with 2 earlier review records: the cap is one full review and one delta\. A third round needs the owner/);
  assert.equal(reviewCap({ ledger: path.join(dir, 'none.jsonl'), branch: 'docs-b', repo: dir }).refused, false, 'no ledger, no earlier rounds');
});

test('a branch that touches contracts is code, so a third review is not capped', () => {
  const dir = repo({ 'docs-contract': ['docs/a.md', 'docs/contracts/payments.md'], 'docs-adr': ['docs/adr/0009.md'], 'docs-mixed': ['docs/a.md', 'src/app.js'] });
  for (const b of ['docs-contract', 'docs-adr', 'docs-mixed']) {
    const l = ledger(dir, [review(b), review(b), review(b)]);
    const r = reviewCap({ ledger: l, branch: b, repo: dir });
    assert.equal(r.changeKind, 'code', b);
    assert.equal(r.refused, false, b);
    assert.equal(r.earlier, 3, b);
  }
});

test('an owner override naming a record lets the third round through and is kept; one naming nothing is a usage error', () => {
  const dir = repo({ 'docs-b': ['docs/b.md'] });
  const l = ledger(dir, [review('docs-b'), review('docs-b')]);
  fs.mkdirSync(path.join(dir, 'factory/decisions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'factory/decisions/2026-12-06-third-docs-round.md'), 'The owner: yes, one more.\n');
  const byFile = reviewCap({ ledger: l, branch: 'docs-b', repo: dir, ownerOverride: 'factory/decisions/2026-12-06-third-docs-round.md' });
  assert.equal(byFile.refused, false);
  assert.equal(byFile.ownerOverride, 'factory/decisions/2026-12-06-third-docs-round.md');
  assert.equal(reviewCap({ ledger: l, branch: 'docs-b', repo: dir, ownerOverride: 'OR-2026-12-06-THIRD-ROUND' }).refused, false);
  assert.throws(() => reviewCap({ ledger: l, branch: 'docs-b', repo: dir, ownerOverride: 'he said it was fine' }), /names no record/);
  assert.throws(() => reviewCap({ ledger: l, branch: 'docs-b', repo: dir, ownerOverride: 'factory/decisions/nothing.md' }), /names no record/);
});

test('the repo\'s own config decides the roots: a project whose docs live elsewhere, and a protected path of its own', () => {
  const dir = repo({ guide: ['manual/intro.md'], mod: ['manual/code/modules/billing/contracts/a.md'] });
  const l = ledger(dir, [review('guide'), review('guide'), review('mod'), review('mod')]);
  assert.equal(reviewCap({ ledger: l, branch: 'guide', repo: dir }).changeKind, 'code', 'manual/ is not a docRoot by default');
  fs.mkdirSync(path.join(dir, 'factory'));
  fs.writeFileSync(path.join(dir, 'factory/review-cap.json'), JSON.stringify({ docRoots: ['manual/'], protected: ['code/modules/*/contracts'] }));
  assert.equal(reviewCap({ ledger: l, branch: 'guide', repo: dir }).refused, true);
  assert.equal(reviewCap({ ledger: l, branch: 'mod', repo: dir }).changeKind, 'code');
  fs.writeFileSync(path.join(dir, 'factory/review-cap.json'), '{"docRoots":[]}');
  assert.throws(() => reviewCap({ ledger: l, branch: 'guide', repo: dir }), /review-cap\.json:/);
});

test('changed paths are read against the merge base, and a missing base or branch says so', () => {
  const dir = repo({ b1: ['docs/a.md'] });
  sh(dir, 'checkout', '-q', 'main');
  fs.writeFileSync(path.join(dir, 'later.txt'), 'x\n');
  sh(dir, 'add', '-A'); sh(dir, 'commit', '-q', '-m', 'main moves on');
  assert.deepEqual(changedPaths(dir, 'b1'), ['docs/a.md'], 'what main added since is not the branch\'s');
  assert.throws(() => changedPaths(dir, 'nope'), /git diff main\.\.\.nope/);
  assert.throws(() => changedPaths(dir, 'b1', 'nope'), /git diff nope\.\.\.b1/);
});

test('the command line prints the class, exits 4 on a third docs review, 0 with an override, 2 on bad usage', () => {
  const dir = repo({ 'docs-b': ['docs/b.md'], 'code-b': ['src/b.js'] });
  const l = ledger(dir, [review('docs-b'), review('docs-b'), review('code-b'), review('code-b'), review('code-b')]);
  const run = (...a) => spawnSync(process.execPath, [TOOL, '--ledger', l, '--repo', dir, ...a], { encoding: 'utf8' });
  const docs = run('--branch', 'docs-b');
  assert.equal(docs.status, 4);
  assert.match(docs.stdout, /^docs-b: docs \(.*\); 2 earlier review records/);
  assert.match(docs.stderr, /the cap is one full review and one delta/);
  const code = run('--branch', 'code-b');
  assert.equal(code.status, 0);
  assert.match(code.stdout, /^code-b: code \(src\/b\.js is not under a docRoot/);
  assert.equal(JSON.parse(run('--branch', 'code-b', '--json').stdout).changeKind, 'code');
  const over = run('--branch', 'docs-b', '--owner-override', 'OR-2026-12-06-THIRD-ROUND');
  assert.equal(over.status, 0);
  assert.match(over.stdout, /owner override OR-2026-12-06-THIRD-ROUND/);
  assert.equal(run('--branch', 'docs-b', '--owner-override', 'maybe').status, 2);
  assert.equal(run().status, 2);
  assert.equal(run('--branch', 'nope').status, 2);
  assert.equal(run('--branch', 'docs-b', '--frob', 'x').status, 2);
});
