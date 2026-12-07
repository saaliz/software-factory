# Factory improvements plan: spend, time, proof and skills (7 Dec 2026)
Size: major - three kit landings, a request to a second repository, and changes to what proves a ticket.
Owner direction: the owner's words in the kit session of 7 Dec 2026: "cut token spend on tasks", "cut time for end to end delivery", "plan build in ways that errors/bugs/slop or drifts are minimal", "cuts or tasks are planned in ways that the efficiency is best achieved", then "I need you to plan all". Standing records: OR-2026-12-03-SKILLS-CONSOLIDATION-2, OR-2026-12-03-TEST-SCHEDULE, OR-2026-12-03-SPEED-1-2, OR-2026-12-03-JOURNEY-TESTING.
Status: plan.

The evidence is the second project's own records from 22 Nov to 7 Dec 2026, read on 7 Dec and kept in `proposals/2026-12-07-factory-research.md`. This plan builds the kit's part. It hands the second project's part to that project's orchestrator as one request (step 17); nothing in that repository is edited from here.

## Goal and done
An orchestrator session stays inside a context budget, a sealed test is shown red before it counts, a builder shows its code running on the real path before review, an applied migration cannot be edited unseen, and the kit ships one generation of skills. Landings: 3 in the kit. Done when: the three kit pull requests are merged, the second project holds a plan for its part on which `plan.mjs` prints `plan holds`, and the measures below have been read again after two weeks of running.

