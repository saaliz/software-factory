# Enforce before adding

**Status: proposed, not yet run.** A study and a recommendation. It decides nothing for any project and changes no tool. It was written from two read-only analyses of 20 December 2026, one of each project that runs the kit, and from a reading of the kit at release 0.1.0 (`74e6f5b`), checked again at `f85aac7`, five unreleased commits later, which build none of the changes below. No council has checked the figures; each project's own report says which of them are second-hand.

## The one idea

The kit does not lack parts. At `f85aac7` it has 26 tools in the light profile, 23 harness scripts, 33 methods and about 46,000 words of skills and methods. Of the methods, 11 are marked proven, 15 in trial and 7 proposed and not yet run. Both projects were read for what is still unsolved after adopting it, and the answer was the same in both: **each unsolved problem is one where the kit has a rule or a detector, and nothing that refuses.**

So the next releases should make five things refuse or count, and add nothing else until those five show a run on a project.

## What both projects show

Two projects with opposite ways of going wrong. The first built from its second day and broke at integration. The second specified for five weeks and had four routes on its main branch. They share these readings.

| | First project | Second project |
| --- | --- | --- |
| Nobody can say what is proven on the main branch | The last count is a week old: 953 of 4,729 must criteria passed, all stale, 0 fresh for the modules in hand. The nightly run that keeps it fresh had been off for 17 days | The last count is 17 days old, covers one build branch and reads 48 of 180 tasks |
| Re-reading did not fall | 97.3% of tokens sent again before its fixes, 97.6% after. The saving it did measure, 30.4 to 15.6 million new plus output tokens a day, came from a cheaper default model | 98.0%: 10.62 billion sent again against 216 million new plus output |
| The hand-over rule is a sentence | 14 sessions past the 150,000-token point, one at 657,060 | Its nine heaviest sessions average 207,000 to 483,000 tokens a call |
| The line moves on waivers | 75 of 265 merges in ten days carry a note that the usual verdict was not given | 49 of 84 landed batches did not pass the gate without a waiver; the share that did, 41%, is the same as three weeks earlier |
| Done, but no request reaches it | 296 test failures from one clock that was never registered, six lost registrations, 162 routes mapped twice to a "not built" placeholder | 42 work items recorded as built or accepted while one kind of request reached real code |
| Rules in prose were broken | "At most one process change a day" has a script that no hook calls; process files changed on six of the next seven days | "Fewer merges to the main branch" was broken three days after it was agreed, and held once a script refused the second request |
| Kit parts installed and never run | The throughput tool reports 0 packages; the rule list is empty; there is one work item in the kit's form | No proof file exists; seven tools have no recorded run |

One reading is the second project's alone: a builder editing a sealed test is its most common gate failure, 52 records, ahead of red unit tests at 28.

A second is also that project's alone: 48 of its 84 landed batches needed at least one fix round. Its build skill sends a builder to the diagnosing method only for "a failure you cannot explain in one probe", the skills that send work back do not name the method, and no record of a lane in the `diagnose` state was found. The first project was not read for this.

## What the kit has already

- `rolehook.mjs` refuses, at the commit, a builder's change to a sealed path. Nothing installs it: only documents name it, and `run-agent.mjs` has no role or work-item flag.
- The harness guard `sealedTests` refuses the edit itself, for a Claude Code session with the plugin. A builder run through another maker's tool is not covered.
- The harness guard `largeContext` warns, once per step of its threshold, and does nothing else. Its default is 250,000 tokens; the `project-manager` skill says about 150,000.
- `tokens.mjs --over` lists sessions past a budget. It reports; nothing reads its exit code.
- `verify.mjs` reports the sealed tests of one item. No tool counts the sealed criteria of every merged item at one commit of the main branch. `nobody-waits.md` proposes it (items 4 and 5) and marks it not yet run.
- `monitor.mjs` alarms on idle, died, stalled and over-budget runs. It does not alarm on a measure that has stopped being written.
- `reviewcap.mjs` counts review rounds of a branch. No tool compares the reviewer's model family with the author's.
- The `builder` skill says to reproduce a failure before changing code, and `diagnosing.md` gives six gates, the first a command that goes red on the symptom. No brief template is for a fix round, no tool asks for that command, and the `diagnose` state that `lane-loop.md` names is written by no tool.
- No tool reads, counts or expires a waiver. The word appears only in the review method.
- No tool limits changes to the process files, and none has been in the kit's history. The first project has a freeze script that no hook calls.
- `proposals/2026-12-07-time-tokens-quality-plan.md` holds its items in four landings. Landing 1 is released. A wiring check (Q3) and a fresh-session start for the orchestrator (S1) are trials in landing 4.

