# Review of `ticket-set-check` (landing 1, step 4 of the factory improvements plan)

One full review and one delta, both by the same reviewer: a read-only session on claude-opus-5-5, which did not write the branch. Method: `core/methods/review.md`, two axes, the bar of its rule 4. The requirement is K7 of `2026-12-07-factory-improvements-plan.md`.

## Round 1: the full review, at 1ad52fd

Diff: `git diff origin/master...ticket-set-check`, 14 files. Scripts run first: `node --test` 352 pass, 1 skipped, 0 fail; `plan.mjs --verify` on the plan prints `plan holds`; `quotes.mjs` on the plan prints `quotes hold`. The reviewer ran the script on eight small sets of its own in a temporary folder: ids that begin alike stayed apart, the waves were right, the exit codes were 0, 1 and 2 as documented, and a check command ran only under `--verify`.

Verdict: NOT CLEAR.

Spec axis, 3 findings, 2 must fix:
1. **Must fix.** `light/tools/tickets.mjs`, `edges()`: a Blocked by line that names a ticket of the set and also carries a check dropped the check, so `--verify` printed "has landed" for a check that fails. Input: `- MS-1-01 and the gateway route - check: \`exit 3\` => exit 0`.
2. **Must fix.** The commands in the method, the skill and the process map said `<tickets folder>`, which does not exist where tickets are work items: `work` alone reads every item, reports older items as missing parts, and the skill then says to fix every line printed.
3. Can follow. "Nothing carried twice" is looser than the rule: several tickets may each carry a "(part)".

Standards axis, 5 findings, none must fix:
1. A file name that is one plain word (`db.md`) became an alias, so a sentence saying "db" was read as a blocking edge and an unchecked outside blocker passed.
2. Valid prose read as problems, failing closed: an intro line before a list, a sentence wrapped onto a second line, and a numbered sheet heading (`## 10. Delivers`).
3. A part inside a code fence wins, because the first part of a name is kept. Rare.
4. A title such as "# 3-step checkout" gave the id `3-step`.
5. Three rules in the script's header had no test: ids that begin alike, "(shared)", and a line with both a ticket and a check.

Proposals, the two things asked: no secret, credential or contact detail in the four files; the seven quoted answers in the plan match `2026-12-07-owner-decisions.md` word for word.

Not checked by the reviewer: `process.mjs --check` in an installed project (it relied on `init.test.mjs` passing), and the README's figures from the second project.

## The fix round, commit 34c414e

Both must-fix findings fixed. Also taken: spec 3; standards 1, 2 (the numbered heading only), 4 and 5. Left as they were: standards 2's prose cases, which fail closed and name the line, and standards 3.

## Round 2: the delta, `git diff 1ad52fd..34c414e`

- Spec 1: FIXED. The reviewer's own input now exits 1 under `--verify` with "MS-1-02 waits on an outside blocker that has not landed"; with the check changed to pass, it exits 0.
- Spec 2: FIXED. Every command that names the tickets now reads "the tickets folder, or each work item folder of the milestone" and says never to pass `work` alone.
- No new fault. `node --test`: 355 tests, 354 pass, 0 fail, 1 skipped.
- One harmless side effect noted: a ticket-of-the-set line that says "checked by ..." in prose adds 1 to the summary's count of outside blockers; nothing is run for it.

VERDICT: CLEAR