## Measures (baseline, and the target after two weeks of running)
| # | Measure | Baseline (22 Nov to 7 Dec) | Target | Read from |
|---|---|---|---|---|
| 1 | Tokens sent again a working day, sessions run from the main checkout | 5.80 billion over 11 days, about 527 million a day | under 270 million a day (the replay gives 49% at the starting budget) | `node factory/tools/tokens.mjs --by day` |
| 2 | Average context a call, top-tier sessions in the main checkout | 314,000 | under 200,000 | `tokens.mjs --by model` |
| 3 | Share of main-checkout calls on the top tier | 16,138 of 19,410 (83%) | under 40% | `tokens.mjs --by model` |
| 4 | Ticket gate, median minutes | 18.0 over 225 gates (80.4 hours) | under 8 | the gate's own records |
| 5 | Full-suite runs for one landed item | 2 (window, then merge gate) | 1 | the window and merge-lane logs |
| 6 | Scheduled test windows that fired unattended | 0 of 8 | all | the window run folders |
| 7 | Must-fix review findings that a test passes without the behaviour (estimate, hand-classified) | 110 of 228; 6 since tests are sealed first | none found after the seal | review files |
| 8 | Wiring and real-path faults found in review with tests green (estimate) | 9 wiring; 4 more after landing | none found after the build note | review files |
| 9 | Skill folders the kit ships under `skills/` and `light/skills/` (the council and the harness plugin's three skills live elsewhere and are not counted) | 23 | 10 (D3) | `ls -d skills/*/ light/skills/*/` |

Measures 7 and 8 are a hand classification by a research session, spot-checked against its sources. Every baseline is in `proposals/2026-12-07-factory-research.md`, sections 1 to 4.

## Premises (each verified, with the check)
- `seal.mjs --red` records a red proof for a sealed test (built in step 7; before it, nothing recorded one) - check: `git grep -c "redProblems" light/tools/gate.mjs` => exit 0
- The builder's proof ladder has four rungs and none goes through the real entry point - check: `git grep -c "^| 5 |" skills/builder/SKILL.md` => exit 1
- The kit ships 23 skill folders under `skills/` and `light/skills/` - check: `ls -d skills/*/ light/skills/*/ | wc -l` => 23
- `tokens.mjs --over` lists the sessions over a budget (built in step 6; before it, the tool could not) - check: `git grep -c "export function overBudget" light/tools/tokens.mjs` => 1
- `preflight.mjs` reads migration numbers and does not look for an edited applied migration - check: `git grep -c -e "--applied" light/tools/preflight.mjs` => exit 1
- The rule "applied once and never edited" exists only as prose - check: `git grep -c "applied once and never edited" skills/coding/references/backend.md` => 1
- The ticket-set check is on this branch - check: `test -f light/tools/tickets.mjs` => exit 0
- The kit's master holds the enforcement tools of 6 Dec (role hook, review cap, kit check, a step's recorded result) - check: `test -f light/tools/rolehook.mjs` => exit 0
- Token baseline: 19,410 calls, 5,801,838,649 tokens sent again, 16,138 calls on the top tier at an average context of 314,289; twelve sessions hold 82% and one holds 31% - check: read `proposals/2026-12-07-factory-research.md`, section 1 (the tables are the output of `node light/tools/tokens.mjs --project ../DocumentIntelligence --from 2026-11-22 --by model` and `--by session`, run on 7 Dec 2026)
- Worker sessions in worktrees sent 1.28 billion tokens again over 55 worktree folders; other vendors' builders 0.39 billion - check: read `proposals/2026-12-07-factory-research.md`, section 1, last part (`tokens.mjs --project` per worktree folder, and `../DocumentIntelligence/.local/ms-f2-f4-build/usage.jsonl`, 333 rows when read on 7 Dec; the file grows)
- Ticket gate: 225 records, median 18.0 minutes; of 53 unit runs whose scope was logged, 39 fell back to the full suite - check: read `proposals/2026-12-07-factory-research.md`, section 2, Gate and window (from `../DocumentIntelligence/.local/ms-f2-f4-build/gates/*.txt` and `scoped-unit.sh`; the file count of 225 re-counted by the kit session)
- No gate or window script runs the journeys - check: read `../DocumentIntelligence/.local/orchestrator/testq.sh`, `preflight-request.sh` and `../DocumentIntelligence/.local/ms-f2-f4-build/gate.sh`: no line names a journey (7 Dec)
- 17 acceptance rows are converted to journey steps, 207 are pending, 113 are kept as checks - check: read `journeys/conversion-map.json` on the second project's main at fdbf8817
- The scheduled window job fails with "Operation not permitted" - check: read `../DocumentIntelligence/.local/orchestrator/testq/launchd/err.log`, last three lines, 7 Dec
- Review findings by class: 228 must-fix findings on code, 110 of them tests that pass without the behaviour or lack the denial case, 37 at the contract step, 9 wiring - check: read `proposals/2026-12-07-factory-research.md`, section 3 (of about 150 fix briefs under `../DocumentIntelligence/.local/orchestrator/runs/`, the 121 with a findings section; a quote and the 32 P1 lines spot-checked in `runs/2026-11-25/P4-msf1-identity-fix3-brief.txt`). Every count there is an estimate
- 25 applied migration files were edited in place and 10 renamed on 24 Nov - check: read `proposals/2026-12-07-factory-research.md`, section 2, Migrations (commits 4e9916ee, 4981adba and 042f96b0 on the second project's main exist; the two file counts are the research session's and were not recounted)
- The second project's main does not hold the kit's tools of 6 Dec, and no `factory/KIT_VERSION` - check: read `git ls-tree --name-only HEAD factory/tools/` in `../.wt-bayan-main` at fdbf8817
- Rules this plan works within are already decided: a scoped gate per ticket and a full PASS reused for the same code tree, one red proof per kind of step, every acceptance test a journey step, lane branches land when green, a launchd job for the windows - check: read OR-2026-12-03-TEST-SCHEDULE, OR-2026-12-03-SPEED-1-2, OR-2026-12-03-JOURNEY-TESTING, OR-2026-12-06-LANES-LAND-WHEN-GREEN and OR-2026-12-06-LAUNCHD-WINDOWS in `../DocumentIntelligence/.local/orchestrator/owner-decisions/`

