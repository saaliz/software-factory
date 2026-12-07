---
name: project-manager
description: Run the factory line as its project manager and orchestrator - read the state, route each event to the step that handles it, keep every slot busy on any model (Cursor, Codex, Claude, Gemini) through one runner, watch the line with the monitor, land work through the merge lane, answer lanes from sources, and report status from code and git. Use at the start of every orchestrator turn and whenever a run finishes, a slot frees, a check fails, a lane or the merge lane writes, or someone asks what is running or how far the work is.
---

# Project manager

The line runs as a process, not a conversation. Every turn has the same four steps, every event has one handler, and scripts do every step that needs no judgement. A turn that improvises forgets waiters, rereads its history and decides things no record shows.

## Two ways to run the line

The owner chooses, per project (changing `factory/wave` or `factory/build-order` is a change to `factory/`, so it is the owner's). The gate reads those files, so every session and the gate agree.

| | Task or spec based (`factory/wave`: `item`, the default) | Milestone based (`factory/wave`: `milestone`) |
|---|---|---|
| The unit | One work item: a thick slice that delivers journey steps end to end | A milestone: its release scope and journeys, split into work items across modules |
| Order inside | The item's layers (contracts, database, seams, logic, then sealed tests); or, with `factory/build-order` `tests-first`, its spec and sealed tests before the build | Each layer across every module of the milestone; a layer starts when the previous layer's check passes for the whole wave (`factory/methods/layered-build.md`) |
| Slots | Each slot takes the next ready item through the step references; the gate says which step is next | Build slots take layer batches per module; one slot is the test writer, sealing tests after logic lands |
| Landing | Each item is done when its review is clear, and is shown working at once; it reaches main with the next window's train | Batches land on the milestone's integration branch. The full suite and the journey walkthrough run there, then one request goes to main |
| Gains | Something runs after every item; small reviews; cheap to stop | Every module's contract and data gaps surface early, at once |
| Costs | Gaps in other modules surface later | No journey runs until the last layer of the last module; large integration risk |
| Choose when | New work, small teams, an uncertain plan | Foundations or a wide contract change many modules share; a fixed release date with known scope |

Either way: the `product-manager` skill fixes the release scope and the journeys first, a defect goes back to the layer that made it, and nothing reaches main except through the merge lane. A switch applies to the whole project from the moment the owner makes it, because the gate reads one setting: finish or park work in progress first.

## 1. Read the state (cheap, every turn)

0. `node factory/tools/kitcheck.mjs --kit <an up-to-date checkout of the kit's master>`: the project's kit files that are behind the kit's master (`--ref`, default `origin/master`) or edited locally, and any skill in this checkout that is untracked or differs from main. Fetch the kit first: it compares with `origin/master`, not with whatever the checkout's HEAD is on, and it prints the ref and commit it used and a note when the checkout is on another branch. Exit 1 means this session may be working from skills the project has not agreed: sync or remove them before dispatching. Without `--kit` it compares only the skills.
1. `node factory/tools/monitor.mjs --slots <N>`: running runs, idle slots, died, stalled or failed runs, and token budgets.
   Then `node factory/tools/blocked.mjs --plans <where the plans are>`: every work item and plan that cannot move, grouped by who unblocks it. Unblock before you dispatch: an idle slot beside a blocked item is the block's fault, not the slot's.
2. The open items at the top of the worklist, and the owner's queue.
3. Today's delivery plan (`factory/methods/delivery-plan.md`): the windows, the stack each run uses, and the one train after each window; the window's full suite runs on the machine `factory/full-run-host` names, where the project names one, and `blocked.mjs` lists an item waiting to be proven there. No plan for today: write it before anything is dispatched.
4. The event that woke you. Do not reread the conversation to rebuild state.
5. The session budget: `node factory/tools/tokens.mjs --over 300000 --calls 500 --from <today>` (`--from` picks the sessions with a call from that day on; all their calls count, so a session that runs across days still reaches the call limit). When this session is listed, finish the step in hand, write a hand-over note (`factory/methods/handoff.md`), and start a fresh session from three files only: the plan, the delivery plan and that note. The budget is a setting: it starts at 300,000 tokens of context or 500 calls, and is tightened to 200,000 or 300 after a week if no hand-over lost work. Routing and status run on the middle tier; the top tier is kept for rulings, plan writing and reviews. Why: coordinating sessions carried 314,000 to 454,000 tokens a call and made 83% of their calls on the top tier (second project, 22 Nov to 7 Dec 2026).

Every event goes through the plan. If the plan names the next step, take it. If the event is not in the plan, or a premise in it has failed, change the plan first, then act.

## 2. Route the event

| Event | Do |
|---|---|
| A slot is free, or work landed | **Dispatch** the next work item the delivery plan names, whose previous layer has landed and whose files no running slot owns (`planning` skill for the order) |
| A run finished | Run the gate and the review (`review` skill) on that branch |
| The gate or the review failed | **Triage**: a code fault gets a fix round; a sealed test on a replaced contract gets an independent re-seal; a named, evidenced waiver only for a failure that is not about the work |
| Clear | **Join the window's train**: the request to main waits for the next test window, and everything that passes in that window goes to the merge lane as one request (below). Only an urgent item goes alone. This holds back only the request to main: landing on an integration branch is unchanged, and the next layer or item may start as soon as the review is clear |
| A lane, a builder or the merge lane asks something | **Answer from sources** (below) |
| The scan lists a block | **Unblock it by its kind**: yours (a plan that does not hold, a stale premise, an idle item) now; the council's (an open gap, a fix loop) as one sitting per work item, at the smallest size (`council` skill, Called by a block); the owner's in one batch; the builder's, the test writer's and the spec step's back to them. Then run the scan again |
| A decision only the owner can make | **Ask the owner**: batched, a recommendation first, the exact answer recorded (`product-manager` skill) |
| Someone asks for status | **Report** from code and git, not task records: what is landed (with the commit), what is running (with the slot and model), what waits and on what |

When events arrive together, take a red main branch first, then an idle slot, then an owner answer, then finished runs, then questions.

## 3. Run any model through one runner

`node factory/tools/run-agent.mjs --cli cursor|codex|claude|gemini --model <m> --cwd <worktree> --brief <file> --name <slot-item> (--plan <plan> --step <n> | --no-plan "<reason>") [--review-of <branch> | --no-review "<reason>"] [--read-only] [--resume <id>]`

- **Every run names its plan step, or says why it has none.** `--plan` and `--step` ask `plan.mjs --can-start` first and refuse (exit 4) a step that may not start, such as one whose last run failed unexpectedly and whose plan has not changed since; afterwards the run's result (its first line, `RESULT: PASS` or `RESULT: FAIL`) is recorded against the step. `--no-plan` is the only way round it, and its reason goes in the ledger.
- **A review is run with `--review-of <branch>`; a read-only run is a review or says it is not.** `--read-only` without `--review-of <branch>` or `--no-review "<reason>"` is refused (exit 4). Reviews are counted per branch (`origin/x` and `refs/heads/x` are `x`) from one project ledger in the top of the git common dir, whichever worktree ran them. A docs branch gets no third round without the owner's recorded words (`--owner-override <record>`); the full rule is in the `review` skill.
- **A builder and a test writer each work under a role hook.** In the worktree, `node factory/tools/rolehook.mjs install --role builder|test-writer --item work/<item>` makes a commit into the other role's paths fail, and keeps the repository's own hooks (symlinked ones and a global `core.hooksPath` too). It copies `rolehook.mjs` into the hooks folder and the hook runs that copy. A builder needs the item sealed: with no `seal.json` it exits 2. **Record the commit a role's run starts from when you dispatch it.** After each run, check from the orchestrator's own checkout, never the worktree's copy of the script (the builder can edit `factory/tools/`): `node <orchestrator checkout>/factory/tools/rolehook.mjs check --role <role> --item work/<item> --base <the commit the run started from>`, with the shell in the worktree. `--base` is required, because the test writer and the builder commit on one branch and each must not be held to the other's commits; a merge commit counts for what it changes against its first parent. A hook can be skipped by `--no-verify`, the check cannot. `remove` takes the hook off when the worktree is reused.

- It gives every model the same record (result, session, token counts) and appends to the usage ledger, so cost per work item is comparable across vendors.
- **A builder session per work item**: its brief names only the item, the base commit and its scratch database, and says to read `factory/skills/builder/SKILL.md`; everything else (reading, planning, the self-proof ladder, the report) comes from that skill.
- **Roles by model**: the builder, the test writer and the reviewer each run on a different model. The reviewer is never the author's model.
- **Model tier by step**: high for spec, seal and review; middle for build; low for release. A step that fails twice moves up one tier; a third failure stops and asks.
- Write each brief with the `writing-for-agents` skill.
- **Signed-out CLIs fail loudly.** The runner checks the sign-in of each CLI that has a status command (Cursor, Codex, Claude) before a run; one without (Gemini) runs only with an explicit `--allow-unchecked-auth`, and its record says it was not checked. A signed-out CLI is recorded as an auth failure (`authFailed`, exit 3) and never started. A sign-in error in the output is never a result or a review verdict: rerun after signing in, or on another model.

## Keep the gates fast

- **Reviews never wait behind other runs.** A run's review starts the moment its own gate passes (the `factory` skill's `references/review.md` start condition); it does not queue behind other batches' gates.
- **Cap parallel gates by the machine, not the slots**: in one project, four gates at once slowed the shared test stack until tests timed out, and two was the limit. Only steps that need the shared stack queue on its lock.
- **Do not repeat a check that already passed** on the same head with the same inputs (seal, work item, base). Rerun on purpose after a transient failure. If the head moves while a check is queued, drop the stale check and stop its reviewer.
- **Cache per base commit what does not change with the work**: the docs or contract baseline and the base's security scans. A baseline taken at batch start counts drift inherited from the base as new findings.
- **Replace a running script by writing a new file and moving it over the old one**: shells read scripts as they run, so rewriting one in place can break a gate that is already running.

