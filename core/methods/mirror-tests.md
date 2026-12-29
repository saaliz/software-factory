# Mirror tests

State: trial on one project since 2026-12-07, review by 2027-01-05

Trial review, 24 December 2026: Mirror tests were written and run for a dozen modules over two weeks and gave proof that does not need the full stack. They failed to prove anything on their first run in several cases: the mirror host lacked an origin, routes were not named in the design, and fixtures were wrong. Those were set-up faults found and repaired as set-up only. Watch: a mirror pass that hides a path the real host never wires.

New 7 December 2026, in trial. The owner asked for heavy and complete mock tests.

**What.** Every sealed acceptance criterion gets a mirror test: a fast twin that checks the same behaviour through the module's public interface. It uses the module's fast setup (in-memory, stand-ins, or a database built for this test run) instead of the full acceptance environment. Same scenario, same expected outcome, same refusal or error key: a twin, not a weaker cousin.

**Why.** Under three test layers (`three-test-layers.md`), builders and the per-round gate see only fast tests. A criterion with no fast twin is invisible until the nightly. On the first project, 462 of 2,357 must criteria (20%) had a fast test when this started, and the modules most behind had none.

## Who writes them

- **The test writer, never the builder.** A mirror test is written by the same seat that seals acceptance tests, in a separate job from any build.
- **A folder of its own.** Mirror tests sit in a `Mirror/` folder of the module's test project, one file per requirement, each test carrying the same `criterion` trait as its sealed test.
- **Builders may not touch `Mirror/`.** The lane refuses a builder commit that does. A mirror job's commit is refused if it touches anything outside `Mirror/`.
- **Batches.** About 40 criteria a batch, still-red rows first, with a small number of batches at once beside the builders.
- **A first batch adds parity tests for stand-ins:** the same cases run against the stand-in and against the real implementation, so the two cannot drift apart.

## Merge rule

A batch merges into the integration line only if:
1. it touches only `Mirror/` folders, and
2. the module's fast suites still build and run on its trial merge.

A twin may fail where the product lacks the behaviour: that is correct, and the gate's baseline absorbs it. A twin that later turns green records progress; one that turns red after being green is a regression the per-round gate catches.

## Never

- Never skip a twin, and never make it pass by asserting less.
- Never edit the sealed test to make the twin easier. A sealed test whose data looks wrong is a question for the sealer.

## Checks

- **A coverage script** reports, per module, the share of criteria with a fast test, the number in `Mirror/`, and the uncovered list. It is run after each batch.
- **A parity script, owned by the data coordinator,** pairs each sealed test with its twin by criterion. It flags: a missing twin; different seed data or ids; a twin that asserts less (a missing negative case or a different error key); a twin that relies on a rule the real schema does not enforce.
