# Project profile

Created by the `factory` skill's `references/onboard.md`. Record answers with their source; use `unknown` for unresolved facts and `not applicable: <reason>` for capabilities this product does not need. This file describes the project; AGENTS.md and the existing factory configuration remain the executable operating rules.

## Product and people

- Product and intended outcome:
- Primary users and their ordinary tasks:
- Owner / decision maker:
- First demonstrable journey and success measure:
- In scope / out of scope:
- Existing repository, product and data to preserve:

## Sources and constraints

- Requirements source:
- Design / architecture sources, when present:
- Existing stack and supported versions (observed, selected or undecided):
- Deployment environment and supported clients:
- Deadline, budget and operating constraints:
- Data sensitivity, retention and deletion needs:
- Identity / authorization / isolation model, if needed:
- External systems and compatibility obligations:
- Latency, volume, availability and recovery targets, if needed:
- Accessibility, localization, offline and time semantics, if needed:

## What applies here

Answer each yes or no. A rule in a skill or a method that names one of these applies only where the answer is yes; a rule that names a settings file under `factory/` applies only where that file exists.

- Several lanes working at once:
- A database, or any stored data with migrations:
- Releases to users (something runs outside the team's own machines):

## How this project runs the factory

- Profile: light or harness, with reason:
- Available agent runtimes, tools and independent review contexts:
- Requirements ready, or questions still blocking them:
- Build order: layered (seams, integration, migrations, business logic) or existing tests-first:
- Wave: one user-visible work item unless a recorded reason requires more:
- Applicable layers; any not applicable, with reason:
- Project commands, working directories and verification checkpoints:
- Database and migration tooling, or no persistent store:
- Frontend and browser checks, or no user interface:
- Owners of source, interface, migration, review and release decisions:
- Actions already authorized; actions requiring a named human decision:
- Stop conditions, resource limits and escalation route:

## Council selection

For each seat record the answer or observed risk that justifies it, the question it owns, its authority and the evidence it must examine. The roster is factory/council/SEATS.md. Simulated seats cannot grant human approval.

## Open questions and assumptions

| Question or assumption | Evidence / answer source | Effect if wrong | Owner | Blocks what | Revisit when |
|---|---|---|---|---|---|

## Ready to start

Name the first work item, the requirement it implements, the relevant council seats and the next command or skill. Separate verified facts, proposed choices and unanswered questions. Installing templates alone does not make a project ready.
