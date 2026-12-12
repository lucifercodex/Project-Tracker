# FiberOps 2.4.2 — Neon Connectivity & Performance Update

## Performance and connectivity changes

- Neon workspace writes now use an atomic compare-and-swap update keyed by the current revision. The database rejects stale revisions; the server refreshes its cached workspace and returns the existing conflict response.
- PostgreSQL connection pooling now has bounded, configurable capacity, keep-alive and explicit connection/query/statement timeouts. `/healthz` exposes database response latency.
- HTTP text/JSON responses and Socket.IO payloads are compressed when large enough to benefit.
- Versioned frontend assets use long-lived immutable caching; the root HTML and service worker continue to revalidate so new releases are picked up.
- Browser API requests have a bounded timeout. Only safe GET/HEAD requests can retry transient network, 502, 503 or 504 failures; POST/PUT/PATCH/DELETE actions are never automatically replayed.
- Socket.IO attempts WebSocket first, retains polling fallback and reconnects with bounded backoff.
- Tailwind, Chart.js, Lucide and Socket.IO browser scripts are deferred, and their origins are preconnected to reduce parser-blocking and connection setup overhead.

## Deployment and production-data safety

- Keep the existing Render service, Neon project, pooled `DATABASE_URL`, `SETUP_KEY`, and single-instance setting.
- Do not reset/recreate the Neon database or the workspace. No database migration is included.
- The existing `fiberops_state` JSONB payload and `fiberops_safety_backups` structure are unchanged.
- Keep `PG_POOL_MAX` within 1–10 if overriding it. Defaults and optional pool timeouts are documented in `.env.example`.
- `compression` is now a runtime dependency; Render's existing `npm install --omit=dev` build command installs it on deploy.
- Bumped the static asset and service-worker cache key to `2.4.2.0`.

## Validation

- `npm run check` — passed.
- `npm run test:unit` — passed (all unit and static regression tests).
- Full `npm test` HTTP integration test — not completed in this build environment because the package dependencies are not installed and npm registry access timed out (`EAI_AGAIN`). Run `npm install` followed by `npm test` in the deployment/build environment.
- Live Render/Neon deployment and real-world latency measurement — not performed from this environment.

## Existing product behavior retained

- Web-only; no Android APK.
- Authentication, role restrictions, revision conflict behavior, backup/restore safeguards, session-bound push binding, task/job logic and existing Neon data are preserved.
