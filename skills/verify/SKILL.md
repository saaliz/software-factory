---
name: verify
description: Take failing tests from a run to closed bugs by cause; Approve (seal) a gated work item's tests, pass or fail its build, read or run its sealed results, and check a build brief against the register, the same way every time, with the testing strategy (journeys first, then module by module) and one driver that reads every project name from factory/line.json. Use when you must decide whether tests may be trusted before a build, decide PASS, FAIL or INFRA-RETRY for a build, or release a brief.
---

# verify

The rules (one test per criterion, real counterfactuals, sealed by someone who does not build, NOT RUN never rounds up to PASS) are in the `testing` skill. This skill is the commands. One driver, `factory/tools/verify.mjs`, in this order: `brief` before a builder starts; `approve` the tests before the build; `verdict` the build, which also needs a counterfactual. Run it from any checkout of the project.

The driver holds no project names. It reads them from `factory/line.json` (schema `factory/schemas/line.v1.schema.json`): the criterion id and the marker a test uses to name it, the item names (job, folder, plan, suite, result name), the tests folder and log format, the records a test change may carry, what makes a result stale, the infrastructure messages, the triage classes, the counterfactual's paths, what counts as failing for the expected reason before the build (`failFirst`) and the commands (seal lint, runs, submit, register text). Check it with `node factory/tools/line.mjs`; a value still in angle brackets is refused, and so is a field the schema does not know, a missing `freshness`, `infra`, `triage`, `counterfactual` or `failFirst` section (without them a stale result could pass and an infrastructure failure would count as a real red), and a criterion marker, test method or module pattern with no capture group. Every command then exits 2.

`<item>` is a gate job (`build-calc-1`), its short form (`calc-1`, by `items.short`) or the item's folder (`items.folder`, e.g. `plans/calc/cut-1`). The line's state (`state` in line.json, never committed) lives in the main checkout and is found from any worktree; `FACTORY_ROOT` and `VERIFY_STATE` override it for tests only.

## Bugs: from a test run to a closed bug

Five steps and two stops. The default is go: if in doubt, take the sensible reading, start, and say so in the report. Nobody waits for an answer, except at a stop.

1. **Run what is ready.** Skip a test whose feature, test data or runner is missing, and name it as not run. One quick start-up check, then run once. A run ordered by test names includes all their rows.
2. **Sort by cause.** Use saved results, no rerun. Drop what already passes. Group by the first error and the shared part (test data, sign-in, clock, helper, runner). One ticket is one cause, with every test it breaks, in the one bug register. Not built goes to the build list.
3. **Repair the shared part once.** Order: safety and access, then the main daily path, then the repair that frees the most tests. Read what the test sends before you blame the app.
4. **Prove in the next common build,** at the project's fixed times. Run the ticket's tests and their direct neighbours, once. Merge the same day if its tests pass and nothing newly fails. If some still fail for another reason, merge, and open a ticket for that reason.
5. **Close the ticket.** If it broke ten tests or more, fix the shared part or the start-up check so that it cannot come back.

**The two stops**

| Stop | Who clears it | Time |
|---|---|---|
| The change touches protection of people, rights, sign-in, privacy or a database migration | the orchestrator reads it | 30 minutes |
| A sealed test looks wrong | A sealed test goes only to the independent test writer, for a seal review (`project-manager` skill, section 4): never to the builder or whoever repairs the bug, who does not edit it | 30 minutes |
| A test that is not sealed is changed | someone who did not write the change reads it, so that no test is bent to fit the code | 30 minutes |

Work on the next ticket while a stop is open.

**Not needed for a bug repair:** `approve`, fail-first, a counterfactual, a QA round or a `verdict` receipt. The saved red run and the new green run are the proof. Those gates, in the sections below, are for new features only. After three failed repairs of one cause, an independent audit of the requirement, the test and the code; never a fourth.

**Report four numbers:** bugs open, closed today, hours from repair to main, test hours used.

## Testing strategy: what runs, in which order

The owner's rule: test by journey, then module by module, never piece by piece. The project's journeys, module order, list maker and start command are in the profile (`factory/profile.md`, "Test order").

