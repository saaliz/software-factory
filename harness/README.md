# The harness profile

For concurrent work with clear ownership and resumable supervision. One **super orchestrator** coordinates the whole and owns merges; **lane orchestrators** run bounded work through independent builder, acceptance and review contexts, with CI through machine slots. A second model provider is optional. It reuses the portable skills, profile, work items, gate, seal, methods and tailored council.

Start with the `factory` skill's `references/onboard.md`, then the `factory` skill's `references/orchestrate.md`. The default implementation order is seams/contracts, integration wiring, data migrations when needed and business logic, followed by independent acceptance. Tests-first remains supported. The gate enforces lifecycle/proof checks; the orchestrator inspects internal layer evidence. Third-party skills named in older briefs are optional depth; `references/backend.md` and the other references of the `factory` skill supply the portable workflow.

## Install

```bash
node init.mjs path/to/your/project --profile harness
```

It never overwrites a file. Beyond the light profile it writes `factory/harness.json`, `factory/harness/` (the super's rules, the lane brief and handover, the records' forms, the step briefs, the heartbeat, the lessons), `factory/tools/slots.mjs`, `side-by-side.mjs`, `heartbeat.mjs`, `throughput.mjs`, `waits.mjs`, `sources.mjs`, `claim-super.mjs`, the merge tools (`merge-check.mjs`, `merge.mjs`, `merge-main.mjs`), the package tools (`package-tests.mjs`, `sweep.mjs`) and `config.mjs`, which they share, `factory/records/`, `.claude/settings.json` with the plugin on, and `.claude/settings.local.json` naming this kit's folder as the marketplace. That second file is this machine's own and `.claude/.gitignore` keeps it out of git, so no machine's path is committed: on another machine, run the installer there too and it adds that one file. Add `--marketplace <owner>/<repo>` to name a GitHub copy of the kit in the shared file instead, with no local file. Then:

