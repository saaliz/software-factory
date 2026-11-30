# AGENTS.md — how any agent works in this repository

The entry point for every agent and tool. `CLAUDE.md` only points here. This file says which skill to use when; the skills hold how. Read this file, then the one skill for your job, then only what that skill names. Codex, Gemini and other tools: a skill is a file; read `.claude/skills/<name>/SKILL.md` by its path.

## 1. What this project is

<One paragraph: who it is for, what it does, the stack. Replace this line.>

## 2. Which skill, when

| You are about to | Use |
|---|---|
| Write a brief, ticket, prompt, skill, handoff or a question for someone | `writing-for-agents` |
| Break work down: milestones, journeys, work items, criteria, branches | `planning` |
| Write or change any code: backend (APIs, data, workers, models) or frontend (screens, clients, i18n, accessibility) | `coding` |
| Write, seal, run or judge tests, or record results | `testing` |
| Request, brief, do or act on a review | `review` |
| Run the line: slots, models, monitoring, heartbeat, landing, status, lanes | `project-manager` |
| Decide what is built and when it is done: requirements, release scope, the owner's decisions | `product-manager` |
| Answer a question no file answers | `council` |

A work item's steps have their own skills: `factory-spec`, `factory-sealed-tests`, `factory-build`, `factory-review` and `factory-release`. The gate says which is next: `node factory/tools/gate.mjs work/<item>`. The harness profile adds `factory-super`, `factory-lane` and `factory-heartbeat`.

## 3. Rules no skill can change

1. **Requirements come from one place:** `<where, for example docs/requirements/>`. Nothing in a test or in code adds one. When sources disagree, the higher one in this order wins: `<authority order, for example requirements > decisions > contracts > designs>`.
2. **The owner decides** anything irreversible, legal, financial, or about safety or personal data; any change to this file, to `factory/` or to a skill; and whether work is accepted. Agents never mark anything accepted or verified. Record the owner's exact words in `factory/decisions/`.
3. **A report is a claim.** Done means a command ran and printed it: give the command and its last lines. Not run is NOT RUN, never PASS.
4. **Never edit a sealed test, an applied migration or an accepted decision** to make something pass.
5. **One step, one context; scripts before models.** A step that needs no judgement is a script. A reviewer never runs on its author's model.
6. **Off limits:** `<environments, accounts, ports or data no agent may touch. Replace this line.>`

## 4. Where things are

`work/` the work items · `.claude/skills/` the skills · `factory/methods/` the methods the skills point to · `factory/decisions/rules.json` the decisions in force, one card each · `factory/tools/` the gate, seal, checks, decisions (`decisions.mjs`), runner (`run-agent.mjs`), monitor (`monitor.mjs`), heartbeat and token counter · `factory/council/SEATS.md` who sits · `factory/decisions/` what was decided · `factory/brief.md` the form of a brief.

## 5. Commands

<Replace this line with: compile/type/static/source/boundary commands; affected repair mappings and command; full test and sealed-test commands and their explicit delivery/release checkpoints; test folders; code folders; release command and version location; work-item base branch. Configure factory/affected.json before using the repair planner.>
