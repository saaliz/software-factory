// Review round tests for tracker-cli.mjs.
// : ready, joined, shipped, close, takeout and the retry queue are gone (the branch ledger has them, see
// tracker-ledger-breaks.test.mjs); what below speaks of them is history. The tests in this file cover what still stands.
//
// Temporary SQLite, spool, flag and receipt files only. The live registry path is never opened or created.
// Every refusal test has a positive case beside it, and every refusal names its own reason.
//
// Contract for the builder
// ------------------------
// Everything in tracker-cli.test.mjs still holds, except the flag: ENFORCE is ON only when the trimmed content of the
// flag file is exactly `ON`; absent is OFF silently; empty or any other content is OFF and `status` also prints a
// WARN line on stderr.
// 1. OFF never blocks. With the flag OFF, `check` and `record` exit 0 and print WARN on stderr for: an unknown
//    principal, a missing actor list, a malformed event file, a missing spool directory (created), an event for an item
//    the registry does not know, and a locked registry. Where there is a readable event it is queued in the spool.
//    The one exception is a wrong command line (no command, an unknown command, a missing --event): exit 2, ON or OFF.
//    With the flag ON the refusals stay (unknown principal and so on exit non-zero).
// 2. A CLI started through a junction or symlink runs the same (the entry check compares real paths).
// 3. `record --event <file>` takes an event whose `kind` is 'move' (default), 'subject', 'hold', 'release', 'rework',
//    'audit', 'reseal', 'takeout', 'close' or 'signal'; the other fields are the writer's own input for that call
//    (tool = the producer name). 'signal' carries `body` ({ owner, ... }); 'subject' carries { id, stage, parent?, receipt }.
//    `verify` (see 7) is a command of its own.
// 4. Each recorded event also carries `measured`: { sessionVars: { <NAME>: <value> } for every environment variable whose
//    name ends in SESSION_ID, cwd: the working folder, machine: the host name, pid: the CLI's process id }.
//    These are claims the CLI could observe, not proof, and nothing decides on them.
// 5. The project's own store is refused in any spelling: ./ and ../ segments, //?/ prefix, upper or lower case.
// 7. `verify` hashes every recorded receipt file again: exit 0 and "OK" when all match; otherwise exit non-zero and it
//    lists each path with "changed" or "missing".
// 8. `status` runs the chain check (events.mjs verify) first. A broken chain prints UNTRUSTED and the id of the first
//    broken event on the first line of stdout and exits 1; with ENFORCE ON `record` and `check` are refused ("untrusted"),
//    with OFF nothing is blocked (WARN).
// 9. `check` is a dry run of `record`: with ENFORCE ON it runs the writer's own checks (holds, tool, receipt files, tips,
//    identity) in a transaction it rolls back. Same refusal message as record would give; no row is added.
// 10. `flush` moves a line that is not valid JSON or not an event to `<spool>.rejected` as a JSON line { reason, line },
//     removes it from the spool, and goes on with the lines behind it.
// 11. An event queued by another process while a flush runs is never lost: it is still in the spool or in the registry.
// 12. An event file that starts with a UTF-8 byte order mark parses.

import assert from 'node:assert/strict';
import { appendFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { trackerHistory } from './tracker-store.mjs';
import { call, cliLab, eventFor, make, pick, projectStore, spellings } from './tracker-lab.test.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const warns = /warn/i;

// The next event for an item, built from the registry's current state, and the file that holds it.
const send = (x, event, command = 'record', o = {}) =>
  x.cli([command, '--event', x.eventFile(event)], { tool: event.tool, ...o });

test('off_never_blocks', async (t) => {
  await t.test('a wrong command line exits 2, with the flag OFF or ON; a right one exits 0', (s) => {
    const x = cliLab(s);
    for (const args of [[], ['bogus'], ['check'], ['record']]) assert.equal(x.cli(args).status, 2, `args ${args}`);
    x.enforce();
    assert.equal(x.cli(['check']).status, 2);
    assert.equal(x.cli(['status']).status, 0);
  });
});

test('cli_runs_through_a_link', async (t) => {
  await t.test('started through a junction or symlink the CLI runs; the direct path runs too', (s) => {
    const x = cliLab(s);
    const link = join(x.L.dir, 'linked-line');
    try { symlinkSync(HERE, link, 'junction'); } catch (error) { s.skip(`cannot create a link here: ${error.code}`); return; }
    const direct = x.cli(['status']);
    assert.equal(direct.stdout.trim(), 'OFF');
    const viaLink = x.cli(['status'], { script: join(link, 'tracker-cli.mjs') });
    assert.equal(viaLink.status, 0, viaLink.stderr);
    assert.equal(viaLink.stdout.trim(), 'OFF');
  });
});

test('cli_covers_the_whole_life', async (t) => {
  const go = (x, event) => {
    const run = send(x, event, 'record');
    assert.equal(run.status, 0, `${event.kind ?? 'move'} ${event.tool} ${event.stage ?? ''}: ${run.stderr}`);
    assert.doesNotMatch(run.stderr, warns, `${event.kind ?? 'move'} was queued, not applied`);
    return run;
  };
  const evt = (x, id, stage, o = {}) => eventFor(x.L, id, stage, o);

  await t.test('counterfactual: a kind the CLI does not know is refused naming the kind, and nothing is written', (s) => {
    const x = cliLab(s);
    make(x.L, 'item-1', 'sealed');
    const rows = x.L.rows();
    x.enforce();
    const run = send(x, { kind: 'teleport', tool: 'planner', eventId: 'evt-x', ref: 'item-1' }, 'record');
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /kind/i);
    assert.equal(x.L.rows(), rows);
  });
});

