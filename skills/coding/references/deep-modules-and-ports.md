# Deep modules and ports: where the seams go and how they are tested

Read with the `coding` skill, after `factory/methods/deep-modules.md` (deep beats shallow, the deletion test, one taker is a guess, tests cross the interface callers cross, the three questions). This page adds what those rules leave open: what sits behind each seam, what a test may replace, and what to delete. Written for C#/.NET backends; the ideas hold in any language.

Why: a builder that can test its rules only through the database waits minutes per check and shares a machine with every other builder. A builder whose rules sit in classes that never see the database checks them in milliseconds, and the database is left for what only the database can show.

## Thick classes behind small interfaces

- **Domain logic lives in deep classes that never touch the database.** Rules, state transitions, calculations and authorization decisions take typed values and return typed results or domain events. No `DbContext`, connection, repository or HTTP client is in scope.
- **Data access sits behind one port per module**: one interface the module's logic calls for everything it loads and saves, owned by the module, shaped by what the logic needs (not by the tables). The real adapter (EF Core, Dapper, SQL) implements it; an in-memory adapter implements it for tests.
- A port that grows one method per query is shallow. Ask the three questions of `deep-modules.md` before adding a member.

## Classify every dependency

Before you write a test or a port, put each dependency the module uses in one class. The class decides how it is tested.

| Dependency | Example | In tests |
|---|---|---|
| **In-process**: pure computation, in-memory state, no I/O | a price calculator, a scheduling rule, a value object | Test it directly through the deep class's interface. No port, no double |
| **Local stand-in**: a real dependency with a faithful local version | the clock (a fixed `TimeProvider`), an in-memory cache, a temp folder | Use the stand-in. No port of your own at the module's interface |
| **Our own module across a seam**: another module of this product, or our own database | `Enrolment` asking `Fees` for a balance; the module's data | A **port** at the seam. Tests use an **in-memory adapter**; production uses the real one (the other module's public contract, or the database adapter) |
| **Truly external**: a service we do not run | SMS, email, payments, a government register, a model API | A port, and a **mock** of that port in tests. Only these are mocked |

A port needs two adapters to be a real seam (`deep-modules.md`, rule 3): the in-memory one for tests and the real one for production count as two.

## Mock only at the system's edges

- **Never mock our own classes.** A test that mocks a class we wrote tests the mock. Use the real class, or an in-memory adapter of the port it sits behind.
- **Mock only the truly external.** Give the external service a port with one method per operation (`SendSms`, `CapturePayment`), not one generic `Send(request)`, so each mock returns one shape and needs no branching.
- **In-memory adapters are real code.** They keep the port's promises: the same not-found answer, the same uniqueness rule, the same ordering. Where the real adapter enforces a rule in the database (a unique index, row-level security), the sealed tests on the scratch database prove it, not the in-memory adapter.

## Replace, don't layer

- **The interface is the test surface.** Write tests at the deep class's interface, asserting on what a caller can observe: the result, the returned events, what was saved through the port.
- **Delete tests on shallow parts** once the deep interface's tests cover the same behaviour. Two layers of tests for one behaviour double the cost of every change and prove nothing new.
- A test that must change when the implementation changes, with no change in behaviour, is reaching past the interface: rewrite it at the interface.
- A private seam inside a module (for its own tests) stays private; do not widen the interface for a test.

## Design it twice, for a hard interface

When an interface is hard (several callers, a shared contract, a rule that will grow), sketch at least two shapes that differ in kind before writing either: for example the smallest interface (one to three entry points), and the one that makes the most common call trivial. For each, write the signature, one caller's use, what it hides, and its dependencies by class. Pick by depth (what the caller no longer has to know), locality (where the next change lands) and seam placement, and say in one line of `3-build.md` why. A shared contract chosen this way still changes only by addition (`references/contracts.md`).

## Red flags

- A domain class whose constructor takes a `DbContext` or a repository of another module.
- A test project that needs a connection string to test a rule.
- `Mock<SomethingWeWrote>`.
- A port with one adapter and no test that uses a second.
- Tests on a helper and on the class that calls it, asserting the same thing.
