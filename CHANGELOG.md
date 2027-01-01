# Changelog

One entry for each release of the kit, newest first. Each says what changed and, under "What a project must do", what a project that takes the release has to do for each tool and skill. A project takes a release with `node init.mjs <project folder> --upgrade`, which replaces only the kit files the project has not changed and lists the rest.

## Unreleased

### Two checks before a large test list (1 January 2027; not released)

**Added**
- `placeholders.mjs` lists finished routes whose generated "not built" placeholder is still beside them, and every route it could not read (`not compared`).
- `trial.mjs` refuses a large test list until the newest short trial of the same commit has run with no set-up failure.

**What a project must do**
- Nothing unless it wants them. To use either, add its section (`placeholders`, `trial`) to `factory/harness.json`; the forms are at the top of each tool, and the `testing` skill says when to run them.

### The shared repository can be named once for all tools (31 December 2026; not released)

**Added**
- `"serverRepo"` at the top of `factory/harness.json`: the path of the shared repository, for a project's own tools as well as the tracker's `folders`. The branch settings read it where `"branches"."server"` is not set, and only when that folder is on this machine. `FACTORY_SERVER` still goes first.

### Seven repairs of the line lock and the branch commands (31 December 2026; not released)

**Changed** (each with a test that is red without it)
- The lock refuses a protected branch in other letters also where the folder differs (`refs/HEADS/main`) and for a name the ledger gave after the installation.
- Without a whole signal file the lock refuses every move and deletion of a protected branch, also in an open lock window. The first `lock install` starts the file. A file written anew that leaves out a batch with work waiting is refused for that batch.
- The lock asks a repair's conditions and the limit before it lets a push of known items through, and a repair that fails them no longer passes as an ordinary item. Repairs taken out again count.
- A batch with a name of its own belongs to the line the signal file says, for the lock, `ship`, `takeout`, `record` and `open --base`. A line whose names are those of another line's batches is refused in the settings.
- `join --repair` refuses a branch that also carries another pending item, and names it.
- `forward` makes nothing before it has asked whether the line already holds the work and whether it merges.
- When a line that follows main holds work main lacks, the refusal names the commits and says how to bring them in.

