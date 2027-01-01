// The one door to the tracker registry: `node tracker-cli.mjs <verb> [options]`; the verbs are in methods/tracker.md.
// It reuses tracker-store.mjs (the store) and tracker.mjs (the rules); the only rules here are about being a door:
// which paths are allowed and who is calling. `check` is a dry run of the same writer call that `record` makes.
// A write that cannot happen says so and exits non-zero: nothing is queued. SQLite's transaction is the short lock.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { branchSettings, switchedOn, NOT_SWITCHED_ON, batchLineOf } from './branch-settings.mjs';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { dirname, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { closeDiary, openDiary, trackerHistory, verify } from './tracker-store.mjs';
import { fileLedger } from './branch-store.mjs';
import { createActorRegistry, readTracker, trackerWriter } from './tracker.mjs';
import { HOLD_TOOL, digest, fileState, gateTools, json, nameKey } from './tracker-rules.mjs';
import { changedFiles, endedIn, approvalsOf, isTest, kindOfFiles, ledgerStates, readLedger, sealedList, isTakenIn, withLedger, within } from './tracker-ledger.mjs';
import { backup, listOpen, listText, verifiedFixes, verifiedText } from './tracker-views.mjs';
import { lineLines, lineState } from './tracker-line.mjs';
import { historyText, judge, table, world } from './tracker-settle.mjs';
import { foldersOf, foldersText, folderKey, onDisk, reconcile, reconcileText, serverBranches, withBranches } from './tracker-folders.mjs';

const liveDb = (S) => path.join(S.trackerDir, 'tracker.db');
/** The project's own refusal flag: `ON` in this file turns refusal on, as the setting "branches.approval": "refuse" does. */
export const liveFlag = (env = process.env) => path.join(branchSettings(env.FACTORY_REPO ?? process.cwd()).trackerDir, 'TRACKER-ENFORCE');
const OVERRIDES = Object.freeze({ db: 'TRACKER_DB', flag: 'TRACKER_FLAG', actors: 'TRACKER_ACTORS' });
const KINDS = Object.freeze(['move', 'subject', 'hold', 'release', 'reseal', 'signal', 'adopt', 'link']);
const VERBS = Object.freeze(['status', 'check', 'record', 'release', 'verify', 'init', 'adopt', 'list', 'measures', 'backup', 'approve', 'folder', 'folders', 'settle']);

class Usage extends Error {} // a wrong command line: exit 2
const needs = (condition, message) => { if (!condition) throw new Error(message); };

