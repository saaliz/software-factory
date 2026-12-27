# Software factory

A portable kit for someone who wants to build software with coding agents. Start with questions about the product, users and constraints. The factory captures a project profile, forms a council suited to that project, and delivers demonstrable work through skills and executable checks. Claude Code, Codex or any agent that reads Markdown can use the core.

The core preserves lessons and measurements from earlier builds, while project choices live in the recipient's profile and configuration. Historical examples are evidence, not requirements for the next product. The new onboarding and skill workflows have not yet been validated on a recipient's production build; see the status table and [portability analysis](docs/factory-portability.md).

## Skills first (30 November 2026)

A light harness and heavy skills. `AGENTS.md` is a short index that says which skill to use when, plus the few rules no skill can change. The skills hold how, and point to the methods only where needed:

| Scenario | Skill |
|---|---|
| Writing a brief, ticket, prompt, skill or question | `writing-for-agents` |
| Breaking work down | `planning` |
| Writing code; backend and frontend in its references | `coding` |
| Tests, seals and evidence | `testing` |
| Building one work item as its builder session | `builder` |
| Reviews | `review` |
| Approving sealed tests, passing or failing a build, checking a build brief against the register | `verify` |
| Running the line: slots, models, monitoring, landing, status | `project-manager` |
| Requirements, release scope, done, owner decisions | `product-manager` |
| A question no file answers | `council` |

The project manager runs any model through one runner, `factory/tools/run-agent.mjs`. It drives Cursor, Codex, Claude Code, Gemini and OpenCode (on OpenRouter) with the same record and token counts, appended to `.local/factory/usage.jsonl`. It watches the line with `factory/tools/monitor.mjs`: idle slots, died, stalled or failed runs, and token budgets, written as a `pulse` document for the viewer.

What is proven, as of 30 November 2026:

- **Proven:** the Cursor and Claude adapters, by one real run each; the Codex adapter's parsing, from a real run. The runner checks each CLI's sign-in first: a signed-out CLI is recorded as an auth failure and never started, and a sign-in error is never reported as a result.
- **Written but not proven:** the Gemini adapter, which was not installed.
- **New:** the scenario skills, with no project run yet.

## Two profiles on one core

| | Light harness and strong skills | Harness |
|---|---|---|
| Who drives | One person, one session at a time | A super orchestrator over lane orchestrators; workers are subagents |
| Where the process lives | Thirteen portable skills: the council, eleven scenario skills and the `factory` skill, which holds a reference for onboarding, each of the five steps, the process, orchestration, ticket-cutting and layer work, each loading only when called, with references loaded as needed | The same skills plus supervision scripts, the super's rules, a brief per step, records and an optional Claude Code plugin (six agents, three skills, six hooks) |
| Scripts | The gate, the seal, the token counter, a way to ask another maker's model, the criteria check, the journey check with its walkthrough and trace matrix, the orphan-branch report, the disk report (once the project writes its `disk` settings: `factory/methods/machine-capacity.md`), and the owner-quote check | Those, plus machine slots for CI and heavy jobs, a runner for test suites side by side, a heartbeat judged by merges that nudges idle lanes, a throughput measure, a measure of who waited on whom, a sources check, the merge check, the super's merge and a lane's merge of the main branch, one package's sealed tests, a sweep before review, a lessons file, and the interfaces of a scaffold and contract tests |
| Fits | A solo builder or a small product | Concurrent work with clear ownership, resumable supervision and a team |
| In this repository | **Yes: `light/`, installable now** | **Yes: `harness/`, installable now** with `--profile harness`; built, mostly not yet run outside its first project |

Both share one entry file, a project profile, briefs, the council, the token counter and the same delivery process. Implementation follows **seams and contracts → integration wiring → data migrations when needed → business logic**. Integration is checked again once behavior is complete. In layered mode, independent sealed acceptance follows implementation; tests-first is also supported. The gate enforces lifecycle transitions and acceptance proof; the orchestrator checks internal layer evidence.

**Layered is new and not yet proven by a finished build.** It was adopted on 23 November 2026 in its first project to bring every layer's gaps forward; `core/methods/layered-build.md` holds it. Since 24 November its wave is one thick work item by default, so each item is shown working at the end of its own wave.

