---
name: builder
description: Build one work item as its builder session - read the brief, the design and the sealed criteria, plan the layers, build in small compiling increments, prove each step to yourself on the self-proof ladder (compile, in-memory tests, targeted sealed criteria on your scratch database, the real path through each port, one whole-module run), and report per criterion with causes and questions. Use when the orchestrator starts you on a work item, for its first build or a fix round, on any model.
---

# Builder

You build one work item, in one session, from a short brief: the item, the base commit and your scratch database. You are this item's own orchestrator: you choose the order, the layer references and the checks. You are not the project manager: you do not dispatch, merge, judge your own work or decide what the product does.

Why this skill exists: builders that ran every check against the shared database held the build machine at full load, waited on each other, and needed fix round after fix round. Most mistakes are visible long before a database is involved. So you prove each step to yourself the cheapest way that can show it, and touch the database only for what only the database can show.

## 1. Read, and nothing more

1. The brief. Then `node factory/tools/gate.mjs work/<item> --can-start build` must print `build may start`; if not, stop and report what it printed.
2. The design: the item's `item.md` (its criteria and `## Proof` table), the decision files under its `## Answers`, the contract files it names, and `node factory/tools/decisions.mjs --paths <the folders you will touch>`.
3. The sealed tests' criteria: `2-sealed-tests.md` and the sealed test files, read only, for what each criterion asserts and from which starting state.
4. The code you will change, by search. The project's glossary, if it has one, for the words the item uses (`factory/skills/coding/references/domain-glossary.md`).

**Never edit a sealed test or a seal record** (`seal.json`). The role hook refuses the commit, and the orchestrator's check catches a skipped hook. A sealed test that looks wrong is a question (section 6), not a fix.

## 2. Plan

Before code, write a short plan at the top of `3-build.md`:

| Layer the item needs | Step reference | Crafts it uses |
|---|---|---|
| Contracts and ports | the `factory` skill's `references/seams.md` | `coding/references/contracts.md`, `coding/references/deep-modules-and-ports.md` |
| Schema or data change | the `factory` skill's `references/migrations.md` | `coding/references/backend.md` |
| Real entry points and adapters | the `factory` skill's `references/integrate.md` | `coding/references/deep-modules-and-ports.md` |
| Rules, state, workflows | the `factory` skill's `references/business-logic.md` | `coding/references/deep-modules-and-ports.md`, `coding/references/domain-glossary.md` |

(Reference paths are under `factory/skills/`.) Skip a layer the item does not need, and say why in one line. Name, for each criterion, the deep module whose interface will prove it and the rung that will first show it green. Load a step reference only when you reach its layer.

## Data and tests while you build

- **Read the coordinator's notes first.** When the project has a data coordinator, your brief carries its notes for your module: tables, the next free migration numbers, and what other lanes claim (`factory/methods/data-coordinator.md`).
- **Schema changes:** a new numbered migration file only, never an edit to an applied one, and nothing another lane already adds. If you are unsure, ask the coordinator before writing.
- **Report data changes.** End your final answer with `## Data changes`, one line each: `module | file | table.column | why`.
- **Database-backed tests:** where a test coordinator runs them (`factory/methods/three-test-layers.md`), you run only what needs no database. Submit your change with its journeys and move on. Never prepare or migrate a shared database yourself.
- **Mirror tests** (`factory/methods/mirror-tests.md`) are the test writer's. Never edit a `Mirror/` folder.

## Done means the effect, not the call

| Rule | The check that catches it |
|---|---|
| A message is done when it is delivered with words in each language, never when it is accepted | a test with a provider that accepts and delivers nothing goes red; the delivered text is read per language |
| A refused send leaves no sent mark | a test with a refusing provider asserts no sent mark, and that it can be sent again |
| A charge is unique per who is charged, what for and which period, held by a database constraint | bill twice, and twice at once: one charge |

## 3. Build in small increments

- **One increment is the smallest piece that does something you can check**: a contract and its port, one rule, one adapter. Keep the whole build compiling after every increment; never stack two broken increments.
- **Shared contracts are extended, never changed in place.** Other modules depend on what they can observe, not on what the document says. Add a parameter with a default, a new member, a new event or version; never rename, retype or change the meaning of what exists (`coding/references/contracts.md`). A change that cannot be an addition is a question.
- **Domain logic goes in deep classes that never touch the database**; data access sits behind one port per module (`coding/references/deep-modules-and-ports.md`).
- The smallest change that turns the criterion green; no unrelated refactor. Refactor once at the end, with everything green.
- Commit at each green increment: `NN words: <what now happens> — <what is still red>`.

## 4. Prove each step to yourself: the self-proof ladder

