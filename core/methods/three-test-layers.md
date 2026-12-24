# Three test layers

State: trial on one project since 2026-12-07, review by 2027-01-05

Trial review, 24 December 2026: Moving full runs out of the builder's round and onto a test coordinator and fixed lanes worked: builders no longer queued for slots and a set-up fault no longer turned a whole round red. It failed when runs were refused at pre-flight because their selectors lacked fixtures, leaving two lanes idle for about an hour. Watch: complete selectors before a lane starts, and measure over a full week, which was not done.

New 7 December 2026, in trial on the first project's Phase 2 (ten modules in parallel lanes). Not yet measured over a full week.

**Why.** A full acceptance run per builder round kept the machine full, and its results arrived after the next round had already started. Builders queued for slots, gates waited on each other, and one infrastructure fault turned a whole round red. The fix is to give each layer of testing its own clock.

## The layers

| Layer | Who runs it | What runs | When | What it decides |
|---|---|---|---|---|
| 1. Mock | builders, and the lane's gate on every candidate | compile, plus the module's fast suites: unit, in-memory, stand-ins and mirror tests | every round, minutes | whether a candidate merges into the integration line |
| 2. Nightly | one scheduled job, alone on the machine | full acceptance suites of every module merged since the last night | once a night | the next round's work for each module: open rows, regressions, repair or done |
| 3. Weekend | the same job, in full mode | every module, plus journeys and integration (end to end) | once a week | whether the line holds together; release evidence |

## Rules

1. **Builders run layer 1 only.** No builder runs the acceptance project or prepares a shared database. Their proof is a fast test for each row, written in the module's own test project, that fails before the fix and passes after it.
2. **Gate before merge.** Each round's work becomes a candidate on a trial merge (the integration tip plus the candidate, never written to the branch). The lane runs layer 1 on the trial merge. It merges the candidate only if no fast test fails that did not fail on the integration tip. It keeps the list of tests already failing there (the mock baseline) and re-reads it after every merge.
3. **Nightly alone.** The nightly job writes an exclusive marker. The runner then claims nothing else; running jobs are allowed to finish first, with a time limit. The job runs the changed modules' acceptance suites, then removes the marker. The lane reads the results and judges each module as a full gate would.
4. **Infrastructure never counts as red.** A run that failed because of the database, the cache, a timeout or a missing output is retried once. A second infrastructure failure on the same tip goes to the orchestrator, never to a builder.
5. **Test changes are not builds.** A test writer still runs the targeted acceptance rows it changed, and approving a test change still uses a targeted before-and-after run.

## Signs it is working

- Builders spend minutes, not hours, waiting for proof.
- The nightly finishes before the working day, and its red rows become the next morning's rounds.
- The share of candidates rejected at layer 1 falls as mirror coverage rises (see `mirror-tests.md`).

## Traps found in the first week

- "Fast" suites were not all database-free: 8 of 10 modules' in-memory suites started PostgreSQL. Per-candidate databases were tried and dropped: the owner's rule is one database and one merged app, so every database-backed test runs in the test coordinator's batches. Builders run only what needs no database.
- A layer-1 gate is only as strong as the fast tests behind it. With 20% of must criteria covered, most product gaps reach layer 2 first. Mirror tests close that gap.
