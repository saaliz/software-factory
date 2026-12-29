---
name: planning
description: How to plan in this factory, before anything is dispatched - size the activity (small, medium, major), then write a plan a fresh session can carry out alone, with premises each checked by a command, a requirements checklist, the owner's decisions asked up front, risks, the fewest landings and fixed steps with done checks; and how to break work down into milestones, journeys and work items. A script checks the plan and says whether a step may start. Use before starting a milestone, a lane, a ticket, a batch of fixes, a handover or any change to process; when writing or changing a milestone, a ticket, a work item or a requirement; when a gap is found mid-build; and when a plan is being rewritten or audited.
---

# Planning

Two projects showed the same thing. Work dispatched one message at a time started unready: a milestone began a day before its gap sweep found 57 gaps, a plan assumed a store that did not exist, and every owner decision of one lane was asked after its build had started. The plans that were written came two or three days after their lanes began, and their premises were sentences nobody could re-run. So a plan here is written first, its facts carry their own checks, and a script reads it.

**Part 1** is the plan for an activity. **Part 2** is how work is broken down. The plan's form is `factory/skills/planning/references/plan-form.md`; the script is `node factory/tools/plan.mjs`.

## Part 1: the plan

### Step 0. Size it, always, before anything is dispatched

Size every activity by its **largest** trait: a ticket, a batch, a fix, a review, a test run, a handover, a milestone, a lane, a change to process. When in doubt, one size up. Write the size and its one-line reason at the top.

| | Small | Medium | Major |
|---|---|---|---|
| Scope | one change, one module, about five files | one work item (seal, build, check), or two or three changes in one module | several work items or modules, or more than one repository |
| Landings | rides a landing that exists | one | more than one, or one that joins streams |
| Contracts and decisions | none touched | an edit under a decision already made | a new or changed contract, or a new recorded decision |
| The owner | nothing to ask | at most one question, already framed | any new decision, or a change of scope or priority |
| Risk | none to access, data or money | a known pattern (a migration, a new table with its access rule) | access, sessions, isolation between tenants, migration order, money, anything sent outside, a rewrite of history |
| Where it came from | a fix inside a planned step | a work item inside an accepted plan | a milestone or lane starting, a handover, an incident, anything the owner calls major |

- **Small:** a one-line ruling in the work list: what, why, the done check. No plan file. If it grows (a third fix round, a new question, a second module), stop and size it again.
- **Medium:** a short plan: the goal and done, the premises, the requirements, the owner's question if any, the steps.
- **Major:** the full plan below, and an independent check before the first dispatch.

### The steps for a major plan (read-only until step 11; medium uses 1, 3, 4, 7 and 9)

1. **Goal and done.** One sentence. The landings it ends in. The evidence that will show it is done, after the words "done when": tests, a review verdict, the owner's decision.
2. **Read the authority and the real state.** `AGENTS.md`, the decisions, the contracts and work items that govern it, and the live branches, worktrees and migrations. **Judge state from code and git, never from task records or older reports.**
3. **Verify every premise.** Every fact the plan relies on is a line under Premises with its check. Where a command can show it, write the command and what it prints:

   `- The store exists on the main branch - check: \`git grep -c "class ReplayStore" main -- src\` => 1`

   Where only reading shows it, write what was read: `check: read api/openapi.yaml:212`. Compare by content (a hash, a count), never by a name. A premise with no check is a guess; the script refuses it. A command premise is run again each time a step is about to start, so a fact that has gone stale stops the step instead of derailing it.
   - Check what is said to **exist** (a store, a driver, a screen, a route): search the code. "The spec says it uses X" is not a check that X is built.
   - Check what is said to be **free** (a migration number, a contract revision, a file another lane edits): look at every branch, not only the main one.
   - Check what **already passes**: a behaviour that exists makes its test a regression guard, and the plan says so.
