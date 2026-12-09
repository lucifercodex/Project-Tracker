# FiberOps Web Release 2.3.4 — Strict Current Delivery Status

## Delivery calendar and forecast correction

Live Delivered entries are now derived only from explicit job-level `Delivered` transitions for jobs whose CURRENT job-level status is still exactly `Delivered`. If a job was once marked Delivered but is subsequently reopened or moved to another status (for example, `Delivery Today`), it is removed from current Delivered totals, calendar cells and forecast delivery counts. Its historical status transitions remain available in Activity Logs.

For jobs that have been reopened and later explicitly Delivered again, only the latest Delivered transition is used for current delivery reporting, so one current job is counted once. Task completion, including 100% task completion, and job-level `Completed` do not constitute delivery.

## Scope

The shared delivery-event logic is used by Delivery Calendar, Forecast Planning, Market Intelligence, Monitoring metrics, delivery trends and report exports. The Dashboard delivery trend drill-down also opens only currently Delivered jobs. Existing due-date commitment display is unchanged and remains independent of delivery status.

## Data safety

- No SQL schema migration.
- No Neon data reset or workspace recreation.
- No historical Activity Log records are deleted or rewritten.
- Previously saved forecast plans are preserved.
- Existing Render configuration and environment variables remain unchanged.

## Validation

- `npm run check`: passed.
- Unit/static regression tests: 251 passed (final count recorded in `BUILD_VALIDATION.txt`).
- HTML parsing and CSS parsing: passed.
- Extracted release ZIP integrity: passed.
- Full HTTP integration test: blocked in this build environment because the Express dependency is not installed; the integration server did not start.
- Live Render/Neon verification: not performed.
