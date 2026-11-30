---
name: factory-process
description: Explain or apply the factory delivery process, its stage order and evidence requirements. Use to choose the next stage of a work item or diagnose a skipped handoff.
---

# Follow the delivery process

Read AGENTS.md, `factory/build-order`, the relevant work item and `factory/methods/layered-build.md`. Use `factory/methods/factory-line.md` when diagnosing a defect passed from an earlier station. The unit of delivery is a small demonstrable journey, across the modules it actually needs.

## Stages and their evidence

| Stage | Input | Output / exit evidence |
|---|---|---|
| Discovery | User intent and existing sources | Profile, scoped journey, tailored council and owned unknowns |
| Specification | Requirements and decisions | Objective, criteria, counterfactuals and proof plan; criteria check passes |
| Seams | Scoped criteria | Consumer/provider contracts, ownership, validation and refusing unfinished implementations |
| Integration wiring | Agreed seams | Real entry point and composition path, registration and failure-path checks |
| Data migrations | Required persistence change | Rehearsed transition and compatibility evidence, or explicit not-applicable reason |
| Business logic | Connected boundaries and usable store | Rules, invariants and real journey behavior; stage checks pass |
| Independent acceptance | Criteria and built behavior in layered mode | Tests from a non-builder, meaningful failing counterexample, seal and fresh proof |
| Review | Sources, diff and proof | Independent findings resolved; verdict clear |
| Release | Valid proof, verdict and release authority | Required delivery checks, rollout/rollback evidence and accepted journey |

In `tests-first` mode, acceptance tests are written and sealed after specification and before implementation; implementation still uses the four layers. Unit, contract and integration checks run during development in both modes. “Acceptance later” never means “no verification until the end.”

## Run the next stage

1. Run `node factory/tools/gate.mjs work/<item>` and inspect actual files and commits. The gate handles lifecycle transitions, seals and recorded test proof. It does **not** inspect internal layer order or certify business meaning.
2. Read the layer evidence in the build note. Select the earliest incomplete applicable layer, not whichever is easiest to code. Existing components can satisfy a layer when their fit is verified; avoid rebuilding them for ceremony.
3. Give its worker the criteria, owning sources, permitted changes, relevant stage skill and concrete verification commands. A missing command is an owned setup gap, not a passing stage.
4. Inspect exit evidence before moving on. A skipped layer needs a reason; a blocked dependency does not. Route a contract defect back to seams and recheck affected integration and later behavior.
5. Run the existing seal, proof, review and release workflow after implementation. A green wiring check is never acceptance proof. A database change is rehearsed locally before any authorized live migration.

## Completion

Report the current stage, what its evidence actually establishes, the next action and any blocking decision. Keep one clear process: specialist skills deepen a stage and cannot bypass the gate. No blanket requirement for a database, message broker, frontend, multiple vendors or parallel agents applies.