## Requirements checklist (source per line)
- [ ] K1 `tokens.mjs --over <context tokens> [--calls <n>]` lists each session past the budget and exits 1; a session inside it is not listed. The budget is a setting: it starts at 300,000 tokens or 500 calls - `core/token-economy.md` rule 1; D1
- [ ] K2 The `project-manager` skill holds the hand-over rule: a session past the budget writes a hand-over note and a fresh session starts from the plan, the delivery plan and that note; routing and status run on the middle tier, and the top tier is kept for rulings, plan writing and reviews. `core/AGENTS.template.md` rule 10 says the same thing in one line, so the entry file and the skill do not disagree - `core/token-economy.md` rules 1 and 5; `core/AGENTS.template.md` rule 10; D1; D2
- [ ] K3 `seal.mjs` records a red proof for each kind of step sealed (entry, denial, data rule): the command, the broken copy and the failing line. The gate starts no build on a seal without one. Seals written before this lands keep today's rule - OR-2026-12-03-SPEED-1-2; OR-2026-12-03-KIT-GATE-GRANDFATHER; `core/methods/test-first.md`
- [ ] K4 A sealed path that holds a test which cannot fail is refused at seal time: a skip marker, an expected failure that is not strict, an assertion on a test double's own literal. The patterns are a project's rule card, run by `decisions.mjs --check`; the kit ships example cards for two test frameworks - `skills/testing/SKILL.md`; `light/tools/decisions.mjs`; measure 7
- [ ] K5 The builder's ladder gains a real-path rung: one call for each port the item delivers, through the real entry point, as the application's own database role, on the scratch database. The build note records each as `Real path: <command> => <its last line>`, or `Real path: none - <reason>`. The gate starts no review without it - `skills/builder/SKILL.md`; `light/skills/factory-build/SKILL.md`; D4; measure 8
- [ ] K6 `preflight.mjs --applied` lists every migration file that is on the base and is changed, renamed or removed on the branch, and exits 1; a new migration passes - `skills/coding/references/backend.md` line 21; D5
- [ ] K7 The ticket-set check and its completeness check land - `core/methods/slice-tickets.md`; commit b9ee7a3
- [ ] K8 The kit ships one generation of skills, by the list under D3: today's `factory` skill, the eight step and process skills and the five layer skills become one `factory` skill, with a reference file for each of the thirteen; the eight scenario skills keep their text, with only their pointers to a moved skill changed; `init.mjs`, the process map and the discovery copies install what is left - OR-2026-12-03-SKILLS-CONSOLIDATION-2; D3
- [ ] K9 Every new or changed tool has tests in the kit's `*.test.mjs` style, and the whole suite passes - `README.md`, the status table's own rule of "built and tested here"
- [ ] K10 The methods index and the README's status table name each change, each marked not yet run on a project - `core/methods/README.md`; `skills/writing-for-agents/SKILL.md`

### The second project's part (handed over in step 17, planned there)
- [ ] B1 The kit sync lands first, with `factory/KIT_VERSION`, so the tools above reach its sessions - its plan `kit-enforcement-20261206.md`, steps 9 to 11
- [ ] B2 The ticket gate runs lint, types and unit tests for the projects the ticket touches; the path rule stops falling back to the whole suite for a change inside one module - OR-2026-12-03-TEST-SCHEDULE item 1; D6
- [ ] B3 The merge gate reuses the window's full PASS when the code tree is the same - OR-2026-12-03-TEST-SCHEDULE item 4
- [ ] B4 The window job runs unattended - OR-2026-12-06-LAUNCHD-WINDOWS; D7
- [ ] B5 The ticket gate runs the ticket's journey legs, and the window runs every ready journey - OR-2026-12-03-JOURNEY-TESTING; its `AGENTS.md` rule 8
- [ ] B6 A test that goes red for a reason outside the change goes on a quarantine list with an owner and an end date, and the merge gate reads the list - its `.local/lanes/merge-lane/LANE.md` lines 387 to 418
- [ ] B7 Migrations: `preflight.mjs --applied` in pre-flight, once the kit's landing 2 is merged and synced; a contract lint that a tenant column means a forced row policy; the migrator's own apply, revert and lock test in the window; the standards page stops saying the old tool - `code/tools/ci/unit.sh` line 45; `docs/architecture/standards.md` line 51
- [ ] B8 The contract batch's gate runs every generator's check and the fixtures check - `runs/2026-12-01/L1-msv3-contracts-fix1-brief.txt`
- [ ] B9 A script compares the contract's operations and workflows with the host's registrations and refuses an unbuilt binding in a real host - `runs/2026-12-03/T-msv1-08-fix2-brief.txt`
- [ ] B10 Its orchestrator sessions adopt the budget and the hand-over rule, once the kit's landing 2 is merged and synced - `core/token-economy.md` rule 1; K1, K2 and D1 above

