# Methods — how sessions work

Each file is one method a skill or a brief names by path. The method holds the steps once, so nothing repeats them.

Every method opens with a `State:` line, one of four: `proposed, not yet run, review by <date>`; `trial on one project since <date>, review by <date>`; `proven on one project`; `proven on two projects`. A proposal and a trial are hypotheses: adopt one knowing that, and measure it. The kit's own test fails once a review date has passed, until the method is re-dated with what it showed, promoted or removed.

The scenario skills (`writing-for-agents`, `planning`, `coding`, `testing`, `builder`, `review`, `project-manager`, `product-manager`, with `council`) are what `AGENTS.md` routes to; each names the methods below it needs, so a session reads a method only when its skill points there.

| Method | Used by |
|---|---|
| `every-step.md` | every step reference of the `factory` skill |
| `writing-for-agents.md` | anyone writing a brief, a skill or `AGENTS.md` |
| `layered-build.md` | seams and contracts, integration wiring, data migrations, business logic; one demonstrable item, then independent acceptance in layered mode; explicit limits of gate enforcement |
| `objectives-and-criteria.md` | whoever writes a milestone, a work item or a requirement, and every review: one objective sentence, criteria a user can observe, each with its counterfactual (`criteria.mjs`) |
| `slice-tickets.md` | whoever cuts an approved design into a milestone's work items, and their reviewer: a pre-flight fact sheet first (facts as `ref:path:line`, branch and migration collisions, locks and pins, live or frozen tests, what already exists, start-up dependencies), then the tickets, then a check of the set: complete against the sheet's list of what the milestone delivers, blockers named or checked, no loop, nothing carried whole by two tickets, no shared path between tickets that can run at once (`preflight.mjs`, also `--applied` for edited migrations; `tickets.mjs`) |
| `user-journeys.md` | requirements writers, test writers and whoever signs a release: one journey file drives the end-to-end test, the walkthrough and the trace matrix (`journeys.mjs`) |
| `delivery-plan.md` | the orchestrator, before each test window and when a result does not match the plan: one train per window, stacks assigned, events update the plan instead of dispatching directly; results go in with `plan.mjs --record`, and `--can-start` refuses a step after an unexpected FAIL until the plan changes |
| `factory-line.md` | the orchestrator, and any session that finds a defect made earlier: the stations, a defect goes back to where it was made, when to call the council, and the measures of output, economy and time |
| `branch-lifecycle.md` | whoever cuts or merges a branch: the ledger, the three ends, and removing a worktree safely (`orphans.mjs`) |
| `test-first.md` | sealed-test writers (rules 5 to 13) and builders (all); `rolehook.mjs install` (role builder or test-writer) makes the commit refuse the other role's paths |
| `proof-table.md` | whoever proves a piece of work, before the first test; the builder and the reviewer after: one row a claim, its level (always, once, none), its proof, what that catches and misses. For new behaviour, repairs, refactors, tools, data changes and records. Proposed, not yet run |
| `affected-testing.md` | repair builders and reviewers: exact changed-behavior regressions, direct contracts and separate full checkpoints |
| `diagnosing.md` | any session given a defect, a flaky test or something slow |
| `review.md` | every review, and whoever writes a review brief: the two axes, then rounds (one full review at the end, the delta after it, a stated bar; at most two rounds for a docs branch, enforced by `reviewcap.mjs`) |
| `handoff.md` | every final note |
| `retro.md` | one short session after each release |
| `throughput.md` | one session when the rate of criteria proven stalls, or before adding a lane or a machine |
| `nobody-waits.md` | one session when every lane is busy and little merges, or after the rule for what proves a merge has changed |
| `parts-not-whole.md` | one session when many work items are released and no journey runs, when reviewed branches pile up beside a held main branch, or before a whole test campaign |
| `product-gap-loop.md` | the orchestrator, the test writer and the builder after a test writer repairs sealed tests: rows sorted into passes, product gaps and pending; one builder round on the gaps, at most three; done only when no gap remains. In trial since 6 Dec 2026 |
| `vendor-lane.md` | the orchestrator and a lane driver: a second vendor builds a whole module in its own lane while Claude seals, tests and merges: clone per cut, judging-file check, launcher, measures, Windows notes |
| `shared-test-database.md` | a tooling session, with several lanes: one test database at the main schema, one seed, a tenant per test (in trial, not yet measured) |
| `machine-capacity.md` | the orchestrator, before adding a lane or when the machine is slow: heavy-job slots, a cap per lane, a free-RAM floor for lane jobs only |
| `three-test-layers.md` | the orchestrator and every builder brief: builders and per-round gates run fast tests only, the nightly runs changed modules' acceptance alone, the weekend runs everything end to end. In trial since 7 Dec 2026 |
| `mirror-tests.md` | test writers and the orchestrator: a fast twin for every sealed criterion in a `Mirror/` folder that builders may not touch; coverage and parity checks. In trial since 7 Dec 2026 |
| `data-coordinator.md` | the orchestrator, every lane and every builder that needs a schema change: one session owns migrations, seam data classes, doubles and the shared test database; its check (0 go, 1 refuse, 2 hold) gates every candidate. In trial since 7 Dec 2026 |
| `lane-loop.md` | the orchestrator and a lane driver: the lane runs itself through its states, and its decisions come back as a review queue (drift, too far, council, stall). In trial since 7 Dec 2026 |
| `thick-cut.md` | the orchestrator and every brief of a cut, when criteria merge and nothing new can be done by a person: interfaces and skeletons once, the interface freeze and the screens once a milestone, then six steps a cut, back end proven before front end. Proposed, not yet run |
| `one-process.md` | whoever runs the line: one command and one record for each step from idea to removed folder |
| `join-and-ship.md` | The branch commands from open to close: gates, merges by hand, work folders. In pilot |
| `tracker.md` | The work tracker: stages, verbs and the approval rule, which warns until turned on. In pilot |
| `module-procedure.md` | the orchestrator and the design lead before a module: seven steps from design to join. In trial since 26 Dec 2026 |
| `deep-modules.md` | anyone designing or judging an interface |
| `questionnaire.md` | questions for the owner or a human expert |

