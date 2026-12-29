# Third-party work

## Adapted in this kit

`skills/coding/references/backend.md` and `frontend.md` take ideas, in this kit's own words, from Addy Osmani's agent-skills (`github.com/addyosmani/agent-skills`), `api-and-interface-design` and `frontend-ui-engineering`: everything observable is a commitment, change by addition, one error shape, input and output types kept apart, the least powerful state, design-system adherence, and the red-flags and verification lists. No text is copied. Check that repository's licence before copying any of it.

`skills/builder/SKILL.md` and `skills/coding/references/contracts.md` also take ideas from that repository's `api-and-interface-design` (Hyrum's law, prefer addition over modification, contract first, one error-meaning scheme, validate at the boundaries), `incremental-implementation` (small increments that each stay compilable, no rerun of a check on unchanged code) and `test-driven-development` (reproduce a bug as a failing test before the fix). No text is copied.


`core/methods/writing-for-agents.md`, `test-first.md`, `diagnosing.md`, `review.md`, `handoff.md`, `retro.md`, `deep-modules.md` and `questionnaire.md` are adapted, in this kit's own words, from Matt Pocock's skills, `github.com/mattpocock/skills`. One idea in `proof-table.md` (agreeing where the tests go before writing them, with what each catches and misses) is adapted from his `tdd` skill. `skills/coding/references/deep-modules-and-ports.md` adapts his `codebase-design` skill (its `DEEPENING.md` dependency categories, replace-don't-layer testing and design-it-twice) and the `tdd` skill's `mocking.md` (mock only at system boundaries); `skills/coding/references/domain-glossary.md` adapts his `domain-modeling` skill (a glossary free of implementation detail, challenging fuzzy terms, and the three tests for writing a decision record).

```
MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Named, not copied

No source files from these packs are vendored here. `core/methods/README.md` names optional skills a project can install. Harness briefs may use them when available; the factory's own workflows remain usable without them.

- **agent-skills**, by Addy Osmani. MIT licence, copyright (c) 2025 Addy Osmani.
- **gstack**, by Garry Tan. MIT licence, copyright (c) 2026 Garry Tan.

## Design cues for the portable skills

Reviewed Addy Osmani's primary sources on 27 November 2026. The new factory workflows use original wording. The useful structural cues are focused task selection, actionable workflows, verification evidence and references loaded on demand. The project's interview-driven council and four-layer build order are factory-specific choices.

- [Pack structure and workflow catalog](https://github.com/addyosmani/agent-skills): modular capabilities rather than one instruction file for every phase.
- [Frontend UI engineering](https://github.com/addyosmani/agent-skills/blob/main/skills/frontend-ui-engineering/SKILL.md): explicit interface states and verification using the project's available tools.
- [API and interface design](https://github.com/addyosmani/agent-skills/blob/main/skills/api-and-interface-design/SKILL.md): deliberate boundary contracts and compatibility.
- [Security and hardening](https://github.com/addyosmani/agent-skills/blob/main/skills/security-and-hardening/SKILL.md): boundary-specific risks and denial evidence.
- [Performance optimization](https://github.com/addyosmani/agent-skills/blob/main/skills/performance-optimization/SKILL.md): measurement before optimization.
- [Deprecation and migration](https://github.com/addyosmani/agent-skills/blob/main/skills/deprecation-and-migration/SKILL.md): compatibility during transitions.
- [Observability and instrumentation](https://github.com/addyosmani/agent-skills/blob/main/skills/observability-and-instrumentation/SKILL.md): signals that answer operational questions.

The reviewed catalog distributes backend concerns across these skills; it does not supply a single backend skill copied into this kit. The `factory` skill's `references/backend.md` composes this factory's layer references and original risk-specific references. It does not imply affiliation or endorsement.
