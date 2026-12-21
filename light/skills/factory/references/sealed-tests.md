# Sealed tests

Use when: Write independent acceptance tests from a work item's criteria, prove meaningful counterexamples and seal them. Use after implementation in layered mode or before it in tests-first mode; the test author does not build.

Follow `factory/methods/every-step.md`, `factory/methods/proof-table.md` and `factory/methods/test-first.md`, rules 5 to 13. Model: the high tier, because every assertion is a judgement.

## Order

Under `layered` (`factory/build-order`) this step comes after the build: the code exists. Write each test from the criteria, never from the code. Instead of showing it fails before the build, show it fails against a broken copy: remove the behaviour it checks, or apply the item's counterfactual, run it, see it fail after its marker, restore the copy uncommitted. A test that passes against the broken copy is rewritten. Then seal and run it against the built code; red results go to the builder.

## Read, and nothing more

- The work item's `item.md` and `1-spec.md`, and every decision file `item.md` names under `## Answers`. A gap in `1-spec.md` with no answer there goes to the council skill before you write its test.
- The requirements behind its criteria, by search.
- How this project's tests are set up: one existing test of the same kind, as the form. Where there is none, use the plainest form the project's test runner gives.
- The public interface the tests will call (the API, the screen, the event), as it is designed. Name nothing generated or temporary. Where no design names it, choose the path and the name and write them in the note: the builder follows the note.

## Do

- First the proof table, under `## Proof` in `item.md`: one row per criterion, its level, its proof, what that catches and misses (`proof-table.md`). Work from the requirements, never from the code. Show the table to whoever started you; write no test before it is confirmed.
- Put the tests in their own folder, apart from the builder's unit tests. No product code.
- Tests come from the table: the proof each `once` row names, a test and its control for each `always` row, none for a `none` row. Each is named so its criterion can be found from it. Criteria marked as coming from an answer are criteria like the rest. A criterion no result shows directly is proved through the nearest result that depends on it; say so in the note.
- Make each test print a marker (one line, `setup passed: <criterion>`) once its setup is ready, and only then load and call the code under test. A failure before the marker is setup; a failure after it is behaviour. Code that is not built yet fails after the marker.
- Give them one command and write it in the note and under `## Seal`.
- Run them: every one must fail after its marker. Then show each assertion fails by itself: run once against a throwaway stand-in that returns empty values and refuses nothing, and delete it uncommitted.

## Done means

- `## Proof` has a row for every criterion, none blank, every `always` row with its control and every `none` row naming what covers it; the note says who confirmed it.
- Seal with the tests whatever else judges the work and this step set: the test runner's settings, saved snapshots.
- `node factory/tools/seal.mjs work/NN-words --command "<the tests' one command>" --whole "<the project's whole test command>" <the tests' folder>` has written `seal.json` with both commands in it (the gate runs them itself at delivery; leave out `--whole` only where the project has no other tests), and `## Seal` in `item.md` names the sealed paths and the command.
- `seal.mjs` only seals; where the project has `verify`, `verify approve` is the release gate for the tests (`verify` skill).
- One red proof for each kind of step the tests cover (entry, denial, data rule): the run against the broken copy, as `node factory/tools/seal.mjs work/NN-words --red "<kind> :: <command> :: <broken copy> :: <failing line>"`. Give the flag with the paths when sealing, or alone afterwards; it does not change the seal. The gate will not rely on a seal with none.
- Sealing refuses a test that cannot fail: `seal.mjs` runs the project's accepted rule cards over the files it seals, and a skip marker or a non-strict expected failure under a matching card stops the seal, with `file:line`. Example cards for pytest, Node's test runner and xUnit are in `factory/decisions/cannot-fail.example.json`; the project copies them into `factory/decisions/rules.json` with its sealed test paths as the scope and the owner's word (`product-manager`). A refusal is fixed in the test: run it, write it, or take it out of the seal. Never loosen the card.
- The real path, where the project keeps it in the seal (`factory/real-path` holds `sealed`) or you choose to name it: one call for each port the item delivers, through the program's real entry point, and the last line it must print, as `--real "<port> :: <command> :: <its last line>"`; and one denied call for each port with an access rule, as `--denied "<port> :: <command> :: <its last line>"` (a port with none says `--denied "<port> :: none - <reason>"`). A port that cannot be called yet says `--real "<port> :: not built"`; an item with no port says `--real "none - <reason>"`. The command is the project's own and may drive a screen. The gate's `--prove` runs each and compares the last line, so it is your line and not the builder's. Once the port can be called, name it: `node factory/tools/seal.mjs work/NN-words --real "<port> :: <command> :: <its last line>"`, with no paths. The gate starts no review while a port says `not built` or has no denied line. A command already named changes only by a reseal, with its reason.
- `node factory/tools/gate.mjs work/NN-words --can-start build` prints `build may start`.

## Commit

`NN words: the sealed tests — <criteria covered, the command>`

## Note

`2-sealed-tests.md`: the command, where the code under test must live, what fails where, each `none` row and what covers it, what is not proved and why, anything the builder must know.