## What to change

Every change names the number it should move and where that number is read, so it can be read again after two weeks on a project.

### First

| # | Change | Where it goes | Number it should move, read from |
| --- | --- | --- | --- |
| 1 | **One count of what is proven on the main branch.** One pass: at the main branch's commit, run the sealed tests of every merged work item through the commands each seal names; write one record with the commit, the time, and criteria passed, failed and not run. The record reads STALE as soon as the main branch's code has changed since. No lane starts the pass or waits for it. A count added by hand at a merge is not a count | New `proven.mjs`; `progress.json` reads its record; the method is `nobody-waits.md`, items 4 and 5 | Days since a fresh count on the main branch: 7 and 17 today, under 1. From the record's own time |
| 2 | **A builder cannot commit a sealed test.** `run-agent.mjs` takes `--role builder\|test-writer --item work/<item>`. With them it installs the role hook in the run's worktree before the run, runs `rolehook.mjs check --base <start>` after it with the orchestrator's own copy, and writes the result in the usage line. A run that fails the check records FAIL | `run-agent.mjs`; `rolehook.mjs` is unchanged | Gate failures of the kind "builder edited tests": 52 on the second project, toward 0. From that project's gate records |
| 3 | **The hand-over point refuses.** Past the project's threshold, `run-agent.mjs` refuses a new dispatch from a coordinating session until a hand-over note exists, and the guard says so once. The planned fresh-session start (S1, `process.mjs --turn`) moves from landing 4 to this release, because a refusal with no quick way to resume would be worked around. One threshold, in the project profile; the guard and the skill read it | `run-agent.mjs`, `guard.mjs`, `process.mjs`, the profile template | Sessions past the threshold: 14 on the first project, 0. Average context of a call: 302,000 before the first project's fixes and about 208,000 after; 207,000 to 483,000 for the second project's nine heaviest sessions; under 150,000 for a coordinating session. From `tokens.mjs --over` and `--by session` |
| 4 | **A waiver is data.** A project lists its waiver kinds in `factory/waivers.json`: a name, the check it answers, an owner's record, an expiry and a count. The gate prints PASS WITH WAIVER apart from PASS and writes the kind in the proof. A kind used twice is listed by the blocked-work scan until it becomes a rule card or a fix. A waiver with no listed kind is a FAIL | `gate.mjs`, `blocked.mjs`, `decisions.mjs` | Share of items that pass with no waiver: 41% on the second project; merges with a missing verdict: 75 of 265 on the first. From the proof records and the main branch's history |
| 5 | **The wiring check is in the proof by default.** Q3 moves from landing 4 to this release and gains one more comparison: a route, job or listener mapped twice. Where a project gives the two commands, `gate.mjs --prove` runs the check with the sealed tests; a name declared and not registered refuses the review | `wiring.mjs` (planned), `gate.mjs` | Failures traced to something built and never registered: 296 from one fault and 162 double mappings on the first project, 0 after a merge. From the gate's proof |

### Then

