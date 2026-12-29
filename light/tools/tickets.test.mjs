// node --test light/tools/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parts, entries, prefix, parseTicket, readSet, setProblems, verifyOutside, parseCovers } from './tickets.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const T = (id, { title = 'A member does a thing', blocked = '- none', carries = `- Operations: \`${id}Op\`.`, writable = `- \`src/${id}\``, done = '' } = {}) =>
  `# ${id} · ${title}\n\n## What to build\nSomething a person can do.\n\n## Blocked by\n${blocked}\n\n## Carries\n${carries}\n\n## Writable paths\n${writable}\n${done ? `\n## Done when\n${done}\n` : ''}`;
const set = (...texts) => texts.map((t) => parseTicket(t, `${t.match(/^# (\S+)/)[1]}-words.md`));
const said = (...texts) => setProblems(set(...texts)).problems.join('\n');

test('a set whose tickets name their blockers, carry different things and write different paths holds, in waves', () => {
  const r = setProblems(set(
    T('MS-1-01', { carries: '- Tables: `app.tag`.\n- Ports: `ITagStore`.' }),
    T('MS-1-02', { blocked: '- [MS-1-01 · tags](MS-1-01-words.md): it needs `ITagStore` and `app.tag`.' }),
    T('MS-1-03', { blocked: '- MS-1-01.\n- Outside this milestone: the upload route - check: `git grep -c "MapPost(\\"/upload\\"" main -- src` => 1' }),
    T('MS-1-04', { blocked: '- MS-1-02 and MS-1-03.' }),
  ));
  assert.deepEqual(r.problems, []);
  assert.equal(r.summary, '4 tickets, 4 blocking edges, 1 outside blockers');
  assert.deepEqual(r.waves.map((w) => w.map((t) => t.id)), [['MS-1-01'], ['MS-1-02', 'MS-1-03'], ['MS-1-04']]);
});

test('parts are read from headings and from bold labels, as real tickets write them, and a label inside a part ends it', () => {
  const text = '# MS-V3-01 · Tags\n\n## Blocked by\n\n- None inside this milestone.\n- Outside this milestone: T-F0-016.\n\n**Absorbs:** T-V3-001, MS-V3-02.\n\n## Done when\n\n- [ ] It works.\n\n**Writable paths:** `code/modules/ingestion`, `code/services/api/**`; plus the wiring paths.\n\nMore prose about `other/place`.\n\n## Carries\n\nThe inventory.\n\n- Operations: `createTag`, `askQuestion` (part).\n';
  const p = parts(text);
  assert.deepEqual(entries(p.blockedBy), ['- None inside this milestone.', '- Outside this milestone: T-F0-016.']);
  const t = parseTicket(text, 'docs/tasks/MS-V3-01-tag-vocabulary.md');
  assert.equal(t.id, 'MS-V3-01');
  assert.deepEqual(t.aliases, ['MS-V3-01', 'MS-V3-01-tag-vocabulary']);
  assert.deepEqual(t.writable, ['code/modules/ingestion', 'code/services/api']);
  assert.deepEqual([...t.carries], [['createTag', false], ['askQuestion', true]]);
  assert.equal(parseTicket('# The work item in words\n\n## Blocked by\n- none\n', 'work/03-cited-answers/item.md').id, '03-cited-answers');
  assert.equal(prefix('./src/api/**/*.cs'), 'src/api');
  assert.deepEqual(entries(['IAM `src/a`, the contract.', '<!-- a comment -->']), ['IAM `src/a`, the contract.']);
});

test('a ticket with a part missing or empty is refused', () => {
  const bare = said('# MS-1-01 · Tags\n\n## What to build\nA thing.\n\n## Blocked by\n\n## Carries\nThe inventory.\n');
  assert.match(bare, /MS-1-01 has no "Writable paths" part/);
  assert.match(bare, /MS-1-01: Blocked by is empty/);
  assert.match(bare, /MS-1-01: Carries names nothing in backticks/);
  assert.match(said('# MS-1-02 · Tags\n\n## Carries\n- none\n\n## Writable paths\n- none\n'), /^MS-1-02 has no "Blocked by" part: the tickets and outside things it waits for, or "none"$/);
});

