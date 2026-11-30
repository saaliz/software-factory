# Durable agent inbox

The harness profile installs a project-local SQLite inbox for handoffs between agents, scripts and provider adapters. It requires Node 22.13 or later and a local filesystem. It uses the built-in SQLite module and needs no service or package installation. Run the CLI from the project or open an explicit root with `openInbox(root)`.

## Publish and dispatch

Save an event such as the following in `event.json`. Use a key derived from the originating receipt or stage revision. Reusing a kind and key with the same JSON payload returns the same event ID. A different payload for that identity is rejected. Include a new revision in the key when the work should run again.

```json
{
  "kind": "stage.completed",
  "key": "work/change-notification/build/revision-42",
  "payload": { "item": "work/change-notification", "revision": "revision-42" }
}
```

```sh
node factory/tools/inbox.mjs publish event.json
node factory/tools/inbox-dispatch.mjs watch factory/inbox-adapter.mjs
node factory/tools/inbox.mjs status
```

Use `publish -` to read JSON from standard input, `status ID` for a single delivery, or `once` with the same adapter for a bounded sweep. `status` lists the latest 100 events without payloads. It includes delivery state, attempts, a retry error and any acknowledgement receipt. Keep payloads and receipts at or below 64 KiB, and keep secrets out of event keys and errors.

The adapter is a reviewed local module selected when the dispatcher starts. It exports a `handlers` object whose own keys are event kinds and whose values are async or synchronous functions. The function receives `{ id, kind, key, payload }` and a second argument with an abort `signal`. Validate payload fields against project rules and obtain launch arguments, checkout and authorization from project sources. Event payloads cannot install routes or supply executable commands. Kinds without a configured route remain pending.

The watcher processes queued events on startup and wakes on publishes. It rescans every five seconds by default to catch missed notifications, delayed retries and expired claims. Applications can import `dispatchOnce(inbox, handlers, options)` and `watchInbox(inbox, handlers, options)` to embed that behavior in a supervisor. Close an embedded watcher with `await watcher.close()` before closing its SQLite connection. CLI watch prints counts when it handles events and stops on an interrupt. Agent and worker event formats can feed the producer API without running the dispatcher inside a model provider.

## Downstream acceptance and recovery

The dispatcher stores a claim and renews its lease while a handler runs. A handler returns a JSON receipt only after the downstream system has durably accepted the action. The dispatcher records the receipt and acknowledges the event under that claim. Failures remain retryable and stale owners cannot acknowledge a reclaimed event. A lost lease aborts the handler signal, and the downstream idempotency key protects against overlapping attempts.

Use `event.id` as the downstream idempotency key. A typical launch adapter inserts or obtains one durable downstream job under a unique constraint on that key, then returns the job's existing run ID. The job system owns starting and recovering that job. If the dispatcher crashes after durable acceptance and before acknowledgement, a restart replays the same ID, retrieves its existing receipt and acknowledges the inbox. An adapter that spawns a process and writes a receipt afterward leaves an ambiguous crash window. A launch marker created before spawning can also survive without a child. A production adapter needs a downstream launcher that can reconcile both cases or a durable queue as the acceptance boundary.

SQLite data and the wake hint live in `tmp/ci/factory-inbox/`. Keep the database and any SQLite sidecars together on the same machine, and keep the project directory accessible only to trusted local users. A failed wake hint cannot undo a committed delivery. Keep acknowledged rows for replay protection. Each project decides what its handlers are authorized to launch and when they are enabled.