**One line to the rollout (new, 24 November 2026).** Every work item opens with one objective sentence and criteria a user can observe, each with a counterfactual (`criteria.mjs` checks the form). It names the journey steps it proves, and one journey file per journey drives the end-to-end test, the walkthrough the owner signs and the trace matrix (`journeys.mjs`). A defect found late goes back to the step that made it. Every branch is registered and ends (`orphans.mjs`). The methods are `objectives-and-criteria.md`, `user-journeys.md`, `factory-line.md` and `branch-lifecycle.md`. They come from the second project's eight whole-plan audits, two full rewrites and 68 unmerged branches in six weeks.

**Focused review rounds (new, 24 November 2026).** One set of work items on the second project took thirteen review rounds, most of them because each brief sent the reviewer into ground no earlier round had read. Now scripts run first, the one full review comes at the end with its scope fixed in the brief, every later round reads only the delta and answers fixed or not fixed per finding, and every brief states what counts as must-fix (`core/methods/review.md`, Rounds). A page that quotes the owner cites the decision file, and `quotes.mjs` holds the words to it.

## Adopt it in a new project

Four steps; the kit is generic, and everything about your project goes in files you own.

1. **Copy.** `node init.mjs path/to/your/project` (add `--profile harness` for concurrent lanes). It copies the kit's skills, methods, tools and forms into `factory/` and never overwrites a file.
2. **Fill the profile.** Fill `AGENTS.md` (sections 1 and 5, rule 3 and the off-limits line) and `factory/project.md`. For the project manager, fill `factory/profile.md`, which the installer wrote from the skill's template: machines, heavy slots, writers, protected areas, owner-only decisions, report times, handover threshold. Nothing project-specific belongs in a skill; change the profile instead.
3. **Run onboarding.** Tell your agent: "Read factory/skills/factory/references/onboard.md" (the exact prompt is under Start below). It interviews you, writes the council to `factory/council/SEATS.md` and prepares the first journey. The seat files under `council/seats/` are worked examples, not defaults.
4. **Start the first work item** with the `factory` skill's `references/spec.md`; `node factory/tools/gate.mjs work/NN-words` always says what comes next.

Three things a first day needs to know:

- **Any language.** The gate, the seal and the proof run the commands you name, whatever they are. The `verify` driver reads a failure log in one of three forms: `junit-xml` (the JUnit XML report most test runners can write), `node-tap` or `xunit-sharded`. The affected-test runner for repairs ships for Node test files only; another stack writes its own adapter.
- **Any main branch name.** The branch tools look for `main` or `master`. With another name, pass it (`orphans.mjs --main`, `preflight.mjs --base`, `reviewcap.mjs --base`, `kitcheck.mjs --harness --ref`) or write it once as `"mainBranch"` in `factory/harness.json`, which they all read. On the light profile that file may hold just the settings you use; an upgrade still reads the project as light.
- **What the tools leave behind.** The runner keeps its records in `.local/factory/`, which it keeps out of git itself. Status files go to `tmp/ci/`: ignore that folder unless your project chooses to commit it. The harness profile names this machine's kit folder only in `.claude/settings.local.json`, which git ignores, so no machine's path is committed.

## Your project's facts stay yours

The kit holds no project's names, folders or databases. The tools read them from files you own, mostly `factory/harness.json` and `factory/line.json`; a harness setting a tool cannot work without is refused by name. Fill `factory/kit-generic.json` with your project's words and `node factory/tools/kitcheck.mjs --generic` lists each place where one of them has got into the kit's files. `sample.test.mjs` installs the kit into a second, made-up project and runs it from that project's settings alone. The kit's own test suite reads every tracked file for the words in `KIT_NOUNS` (comma separated) when that is set, so a maintainer's CI can hold the kit free of the names of the projects it grew in without the kit listing them. With harness settings, `skills.mjs` writes the host copies of the skills from `factory/skills`.

## Start

In either profile, the designated project orchestration chat registers its own heartbeat on first start and checks the saved destination on takeover. It verifies scheduled handoffs and reports them in that chat. New schedules default to ten minutes. [Project heartbeat setup and reporting](core/methods/project-heartbeat.md)

For an existing installation, rerunning the installer adds the routing helper and method. The project orchestrator follows the method on its next takeover and records the startup reference in its existing supervision instructions. Existing native check-ins and schedule intervals carry forward.

The harness profile: `node init.mjs path/to/your/project --profile harness`, then `harness/README.md`. The light profile:

