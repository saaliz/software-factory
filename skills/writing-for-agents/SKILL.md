---
name: writing-for-agents
description: How to write anything another agent or model will act on - a brief, a ticket, a prompt, a skill, a review request, a handoff, a question for the owner, or AGENTS.md itself. Use whenever you are about to hand work to another session, model or person, or write a file an agent will read, even a short one.
---

# Writing for agents

A brief is the only context its reader has. Everything it lacks, it guesses, and a guess costs more than the words would have. Everything extra, it reads on every call, and that costs tokens forever. Write the least that lets the reader act without asking.

## Every brief

1. **First line: the job and the stop.** What to produce, and what "done" is, as a check a script or a reader can run.
2. **What is decided.** Name the sources by path (requirements, contracts, the decision files). Point; never paste or retell history.
3. **What it may touch, and what it must not.** Writable paths; files another session owns; sealed tests, applied migrations and accepted decisions are never edited.
4. **How to report.** The command and its last lines, not a claim. Where results go.
5. **When to stop and ask.** A source is silent, two sources disagree, or a step fails twice. A brief that says "never invent" gets questions instead of guesses.

Use names, not bare codes, in everything a person reads. Leave out: praise, "be careful", restated rules from AGENTS.md (name the skill instead), and anything the reader can find by search.

## Task contracts for builders and test writers

Give the builder and sealed-test writer the same task contract. Its six blocks specify seam signatures, literal inputs and expected results, writable paths, binding decisions, criterion and journey IDs, and the exact verification command. Fill each block in the [task contract template](references/task-contract-template.md) and use its completion checklist. Use literal rows for edge cases and counterfactuals so both readers verify the same behaviour.

## By kind of reader

| Writing | Also do | Method |
|---|---|---|
| A brief for a builder or test writer | Use the task contract and name the step reference, the layer and the parallel slot's files | `factory/brief.md`, `factory/methods/writing-for-agents.md`, `references/task-contract-template.md` |
| A review request | Fixed scope, the bar for must-fix, no "anything else"; a re-review is delta-only | `review` skill |
| A handoff or a final note | What is true now, what is not done or not verified, where the evidence is | `factory/methods/handoff.md`, `factory/methods/worker-handoffs.md` |
| A question for the owner | One decision per question, a recommendation first, what it blocks; record the exact answer | `factory/methods/questionnaire.md` |
| A ticket or work item | One objective sentence, criteria a user can observe, each with a counterfactual | `planning` skill |
| A skill or AGENTS.md | When to use it in the description; the why behind each rule; under 500 lines, detail in references | this skill |

## Check before sending

- Could a reader with only this text and the named files finish the job? If not, add the missing pointer, not a paragraph.
- Is every "must" there for a reason the reader can see? A rule without its reason gets broken at the first edge case.
- Does it ask for anything the step cannot prove? Then say how it will be proved, or cut it.