## Skills from other authors, one per job

The factory ships its own entry and onboarding skills under `factory/skills/`; the entry skill, `factory`, holds the process, orchestration and backend references. The `factory` skill's `references/build.md` routes to seams, integration, migrations and business logic. External skills below are optional depth: if absent, use the installed factory workflow and project tools, not an invented dependency or an automatic installation.

The kit copies none of these. Install the ones you want and enable only those: every enabled skill costs a line on every session's first call. **Precedence:** `AGENTS.md`, a brief and these methods win over any skill; a skill adds depth, never a second rule. Where two skills cover one job, pick one and leave the other off.

| Job | This kit | Addy Osmani's agent-skills | gstack |
|---|---|---|---|
| Starting a session well | `writing-for-agents.md` | `context-engineering` | |
| Writing the spec | `references/spec.md` | `spec-driven-development` | `spec` |
| Cutting a milestone into tickets | `references/slice-tickets.md`, `slice-tickets.md` | `planning-and-task-breakdown` | |
| Weighing a plan or a design | `council` | `api-and-interface-design` | `plan-eng-review`, `plan-ceo-review` |
| Writing tests | `references/sealed-tests.md`, `test-first.md` | `test-driven-development` | |
| Building | `references/build.md` | `incremental-implementation`, `source-driven-development` | |
| Rights, secrets, personal data | | `security-and-hardening` | `cso` |
| A defect | `diagnosing.md` | `debugging-and-error-recovery` | `investigate` |
| Review | `references/review.md`, `review.md` | `code-review-and-quality` | `review` |
| Checking in a real browser | | `browser-testing-with-devtools` | `qa` |
| Releasing | `references/release.md` | `shipping-and-launch` | `ship` |
| Looking back | `retro.md` | | `retro` |

The pairings are by each skill's own description; try a pairing on one work item before making it your rule.

## Credits

`writing-for-agents`, `test-first`, `diagnosing`, `review`, `handoff`, `retro`, `deep-modules` and `questionnaire` are adapted in this kit's own words from Matt Pocock's skills (`github.com/mattpocock/skills`), MIT licence, copyright (c) 2026 Matt Pocock; so is one idea in `proof-table` (agreeing where the tests go before writing them, with what each catches and misses, from his `tdd` skill). The licence's permission notice applies to the adapted parts; see `THIRD-PARTY.md` at the kit's root.
