// Finished routes whose generated "not built" placeholder is still beside them. A placeholder with no finished twin is
// honest (not built) and is listed only with --all. A route it cannot read is listed as "not compared" and is never
// passed over. It reads files and changes nothing.
//   node factory/tools/placeholders.mjs <checkout> [--all]   exit 0 no leftover, 1 leftovers or routes not compared, 2 cannot tell
// Settings, in the checkout's factory/harness.json. Without the section it exits 2: nothing was checked.
//   "placeholders": {
//     "files": "<glob of the placeholder files>",            a glob or a list of globs, as everywhere below
//     "entry": "<regex: one placeholder, with named groups verb, path, name; var to follow built.group here too>",
//     "built": { "files": "<glob of the hand-written route files>",
//                "entry": "<regex: one finished route, with named groups verb, path; var for a route on a group;
//                          append for a variable added to the path (end the regex after it, so that a longer
//                          expression does not match by its first literal)>",
//                "group": "<optional regex: a route group, with named groups var, parent, prefix>",
//                "loop": "<optional regex: a loop over literal values, with named groups var, values; each quoted
//                          value gives one route where the loop's var is appended>",
//                "any": "<optional, advised: a regex matching every route declaration; one that entry does not read
//                          is listed as not compared>" },
//     "scope": "<optional regex over a file's path, group scope: twins are sought only inside one scope, such as a module>",
//     "ignore": ["<optional globs not to read, such as build output>"]
//   }
// A group handed to another file takes its prefix with it, so a finished route also counts under any prefix that a group
// declares in the same scope. Only a whole declared prefix is added: /me/entries is not the twin of /entries.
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
  return {
    files: globs(s.files, 'files'),
    entry: regex(s.entry, 'entry', ['verb', 'path', 'name']),
    builtFiles: globs(s.built?.files, 'built.files'),
    builtEntry: regex(s.built?.entry, 'built.entry', ['verb', 'path']),
    group: s.built?.group === undefined ? null : regex(s.built.group, 'built.group', ['var', 'parent', 'prefix']),
    loop: s.built?.loop === undefined ? null : regex(s.built.loop, 'built.loop', ['var', 'values']),
    any: s.built?.any === undefined ? null : regex(s.built.any, 'built.any'),
    scope: s.scope === undefined ? null : regex(s.scope, 'scope', ['scope'], ''),
    ignore: s.ignore === undefined ? [] : globs(s.ignore, 'ignore'),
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

/**
 * { routes, prefixes, unread } of one file's text. A group or loop variable means its nearest declaration above the line that uses
 * it. unread holds the line of every declaration that could not be read as a path.
 */
function routesIn(text, entry, { group, loop, any }) {
  const groups = group ? [...text.matchAll(group)] : [];
  const loops = loop ? [...text.matchAll(loop)] : [];
  const nearest = (found, name, before) => found.findLast((d) => d.groups.var === name && d.index < before);
  const prefixed = (name, before, route) => {
    const g = nearest(groups, name, before);
    return g ? prefixed(g.groups.parent, g.index, `${g.groups.prefix}/${route}`) : route;
  };
  const line = (at) => text.slice(0, at).split('\n').length;
  const routes = [];
  const unread = new Set();
  const read = [...text.matchAll(entry)];
  for (const m of read) {
    const { verb, path: written, name, append } = m.groups;
    let ends = [''];
    if (append) ends = [...(nearest(loops, append, m.index)?.groups.values.matchAll(/"([^"]*)"/g) ?? [])].map((v) => v[1]);
    if (!ends.length) unread.add(line(m.index));
    for (const end of ends) {
      const full = m.groups.var ? prefixed(m.groups.var, m.index, written + end) : written + end;
      routes.push({ verb: verb.toUpperCase(), path: shape(full), written: written + end, name });
    }
  }
  for (const a of any ? text.matchAll(any) : []) {
    if (!read.some((m) => m.index < a.index + a[0].length && a.index < m.index + m[0].length)) unread.add(line(a.index));
  }
  const prefixes = groups.map((g) => shape(prefixed(g.groups.parent, g.index, g.groups.prefix))).filter(Boolean);
  return { routes, prefixes, unread: [...unread].sort((x, y) => x - y) };
}

/** { leftovers, open, built, unread }: placeholders with and without a finished twin, finished routes read, declarations not. */
export function placeholders(root, config) {
  const s = settings(config);
  const all = walk(root, s.ignore).sort();
  const stubFiles = all.filter((f) => matches(f, s.files));
  const builtFiles = all.filter((f) => matches(f, s.builtFiles) && !matches(f, s.files));
  if (!stubFiles.length) throw Error('no file matches "placeholders.files": nothing was checked');
  if (!builtFiles.length) throw Error('no file matches "placeholders.built.files": nothing was checked');
  const unread = [];
  const prefixes = new Map(); // scope -> the prefixes its groups declare
  const read = (files, entry, how) => files.flatMap((file) => {
    const scope = s.scope?.exec(file)?.groups.scope ?? '';
    const found = routesIn(fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, ''), entry, how);
    unread.push(...found.unread.map((n) => `${file}:${n}`));
    if (how.group) prefixes.set(scope, new Set([...(prefixes.get(scope) ?? []), ...found.prefixes]));
    return found.routes.map((r) => ({ ...r, file, scope }));
  });
  const stubs = read(stubFiles, s.entry, { group: s.group });
  const built = read(builtFiles, s.builtEntry, s);
  if (stubs.length && !built.length && !unread.length) throw Error('"placeholders.built" finds no finished route, so no twin could be found: check its settings');
  const twins = (p, b) => p.verb === b.verb && p.scope === b.scope &&
    (p.path === b.path || [...(prefixes.get(b.scope) ?? [])].some((prefix) => p.path === `${prefix}/${b.path}`));
  const leftovers = [];
  const open = [];
  for (const p of stubs) {
    const twin = built.find((b) => twins(p, b));
    if (twin) leftovers.push({ ...p, twin: twin.file });
    else open.push(p);
  }
  return { leftovers, open, built: built.length, unread };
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
  for (const at of found.unread) say(`not compared: ${at}`);
  say(`${found.leftovers.length} leftover placeholder(s), ${found.open.length} not built, ${found.built} finished route(s) read, ${found.unread.length} not compared`);
  return found.leftovers.length || found.unread.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
