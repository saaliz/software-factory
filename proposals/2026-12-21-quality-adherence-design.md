# Meets the requirement, joins up, reads well

**Status: proposed, not yet run.** A study and a recommendation. It decides nothing for any project and changes no tool. The owner asked on 21 December 2026 what the kit could improve for three aims: the quality of the code, close adherence to the requirement in the sealed tests and in the code, and a design whose parts join into one whole. It was written from the kit at `f0b8adf`, from the kit's own record of review findings (`2026-12-07-factory-research.md`, section 3), from its research on first-time-right practices (`2026-12-07-first-time-right-research.md`), from the council's vote of 7 December (`2026-12-07-council-improvements.md`) and from the two project analyses of 20 December. No council has checked it. Its items are numbered on from the eleven of `2026-12-20-enforce-before-adding.md`.

## The one idea

For these three aims the kit already holds the evidence and most of the designs. It holds a count of 228 review findings by class. It holds five ranked adoptions for "code that meets the requirement the first time", none voted on and none built. It holds a council vote on 33 items, of which three landings are not built.

The count says where the defects are. **Work reaches review wrong against its requirement or its contract, and not joined to the running program. It does not reach review badly written:** naming, style and dead code were 0 of 228 at the two top severities.

So this proposal invents little. It orders what is already designed by the aim it serves, adds five small things the earlier papers lack, and says which earlier votes it leaves standing.

## What the record shows

One project's reviews, classified by hand, each count an estimate (`2026-12-07-factory-research.md`, section 3). The first project was not read for this.

| Aim | Class of finding | Count of 228 | Made at |
| --- | --- | --- | --- |
| Adherence, in the tests | A test passes without the behaviour, or lacks its denial case | 110, and 6 once tests were sealed before the build | Test writing |
| Adherence, in the code | Code against its contract: a status, a shape, a name | 23 | Build |
| Adherence, in the code | Claimed and not delivered (11), or built beyond scope (3) | 14 | Build |
| A design that joins | A contract that contradicts the specification or itself (10); generated code left stale after a contract change (4) | 14 | Contract |
| A design that joins | Wiring: not registered, never started, a stand-in on the path | 9, all found with the tests green | Integration |
| Code quality | Error handling, an edge case, failing open | 12 | Build |
| Code quality | A missing access, tenant or sign-in check | 9 | Build |
| Code quality | Concurrency, a repeated request | 7 | Build |
| Code quality | Naming, style, dead code | 0 | n/a |

Three readings from outside that count belong to the second aim and the third.

- On the second project, 42 work items were recorded as built or accepted while one kind of request reached real code. Three interfaces that decide who may see what had no implementation outside one test file (`parts-not-whole.md`).
- On the first project, one clock that was never registered failed 296 tests, six registrations were lost and 162 routes were mapped twice. Parallel lanes also left 21 groups of duplicate migration numbers (`data-coordinator.md`).
- On the second project's main branch about 50 route mappings stand against 363 operations in its contracts. This is a text search from its analysis of 20 December, not a trace.

## What the kit has already

- `gate.mjs --prove` runs the two commands the seal names, the sealed tests and the whole test command, and nothing else. A project's own checks in the proof (T1, voted "now", 5 to 1) are not built. One gate row named "lint, types, unit" was found to run a compile.
- The gate checks that a `Real path:` line is in the build note and well formed. It does not run the command, as the build reference says.
- `criteria.mjs` checks the form of an objective and its criteria, "never meaning". That each criterion is found word for word in the requirements is the spec step's own search.
- `proof-table.md` is proposed and not yet run, and the sealed-tests and review references already follow it. It says itself that the gate step is not in the kit, "so nothing but the reviewer refuses a bad table".
- `tickets.mjs` reads a milestone's tickets together: what each carries, what it waits for, its writable paths, and with `--covers` every operation, table, event, screen and job the milestone must deliver. The method is in trial.
- `thick-cut.md` has an interface freeze: for every question, event and route, its giver and "real" or "not built". It is proposed and not yet run.
- `data-coordinator.md` gives stored data one owner among parallel lanes. It is in trial, and it covers stored data only.
- `review.md` sends a rule enforced only by reading to the retro, and `retro.md` is proposed and not yet run. Its rounds rule says a wording preference or an improvement "can follow". No tool records what was left to follow.
- `deep-modules.md` is in the build briefs with "no measured effect recorded".
- None of the five adoptions of the first-time-right research is in a tool, a skill or a template: no contract part in the work item, no denied real-path line, no guesses block, no outside-paths line, no route on a finding.