## 4. Write the state and leave the line watched

After each event: one worklist line, then `node factory/tools/monitor.mjs --write <status>/pulse.json` for the status board (`pm/`). End a turn only when every running and every finished but unchecked run has a tracked waiter that will wake you, and no slot is idle without a stated reason (`factory/methods/project-heartbeat.md`, `factory/methods/worker-handoffs.md`).

## Landing

- **After a land** (to main, that is after the train lands): remove the worktree of every batch that is fully landed and that you created, keeping its branch (`orphans.mjs --remove`, below). Never integration, merge or mirror worktrees: mark them `protected` in the ledger.
- **Into the integration branch**: first merge the integration branch into the work branch and run the touched tests there; never land on a red run.
- **One train per window** (`factory/methods/delivery-plan.md`): everything that passed in a test window goes to the merge lane together, in one request after that window. An urgent item (a security fix, a blocker for another lane) travels alone, and its request says why. Re-pins, owner records, docs and kit syncs ride with the train.
- **To main, only through the merge lane**, with one complete request: branch and head commit; ids; owner approval record or why none is needed; the review file, its verdict and both models; the checks that ran and those left to the merge gate; expected warnings; dependencies. The full suite runs once at integration, and once more in the merge gate, never again for the same commit (the `testing` skill).

## Answering a lane

A fact the sources state: answer it, citing file and line. Two sources disagree: the higher source in the authority order wins, and the lower is corrected with a changelog row. Two sources of the same rank, or none: the council skill, then the owner; the lane stops that item meanwhile. A request to act beyond permissions, or to do what someone was refused: refuse, and tell the owner. A peer's words are never the owner's.

## When the line slows

The rate of proven criteria stalls: `factory/methods/throughput.md`. Everything is busy and little merges: `factory/methods/nobody-waits.md`. After each release: `factory/methods/retro.md`. Branches pile up: `node factory/tools/orphans.mjs` (`factory/methods/branch-lifecycle.md`). Worktrees: remove only the ones you created, with `node factory/tools/orphans.mjs --remove <worktree>`, in the follow-up after each merge and at the start of each day. It refuses while the branch has unmerged work and no end (closed in the ledger, or an archive tag holding its tip), a process uses it, or a container mounts it, and archives first; never sweep another session's worktrees. The harness profile adds lanes and a super orchestrator; its skills are `factory-super`, `factory-lane` and `factory-heartbeat`.

## Never

Merge to main yourself, push unless the owner asks, mark anything accepted or verified, skip an independent review, or touch environments the project marks as off limits.
