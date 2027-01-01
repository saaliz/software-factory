// node --test light/tools/placeholders.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from './placeholders.mjs';

const SETTINGS = {
  files: '**/generated/*.stubs',
  entry: 'stub (?<verb>\\w+) (?<path>\\S+) (?<name>\\w+)',
  built: {
    files: 'src/**/*.routes',
    entry: '(?:(?<var>\\w+)\\.)?route (?<verb>\\w+) (?<path>\\S+)',
    group: '(?<var>\\w+) = (?<parent>\\w+)\\.group (?<prefix>\\S+)',
  },
};

function project(t, files, settings = SETTINGS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holders-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const all = { ...(settings && { 'factory/harness.json': JSON.stringify({ placeholders: settings }) }), ...files };
  for (const [f, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
function run(dir, ...flags) {
  const said = [];
  const code = main([dir, ...flags], { say: (l) => said.push(l) });
  return { code, said, text: said.join('\n') };
}
const STUB = 'src/shop/generated/a.stubs';
const BUILT = 'src/shop/a.routes';

test('a placeholder with a finished twin is one line and exit 1, whatever the parameter is called', (t) => {
  const r = run(project(t, {
    [STUB]: 'stub get /items/{id} ReadItem\nstub post /items/{id}/lines AddLine\nstub get /other Other\n',
    [BUILT]: 'route GET items/:itemId/\nroute post /Items/<n>/lines\n',
  }));
  assert.equal(r.code, 1);
  assert.deepEqual(r.said, [
    `leftover: GET /items/{id} (ReadItem) in ${STUB}, finished in ${BUILT}`,
    `leftover: POST /items/{id}/lines (AddLine) in ${STUB}, finished in ${BUILT}`,
    '2 leftover placeholder(s), 1 not built, 2 finished route(s) read, 0 not compared',
  ]);
});

test('a placeholder without a twin passes, and is listed only with --all', (t) => {
  const dir = project(t, { [STUB]: 'stub delete /items/{id} Drop\n', [BUILT]: 'route get /items/{id}\n' });
  assert.deepEqual(run(dir), { code: 0, said: ['0 leftover placeholder(s), 1 not built, 1 finished route(s) read, 0 not compared'], text: '0 leftover placeholder(s), 1 not built, 1 finished route(s) read, 0 not compared' });
  const all = run(dir, '--all');
  assert.equal(all.code, 0);
  assert.equal(all.said[0], `not built: DELETE /items/{id} (Drop) in ${STUB}`);
});

test('group prefixes are followed, and a group name means its nearest declaration above', (t) => {
  const r = run(project(t, {
    [STUB]: 'stub get /api/items/open A\nstub get /api/staff/open B\nstub get /items/open C\n',
    [BUILT]: 'api = app.group /api\ng = api.group items\ng.route get open\ng = api.group staff\ng.route get open\n',
  }));
  assert.equal(r.code, 1);
  assert.match(r.text, /\(A\)[\s\S]*\(B\)[\s\S]*2 leftover placeholder\(s\), 1 not built/);
});

test('a placeholder on a group gets the group prefix too', (t) => {
  const settings = { ...SETTINGS, entry: `(?:(?<var>\\w+)\\.)?${SETTINGS.entry}` };
  const files = { [STUB]: 'g = app.group /api\ng.stub get /items A\n', [BUILT]: 'api = app.group /api\napi.route get items\n' };
  assert.equal(run(project(t, files, settings)).code, 1);
});

test('with a scope, a twin in another module does not count', (t) => {
  const files = { [STUB]: 'stub get /items A\n', 'src/other/a.routes': 'route get /items\n' };
  assert.equal(run(project(t, files)).code, 1);
  assert.equal(run(project(t, files, { ...SETTINGS, scope: '^src/(?<scope>[^/]+)/' })).code, 0);
});

test('a group handed to another file: its route counts under a declared prefix of the same scope, and only a whole one', (t) => {
  const dir = project(t, {
    [STUB]: 'stub get /api/shop/items A\nstub get /api/shop/me/items B\n',
    'src/shop/root.routes': 'api = app.group /api\nshop = api.group shop\n',
    [BUILT]: 'g.route get items\n',
  }, { ...SETTINGS, scope: '^src/(?<scope>[^/]+)/' });
  const r = run(dir);
  assert.equal(r.code, 1);
  assert.match(r.text, /\(A\)[\s\S]*1 leftover placeholder\(s\), 1 not built/);
});

const LOOPS = {
  ...SETTINGS,
  built: {
    ...SETTINGS.built,
    entry: 'route (?<verb>\\w+) "(?<path>[^"]*)"(?: \\+ (?<append>\\w+))? ;',
    loop: 'each (?<var>\\w+) in (?<values>.*)',
    any: 'route \\w+',
  },
};

test('a path with a loop value appended gives one route for each value', (t) => {
  const r = run(project(t, {
    [STUB]: 'stub post /x/{id}/written A\nstub post /x/{id}/check B\nstub post /x/{id}/other C\n',
    [BUILT]: 'each step in "written", "check"\nroute post "/x/{key}/" + step ;\n',
  }, LOOPS));
  assert.equal(r.code, 1);
  assert.match(r.text, /\(A\)[\s\S]*\(B\)[\s\S]*2 leftover placeholder\(s\), 1 not built, 2 finished route\(s\) read, 0 not compared/);
});

test('a route that cannot be read is listed with its line and is exit 1, never good', (t) => {
  const r = run(project(t, {
    [STUB]: 'stub get /items A\n',
    [BUILT]: 'route get "/lines" ;\nroute get Routes.Items ;\nroute get "/x/" + name ;\neach n in Names\nroute get "/y/" + n ;\n',
  }, LOOPS));
  assert.equal(r.code, 1);
  assert.deepEqual(r.said, [
    `not compared: ${BUILT}:2`, `not compared: ${BUILT}:3`, `not compared: ${BUILT}:5`,
    '0 leftover placeholder(s), 1 not built, 1 finished route(s) read, 3 not compared',
  ]);
});

test('ignored files are not read', (t) => {
  const files = { [STUB]: 'stub get /items A\n', [BUILT]: 'route get /lines\n', 'src/shop/out/copy.routes': 'route get /items\n' };
  assert.equal(run(project(t, files)).code, 1);
  assert.equal(run(project(t, files, { ...SETTINGS, ignore: ['**/out/**'] })).code, 0);
});

test('what cannot be checked is exit 2 and never good', (t) => {
  const files = { [STUB]: 'stub get /items A\n', [BUILT]: 'route get /items\n' };
  const refused = (dir, why) => { const r = run(dir); assert.equal(r.code, 2, r.text); assert.match(r.text, why); };
  refused(project(t, files, null), /no "placeholders" section/);
  refused(project(t, files, { ...SETTINGS, built: undefined }), /"placeholders\.built\.files" is missing/);
  refused(project(t, files, { ...SETTINGS, entry: '<your regex>' }), /"placeholders\.entry" is missing/);
  refused(project(t, files, { ...SETTINGS, entry: 'stub (\\w+)' }), /no named group "verb"/);
  refused(project(t, files, { ...SETTINGS, entry: '(?<verb>(?<path>(?<name>' }), /not a regular expression/);
  refused(project(t, { [BUILT]: 'route get /items\n' }), /no file matches "placeholders\.files"/);
  refused(project(t, { [STUB]: 'stub get /items A\n' }), /no file matches "placeholders\.built\.files"/);
  refused(project(t, { [STUB]: 'stub get /items A\n', [BUILT]: 'nothing here\n' }), /finds no finished route/);
  assert.equal(run(path.join(os.tmpdir(), 'no-such-checkout-here')).code, 2);
});

test('a wrong command line is exit 2, run as a command', (t) => {
  const tool = fileURLToPath(new URL('./placeholders.mjs', import.meta.url));
  for (const args of [[], ['.', '--force'], ['.', '.']]) {
    const r = spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8', timeout: 30_000, cwd: project(t, {}) });
    assert.equal(r.status, 2);
    assert.match(r.stdout, /^usage:/);
  }
});