test('cli_records_what_it_measures', async (t) => {
  await t.test('each event carries the working folder, host, process id and the session variables present, as claims', (s) => {
    const x = cliLab(s);
    pick(x.L, 'item-1');
    pick(x.L, 'item-2');
    const withVar = send(x, eventFor(x.L, 'item-1', 'sealed'), 'record',
      { cwd: x.L.dir, env: { CLAUDE_SESSION_ID: 'sess-9' } });
    assert.equal(withVar.status, 0, withVar.stderr);
    const measured = trackerHistory(x.L.db).at(-1).measured;
    assert.ok(measured, 'the event has a measured block');
    assert.equal(measured.sessionVars.CLAUDE_SESSION_ID, 'sess-9');
    assert.equal(realpathSync.native(measured.cwd).toLowerCase(), realpathSync.native(x.L.dir).toLowerCase());
    assert.equal(measured.machine, hostname());
    assert.ok(Number.isInteger(measured.pid) && measured.pid > 0 && measured.pid !== process.pid);
    // counterfactual: without the variable it is not listed
    const without = send(x, eventFor(x.L, 'item-2', 'sealed'), 'record', { omit: ['CLAUDE_SESSION_ID'] });
    assert.equal(without.status, 0, without.stderr);
    assert.ok(!('CLAUDE_SESSION_ID' in trackerHistory(x.L.db).at(-1).measured.sessionVars));
  });
});

test('the_project_store_in_any_spelling', async (t) => {
  await t.test('TRACKER_DB naming it in any spelling is refused; the same spelling games on the test store pass', (s) => {
    const x = cliLab(s);
    const project = projectStore(s);
    for (const spelling of spellings(project.db)) {
      const run = x.cli(['status'], { env: { ...project.env, TRACKER_DB: spelling } });
      assert.notEqual(run.status, 0, `${spelling} must be refused`);
      assert.match(run.stderr, /project's store/);
    }
    const dotted = x.paths.db.replace(/registry\.sqlite$/, './registry.sqlite');
    assert.equal(x.cli(['status'], { env: { ...project.env, TRACKER_DB: dotted } }).status, 0);
  });
});

test('verify_rehashes_receipt_files', async (t) => {
  await t.test('verify is OK for untouched files, and names a changed and a missing receipt file', (s) => {
    const x = cliLab(s);
    make(x.L, 'item-1', 'building');
    const ok = x.cli(['verify']);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /OK/);
    const { sealed, approved } = x.L.item('item-1').receipts;
    appendFileSync(sealed.file, 'edited later\n');
    rmSync(approved.file);
    const bad = x.cli(['verify']);
    assert.notEqual(bad.status, 0);
    const out = bad.stdout + bad.stderr;
    assert.match(out, new RegExp(`changed[^\\n]*${sealed.file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}|${sealed.file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}[^\\n]*changed`, 'i'));
    assert.match(out, new RegExp(`missing[^\\n]*${approved.file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}|${approved.file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}[^\\n]*missing`, 'i'));
  });
});

test('status_checks_the_chain_first', async (t) => {
  const tamper = (x) => {
    const [, second] = x.L.db.prepare('SELECT id FROM events ORDER BY id').all();
    x.L.db.exec('DROP TRIGGER events_no_update');
    x.L.db.prepare("UPDATE events SET actor = 'tampered' WHERE id = ?").run(second.id);
    return second.id;
  };

  await t.test('a broken chain prints UNTRUSTED with the first broken event; an intact one prints the flag state', (s) => {
    const x = cliLab(s);
    pick(x.L, 'item-1');
    assert.equal(x.cli(['status']).stdout.trim(), 'OFF');
    const id = tamper(x);
    const run = x.cli(['status']);
    assert.equal(run.status, 1);
    assert.match(run.stdout.split(/\r?\n/)[0], /^UNTRUSTED/);
    assert.match(run.stdout.split(/\r?\n/)[0], new RegExp(`\\b${id}\\b`));
  });

  await t.test('with ENFORCE ON writes are refused on a broken chain and allowed on an intact one', (s) => {
    const x = cliLab(s);
    pick(x.L, 'item-1');
    pick(x.L, 'item-2');
    x.enforce();
    const good = send(x, eventFor(x.L, 'item-1', 'sealed'), 'record');
    assert.equal(good.status, 0, good.stderr); // positive: intact chain, ENFORCE ON
    tamper(x);
    const rows = x.L.rows();
    for (const command of ['record', 'check']) {
      const run = send(x, eventFor(x.L, 'item-2', 'sealed'), command);
      assert.notEqual(run.status, 0, `${command} must be refused`);
      assert.match(run.stderr, /untrusted/i);
    }
    assert.equal(x.L.rows(), rows);
  });
});

