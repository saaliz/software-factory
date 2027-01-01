import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fileLedger, withFileLock, SIGNAL_SUFFIX, batchAgainst, capOfBatch, repairLimit } from './branch-store.mjs';
import { isLine, lineRules, batchLineOf, batchNames, standingNames } from './branch-settings.mjs';
import { Refusal, refuse } from './branch-refusal.mjs';

const tool = fileURLToPath(import.meta.url);
const builtInLines = batchNames('integration');
const hour = 3_600_000;
const intentLife = 120_000;
const zero = (id) => /^0+$/.test(id);
const exists = (file) => {
  try { fs.lstatSync(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
};
const requiredRows = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
  const row = JSON.parse(line);
  if (typeof row?.verb !== 'string') throw Error('invalid ledger row');
  return row;
});
const openWindow = (rows, now) => {
  const row = rows.findLast((r) => r.verb === 'lock-open');
  return row && Date.parse(row.at) <= now && now < Date.parse(row.until)
    && Date.parse(row.until) - Date.parse(row.at) <= hour ? row : null;
};
const namedLines = (rows, signal) => [...new Set([
  ...rows.flatMap((r) => [r.into, r.line]), ...[signal, ...Object.values(signal?.lines ?? {})].flatMap((line) => (line?.batches ?? []).map((b) => b.branch)),
].filter((line) => typeof line === 'string' && line))];

// A small index makes ordinary pushes independent of the ledger's size and availability.
/** The name of the batch cut from this one: X, X-next, X-next-2, X-next, ... Never back to X. */
export const nextBatchName = (from) => (from.endsWith('-next-2') ? from.slice(0, -'-2'.length) : from.endsWith('-next') ? from + '-2' : from + '-next');

export function indexLines(store, ...names) {
  if (!names.some(Boolean) || !store.readState()) return;
  store.locked(() => {
    const index = store.readState();
    if (!index) return; // install initializes the index
    const lines = [...new Set([...index.lines, ...names.filter(Boolean)])];
    if (lines.length !== index.lines.length) store.writeState(lineIndex(lines));
  });
}
/** `folded` is what the hook's shell compares a name in capitals with. */
const lineIndex = (lines) => ({ lines, folded: lines.map((line) => line.toLowerCase()) });

/** The signal file as the lock needs it: which batches are open. Null when it is missing, empty or cannot be read: then nobody can say what may go. */
function readSignal(ledger) {
  let signal;
  try { signal = ledger.readState(); } catch { return null; }
  const batches = (of) => Array.isArray(of?.batches) && of.batches.every((b) => typeof b?.branch === 'string' && b.branch);
  return batches(signal) && Object.values(signal.lines ?? {}).every(batches) ? signal : null;
}
const signalMissing = (file) => 'the signal file ' + file + SIGNAL_SUFFIX + ' is missing, empty or damaged; put a copy of it back, or write its open batches again from the ledger. It is a file beside the ledger: no lock window is needed for it, and none replaces it';