1. **One version.** Put every known repair, read and scanned, into one version. Compile the program, start it once on an empty database, compile the tests, then make the full build. No list starts on an older version while a newer one is ready to build.
2. **Journeys first.** Run the journeys of the goal in hand, end to end. A journey that stops is repaired before anything that hangs on it: name the step where it stopped, and look past it by reading, so one repair takes it to its end.
3. **Then one whole module a list,** in the profile's order, on every free lane. Main path first, rare cases last. A test that can only fail (not built, or its repair waits for the next version) runs last or is left out by name.
4. **Say the time before you start:** the sum of the measured times divided by the lanes, not a guess. A module that needs more than half a day is cut at a journey step.
5. **Read while it runs.** Sort each failure by its first error and shared part (one ticket is one cause). Never stop, reorder or patch a running list. A module's repairs go into the next version as one batch.
6. **Repeat small.** On the next version run the journeys, that module's failed tests and their direct neighbours. A test that passed is not repeated for its own sake.
7. **Before the main branch moves,** the results it is judged on come from one version, as the profile's merge rule asks. Each excluded test is named.
8. **Count by module:** passed, product fault, test fault, not built, not run. A requirement counts as proven when every test that names it has a kept result and the newest is a pass.

A new test counts as finished only after it has run once and got past its own set-up.

## Orchestrators

- Run `brief` on a build brief before you send it; REFUSED means it is not sent.
- Run `approve` before you release tests to the builder; REFUSED means no release.
- Run `verdict` before a merge; only PASS goes in, by `factory/tools/branch.mjs join` where the project switched the branch commands on.
- Take the action in verdict's `next:` and no other.
- A done-report from any session is never proof; the driver's output is.
- Exit 75 is a rerun or a collect, never a red.

## 1. Brief: the register word for word, and the code facts

A build brief (`factory/harness/briefs/build.md`) holds a `REGISTER` block, one `> <id>: <text>` line per criterion, and a `CODE FACTS` block, one `- <fact> (<file>:<line>)` line per fact the builder must not guess.

```powershell
node factory/tools/verify.mjs brief work/calc/cut-1/brief.md
```

It is REFUSED when a criterion the brief names is not quoted, a quote is not the register's text word for word (by `commands.registerText`, slot `{id}`; without that command the quotes are counted, not compared), or a code fact points at a line that does not exist in this checkout.

## 2. Test: read or run sealed results

Read the last collected sealed result, criterion by criterion, with the test's name and the first failure line:

```powershell
node factory/tools/verify.mjs test calc-1 --criterion TOY-002
```

Run it fresh. This is heavy. Without `--submit` it only prints the command (`commands.runCriterion` with a `{filter}` built from `tests.filter`, or `commands.runItem`). `--tip <sha> --submit` queues it with `commands.submit`. Run it once and never in a loop. If the machine is busy, report that and stop. Reproduce one failing criterion before you change anything; reading the failure line is not reproducing it.

## 3. Approve tests (seal)

The approver is neither the builder nor the sealer. Run it on the checkout that holds the sealed tests: the driver finds the worktree on `tests.ref` when that is not the main branch, or pass `--tree <dir>`.

```powershell
node factory/tools/verify.mjs approve calc-1
```

`APPROVED`, or `REFUSED` with one reason per failed check:

1. The seal lint (`commands.sealLint`, slot `{module}`) has no `<file>:<line>` finding in the item's test files. The files come from each task's `sealed tests` field; an item with no such field falls back to its suite folder (`items.suite`). No lint command is REFUSED.
2. Fail-first shows every test failing on the pre-build base for the expected reason: the record `<state>/fail-first/<job>.json` that `fail-first` (below) writes. No record is REFUSED, never assumed, and so is a record made before the sealed tests last changed (its `testsTree` is not the tree of `tests.dir` now). `--ff-job <name>` reads another job's record.
3. Every criterion of the plan has exactly one test, counted by the line's marker in those files (held criteria are exempt; in the item's own suite a criterion not in the plan is refused too).

**Fail-first.** Run once per sealing, before approve. It is heavy and takes a slot:

```powershell
node factory/tools/verify.mjs fail-first calc-1 --base <the commit the build starts from>
```

