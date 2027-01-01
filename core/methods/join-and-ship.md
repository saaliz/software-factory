# Join and ship: from pick to removed folder

State: trial on one project since 2026-12-30, review by 2027-03-01

Tool: `factory/tools/branch.mjs` (every verb and flag is in its
header); the work tracker is `tracker.md`; the whole path around it is `one-process.md`.

`B` = `node factory/tools/branch.mjs`. "Writer" builds; "test writer" did not build; "reader" did not write; "owner" here is the merge
owner, one name, who alone joins and ships. While in pilot no hook stops a plain `git merge` or `git push`: it is a rule, not a lock. `merge.mjs`, the harness's older merge, refuses in a project that switched these commands on.

| Step | Command | Who |
|---|---|---|
| 1 Open the branch and its folder | `B open <name> --reason "<why>" --owner <id> --tests <files> --base integration [--kind --criteria --designs]` | orchestrator |
| 2 Tests written and sealed | on the test writer's own branch, then `B join` | test writer |
| 3 Tests read and approved | `node factory/tools/tracker-cli.mjs approve --item <name> --commit <sha> --approver <reader>` | reader |
| 4 Build and prove | `B ready <name> --compile <receipt>`: the receipt is `{sha, exitCode: 0}` for exactly the tip | writer |
| 5 Join the line | `B join <name> --as <owner> --read-by <reader> (--record <transcript> \| --no-record "<why>") [--read-lines]` | owner |
| 6 Run the tests on the line | the project's runner writes the test receipt `{commit, verdict, ran, newlyFailing, notRun}`; `B proof <line>` records the build, the start and the verdict, and `tracker-cli.mjs status` shows them | tester |
| 7 Ship | `B ship --as <owner> --verdict <file> --test-receipt <receipt> [--push <remote>]` | owner |
| 8 End | `B close <name>` for work that does not ship: unmerged work is bundled and its branch stays | owner |

## What each gate refuses

- `ready`: a receipt for another commit, or a failed build.
- `join`: a branch that is not ready, a file that needs a line-by-line read and had none, a conflict (aborted, no row), and **a file
  that still holds conflict markers**. The tracker's rule adds: no approval, a changed sealed file, or a test file the approved list
  does not hold. That rule only warns until `"approval": "refuse"`.
- `join`: a branch for a frozen batch, unless it is a repair (below).
- `ship`: a red line, a joined branch with no verdict of its own, or a receipt for another commit.
- A red line (`B red --cause`, `B clear --fix`) refuses every join. `B takeout <name>` rebuilds the line without one branch.
- `B status` and the light check-in show RED for uncovered line work, an over-limit batch, or overdue main with work waiting.
- `join` refuses uncovered merges. Recover them with `B record --line <line> --since <commit> --remote <remote> --as <owner>`.
- `close --remote <r>` and `ship --remote <r>` also delete the merged branch on `<r>`. `<r>` is a remote the repository has by name; a path or a URL is refused, because it could be any repository.
- Main's age limit defaults to 24 hours. Set `branches.mainMaxAgeHours` in `factory/harness.json` to change it.

**Merges made by hand** (resolving a conflict, levelling a branch): the exit code is not the whole answer. Check it **and** search
for markers (`git grep -nE "^(<{7}|>{7}|[|]{7})( |$)"`) before any push.

## A repair of a frozen batch

A batch freezes when it is full or old, and its own run can still show a fault. The frozen batch takes no ordinary join, and only the oldest batch ships, so without a repair both stand still. One command takes a repair in:

`B join <name> --as <owner> --read-by <reader> --into <the oldest, frozen batch> --repair "<why>" --evidence <the failing result> [the other flags of a join]`

- It is refused unless the batch is the oldest and frozen, no second batch is open (one cut earlier would lack the repair, also when it has been emptied), the branch was opened or adopted with `--kind fix` or `--kind test-change`, and the reason and an evidence file that is not empty are given. A kind the ledger does not hold is looked up in the tracker; where both hold one, both must be a repair.
- Every other check of a join stays. A red line refuses it too, until `B clear --fix`.
- The batch stays frozen, and keeps its age and its count. Status goes on saying that it is over its limit.
- The ledger row holds the reason, the evidence file with its SHA-256, and the number of the repair. `B signal` names the repairs.
- A batch takes three repairs, or as many as `branches.repairsPerBatch` in `factory/harness.json` says; `0` closes the route. A takeout gives none back. After that, take the faulty branch out.
- A standing line with batches of its own takes repairs with `--line <line>` and counts them on its own batch. Another line's repairs neither use up its count nor add to it.
- `ship` is unchanged: its receipt must name the new tip, so each repair costs a build and a run.
- A repair that also carries another pending item, joined or not, is refused with that item's name: it would come in under the repair's label. Make the repair without that work.
- The server lock reads the same rows and the same limit, and lets no other item into the full batch. It asks the repair's own conditions first, so a repair that fails them does not get the room of an ordinary item.

