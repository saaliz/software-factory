# Delivery plan: one train per window, planned before the window

State: trial on one project since 2026-12-06, review by 2027-01-05

Trial review, 24 December 2026: Finished items were joined into one candidate that was built once and then run, and the candidate shipped when its runs were green: that worked on most days. It failed when a late compile error forced a rebuild and when a proof run waited behind a single CI slot. Watch: one build per candidate, a compile check before the window, and the CI slot count against the number of lanes.

The orchestrator, before each test window and whenever a result does not match the plan. The `planning` skill plans one work item: its objective, criteria, journey and slice. This plans the line: which finished items land together, which run uses which test stack, and what the owner is asked, across every lane.

WHY. On the second project, the project manager routed each event alone: a run finished, so review; review clear, so land. Every item that passed became its own train to main. Thirty-three trains landed in nine working days, ten on one day; 24 of them carried no product code. Each train ran the merge gate's full suite once more, and two of them collided on one shared test stack. Every activity had its own checked plan, but no plan spanned the lanes, so the event decided, not the plan.

## The rules

1. **A fixed landing window.** The project names its test windows (for example 13:00 and 21:00). If it names none, write one window a day into the plan and ask the owner to confirm the time. The integration branch's full suite runs in a window, on the machine the project names in `factory/full-run-host` where it names one; the merge gate then runs once on the train's head, as the `testing` skill says. Each work item proves itself before the window with its own isolated tests.
2. **One train per window.** This governs the request to main only; landing on an integration branch, and starting the next layer or item, do not wait for it. Everything that passes in a window goes to the merge lane as one request after that window. An item that passes between windows waits for the next one. Only an urgent item travels alone: a security fix, or a blocker for another lane. Its request says why.
3. **Follow-ups ride along.** Re-pins, owner records, docs and kit syncs go in the window's train, never alone.
4. **Stacks are assigned, not found.** Window runs use one test stack; the merge gate uses another; each other project or lane uses its own. Write the assignment in the plan. A run that finds its stack busy waits for it; it never borrows another one.
5. **The plan decides; events update it.** When a result arrives, find it in the plan. If it is there, take the next step the plan names. If it is not there, or a premise in the plan has failed, re-plan first: change the file, then act. Make the tools hold you to it: record each step's result with `node factory/tools/plan.mjs <plan> --record <n> PASS|FAIL <result-file>` (add `--expected FAIL` for a failure the plan already allows for, such as the environment), and dispatch only a step that `--can-start <n>` allows. After an unexpected FAIL it refuses that step until a line that is not a record is added under Updates, saying what changed. `run-agent.mjs --plan <plan> --step <n>` does both for you.

## The plan file

Write `delivery/<date>.md` beside the folder of activity plans, not inside it: the blocked-work scan (`blocked.mjs --plans`) reads every file in that folder as an activity plan. Write it once a day, before the first window. Update it after each window. It holds:

| Part | What it says |
|---|---|
| Rules for the day | The windows, the stack assignment, and which lane has priority |
| State | One row per lane or item in flight: its head commit, and its last result with the file that holds it |
| Each window | What is expected ready by then and what runs in it, in priority order; the one train after it, by item; what each train unblocks (lanes to restart, tickets to dispatch, each with its own plan) |
| Owner questions | One batch, when it is due, each with a recommendation |
| Risks | What would break the plan, and the check that shows it early |

## When a premise fails

A run that was expected to pass and failed is a failed premise, not a new event to answer on the spot. Mark the item in the plan with its result. Decide where it now lands: in this window after one fix round, or in the next window. Then move everything that depended on it. Only then brief the fix.

## Measures

Trains per day. Full-suite runs per day. Hours from a clear review to landing. A day with more trains than windows breaks rule 2: name the item that travelled alone, and why, in the plan.
