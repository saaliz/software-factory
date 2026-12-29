# Contracts between modules

Read with the `coding` skill. `references/backend.md` (Contracts) covers the contract files for an API; this page covers every contract one module offers another: a public C# interface, a command or query, an event, a shared payload, an error. In a modular backend these break more often than the HTTP API does, because nothing outside the build reads them.

## Everything observable is the contract (Hyrum's law)

With enough callers, every behaviour a caller can observe is depended on by someone: the order of a returned list, a default value, which exception type is thrown, whether `null` or an empty list comes back, how long a call takes. The written contract is a subset of the real one.

- **Expose only what a criterion needs.** Every public member, every field of an event, is a promise. `internal` by default; public when another module needs it.
- **Do not change observable behaviour in place**, even behaviour the contract never wrote down. If another module could see the difference, treat the change as a contract change.

## Prefer addition over modification

A shared contract is extended, never changed in place:

| Need | Do | Never |
|---|---|---|
| A caller needs more input | Add a parameter with a default, or an overload | Make an existing parameter mean something new |
| A caller needs more output | Add a member to the result type | Rename, retype or remove a member |
| Something new happens | Publish a new event, or a new version of the event | Add meaning to an existing event's fields |
| Behaviour must change for everyone | A new member beside the old, callers moved, the old one retired later with a plan | Edit the old member's behaviour |

A change that cannot be made by addition is a question for the orchestrator before code, with the callers it would break (search for every use).

## Contract first

Write the contract (the interface, the command and result types, the event, the error codes) before its implementation and before its callers. Callers and implementation are then built against the same thing, and a sealed test can be written from it. Generate what can be generated (clients, types from the API spec); never hand-copy a schema.

## One error-meaning scheme across modules

Every module answers failure the same way, so a caller never has to know which module it is calling to handle the answer.

- **One set of meanings**, used by every module: for example not found, not allowed, invalid input, conflict with the current state, a dependency unavailable. The project names them once (the error catalogue the contract files use); a module does not invent its own.
- **One mechanism per kind**: an expected domain failure comes back as a typed result (a result type or a typed error code), never as an exception in one module and a `null` in the next. Exceptions are for faults: bugs, broken configuration, an unavailable dependency after its retries.
- **Not allowed and not found look the same** to a caller who may not see the thing.
- At the API edge, each meaning maps to one status code and one error shape (`references/backend.md`).

## Validate at the edges

- Check input once, where it enters the system: the API handler, the message consumer, the job's start, the adapter that reads from an external service. Turn it into typed values there (an id type, a value object that cannot hold an invalid value).
- Inside the module, trust the types: the domain classes do not re-check what the type already guarantees.
- What comes back from an external service or a model is input too: validate it at the adapter.

## Before reporting

- [ ] Every shared contract change is an addition; the searches for its callers are in the note.
- [ ] Each failure your code returns uses the project's meanings and mechanism.
- [ ] Input is validated where it enters, and nowhere twice.
