// node --test light/tools/decisions.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { globToRegExp, governing, check, load } from './decisions.mjs';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'decisions.mjs');
const RULES = {
  decisions: [
    { id: 'ADR-8', title: 'Isolation in retrieval', status: 'Accepted', file: 'docs/adr/008.md', scope: ['src/retrieval/**'],
      rule: 'every query filters by tenant inside the retrieval call', require: [{ pattern: 'tenant_filter\\(', message: 'retrieval must call tenant_filter(' }] },
    { id: 'ADR-12', title: 'No browser tokens', status: 'accepted', scope: ['web/**'], rule: 'the browser never holds a token',
      forbid: [{ pattern: 'localStorage\\.setItem\\([^)]*token', message: 'token in browser storage' }] },
    { id: 'ADR-3', title: 'Old cache rule', status: 'superseded', scope: ['**'], rule: 'superseded rule',
      forbid: [{ pattern: 'anything', message: 'should never fire' }] },
  ],
};

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'decisions-'));
  fs.mkdirSync(path.join(root, 'factory/decisions'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory/decisions/rules.json'), JSON.stringify(RULES));
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); }
  return root;
}

test('globs: ** spans folders, * stays inside one', () => {
  assert.ok(globToRegExp('src/**').test('src/a/b.py'));
  assert.ok(globToRegExp('src/*.py').test('src/a.py'));
  assert.ok(!globToRegExp('src/*.py').test('src/a/b.py'));
  assert.ok(globToRegExp('**/*.ts').test('web/app/x.ts'));
});

test('--paths returns only the accepted decisions governing those paths', () => {
  const d = load(project({}));
  assert.deepEqual(governing(d, ['src/retrieval/search.py']).map((x) => x.id), ['ADR-8']);
  assert.deepEqual(governing(d, ['web/app/login.ts']).map((x) => x.id), ['ADR-12']);
  assert.deepEqual(governing(d, ['docs/readme.md']).map((x) => x.id), []); // the superseded ADR-3 never governs
});

test('--check finds a forbidden pattern with its line, and a missing required one', () => {
  const root = project({ 'web/app/login.ts': 'const a = 1;\nlocalStorage.setItem("token", t);\n', 'src/retrieval/search.py': 'def search(q):\n    return run(q)\n' });
  const bad = check(root, load(root), ['web/app/login.ts', 'src/retrieval/search.py']);
  assert.deepEqual(bad.map((v) => `${v.id} ${v.file}:${v.line}`), ['ADR-8 src/retrieval/search.py:0', 'ADR-12 web/app/login.ts:2']);
});

test('--check passes code that keeps the decisions, and ignores superseded ones', () => {
  const root = project({ 'web/app/login.ts': 'fetch("/bff/session")\n', 'src/retrieval/search.py': 'def search(q, ctx):\n    return run(tenant_filter(ctx), q)\n', 'notes/anything.txt': 'anything\n' });
  assert.deepEqual(check(root, load(root), ['web/app/login.ts', 'src/retrieval/search.py', 'notes/anything.txt']), []);
});

test('the CLI: --paths lists, --check exits 1 on a violation and 0 when the decisions hold', () => {
  const root = project({ 'web/app/login.ts': 'localStorage.setItem("token", t);\n', 'web/app/ok.ts': 'fetch("/bff")\n' });
  const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd: root, encoding: 'utf8' });
  assert.match(run('--paths', 'web/app/login.ts').stdout, /^ADR-12: the browser never holds a token/);
  const bad = run('--check', 'web/app/login.ts');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /ADR-12 web\/app\/login\.ts:1: token in browser storage/);
  const ok = run('--check', 'web/app/ok.ts');
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /decisions hold/);
});

test('no rules file: says so and exits 0', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'decisions-'));
  const r = spawnSync(process.execPath, [TOOL, '--check', 'x'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /no factory\/decisions\/rules\.json/);
});

test('**/ means whole folders, a query folder finds cards scoped under it, and "in" never widens a scope', () => {
  assert.ok(globToRegExp('**/config.js').test('config.js'));
  assert.ok(globToRegExp('**/config.js').test('a/b/config.js'));
  assert.ok(!globToRegExp('**/config.js').test('myconfig.js'));
  const d = load(project({}));
  assert.deepEqual(governing(d, ['web']).map((x) => x.id), ['ADR-12']);
  const root = project({ 'src/other/login.ts': 'localStorage.setItem("token", t);\n' });
  const wide = [{ id: 'W', status: 'accepted', scope: ['web/**'], rule: 'r', forbid: [{ pattern: 'localStorage', in: ['**'] }] }];
  assert.deepEqual(check(root, wide, ['src/other/login.ts']), [], 'a file outside the card scope is never failed');
});

test('a check that cannot run exits 2, not 1', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'decisions-'));
  fs.mkdirSync(path.join(root, 'factory/decisions'), { recursive: true });
  fs.writeFileSync(path.join(root, 'factory/decisions/rules.json'), '{ not json');
  const r = spawnSync(process.execPath, [TOOL, '--check', 'x'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /could not run/);
});

