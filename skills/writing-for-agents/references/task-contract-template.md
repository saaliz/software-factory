# Task contract

A task file is a build contract, not a description. The builder and the sealed-test writer both work from it, so every behaviour a test will assert is written here first, in the same words and values. Fill every block. A block that does not apply says `none` and why. A blank block is a guess waiting to happen.

```markdown
# <task id>: <one outcome a user would recognise, no "and">

## 1. Seam and signature contract
| File (create / modify) | Name | Inputs (name: type) | Returns | Errors |
|---|---|---|---|---|
| `<path>` | `<exported function, endpoint, event>` | `<arg: type, ...>` | `<type or shape>` | `<error type: when>` |

## 2. Truth table
Every row becomes at least one test. Cover: the happy path, empty or null, boundary values, wrong types, no access, another tenant (multi-tenant products).
| Case | Criterion | Input (literal values) | Expected (literal result or error) |
|---|---|---|---|
| happy | AC-1 | `qty: 3, price: 2.50` | `total: 7.50` |
| invalid type | AC-2 | `qty: NaN` | `ValidationError("qty must be a number")` |

## 3. Scope fence
- Touch only: `<paths>`.
- Never touch: sealed tests (`<paths>`), applied migrations, other modules' files (`<paths>`).
- Out of scope: `<behaviours this task does not do, and which task does>`.

## 4. Architecture constraints
- `<the decisions that bind this task, inline, one line each, with the decision file's path>`
- Pattern to copy: `<one existing file per layer>`.

## 5. Criterion and journey ids
Every requirement line above carries its id (`AC-n`, `J-n.m`), matching the sealed test's names or traits, so each line of code traces to the check it satisfies.

## 6. Verification command
`<the exact command>` must exit 0 before the task is reported done.

---
Before you report done, check your diff:
- [ ] Names and signatures match block 1 character for character.
- [ ] Every row of block 2 has a test, and it passes.
- [ ] Block 6 exits 0; its last lines are pasted in the note.
```

## Rules

- **No prose for behaviour.** "Handle invalid input gracefully" is not a contract. Each input gets a row for null or empty, a boundary, and a wrong type, with the literal result.
- **Counterfactuals become fixtures.** Each criterion's counterfactual (the one changed input that flips the result) is a row in block 2 with literal values. The sealed-test writer and the builder copy them verbatim, so they cannot disagree.
- **Written before the tests.** The test writer seals tests from blocks 1, 2 and 5. A test that needs a behaviour the table does not state is a gap in the contract: fix the contract first, then the test.
- **The source wins.** Every row cites, or is derivable from, the requirement or the decision it comes from. A row no source supports goes to the council, never into the table as a guess.
