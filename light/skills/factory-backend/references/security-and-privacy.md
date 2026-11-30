# Security and privacy at the actual boundaries

Map actors, assets, trust boundaries and consequences. Derive denial cases from that map. Do not introduce tenant isolation, accounts or legal requirements where the product has none.

| Boundary | Decision/check |
|---|---|
| Identity | Validate intended issuer/audience/session and expiry; distinguish authentication from authorization |
| Resource access | Check subject, action, object and current state; include cross-owner or cross-organization denials if those boundaries exist |
| Updates | Allowlist writable fields; reject privilege changes in bulk/nested payloads; enforce policy where state changes |
| Queries | Parameterize values; validate dynamic identifiers/sort choices; scope exports/search/jobs as well as ordinary reads |
| Browser sessions | Apply cookie/token and request-forgery defenses appropriate to the delivery model; CORS does not authorize access |
| Outbound calls/files | Constrain destinations and paths; check traversal, redirects and oversized/decompressed payloads where relevant |
| Secrets | Use the environment's secret facility, least privilege and rotation; exclude credentials from logs, errors and fixtures |
| Sensitive data | Minimize collection, redact telemetry, define retention/deletion and recovery implications with the owner |
| Abuse/capacity | Bound work, request size, concurrency and relevant rates; budget expensive unauthenticated operations |
| Dependencies | Use the lockfile and existing audit policy; examine reachable vulnerabilities and provenance before upgrading |

Exercise denial through the service and store roles used at runtime. Privileged fixtures can hide missing grants or authorization checks. Include attempts after access is revoked or state changes where that race matters.

Record checks run and risk decisions requiring an actual specialist. A simulated privacy or safety seat cannot determine legal compliance or authorize production use. Consult applicable official guidance for the selected technology and jurisdiction when those decisions are in scope.
