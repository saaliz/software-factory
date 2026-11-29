# Worker signals

From the project root, run `node factory/tools/signals.mjs watch` as the local relay and board publisher. It refreshes every minute. The active supervisor runs `node factory/tools/signals.mjs supervisor` on each supervision loop. The watcher and the ordinary factory heartbeat can relay messages while the supervisor is offline. The factory heartbeat reports work needing attention through its existing findings and optional wake command.

## Publish a worker stream

Use a unique run ID for each execution. Launch with `node factory/tools/worker-run.mjs build-42 worker.json`. The launcher reads the following project-local specification, starts the executable in its registered checkout with the arguments supplied, and captures stdout and stderr separately. Choose a native executable or a Node CLI entry point on Windows. Preserve the project's existing sandbox, model, approval and budget arguments. A project with an established launcher can integrate the observer directly and keep its existing command construction.

```json
{
  "vendor": "codex",
  "lane": "delivery",
  "owner": "delivery lead",
  "checkout": "tmp/worktrees/delivery",
  "role": "builder",
  "executable": "codex",
  "args": ["exec", "--json", "-s", "workspace-write", "Execute git rev-parse --show-toplevel alone as your first command, then follow the local build brief."]
}
```

For Claude Code use `"vendor": "claude"`, the Claude executable, and `["-p","--verbose","--output-format","stream-json","Execute git rev-parse --show-toplevel alone as your first command, then follow the local build brief."]` with your normal permission settings. Codex publishes command results as JSONL on stdout. Claude publishes assistant tool calls and matching user tool results. The adapter joins Claude's result to its call ID. Keep the first shell command separate. A project without Git can verify its directory with `pwd` or `(Get-Location).Path`. An absolute path matching the registered checkout establishes the start. An outer process exit of zero can still produce a launch failure.

For a pre-existing Codex capture, register the run and use `node factory/tools/codex-signals.mjs build-42 tmp/ci/captured.jsonl 0` with the actual outer exit code. For a new vendor, import `signals(root)` from `factory/tools/signals.mjs`, or use its CLI. Register with `register RUN spec.json`, report `started RUN ABSOLUTE_CHECKOUT` using the worker's observed path, refresh a live lease with `touch RUN`, and close with `finish RUN result.json`. Record the exit code, project-relative evidence path, reason, and a stable incident category. Use a fresh ID on retry. Each project has its own run registry. Only its registered checkouts inside the project can exchange mailbox files.

## Questions, proof and acknowledgements

The wrapper supplies FACTORY_RUN_ID and the checkout-relative FACTORY_MAILBOX in the child environment. Include the run ID in the brief for workers whose sandbox filters the environment. The worker atomically publishes `tmp/ci/factory-mail/RUN/worker-inbox/QUESTION.md` in its own checkout. Write a temporary file and rename it after closing. Use a unique lowercase ID (letters, digits, hyphen and underscore) and keep each question within 64 KiB. The relay preserves the request in the supervisor's `tmp/ci/factory-signals/mail/RUN/requests/`. Read the request locally. Pipe the answer to `node factory/tools/signals.mjs reply RUN QUESTION`. The relay delivers an immutable `worker-outbox/QUESTION.md` in that run's mailbox. After consuming it and resuming, the worker creates `worker-resumed/QUESTION.ack`. Replaying a delivery keeps one copy. The worker uses the question ID as its consumption key if its own work has side effects.

Use `proof RUN proof.json` for a completed gate. Include gate ID, revision, integer passed and failed counts and project-relative evidence. Give each execution a distinct run ID to keep successive verdicts. Use `ack RUN` when an owner takes a failure, and `resolve RUN` when its disposition is recorded. The PM board reads the versioned `tmp/ci/signals.json` and shows the running-builder count, supervisor freshness, incident owners, question states and proof. It receives no mailbox bodies or raw transcripts.

## Log rotation and retention

The launcher rotates stdout and stderr independently at **1 MiB per segment**, with **four segments per stream** by default (up to 8 MiB of captured streams per run). Each stream uses its base filename and numbered older segments. The parser reads the original stream before relying on any stored segment; it reconstructs split UTF-8 and JSON lines across chunks. Input records above 4 MiB are skipped to bound parser memory. They cannot establish a verified checkout.

The watcher trims captured streams after **seven days** for completed runs. It retains raw segments for unresolved incidents, outstanding questions, relay errors and unacknowledged failed proof. Run receipts, proof, messages and acknowledgements survive trimming. A supervisor can trigger retention with `node factory/tools/signals.mjs trim`. Override `workerSignals.log.bytes`, `workerSignals.log.segments`, `workerSignals.retentionDays` and `heartbeat.supervisorStaleMinutes` in the project harness configuration. No scheduler or account setting changes are needed. Use a local filesystem supporting atomic rename and hard links; access to transcripts and private mailbox files follows the project directory's operating-system permissions.

## Live lane board

The supervisor can record an idle lane or a dependency or repair hold with `node factory/tools/signals.mjs lane LANE plan.json`. The plan contains name, owner, state, reason and next. Plan states are ready, blocked, waiting for dependency and idle. Live worker leases, pending questions, confirmed failures and live driver jobs determine the current display alongside this plan. A project adapter may publish observed driver jobs with `signals(root).jobs(rows)`, using lane, label and state (running, queued or needs_answer). Publish an empty list when the observed work finishes. A supervisor bridge may pass its genuine observation timestamp to `supervisor(timestamp)`; a watcher must never manufacture a new supervisor heartbeat.

For a project launcher that provides its own complete command, brief and sandbox arguments, use the native executable prefix `node factory/tools/worker-prefix.mjs ABSOLUTE_ROOT RUN LANE OWNER VENDOR EXECUTABLE`. The existing launcher appends its usual arguments and supplies its usual stdin. Output continues to its own accounting logs and the bounded signal logs. Only the signal logs follow factory retention.
