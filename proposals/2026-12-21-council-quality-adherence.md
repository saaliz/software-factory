Council decision · 2026-12-21 · quality, adherence and a design that joins up

Sat: the delivery manager (chair), the systems architect, the test and quality lead, the cost lead, the front-end lead, the devil's advocate. All were voiced by one model session, not by the people they stand for. The outsider was a helper given only the summary below.

Asked:
1. Item 12, a project's own checks in the proof: now, and first?
2. Item 14, the gate runs a real request and a denied one for each port: when, and in what form?
3. Item 13, the contract part and the name check: now or trial?
4. Item 15, the proof table's gate step: trial on one project?
5. Item 16, one count of what is joined: alone, or merged with the earlier wiring check?
6. Item 21, a kind word on every finding: later, or first?
7. Items 17 to 20 and 22: later, after the numbers are read?
8. The order: how many changes in one release?
9. New: does the gate need a check on itself?

Read: `proposals/2026-12-21-quality-adherence-design.md`, `proposals/2026-12-20-enforce-before-adding.md`, `proposals/2026-12-07-council-improvements.md`, `proposals/2026-12-07-first-time-right-research.md`, `council/SKILL.md`, `council/decision.template.md`, `council/seats/engineering.md`.

## 1. The next move

The kit session builds release A, which holds items 12, 21 and 23 and nothing else. Item 12 runs a project's own checks in the proof. Item 21 puts a kind word on every finding. Item 23, below, has the gate check itself. It is shown done when `node --test` passes in the kit, and when the release notes give today's value of each item's number. This waits on the owner's approval of point 1 of section 5.

## 2. The verdict in five lines

1. Accept the proposal with amendments. Its evidence and its "invent little" stance stand.
2. The first release measures before it changes the gate much: items 12, 21 and a new item 23, the gate tests itself.
3. The second release is the integration gate: item 14, with item 16 folded into the earlier wiring check as one tool.
4. Items 13 and 15 are trials on one project. Items 17 to 20 and 22 wait for the numbers.
5. A release carries at most two changes that alter what the gate refuses, so that the effect of each can be read.

## 3. The summary and the outsider

**The summary the outsider was given**, word for word:

> A team runs a reusable kit of tools and written methods that AI coding sessions follow to build software: requirements become acceptance criteria, an independent writer seals tests for them before the build, a builder writes the code, and a gate script decides whether the work may be reviewed and merged.
>
> A proposal asks what to change for three aims: code quality, close adherence to the requirement (in the tests and in the code), and a design whose parts join into one working whole. Its evidence is 228 review findings from one project, classified by hand. Most were tests that passed without the behaviour (110, falling to 6 once tests were sealed before the build). Next came code that broke its contract (37), work claimed but not delivered or built beyond scope (14), and parts never wired into the running program (9, all found while the tests were green). Then missing access checks (9), error handling (12) and concurrency (7). Naming, style and dead code were 0 at the two top severities. On another project, about 50 of 363 contract operations could be reached by a real request.
>
> It proposes eleven changes in order:
> 1. The project's own checks run inside the gate's proof.
> 2. Each work item lists the contract names it must meet, checked against the contract file.
> 3. The gate runs one real request per port, and one denied request.
> 4. The gate refuses a proof table with a criterion left blank.
> 5. A count of contract operations against registered routes.
>
> Later: a scope check by changed paths, a "guesses" list before coding, a script that checks criteria word for word against the requirements, one owner for each shared thing, a kind word on every review finding, and two checklist lines (failure behaviour, repeated requests). The numbers are read two weeks after each release.
>
> The options for each item are adopt now, trial, later, or no, and whether to change the order.

**The outsider's answer** (a helper, no tools), word for word:

> The obvious point: the evidence measures what reviewers noticed, not what's most important or what the proposed changes would fix.
>
> Those 228 findings come from one project and were classified by hand. Reviewers find what they look for. The "9 unwired parts, all found while tests were green" and "about 50 of 363 operations reachable" figures say the largest risk is whether the system works as a whole. Yet the proposed order puts the project's own checks first and the one-real-request-per-port gate third. Operation reachability (item 5) is a count, not a test of behaviour.
>
> The 110-to-6 fall shows sealing tests before the build already fixed the biggest class. So the biggest remaining gap is integration, and a measurement that two weeks after each release can't separate the effect of one change from another when eleven change at once.
>
> Also missing: no baseline from a second project, and no check that the gate itself isn't passing things it shouldn't. Start with the end-to-end reachability gate, and adopt fewer changes.

## 4. Openings, rebuttal and vote

### Openings

- **The delivery manager (chair):** Item 12 is already voted and small, and three later items run on its list. It ships first. I want each release to be one we can read the effect of. **Amend.**
- **The systems architect:** Item 16 and the earlier proposal's item 5 are the same tool, comparing two lists of names. Two tools for one comparison would break the kit's own rule against copying. Item 20 is the boundary rule I care most about, but it is words in a fact sheet and can wait for a count of shared-thing failures. **Amend:** merge items 16 and 5.
- **The test and quality lead:** The 9 unwired parts and 9 missing access checks were all found while the sealed tests were green. That is item 14, and it is the only item that tests behaviour end to end. There is also a hole nobody listed. A gate that reads an empty or foreign result as clean passes work it should refuse. A project using the kit recorded exactly that this month: a proof that scored 0 of 0 criteria and read clean. **Amend:** add item 23.
- **The cost lead:** No item can be judged without its number, and today the findings are classified by hand by one session. Item 21 costs one word per finding and makes every later number readable by script. It must come first, not tenth. Item 13's name check is seconds of script, but writing the contract part costs tokens at spec time, so it is a trial. **Amend:** item 21 first.
- **The front-end lead:** The contract count in item 16 ("about 50 of 363 reachable") is the nearest thing here to what a person can do. But it is a count, not a request, so item 14 is what matters to a user. Screens have no port line in item 14, so a screen-level real path should be allowed as that line. **Adopt with item 14 amended.**
- **The devil's advocate:** Do half. Item 12, item 21 and the self-check are enough for one release. Everything else waits for the numbers they produce. Eleven changes at once can teach us nothing. **Amend.**

