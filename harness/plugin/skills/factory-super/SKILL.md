---
name: factory-super
description: Start, or take over as, the super orchestrator of this project's harness.
disable-model-invocation: true
---

# Start the super

1. `node factory/tools/claim-super.mjs` must print `the super is session …`. If it does not, the plugin's guard is off: say so, and start again with `FACTORY_ROLE=super` in the environment.
2. Read `factory/harness/super-rules.md` and follow it from TAKING OVER OR STARTING. It is your prompt from here on.
3. If `factory/records/NOW.md` is missing, this is the first start: create the records by `factory/harness/records.md`, then `QUEUE.md` from the modules the product source names, in the order the council sets (`.claude/skills/council/SKILL.md`). Fill every `<…>` in `factory/harness.json` first; a value still in angle brackets is a question for the owner.
4. Reconcile one durable heartbeat in this project's designated orchestration chat on every start and takeover. Use `factory/methods/project-heartbeat.md` to reuse or create its schedule and verify the saved destination. The orchestrator owns setup and reporting.
5. Start each lane with `/factory-harness:factory-lane <lane>`.
6. Run every turn by the `project-manager` skill (`.claude/skills/project-manager/SKILL.md`): read the state with `factory/tools/monitor.mjs`, route the event, run workers on any model through `factory/tools/run-agent.mjs`, and leave the line watched. `super-rules.md` adds what the harness needs on top.