// Git sets these for a hook's own worktree; asked about the shared repository, they would point elsewhere. (The object paths stay: a push is still in quarantine.)
const hookPlace = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX'];
function git(cwd, ...args) {
  const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' };
  for (const name of hookPlace) delete env[name];
  return spawnSync('git', args, { cwd, encoding: 'utf8', env, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
}
const tipIn = (repo, ref) => { const found = git(repo, 'rev-parse', '--quiet', '--verify', ref); return found.status === 0 ? found.stdout.trim() : null; };

function hookPath(repo) {
  const directory = git(repo, 'rev-parse', '--absolute-git-dir');
  if (directory.status !== 0 || fs.realpathSync(directory.stdout.trim()) !== fs.realpathSync(repo))
    refuse('line lock: --repo must name a bare repository or its Git directory');
  const result = git(repo, 'rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-receive');
  if (result.status !== 0) refuse('line lock: --repo must name a bare repository or its Git directory');
  return path.resolve(repo, result.stdout.trim());
}

const receipt = (repo) => path.join(repo, 'factory', 'line-lock.json');
const monitor = (ledger) => fileLedger(ledger + '.lock-install');
const shell = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
const display = (value) => JSON.stringify(value.split(path.sep).join('/'));
const repoCommand = (verb, repo) => 'node factory/tools/branch.mjs lock ' + verb + ' --repo ' + display(repo);
const hookHeader = ['#!/bin/sh', '# Factory line lock'];
const hookPathValue = (file) => file.split(path.sep).join('/');
const checkedRefusal = 3; // Distinguish a decision by the verifier from a startup failure.
// Pushes are judged by pre-receive, before git moves anything. Every other move in the repository (update-ref, a commit in a
// worktree, a fetch into it) is seen by reference-transaction only, which git also runs for the pushes pre-receive let through.
const hookNames = ['pre-receive', 'reference-transaction'];
const hookFiles = (hook) => hookNames.map((name) => ({ name, file: path.join(path.dirname(hook), name) }));
const previousHookText = (config) => [...hookHeader,
  'exec ' + [hookPathValue(config.node), hookPathValue(config.tool), 'receive', JSON.stringify(config)].map(shell).join(' '),
  '',
].join('\n');

const capitals = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function hookText(config, name) {
  const names = [...new Set(['main', config.main, ...builtInLines, ...config.names])];
  const transaction = name === 'reference-transaction';
  const small = (text) => shell(text.toLowerCase());
  // Compared in small letters, the whole ref: on a disk that ignores case, refs/heads/MAIN and refs/HEADS/main are main.
  const cases = [
    ...names.map((line) => shell('refs/heads/') + small(line)),
    ...config.patterns.map((pattern) => shell('refs/heads/') + pattern.split('*').map(small).join('*')),
  ].join('|');
  const fold = [
    '  case "$ref" in',
    `    *[${capitals}]*) low=$(printf %s "$ref" | tr ${capitals} ${capitals.toLowerCase()}) && [ -n "$low" ] || { echo 'line lock: cannot start tr.' >&2; exit 1; } ;;`,
    '    *) low=$ref ;;',
    '  esac',
  ];
  // An ordinary ref is let go by the shell alone: this hook runs at every commit in every worktree of the repository.
  const read = transaction ? [
    '[ "$1" = prepared ] || exit 0',
    'index= input=',
    'names=' + shell(hookPathValue(config.ledger + '.line-index' + SIGNAL_SUFFIX)),
    'if [ -f "$names" ]; then while IFS= read -r line || [ -n "$line" ]; do index="$index$line"; done < "$names"; fi',
    'while IFS=" " read -r old new ref; do',
    '  [ "$old" != "$new" ] || case "$old" in *[!0]*) continue ;; esac',
    ...fold,
    '  case "$low" in',
    `    ${cases}) ;;`,
    '    refs/heads/*) case "$index" in *"\\"${low#refs/heads/}\\""*) ;; *) continue ;; esac ;;',
    '    *) continue ;;',
    '  esac',
    '  input="$input$old $new $ref',
    '"',
    'done',
    '[ -n "$input" ] || exit 0',
  ] : ['input=$(cat) || exit 1'];
  return [...hookHeader,
    'node=' + shell(hookPathValue(config.node)),
    'tool=' + shell(hookPathValue(config.tool)),
    ...read,
    'failed="$tool"',
    'if [ -f "$tool" ]; then',
    '  output=$("$node" "$tool" ' + (transaction ? 'transaction' : 'receive') + ' ' + shell(JSON.stringify(config)) + ' 2>&1 <<EOF',
    '$input',
    'EOF',
    '  )',
    '  case $? in',
    '    0) exit 0 ;;',
    `    ${checkedRefusal}) printf '%s\\n' "$output" >&2; exit 1 ;;`,
    '    126|127) failed="$node" ;;',
    '  esac',
    'fi',
    ...(transaction ? ['printf \'line lock: cannot start %s.\\n\' "$failed" >&2', 'exit 1'] : [
      'while IFS=" " read -r old new ref; do',
      ...fold,
      '  case "$low" in',
      `    ${cases}) printf 'line lock: cannot start %s.\\n' "$failed" >&2; exit 1 ;;`,
      '  esac',
      'done <<EOF',
      '$input',
      'EOF',
      'exit 0',
    ]),
    '',
  ].join('\n');
}

function installed(repo) {
  if (!exists(receipt(repo))) return null;
  return JSON.parse(fs.readFileSync(receipt(repo), 'utf8'));
}

function issueOf({ name, file }, config) {
  if (!exists(file)) return 'missing';
  const stat = fs.lstatSync(file);
  if (!stat.isFile()) return 'changed';
  const contents = fs.readFileSync(file, 'utf8');
  if (contents !== hookText(config, name) && !(name === 'pre-receive' && contents === previousHookText(config))) return 'changed';
  if (process.platform !== 'win32' && !(stat.mode & 0o111)) return 'no longer executable';
  return null;
}
const hookIssues = (config) => hookFiles(config.hook).map((hook) => ({ ...hook, issue: issueOf(hook, config) })).filter((hook) => hook.issue);
const issueText = ({ name, issue }) => name + ' hook ' + issue;

/** What is wrong with the lock on `repo`, or null. `state` is what the lock last let main be: git tells no hook about a branch copied over another one. */
function lockIssue(ctx, repo, state) {
  const config = installed(repo);
  if (!config) return 'no installation recorded';
  if (hookPath(repo) !== config.hook) return 'Git now uses a different hooks path';
  const issues = hookIssues(config).map(issueText);
  if (!readSignal(ctx.ledger)) issues.push(signalMissing(ctx.file));
  if (ctx.settingsFile && ctx.linePatterns && String(ctx.linePatterns) !== String(config.patterns)) issues.push('the line patterns changed since it was installed');
  const tip = tipIn(repo, 'refs/heads/' + config.main);
  if (state?.main && !state.main.includes(tip))
    issues.push(config.main + ' moved round the lock: it is at ' + (tip?.slice(0, 9) ?? 'nothing') + ', the lock last allowed ' + (state.main.at(-1)?.slice(0, 9) ?? 'nothing') + '; read what came in first');
  return issues.length ? issues.join('; ') : null;
}

export function lockCommand(ctx, action, o) {
  if (action === 'open') {
    const minutes = Number(o.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60 || !o.reason?.trim() || !o.as?.trim())
      refuse('line lock: use lock open --minutes <1-60> --reason "<reason>" --as <who>');
    ctx.ledger.locked(() => {
      const now = ctx.now();
      const until = new Date(now + minutes * 60_000).toISOString();
      ctx.ledger.append({ verb: 'lock-open', branch: null, at: new Date(now).toISOString(), until, by: o.as.trim(), reason: o.reason.trim() });
      console.log('line lock: RED until ' + until);
    });
    return 0;
  }
  if (!['install', 'remove', 'status'].includes(action)) refuse('line lock: use lock install|remove|status --repo <git directory>, or lock open');
  if (!ctx.file) refuse('line lock: manage the hook where the shared ledger is available as a file');
  const tracked = monitor(ctx.file);
  const repo = o.repo ? path.resolve(ctx.cwd, o.repo) : tracked.readState()?.repo;
  if (!repo || (!o.repo && action === 'install')) refuse('line lock: --repo must name the shared bare repository or .git directory');
  if (action === 'status') {
    const problem = lockIssue(ctx, repo, tracked.readState());
    console.log(problem ? 'line lock: RED (' + problem + '); run ' + repoCommand('install', repo) : 'line lock: installed (' + hookNames.join(', ') + ')');
    let opening;
    try { opening = openWindow(requiredRows(ctx.file), ctx.now()); }
    catch { console.log('line lock: RED (ledger missing or unreadable)'); return 1; }
    if (opening) console.log(openMessage(opening));
    return problem || opening ? 1 : 0;
  }
  hookPath(repo); // validate the target before creating any lock state
  return withFileLock(receipt(repo) + '.lock', () => ctx.ledger.locked(() => {
    const hook = hookPath(repo);
    const config = installed(repo);
    if (action === 'remove') {
      if (!config) refuse('line lock: no installation recorded; inspect the hook and remove or relocate it manually');
      if (config.hook !== hook) refuse('line lock: Git now uses a different hooks path; inspect the hook and remove or relocate it manually');
      const issues = hookIssues(config);
      const strange = issues.find((found) => found.issue !== 'missing');
      if (strange) refuse('line lock: ' + issueText(strange) + '; inspect the hook and remove or relocate it manually');
      for (const { file } of hookFiles(hook)) if (exists(file)) fs.unlinkSync(file);
      if (config.ledger === ctx.file && tracked.readState()?.repo === repo) tracked.writeState({ repo: null });
      fs.unlinkSync(receipt(repo));
      console.log('line lock: removed');
      return 0;
    }
    if (config && config.hook !== hook) refuse('line lock: Git now uses a different hooks path; restore the original hooks path before reinstalling');
    if (config && config.ledger !== ctx.file) refuse('line lock: reinstall with the ledger used by the existing installation');
    for (const found of hookFiles(hook)) if (exists(found.file) && (!config || issueOf(found, config) === 'changed'))
      refuse('line lock: ' + found.name + ' already exists; move it aside and arrange for both checks to run before retrying');
    if (!ctx.settingsFile) refuse('line lock: add a "branches" section to factory/harness.json before installing');
    if (tracked.readState()?.repo && tracked.readState().repo !== repo)
      refuse('line lock: this ledger already monitors a repository; remove that installation first');
    const rows = ctx.ledger.read();
    const index = fileLedger(ctx.file + '.line-index');
    const names = index.locked(() => {
      const lines = [...new Set([...(index.readState()?.lines ?? []), ...namedLines(rows, ctx.ledger.readState())])];
      index.writeState(lineIndex(lines));
      return lines;
    });
    // An empty ledger is valid, but a missing ledger after installation is an error. So is a missing signal file: only the first installation starts one.
    if (!exists(ctx.file)) fs.appendFileSync(ctx.file, '');
    if (!config && !exists(ctx.file + SIGNAL_SUFFIX)) ctx.ledger.writeState({ batches: [] });
    const next = { repo, hook, ledger: ctx.file, settings: ctx.settingsFile, main: ctx.main,
      patterns: ctx.linePatterns, names, node: process.execPath, tool };
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    for (const { name, file } of hookFiles(hook)) {
      const previous = exists(file);
      if (!previous || fs.readFileSync(file, 'utf8') !== hookText(next, name)) {
        const tmp = file + '.' + randomUUID();
        try {
          fs.writeFileSync(tmp, hookText(next, name), { flag: 'wx', mode: 0o755 });
          if (previous) fs.renameSync(tmp, file); // replace only the verified installation
          else fs.linkSync(tmp, file); // publish all at once and refuse an intervening install
        } finally {
          if (exists(tmp)) fs.unlinkSync(tmp);
        }
      } else if (process.platform !== 'win32') {
        fs.chmodSync(file, 0o755);
      }
    }
    fs.writeFileSync(receipt(repo), JSON.stringify(next));
    tracked.writeState({ repo, main: [tipIn(repo, 'refs/heads/' + ctx.main)] });
    console.log('line lock: installed');
    return 0;
  }));
}

const openMessage = (row) => 'line lock: RED, emergency open until ' + row.until + ' by ' + row.by + ' (' + row.reason + ')';

export function lockHealth(ctx, rows) {
  const flags = [];
  const opening = openWindow(rows, ctx.now());
  if (opening) flags.push(openMessage(opening));
  try {
    const repo = ctx.file && monitor(ctx.file).readState()?.repo;
    if (repo) {
      const problem = lockIssue(ctx, repo, monitor(ctx.file).readState());
      if (problem) flags.push('line lock: ' + problem + '; run ' + repoCommand('install', repo));
      if (!ctx.settingsFile) flags.push('line lock: factory/harness.json branches settings missing');
    }
  } catch {
    flags.push('line lock: cannot verify the installed hook; run node factory/tools/branch.mjs lock status --repo <git directory>');
  }
  return flags.length ? [{ name: 'line-lock', colour: 'RED', flags }] : [];
}

/** A distinct lock lets receive consume intents while branch.mjs owns the ledger lock. */
export function pushWithIntent(ctx, remote, verb, who, updates, { force = false, expected, allowAncestor = false } = {}) {
  const targets = updates.map(([name, newId]) => ({ ref: 'refs/heads/' + name, newId }));
  const found = ctx.git('ls-remote', '--refs', remote, ...targets.map((t) => t.ref));
  if (!found.ok) return found;
  const refs = new Map(found.out.split(/\r?\n/).filter(Boolean).map((line) => line.split('\t').reverse()));
  if (expected) {
    const current = refs.get(targets[0].ref);
    if (current !== expected && !(allowAncestor && (!current || ctx.git('merge-base', '--is-ancestor', current, targets[0].newId).ok)))
      return { ok: false, err: 'the remote ref moved; fetch and inspect it before retrying' };
  }
  const width = targets.find((t) => t.newId)?.newId.length ?? [...refs.values()][0]?.length ?? 40;
  const absent = '0'.repeat(width);
  const at = ctx.now();
  const id = randomUUID();
  const intents = targets.map((t) => ({
    ref: t.ref, oldId: refs.get(t.ref) ?? absent, newId: t.newId ?? absent, verb, who, at, until: at + intentLife, id,
  })).filter((t) => t.oldId !== t.newId);
  const store = ctx.intents;
  if (store && intents.length) store.locked(() => store.writeState({
    ...store.readState(), intents: [...(store.readState()?.intents ?? []).filter((it) => it.until > at), ...intents],
  }));
  try {
    const leases = force ? intents.map((it) => '--force-with-lease=' + it.ref + ':' + (zero(it.oldId) ? '' : it.oldId)) : [];
    return ctx.git('push', ...(targets.length > 1 ? ['--atomic'] : []), ...leases, remote, ...targets.map((t) => (t.newId ?? '') + ':' + t.ref));
  } finally {
    if (store && intents.length) store.locked(() => {
      const { intents: open = [], passed = [] } = store.readState() ?? {};
      store.writeState({ intents: open.filter((it) => it.id !== id), passed: passed.filter((it) => it.id !== id) });
    });
  }
}

function revisionRows(config, args) {
  const result = git(config.repo, 'log', '--first-parent', '--format=%H%x09%P%x09%ct', ...args);
  if (result.status !== 0) throw Error('cannot read pushed history');
  return result.stdout.trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [commit, parents, seconds] = line.split('\t');
    return { commit, merged: parents.split(' ').slice(1), time: Number(seconds) * 1000 };
  });
}

