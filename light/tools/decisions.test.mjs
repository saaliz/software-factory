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
