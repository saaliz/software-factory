// Finished routes whose generated "not built" placeholder is still beside them. A placeholder with no finished twin is
// honest (not built) and is listed only with --all. It reads files and changes nothing.
//   node factory/tools/placeholders.mjs <checkout> [--all]   exit 0 no leftover, 1 leftovers listed, 2 cannot tell
// Settings, in the checkout's factory/harness.json. Without the section it exits 2: nothing was checked.
//   "placeholders": {
//     "files": "<glob of the placeholder files>",            a glob or a list of globs, as everywhere below
//     "entry": "<regex: one placeholder, with named groups verb, path, name>",
//     "built": { "files": "<glob of the hand-written route files>",
//                "entry": "<regex: one finished route, with named groups verb, path and, for a route on a group, var>",
//                "group": "<optional regex: a route group, with named groups var, parent, prefix>" },
//     "scope": "<optional regex over a file's path, group scope: twins are sought only inside one scope, such as a module>",
//     "tail": 2,     optional: also a twin when one path ends the other and the shorter has at least this many segments,
//                    for prefixes set in another file than the route
//     "ignore": ["<optional globs not to read, such as build output>"]
//   }
// Paths compare without case or outer slashes, and any parameter ({id}, :id, <id>) equals any other.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matches } from './decisions.mjs';
import { loadConfig, filled } from './settings.mjs';

const USAGE = 'usage: placeholders.mjs <checkout> [--all]';

const shape = (p) => p.replace(/\{[^}]*\}|<[^>]*>|(?<=^|\/):\w+/g, '{}').split('/').filter(Boolean).join('/').toLowerCase();

const list = (v) => (Array.isArray(v) ? v : [v]);

function settings(config) {
  const s = config.placeholders;
  if (!s) throw Error('factory/harness.json has no "placeholders" section (or is not JSON): nothing was checked');
  const globs = (v, key) => {
    if (!list(v).every((g) => typeof g === 'string' && filled(g))) throw Error(`factory/harness.json: "placeholders.${key}" is missing`);
    return list(v);
  };
  const regex = (v, key, groups = [], flags = 'gm') => {
    if (typeof v !== 'string' || !filled(v)) throw Error(`factory/harness.json: "placeholders.${key}" is missing`);
    for (const g of groups) if (!v.includes(`(?<${g}>`)) throw Error(`factory/harness.json: "placeholders.${key}" has no named group "${g}"`);
    try { return new RegExp(v, flags); } catch (e) { throw Error(`factory/harness.json: "placeholders.${key}" is not a regular expression: ${e.message}`); }
  };
  if (s.tail !== undefined && !(Number.isInteger(s.tail) && s.tail > 0)) throw Error('factory/harness.json: "placeholders.tail" is not a whole number above 0');
  return {
    files: globs(s.files, 'files'),
    entry: regex(s.entry, 'entry', ['verb', 'path', 'name']),
    builtFiles: globs(s.built?.files, 'built.files'),
    builtEntry: regex(s.built?.entry, 'built.entry', ['verb', 'path']),
    group: s.built?.group === undefined ? null : regex(s.built.group, 'built.group', ['var', 'parent', 'prefix']),
    scope: s.scope === undefined ? null : regex(s.scope, 'scope', ['scope'], ''),
    ignore: s.ignore === undefined ? [] : globs(s.ignore, 'ignore'),
    tail: s.tail,
  };
}

/** Every file below root, as slash paths relative to it; links are not followed. */
function walk(root, ignore, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const at = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (e.name !== '.git' && e.name !== 'node_modules' && !matches(`${at}/x`, ignore)) out.push(...walk(root, ignore, at));
    } else if (e.isFile() && !matches(at, ignore)) out.push(at);
  }
  return out;
}

/** The routes of one file's text. A group variable means its nearest declaration above the line that uses it. */
function routes(text, entry, group) {
  const groups = group ? [...text.matchAll(group)] : [];
  const prefixed = (name, before, route) => {
    const g = groups.findLast((d) => d.groups.var === name && d.index < before);
    return g ? prefixed(g.groups.parent, g.index, `${g.groups.prefix}/${route}`) : route;
  };
  return [...text.matchAll(entry)].map((m) => {
    const route = m.groups.var ? prefixed(m.groups.var, m.index, m.groups.path) : m.groups.path;
    return { verb: m.groups.verb.toUpperCase(), path: shape(route), written: route, name: m.groups.name };
  });
}

function twins(a, b, tail) {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return tail !== undefined && short.split('/').length >= tail && long.endsWith(`/${short}`);
}

/** { leftovers, open, built }: placeholders with and without a finished twin, and how many finished routes were read. */
export function placeholders(root, config) {
  const s = settings(config);
  const all = walk(root, s.ignore).sort();
  const stubFiles = all.filter((f) => matches(f, s.files));
  const builtFiles = all.filter((f) => matches(f, s.builtFiles) && !matches(f, s.files));
  if (!stubFiles.length) throw Error('no file matches "placeholders.files": nothing was checked');
  if (!builtFiles.length) throw Error('no file matches "placeholders.built.files": nothing was checked');
  const read = (files, entry, group) => files.flatMap((file) => {
    const scope = s.scope?.exec(file)?.groups.scope ?? '';
    return routes(fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, ''), entry, group).map((r) => ({ ...r, file, scope }));
  });
  const stubs = read(stubFiles, s.entry, null);
  const built = read(builtFiles, s.builtEntry, s.group);
  if (stubs.length && !built.length) throw Error('"placeholders.built" finds no finished route, so no twin could be found: check its settings');
  const leftovers = [];
  const open = [];
  for (const p of stubs) {
    const twin = built.find((b) => b.verb === p.verb && b.scope === p.scope && twins(p.path, b.path, s.tail));
    if (twin) leftovers.push({ ...p, twin: twin.file });
    else open.push(p);
  }
  return { leftovers, open, built: built.length };
}

export function main(argv, { say = console.log } = {}) {
  const flags = argv.filter((a) => a.startsWith('-'));
  const [checkout, ...more] = argv.filter((a) => !a.startsWith('-'));
  if (!checkout || more.length || flags.some((f) => f !== '--all')) { say(USAGE); return 2; }
  const root = path.resolve(checkout);
  let found;
  try {
    if (!fs.statSync(root).isDirectory()) throw Error(`${checkout} is not a folder`);
    found = placeholders(root, loadConfig(root).config);
  } catch (e) { say(e.message); return 2; }
  const line = (p) => `${p.verb} ${p.written} (${p.name}) in ${p.file}`;
  for (const p of found.leftovers) say(`leftover: ${line(p)}, finished in ${p.twin}`);
  if (flags.length) for (const p of found.open) say(`not built: ${line(p)}`);
  say(`${found.leftovers.length} leftover placeholder(s), ${found.open.length} not built, ${found.built} finished route(s) read`);
  return found.leftovers.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