```bash
node init.mjs path/to/your/project
```

It never overwrites a file. It writes `AGENTS.md` and `CLAUDE.md` if absent, `factory/` (profile, skills and references, methods, tools, forms, council and decisions), `.claude/skills/` discovery copies and `work/`. Start the agent with:

> Read factory/skills/factory/references/onboard.md. Help me define what I want to build, ask the questions you need, and create the expert council appropriate to this project.

Onboarding uses short question rounds, reuses facts already in the repository, and records unknowns. It selects seats from user needs and risks rather than an industry template. It fills the project profile, sources, commands and council, then prepares a first journey for the `factory` skill's `references/spec.md`.

Host discovery is configurable; the portable copy always exists:

```bash
node init.mjs path/to/project --skills-dir .agents/skills
node init.mjs path/to/project --skills-dir none
```

Use the directory your agent discovers, or read `factory/skills/<name>/SKILL.md` directly. The harness's native hooks remain Claude-specific; its supervision CLI is provider-neutral. No second provider, external skill pack, database, frontend or cloud account is required by the portable process. Manual setup remains possible:

1. Fill in `AGENTS.md`, sections 1 and 5 and rule 3.
2. Fill in `factory/project.md` and `factory/council/SEATS.md`; worked rosters are optional examples, not defaults.
3. Read `factory/token-economy.md` once and do its six set-up steps.
4. Start a work item with `references/spec.md`, a bounded context per step; keep the builder for repairs and use fresh review/QA contexts. `node factory/tools/gate.mjs work/NN-words` says what is next.
5. Configure `factory/affected.json` for repair verification (`factory/methods/affected-testing.md`): reviewed exact changes, focused regressions and direct contracts. Its empty template refuses code until configured; the shipped adapter supports exact Node test files. Full delivery/release gates still apply.

Written for Node 20 or later and tested on Node 24 and 26. The optional harness inbox requires Node 22.13 or later. The kit's own test command passes quoted patterns that Node expands itself, which needs Node 21 or later; CI runs it on Node 24 on macOS, Windows and Linux. No packages to install.

Existing installs keep their files when the installer is run again: it adds what is missing and replaces nothing. To take a newer kit, run `node init.mjs path/to/project --upgrade --dry-run`, read its lists, then run it without `--dry-run`. It replaces a kit file only where the project's copy still equals the kit's file at the commit recorded in `factory/KIT_VERSION` (or named with `--from <commit>`), keeps and lists every file the project changed, lists files the kit no longer ships without deleting them, and never touches what the project fills in. `CHANGELOG.md` says what each release asks of a project.

## Skill map

| Purpose | Skills |
|---|---|
| How the factory works | `factory` |
| Ask questions and form the council | `factory` (`references/onboard.md`), `council` |
| How coordination and process work | `references/orchestrate.md`, `references/process.md` |
| Define and implement an item | `references/spec.md`, `references/build.md` |
| Cut a milestone into tickets, facts checked first | `references/slice-tickets.md` |
| Four implementation layers | `references/seams.md`, `references/integrate.md`, `references/migrations.md`, `references/business-logic.md` |
| Backend depth | `references/backend.md`: interfaces/jobs, security/privacy, data/consistency, operations/performance, verification/delivery |
| Independently prove, review and release | `references/sealed-tests.md`, `references/review.md`, `references/release.md` |

## A work item, start to finish

| Step | Reference of the `factory` skill | Ends when a script prints |
|---|---|---|
| Spec | `references/spec.md` | `build may start` (layered), or `tests may start` (tests-first) |
| Build layers | `references/build.md` and the layer references | configured checks pass; orchestrator inspects layer evidence |
| Independent acceptance | `references/sealed-tests.md` | `the seal holds`; gate proof passes on the completed implementation |
| Review | `references/review.md` | `release may start` |
| Release | `references/release.md` | `next: done` |

Resolve specification gaps before the dependent build or tests. In tests-first mode, independent acceptance is sealed before the build. A review that is not clear returns the item to its builder and then to a fresh review.

A session's report is a claim; the gate and the seal are the check. The tests are written and sealed by a session that does not build, and a builder that edits one turns the gate red.

## The council

One skill, three sizes, so a question gets the smallest sitting that answers it:

