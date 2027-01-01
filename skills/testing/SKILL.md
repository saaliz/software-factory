---
name: testing
description: How tests are written, sealed, run and counted in this factory - acceptance tests with real counterfactuals, sealed by a session that did not build, chosen by risk, run where they are cheapest, and recorded as evidence that never rounds NOT RUN up to PASS. Use when writing, sealing, re-sealing, running or judging tests, choosing which kinds of test a requirement needs, or recording results.
---

# Testing

A test that cannot fail proves nothing, and a reviewer reading test names cannot tell. In one project, three test batches passed a review by the model that wrote them. A review on another model then found about forty must-fix faults: counterfactuals that flipped a test-double flag instead of breaking a real input. These rules exist to stop that.

## Writing a test

1. **One acceptance test per criterion**, named with the criterion's id, from the starting state the criterion names, using the shared fixture library (extend it; never copy a fixture folder).
2. **Its counterfactual changes one real input the rule depends on**, and the outcome must flip: another tenant's id, a user without the grant, a value past the limit. Flipping a mock's flag, or a test that only skips, is not a counterfactual.
3. **Expected values come from outside the code**: the criterion, a worked example, the contract. Never recompute the answer with the code under test. That two answers match proves only that they match: check the exact expected answer (status, error key, stored effect, what must not be shown) as well.
4. **Show it fails for the right reason** before sealing: against a broken copy of the code, or before the build, failing at the behaviour, not in setup.
4a. **Fail-first runs from any writer's own clean checkout, not only the orchestrator's.** Every file the run needs (the sealed tests, the plan, the line's config, the fixtures) is tracked in the repository, never in an untracked scratch folder. The approval check reads the fail-first result from one shared state location that every writer's checkout resolves to (the main checkout's state folder), so a result made from one checkout is the one approve reads from another.
5. **Record the failure.** Each kind of step sealed (entry, denial, data rule) gets a red proof in the seal: `node factory/tools/seal.mjs work/<item> --red "<kind> :: <command> :: <broken copy> :: <failing line>"`; the gate does not rely on a new seal without one.
6. **Sealed by a session that did not build**, on a model other than the builder's. The `factory` skill's `references/sealed-tests.md` holds the steps (`factory/methods/test-first.md`). A test whose logic is not built yet is sealed as a strict expected failure, not a skip.
7. **Sealing refuses what a script can see**: the rule cards in `factory/decisions/cannot-fail.example.json`, once copied into `rules.json`, stop a skip and a non-strict expected failure at seal time. A test whose assertion reads back a value the test itself set on a double stays a reading for the reviewer; the red proof is the evidence against it.

- **Assert what reaches the person** (the delivered words, the row they see), never only that a call succeeded or was accepted: a fake that accepts and does nothing must turn the test red.

## Loosened tests

An independent writer changes a sealed test only with a normal edit that keeps or tightens what it asserts. Removing, skipping or loosening an assertion needs the owner's written approval, quoted word for word in the change. Before a version is judged, list every assertion that became weaker since the last commit on the main branch: `node factory/tools/loosened.mjs <base> <head>`. Each listed line is restored or approved by the owner by name. The tool lists; it does not judge, and a changed line it shows may be stronger.

A new test counts as finished only after it has run once and got past its own set-up.

## Before a large test list

Two scripts run before a long list is started. Each reads its own section of `factory/harness.json` (the form is at the top of the tool) and exits 2 without it.

- **Leftover placeholders:** `node factory/tools/placeholders.mjs <checkout>` lists finished routes whose generated "not built" placeholder is still beside them (exit 1). A placeholder with no finished twin is honest, and `--all` lists it. A route whose path cannot be read is listed as `not compared` and is also exit 1.
- **A short trial:** `node factory/tools/trial.mjs may-start --commit <40hex> --tests <n>` refuses a list over the limit (50 unless set) until the newest recorded short run of that very commit had tests run and none failing in set-up (`trial.mjs record ...`). A commit that changes only tests needs its own trial: the shared set-up is test code. No flag overrides a refusal, and damaged records refuse.

## Which tests a requirement needs (by risk)

| Risk | What it gets |
|---|---|
| Critical: isolation, access, deletion, money, anything irreversible | Acceptance tests and counterfactuals on every surface that can leak (API, jobs, search, cache, storage, export), plus mutation testing of that code |
| Core flows and state machines | Acceptance test and a counterfactual per rule; integration tests on real dependencies |
| Detail: formats, lengths, enums, error shapes | No hand-written tests: contract tests generated from the contract files |
| A whole user journey | One end-to-end test per journey file, in every supported language |
| Answer or model quality | The evaluation suite on a golden set, never a journey test |
| Stated performance targets | A load test at the milestone that names the target |

Add a kind of test only for a defect class the others cannot catch.

## Running tests cheaply

- **Repairs run the affected tests only**: changed-behaviour regressions and direct contracts (`factory/methods/affected-testing.md`). The full suite runs at its checkpoints only: once on the integration branch and once in the merge gate, never again for the same commit. The integration run happens in the project's test window, and the merge gate runs once on that window's train (`factory/methods/delivery-plan.md`). A project may name the machine its full run may run on in `factory/full-run-host`; where it does, no session on another machine starts a full run, and the gate holds the whole command there.
- **After repairing sealed tests**, sort every repaired row: passes, a product gap (setup completes, the assertion fails), or pending (waits on another module or a decision). The note lists each with its test, failure message and why; product gaps go back to a builder (`factory/methods/product-gap-loop.md`).
- **Mutation testing** runs nightly, on critical code only.
- **Every run writes its result with its commit** and the hashes of the files it covered. Evidence is PASS only while those files are unchanged; otherwise it is STALE. Something not run is NOT RUN. Neither is ever reported as PASS.

## The builder's self-proof ladder

A builder proves each step to itself on the cheapest rung that can show it: (1) compile, 0 errors; (2) in-memory tests at each deep module's interface, no database; (3) the targeted sealed criteria on its own scratch database; (4) the real path: one call for each port the item delivers, through the program's real entry point and as the application's own database role, recorded in the build note as `Real path:` lines; (5) one whole-module run at the end, once. Only rungs 3 to 5 touch a database, and no check reruns on unchanged code. A builder's own in-memory tests live in the module's unit-test project, never in a sealed path, and are never evidence: only sealed tests and `verify` decide. The steps and limits are in the `builder` skill.

## Judging tests

A test named after a criterion has not proved it until someone has read its assertion: a reading can overrule a name. Prefer mutation results to opinions where they exist.

## When a test fails

Follow "Bugs: from a test run to a closed bug" in the `verify` skill.

## One database, one merged app, one runner (in trial since 7 Dec 2026)

For a project that runs a test coordinator (`factory/methods/three-test-layers.md`). It is in trial on one project and not yet measured; a project without one keeps the rules above, and a project with no database skips this section.

- **One runner:** every database-backed test runs on one database, against one merged build of the app, in the test coordinator's QA cycles. Tests stay apart by each claiming its own seeded unit from a pool (a tenant, an account, a site: whatever the product keeps data apart by); this needs a product that already keeps data apart that way. Several features are tested at once. A red cycle is split until each failure is pinned to one change, and the clean changes still merge.
- **Nobody else runs them:** no session or builder runs such tests on its own database or copy.
- **Failures go to a separate error handler,** never back to the session that wrote the change.
- **Sealed tests:** an edit to a sealed test or a seal record merges only with an approval record for that exact commit, written by someone who is not its author.
- **Mirror tests** (`factory/methods/mirror-tests.md`): the test writer writes a fast twin of every sealed criterion, in a `Mirror/` folder that builders may not touch.
