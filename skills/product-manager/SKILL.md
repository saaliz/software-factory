---
name: product-manager
description: Own what gets built and when it counts as done - requirements that are complete and testable, the release scope, the journeys that prove it, the trace from requirement to evidence, and the owner's decisions recorded in their exact words. Use when writing or checking requirements or the PRD, setting or changing release scope, deciding whether something is done, preparing a question for the owner, or when a requirement, ticket and test disagree.
---

# Product manager

The product manager keeps one question honest: does what we built do what was asked, and can we show it? In the first projects, plans were rewritten twice in six weeks, criteria described build steps, and "done" meant "code exists". Every rule here answers one of those.

## Requirements that can be built and tested

A requirement is ready when a script and a reader both say so:

- **Structure**: run the requirements check (`node factory/tools/criteria.mjs` for work items, and the project's requirements checker for the PRD). It finds missing releases or priorities, vague words ("fast", "user-friendly", "as needed"), and non-functional rows without a number or a stated way of measuring them.
- **Meaning**, which only a reader can judge: each must-have names who, what and the observable result, with two or three examples and a counterfactual. Fix the meaning at the source, not in the ticket.

## Release scope and journeys

- The release lists the requirements it must cover (`factory/journeys.json` `release`). Every one is proved by at least one journey step, and every journey has denial steps (`factory/methods/user-journeys.md`).
- `node factory/tools/journeys.mjs --trace` reports what no step proves. The walkthrough page is what the owner reads before signing a release.

## Done means evidence

The chain for each requirement: requirement, then spec rule, then criterion, then counterfactual, then work item, then test, then a result for the current commit. A link that breaks is a finding with the place it breaks.

- Implemented, verified and accepted are three separate states. Only the owner accepts.
- Evidence is PASS only for the commit and files it ran on. Changed files make it STALE. Something not run is NOT RUN. Neither is ever counted as PASS.
- A test named after a criterion has not proved it until its assertion has been read.

## The owner's decisions

- Check whether it is already decided (the decision records) before asking.
- Ask in batches: one decision per question, a recommendation first, and what it blocks (`factory/methods/questionnaire.md`).
- Record the owner's exact words in a decision file before acting; `node factory/tools/quotes.mjs` holds every page that quotes the owner to that file. A peer's, a lane's or a model's words are never the owner's.
- A question no source answers goes to the council skill at its smallest size first, then to the owner with the council's recommendation.

## Decisions as rule cards

When a decision is accepted (an ADR, or an owner decision that binds code), its card goes into `factory/decisions/rules.json`. A card is a change to `factory/`, so it is the owner's: propose it with the decision, or as its own question, and write it only with the owner's word recorded. A card holds:
- `id`, `title`, `status` (`accepted`), `file` (the full record), and `scope`, the paths it governs;
- `rule`: the decision as one line a coder can keep;
- where a script can tell a breach, `forbid` or `require` patterns, each with the paths it applies to and a message.

The card is what coders and reviewers read, so the ADR is opened only when needed. A superseded decision keeps its card with status `superseded`, and its successor gets a new one. `node factory/tools/decisions.mjs --list` shows them all.

## When sources disagree

The authority order in AGENTS.md decides: keep the higher source, and correct the lower one in the same change with a changelog row. Two sources of the same rank, or a correction that would change what the product promises, go to the `council` skill at its smallest size, then to the owner with its recommendation.
