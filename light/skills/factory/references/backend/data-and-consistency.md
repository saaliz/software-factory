# Data, concurrency and consistency

Use the `factory` skill's `references/migrations.md` for persistent transitions. This reference covers runtime correctness.

1. Name the invariant and its atomic boundary. Identify conflicting operations, then use the store's real transaction, uniqueness, conditional write or lock mechanism. A check followed by an unrelated write is not atomic enforcement.
2. Decide consistency from the user-visible rule. If a read can be stale, state how stale and what the caller sees. Reconcile indexes, replicas and caches with the authoritative store; an optimistic UI does not change backend truth.
3. Separate domain values: decimal amounts with currency/rounding; measurements with units; opaque IDs retaining leading zeros; instants, dates and zoned recurrence. Check serialization/persistence round trips across actual runtimes.
4. Bound reads and writes. Inspect access patterns, indexes and plans with representative data. Detect repeated per-row queries, unnecessary materialization, unbounded exports and long transactions. Count connection pools across instances and other clients against actual service capacity.
5. Cache with explicit ownership, keys, expiry/invalidation and failure behavior. Include identity/isolation in keys where required. Test stale authorization and invalidation races when a cache participates in a sensitive path.
6. Coordinate database writes and external effects. Choose an outbox, deduplication record, reconciliation or compensation only when its guarantee is needed. A committed write and failed send must leave recoverable state.

Test conflicting operations with barriers or controlled scheduling where possible, not just sleeps. Verify state after rollback, partial failure and retry through the real persistence mechanism; an in-memory substitute cannot prove database isolation or constraints.

Record unresolved scale limits, recovery exposure or replica-lag assumptions. A clean migration does not prove correct business meaning; review criteria and data semantics together.