### Rebuttal

- **The test lead, to the chair:** putting item 14 after items 12 and 21 is right only if it is in the very next release, not "later". The outsider's main point is that integration is the largest remaining gap.
- **The chair, to the outsider:** agreed that integration is the largest gap. Item 14 still needs the seal to name a command for each port, and item 12 builds the list it runs on. So 12 goes first, and 14 goes second with nothing else that changes refusals.
- **The cost lead, to the outsider:** the point that one project's hand-classified findings measure what reviewers noticed is taken. Item 21 is the answer: a kind word written by every review, read by a script on every project, which also gives the missing second-project baseline.
- **The devil's advocate, to the test lead:** item 23 must stay small. It should be one planted wrong change per release that the gate must refuse, not a new test suite.
- **The architect, to the front-end lead:** a screen path is allowed as the real-path line only where the project gives the command. The kit stays without knowledge of any framework.

### Vote

Six seats. The choices are NOW, TRIAL, LATER or NO; the most common vote wins.

| # | Question | Now / trial / later / no | Decision |
| --- | --- | --- | --- |
| 1 | Item 12 first | 6 / 0 / 0 / 0 | **Now, in release A.** A check that ran and printed nothing it was meant to print is red, not clean (amendment) |
| 2 | Item 14, real and denied path | 4 / 2 / 0 / 0 | **Now, as release B,** right after A. The test writer names the command at seal time. Where the port is not built yet, the seal says `not built` and the gate refuses review until the test writer names it. A project may give a screen-level command |
| 3 | Item 13, contract part and name check | 1 / 4 / 1 / 0 | **Trial** on one project that has a contract file. Off when absent |
| 4 | Item 15, proof table gate | 0 / 5 / 1 / 0 | **Trial**, as proposed |
| 5 | Item 16 merged into the earlier item 5 | 5 / 1 / 0 / 0 | **Merged.** One wiring tool with three pairs of lists, shipped with item 14 in release B |
| 6 | Item 21 first | 5 / 0 / 1 / 0 | **Now, in release A**, moved from "then" |
| 7 | Items 17 to 20 and 22 | 0 / 1 / 5 / 0 | **Later**, after release A's and B's numbers are read |
| 8 | At most two refusal changes in a release | 5 / 0 / 0 / 1 | **Adopted** |
| 9 | New item 23, the gate tests itself | 4 / 2 / 0 / 0 | **Now, in release A** |

Dissents, recorded:
- **Q2, the cost lead and the devil's advocate voted trial:** whether a test writer can name a real-path command before the port exists is not known. The proposal says so itself.
- **Q3, the architect voted later:** a contract part duplicates what the contract file already says.
- **Q4, the devil's advocate voted later:** the proof table method has never run, and a gate on a method nobody has run is premature.
- **Q6, the front-end lead voted later:** a word per finding is easy to write carelessly.
- **Q7, the test lead voted trial on 22:** refusals and repeated requests are cheap checklist lines.
- **Q8, the chair voted no:** a fixed limit can hold back a fix that is plainly safe. The chair accepts the majority.
- **Q9, the cost lead and the architect voted trial:** they want the planted case defined before it is built.

**Item 23, the gate tests itself.** Each kit release carries planted wrong changes, and the gate must refuse each one:
- a proof that scored no criterion;
- a result from another commit;
- a sealed test that passes on the base with no recorded counterfactual.

The kit's tests turn red if the gate passes any of them. Its number is planted cases the gate let through: 0, read from the kit's test run. Evidence: one project's fail-first record read "0 of 0 criteria passed" as a result this month, and a gate passed it until the record was fixed.

## 5. What the owner must decide

1. **Approve release A as amended:** items 12, 21 and 23. The council recommends yes, 6 to 0 on item 12, 5 to 1 on item 21 and 4 to 2 on item 23.
2. **Take T1 out of landing 2** while the earlier proposal pauses landings 2 to 4. The council recommends yes: it is item 12 (6 to 0).
3. **Items 14 and 15 change what a project's gate refuses,** and item 13 is a trial. Each ships off until a project turns it on. The council recommends release B (item 14 with the merged wiring tool) next, 4 to 2. It recommends trials for 13 and 15, 4 to 2 and 5 to 1.
4. **The rule of at most two refusal changes in a release.** The council recommends yes, 5 to 1.
5. **The layered build order's review on 22 December** reads how many tests that pass without their behaviour each order produced, as the proposal asks. The council recommends yes, with no vote taken.

Provisional: every count above is from one project, classified by hand. A second project's item 21 counts should confirm or overturn the order after release A.

Confirmed by: the owner, 2026-12-21, "Approve release A"

Release B confirmed by: the owner, 2026-12-21, "Build release B" (asked: "Approve release B and have me build it here?")
