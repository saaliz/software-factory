# Slice tickets, right first time

State: trial on one project since 2026-12-01, review by 2027-01-05

Trial review, 24 December 2026: No evidence of use found in this trial of the fact sheet and ticket-set check as written. A related pre-flight reading of the code before a run was used in the last days and found two faults the tests would not have shown, but the project cut its work as packages and cuts, not as these tickets. Candidate for removal or for folding the pre-flight reading into the planning skill.

For whoever cuts an approved design into a milestone's work items (slice tickets), and whoever reviews them. A pre-flight fact sheet comes first, the tickets are written from it, and one review with a fixed scope then passes. The `factory` skill's `references/slice-tickets.md` runs this method. Two scripts do its mechanical parts: `node factory/tools/preflight.mjs` before the tickets are written, and `node factory/tools/tickets.mjs` on the written set.

On the project this comes from (December 2026), review rounds on four ticket sets rarely found bad design. They found claims nobody had checked before writing:

| Cause | Kind of example |
|---|---|
| A statement about code not checked against the code | "The database is not on the request path"; every request ran six queries |
| Another branch already holds the thing | Migration numbers taken on an unmerged branch; a successor contract file already there |
| Editing a hash-locked or pinned source | One requirements edit made a thousand content locks stale; contract bytes pinned by a test inventory |
| Citing the wrong record or test | A decision from another product; a frozen test batch cited as the live check |
| A criterion that cannot be set up | It needed a record the schema forbids; a check bound to another database's port |
| A criterion that already passes | The behaviour existed; the ticket called it new |
| A start-up dependency missed | A component needed a secret store reachable before it could serve |
| Something in the release left with no ticket, or later work pulled in | Five operations the screens called had no implementation and no ticket; a slice pulled in two features of the next release |
| A blocker named and never checked | "Outside this milestone: T-F0-016"; the feature tickets were dispatched, and the foundation logic they stood on had never been built on the main branch |
| Files a change must touch not listed | A rename reaching other stores; both entry-point files |
| A delivery guarantee stated wrongly | "Exactly once" for a relay that delivers and then commits |

## Preconditions

The design, its decisions and its contracts are approved (`council`; `factory/decisions/`). If not, stop: design comes first. Know the milestone, its release gate and its repository.

Done when: every record the tickets will build on is opened by its ID and has status approved.

## 1. The pre-flight fact sheet

One page per milestone, `<plan folder>/<milestone>/preflight.md`. A ticket may state a fact only if this sheet, or the ticket itself, pins it as `ref:path:line` at a named commit.

1. **Baseline.** The base ref and its commit; every unmerged branch the work depends on, with its tip.
2. **Collision scan.** Run
   ```bash
   node factory/tools/preflight.mjs --base <base> --paths <every file the slices will touch> --migrations <migrations folder> --successors '<successor glob>'
   ```
   and paste its tables: paths changed on branches ahead of the base, migration numbers per branch and every clash, lock and inventory files naming the paths, successor files. Add `--remotes` when lanes on other machines push branches. Also read each live lane's own work list, not only the shared plan: a lane may hold a number it has not pushed yet.
3. **Code facts.** Every type, method, table, constraint and contract clause the tickets will name, as `ref:path:line`. Read with `git show <ref>:<path>`; never switch another session's branch (`branch-lifecycle.md`).
4. **Locks and byte pins.** Content locks in records and lock files, byte pins in test inventories (the scan lists the JSON ones; search for others). A locked or pinned source is never edited in place: use a pending amendment or a successor file.
5. **Live or frozen.** For each test a ticket will cite, confirm it runs today and on which stack. Frozen batches, archived copies and evidence folders do not count.
6. **Already exists.** Search for every behaviour a criterion asks for. If it exists, that test is a regression guard and says so.
7. **Start-up and runtime dependencies.** What each component needs to start and to serve (stores, keys, other services), and whether each failure is fatal.
8. **Authority.** The release of each requirement, the status of each decision and contract; open each record by ID before citing it.
9. **Fixtures.** Which suites and shared fixtures exist; tests extend them, never copy them (`shared-test-database.md` where the project uses one).
10. **What the milestone delivers.** Under a heading `Delivers`: every operation, table, event, screen and job of the release's contracts that this milestone must deliver, each in backticks. Under `Not in this milestone`: what a reader might expect and it leaves out, one line each, the name in backticks and its reason or record after it. Take the names from the contract files, by a command where the project has one, never from the tickets.
11. **Findings.** Number them `PF-n`, each with its evidence and effect. Anything that would change an approved record goes to the owner, batched (`questionnaire.md`); never edit an approved or locked file to make a ticket fit.

Done when: each of the eleven has a line, the scan's tables are pasted with the commit they ran at, and every fact a ticket will name is in the sheet.

## 2. Slice

