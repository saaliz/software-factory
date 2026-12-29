# Run a time-boxed delivery trial

State: proposed, not yet run, review by 2027-01-05

Use this method when a project owner wants to find out whether a change in how work is assigned improves delivery. The orchestrator owns the clock, worker handoffs and the report at the deadline. Use the project's existing work record, verifier, release process and notification channel.

## Open the trial

Fill in these fields once. A successor should be able to resume from this record without reading the conversation.

| Field | What to record |
|---|---|
| Scope and unit | The work in scope and the stable IDs of independently verifiable outcomes. Choose a unit that matters to the project, such as an accepted workflow or a customer-visible acceptance criterion. |
| Window and owner | Start and deadline with time zone, responsible orchestrator, handoff location, and how the existing supervisor will surface the result to the owner. |
| Opening evidence | Candidate revision or artifact ID, IDs already passing, timestamp and verifier receipt. Also record the release baseline, such as the revision currently deployed. |
| Comparison and target | A comparable earlier window with its two receipts and elapsed hours. Record the requested improvement or absolute target, the scope being held constant, and the applicable regression rule. |
| Verification and release | Exact command or procedure, working location, independent verifier and expected receipt for an integrated result. Name the separate event and proof that qualify as delivered in this project. |
| Operating limits | Existing decision authority, dependencies, worker capacity and permitted actions. Name the person who owns any reserved decision. |

For positively countable units, the historical rate is the net increase in verified units divided by elapsed hours. A multiplier implies a target gain of `ceil(historical rate × multiplier × trial hours)`. Use the unrounded historical rate for this calculation. With a zero or unknown baseline, choose an absolute target and report the observed rate. For a cycle-time trial, fix the comparable work cohort, start event and delivery event in advance, then compare elapsed times for the same scope and gates.

## Dispatch against the target

1. Group outstanding outcomes by the first dependency that prevents verification. Count distinct IDs across groups. Mark which groups are authorized, which can start now, and who owns each remaining dependency. Removing one failure may reveal another.
2. Choose the eligible work with the largest credible contribution in the time available. Give each assignment an owner, expected outcome IDs, an independent verifier and a reproducible check. Reserve time for integrated verification using previous run times and current capacity. Record any shortfall between the reachable count and target, then start the ready work.
3. At each worker return, verify its revision and evidence. Record when the return was ready and when the next owner accepted it. If work is held, preserve the original hold time, missing evidence, owner and resume event. Route an unchanged failure again only when the input, diagnosis or assignment has changed. Keep unrelated eligible work moving.
4. Have the existing supervisor pick up completed work and approvals. Use its normal records to keep the queue, handoff and user-visible status consistent. When measuring pickup, specify the agreed interval, observed actionable returns and any gaps in monitoring. Elapsed trial time includes queueing, outages and host sleep.
5. When an item qualifies for release, its authorized owner runs the project's release and verification steps in the established order. Record the release ID and verification time as soon as the evidence arrives.

## Close at the deadline

Use the most recent integrated receipt completed by the deadline. Compare outcome IDs with the opening set. Report newly passing and regressed IDs, the net gain, elapsed hours, rate and observed multiplier when defined. Record scope changes or missing verification explicitly. If a check is still running, publish the deadline result with its pending revision and send a dated follow-up when it finishes. Keep the original deadline result in the record.

List each product delivery during the window with its release identifier and the project's required verification receipt. Report zero when no delivery qualifies. Report tooling and preparation separately. Deliver the result through the named channel without an owner prompt, or on the first resumed check after an outage. For a sustained speed claim, follow the preselected cohort through actual release and compare its median elapsed time with the comparable historical median. Record missing coverage as unknown.
