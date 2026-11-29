# Run the supervising seat with any model

When the owner starts a time-boxed delivery trial, follow `factory/methods/delivery-trial.md`. Carry its deadline and proof pointers in the existing handoff so the next operator can deliver the measured result.

Start from the project's existing seat assignment. From the project root, run:

```
node factory/tools/supervise.mjs takeover
node factory/tools/supervise.mjs next 1
```

Both commands return local JSON. A human, small local model, API agent or CI coordinator can consume it. The default next response includes up to three actions. Request one to minimize context, or use `next 3 B` for a named lane. The total tells you when more actions remain. No vendor credentials, host plugin or previous conversation are needed for this loop.

| Action | Operator move |
|---|---|
| read_question | Read only the named question with `question RUN ID`. Consult the named source and seat. Pipe the answer on stdin to `answer RUN ID`. The worker marks its own resumption. |
| triage_failure or review_proof | Inspect the named evidence. Acknowledge ownership with `ack RUN`. Route the fix and required proof through the normal project gates. Record the disposition before `resolve RUN`. |
| verify_worker or inspect_relay | Verify liveness or the recorded relay error. Refresh the observation from evidence. |
| inspect_project_mailbox | Open the named message in the project's existing mailbox. Use its documented reply path. |
| review_completed_work | Verify the returned revision and receipt. Retire the completed reservation, record the disposition and publish the successor or hold before acknowledging the return. |
| reconcile_unclaimed_successor | Inspect the named item and its exact worker or job. Claim eligible work through the project launcher, recover an existing attempt, or record the missing evidence and who can supply it. |
| inspect_merge_queue | Repair an unreadable queue publication. Independent lanes still report their own actions. |
| prepare_next_step | Open the named lane brief. Verify the project prerequisites and budget before dispatch. |

An active supervisor uses `beat` each loop. Pipe a short owner note to `handoff` before switching operator. Another process calls `takeover` to read that note and recompute actions from current records. A stale heartbeat remains visible until an active supervisor publishes a beat. The handoff records context; it grants no access, merge authority or permission to change protected requirements.

Routine routing, evidence lookup and deduplication run in Node. Use a smaller model for those tasks or process the JSON directly. Route unresolved rights, tenancy, safeguarding or domain decisions to the project's designated higher-effort seat or human owner. Reuse one recorded ruling across retries.

## Handoff between workers

Before the worker finishes, identify the next owner and the condition under which work can start. On return, use the same receipt to update the lane and release records. Publish the successor before acknowledging the completed return. Include a local evidence pointer and record when the predecessor was accepted and when the successor actually claimed the work.

Publish a `handoff` in the existing lane plan (`signals.mjs lane LANE plan.json`) or on the work item in `tmp/ci/main-merge-queue.json`. Use the queue for multiple concurrent items in a lane. Include the lane on queue items so a claim can be checked against the correct lane before its worker starts. A project can use its own lane names. For example, an item waiting for release might contain these fields:

```json
{
  "lane": "payments",
  "handoff": {
    "owner": "acceptance reviewer",
    "run": "refund-proof-17",
    "next": "Verify the refund on the integrated candidate",
    "activity": "Independent acceptance",
    "releaseEligibility": "Waiting for acceptance",
    "lastFull": "17 of 19 criteria passed on revision 6fae925"
  }
}
```

A verified, fresh lease for that run or a fresh observation of the named native `slotLabel` in the same lane accounts for the assignment. A queued slot is waiting for capacity. A reservation, registration alone, stale lease or unrelated busy lane leaves the handoff actionable. Check the original attempt before relaunching.

Give each unfinished item in a lane a distinct job label. A project adapter can publish its currently observed jobs with `node factory/tools/signals.mjs jobs jobs.json`. Supply the full array of this project's observations with `lane`, `label` and `state` (`queued`, `running` or `needs_answer`), and publish an empty array when they have ended.

For a hold, set `handoff.hold` with `owner`, `since` (the original timestamp), `reason` and `resumeOn` (the event that permits another attempt). An optional `retryAt` timestamp makes a hold actionable on the first check at or after that time. The project adapter or owner replaces the hold when its event arrives. Routine updates to the same lane plan preserve its handoff and the start of an unchanged hold. An explicit `handoff: null` clears it. Mark a terminal queue item merged or retire its lane plan as idle.

The existing scheduler runs `heartbeat.mjs` across all lanes. Unclaimed work reappears on every check until resolved. A successor's real start, a new actionable failure or a complete hold determines the next move. A project's normal event-driven supervisor can call `supervise.mjs next` immediately on a return and use the scheduled heartbeat as fallback. Fresh installs ship these tools. For an existing installation, reconcile the updated harness scripts and documentation with local adapters, since the installer preserves existing files.

For an inherited hold whose original start is unknown, record `since: null` and `observedSince` with the first verified observation. Keep that timestamp through refreshes and report the historical duration as unknown.

## Other worker runtimes

A wrapper around any model or normal executable may emit one UTF-8 JSON object per stdout line. Set `protocol` to `factory` in the worker spec. The optional `vendor` field may name any provider. Send diagnostics to stderr. The checkout in the first event comes from an actual in-worker directory check.

```jsonl
{"schema":"factory/worker-event@1","type":"started","checkout":"/absolute/verified/checkout"}
{"schema":"factory/worker-event@1","type":"needs_answer","id":"revision","body":"Which verified revision should I use?"}
{"schema":"factory/worker-event@1","type":"resumed","id":"revision"}
{"schema":"factory/worker-event@1","type":"proof","gate":"unit","revision":"abc123","passed":4,"failed":0,"evidence":"tmp/ci/unit.json"}
{"schema":"factory/worker-event@1","type":"result","exitCode":0}
```

The worker reads the reply from its run mailbox before sending resumed. It may emit a heartbeat during long work. A missing result, invalid stream, checkout mismatch or nonzero process exit produces a failure. Existing Codex JSONL and Claude stream-json adapters use the same supervisor, board and retention. A new provider only needs a local adapter that emits this event format, or it can use the signal CLI directly.
