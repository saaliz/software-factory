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
| prepare_next_step | Open the named lane brief. Verify the project prerequisites and budget before dispatch. |

An active supervisor uses `beat` each loop. Pipe a short owner note to `handoff` before switching operator. Another process calls `takeover` to read that note and recompute actions from current records. A stale heartbeat remains visible until an active supervisor publishes a beat. The handoff records context; it grants no access, merge authority or permission to change protected requirements.

Routine routing, evidence lookup and deduplication run in Node. Use a smaller model for those tasks or process the JSON directly. Route unresolved rights, tenancy, safeguarding or domain decisions to the project's designated higher-effort seat or human owner. Reuse one recorded ruling across retries.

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
