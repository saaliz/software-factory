# Software factory

A portable kit for someone who wants to build software with coding agents. Start with questions about the product, users and constraints. The factory captures a project profile, forms a council suited to that project, and delivers demonstrable work through skills and executable checks. Claude Code, Codex or any agent that reads Markdown can use the core.

**In active use.** The kit's creator builds two products with it today. Sealed tests, the gate, the council and the token counter are their working line, and what goes wrong there becomes the kit's next fix.

The core preserves lessons and measurements from those builds, while project choices live in the recipient's profile and configuration. Historical examples are evidence, not requirements for the next product. The state of every part is in [Status](docs/status.md), and how far the kit carries to a product unlike those is in the [portability analysis](docs/factory-portability.md).

## In use

The kit's creator builds two products with it today, and the kit's fixes come from that work.

- **Sealed tests and the gate.** Tests written and sealed by a session that does not build, checked by a gate: used on the first project's last two releases and every package since, and on 61 work items of the second project by 27 December 2026. They caught real faults before they merged.
- **Concurrent lanes.** The harness's rules, briefs, slots and heartbeat have run the first project's lanes since 14 November 2026.
- **The council.** 16 sittings on the first project.
- **Token counts.** Read daily from the agents' own files. One step per fresh session measured a median of 146,000 tokens a call, against 372,000 for one long session.
- **Upgrades.** The second project has taken new kit versions with `init.mjs --upgrade` since 16 December 2026.
- **Its own tests.** About 600 tests run on macOS, Windows and Linux for every pull request, with no packages to install.

Every part of the kit, with whether it is in use, measured or tested in the kit, is in [Status](docs/status.md).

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
- **Written, awaiting its first real run:** the Gemini adapter.

## Two profiles on one core

| | Light harness and strong skills | Harness |
|---|---|---|
| Who drives | One person, one session at a time | A super orchestrator over lane orchestrators; workers are subagents |
| Where the process lives | Thirteen portable skills: the council, eleven scenario skills and the `factory` skill, which holds a reference for onboarding, each of the five steps, the process, orchestration, ticket-cutting and layer work, each loading only when called, with references loaded as needed | The same skills plus supervision scripts, the super's rules, a brief per step, records and an optional Claude Code plugin (six agents, three skills, six hooks) |
| Scripts | The gate, the seal, the token counter, a way to ask another maker's model, the criteria check, the journey check with its walkthrough and trace matrix, the orphan-branch report, the disk report (once the project writes its `disk` settings: `factory/methods/machine-capacity.md`), and the owner-quote check | Those, plus machine slots for CI and heavy jobs, a runner for test suites side by side, a heartbeat judged by merges that nudges idle lanes, a throughput measure, a measure of who waited on whom, a sources check, the merge check, the super's merge and a lane's merge of the main branch, one package's sealed tests, a sweep before review, a lessons file, and the interfaces of a scaffold and contract tests |
| Fits | A solo builder or a small product | Concurrent work with clear ownership, resumable supervision and a team |
| In this repository | **Yes: `light/`, installable now** | **Yes: `harness/`, installable now** with `--profile harness`; its rules, briefs and scripts have run its first project since 14 November 2026 |

Both share one entry file, a project profile, briefs, the council, the token counter and the same delivery process. Implementation follows **seams and contracts → integration wiring → data migrations when needed → business logic**. Integration is checked again once behavior is complete. In layered mode, independent sealed acceptance follows implementation; tests-first is also supported. The gate enforces lifecycle transitions and acceptance proof; the orchestrator checks internal layer evidence.

**The layered order.** It was adopted on 23 November 2026 in its first project to bring every layer's gaps forward; `core/methods/layered-build.md` holds it. Since 24 November its wave is one thick work item by default, so each item is shown working at the end of its own wave.

**One line to the rollout (new, 24 November 2026).** Every work item opens with one objective sentence and criteria a user can observe, each with a counterfactual (`criteria.mjs` checks the form). It names the journey steps it proves, and one journey file per journey drives the end-to-end test, the walkthrough the owner signs and the trace matrix (`journeys.mjs`). A defect found late goes back to the step that made it. Every branch is registered and ends (`orphans.mjs`). The methods are `objectives-and-criteria.md`, `user-journeys.md`, `factory-line.md` and `branch-lifecycle.md`. They come from the second project's eight whole-plan audits, two full rewrites and 68 unmerged branches in six weeks.

**Focused review rounds (new, 24 November 2026).** One set of work items on the second project took thirteen review rounds, most of them because each brief sent the reviewer into ground no earlier round had read. Now scripts run first, the one full review comes at the end with its scope fixed in the brief, every later round reads only the delta and answers fixed or not fixed per finding, and every brief states what counts as must-fix (`core/methods/review.md`, Rounds). A page that quotes the owner cites the decision file, and `quotes.mjs` holds the words to it.

**In pilot (30 December 2026).** Branch commands and a work tracker take each piece of work from pick to removed folder (`core/methods/join-and-ship.md`, `tracker.md`). Neither does anything until the project adds a `"branches"` section to `factory/harness.json`; after that the approval rule only warns, and no folder is removed, until the project turns each on.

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
