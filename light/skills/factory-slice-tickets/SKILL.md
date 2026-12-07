---
name: factory-slice-tickets
description: Write a milestone's slice tickets so one fixed-scope review passes - a pre-flight fact sheet first (baseline, code facts as ref:path:line, branch and migration collisions, locks and byte pins, live or frozen tests, behaviour that already exists, start-up dependencies), then tickets from it, a script that checks the set (complete against the milestone's list, every blocker named or checked, no loop, nothing carried whole by two tickets, no shared path between tickets that run at once), one review and delta checks. Use when turning an approved design into several work items for a milestone, on a repository with more than one branch or lane.
---

# Slice tickets

Follow `factory/methods/every-step.md`. Model: the high tier. The method is `factory/methods/slice-tickets.md`; this skill runs it in order.

## Do

1. Check the preconditions: the design, decisions and contracts are approved. If not, stop and send the gap to `council`.
2. Write the fact sheet, `<plan folder>/<milestone>/preflight.md`, by the method's section 1. Its scan:
   ```bash
   node factory/tools/preflight.mjs --base <base> --paths <files the slices will touch> --migrations <migrations folder> --successors '<successor glob>'
   ```
   Done when: each of the eleven items has a line and every fact a ticket will name is pinned as `ref:path:line`.
3. Slice by the method's section 2. Where installed, load Matt Pocock's `to-tickets` for slicing and agent-skills `planning-and-task-breakdown` for size and order.
4. Write each ticket as a work item (`factory-spec` for the folder, branch and criteria) with the method's section 3 added. Where installed, load `writing-for-agents`.
   Done when: `node factory/tools/criteria.mjs work/<item>` prints `criteria hold` for each.
5. Check the set:
   ```bash
   node factory/tools/tickets.mjs <tickets folder, or each work item folder of the milestone> --covers <plan folder>/<milestone>/preflight.md
   ```
   Name this milestone's tickets and nothing else (`work/12-tags work/13-find ...`, never `work` alone): an item of another milestone is not this set's to fix. Fix every line it prints in the ticket it names; never loosen a ticket to pass.
   Done when: it prints `tickets hold` and the waves. Then run it once with `--verify`: each ticket it names waits on an outside blocker that has not landed, and goes in the note.
6. Run the other mechanical checks, then one full review on another model (`factory-review` brief, the bar in the method's section 4), then delta-only checks until clear.

## Commit

`<milestone>: slice tickets — <how many tickets>, fact sheet at <commit>`

## Note

In the fact sheet's folder: the scan's commit, the `PF-n` findings sent to the owner, and which tickets are Ready (blockers landed, cited lines re-read at that commit).