4. **Requirements checklist.** Everything the work must satisfy, one `- [ ]` line each, **each naming its source**: the rule, the contract clause, the decision, the criterion. Then **Not in scope**, each line with its reason. Every brief is cut from this checklist, never from the latest message.
5. **Dependencies and slices.** What needs what. Slice by what a person can do, one work item per slice (Part 2). High risk first. Mark what may run side by side and what must wait. An unknown on the path (a library limit, a missing piece, a contract nobody has written) becomes a **time-boxed spike** as a step of its own, and every step that needs its answer waits on it.
6. **The fewest landings.** Work on one branch line is one landing, with one independent review at the end, one full test run, and one decision to merge. A split is written down with its reason.
7. **The owner's decisions, up front.** Every decision the path needs, in one table: the decision, your recommendation, the steps it blocks, and the answer with its record. Ask them **in one batch, before dispatch** (`factory/methods/questionnaire.md`). Never leave for mid-flight a question that could be asked now. Steps no decision blocks may start while the owner answers. An answer is written with the file or id that holds the owner's words; an answer with no record is a claim.
8. **Risks and a pre-mortem.** Ask what could stop this halfway: a number or a file another lane holds, a pinned or locked source, a sealed test that must change, a boundary between products, memory or slots. Check each now, and end each line where it went: `-> premise`, `-> decision D2` or `-> step 4`. A risk that leads nowhere has not been dealt with.
9. **Fixed steps.** A checkbox line each: who does it and on which model tier, what goes in and what comes out, and after the words "done when" a check a command or a file can show. The order is seal, build, review, full run, landing, the owner's decision. Each step has **at most three fix rounds**, then an independent audit of its requirement, test and code; never a fourth round. The test writer is not the builder; the reviewer is not the author.
10. **Write the plan file** from the form, where the project keeps its plans. A fresh session with no conversation history must be able to carry it out.
11. **Check the plan.**
    - Always: `node factory/tools/plan.mjs <plan>` prints `plan holds`, and `--verify` runs the premises.
    - Major: one independent, read-only check on a model other than the author's. Is anything missing against the checklist? Is a premise false? Does it reopen a decision already made? Could two landings be one? Record the verdict as a dated line under Updates: `independent plan check (<model>): CLEAR`, or NOT CLEAR with the findings fixed, then one delta check. Two rounds at most; a third means the plan is the wrong size. Where the second round left only small corrections, one narrow recheck of those corrections alone may record the CLEAR; it reads nothing else and raises nothing else.
12. **Share it and start.** Send the plan's path to every session it touches. Then, for each step: `node factory/tools/plan.mjs <plan> --can-start <n>`. It refuses a step while the form is broken, a major plan has no CLEAR check, an open decision blocks the step, a premise no longer holds, or a step it names as coming first is not checked off (write "after steps 1 and 2" or "Input: steps 1, 2" in the step). The plan check is itself a step, and it alone may start before a check exists. A decision blocks the steps that need its answer, never the step that asks it.
    When a step finishes, record it: `node factory/tools/plan.mjs <plan> --record <n> PASS|FAIL <result-file>` (`--expected FAIL` for a failure the plan allows for). A step whose newest record is an unexpected FAIL is refused by `--can-start` until a line that is not a record is added under Updates saying what changed in the plan or the brief: the plan is changed first, then the step is briefed again. While the step is blocked, `--record` for that step is refused too (exit 1, naming the line to add), so another record cannot clear it. A step number the plan does not hold is refused, so number every step.

### While the plan runs

- Dispatch only steps that are in the plan, each after `--can-start` passes. Tick a step when its done check has been seen, not when a session says so.
- **When a fact or a ruling arrives, amend the plan first:** change the section it belongs to, and add a dated line under Updates saying what changed and why. The body always says what is true now, so the script and a fresh session can both read it. Then brief from the amended plan.
- **A gap found mid-build is a re-plan, not a workaround.** A third fix round on a step, a second gap on one work item, a gap that touches a contract another lane uses, or a premise that fails at `--can-start`: pause the steps it reaches, write what is built, in flight and not started, fix the source the gap came from, and re-slice only what has not started. Then go back to steps 3 to 9 for that part.
- Report status against the plan's steps.

### What the script checks, and what it cannot

It checks that the size and status are stated, each section the size needs is there, the goal names its "done when", every premise has a check, every requirement names a source, the decisions table has its columns and a record behind each answer, each risk leads somewhere, each landing names its review and its run, and every step has a done check. With `--verify` it runs the premise commands. It cannot tell whether a premise is the right one, whether a requirement is missing, or whether the plan is wise. That is the independent check, and the reason a major plan needs one.

## Part 2: breaking work down

Plans in the first two projects also failed in their pieces: criteria that described build steps, parts proven while nothing ran end to end, and branches that never merged. The rules below each answer one of those.

