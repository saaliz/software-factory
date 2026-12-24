# Machine capacity: the laptop is the limit

State: trial on one project since 2026-11-25, review by 2027-01-05

Trial review, 24 December 2026: Heavy-job slots kept builds and test runs from piling up, and a compile took one of the two heavy slots. They did not cover a builder's own build or test commands, a job waited on the single CI slot, and a disk that filled to the edge was found only when someone cleared superseded build output by hand, which is why the Disk section was added. Watch: jobs that bypass the slot script, and free disk beside memory.

For the orchestrator, before adding a lane or a vendor lane, and whenever the machine is slow. With several lanes on one computer the binding limit is the machine, not the tokens. Source: the first project's trial, 25–26 November 2026: four lanes at once left the computer at 99% CPU and about 0.2 GB of free memory, and one subagent's walk retry loop held a walk environment for about 50 minutes and left the main branch red. `throughput.md` measures the ceiling; this method keeps work under it.

## The rules

1. **Heavy-job slots.** At most a fixed number of heavy jobs (the number is in the project profile) (a build, a test run, a CI run) at once, each a lock file a slot script hands out in queue order. Every heavy command takes a slot.
2. **A cap for each lane.** No lane holds more than a set share of the slots at once (two of three in the trial). **A new vendor lane gets one**, so it replaces a lane's load and never adds one. A lane at its cap keeps its place in the queue while another lane's job passes it. A job's lane comes from an explicit `--lane` flag first and its label's first word second, so a mislabelled job does not count against a retired lane.
3. **A free-RAM floor, for lane jobs only.** No lane's heavy job starts while free memory is under a floor (1.5 GB in the trial; a council had proposed 2 GB; set yours from your machine, with an override and 0 turning it off). CPU cannot be gated this way: the load average reads 0 on Windows. **The orchestrator's own walks and merges are exempt.** A floor that held them back could leave the main branch stuck red, with the only job that can repair it refused.
4. **Build servers ended after each job.** Run builds without reused server nodes (for MSBuild, `MSBUILDDISABLENODEREUSE=1`), and end the whole process tree of a job that stalls or runs over. A build server that outlives its job keeps memory the next job needs.
5. **Background indexers in a low-priority slot.** A code-graph refresh or any indexer takes a heavy slot at low priority and never runs while a walk runs.
6. **Idle sessions archived.** A session that has finished its step is archived, not left open; each open session holds memory.
7. **Run each walk once.** A brief for a subagent says: run the walk once, read the result, report if the environment is busy. No retry loop.

## Disk

A full disk is noticed only when a job is refused. `node factory/tools/disk.mjs` measures it and, only when the project turns it on, removes what a build can make again. Nothing happens in a project with no `disk` part in `factory/harness.json`.

- `report`: free space, the size of each class, the growth since the last report (one line appended to `<stateDir>/report.jsonl`) and the days until the floor. It goes in the daily report.
- `clean`: the list of what the rules would remove, oldest first, with size and reason. It shows only.
- `gate --need <GB>`: exit 0 when floor + need is free. Otherwise exit 1 and the five largest removable items. The slot script asks it after a job holds its slots (`slots.mjs --need-gb <GB>`, else `disk.needGb`); a refusal exits 3 and the job does not start.
- `clean --apply`, and `gate` cleaning before it refuses: **off** until the project says `"applyEnabled": true`. While off, `--apply` refuses and says why, and `gate` only lists. Show first: run the lists for a week and have a person read them before turning it on. One wrong removal turns it off again until the cause is repaired.
- `release <worktree> [--apply]`: one finished work folder. The merge step calls it for the merged branch's folder.

| Class | Rule |
|---|---|
| `worktree` | Build output named in `buildOutput`, in a work folder that is not among the `keepNewest` newest, untouched for `keepDays`, not in use, with its commit on a branch of the shared repository, holding no file git tracks. A whole finished work folder is removed only through `orphans.mjs --remove`, after its own checks and after the commit is known to be stored |
| `cache` | Listed from the oldest entry once the folder is over `maxGb`; never removed by `--apply` (a build may need the network after it) |
| `evidence` | Measured, never listed, never removed |

In use means a process names the folder, a container mounts it, or a slot lock or ticket names it; a check that cannot run counts as in use (set `"noDocker": true` where there is no container engine). A link or junction is never followed, and an item that is one or holds one is refused. Removal stays inside the named roots; a folder in no root is never touched; an unknown class is an error. A database, dump, mail or protected path is refused. One lock (`<stateDir>/disk.lock`) keeps two sessions from cleaning at once, and every removal leaves a line in `<stateDir>/receipts.jsonl`: path, size, commit, rule, time.

```json
"disk": {
  "floorGb": 25, "targetGb": 40, "needGb": 5, "applyEnabled": false, "noDocker": false,
  "roots": [
    { "path": "<work folders>", "class": "worktree", "buildOutput": ["bin", "obj", "dist"], "keepNewest": 2, "keepDays": 1 },
    { "path": "<package cache>", "class": "cache", "maxGb": 5 },
    { "path": "<results>", "class": "evidence" }
  ],
  "protected": ["<path or name pattern>"]
}
```

Paths are relative to the project's top folder. `stateDir` (default `.local/factory/disk`) holds the log, the receipts and the lock. Free space is read on the volume of the first root. `targetGb` is recorded for the report; no command reads it yet. Not built: removal of ended containers (the `containers` part of the first proposal), and the end-of-session clean-up.

## Limits to know

- The floor reads memory when a job starts, not through its run, so a job of several hours can outgrow it.
- Memory outside the slots is not counted: the vendor's own agent, build servers that escaped, containers.
- A job with no lane in its flag or label is charged to no lane. Read the slot script's log before trusting a lane's load.

Check: the slot script's status shows no lane over its cap, and free memory above the floor while lane jobs run; with a `disk` setting, `node factory/tools/disk.mjs report` shows free space above the floor.
