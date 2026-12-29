# Review of `proof-and-spend` (landing 2, step 12 of the factory improvements plan)

One full review and one delta, both by the same reviewer: a read-only session on claude-opus-5-5, which did not write the branch. The builders were sessions on claude-sonnet-5-5. Method: `core/methods/review.md`, two axes, the bar of its rule 4. The requirements are K1 to K6, K9, K10 and K11 of `2026-12-07-factory-improvements-plan.md`.

## Round 1: the full review, at adcdc03

Diff: `git diff origin/master...proof-and-spend`, 31 files. Scripts run first: `node --test` 377 tests, 376 pass, 1 skipped, 0 fail; `plan.mjs --verify` on the plan prints `plan holds`. Every experiment ran in temporary folders and throwaway repositories.

Verdict: NOT CLEAR.

Standards axis, 2 must fix:
1. **Must fix.** `light/tools/seal.mjs`, `parseRed`: it split a red proof on every `::`, so a pytest node id (`tests/sealed/test_a.py::test_entry`) or pytest's own failing line made more than four parts and the proof was refused.
2. **Must fix.** `skills/builder/SKILL.md`, the description: it still listed four rungs while the table has five and the gate enforces the fourth.

Can follow, standards: three shapes of real-path line reported as missing (`**Real path**: ...`, a numbered list, a quote) and the unfilled placeholder accepted; `preflight.mjs --applied` on a folder that does not exist exits 0; in the layered order a seal with no red proof gives `next: prove`, which `prove()` then refuses (nothing is stuck: `blocked.mjs` sends it to the test writer); two commands written without their path; removing `"form": 2` from `seal.json` by hand brings the old rule back, which takes about the effort of writing a false red proof.

Spec axis, none must fix:
- K1 and K2 met. Can follow: `--from <today>` counted only today's calls, so a session running for days might never reach `--calls`.
- K3 met: every build order and every step, `--prove` and `state()` refuse a form-2 seal with no red proof; `--red` alone keeps the stamp and a green proof still counts; a reseal that changes a file drops the proofs and one that changes only the commands keeps them; a seal from before the branch is let through.
- K4 met. Can follow: the example cards miss a module-level `pytestmark` skip (the one that matters most), `@mark.skip` after an import of `mark`, some Node and xUnit forms; and raise false alarms on a docstring or string that holds a marker and on a multi-line strict expected failure.
- K5 met, apart from standards finding 2. K6 met. K9 met. K10: `core/methods/README.md` names only `--applied`; the README's status table names all five.
- Proposals: no secret, credential, email, local path or phone number in the diff.

Not checked by the reviewer: Claude Code's real resume behaviour beyond the session files it made up.

## The fix round, commits 42f6ce6 and 0eff5a3

Both must-fix findings fixed. Also taken: the unfilled placeholder is malformed (only the kit's own three placeholders, so a real last line such as `</html>` is accepted) and `**Real path**:` is read; `--applied` exits 2 on a folder with no migration; `--over` counts all the calls of a session that has a call on or after `--from`; the pytest card catches a module-level skip and `@mark.skip`; the seal command is written with its path. Not taken: the other card misses and false alarms, the layered-order point, the note on `form`.

## New ground in the delta: K11, commit fa0636b

The owner's ruling on where a full run may run arrived during round 1 (decision D8). It was built in the same landing and read whole in the delta round.

## Round 2: the delta, `git diff adcdc03..8f7ff3c`

- Finding 1 (`parseRed`): FIXED. The reviewer's pytest input seals with exit 0 and both node ids are kept whole.
- Finding 2 (the builder's description): FIXED.
- K11, run in a throwaway repository whose whole-suite command touches a marker file: with no file, or a file of comments only, the whole run starts as before; with a machine named, it is held on another machine, on a blank `FACTORY_HOST`, and where the variable is unset and this machine is not named; it starts on the named machine in another case or with a domain part; on a held proof a review may start and a release may not; `state()` agrees with `--can-start`; after a code commit the proof is stale.
- No fault from the fixes.
- Can follow, all three failing closed or harmless: a line with a trailing comment (`studio # the mac`) is read as one whole name, so the whole run is held on every machine; an IP address in the file is cut at its first dot; `blocked.mjs` lists a held item only once its review is clear.
- `node --test`: 386 tests, 385 pass, 1 skipped, 0 fail.

VERDICT: CLEAR