1. **Objective first.** One sentence a user would recognise: who does what, and what they see. Not "implement X".
2. **Criteria a user can observe**, each with a named starting state, one action and one observable result, and a **counterfactual**: the one changed input that must flip the result. `node factory/tools/criteria.mjs work/<item>` checks the form (`factory/methods/objectives-and-criteria.md`). Carry each criterion and its counterfactual into the [task contract's truth table](../writing-for-agents/references/task-contract-template.md) as rows with literal inputs and expected results.
3. **The journey it proves.** Every work item names the journey steps it delivers. A journey has at least one denial step; in a multi-tenant product, every journey has a no-access and an another-tenant step (`factory/methods/user-journeys.md`, `node factory/tools/journeys.mjs`).
4. **A thick slice, built in layers.** One work item delivers journey steps end to end. Inside it: contracts, database, seams, logic, then tests sealed by a session that did not build (`factory/methods/layered-build.md`). Gaps found at the contracts layer cost least.
5. **Size.** Within the spec step's limit of criteria (the `factory` skill's `references/spec.md`); one item may cross every module its journey steps touch. Split by journey step, not by module.
6. **Register the branch** when it is cut, and end it merged, closed or archived (`factory/methods/branch-lifecycle.md`, `node factory/tools/orphans.mjs`).

Cutting a milestone into several tickets on a repository with other branches or lanes: the `factory` skill's `references/slice-tickets.md`, a pre-flight fact sheet first (`factory/methods/slice-tickets.md`, `node factory/tools/preflight.mjs`), then `node factory/tools/tickets.mjs <tickets folder, or each work item folder of the milestone> --covers <the fact sheet>` on the written set: everything the milestone delivers is in one ticket, every blocker is a ticket of the set or carries its own check, nothing is carried whole by two tickets, and no two tickets that can run at once share a path. The `factory` skill's `references/spec.md` turns an approved plan record into a work item; the gate says what is next. The spec's gaps go to the `council` skill as a panel before the build (layered) or before the tests are sealed (tests-first).

One command and one record run from idea to removed folder (`factory/methods/one-process.md`). A module follows seven steps, data and design first (`factory/methods/module-procedure.md`); while one is built, the next is prepared by reading. A version that is closed takes no new page or feature.

## Data and tests in the plan

**Data:** when the project has a data coordinator (`factory/methods/data-coordinator.md`), it is asked at design and architecture time, not at the gate.
- Before a design or a plan is done, send its data part to the coordinator: tables, columns, keys, constraints, stored enums, and records that cross a seam.
- Its answer (what exists, what another lane claims, the migration numbers it reserves, what must change) goes into the design or plan.
- A design whose data part has no answer is not done.
- Seam records, shared enums and which module owns a table are fixed only after it answers.
- Never plan two lanes that make the same table or column.

**Tests:** name the journeys each step changes. The test coordinator accepts a change only for the journeys it names (`factory/methods/three-test-layers.md`).

## Rights in a design: a permission per action, not a role

Where the project's decisions accept permission checks, each endpoint or action in a design names **one permission key**, never a role: a role is only that key's default bundle, and the key can be given to other roles or people. Keep the scopes (own records, own dependants, the unit). Say for each key whether it is `fixed` because one of the decision's exceptions applies: a relationship scope, a two-person rule, a named person for protection, a statutory or owner-reserved act, a platform or system actor. A design that names a role where no exception applies is sent back. Existing role checks move module by module, not inside a new design.

## Data coordinator (plan time)

A plan that adds or changes stored data names, per step, the tables and migrations it needs, and sends that list to the data coordinator before the build starts. Its answer (reserved numbers, existing tables to reuse, order against other lanes) goes into the plan. Never plan two lanes that make the same table or column. See factory/methods/data-coordinator.md.

## When the plan is wrong

- A defect found late goes back to the step that made it, and that step's check gains a rule (`factory/methods/factory-line.md`). Do not patch it where it was found and move on.
- Many items released and no journey running: stop adding items and walk one journey end to end (`factory/methods/parts-not-whole.md`).
- A whole-plan audit is a last resort. Scripts first (the plan check, the ticket-set check, criteria, journeys, orphans, the requirements check of the `product-manager` skill), then a reading of only what they flag.
- Trying a new way of delivering: run it as a time-boxed trial with its measure fixed first (`factory/methods/delivery-trial.md`).

## What planning never does

Invent behaviour no source states (ask the council skill), weaken a criterion to fit what was built, call an item done because its code exists, reopen a decision the owner has made, or dispatch first and plan after.
