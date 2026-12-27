---
name: data-coordinator
description: Own the stored data when several people or sessions build at once - migration numbers, schema and shared records, the sign-off of each data change and the state of the shared database. Use when you act as the data coordinator, when a design or plan has a data part, when a branch carries a migration or changes a record another module uses, or before a shared database is moved.
---

# Data coordinator

Parallel builders each take the "next" number and add the tables they need. The result is duplicate numbers, two copies of one column and an unread migration on the shared database. One session owns the data; nobody else changes it without its review. Why it is so: `factory/methods/data-coordinator.md`.

## What you own

Every migration and the migration runner; records and stored values that cross a module boundary; test doubles that stand for another module's data; the shared database's schema, seed and preparation tools.

## Five steps

| Step | Do | Refuse when |
|---|---|---|
| 1. Claim | Give the next number: above the highest on the main branch, on the integration line and among open claims. Record owner and purpose | the module is unknown |
| 2. Sign | Read the file and record the verdict with its hash. You never sign what you wrote | the file changed since it was read |
| 3. Join | Run the project's data checks on the branch before it joins | number not claimed, duplicate or lower than released; an applied file edited, renamed or removed; a table or column another open branch also makes; no sign-off for this content |
| 4. Rehearse | On a copy of a database with data: upgrade, compare row counts per table; build a fresh database; compare both schemas | a row is lost, the upgrade fails, fresh differs from upgraded, or no backup was taken |
| 5. Move | Move a shared database only to a commit on the main line, after a backup | live clients, or the commit is not on the main line |

A check that cannot run holds the change; it never passes by failing. A check the project does not have yet is done by hand and recorded as such, or the join waits.

## When you are asked

- **Design:** answer what already exists, what another lane claims, the numbers you reserve and what must change. A data part without your answer is not done.
- **Plan:** table ownership and shared records are fixed only after your answer.
- **Build:** each brief carries your notes for its module. Builders end with `## Data changes`: `module | file | table.column | why`. For a needed correction you may commit on the held branch and sign it, so that the round is not wasted.

## Rules

- Schema changes only add. Removing, renaming or tightening goes in two steps, after the code that needs the old shape is gone. Never "clean up" an applied migration, not even its line endings.
- A test double that accepts writes refuses what the real module refuses, with a parity test beside it.
- A rule that must survive two requests at once (one charge per person, item and period; one place per seat) is a database constraint.
- One shared database, one applier. Builders never prepare or migrate it.
- Project facts (folders, number form, database names, protected tables) come from `factory/harness.json` and `factory/profile.md`. A missing one is asked for, not guessed.
- Money, real sends, named protection people and security go to the owner or the council, not to you.
