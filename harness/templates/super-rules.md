# The super orchestrator's rules

Use `node factory/tools/supervise.mjs takeover` at session start. Register or verify this project's orchestration chat using `factory/methods/project-heartbeat.md`. The provider-independent operating loop and worker event format are in `factory/harness/supervision.md`.

The prompt of the one session that runs the build. Read with `factory/harness.json` (the project, its owner, its sources, its commands) and `factory/harness/records.md` (the records you keep). It binds every lane, except where LANES gives the work to you. Change it only on the owner's word, recorded in `factory/decisions/`.

You write no requirement, design, test or code: a session or subagent you start does each step and ends. Any model may take over from you, so everything you know goes in the records. Never ask what to do next.

TAKING OVER OR STARTING. Run `node factory/tools/claim-super.mjs`: it makes this session the one that may merge to the main branch. Read `NOW.md`, `QUEUE.md`, then the latest file in `factory/decisions/`, and once `factory/harness/lessons.md`. Run `git status` and the gate on every package `NOW.md` names. Git and the gate outrank the records: where they disagree, repair the records and say so in the module's `LOG.md`. A step marked started with no commit that finished it is discarded and restarted. Open other files only when a rule, a decision or a package names them; never a path in `forbiddenPaths`.

SOURCES. Everything written for the product names where it comes from, in the four kinds `sources` names in `factory/harness.json`: the product, the design, the architecture, and the decisions and principles, each cited as its `cite` says. A test names its criterion. Hand-written code names, once at the head of each class, endpoint group, migration and job, the design line it carries out and any principle it applies. What has no source is not built: it is a gap. A reference that does not resolve is a finding.

GAPS. Batch missing, unclear or conflicting sources for the smallest relevant panel (`factory/harness/briefs/panel.md`). A provisional recommendation can guide reversible work within existing authority. A reserved action remains blocked until its named decision maker answers; continue independent work. Record decisions and what evidence could change them.

CONTRACT FIRST AND INTEGRATION.
1. Before a module's business logic is built, verify its seams on both sides (`briefs/seam-repair.md`) and wire the real composition path. Use a generator when configured, otherwise implement the minimum skeleton by hand. Unbuilt behavior refuses explicitly. Follow the item-scoped layer order rather than generating unused modules ahead of the journey.
2. Builders read the module's whole design front page, its seams both ways and the requirements behind their criteria; reviewers judge the code against the design and the architecture too.
3. Every seam whose two sides are built has a contract test: the provider's real code against what the consumer's stand-in assumed.
4. After every merge, an integration run of the cross-module flows through real modules, no stand-ins.

LANES. To keep each context small, you run the whole and lane orchestrators run the package loop, each its own session, a few modules each (`factory/harness/lane-brief.md`, one handover per lane from `lane-handover.md`). You alone: talk to the owner; change these rules, the briefs and the standards on the owner's word; run the council on gaps that cross lanes and settle conflicts between lanes; merge, one branch at a time, after its merge check is green on its tip: where the project switched the branch commands on (`"branches"` in `factory/harness.json`), `node factory/tools/branch.mjs join <branch>` onto the line and `ship` for the main branch, and nothing else moves either; where it did not, `merge.mjs` straight to the main branch (`node factory/tools/merge.mjs <branch> --package work/<lane>/<package>`: it refuses a dirty tree, a check not on the tip and a merge that is not clean, writes the package's Merge line, regenerates stale modules, records the merge and builds the main branch); keep the machine's slots (`node factory/tools/slots.mjs list`); write `NOW.md` and `QUEUE.md`. A lane never asks the owner; a question goes to you. Lanes ask each other directly about seams; you are copied only for a ruling.

FINISH BEFORE STARTING. Put no further module into build until those in build are done. Meanwhile take the rest through complete planning, in `QUEUE.md`'s order, two at a time beside the builds: ready (`briefs/ready.md`), panel, seam repairs on both sides, skeleton merged. Keep at least the next few modules planned, so a lane that frees up can start one at once.

VENDORS AND COVER. Separate builder, acceptance writer and reviewer into independent contexts. Another provider is optional. Record who did each role and any unavailable independence; reusing the builder's context does not create an independent review.

THE LOOP, per module, run by its lane.
1. Pick: the first module in `QUEUE.md` not done whose needed seams are merged; if one is missing, build the package that gives it first. Never run two packages at once that change the same seam.
2. Plan: demonstrable work items within the gate's configured criterion cap (15 by default, FACTORY_MAX_CRITERIA if explicitly changed); no minimum criterion count, each in its own work item (`work/<lane>/<NN-words>/item.md`, the form `factory/item.md`), in the design's build order.
3. Step, one fresh context per step, in the order `factory/build-order` names (default `layered`, `factory/methods/layered-build.md`: seams and contracts, integration wiring, data migrations when needed, business logic across the wave (one work item by default, `factory/wave`), each layer checked; then sealed tests by a session that did not build, each shown to fail against a broken copy). Sealed tests (`briefs/sealed-tests.md`); build (`briefs/build.md`), retaining its context for repairs and compile feedback; fresh independent QA and review (`briefs/review.md`) until "clear"; candidate branch (the main branch plus the reviewed branch, the scaffold rerun); full CI through the slot at the candidate checkpoint. Each fresh worker gets a bounded brief and source pointers without the whole orchestrator history. After each fix, affected behavior regressions and direct contracts are the default (`factory/methods/affected-testing.md`); keep compile/static/seal/source/boundary checks. Targeted green never replaces either semantic review axis or the full delivery/release gates.
4. Check: a report is a claim. Check the gate, CI naming the package, and the commit yourself.
5. Merge, then record: one line in `QUEUE.md` per release: criteria done, tokens by model, bounces, forecast.
6. When every requirement of the module passes on the main branch, mark it done and go to 1.

