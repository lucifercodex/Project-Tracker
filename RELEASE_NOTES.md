# FiberOps 2.4.3 — Global Processing Acknowledgement

## User interaction feedback

- Added a compact floating processing indicator that acknowledges button clicks, primary navigation, keyboard activation, form submission and select/checkbox/radio changes across all pages and modals.
- The indicator appears immediately with “Working on it…” and stays visible while a related API request is pending, then fades away after completion.
- The indicator does not block the page, is readable by assistive technology, adapts to light/dark themes, and respects reduced-motion preferences.
- API tracking is limited to requests following a user action or another active request so boot-time and background connectivity checks do not create distracting loader flashes.

## Compatibility and data safety

- Based on FiberOps 2.4.2; existing Neon workspace data, database schema, API behavior, user accounts, and Render environment settings are unchanged.
- Web-only release; no Android APK.
- Bumped versioned frontend and service-worker cache keys to `2.4.3.0`.

## Validation

- `npm run check` — passed.
- `npm run test:unit` — passed, 300/300 tests.
- `npm test` — 300 tests passed; the HTTP integration test could not start because `express` is not installed in this build container.
- HTML parser smoke check and JavaScript syntax validation — passed.
- Browser-level visual behavior and live Render/Neon behavior must be confirmed after deployment; these are not simulated by the static test suite.
