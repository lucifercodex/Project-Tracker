# FiberOps Task Logger — v2.3.4 (Web-only)

FiberOps is a shared task, project delivery, attendance and operations workspace backed by the existing PostgreSQL/Neon JSON workspace and a Render-hosted Node.js service.

## 2.3.4 highlights

- Live Delivered counts in Delivery Calendar, Forecast, Market Intelligence and Monitoring now require the job's current Job Status to be exactly `Delivered`. Historical Delivered transitions for a job that has since been reopened remain in Activity Logs but no longer count as live delivered jobs. Only the latest explicit Delivered transition is counted per currently delivered job.
- Enforced explicit job-level delivery: only Job Status `Delivered` counts as delivered; Job Status `Completed` and completed tasks remain distinct.
- Market Intelligence separates `Completed · Awaiting Delivery` from Delivered, Active and Overdue jobs.
- Aurora-inspired centered glass login screen using the real FiberOps authentication endpoint.
- Scrollable, viewport-bounded Guidelines Add/Edit and detail cards with fixed title and form actions.
- Removed Saved Views / Save View controls from Jobs & Tasks and per-job Task filters while retaining all other filters.
- Smooth standalone Personal Card Layout HTML prototype with animation-frame drag handling and eased card settling.

## Existing release capabilities
- Market Intelligence and Smart Notifications.
- Job Priority and explicit job-level Delivered status.
- Per-user Jobs & Tasks column preferences.
- Explicit job-level Delivered status, separate from task completion and job Completed status; Market Intelligence also separates Completed-but-not-Delivered jobs from Active and Delivered.
- Horizon workspace navigation, Dashboard, Monitoring, Guidelines, Forecast, Attendance, Admin and Activity Logs.

## Run locally
Requires Node.js 20.18+ and dependencies installed from `package.json`.

```bash
npm install
npm run check
npm run test:unit
npm test
npm start
```

## Deployment safety
- Web-only release; no Android APK.
- Keep the existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY`.
- Take a Full Workspace Backup and validate in staging before production.
- No database migration or workspace reset is required by the 2.3.4 changes.

See `RELEASE_NOTES.md`, `BUILD_VALIDATION.txt` and `DEPLOYMENT_CHECKLIST.md` for release-specific details and known test limitations.

## Verification note

The 248-test unit/static suite passes. The full `npm test` command includes an HTTP integration test that requires Express to be installed; in the packaging environment that test could not start because `express` was unavailable. Install dependencies with `npm install` before running the full integration suite.