function coverage(rows) {
  const covered = new Map();
  for (const row of rows) {
    if (['join', 'record'].includes(row.verb)) {
      for (const commit of [row.mergeCommit, ...(row.commits ?? [])].filter(Boolean))
        covered.set(commit, { item: row.branch, time: Date.parse(row.joinedAt ?? row.at), repairOf: row.repair ? row.into : null });
    }
    if (row.verb === 'takeout') {
      for (const merge of row.rebuiltMerges ?? []) covered.set(merge.commit, { item: merge.branch, time: Date.parse(merge.at) });
    }
  }
  return covered;
}

/** Repairs the ledger has for the batch open now; one taken out again still counts. A batch's name comes back, so older rows do not. */
const repairsHad = (rows, batch) => rows.filter((r) => r.verb === 'join' && r.repair && r.into === batch.branch
  && !(Date.parse(r.at) < Date.parse(batch.openedAt))).length;

function verifyHistory(config, update, intent, signal, cap, covered, mainId, now, repairs, rows) {
  const { oldId, newId, ref } = update;
  if (zero(newId)) return;
  const needsRow = ({ merged }) => merged.some((parent) =>
    !mainId || git(config.repo, 'merge-base', '--is-ancestor', parent, mainId).status !== 0);
  const name = ref.slice('refs/heads/'.length);
  const oldBase = zero(oldId) ? mainId : oldId;
  const added = revisionRows(config, [newId, ...(oldBase ? ['^' + oldBase] : [])]);
  const uncovered = added.find((entry) => !covered.has(entry.commit) && needsRow(entry));
  if (uncovered) refuse('uncovered first-parent merge ' + uncovered.commit.slice(0, 9));
  if (intent.verb === 'ship') return;

  let base = mainId;
  const [first, second] = signal?.batches ?? [];
  if (first?.frozen && name === second?.branch && name === nextBatchName(first.branch)) {
    const firstTip = git(config.repo, 'rev-parse', '--verify', 'refs/heads/' + first.branch).stdout.trim();
    // Only the named second batch may inherit the first, and only along its first-parent history.
    const history = firstTip ? revisionRows(config, [newId, ...(mainId ? ['^' + mainId] : [])]) : [];
    const boundary = history.findIndex((entry) => entry.commit === firstTip);
    if (boundary > 0 && history.slice(0, boundary).some((entry) => covered.has(entry.commit))) base = firstTip;
  }
  const pending = revisionRows(config, [newId, ...(base ? ['^' + base] : [])]);
  // A repair is judged before anything else lets the push through: it has its own conditions (branch.mjs, repairTarget) and never the room of an ordinary item.
  const isRepair = (entry) => covered.get(entry.commit)?.repairOf === name;
  if (added.some(isRepair) && !(first?.frozen && !second && name === first.branch))
    refuse('a repair goes only into the oldest batch, frozen and with no second one open');
  if (intent.verb !== 'takeout' && pending.some(isRepair)) {
    const had = first?.branch === name ? repairsHad(rows, first) : pending.filter(isRepair).length;
    if (had > repairs) refuse(`batch has ${had} repairs, limit ${repairs}`);
  }
  const itemFor = (entry, row) => row || needsRow(entry) ? row?.item ?? entry.commit : null;
  const items = new Set();
  let oldest = now;
  for (const entry of pending) {
    const row = covered.get(entry.commit);
    // A merge already on the line still counts, even when a new name or a fast-forward introduces it.
    const item = itemFor(entry, row);
    if (item === null) continue;
    items.add(item);
    oldest = Math.min(oldest, entry.time, Number.isFinite(row?.time) ? row.time : entry.time);
  }
  if (!items.size) return;
  if (!zero(oldId)) {
    const previous = revisionRows(config, [oldId, ...(mainId ? ['^' + mainId] : [])]);
    const oldItems = new Set(previous.map((entry) => itemFor(entry, covered.get(entry.commit))));
    if ([...items].every((item) => oldItems.has(item))) return;
    // A repair of the oldest, frozen batch passes its limits (branch.mjs, repairTarget); it has its own.
    if (first?.frozen && !second && name === first.branch) {
      const repairOf = new Map(pending.map((entry) => covered.get(entry.commit)).filter((row) => row?.repairOf === name).map((row) => [row.item, row]));
      if ([...items].every((item) => oldItems.has(item) || repairOf.has(item))) return;
    }
  }
  if (!Number.isInteger(cap.items) || cap.items < 1 || !Number.isFinite(cap.hours) || cap.hours <= 0)
    throw Error('invalid batch limits');
  const { over } = batchAgainst(cap, items.size, now - oldest);
  if (over.length) refuse(over.join('; '));
}

