// Read-only views of the tracker store: the open list, the measures of verified fixes, and a backup copy of the store.
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { closeDiary, openDiary, verify } from './tracker-store.mjs';
import { kindOf, ledgerStates } from './tracker-ledger.mjs';
import { nameKey } from './tracker-rules.mjs';

const HOUR = 3_600_000;
const tenth = (value) => Math.round(value * 10) / 10;

export function listOpen(state, repo, now = Date.now()) {
  const items = [...state.items.values()].filter((item) => !['shipped', 'closed', 'settled'].includes(item.stage))
    .map((item) => ({ item: item.id, stage: item.stage, owner: item.owner ?? item.adopted?.by ?? null,
      // When an adopted item reached the stage it was adopted at is not known.
      hours: item.adopted && item.at === item.adopted.at ? null : tenth((now - Date.parse(item.at)) / HOUR),
      kind: repo ? kindOf(repo, item, state.line) ?? 'unknown' : null, adopted: Boolean(item.adopted), criteriaMissing: Boolean(item.criteriaMissing),
      held: item.hold?.class ?? null,
      ...(item.receipts?.approved?.noSealedTests && { noSealedTests: item.receipts.approved.noSealedTests }) }))
    .sort((a, b) => (b.hours ?? -1) - (a.hours ?? -1));
  return { items };
}

export const listText = ({ items }) => [
  ...items.map((row) => [row.item, row.stage, row.owner, row.hours === null ? 'hours unknown' : `${row.hours}h`,
    ...(row.kind ? [row.kind] : []),
    ...(row.adopted ? ['adopted'] : []), ...(row.criteriaMissing ? ['criteria missing'] : []),
    ...(row.held ? [`held:${row.held}`] : [])].join(' | ')),
  `${items.length} open`,
].join('\n');

const TOKEN_KINDS = ['input', 'output', 'cacheWrite', 'cacheRead'];
const RATE_KINDS = ['input', 'output', 'cacheWrite'];
const GROUP = { fix: 'fix', cut: 'cut', tooling: 'tooling and tests', 'test-change': 'tooling and tests' };
// The kind of the work one ship row shipped, from the files its joins brought in.
const shippedKind = (rows, ship, repo, declared) => {
  const [work] = ledgerStates(rows.filter((row) => row.branch === ship.branch && Date.parse(row.at) <= Date.parse(ship.at))).values();
  return kindOf(repo, { ...work, stage: 'shipped', kind: declared, branch: ship.branch }, 'main');
};
// A join row's tokens count only when they are totals per transcript file; older rows have none or name sessions.
const counts = (tokens) => Object.keys(tokens ?? {}).length > 0 && Object.keys(tokens).every((key) => key.endsWith('.jsonl'));