## What to change

Every change names the number it should move and where that number is read. Every check takes the project's own command or file: the kit holds no knowledge of a language, a framework or a contract format.

### First

| # | Change | Aim | Where it goes | Number it should move, read from |
| --- | --- | --- | --- | --- |
| 12 | **A project's own checks run inside the proof.** T1 as voted, built now and alone, because items 13, 14 and 22 run on its list. The proof keeps each check's name, its command and its exit code, so a row says what ran | Code quality | `gate.mjs`, `factory/checks.json` | Fix rounds caused by the gate alone: 34 of 101 fix briefs. Rows that ran something other than their name: one found. From `proof.json` |
| 13 | **A contract part in the work item, and a name check.** The first of the five adoptions. Under `## Contract` the item lists each operation, status code and field its criteria name, with the contract's path and line. `criteria.mjs` fails a name in backticks that is not in that file. The project's generate command is one of its listed checks, and a tree left dirty by it is red | Adherence, in the code | `core/item.template.md`, `criteria.mjs`, the spec reference | Contract findings: 37 of 228 (23, 10 and 4). The research's own test: they halve for each reviewed item. From the review records |
| 14 | **The gate runs the real path, and a denied one.** The third adoption. The seal names one command for each port and the last line it must print, and one denied call for each port with an access rule. `gate.mjs --prove` runs them and compares. The command is the test writer's, because a builder's line is a claim | Adherence, in the code; a design that joins | `seal.mjs`, `gate.mjs`, the sealed-tests and build references | Findings raised with the sealed tests green: 18 (wiring 9, access 9). From the review records |
| 15 | **The proof table's gate step.** The gate reads `## Proof`: one row for each criterion, none blank, a control named on each `always` row, the red command written beside each `none` row. The method moves from proposed to a trial, with the two numbers it already names | Adherence, in the tests | `gate.mjs`, `proof-table.md` | Criteria with no row at review; faults that reached a later step and no row caught. Neither is recorded today |
| 16 | **One count of what is joined.** The planned `wiring.mjs` compares two lists of names. It takes two more pairs, each from the project's own commands: operations in the contracts against routes the host registers, and ports declared against ports with an implementation outside the test folders. The three counts are written with the count of what is proven on the main branch (item 1) | A design that joins | `wiring.mjs` (planned), the record of item 1 | Operations a request can reach: about 50 of 363 on the second project. Ports with no implementation outside tests: 3 on 22 November. Routes mapped twice: 162 on the first project |

### Then

| # | Change | Aim | Where it goes | Number it should move, read from |
| --- | --- | --- | --- | --- |
| 17 | **A scope check by paths.** The fifth adoption. At the start of a review every changed path lies under the ticket's writable paths or has a line `Outside paths: <path> - <reason>` in the build note, and every name the ticket carries is in the diff | Adherence, in the code | `gate.mjs --can-start review`, `tickets.mjs` | Claimed and not delivered, or beyond scope: 14 of 228 |
| 18 | **A guesses block before the code.** The fourth adoption. The builder's plan lists each guess with its source, or `-> question`. The research's own test: it is removed if more than half of the items with a contract or ruling finding said "none" | Adherence, in the code | The build reference, the gate | Items with a contract or ruling finding whose block said "none" |
| 19 | **The word-for-word check is a script.** Where a project names its requirement files (Q2, voted "now", not built), `criteria.mjs` fails a criterion whose words are not found there and that names no answer | Adherence, in the tests | `criteria.mjs` | No finding of this kind is on record. It turns a session's claim into a check |
| 20 | **Shared things have one owner before the first ticket.** The pre-flight fact sheet's step on start-up dependencies gains one list: each thing every lane shares (the clock, the caller's identity, the error shape, configuration, generated code), where it is registered and the one ticket that carries it. `tickets.mjs --covers` already refuses a delivered name no ticket carries | A design that joins | `slice-tickets.md`, the fact sheet | Failures from a shared thing nobody owned: 296 from one clock on the first project |
| 21 | **A finding carries its kind.** Each line under `## Review` ends in one word from a short list, the classes of the table above and "readability", for must-fix and can-follow alike. A small script counts them over the merged items | Code quality | The review reference; a counter beside `blocked.mjs` | Can-follow findings by kind for each release: not recorded today. It is the reading the council set as the condition for a quality ratchet |
| 22 | **Two lines in the prover's checklist.** A failure answer for each port: what the caller sees when a dependency is down, and that it refuses. A repeated request: the same call sent twice has one effect | Code quality | `proof-table.md`, rules 9 to 13 | Error handling and failing open: 12 of 228. Concurrency: 7 |