| # | Change | Where it goes | Number it should move, read from |
| --- | --- | --- | --- |
| 6 | **A run ledger.** Every kit tool appends one line when it runs: its name, the commit, the exit code, the time. `kitcheck.mjs --used [--days N]` lists each installed tool with no run, and each method in trial whose tool has none | A shared helper for the tools; `kitcheck.mjs` | Installed tools with no run in 14 days: 7 on the second project, 8 unreferenced on the first, toward 0, or the tool is removed from that project |
| 7 | **Lift two project scripts that held.** The second project's one request for each test window, where the merging session refuses a second; and the first project's branch ledger with open, adopt, join, ship and close. Both become kit tools with every project name moved to the line's config, as `verify` was | `harness/plugin/scripts/`; `delivery-plan.md` and `branch-lifecycle.md` name them | Merges to the main branch outside a window's request; branches with no ledger entry. From the main branch's history and `orphans.mjs` |
| 8 | **A measure that stops is an alarm.** Each status document already carries its time. `monitor.mjs` alarms when a document a project lists is older than its stated interval, and when the main branch has moved past the commit a count was made on | `monitor.mjs`, the `pulse` schema | Hours a stopped measure goes unseen: 17 days on both projects, under 1 day |
| 9 | **A reviewer is not the author's model.** `run-agent.mjs --review-of` reads the ledger for the runs that built the branch and refuses a reviewer of the same model family unless the brief names an owner's record. The same rule for the session that seals | `run-agent.mjs` | Reviews by the author's family: three test batches on the second project were clear under the author's model and not clear under another. One project's evidence |
| 10 | **A hook on the process files.** A commit that touches the entry file, `factory/` or the skills names a decision file, and that file names the number the change should move. A project may set how many such changes a day | `rolehook.mjs` or a small sibling; `decisions.mjs` checks the form | Process changes with no named number; days with more than the set count. From git history |
| 11 | **A fix round starts from a failing command.** With item 2's flags, `run-agent.mjs --round N` marks a builder run sent back to an item. For round 2 or later it refuses unless the brief names one command that goes red on the symptom. The runner runs that command before the run, where it must fail, and after it, where it must pass, and writes both results in the usage line. A second fix round also carries the ranked hypotheses of `diagnosing.md` gate 3. After it the step stops for an audit, as the skills already say | `run-agent.mjs`; a new `fix.md` beside the other brief templates; `diagnosing.md` and the `builder` skill name it | Batches that land with no fix round: 36 of 84 (42%) on the second project; fix rounds that start with a red command: not recorded today. From the project's batch records and the usage lines |

## Not proposed

- **More methods.** Seven are proposed and not yet run, and fifteen are in trial. A method whose review date passes with no run should be removed, which the `State:` line already allows the kit's test to hold.
- **A stricter gate.** Both projects pass the gate on waivers already. Counting the waivers comes first; tightening comes after the count is read.
- **A second model reading everything.** Item 9 refuses the one case with evidence. Doubling every review would repeat the round counts both projects are trying to lower.
- **Stopping a session by force at the threshold.** Item 3 refuses a new dispatch and nothing else. A session stopped in the middle of a step loses the step.

## Order

1. Items 1 and 2. They are the smallest, and each closes the largest unanswered reading of one project.
2. Items 4 and 5, in one release, because both change what `gate.mjs --prove` prints.
3. Item 3, as a trial on one project with the threshold set high, then lowered once a fresh session has been shown to resume from `process.mjs --turn`.
4. The numbers are read on both projects two weeks after each release, before items 6 to 11 are built.

## What needs the owner's word

- **Pausing landings 2 to 4 of the 7 December plan** while items 1 to 5 are built. That plan was accepted with a council's vote; this proposal reorders it and does not withdraw any item.
- **Items 3, 4 and 5 change what a project's gate or runner refuses.** By `throughput.md`, a change to what is proved before a merge needs the owner's word. Each ships off until a project turns it on.
- **Item 9** changes who may review.
- **Item 11** changes what the runner refuses: a fix round with no failing command. It ships off until a project turns it on.
- Items 1, 2, 6, 7, 8 and 10 keep every existing check and add a measure or a refusal a project opts into.

## What is not known

- The two analyses were made by one session each, read only, with no test run. The first project's earlier figures come from a study that is not in its history; the second project's owner quotes come from notes, not from the conversations.
- The two projects adopted the kit on different dates, so the first has two weeks of readings after it and the second has five.
- Items 2, 9 and 11 rest on the second project alone.
- Item 11 cannot show that the diagnosing method went unused, only that nothing required it or recorded it. Whether a required failing command lowers the number of fix rounds has not been measured.
- `core/token-economy.md` gives the first project's figures as of its first 17 days: 34,700 calls, helpers at 69% of tokens. The 20 December analysis reads 168,932 calls over 54 days, with helpers at 56% of calls. The two shares are in different units and cannot be compared; the file should carry the date of each figure.
- Whether a refusal at the hand-over point lowers re-reading, or only moves it into more sessions, has not been measured anywhere.

Check: every change names a number and where it is read; every change says where it goes in the kit; nothing here is described as run; no project is named.
