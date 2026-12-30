---
name: design
description: Give a requirement its foundation before anyone builds it - the tables, permissions, connections, screens and words, checked by a design audit. Use when a requirement or work item has no design, when a design is being changed, when a gap in a design is found mid-build, or when you read another author's design before work starts.
---

# Design

A builder can only follow what is written. A task without its tables, permissions, connections, screens and words gets them invented during the build, one builder at a time, and they do not match. The design is done when the audit below passes, not when the text reads well.

## Read first

- The requirement's own words, and the decisions that bind it. A silent or contradictory source is a question (the `council` skill, then the owner), never a guess.
- The project's design form and rules, where it has them (named in `factory/profile.md`): the form wins over this skill.
- What exists: the module's design, the seams it uses, the tables it would touch. Extend; never describe a second copy.

## Write five parts

Each criterion of the requirement appears in every part that applies, or the part says "none" with the reason.

1. **Tables.** Table, columns, keys, constraints, stored values, who owns the table, and how existing rows get the new shape. A rule that must hold under two requests at once is a database constraint, not a check in code. This part goes to the data coordinator before the design is done (`data-coordinator` skill).
2. **Permissions.** Each action and each read: who may do it, on which records, and what is refused. Where the project decides by permission keys, name the key, never a role. Say what is logged. A key that is listed is not yet a key that is checked: name where it is declared, where it is mapped to the action and where the program checks it.
3. **Connections.** Each call, event and job: who sends, who receives, the contract (`factory/skills/coding/references/contracts.md`), what happens on refusal, on repeat and when the other side is down. An entry point for every one, so that nothing is built and never reached.
4. **Screens.** For each user and surface: what they see and do, and the empty, loading, refused and failed states.
5. **Words.** Every sentence a person reads, including errors and messages, in each language the project ships, from the project's glossary.

Money, messages and records about people need the effect stated: what arrives, what is stored, and what must never happen twice.

## Done: the design audit

Someone who did not write the design reads it against the requirement and answers each line with the place in the design, or a finding.

- Every criterion can be traced to a table or "none", a permission, a connection, a screen and words.
- No action without a permission; no permission without a refusal case.
- No table without an owner and a migration path; no uniqueness rule kept only in code.
- No connection without its caller and its receiver both named; no screen action without a connection behind it.
- Every sentence shown exists in every language.
- Nothing contradicts a decision or another module's design.
- A builder could write it, and a test writer could fail it, without asking.

Run the project's design checks where it has them and keep their last lines. Record the result beside the design: accepted, or sent back with each finding's place and fix. Only an accepted design is built. A change found during the build goes back into the design, then to the builder.
