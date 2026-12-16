# Council decision: what the kit adopts next for time, tokens, quality, data and upkeep (7 Dec 2026)

```
Council decision · 2026-12-07 · contrarian form: each seat tried to refute first
Sat: a senior developer and verification reviewer, a database engineer, the devil's advocate (one session);
     an orchestrator of several lanes, a solo builder adopting the kit, a maintainer a year after release
     (a second session); the kit session as chair. Voiced by model sessions, not by the people they stand for.
Outsider: a helper on another model with no tools, given only the neutral summary in section 6.
Asked: 33 proposals and six owner decisions (D1 to D6 of `2026-12-07-time-tokens-quality-plan.md`).
Read: that plan; `2026-12-07-factory-improvements-plan.md`; `2026-12-07-factory-research.md`; the kit's tools,
      skills, methods, installer and README at the branch `time-tokens-quality-plan`.
```

**The owner's instruction, in the owner's words (kit session, 7 Dec 2026):** "do a council meeting / once decided accept the decision not only on this but also on above related tasks and improvements in maintaince we talked about ... make it a very comprehensive update". So the decisions below stand as the owner's answers to D1 to D6 and to every item listed. The owner can overturn any of them; none is reopened without new evidence.

## 1. The next move
Rewrite the plan to this decision, then build in the order of section 4. Nothing after the first landing is built until the kit's existing tools are installed on a project and its numbers have been read once.

## 2. The verdict in five lines
1. Ten items are built now, eight are built as trials that stay off until a project turns them on, six wait for a named condition, and nine are not built, with what covers each need instead.
2. The kit has grown faster than its evidence: 21 tools, 32 methods of which 9 call themselves untried, and the one project it grew on has not moved its numbers and lacks most of the tools. So the first landing is the kit's own delivery: releases, an installer that can upgrade, CI, and a state and a date on every method.
3. The items built now go at the measured causes: the gate a builder cannot run (34 of 101 fix briefs), the wait between a lane branch and the main branch (median 101 hours), branches and worktrees that never end (187 and 101), and requirements that change unseen.
4. No new kit tool is built for a database engine, a mutation tool or a contract format. Those are commands a project supplies and lists; the kit runs them and keeps the result.
5. Upkeep enters as four lines in skills the kit already has. A scheduled maintenance lane waits until a project has released.

## 3. The vote
Six seats. NOW, TRIAL, LATER or NO; the most common vote wins. A tie goes to the more cautious vote, except the four ties the chair broke, which are marked and explained under the table, as the council skill allows ("the chair breaks a tie").