Run it from any writer's own clean checkout: every file it needs is tracked, and the record lands in the shared state folder of the main checkout, which `approve` reads from every checkout. The base defaults to the item's `base` in the gate state. The driver makes a scratch worktree on the base, lays the sealed tests and plan of `tests.ref` over it, runs `commands.runItem` with `{out}` set to `<state>/fail-first/<job>/`, removes the worktree, and classifies each criterion from the sealed result and the failing tests' messages in `run.out`: `expected-fail` (matches `failFirst.expected`, or `failFirst.notBuilt`), `wrong-reason` (matches `failFirst.wrong`, or nothing the line knows), `premature-pass` (it passes before the code exists, so it tests nothing) or `no-result`. A wrong signal wins over an expected one unless the text also matches `failFirst.notBuilt`. Anything but expected-fail is REFUSED and goes back to the sealer. A run made elsewhere is classified with `--record <its out folder>` instead.

The plan is a markdown file (`items.plan`) whose task lines read `T<n> <outcome> · criteria <id>, <id> · sealed tests <file>#<token>, ... · files ...`, with an optional `## Held` section naming criteria or tasks that are held, not missed.

The counterfactual is not an approve check: it needs the built candidate, so `verdict` requires it. Check a patch first. It must edit product code (`counterfactual.product`), no test file, and no test double or flag (`counterfactual.doubles`):

```powershell
node factory/tools/verify.mjs counterfactual calc-1 TOY-001 --patch tmp/add-broken.diff
```

Apply it on the built tip in a scratch worktree, run that criterion, then record the result folder of the patched run with `counterfactual <item> <criterion> --record <result-dir>` (`--tip <sha>` when it ran on an integration tip; the run must contain it). A criterion that stays green means its test proves nothing.

A test-only commit that belongs to no item uses `approve --change <commit>`. It checks that the commit touches test files (`tests.paths`) and, listed apart, only behaviour-free records (`records.paths`; a seal record only as a verified reseal; a plan only inside `## Held`, `Merge:` and `Version:` lines); that the reviewer recorded with `--record-approve <reviewer>` is not among the git author and `Co-Authored-By` names (plus `--author`); and that a quick run moves only the rows the change names (`--rows`, `--quick`, `--previous`). A quick record may be targeted (`"scope": "targeted"`, `"criteria": [...]`): both records must say so, declare the same criteria, cover every criterion the commit's test files name, and show no row outside them.

## 4. Pass or fail a build

```powershell
node factory/tools/verify.mjs verdict calc-1
```

It reads the results on this machine only: `--dir`, then the collected gate folder (`results.gate`, with `sealed/`, `quick/` and `qa/` inside), then the flat folders (`results.flat`, no QA verdict there). Nothing found: it prints `hints.collect` and exits 75. It never guesses. The shapes it reads:

| File | Shape |
|---|---|
| `sealed/sealed-<name>.json` | `{ commit, at, package, rows: [{ code, name, result: passed|failed|not run|deferred, tests }], totals: { criteria, passed, failed, notRun, deferred } }` |
| `sealed/run.out` | the failure log, in the line's `tests.log` format: `junit-xml` (the JUnit XML report your runner writes), `node-tap` or `xunit-sharded` |
| `quick/quick.json` | `{ commit, result: green|red, steps: [{ step, result }] }` |
| `qa/last.md` | first line `CLEAR` or `NOT CLEAR`; then `<id> \| CLEAR|NOT CLEAR \| why` lines |
| `<stage>/receipt-done.txt`, `receipt-failed.txt` | the stage finished; `rc=<n>` |
| `items.gateState` | `{ jobs: { <job>: { tip, base, package, jobs: { sealed|quick|qa: { name, submitted, collected, ir1 } } } } }` |

It prints one `VERDICT:` line, the stage summary, `round: N of 3`, a per-criterion table and `next:`. `--all` lists passing rows too; `--tip <sha>` judges an integration tip. Exit codes, for every command: 0 PASS, APPROVED or RECORDED; 1 FAIL or REFUSED; 75 INFRA-RETRY or PENDING; 2 usage or config error. `--json` prints one object: `{ verdict, cut, commit, criteria: [{ id, status, class, triage, owner }], next }`, plus `round` and `auditRequired` for verdict, `reasons` for approve.

Rules it applies, in order:

- A stage that has not run yet is PENDING, never infrastructure: next is "wait for <job>" if it was submitted, else "submit <job>-<stage>". Only a run that finished with no usable output, or whose text matches `infra.gate`, is infrastructure.
- A result is fresh if it ran on the tip, or no commit since changed a path in `freshness.stale`. A stale stage is not judged and is rerun.
- Infrastructure is rerun once (`-ir1`) and is never red. A second one on the same tip goes to the orchestrator, no third run.
- NOT RUN is never PASS; held and deferred criteria are shown, not counted as misses.
- Each miss gets a cause class: `infra` (its message matches `infra.test`), `seal` (a test file naming it changed since the build base), `requirement` (its plan lines changed since the base), `code`, or `code?` (uncertain).
- PASS needs a counterfactual recorded on this candidate, at least one criterion in ten. Without one it is FAIL, next "run counterfactual".

