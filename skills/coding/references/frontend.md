# Frontend: build it in layers

Read with the `coding` skill. Screens follow the same layer order as the backend, with a check per layer (`factory/methods/layered-build.md`). A screen is built from its contract, not invented along the way.

Before any layer: `node factory/tools/decisions.mjs --paths <app or screen folder>`.

## 1. Contracts

- **The screen contract** (for example `screens.yaml`): each screen's id, route, the operations it calls, and its states: default, loading, empty, error, no access, and any its flow needs. It also holds every message in every supported language.
- **The API contract** the screen calls, owned by the backend. If the screen needs something the API lacks, change the API contract first (`references/backend.md`); never work around it in the client.
- The design tokens (spacing, type, colour) come from the design system, not from the screen.

Done when: the screen contract validates, every state has its messages in every language, and the generated client compiles.

## 2. Seams

- **The generated client** for every call. Never hand-write request or response types.
- **The backend-for-frontend** holds the session and the tokens; the browser holds only a secure, http-only cookie.
- **A component skeleton per screen state**, rendering from fixture data, with each state reachable.

Done when: every state renders from fixtures in every language, and no request type is hand-written.

## 3. Logic

- **The least powerful state that works**: local to the component first; lifted only when two components need it; server data in one cache keyed by the request; global state only for real cross-cutting concerns.
- **Real empty, error and no-access states**, saying what happened and what to do next. Never a blank panel or a spinner that never ends.
- **Loading that keeps its place**: skeletons sized like the content, streamed content announced, and optimistic updates only where the server can confirm or roll back.
- **The browser never decides access.** It shows what the server returned, and the no-access state when the server says so.
- **Follow the design system, not taste.** Use its spacing scale, type scale and colours; no invented gradients, shadows or ad-hoc sizes.
- **Responsive by default**: works from phone width up, with no horizontal scrolling.

Done when: the logic layer's check passes (the `factory` skill's `references/build.md`) and `decisions.mjs --check` holds. With `factory/build-order` `tests-first`, also when the work item's sealed tests are green; in the default layered order they are sealed after this layer.

## 4. Tests

Written and sealed by a session that did not build (the `testing` skill):
- component tests for each state, from fixtures;
- one journey test per journey file, on the real routes, in every supported language;
- an automated accessibility check on every state at the level the requirements name, plus a manual keyboard pass at milestone close.

## Languages and direction
- Every screen works in each supported language, and in right-to-left where a language needs it: layout mirrors, numbers and dates follow the locale, and mixed-direction text stays readable.
- Text comes from the screen contract's messages, never hard-coded strings.

## Accessibility
- Keyboard reachable, visible focus, labelled controls, focus moved and restored on dialogs, and announced changes (loading, errors, streamed content).

## Red flags

- A request type written by hand, or a token in browser storage.
- A state the contract lists but the screen cannot reach, or a state the contract does not list.
- A hard-coded string, colour or spacing value.
- A "Something went wrong" error with no next step.
- An access decision made in the browser.

## Verification before reporting

- [ ] Screen and API contracts changed first, and the generated client compiles.
- [ ] Every listed state renders, in every language and direction.
- [ ] The accessibility check passes on every state.
- [ ] `node factory/tools/decisions.mjs --check` holds.
- [ ] Each layer's check passed; with `tests-first`, the work item's sealed tests are green. No sealed test was edited.