### Not in scope (and why)
- A second fix round on one finding, and a builder or test writer in the other's files - already refused by `plan.mjs --record` and `rolehook.mjs` (kit pull requests 21 and 22); they reach the second project with B1.
- The review cap, one train a window, lane branches landing when green - decided on 6 Dec and in that project's own plans.
- Converting the 207 pending acceptance rows - that project's conversion waves, by OR-2026-12-03-LANES-RESTART.
- A new skill for any area - the owner chose fewer, thicker skills (OR-2026-12-03-SKILLS-CONSOLIDATION-2).
- The identity project - its test durations and token use were not measured; nothing changes there until they are.
- The other vendors' builders - 0.39 billion of 7.47 billion tokens sent again, about 5%.

## Owner decisions (asked before dispatch)
| # | Decision | Recommendation | Blocks steps | Answer (record) |
|---|---|---|---|---|
| D1 | The budget at which a coordinating session hands over to a fresh one. It is a setting, so it can start loose and be tightened | Start at 300,000 tokens of context or 500 calls: a replay of the real sessions gives 49% of today's context carried for about 9 hand-overs a day; tighten to 200,000 or 300 after a week if no hand-over lost work | 6 | "300k or 500 calls (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |
| D2 | Routing and status on the middle tier; the top tier only for rulings, plan writing and reviews | Yes: 83% of main-checkout calls are on the top tier today | 6 | "Yes, middle tier (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |
| D3 | Apply the fold of 3 Dec to the kit itself, by the list below: 23 folders become 10. That record folds the step skills into one `factory` skill and keeps the kit's scenario skills unchanged; it does not name the five layer skills, so where they go is the question | Yes: the layer skills become references of `factory`, not of `coding`, so no scenario skill grows, and "Thicker kit skills too" stays not chosen | 14 | "Fold to 10 (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |
| D4 | What proves a ticket gains one thing: a real-path line for each port, before review | Yes: nine wiring faults passed with tests green | 9 | "Yes, require it (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |
| D5 | A migration that has reached the main branch is never edited again; a change is a new migration. Nothing already edited is redone | Yes, from now on | 10 | "Yes, from now on (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |
| D6 | In the second project's ticket gate, lint and types run on the touched projects only, and in full in the window | Yes: the gate costs 18 minutes a ticket, as much as a full gate | none | "Yes, scope them (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |
| D7 | The scheduled window job is refused with "Operation not permitted": macOS will not let it read the Documents folder. Only the owner can grant that, in System Settings, Privacy and Security | Grant it, so the job decided on 6 Dec can run (OR-2026-12-06-LAUNCHD-WINDOWS) | none | "I'll grant it (Recommended)" - `proposals/2026-12-07-owner-decisions.md` |

D3's list, every folder and where it goes:

