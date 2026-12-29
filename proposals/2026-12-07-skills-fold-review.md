# Review of `skills-fold` (landing 3, step 15 of the factory improvements plan)

One full review by a read-only session on claude-fable-5-2, which did not write the branch; the builder was a session on claude-opus-5-5. Method: `core/methods/review.md`, two axes, the bar of its rule 4. The requirement is K8 and decision D3 of `2026-12-07-factory-improvements-plan.md`. The chief rule of the branch: a move, not a rewrite.

## The self-check before the review (the orchestrator)

- The folder count prints 10.
- All 79 headings of the files that moved, recorded before the fold, are found again under `light/skills/factory/`.
- The eight scenario skills changed by 19 lines in and 19 out, in 9 files.
- `node --test`: 387 tests, 386 pass, 0 fail, 1 skipped.

## The full review, at a029a46

Diff: `git diff -M 80b520e..skills-fold`, 52 files. Scripts run first: the suite as above; the folder count 10; `plan.mjs --verify` prints `plan holds`. Installs ran in temporary folders.

1. **Nothing lost, nothing reworded: holds for all 18 moved files.** A script of the reviewer's own stripped the front matter, checked each description equals the line after "Use when:" (13 of 13 exact), then compared word by word. Seven files are identical after that; four of the five backend depth files are byte for byte the same. Every other difference is a pointer to a moved skill, `backend.md`'s five own links, or the one ruled word in `build.md`.
2. **The scenario skills: holds.** 14 lines rename a pointer; 5 change only a group word. No instruction added, no growth. The reviewer agrees with both rulings: the old group word would now be false.
3. **Pointers: all resolve.** In fresh light and harness installs, every reference path named in an installed file exists (662 and 810 pointers checked). The only misses are older ones the branch did not touch.
4. **The process map and its reader: holds.** The whole map, an item and a plan print both the skill and the reference. `--check` exits 1 on a missing reference and refuses a badly formed name. The map as it was before the fold still reads where the old skills are installed.
5. **The `factory` skill: holds.** Valid front matter, all 13 routes exist, both discovery copies match the source, the nested `backend/` folder included.
6. **Counts: true** in the README, the methods index and the plugin.
7. **Proposals:** no secret, credential or contact detail in the diff.

No must-fix finding on either axis.

Can follow:
- **Ruling 2 applied unevenly.** `references/process.md:38` ("relevant stage skill"), `release.md:14` and `slice-tickets.md:5` ("this skill") are the same class as the ruled word in `build.md` and were left as they were.
- **A bare `references/backend.md` names two files**, the `coding` skill's and the `factory` skill's. Three lines meant the `factory` skill's without saying so.
- **A project that syncs is not told to remove the old generation.** `kitcheck.mjs` reports the new references as missing in an older install and never mentions the 13 folders the kit no longer ships; running the installer again leaves them in place. Proposed check: kitcheck reports files present at the project's kit version and absent at the reference.
- **Tests:** the two failing `--check` runs are matched on their message and not on exit 1; no test gives the plan station a reference; the older-map test is at function level only.
- `light/skills/factory/SKILL.md:3` still says "orchestration, delivery or backend skills"; the next sentence corrects it.

Not checked by the reviewer: how a real host session discovers and loads nested reference files; installer variants beyond what the tests run.

## After the review

One change was made after the verdict, and it has not been read by the reviewer: the reviewer's own smallest fix for the second point above, applied word for word to three lines (`core/AGENTS.template.md:25`, `harness/templates/briefs/build.md:9`, `harness/templates/briefs/sealed-tests.md:13`), each now saying "the `factory` skill's". The install, process and package tests pass after it (30 of 30). The other points are left for a later landing.

VERDICT: CLEAR
