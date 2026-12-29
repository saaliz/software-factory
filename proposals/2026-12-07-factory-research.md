# Factory research, end to end: tokens, time, defects, tests and skills (7 Dec 2026)

Read-only research for the kit session of 7 Dec 2026. Nothing was edited, built or run in the second project. It is the evidence for `2026-12-07-factory-improvements-plan.md`. Every number names its source; **estimate** marks a number no record holds directly. It builds on the second project's own research of 6 Dec (`.local/orchestrator/research/factory-delivery-research-20261206.md`) and does not repeat it.

Path prefixes: **M** = the second project's main branch, checked out at `<a checkout of the second project's main>` (commit fdbf8817, train-36). **L** = `<the second project>/.local`. **O** = `L/orchestrator`. **R** = `O/runs`.

Sections 2 and 3 are the reports of two research sessions, kept as they were returned. The kit session spot-checked them: the 225 gate files, that no gate or window script names a journey, the conversion map's counts, the exclusions in `M/code/tools/ci/unit.sh`, and the quote and the 32 P1 lines in `R/2026-11-25/P4-msf1-identity-fix3-brief.txt`.

## 1. Tokens (the agents' own counters, 22 Nov to 7 Dec 2026)

Command, from the kit checkout: `node light/tools/tokens.mjs --project <the second project> --from 2026-11-22 --by model`, then `--by day` and `--by session`. It counts the sessions run from that folder only.

| Model | Calls | New input | Sent again | Output | Average context | Helpers' share |
|---|---|---|---|---|---|---|
| claude-opus-5-5 | 16,138 | 75,302,917 | 4,996,699,732 | 11,467,133 | 314,289 | 10% |
| claude-sonnet-5-5 | 2,546 | 15,575,244 | 484,640,563 | 2,114,780 | 196,471 | 49% |
| claude-fable-5-2 | 714 | 3,801,113 | 320,181,178 | 1,075,611 | 453,757 | 0% |
| claude-haiku-5-5 | 12 | 346,675 | 317,176 | 26,858 | 55,321 | 100% |
| **Total** | **19,410** | | **5,801,838,649** | | | 12% |

New input plus output: 109,710,331. Eleven days have calls (22 to 26 Nov, 30 Nov to 3 Dec, 6 and 7 Dec).

| Day | Calls | Sent again | Average context |
|---|---|---|---|
| 22 Nov | 2,352 | 1,060,078,135 | 455,851 |
| 23 Nov | 2,067 | 743,701,944 | 364,636 |
| 24 Nov | 1,126 | 502,054,796 | 454,220 |
| 25 Nov | 1,356 | 509,343,103 | 379,482 |
| 26 Nov | 431 | 138,418,375 | 328,866 |
| 30 Nov | 2,149 | 642,596,747 | 303,892 |
| 1 Dec | 3,720 | 669,556,730 | 184,235 |
| 2 Dec | 3,031 | 641,436,530 | 216,433 |
| 3 Dec | 1,675 | 520,485,217 | 314,560 |
| 6 Dec | 1,324 | 314,353,898 | 242,210 |
| 7 Dec (part) | 179 | 59,813,174 | 342,037 |

193 sessions; the median session made 18 calls. The twelve costliest, by tokens sent again:

| # | Session title | Calls | Sent again | Average context | Running share |
|---|---|---|---|---|---|
| 1 | Pending IAM milestones | 4,556 | 1,791,154,176 | 397,516 | 31% |
| 2 | Side chat | 1,890 | 807,481,682 | 433,287 | 45% |
| 3 | MS-V1 to MS-V6 ticket rewrite | 914 | 435,061,258 | 483,194 | 52% |
| 4 | MS-V1 Cited answers orchestrator | 1,933 | 389,709,859 | 206,466 | 59% |
| 5 | Software factory local deployment | 726 | 302,421,914 | 421,066 | 64% |
| 6 | IAM implementation over Azure | 906 | 204,914,181 | 229,316 | 68% |
| 7 | Merge lane (the second project's main) | 734 | 176,179,878 | 245,190 | 71% |
| 8 | MS-P1-P7 ticket rewrite and planning | 735 | 166,641,907 | 230,258 | 74% |
| 9 | MS-V3 first-wave lane orchestrator | 968 | 148,499,311 | 158,639 | 76% |
| 10 | MS-F2 + MS-F4 orchestrator | 270 | 121,264,601 | 454,894 | 78% |
| 11 | MS-IAM Gateway lane | 215 | 106,753,992 | 499,616 | 80% |
| 12 | Ticket-writing skill and ticket manifest | 416 | 98,828,177 | 245,340 | 82% |

These are coordinating, ticket-writing and merge sessions, not builders. Builders and test writers ran in worktrees, which the counter reads as other folders:

- **Worktree sessions:** the same command for each of the 55 worktree folders that still have session files gives 7,922 calls, 37.6 million new plus output, and 1.28 billion sent again. The largest is `wt-iam-landing2` (2,358 calls, 326 million, 138,000 a call).
- **Other vendors' builders:** `L/ms-f2-f4-build/usage.jsonl` (333 rows when read; it grows) records 28.5 million new plus output and 389.4 million re-read for the runs that carry counters (five model names, 80 runs). Its 253 Claude rows carry zeros, so they are not in this figure.

**Replay of four budgets.** The owner asked how to know which hand-over budget is best. Each main-thread call of the main-checkout sessions was read once across resumed session files (12,299 calls in 52 session files, 4.90 billion tokens of context carried; helper sessions left out). The replay hands a session over when its context passes the budget or its calls pass the limit, restarts it at the median first-call context (86,519) plus an assumed 30,000 for the plan, the delivery plan and the hand-over note, and lets it grow at the rate the real session grew. That last assumption is optimistic: a fresh session re-reads some files, so the real saving is smaller.

| Budget | Context carried | Share of today | Hand-overs in 11 days | New input the hand-overs add |
|---|---|---|---|---|
| 150,000 or 200 calls | 1.62 billion | 33% | 573 | 67 million |
| 200,000 or 300 calls | 1.90 billion | 39% | 237 | 28 million |
| 300,000 or 500 calls | 2.41 billion | 49% | 99 | 12 million |
| 400,000, no call limit | 2.89 billion | 59% | 66 | 8 million |

74% of those calls (9,148) were made above 200,000 tokens of context. The first 99 hand-overs save about 25 million tokens each; the next 138 save about 3.7 million each. What a hand-over costs in lost context is not known until it is tried, which is why the budget starts loose.

So of about 7.47 billion tokens sent again, 5.80 billion (78%) were in sessions run from the main checkout, 1.28 billion (17%) in worktree sessions and 0.39 billion (5%) in other vendors' builders. The identity project's own checkout printed no total and was not measured.

## 2. Tests and migrations (research session; nothing was run)

**The pyramid on main** (durations from the full-gate logs of 6 and 7 Dec, in `../.wt-delivery-rules/.local/conformance/960c3b5f/`)

| Kind | Size | Command | Duration |
|---|---|---|---|
| Lint, types | whole workspace | `make -C code ci-lint`, `ci-type` | 3.0 min, 1.1 min |
| .NET unit and PostgreSQL integration (same projects) | 42 projects, 1,043 run, 31 skipped | `ci-unit` | 267 to 277 s of test time; Usage 87 to 100 s for 26 tests |
| Python unit | 431 pass, 15 expected failures | `ci-unit` | 206 to 230 s; per file not recorded |
| Front-end | 87 tests, 16 files | `pnpm test` | under 5 s |
| Docs checker tests | 445 | `unittest discover -s docs` | 179 s |
| Contract | schema-diff in 28 test files; 73 pinned fixtures | inside `ci-unit`; `fixtures-check` | 4 s; rest not recorded |
| Journey legs | 4 journeys, 21 legs, 2 ready (39 steps) | `make -C code journey` | a leg 18 to 110 s; a four-journey run 280 to 378 s (**estimate**, file times) |
| Excluded integration (the migrator's apply, revert and lock test, 22 Python files, Playwright, infra) | listed in `M/code/tools/ci/unit.sh` | no gate or window script | not recorded |
| Evaluation; mutation | 4 key-check tests; none found | `ci-unit`; none | not recorded |

One full gate takes 18.0 to 20.8 min. `ci-unit` is 10.4 to 12.2 min of it, about 2.7 min being restore and build (**estimate**, by subtraction).

**Gate and window**
- **Ticket gate** (`O/wf check`, then `L/ms-f2-f4-build/gate.sh`): role-path checks, full lint, full types, scoped unit, docs build, scans and the fixtures check, with a model review in parallel. No journey leg.
- **"Affected"** is a path rule (`L/ms-f2-f4-build/scoped-unit.sh`): a diff inside one module runs that module's projects; any shared path runs everything. Of 84 surviving unit logs, 14 ran scoped and 39 fell back to the full suite.
- **Cost:** 225 batch gates (`L/ms-f2-f4-build/gates/*.txt`), median 18.0 min including the wait for the lock, 80.4 h in total.
- **Window** (`O/testq.sh`, then `O/preflight-request.sh`): the full gate on stack 1, docs tests, a scope guard and three migration rules. The merge lane then reruns the full gate on stack 2.
- **Journeys:** no gate or window script calls them, though `M/AGENTS.md` rule 8 says the windows do.

**Migrations**
- **Form:** paired `NNNN_name.up.sql` and `.down.sql` per module, run by `M/code/services/migrator` with an advisory lock and a checksum ledger. `M/docs/architecture/standards.md:51` still says Alembic, forward-only.
- **Count:** 107 on main (graph 26, ingestion 23, usage 23, retrieval 16, processing 11, identity 6, audit 2). Another 17 wait on lane branches, with no number overlap today.
- **Tests:** per-table tests apply, revert, reapply and compare with `schema.sql` in a throwaway database. A forced row-policy test runs in every `ci-unit`. No back-fill test or record was found.
- **Numbering:** by hand (`L/lanes/ms-v3/worklist.md:18`); uniqueness is checked only at pre-flight.
- **Problems:** no collision, failed revert, data loss or lock is recorded. **Corrected on 7 Dec, after `preflight.mjs --applied` was built and run on these commits.** The research session reported "25 applied up-files edited in place and 10 renamed" in commits 4e9916ee, 4981adba and 042f96b0 (24 Nov). The counts were wrong and so was "applied". Against each commit's own parent, the three commits changed 48 migration files in place (24 up-files), renamed 65 (32 up-files) and removed 1. But they were commits on the lane branch `build/ms-f2-f4`, which reached main on 30 Nov as train-25 (6c9c3520): comparing main just before that landing with main after it, no migration already on main was changed, renamed or removed. So the records show migrations rewritten on a lane branch before it landed, and no case of a migration that had reached main being edited.

**Data and environments**
- 73 shared fixtures, one seed, run-unique tenants, throwaway databases. Two stacks with one lock each; the identity project is separate.
- Collisions: test clean-up `DROP ROLE` fails because roles span databases (`L/lanes/merge-lane/LANE.md:52,97,389`); "tuple concurrently updated" (`:116`); a stack restarted mid-run (`:263,297`); journeys sharing tenants (`R/2026-12-03/MSJT-B1-fullreview.md`, P1-1).

**False red and false green**
- **False red:** trains 35, 36 and 37 each had a unit failure unrelated to the change (`L/lanes/merge-lane/LANE.md:387-418`). Of 225 batch gates, 170 carried a waived docs-build failure.
- **False green:** 7 of 108 check files report tests that cannot fail, such as the fake rollback in `R/2026-11-24/P4-msf1-identity-check.txt:9`. `unit.sh:44` records a run that skipped projects and still passed.

**Journeys**
- The decision of 3 Dec makes every acceptance test a journey step.
- `M/journeys/conversion-map.json` has 337 rows: 17 converted, 207 pending, 113 kept as checks.
- No full journey is green: the last run was 108 PASS and 69 NOT RUN (3 Dec). No run is recorded from main. The identity project's main has no journeys.

**Top six costs**

| # | Cost | Source |
|---|---|---|
| 1 | All three merge gates on 6 and 7 Dec went red for reasons outside the change; train-37 did not land | `L/lanes/merge-lane/LANE.md:387-418`; `O/trains/trains.log` |
| 2 | None of 8 scheduled windows (3 Dec 21:00 to 7 Dec 03:00) fired unattended; the scheduled job was refused three times with "Operation not permitted" | `O/testq/launchd/err.log`; `O/testq/runs/` |
| 3 | The ticket gate costs as much as a full gate: median 18.0 min, 80.4 h in total | `L/ms-f2-f4-build/gates/*.txt` |
| 4 | The journey conversion is 8% done and nothing runs journeys, so two test systems are carried | `M/journeys/conversion-map.json`; `O/testq.sh` |
| 5 | Tests that cannot fail, and integration suites no stage runs, are found only by model review | `R/*/P4-*-check.txt`; `M/code/tools/ci/unit.sh` |
| 6 | Each landed item runs the full suite twice (window, then merge gate), and missing prerequisites (docs baseline, corpus link) failed two more window items | `O/delivery/2026-12-06.md`; `O/testq/runs/2026-12-07-0744/msv3.txt` |

## 3. Review findings on code, by class and by the step that introduced them (research session)

**Scope and method.** Each day's `*-check.txt` is overwritten, so earlier rounds survive only inside the fix briefs, which embed the review they answer. Of about 150 fix briefs under `R/*/`, 121 carry a findings section (117 unique). 73 carry a review: every P1 and P2 line and every orchestrator ruling in those was read, and the full finding text of 23. Also read: 8 `*-check.txt` with no fix brief, and 9 review, delta or triage files from 3 to 7 Dec. Docs and process branches and the identity project's reviews are excluded. A finding is counted once per batch, when first raised. Every count is a hand classification, so each is an **estimate**. Total: 228.

| Class | Count (estimate) | Introduced at | Example sources |
|---|---|---|---|
| A test passes without the behaviour (a double's flag decides, a tautology, a skip, a non-strict expected failure, an assertion on the stub) | 86 | Test writing: 81 in the F2 to F4 phase-4 tests, 5 in MS-V | `R/2026-11-25/P4-msf1-identity-fix3-brief.txt`: "Tenant isolation is the flag, not the owner read". `R/2026-11-25/P4-graph-leak-fix4-brief.txt`: "stays green whether the mismatched rendition is returned or omitted" |
| A missing counterfactual or denial case, a weak assertion | 24 | Test writing (the plan named the cases; the tests skipped them) | `R/2026-11-24/P4-msf1-identity-fix1-brief.txt`; `R/2026-11-24/P4-retr-graph-usage-fix1-brief.txt` |
| Code against its contract (status, shape, name, state) | 23 (3 on the test side) | Build (seams, logic); 1 in a fix round | `R/2026-11-25/L4-logic-ingest-process-fix1-brief.txt`: "`ING-ERR-008` with 409; contract requires 429". `R/2026-11-23/w11-storage-seams-fix1-brief.txt` |
| A role-path or citation breach raised in review | 15 | Build and test writing (already measured at the gate) | `R/2026-12-01/P4-msv3-01-04-check.txt` |
| Claimed but not delivered (11), or built beyond scope (3) | 14 | Build; for at least 4 the batch brief listed tasks its layer could not deliver | `R/2026-12-02/T-msv1-06-fix2-brief.txt`; `R/2026-12-01/L4-logic-usage-gw-fix1-brief.txt` |
| Error handling, an edge case, failing open | 12 | Build (5 in test tooling) | `R/2026-12-03/T-msv5-01-fix3-brief.txt`; `R/2026-12-02/P4-test-stack-2-fix3-brief.txt` |
| A contract or spec defect (it contradicts the spec or itself, or lacks a status or field) | 10 | Contract; 1 spec ambiguity | `R/2026-12-01/P4-msv1-05-fix2-brief.txt`; `R/2026-11-25/L4-logic-ingest-process-fix2-brief.txt` |
| A missing access, tenant or sign-in check in code | 9 | Build | `R/2026-12-01/L3-seams-ask-fix1-brief.txt`: "anyone can fake the caller's identity". `R/2026-11-26/L4-retr-isolation-guards-build-brief.txt` |
| Wiring (not registered, never started, wrong surface, a stub on the path) | 9 | Integration wiring | `R/2026-12-03/T-msv1-08-fix2-brief.txt`: "The recovery sweep never runs". `R/2026-12-03/T-msv5-01-fix3-brief.txt` |
| Concurrency, idempotency | 7 | Build 5, test writing 2 | `R/2026-12-02/P01-replay-store-fix2-brief.txt`; `R/2026-12-03/MSJT-B1-fullreview.md` |
| A wrong fact in a plan, record or comment | 7 | Ticket or plan 2, build report 3, reviewer 1, orchestrator 1 | `R/2026-11-25/L4-ui-harness-fix2-brief.txt`; `R/2026-12-03/T-msv1-07-fix2-brief.txt` |
| A claim without run evidence | 6 | Build report | `R/2026-12-02/P4-test-stack-2-fix1-brief.txt`; `R/2026-12-01/L1-contract-open3-fix3-brief.txt` |
| Stale generated code or lock pins after a contract change | 4 | Contract | `R/2026-12-01/L1-msv3-contracts-fix1-brief.txt`; `R/2026-12-01/L1-contract-open3-fix1-brief.txt` |
| A migration or grant fault | 2 in reviews, 4 more after landing | Migration | `R/2026-11-24/L2-db-retr-graph-llm-fix1-brief.txt`; `R/2026-11-26/L4-ingest-sql-grants-fix-build-brief.txt` |
| Naming, style, dead code | 0 at P1 or P2 | n/a | n/a |

**Findings, ranked by cost**
- **Tests that cannot fail are 110 of 228, and 104 of them come from F2 to F4.** There, tests were written after the code and against stubs. A same-model review cleared them (`R/2026-11-24/P4-msf1-identity-check.txt`); a cross-model review of the landed tests then found 32 P1 in one batch (`R/2026-11-25/P4-msf1-identity-fix3-brief.txt`). In MS-V, where tests are sealed per ticket before the build, the class fell to 6. Cheap check: a script that refuses a skip, a non-strict expected failure and an assertion on a double's literal, plus a recorded red proof.
- **Product defects landed because nothing ran the code on its real path at build.** SQL that could not parse and SELECT-only grants (`R/2026-11-26/L4-ingest-sql-grants-fix-build-brief.txt`); no tenant filter on vector search; a ledger where "every real call gets 401" (`R/2026-12-02/L4-fix-usage-caller-build-brief.txt`); a generator that fails from the repository root (`R/2026-12-02/F-gateway-registration-root-build-brief.txt`). Cheap check: the builder proves one call per port through the real entry point, on the migrated database, as the application's role.
- **Wiring: 9 findings, 5 in MS-V ticket batches, all found with tests green,** because sealed tests call the adapter directly. Cheap check: a script that compares the contract's operations and workflows with the host's registrations and fails on an unbuilt binding in a real host.
- **Fix rounds.** 35 batches have 2 or more fixes; 33 have briefs (101 briefs). By main cause (**estimate**): the gate alone with no review 34; weak tests 24; contract mismatch 7; wiring 6; a contract gap or stale generated files 6; not delivered 5; tooling and edge cases 5; interrupted, base-sync or merge 4; access 3; other 7. About 12 rounds repeated a finding the builder could not fix without a ruling or files outside its paths (`R/2026-12-01/L1-msv3-contracts-fix1..3-brief.txt`, `R/2026-11-25/L4-ui-shells-fix3-brief.txt`).
- **The contract step: 37** (mismatch 23, contract defect 10, stale generated 4). Cheap checks: every generator's check and the fixtures check inside the contract batch; a test host that refuses a status the API file does not declare.
- **Schema-wide gaps found at the merge lane.** Seven `destructive_receipt` tables had `tenant_id` and no forced row policy (`R/2026-11-30/L2-receipt-rls-build-brief.txt`); a reworded contract comment broke every MS-V1 lane (`R/2026-12-01/L2-fix-citation-comment-build-brief.txt`). Cheap check: a contract lint that a tenant column means a forced row policy.
- **Fix rounds add defects (4 cases).** One removed cross-tenant write denials (`R/2026-12-03/MSJT-B1-delta.md`); a default flipped for a P3 broke sealed tests (`R/2026-12-03/T-msv1-08-triage.md`). Cheap check: run the batch's sealed tests after each fix, before the next review.

**Missing records.** `P4-msv1-01` and `P4-msv1-04` (2 fixes each) have no fix briefs. First-round findings of batches cleared without a fix brief cannot be recovered from `R`.

## 4. Skills and tools (kit session)

- The kit ships 23 skill folders under `skills/` and `light/skills/` (`ls -d skills/*/ light/skills/*/`), plus `council/SKILL.md` and three under `harness/plugin/skills/`: 27 skill files, 18,987 words. Eight of the 23 are about writing code (`coding`, `builder`, `factory-build`, `factory-backend`, `factory-seams`, `factory-integrate`, `factory-migrations`, `factory-business-logic`).
- The second project's main holds 10 skills in `M/.claude/skills/` (19,128 words): `coding`, `council`, `factory`, `orchestrate`, `planning`, `product-manager`, `project-manager`, `review`, `testing`, `writing-for-agents`. Its `AGENTS.md` is 92 lines, 1,773 words.
- `M/factory/tools/` at fdbf8817 holds `criteria`, `decisions`, `gate`, `journeys`, `monitor`, `orphans`, `plan`, `quotes`, `run-agent`, `seal` and `tokens`. It does not hold `blocked`, `preflight`, `kitcheck`, `reviewcap`, `rolehook` or `tickets`, and there is no `factory/KIT_VERSION`.
- The ticket-set check, run read-only on that project's 15 ticket sets (125 tickets, all written before it): none holds. 108 outside blockers with no check, 163 pairs of tickets that can run at once on one writable path, 47 missing parts, 22 Carries with nothing in backticks, 15 things carried by more than one ticket, 1 loop (a line naming who waits for the ticket).

## 5. Not measured

- The identity project: its token use, test durations and reviews.
- Tokens per accepted criterion, and tokens per ticket by step.
- Whether a migration that has reached main was ever edited before 24 Nov: only the landing of train-25 was compared.
- Whether a finding class fell because of a rule or because the work changed: the fall of "tests that cannot fail" from 104 to 6 is a before-and-after on different milestones, not a controlled comparison.
