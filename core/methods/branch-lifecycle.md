# Branch lifecycle: every branch ends

State: proposed, not yet run, review by 2027-01-05

Read by whoever cuts a branch, and by the session that merges. `node factory/tools/orphans.mjs` lists the branches and worktrees that have no owner or no end.

THE PROBLEM IT STOPS. On the kit's second project, one day's count found 160 local branches, 68 of them not on the main branch, and 83 worktrees, 33 of them detached copies made for reviews. Nothing said which branch belonged to which work item or session, or when it should end. A clean-up of worktrees then deleted ignored journals that a running test stack still needed.

## Every branch is registered

Cutting a branch also writes one line to `factory/branches.json`:

```json
{ "work/05-cited-answer": { "item": "work/05-cited-answer", "session": "<who works on it>", "opened": "2026-11-24", "worktree": "<its worktree path, if any>" } }
```

The key is the branch name. A worktree cut for the branch is recorded with it: whoever creates a worktree owns it and removes it. A branch for a process change names its decision instead of an item. A review gets a detached copy in a scratch folder, which is removed when the review ends, never left beside the project.

## Every branch ends in one of three ways

| End | When | Done by |
|---|---|---|
| Merged | its item is clear and released | the session that merges; then the branch is deleted |
| Closed | it was replaced, abandoned or redone elsewhere | the owner approves; the reason goes in the ledger as `"closed": "<reason>"`; the branch is deleted |
| Archived | its work may be wanted later | a tag `archive/<branch>` is made, then the branch is deleted |

Deleting a branch or a worktree is the owner's word unless it is merged. Listing deletes nothing; `--remove` (below) removes one worktree, only after its checks.

## Removing a worktree: when, and by whom

| Worktree | Removed when | By |
|---|---|---|
| A review's detached copy | the review ends | the review runner, at once |
| A work item's or a batch's worktree | its branch has ended (merged, closed or archived) | whoever created it: the orchestrator for slot worktrees, in its follow-up after a merge; a session for its own |
| A worktree whose branch has unmerged work | never by an agent alone | the owner first ends the branch (close or archive), then its creator removes it |

Nobody removes a worktree they did not create: several sessions share one machine, and a sweep by one has deleted another's live files.

Remove with `node factory/tools/orphans.mjs --remove <worktree>` (add `--dry-run` to see first). It refuses unless every check holds:
1. its branch has ended: merged into main, closed in the ledger, or archived by an `archive/<branch>` tag that holds its tip; or it is a detached review copy;
2. no process runs inside it (a working directory or a command line there);
3. no container mounts a path inside it (on a machine without docker, pass `--no-docker`: it then says containers were not checked; without the flag a missing docker command refuses);

It never removes the main checkout, a symbolic link, or a worktree whose ledger entry has `"protected": "<why>"` (integration, merge and mirror checkouts). It first copies the ignored and untracked files that are not build output to `.local/archive/worktrees/<date>-<name>/` and reads the copy back, checks for processes and containers once more, then lists and reads again (refusing if anything appeared or changed); then it removes the worktree, keeps the branch, and notes it in the ledger. Removing worktrees after landing is worth it: on the second project each held about 18 GB of build output, and one clean-up freed about 200 GB.

## Shared ledgers and state files

Any shared ledger or state file that more than one writer updates (the branch ledger above, a round count, a signal or state record) is changed only under an exclusive lock:

- the writer creates `<file>.lock` with exclusive create (it fails if the lock exists), reads the file again inside the lock, changes it, and removes the lock;
- a writer that finds the lock waits and retries up to a timeout, then stops with an error that names the lock; it never writes without it;
- a lock older than the stale limit belongs to a crashed writer and is taken over, so one crash never blocks the line;
- the file is written to a temp file beside it and renamed over it, so a crash never leaves half a file. Signal and state files are written this way too.

`factory/tools/lockfile.mjs` is the one implementation (`withLock`, `writeAtomic`); `orphans.mjs` (the ledger) and `verify.mjs` (the round count) use it. A tool that adds another shared file uses it too, never its own copy.

## What the script flags

`orphans.mjs` reads git and the ledger, and prints one line per problem with a suggested end:

- **unregistered**: a branch not in the ledger;
- **released, not merged**: its item's `## Release` is filled, but the branch is not on the main branch;
- **merged, not deleted**: on the main branch, still a branch;
- **idle**: no commit in `--idle` days (default 3), not merged;
- **no item**: the ledger names an item folder that does not exist;
- **worktree prunable** or **worktree detached**: a worktree git can prune, or a detached copy left behind.

Run it at the start of every orchestrator day and before a release. A release has none of its own branches on the list.

Check: every branch is registered when it is cut; every listed branch gets an end the same day or an owner question; no worktree is removed before its ignored files are archived.
