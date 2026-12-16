---
name: coding
description: How code is written in this factory - within the decisions already made (ADRs), readable first, contract first, deep modules, a pure core with I/O at the edges, built in layers, never editing a sealed test. Use whenever writing or changing code, including a fix round, a refactor, a migration, an API, a worker or a screen; read references/backend.md for server, data and contract work and references/frontend.md for screens.
---

# Coding

Code here is read by more agents than people, and rewritten by sessions that never saw it written. So it optimises for the next reader: plain, small and checked by scripts.

## Decisions already made come first

Accepted decisions (ADRs) are settled: code works within them and never re-argues them. Reading every ADR costs tokens on every call, so read only the ones that govern your files:

1. **Before editing:** `node factory/tools/decisions.mjs --paths <the files or folders you will touch>`. It prints one line per accepted decision in scope. Keep each as a constraint. Open the full ADR only when a line is not enough for the change in front of you.
2. **After editing, before reporting:** `node factory/tools/decisions.mjs --check`. It runs the decisions' mechanical checks (forbidden and required patterns) on your changed files and exits 1 on a violation. Fix the code, never the rule.
3. **A decision that seems wrong** for this change is a question, not a workaround: stop that item and ask (the `council` skill, then the owner). An accepted decision is never edited, only superseded by a new one.
4. **No rule card yet:** if a decision you depend on has no entry in `factory/decisions/rules.json`, say so in your report. The `product-manager` skill adds cards.

## Always

1. **Readable first.** Small units, names that say what they mean, idiomatic for the language, matching the surrounding code. Comments say why, not what. Formatting comes from tools, not debate.
2. **Contract first.** The contract files are the source of truth: the API spec, the event spec, the schema and shared payload schemas. Change the contract before the code that uses it, and generate types and clients from it. Never hand-copy a schema.
3. **Deep modules.** A small interface over real work. Each module owns its data; others use its public contract only (`factory/methods/deep-modules.md`). Domain logic in classes that never touch the database, data access behind one port per module, mocks only at the system's edges: `references/deep-modules-and-ports.md`.
4. **A pure core, I/O at the edges.** Rules, parsing and scoring are pure functions behind ports; the database, storage, queues and models are adapters. Pure code gets most of the tests and is the easiest to change.
5. **Explicit errors.** Typed errors with the catalogue codes the contract names. Retry only transient failures, with limits. Never swallow an exception. Fail fast on bad configuration.
6. **Idempotent and replayable.** Every handler, job and pipeline step is safe to run twice. Publish events with a transactional outbox, never "write, then hope to publish".
7. **No new abstraction, service, store or framework** without a named need. An architectural one needs a recorded decision.
8. **Secrets only from configuration references.** Never in code, tests, logs or briefs.

## How a build session works

- **Build in layers**: contracts, database, seams, logic. Each layer's check passes before the next (`factory/methods/layered-build.md`). The `factory` skill's `references/build.md` holds the steps; the `builder` skill holds how a builder session plans, proves each step to itself (including one real call through each port the item delivers) and reports.
- **Never edit a sealed test.** A sealed test that looks wrong is a question for the owner. A failing one is either a product bug, which you fix, or a test of a replaced contract, which an independent test writer re-seals.
- **The smallest change that turns the criterion green.** No unrelated refactors in a build or fix round.
- **A defect: reproduce it first**, then fix the cause, not the symptom (`factory/methods/diagnosing.md`).
- **Report with the command and its last lines.** "It works" is a claim; the gate is the check.

## Data changes and the one database

- **Schema:** stored data has one owner, the data coordinator, when the project has one (`factory/methods/data-coordinator.md`).
  - Write schema as new numbered migrations that only add: new tables, nullable or defaulted columns, indexes existing rows satisfy.
  - Removing, renaming or tightening goes in two steps, after the code that needs the old shape is gone.
  - Never edit an applied migration, not even its line endings.
- **Doubles:** never write an in-memory copy of a table. A test double of another module that accepts writes must refuse what the real module refuses, with a parity test beside it.
- **Tests:** where the project runs a test coordinator (`factory/methods/three-test-layers.md`, in trial), all database-backed tests run on one database against one merged build, through it.

## By area

| Work | Read |
|---|---|
| APIs, data, migrations, workers, events, multi-tenancy, models | `references/backend.md` |
| Screens, states, clients, i18n and right-to-left, accessibility | `references/frontend.md` |
| Seams, ports, what to mock, which tests to keep | `references/deep-modules-and-ports.md` |
| A contract one module offers another: changes, errors, validation | `references/contracts.md` |
| Naming a domain concept, a term used two ways, whether to record a decision | `references/domain-glossary.md` |
| Building a work item as its builder session | the `builder` skill |
| Tests | the `testing` skill |
