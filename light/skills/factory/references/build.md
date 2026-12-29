# Build

Use when: Implement a factory work item through seams, integration, data migrations and business logic, honoring its build order and sealed tests. Use after the gate permits build or when review requests repairs.

Follow `factory/methods/every-step.md`, `factory/methods/test-first.md` and `factory/methods/affected-testing.md`. Model: the middle tier, chosen by whoever started you; the high tier where a criterion touches rights, safety, money or something sent to a real person. Failed attempts never raise the tier: the third failed round stops the step for an independent audit of its input. Keep this builder's context for repair passes; a fresh worker receives only its brief and source pointers. Return compile/type feedback before handing off.

## Order

`factory/build-order` decides acceptance timing. Implement through `factory/methods/layered-build.md`: seams and contracts, integration wiring, data migrations when needed, then business logic. Load the corresponding reference (the `factory` skill's `references/seams.md`, `references/integrate.md`, `references/migrations.md`, `references/business-logic.md`) only for the current layer; use `references/backend.md` for relevant backend depth. Run unit/contract/integration checks during development. Repeat integration with real implementations after data and logic. Existing components can satisfy a layer after verification.

In `layered` mode no acceptance seal is required before the initial build. Record each layer's evidence in `3-build.md`; once all applicable layers are verified, hand off to a fresh acceptance-test writer. The gate detects this note, not the completeness of its layer rows: the orchestrator checks that explicitly. In `tests-first` mode acceptance is sealed before build. Once a seal exists, all seal/proof requirements below apply in either mode.

## Start

`node factory/tools/gate.mjs work/NN-words --can-start build` must print `build may start`. If it does not, stop and say what it printed.

## Read, and nothing more

- The work item's `item.md`, existing layer evidence and every decision file it names under `## Answers`. Provisional answers may guide reversible work within authority; reserved decisions do not become authorized merely by appearing in a note.
- `2-sealed-tests.md` and sealed tests when they exist, read only.
- The code you will change, by search.

## Do

- Criterion by criterion: a unit test, see it fail, the code, see it pass. Criteria that share one piece of code may share a cycle and a commit.
- After each fix, run the changed-behavior regressions and small direct contract checks with reviewed exact mappings. Keep compile/type/static, seal, source and boundary checks. Run full sealed/package/project commands at the explicit build-delivery checkpoint, not after each repair.
- Solve it yourself: do not look for the answer in the history, in other branches or in copies of the tests.
- Build to the table under `## Proof` in `item.md` (`factory/methods/proof-table.md`, rule 4). Change neither it nor anything that judges the work: the sealed tests, the test runner's settings, saved snapshots, the pipeline's and the linter's settings. Where one of those must change, name the file and the reason in the note for the reviewer.
- A sealed test that looks wrong, or that disagrees with its criterion, is a question, with the file, the line and what the requirement says. Do not work around either. Carry on with the other criteria.
- A failure you cannot explain in one probe goes through `factory/methods/diagnosing.md`.
- At the end, with everything green, refactor once (`test-first.md`, rule 4).

## Coming back from a review

- Read `## Review` in `item.md` and `4-review.md`. Fix every finding marked "must fix before release" that names code or a test. A finding marked for the owner is not yours.
- Leave `## Review` as it is: the next review rewrites it. Add to `3-build.md` under the line `After the review:`.

## Done means

For the initial layered build, every applicable layer has verified evidence and the real journey's configured checks pass. Record completion in `3-build.md` and hand off for independent acceptance. Do not claim a nonexistent seal or run proof before acceptance tests are sealed. The following requirements apply after a seal exists, including repairs in either mode:

- At build delivery, the required sealed tests' command is green, counted from its output.
- `node factory/tools/seal.mjs work/NN-words --check` prints `the seal holds`.
- Everything is committed, and then `node factory/tools/gate.mjs work/NN-words --prove` prints `proven at <commit>`: the gate runs the commands the seal names and keeps the result in `proof.json`. Your note saying green is a claim; the review cannot start without this run, and any commit after it means proving again.
- `3-build.md` holds one `Real path: <command> => <its last line>` line for each port the item delivers, or `Real path: none - <reason>`; the gate starts no review without it (it checks the line is there, not the command). Where the seal names the real path (`seal.mjs --real`, the test writer's line), the gate runs that call itself in `--prove` and this line is not asked; a port the seal still calls `not built` is the test writer's to name once you can show it running.
- The project's whole test command is green at its required build-delivery checkpoint. A targeted repair pass alone is never "done".

## Commit

`NN words: <what now happens> — <tests green, what is still red>`

## Note

`3-build.md`: per criterion or group, files and tests, failing regression/counterexample line, compile feedback, affected base/head/registry pins, selection reasons/direct contracts and counts; full/E2E not run until its checkpoint; what is still red and anything for the reviewer; and the `Real path:` lines, one for each port, each the command made through the real entry point and its last line (`Real path: none - <reason>` where the item has no port).