// Verified = a ship row of the branch ledger with a hashed test receipt and a pass or not-worse verdict. The kind comes from
// the tracker (`items`, null when it cannot be read). A transcript counts once, at its last total recorded up to `to`.
export function verifiedFixes(rows, items, { from, to }, repo) {
  const kinds = new Map((items ?? []).flatMap((item) => [item.id, item.branch].filter(Boolean)
    .map((name) => [nameKey(name), item.kind])));
  const shipped = { fix: 0, cut: 0, 'tooling and tests': 0, unknown: 0 };
  const joins = new Map();
  const latest = new Map();
  const wanted = new Set();
  const missing = [];
  let unverified = 0;
  for (const row of rows) {
    const at = Date.parse(row.at);
    if (at > to) continue;
    if (row.verb === 'join' || row.verb === 'record') {
      for (const [file, used] of Object.entries(counts(row.tokens) ? row.tokens : {})) latest.set(file, used);
    }
    if (row.verb === 'join' || (row.verb === 'record' && row.state === 'joined')) {
      joins.set(row.branch, [...(joins.get(row.branch) ?? []), row]);
    }
    if (row.verb !== 'ship' && !(row.verb === 'record' && row.state === 'shipped')) continue;
    const mine = joins.get(row.branch) ?? [];
    joins.delete(row.branch);
    if (at < from) continue;
    if (row.verb !== 'ship' || !row.testReceiptSha256 || !['pass', 'not-worse'].includes(row.verdict)) { unverified += 1; continue; }
    shipped[GROUP[shippedKind(rows, row, repo, kinds.get(nameKey(row.branch)))] ?? 'unknown'] += 1;
    if (!mine.length || !mine.every((join) => counts(join.tokens))) missing.push(row.branch);
    for (const join of mine) if (counts(join.tokens)) Object.keys(join.tokens).forEach((file) => wanted.add(file));
  }
  const tokens = Object.fromEntries(TOKEN_KINDS.map((kind) => [kind,
    [...wanted].reduce((sum, file) => sum + (latest.get(file)[kind] ?? 0), 0)]));
  const rateTokens = RATE_KINDS.reduce((sum, kind) => sum + tokens[kind], 0);
  const count = Object.values(shipped).reduce((sum, n) => sum + n, 0);
  const hours = (to - from) / HOUR;
  const why = !count ? 'no verified ship is recorded in the ledger in this period'
    : !items ? 'the tracker cannot be read, so a cut cannot be told from a fix'
      : !shipped.fix && shipped.unknown ? 'no shipped item is known to be a fix, and some have no kind' : null;
  const tokenWhy = why ?? (missing.length ? `no per-transcript tokens for ${missing.length} of ${count} shipped: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', ...' : ''}`
    : rateTokens ? null : 'the writer transcripts record no tokens');
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), hours, shipped, unverified,
    tokens: wanted.size ? tokens : null, transcripts: wanted.size, rateTokens, missing,
    perHour: why ? { notMeasured: why } : shipped.fix / hours,
    perMillion: tokenWhy ? { notMeasured: tokenWhy } : shipped.fix / (rateTokens / 1e6) };
}

const rate = (value) => value.notMeasured ? `not measured: ${value.notMeasured}` : String(Math.round(value * 1000) / 1000);
export const verifiedText = (m) => [
  `verified fixes on main, ${m.from} to ${m.to} (${tenth(m.hours)} clock hours)`,
  `shipped with a PASS or NOT-WORSE receipt: ${Object.entries(m.shipped).map(([kind, n]) => `${kind} ${n}`).join(', ')}; shipped without one, not counted (an adopted record is dated when recorded): ${m.unverified}`,
  `fixes per hour: ${rate(m.perHour)}`,
  !m.tokens ? `writer tokens: not measured: ${m.perMillion.notMeasured ?? 'no shipped item names a writer transcript'}` : `writer tokens (${m.transcripts} transcripts${m.missing.length ? `, incomplete: ${m.missing.length} items lack them` : ''}): input ${m.tokens.input}, output ${m.tokens.output}, cache write ${m.tokens.cacheWrite}, cache read ${m.tokens.cacheRead}`,
  `fixes per million tokens (input + output + cache write; cache read left out): ${rate(m.perMillion)}`,
  'tokens leave out reviewers, writers on other tools, the project manager\'s own session unless it wrote a shipped commit, and any writer with no transcript on a join row; a transcript counts whole, other work in it included',
].join('\n');

// A consistent copy of the registry with the actor list and the receipts, checked before it is reported.
export function backup(where, to) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = resolve(to ?? join(dirname(where.db), 'backups', stamp));
  if (existsSync(target)) throw new Error(`Refused: ${target} already exists`);
  mkdirSync(target, { recursive: true });
  const copy = join(target, basename(where.db));
  const keep = (file) => {
    try { copyFileSync(file, join(target, basename(file))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  };
  for (const file of [where.actors, where.flag]) keep(file);
  const source = new DatabaseSync(where.db, { readOnly: true });
  try { source.prepare('VACUUM INTO ?').run(copy); } finally { source.close(); }
  const receipts = join(dirname(where.db), 'receipts');
  if (existsSync(receipts)) cpSync(receipts, join(target, 'receipts'), { recursive: true });
  const check = openDiary(copy, { readonly: true });
  try {
    if (!verify(check).ok) throw new Error(`Backup at ${target} does not verify`);
  } finally { closeDiary(check); }
  return `backup ${target} verified`;
}
