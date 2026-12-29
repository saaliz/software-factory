# Build the seams first

Use when: Define and verify module boundaries and consumer-provider contracts before implementation. Use for the first factory build layer or a change to an API, event, job, storage port or client boundary.

Read the item, its requirements and decisions, `factory/methods/layered-build.md` and the relevant existing interfaces. A seam is the boundary between responsibilities, including boundaries within a single process. It does not imply a network service.

## Produce the smallest usable contracts

1. Trace the journey from its entry point through consumers, providers and external systems. Name an owner on both sides of each changed boundary. Reuse a sufficient existing contract.
2. Define inputs, outputs, invariants, validation and observable errors. Specify identity/authorization context only where applicable; absence of context must not acquire privileges. Include pagination, ordering, cancellation, deadlines, idempotency or event versioning where consumers need them.
3. Define values semantically: opaque identifier or numeric quantity; amount with currency and precision; instant versus calendar date versus zoned schedule. Check round trips across actual runtimes. Do not prescribe integer IDs or UTC for a date-only value.
4. Specify compatibility with current consumers. Prefer additive changes; record any break and migration plan. A consumer and provider owner reconcile disagreement before either side embeds a new assumption.
5. Add interfaces, schemas, route declarations and minimum skeletons. An unfinished implementation returns an explicit unavailable/not-implemented result, never fabricated success, an empty result masquerading as success or permissive authorization.
6. Validate contracts and compile/type-check with the project's tools. Check one valid interaction and the material refusal/malformed cases. A test double exercises contract assumptions; it is not evidence about the real provider.

## Data coordinator (architecture time)

Where the project has a data coordinator (`factory/methods/data-coordinator.md`), contracts, seams and shared types that carry stored data are its. Before a seam record, a shared enum or an ownership boundary over a table is fixed, ask it (its inbox or a message) and record its answer next to the contract. A change to such a type after it is fixed is held by the coordinator's check until it signs off.

## Exit evidence

In `3-build.md`, record the changed seams, owners, requirement links, compatibility choices and command results. Every required operation has a provider or an explicitly refusing skeleton. Name unresolved gaps. Hand the contracts and expected failures to the `factory` skill's `references/integrate.md`.

Avoid implementation-leaking schemas, DTOs coupled to ORM models, speculative service splits and silent error-shape changes. A missing boundary found later comes back here, with affected consumers rechecked.