| Size | For | Cost on the first project, new input plus output |
|---|---|---|
| Ruling | one small point | no session |
| Panel of three experts | a batch of gaps in one area | 115,000 to 150,000 tokens, 5 to 6 minutes |
| Council of the project's seats, plus an outsider | what to build next; a change to process or architecture | 120,000 to 170,000 with one voice; 225,000 to 430,000 with a helper per seat; the outsider adds 67,000 as a helper, or about 1,200 of a free outside model's own |

Each project names its own seats in one file: a seat is a person with an ordinary day, a question they always ask, and a stated say. A full council also hears an outsider, who is given only a neutral summary, and ends in one next move with the check that shows it is done. The outsider can be a helper, or another maker's free model through OpenRouter (`node factory/tools/outside.mjs --list` shows today's; set `OPENROUTER_API_KEY` in your own shell). The script sends the summary and nothing else. The seats are voiced by a model, so every decision file says so and marks what a real person should confirm.

## Token economy

Tokens spent are calls multiplied by context, so nearly all spend is re-reading. The rules in `AGENTS.md` follow from five measurements, in `core/token-economy.md`. Read your own with:

```bash
node factory/tools/tokens.mjs --by session
```

## Status without a model

A project's scripts write its status as JSON against `core/schemas/` (progress, lanes, pulse, walks, decisions; version 1), and `pm/` shows it: the swimlane board, the pulse with its alarms, progress by module with a burn-up, trends per cut and the decisions waiting on the owner. It is a small read-only Node app run with `docker compose -f pm/compose.yaml up -d --build`, on port 5190; see `pm/README.md`. New on 24 November 2026, in use on one project.

**Shared status for any factory (proposed, 25 November 2026).** A study of six factories on one machine and about twenty on GitHub found that none of the public ones publishes a status format another tool can write. `proposals/2026-11-25-shared-status.md` proposes one status writer with an adapter per shape of status, and three things to borrow from andon and dark-factory. Not yet run; it waits for the owner.

**Fewer tokens, better code, cheaper tests (proposed, 25 November 2026).** Settle meaning before the build and let scripts check: examples and counterfactuals at the requirement, a requirements check, tests by risk tier, a sealed-suite score and a token budget per work item. `proposals/2026-11-25-token-quality-testing.md`. Not yet run.

## Other authors' skills

The kit copies none. `core/methods/README.md` maps each job to one skill from Addy Osmani's agent-skills and from gstack, and says which to leave off. Eight of the kit's methods are adapted from Matt Pocock's skills; see `THIRD-PARTY.md`.

## What is proven, and what is not

