# FiberOps Task Logger — v2.4.5 (Web-only)

FiberOps is a shared task, project delivery, attendance and operations workspace backed by the existing PostgreSQL/Neon JSON workspace and a Render-hosted Node.js service.

## 2.4.5 highlights

- Employee names are sorted alphabetically throughout employee directories, employee selectors, workload comparisons and employee-based views.
- Added a **Current Work** sidebar page. Admins and Moderators see active assignments grouped by employee; regular employees see their own current work with job and task details and a shortcut to Job Details.
- Guidelines are alphabetically ordered. **None** shows every guideline card individually; **City**, **County** and **State** explicitly stack cards at the selected level. Automatic county stacking has been removed.
- Added stronger Guidelines card hover feedback and moved Edit/Delete plus Cancel/Save actions to the top of their respective dialogs.
- The standalone Guidelines export keeps every stored field. The full workspace Excel export now includes a dedicated **Guidelines** sheet with all known fields, rich requirements, URLs, CLLI/EXCH values, metadata and additional legacy/future keys.
- The visible CLLI Code label still maps to the legacy `coArea` property; no Neon migration is required.
## 2.4.2 highlights

- Faster Neon writes using a single atomic revision compare-and-swap query; stale writes still return a conflict and reload the latest workspace.
- Bounded PostgreSQL pool sizing, connection/query/statement timeouts, keep-alive and database latency reporting on `/healthz`.
- Compressed HTTP responses and Socket.IO message compression for large state payloads.
- Versioned frontend assets are cached immutably; the HTML shell and service worker still revalidate for safe releases.
- Browser API reads have bounded timeouts and limited retry for transient network/gateway failures; writes are never automatically replayed.
- Live updates prefer WebSocket with polling fallback and automatic reconnect. External CDN scripts are deferred to reduce HTML parser blocking.

## 2.4.1 highlights

- Installable Progressive Web App (PWA) with a dynamic in-app QR code, app manifest, service worker and generated FiberOps icons.
- Session-bound push device registration. Employees must install FiberOps, sign in on the same device and explicitly bind that device before it receives personal push notifications. Signing out, session expiry, password reset, account disable/revocation or workspace restore requires the device to sign in and bind again.
- Web Push delivery for new task assignments, mentions, Smart Notification reminders and server-generated Punch In / Punch Out shift reminders, with retry limits, expired-subscription cleanup and notification deep links.
- Device management from the profile/header install centre, including test notification and removal of a registered device.
- Protected scheduler sweep endpoint for external minute-based scheduling where the hosting plan can sleep while idle.
- No Android APK, no workspace reset and no database schema migration. Push device subscriptions are stored in the existing JSON workspace and intentionally excluded from portable backup exports; every device must rebind after restore.

## Connectivity and performance

- Keep the existing `DATABASE_URL` pointed at the Neon pooled connection string. The default PostgreSQL pool is four connections; `PG_POOL_MAX` may be set from 1 to 10 when needed.
- Optional pool tuning variables are listed in `.env.example`. The defaults are intended for the existing single-instance Render deployment.
- Keep `numInstances: 1` unless cross-instance state and Socket.IO pub/sub are introduced. Each process keeps a hot in-memory workspace cache, so horizontally scaling this deployment is not currently a supported performance shortcut.
- The 2.4.5 update does not migrate or reset the live workspace, drop tables, or change the JSONB payload format. It retains the same `fiberops_state` and safety-backup tables.

## Push setup

1. Install Node.js 20.18+ and dependencies: `npm install`.
2. Generate a VAPID key pair once: `npm run generate:vapid`.
3. In the existing Render service's Environment page, add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` using the generated values. Set `PUBLIC_APP_URL=https://fiberops-task-logger.onrender.com`.
4. Keep `PUSH_SCHEDULER_TOKEN` as a long random secret. The Render Blueprint declares it as a generated secret; verify it exists on the existing service after the Blueprint update.
5. Deploy, open FiberOps, sign in on the phone/computer, install the PWA, then use **Install FiberOps / Device Notifications → Bind this device & enable notifications**. Send a test notification.
6. Each browser/device needs its own install and binding. Logging out or signing in again invalidates that session's binding; sign in and bind again on that same device.

Never place `VAPID_PRIVATE_KEY` or `PUSH_SCHEDULER_TOKEN` in Git, client code or screenshots. Do not reuse generated VAPID keys across unrelated apps.

## Scheduled reminders on Render Free

The Smart Notification and Web Push loops run in the web process. Render Free web services spin down after 15 minutes without inbound HTTP requests or WebSocket messages. While the service is asleep, time-based shift/deadline reminders cannot be generated until it wakes. For reliable time-based reminders, configure an external scheduler to send an HTTPS `POST` once per minute to:

`https://fiberops-task-logger.onrender.com/api/internal/push-sweep`

with header `Authorization: Bearer <PUSH_SCHEDULER_TOKEN>`. The endpoint uses constant-time token comparison and returns 404 to unauthorized callers. Alternatively, use an always-on hosting plan. See Render's Free plan documentation: https://render.com/docs/free.

## Run locally

```bash
npm install
npm run check
npm run test:unit
npm test
npm start
```

## Deployment safety
- Preserve the existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY`.
- Do not reset or recreate the production workspace.
- Take a Full Workspace Backup before deployment.
- Device push subscriptions are session-bound and are not exported in backups; devices must rebind after restore.
- VAPID private key and scheduler token must be set as Render secrets, not committed to Git.

See `PUSH_NOTIFICATIONS_SETUP.md`, `RELEASE_NOTES.md`, `BUILD_VALIDATION.txt` and `DEPLOYMENT_CHECKLIST.md` for release-specific details.

### Guidelines 2.4.1 correction
All Guideline fields are optional. Save a partially completed record and edit it later. Existing validation applies only to values provided.
