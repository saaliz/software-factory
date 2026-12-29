// The blocked-work scan: everything that cannot move, what kind of block it is, and who unblocks it.
//   node factory/tools/blocked.mjs [--plans <folder or file>]... [--hours <n>] [--verify] [--json]
// It reads only what a script can read: the work items under work/ (through the gate) and the plans it is given
// (through the plan check; default folder: plans/). It decides nothing. The routing is in the council skill:
// a gap goes to the council at its smallest size, a decision that is the owner's goes to the owner with the
// council's recommendation, and what a builder, a test writer or the orchestrator can fix goes to them.
//   --hours <n>  also list work items no commit has touched for n hours (default 24; 0 turns it off)
//   --verify     also run each plan's premise commands (they run through the shell; your own plans only)
// Exit 0 when nothing is blocked, 1 when something is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { state, itemProblems, gaps, proofProblems, fullRunHosts } from './gate.mjs';
import { planProblems, verifyPremises } from './plan.mjs';

// Who unblocks each kind, in the order the orchestrator takes them.
export const ROUTES = ['orchestrator', 'council', 'owner', 'test-writer', 'builder', 'spec'];
const posix = (p) => p.split(path.sep).join('/');
const short = (s, n = 80) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

/** Every work item folder under work/: one or two levels down, holding item.md. */
export function items(root) {
  const work = path.join(root, 'work');
  if (!fs.existsSync(work)) return [];
  const dirs = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'tmp').map((e) => path.join(d, e.name));
  const out = [];
  for (const d of dirs(work)) {
    if (fs.existsSync(path.join(d, 'item.md'))) out.push(d);
    else for (const dd of dirs(d)) if (fs.existsSync(path.join(dd, 'item.md'))) out.push(dd);
  }
  return out.map((d) => posix(path.relative(root, d))).sort();
}

/** Hours since anything in the item's folder was committed; its files' own times where there is no commit. */
export function idleHours(root, item, now = Date.now()) {
  const r = spawnSync('git', ['log', '-1', '--format=%ct', '--', item], { cwd: root, encoding: 'utf8' });
  let last = r.status === 0 && r.stdout.trim() ? Number(r.stdout.trim()) * 1000 : 0;
  const dir = path.join(root, item);
  for (const f of fs.readdirSync(dir)) { const s = fs.statSync(path.join(dir, f)); if (s.isFile()) last = Math.max(last, s.mtimeMs); }
  return (now - last) / 3600000;
}

/** The blocks of one work item. */
export function itemBlocks(root, item, { hours = 24, now = Date.now() } = {}) {
  const out = [];
  const add = (kind, route, what, extra = {}) => out.push({ where: item, kind, route, what, ...extra });
  const { problems, s } = itemProblems(root, item);
  const g = state(root, item);
  if (g.next === 'done') return out;
  if (g.next === 'item') { add('item-form', 'spec', `the work item does not hold: ${short(problems[0] ?? g.reasons[0] ?? '')}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`); return out; }
  const open = gaps(root, s).filter((x) => !x.answered);
  const forCouncil = open.filter((x) => !x.owner), forOwner = open.filter((x) => x.owner);
  if (forCouncil.length) add('gap', 'council', `${forCouncil.length} open ${forCouncil.length === 1 ? 'gap' : 'gaps'}: ${forCouncil.map((x) => `${x.id} ${short(x.text, 50)}`).join('; ')}`, { size: forCouncil.length === 1 ? 'ruling' : 'panel', ids: forCouncil.map((x) => x.id) });
  if (forOwner.length) add('owner-gap', 'owner', `${forOwner.length} for the owner: ${forOwner.map((x) => `${x.id} ${short(x.text, 50)}`).join('; ')}`, { ids: forOwner.map((x) => x.id) });
  if (g.next === 'stopped') add('broken-seal', 'test-writer', `the seal is broken: ${short(g.reasons[0] ?? '')}; put the file back, or reseal with the reason`);
  if (g.next === 'build' && g.reasons.some((r) => /^the review named/.test(r))) {
    // Each return from a review adds one "After the review:" line to the build note: a second return is a loop.
    const note = path.join(root, item, '3-build.md');
    const rounds = fs.existsSync(note) ? (fs.readFileSync(note, 'utf8').match(/^after the review:/gim) ?? []).length : 0;
    if (rounds >= 1) add('fix-loop', 'council', `the review is not clear after ${rounds} fix ${rounds === 1 ? 'round' : 'rounds'}: ${short(g.reasons[0])}; a panel decides: fix, split the item, or send it back to its plan`, { size: 'panel' });
    else add('review-not-clear', 'builder', short(g.reasons[0]));
  }
  if (g.reasons.some((r) => /the seal holds no red proof/.test(r))) add('no-red-proof', 'test-writer', 'the seal holds no red proof: show a test red against a broken copy, then seal.mjs --red');
  if (g.next === 'build' && g.reasons.some((r) => /^3-build\.md holds no line starting "Real path:"|^a real-path line is malformed/.test(r))) add('no-real-path', 'builder', short(g.reasons[0], 120));
  if (g.reasons.some((r) => /^the seal (names no real path|says ".*" is not built|holds no denied call)/.test(r))) add('no-sealed-real-path', 'test-writer', short(g.reasons.find((r) => /^the seal (names|says|holds no denied)/.test(r)), 120));
  if (g.next === 'prove') {
    const red = proofProblems(root, item).filter((r) => /proof is red/.test(r));
    if (red.length) add('red-proof', 'builder', short(red[0]));
  }
  if (g.next === 'prove' && g.reasons.some((r) => /^the whole run has not run/.test(r))) add('whole-run-held', 'orchestrator', `the whole run is limited to ${fullRunHosts(root).join(', ')}: prove the item there with node factory/tools/gate.mjs ${item} --prove`);
  if (hours > 0 && !out.length) {
    const idle = idleHours(root, item, now);
    if (idle >= hours) add('idle', 'orchestrator', `nothing has moved for ${Math.floor(idle)} hours; next is "${g.next}"`);
  }
  return out;
}