test('a blocker that is no ticket of the set must carry a check; a command or a reading both count, the word alone does not', () => {
  const r = said(T('MS-1-01', { blocked: '- Outside this milestone: T-F0-016, T-F0-037.' }));
  assert.match(r, /MS-1-01: a blocker names no ticket of this set and has no check: Outside this milestone: T-F0-016, T-F0-037\./);
  assert.equal(said(T('MS-1-01', { blocked: '- Outside: the tenant tables (T-F0-016) - check: read db/schema.sql:40 at 0c8ca93e' })), '');
  assert.equal(said(T('MS-1-01', { blocked: '- Outside: the customer test tenant, checked by `node tools/tenant.mjs --ping` => ok' })), '');
  assert.match(said(T('MS-1-01', { blocked: '- Outside: the health check service of the gateway' })), /has no check/);
  assert.equal(said(T('MS-1-01', { blocked: '- None inside this milestone.\n- Outside this milestone: None.' })), '', 'a line that ends in none names nothing to wait for');
});

test('--verify runs each outside check and names the ticket whose blocker has not landed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-tickets-'));
  const has = (f) => `node -e "process.exit(require('fs').existsSync('${f}')?0:1)"`;
  const tickets = set(T('MS-1-01', { blocked: `- Outside: the store - check: \`${has('store.txt')}\` => exit 0` }), T('MS-1-02', { blocked: '- MS-1-01.\n- Outside: a decision - check: read decisions/d1.md' }));
  const r = setProblems(tickets);
  assert.deepEqual(r.problems, []);
  const late = verifyOutside(tickets, r.of, dir);
  assert.equal(late.length, 1);
  assert.match(late[0], /^MS-1-01 waits on an outside blocker that has not landed: `node -e .*should give exit 0; it exited 1/);
  fs.writeFileSync(path.join(dir, 'store.txt'), '');
  assert.deepEqual(verifyOutside(tickets, r.of, dir), []);
});

test('what a ticket says it needs from a blocker must be in that blocker\'s Carries', () => {
  const r = said(T('MS-1-01', { carries: '- Tables: `app.tag`.' }), T('MS-1-02', { blocked: '- MS-1-01: it needs `app.tag` and the replay store `IReplayStore`.' }));
  assert.match(r, /^MS-1-02 needs `IReplayStore` from MS-1-01, which does not carry it/);
  assert.doesNotMatch(r, /app\.tag/);
});

test('a loop, a ticket that waits for itself and two files with one id are refused', () => {
  const loop = said(T('MS-1-01', { blocked: '- MS-1-03.' }), T('MS-1-02', { blocked: '- MS-1-01.' }), T('MS-1-03', { blocked: '- MS-1-02.' }), T('MS-1-04', { blocked: '- MS-1-03.' }));
  assert.match(loop, /a loop in Blocked by: MS-1-01 -> MS-1-03 -> MS-1-02 -> MS-1-01/);
  assert.equal(loop.match(/a loop/g).length, 1);
  assert.match(said(T('MS-1-01', { blocked: '- MS-1-01.' })), /MS-1-01 is blocked by itself/);
  assert.match(setProblems([parseTicket(T('MS-1-01'), 'a/MS-1-01.md'), parseTicket(T('MS-1-01'), 'b/MS-1-01.md')]).problems[0], /two tickets are named MS-1-01: a\/MS-1-01\.md and b\/MS-1-01\.md/);
});

test('one thing is carried whole by one ticket; "(part)" on each lets several share it', () => {
  assert.match(said(T('MS-1-01', { carries: '- `askQuestion`' }), T('MS-1-02', { carries: '- `askQuestion` (part)' })), /`askQuestion` is carried by MS-1-01 and MS-1-02: one ticket delivers it, or each says "\(part\)" after it/);
  assert.equal(said(T('MS-1-01', { carries: '- `askQuestion` (part)' }), T('MS-1-02', { carries: '- `askQuestion` (part), `getAnswer`' })), '');
  assert.match(said(T('MS-1-01', { carries: '- `x`' }), T('MS-1-02', { carries: '- `x`' }), T('MS-1-03', { carries: '- `x`' })), /`x` is carried by MS-1-01, MS-1-02 and MS-1-03:/);
});

test('two tickets that can run at once may not share a writable path; an order between them, direct or through another ticket, allows it', () => {
  const a = T('MS-1-01', { writable: '- `src/api`' });
  const clash = said(a, T('MS-1-02', { writable: '- `src/api/routes.cs` only for its route\n- `src/tags`' }));
  assert.match(clash, /MS-1-01 and MS-1-02 can run at once and both write `src\/api`: order them with a Blocked by line, or narrow the paths/);
  assert.equal(said(a, T('MS-1-02', { blocked: '- MS-1-01.' }), T('MS-1-03', { blocked: '- MS-1-02.', writable: '- `src/api/routes.cs`' })), '');
  assert.equal(said(a, T('MS-1-02', { writable: '- `src/api-gateway`' })), '', 'a name that only begins the same is another folder');
});

test('the command line reads a folder of tickets and work item folders, skips other Markdown, and prints the waves', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-tickets-'));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  write('set/README.md', '# The milestone\n\nNo parts here.\n');
  write('set/MS-1-01-tags.md', T('MS-1-01'));
  write('set/02-find/item.md', T('02-find', { title: 'find', blocked: '- [tags](../MS-1-01-tags.md)' }).replace('# 02-find · find', '# A member finds a document'));
  assert.deepEqual(readSet([path.join(dir, 'set')]).map((t) => t.id), ['02-find', 'MS-1-01']);
  const run = (...args) => spawnSync(process.execPath, [path.join(here, 'tickets.mjs'), ...args], { cwd: dir, encoding: 'utf8' });
  const ok = run('set', '--verify');
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'tickets hold (2 tickets, 1 blocking edges, 0 outside blockers); every outside blocker with a command has landed\n  wave 1: MS-1-01\n  wave 2: 02-find\n');
  write('set/MS-1-03-loose.md', T('MS-1-03', { blocked: '- The search port.' }));
  const bad = run('set');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /MS-1-03: a blocker names no ticket of this set and has no check: The search port\./);
  assert.equal(run().status, 2);
  assert.equal(run('nowhere').status, 2);
  assert.equal(run('set/README.md', '--json').status, 2);
  write('empty/README.md', '# Nothing\n');
  assert.match(run('empty').stderr, /no tickets under empty/);
});

const SHEET = ({ delivers = '- Operations: `createTag`, `listTags`.\n- Tables: `app.tag`.', leftOut = '- `mergeTag` - a later release, by factory/decisions/2026-12-01-scope.md' } = {}) =>
  `# MS-1 fact sheet\n\n## 1. Baseline\nmain at abc123.\n\n## Delivers\n${delivers}\n\n## Not in this milestone\n${leftOut}\n\n## Findings\n- PF-1: none.\n`;
const TAGS = (over = {}) => T('MS-1-01', { carries: '- Operations: `createTag`.\n- Tables: `app.tag`.', ...over });
const LIST = (over = {}) => T('MS-1-02', { carries: '- Operations: `listTags`.', blocked: '- MS-1-01.', done: '- [ ] Given two tags in `app.tag`, when a member calls `listTags`, then both are listed.', ...over });
const covered = (sheet, ...texts) => setProblems(set(...texts), parseCovers(sheet));

test('the milestone\'s list is read from the fact sheet: what it delivers, and what it leaves out with a reason after each name', () => {
  const c = parseCovers(SHEET());
  assert.deepEqual([...c.delivers], ['createTag', 'listTags', 'app.tag']);
  assert.deepEqual([...c.leftOut.keys()], ['mergeTag']);
  assert.deepEqual(c.problems, []);
  assert.match(parseCovers(SHEET({ leftOut: '- Operations: `mergeTag`.' })).problems[0], /a line under Not in this milestone gives no reason: Operations: `mergeTag`\./);
  assert.match(parseCovers(SHEET({ leftOut: '- `createTag` - moved out' })).problems[0], /`createTag` is under Delivers and under Not in this milestone/);
  assert.match(parseCovers('# A sheet\n\n## Baseline\nmain.\n').problems[0], /the sheet has no "Delivers" part/);
  assert.match(parseCovers('## Delivers\nEverything in the contract.\n').problems[0], /Delivers names nothing in backticks/);
});

test('a set is complete when every delivered name is carried and nothing left out is', () => {
  const r = covered(SHEET(), TAGS(), LIST());
  assert.deepEqual(r.problems, []);
  assert.equal(r.summary, '2 tickets, 1 blocking edges, 0 outside blockers, 3 delivered names');
  assert.match(covered(SHEET(), TAGS(), LIST({ carries: '- none' })).problems.join('\n'), /^`listTags` is in the milestone's list and no ticket carries it: add it to a ticket's Carries, or list it under Not in this milestone with its reason$/);
  assert.match(covered(SHEET(), TAGS({ carries: '- Operations: `createTag`, `mergeTag`.\n- Tables: `app.tag`.' }), LIST()).problems.join('\n'), /^`mergeTag` is listed as not in this milestone and MS-1-01 carries it: take it out of the ticket, or out of that list$/);
  assert.deepEqual(setProblems(set(TAGS(), LIST({ carries: '- none' }))).problems, [], 'with no list, completeness is not checked');
});

test('a listed name in a ticket\'s criteria is carried by it or by a ticket it waits for, and is not left out', () => {
  const alone = covered(SHEET(), TAGS(), LIST({ blocked: '- none', writable: '- `src/list`' })).problems.join('\n');
  assert.match(alone, /^MS-1-02's criteria name `app\.tag`, which MS-1-01 carries: add a Blocked by line for it, or the criterion cannot be shown$/);
  const through = covered(SHEET(), TAGS(), T('MS-1-03', { blocked: '- MS-1-01.' }), LIST({ blocked: '- MS-1-03.' }));
  assert.deepEqual(through.problems, [], 'a blocker\'s blocker counts');
  const leans = covered(SHEET(), TAGS(), LIST({ done: '- [ ] Given two tags, when an admin calls `mergeTag`, then one is left; `someValue` is shown.' })).problems;
  assert.deepEqual(leans, ['MS-1-02\'s criteria name `mergeTag`, which is not in this milestone: the criterion leans on work that is left out']);
  const kit = '# A member lists tags\n\n## Criteria\n- Given a tag, when a member calls `createTag`, then it is listed.\n\n## Blocked by\n- none\n\n## Carries\n- `listTags`\n\n## Writable paths\n- `src/list`\n';
  assert.match(setProblems([parseTicket(TAGS(), 'MS-1-01.md'), parseTicket(kit, 'work/02-list/item.md')], parseCovers(SHEET())).problems.join('\n'), /^02-list's criteria name `createTag`, which MS-1-01 carries/);
});

test('the command line takes the fact sheet with --covers, and a sheet named among the tickets is not read as one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-tickets-'));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  write('set/MS-1-01-tags.md', TAGS());
  write('set/MS-1-02-list.md', LIST());
  write('set/preflight.md', SHEET());
  const run = (...args) => spawnSync(process.execPath, [path.join(here, 'tickets.mjs'), ...args], { cwd: dir, encoding: 'utf8' });
  const ok = run('set', '--covers', 'set/preflight.md');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^tickets hold \(2 tickets, 1 blocking edges, 0 outside blockers, 3 delivered names\)\n {2}wave 1: MS-1-01\n {2}wave 2: MS-1-02\n$/);
  assert.equal(run('set/MS-1-01-tags.md', 'set/MS-1-02-list.md', 'set/preflight.md', '--covers', 'set/preflight.md').status, 0);
  write('set/preflight.md', SHEET({ delivers: '- `createTag`, `listTags`, `app.tag`, `archiveTag`' }));
  const bad = run('set', '--covers', 'set/preflight.md');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /`archiveTag` is in the milestone's list and no ticket carries it/);
  assert.equal(run('set', '--covers').status, 2);
  assert.match(run('set', '--covers', 'set/none.md').stderr, /no fact sheet at set\/none\.md/);
});

