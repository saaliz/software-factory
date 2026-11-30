---
name: factory-integrate
description: Wire and verify real entry points, component registrations and external adapters against agreed seams. Use after seam definition and again after data and domain behavior are implemented.
---

# Integrate before filling in behavior

Read the item, agreed seams and prior layer evidence. Early integration proves connection and explicit failure, while final integration proves the real journey. Keep those claims separate.

## Wire the path

1. Identify the actual entry point: HTTP route, command, message consumer, job or device event. Trace it through composition/registration, application boundary and outgoing ports. Do not replace the composition root with a test-only call path.
2. Bind implementations and configuration through the project's conventions. Validate required settings without exposing secrets. Keep optional capabilities explicitly disabled when their dependencies are absent.
3. Exercise real routing, serialization, lifecycle and error translation. Where domain logic or a new store is not built, assert the agreed refusal. State exactly which boundaries are real and which are temporary doubles; a healthy process alone is insufficient.
4. At external boundaries define the relevant failure handling: deadline/cancellation, bounded retry for retry-safe operations, deduplication for replay, backpressure and recovery ownership. Avoid automatic retries of a non-idempotent action with unknown outcome.
5. For events/jobs, check registration, payload compatibility and delivery semantics. For a client, check loading, empty, denial and unavailable states against the API contract. Apply only the paths this product uses.
6. Run configured wiring/contract checks. Evidence must fail if a required registration is removed, a provider returns an incompatible shape or a refusal becomes fabricated success.

## Revisit after later layers

After migrations and business logic, replace relevant temporary doubles with real components in a disposable environment. Run the journey including persistent effects and denials. Cover retry, concurrency or dependency failure where the criteria and risk require them. Test real external APIs in an authorized sandbox where available; otherwise name the boundary still unverified.

## Exit evidence

Record the path, exercised components, temporary doubles, commands and results in `3-build.md`. Early exit is “wired; behavior pending,” not “feature complete.” If there is no separate integration boundary, record the verified in-process caller path. Hand off schema needs to `factory-migrations` and rules to `factory-business-logic`.
