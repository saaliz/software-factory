---
name: factory
description: Explain how the software factory works and route a project to onboarding, orchestration, delivery or backend skills. Use when adopting the factory or deciding which factory workflow to run.
---

# Use the software factory

The factory turns a product intention into a demonstrable journey through explicit requirements, a project-specific council, bounded work items, implementation, independent acceptance tests, review and release. Skills supply judgement; tools report measured evidence. Neither a council vote nor a worker's report proves software works.

## Start with the project

Read the project's AGENTS.md. If its profile is unfilled, use `factory-onboard` from the sibling skill folder. Otherwise read only the profile sections and source files relevant to the request. Installed skills live at `factory/skills/<name>/SKILL.md`; host discovery copies are conveniences. Do not assume a language, database, tenancy model, frontend, cloud, AI provider or industry.

## Choose the workflow

| Request | Skill | Result |
|---|---|---|
| I want to build software; help me get started | `factory-onboard` | Questions answered, project profile, council and first journey |
| How does the process work; what comes next? | `factory-process` | Next station, inputs and exit evidence |
| Run or resume the work | `factory-orchestrate` | Ready work dispatched within authority and resources |
| Turn a requirement into a work item | `factory-spec` | Observable criteria with counterfactuals |
| Cut an approved design into a milestone's tickets | `factory-slice-tickets` | A pre-flight fact sheet, then tickets one review can pass |
| Resolve a material requirement or design gap | `council` | Recorded, bounded decision |
| Implement a work item | `factory-build` | The applicable layers and build evidence |
| Design boundaries and contracts | `factory-seams` | Owned, compatible interfaces |
| Connect components | `factory-integrate` | A real entry path through the composition root |
| Change persistent data | `factory-migrations` | Rehearsed schema/data transition |
| Implement domain rules | `factory-business-logic` | Invariants and observable behavior |
| Backend depth across those layers | `factory-backend` | Risk-specific checks and evidence |
| Prove, review or ship | `factory-sealed-tests`, `factory-review`, `factory-release` | Independent proof, verdict and release record |

Load only the selected skill and the references it needs. These workflows share the installed factory; copying one SKILL.md without its dependencies is not a standalone installation.

## Operating shape

Use the light profile for a person or single active builder. Use the harness when concurrent work, resumable supervision or shared resource scheduling warrants it. Both use the same process. A council is a set of decision perspectives; an orchestrator schedules work; a worker performs one bounded task. More seats or workers are not a measure of quality.

Explain the intended outcome, next skill and missing evidence in the user's words. If asked only for an explanation, explain without starting workers or changing a project. For new builds, start with questions through onboarding. Never present a template, historical trial or synthetic test as proof that a recipient's application is production ready.
