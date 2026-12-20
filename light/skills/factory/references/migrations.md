# Migrate data deliberately

Use when: Plan, implement and rehearse persistent schema and data transitions with compatibility and recovery evidence. Use for database migrations, backfills, constraints, indexes or persisted-format changes in a factory build.

Read the item, storage contracts, existing migration history and deployment constraints. This layer follows seam and wiring evidence and precedes new business behavior. If there is no persistent change, record why it is not applicable; do not add a database to satisfy the process.

## Data coordinator (implementation time)

Where the project has a data coordinator (`factory/methods/data-coordinator.md`), read its notes for your module before you write a migration or change a record another module uses; your brief carries them, under "Data coordinator notes". Write a schema change as a new numbered file only, never an edit to an applied one. Run database-backed tests where the brief says; the test coordinator runs the whole suites on your submitted change, and you never make, prepare or migrate a shared database. End your final answer with `## Data changes`, one line each: `module | file | table.column | why`. Your commit is checked: a refusal comes back as your next round's reasons; a hold needs nothing from you. If you are unsure, ask the coordinator before writing; do not guess and wait for a refusal.

## Plan the transition

1. Identify old/new readers and writers, current data shape, expected volume, access controls and the rollout window. Separate schema change, data transformation and cleanup. Use the existing engine and migration runner.
2. Where mixed versions must coexist, plan expansion, compatible reads/writes, bounded backfill, verification, cutover and later contraction. An offline one-shot migration can be simpler when the product permits downtime; state that constraint.
3. Assess locks, index build behavior, long transactions, unique/foreign-key constraints, default values and null semantics against the chosen engine's official documentation. Do not assume transactional DDL or online index creation is supported.
4. Decide transaction boundaries, resumability and idempotency. A migration runner may enforce once-only application; that is different from a rerunnable backfill. Capture checkpoints and detect partial completion.
5. Define verification: old/new record counts and meaning, orphan/duplicate/null checks, representative edge cases and access-denial checks. Multi-tenant row policies, inbox/outbox tables and queues apply only if the project architecture calls for them.
6. Specify recovery and its limits. Use a tested rollback where it preserves data; otherwise document a forward repair or restore with a recovery point. A down script cannot recover deleted business data by itself. A migration that has reached the main branch is never edited or renamed again; a fix is a new migration (`node factory/tools/preflight.mjs --applied --migrations <dir>` exits 1 on a breach).

## Implement and rehearse

Use a disposable database or safe copy with representative synthetic data. Test both a fresh install and an upgrade from the supported prior schema, including partially completed backfills where relevant. Check old/new application compatibility during the transition and the real access role, not only the migration administrator. Avoid editing migrations already applied to shared environments.

Record runtime and resource implications, validation output and a rehearsed recovery path. Coordinate one migration history owner when multiple workers change it. No local rehearsal grants permission to mutate live data; apply only within the user's existing deployment authority and target the explicitly identified environment.

## Exit evidence

In `3-build.md` record migration IDs, engine/version, starting schema, commands, fixture characteristics, resulting invariants, compatibility window and recovery limitations. Unrun production-scale or restoration checks remain unverified. Hand the usable storage contract and any rollout constraints to the `factory` skill's `references/business-logic.md`.