| Item | Vote (now / trial / later / no) | Decision | Condition, or what covers it |
|---|---|---|---|
| T1 a project's own checks listed and run inside the gate's proof | 5 / 1 / 0 / 0 | **Now** | Each check's exit code is kept apart in the proof; a project with no list is unchanged |
| T2 station times read from git history | 2 / 2 / 2 / 0 | **Trial** (chair's tie-break) | Dropped at its review date if no decision used it; commit times are not exact station times |
| T3 a proven item reaches the main branch the same day; reviewed work held past a limit is a block | 4 / 1 / 0 / 1 | **Now** | The limit is a project setting; a project that sets none gets no block |
| S1 a state pack, and a fresh orchestrator session each turn | 0 / 4 / 1 / 1 | **Trial** | Off unless a project turns it on; the pack names the commit it was built from; the session budget stays as the backstop |
| S2 tokens counted per work item | 4 / 1 / 0 / 1 | **Now** | |
| S3 each station names what a worker reads | 0 / 1 / 2 / 3 | **No** | The skills already say what to read; the map's own check holds their references |
| Q1 a mutation score recorded for work that must never be wrong | 1 / 3 / 1 / 1 | **Trial** | A project's command, on changed files only; no floor is built |
| Q2 a work item pins its requirement's text and reads STALE when it changes | 3 / 2 / 1 / 0 | **Now** | Only for an item that carries pins; STALE holds the release, never the build |
| Q3 a wiring check: declared against registered | 1 / 3 / 1 / 1 | **Trial** | Kept only if wiring faults persist after the real-path rung has run on a project |
| W1 one command cuts a branch with its worktree and ledger entry | 2 / 2 / 1 / 1 | **Trial** | Its number: branches with no ledger entry |
| W2 one command ends a merged branch at landing | 5 / 1 / 0 / 0 | **Now** | Through the existing guarded remover |
| W3 worktree sizes in the report; stale branches in the blocked-work scan | 4 / 1 / 0 / 1 | **Now** | Reports only |
| W4 build output removed from idle worktrees | 0 / 4 / 1 / 1 | **Trial** | A dry run by default; off unless a project turns it on; never where a process or a container uses the folder |
| C1 a quality ratchet | 0 / 1 / 3 / 2 | **Later** | When a defect class from lint, types or complexity shows in review findings. Naming, style and dead code were 0 of 228 |
| C2 architecture rules generated from the module list | 0 / 0 / 3 / 3 | **No** | A project's rule cards (`decisions.mjs`) already hold forbid and require patterns |
| C3 a contract compatibility check | 2 / 1 / 2 / 1 | **Later** | When a project names its contract format; until then it can be one of the project's listed checks (T1) |
| R1 expected values must appear in the requirement's examples | 0 / 1 / 2 / 3 | **No** | Easy to satisfy by copying the value; the reviewer's reading and Q1 cover it |
| R2 budgets for non-functional requirements | 0 / 1 / 2 / 3 | **No** | No finding in the record is one; a project lists such a check when it has the requirement |
| R3 changed lines no sealed test reaches are flagged | 0 / 0 / 2 / 4 | **No** | Noisy; 14 of 228 findings |
| M1 a migration safety lint | 1 / 3 / 1 / 1 | **Trial** | A project's command in its checks list; the kit has no engine knowledge |
| M2 three rehearsals: fresh, upgrade with seeded data, the last release's tests on the new schema | 2 / 1 / 2 / 1 | **Trial** (chair's tie-break) | A project's command, run for a release and not for every item; the last-release rehearsal needs release tags |
| M3 a committed schema snapshot | 0 / 2 / 1 / 3 | **No** | The applied-migration check and M2's upgrade rehearsal show drift |
| M4 a new table carries its access rule in the same migration | 3 / 2 / 0 / 1 | **Now** | As an example rule card; no new tool |
| M5 a backfill proves itself | 1 / 1 / 2 / 2 | **Later** (chair's tie-break) | When a project ships its first backfill; the migrations reference already asks for counts before and after |
| N1 a maintenance lane fed by scripts | 0 / 2 / 2 / 2 | **Later** (chair's tie-break) | When a project has released. Its restore drill is adopted now, as one line in the release reference |
| N2 a hotspot report | 0 / 0 / 1 / 5 | **No** | One line in the retro method |
| N3 operability as a done criterion | 0 / 1 / 2 / 3 | **No** | One line in the release reference's done list |
| N4 a feedback station after release | 1 / 2 / 2 / 1 | **Later** | When a project has released. Its rule is adopted now, as one line in the `project-manager` skill |
| H1 CI for the kit on three systems | 4 / 1 / 0 / 1 | **Now** | Three systems, not one: two platform faults are on record (linked temp folders on macOS; the Windows fixes of 30 Nov) |
| H2 kit releases: version tags, a changelog, an upgrade mode in the installer | 4 / 2 / 0 / 0 | **Now** | |
| H3 one word for the unit of work, with a lint | 0 / 0 / 0 / 6 | **No** | A glossary line |
| H4 the kit's small trial rerun on each release | 0 / 1 / 3 / 2 | **Later** | After H1 and H2 |
| H5 every method carries a state and a date; an unreported trial is removed | 6 / 0 / 0 / 0 | **Now** | |

The chair's four tie-breaks, each against the cautious rule, with its reason. The owner accepted the decision before the sitting and may overrule any of these.
- T2 (a three-way tie; the rule gives Later): Trial, because it only reads git history, costs one small file, and is the one way to read the wait between a lane's branch and the main branch, the largest measured delay.
- M2 (Now and Later tied; the rule gives Later): Trial, because the kit builds nothing for it: it names a check a project may list. It is also the only item that tests two versions of the code over one schema. C3 has the same votes and stays Later, because it would need a tool for each contract format.
- M5 (Later and No tied; the rule gives No): Later, because the need is real the day a project ships a backfill, and waiting costs nothing.
- N1 (a three-way tie; the rule gives No): Later, because the owner asked for upkeep by name, and its two dated parts (dependency and vulnerability updates, a list of flaky tests) are what the maintainer's seat said a person forgets. Nothing is built until a project has released.

Dissents, recorded. The solo builder voted no on 26 of 33: every item that assumes several lanes or a database must be off for a one-person project, and no item says what is optional. The devil's advocate would build only T3, W2, W3, H5 and H2 until those have moved a number. The database engineer holds that the dangerous case, two versions of the code over one schema, is covered only by M2's last-release rehearsal, and that it deserved "now".

## 4. The order
1. **The kit's own delivery:** H2, H1, H5. Nothing reaches a project without H2.
2. **Time and worktrees:** T1, T3, S2, W2, W3, with W1 as a trial; and the four upkeep lines.
3. **Read the numbers once on a project** that has the kit's tools installed. Only then:
4. **Requirements and data:** Q2, the M4 rule card, and the project-command trials M1, M2 and Q1.
5. **The remaining trials:** T2, S1, Q3, W4.

## 5. The owner's decisions, as accepted
| # | Decision | Accepted answer |
|---|---|---|
| D1 | What proves a work item may include a project's own listed checks | Yes. Six seats agreed |
| D2 | A fresh orchestrator session each turn | A trial, not the default: off unless a project turns it on, with its number (average context a call under 150,000) and a review date, and the pack records the commit it was built from |
| D3 | Mutation runs for work that must never be wrong | Record the score; build no floor |
| D4 | Ending a branch at landing; a limit on reviewed work held off the main branch | Yes to ending at landing. The limit is a project setting with no default; 3 days is the suggestion |
| D5 | A work item whose requirement text changed is STALE | Yes: it may be built and may not be released until re-read. Only for items that carry pins |
| D6 | Build output in an idle worktree may be removed | A trial: a dry run by default, off unless a project turns it on, never where a process or a container uses the folder |

## 6. The outsider
The summary it was given, word for word:

> One person owns a "process kit": a set of written instructions and small checking scripts that teams of AI coding agents follow to build software. It has been used in earnest on one product. Over 15 days on that product, more than half of all work handed out was rework, finished work waited a median of four days before reaching the main line, most of the money went to long-running coordinating conversations rather than to building, and nearly half of the serious review findings were tests that would pass even if the feature were missing. In the last four days the kit gained about 3,000 lines of new checking scripts, while the product it serves has not yet installed most of them and its numbers have not moved. A third of the kit's written methods describe themselves as untried.
>
> The owner now wants to improve four things at once: time to deliver a feature, cost, quality of code and adherence to requirements, and upkeep. About thirty-five further additions are proposed: more checks inside the gate that approves each piece of work, a score for whether tests catch planted faults, pinning requirements so stale work is flagged, several database-migration safety checks and rehearsals, a scheduled maintenance routine, reports on where time and money go, automatic clean-up of abandoned work areas, and housekeeping for the kit itself such as automated testing on three operating systems and version numbers. The owner's standing rule is to keep the machinery light and put the knowledge in the written instructions. The owner has said that whatever a council decides will be accepted.
>
> What is the obvious point that people close to this would miss?

The summary's "about thirty-five" was the chair's count before the sitting; the proposals number 33. Both texts are left as they were given.

Its answer, word for word:

> The obvious point is that the kit is being judged by its own output, not by the product's results. The product's numbers are the only real evidence, and they have not moved. The measured problems were rework, a four-day wait to merge, coordination cost, and tests that pass without the feature. The response so far is about 3,000 new lines of checks that the product has mostly not installed. Proposing 35 more additions piles unproven machinery onto a process nobody has shown works, and it contradicts the owner's rule to keep machinery light.
>
> Before adding anything, install what already exists on the product, run it for a fixed period, and see whether rework, merge wait, and cost move. Treat the untried third of the methods as hypotheses, not guidance. Choose one or two fixes aimed directly at the measured causes, such as the tests that would pass without the feature, and drop the rest. The council's decision will be accepted, so it should rest on that evidence.

## 7. Rebuttal
- The orchestrator, to the outsider: waiting to install is not possible today, because the installer never updates a file and the kit has no versions. H2 is what makes "install what exists" a command, so it is built first and is not an addition to the pile.
- The senior developer, to the devil's advocate: cutting to three items leaves the largest defect class, tests that pass without the behaviour, with no answer but a reader. Q1 stays, as a trial a project turns on.
- The devil's advocate, to the chair: two "now" votes carried on three of six. Q2 and M4 are accepted only in their smallest form: a pin an item may carry, and an example rule card.
- The maintainer, to the solo builder: optional must be said once, in the project profile, and every new rule must name the setting it needs. That is requirement X2 of the plan.

## 8. What was checked, and what was not
The seats re-ran the plan's command premises and each held: the proof runs two commands; no kit tool runs a mutation; tokens group by session, model and day; the runner writes a usage ledger; the orphan report has no cut or end; the blocked-work scan reads no branches; the trace pins no text; the kit has no CI; the installer never overwrites. Counts corrected by the chair: 21 tools, 32 methods, 9 methods that call themselves proposed, in trial or not yet run, and 23 README lines reading "not yet run". No seat checked the project-side figures (rework, the gate's minutes, the 101 hours, the tokens, the 228 findings, the 775 GB): they are as the research files and the kit session's own count give them.

Confirmed by: the owner's instruction above, given before the sitting; and, on 8 Dec 2026, asked whether the chair's four tie-breaks stand (T2, M2, M5, N1), the owner answered: "Yes, they stand". Not chosen: "Use the strict rule".
