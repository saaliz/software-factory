// The project's own lines, limits and plain texts ("branches" in factory/harness.json), and a full batch that is named.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from './branch.mjs';
import { branchSettings, isLine } from './branch-settings.mjs';

function project(t, branches) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'branch-lines-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  git('init', '-q', '-b', 'main');
  put('factory/harness.json', JSON.stringify({ mainBranch: 'main', branches }));
  put('a.test.mjs', '');
  git('add', '.'); git('commit', '-qm', 'start'); git('branch', 'integration');
  const run = (...argv) => {
    const said = [];
    const log = console.log, error = console.error;
    console.log = console.error = (line) => said.push(String(line));
    try { return { code: main(argv, { cwd: dir, env: {} }), text: said.join('\n') }; } finally { console.log = log; console.error = error; }
  };
  const item = (name, file = `${name}.md`) => {
    git('checkout', '-q', '-b', name, 'main'); put(file, name); git('add', '.'); git('commit', '-qm', name); git('checkout', '-q', 'main');
    assert.equal(run('adopt', name, '--reason', 'work', '--owner', 'w').code, 0);
  };
  const join = (name, ...more) => run('join', name, '--as', 'pm', '--read-by', 'pm', '--no-receipt', 'text only', '--no-record', 'text only', ...more);
  assert.equal(run('owner', 'pm').code, 0);
  return { dir, git, put, run, item, join };
}

test('the cap in the settings freezes the batch; a join that names the full line is refused, the next batch takes it', (t) => {
  const p = project(t, { cap: { items: 2 } });
  for (const name of ['one', 'two', 'three']) p.item(name);
  assert.equal(p.join('one').code, 0);
  assert.equal(p.join('two').code, 0);
  const was = p.git('rev-parse', 'integration');
  const refused = p.join('three', '--into', 'integration');
  assert.equal(refused.code, 1);
  assert.match(refused.text, /integration is full \(2 items\); the next batch is integration-next/);
  assert.equal(p.git('rev-parse', 'integration'), was);
  assert.match(p.join('three').text, /merged into integration-next/);
});

test('without a cap in the settings the third join still goes to the open batch', (t) => {
  const p = project(t, {});
  for (const name of ['one', 'two', 'three']) p.item(name);
  p.join('one'); p.join('two');
  assert.match(p.join('three', '--into', 'integration').text, /merged into integration/);
});

test('a branch that fits a line pattern is judged as a line, not as an orphan; a hand merge on it shows RED', (t) => {
  for (const linePatterns of [['candidate/*'], undefined]) {
    const p = project(t, { linePatterns });
    p.git('branch', 'candidate/a', 'main');
    p.item('one');
    p.git('checkout', '-q', 'candidate/a'); p.git('merge', '-q', '--no-ff', '-m', 'by hand', 'one'); p.git('checkout', '-q', 'main');
    const row = JSON.parse(p.run('status', '--json').text.split('\nUnregistered')[0].replace(/^[^[]*/, '').replace(/\][^\]]*$/, ']')).find((entry) => entry.name === 'candidate/a');
    if (linePatterns) {
      assert.equal(row.line.colour, 'RED');
      assert.match(row.flags.join(), /1 uncovered line entry/);
      assert.ok(!row.flags.includes('orphan'));
    } else assert.deepEqual(row.flags, ['orphan']);
  }
});

test('what was joined into one line counts on the line cut from it', (t) => {
  const p = project(t, { linePatterns: ['candidate/*'] });
  p.git('branch', 'candidate/a', 'main'); p.item('one');
  assert.equal(p.join('one', '--into', 'candidate/a').code, 0);
  p.git('branch', 'candidate/b', 'candidate/a');
  assert.doesNotMatch(p.run('status').text, /uncovered/);
});

test('a pattern stands for whole names, and its other signs are plain text', () => {
  assert.ok(isLine('candidate/round-1', ['candidate/*']));
  for (const name of ['old-candidate/x', 'candidate', 'candidateX']) assert.ok(!isLine(name, ['candidate/*']));
  assert.ok(!isLine('v1x2', ['v1.2']));
});

test('a limit or a list that cannot be read is refused, never read as none', (t) => {
  for (const branches of [{ cap: { items: 0 } }, { cap: { items: '10' } }, { cap: { item: 5 } }, { cap: 5 }, { linePatterns: 'candidate/*' }]) {
    const p = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-lines-'));
    t.after(() => fs.rmSync(p, { recursive: true, force: true }));
    spawnSync('git', ['init', '-q'], { cwd: p }); // the settings come from the top of the call's own repository
    fs.mkdirSync(path.join(p, 'factory')); fs.writeFileSync(path.join(p, 'factory/harness.json'), JSON.stringify({ branches }));
    assert.throws(() => branchSettings(p), /branches\.(cap|linePatterns)/, JSON.stringify(branches));
  }
});

test('a plain text named in the settings needs no line read; the same file elsewhere does', (t) => {
  const p = project(t, { plainText: ['^web/.*/strings\\.json$'] });
  p.item('words', 'web/en/strings.json'); p.item('other', 'api/strings.json');
  assert.equal(p.join('words').code, 0);
  assert.match(p.join('other').text, /must be read \(api\/strings\.json\)/);
});

test('the shared repository: "server" goes first, then "serverRepo" at the top of the file, and only a folder that is here', (t) => {
  const p = project(t, {});
  const here = path.join(p.dir, 'shared.git');
  fs.mkdirSync(here);
  const server = (settings) => { p.put('factory/harness.json', JSON.stringify(settings)); return branchSettings(p.dir).server; };
  assert.equal(server({ branches: {} }), null);
  assert.equal(server({ serverRepo: here, branches: {} }), here);
  assert.equal(server({ serverRepo: './shared.git', branches: {} }), here, 'a relative path starts at the project');
  assert.equal(server({ serverRepo: path.join(p.dir, 'gone.git'), branches: {} }), null);
  assert.equal(server({ serverRepo: here, branches: { server: path.join(p.dir, 'named.git') } }), path.join(p.dir, 'named.git'));
});
