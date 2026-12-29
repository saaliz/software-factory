# <Goal> plan (<date>)
Size: <small|medium|major> - <the one-line reason, by its largest trait>.
Owner direction: <the decision files or ids, and the owner's words>.
Status: <plan | in progress | done>.

<!-- Copy this file to where the project keeps its plans. Delete every <...> and these comment lines. -->
<!-- `node factory/tools/plan.mjs <this file>` checks the form; `--verify` runs the premise commands; `--can-start <n>` says whether step n may be dispatched; `--record <n> PASS|FAIL <result-file>` writes a step's result under Updates. -->
<!-- A small activity needs only "Goal and done". A medium one needs Goal, Premises, Requirements, Owner decisions and Steps. A major one needs every section. -->

## Goal and done
<One sentence: who can do what when this is finished.> Landings: <n>. Done when: <the evidence: which tests, which review verdict, whose decision>.

## Premises (each verified, with the check)
<!-- One line per fact the plan relies on. A command and what it prints wherever a command can show it; it is run again before each step starts. -->
- <a fact about the code or the branches> - check: `<command>` => <what it prints, or "exit 0">
- <a fact only reading shows> - check: read <file>:<line>, at <commit>

## Requirements checklist (source per line)
<!-- Everything the work must satisfy. Each line names its source: a rule, a contract clause, a decision, a criterion. Briefs are cut from here. -->
- [ ] <requirement> - <file, rule number or record id>

### Not in scope (and why)
- <what a reader might expect here> - <the reason or the record>

## Owner decisions (asked before dispatch)
<!-- One batch, before the first dispatch. Leave Answer empty or "pending" until answered; then the record that holds the owner's words. Write "none" under the heading if there are none. -->
| # | Decision | Recommendation | Blocks steps | Answer (record) |
|---|---|---|---|---|
| D1 | <the decision, standing on its own> | <what you would choose> | <step numbers, or none> | pending |

## Risks (each checked)
<!-- What could stop this halfway. Check each now, and end the line where it went. -->
- <risk> -> <premise n | decision D1 | step n>

## Landings
<!-- The fewest possible. A split carries its reason. -->
- Landing 1 = <scope>; branch <name>; one review at the end, one full run, the owner's merge.

## Steps (fixed; at most three fix rounds each)
<!-- An unknown on the path is a time-boxed spike, a step of its own, and the steps that need its answer come after it. -->
- [ ] 1. <step> - <role, model tier> - <input> -> <output> - done when <a command and what it prints, or a file and what it holds>

## Updates
<!-- Oldest first. When something changes, change the section above AND add a line here. The independent check's verdict goes here too. -->
- <date>: plan written.
- <date>: independent plan check (<model>, read-only): <CLEAR | NOT CLEAR, n findings, applied>.