test('a line that names a ticket of the set and also carries a check keeps the check, and --verify runs it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-tickets-'));
  const tickets = set(T('MS-1-01'), T('MS-1-02', { blocked: '- MS-1-01 and the gateway route - check: `node -e "process.exit(3)"` => exit 0' }));
  const r = setProblems(tickets);
  assert.deepEqual(r.problems, []);
  assert.equal(r.summary, '2 tickets, 1 blocking edges, 1 outside blockers');
  assert.match(verifyOutside(tickets, r.of, dir)[0], /^MS-1-02 waits on an outside blocker that has not landed: .*should give exit 0; it exited 3/);
});

test('ids that begin alike stay apart, "(shared)" counts as a share, and a plain-word file name is not an id', () => {
  const r = setProblems(set(T('MS-V3-01'), T('MS-V3-010'), T('MS-V3-02', { blocked: '- MS-V3-010.' })));
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.of.get(r.waves[1][0]).inside.map((b) => b.ticket.id), ['MS-V3-010']);
  assert.equal(said(T('MS-1-01', { carries: '- `auditLog` (shared with MS-1-02)' }), T('MS-1-02', { carries: '- `auditLog` (shared)' })), '');
  const db = parseTicket('# The database is ready\n\n## Blocked by\n- none\n\n## Carries\n- `app.tag`\n\n## Writable paths\n- `db/`\n', 'tickets/db.md');
  assert.deepEqual(db.aliases, ['db.md']);
  const other = parseTicket(T('MS-1-02', { blocked: "- the platform team's db failover, not built yet" }), 'tickets/MS-1-02.md');
  assert.match(setProblems([db, other]).problems.join('\n'), /MS-1-02: a blocker names no ticket of this set and has no check/);
  assert.deepEqual(setProblems([db, parseTicket(T('MS-1-02', { blocked: '- [the database](db.md)' }), 'tickets/MS-1-02.md')]).problems, []);
  assert.equal(parseTicket('# 3-step checkout\n\n## Blocked by\n- none\n', 'work/07-checkout/item.md').id, '07-checkout');
  assert.deepEqual([...parseCovers('# Sheet\n\n## 10. Delivers\n- `createTag`\n\n## 11. Findings\n- none\n').delivers], ['createTag']);
});
