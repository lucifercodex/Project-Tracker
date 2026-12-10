# FiberOps Task Logger — v2.4.0 (Web-only)

FiberOps is a shared task, project delivery, attendance and operations workspace backed by the existing PostgreSQL/Neon JSON workspace and a Render-hosted Node.js service.

## 2.4.0 highlights

- Installable Progressive Web App (PWA) with a dynamic in-app QR code, app manifest, service worker and generated FiberOps icons.
- Session-bound push device registration. Employees must install FiberOps, sign in on the same device and explicitly bind that device before it receives personal push notifications. Signing out, session expiry, password reset, account disable/revocation or workspace restore requires the device to sign in and bind again.
- Web Push delivery for new task assignments, mentions, Smart Notification reminders and server-generated Punch In / Punch Out shift reminders, with retry limits, expired-subscription cleanup and notification deep links.
- Device management from the profile/header install centre, including test notification and removal of a registered device.
- Protected scheduler sweep endpoint for external minute-based scheduling where the hosting plan can sleep while idle.
- No Android APK, no workspace reset and no database schema migration. Push device subscriptions are stored in the existing JSON workspace and intentionally excluded from portable backup exports; every device must rebind after restore.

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