// One spelling for a path: slashes, no \\?\ prefix, . and .. and doubled slashes resolved, lower case.
const spelled = (path) => posix.normalize(path.replace(/\\/g, '/').replace(/^\/\/\?\//, '')).toLowerCase();
const inside = (file, folder) => `${spelled(file)}/`.startsWith(`${spelled(folder)}/`);

// The three test paths are overridden all together or not at all; the project's own store is never one of them.
export function paths(env) {
  const repo = env.FACTORY_REPO ?? process.cwd();
  const S = branchSettings(repo);
  const set = Object.entries(OVERRIDES).filter(([, name]) => env[name]);
  if (!set.length) {
    // node --test marks every process under it: a test never reaches a project's store by forgetting an override.
    needs(!env.NODE_TEST_CONTEXT || inside(S.trackerDir, realpathSync(tmpdir())) || inside(S.trackerDir, tmpdir()),
      'Refused: a test run may not use the project\'s store; set the override paths');
    // The project's own store exists only where the project switched the tracker on; a store named by the three
    // override paths is a trial's and needs no setting.
    if (!switchedOn(repo)) throw new Usage(`tracker: ${NOT_SWITCHED_ON} Nothing was read or written.`);
    return { db: liveDb(S), flag: path.join(S.trackerDir, 'TRACKER-ENFORCE'), actors: path.join(S.trackerDir, 'tracker-actors.json'),
      ledger: env.FACTORY_BRANCH_LEDGER ?? S.ledger, repo, server: env.FACTORY_SERVER ?? S.server, refuse: S.refuse, writers: S.writers };
  }
  needs(!set.some(([, name]) => inside(env[name], S.trackerDir)), 'Refused: the project\'s store cannot be used together with a test override');
  needs(set.length === 3, 'Refused: the three path variables (TRACKER_DB, TRACKER_FLAG, TRACKER_ACTORS) must be set as an override all together');
  // With a store of its own the ledger is only the one named: a test never reads the project's by forgetting.
  return { ...Object.fromEntries(set.map(([key, name]) => [key, env[name]])), ledger: env.FACTORY_BRANCH_LEDGER, repo, refuse: S.refuse, writers: S.writers };
}

// ON only when the flag file says exactly ON. Anything else is OFF, and odd content is worth a warning.
export function readFlag(file) {
  if (!existsSync(file)) return { on: false, odd: false };
  const on = readFileSync(file, 'utf8').trim() === 'ON';
  return { on, odd: !on };
}

export function loadActors(where) {
  needs(existsSync(where.actors), 'Refused: the actor list is missing');
  return JSON.parse(readFileSync(where.actors, 'utf8'));
}

// The caller's principal is a claim; the actor list says what it may be. The owner never writes through here.
export function caller(env, list) {
  const principal = env.TRACKER_PRINCIPAL;
  const own = list.filter((binding) => binding.principal === principal);
  needs(principal && own.length, 'Refused: unknown principal');
  if (own.some((binding) => binding.role === 'owner')) {
    throw Object.assign(new Error('Refused: the owner does not write through the tracker; the PM relays the owner\'s word'), { hard: true });
  }
  return principal;
}

// A registry that is missing or will not open is a store fault; the CLI never creates one.
export function openStore(file, readonly = false, wait) {
  if (!existsSync(file)) throw new Error('Tracker registry cannot be read');
  try { return openDiary(file, { readonly, wait }); } catch (error) { throw new Error(`Tracker registry cannot be read: ${error.message}`); }
}

function withStore(file, readonly, use, wait) {
  const db = openStore(file, readonly, wait);
  try { return use(db); } finally { closeDiary(db); }
}

// What the tracker recorded with the branch ledger laid over it: the only view anything reads.
const ledgerRows = (where) => where.ledger ? readLedger(where.ledger) : [];
// `line` is the branch the last join went into.
export const current = (db, where) => {
  const rows = ledgerRows(where);
  return { ...withLedger(readTracker(db), ledgerStates(rows)), line: rows.findLast((row) => row.into)?.into ?? 'integration' };
};

// What the CLI can see about its own run: claims, not proof, and nothing decides on them.
export const measure = (env) => ({
  sessionVars: Object.fromEntries(Object.entries(env).filter(([name]) => name.endsWith('SESSION_ID'))),
  cwd: process.cwd(), machine: hostname(), pid: process.pid,
});

// One event, any kind, through the writer as the bound principal. The actor name comes from the actor list.
export function apply(db, actors, { kind = 'move', tool, principal, body, measured, seq: _mark, ...input }, { dry = false, now, ended }) {
  needs(KINDS.includes(kind), `Unknown event kind ${kind}`);
  const who = { transport: 'local', principal, tool };
  const binding = actors.resolve(who);
  needs(binding, 'Unregistered tracker principal or tool');
  const write = (writer) => kind === 'signal' ? writer.add(tool, binding.actor, 'signal', body, input.eventId)
    : writer[kind](tool, binding.actor, input);
  return trackerWriter(db, write, { actors, identity: who, measured: measured ?? now, dryRun: dry, ended });
}

const readEvent = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

// `check` and `record`. A refusal or a store that cannot be written throws, whatever the flag says.
// The list of sealed files of `commit` on the item's branch, from where the ledger says the branch started.
// Product code with an empty list needs a said reason: a stacked branch may rest on tests its own commits do not hold.
function listFor(db, where, values, kind) {
  const repo = values.repo ?? where.repo;
  const state = current(db, where);
  const seen = [...state.items.values()].find((item) => nameKey(item.id) === nameKey(values.item));
  const from = seen?.from ?? 'main';
  const branch = seen?.branch ?? values.branch ?? values.item;
  needs(within(repo, values.commit, branch) && !within(repo, values.commit, from) && !isTakenIn(repo, from, state.line, branch, values.commit),
    `${values.commit.slice(0, 9)} is not ${values.item}'s own: it must be on the branch, not in what it was opened from and not another's work taken in from the line`);
  const recorded = [...readTracker(db).items.values()];
  const files = sealedList(repo, from, values.commit, values.file, { rows: ledgerRows(where), branch, approvedTips: approvalsOf(recorded) });
  const gone = Object.keys(files).filter((file) => files[file] === null);
  needs(!gone.length || values['no-sealed-tests']?.trim(),
    `removed test files need a reason, --no-sealed-tests "<why>": ${gone.join(', ')}`);
  const changed = changedFiles(repo, [['main', values.commit]]);
  needs(Object.keys(files).length || values['no-sealed-tests']?.trim() || !['fix', 'cut'].includes(kindOfFiles(changed, kind, branchSettings(repo).product)),
    `${values.item} changes product code and its list is empty: give --file <path> or --no-sealed-tests "<reason>"; test files ` +
    `changed between main and ${values.commit.slice(0, 9)}: ${changed?.filter(isTest).join(', ') || 'none'}`);
  return files;
}
// The reason is kept when the list seals nothing, or says a test is removed.
const reasonFor = (files, values) => (Object.values(files).every(Boolean) && Object.keys(files).length
  ? undefined : values['no-sealed-tests']?.trim());
const listed = (files) => {
  const sealed = Object.values(files).filter(Boolean).length;
  const gone = Object.keys(files).filter((file) => files[file] === null);
  return (sealed ? `${sealed} sealed file(s)` : 'no sealed files') + (gone.length ? `, removed: ${gone.join(', ')}` : '');
};

// The one place an approval the gate accepts is recorded: sealed and approved in one step, with its list.
function approve(values, env, where) {
  const principal = env.TRACKER_PRINCIPAL;
  const list = loadActors(where);
  caller(env, list);
  const actors = createActorRegistry(list);
  return withStore(where.db, false, (db) => {
    needs(verify(db).ok, 'Tracker registry is untrusted');
    const item = [...readTracker(db).items.values()].find((entry) => nameKey(entry.id) === nameKey(values.item));
    needs(item, `${values.item} was never recorded: open it, or adopt it with --approver`);
    needs(!endedIn(ledgerStates(ledgerRows(where)))(item), `${values.item}: the name has ended since this pick; open it again`);
    const before = item.receipts.approved?.tip;
    needs(!before || before === values.commit || !within(values.repo ?? where.repo, values.commit, before),
      `${values.commit.slice(0, 9)} is older than the commit already approved, ${before?.slice(0, 9)}`);
    const files = listFor(db, where, values, item.kind);
    const identity = { transport: 'local', principal, tool: gateTools.approved };
    const actor = actors.resolve(identity)?.actor;
    trackerWriter(db, (writer) => writer.approve(gateTools.approved, actor,
      { eventId: randomUUID(), ref: item.id, commit: values.commit, approver: values.approver, files, noSealedTests: reasonFor(files, values) }), { actors, identity, measured: measure(env) });
    return `approved ${item.id} at ${values.commit.slice(0, 9)}: ${listed(files)}${item.criteriaMissing ? '; its criteria are missing' : ''}`;
  });
}

function submit(command, file, env, where) {
  const event = { ...readEvent(file), principal: env.TRACKER_PRINCIPAL, measured: undefined };
  const list = loadActors(where);
  caller(env, list);
  return withStore(where.db, false, (db) => {
    const chain = verify(db);
    needs(chain.ok, `Tracker registry is untrusted: first broken event ${chain.firstBroken ?? chain.legacyMismatch}`);
    const result = apply(db, createActorRegistry(list), event, { dry: command === 'check', now: measure(env) });
    return command === 'record' ? `recorded ${result}` : 'ok';
  });
}

function init(env, where) {
  needs(env.TRACKER_PRINCIPAL === 'pm', 'Refused: only the pm sets up a store');
  needs(!existsSync(where.db) && !existsSync(where.actors), 'Refused: a store or an actor list already exists here');
  const tools = [...new Set([...Object.values(gateTools), HOLD_TOOL, 'adopt'])];
  const actors = [...new Set(['pm', ...(where.writers ?? ['builder'])])].flatMap((principal) => tools.map((tool) => ({ transport: 'local', principal,
    tool, actor: principal, ...([HOLD_TOOL, 'adopt'].includes(tool) && { role: principal === 'pm' ? 'pm' : 'builder' }) })));
  mkdirSync(dirname(where.actors), { recursive: true });
  mkdirSync(dirname(where.db), { recursive: true });
  writeFileSync(where.actors, JSON.stringify(actors));
  closeDiary(openDiary(where.db));
  return `created ${where.db}; ${where.refuse ? 'refusal is ON by the setting' : 'ENFORCE is OFF'}`;
}

// A removal starts only after its record is stored, so this answers fast: it waits under a second for a locked store.
const FOLDER_WAIT_MS = 700;
// `before` writes first in the same transaction: the record a settle makes for a branch that has none.
function storeRecord(db, method, actors, principal, input, where, env, before) {
  const identity = { transport: 'local', principal, tool: 'adopt' };
  const actor = actors.resolve(identity)?.actor;
  const eventId = randomUUID();
  const receipt = (entry) => {
    const content = json({ ...entry, eventId });
    const file = resolve(dirname(where.db), 'receipts', `${digest(content)}.json`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return { artifact: digest(content), file };
  };
  return trackerWriter(db, (writer) => {
    before?.(writer, actor);
    return input && writer[method]('adopt', actor, { ...input, eventId, receipt });
  }, { actors, identity, measured: measure(env) });
}
// For branch.mjs: what it read from the files, stored by the pm. Throws when it cannot be; null when already there.
export function storeEntry(method, entry, env) {
  const where = paths(env);
  const actors = createActorRegistry(loadActors(where));
  return withStore(where.db, false, (db) => {
    trusted(db);
    return storeRecord(db, method, actors, caller({ TRACKER_PRINCIPAL: 'pm' }, loadActors(where)), entry, where, env);
  }, FOLDER_WAIT_MS * 3);
}
const trusted = (db) => needs(verify(db).ok, 'Tracker registry is untrusted; run verify');

function folder(op, values, env, where, actors, principal) {
  const bytes = values.bytes === undefined ? undefined : /^\d+$/.test(values.bytes) ? Number(values.bytes) : NaN;
  const input = { op, path: values.path, by: values.by, what: values.what, branch: values.branch, commit: values.commit,
    item: values.item, bytes, archive: values.archive, rule: values.rule, reason: values.reason };
  return withStore(where.db, false, (db) => {
    trusted(db);
    const stored = storeRecord(db, 'folder', actors, principal, input, where, env);
    return `${stored === null ? 'already recorded' : 'recorded'}: folder ${op}${values.what ? ` ${values.what}` : ''} ${values.path}`;
  }, FOLDER_WAIT_MS);
}

function folders(sub, values, env, where, actors, principal) {
  const server = values.repo ?? where.server ?? null;
  if (sub && !values.root) throw new Usage(`folders ${sub} needs --root <dir>`);
  const rows = ledgerRows(where);
  if (sub === 'reconcile') {
    const found = withStore(where.db, true, (db) => reconcile(trackerHistory(db), values.root, server,
      [...rows.map((row) => row.branch).filter(Boolean), ...[...readTracker(db).items.values()].map((item) => item.branch ?? item.id)]));
    process.exitCode = Object.values(found).some((list) => list.length) ? 1 : 0;
    return values.json ? JSON.stringify(found) : reconcileText(found);
  }
  if (sub === 'import') {
    return withStore(where.db, Boolean(values.dry), (db) => {
      trusted(db);
      const { current: seen } = foldersOf(trackerHistory(db));
      // Recorded present or half removed: nothing to add. A new folder, or one back after its removal, is added.
      const fresh = onDisk(values.root, server).filter((found) => !['present', 'removing'].includes(seen.get(folderKey(found.path))?.state));
      if (!values.dry) {
        for (const { path, branch, commit } of fresh) {
          storeRecord(db, 'folder', actors, principal, { op: 'add', path, branch, commit, by: principal }, where, env);
        }
      }
      const lines = fresh.map((found) => `${found.path} | ${found.branch ?? '-'} | ${found.commit?.slice(0, 9) ?? '-'} | ${found.registered ? 'registered' : 'not registered'}`);
      return values.json ? JSON.stringify({ dry: Boolean(values.dry), folders: fresh })
        : [...lines, `${values.dry ? 'would record' : 'recorded'} ${fresh.length} folder(s)`].join('\n');
    });
  }
  if (sub) throw new Usage('Expected folders, folders reconcile or folders import');
  const lives = withStore(where.db, true, (db) => foldersOf(trackerHistory(db)).lives);
  const shown = withBranches(lives, serverBranches(server), ledgerStates(rows)).filter((life) => !values.state || life.state === values.state);
  return values.json ? JSON.stringify({ folders: shown }) : foldersText(shown);
}

// One item by name, or a table of them. A table is a dry run unless --apply; a refused row never stops the rest.
function settle(name, values, env, where, actors, principal) {
  if (!values.from && !(name && values.verdict && values.reason)) {
    throw new Usage('settle <item or branch> --verdict in-main|replaced|nothing-there|record|open --reason "<text>" [--by-commit <id>] [--owner <id>], or settle --from <table> [--apply]');
  }
  const asked = values.from ? table(readFileSync(values.from, 'utf8'))
    : [{ name, verdict: values.verdict, reason: values.reason, commit: values['by-commit'], owner: values.owner, kind: values.kind }];
  const write = !values.from || values.apply;
  return withStore(where.db, !write, (db) => {
    trusted(db);
    const events = trackerHistory(db);
    const rows = rowsIfAny(where);
    const seen = world({ repos: [values.repo ?? where.server, where.repo], state: readTracker(db),
      ledger: ledgerStates(rows), rows, folders: foldersOf(events).lives });
    const counts = {};
    const lines = asked.map((row) => {
      let word;
      let said;
      try {
        const plan = judge(seen, row);
        if (plan.done) [word, said] = ['unchanged', plan.done];
        else {
          if (write) {
            storeRecord(db, 'settle', actors, principal, plan.entry, where, env, plan.adopt && ((writer, actor) => writer.adopt('adopt', actor,
              { eventId: randomUUID(), ref: plan.id, workKind: plan.adopt.kind ?? 'fix', owner: plan.adopt.owner,
                branch: plan.branch, stage: 'picked', commit: plan.adopt.commit })));
            // A second row for the same name sees what the first one wrote.
            seen.state = readTracker(db);
          }
          word = `${write ? '' : 'would '}${plan.entry ? (write ? 'settled' : 'settle') : (write ? 'recorded open' : 'record open')}`;
          said = plan.entry ? `${plan.entry.verdict}: ${plan.entry.proof}` : `owner ${plan.adopt.owner} at ${plan.adopt.commit.slice(0, 9)}`;
          if (plan.adopt && plan.entry) said += ' (no record before)';
        }
      } catch (error) { [word, said] = ['refused', error.message.replace(/\s+/g, ' ')]; }
      counts[word] = (counts[word] ?? 0) + 1;
      return `${word} | ${row.name} | ${said}`;
    });
    if (counts.refused) process.exitCode = 1;
    if (!values.from) return lines[0];
    return [...lines, `${asked.length} row(s)${write ? '' : ', dry run: nothing written'}: ${Object.entries(counts).map(([word, n]) => `${n} ${word}`).join(', ')}`].join('\n');
  });
}

const rowsIfAny = (where) => (where.ledger && existsSync(where.ledger) ? ledgerRows(where) : []);

function lineOf(db, values, where) {
  const { lines, mainBranch } = branchSettings(where.repo);
  let signal = null; // damaged: a batch with a name of its own is then not placed on its line; "branch.mjs lock status" is what reports the damage
  try { signal = where.ledger ? fileLedger(where.ledger).readState() : null; } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
  return lineState(trackerHistory(db), rowsIfAny(where), values.repo ?? where.repo,
    { line: values.line, mainOf: (line) => { const own = batchLineOf(line, lines, signal); return lines[own]?.batch ? own : mainBranch; } });
}

function status(values, where) {
  const flag = readFlag(where.flag);
  if (flag.odd) console.error('WARN: the ENFORCE flag file does not say exactly ON, so it counts as OFF');
  const word = flag.on || where.refuse ? 'ON' : 'OFF';
  let db;
  try { db = openStore(where.db, true); } catch {
    if (!values.item) return word;
    process.exitCode = 1;
    return 'UNAVAILABLE';
  }
  try {
    const chain = verify(db);
    if (!chain.ok) {
      process.exitCode = 1;
      return `UNTRUSTED ${chain.firstBroken ?? chain.legacyMismatch}\n${word}`;
    }
    if (!values.item) return [word, ...lineLines(lineOf(db, values, where))].join('\n');
    const item = current(db, where).items.get(values.item);
    if (!item) return `${values.item} none`;
    const line = `${item.id} ${item.stage} ${item.tip ?? 'no-tip'}`;
    return item.stage === 'settled' ? `${line}\n${historyText(trackerHistory(db), item.id)}` : line;
  } finally { closeDiary(db); }
}

// Every recorded receipt file is hashed again: changed or missing files are listed.
function verifyReceipts(where) {
  return withStore(where.db, true, (db) => {
    const chain = verify(db);
    const problems = chain.ok ? [] : [`untrusted first broken event ${chain.firstBroken ?? chain.legacyMismatch}`];
    const seen = new Set();
    for (const { body } of trackerHistory(db)) {
      // `source` is the compile or test file a branch verb's receipt was made from.
      for (const receipt of [body?.receipt, body?.receipt?.failFirst, body?.receipt?.source]) {
        if (!receipt?.file || seen.has(`${receipt.file}|${receipt.artifact}`)) continue;
        seen.add(`${receipt.file}|${receipt.artifact}`);
        const state = fileState(receipt);
        if (state !== 'ok') problems.push(`${state} ${receipt.file}`);
      }
    }
    // The receipts the branch ledger's ready, join and ship rows rest on.
    for (const row of ledgerRows(where)) {
      for (const [file, artifact] of [[row.receipt, row.receiptSha256], [row.testReceipt, row.testReceiptSha256],
        [row.compileReceipt, row.compileReceiptSha256]]) {
        if (!file || !artifact || seen.has(`${file}|${artifact}`)) continue;
        seen.add(`${file}|${artifact}`);
        const state = fileState({ file, artifact });
        if (state !== 'ok') problems.push(`${state} ${file}`);
      }
    }
    process.exitCode = problems.length ? 1 : 0;
    return problems.length ? problems.join('\n') : `OK ${seen.size} receipt files match`;
  });
}

// `measures` (and `measures --verified`, the same): the last 24 hours unless --from / --to say otherwise. The ledger is the branch tool's.
function verifiedReport(values, where) {
  const to = values.to ? Date.parse(values.to) : Date.now();
  const from = values.from ? Date.parse(values.from) : to - 24 * 3_600_000;
  if (!(from < to)) throw new Usage('--from and --to must be dates, --from the earlier');
  const file = values.ledger ?? where.ledger;
  let rows;
  try {
    rows = readFileSync(file, 'utf8').split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
  } catch (error) { return `not measured: the branch ledger ${file} cannot be read (${error.message})`; }
  let items = null;
  try { items = withStore(where.db, true, (db) => [...readTracker(db).items.values()]); }
  catch (error) { console.error(`WARN: the tracker cannot be read: ${error.message}`); }
  const result = verifiedFixes(rows, items, { from, to }, values.repo ?? where.repo);
  return values.json ? JSON.stringify(result) : verifiedText(result);
}

export function run(argv, env = process.env) {
  const [command, ...args] = argv;
  // `folder add` and `folders reconcile` carry a second word.
  const word = ['folder', 'folders', 'settle'].includes(command) && args[0] && !args[0].startsWith('--') ? args.shift() : null;
  let values;
  try {
    ({ values } = parseArgs({ args, options: { json: { type: 'boolean' }, verified: { type: 'boolean' }, kinds: { type: 'boolean' }, dry: { type: 'boolean' }, settled: { type: 'boolean' }, apply: { type: 'boolean' }, approver: { type: 'string' }, 'no-sealed-tests': { type: 'string' }, file: { type: 'string', multiple: true }, ...Object.fromEntries(
      ['event', 'item', 'owner-said', 'said-at', 'source', 'reason', 'kind', 'owner', 'branch', 'stage', 'commit', 'to', 'from', 'ledger', 'repo', 'verdict', 'by-commit', 'path', 'by', 'what', 'bytes', 'archive', 'rule', 'state', 'root', 'line']
        .map((name) => [name, { type: 'string' }])) } }));
  } catch (error) { throw new Usage(error.message); }
  if (!VERBS.includes(command)) throw new Usage(`Expected ${VERBS.join(', ')}`);
  if (command === 'approve' && !['item', 'commit', 'approver'].every((name) => values[name])) {
    throw new Usage('approve needs --item --commit --approver (and --file <path> for a test with no SEAL.md row)');
  }
  if (command === 'adopt' && !['item', 'kind', 'owner', 'stage', 'commit'].every((name) => values[name])) {
    throw new Usage('adopt needs --item --kind --owner --stage --commit (and --branch when it differs from the item)');
  }
  if (['check', 'record'].includes(command) && !values.event) throw new Usage(`${command} needs --event <file>`);
  if (command === 'release' && !values.item) throw new Usage('release needs --item <id>');
  if (command === 'folder' && !(word && values.path && values.by)) throw new Usage('folder add|removing|removed|kept needs --path --by');
  const where = paths(env);
  if (['check', 'record'].includes(command)) return submit(command, values.event, env, where);
  if (command === 'init') return init(env, where);
  const list = loadActors(where);
  // The clean-up tools call the folder commands with no settings; as for branch.mjs, the principal is then the pm.
  const asked = ['folder', 'folders'].includes(command) || values.settled ? { TRACKER_PRINCIPAL: 'pm', ...env } : env;
  const principal = caller(asked, list);
  switch (command) {
    case 'status': return status(values, where);
    case 'verify': return verifyReceipts(where);
    case 'backup': return backup(where, values.to);
    case 'measures': return verifiedReport(values, where);
    case 'list': {
      // finished work by the PM's settle: the daily clean-up asks, and only "in-main" lets a folder go
      if (values.settled) {
        const settled = withStore(where.db, true, (db) => [...readTracker(db).items.values()].filter((item) => item.stage === 'settled')
          .map((item) => ({ item: item.id, branch: item.branch ?? item.id, verdict: item.settled.verdict, owner: item.owner ?? item.adopted?.by ?? null, at: item.at })));
        return values.json ? JSON.stringify({ settled }) : settled.map((row) => [row.item, row.verdict, row.owner].join(' | ')).join('\n');
      }
      const { line, ...view } = withStore(where.db, true, (db) => ({
        ...listOpen(current(db, where), values.repo ?? (values.kinds ? where.repo : null)), line: lineOf(db, values, where) }));
      const shown = line?.built || line?.started || line?.tested || values.line ? line : null; // only a line with a record, or one asked for
      return values.json ? JSON.stringify(shown ? { ...view, line: shown } : view) : [listText(view), ...lineLines(shown).slice(0, 4)].join('\n');
    }
    case 'approve': return approve(values, env, where);
    case 'folder': return folder(word, values, env, where, createActorRegistry(list), principal);
    case 'settle': return settle(word, values, env, where, createActorRegistry(list), principal);
    case 'folders': return folders(word, values, env, where, createActorRegistry(list), principal);
    case 'adopt':
      return withStore(where.db, false, (db) => {
        const chain = verify(db);
        needs(chain.ok, 'Tracker registry is untrusted; run verify');
        const approval = ['approved', 'building'].includes(values.stage);
        const files = approval && values.approver ? listFor(db, where, values, values.kind) : undefined;
        if (approval && !files) console.error(`WARN: tracker: ${values.item} is approved without a list of sealed files`);
        return `adopted ${apply(db, createActorRegistry(list), { kind: 'adopt', tool: 'adopt', principal,
          ref: values.item, owner: values.owner, branch: values.branch ?? values.item, stage: values.stage,
          commit: values.commit, workKind: values.kind, ...(files && { approver: values.approver, files, noSealedTests: reasonFor(files, values) }) }, { now: measure(env) })}${
          files ? `: ${listed(files)}` : ''}`;
      });
    default: // release
      return withStore(where.db, false, (db) => `released ${apply(db, createActorRegistry(list), {
        kind: 'release', tool: HOLD_TOOL, principal, ref: values.item, reason: values.reason ?? 'released by the PM',
        ownerSaid: values['owner-said'], saidAt: values['said-at'], source: values.source }, { now: measure(env) })}`);
  }
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const out = run(process.argv.slice(2));
    if (out) console.log(out);
  } catch (error) {
    console.error(error.message.replace(/\s+/g, ' '));
    process.exitCode = error instanceof Usage ? 2 : 1;
  }
}