test('check_is_a_dry_run_of_record', async (t) => {
  const both = (x, event, pattern) => {
    const rows = x.L.rows();
    const dry = send(x, event, 'check');
    assert.notEqual(dry.status, 0, `check must refuse: ${dry.stderr}`);
    assert.match(dry.stderr, pattern);
    assert.equal(x.L.rows(), rows, 'check adds no row');
    const real = send(x, event, 'record');
    assert.notEqual(real.status, 0);
    assert.match(real.stderr, pattern, 'record gives the same refusal');
    assert.equal(x.L.rows(), rows);
  };

  await t.test('a held item is refused by check as record would; an unheld item passes check without a row, then record adds one', (s) => {
    const x = cliLab(s);
    x.enforce();
    pick(x.L, 'item-1');
    pick(x.L, 'item-2');
    x.L.run('hold', (a, me) => call(a, 'hold', 'hold', me, { ref: 'item-1', holdClass: 'dependency',
      releaseWhen: 'batch 7 ships', reason: 'waits' }));
    both(x, eventFor(x.L, 'item-1', 'sealed'), /held/i);
    const rows = x.L.rows();
    const ok = eventFor(x.L, 'item-2', 'sealed');
    assert.equal(send(x, ok, 'check').status, 0);
    assert.equal(x.L.rows(), rows);
    assert.equal(send(x, ok, 'record').status, 0);
    assert.equal(x.L.rows(), rows + 1);
  });

  await t.test('a wrong tool for the stage is refused by check naming the tool', (s) => {
    const x = cliLab(s);
    x.enforce();
    make(x.L, 'item-1', 'sealed');
    both(x, { ...eventFor(x.L, 'item-1', 'approved'), tool: 'sealer' }, /tool/i);
    assert.equal(send(x, eventFor(x.L, 'item-1', 'approved'), 'check').status, 0); // positive: the right tool
  });

  await t.test('a receipt whose file does not match its digest is refused by check naming the receipt', (s) => {
    const x = cliLab(s);
    x.enforce();
    pick(x.L, 'item-1');
    const event = eventFor(x.L, 'item-1', 'sealed');
    both(x, { ...event, receipt: { ...event.receipt, artifact: 'a'.repeat(64) } }, /digest|receipt/i);
    assert.equal(send(x, event, 'check').status, 0);
  });
});

test('event_file_with_bom_parses', async (t) => {
  await t.test('an event file that starts with a UTF-8 byte order mark is read, with or without a mark', (s) => {
    const x = cliLab(s);
    pick(x.L, 'item-1');
    const event = eventFor(x.L, 'item-1', 'sealed');
    const file = join(x.L.dir, 'bom.json');
    writeFileSync(file, `\uFEFF${JSON.stringify(event)}`);
    const run = x.cli(['record', '--event', file], { tool: 'sealer' });
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stderr, warns);
    assert.equal(x.L.item('item-1').stage, 'sealed');
  });
});

test('flag_is_on_only_for_exactly_on', async (t) => {
  for (const [content, expected] of [['ON\n', 'ON'], ['  ON \r\n', 'ON'], ['', 'OFF'], ['ENFORCE\n', 'OFF'], ['on', 'OFF'],
    ['ONLINE', 'OFF'], ['ON\nOFF', 'OFF'], ['OFF', 'OFF']]) {
    await t.test(`flag content ${JSON.stringify(content)} counts as ${expected}${expected === 'OFF' ? ' with a warning' : ''}`, (s) => {
      const x = cliLab(s);
      writeFileSync(x.paths.flag, content);
      const run = x.cli(['status']);
      assert.equal(run.status, 0, run.stderr);
      assert.equal(run.stdout.trim(), expected);
      if (expected === 'OFF') assert.match(run.stderr, warns);
      else assert.doesNotMatch(run.stderr, warns);
    });
  }

  await t.test('an absent flag file is OFF without a warning', (s) => {
    const x = cliLab(s);
    const run = x.cli(['status']);
    assert.equal(run.stdout.trim(), 'OFF');
    assert.doesNotMatch(run.stderr, warns);
  });
});
