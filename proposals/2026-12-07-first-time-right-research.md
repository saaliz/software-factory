# What strong skill repositories do about our seven failure classes (7 Dec 2026)

Read-only research, asked for by the owner during landing 3: "are we looking at fantastic repos as well for learning and input when folding", with the goal "writing code that meets requirement in first time". A research session read the skill and command files themselves, not summaries, and set each practice against the ways the second project's builds failed (`2026-12-07-factory-research.md`, section 3). Nothing here is adopted yet: every check below is a design, not a tested change. Token costs are the research session's estimates.

The kit session spot-checked four of the citations against the fetched or installed files: the routing of findings in BMAD's `step-04-route.md`, the constrained-field rule in spec-kit's commands, the mock-assertion rule in superpowers' `writing-good-tests.md`, and the plan-item statuses in gstack's `review/SKILL.md`.

Sources, each opened by the research session:
- **SP** = obra/superpowers, `skills/` (raw files at HEAD)
- **SK** = github/spec-kit, `templates/commands/`
- **BM** = bmad-code-org/BMAD-METHOD, `skills/method/bmad-code-review/`
- **GS** = gstack, installed on this machine, `skills/`
- Also read: Fission-AI/OpenSpec, humanlayer/humanlayer (its four commands at commit 1c150cc, and the current plugin's plan skill), Matt Pocock's skills and Addy Osmani's agent-skills as installed here.

## 1. Each failure class, the best practice found, and the smallest adoption

| Class (count, estimate) | The kit today | Best practice found | Script or words | Smallest adoption |
|---|---|---|---|---|
| 1. Tests pass without the behaviour (110, now 6) | Seal before build, red proof, cards against skips; a double read back is left to the reviewer | SP `test-driven-development/writing-good-tests.md` (line 83, and its gate at lines 135 to 147): an assertion on a mock is unmocked or deleted; line 157 lists mutations each test set must catch | Script for call-assertions on doubles; a stub value read back stays a reading | One more card in the example cards, run at seal time: refuse call-assertions on a double (`.Received(`, `.Verify(`, `assert_called`, `mock.calls`) in sealed paths |
| 2. Code against its contract, or a defective contract (37) | "Contract first" and generated types, in words; nothing ties a criterion's names to the contract file | SK `analyze.md` and `tasks.md`: every constrained field is cited as `Entity.field` by an implementing task, and a task constraint that contradicts it is flagged. SP `writing-plans/SKILL.md` (lines 70 and 102): exact values copied from the spec; each task lists what it consumes and produces by exact signature | Script | A `## Contract` part in the work item: each operation, status code and field the criteria name, with `contract path:line`. The criteria check fails a backticked name not found in that file. The gate's prove runs the project's generate command and fails on a dirty tree |
| 3. Claimed not delivered, or beyond scope (14) | Per-criterion PASS or NOT RUN; the spec reading in review is words | GS `review/SKILL.md` (lines 858 to 1009): each plan item marked DONE, PARTIAL, NOT DONE or CHANGED with cited evidence; diff content matching no item counts as scope creep. SP `subagent-driven-development/task-reviewer-prompt.md` (line 105): every listed file must have its hunk | Script for paths and names; meaning stays words | At review start: every changed path lies under the ticket's Writable paths or has an `Outside paths: <path> - <reason>` line in the build note; every Carries name appears in the diff |
| 4. Wiring (9) | Rung 4, the `Real path:` line; the gate checks its form and does not run it | BM `review-prompts/verification-gap.md` (lines 37 to 39): trace each changed behaviour to registered entry points and contract consumers. SP task-reviewer-prompt (line 167): what the diff cannot show is resolved before the task closes | Script | The gate's prove runs each `Real path:` command and compares its last line |
| 5. Missing access or tenant check (9) | Journeys need a no-access and another-tenant step | GS `review/specialists/testing.md` (line 17): flag an access check in code with no test of the denied case; `security.md` (lines 24 to 26): default-allow and another user's id | Script | Rung 4 gains `Real path (denied): <command> => <last line>` for each port with an access rule; the gate requires it where the proof table has an `always` row |
| 6. Fix rounds (58% of batches; about 12 rounds repeated a finding) | Delta-only rounds; "needs a decision" is routed at verdict level, in prose | BM `step-04-route.md` (lines 11 and 12): each finding is routed `decision_needed`, `patch` or `defer`, on the ground that "The code cannot be correctly patched without knowing the user's intent." A patch may add no public surface. SP `references/fix-loop.md` (line 14): a finding that conflicts with the plan is ruled on before any fix is dispatched | Script (a field) | Each must-fix line under `## Review` ends `-> build`, `-> tests` or `-> ruling`. The gate refuses a return to the build while a `-> ruling` finding has no answer. One sentence for a builder coming back from a review: a fix adds no route, field or parameter |
| 7. Tickets started unready | The ticket-set check, the pre-flight sheet, plan premises with commands, decisions asked up front | SP `brainstorming/builder-check-prompt.md`: a fresh reader given only the document lists where it would have to guess and a wrong guess matters. SP `implementer-prompt.md` (line 22): ask before starting | Form by script; content is words | The builder's plan in the build note gains a `Guesses:` block, each line ending in a source `path:line` or `-> question`; the gate refuses the review without it |

## 2. Five adoptions, ranked by expected effect on tickets that land with no fix round

1. **A contract block, a name check, and generate-and-diff** (class 2). It is the largest class left once tests are sealed first, and most of it is a name, a code or a field a fixed-string search can see. Cost: about 1,000 to 2,000 tokens at spec time, seconds of script. It has failed if class-2 findings per reviewed ticket do not halve, or the check never goes red while such findings continue.
2. **A route on every finding, and a gate that refuses unruled ones** (class 6). The repeated rounds were findings the builder could not settle. Cost: one word per finding. It has failed if any fix round repeats a finding, or reviewers mark everything `-> build`.
3. **The gate runs the real-path lines, plus a denied line** (classes 4 and 5). Eighteen findings had sealed tests green while the program was not wired or not guarded; today the line is only a claim. Cost: one or two calls per port. It has failed if a wiring or access finding lands on a ticket whose lines ran green.
4. **A guesses block before code** (classes 2, 6 and 7). It moves the question ahead of the build, using context the builder already holds. Cost: 500 to 1,500 output tokens; a raised question costs one orchestrator turn. It has failed if more than half of the tickets with a class-2 or ruling finding had `Guesses: none`: then it is ritual, and it is removed.
5. **A scope check by paths and Carries** (class 3). Cost: no tokens. It has failed if class-3 findings appear that it did not flag.

The card for class 1 is cheap, but that class is already at 6.

One risk inside the kit: the `layered` build order still seals tests after the build, which is the condition that produced class 1. Every test-first source read orders the tests first.

## 3. What not to adopt, and why

- **superpowers:** a reviewer per task and up to five fix rounds (it budgets for the loop we want gone); its iron-law and rationalisation tables (persuasion in words, where the seal and the role hook already enforce).
- **spec-kit:** tests optional in its tasks (against our one measured lever); a model grading prose in `/checklist` (it duplicates the criteria check); `/clarify`, five questions asked one at a time (fits a person at the keyboard, not a batch to the owner); `/converge`, remediation tasks appended after the build (a standing fix round).
- **OpenSpec:** its verify step is a keyword search and advisory by its own text; weaker than the gate's prove.
- **humanlayer:** a pause for manual checks after each phase (fits one person working alone); trusting checkmarks on resume (against judging state from code).
- **gstack:** a reviewer that fixes what it finds (it breaks the split between author and reviewer); seven specialist reviewers per review (cost); a 0 to 10 score gate on specs (a number is not a check).
- **agent-skills:** an adversarial reviewer per decision, three cycles (it duplicates the independent review); a pyramid of 80% unit tests (our unit tests are never evidence).
- **Matt Pocock's skills:** tickets without file paths (against Writable paths and the pre-flight sheet).

## 4. Not read or not verified

- humanlayer's `.claude/commands` no longer exists at HEAD; the four commands were read at commit 1c150cc.
- anthropics/skills: only the file tree was listed. Anthropic's Claude Code best-practices page was searched by keyword: it supports evidence with every claim and a fresh reviewer against the spec, and nothing in it goes beyond the kit.
- Fetched and searched by keyword only, or not opened: several superpowers skills (executing plans, systematic debugging, requesting code review), several spec-kit commands and templates, gstack's `qa`, `spec` and `plan-eng-review`, most of agent-skills, and five of Matt Pocock's skills (`grill-with-docs`, `domain-modeling`, `codebase-design`, `wayfinder`, `triage`).
- Only one extra repository was added, BMAD-METHOD, chosen because its review separates findings that need a ruling.
- No adoption was tried.
