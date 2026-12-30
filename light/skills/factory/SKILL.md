---
name: factory
description: Explain how the software factory works and route a project to onboarding, orchestration, delivery or backend skills. Holds the factory's steps (spec, sealed tests, build, review, release), its process, orchestration and ticket-cutting, and its build layers (seams, integration, migrations, business logic, backend) as reference files. Use when adopting the factory, deciding which factory workflow to run, or working any step or layer of a work item.
---

# Use the software factory

The factory turns a product intention into a demonstrable journey through explicit requirements, a project-specific council, bounded work items, implementation, independent acceptance tests, review and release. Skills supply judgement; tools report measured evidence. Neither a council vote nor a worker's report proves software works.

## Start with the project

Read the project's AGENTS.md. If its profile is unfilled, read `references/onboard.md`. Otherwise read only the profile sections and source files relevant to the request. Installed skills live at `factory/skills/<name>/SKILL.md`; host discovery copies are conveniences. Do not assume a language, database, tenancy model, frontend, cloud, AI provider or industry.

## Choose the workflow

| Request | Skill or reference | Result |
|---|---|---|
| I want to build software; help me get started | `references/onboard.md` | Questions answered, project profile, council and first journey |
| Give a requirement its tables, permissions, connections, screens and words | `design` | An audited design a builder can follow |
| Own schema, shared records and migrations | `data-coordinator` | Signed data changes |
| How does the process work; what comes next? | `references/process.md` | Next station, inputs and exit evidence |
| Run or resume the work | `references/orchestrate.md` | Ready work dispatched within authority and resources |
| Turn a requirement into a work item | `references/spec.md` | Observable criteria with counterfactuals |
| Cut an approved design into a milestone's tickets | `references/slice-tickets.md` | A pre-flight fact sheet, then tickets one review can pass |
| Resolve a material requirement or design gap | `council` | Recorded, bounded decision |
| Implement a work item | `references/build.md` | The applicable layers and build evidence |
| Design boundaries and contracts | `references/seams.md` | Owned, compatible interfaces |
| Connect components | `references/integrate.md` | A real entry path through the composition root |
| Change persistent data | `references/migrations.md` | Rehearsed schema/data transition |
| Implement domain rules | `references/business-logic.md` | Invariants and observable behavior |
| Backend depth across those layers | `references/backend.md` | Risk-specific checks and evidence |
| Prove, review or ship | `references/sealed-tests.md`, `references/review.md`, `references/release.md` | Independent proof, verdict and release record |
| Open a branch for a piece of work, in a project whose `factory/harness.json` has a `"branches"` section | `factory/methods/join-and-ship.md` | `node factory/tools/branch.mjs open <name> --reason <why> --owner <you> --tests <file> --base <line>`; never `git branch` by hand |

The steps and the layers are reference files of this skill, under `references/` (installed at `factory/skills/factory/references/<name>.md`). `council`, `design`, `data-coordinator` and the scenario skills are skills of their own. Load only the reference the current step or layer needs, not the folder; `references/backend.md` points to its own depth under `references/backend/`.

Load only the selected skill and the references it needs. These workflows share the installed factory; copying one SKILL.md without its dependencies is not a standalone installation.

## Operating shape

Use the light profile for a person or single active builder. Use the harness when concurrent work, resumable supervision or shared resource scheduling warrants it. Both use the same process. A council is a set of decision perspectives; an orchestrator schedules work; a worker performs one bounded task. More seats or workers are not a measure of quality.

Explain the intended outcome, next skill and missing evidence in the user's words. If asked only for an explanation, explain without starting workers or changing a project. For new builds, start with questions through onboarding. Never present a template, historical trial or synthetic test as proof that a recipient's application is production ready.