- `skills/builder`, `coding`, `planning`, `product-manager`, `project-manager`, `review`, `testing`, `writing-for-agents` (8): the same 8, text unchanged except pointers to a moved skill.
- `light/skills/factory`: `factory`, the one skill; its `SKILL.md` routes to the references below.
- `light/skills/factory-spec`, `factory-sealed-tests`, `factory-build`, `factory-review`, `factory-release`, `factory-slice-tickets`, `factory-process`, `factory-orchestrate` (8): a reference file each under `factory/references/`.
- `light/skills/factory-seams`, `factory-integrate`, `factory-migrations`, `factory-business-logic`, `factory-backend` (5; `factory-backend` brings its own five references): a reference file each under `factory/references/`.
- `light/skills/factory-onboard`: stays a skill, because it runs before a project has a profile.
- `council/SKILL.md` and the three under `harness/plugin/skills/`: not in the count of 23; unchanged.

## Risks (each checked)
- A hand-over loses what the long session knew -> step 6: the rule names the three files a fresh session starts from, and the test is a fresh session carrying on from them alone.
- The real-path rung needs a host a builder can start alone, and a project may have none -> decision D4, and the note's `Real path: none - <reason>` form in K5.
- A red proof for every seal slows sealing -> premise: one proof per kind of step, already decided (OR-2026-12-03-SPEED-1-2).
- The skills fold moves every skill file while other kit branches are open -> step 14: it is cut last, from a master that holds landings 1 and 2.
- The second project's sessions never receive these changes, as on 3 Dec -> step 17, and requirement B1 first in its plan.
- The cannot-fail patterns differ by language -> step 8: the patterns are a project's rule card, and the kit ships examples only.
- A premise about the second project changes while this plan runs -> premises: those are readings with their date, so they do not stop a kit step.
- The targets in Measures are guesses -> step 18: they are re-read against the same commands, and a missed target is reported, not explained away.

## Landings
- Landing 1 = the ticket-set check (K7), with this plan, its research file and the investigation prompt under `proposals/`; branch `ticket-set-check`; one review at the end, one full run of the kit suite, the owner's merge. It merges as soon as it is clear and does not wait for landing 2.
- Landing 2 = the budget, the red proof, the cannot-fail cards, the real-path rung and the applied-migration check (K1 to K6); branch `proof-and-spend`; one review at the end, one full run of the kit suite, the owner's merge. One landing because the five are small, three of them (K3, K4, K5) change the same seal and gate, and one review can read them together.
- Landing 3 = the skills fold (K8); branch `skills-fold`; one review at the end, one full run of the kit suite, the owner's merge. Apart because it moves every skill file and would bury landing 2's diff.