| Verdict | Action |
|---|---|
| PASS | merge (`branch.mjs join` where the branch commands are on) |
| FAIL, `code` misses, red quick steps or QA NOT CLEAR | resume the builder with exactly those failures; at the last round `next:` says audit |
| FAIL, `seal` or `requirement` misses | repair the input first: reseal or re-plan, then rerun sealed |
| FAIL, `code?` misses | reproduce one by hand, then classify |
| FAIL, no counterfactual | run counterfactual, then verdict again |
| PENDING | wait for or submit the named stage |
| INFRA-RETRY | rerun the named stage once |

**Rounds and the audit.** A round is a FAIL with a usable sealed run on a commit not yet recorded; retries, PENDING and reruns of one commit are not rounds, and neither is a FAIL only for a missing counterfactual. `verdict` records each in `<state>/verify/rounds-<job>.json`. An item not PASS after the project's number of rounds (`rounds` in `factory/line.json`, 3 when it names none) gets an audit, never one more round. A reader who did not build, seal or approve it reads, for each failing criterion, the requirement, then the sealed test, then the code, and writes one line, `<id> | requirement|seal|code|brief | repair`:

```powershell
node factory/tools/verify.mjs audit calc-1 --record tmp/audit.txt --by <reader>
```

It is refused if no audit is due, a failing criterion has no line, or the reader is a builder, sealer or approver (git authors and co-authors, recorded APPROVE lines; `--author <name>,...` names them where git cannot). Each repair goes to its owner; the next run counts as round 1. Three more failed rounds after an audit go to the orchestrator with the audit lines.

## 5. Triage: who owns each red test

Every failing sealed test gets one class with its evidence and owner, by the line's `triage`: the first class whose pattern matches the failure message decides, else the default (`code`, the builder). `not-built` (with `needsBoot`) is confirmed against the newest boot report (`triage.bootReport`, lines `<Module>: built N, stubbed M`): a module shown fully built makes it `code`. Only `code` counts toward FAIL; `not-built` reads PENDING; `wiring` and `suspect-test` name their owner.

```powershell
node factory/tools/verify.mjs triage calc-1
```

Disagree with a class? Record the dispute with its evidence; the row stays where triage put it, and the item cannot merge on it, until the arbiter rules with `--by arbiter`, which is final:

```powershell
node factory/tools/verify.mjs dispute calc-1 "adds two numbers" suspect-test "the fixture has no second number"
```

QA wrong on one criterion? `dispute <item> <id> qa-false --by arbiter --evidence "<design line>" --reviewer "<name>: APPROVE ..." --arbiter <name>` drops QA's NOT CLEAR on that criterion only. It is refused when the reviewer is the arbiter or an author of the flagged change. `fail-first-override` does the same for one wrong-reason fail-first row.

**QA precision.** `node factory/tools/verify.mjs qa-precision` reads every gate job's QA answer and sealed result: of the criteria QA called NOT CLEAR, how many failed in the sealed run on the same tip. Jobs whose sealed run is not on the QA tip are skipped and counted. It writes `<state>/qa-precision.txt`.

## Check the rules

In the kit: `node --test light/tools/verify-rules.test.mjs light/tools/verify.test.mjs` (the second runs the whole loop on `trials/toy-line`).

The pure rules are in `factory/tools/verify-rules.mjs`, the causes and log formats in `factory/tools/verify-causes.mjs`; the driver only gathers data and prints. Do not copy them into another script. A new log format is one parser in `verify-causes.mjs` and one name in the schema's `tests.log`.

## Sources

Lifted from the first project's verify skill and driver (used there on every gated cut, 1–8 Dec 2026), with every name moved into `factory/line.json`, and proven on the kit's toy project (`trials/toy-line`). Borrowed in kind, from their names and purpose: prove-it and feedback-loop-first, one test per behaviour through the public interface, a fresh-context adversarial reviewer for APPROVE, quality gates as code with exit codes, review findings as classed, ordered items.