/** The blocks of one plan. */
export function planBlocks(root, file, { verify = false } = {}) {
  const out = [];
  const where = posix(path.relative(root, path.resolve(root, file)));
  const text = fs.readFileSync(path.resolve(root, file), 'utf8');
  if (/^\**status\**\s*:\**\s*done\b/im.test(text) || /\bstatus\**\s*:\**\s*done\b/i.test(text.split(/^#{2,4}\s/m)[0])) return out;
  const add = (kind, route, what, extra = {}) => out.push({ where, kind, route, what, ...extra });
  const r = planProblems(text);
  const openSteps = r.list.filter((x) => !x.done);
  if (r.list.length && !openSteps.length) return out;
  if (r.problems.length) { add('plan-form', 'orchestrator', `the plan does not hold: ${short(r.problems[0])}${r.problems.length > 1 ? ` (and ${r.problems.length - 1} more)` : ''}`); return out; }
  if (r.size === 'major') {
    const last = r.checks.at(-1);
    if (!last) add('plan-check', 'orchestrator', 'a major plan with no independent check: start one, read-only, on another model');
    else if (!last.clear) add('plan-check', 'orchestrator', `the last independent check is not CLEAR: ${short(last.text)}`);
  }
  for (const d of r.table.rows.filter((x) => x.open)) {
    const held = (d.blocks.match(/\d+[a-z]?/g) ?? []).filter((b) => openSteps.some((s) => s.id === b || s.id.replace(/[a-z]$/, '') === b));
    if (held.length) add('owner-decision', 'owner', `decision ${d.id} is open and holds step ${held.join(', ')}: ${short(d.decision, 60)} (recommended: ${short(d.recommendation, 50)})`, { ids: [d.id] });
  }
  if (verify) for (const p of verifyPremises(r.premises, root)) add('stale-premise', 'orchestrator', `${short(p, 140)}; re-plan what rests on it`);
  return out;
}

/** Every block in the project: { blocks, counted }. */
export function scan(root, { plans = ['plans'], hours = 24, verify = false, now = Date.now() } = {}) {
  const blocks = [];
  for (const item of items(root)) blocks.push(...itemBlocks(root, item, { hours, now }));
  const files = plans.flatMap((p) => {
    const at = path.resolve(root, p);
    if (!fs.existsSync(at)) return [];
    return fs.statSync(at).isDirectory() ? fs.readdirSync(at).filter((n) => n.endsWith('.md')).sort().map((n) => path.join(at, n)) : [at];
  });
  for (const f of files) blocks.push(...planBlocks(root, f, { verify }));
  return { blocks, counted: { items: items(root).length, plans: files.length } };
}

/** The scan as lines a person reads: one group per who unblocks it, and one council sitting per work item. */
export function report({ blocks, counted }) {
  const head = `${counted.items} work items and ${counted.plans} plans read`;
  if (!blocks.length) return [`nothing is blocked (${head})`];
  const out = [`${blocks.length} blocked (${head})`];
  const title = { orchestrator: 'for the orchestrator', council: 'for the council (factory/skills/council/SKILL.md, the smallest size that fits)', owner: 'for the owner, in one batch, each with a recommendation',
    'test-writer': 'for a test writer who did not build it', builder: 'for the builder', spec: 'for the spec step' };
  for (const route of ROUTES) {
    const mine = blocks.filter((b) => b.route === route);
    if (!mine.length) continue;
    out.push(`${title[route]}:`);
    for (const b of mine) out.push(`  ${b.where} [${b.kind}${b.size ? `, ${b.size}` : ''}] ${b.what}`);
  }
  return out;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const plans = [];
  let hours = 24, verify = false, json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--plans' && args[i + 1]) plans.push(args[++i]);
    else if (args[i] === '--hours' && /^\d+$/.test(args[i + 1] ?? '')) hours = Number(args[++i]);
    else if (args[i] === '--verify') verify = true;
    else if (args[i] === '--json') json = true;
    else { console.error('usage: blocked.mjs [--plans <folder or file>]... [--hours <n>] [--verify] [--json]'); process.exit(2); }
  }
  const r = scan(process.cwd(), { plans: plans.length ? plans : ['plans'], hours, verify });
  if (json) console.log(JSON.stringify(r, null, 2));
  else report(r).forEach((l) => console.log(l));
  process.exit(r.blocks.length ? 1 : 0);
}