## Steps (fixed; at most one fix round each)
- [x] 1. Independent plan check - a session on another model, read-only - this file -> a dated verdict line under Updates - done when Updates holds `independent plan check (<model>): CLEAR`, or a NOT CLEAR line followed by a `delta check (<model>): CLEAR` line
- [x] 2. Ask the owner D1 to D7 in one batch, after step 1 - orchestrator - the table above -> each answer with its record - done when no row of the table reads pending
- [x] 3. Landing 1: on `ticket-set-check`, commit the completeness check, then `proposals/` as a second commit, after step 1 - orchestrator - the working tree -> two commits - done when `node --test` exits 0 and `git status --short` prints nothing
- [x] 4. Landing 1: one full review on another model, then at most one delta, after step 3 - reviewer, top tier, read-only - the branch's diff against master and K7 -> a review file - done when the review file ends `VERDICT: CLEAR`
- [x] 5. Landing 1: push the branch and open its pull request; the owner merges, after step 4 - orchestrator, then the owner - the clear branch -> a merged pull request - done when `gh pr view <n> --json state` prints MERGED
- [x] 6. Landing 2: the budget (K1, K2), after steps 2 and 5, on `proof-and-spend` cut from master - builder, middle tier - `tokens.mjs`, the `project-manager` skill, `core/AGENTS.template.md` rule 10 -> commits with tests - done when a test shows a session past the budget listed with exit 1 and one inside it not listed, and `git grep -l -e "tokens.mjs --over" skills/project-manager/SKILL.md core/AGENTS.template.md` prints both files
- [x] 7. Landing 2: the red proof (K3), after step 6 - builder, middle tier - `seal.mjs`, `gate.mjs` -> commits with tests - done when a test shows a build refused on a new seal with no red proof and allowed on a seal from before the change
- [ ] 8. Landing 2: the cannot-fail cards (K4), after step 7 - builder, middle tier - `seal.mjs`, `decisions.mjs`, the `testing` and `factory-sealed-tests` skills -> commits with tests - done when a test shows a sealed file with a skip marker refused at seal time and the same file without it sealed
- [ ] 9. Landing 2: the real-path rung (K5), after steps 2 and 8 - builder, middle tier - the `builder` skill, the build note form, `gate.mjs` -> commits with tests - done when a test shows a review refused with no `Real path:` line and allowed with one, or with `none` and a reason
- [ ] 10. Landing 2: the applied-migration check (K6), after steps 2 and 9 - builder, middle tier - `preflight.mjs` -> commits with tests - done when a test on a throwaway repository lists an edited and a renamed applied migration with exit 1, and passes a new one
- [ ] 11. Landing 2: self-check, after step 10 - orchestrator - the branch -> a self-check line under Updates - done when `node --test` exits 0, `git diff master --stat` names `tokens.mjs`, `seal.mjs`, `gate.mjs`, `decisions.mjs` and `preflight.mjs`, a grep of the diff finds each of `--over`, `--red`, `Real path:` and `--applied`, and the README's status table has a row for each of K1 to K6
- [ ] 12. Landing 2: one full review on another model, then at most one delta, after step 11 - reviewer, top tier, read-only - the diff against master and K1 to K6, K9, K10 -> a review file - done when the review file ends `VERDICT: CLEAR`
- [ ] 13. Landing 2: push the branch and open its pull request; the owner merges, after step 12 - orchestrator, then the owner - the clear branch -> a merged pull request - done when `gh pr view <n> --json state` prints MERGED
- [ ] 14. Landing 3: the skills fold (K8), after steps 2 and 13, on `skills-fold` cut from master - builder, top tier - every skill folder in D3's list, `init.mjs`, `core/process.template.json` -> commits - done when `ls -d skills/*/ light/skills/*/ | wc -l` prints 10 and `node --test` exits 0
- [ ] 15. Landing 3: self-check, one full review on another model and at most one delta, after step 14 - reviewer, top tier, read-only - the diff and K8 -> a review file - done when a grep for each heading of each moved skill finds it under `factory/references/`, `git diff master --stat -- skills/` shows only pointer lines changed in the eight scenario skills, and the review file ends `VERDICT: CLEAR`
- [ ] 16. Landing 3: push and open the pull request; the owner merges, after step 15 - orchestrator, then the owner - the clear branch -> a merged pull request - done when `gh pr view <n> --json state` prints MERGED
- [ ] 17. Hand B1 to B10 to the second project's orchestrator as one request, with this file's path and the research file's, after step 2 - orchestrator - the list above and the answers to D6 and D7 -> a plan in that project, written by its own orchestrator; B7's first part and B10 wait there for landing 2 - done when that plan names B1 to B10 and `node factory/tools/plan.mjs <that plan>` prints `plan holds`
- [ ] 18. Read the measures again after two weeks of running, after steps 16 and 17 - orchestrator, middle tier - the commands in the Measures table -> a dated line under Updates with each figure beside its baseline - done when Updates holds the nine figures, and each missed target has one line saying what is next

