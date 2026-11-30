---
name: coding
description: How code is written in this factory - readable first, contract first, deep modules, a pure core with I/O at the edges, built in layers, never editing a sealed test. Use whenever writing or changing code, including a fix round, a refactor, a migration, an API, a worker or a screen; read references/backend.md for server, data and contract work and references/frontend.md for screens.
---

# Coding

Code here is read by more agents than people, and rewritten by sessions that never saw it written. So it optimises for the next reader: plain, small and checked by scripts.

## Always

1. **Readable first.** Small units, names that say what they mean, idiomatic for the language, matching the surrounding code. Comments say why, not what. Formatting comes from tools, not debate.
2. **Contract first.** The contract files are the source of truth: the API spec, the event spec, the schema and shared payload schemas. Change the contract before the code that uses it, and generate types and clients from it. Never hand-copy a schema.
3. **Deep modules.** A small interface over real work. Each module owns its data; others use its public contract only (`factory/methods/deep-modules.md`).
4. **A pure core, I/O at the edges.** Rules, parsing and scoring are pure functions behind ports; the database, storage, queues and models are adapters. Pure code gets most of the tests and is the easiest to change.
5. **Explicit errors.** Typed errors with the catalogue codes the contract names. Retry only transient failures, with limits. Never swallow an exception. Fail fast on bad configuration.
6. **Idempotent and replayable.** Every handler, job and pipeline step is safe to run twice. Publish events with a transactional outbox, never "write, then hope to publish".
7. **No new abstraction, service, store or framework** without a named need. An architectural one needs a recorded decision.
8. **Secrets only from configuration references.** Never in code, tests, logs or briefs.

## How a build session works

- **Build in layers**: contracts, database, seams, logic. Each layer's check passes before the next (`factory/methods/layered-build.md`). The `factory-build` step skill holds the steps.
- **Never edit a sealed test.** A sealed test that looks wrong is a question for the owner. A failing one is either a product bug, which you fix, or a test of a replaced contract, which an independent test writer re-seals.
- **The smallest change that turns the criterion green.** No unrelated refactors in a build or fix round.
- **A defect: reproduce it first**, then fix the cause, not the symptom (`factory/methods/diagnosing.md`).
- **Report with the command and its last lines.** "It works" is a claim; the gate is the check.

## By area

| Work | Read |
|---|---|
| APIs, data, migrations, workers, events, multi-tenancy, models | `references/backend.md` |
| Screens, states, clients, i18n and right-to-left, accessibility | `references/frontend.md` |
| Tests | the `testing` skill |
