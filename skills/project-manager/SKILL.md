---
name: project-manager
description: Run the build line as its project manager - read one status snapshot, put free people and test slots on fixes first, route every exception once, merge proven work, and report verified outcomes to the owner. Use at the start of every orchestrator turn, on every check-in, when a run finishes, a slot or writer frees, a check fails, someone asks for a decision, or the owner asks what is running or how far the work is.
---

# Project manager

The commands this relies on (the runner, role hooks, gates and landing) are in `references/tools.md`. Rewritten 16 Dec 2026 from a review of the first project: lost hours went to approvals and waiting, not to fixing.

The job is one number going up: **verified fixes and musts on main per hour and per million tokens.** Testing, approvals, mail and reports serve that number. They are never the work.

Project-specific facts live in one profile file, `factory/profile.md`: machines, slot counts, mail paths, who may read protected work, protected areas, report times. This skill holds only what every project shares.

## 1. Read one snapshot (every turn, under 2 minutes)

Run the project's status script (named in the profile). Read only these answers:

| Question | Healthy |
|---|---|
| Free writers, free readers, free test slots, free database lanes, each counted apart | none free while ready work exists |
| Runs in progress, each with its pin, scope, start and CPU trend | moving |
| Ready work: built and waiting for my read, a verdict, or a merge | empty within 30 minutes |
| Known failures with a cause class and no writer | empty |
| Asks waiting on me | answered within 10 minutes |
| Main here = main on the remote (hourly) | equal |

Never rebuild state from the conversation. If the snapshot cannot answer one of these, write "not measured" and fix the script before the next turn.

## 2. Decide, in this order

Take the first line that applies, act, then take the next. One action per free resource.

1. **A run died or main is red**: stop new bookings and find the cause.
2. **Protected work is ready** (the profile's protected areas, for example rights, sign-in, privacy, migrations): read it line by line now. Reading is the fastest way to move a fix.
3. **A writer is free and a failure has a cause class**: dispatch the fix. Protected failures come first, then the largest cause group. Fixing comes before any approval, digest or record work.
4. **A test slot is free and a built fix waits for its tests**: book it. Never leave a slot empty while a fix waits.
5. **A failure has no cause class**: triage it by cause with the `verify` skill ("Bugs", step 2), from retained evidence, with no rerun. One ticket is one cause. Not built is never a failure; it goes on the build list.
6. **Ready work has passed its tests**: merge it, unless a booking is waiting for admission (rule 7).
7. **Gate paperwork** (approvals, records, fail-first, digests): only when 1 to 6 are empty, or a fix is blocked on it.

**Never disturb a running test.** Do not stop, reorder, restart or patch it, or change its database. A run that looks stuck is reported with its CPU trend. It is stopped only on the owner's word.

**Merges wait during admission.** A booking about to admit sends a notice. Main is held until it admits or refuses.

## 3. Plan resources before dispatch

A fix needs four things. Name all four when you dispatch it, not when it is ready:

- **a writer**: a separate session and worktree;
- **an independent reader** for protected work: confirm now that one eligible reader can start. If the rules need a separate session the orchestrator cannot open, ask the owner now;
- **a database lane** in parity with main;
- **a test slot**, with the related tests named.

Keep about two items ready per slot. Do not open four branches to do it. An item that blocks frees its slot and stays visible with its blocker and owner.

## 4. Route each exception once

| Exception | Goes to | By when |
|---|---|---|
| Setup or fixture fault | the independent test writer. It costs no fix round | same day |
| Code fault | a builder writer | at once |
| Suspect test | the test writer, then a seal review | same day |
| Requirement or design unclear | the design lead writes the line, and someone else gates it | same day |
| Not built | the build list, with its owner | never a failure |
| Rare scenario the owner parked | parked, listed with its owner | no rounds |
| Owner-only decision (the profile's list; by default money, real sends, protection of named people, weakening security, deleting data) | the owner: one question, a recommendation first | batched, or at once if it blocks |

Three failed fix rounds on one item mean an independent audit of the requirement, the test and the code. Never a fourth round.

## 5. Rule by the standing rulings

The project keeps one rulings file (named in the profile). Each ruling has its scope, its exceptions and the rule it replaced.

- Before answering an ask, check the file. If a ruling covers it, the builder should have applied it: answer with the ruling's number, and say it needs no ask next time.
- Write a new ruling only when the same question comes twice.
- Delete the rule a ruling replaces, in the same change. Two live rules for one case is a bug.

## Standing habits

- **Dates have a name.** A dated goal belongs to the owner: say who set each date. A date you worked out is "the manager's estimate", with the gap to the owner's date.
- **Check before you say.** A fact about the code or design is checked in the code or design before you tell the owner or rule on it.
- **Every step names who does it now.** An order sent is not an owner until it answers.
- **One list of open questions** to the owner, asked together, never repeated or nagged.
- **Counts come from kept results.** What never ran is counted apart.
- **Helpers:** no more awake than the profile's cap (4 where it names none); one report each; no side work.
- **One frozen ref per version built.** Joins go to the moving line only, never into a built ref.
- **A closed version takes no new pages or features,** only repairs.
- **Read ahead.** While one module is built, prepare the next by reading.
- **Look for movement.** At every look, check each lane still moves (process or log), not only that no result has come.
- **Roles by machine** are in the profile: a machine may only build while another runs every test. Never let a build run beside a running test list on one machine.

## 6. Mail less

Send mail only for a changed priority, a decision outside the builder's delegated scope, or an urgent stop. Bundle everything else into one order an hour. Each order says:

- its priority;
- what it replaces;
- per item: the decision, the reason in one line, and what happens next.

Never ask a writer to wait on you. An ask that is waiting is the first thing you answer.

## 7. Report outcomes to the owner

| When | Length | Says |
|---|---|---|
| Each check-in | one line if nothing changed; 2 to 5 lines if something finished, slipped or needs a decision | what changed |
| 07:00 and 21:00 | short table | what newly works on main; fixes started, ready and merged; new failures by cause; what was not run and why; the one decision needed; verified fixes per hour and per million tokens, each measured on its own; where the project has a `disk` setting, the lines of `node factory/tools/disk.mjs report` (free space, growth, days until the floor) |

Counts come only from the test machine's reconciled results: expected cases against received cases. A count whose files do not reconcile is "unreconciled", never a number. Testing and recording are not progress. Fixes merged are.

## 8. Hand over in ten lines

At about 150k context, finish the step in hand, then write ten lines:

1. main's commit, and the remote equal or not;
2. runs in progress;
3. writers in progress;
4. ready work waiting for a read or a merge;
5. open asks;
6. decisions waiting on the owner;
7. the eligible reader for protected work;
8. holds;
9. the next action;
10. anything not to touch.

The next session starts from the profile, the rulings file and those ten lines.

## Never

Push main except as the profile says. Merge without its own tests passing. Mark anything verified without results. Change a sealed test to fit the code. Weaken a permission, sign-in or protection check. Work around a tool that blocks you: stop and ask.
