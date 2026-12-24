# Pick up a worker return

State: trial on one project since 2026-11-30, review by 2027-01-05

Trial review, 24 December 2026: A late-November change acted on stalled handoffs, and the report form of late December standardised what a worker returns. Returns still sat unopened often enough that the project added a rule for unopened reports, and no record measures whether this method caused any fix. Weak evidence; candidate for folding into the report form. Watch: count returns not picked up within the agreed time.

The caller owns pickup. After a worker returns, check its revision and receipt and run the work item's gate. Start eligible work immediately. When work crosses sessions, persist the successor before acknowledging the return. A completed release or an idle lane closes the handoff.

On first start or takeover the project orchestrator binds the heartbeat to its own chat using `factory/methods/project-heartbeat.md`. Follow that method to verify and report each scheduled pickup in the receiving chat.

In either profile, run `node factory/tools/signals.mjs lane LANE plan.json` from the project root with the actual lane and a plan such as this one.

```json
{
  "name": "Invoice review",
  "state": "ready",
  "owner": "reviewer",
  "reason": "Build receipt verified",
  "next": "Review the candidate against the sealed criteria",
  "handoff": {"run": "invoice-review-2"}
}
```

The next owner claims work through the project's normal launcher. A fresh signal for the named running worker or a fresh project job with the same lane and unique `slotLabel` establishes pickup. If work must wait, put `owner`, `reason`, the original `since` time and the `resumeOn` event in `handoff.hold`. An optional `retryAt` makes the hold due on the first check after that time. Publish an idle plan once the item is terminal.

On takeover run `node factory/tools/supervise.mjs takeover`. A lightweight scheduler can run `node factory/tools/supervise.mjs check` from the project root. It prints the outstanding actions across all lanes and exits with 1 while any need attention, 0 when quiet, or 2 on a check error. Route findings to the existing caller or job runner. An empty project stays quiet. The harness heartbeat includes this handoff check in its normal supervision loop.
