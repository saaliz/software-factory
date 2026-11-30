---
name: planning
description: How to break work down in this factory - from a requirement to milestones, journeys and work items with an objective, observable criteria and counterfactuals, in a build order that delivers something that runs. Use when writing or changing a milestone, a ticket, a work item or a requirement, when cutting a branch, or when the plan is being rewritten or audited, even for a small slice.
---

# Planning

Plans in the first two projects failed the same ways: criteria that described build steps, parts proven while nothing ran end to end, and branches that never merged. The rules below each answer one of those.

## The order

1. **Objective first.** One sentence a user would recognise: who does what, and what they see. Not "implement X".
2. **Criteria a user can observe**, each with a named starting state, one action and one observable result, and a **counterfactual**: the one changed input that must flip the result. `node factory/tools/criteria.mjs work/<item>` checks the form (`factory/methods/objectives-and-criteria.md`). Each criterion and its counterfactual also become literal rows in the task contract's truth table (`writing-for-agents` skill, `references/task-contract-template.md`), so the test writer and the builder work from the same values.
3. **The journey it proves.** Every work item names the journey steps it delivers. A journey has at least one denial step; in a multi-tenant product, every journey has a no-access and an another-tenant step (`factory/methods/user-journeys.md`, `node factory/tools/journeys.mjs`).
4. **A thick slice, built in layers.** One work item delivers journey steps end to end. Inside it: contracts, database, seams, logic, then tests sealed by a session that did not build (`factory/methods/layered-build.md`). Gaps found at the contracts layer cost least.
5. **Size.** Within the spec step's limit of criteria (`factory-spec`); one item may cross every module its journey steps touch (`factory/methods/layered-build.md`). Split by journey step, not by module.
6. **Register the branch** when it is cut, and end it merged, closed or archived (`factory/methods/branch-lifecycle.md`, `node factory/tools/orphans.mjs`).

The `factory-spec` step skill turns an approved plan record into a work item; the gate says what is next. The spec's gaps go to the `council` skill as a panel before the build (layered) or before the tests are sealed (tests-first).

## When the plan is wrong

- A defect found late goes back to the step that made it, and that step's check gains a rule (`factory/methods/factory-line.md`). Do not patch it where it was found and move on.
- Many items released and no journey running: stop adding items and walk one journey end to end (`factory/methods/parts-not-whole.md`).
- A whole-plan audit is a last resort. Scripts first (criteria, journeys, orphans, the requirements check of the `product-manager` skill), then a reading of only what they flag.
- Trying a new way of delivering: run it as a time-boxed trial with its measure fixed first (`factory/methods/delivery-trial.md`).

## What planning never does

Invent behaviour no source states (ask the council skill), weaken a criterion to fit what was built, or call an item done because its code exists.
