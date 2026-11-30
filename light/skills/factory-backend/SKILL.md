---
name: factory-backend
description: Apply backend engineering depth to factory delivery across APIs, authorization, transactions, jobs, reliability and operations. Use when building or reviewing a backend feature; load only references relevant to its risks.
---

# Backend engineering

Use the current product's stack, architecture and requirements. Backend depth fits inside `factory-build`; it does not create a competing lifecycle or require a particular framework, SQL engine, service topology or cloud.

Read the work item and relevant project profile. Identify entry points, trust boundaries, persistent state, external effects and operational constraints. Map each material risk to a criterion, verification command or explicit unresolved question.

## Route the work

| Layer | Workflow | Evidence |
|---|---|---|
| 1. Seams | `factory-seams` | Contracts and compatibility checks |
| 2. Integration | `factory-integrate` | Registered real path and predictable refusal/failure |
| 3. Data | `factory-migrations` | Rehearsed transition, or no data change with reason |
| 4. Business logic | `factory-business-logic` | Rules, invariants and real journey behavior |

Recheck integration after the data and business layers. Independent acceptance, proof, review and release still follow the selected lifecycle. Use existing verification tools; adding a new test framework or infrastructure is a separate justified choice.

## Load depth when it changes a decision

- APIs, messages, background work or external systems: [interfaces-and-jobs.md](references/interfaces-and-jobs.md).
- Identity, sensitive information, access or untrusted input: [security-and-privacy.md](references/security-and-privacy.md).
- Persistence, concurrency, caching or consistency: [data-and-consistency.md](references/data-and-consistency.md), plus `factory-migrations` for schema/data transitions.
- Production operation, availability or performance targets: [operations-and-performance.md](references/operations-and-performance.md).
- Assembled-system checks and shipping: [verification-and-delivery.md](references/verification-and-delivery.md).

For an actual browser interface, use the project's frontend workflow and verify its states against backend contracts. Do not invent a frontend for an API, CLI or batch product. Optional external skills such as Addy Osmani's frontend workflow may add depth when installed; no external skill pack is required to run this one.

## Review questions

Can the caller misuse the interface? Can a concurrent operation break the invariant? Can a retry duplicate the effect? Can a failure leak data or report success incorrectly? Can the operator diagnose and recover it? Ask only those that apply, and attach evidence rather than boilerplate answers.

## Exit evidence

Return a compact coverage table: concern, applicable or reason omitted, implementation/source, verification result and remaining gap. Include actual commands, tested revision and important environment limitations. Lack of a configured check is an unresolved gap. Never label an unavailable check passed or claim production readiness from synthetic fixtures alone.

The modular workflow and evidence-first presentation take cues from Addy Osmani's pack. These factory instructions are original and do not vendor that pack; source links and distinctions are in `factory/THIRD-PARTY.md` after installation (THIRD-PARTY.md in the kit).
