# The self-running lane

State: trial on one project since 2026-12-07, review by 2027-01-05

Trial review, 24 December 2026: No evidence of use found in this trial: only the commit that adopted it; no later record shows a lane running by this loop or its decisions coming back for a drift review. Candidate for removal.

New 7 December 2026, in trial. The owner asked that the lane be self-sufficient, and that what the lane decides come back for review, to check for drift, for going too far and for anything that needs a council.

**What.** One driver script per phase runs every module through its states without the orchestrator's hands. The driver runs under its own supervisor task, which restarts it and waits while a STOP file exists. The orchestrator reviews what the lane decided; it does not make each move.

## States

`waiting → session → gate-needed → (data-hold) → gating → nightly-wait → gap | repair → … → done`

There are also `writing` and `approving` (test repair), `diagnose`, `stalled` and `input-defect`.

- **Session:** a builder round, at most 15 must criteria. The rest wait in a queue.
- **Candidate:** the round's commit on a trial merge, never written to the line until it passes. A rejected candidate becomes the start of the next round, so work is not thrown away.
- **Gate:** layer 1 of `three-test-layers.md`, after the data check of `data-coordinator.md`.
- **Nightly-wait:** the module merged and waits for its acceptance run.
- **Gap:** open rows go back to a builder, at most three rounds. After that the module is `input-defect`: the input (requirement, criterion or brief) is repaired, not the code retried.
- **Repair:** a test writer repairs a batch of wrong tests. The change is approved by script (fail-first, one test per criterion, a reviewer who is not the author) and merged.
- **Order:** providers before their readers. Within that, modules with ten or fewer open rows go first (low-hanging first).

## Review queue

Every state change is appended to a review file. A review script reads it from a cursor and flags:
- **DRIFT:** a test change that removes or weakens an assertion, a criterion trait or adds a skip;
- **TOO FAR:** a commit touching files outside its seat (a test writer in product code, a builder in `Mirror/` or the coordinator's files);
- **COUNCIL:** `input-defect`, a refused repair, a question in a final answer, or a topic reserved for the owner (the profile's owner-only list, for example consent, money, real sends, protection of named people, security);
- **STALL:** no movement past a limit.

The orchestrator reads the flags, rules, and sets a state through an override file only when a ruling needs it.

## Changing the driver safely

Copy in the new file under a temporary name, create STOP, wait until no driver process runs, move the file into place, remove STOP. Merge the tooling into the integration line first, so builders and gates see the same scripts.
