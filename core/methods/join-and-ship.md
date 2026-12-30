# Join and ship: from pick to removed folder

State: trial on one project since 2026-12-30, review by 2027-03-01

Tool: `factory/tools/branch.mjs` (every verb and flag is in its
header); the work tracker is `tracker.md`; the whole path around it is `one-process.md`.

`B` = `node factory/tools/branch.mjs`. "Writer" builds; "test writer" did not build; "reader" did not write; "owner" here is the merge
owner, one name, who alone joins and ships. While in pilot no hook stops a plain `git merge` or `git push`: it is a rule, not a lock.

| Step | Command | Who |
|---|---|---|
| 1 Open the branch and its folder | `B open <name> --reason "<why>" --owner <id> --tests <files> --base integration [--kind --criteria --designs]` | orchestrator |
| 2 Tests written and sealed | on the test writer's own branch, then `B join` | test writer |
| 3 Tests read and approved | `node factory/tools/tracker-cli.mjs approve --item <name> --commit <sha> --approver <reader>` | reader |
| 4 Build and prove | `B ready <name> --compile <receipt>`: the receipt is `{sha, exitCode: 0}` for exactly the tip | writer |
| 5 Join the line | `B join <name> --as <owner> --read-by <reader> (--record <transcript> \| --no-record "<why>") [--read-lines]` | owner |
| 6 Run the tests on the line | the project's runner writes the test receipt `{commit, verdict, ran, newlyFailing, notRun}` | tester |
| 7 Ship | `B ship --as <owner> --verdict <file> --test-receipt <receipt> [--push <remote>]` | owner |
| 8 End | `B close <name>` for work that does not ship: unmerged work is bundled and its branch stays | owner |

## What each gate refuses

- `ready`: a receipt for another commit, or a failed build.
- `join`: a branch that is not ready, a file that needs a line-by-line read and had none, a conflict (aborted, no row), and **a file
  that still holds conflict markers**. The tracker's rule adds: no approval, a changed sealed file, or a test file the approved list
  does not hold. That rule only warns until `"approval": "refuse"`.
- `ship`: a red line, a joined branch with no verdict of its own, or a receipt for another commit.
- A red line (`B red --cause`, `B clear --fix`) refuses every join. `B takeout <name>` rebuilds the line without one branch.
- `B status` and the light check-in show RED for uncovered line work, an over-limit batch, or overdue main with work waiting.
- `join` refuses uncovered merges. Recover them with `B record --line <line> --since <commit> --remote <remote> --as <owner>`.
- `close --remote <r>` and `ship --remote <r>` also delete the merged branch on `<r>`. `<r>` is a remote the repository has by name; a path or a URL is refused, because it could be any repository.
- Main's age limit defaults to 24 hours. Set `branches.mainMaxAgeHours` in `factory/harness.json` to change it.

**Merges made by hand** (resolving a conflict, levelling a branch): the exit code is not the whole answer. Check it **and** search
for markers (`git grep -nE "^(<{7}|>{7}|[|]{7})( |$)"`) before any push.

## Work folders

Nothing removes a work folder unless the project sets `"removeFolders": true` under `"branches"`. With it, `close` and `ship`
remove the folder of a branch that is in main, only when it is clean, holds no link, and passes the disk tool's checks where
`"diskSettings"` is named (whose own `"applyEnabled"` must be true too). The folder is walked outside the ledger's lock.
`open` makes the folder itself when `"workRoot"` is set, so a brief must not then run `git worktree add`.

## Settings

`"branches"` in `factory/harness.json` at the top of the main checkout, and nowhere else: a copy in a subfolder, in a work folder or in a folder above the repository neither switches the commands on nor sets a key, because the ledger is the repository's and every checkout shares it. The section itself switches the commands on, and an empty one will do: without it every verb refuses with exit 2 and nothing is read or written, so a kit that was only installed makes no ledger and removes no branch. A call that names its own ledger (`--ledger`, `--ledger-ssh`, `FACTORY_BRANCH_LEDGER`) is a trial and needs no section. The keys are all optional; each is described in `factory/tools/branch-settings.mjs`.