| | State |
|---|---|
| Portable onboarding, tailored council selection, stage and backend skills | Implemented here; installer/reference checks cover packaging. **Not yet behaviorally validated on a recipient's real build** |
| Tests sealed by a session that does not build, checked by a gate | Used on the first project's last two releases and every package since; it caught real faults before they merged |
| Counting tokens from the agents' own files | Used daily; this kit's counter is a rewrite, tested here |
| One step per fresh session | Measured: a median of 146,000 tokens a call, against 372,000 for one long session |
| Panels and councils voiced by one session | 16 sittings on the first project |
| The light profile as a whole | Run end to end once, on a small trial work item (below). **Not yet run on a real project** |
| Objectives and criteria check, journeys (check, walkthrough, trace), orphan-branch report | Built and tested on synthetic projects and Git repositories here, 24 November 2026. **Not yet run on a real project**; the second project's pilot is one milestone with one journey |
| A wave of one thick work item, a defect sent back to the step that made it, measures of output, economy and time | Decided by the second project's owner, 24 November 2026, after a council; **not yet run** |
| The activity plan: size first, premises with their own check commands, decisions up front, fixed steps; `plan.mjs` checks the form, re-runs the premises, says whether a step may start, and records each step's result so a failed step is not briefed again until the plan changes (`planning` skill) | Ported from the second project's rule of 2 December 2026 and built and tested here, 3 December 2026. Its form check was read against five of that project's real plans. **Not yet run on a project** |
| Enforcement by tool, not prose (6 December 2026): a step that failed unexpectedly is refused by `plan.mjs --can-start` until the plan changes, and `run-agent.mjs` runs only against a plan step or a stated reason; `rolehook.mjs` makes a commit refuse the other role's paths (builder, test writer) with the repository's own hooks kept; `reviewcap.mjs` refuses a third review of a docs branch without the owner's record; `kitcheck.mjs` says when a project's kit files or skills are behind or local | Built and tested here on temporary Git repositories, with the per-worktree hooks path proven on git 2.50.1 and a real project's task-ID hook. **Not yet run on a project** |
| The session budget (`tokens.mjs --over <context tokens> --calls <n>`): lists each session whose latest main-thread call carried more than the budget or whose main-thread calls passed it, and the hand-over rule in the `project-manager` skill and the entry file (about 150k tokens of context, set in the project profile; routing on the middle tier) | Built and tested here, 7 December 2026. **Not yet run on a project** |
| A red proof in the seal (`seal.mjs --red "<kind> :: <command> :: <broken copy> :: <failing line>"`): one for each kind of step the tests cover, written with the seal or added to it later without changing it. Every new seal is `form` 2, and the gate does not rely on one with no red proof: it refuses the build in the tests-first order, and `--prove` and review in the layered order. A seal with no `form` was written before and keeps the old rule | Built and tested here, 7 December 2026. **Not yet run on a project** |
| Tests that cannot fail refused at seal time (`seal.mjs` runs the project's accepted rule cards, `decisions.mjs`'s check, over the files it seals): a skip marker or a non-strict expected failure stops the seal with `file:line`, nothing written. Example cards for pytest, Node's test runner and xUnit install as `factory/decisions/cannot-fail.example.json`; a project copies them into `rules.json` with its own sealed paths. An assertion on a test double's own value is not a pattern a script can state, and stays with the reviewer | Built and tested here, 7 December 2026. **Not yet run on a project** |
| The process as a map (`factory/process.json`, `process.mjs`): each station's skill, doer, entry command and exit command; it says where an item or a plan stands and fails when a named skill or tool is missing | Built and tested here, 3 December 2026, with an end-to-end test that installs the kit and takes one work item from a plan to released on real tests. **Not yet run on a project** |
| The real-path rung (`builder` skill, rung 4): one call for each port the item delivers, through the program's real entry point, as the application's own database role, on the scratch database, recorded in the build note as `Real path: <command> => <its last line>` or `Real path: none - <reason>`. The gate starts no review without a well formed line (`gate.mjs --can-start review`); it checks the line, not the command, and the reviewer reads it | Built and tested here, 7 December 2026. **Not yet run on a project** |
| Applied migrations stay as they are (`preflight.mjs --applied --migrations <dir>`): lists every migration file on the base that a branch changed, renamed (even with identical content) or removed, and exits 1; the fix is a new migration, with the applied file put back | Built and tested here, 7 December 2026. **Not yet run on a project** |
| The ticket-set check (`tickets.mjs`): a milestone's tickets read together. A blocker outside the set carries a check that shows it has landed, a need is in its blocker's Carries, no loop, nothing carried whole by two tickets, no shared writable path between tickets that can run at once; `--verify` runs the outside checks. With `--covers <fact sheet>` it also checks the set is complete: every name the sheet says the milestone delivers is in one ticket's Carries, nothing the sheet leaves out is carried, and a listed name in a ticket's criteria is carried by that ticket or one it waits for. It is the tickets station's exit in the process map | Built and tested here, 7 December 2026, after the second project dispatched feature tickets whose foundation had never been built. Run read-only on that project's 15 existing ticket sets (125 tickets), all written before it: none holds. It found 108 outside blockers with no check, 163 pairs of tickets that can run at once on one path (most name a whole module folder), and one loop that was a line naming who waits for the ticket. The completeness check was tried there with each set's own carried names standing in for the list, since no set has a fact sheet with one: 3 criteria findings in 125 tickets, two of them an order that cannot work and one from prose in a Carries part. **No ticket set has been written with it yet** |
| The line's config and `verify` (`factory/line.json`, schema `core/schemas/line.v1.schema.json`; `light/tools/line.mjs`, `verify.mjs`, `verify-rules.mjs`, `verify-causes.mjs`; `skills/verify`): one driver runs fail-first (the sealed tests on the pre-build base, in a scratch worktree, each criterion classed expected-fail, wrong-reason, premature-pass or no-result by the line's `failFirst` patterns), approves an item's sealed tests (seal lint, the fail-first record, one test per criterion), passes or fails its build (sealed, quick, QA, the counterfactual, at most three rounds then an independent audit), triages each red test to an owner, checks that a build brief quotes the register word for word and points its code facts at lines that exist, and measures QA's precision against the sealed runs. Every project name (criterion ids and markers, item names, test folders and log format, records, freshness, infrastructure messages, triage classes, commands, state folder) is read from `factory/line.json`; a placeholder or unknown field is refused, and so is a line with no freshness, infrastructure, triage, counterfactual or fail-first section, or a criterion marker with no capture group | Lifted 8 December 2026 from the first project's verify driver, which judged its gated cuts from 1 December. Proven here on a second, toy project (`trials/toy-line`, node:test with TAP logs) in fresh Git repositories: a real fail-first run red for the expected reason, a premature pass and a wrong reason refused, a stale fail-first record refused, approve, a red build to PASS, the round count and the audit, approve --change, the QA override, the brief check, QA precision, and two copies with the same job names that never read each other's state. **Not yet run from the kit on the first project** (its own copy stays in use until its line.json is written and checked against its own results) |
| Gaps on the work item (`## Gaps`, answered only by a decision file that exists; the gate starts no build or tests on an open one) and the blocked-work scan (`blocked.mjs`: every item and plan that cannot move, by who unblocks it: the council, the owner, the builder, a test writer, the orchestrator) | Built and tested here, 3 December 2026. **Not yet run on a project** |
| Kit releases (`VERSION`, `CHANGELOG.md`, the release beside the commit in `factory/KIT_VERSION`), an upgrade that replaces only what a project has not changed (`node init.mjs <project> --upgrade [--dry-run] [--from <commit>]`), a drift check that works with no recorded version, a `State:` line on every method with a review date the kit's test holds, and CI on three systems | Built and tested here, 8 December 2026. **Not yet run on a project**; the CI workflow has not run yet. Not built yet: the check that a skill naming a method in trial says so |
| Affected repair planner and Node exact-file runner | Built and tested on synthetic Git repositories here; not yet run on a real project. No inferred call graph, other-stack adapter or full/E2E proof |
| The harness's rules, lane brief and step briefs, slots, heartbeat by merges, throughput and sources scripts | Running on one project since 14 November 2026; a few parts measured once (`harness/README.md`). Before the lanes: ten packages of about 25 criteria merged in about 12 hours with Claude alone |
| Rerunning every merged package's sealed tests on the main branch | Being built on the first project; documented only |
| What sets the line's ceiling (`core/methods/throughput.md`) | Measured once, on the first project, 14 November 2026: the machine, not the lanes. The slot script's waiting marker fixes a wait that was measured; test suites side by side are an estimate, not yet validated |
| Who waits on whom, and hand-offs that do not wait (`core/methods/nobody-waits.md`, `waits.mjs`) | Measured once, on the first project, 14 and 15 November 2026: the day stopped on waiting, not on defects, and a contrarian council could not refute it. The six things that help are the council's order and **proposed, not yet run** there, except the slot script's one copy for every worktree |
| Whether proven parts add up to something that runs (`core/methods/parts-not-whole.md`) | Measured once, on the second project, 22 November 2026, by a session that ran no test and with no council yet: one kind of request reached real code while 42 work items were recorded as built or accepted. Its five things that help are **proposed, not yet run** |
| One form for what a session sends back (`factory/report.md`: `RESULT`, `SKILLS`, `RAN`, `CHANGED`, `NOT DONE`, `QUESTIONS`), checked by `report.mjs`, which also holds `CHANGED` to the files git says changed; `run-agent.mjs` checks every answer and, with `--report-form`, records FAIL for one that fails. The `skillForJob` guard reminds a session, once, that starts a job listed in `factory/skill-jobs.json` without reading its skill | Built and tested here, 22 December 2026, after a count on the second project's session logs: 19 in 100 sessions loaded any skill, 9 in 100 of the one-shot ones. **Not yet run on a project** |
| What a second project meets on its first day: a JUnit XML failure log for `verify`; the main branch read from `"mainBranch"` by `orphans.mjs` and `kitcheck.mjs --harness`, and a message where `orphans.mjs` crashed; the harness install keeping the kit's folder on this machine out of the shared settings file; a table of which harness settings are needed when; the quote check passing on a fresh install; the runner keeping its records out of git; the whole-kit name check | Built and tested here, 27 December 2026, after installing the kit into made-up projects on other branch names and another language and taking one work item to done. The JUnit XML reader was tested on reports written by hand in the shape two runners write, not on a runner's own output; the local settings file follows Claude Code's settings reference and was not run live. **Not yet run on a project** |
| A second seal refused unless it says why (`seal.mjs --reseal`) | Built and tested here; **not yet run** on a project |
| A project may list its own checks in `factory/checks.json` (`name`, `command`, optional `expect`): `gate.mjs --prove` runs each after the sealed tests and keeps its name, command and exit code apart in `proof.json`; a check that exits 0 without printing its `expect` line is red; no file, no change. A proof with no sealed run, or with no commit in a git repository, is refused. Each review finding ends in a kind word, `findings.mjs` counts them by kind, and the gate only warns about a missing one. The gate's own planted wrong cases are tests (`gate-self.test.mjs`) | Built and tested here, 21 December 2026 (release A). **Not yet run on a project** |
| The real path in the seal, and the wiring check, both inside the proof. The test writer names one call for each port and one denied call (`seal.mjs --real`, `--denied`; `not built` until the port can be called); `gate.mjs --prove` runs each and compares the last line printed, and a review waits until every port is named. `factory/real-path` holding `sealed` makes it the rule for every seal. `factory/wiring.json` lists pairs of the project's own commands that print names; `wiring.mjs` compares them, and a name declared and not registered is red in the proof. No file, and a seal that names no real path: no change | Built and tested here, 21 December 2026 (release B). **Not yet run on a project** |
| A project may name the machine its full run may run on (`factory/full-run-host`, one name per line; `FACTORY_HOST` says which machine a container or a test is). On any other machine `gate.mjs --prove` runs the sealed tests' command, does not start the whole-suite command, says where it must run, and records the whole run as held; a review may start, a release waits for a proof made on a named machine, and `blocked.mjs` lists the item for the orchestrator. A project that names no machine is unchanged | Built and tested here, 7 December 2026. **Not yet run on a project** |
| The gate proves a delivery itself (`gate.mjs --prove`): it runs the commands the seal names, keeps the exit codes with the commit and the seal, and refuses review and release without a green run that still fits | Built and tested here, 22 November 2026; **not yet run** on a project. It does not stop a session that edits `seal.json` or `proof.json` by hand: the harness's hook and the reviewer's reading of the reseals are the guards there |
| The proof table and the thick cut (`core/methods/proof-table.md`, `thick-cut.md`) | Written 22 November 2026, the thick cut amended 23 November; **not yet run** on a project. The gate does not read the table |
| The harness's plugin, hooks, durable heartbeat and install | **Built, not yet run** on a project; tested here (`harness/README.md`) |
| The skills fold: 23 skill folders become 10. The eight step and process skills and the five layer skills are now reference files of the one `factory` skill (`factory/skills/factory/references/<name>.md`, the backend depth under `references/backend/`); the process map names a station's reference beside its skill, and `process.mjs --check` fails when it is not installed. A project installed earlier keeps its old step skills until it syncs | Done here, 7 December 2026. **Not yet synced into a project** |

