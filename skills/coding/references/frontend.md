# Frontend: screens, states and clients

Read with the `coding` skill. A screen is built from its spec, not invented on the way.

## Screens come from a contract
- Every screen has an id and a list of states in a screen contract (for example `screens.yaml`): default, loading, empty, error, no access, and any its flow needs. Build every state the contract lists, and nothing it does not.
- The client is generated from the API contract. Never hand-write request or response types.
- Text comes from the screen contract's messages, never hard-coded strings.

## Security in the browser
- No tokens in the browser. A backend-for-frontend holds the session; the browser holds only a secure, http-only cookie.
- The browser never decides access. It shows what the server returned, and a no-access state when the server says so.
- No secrets or personal data in logs, analytics or error reports.

## Languages and direction
- Every screen works in each supported language and in right-to-left where a language needs it: layout mirrors, numbers and dates are formatted by locale, and mixed-direction text stays readable.
- Each screen state is tested in every language the product supports.

## Accessibility
- Keyboard reachable, visible focus, labelled controls, and announced state changes (loading, errors, streamed content).
- An automated accessibility check runs on every screen state at the level the requirements name (for example WCAG 2.1 AA), plus a manual pass at milestone close.

## Tests for screens
- Component tests for each state from fixtures; a journey test drives the real routes end to end (the `testing` skill).
- A screenshot is evidence in a walkthrough, not a test by itself.
