# Operability and performance

Start with user/operator targets from the profile. If unknown, record a baseline and ask only for the decision necessary to size or release the feature. Do not import another project's budgets.

| Area | Implement or decide | Verify |
|---|---|---|
| Diagnostics | Correlation across requests/jobs, structured errors and safe context | Trace a failed journey without secret or personal-payload leakage |
| Metrics | Relevant rate, errors, latency, saturation and queue age | An induced failure changes the expected signal |
| Health | Liveness, readiness and dependency semantics | Startup failure, unavailable dependency and draining |
| Recovery | Timeouts, bounded queues, reconnect and graceful shutdown | In-flight work completes, retries safely or explicitly fails |
| Alerts | User-impact symptom, owner and action | Signal reaches its destination in an authorized test |
| Capacity | Per-instance and shared-resource limits | Representative load, percentiles, errors and saturation |
| Restore | Recovery point and recovery-time objective | Rehearse restore where required; a backup file is not proof |
| Cost | Resource use under expected workload | Record workload and limits, not unsupported savings claims |

Measure before changing performance-sensitive code. Name workload, environment, data volume, concurrency, warm/cold conditions and baseline. Locate the bottleneck, make a bounded change and repeat the same measurement. Distinguish synthetic capacity from production behavior. Avoid averages hiding slow-tail failures and unbounded metric cardinality.

Configure live destinations only within existing authority. Local tests can establish instrumentation behavior without proving production delivery. Keep a short runbook for detection, containment, rollback/repair and the responsible person.
