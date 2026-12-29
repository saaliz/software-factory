---
name: review
description: How independent reviews work in this factory - always on a model other than the author's, after the scripts have run, with a fixed scope and a stated bar, one full review then delta-only rounds. Use whenever you request, write the brief for, perform or act on a review of code, tests, a contract, a ticket set, a document or a merge request.
---

# Review

A review is for meaning. Scripts check facts first, and the review reads what scripts cannot judge. Two lessons shaped this skill. Thirteen rounds on one set of tickets came from briefs that sent each round into new ground. And test batches passed a review by the same model that wrote them, then failed on another model.

## Who reviews

- **A model other than the author's**, for every review: builder, test writer and reviewer are three roles, and the reviewer never shares a model with the one it reviews. Where there is another vendor, use it.
- **The same reviewer model for every round of one change**, so later rounds check the fixes, not a new opinion.

## The brief

1. Run the mechanical checks first (build, tests, linters, the gate, the requirements and evidence checks). The review is for meaning only.
2. **One full review at the end of the work**, with its scope fixed in the brief: the riskiest files or items by name, every waiver, and the checks' stated blind spots.
3. **The decisions in scope**: paste the output of `node factory/tools/decisions.mjs --paths <the changed files>`, and ask whether the change keeps each one. `--check` already caught the mechanical breaches, so the reviewer judges only what a pattern cannot.
4. **Always include**: nothing marks itself accepted or verified; no sealed test, applied migration or accepted decision was edited; access is never granted by membership or role; for tests, each counterfactual changes one real input and the outcome flips.
5. **State the bar**: must-fix only if a statement is false, a rule is broken, or it would be built wrong. Wording and improvements can follow.
6. **No "anything else" question.** Name exactly what to check, where and why: focused, not short. There is no word limit.
7. **Every later round is delta-only**: review only the diff since the reviewed commit, and say fixed or not fixed for each listed finding.
8. **A docs or process branch gets one full review and one delta, then the owner.** Run reviews through `run-agent.mjs --review-of <branch>`: `reviewcap.mjs` classifies the branch from `factory/review-cap.json` (docs only when every path is a `.md` or `.txt` file under a docs root, is not executable, and is not a contract, schema, `.yml` or `.yaml` contract, ADR, migration, access path, hook, settings file or `review-cap.json`; the kit's protected list always applies, and the config is read from the base ref, not the branch under review) and refuses a third round on a docs branch with exit 4. Only the owner's recorded words lift it: `--owner-override <record>`. A code branch is never capped here.

The `factory` skill's `references/review.md` holds the steps for a work item; `factory/methods/review.md` holds the method.

## Acting on the verdict

| Verdict | Next |
|---|---|
| Clear | Go on: land, release or ask the owner |
| Not clear, findings in the work | Back to the author, naming only those findings; then a delta re-review |
| A finding that needs a decision no source makes | The council skill, then the owner; never let the author guess |

Quote the reviewer's evidence, not your summary, when you report. Every merge request names its review file and verdict, however small the change.

## Reading by packs

For a version that holds many joined branches with no recorded reading. A reading is never recorded that did not take place.

1. **List what is unread.** The files of the net difference between the main branch and the version that nobody but their writer has read, one per line. Then `node factory/tools/readpacks.mjs <base> <head> --read <that list of files already read> --out <folder>` cuts the rest into packs by kind (server, web, tests, migrations, tooling), about 4,500 changed lines each; every unread file is in exactly one. The kinds are path patterns in `factory/line.json` (`reading.kinds`).
2. **One reader a pack,** who wrote none of it; another model or machine is best. Each answers `FILES READ WHOLE: <n> of <n>`, `VERDICT: PASS` or `FAIL`, then findings as `MUST | file:line | what happens | smallest repair` or `SHOULD | ...`, saved in the pack's report file (`<pack>.md` in the same folder).
3. **MUST** is rights, privacy, safety, money or a main path: repaired before the main branch moves. **SHOULD** goes on a list with owners for after.
4. **A repair gets its own second reader.** A second round reads only the new commit.
5. `readpacks.mjs --check --out <folder>` names the packs with no complete report. Until it names none, the version is not read.
6. **A merge changed by hand** is read with `git show --remerge-diff <merge>`.

## Data and tests in a review (7 Dec 2026)

- **Data part:** a design or plan whose data part has no data coordinator answer is sent back (`factory/methods/data-coordinator.md`).
- **Migrations:** a change that edits an applied migration, removes or tightens schema in one step, or adds what another lane already adds is a must-fix.
- **Test edits:** a change that edits a sealed test without an approval record is a must-fix. So is a builder's change under `Mirror/`.