Cut vertical slices, each one fresh build session, in the layered order (`layered-build.md`): contracts, then database, then seams, then logic, then acceptance. Size by the spec step's limit (`references/spec.md`) and split by journey step (`user-journeys.md`). Tickets that edit the same files are ordered, never parallel.

Done when: every ticket has its blocking edges, and no two tickets that can run at once share a writable path. `node factory/tools/tickets.mjs <tickets folder, or each work item folder of the milestone>` checks both and prints the waves the set can run in. Name the set and nothing else: where tickets are work items, pass the milestone's own folders (`work/12-tags work/13-find ...`), never `work` alone, which would read every item the project has.

## 3. What a ticket contains

A ticket is a work item (`factory/item.md`); the form's sections stay as they are, and the gate ignores the extra ones below.

| Section | Rule |
|---|---|
| Baseline | Repository and the commit, or lane heads, its facts were read at; re-read at the Ready commit |
| What to build | The outcome, with `path:line` for every existing thing it changes |
| Blocked by | Every ticket or branch whose output it needs, including "cannot start until …" dependencies and every service its tests need that the test stack does not run today; or "none". A line names only what this ticket waits for. A ticket of this set is named by its id, with what is needed from it in backticks, as its Carries writes it. Anything else carries a check that shows it has landed, as a plan's premise does: ``check: `<command>` => <what it prints>``, or `check: read <file>:<line>` |
| Read first | Pointers only, never copies |
| Carries | Exactly the ports, classes, tables, contract files and inventories it delivers, each in backticks and nothing else in backticks. One ticket delivers a thing; where several each deliver a share, each writes "(part)" after it |
| Criteria and `## Proof` | Per criterion (`objectives-and-criteria.md`, `proof-table.md`): its fixture and stack, why it fails before the slice or "regression guard", its environment. A delivery guarantee states exactly what the code gives: at most once, or at least once with the same id |
| Writable paths | Every file the criteria force it to touch, with "only for …" when the edit is narrow |
| Test stack | The disposable stack and its command; never a running shared service |
| Not in scope | What a reader might expect here that belongs elsewhere |
| Notes | Anything held for the owner, such as a correction to an approved record |

Done when: `node factory/tools/criteria.mjs work/<item>` prints `criteria hold` for each ticket, `node factory/tools/tickets.mjs <tickets folder, or each work item folder of the milestone> --covers <the fact sheet>` prints `tickets hold`, and each ticket's facts trace to the sheet.

The set check reads Blocked by, Carries and Writable paths across the tickets: a blocker outside the set with no check, a need its blocker does not carry, a loop, one thing carried whole by two tickets, and two tickets that can run at once on one path. With `--verify` it runs each outside check, so a ticket whose blocker has not landed is named before it is dispatched; a line that names a ticket of the set and also carries a check has that check run too. With `--covers` it checks the set is complete against the sheet's item 10: every delivered name is in one ticket's Carries, no ticket carries what the sheet leaves out, and a listed name in a ticket's Criteria or Done when is carried by that ticket or by one it waits for. It cannot see a dependency no ticket wrote down, or a name the sheet's list misses; the review still reads for those.

## 4. Order of work

1. Design and contracts approved.
2. The fact sheet.
3. Tickets, written from the sheet.
4. Mechanical checks green: criteria, the set check with the sheet (`tickets.mjs --covers`), docs build if any, the project's own ticket checks, tests.
5. One full review on a model other than the author's (`review.md`). The brief names the riskiest tickets first, the sheet as the fact source, the refs to read code at, and the bar: a cited fact is false; a criterion cannot be set up, or already passes and is not labelled a regression guard; writable paths miss a forced file or overlap a parallel ticket; a dependency is missing; it contradicts an approved record.
6. Delta-only checks on the same reviewer until clear.
7. Commit. A ticket is Ready only when its blockers have landed (`tickets.mjs --verify` runs the outside checks) and every line it cites is re-read at that commit.

## 5. Database work

- Migrate only what this milestone needs; a later milestone's tables wait for it, so nothing is built on guesses.
- Every migration is add-first: the previous release still runs against it. A rule that replaces another lands one release later, after a catch-up back-fill (`references/migrations.md`).
- Number a migration only when the branches that hold numbers have landed; the scan shows which do.
- A migration on the main branch is never edited or renamed; a ticket that must change one writes a new migration. `preflight.mjs --applied --migrations <dir>` exits 1 when a branch breaks this.
- A new table carries the project's access rule (row policies, grants) in the same migration, checked by a live test.

## Skills from other authors

Optional depth; if absent, this method is enough. Matt Pocock's `to-tickets` (vertical tracer-bullet slices with blocking edges) for step 2; Addy Osmani's agent-skills `planning-and-task-breakdown` for sizing and order; Matt Pocock's `writing-for-agents` (here, `writing-for-agents.md`) for ticket prose. A plan-review skill such as gstack's `plan-eng-review` belongs before this method, while the design is still open.