/** What a transaction really changes. Git names no old value when the caller gave none, and names refs whose value stays. */
function changesOf(config, updates) {
  let packed = null;
  const isPacked = (id, ref) => {
    packed ??= exists(path.join(config.repo, 'packed-refs')) ? fs.readFileSync(path.join(config.repo, 'packed-refs'), 'utf8').split(/\r?\n/) : [];
    return packed.includes(id + ' ' + ref);
  };
  return updates.flatMap(({ oldId, newId, ref }) => {
    const current = tipIn(config.repo, ref) ?? '0'.repeat(oldId.length);
    if (current === newId) return [];
    // pack-refs and gc drop the loose copy of a value they have just packed, and say it as a deletion that names the old
    // value. A true deletion of a packed ref has been asked before that, for the packed copy, with no old value.
    if (zero(newId) && !zero(oldId) && isPacked(current, ref)) return [];
    return [{ oldId: current, newId, ref }];
  });
}

/** Judges the moves of protected names. `transaction`: asked by reference-transaction, which accepts what pre-receive let through moments ago and judges no push a second time. */
function receive(config, input, transaction = false) {
  let updates = input.trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [oldId, newId, ref] = line.split(' ');
    return { oldId, newId, ref };
  }).filter(({ ref }) => /^refs\/heads\//i.test(ref));
  if (transaction) updates = changesOf(config, updates);
  if (!updates.length) return;
  let settings;
  try {
    const configFile = JSON.parse(fs.readFileSync(config.settings, 'utf8'));
    if (configFile.branches && typeof configFile.branches === 'object' && !Array.isArray(configFile.branches))
      settings = { main: configFile.mainBranch || 'main', ...lineRules(configFile.branches, configFile.mainBranch || 'main') };
  } catch { /* installed names still let the hook reject protected updates */ }
  let indexed = [];
  try { indexed = fileLedger(config.ledger + '.line-index').readState()?.lines ?? []; }
  catch { /* retain the names known at installation */ }
  const mains = new Set(['main', config.main, settings?.main, ...Object.keys(settings?.lines ?? {})].filter(Boolean)); // lines that only a ship moves, and only forward
  const names = new Set([...mains, ...builtInLines, ...config.names, ...indexed]);
  const patterns = [...config.patterns, ...(settings?.linePatterns ?? [])];
  const guarded = (name, fold = (text) => text) => [...names].some((line) => fold(line) === name) || isLine(name, patterns.map(fold));
  const lower = (text) => text.toLowerCase();
  const protectedUpdates = updates.filter(({ ref }) => {
    const name = ref.slice('refs/heads/'.length);
    if (ref.startsWith('refs/heads/') && guarded(name)) return true;
    if (guarded(lower(name), lower)) refuse('line lock: ' + ref + ' is a protected name in other letters, and on some disks the same branch; use the name as it is written');
    return false;
  });
  if (!protectedUpdates.length) return;

  let rows, signal;
  try {
    if (!settings) throw Error('settings missing');
    rows = requiredRows(config.ledger);
  } catch {
    refuse('line lock: restore readable ledger and branches settings, then run ' + repoCommand('install', config.repo));
  }
  signal = readSignal(fileLedger(config.ledger));
  if (!signal) refuse('line lock: ' + signalMissing(config.ledger));
  const openBatches = new Set([signal, ...Object.values(signal.lines ?? {})].flatMap((line) => line.batches.map((b) => b.branch)));
  const lastRow = new Map(rows.filter((r) => r.branch).map((r) => [r.branch, r]));
  const inside = (commit, ref) => git(config.repo, 'merge-base', '--is-ancestor', commit, ref).status === 0;
  // A signal file written anew has forgotten the batch, not ended it.
  for (const { ref } of protectedUpdates) {
    const name = ref.slice('refs/heads/'.length);
    if (openBatches.has(name)) continue;
    const kept = [...lastRow.values()].find((r) => r.state === 'joined' && r.into === name && (r.mergeCommit ?? r.tip) && inside(r.mergeCommit ?? r.tip, ref)
      && ![...mains].some((main) => inside(r.mergeCommit ?? r.tip, 'refs/heads/' + main)));
    if (kept) refuse('line lock: the ledger has ' + kept.branch + ' waiting in ' + name + ', and the signal file ' + config.ledger + SIGNAL_SUFFIX + ' lists no such batch; put that batch back in it first');
  }
  const now = Date.now();
  for (const { ref, oldId, newId } of protectedUpdates) {
    if (newId.startsWith('ref:')) refuse('line lock: ' + ref + ' cannot become a symbolic ref');
    if (!mains.has(ref.slice('refs/heads/'.length))) continue;
    if (zero(newId) || (!zero(oldId) && git(config.repo, 'merge-base', '--is-ancestor', oldId, newId).status !== 0))
      refuse('line lock: ' + ref + ' is forward-only; run node factory/tools/branch.mjs ship --push <remote> with the current main as an ancestor');
  }
  const isOpen = openWindow(rows, now);
  // The window is for putting a line right, not for ending one.
  const lasting = new Set([...standingNames({ mainBranch: config.main, lines: settings.lines }), ...openBatches]);
  for (const { ref, newId } of isOpen ? protectedUpdates : [])
    if (zero(newId) && lasting.has(ref.slice('refs/heads/'.length))) refuse('line lock: ' + ref + ' stands for good or is an open batch; it is never deleted, also not in an open lock window');
  const store = fileLedger(config.ledger + '.intents');
  const covered = coverage(rows);
  const mainId = tipIn(config.repo, 'refs/heads/' + config.main);
  store.locked(() => {
    const checkedAt = Date.now();
    const fresh = (list = []) => list.filter((it) => it.at <= checkedAt && checkedAt < it.until && it.until - it.at <= intentLife);
    const state = store.readState();
    const intents = fresh(state?.intents);
    const passed = fresh(state?.passed);
    const same = (it, update) => it.ref === update.ref && it.oldId === update.oldId && it.newId === update.newId;
    for (const update of protectedUpdates) {
      const isMain = mains.has(update.ref.slice('refs/heads/'.length));
      if (transaction) {
        const through = passed.findIndex((it) => same(it, update));
        if (through >= 0) {
          if (!zero(update.newId)) passed.splice(through, 1); // git may ask about one deletion twice: packed and loose
          continue;
        }
      }
      if (isOpen) {
        if (!transaction) passed.push({ ...update, at: checkedAt, until: checkedAt + intentLife });
        continue;
      }
      const verbs = isMain ? ['ship'] : zero(update.newId) ? ['close'] : ['join', 'takeout', 'ship', 'record'];
      const index = transaction ? -1 : intents.findIndex((it) => same(it, update) &&
        verbs.includes(it.verb) && typeof it.who === 'string' && it.who.trim());
      if (index < 0) {
        const command = isMain ? 'ship --push <remote>' : zero(update.newId) ? 'close <branch> --remote <remote>' : 'join <item> --push <remote>';
        refuse('line lock: ' + update.ref + ' requires a fresh exact intent; run node factory/tools/branch.mjs ' + command);
      }
      const [intent] = intents.splice(index, 1);
      // A standing line with batches of its own is counted from itself, not from main.
      const line = batchLineOf(update.ref.slice('refs/heads/'.length), settings.lines, signal);
      const own = settings.lines[line]?.batch ? line : null;
      try { verifyHistory(config, update, intent, own ? signal?.lines?.[own] : signal, capOfBatch(signal, settings.cap), covered, own ? tipIn(config.repo, 'refs/heads/' + own) : mainId, checkedAt, repairLimit(settings.repairsPerBatch), rows); }
      catch (error) {
        if (!(error instanceof Refusal)) throw error;
        refuse('line lock: ' + update.ref + ': ' + error.message + '; run node factory/tools/branch.mjs status');
      }
      passed.push({ ...update, at: checkedAt, until: checkedAt + intentLife, id: intent.id });
    }
    store.writeState({ intents, passed });
  });
  // What main may be from now on: where it was, should git give the move up after all, or where it goes.
  const moved = transaction && protectedUpdates.find(({ ref }) => ref === 'refs/heads/' + config.main);
  if (moved) {
    const tracked = monitor(config.ledger);
    tracked.locked(() => { if (tracked.readState()?.repo === config.repo) tracked.writeState({ repo: config.repo, main: [moved.oldId, moved.newId] }); });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === tool && ['receive', 'transaction'].includes(process.argv[2])) {
  try { receive(JSON.parse(process.argv[3]), fs.readFileSync(0, 'utf8'), process.argv[2] === 'transaction'); }
  catch (error) {
    console.error(error instanceof Refusal ? error.message : 'line lock: cannot verify the protected update; run node factory/tools/branch.mjs lock status --repo <git directory>');
    process.exitCode = checkedRefusal;
  }
}
