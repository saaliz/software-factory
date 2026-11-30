---
name: factory-orchestrate
description: Coordinate or resume factory work from durable state, assigning bounded tasks and verifying handoffs. Use when running a project through its factory stages or supervising independent workers.
---

# Orchestrate the factory

The orchestrator selects ready work, supplies context, resolves dependencies and checks evidence. It does not manufacture product requirements or treat activity as delivery. The council answers material gaps; workers perform stages; scripts enforce the lifecycle they actually implement.

## Read in

Read AGENTS.md, the applicable parts of `factory/project.md`, the council's decision rights and the current work item's state. Use `factory-process` to interpret stage order. For the harness also read `factory/harness.json`, `factory/harness/supervision.md` and the current records; use the documented takeover command to reconcile live workers before launching replacements. Read tool help before using unfamiliar commands.

Git, actual worker status and checks outrank stale notes. Reconcile an unfinished run before retrying it so that two workers do not own the same changes. A resumed orchestrator needs file/commit pointers and unresolved decisions, not the previous chat transcript.

## Choose the operating size

- Light: coordinate one active builder and fresh acceptance/review contexts. If the host cannot provide an independent context, prepare a handoff for the operator and name the missing independence; do not claim self-review is independent.
- Harness: use existing supervision, lane, slot and merge tools. Add lanes only for work with settled interfaces and non-overlapping ownership. A single provider is sufficient; fresh context and separation of author/reviewer are what matter. Extra model providers are optional.
- Council seats are decision perspectives, not an instruction to launch one agent per seat. Delegate only within the host's authorization and capabilities.

## Dispatch and reconcile

1. Pick the highest-priority ready journey. Check its requirements, gate state, layer evidence and dependencies. Keep work in progress within the configured capacity.
2. Write a brief: one outcome, relevant sources, allowed read/write paths, interface and migration owner, current commit, command/workdir pairs, resource budget, stop conditions and the expected handoff. Use `factory/brief.md`.
3. Run the stage through the available worker mechanism. Separate tasks that write the same seam or migration history; serialize these or designate one owner. A worker can finish independent criteria while a material question remains pending, but cannot call the item complete.
4. At handoff inspect the diff, command result, commit, remaining gaps and seal status. Match claims to evidence. Worker completion is a request for review, not merge authority. Preserve a builder's useful repair context; acceptance and review remain independent.
5. Route a routine implementation choice to its owner. Batch unresolved requirements for the smallest council sitting. A proposed answer never authorizes a reserved action. Record a blocking question with its owner and continue unrelated ready work.
6. Merge and release only under project authority and the actual required checks. Harness users use its merge tools and resource slots. Stop launching work when the user stops the project, its queue is done, a limit is reached or all ready work is blocked.

## Handoff

In light mode keep current state and next actions in the work item's notes. In harness mode maintain its existing NOW, QUEUE, lane and worker records. Record current commit, verified results, in-flight work, decisions pending and the single next useful action. Use existing status tools rather than creating a second status system.

Judge progress by accepted journeys and verified behavior. A busy worker, a healthy process, a council vote, a stubbed route or a merged skeleton is not a finished feature.
