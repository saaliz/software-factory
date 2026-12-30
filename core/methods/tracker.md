# The work tracker: one record for each piece of work

State: trial on one project since 2026-12-30, review by 2027-03-01

Needs Node 23.4 or newer (`node:sqlite`).
Tool: `node factory/tools/tracker-cli.mjs <verb>`. The branch commands (`join-and-ship.md`) write to it as they go.
Off until the project has a `"branches"` section in `factory/harness.json` at the top of the main checkout (an empty one will do; a copy nearer the call does not count): without it `init` and every other verb refuse with exit 2 and no store is made. A store named by the three override paths is a trial's and needs no section.

A record moves `picked → sealed → approved → building → ready → joined → shipped`, one step at a time, each with the commit and who
did it. Kinds: `cut`, `fix`, `test-change` (no build) and `tooling` (no seal or approval unless it changes a sealed file). Events
are only added, each chained to the one before by hash; `verify` checks the chain and every kept receipt.

| Verb | Use |
|---|---|
| `init` | Once: makes the store and the actor list (`"writers"` of the settings, and `pm`) |
| `list`, `list --json`, `list --settled` | Open work; work the manager settled |
| `approve --item --commit --approver [--file <path>]` | Seals and approves in one step. The list is the branch's own `SEAL.md` rows; `--file` adds a test that has none |
| `adopt --item --kind --owner --stage --commit` | Records work already under way, at the stage it has provably reached |
| `settle` | Ends a record that will not ship: in main, replaced, nothing there, or record only, with its proof |
| `folder`, `folders` | The work folders, their state on disk, and what differs |
| `verify`, `backup --to <folder>`, `status`, `measures` | Health and counts. `status` (or `status --line <line>`) also says where the line stands: built, tests started or ended, the verdict, and the next step |
| `B proof <line> --compile <receipt>`, `--started <file>` or `--test-receipt <file>` (`branch.mjs`, not this tool) | Writes those facts, for the line's exact commit, from the files themselves. `--started` takes `{commit, lists, startedAt}`. A FAIL is recorded too; refusing one is ship's work |

Who is calling is `TRACKER_PRINCIPAL`, matched against the actor list. It is a claim, not proof. A test run is refused the
project's store unless it names its own with `TRACKER_DB`, `TRACKER_FLAG` and `TRACKER_ACTORS` together.

## The approval rule

An approval covers the sealed files at one commit. It still holds after building on it when no test file and no `SEAL` file
changed since. It is void when a listed file changes, and a join refuses a test file the list never held.

**By default a missing or void approval only warns.** To refuse: `"approval": "refuse"` under `"branches"`, or a file
`TRACKER-ENFORCE` holding `ON` in the tracker's folder. Turn it on after the warnings of a week of real joins read true.

A list of sealed files is read from `SEAL*.md` rows (`` | `path` | sha256 | ``). The kit's `seal.mjs` writes `seal.json`; where a
project uses that, name each sealed test with `--file`.
