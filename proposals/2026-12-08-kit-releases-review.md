# Review of `kit-releases` (landing 1, step 4 of the time, tokens and quality plan)

One full review and one delta, by read-only sessions on claude-sonnet-5-5 that did not write the branch; the branch was written by a session on another model. Method: `core/methods/review.md`, two axes, the bar of its rule 4. The requirements are H2a, H2b, H2c, H1, H5 and X2 of `2026-12-07-time-tokens-quality-plan.md`.

## Round 1: the full review, at 33abb48

Diff: `git diff origin/master..kit-releases`, 43 files. Scripts run first: `node --test` 395 tests, 394 pass, 1 skipped, 0 fail. The reviewer installed the kit into an empty folder, changed one tool, and ran `--upgrade --dry-run` and `--upgrade`; the changed file survived. It then tried the upgrade on a throwaway copy of the kit against a linked file, a dirty kit, a newer `--from`, `--skills-dir none`, a folder at a destination, and the kit's own copy of the drift check.

Verdict: NOT CLEAR.

Standards axis, 3 must fix:
1. **Must fix.** `init.mjs`, `upgrade()`: it wrote through a link. A linked file in the project, holding the old kit's text, was "updated", and the file outside the project was overwritten. A linked folder and a dangling link behaved the same; a folder at a destination made it throw half-way, after earlier writes.
2. **Must fix.** With no recorded version and no `--from` it replaced nothing and still wrote the kit's HEAD into `factory/KIT_VERSION`. The record was false, and the next upgrade would have kept every old file as "changed here".
3. **Must fix.** With the kit checked out behind the commit the project came from, it put the older files back and recorded the older commit.

Can follow, 10: the installer's static import of the drift check made the kit's own `light/tools/kitcheck.mjs --kit .` hang (a cycle); new content came from the working folder while HEAD was recorded; the light profile's five supervision scripts were not mirrored when listing what the kit dropped; `--skills-dir none` beside a host folder added a second copy; no test for the profile's list, the entry file's line or the workflow's three systems; `thick-cut.md` read "trial" where the README says it has not run; the calendar failure of the state test is by design and its message already says what to do; the changelog was not per tool; the deferred check (a skill naming a trial method says so) was recorded nowhere durable; CI runs Node 24 while the README claimed Node 20.

Spec axis: H2a, H2b, H2c, H1, H5 (less the deferred part, stated honestly) and X2 are delivered; each part of step 3's done check is shown by a named test, but three (the profile list, the entry-file line, the workflow's systems) had none.

## Round 2: the delta, at 5df257b

Diff: `git diff HEAD~1..HEAD`. All 13 findings FIXED. The reviewer tried to break the fixes on a throwaway kit: a linked file, a linked folder, a dangling link and a folder at a destination were each kept and nothing outside changed; a project whose own root is reached through a link still upgraded; no version with a differing file wrote no version; no version with no differing file wrote it; a kit behind the project was refused with exit 2 and nothing changed; an uncommitted kit edit and an untracked kit file were not installed. `node --test`: 399 tests, 398 pass, 0 fail, 1 skipped. No false statement in either commit message.

Two notes outside the 13, both answered after the delta, each with a test:
- A project file that is a second hard link to a file outside the project was rewritten, so the outside file changed. A file with another hard link is now kept.
- When `factory/KIT_VERSION` was itself a link, it was rightly not written, but the reason printed was the wrong one. It now says the file is a link.

Not checked by either round: the CI workflow on GitHub, which has not run; Windows and Linux; Node 20 to 23; any real project (a dry run on one, which writes nothing, was made by the author and is not part of this review).

VERDICT: CLEAR
