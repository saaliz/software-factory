# The product-gap loop: after a test repair

State: trial on one project since 2026-12-06, review by 2027-01-10

For the orchestrator, the test writer and the builder, when a test writer has repaired sealed tests of a module whose build was already counted done. Source: the first project's line, December 2026: repaired tests showed real product gaps in modules marked done, and no step sent them back to a builder.

Why: a test that failed in its setup said nothing about the product. Once the repair lets setup complete, the same test can fail at the behaviour it asserts, and that is a gap in the product, not in the test. If nothing routes it, the module stays "done" with the gap in it.

## The three kinds of row

The test writer's repair note sorts every repaired row into one kind, with the test, its failure message and a line on why:

| Kind | What the row does now | Goes to |
|---|---|---|
| **(a) Passes** | Setup completes and the assertion holds | Nothing: it counts as a pass once the module's check runs |
| **(b) Product gap** | Setup completes, and it fails at the asserted behaviour | A builder round (step 2) |
| **(c) PENDING** | It waits on another module's unbuilt piece, or on an owner decision | The owning module's next cut, or the owner or council (step 3) |

A row the test writer cannot sort is a question to the orchestrator, not a guess.

## Steps

1. **Approve the test repair first, then land it.** It goes through the approve-a-test-only-change path: a reseal that says why (`node factory/tools/seal.mjs work/<item> --reseal "<the fault found in the tests>" <paths>`), reviewed on a model other than the test writer's, and only the rows the note names move (`review.md`, rule 7: read the reseals). Then it lands on the integration line. No builder starts on an unapproved repair.
2. **One builder round on exactly the (b) rows.** The orchestrator starts one builder session (the `builder` skill). Its brief says "product gaps after test repair" and lists each (b) row with its test, its failure message and the test writer's note, plus the item, the base commit (the integration line after step 1) and the test database or lane the builder uses. Nothing else goes in the brief; the builder skill does the rest. The builder reproduces each row before changing code.
3. **(c) rows are PENDING.** Each goes to the owning module's next cut, or to the owner or the council, with what it waits on. They are never counted as failures and never given to a builder.
4. **Judge it with the module's full check, then `verify`** (or, where the project has no `verify`, `node factory/tools/gate.mjs work/<item> --prove`). The builder's report is a claim.
5. **At most three builder rounds per set of gaps.** A (b) row that survives three rounds is an input defect, in the requirement, the design or the brief: it goes to the council or the owner (`project-manager`, the block's kind), never to a fourth round.

## When the module counts as done

Only when no (b) rows remain. Its status lists every (c) row with what it waits on (the module, the cut or the decision). A module with a (b) row left is not done, whatever an earlier note said.
