# toy-line: the second project

A calculator with one plan cut and two criteria, used to prove that the kit's line tools (`light/tools/verify.mjs` and its
rules) hold no project names: everything they read comes from `factory/line.json`. `light/tools/verify.test.mjs` copies this
folder into fresh Git repositories and runs the whole verify loop on it: approve (seal lint, fail-first, one test per criterion),
verdict (a red build, the round count, the counterfactual, PASS), approve --change, the brief check, and two copies with the
same job names that never read each other's results.

- `factory/line.json`: the toy's line. Criteria are `TOY-nnn`; a test names its criterion in a `// criterion:` comment.
- `plans/calc/cut-1.md`: the cut, two task lines.
- `tests/calc/cut-1/calc.test.mjs`: its sealed tests (node:test).
- `scripts/sealed.mjs`: the toy's sealed run; writes `run.out` (TAP) and `sealed-calc-cut-1.json`.
- `scripts/seal-lint.mjs`, `scripts/register.mjs`: the commands line.json names.
