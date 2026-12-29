// Set-up for the independent tracker tests (not a test itself): a temporary repository and a branch ledger written by
// branch.mjs itself, so ready, join, ship, takeout and close are the rows the branch tool really writes.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as branch from './branch.mjs';

export function line(x) {
  const repo = join(x.L.dir, 'repo');
  const ledger = join(x.L.dir, 'branches.jsonl');
  mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args],
    { cwd: repo, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  const put = (file, content) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), content);
    git('add', file);
    git('commit', '-qm', `${file} ${content.length}`);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  put('a.test', 'start');
  git('branch', 'integration');
  writeFileSync(ledger, '');
  const ctx = { git: branch.gitIn(repo), gitAt: branch.gitIn, ledger: branch.fileLedger(ledger), now: Date.now, cwd: repo, main: 'main', removeFolders: true };
  branch.owner(ctx, 'pm', {});
  let n = 0;
  const receipt = (body) => {
    const file = join(x.L.dir, `proof-${++n}.json`);
    writeFileSync(file, JSON.stringify(body));
    return file;
  };
  const tip = (name) => git('rev-parse', `refs/heads/${name}`);
  // One commit on a branch; the repository is left on main.
  const commit = (name, file, content = `${name} ${++n}`) => {
    git('checkout', '-q', name);
    const made = put(file, content);
    git('checkout', '-q', 'main');
    return made;
  };
  const open = (name, { owner = `w${++n}`, base } = {}) => branch.open(ctx, name, { reason: 'test', owner, tests: 'a.test', base });
  const ready = (name, more = {}) => branch.ready(ctx, name, { compile: receipt({ sha: tip(name), exitCode: 0 }), ...more });
  const joinIt = (name, readBy = 'reader', more = {}) => branch.join(ctx, name, { as: 'pm', readBy, readLines: true,
    noRecord: 'test', skillsChecked: 'test', ...more });
  const tested = (at = tip('integration'), verdict = 'PASS') => receipt({ commit: at, verdict, ran: 1 });
  const ship = (names, more = {}) => branch.ship(ctx, { as: 'pm', verdict: [names].flat().map((name) => `${name}: pass`).join('\n'),
    testReceipt: tested(), bundleDir: join(x.L.dir, 'bundles'), ...more });
  const takeout = (name) => branch.takeout(ctx, name, { reason: 'red' });
  const close = (name) => branch.close(ctx, name, { bundleDir: join(x.L.dir, 'bundles') });
  const rows = () => ctx.ledger.read();
  return { repo, ledger, ctx, git, put, commit, open, ready, join: joinIt, ship, takeout, close, tip, rows, receipt, tested };
}
