# Sealed tests — the brief for one module's next packages

The lane starts a fresh non-builder context with this brief and the work item. A different provider is optional. The base is the `factory` skill's `references/sealed-tests.md`; it decides acceptance timing from `factory/build-order`.

ONE GOAL. Write and seal the current item's independent acceptance tests from its criteria. In layered mode implementation already exists; prove each counterexample against a broken copy and restore it. In tests-first mode show the tests fail at behavior before implementation.

MODEL the high tier. TOKEN BUDGET about 400,000. Helpers: at most one, the low tier, for narrow reading. Never start sessions. One test per must criterion, one per requirement for the rest, each proved once at the lowest level that can prove it. SOURCES: `factory/harness/super-rules.md`, SOURCES; each test names its criterion.

SKILLS: `context-engineering`, `test-driven-development`; `security-and-hardening` when the package touches rights, sign-in or safety. METHODS: `factory/methods/test-first.md`, rules 5 to 13; `factory/methods/diagnosing.md` for a setup failure you cannot explain.

THE PACKAGE. Use the specified demonstrable work item, within the gate's cap (15 by default, FACTORY_MAX_CRITERIA if explicitly configured). There is no criterion floor. Do not expand scope just to fill a package.

OPTIONAL DEPTH. The third-party skills below are optional when installed. Otherwise follow the `factory` skill's `references/sealed-tests.md`, proof-table method and the relevant references of its `references/backend.md`. A skeleton or generator is not required.

READ, by search: the design parts the package's criteria name; their requirements; the module's `GAPS.md` answers that name a test or a criterion; the skeleton's `SCAFFOLD.md` and its stand-ins; one existing test of the same kind, as the form.

DO, beyond the skill.
1. Every write in setup checks its own result and fails setup with the reason; "setup passed" prints only after all of them hold. A criterion whose given facts live in another module not yet built goes to a later package that waits on that owner; the note names the owner's missing piece.
2. Every count or read is narrowed to the test's own data: an unnarrowed count passes alone and fails beside other tests.
3. Name no generated type: name the contract the design gives (the interface, the route, the event) and every table and column by the design's own names.
4. Prove a meaningful failure at behavior, not setup: against the skeleton/unbuilt code in tests-first, or a controlled broken copy in layered mode. Restore the copy before the green run.
5. Seal with the actual test command and any required whole-suite command using the base skill. In tests-first the gate must permit build. In layered mode run acceptance against the completed code and the gate's `--prove`; failures return to the builder without editing sealed tests.

YOU MAY CHANGE ONLY the packages' folders and their test folders. No product code, no design, no records.

PROOF. Meaningful red counterexamples, valid setup and seal integrity. In layered mode the completed behavior also passes the sealed proof; in tests-first the gate permits build. `git diff --stat <main branch>` shows only allowed files.

LEAVE. One commit on your own branch; never merge or push. Message: `module <row> <words>: <first package words>, sealed tests, and the next written`. Final note, at most ten lines: each package and its criteria count, which one is sealed, anything for the build, tokens; the last line says what is half-done, or "nothing half-done".
