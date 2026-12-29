# The project orchestration heartbeat

State: trial on one project since 2026-11-30, review by 2027-01-05

Trial review, 24 December 2026: A ten-minute check-in with an hourly heartbeat kept the line watched, but a timer alone left lanes idle until the next check and woke a builder with nothing to do. Events that wake the checker at once, with the timer as a safety net, fixed both. Watch: an urgent message only wakes the builder if its subject carries the agreed word; any other word waits up to a half hour.

## Start or take over orchestration

In both Factory profiles, the designated project orchestrator sets up its heartbeat on first start and verifies it on takeover. Do this as part of starting supervision, without waiting for the owner to ask. A worker, lane, installer or shared Factory maintenance chat leaves registration to the project's orchestration chat.

1. Verify the orchestration seat from the project's assignment. Get the stable ID and assigned project folder of that chat from the host. From that folder run `node factory/tools/project-heartbeat.mjs plan CHAT_PROJECT_FOLDER CHAT_ID`. Pass the absolute path as one argument. Use the registered project folder for the heartbeat even when workers build in linked worktrees.
2. Inspect the host's schedules. Pass their observed `id`, `name`, `kind`, `status`, `targetThreadId` and `prompt` as a JSON array on stdin to `node factory/tools/project-heartbeat.mjs reconcile CHAT_PROJECT_FOLDER CHAT_ID`. Supply the existing automation ID as a final argument if recorded, or after identifying a legacy schedule by its project and target. The result selects create, update or reuse. An authorized chat takeover retargets the existing schedule by ID. Resolve uncertain ownership or duplicate schedules in the host before continuing.
3. An `inspect` result lists existing heartbeats in that chat whose purpose is unclassified. Read their purpose, supply the confirmed project schedule ID, or exclude confirmed unrelated schedules and repeat reconciliation. For `create` or `update`, use the host's scheduling action. In Codex use **Automations** with heartbeat kind, thread destination and the explicit orchestration chat ID. Use the reconciled prompt. For a new heartbeat use the plan's name and interval. Preserve an existing cadence, native check-in, tasks and notification settings. For `reuse`, go straight to verification. Re-read the persisted schedule. If the host cannot deliver to that chat, record the missing capability in the project and leave activation pending.
4. After a host change, reconcile its fresh inventory again. Expect `reuse` for exactly one project heartbeat. Pass that schedule's observed fields `id`, `kind`, `status`, `targetThreadId` and `prompt` as JSON on stdin to `node factory/tools/project-heartbeat.mjs verify CHAT_PROJECT_FOLDER CHAT_ID`. Record the verified automation ID and target in the project's existing supervisor record. Reuse them after a restart.

## Verify and report a handoff

On a genuine scheduler wake, match the automation and receiving chat IDs from the host to the project's registered route. If they disagree, the orchestrator repairs routing before operating the queue. Run the project's native check-in once. The stock harness uses its heartbeat command. The light profile uses `node factory/tools/supervise.mjs check` (exit 0 is quiet, 1 has actions, 2 is a check error). Read existing board and receipt data to finish recovery after a partial check.

For each newly detected worker return, identify the work item, predecessor run, actual return time, receipt and revision. Record when the scheduled check first found it. Follow the ordinary gate. Verify that the successor actually started, or that the wake recorded a hold with an owner, reason and resume condition. A queued job, synthetic test, manual check or successor that already started before detection is insufficient evidence of a heartbeat-triggered start. Keep incomplete verification pending for the next wake.

Read the native receipts to verify their contents. Pass the following fields as JSON on stdin to `node factory/tools/project-heartbeat.mjs pickup CHAT_PROJECT_FOLDER CHAT_ID`. Use the scheduler's envelope and the observed native times, including time zones.

| Field | Source |
|---|---|
| `schedule` | The verified host schedule fields from setup |
| `wake` | Host event kind `heartbeat`, automationId, targetThreadId and wake time `at` |
| `item`, `revision`, `returned` | Work item and revision, plus the predecessor's `run`, return time `at` and `evidence` pointer |
| `detectedAt`, `detectionEvidence` | Time the scheduled check found the return and the check-in receipt identifying it |
| `outcome` | Action time `at` and `evidence`, with either state `started` and successor `run`, or state `held` and its `owner`, `reason` and `resumeOn` |

Use project-relative receipt paths. For external CI, the project's local verification record can carry the original job and artifact references. The command checks receipt availability, the destination, time order and outcome fields. It returns the pickup duration and a stable report reference. Save the pending result in the project's existing supervisor record before acknowledging the return. Post it in the receiving project orchestration chat without an owner prompt. Include its reference, times, resulting action and evidence. On each wake recover pending reports even if the current work queue is quiet. After an interrupted send, check the target chat for the reference before posting again. Mark it reported after the host delivers it.