## Not proposed

- **A quality ratchet.** The council voted it later (0 for now, 1 for trial, 3 for later, 2 against), until a defect class from lint, types or complexity shows in review findings. It has not. Item 21 makes that condition readable; today it cannot be read, because such findings are sent to "can follow" and nothing counts them.
- **A design map with rules generated from it.** The council voted no (0, 0, 3, 3): a project's rule cards already hold forbid and require patterns. Item 16 counts the joins and writes no rules.
- **Flagging changed lines no sealed test reaches,** and **expected values checked against the requirement's examples.** Both were voted no.
- **A new design method.** `thick-cut.md` and `slice-tickets.md` already name who gives each interface and what a milestone delivers. One is not yet run and one is in trial. A trial of the first is worth more than a third method.
- **A design review for each milestone.** The slice tickets already have one full review. A second reading would add the rounds both projects are trying to lower.
- **A route on every finding,** the second adoption. It serves fix rounds, and belongs with item 11.

## Order

**Amended by the council of 21 December 2026** (`2026-12-21-council-quality-adherence.md`; the owner confirmed release A and release B on 21 December 2026; the trials and the later items are not yet confirmed). This order replaces the one first proposed.

1. **Release A: items 12, 21 and 23.**
   - Item 12: a check that ran and printed nothing it was meant to print is red.
   - Item 21 moves up from "then", because it is how the later items' numbers are read.
   - Item 23 is new: the gate tests itself. Each release carries planted wrong changes, and the gate must refuse each one: a proof that scored no criterion, a result from another commit, and a test that passes on the base with no recorded counterfactual.
2. **Release B: item 14, with item 16 folded into the earlier proposal's item 5** as one wiring tool.
   - The test writer names the real-path command at seal time, or writes `not built`. The gate refuses review until a command is named.
   - A project may give a screen-level command as the real path.
3. **Items 13 and 15, as trials on one project each.**
4. **At most two changes to what the gate refuses in one release,** so that the effect of each can be read.
5. **The numbers are read two weeks after each release,** before items 17 to 20 and 22 are built.

## What needs the owner's word

- **Taking T1 out of landing 2** while the earlier proposal asks to pause landings 2 to 4.
- **Items 13, 14, 17 and 18 were never put to a council.** They come from research that says of itself "every check below is a design, not a tested change".
- **Items 13, 14, 15 and 17 change what a project's gate refuses.** Each is off until a project turns it on, by a file that is off when absent.
- **Item 16 widens a trial** the council kept "only if wiring faults persist after the real-path rung has run on a project". Item 14 is that run, so the pair the council voted on waits for it.
- **The layered build order.** The research names it as a risk inside the kit: it seals tests after the build, the condition under which 104 of the 110 test findings were made. Its trial is due for review on 22 December 2026. This proposal asks that the review read how many such findings each order produced.

## What is not known

- The 228 findings are one project's, read by one session and classified by hand. Reviews of document branches and of the project's second repository were left out.
- "0 of 228" counts what reviewers raised at the two top severities, under a bar that sends a wording preference or an improvement to "can follow". Neither project has measured duplication, complexity or size. Code quality in that sense is unmeasured: the record does not show it is good.
- The fall of test findings from 104 to 6 compares different milestones. It is not a controlled comparison.
- Whether a test writer can name the real-path command at seal time is not known. Under the layered order the port may not exist yet.
- The count of about 50 reachable operations is a text search of route mappings.
- No adoption here has been tried on any project.

Check: every change names a number and where it is read; every change says where it goes in the kit; each check takes the project's own command or file; nothing here is described as run; no project is named.
