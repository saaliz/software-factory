---
name: factory-business-logic
description: Implement domain rules and workflows behind verified seams, integration and persistence. Use for the business-logic layer of a factory work item, including invariants, authorization and state transitions.
---

# Implement the business behavior

Read the item's criteria, answers and proof plan; the relevant domain requirements; and completed seam, integration and migration evidence. For relevant backend risks load `factory-backend`. Honor the existing build order and any sealed tests.

## Implement from examples and invariants

1. Write the rule in the domain's words: inputs, decision, resulting state, side effects and refusals. Use a decision table or state-transition table when branches interact. A missing policy is a requirement gap, not permission to guess it from code.
2. Put domain decisions behind the agreed interfaces. Keep transport parsing, persistence and vendor-specific calls outside the rule where the existing architecture permits; avoid architecture rewrites unrelated to the item.
3. Identify invariants that must hold atomically. Put the relevant authorization and state predicates at the point that changes state; an earlier read alone may race. Use the store's actual uniqueness, transaction or concurrency mechanism, verified with competing operations where material.
4. Implement one observable criterion at a time with a failing regression or counterexample and the smallest change that satisfies it. Use controlled clocks and IDs when needed. Check boundaries such as zero/negative/maximum quantities, precision, expiry and invalid transitions only where relevant.
5. Coordinate durable writes and external effects deliberately. An outbox, reconciliation or compensation is a choice based on delivery guarantees, not a universal requirement. A duplicated request must not silently duplicate an irreversible effect when idempotency is promised.
6. Prove the journey through the real entry point and store after filling the implementations. Re-run relevant integration checks. Test denials as well as allowed behavior. Required audit and telemetry must avoid secrets and sensitive payloads.

## Exit evidence

Record criterion-to-rule-to-proof links, command results and unresolved decisions in `3-build.md`. Include what was tested with real components versus doubles. Remove temporary success fallbacks and explain any intentionally unavailable feature. Under layered delivery, hand the implemented behavior to a fresh acceptance-test writer; under tests-first, run the sealed proof and review workflow.

Never change a sealed test to make the code pass, promote a simulated expert's suggestion to a confirmed requirement, or treat unit-test success as evidence that the assembled journey works.