1. Fill in `factory/harness.json`, the first rows of this table before the first session and the rest when you reach the part that reads them. A value left as its `<…>` counts as not set: its step is skipped, never run, and a tool that cannot work without a setting refuses and names it.

   | When | Settings | Read by |
   |---|---|---|
   | Before the first session | `mainBranch` (the template says `main`; write your own if it differs) | the guard, which refuses every merge and push without it; `heartbeat.mjs`, `sources.mjs`, `sweep.mjs`, `merge.mjs`, `merge-check.mjs`, `merge-main.mjs`, `throughput.mjs`, `orphans.mjs`, `preflight.mjs`, `reviewcap.mjs`, `kitcheck.mjs --harness` |
   | Before the first session | `work`, `sources` (where the requirements, designs and decisions live), `sourcesCheck.code` (the folders of hand-written code) | the super's rules and the step briefs; the guard; `throughput.mjs`; `sources.mjs`, which refuses without `sourcesCheck.code` |
   | Before the first build | `commands.tests`, `commands.compile`, `commands.build`, `commands.packageTests` | the agents, through `factory/harness/interfaces.md`; `merge.mjs` (the build); `package-tests.mjs` |
   | Before a second lane starts | `lanes`, `slots`, `commands.ci`, `ciPattern` | `slots.mjs`; the guard that sends CI through a slot |
   | Before the first merge by the super | `mergeCheck`, `merge`, `generated.paths` | `merge-check.mjs`, `merge.mjs`, `merge-main.mjs` |
   | When you want them | `sweep` (patterns in your own language's spelling), `services`, `forbiddenPaths`, `disk`, `migrations.pattern`, `skills.hosts` | `sweep.mjs`, the super's rules, the guard, `disk.mjs`, `preflight.mjs`, `skills.mjs` |

   The guard's switches (`hooks`), `largeContextTokens` and the heartbeat's numbers work as installed. `project`, `owner` and `vendors` are read by people and agents, not by a tool.
2. In Claude Code, trust the folder, run `/plugin` and install `factory-harness` from the `software-factory` marketplace (or `claude plugin marketplace add <this kit>` and `claude plugin install factory-harness@software-factory`).
3. Start the super: `/factory-harness:factory-super`, or `claude --agent factory-harness:factory-super`.
4. For a provider-independent supervisor or a small local model, use [the short supervision loop](templates/supervision.md). For supervised workers, use [worker signals](templates/worker-signals.md) for Codex or Claude output, restart-safe questions, and bounded log retention.

   For asynchronous handoffs, use the [durable agent inbox](templates/inbox.md) with a reviewed project adapter and Node 22.13 or later.
5. At first start and takeover the project orchestrator registers one heartbeat in its own chat, verifies the saved target and reports verified pickups there. See `factory/methods/project-heartbeat.md`.
5. Configure the common `factory/affected.json` before repair verification: exact reviewed before/after Git blob bindings, focused regressions and direct contracts (`factory/methods/affected-testing.md`). `commands.repair` names the planner/runner; `commands.compile` names compile/static checks. Use heavy slots for repairs and full CI at the existing candidate/release checkpoints. Node exact files are supported; other adapters refuse until implemented and tested by the project.

The gate, the scaffold and the contract tests depend on the stack: the kit ships what each must do (`templates/interfaces.md`), and a project names its own commands.

## What is in it

| Path | What |
|---|---|
| `plugin/agents/` | super, lane, test writer, builder, fresh reviewer, panel; each a few lines pointing to its brief |
| `plugin/skills/` | `factory-super` (start or take over), `factory-lane` (start a lane), `factory-heartbeat` (one beat); each loads only when called |
| `plugin/hooks/` | `guard.mjs`, six guards behind switches; `guard-hosts.mjs`, the same guards for agents other than Claude Code; and their tests |
| `plugin/scripts/` | the slot script, the runner for test suites side by side, the heartbeat, the throughput measure, the measure of who waited on whom, the sources check, the super's claim, the merge check, the super's merge, a lane's merge of the main branch, one package's sealed tests, the sweep, and their tests; installed into `factory/tools/` |
| `templates/` | `harness.json`, the super's rules, the lane brief and handover, the records, the heartbeat, the interfaces, the lessons (each failure seen and the fix that stopped it), and six step briefs |

## The merge tools and the package tools

| Command | Who | What it holds |
|---|---|---|
| `slots.mjs heavy|ci --label <module>-<package>-<step> -- <command>` | every heavy job | first come, first served by ticket; a lane holds at most `slots.laneHeavy` heavy slots (the super and a job that runs alone exempt); a file not touched for two minutes is dead, whatever its process id |
| `package-tests.mjs work/<lane>/<package>` | builder, lane | one package's sealed tests, never the whole suite, in a heavy slot |
| `sweep.mjs work/<lane>/<package>` | builder, before review reading 1 | four kinds of defect by script, pasted into `3-build.md`; advisory |
| `merge-main.mjs` | lane, once per candidate | the main branch merged in; generated conflicts settled by its side and the scaffold |
| `merge-check.mjs [work/<lane>/<package>] [--build-first] [--stop]` | lane, every branch | every step to the end; a record naming the tip and a five-line request |
| `merge.mjs <branch> [--package work/<lane>/<package>]` | the super | refuses a dirty tree, a check not on the tip, a merge that is not clean; the Merge line, stale modules regenerated, the records, the main branch built |

Each is configured in `factory/harness.json` (`commands`, `mergeCheck`, `lanes`, `generated`, `merge`, `sweep`) and its first lines say how. The failures they hold off are in `templates/lessons.md`.

## The hooks

Each is on by default. Switch one off in `factory/harness.json` (`hooks.<name>: false`) or for one session with `FACTORY_HOOK_<NAME>=off`. A project with no `factory/harness.json` is left alone; a guard that errors lets the call through.

| Hook | Refuses | Switch |
|---|---|---|
| `sealedTests` | an edit to a file any `seal.json` under `work/` holds, or a new file in a sealed folder; a shell command that names one and writes | `SEALED` |
| `mainBranch` | `git merge` on the main branch, a push to it, `gh pr merge`, from any session but the super's (its claim, or `FACTORY_ROLE=super`) | `MAIN` |
| `ciThroughSlot` | a command matching `ciPattern` that does not run through `slots.mjs ci` | `CI` |
| `forbiddenPaths` | any tool call naming a path in `forbiddenPaths` | `FORBIDDEN` |
| `largeContext` | nothing; warns the session and the person once each time the context passes another `largeContextTokens` | `CONTEXT` |
| `skillForJob` | nothing; reminds the session, once for each job, when it starts a job listed in `factory/skill-jobs.json` and has not read that job's skill | `SKILL` |

**The skill reminder.** A session picks a skill from one line of description, and a worker follows its brief, so a job is often started without the skill that covers it. `factory/skill-jobs.json` lists the project's jobs (`factory/skill-jobs.example.json` shows the form): a `name`, the `skills` that cover it, and what starts it, as a regular expression for a shell `command`, for the `path` of a file the job writes, or both. After each call the guard keeps which skills the session has read: a `SKILL.md` it opened or printed, a skill it loaded by name, and, in Claude Code, one the person called by slash command. The first time the session starts a listed job with none of its skills read, the guard tells it which file to read, once for that job. One of the skills is enough; a job with `"needs": "all"` is reminded of each one still unread. It never refuses a call. A subagent is counted on its own, and a brief that only names the skill's file is not a read. The list is empty as installed, so the guard says nothing until a project fills it.

The reminder needs only that file, so it also runs on the light profile, where the five guards above stay off. There Claude Code has no plugin to run it: `node factory/tools/guard-hosts.mjs install claude --post-only` adds the one hook, after each call, to `.claude/settings.json` beside the project's own. A project that uses the plugin never runs that command, or the guards would run twice.

Known limits: the shell checks read the command's text, so a write through a script file, or a merge through an alias, passes. The super's claim guards against mistakes, not a hostile session. A deliberate reseal runs with `FACTORY_HOOK_SEALED=off` and says why: `seal.mjs work/<item> --reseal "<why>" <paths>`; a second seal without a reason is refused, and `--check` prints every reseal.

### The same guards on other agents

Claude Code runs the guards from the plugin. Every other agent runs the project's own copy, `factory/tools/guard.mjs`, which `init.mjs --profile harness` installs. One command puts it in an agent's hook file, beside any hooks already there (`remove` takes it out, `status` lists where it is):

```bash
node factory/tools/guard-hosts.mjs install codex cursor gemini
```

| Agent | Where the guards go | State |
|---|---|---|
| Claude Code | the plugin's `hooks.json` | Sealed-test and main-branch guards refused once each in a live headless session |
| Cursor, its app and its terminal agent | `.cursor/hooks.json` | Sealed-test and main-branch guards refused once each in a live run of the terminal agent, 21 December 2026 |
| Codex | `.codex/hooks.json` | Tested here against the hook call Codex documents; not yet run live |
| Gemini CLI | `.gemini/settings.json` | Tested here against the hook call Gemini CLI documents; not yet run live |
| An agent with no hook file, a wrapper script, a person | no file: `node factory/tools/guard.mjs check --command "<command>"`, or `--write <path>`, or `--read <path>` | Tested here. Exit 0: go on. Exit 2: refused, with the reason on stderr |

The rules are the same on every agent, because one script holds them; only the reading of the call and the form of the answer differ.

- **Trust comes first.** Each agent runs a project's hooks only after the person trusts them, and `install` prints that step for each agent and never takes it. Until then the agent skips the guards and, at most, prints a warning: Codex did exactly that in a live run on 21 December 2026, and changed a sealed test.
- **The context warning** reads the session's log. Claude Code's and Codex's are read; Cursor's holds no token count, and Gemini CLI's is not read, so those sessions get no warning.
- **No hook file is written for OpenCode.** Its plugins are code in its own runtime, not a command; a plugin there can call `guard.mjs check`.
- **A hook sees only the calls its agent sends it.** An agent may leave some tools out; the gate and the role check at the commit (`rolehook.mjs`) are still the check.

## Tests

```bash
node --test "harness/plugin/hooks/*.test.mjs" "harness/plugin/scripts/*.test.mjs" init.test.mjs
```

## Status

The harness generalizes how its first project runs today: its rules, briefs, slots and heartbeat have run that project's lanes since 14 November 2026. Which part is running there, measured or tested in the kit is in [Status](../docs/status.md#harness-profile).