## Lock the shared repository

Run these commands from the settings checkout on the receiving host. Keep the kit code, `factory/harness.json`, the shared ledger and its sidecars on trusted storage that the hook can read. The hook also needs write access to the intent journal. Use the same ledger for the branch tool and the hook, through a shared path or `--ledger-ssh` for remote writers.

```sh
node factory/tools/branch.mjs lock install --repo <git-directory>
node factory/tools/branch.mjs lock status --repo <git-directory>
node factory/tools/branch.mjs lock remove --repo <git-directory>
```

Use the bare repository directory or a repository's `.git` directory. The installer respects `core.hooksPath` and refuses an existing `pre-receive` or `reference-transaction` hook it did not install. If there is an existing hook, arrange for both checks to run before enabling the lock. The installer leaves the other hooks alone.

Moves made inside the server repository itself never reach `pre-receive`: `git update-ref`, a commit in one of its worktrees, a `git fetch` into it. The second hook, `reference-transaction`, refuses those on the same protected names, by the same check. It accepts a push that `pre-receive` has just let through and does not judge it again. Ordinary refs are let go by the shell alone, so commits, worktrees and fetches there cost no start of the tool; `pack-refs` and `gc` start it because they touch every ref, and go on. Run `join`, `takeout` and `ship` from a clone with `--push`: run in a worktree of the locked repository, they would move the line there directly, and that is refused.

Some things no hook sees or can put right:

- `git branch -C <x> main` copies one branch over another without asking any hook, and creating a protected name by `git branch -m` is not reported either. Status shows RED when main is not where the lock last allowed it. Read what came in, then run `lock install` again to accept the present state.
- A refused `git branch -M <x> main` leaves main alone, but Git has already dropped the name `<x>` and does not put it back. The commits are still there: find the tip with `git fsck --lost-found` and make the branch again.
- `git update-ref --stdin` with a `verify` line for a protected name looks like a deletion to the hook and may be refused.
- A line pattern added after the installation holds for pushes at once, and for moves inside the server after the next `lock install`; status shows RED until then.
- `-c core.hooksPath=...`, or writing the ref files by hand, goes round both hooks.

The server's `pre-receive` hook checks the incoming refs before Git moves any of them. It covers creation, updates and deletion of `main`, the configured main branch, `integration`, `integration-next`, `integration-next-2`, names registered as lines in the ledger, and `branches.linePatterns` names or patterns such as `candidate/*`. Main branches are forward-only. Ordinary branches and tags can be pushed as usual. If a push also includes a refused protected update, Git refuses that whole push.

Use `join <item> --push <remote>`, `takeout <item> --push <remote>`, `record --line <line> --since <commit> --remote <remote> --as <owner> --push <remote>`, or `ship --push <remote>` with the usual review arguments. The tool writes a two-minute intent for each exact ref update. The receive hook consumes it once, and the tool clears unused intents after the push. A refused join, takeout or record push can leave local work and ledger rows. Inspect the refusal and use `record --push` to publish an already accounted-for line after correcting the cause. A refused ship push leaves local main in place.

An intent does not waive merge coverage, even when shipping. A newly introduced first-parent merge needs its exact commit in the ledger unless all its merged parents are already in main. The hook counts unshipped items by commit history, including history copied to a new line name. The configured second batch may inherit the frozen first batch from its published tip. The item and age limits apply only when an update adds an item that the old tip did not hold. They never hold back a ship or a close.

The lock reads which batches are open from the signal file beside the ledger (`<ledger>.signal.json`). The first `lock install` starts one. When it is missing, empty or damaged, no protected branch moves or goes, also not in an open lock window, and `lock status` is RED. To restore it, put a copy back; without a copy, write it again by hand: `{"batches": [{"branch": "<batch>", "items": ["<item>"], "frozen": false, "openedAt": "<time of its first join>"}]}`, from the ledger rows whose last state is `joined`. No lock window is needed for that, and `lock install` does not write a new one over a lost one. A file that leaves out a batch the ledger still has work in is refused for that batch.

Names are compared in small letters, the folder too: `refs/heads/Main` and `refs/HEADS/main` are main on a disk that ignores case, and are refused.

