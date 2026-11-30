# Interfaces, integrations and background work

Apply to the interfaces in scope; an in-process port may need only types and errors.

| Concern | Design decision | Evidence to collect |
|---|---|---|
| Request contract | Required/optional values, bounds, normalization, errors and evolution | Valid, malformed and incompatible payloads through the real decoder |
| Collection access | Stable ordering, bounded pages, cursor/filter behavior and scope | Page edges and duplicate/missing entries during relevant updates |
| Mutation | Preconditions, conflicts and idempotency scope/retention | Concurrent requests, key replay, same key with different payload |
| Deadlines | End-to-end budget and cancellation propagation | An unavailable dependency ends within the budget and frees resources |
| Retries | Retry-safe failure classes, attempt cap and backoff | Timeout with uncertain outcome does not duplicate a real effect |
| Webhooks | Authenticity, replay protection, durable receipt and redelivery | Altered signature, old timestamp, duplicate and reordered delivery |
| Jobs | Durable enqueue, claim/lease, retry limit, dead-letter and operator replay | Worker death after effect but before acknowledgment; replay behavior |
| Events | Publisher ownership, version and ordering/delivery guarantees | Old/new consumers, duplicate and missing/out-of-order messages |

Do not promise exactly-once behavior across systems without a demonstrated protocol. State at-least-once delivery and deduplicate or reconcile when appropriate. Avoid swallowing errors into empty collections or success responses. A fallback is valid only if its degraded semantics are part of the contract.

For uploads/downloads choose size limits, streaming/backpressure, ownership checks and expiry. Constrain outbound destinations when caller input can influence them. For interactive clients define loading, empty, permission-denied, conflict and unavailable states using stable machine-readable errors and useful user-facing messages.

Document which external systems were exercised directly, via sandbox, emulator or only with a test double. Provider-contract fixtures cannot establish live credentials, quotas or connectivity.
