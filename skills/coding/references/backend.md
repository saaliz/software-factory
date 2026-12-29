# Backend: build it in layers

Read with the `coding` skill. Backend work follows the factory's layer order, and each layer has a check that passes before the next starts (`factory/methods/layered-build.md`). A gap found at the contract layer costs a line; the same gap found in logic costs a rewrite.

Before any layer: `node factory/tools/decisions.mjs --paths <module>` gives the decisions that govern the module.

## 1. Contracts

Write or change the contract files before any code: the API spec, the event spec, the schema and shared payload schemas.

- **Everything a client can observe is a commitment.** Every field, status code, ordering and error is depended on once it ships. Expose only what the requirement needs.
- **Change by addition.** Add an optional field, a new operation or a new event version. Never change a field's meaning or type in place; that is a new version plus a migration plan.
- **One error shape** for every operation, with codes from one catalogue. A resource the caller may not see and one that does not exist look the same.
- **Separate input and output types**, and give ids their own types, so a tenant id cannot be passed where a document id belongs.
- **Predictable names and collections**: plural resources, one pagination style and one filter syntax across the API.
- **Check a permission, not a role,** where the project's decisions accept it: an endpoint asks for the one permission key its design names and never names a role in new code. Scope and relationship rules (own records, own dependants) still run after it, and guards, two-person rules and fixed keys stay as the design's exceptions say. An unknown key or a missing assignment refuses.

Done when: the contract files validate, generated types compile, and every operation lists every response it can return.

## 2. Database

- Migrations in order, applied once and never edited (`node factory/tools/preflight.mjs --applied --migrations <dir>` lists any applied file a branch changed, renamed or removed); migrate, revert and re-apply cleanly, then compare with the schema file.
- Each module owns its schema; no cross-module joins or writes.
- **Tenant data (when the product has tenants):** every table with a tenant column gets row-level security, enabled and forced, in the migration that creates it.
- Append-only where history matters; a correction is a new row or revision.

Done when: the migration applies to an empty database, reverts cleanly, matches the schema file, and the isolation policy test passes.

## 3. Seams

Ports for everything outside the core (database, storage, queues, models, other modules), and the route and handler skeletons the contract names, each returning a typed "not built" result.

- One route per contract operation, validating its input at the boundary from the generated types.
- Adapters implement the ports. The core never imports an adapter.
- No data access without a tenant context taken from the token.

Done when: the whole build compiles, every contract operation is routed, and every port has an adapter or an explicit refusal.

## 4. Logic

The pure core: the rules, as functions over typed values. Then wire it to the seams.

- Idempotent handlers (a replay changes nothing) and a transactional outbox for events.
- Time limits and bounded retries on external calls; a stalled step ends in a known state.
- Models behind a port, with model, prompt and parser versions pinned and recorded. Model output is untrusted input: validate it, and never let it widen access.
- One trace span per request, job step and model call; logs on an allow-list, never secrets, personal data or document text.

Done when: the logic layer's check passes (the `factory` skill's `references/build.md`) and `decisions.mjs --check` holds. With `factory/build-order` `tests-first`, also when the work item's sealed tests are green; in the default layered order they are sealed after this layer.

## 5. Tests

Written and sealed by a session that did not build (the `testing` skill): one acceptance test per criterion with its real counterfactual, isolation tests on every surface that can leak, and generated contract tests for field-level detail.

## Red flags

- Code before the contract: "we'll update the spec after."
- A field renamed or retyped in place.
- A handler that reads the tenant from the request body.
- A core function that imports a database client.
- Different error shapes from different endpoints.
- A retry loop with no limit.

## Verification before reporting

- [ ] The contract changed first, by addition, and the generated types compile.
- [ ] Migrations apply, revert and re-apply; isolation policies are in the same migration.
- [ ] Every operation's every response is implemented.
- [ ] `node factory/tools/decisions.mjs --check` holds.
- [ ] Each layer's check passed; with `tests-first`, the work item's sealed tests are green. No sealed test was edited.
