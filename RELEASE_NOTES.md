# FiberOps 2.4.4 — CLLI Code Field Label

## Guidelines form update

- Replaced the visible “CO Area” label with “CLLI Code” in both Add/Edit Guidelines and the read-only guideline details view.
- Existing guideline records keep their current values. The app continues using the legacy `coArea` property internally for backward compatibility, so no data conversion or Neon migration is required.
- Updated frontend asset and service-worker cache versions to `2.4.4.0` so browsers load the latest label.

## Compatibility and deployment

- Based on FiberOps 2.4.3.
- No database schema migration, reset, or data rewrite.
- Preserve the existing Neon database, `DATABASE_URL`, `SETUP_KEY`, and Render service configuration.
- Web-only release; no Android APK.

## Validation

- `npm run check` — passed.
- `npm run test:unit` — 302/302 passed.
- HTTP integration testing could not run because Express is not installed in this build environment.
- Live Render/Neon verification remains a deployment-stage check.
