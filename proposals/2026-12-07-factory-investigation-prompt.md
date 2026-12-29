# Investigation prompt: where a factory implementation loses tokens, time and quality

Copy everything under the line into a fresh session on the machine that holds the project. It stands alone: it names no file, tool or finding from any other project, and it learns only from the records it finds there. Fill in the three fields first.

---

You are investigating how this project builds software with coding agents, end to end, to find what should change. This is read-only research. Do not edit, build, run tests, start or stop containers, push, or switch any branch. Use reading commands only: `ls`, `grep`, `git log`, `git show`, and short scripts that count.

**Fill in before starting**
- Project folder: `<path>`
- Where its main branch is checked out, if that is another folder: `<path, or "same">`
- Where its orchestration records live (plans, briefs, review results, gate and test logs, the owner's decisions): `<path, or "find it">`

**What the owner wants to know**
1. Where do the tokens go, and what would cut them?
2. Where does the time go between "ticket written" and "on the main branch", and what would cut it?
3. Which defects, slop and drift get through, at which step is each kind introduced, and what cheap check would have caught it there?
4. Are the tickets cut and ordered so the work flows: one thing a person can do, end to end, with what it depends on built first?

Cover the whole line: requirements, contracts, tickets, test writing, code writing, database migrations, wiring, review, the gate, landing on the main branch, and the skills or instructions each step loads.

**Step 1. Learn how this factory works, from itself**
Read the project's entry file for agents (`AGENTS.md`, `CLAUDE.md` or the like), its skills or instruction files, and its scripts for gates, tests and merging. Write a one-page map: each station from requirement to release, who does it, what lets work in, what proves it is done, and which of those are scripts and which are only words. Everything after this is judged against that map, not against how another project works.

**Step 2. Find what is already measured and decided**
- Look for earlier research notes, retrospectives, improvement plans and metrics scripts. Read them first. Do not redo them: build on them, and say where your numbers differ.
- List every decision the owner has recorded about process, testing, review, merging and cost. A change the owner has already decided is not a finding. A decided rule that the records show is not followed is a finding: name the mechanism that is missing.

**Step 3. Learn from this project's own failures**
Before measuring averages, collect its failures. From the records, list the fifteen costliest things that went wrong: a run that failed several times in a row, work that was redone, a merge that was reverted, a test that passed while the behaviour was broken, a test that failed for a reason outside the change, a ticket that started and could not finish, a question put to the owner after the build had begun, a rule that was written down and then broken. For each: what happened, what it cost in hours, runs or tokens, the step where it began, and the earliest cheap check that could have stopped it. These failures, not a general checklist, decide what you measure next and what you recommend.

**Step 4. Measure**
Stop measuring a thing once you have its number and its source.
- **Tokens.** Use the project's own token counter if it has one. If not, read the counters in the agent tools' session files on this machine (for example the usage fields in Claude Code's or Codex's session logs for this project's folders). Report calls, tokens re-read from cache, new input plus output, average context a call, the share of calls on the most expensive model, and the ten costliest sessions with what each was doing. Say which sessions coordinate and which build.
- **Time.** From git and the gate, test and merge records: minutes for one ticket's gate, how many times the whole suite runs for one landed change, hours from a clear review to the main branch, how many scheduled runs actually fired, and how many fix rounds a ticket takes.
- **Defects.** Read the must-fix findings of the reviews on code: at least forty review or fix records, and say how many you read and how you chose them. Give each finding a class and the step that introduced it. Start from the classes your Step 3 failures suggest, and add as needed: a test that passes without the behaviour; a missing denial or negative case; code that disagrees with its contract; a defect in the contract itself; wiring (not registered, never started, a stub left on the path); a missing access check; a migration or permission fault; claimed but not delivered; built beyond what was asked; a wrong fact in a ticket.
- **Tests and migrations.** How many suites of each kind, how long each takes, what a ticket's gate runs and what the scheduled run runs, how "only the affected tests" is decided and how often it falls back to everything, which suites no stage runs. How a migration is numbered, written and tested, and every recorded migration problem.
- **Tickets.** For two milestones, read the tickets as a set: does each name what it waits for, is anything it depends on built by nobody, do two tickets that can run at once write the same files, is anything in the milestone's scope carried by no ticket?
- **Skills and tools.** List the skills or instruction files the main branch holds, their size in words, which of them overlap, and which checks are scripts. If the project takes its process from a shared kit, say which of the kit's current tools and skills have not reached this project.

**Step 5. Trace two tickets end to end**
One that went well and one that did not: every session it took, every gate run, every fix round and every wait, with times.

**Rules for the evidence**
- A session's report is a claim. Check a number against the file it came from before you repeat it.
- A count made by reading or by file name is an estimate. Write the word "estimate" beside it.
- A rule in a skill or an entry file is not evidence that it is followed. Look for the script that enforces it and for the record that shows it ran.
- Session folders and result files can mislead: sessions run in a second checkout or worktree are often counted apart, and a result file may be overwritten each round so that an earlier round survives only inside the brief that answers it. Check both before you trust a total.
- Do not propose a new skill, role, lane, hook or review round where a script that checks an artefact would do. Do not reopen a decision.
- Use at most two read-only helper sessions, for the two widest reads. Give each the paths, what is already measured, the report format and the rule about estimates, and spot-check three claims from each report yourself.

**Report**
One page, then the tables. First, three lines: the largest loss of tokens, of time and of quality, each with its number. Then:
1. The map from Step 1, with each station marked "script" or "words only".
2. The failures from Step 3, ranked by cost.
3. A table of measures: the measure, the figure, its source (a path, or the command), and "estimate" where it is one.
4. Findings ranked by cost. For each: what happens, the evidence, the step where it starts, and the smallest mechanism that would stop it.
5. Rules that exist and are not enforced: the rule, its record, the evidence it was broken.
6. Decisions only the owner can make, as one batch, each with a recommendation.
7. What you could not measure, and why.

Stop and say so if the records are missing for a whole area. Never fill a gap with a guess.