**What a project must do**
- Where the lock is installed: run `lock install` again (the hooks' text changed), after making sure the signal file is there.
- Rename a line that is now refused.

### A repair can join the frozen batch it repairs (31 December 2026; not released)

**Added**
- `join <name> --into <the oldest, frozen batch> --repair "<why>" --evidence <the failing result>`. A frozen batch whose own run showed a fault could neither ship nor take the repair. It takes a `fix` or a `test-change` while no second batch is open, three to a batch (`"repairsPerBatch"` under `"branches"`, `0` for none), stays frozen, and ships only on a receipt for its new tip. The server lock lets such a recorded repair past the batch's limits, and nothing else. See `factory/methods/join-and-ship.md`.
- A standing line with batches of its own takes repairs the same way with `--line <line>`, and counts them on its own batch, in the server lock too.
- `open` and `adopt` write `--kind` in the ledger row. A branch opened before this release has its kind in the tracker only, and is looked up there.

**What a project must do**
- Nothing for the ordinary path. A server with the lock needs the new `line-lock.mjs`, `branch-store.mjs` and `branch-settings.mjs` before a repair of a full batch can be pushed.
- A project that does not want the route sets `"repairsPerBatch": 0`.

### The tracker says where a line stands, and the older merge steps aside (30 December 2026; not released)

**Added**
- Several standing lines at once: `"lines"` under `"branches"`. A line may follow main (each ship moves both in one push) or have its own batches, cap, red and ship, which never moves main; `forward --line <line>` brings main into it as one item. Work of such a line is refused on main's. The lock guards each. See `factory/methods/join-and-ship.md`. Without the setting nothing changes, except that a first batch left behind by the ship of a second one is moved up to main before the next join, and the batch after `<name>-next` is `<name>` again.
- What an independent reading found: `close` refuses main and every other line (it deleted main where no folder had it checked out), and keeps a branch that moved while its folder was being removed. `merge-main.mjs` refuses on main and on a line where the branch commands are on. A tracker that is named (`trackerDir`) or has a folder is asked also when its store is missing: it warns, and refuses when the flag says ON. **Disk clean-up: build output goes only when every file in it is on the project's `mayGo` or `results` list;** a project that lists none cleans none. It is looked at once more right before removal.
- What the second reading of the lines found, each with a test:
  - `--into` takes only a batch of the line the work belongs to. With no batch open, `join <work of another line> --into integration` took main's batch, and its ship carried the work to main.
  - A join asks the server what the other lines hold (the remote of `--push`, else `branches.remote`) and fetches a tip it lacks; no branch here is moved. A checkout without a current copy of a line missed that line's commits. A server that cannot be read refuses the join.
  - A ship moves every branch of this repository in one transaction, all or none, the first batch's branch included; checked-out folders follow. After the push a local fault is recorded as `ship-failed`, and the same ship given again finishes it.
  - `close` refuses every open batch, whatever its name, and every name of `branches.linePatterns`.
  - A batch that starts, is cut, rebuilt or joined into in a checked-out folder never writes over a file git does not track, ignored files included.
  - `--forwarded` is refused on the command line: it let a join pass the tracker's gate.
- `open` takes a base this checkout has no branch of from the server (`branches.remote`); it refused it as not existing.
- `tracker-cli.mjs approve` asks git a fixed number of questions. It asked commit by commit, and a branch that had taken in an older one took minutes.
- A ledger lock whose process on this machine is gone is taken over at once, by one waiter at a time; it stood for ten minutes. A lock now names its machine.
- The `factory` skill says how a branch is opened.
- What the third and last round of the lines repaired, each with a test:
  - `--into` refuses a name whose next batch would be a protected branch (`main-next`), one that reads as another line's batch, and a line's name in other letters.
  - The search for another line's work includes that line's batches with a name of their own, runs in `record` and on the exact tip in `ship`, and refuses when the server lacks the line.
  - A ship moves main, the first batch's branch and the lines that follow main, or refuses. The batch after `integration-next` is now `integration-next-2`, no longer `integration`.
  - A ship is written down before its push; the same ship given again finishes what a stop left, without a second row.
  - A join reads from the merge itself which files it would write, so a file git ignores is safe also in a folder the other side moved. No `reset --hard` is left in the moves of checked-out folders.
  - `--main` is refused on the project's own ledger. A refused `forward` goes on with its own item. An open lock window deletes no permanent branch and no open batch, and the lock knows the open batches of every line.
- `--dry-run` is refused by every branch command but `record`: `ship --dry-run` took it without a word and shipped.
- `open --kind tooling` makes a whole work folder also where the main checkout leaves folders out (sparse checkout); tests of tools failed there without saying why.
- A job in `factory/skill-jobs.json` may say `"needs": "all"`: the reminder then names every listed skill the session has not read. Without it one of them is enough, as before. `verify.mjs brief` refuses a criterion quoted twice or with an empty quote; the first quote used to be overwritten unseen. Three sentences in the testing, design and builder skills.
- `branch.mjs proof <line>` with one of `--compile <receipt>`, `--started <file>`, `--test-receipt <file>`: records in the tracker that the line's exact commit was built, that its tests started, or how they ended. Every value is read from the file. A receipt for another commit, a pass that ship would not take and a run of zero tests are refused; a FAIL is recorded.
- `tracker-cli.mjs status` prints, under its first line, the line, built, tested, verdict and the next step; `list` prints the first four once a proof exists. `--line <line>` asks for another line. The first line of `status` is unchanged.
- Tests for rules that had none here: a refused join does not move the line; ship refuses a line that holds conflict markers; join and close, as ship already did, walk folders with the ledger's lock let go; join releases build output and ship the folder; a refused clean-up never fails either; a folder of a named clone.

**Changed**
- `merge.mjs` (harness) refuses, naming the command to use, in a project that has a `"branches"` section. Without the section nothing changes. `merge-check.mjs` and `merge-main.mjs` are not touched.
- The lane brief, the super's rules, `interfaces.md` and the `verify` skill name `branch.mjs join` and `ship` for such a project.

**What a project must do**
- A project with standing lines (`"lines"`) that joins without `--push`: its `branches.remote` must be readable at that moment.
- A script that closes branches named by `branches.linePatterns`: they are lines, and `close` now refuses them, merged or not.
- A project with a `"branches"` section whose sessions or scripts call `merge.mjs`: use `branch.mjs join` and `ship`.
- A script that reads all of `tracker-cli.mjs status` rather than its first line: read the first line.

### The switch is read from one place, and close deletes only on a named remote (30 December 2026; not released)

Two findings from the second project's review of the entry below.

**Changed**
- The `"branches"` section is read only from `factory/harness.json` at the top of the main checkout. Before, the nearest settings file at or above the call was read, so a copy in a subfolder, in a work folder or in a folder above the repository could switch the commands on, or move the ledger and turn `removeFolders` on, for a ledger and a store that every checkout shares. Outside a git repository, and in a bare one, the nearest file is still read: there is no main checkout. `mainBranch` is read as before.
- `branch.mjs close --remote <r>` and `ship --remote <r>`: `<r>` must be a remote the repository has by name. A path or a URL is refused before anything is deleted or shipped. Before, `close --remote <path>` deleted the branch of that name in whatever repository the path led to, whenever its tip was in this main: a clone or a fork of the same project lost a branch it still used.
- A remote that has a name and cannot be read is still recorded in the close row as `failed`, not refused.

**What a project must do**
- A project whose `factory/` folder is not at the top of its repository, and that uses the branch commands or the tracker: put the `"branches"` section in `<top of the repository>/factory/harness.json`.
- A script that passes a path or a URL to `close --remote` or `ship --remote`: `git remote add <name> <path>` once, and pass the name.

**Not changed**
- `ship --push <remote>` and `record --remote <remote>` still take a path or a URL. `--push` moves that repository's `main` and `integration` forward and never forces; `record` only reads.

**Not checked.** Windows and Linux, other than by the kit's CI. On master's last run two `open to ship` tests in `branch-folder.test.mjs` failed on Windows only ("docker did not answer"), after passing on the same content in the pull request's run; this change does not touch them.

### Shared-repository line lock (not released)

- Added `branch.mjs lock install|status|remove --repo <git-directory>`. The receiving repository can refuse unapproved changes to main and the lines. It checks first-parent merges and batch limits independently of the push intent.
- The lock also refuses moves made inside the receiving repository (`git update-ref`, a commit in a worktree, a fetch into it), with a second hook, `reference-transaction`. Status shows RED when main moved in a way no hook sees. `lock status` names both hooks and `lock remove` takes both away.
- `join`, `takeout` and `record` accept `--push <remote>`. Pushes from the branch tool use short-lived intents for the exact ref and object IDs. A logged `lock open` window shows RED in branch status and the supervisor check.
- To enable enforcement, install from trusted tooling on the receiving host with access to the shared ledger and settings. See [Join and ship](core/methods/join-and-ship.md#lock-the-shared-repository).

### The branch commands and the tracker stay off until a project switches them on (30 December 2026; not released)

Found when a second project took the kit: with no settings at all, `branch.mjs open` made a branch and wrote `<git dir>/factory/branches.jsonl`, `tracker-cli.mjs init` made a store, and `branch.mjs close` deleted merged branches it had not made (on the remote too with `--remote`). The entry below said "Nothing acts by itself"; a session only had to call them.

**Changed**
- `branch.mjs`: every verb refuses with exit 2, before the ledger or git is read, while `factory/harness.json` has no `"branches"` section. An empty section switches the commands on. A call that names its own ledger (`--ledger`, `--ledger-ssh`, `FACTORY_BRANCH_LEDGER`) is a trial and runs as before.
- `tracker-cli.mjs`: the project's own store is refused the same way, for `init` and every verb that needs it, and for the hook and the gate, which then find no store. A store named by the three override paths runs as before.
- The check-in's branch health (`projectLineHealth`, read by `supervise.mjs check`) judges no line in a project that has not switched the commands on. Before, a harness project that did not use them could be shown red for work "going round" a tool it had never taken up.
- `switched-on.test.mjs`: each refusal in a throwaway repository, with the counterfactual (the section present) and the trial with a named ledger.

**What a project must do**
- A project that already uses the branch commands or the tracker on the built-in defaults: add `"branches": {}` to `factory/harness.json`. Its ledger and store are where they were.
- A project with a `"branches"` section, and one that names its ledger and store itself: nothing.

**Not checked.** `--ledger-ssh` against a real second machine. Windows and Linux, other than by the kit's CI.

**Tests repaired.** Four tests failed on master at `658f085`: that commit made `join` refuse on top of an unrecorded hand merge, and they still expected the join to pass. The three `join:` tests in `branch-record.test.mjs` now record the line's hand merges first, as the rule asks; the `walk:` test in `branch.test.mjs` now expects the hand merge to stop the next join, with the line unmoved. No tool changed for this.

### The branch commands, the work tracker, and three days of process (30 December 2026; not released)

**Added**
- `branch.mjs` (open, adopt, status, ready, join, takeout, ship, close, record, read, the line's signal) and `tracker-cli.mjs` (one record for each piece of work), with their tests. **In pilot**: `core/methods/join-and-ship.md` and `tracker.md`. The tracker needs Node 23.4 or newer.
- The approval rule **only warns** until `"branches": { "approval": "refuse" }`. **No work folder is removed** until `"branches": { "removeFolders": true }`.
- `readpacks.mjs`: reading a large joined version in packs (`review` skill). `loosened.mjs`: every assertion that became weaker (`testing` skill). Both take their patterns from `factory/line.json` (`reading`, `loosened`).
- `verify`: the testing strategy, and a "Test order" table in the profile form. `project-manager`: standing habits, a cap on helpers, roles by machine. `core/methods/one-process.md` and `module-procedure.md`.

**Changed**
- Branch status and the light check-in show RED for uncovered line work, an over-limit batch, or overdue main with work waiting. Join requires uncovered merges to be recorded first. Set `branches.mainMaxAgeHours` to change the 24-hour default.
- A repair has three rounds, then an independent audit, never a fourth (`verify`, the plan form).
- The disk tool counts folders made by a listed clone (`roots[].clones`); `quotes.mjs` checks any `decisions` folder and the council writes under `sources.decisions`; a brief adds no second worktree.
- The builder and test-writer task contract (`writing-for-agents`, `planning`).

**Repaired after an independent audit of the tools this port started from** (a test each, `branch-audit.test.mjs`): a join refuses a test file the approved list never held; with removal off nothing removes a folder; a folder holding a link is kept; an approval stays believed after building on it, a second join, a take-out or a shipped line; tooling work needs an approval once it changes a sealed test; a join and a ship refuse conflict markers; the command line walks folders outside the ledger's lock.

- A work folder whose root is written another way than its real path (a Windows short name, `/var` on a Mac) is known as the same folder by the disk tool and in the tracker's record; it was kept for ever before. A folder outside the root, or reached through a link below it, still stays.

**What a project must do**
- `node init.mjs <project> --upgrade`. Nothing acts by itself.
- To use the branch commands: add `"branches"` to `factory/harness.json` (`factory/tools/branch-settings.mjs` lists the keys; `"product"` where product code is not everything outside `factory`, `tooling`, `docs` and dot folders), then `node factory/tools/tracker-cli.mjs init` with `TRACKER_PRINCIPAL=pm`.
- Name the testing order in the profile's "Test order" table.
- Keep `approval` at `warn` and `removeFolders` off until a week of real use reads true.

**Not included**
- `verify.mjs` does not record an approval in the tracker: run `tracker-cli.mjs approve` after it.
- The `proof` verb, the verdict read from a test run's folders, and the line of proofs: they read one project's runner. A project's runner writes the test receipt `{commit, verdict, ran, newlyFailing, notRun}`.
- Requiring `mainBranch`, `migrations.pattern`, `skills.hosts`, `sourceAdmission`, `rounds` and the doc folders where the kit has a default: a new project runs without them.
- The recorded work-folder loans, the freeze and the branch life cycle of the project this came from, with their tests: each reads that project's own records.
- The health page and its marks, the branch sweep, the damage scan, the closing-text writer, the staged lifecycle and the queue of waiting lanes: each reads one project's records.
- Known: `orphans.mjs --remove`, run by a person by name, is not stopped by `removeFolders` or `applyEnabled`. A list of sealed files is read from `SEAL*.md` rows, not from `seal.mjs`'s `seal.json`. The rest of the disk tool's known points are in the entry below.

### A second project's first day (27 December 2026; not released)

The kit was installed into made-up projects (light and harness, no git, another skills folder, main branches named `trunk` and `develop`, a Python project) and one work item was taken from its form to done with the installed tools alone. The light profile needed nothing. What a newcomer tripped on is repaired here.

**Added**
- `verify`: a third failure log format, `junit-xml` (`tests.log` in `factory/line.json`): each `<testcase>` holding a `<failure>` or an `<error>`.
- The harness install writes the kit's folder on this machine to `.claude/settings.local.json`, with `.claude/.gitignore` keeping it out of git; `.claude/settings.json`, the shared file, holds only the plugin switch. With `--marketplace <owner/repo>` the shared file names the repository and no local file is written. A second machine runs the installer again and gets its own local file.
- `harness/README.md`: which settings are needed before the first session, the first build, a second lane and the first merge, and what reads each.
- `init.test.mjs`: with `KIT_NOUNS` set, every tracked file of the kit is read for those words (`KIT_NOUNS_SKIP` leaves files out). The CI workflow passes an optional repository secret of that name; unset, the test is skipped.
- `run-agent.mjs` gives `.local/factory/` a `.gitignore` of its own.

**Changed**
- `orphans.mjs` and `kitcheck.mjs --harness` read `"mainBranch"` from `factory/harness.json` before they look for `main` or `master`. `orphans.mjs` with no main branch found prints one line and exits 2; it used to end in a stack trace.
- `init.mjs --upgrade` reads a project as the harness profile only where it holds both `factory/harness.json` and `factory/harness/`; the settings file alone is a light project keeping a few settings there, and it used to be upgraded into a full harness. `--profile` on an upgrade overrides the reading.
- `quotes.mjs` no longer reads a form's own example (`factory/decisions/<file>.md`) as a citation, so it passes on a fresh install.
- `disk.mjs` with no settings says where they go; a file of its own sits in the project's top folder.
- The harness template's sweep examples are no longer in one language's spelling; the installer's closing lines say what to fill first.
- Four proposals named the two projects the kit grew in, or folders on one machine: they now say "the first project" and "the second project". Examples and test fixtures drawn from one kind of product are replaced.

- `README.md` opens with what is in use: the kit's creator builds two products with it. The tables of what is proven, from it and from `harness/README.md`, are now `docs/status.md`, one row a part with a state (in use, measured, in pilot, being built, tested in the kit, written). Rows a project had overtaken are brought up to date: the light profile and the upgrade are in use on the second project.

**What a project must do**
- Harness profile, installed earlier: `.claude/settings.json` still holds a machine's path. Move its `extraKnownMarketplaces` part to `.claude/settings.local.json`, and add a line `settings.local.json` to `.claude/.gitignore`. Nothing breaks if you do not.
- Nothing else.

**Not checked.** The JUnit XML reader on a report a test runner wrote itself (the tests use reports written by hand in the shape of two runners'). The local settings file in a live Claude Code session: its settings reference lists both keys as valid in any settings file. Windows and Linux, other than by the kit's CI.

**Left as it is**
- `council/seats/school.md`, a worked example labelled as one, is still installed.
- "the first project" and "the second project" in methods, and the trial reviews of 24 December: they are the kit's evidence.
- `tmp/ci` as the fixed folder for status files and signals, and the default protected names in `factory/review-cap.json`.
- `THIRD-PARTY.md` names methods by their path in the kit (`core/methods/`), not in a project.

### Settings instead of one project's facts, and what a second project needed (27 December 2026; not released)

The kit's tools carried names, folders and dates of the project they were built in. They now read them from the project's settings, a second made-up project (`sample.test.mjs`) runs them unchanged, and a check refuses a kit that holds a project's words.

**Added**
- `kitcheck.mjs --generic`, with `factory/kit-generic.json` (your project's names, databases, folders, machines and people). It refuses while a word is still a `<placeholder>`.
- `skills.mjs`: `factory/skills` is the one source; the host copies are written from it and a hand edit is named.
- Skills `design` (tables, permissions, connections, screens and words before a build, with an audit) and `data-coordinator` (one owner for migrations and shared data). A task-contract template for `writing-for-agents`.
- Disk clean-up: whole finished work folders, build output after a join, ownership from a ledger, results copied out before a folder goes, an optional tracker (`methods/machine-capacity.md`, Disk). Removal stays **off** unless `"applyEnabled": true`.
- `rounds` in `factory/line.json` (3 when absent).
- The orphan report asks about containers once, and a container that ends during the question no longer keeps every folder.
- In the skills: fixing a test run's failures by cause (`verify`), "done means the effect, not the call" (`builder`), a permission per action (`planning`, `coding`).

**Changed**
- Onboarding is no longer a skill of its own: `factory/skills/factory/references/onboard.md` (with `onboard/`).
- `guard.mjs`, `heartbeat.mjs`, `merge.mjs`, `merge-check.mjs`, `merge-main.mjs`, `sources.mjs` and `sweep.mjs` no longer assume the main branch is `main`: without `mainBranch` they refuse.
- `signals.mjs` no longer looks for a source-admission file at a fixed path.

**What a project must do**
- Harness profile, before the next run: add to `factory/harness.json` `"mainBranch"` if absent, `"sourceAdmission": "none"` (or the path of your adapter), `"skills": { "hosts": [".claude/skills"] }`. Without `sourceAdmission` the signal scripts refuse to start. `migrations.pattern` is needed only where your migration files are not numbered by leading digits.
- A project that had the source-admission adapter at the old fixed path must name it in `sourceAdmission`, or its guard is off on the light profile.
- Remove the old `factory-onboard` skill folders; the upgrade lists them.
- For the generic check: fill `factory/kit-generic.json` (copy it from `core/kit-generic.template.json`).

**Not included, because it is not finished or needs more than the kit holds**
- The work tracker and its approval rule: four of its tests failed and it waits for an independent audit.
- The branch join and ship commands, and the tools for branch records and recorded work-folder loans: they build on a project's own store and are not yet generic. The disk clean-up's `tracker` and `ownership` settings expect records the kit does not write.
- The project-specific test-run driver that sat beside the `verify` skill; `verify.mjs` stays the kit's driver.

**Repaired after review**
- A whole-folder release searches the build folders file by file: a database or dump (an `.sql` file that is not a copy of a tracked one), `secrets/`, `evidence/`, a `_before_` copy or a protected name keeps the folder, and result files there are saved first. A build-only removal does the same, needs a git work folder of its own and keeps a nested repository.
- `disk.mjs content` never calls a protected, linked or unreadable folder free.
- `content` refuses a target that is a link, and judges one reached through a link by its real path too. `.env*`, `*.pem`, `*.key` and `*.pfx` are protected without being listed.
- A `protected` path may use `*`; a pattern that cannot be matched is refused. An unreadable slot folder or `walk.lock` counts as in use.
- The `verify` skill's bug route says a sealed test goes only to the independent test writer.
- The installer's guard against project nouns holds made-up ones; a project adds its own with `KIT_NOUNS`.

**Known, not yet repaired (read these before turning removal on)**
- `gate` with removal on cleans while a test list runs (`clean --apply` refuses then).
- The one disk lock is taken over from a live holder after 6 hours, and a relative `stateDir` gives each checkout its own lock.
- The walk lock's path, `tmp/ci/walk.lock`, is fixed: one project's convention.
- Not verified: a container engine may report mounted folders in a form that does not match, and a Windows volume mounted into a folder may not be seen as a link; either would read as free.
- There is a short window between the last in-use check and a build trim.
- A build-only removal does not look for a build folder inside a nested repository.
- `orphans.mjs --remove`, run by hand, does not search build folders and is not stopped by `applyEnabled`.
- A secret file outside `secrets/` goes unless its name is protected: by default `.env*`, `*.pem`, `*.key` and `*.pfx`, and whatever the `protected` setting adds.
- `node_modules` is not searched before a folder goes, unless `buildOutput` names it.
- `kitcheck --harness` ignores a failed `git status`. In the kit's own checkout `--generic` needs `folders` set.
- Some method files still carry trial dates and "the first project".
- Whole-folder removal has tests and one review; it has not run on a second project's real disk.

**Not generic yet**
- One worked example of a council is drawn from one kind of product, and some proposals record the first project's study as it was.
- A few method files, tests and examples still name a folder layout, a phase, a person or a product of the project the kit grew in.
- The walk lock's path (above) is that project's convention.

### A disk budget (24 December 2026; not released)

Agents that work side by side each hold a full copy of the repository and each build leaves output behind; nothing measured the disk, so it was noticed when a job failed. Nothing here acts in a project with no `disk` setting in `factory/harness.json`.

**Added**
- `disk.mjs` (`report`, `clean`, `gate --need <GB>`, `clean --apply`, `release <worktree>`), light and harness profiles. Node only. Settings, rules and the safety list: `methods/machine-capacity.md`, Disk. Removal is **off** unless the project sets `"applyEnabled": true`; work folders go through `orphans.mjs`'s checks.
- The slot script asks `disk.mjs gate` after a job holds its slots (`--need-gb`, else `disk.needGb`); the merge step calls `disk.mjs release` for the merged branch's work folder; the project manager's report line and the capacity method name `report`.

**What a project must do**
- Nothing, to keep working. To use it: add the `disk` part (example in `machine-capacity.md`), read `report` and `clean` for a week, then decide on `applyEnabled`.

**Not checked.** `--apply` on a real project's folders; the macOS and Linux runs of the new tests other than by the kit's CI; ended containers and session-end clean-up are not built.

### The right skill for the job, and one form for a report (22 December 2026; not released)

A count on the second project's session logs, 22 December 2026: 19 in 100 sessions loaded any skill, 67 in 100 of the long ones and 9 in 100 of the one-shot ones; a session doing one of five jobs had read a skill that covers it in 47 of 75 cases. Workers sent back free text. Neither change here refuses anything unless a project asks.

**Added**
- `skillForJob`, a sixth guard, on both profiles. `factory/skill-jobs.json` lists the project's jobs, each with the skills that cover it and the shell command or written path that starts it. The first time a session starts a listed job with none of those skills read, the guard tells it which `SKILL.md` to read, once for that job. A read is a `SKILL.md` opened or printed, a skill loaded by name, or, in Claude Code, a slash command. It runs after the call and never refuses one; it reaches Codex, Cursor and Gemini CLI through the same hook files as the other guards. Switch: `FACTORY_HOOK_SKILL=off`, and on the harness profile `hooks.skillForJob`.
- The guard files (`guard.mjs`, `guard-hosts.mjs`) are installed on the light profile too, where every guard but the reminder is off. `guard-hosts.mjs install claude [--post-only]` adds the guards to `.claude/settings.json` for a Claude Code project that does not use the plugin; `--post-only` adds only the hook after each call, which is all the reminder needs.
- `factory/report.md` and `report.mjs`: one form for what a session sends back, six fields in a fixed order (`RESULT`, `SKILLS`, `RAN`, `CHANGED`, `NOT DONE`, `QUESTIONS`). `report.mjs <file|-> [--base <ref>] [--read-only]` checks the form and, with a base, holds `CHANGED` to the files git says changed.
- `run-agent.mjs` checks every answer against the form, with the folder as it stood before the run as the base, and keeps `report: { ok, problems, files }` in the run's record and the ledger. `--report-form` makes it count: a report that fails records FAIL against the plan step and the run exits 1.

**Changed**
- The brief template's last step, and the last rule of `methods/every-step.md`, ask for the report in this form in place of a free final message.

**What a project must do**
- For the reminder: fill `factory/skill-jobs.json` with its own jobs (the example file shows the form). With the list empty, nothing is said. On the light profile with Claude Code, also run `node factory/tools/guard-hosts.mjs install claude --post-only` once; on the harness profile the plugin already runs it.
- For the report: nothing to keep working. An answer whose first line is `RESULT: PASS` or `RESULT: FAIL` is recorded as before; add `--report-form` to the runner's command when the six fields should count.

**Not checked.** That a command in `RAN` was run, or that a skill in `SKILLS` was read. The reminder was not run in a live session of any agent.

### Release B (21 December 2026): the gate runs the real path and a denied one; one wiring check

The council of 21 December 2026 put item 14 and the merged wiring tool (the earlier item 5 with item 16 folded in) in this release. The owner approved it on 21 December 2026: "Build release B". It changes what a gate refuses in two places, the most one release may hold, and each is off until a project turns it on.

**Added**
- The real path is named in the seal by the test writer, and the gate runs it. `seal.mjs --real "<port> :: <command> :: <its last line>"` names one call for each port the item delivers; `--denied "<port> :: <command> :: <its last line>"` names one refused call for each port with an access rule (`--denied "<port> :: none - <reason>"` where there is none). A port that cannot be called yet is `--real "<port> :: not built"`; an item with no port is `--real "none - <reason>"`. The command is the project's own and may drive a screen. `gate.mjs --prove` runs each call after the sealed tests and keeps it in `proof.json` (`"kind": "real"`, `"denied"`) with the last line printed: a real call must exit 0 and end in its line; a denied call must end in its line, whatever it exits.
- With no paths, `seal.mjs --real` and `--denied` add a port, or name one that said `not built`. A command already named changes only by a reseal, with its reason. The seal's stamp then changes, so the proof is run again; a seal that names no real path keeps the stamp it had.
- `factory/real-path` holding `sealed` makes this the project's rule: a seal must say something about the real path before it is relied on (the build in the tests-first order, the proof in the layered order). Without the file, or with `noted`, the builder's `Real path:` line in `3-build.md` is asked as before.
- `wiring.mjs` and `factory/wiring.json` (templates `core/wiring.template.json`, `core/wiring.example.json`): a project lists pairs of its own commands, each printing one name on a line, `declared` against `registered`. The example holds three pairs: handlers written against handlers registered, operations in the contracts against routes the host maps, ports declared against ports with an implementation outside the test folders. For each pair the tool counts what is declared and not registered, what is registered twice, and what is registered and not declared. `gate.mjs --prove` runs each pair after the real path and keeps its counts in `proof.json` (`"kind": "wiring"`).
- `gate.mjs --checks` also lists the wiring pairs and says how the project holds the real path. `blocked.mjs` sends a seal that owes a real path to the test writer (`no-sealed-real-path`).
- `gate-self.test.mjs` plants two more wrong cases the gate must refuse: (d) a proof that never made the call the seal names, made an easier one in its name, or says green over a wrong last line; (e) a wiring pair that compared nothing, or left a declared name out, recorded as passed.

**What the gate now refuses (two changes)**
1. Where a seal names a real path: a review while a port says `not built` or has no denied line; a proof whose real call failed or ended in another line, or whose denied call did not end in its refusal; a proof that holds no run of a call the seal names. Under `factory/real-path` `sealed`: also a seal that says nothing about the real path.
2. Where `factory/wiring.json` lists a pair: a proof in which a name is declared and not registered, a pair's command failed, or its `declared` command printed no name. A name registered twice is counted and printed; it does not refuse.

**The numbers, and how each is read**
- Findings raised with the sealed tests green, of the kinds `wiring` and `access`: 18 on one project (9 and 9), classified by hand before this release. After it: `node factory/tools/findings.mjs`, the `wiring` and `access` rows.
- Names declared and not registered, and names registered twice: `node factory/tools/wiring.mjs`. No project has run it yet, so there is no value today.
- Planted wrong cases the gate let through: 0 of 5, from the kit's own test run.

**Not built here**
- The wiring counts are not yet written beside a count of what is proven on the main branch: that count (the earlier item 1) does not exist.
- Whether a test writer can name a real-path command before the port exists is not known; `not built` is the answer where they cannot. Two council seats voted to try it on one project first.

**What a project must do for release B**
- Take it: `node init.mjs <project> --upgrade --dry-run`, read its lists, then without `--dry-run`. Nothing changes until the project asks.
- For the real path: write `factory/real-path` with the one word `sealed`. Items sealed before then are asked for their real path at the next step that relies on the seal; the test writer adds it with `seal.mjs work/<item> --real ...` and no paths.
- For the wiring check: create `factory/wiring.json` by copying `factory/wiring.example.json` and replacing every command with the project's own (an upgrade lists the file and writes none the project owns; a first install writes an empty one). `node factory/tools/wiring.mjs` shows the counts before any gate reads them.
### The guards on every agent (21 December 2026; not released)

**Added**
- The harness's five guards run on agents other than Claude Code. `guard.mjs pre|post --host codex|cursor|gemini|any` reads that agent's hook call and answers in its form; `guard.mjs check --command "<command>" | --write <path> | --read <path>` asks the same question with no hook, for an agent that has none, a wrapper script or a person (exit 0 go on, exit 2 refused). With no `--host` the script behaves as before, so the Claude Code plugin is unchanged.
- `guard-hosts.mjs install|remove|status`: puts the guards in `.codex/hooks.json`, `.cursor/hooks.json` or `.gemini/settings.json`, beside the hooks already there, and prints the trust step each agent asks of the person.
- `init.mjs --profile harness` also installs `factory/tools/guard.mjs` and `factory/tools/guard-hosts.mjs`, so a project holds the copy those agents run.
- The context warning reads a Codex session log as well as Claude Code's.

State: on Cursor's terminal agent the sealed-test and main-branch guards refused once each in a live run; on Codex and Gemini CLI the guards are tested against the documented hook call only. An untrusted project's hooks are skipped by the agent itself: trust is the person's step.

**What a project must do**
- Nothing changes until it asks. To use the guards with another agent: take the release, run `node factory/tools/guard-hosts.mjs install <agent>` from the project's top folder, commit the hook file, and trust the project's hooks in that agent once on each machine.

### Release A (21 December 2026): a project's own checks, a kind on every finding, the gate tests itself

**Added**
- `factory/checks.json` (templates `core/checks.template.json`, `core/checks.example.json`): a project lists its own checks, each with a `name`, a `command` and an optional `expect` line. `gate.mjs --prove` runs each after the sealed tests and keeps each one's name, command and exit code apart in `proof.json`. A check that exits 0 but did not print its `expect` line is red, and the proof and the review say which. No file or an empty list: the proof is as before. A file that cannot be read stops the proof.
- Each finding under `## Review` ends in one kind word in brackets (`tests`, `contract`, `scope`, `design`, `wiring`, `errors`, `access`, `concurrency`, `readability`). `findings.mjs` counts findings by kind over the work items, must-fix and can-follow alike, with an `unkinded` row. `gate.mjs --can-start release` only **warns** about a finding with no kind in this release (a refusal waits for a later release; the rule is at most two refusal changes in a release); the review reference, `review.md` and `item.template.md` say so.
- `gate-self.test.mjs`: the gate tests itself. Planted wrong cases the gate or the verdict must refuse: a proof that scored no criterion, a result from another commit, and a sealed test with no recorded red proof or counterfactual (here that is `seal.mjs --red` and the `verify` counterfactual).

**Fixed (planted cases that passed before; each is a new refusal, which exceeds the two-refusal rule and is named here for the owner)**
- A proof with no sealed run (`runs` empty, `ok` true) stood. It is now refused.
- A proof with no commit, in a git repository, stood whatever the code did since. It is now refused.
- `verify-rules.mjs` `decide()` returned PASS for a sealed result with no criterion row (0 of 0). It is now FAIL.

**What a project must do for release A**
- Take it: `node init.mjs <project> --upgrade --dry-run`, read its lists, then without `--dry-run`. Create `factory/checks.json` by copying `factory/checks.example.json` (an upgrade lists it and writes no file the project owns; a first install writes an empty one) and replacing each command with the project's own and each `expect` with a line it really prints. Reviews then end each finding in a kind word; `node factory/tools/findings.mjs` shows the counts.

Generic changes ported back from the first project's own harness. Nothing here is released yet; a project takes it with `--upgrade` once the release is cut.

**Changed**
- A second failed attempt no longer moves a step up a model tier (`core/token-economy.md` rule 5, `light/skills/factory/references/build.md`): it stops the step for an independent audit and a repaired input, as `AGENTS.template.md` stop rule 10 already said. The owner chose this on 20 December 2026.

**Added**
- `run-agent.mjs` drives OpenCode on OpenRouter (`--cli opencode`): the brief is one argument to the package's own executable, a bare model name is read as OpenAI's on OpenRouter, read-only runs use the plan agent, the sign-in check reads `OPENROUTER_API_KEY`, and the run record carries `cost` in dollars where a CLI bills each token.
- `windows-processes.mjs`: on Windows, `orphans.mjs` asks the process table which processes name a worktree, where it used to find nothing without `lsof`.
- The method `product-gap-loop.md` (in trial): after a test writer repairs sealed tests, each row is a pass, a product gap or pending; a builder gets one round, at most two, on the gaps; a module is done only when no gap remains.

**Changed**
- `planning`: a step has at most three fix rounds, then an independent audit, never a fourth (it said one fix round; the first port made it two, and the owner raised it to three, see below).
- `testing` and `builder`: the sorting of repaired rows and the "product gaps after test repair" brief point to the new method.
- `factory` references `migrations.md`, `seams.md` and `sealed-tests.md`: what to do at implementation and architecture time where a data coordinator exists, and that `verify approve` is the release gate where the project has `verify`. `data-coordinator.md`: the test train may apply a batch that holds the whole line; such a migration stays even if the batch is refused.
- `token-economy.md`: helpers only where the brief allows one, then the cheaper model.

**Ported, owner-approved 20 Dec 2026**
- Three fix rounds, then an independent audit, never a fourth (it was two and a third): `verify-rules.mjs` `ROUND_LIMIT` is 3 with tests for round 3 allowed and round 4 refused; the `project-manager`, `planning`, `verify` and `builder`-facing texts, `lane-loop.md`, `product-gap-loop.md`, `AGENTS.template.md` and `token-economy.md` say three. A failure still never raises the model tier. The docs-branch review cap (`reviewcap.mjs`) is a different rule and is unchanged.
- Ledger and state-file writes take an exclusive lock: a new rule in `branch-lifecycle.md`, and the new `lockfile.mjs` (exclusive-create lock-file, timeout, stale takeover, temp-file-then-rename) used by `orphans.mjs` for the branch ledger and by `verify.mjs` for the round count, with a two-writers test.
- Fail-first runs from any writer's own clean checkout: `testing` and `verify` say every file the gate needs is tracked, and approve reads the result from the one shared state location.

**What a project must do**
- Nothing. Each file here is kept if the project changed it; `kitcheck.mjs` lists it. A project that wants the OpenCode runner needs the `opencode` command on its machine and `OPENROUTER_API_KEY` set.

## 0.1.0 (first tagged release)

The first release with a version. Before it a project could not tell which kit it had, and the installer never updated a file that was already there.

**Added**
- `VERSION`, this file, and a release written beside the commit in a project's `factory/KIT_VERSION`.
- `node init.mjs <project folder> --upgrade [--dry-run] [--from <kit commit>]`. It replaces a kit file only where the project's copy still equals the kit's file at the commit the project came from. A file the project changed is kept and listed; a file the kit no longer ships is listed and never deleted; what a project fills in is never touched.
- Every method opens with a `State:` line: proposed and not yet run, in trial on one project, proven on one project, or proven on two. A proposal and a trial carry a review date, and the kit's own test fails once it has passed.
- A CI workflow that runs the kit's tests on macOS, Windows and Linux.
- The line's config and the `verify` skill: `factory/line.json` (a template to fill in), the schemas and their checker under `factory/schemas/`, and the tools `line.mjs`, `verify.mjs`, `verify-rules.mjs` and `verify-causes.mjs`.
- The project profile's "What applies here" list, and one line in the entry file: a rule that names a setting applies only where that setting is on.

**Changed**
- `kitcheck.mjs` compares the kit's files even when a project has no `factory/KIT_VERSION` (each file that is not the kit's is listed as `differs`), and compares a project's skills with its own main branch before its remote.
- `factory/KIT_VERSION` holds the kit commit, then a space and the release. The commit is still first.
- `orphans.mjs`, `run-agent.mjs`, `reviewcap.mjs` and the harness's `signals.mjs` compare folders by their real path. One folder reached by two names (through a link, or in a Windows short name such as `RUNNER~1`) used to be refused as "not a worktree of this project", had its review counted twice in the ledger, or failed a worker's checkout check.

**What a project must do**
- **A project installed before this release** has no release in its `factory/KIT_VERSION`, and may have no such file at all. Run `--upgrade --dry-run` first and read its lists. With no `factory/KIT_VERSION`, name the kit commit the project came from with `--from <commit>`; without it nothing is replaced, because a file the project changed cannot be told from an old one.
- **Each file under "kept":** it was changed in the project. Compare it with the kit's file and merge by hand, or keep the project's copy on purpose.
- **Each file under "no longer shipped by the kit":** remove it if nothing in the project still names it. The list is printed by the upgrade that crosses the removal and not again, so read the dry run. The step and layer skills (`factory-spec`, `factory-build`, `factory-review` and the rest) became reference files of the one `factory` skill in an earlier change; a project's `factory/process.json` must name `factory` at those stations.
- **`init.mjs`:** gains `--upgrade`. It reads the new files from the kit's HEAD, never from an uncommitted edit, so commit or pull the kit first. It refuses a project that came from a commit this kit does not have behind it. It writes nothing through a link or over a folder and lists such a path as kept. A host skills folder other than `.claude/skills` or `.agents/skills` must be named again with `--skills-dir`. A project with no `factory/skills` folder keeps its one copy.
- **`kitcheck.mjs`:** now lists `differs` lines for a project with no `factory/KIT_VERSION`, where it used to compare nothing; expect a longer list the first time. It compares skills with the local `main` or `master` before `origin/HEAD`.
- **`factory/KIT_VERSION`:** the commit, then the release. A script that reads the whole line as a commit must take the first word.
- **`orphans.mjs`, `run-agent.mjs`, `reviewcap.mjs`, `signals.mjs`:** nothing to do. A worktree, a ledger or a checkout named through a link or a Windows short name is now recognised as the same folder.
- **Every other tool** (the gate, the seal, the plan check and the rest): unchanged in this release.
- **Skills:** `verify` is new and is added. No other skill changed in this release. A skill a project has changed is kept and listed like any other file.
- **`factory/line.json`:** the project fills it in, so an upgrade never writes it. A project that has none is told so. To use `verify`, copy the kit's `core/line.template.json` to `factory/line.json` and fill in every `<...>`; `node factory/tools/line.mjs .` says when it holds. Add the `verify` row to the project's `AGENTS.md` from `core/AGENTS.template.md`.
- **Methods:** every method gains a `State:` line under its title, so every method file a project has not changed is updated. A project that keeps its own methods need not add the line.
- **`factory/project.md` and `AGENTS.md`:** the upgrade never touches them. Copy the "What applies here" list from the kit's `core/project.template.md`, and the one line before section 4 of `core/AGENTS.template.md`, by hand if you want them.