## Updates
- 2026-12-07: plan written, from the research of the same day.
- 2026-12-07: independent plan check (claude-opus-5-5, read-only): NOT CLEAR, 8 findings, applied: D3 now lists all 23 folders and puts the layer skills under `factory`, so the scenario skills do not grow; the research is saved as `proposals/2026-12-07-factory-research.md` and the premises cite it; the hand-over to the second project says which parts wait for landing 2; step 3 commits `proposals/`; K2 has its own done check and names the entry file's rule 10; landing 1 merges without waiting for landing 2, so the steps were renumbered (5 is new, the rest moved up one); D7 no longer offers the option the owner did not choose on 6 Dec; three path and count slips corrected.
- 2026-12-07: delta check (claude-opus-5-5, read-only): CLEAR, all eight fixed; the one wording slip the fix brought into K8 (nine for eight) corrected.
- 2026-12-07: the owner answered D1 to D7 in one batch; the record is `proposals/2026-12-07-owner-decisions.md`. D1 changed after the owner asked how to know what is best: four budgets were replayed against the real sessions (research file, section 1), the budget became a setting that starts at 300,000 tokens or 500 calls, and measure 1's target moved from 250 to 270 million a day to match.
- 2026-12-07: step 3 done: the completeness check is commit 4371fa3, `node --test` passed (352 pass, 1 skipped for an unset variable, 0 fail), and `proposals/` is the commit after it.
- 2026-12-07: the owner said "push to main". By OR-2026-12-06-KIT-PUSH-VIA-PR that means the kit's branch is pushed and a pull request opened for the owner to merge, never a push to master. So the first half of step 5 ran before step 4: `ticket-set-check` is pushed and its pull request is open. Step 4's independent review now reads the pull request, and the merge waits for its `VERDICT: CLEAR`.
- 2026-12-07: step 4 done: the full review of `ticket-set-check` was NOT CLEAR with two must-fix findings (a check dropped from a line that also names a ticket; a command that could not work for work-item tickets), fixed in commit 34c414e, and the delta by the same reviewer is CLEAR. The review file is `proposals/2026-12-07-ticket-set-check-review.md`. What is left of step 5 is the owner's merge of pull request 24.
- 2026-12-07: step 17 started on the owner's word ("Yes, hand them over"): B1 to B10 were sent as one request to the second project's global orchestrator session ("Pending IAM milestones"), with this file's path, the research file's and the decisions record's. The message is in that session's inbox and has not been read yet. The step stays open until that project holds a plan that names B1 to B10 and `plan.mjs` prints `plan holds` on it.
- 2026-12-07: step 5 done: the owner merged pull request 24 (`gh pr view 24 --json state` prints MERGED; merge commit 8288839). Landing 1 is on master. This line and the one above were written after the merge, so they are on the branch and not yet on master; they ride landing 2's branch.
- 2026-12-07: the second project's global orchestrator answered the hand-over: received, and it will write the B1 to B10 plan in the kit's plan form once the owner lifts a pause. The owner told it that morning to "pause everything else, just get that done", meaning the identity project's landing 2, whose full run is in the 21:00 window; planning is paused too. So step 17 waits on that pause, not on the kit. Two facts it gave: B1's sync is planned and is held behind train-37 under the same pause; for B4 the owner has already granted Full Disk Access once and the job still failed with "Operation not permitted", and the owner has been asked to add `/bin/bash` again (D7 stays the owner's action).
- 2026-12-07: step 6 done (commit a768105, builder on the middle tier): `tokens.mjs --over` and the hand-over rule. Seen by the orchestrator: the tokens tests pass and `git grep -l -e "tokens.mjs --over"` prints both files. Its premise now states the after-state. Run on the second project for today, the command lists one session: "Pending IAM milestones", 66 calls, latest context 754,587.
- 2026-12-07: step 7 done (commits 6edf56f and f7badf9, builder on the middle tier, one fix round): `seal.mjs --red`, form-2 seals, and a gate that gives the reason at build start in the tests-first order and at prove and review in the layered order; a seal with no form keeps the old rule. Two rulings by the orchestrator in the fix round: a reseal that changes a sealed file drops its red proofs, and the gate's state sends such an item back to the test writer (`blocked.mjs` lists it as `no-red-proof`). Seen by the orchestrator: `node --test`, 363 tests, 362 pass, 0 fail, 1 skipped.
