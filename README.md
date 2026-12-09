# FiberOps Task Logger — v2.3.2 (Web-only)

FiberOps is a shared task, project delivery, attendance and operations workspace backed by the existing PostgreSQL/Neon JSON workspace and a Render-hosted Node.js service.

## 2.3.2 highlights
- Aurora-inspired centered glass login screen using the real FiberOps authentication endpoint.
- Scrollable, viewport-bounded Guidelines Add/Edit and detail cards with fixed title and form actions.
- Removed Saved Views / Save View controls from Jobs & Tasks and per-job Task filters while retaining all other filters.
- Smooth standalone Personal Card Layout HTML prototype with animation-frame drag handling and eased card settling.

## Existing release capabilities
- Market Intelligence and Smart Notifications.
- Job Priority and Delivered display compatibility.
- Per-user Jobs & Tasks column preferences.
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
- No database migration or workspace reset is required by the 2.3.2 changes.

See `RELEASE_NOTES.md`, `BUILD_VALIDATION.txt` and `DEPLOYMENT_CHECKLIST.md` for release-specific details and known test limitations.

## Verification note

The 238-test unit/static suite passes. The full `npm test` command includes an HTTP integration test that requires Express to be installed; in the packaging environment that test could not start because `express` was unavailable. Install dependencies with `npm install` before running the full integration suite.
