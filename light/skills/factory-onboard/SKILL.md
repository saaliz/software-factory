---
name: factory-onboard
description: Interview a software builder, capture a project profile and form a council suited to its users and risks. Use for a new factory project or a material change in project scope or constraints.
---

# Onboard a project

Make the factory usable by someone who has an idea but may not know a stack or process. The result is a usable first journey and a council whose questions matter to this project.

## Discover before asking

Read AGENTS.md, `factory/project.md`, the existing council roster and the repository's short entry documentation. Inspect manifests and existing commands only as needed. Distinguish facts found in files, answers from the user, recommendations and unresolved assumptions. Existing product decisions outrank worked examples.

Ask at most three related questions per round, using plain language and recommending an option when useful. Do not send the entire questionnaire at once. Begin with: what should this software help someone do, who is that person, and what would a successful first version let them demonstrate? Skip questions already answered. If the user asks only for an explanation, do not start an interview.

Use [references/interview.md](references/interview.md) for subsequent questions. Ask only questions that affect the next decision. A nontechnical user can answer “recommend it”; propose the smallest suitable option with its tradeoff. Do not choose a database, microservices, cloud, tenant model or AI feature because a previous factory project used it.

## Form the expert council

Use [references/council-selection.md](references/council-selection.md). Select perspectives from actual users, product consequences and technical risks. One model can voice a small panel; separate agents are optional and require available, authorized delegation. Never imply that personas are real experts or that model votes are stakeholder consent.

Write the chair, tailored seats, rationale, decision rights, real-human reservations and candidate tests into `factory/council/SEATS.md`. Use its installed form; replace placeholders, preserve confirmed decisions. Consolidate overlapping seats. Name who resolves a conflict and what evidence could change a ruling. Use `council` for a substantive unresolved decision, not just to fill a roster.

## Produce a working setup

1. Fill `factory/project.md` using the answers and evidence. Record uncertainty and who can resolve it. Maintain this file; do not create a competing product specification.
2. Fill or propose the relevant project description, sources and commands in AGENTS.md, within the user's existing authority. Verify commands against the repository before calling them ready. Do not overwrite unrelated rules.
3. Copy `factory/skills/project-manager/profile-template.md` to `factory/profile.md` and fill every row from the interview: machines, heavy slots, writers, mail route, protected areas, owner-only decisions, report times and handover threshold. A row the project does not have is written "none", not left blank. The `project-manager` skill reads only this file for project facts.
4. Choose light or harness from the work's coordination needs. For the harness, fill `factory/harness.json` and follow `factory/harness/interfaces.md`; absent required adapters are gaps, not green checks. No external model account is required for onboarding.
5. For new installations use layered delivery: seams, integration wiring, migrations if applicable, business logic. Preserve an existing tests-first choice unless the user changes it. Record any layer that is not applicable and why.
6. Capture the first journey and observable acceptance examples in the project's requirements source. Confirm material product choices not already supplied; continue independent work while a blocking question is pending. The first spec task (the `factory` skill's `references/spec.md`) cites these requirements.

## Exit evidence

Return the short product statement, first journey, selected seats with reasons, chosen workflow and next task. The profile, sources, command mapping and roster must agree. Each blocking unknown has an owner and names the action it prevents. Do not invent approval or turn an unanswered question into a default after a timeout.

If the user changes the product, update affected assumptions, seats and work items; do not keep domain-specific seats by habit. A project with no database or frontend explicitly omits those workflows.
