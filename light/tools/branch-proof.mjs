// Receipts: what shows that exactly this commit compiled, and that it was tested with nothing newly failing.
// Anything that is not plainly a pass is refused; what did not run is never a pass.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { refuse } from './branch-refusal.mjs';

const short = (sha) => String(sha).slice(0, 9);

/** A run record as the repo writes it: pc-run.mjs's JSON {sha, exitCode, command}, a verify verdict {commit, verdict}, or the PC runner's key=value lines (rc=, head=). */
export function readReceipt(file) {
  if (!file || !fs.existsSync(file)) refuse(`the receipt ${file ?? '(none given)'} does not exist`);
  const bytes = fs.readFileSync(file);
  const fileSha256 = createHash('sha256').update(bytes).digest('hex'); // of the very bytes parsed below
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  let j = null;
  try { j = JSON.parse(text); } catch { /* key=value lines */ }
  if (j && typeof j === 'object') {
    return { ...j, sha: j.sha ?? j.commit ?? j.head ?? null, rc: j.exitCode ?? j.rc ?? j.code ?? null, verdict: j.verdict ?? null, command: Array.isArray(j.command) ? j.command.join(' ') : j.command ?? null, nativeRc: j.nativeExitCode ?? null, fileSha256 };
  }
  const kv = Object.fromEntries(text.split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
  return { ...kv, sha: kv.head ?? kv.sha ?? kv.commit ?? null, rc: kv.rc ?? null, verdict: kv.verdict ?? null, command: kv.command ?? null, fileSha256 };
}

/** The receipt must name exactly this commit and show exit code 0. */
export function checkCompile(file, tip) {
  const r = readReceipt(file);
  if (!r.sha) refuse(`the receipt ${file} names no commit`);
  if (r.sha !== tip) refuse(`the receipt ${file} is for commit ${short(r.sha)}, but the branch tip is ${short(tip)}: the commit differs`);
  if (r.rc === null || !/^-?\d+$/.test(String(r.rc))) refuse(`the receipt ${file} has no numeric exit code`);
  if (Number(r.rc) !== 0) refuse(`the receipt ${file} shows rc=${r.rc}, not rc=0: the compile did not pass`);
  if (r.nativeRc != null && Number(r.nativeRc) !== 0) refuse(`the receipt ${file} shows nativeExitCode=${r.nativeRc}: the compile did not pass`);
  return r;
}

/** Only a missing field, an empty list or 0 says "none"; any other form names something. */
const none = (x) => x === undefined || x === 0 || x === '0' || (Array.isArray(x) && !x.length);
/** PASS or NOT-WORSE for exactly this commit, with a count of at least one test run, and nothing newly failing or not run. */
export function checkTests(file, tip, inMain = null) {
  const r = readReceipt(file);
  const no = (why) => refuse(`the test receipt ${file} ${why}`);
  if (!r.sha) no('names no commit');
  if (r.sha !== tip) no(`is for commit ${short(r.sha)}, but the batch tip is ${short(tip)}: the commit differs`);
  const v = String(r.verdict ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!['pass', 'not-worse'].includes(v) || !none(r.newlyFailing)) no(`does not show nothing newly failing (verdict ${r.verdict ?? 'none'})`);
  if (!none(r.notRun)) no(`lists tests that did not run: ${[r.notRun].flat().join(', ')}`);
  if (!(Number.isInteger(Number(r.ran)) && Number(r.ran) >= 1)) no('does not say that at least one test ran (ran)');
  if (inMain) for (const c of r.baselineCommits ?? []) if (!inMain(c)) no(`compares against ${short(c)}, which is not in main`);
  return r;
}
