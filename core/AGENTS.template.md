# AGENTS.md — how any agent works in this repository

The entry point for every agent and tool. `CLAUDE.md` only points here. This file says which skill to use when; the skills hold how. Read this file, then the one skill for your job, then only what that skill names. A skill is a file: any agent can read `factory/skills/<name>/SKILL.md` by its path; host discovery copies (`.claude/skills/` by default) are optional. On a new project, start with `factory/skills/factory/references/onboard.md` to ask questions, fill `factory/project.md` and select the project's council.

## 1. What this project is

<One paragraph: who it is for, what it does, the stack. Replace this line.>

## 2. Which skill, when

| You are about to | Use |
|---|---|
| Write a brief, ticket, prompt, skill, handoff or a question for someone | `writing-for-agents` |
| Break work down: milestones, journeys, work items, criteria, branches | `planning` |
| Give a requirement its tables, permissions, connections, screens and words before it is built | `design` |
| Own migration numbers, schema, shared records and the shared database when several build at once | `data-coordinator` |
| Write or change any code: backend (APIs, data, workers, models) or frontend (screens, clients, i18n, accessibility) | `coding` |
| Write, seal, run or judge tests, or record results | `testing` |
| Build one work item as its builder session | `builder` |
| Request, brief, do or act on a review | `review` |
| Approve (seal) a gated item's tests, pass or fail its build, or check a build brief against the register | `verify` |
| Run the line: slots, models, monitoring, heartbeat, landing, status, lanes | `project-manager` |
| Decide what is built and when it is done: requirements, release scope, the owner's decisions | `product-manager` |
| Answer a question no file answers | `council` |

A milestone is cut into work items by the `factory` skill's `references/slice-tickets.md`, facts checked first. A work item's steps have their own references in the `factory` skill: `references/spec.md`, `references/sealed-tests.md`, `references/build.md`, `references/review.md` and `references/release.md`. The gate says which is next: `node factory/tools/gate.mjs work/<item>`. The harness profile adds `factory-super`, `factory-lane` and `factory-heartbeat`.

A build runs in layers, each with its reference in the `factory` skill: `references/seams.md` (seams and contracts), `references/integrate.md` (integration wiring, and again once behaviour is complete), `references/migrations.md` (data migrations when needed) and `references/business-logic.md`, with `references/backend.md` for backend depth (`factory/methods/layered-build.md`). `factory` explains the whole, `references/onboard.md` starts a new project, and `references/orchestrate.md` and `references/process.md` run and explain the stages.

## 3. Rules no skill can change

1. **Requirements come from one place:** `<where, for example docs/requirements/>`. Nothing in a test or in code adds one. A gap goes to the council (`factory/skills/council/SKILL.md`). When sources disagree, the higher one in this order wins: `<authority order, for example requirements > decisions > contracts > designs>`.
2. **One step, one context.** A fresh worker receives its step's brief and sources, without the whole orchestrator history. Keep the builder's context for fixes within that build step; the review and independent QA use fresh contexts that did not build. A session never runs on into the next step: its caller starts the next one.
3. **Read what your step names, nothing more.** Search first; read ranges, not whole files; send long output to a file and search it.
4. **The owner decides** anything irreversible, legal, financial, or about safety or personal data; any change to this file, to `factory/` or to a skill, except reviewed impact bindings in `factory/affected.json` for repairs already within the step's allowed scope (that exception changes no verification policy or gate); and whether work is accepted. Agents never mark anything accepted or verified. Record the owner's exact words in `factory/decisions/`. Everything else: decide, and write down what you decided in `factory/decisions/`.
5. **A report is a claim.** Done means a command ran and printed it: give the command and its last lines. Not run is NOT RUN, never PASS.
6. **Never edit a sealed test, an applied migration or an accepted decision** to make something pass. A sealed test that looks wrong goes to the independent test writer for a seal review (`project-manager` skill, section 4), never to the builder.
7. **Scripts before models.** A step that needs no judgement is a script and costs no tokens. A reviewer never runs on its author's model.
8. **No helpers** unless a brief or a skill allows one, and then only for what it names.
9. **Names, not codes,** in everything a person reads.
10. **Stop rules.** A step that fails three times gets an independent audit of its requirement, its test and its code; there is never a fourth round, and a failure never raises the model tier. Past its budget, a session writes one line with the spend and what remains, and asks. At about 150k tokens of context (the threshold is set in the project profile) a session finishes its step, writes the ten-line hand-over (`project-manager` skill, section 8) and restarts fresh; `tokens.mjs --over <threshold>` lists the sessions past it. A coordinating session routes on the middle tier.
11. **Off limits:** `<environments, accounts, ports or data no agent may touch. Replace this line.>`

A rule that names a setting applies only where that setting is on: the answers under "What applies here" in `factory/project.md`, and the settings files under `factory/`, each off when absent.

## 4. Where things are

`work/` the work items · `factory/skills/` the skills (host copies in `.claude/skills/` by default) · `factory/methods/` the methods the skills point to · `factory/decisions/rules.json` the decisions in force, one card each · `factory/tools/` the gate, seal, checks, decisions (`decisions.mjs`), runner (`run-agent.mjs`), role hook (`rolehook.mjs`), review cap (`reviewcap.mjs`), kit check (`kitcheck.mjs`), monitor (`monitor.mjs`), verify (`verify.mjs`, reading `factory/line.json`), heartbeat and token counter · `factory/council/SEATS.md` who sits · `factory/decisions/` what was decided · `factory/brief.md` the form of a brief.

## 5. Commands

<Replace this line with: compile/type/static/source/boundary commands; affected repair mappings and command; full test and sealed-test commands and their explicit delivery/release checkpoints; test folders; code folders; release command and version location; work-item base branch. Configure factory/affected.json before using the repair planner.>