## The kit's own trial

One work item, "total an invoice", 8 criteria, on a 30-line library, each step in a fresh session reading only its skill.

| Step | Model tier | Seconds | New input plus output |
|---|---|---|---|
| Spec | high | 59 | 83,965 |
| Panel on 5 gaps | middle | 52 | 85,247 |
| Sealed tests | high | 177 | 71,177 |
| Build | middle | 95 | 56,269 |
| Review: not clear | high | 117 | 65,879 |
| Build, after the review | middle | 43 | 51,562 |
| Review: clear | high | 98 | 61,579 |
| Release | low | 51 | 98,202 |
| **All eight sessions** | | **692** | **573,880** |

That is 71,735 new plus output tokens per criterion, 6.6 million tokens sent again, and an average of 82,000 tokens of context per call. The first review found a real fault the sealed tests had missed (a quantity that is not a number produced an invoice with no totals), the gate refused the release, and the work item went back to the build. Every session also reported where its skill's wording made it guess; those reports rewrote the skills you see here. A toy this small says the loop works, not what a real project costs.

## Tests

```bash
node --test "light/tools/*.test.mjs" "harness/plugin/hooks/*.test.mjs" "harness/plugin/scripts/*.test.mjs" "core/schemas/*.test.mjs" "pm/*.test.mjs" init.test.mjs
```

## Licence

MIT. See `LICENSE` and `THIRD-PARTY.md`.
