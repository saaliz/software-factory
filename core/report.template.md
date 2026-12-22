# The report

What a session sends back when it stops: six fields, in this order, each starting its own line. Nothing comes before `RESULT:`. A field may run on to the lines below it. The session that asked reads the same six fields from every worker, whatever model wrote them.

```
RESULT: PASS|FAIL <one sentence: what is now true>
SKILLS: <each skill read, by name; or none>
RAN: <command> => <exit code>; <command> => <exit code>   (or none)
CHANGED: <each file changed, by path from the project's top; a folder covers its files; or none>
NOT DONE: <what is half-done or skipped, and why; or nothing>
QUESTIONS: <what the reader must answer before the work can go on; or none>
```

An example:

```
RESULT: PASS both criteria of 03-sign-in are green and the seal holds
SKILLS: builder
RAN: npm test -- tests/sign-in => 0; node factory/tools/gate.mjs 03-sign-in --prove => 0
CHANGED: src/auth/sign-in.js, src/auth/session.js
NOT DONE: nothing
QUESTIONS: none
```

- `FAIL` is the answer when the goal was not reached, and when a question stops the work: say which in the sentence, and put the question in `QUESTIONS`.
- `RAN` holds the commands whose result the reader relies on, each with the exit code it gave. A command expected to fail keeps its real code.
- `NOT DONE` is the hand-over (`factory/methods/handoff.md`): what is half-done, why, and the next step with its check.

## The check

`node factory/tools/report.mjs <file|-> [--base <ref>] [--read-only]` says whether a report is in the form: exit 0, or 1 with each thing that is wrong. With `--base <ref>` it holds `CHANGED` to git: every file changed since the ref is named, and no file is named that did not change. `--read-only` is for a session that was to change nothing.

`run-agent.mjs` runs the same check on every answer, with the folder as it stood before the run as the base, and keeps what is wrong in the run's record, and its count in the ledger. With `--report-form` a report that fails the check records FAIL against the plan step.

A report is still a claim. The check holds its form and its files; it cannot say that a command in `RAN` was run or that a skill in `SKILLS` was read. The gate and the seal stay the check of the work.