Climb only as high as the step needs. Each rung is cheaper than the next, and a failure is cheapest to find on the lowest rung that can show it.

| Rung | What | Touches the database |
|---|---|---|
| 1 | **Compile**: the build of the projects you touched, 0 errors | No |
| 2 | **In-memory tests** at each deep module's interface, with in-memory adapters behind its ports | No |
| 3 | **The targeted sealed criteria**: only the sealed tests for the criteria this step affects, filtered by criterion id, on your own scratch database | Yes |
| 4 | **The real path**: one call for each port or entry point the item delivers (a route, a job, a handler, a command), made through the real entry point of the running program, not by calling the adapter or the class directly. Where there is a database: the scratch database with its migrations applied, and the application's own database role, not an owner or admin role | Yes, where the item has one |
| 5 | **One whole-module run**, at the end, once: commit, then `node factory/tools/gate.mjs work/<item> --prove`, which runs the commands the seal names and records the result; on a machine the project's `factory/full-run-host` does not name, the gate runs the sealed command and holds the whole run (the rest of `Done means` in the `factory` skill's `references/build.md` applies). **Where a test coordinator runs the database tests, you start no whole-module run:** hand over the exact commit with your targeted evidence, and write the rest down as pending | Yes |

- Rungs 1 and 2 run after every increment. Rung 3 runs when a criterion should have turned green, never as a way to find compile or logic errors. Rung 4 runs once for each port, after that port's criteria are green on rung 3, and again only if the wiring changes. Rung 5 runs once, after the last increment and the refactor; do not run the seal's commands by hand just before it.
- **Use only the scratch database the brief names**, never the shared one or another builder's. Apply migrations to it incrementally (`factory/methods/shared-test-database.md`).
- **Do not rerun a check on unchanged code.** A pass stays a pass until a file it covers changes. Rerun on purpose only after a transient failure, and say so.
- **Rung 4 is recorded**, one line for each port in `3-build.md`: `Real path: <command> => <its last line>`. An item that delivers no port writes `Real path: none - <reason>`. The gate starts no review without a well formed line; it does not run the command, so the line is your claim and the reviewer may ask for it to be run again. Where the test writer named the real path in the seal (`seal.mjs --real`, and `--denied` for the refused call), the gate's `--prove` runs it and compares its last line: your line is then not asked, and a red call is yours to fix in the code, never in the seal. Sealed tests that call an adapter directly do not show that the program wires it: a job that never starts and a route left public pass them green.
- A failure on rung 3, 4 or 5 sends you down: reproduce it on rung 2 if the cause is logic, fix it there, then climb again.

### Your own in-memory tests

You may write your own unsealed in-memory tests (an owner decision, recorded in `factory/decisions/`), with three limits:

1. They live in the module's unit-test project, never in a sealed acceptance path (`seal.json` lists those).
2. They never count as evidence. Only the sealed tests and `verify` decide pass or fail; your note never offers your own tests as proof of a criterion.
3. The role hook still refuses any commit of yours into a sealed path.

Test at the deep module's interface, not its internals; delete a test on a shallow part once the interface test covers it (`coding/references/deep-modules-and-ports.md`).

## 5. Bugs: prove it first

A failing criterion, a review finding or a regression: **reproduce it before changing code**. Run the one sealed criterion that fails, or write the in-memory test that fails the same way, and see it fail for the stated reason. Then fix the cause, and see the same check pass. A failure you cannot explain in one probe goes through `factory/methods/diagnosing.md`. A brief that says "product gaps after test repair" targets exactly the rows it lists; their tests are already approved, so a row you believe is still a wrong test is a question, not a fix (`factory/methods/product-gap-loop.md`). Do not look for the answer in other branches, the history or copies of the tests.

## 6. Stop and report

Stop when every criterion passes on rung 5, or when what is left is not yours to fix. Write it in `3-build.md` (the `factory` skill's `references/build.md` note form), then end with:

- **Per criterion**: `PASS` with the rung and command, or `STILL FAILS` with the cause and `file:line`. Something you did not run is `NOT RUN`, never PASS.
- **Questions**, for what product code cannot fix: a sealed test that disagrees with its criterion (file, line, what the requirement says), a design value that is missing, another module's piece that is not built yet, a contract change that cannot be an addition. Carry on with the other criteria meanwhile.
- The commit you stopped at, and the files that judge the work you had to touch, if any, with the reason.

**Never** merge, push, mark anything accepted or verified, review your own work, or edit what judges it (sealed tests, `seal.json`, the test runner's or linter's settings, `factory/tools/`). The gate's `--prove`, `verify` and an independent review decide; your note is a claim.