test('changed files are read NUL-separated, so an odd file name is checked, and committed work counts', () => {
  const root = project({});
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-q', '-m', 'a');
  git('switch', '-q', '-c', 'work');
  fs.mkdirSync(path.join(root, 'web'), { recursive: true });
  // Windows forbids a tab or a quote in a file name; a non-ASCII name is one git also quotes unless asked for NUL-separated output.
  const odd = process.platform === 'win32' ? 'log in é.ts' : 'log in\t"x".ts';
  fs.writeFileSync(path.join(root, 'web', odd), 'localStorage.setItem("token", t);\n');
  git('add', '.'); git('commit', '-q', '-m', 'b');
  const r = spawnSync(process.execPath, [TOOL, '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes(`ADR-12 web/${odd}:1`), r.stdout);
});

test('folder and glob queries find every card whose scope overlaps them', () => {
  const cards = [{ id: 'TS', status: 'accepted', scope: ['web/**/*.ts'], rule: 'r' }, { id: 'ONE', status: 'accepted', scope: ['web/login.ts'], rule: 'r' }, { id: 'API', status: 'accepted', scope: ['api/**'], rule: 'r' }];
  assert.deepEqual(governing(cards, ['web']).map((x) => x.id), ['TS', 'ONE']);
  assert.deepEqual(governing(cards, ['web/**']).map((x) => x.id), ['TS', 'ONE']);
  assert.deepEqual(governing(cards, ['docs']).map((x) => x.id), []);
  assert.ok(globToRegExp('web/**').test('web/a\nb.ts'), 'a newline in a path is still one path');
});

test('a glob query does not list a card whose literal scope it cannot match', () => {
  const cards = [{ id: 'DEEP', status: 'accepted', scope: ['web/admin/login.ts'], rule: 'r' }, { id: 'TOP', status: 'accepted', scope: ['web/login.ts'], rule: 'r' }];
  assert.deepEqual(governing(cards, ['web/*.ts']).map((x) => x.id), ['TOP']);
  const r = spawnSync(process.execPath, [TOOL, '--check', '--base'], { cwd: project({}), encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('--base with no value exits 2 even when there is no rules file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'decisions-'));
  const r = spawnSync(process.execPath, [TOOL, '--check', '--base'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--base needs a ref/);
});

// The example cards the kit ships: loaded from the shipped file, so a wrong pattern fails here.
const SHIPPED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'core', 'cannot-fail.example.json');
const cards = () => JSON.parse(fs.readFileSync(SHIPPED, 'utf8')).decisions;
const hits = (id, file, text) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-'));
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
  const d = cards().filter((c) => c.id === id).map((c) => ({ ...c, status: 'accepted' }));
  return check(root, d, [file]).map((v) => v.line);
};
const cannotFail = {
  'cannot-fail-pytest': ['tests/sealed/test_a.py', [
    ['@pytest.mark.skip(reason="later")', true], ['@pytest.mark.skipif(sys.platform == "win32", reason="x")', true], ['    pytest.skip("no db")', true], ['@pytest.mark.xfail', true],
    ['@pytest.mark.xfail(reason="not built")', true], ['    pytest.xfail("later")', true],
    ['@pytest.mark.xfail(reason="not built", strict=True)', false], ['# @pytest.mark.skip(reason="later")', false], ['# pytest.skip is not used here', false],
    ['label = "skip"', false], ['def test_skips_nothing():', false], ['pytest.fail("x")', false],
    ['pytestmark = pytest.mark.skip(reason="later")', true], ['pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="x")', true], ['pytestmark = [pytest.mark.slow, pytest.mark.skip]', true],
    ['pytestmark = mark.skip', true], ['@mark.skip(reason="later")', true], ['    @mark.skipif(sys.platform == "win32", reason="x")', true],
    ['pytestmark = pytest.mark.slow', false], ['pytestmark = [pytest.mark.slow, pytest.mark.db]', false], ['# pytestmark = pytest.mark.skip', false],
    ['@mark.slow', false], ['@mark.skipped_ok = 1', false]]],
  'cannot-fail-node-test': ['tests/sealed/a.test.mjs', [
    ['test.skip("a", () => {});', true], ['  it.skip("a", () => {});', true], ['describe.skip("a", () => {});', true], ['test("a", { skip: true }, () => {});', true],
    ['test("a", { skip: "later" }, () => {});', true], ['test.todo("a");', true], ['test("a", { todo: true }, () => {});', true], ['  t.skip("later");', true],
    ['// test.skip("a", () => {});', false], ['test("a", { skip: false }, () => {});', false], ['assert.equal(label, "skip");', false],
    ['const skipped = true;', false], ['test("a", { timeout: 5 }, () => {});', false], ['assert.ok(todoList.length)', false]]],
  'cannot-fail-xunit': ['tests/sealed/ATests.cs', [
    ['[Fact(Skip = "later")]', true], ['    [Theory(Skip = "later")]', true], ['    Skip.If(!db.Ready);', true], ['    Assert.Skip("no db");', true],
    ['[Fact]', false], ['[Theory]', false], ['// [Fact(Skip = "later")]', false], ['var skip = "Skip = x";', false], ['    // Skip.If(x)', false]]],
};
for (const [id, [file, lines]] of Object.entries(cannotFail)) {
  test(`the shipped card ${id} matches its marker lines and not its near-misses`, () => {
    for (const [text, bad] of lines) assert.deepEqual(hits(id, file, `${text}\n`), bad ? [1] : [], text);
  });
}

test('the shipped cards are proposed, scoped by a placeholder, and say so in their rule line', () => {
  assert.ok(cards().length >= 2);
  for (const c of cards()) {
    assert.equal(c.status, 'proposed');
    assert.match(c.rule, /replace the scope/);
    assert.equal(hits(c.id, 'elsewhere/x.py', '@pytest.mark.skip\n').length, 0);
  }
});
