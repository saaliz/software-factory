# Backend: APIs, data, workers and models

Read with the `coding` skill. Each rule here prevented a defect in the first two projects.

## Contracts and APIs
- One route per contract operation; every response the contract declares (success, validation, permission, not found, conflict) is implemented and tested.
- A resource the caller may not see and a resource that does not exist return the same response, so ids cannot be probed.
- Validation at the edge, from the contract; the domain core receives typed values only.

## Data and migrations
- A migration is applied once and never edited; a correction is a new migration. Migrate, revert and re-apply cleanly, and compare the result with the schema file.
- Each module owns its schema. No cross-module joins or writes; use the owner's interface or events.
- Append-only where history matters (versions, provenance, audit). A correction is a new revision.

## Multi-tenant data (when the product has tenants)
- No data access without a tenant context taken from the token, never from the request body.
- Every table with a tenant column gets row-level security, enabled and forced, in the same change that creates it. Jobs set the tenant per transaction.
- Isolation covers every surface, not only the API: background jobs, search indexes, caches, object storage, exports and model context. Each needs its own test that attempts the forbidden read.
- Membership, a job title or a role says who someone is, not what they may read. Content access comes from an explicit grant.

## Workers, events and pipelines
- Idempotency keys on every handler; a replay changes nothing.
- The outbox pattern for publishing; consumers tolerate duplicates and out-of-order delivery.
- Time limits and retries with backoff on every external call; a stalled step ends in a known state.

## Models and prompts
- Behind a port: the model, prompt and parser versions are pinned and recorded on every output.
- Prompts are code: versioned, reviewed and evaluated against a golden set before a change lands.
- Model output is untrusted input: validate it against the contract's schema, and never let it widen access.

## Observability
- One trace span per request, job step and model call. Structured logs with an allow-list of fields: never secrets, personal data, prompts or document text.
