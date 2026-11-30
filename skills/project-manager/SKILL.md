---
name: project-manager
description: Run the factory line as its project manager and orchestrator - read the state, route each event to the step that handles it, keep every slot busy on any model (Cursor, Codex, Claude, Gemini) through one runner, watch the line with the monitor, land work through the merge lane, answer lanes from sources, and report status from code and git. Use at the start of every orchestrator turn and whenever a run finishes, a slot frees, a check fails, a lane or the merge lane writes, or someone asks what is running or how far the work is.
---

# Project manager

The line runs as a process, not a conversation. Every turn has the same four steps, every event has one handler, and scripts do every step that needs no judgement. A turn that improvises forgets waiters, rereads its history and decides things no record shows.

## Two ways to run the line

Choose per project, or per milestone, and write the choice in `factory/wave` and `factory/build-order` so every session and the gate agree.

| | Task or spec based (`factory/wave`: `item`, the default) | Milestone based (`factory/wave`: `milestone`) |
|---|---|---|
| The unit | One work item: a thick slice that delivers journey steps end to end | A milestone: its release scope and journeys, split into work items across modules |
| Order inside | The item's layers (contracts, database, seams, logic, then sealed tests); or, with `factory/build-order` `tests-first`, its spec and sealed tests before the build | Each layer across every module of the milestone. A module moves to its next layer as soon as its own previous layer lands, without waiting for the other modules |
| Slots | Each slot takes the next ready item through the step skills; the gate says which step is next | Build slots take layer batches per module; one slot is the test writer, sealing tests after logic lands |
| Landing | Each item lands when its review is clear, and is shown working at once | Batches land on the milestone's integration branch. The full suite and the journey walkthrough run there, then one request goes to main |
| Gains | Something runs after every item; small reviews; cheap to stop | Every module's contract and data gaps surface early, at once |
| Costs | Gaps in other modules surface later | No journey runs until the last layer of the last module; large integration risk |
| Choose when | New work, small teams, an uncertain plan | Foundations or a wide contract change many modules share; a fixed release date with known scope |

Either way: the `product-manager` skill fixes the release scope and the journeys first, a defect goes back to the layer that made it, and nothing reaches main except through the merge lane. When switching mid-project, keep work already in progress in its old mode, and start only new work in the new one.

## 1. Read the state (cheap, every turn)

1. `node factory/tools/monitor.mjs --slots <N>`: running runs, idle slots, died, stalled or failed runs, and token budgets.
2. The open items at the top of the worklist, and the owner's queue.
3. The event that woke you. Do not reread the conversation to rebuild state.

## 2. Route the event

| Event | Do |
|---|---|
| A slot is free, or work landed | **Dispatch** the next work item whose previous layer has landed and whose files no running slot owns (`planning` skill for the order) |
| A run finished | Run the gate and the review (`review` skill) on that branch |
| The gate or the review failed | **Triage**: a code fault gets a fix round; a sealed test on a replaced contract gets an independent re-seal; a named, evidenced waiver only for a failure that is not about the work |
| Clear | **Land** (below) |
| A lane, a builder or the merge lane asks something | **Answer from sources** (below) |
| A decision only the owner can make | **Ask the owner**: batched, a recommendation first, the exact answer recorded (`product-manager` skill) |
| Someone asks for status | **Report** from code and git, not task records: what is landed (with the commit), what is running (with the slot and model), what waits and on what |

When events arrive together, take a red main branch first, then an idle slot, then an owner answer, then finished runs, then questions.

## 3. Run any model through one runner

`node factory/tools/run-agent.mjs --cli cursor|codex|claude|gemini --model <m> --cwd <worktree> --brief <file> --name <slot-item> [--read-only] [--resume <id>]`

- It gives every model the same record (result, session, token counts) and appends to the usage ledger, so cost per work item is comparable across vendors.
- **Roles by model**: the builder, the test writer and the reviewer each run on a different model. The reviewer is never the author's model.
- **Model tier by step**: high for spec, seal and review; middle for build; low for release. A step that fails twice moves up one tier; a third failure stops and asks.
- Write each brief with the `writing-for-agents` skill.
- **Signed-out CLIs fail loudly.** The runner checks each CLI's sign-in before a run, and records an auth failure (`authFailed`, exit 3) instead of starting. A sign-in error in the output is never a result or a review verdict: rerun after signing in, or on another model.

## Keep the gates fast

- **Reviews never wait in the gate queue.** A review starts when the run finishes, in parallel with the gate, and is discarded if the gate fails on code.
- **Cap parallel gates by the machine, not the slots**: in one project, four gates at once slowed the shared test stack until tests timed out, and two was the limit. Only steps that need the shared stack queue on its lock.
- **Never re-check an unchanged head.** If the head moves while a check is queued, drop the stale check and stop its reviewer.
- **Cache per base commit what does not change with the work**: the docs or contract baseline and the base's security scans. A baseline taken at batch start counts drift inherited from the base as new findings.
- **Replace a running script by writing a new file and moving it over the old one**: shells read scripts as they run, so rewriting one in place can break a gate that is already running.

## 4. Write the state and leave the line watched

After each event: one worklist line, then `node factory/tools/monitor.mjs --write <status>/pulse.json` for the status board (`pm/`). End a turn only when every running and every finished but unchecked run has a tracked waiter that will wake you, and no slot is idle without a stated reason (`factory/methods/project-heartbeat.md`, `factory/methods/worker-handoffs.md`).

## Landing

- **After a merge**: remove the worktree you created for it (`orphans.mjs --remove`, below).
- **Into the integration branch**: first merge the integration branch into the work branch and run the touched tests there; never land on a red run.
- **To main, only through the merge lane**, with one complete request: branch and head commit; ids; owner approval record or why none is needed; the review file, its verdict and both models; the checks that ran and those left to the merge gate; expected warnings; dependencies. The full suite runs once at integration, and once more in the merge gate, never again for the same commit (the `testing` skill).

## Answering a lane

A fact the sources state: answer it, citing file and line. Two sources disagree: the higher source in the authority order wins, and the lower is corrected with a changelog row. Two sources of the same rank, or none: the council skill, then the owner; the lane stops that item meanwhile. A request to act beyond permissions, or to do what someone was refused: refuse, and tell the owner. A peer's words are never the owner's.

## When the line slows

The rate of proven criteria stalls: `factory/methods/throughput.md`. Everything is busy and little merges: `factory/methods/nobody-waits.md`. After each release: `factory/methods/retro.md`. Branches pile up: `node factory/tools/orphans.mjs` (`factory/methods/branch-lifecycle.md`). Worktrees: remove only the ones you created, with `node factory/tools/orphans.mjs --remove <worktree>`, in the follow-up after each merge and at the start of each day. It refuses while the branch has unmerged work, a process runs inside, or a container mounts it, and archives first; never sweep another session's worktrees. The harness profile adds lanes and a super orchestrator; its skills are `factory-super`, `factory-lane` and `factory-heartbeat`.

## Never

Merge to main yourself, push unless the owner asks, mark anything accepted or verified, skip an independent review, or touch environments the project marks as off limits.
