// node --test light/tools/switched-on.test.mjs
// The branch commands and the work tracker do nothing in a project that has not switched them on: no "branches"
// section in factory/harness.json means no ledger and no store of the project's own. Every call here runs in a
// throwaway repository, as a session would call the tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { switchedOn } from './branch-settings.mjs';
import { projectLineHealth } from './branch.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const NO_GIT = spawnSync('git', ['--version']).status !== 0 && 'no git on this machine';

/** A throwaway repository with one commit on main; settings is the text of factory/harness.json, or null for none. */
function repo(t, settings) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'switched-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  if (settings !== null) {
    fs.mkdirSync(path.join(dir, 'factory'));
    fs.writeFileSync(path.join(dir, 'factory', 'harness.json'), settings);
  }
  git('add', '-A');
  git('-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'one');
  return { dir, git };
}

/** One tool as a session calls it: none of this run's factory, tracker or test-runner variables reach it. */
function call(dir, tool, args, extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(FACTORY_|TRACKER_|NODE_TEST)/.test(k)));
  return spawnSync(process.execPath, [path.join(TOOLS, tool), ...args], { cwd: dir, encoding: 'utf8', env: { ...env, ...extra } });
}

const untouched = (r) => {
  assert.ok(!fs.existsSync(path.join(r.dir, '.git', 'factory')), 'nothing was written under .git/factory');
  assert.deepEqual(r.git('branch', '--format=%(refname:short)').stdout.trim().split('\n'), ['main'], 'no branch was made or removed');
};

const OFF = [
  ['no settings file', null],
  ['a settings file without the section', '{"mainBranch":"main"}\n'],
  ['a section that is not an object', '{"branches":"on"}\n'],
];

for (const [title, settings] of OFF) {
  test(`branch.mjs refuses every verb with ${title}`, { skip: NO_GIT }, (t) => {
    const r = repo(t, settings);
    for (const args of [['status'], ['open', 't1', '--reason', 'why', '--owner', 'me', '--tests', 'a.txt', '--base', 'main'],
      ['owner', 'me'], ['adopt', 'main', '--reason', 'why', '--owner', 'me'], ['close', 'main'], ['red', '--reason', 'why'], ['signal']]) {
      const out = call(r.dir, 'branch.mjs', args);
      assert.equal(out.status, 2, `${args[0]}: ${out.stdout}${out.stderr}`);
      assert.match(out.stderr, /^branch\.mjs: this project has not switched the branch commands and the work tracker on/);
      assert.equal(out.stdout, '');
    }
    untouched(r);
  });

  test(`tracker-cli.mjs refuses every verb that needs the store with ${title}`, { skip: NO_GIT }, (t) => {
    const r = repo(t, settings);
    for (const args of [['init'], ['list'], ['status'], ['verify'], ['folders', '--json'],
      ['folder', 'add', '--path', r.dir, '--by', 'me'], ['adopt', '--item', 'x', '--kind', 'fix', '--owner', 'me', '--stage', 'building', '--commit', 'HEAD']]) {
      const out = call(r.dir, 'tracker-cli.mjs', args, { TRACKER_PRINCIPAL: 'pm' });
      assert.equal(out.status, 2, `${args[0]}: ${out.stdout}${out.stderr}`);
      assert.match(out.stderr, /^tracker: this project has not switched the branch commands and the work tracker on/);
      assert.equal(out.stdout, '');
    }
    untouched(r);
  });
}

test('switchedOn reads the section, and an empty one will do', { skip: NO_GIT }, (t) => {
  assert.equal(switchedOn(repo(t, null).dir), false);
  assert.equal(switchedOn(repo(t, '{"branches":[]}\n').dir), false);
  assert.equal(switchedOn(repo(t, 'not json\n').dir), false);
  assert.equal(switchedOn(repo(t, '{"branches":{}}\n').dir), true);
  assert.equal(switchedOn(repo(t, '{"branches":{"approval":"warn"}}\n').dir), true);
});

// The counterfactual: the one changed input, the section, and the same calls do their work.
test('with a "branches" section the branch commands and the tracker run', { skip: NO_GIT }, (t) => {
  const r = repo(t, '{"branches":{}}\n');
  const status = call(r.dir, 'branch.mjs', ['status']);
  assert.notEqual(status.status, 2, status.stderr);
  assert.match(status.stdout, /\d+ branches, \d+ flagged/);

  const init = call(r.dir, 'tracker-cli.mjs', ['init'], { TRACKER_PRINCIPAL: 'pm' });
  assert.equal(init.status, 0, init.stderr);
  assert.ok(fs.existsSync(path.join(r.dir, '.git', 'factory', 'tracker')), 'init made the store');

  const open = call(r.dir, 'branch.mjs', ['open', 't1', '--reason', 'why', '--owner', 'me', '--tests', 'a.txt', '--base', 'main'], { TRACKER_PRINCIPAL: 'pm' });
  assert.ok(r.git('branch', '--format=%(refname:short)').stdout.includes('t1'), `open made the branch: ${open.stdout}${open.stderr}`);
  assert.ok(fs.existsSync(path.join(r.dir, '.git', 'factory', 'branches.jsonl')), 'open wrote the ledger');
});

// A trial names its own ledger and store, so it needs no setting: this is how the kit's other tests run.
test('a call that names its own ledger runs without the section', { skip: NO_GIT }, (t) => {
  const r = repo(t, null);
  const ledger = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'switched-ledger-'))), 'branches.jsonl');
  t.after(() => fs.rmSync(path.dirname(ledger), { recursive: true, force: true }));
  const status = call(r.dir, 'branch.mjs', ['status', '--ledger', ledger]);
  assert.notEqual(status.status, 2, status.stderr);
  assert.doesNotMatch(status.stderr, /not switched/);
  const byEnv = call(r.dir, 'branch.mjs', ['status'], { FACTORY_BRANCH_LEDGER: ledger });
  assert.notEqual(byEnv.status, 2, byEnv.stderr);
  assert.ok(!fs.existsSync(path.join(r.dir, '.git', 'factory')), 'the project\'s own folder was not made');
});

// The harness's check-in asks for the line's health. A commit on the line that no ledger row accounts for is a fault
// only where the commands are in use.
test('the check-in judges no line in a project that has not switched the commands on', { skip: NO_GIT }, (t) => {
  const env = {}; // none of this run's variables
  const withLine = (settings) => {
    const r = repo(t, settings);
    r.git('checkout', '-q', '-b', 'integration');
    fs.writeFileSync(path.join(r.dir, 'b.txt'), 'b\n');
    r.git('add', '-A');
    r.git('-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'work on the line');
    return r;
  };
  const off = withLine(null);
  assert.deepEqual(projectLineHealth(off.dir, { env }), []);
  assert.deepEqual(projectLineHealth(off.dir, { env, report: true }), { lines: [] });
  assert.ok(!fs.existsSync(path.join(off.dir, '.git', 'factory')), 'nothing was written under .git/factory');

  const on = withLine('{"branches":{}}\n');
  const lines = projectLineHealth(on.dir, { env });
  assert.ok(lines.some((l) => l.name === 'integration' && l.colour === 'RED'), `with the section the same line is judged: ${JSON.stringify(lines)}`);
});
