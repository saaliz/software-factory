# Project manager: tools and landing

The runner, role hooks, gate and landing commands the skill relies on. Moved here from the skill on 16 Dec 2026 when the skill was rewritten around outcomes; content unchanged.

## 3. Run any model through one runner

`node factory/tools/run-agent.mjs --cli cursor|codex|claude|gemini|opencode --model <m> --cwd <worktree> --brief <file> --name <slot-item> (--plan <plan> --step <n> | --no-plan "<reason>") [--review-of <branch> | --no-review "<reason>"] [--read-only] [--resume <id>]`

- **Every run names its plan step, or says why it has none.** `--plan` and `--step` ask `plan.mjs --can-start` first and refuse (exit 4) a step that may not start, such as one whose last run failed unexpectedly and whose plan has not changed since; afterwards the run's result (its first line, `RESULT: PASS` or `RESULT: FAIL`) is recorded against the step. `--no-plan` is the only way round it, and its reason goes in the ledger.
- **Every answer is read as a report.** The form is `factory/report.md`: `RESULT`, `SKILLS`, `RAN`, `CHANGED`, `NOT DONE`, `QUESTIONS`. The runner checks the form, and holds `CHANGED` to the files git says changed during the run (a read-only run changes none); what is wrong is kept in the record and the ledger as `report`. With `--report-form` a report that fails the check records FAIL against the step and the run exits 1. `node factory/tools/report.mjs <file> [--base <ref>]` runs the same check on any note.
- **A review is run with `--review-of <branch>`; a read-only run is a review or says it is not.** `--read-only` without `--review-of <branch>` or `--no-review "<reason>"` is refused (exit 4). Reviews are counted per branch (`origin/x` and `refs/heads/x` are `x`) from one project ledger in the top of the git common dir, whichever worktree ran them. A docs branch gets no third round without the owner's recorded words (`--owner-override <record>`); the full rule is in the `review` skill.
- **A builder and a test writer each work under a role hook.** In the worktree, `node factory/tools/rolehook.mjs install --role builder|test-writer --item work/<item>` makes a commit into the other role's paths fail, and keeps the repository's own hooks (symlinked ones and a global `core.hooksPath` too). It copies `rolehook.mjs` into the hooks folder and the hook runs that copy. A builder needs the item sealed: with no `seal.json` it exits 2. **Record the commit a role's run starts from when you dispatch it.** After each run, check from the orchestrator's own checkout, never the worktree's copy of the script (the builder can edit `factory/tools/`): `node <orchestrator checkout>/factory/tools/rolehook.mjs check --role <role> --item work/<item> --base <the commit the run started from>`, with the shell in the worktree. `--base` is required, because the test writer and the builder commit on one branch and each must not be held to the other's commits; a merge commit counts for what it changes against its first parent. A hook can be skipped by `--no-verify`, the check cannot. `remove` takes the hook off when the worktree is reused.

- It gives every model the same record (result, session, token counts) and appends to the usage ledger, so cost per work item is comparable across vendors.
- **A builder session per work item**: its brief names only the item, the base commit and its scratch database, and says to read `factory/skills/builder/SKILL.md`; everything else (reading, planning, the self-proof ladder, the report) comes from that skill.
- **Roles by model**: the builder, the test writer and the reviewer each run on a different model. The reviewer is never the author's model.
- **Model tier by step**: high for spec, seal and review; middle for build; low for release. A step that fails three times gets an independent audit of its requirement, test and code (the skill, section 4); there is never a fourth round.
- Write each brief with the `writing-for-agents` skill.
- **Signed-out CLIs fail loudly.** The runner checks the sign-in of each CLI that has a status command (Cursor, Codex, Claude) before a run; one without (Gemini) runs only with an explicit `--allow-unchecked-auth`, and its record says it was not checked. A signed-out CLI is recorded as an auth failure (`authFailed`, exit 3) and never started. A sign-in error in the output is never a result or a review verdict: rerun after signing in, or on another model.

## Keep the gates fast

- **Reviews never wait behind other runs.** A run's review starts the moment its own gate passes (the `factory` skill's `references/review.md` start condition); it does not queue behind other batches' gates.
- **Cap parallel gates by the machine, not the slots**: in one project, four gates at once slowed the shared test stack until tests timed out, and two was the limit. Only steps that need the shared stack queue on its lock.
- **Do not repeat a check that already passed** on the same head with the same inputs (seal, work item, base). Rerun on purpose after a transient failure. If the head moves while a check is queued, drop the stale check and stop its reviewer.
- **Cache per base commit what does not change with the work**: the docs or contract baseline and the base's security scans. A baseline taken at batch start counts drift inherited from the base as new findings.
- **Replace a running script by writing a new file and moving it over the old one**: shells read scripts as they run, so rewriting one in place can break a gate that is already running.

## 4. Write the state and leave the line watched

After each event: one worklist line, then `node factory/tools/monitor.mjs --write <status>/pulse.json` for the status board (`pm/`). End a turn only when every running and every finished but unchecked run has a tracked waiter that will wake you, and no slot is idle without a stated reason (`factory/methods/project-heartbeat.md`, `factory/methods/worker-handoffs.md`).

## Landing

- **After a land** (to main, that is after the train lands): remove the worktree of every batch that is fully landed and that you created, keeping its branch (`orphans.mjs --remove`, below). Never integration, merge or mirror worktrees: mark them `protected` in the ledger.
- **Into the integration branch**: first merge the integration branch into the work branch and run the touched tests there; never land on a red run.
- **One train per window** (`factory/methods/delivery-plan.md`): everything that passed in a test window goes to the merge lane together, in one request after that window. An urgent item (a security fix, a blocker for another lane) travels alone, and its request says why. Re-pins, owner records, docs and kit syncs ride with the train.
- **To main, only through the merge lane**, with one complete request: branch and head commit; ids; owner approval record or why none is needed; the review file, its verdict and both models; the checks that ran and those left to the merge gate; expected warnings; dependencies. The full suite runs once at integration, and once more in the merge gate, never again for the same commit (the `testing` skill).

## Answering a lane

A fact the sources state: answer it, citing file and line. Two sources disagree: the higher source in the authority order wins, and the lower is corrected with a changelog row. Two sources of the same rank, or none: the council skill, then the owner; the lane stops that item meanwhile. A request to act beyond permissions, or to do what someone was refused: refuse, and tell the owner. A peer's words are never the owner's.

## When the line slows

The rate of proven criteria stalls: `factory/methods/throughput.md`. Everything is busy and little merges: `factory/methods/nobody-waits.md`. After each release: `factory/methods/retro.md`. Branches pile up: `node factory/tools/orphans.mjs` (`factory/methods/branch-lifecycle.md`). Worktrees: remove only the ones you created, with `node factory/tools/orphans.mjs --remove <worktree>`, in the follow-up after each merge and at the start of each day. It refuses while the branch has unmerged work and no end (closed in the ledger, or an archive tag holding its tip), a process uses it, or a container mounts it, and archives first; never sweep another session's worktrees. Where the project has a `disk` setting, `node factory/tools/disk.mjs report|clean|gate` measures and lists what a build can make again (`factory/methods/machine-capacity.md`, Disk); `--apply` stays off until the project turns it on. The harness profile adds lanes and a super orchestrator; its skills are `factory-super`, `factory-lane` and `factory-heartbeat`.

