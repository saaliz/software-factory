# The heartbeat

The project orchestration chat owns one heartbeat. New installations default to ten minutes and can set `heartbeatMinutes` in `factory/harness.json`. The stock check reads worker returns, evidence of successor pickup and progress toward a merge.

```bash
node factory/tools/heartbeat.mjs
```

prints `ok: last merge <n> minutes ago` (exit 0), or `act:` and one line per finding (exit 1). With `--then "<command>"` it runs the command only when there is a finding. The findings, each with its threshold under `heartbeat` in `factory/harness.json`:

| Finding | Default | What the super does |
|---|---|---|
| no merge on the main branch | 2 hours | finds why: which package is nearest, what holds it |
| a CI running | past 40 minutes | checks it; stops it if it is hung, and reruns it |
| a job waiting for slots (`waiting-<pid>.json`) | past an hour | names its cause in `NOW.md` |
| a green CI in the slot log after the last merge | any | chases its merge request |
| a slot whose process is gone, or whose file is not touched for two minutes | any | clears it |
| a lane named in `lanes` holding no slot, waiting for none, with no job ended | an hour (`idleLaneMinutes`) | nudges it with its next package, or names what blocks it in `NOW.md` |
| a completed worker return, ready lane, or expected successor without a fresh claim or documented hold | each check | inspect the exact item with `supervise.mjs next`, retire the completed reservation and dispatch or record the hold using `factory/harness/supervision.md` |

The beat itself is the skill `/factory-harness:factory-heartbeat`: read the findings, act on each, note each in `NOW.md`, write one line to `heartbeat.log`, end.

ONE HEARTBEAT. The super runs the only one; a lane runs none and is nudged by it. On the first project lanes that each kept a timer spent their turns on status notes that needed no reply (QUIET SUPER in `factory/harness/super-rules.md`).

## Register the project schedule

At first start and takeover, follow `factory/methods/project-heartbeat.md` in the project orchestration chat. Reuse the existing project schedule when available. The scheduler delivers into that chat and identifies the scheduled wake. The orchestrator recovers pending reports even when the board is quiet.
