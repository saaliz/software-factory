// The process as a map a script can follow: for each station, the skill to load (and, where the step lives in a skill's
// references, the reference: "skill": "factory", "reference": "spec" is factory/skills/factory/references/spec.md), who may
// do it, the command that lets work in and the command that proves it is done. The map is factory/process.json; the skills
// hold the how. A station with no "reference" names only its skill, so an older map still reads.
//   node factory/tools/process.mjs                      the whole map, in order
//   node factory/tools/process.mjs work/<item>          where this work item stands: its station, the skill, the next command
//   node factory/tools/process.mjs --plan <plan.md>     where this plan stands: whether it holds, and its next open step
//   node factory/tools/process.mjs --check              the map itself: every skill, reference and tool it names is installed (exit 1 if not)
// It decides nothing itself: the gate says where an item stands and the plan check says whether a plan holds.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { state } from './gate.mjs';
import { planProblems } from './plan.mjs';

export const MAP = 'factory/process.json';
export function readMap(root, file = MAP) {
  const at = path.resolve(root, file);
  if (!fs.existsSync(at)) throw new Error(`no process map at ${file}: install it from the kit, or name one`);
  return JSON.parse(fs.readFileSync(at, 'utf8'));
}

const checks = (st) => [['enter', st.enter], ['exit', st.exit], ['each', st.each]].filter(([, c]) => c);
const fill = (text, vars) => text.replace(/<(item|plan|n)>/g, (m, k) => vars[k] ?? m);

/** Every problem with the map: its shape, and each skill, reference and tool it names. [] when it holds. */
export function mapProblems(map, { skillExists, toolExists, referenceExists = () => true }) {
  const out = [];
  if (map.version !== 1) out.push(`version ${JSON.stringify(map.version)}: this script reads version 1`);
  if (!Array.isArray(map.stations) || !map.stations.length) return [...out, 'no stations'];
  const seen = new Set(), gates = new Map();
  for (const st of map.stations) {
    const at = `station "${st.id ?? '?'}"`;
    if (!st.id || !/^[a-z][a-z0-9-]*$/.test(st.id)) out.push(`${at}: an id in lower case, with hyphens`);
    if (seen.has(st.id)) out.push(`${at}: written twice`);
    seen.add(st.id);
    for (const k of ['does', 'skill', 'who']) if (!st[k] || typeof st[k] !== 'string') out.push(`${at}: no "${k}"`);
    if (st.skill && !skillExists(st.skill)) out.push(`${at}: the skill "${st.skill}" is not installed`);
    if (st.reference !== undefined && (typeof st.reference !== 'string' || !/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)*$/.test(st.reference))) out.push(`${at}: a "reference" is a name in lower case, with hyphens, such as "spec"`);
    else if (st.reference && st.skill && skillExists(st.skill) && !referenceExists(st.skill, st.reference)) out.push(`${at}: the reference "${st.reference}" of the skill "${st.skill}" is not installed (${referencePath(st.skill, st.reference)})`);
    if (!st.exit) out.push(`${at}: no exit: the command that proves the station is done, or a "reading" that says who reads what`);
    for (const [name, c] of checks(st)) {
      if (c.command) {
        if (!c.prints) out.push(`${at}, ${name}: the command names nothing it "prints", so nothing can be checked`);
        for (const tool of c.command.match(/factory\/tools\/[\w.-]+/g) ?? []) if (!toolExists(tool)) out.push(`${at}, ${name}: ${tool} is not installed`);
      } else if (!c.reading) out.push(`${at}, ${name}: neither a "command" nor a "reading"`);
    }
    for (const g of st.gate ?? []) {
      if (gates.has(g)) out.push(`${at}: the gate's "${g}" is already taken by station "${gates.get(g)}"`);
      gates.set(g, st.id);
    }
  }
  for (const g of ['item', 'tests', 'build', 'prove', 'review', 'release']) if (!gates.has(g)) out.push(`no station takes the gate's "${g}": an item standing there would have no skill`);
  for (const a of map.anytime ?? []) {
    if (!a.when || !a.skill) out.push('an "anytime" line needs "when" and "skill"');
    else if (!skillExists(a.skill)) out.push(`anytime: the skill "${a.skill}" is not installed`);
  }
  return out;
}