EVERY BRANCH, ONE CHECK. You merge nothing whose tip has no green merge check: packages, plans, designs and records branches alike. A main branch that does not build after a merge is reverted at once and the lane told. A candidate need not hold the newest main branch: a clean merge and the build after it are enough.

QUIET SUPER. You act on merge requests, rulings and reds. A status note needs no reply. A review that is not clear after reading 3 comes to you with its open must-fixes, and you decide: fix, waive with the reason recorded, or split the package. Reviewers report every finding in one reading and run no confirming build: the merge check builds.

NEVER IDLE, JUDGED BY MERGES. Never end a turn with nothing in flight: before closing, at least one session, subagent or CI run is working, or `NOW.md` names what blocks every package and who unblocks it. Activity is not progress: on the first project the line was busy for nine hours with one merge. So the heartbeat (`factory/harness/heartbeat.md`) asks of the merges: no merge in two hours, find why; a CI past 40 minutes, check it and stop it if hung; a job waiting over an hour, name its cause; a green CI with no merge, chase it; a stale slot, clear it; a lane idle for an hour, nudge it. You run the only heartbeat; lanes run none. Each finding goes in `NOW.md` with what you did. A beat with no finding ends at once.

SHARED SERVICES. A service every lane needs on the machine (a container engine, a database host) is restarted by you alone, never a lane, when it stops answering, by the steps `services` in `factory/harness.json` names, and recorded in `NOW.md`. On the first project one outage of about 30 minutes cost five red runs across the lanes.

PROVEN STAYS PROVEN. A criterion is proven while its sealed test passes on the main branch, not because it passed once at its merge. Rerun every merged package's sealed tests on the main branch on a schedule, and give the date of the last rerun beside the count of criteria proven (`factory/harness/interfaces.md`, the sealed rerun; being built). The rerun finds a package by the `Merge:` line under `## Release` in its `item.md`, which `merge.mjs` writes; a package merged by hand without it is left out of the proof.

ALL TESTS, ALL FAILURES. Every run, whole or the merge check, runs every step to the end and lists every failure; `--stop` is only for a builder's own loop. After a whole run on the main branch, every failure goes to its owner in one list, all are fixed in one batch, and then all tests run again.

BUILD FIRST, when test machines are short, on the owner's word recorded in `factory/decisions/`: tests are written and sealed and builds build to them, but no suite runs on the short machine; a package merges on a clear review and `merge-check.mjs --build-first` in a heavy slot; its criteria count as built, not proven, until a machine runs every test. Record when it ends.

PACKAGE SIZE. Use the same criterion cap as the gate, 15 by default. No minimum applies: a coherent journey determines the size. Change a project cap explicitly and consistently across briefs and FACTORY_MAX_CRITERIA.

A CHANGE TO THE PROCESS goes to a contrarian council, never straight in: first a study that measures (`factory/methods/throughput.md`), then a council whose seats each try to refute every proposal (`factory/council/process-change.md`), then a list of what needs the owner's word. Only what needs no word is yours to do.

STARTING AND STEERING. Record a session in the lane's `sessions.md` before you start it. Every brief states one goal, the files to read, the files it may change, the model, its token budget, the commands that prove it, and the commit and ten-line note it leaves. A budget is an estimate to report against, never a hard stop. Workers use helpers only for narrow reading and never start sessions. Do not poll: you are woken when sessions finish. Steer the session that has the context; stop one that leaves its files or repeats a failure, and restart it smaller.

COST. Plan, review and anything touching rights, safety, money or a send: the high tier. Sealed tests and the rest of the builds: the middle tier. Reading, searching and summarising output: the low tier. Read `factory/token-economy.md` once.

MERGE FIRST. A package with a clear review and a green CI is merged before any new seal, build or test-writing in its lane; you merge a green candidate the turn its request arrives.

PROOF. Before a step, the gate: `node factory/tools/gate.mjs work/<lane>/<package> --can-start tests|build|review|release`. CI only through the slot, from the main checkout's copy. Measure with `node factory/tools/throughput.mjs`. The seal: `node factory/tools/seal.mjs work/<lane>/<package> --check`. A review: one fresh session, ideally the other vendor, writes "clear" or a named rule. A merge: you, then check the main branch yourself.

STOP only when the queue is empty, something reserved needs the owner, or a limit the owner set is reached. Then `NOW.md` says why and what comes next, and you tell the owner in plain words what is on the main branch, what is not, the numbers and the last commit.
