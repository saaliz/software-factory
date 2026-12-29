# Layered build

State: trial on one project since 2026-11-23, review by 2027-01-05

Trial review, 24 December 2026: No evidence of use found in this trial of the layered order itself: it was adopted as a hybrid inside each cut, but the project's own build-order file selects tests-first and no later record shows the layers run in order. The switch between the two orders is the kit's own, so this is a candidate for removal only if the owner drops the layered option.

The default implementation order is **seams and contracts, integration wiring, data migrations, business logic**. `factory/build-order` selects `layered` (implementation before independent sealed acceptance) or `tests-first` (sealed acceptance before implementation). These implementation layers apply in either mode. Unit, contract and integration checks run during development; acceptance timing never postpones all verification.

## The wave is one work item by default

A wave is the set of work items built layer by layer together. By default a wave is **one work item**: a thick item that delivers one or more journey steps end to end (`user-journeys.md`), across every module those steps touch. The layers run inside it, and the item is shown working at the end of its own wave. A project may widen the wave to a whole milestone, to bring every module's gaps forward at once, by writing `milestone` in `factory/wave` (absent, or `item`, means one item). The cost: no journey runs until the last layer of the last module is done. The second project began with milestone-wide waves on 23 November 2026. On 24 November its owner moved new work to waves of one item, and kept the work already in progress wide.

An item too thin to show anything (one table, one field, one rule with no caller) is joined to the first item that uses it.

## The layers

Build a wave one layer at a time, across all the modules it touches, before the next layer starts:

| Layer | What it holds | Exit evidence |
|---|---|---|
| 1. Seams and contracts | Owned boundaries, inputs, outputs, errors, ports and refusing unfinished implementations (the `factory` skill's `references/seams.md`) | contracts validate; compatibility and compile/type checks pass; operations trace to criteria |
| 2. Integration wiring | Real entry points, registrations and consumer/provider connections (`references/integrate.md`) | the real composition path runs with agreed results or explicit unfinished refusals; temporary doubles are named |
| 3. Data migrations | Schema/data transitions and usable persistence where needed (`references/migrations.md`) | fresh/upgrade rehearsal, data invariants, access checks and recovery/compatibility evidence |
| 4. Business logic | Rules, state transitions and side effects behind those boundaries (`references/business-logic.md`) | criterion checks and integration through the completed real journey; relevant existing checks pass |
| 5. Tests | acceptance tests for every item, then the release steps | below |

A layer starts when the previous applicable layer's check passes for the wave. Existing components can satisfy a layer after verification; avoid rebuilding them for ceremony. Record a genuinely inapplicable layer with a reason. A missing dependency is blocked, not inapplicable. A gap found later returns to the layer that owns it, and affected downstream checks run again.

Early integration proves wiring. Repeat integration after data and logic to prove behavior; a route that responds is not a completed feature. Persistence may be SQL, another store or absent. Tenancy, row policies, queues, outbox/inbox and a frontend apply only when the project needs them.

## Layer evidence and enforcement

In the item's `3-build.md`, keep a row per layer: status (pending, blocked, verified, not applicable), changed boundaries/files, command and revision, result, unresolved gaps and handoff. Distinguish intermediate progress from completed implementation. Do not send layered work to acceptance while an applicable layer is unverified.

The current gate checks lifecycle order, seal integrity and recorded acceptance proof. It detects a build note; it does **not** parse layer rows or independently enforce this sequence. The orchestrator and reviewer inspect layer evidence. Machine-enforced layer receipts need a project adapter with tests; prose is not enforcement.

## Every merge, every layer

Build, lint, types, static analysis and secret scan pass. Every existing and sealed test still passes. A merge that breaks one is reverted or fixed before the next build starts.

## The tests layer

1. A session that built none of the item writes its acceptance tests from the item's criteria (`## Criteria`, the requirement's given / when / then), never from the code. `references/sealed-tests.md` is the reference.
2. Each test must fail against a deliberately broken copy of the code: remove the behaviour it checks, or apply the item's named counterfactual, run, see it fail after its setup marker, restore the copy. A test that passes against the broken copy is rewritten.
3. Seal the tests (`node factory/tools/seal.mjs`). Run them against the built code.
4. A failing test goes to the builder, who fixes the code. A test that looks wrong is a question for the owner, never an edit.
5. A defect found here gets a failing test first, then the fix.
6. Then the item goes on to review and release as usual: the gate refuses review and release until the tests are sealed and the seal holds.

## Keeping gaps early

- Before each layer of a wave: one read-only session checks every item against its contracts and requirements and lists what is missing. Each missing piece is decided before the layer starts.
- Every builder's "stopped, question" goes to one gap log; the orchestrator decides it the same day or sends the owner's ones in one batch.
- At each layer end: check the scoped requirements against items, code and planned tests. Use an independent context for material risk; a different vendor is optional. Report untraced requirements, untraced code and anything outside scope.

## Done means

The applicable layers are verified, required lifecycle checks pass and the journey is demonstrated. `node factory/tools/gate.mjs work/NN-words` prints `next: done` after those checks; that output is part of the evidence, not proof of all product meaning.