const skillPath = (name) => `factory/skills/${name}/SKILL.md`;
const referencePath = (skill, ref) => `factory/skills/${skill}/references/${ref}.md`;
/** The station's lines that say what to load: its skill, then its reference when it names one. */
const loads = (st, indent = '') => [`${indent}skill: ${skillPath(st.skill)}`, ...(st.reference ? [`${indent}reference: ${referencePath(st.skill, st.reference)}`] : [])];
const line = (label, c, vars) => (c.command ? `${label}: ${fill(c.command, vars)}   (prints "${c.prints}")` : `${label}: a reading - ${c.reading}`);

/** Where a work item stands: { station, skill, lines } from the gate's own answer. */
export function whereItem(root, item, map) {
  const g = state(root, item);
  const vars = { item };
  if (g.next === 'done') return { next: 'done', lines: [`${item} is released: nothing is next`] };
  if (g.next === 'stopped') return { next: 'stopped', lines: [`${item} is stopped: the seal is broken`, ...g.reasons.map((r) => `  ${r}`), 'A sealed file changed. Put it back, or reseal with the reason: factory/skills/factory/references/sealed-tests.md'] };
  const st = map.stations.find((s) => (s.gate ?? []).includes(g.next));
  if (!st) return { next: g.next, lines: [`the gate says "${g.next}" and no station in ${MAP} takes it`] };
  const lines = [`${item}: station ${st.id} - ${st.does}`, ...loads(st), `who: ${st.who}`];
  if (g.reasons.length) lines.push('the gate says:', ...g.reasons.map((r) => `  ${r}`));
  if (st.enter && g.next !== 'prove') lines.push(line('before starting', st.enter, vars));
  lines.push(line('done when', st.exit, vars));
  return { next: g.next, station: st.id, skill: st.skill, ...(st.reference ? { reference: st.reference } : {}), lines };
}

/** Where a plan stands: whether it holds, and its next open step. */
export function wherePlan(root, plan, map) {
  const st = map.stations.find((s) => s.id === 'plan') ?? map.stations[0];
  const r = planProblems(fs.readFileSync(path.resolve(root, plan), 'utf8'));
  const lines = [`${plan}: station ${st.id} - ${r.summary}`, ...loads(st)];
  if (r.problems.length) return { holds: false, lines: [...lines, `the plan does not hold yet (${r.problems.length}):`, ...r.problems.map((p) => `  ${p}`), line('done when', st.exit, { plan })] };
  const open = r.list.find((x) => !x.done);
  if (!open) return { holds: true, lines: [...lines, 'every step is checked off: the plan is done'] };
  lines.push(`next open step: ${open.id}`);
  if (st.each) lines.push(line('before dispatching it', st.each, { plan, n: open.id }));
  return { holds: true, step: open.id, lines };
}

export function describe(map) {
  const out = [];
  map.stations.forEach((st, i) => {
    out.push(`${i + 1}. ${st.id} - ${st.does}`, ...loads(st, '   '), `   who: ${st.who}`);
    for (const [name, c] of checks(st)) out.push(`   ${line({ enter: 'before starting', exit: 'done when', each: 'before each step' }[name], c, {})}`);
  });
  if (map.anytime?.length) out.push('At any station:', ...map.anytime.map((a) => `   ${a.when}: ${skillPath(a.skill)}`));
  return out;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const root = process.cwd();
  const usage = 'usage: process.mjs [work/<item> | --plan <plan.md> | --check]';
  let map;
  try { map = readMap(root); } catch (e) { console.error(e.message); process.exit(2); }
  if (args[0] === '--check') {
    const problems = mapProblems(map, { skillExists: (n) => fs.existsSync(path.join(root, skillPath(n))), referenceExists: (n, r) => fs.existsSync(path.join(root, referencePath(n, r))), toolExists: (t) => fs.existsSync(path.join(root, t)) });
    if (!problems.length) { console.log(`the process holds: ${map.stations.length} stations, every skill, reference and tool installed`); process.exit(0); }
    problems.forEach((p) => console.error(p)); process.exit(1);
  }
  if (args[0] === '--plan') {
    if (!args[1] || !fs.existsSync(path.resolve(root, args[1]))) { console.error(args[1] ? `no plan at ${args[1]}` : usage); process.exit(2); }
    const r = wherePlan(root, args[1], map);
    r.lines.forEach((l) => console.log(l)); process.exit(r.holds ? 0 : 1);
  }
  if (args[0]?.startsWith('--') || args.length > 1) { console.error(usage); process.exit(2); }
  if (!args[0]) { describe(map).forEach((l) => console.log(l)); process.exit(0); }
  const r = whereItem(root, args[0], map);
  r.lines.forEach((l) => console.log(l));
  process.exit(r.next === 'stopped' ? 1 : 0);
}