For a deliberate emergency bypass, run `node factory/tools/branch.mjs lock open --minutes <1-60> --reason "<reason>" --as <who>`. The ledger records the actor, reason and expiry. `branch.mjs status` and `supervise.mjs check` show RED until expiry. During that window the hook still requires readable settings and ledger data, keeps main forward-only, and deletes neither a permanent branch nor an open batch. Review and account for the emergency work before the next normal push.

Someone with write access to the hook file can edit or remove it. The `status` command walks the history and flags uncovered or over-limit line work once it can see the updated refs. Keep the hook, its configuration and the ledger writable only by trusted operators and branch tooling. Status checks the installed hook and shows RED if it is missing, changed, no longer executable, or no longer at Git's configured hook path. After restoring settings or importing ledger data outside the branch tool, rerun `lock install` to refresh the protected line index.

## Several standing lines

A project may keep a stable line for repairs and another for new work beside `main`:

```json
"lines": { "stable": { "follows": true }, "next": { "from": "main" } }
```

| | A line that follows main | A line with its own batches |
|---|---|---|
| Work | none of its own: repairs are opened from and joined into `integration` as always | `open <name> --line next`; the branch keeps that line, and so does a branch cut from it |
| Moves | with each ship of main, in the same push, to the same commit | by `ship --line next` only; that never moves main |
| Batches, cap, colour, red | main's | its own: `integration-<line>` and one more with `-next`, 10 items or 4 hours each. `signal` shows every line; `red` and `clear` take `--line` |
| Status | RED when it holds work main does not | judged from its own start, not from main |

The merge owner, the cap and the ready queue are one for all lines.

- **Bring main into a line:** `forward --line next --as <owner> [--push <remote>]`. It joins main's tip into the line's batch as one item, `forward/main-<commit>`, with ledger rows, so it is tested, shipped or taken out with that batch and needs a verdict at the ship. A conflict is refused with the file names and nothing changes: open a branch for the line, merge main into it, settle the files, join it. When the batch is full the item goes to the next one.
- **Nothing goes back.** A branch opened for another line, or one that holds work found only there, is refused by `join`. There is no command yet that releases a module from such a line to main.
- **Before a line can follow main,** main must hold all of it: give what is missing a branch, `adopt` it and join it like any other work. Until then a ship of main is refused.
- **Names of batches:** a line's batches are called `integration`, `integration-next`, `integration-next-2`, then `integration-next` again (`integration-<line>` and so on for another line). The first one goes along with every ship, so an open second batch never has its name.
- **What a ship moves:** main, the first batch's branch and every line that follows main, all on the server in one push and all here in one transaction. One that is missing here, or holds work of its own, refuses the ship. The ship is written down before the push. If it stops half way, join, takeout and forward refuse until the same ship is given again; that finishes branches, rows and signal, with one row for each item.
- **Work of another line** is looked for by join, record and ship, on the server and in every open batch of that line. A server that lacks the line refuses.
- **`--main`** is refused on the project's own ledger; it is for a rehearsal on a ledger of its own.
- **A `forward` that was refused** is given again as it was: it goes on with its own item while main has not moved.
- **Names:** a line whose own name, or the name of one of its batches (`integration-<line>`, `-next`, `-next-2`), is already a name of another line is refused, in other letters too.
- **A batch with a name of its own** (`--into candidate/x`) belongs to the line whose batches in the signal file hold it.
- **The lock** guards each line and its batches: a line moves forward only and by `ship` only, and its batches are counted from the line. Run `lock install` again after changing `lines`; `lock status` is RED until then. A line copied over by `git branch -C` is noticed for main only.

## Work folders

Nothing removes a work folder unless the project sets `"removeFolders": true` under `"branches"`. With it, `close` and `ship`
remove the folder of a branch that is in main, only when it is clean, holds no link, and passes the disk tool's checks where
`"diskSettings"` is named (whose own `"applyEnabled"` must be true too). The folder is walked outside the ledger's lock.
`open` makes the folder itself when `"workRoot"` is set, so a brief must not then run `git worktree add`.

## Settings

`"branches"` in `factory/harness.json` at the top of the main checkout, and nowhere else: a copy in a subfolder, in a work folder or in a folder above the repository neither switches the commands on nor sets a key, because the ledger is the repository's and every checkout shares it. The section itself switches the commands on, and an empty one will do: without it every verb refuses with exit 2 and nothing is read or written, so a kit that was only installed makes no ledger and removes no branch. A call that names its own ledger (`--ledger`, `--ledger-ssh`, `FACTORY_BRANCH_LEDGER`) is a trial and needs no section. The keys are all optional; each is described in `factory/tools/branch-settings.mjs`.
