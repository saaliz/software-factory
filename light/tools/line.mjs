#!/usr/bin/env node
// The line's config: factory/line.json, every project name the line tools read (schema factory/line@1, factory/schemas/line.v1.schema.json).
// The tools hold no project names; they call loadLine() and use what it compiles. A value still in angle brackets (<...>) is refused.
//   node factory/tools/line.mjs [<project root>]       "line holds", or each problem (exit 1)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LINE_FILE = 'factory/line.json';

/** The schema checker: factory/schemas/validate.mjs in a project, core/schemas/validate.mjs in the kit. */
async function validator() {
  const f = [path.join(HERE, '..', 'schemas', 'validate.mjs'), path.join(HERE, '..', '..', 'core', 'schemas', 'validate.mjs')].find((x) => fs.existsSync(x));
  if (!f) throw new Error('no schema checker next to the tools (factory/schemas/validate.mjs): reinstall the kit');
  return (await import(pathToFileURL(f).href)).validate;
}

/** Paths of every value that is still a template placeholder: a whole string in angle brackets. */
export function placeholders(v, at = '') {
  if (typeof v === 'string') return /^<[\s\S]*>$/.test(v.trim()) ? [at || '(root)'] : [];
  if (Array.isArray(v)) return v.flatMap((x, i) => placeholders(x, `${at}[${i}]`));
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => (k === '_' ? [] : placeholders(x, at ? `${at}.${k}` : k)));
  return [];
}

/** Fills {slot}s from vars; a slot with no value is an error, so a typo in line.json never runs as text. */
export function fill(tpl, vars) {
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => {
    if (vars[k] === undefined || vars[k] === null) throw new Error(`line.json: no value for {${k}} in "${tpl}"`);
    return String(vars[k]);
  });
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A template as a regular expression with one named group per slot ({module} -> (?<module>...)). */
export function templateRegex(tpl) {
  const seen = new Set();
  const src = String(tpl).split(/(\{\w+\})/).map((p) => {
    const m = /^\{(\w+)\}$/.exec(p);
    if (!m) return esc(p);
    if (seen.has(m[1])) return `\\k<${m[1]}>`;
    seen.add(m[1]);
    return m[1] === 'k' ? '(?<k>\\d+)' : `(?<${m[1]}>[^/]+?)`;
  }).join('');
  return new RegExp(`^${src}$`);
}

/** The compiled config: the raw fields, plus rx (compiled patterns) and the item name helpers. */
export function compileLine(raw, { root = process.cwd() } = {}) {
  const re = (s, f = '') => (s ? new RegExp(s, f) : null);
  const list = (xs, f = '') => (xs ?? []).map((s) => new RegExp(s, f));
  const items = { gateState: '{state}/gate-state.json', ...raw.items };
  const folderTpl = fill(items.folder, { module: '{module}', k: '{k}', state: raw.state });
  const L = {
    ...raw,
    root,
    items,
    rx: {
      id: new RegExp(`^(?:${raw.criterion.id})$`),
      idIn: new RegExp(raw.criterion.id, 'g'),
      marker: new RegExp(raw.criterion.marker, 'g'),
      method: new RegExp(raw.tests.method),
      short: new RegExp(items.short),
      folder: templateRegex(folderTpl),
      testPaths: list(raw.tests.paths),
      records: list(raw.records?.paths),
      seals: list(raw.records?.seals),
      plans: list(raw.records?.plans),
      stale: list(raw.freshness?.stale),
      moduleOfTest: list(raw.triage?.moduleOfTest),
      infraTest: re(raw.infra?.test, 'i'),
      infraGate: re(raw.infra?.gate, 'i'),
      cfProduct: re(raw.counterfactual?.product),
      cfTests: re(raw.counterfactual?.tests, 'i'),
      cfDoubles: re(raw.counterfactual?.doubles, 'i'),
      ffExpected: re(raw.failFirst?.expected, 'i'),
      ffWrong: re(raw.failFirst?.wrong, 'i'),
      ffNotBuilt: re(raw.failFirst?.notBuilt, 'i'),
    },
  };
  /** The names of one item: { module, k, job, folder, plan, suite, name }. */
  L.item = (module, k) => {
    const v = { module, k, state: raw.state };
    const folder = fill(items.folder, v);
    const w = { ...v, folder };
    return { module, k: String(k), job: fill(items.job, w), folder, plan: fill(items.plan, w), suite: fill(items.suite, w), name: fill(items.name, w) };
  };
  /** { module, k } of an item folder, or null. */
  L.folderParts = (p) => { const m = L.rx.folder.exec(String(p).replace(/\\/g, '/')); return m ? { module: m.groups.module, k: m.groups.k } : null; };
  L.path = (tpl, vars = {}) => path.join(root, fill(tpl, { state: raw.state, ...vars }));
  L.isTestPath = (p) => { const x = String(p).replace(/\\/g, '/'); return L.rx.testPaths.some((r) => r.test(x)); };
  L.isFreshChange = (paths) => !paths.some((p) => L.rx.stale.some((r) => r.test(String(p).replace(/\\/g, '/'))));
  return L;
}

/** The main checkout of the checkout at dir: where the line's state lives, shared by every worktree. */
export function mainRoot(dir = process.cwd()) {
  const r = spawnSync('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], { encoding: 'utf8' });
  const [top, common] = r.status === 0 ? r.stdout.trim().split(/\r?\n/) : [];
  const same = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === '';
  // a folder that is not itself a checkout (say, inside another repository) is its own root
  return top && common && same(top, dir) ? path.resolve(common, '..') : path.resolve(dir);
}

/** Problems with a line.json document: the schema's, then every placeholder left. [] when it holds. */
export async function lineProblems(doc) {
  const validate = await validator();
  const out = validate('line', doc);
  for (const p of placeholders(doc)) out.push(`${p}: still a placeholder; fill it in`);
  // a pattern whose group 1 the tools read must have one, or the first match would throw
  const groups = (src) => { try { return new RegExp(`${src}|`).exec('').length - 1; } catch { return null; } };
  for (const [at, src] of [['criterion.marker', doc?.criterion?.marker], ['tests.method', doc?.tests?.method], ...(doc?.triage?.moduleOfTest ?? []).map((x, i) => [`triage.moduleOfTest[${i}]`, x])]) {
    if (typeof src === 'string' && groups(src) === 0) out.push(`${at}: needs a capture group (group 1 is what the tools read)`);
  }
  if (doc?.items?.short) { try { const g = new RegExp(doc.items.short).source; if (!/\(\?<module>/.test(g) || !/\(\?<k>/.test(g)) out.push('items.short: needs the named groups module and k'); } catch { /* the schema said so */ } }
  return out;
}

/** Reads, checks and compiles the line of a project. Throws one error that lists every problem. */
export async function loadLine(root = mainRoot(), file = path.join(root, LINE_FILE)) {
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { throw new Error(`${file}: ${e.code === 'ENOENT' ? 'missing; install it from the kit (core/line.template.json) and fill it in' : e.message}`); }
  const problems = await lineProblems(doc);
  if (problems.length) throw new Error(`${file} does not hold:\n  ${problems.join('\n  ')}`);
  return compileLine(doc, { root });
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] ?? mainRoot());
  try { const L = await loadLine(root); console.log(`line holds: ${L.project} (${path.join(root, LINE_FILE)})`); }
  catch (e) { console.error(e.message); process.exit(1); }
}
