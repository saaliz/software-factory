# Making the software factory transferable

Analysis and implementation, 27 November 2026. The desired product is a kit a new owner can give an agent: it asks useful questions, forms an appropriate expert council and delivers software through evidence-bearing stages. Domain knowledge belongs to the recipient project; the factory supplies the method.

## Findings in this repository

| Finding | Evidence in the original implementation | Change |
|---|---|---|
| Strong reusable foundation | `light/tools/gate.mjs`, `seal.mjs`, harness supervision and merge tools | Preserve lifecycle, independent acceptance, proof and durable handoffs |
| Manual, implicit onboarding | `init.mjs` ended by asking the recipient to fill entry files and seats | Add an adaptive interview, project profile and council-selection skill |
| Skills copied only at their entry point | Installer copied each light SKILL.md to `.claude/skills/` | Recursively install skills and references to portable `factory/skills/`, plus optional host discovery copies |
| Host-machine coupling | Viewer configuration/Compose and schema test referenced a particular checkout | Default to bundled demo; real-project schema checks require explicit configuration |
| Implementation order differs from requested order | Layered method ordered contracts, database, seams, logic | Seams/contracts, integration wiring, migrations, business logic; repeat integration when behavior is complete |
| Documentation contradicted gates | Spec skill always requested tests while new installs defaulted to build-first; harness briefs assumed sealed-first | Align spec/build/acceptance and lane instructions with selected build order |
| Conflicting package sizes | Gate default cap 15; harness prose required 20–40 | One configured cap, 15 by default, without a minimum |
| Prior project decisions became general rules | Required row policies/outbox, integer64 identifiers and UTC-only dates | Select persistence/access patterns and value/time semantics from actual requirements |
| Coordination roles were blurred | Fixed expert trio and vendor-specific worker assumptions | Tailored council perspectives; separate orchestrator, worker and decision responsibilities; second vendor optional |
| Layer checks were overstated | Gate checks for `3-build.md`, not its internal layer evidence | Explicitly distinguish lifecycle enforcement from orchestrator/reviewer judgement |

No local Graphify graph was available in this checkout. Findings came from targeted source reads and test execution, not graph evidence. A project-specific harness instruction for another repository was out of scope and not used here. Historical trials and illustrative rosters remain as provenance, not installed project defaults.

## The reusable shape

```mermaid
flowchart TD
  A[Product idea or existing repository] --> B[Adaptive questions and project profile]
  B --> C[Council selected from users and risks]
  C --> D[Requirements and first demonstrable journey]
  D --> E[Orchestrator selects ready work]
  E --> F[Seams and contracts]
  F --> G[Integration wiring]
  G --> H[Data migrations when applicable]
  H --> I[Business logic and real integration]
  I --> J[Independent acceptance and proof]
  J --> K[Review and authorized release]
  K --> E
```

The diagram shows layered acceptance timing. Tests-first moves independent acceptance authoring before implementation; checks still run throughout either workflow. A simple tool can omit migration work with a reason. A data service can omit frontend work. A monolith can have well-defined seams without creating network services.

The new skill entrypoint is `factory`, with onboarding in `references/onboard.md`; orchestration, process, the four layers and backend depth are the `factory` skill's `references/orchestrate.md`, `references/process.md`, `references/seams.md`, `references/integrate.md`, `references/migrations.md`, `references/business-logic.md` and `references/backend.md`. They extend the existing specification, acceptance, build, review, release and council skills instead of replacing the working gate infrastructure.

The council is selected from evidence: intended users, data consequences, integrations, accessibility, reliability, domain risk and the owner's constraints. Overlapping perspectives can share a seat. A council seat is a simulated advisory perspective unless an actual human participated; recorded votes cannot grant human authorization. A council decision, an orchestrator dispatch and a worker completion are three different events.

## How to package the build into skills

Each stage reference has a trigger, minimum inputs, allowed work, expected artifacts, concrete verification and a next handoff. Keep stage order in the shared layered method. Keep domain choices in the project profile and sources. Keep host-specific tools behind adapters. Store backend depth in small references selected by the feature's risks.

The backend pack covers contracts, jobs/events, authorization/privacy, persistence/concurrency, migrations/recovery, external side effects, operability/performance and release evidence. It does not prescribe libraries or implement a recipient's application. Its presentation draws cues from [Addy Osmani's modular skills](https://github.com/addyosmani/agent-skills); exact source links and the original-work distinction are in `THIRD-PARTY.md`.

## What is usable now and what remains

Implemented here: portable installation, complete skill-reference bundles, an interview that produces project-specific artifacts, tailored council guidance, stage workflows, backend references, aligned default briefs and a self-contained viewer configuration. The installer stays non-destructive. Existing installations retain their earlier rules until deliberately reconciled; this is not a silent migration mechanism.

These are agent-executed interview and council workflows, not a questionnaire web app or a deterministic council-selection engine. No recipient product has been built in this change. Packaging checks establish file availability and installer behavior, not expert judgement or production readiness. The legacy gate also treats a nonempty release note as a done state; release-time evidence review remains necessary.

Recommended next increments, in order:

1. **Pilot contrasting products.** Use a local CLI with no database, a small data-backed service, and a frontend-led application. Evaluate whether questions stay relevant, councils stay small, omissions are explicit and a complete journey is proven. Correct observed failures before expanding the skill catalog.
2. **Add typed layer receipts.** Record stage, input revision/contract digest, command/results, dependency receipts and reviewer. Enforce required order and invalidate downstream evidence when an upstream input changes. Test stale, missing, forged/hand-edited and failed evidence; do not merely check a status string.
3. **Introduce explicit project adapters.** Map stack-specific build, migration, contract, integration and release commands with supported versions. The affected repair runner currently ships a Node exact-file adapter; other stacks need a reviewed adapter, not a fake green result.
4. **Add an onboarding readiness check.** Validate that required sources, commands, council authority and a first journey are populated. Keep optional capabilities optional. Do not turn a complete template into proof that its choices are sound.
5. **Version installation and upgrades.** Ship a manifest with template versions and checksums, then offer reviewable migrations for existing recipients without overwriting local decisions. Consider native discovery packages once pilots confirm the workflows.
6. **Promote lessons selectively.** A trial finding becomes a reusable rule only when its applicability and counterexample are clear. Keep project anecdotes in examples and measure outcomes by accepted journeys, review rework and time/cost.

The distinction to preserve is stable process versus variable project policy. The factory should guide software delivery without forcing the architecture or domain of the projects that originally taught it.

## Validation of this change

- Full repository suite: 182 tests, 181 passed, zero failed, one optional external-project schema check skipped because FACTORY_STATUS_DIR was not set.
- Installer matrix: light and harness, portable-only and custom discovery folders, nested references, repeat installation, preserved recipient files and invalid arguments. The final installer suite passed after documentation alignment.
- All 15 portable skills passed the skill-creator frontmatter/scaffold validator. This is structural validation, not a behavioral evaluation of the interview or council.
- Docker Compose configuration validated. The standalone viewer image loaded all seven bundled demo status documents in a disposable read-only container with no network or external project mount.
- Git whitespace validation passed. A pre-existing Windows-only test expectation was corrected to normalize Git's worktree path before comparison; orphan-reporting behavior was unchanged.

No application deployment, live migration or recipient-product trial was performed. The new workflows remain candidates for the contrasting-product pilots above.
