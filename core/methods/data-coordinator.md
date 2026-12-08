# Data coordinator

State: trial on one project since 2026-12-07, review by 2026-12-22

New 7 December 2026, in trial. The owner asked for "one coordinator session among all lanes for 1. Db migration 2. Class and data changes. So one session becomes the data expert."

**Why.** When several lanes build in parallel, each picks the module's "next" migration number and adds the tables it needs. On the first project this left 21 groups of duplicate migration numbers. Two lanes could add the same column. A candidate's unreviewed migration could reach the shared test database and break everyone's runs.

## What it owns

One session; nobody else changes these without its review:
- every migration, the migration runner and the database bootstrap;
- records and enums that cross a module seam (interfaces, generated contracts, shared types);
- hand-written test doubles that stand for another module's stored data;
- the shared test database: its schema, seed and preparation tools.

## Its system

1. **A ledger** of claimed migration numbers per module, with owner and purpose, and the full apply order as it stands in the database. The ledger is read from the coordinator's released repository, so a sign-off takes effect without a product merge.
2. **A check on every candidate** (base = integration tip, tip = candidate), with one reason a line:
   - Exit 0, go on: no data change, or every change is signed off.
   - Exit 1, refuse: an edit to or deletion of an applied migration; a duplicate, earlier or badly named number; a table or column another unreleased migration already makes; any change to the coordinator's own files.
   - Exit 2, hold: any new migration, a changed or removed seam record or enum, or a change to how a database is built or seeded. Also when the check itself cannot run: it never passes by failing.
3. **One applier:**
   - one test database and one merged app (the owner, 7 Dec 2026: "All tests should run on single database and single merged app"; 2 Dec: "Database is one. Not copy."). The test coordinator is its only runner, and applies a batch's signed-off migrations before that batch's tests;
   - only the nightly (or the coordinator) moves the shared database, and only to a commit on the integration line.
4. **Doubles parity.** A test double that accepts writes must refuse what the real module and its table refuse, with a parity test beside it.

## The lane's side

- Run the check before each candidate's gate. Exit 1 rejects the candidate into the next round, with the reasons in its brief. Exit 2 holds the module and re-runs the check every few minutes until the coordinator signs off or refuses. Every hold, refusal and release goes to the orchestrator's review queue.
- Run no database-backed test outside the test coordinator: it runs every such test on the one database, against one merged build per batch.
- Builders write a schema change as a new numbered file and end their final answer with a `## Data changes` section: `module | file | table.column | why the criterion needs it`. They never apply migrations to a shared database.

## Talking to it

- Claude sessions (the orchestrator, lane drivers, other coordinators) message it directly.
- Headless builders (Codex runs) cannot hold a conversation. They reach it through files: their `## Data changes` section, and the hold the check puts on their commit.
- Decisions on money, real sends, safeguarding people or security still go to the council, never to the coordinator.

## Lessons from its first day

- Check before you trust a word: "mock" suites in 8 of 10 modules started PostgreSQL.
- The modules had no in-memory stores; services ran SQL directly. Do not write an in-memory copy of a table: it is a second schema that drifts. Fast tests that need data use the real services on a per-set database.
- Never rename or "clean up" an applied migration, not even its line endings: checksums are the runner's, and the order already in the database is the truth. Record that order; stop new collisions.
- The lane depends on the coordinator's tools: it runs them from a branch that moves only after their tests pass.
- A full acceptance run holds the shared test database's lock for its whole length; a job that prepares the shared database waits behind it. That is a live holder, not a dead one: find the process before you kill anything.
- Every new per-set database also loaded the development seed: over 20 minutes and a server-wide lock each time. No fast test read it. Gate databases skip the seed (a switch the preparer honours for named databases only); the shared database always carries it.

## When it is invoked (Ammar, 7 Dec 2026)

"It's invoked at design, architecture and implementation time." Not only at the gate:
- **Design:** a module design's data part (tables, columns, keys, constraints, stored enums, seam records) goes to the coordinator before the design is done. Its answer (what exists, what another lane claims, reserved numbers, what must change) goes into the design. The design gate sends back a design whose data part has no coordinator answer (skills `design-new`, `design-amend`, `design-reconcile`, `design-gate`).
- **Architecture and plans:** seam records, shared enums and table ownership are fixed only after the coordinator answers. A plan names each step's tables and migrations and gets the coordinator's answer before the build (skills `factory-seams`, `planning`).
- **Implementation:** every builder brief carries the coordinator's notes for its module. Builders ask before writing when unsure, write schema changes only as new numbered files, run database-backed tests through the coordinator's gate command, and end with `## Data changes` (skills `builder`, `coding`, `factory-migrations`). The check still gates every candidate.
- **The channel:** Claude sessions message the coordinator. Headless builders and lanes use the data inbox: `requests/<job>.json` in, `answers/<job>.md` out, plus `modules/<module>.md` notes that the coordinator keeps for each module. The coordinator is the only writer of its data repository.

## Its repository (amendment, 7 Dec 2026)

The owner: "Yes build data inbox, in fact a repo where everything is written by one session and it's the gate keeper." The tools, ledger and records live in their own repository, not in the product.

- **On the first project:** bare `E:/erp/data.git` on the build machine; the coordinator's clone `D:/Documents/Projects/school-erp-data`; the lane and nightly run `E:/erp/data-live/tools`, a checkout of its `live` branch.
- **Holds:** the check, applier, parity and inbox tools; the claim ledger and apply order; every request and answer; sign-offs; module notes; decisions.
- **One writer.** The receiving hook refuses a commit without the coordinator's mark, a path outside the layout, a rewritten or deleted branch, and a `live` whose tool tests fail. This stops mistakes, not an attacker: the mark is not a signature.
- **Sign-off** is a commit to that ledger, released to `live`. It covers one file content.
- **Who writes migrations:** builders draft, the coordinator owns. Nothing with a new migration merges unsigned. For a needed correction the coordinator may commit on the held candidate's branch and sign it, so the builder's round is not wasted; the lane's recheck takes that branch's newer tip.
- **Product paths** under `tooling/ops/data/` are refused: there is one copy of the tools.


## Correction, 7 Dec 2026

For part of 7 Dec every gate built a database per migration set, and template copies were proposed. That went against the owner's standing rule of one database, which had not been passed to the coordinator. Put the rule in every brief that touches test databases, before the session designs anything.
