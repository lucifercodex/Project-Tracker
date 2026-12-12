# FiberOps 2.4.4 — Deployment & Connectivity Checklist

## Before deployment
- [ ] Confirm the Render build installs the new `compression` runtime dependency.
- [ ] Keep the existing single Render instance; do not scale horizontally without adding shared Socket.IO pub/sub and cross-instance state refresh.
- [ ] Take a Full Workspace Backup.
- [ ] Preserve the current Render service and Neon project.
- [ ] Preserve `DATABASE_URL` and `SETUP_KEY`; use the existing Neon pooled connection string.
- [ ] Do not commit VAPID private key or scheduler token.

## Render environment
- [ ] Set `PUBLIC_APP_URL=https://fiberops-task-logger.onrender.com`.
- [ ] Run `npm install` locally and `npm run generate:vapid` once.
- [ ] Add generated `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` to Render Environment.
- [ ] Set `VAPID_SUBJECT=https://fiberops-task-logger.onrender.com` (or a real mailto contact URI).
- [ ] Verify `PUSH_SCHEDULER_TOKEN` exists in the existing Render service; the Blueprint declares a generated secret.
- [ ] Deploy and verify `/api/push/config` returns `enabled: true` and a public key (never exposes private key).

## PWA installation
- [ ] Open the login screen and press Install FiberOps / Scan QR.
- [ ] Scan `/install/qr.svg` on the target phone.
- [ ] Android: open in Chrome and choose Install app / Add to Home screen.
- [ ] iOS/iPadOS: open in Safari, Share → Add to Home Screen, then launch the installed icon.
- [ ] Desktop: use Chrome/Edge Install app action.
- [ ] Confirm `/site.webmanifest` and `/sw.js` load over HTTPS.

## Account/device binding
- [ ] Sign in on the exact phone/computer that will receive push notifications.
- [ ] Open the installed FiberOps app and choose Bind this device & enable notifications.
- [ ] Grant OS/browser notification permission.
- [ ] Send a test notification and confirm it arrives.
- [ ] Confirm another device/browser requires its own independent binding.
- [ ] Sign out; confirm that device's server binding is removed.
- [ ] Sign in again on that device; confirm the app asks to bind again.
- [ ] Reset/revoke an account and confirm its old device bindings are removed.
- [ ] Remove a device from the user's device list and confirm it no longer receives notifications.

## Notification behavior
- [ ] Assign a new task and confirm the assigned employee receives one push.
- [ ] Add a mention and confirm the mentioned employee receives one push.
- [ ] Generate an approaching/overdue/query Smart Reminder and verify push delivery.
- [ ] Verify a Punch In push reminder at shift start when no attendance exists.
- [ ] Verify a Punch Out push reminder after scheduled shift end while attendance remains open.
- [ ] Confirm already-punched-in or overtime-extended employees do not receive the corresponding shift reminder.
- [ ] Confirm notification click opens FiberOps and the Notification Centre.
- [ ] Confirm notification read/acknowledged before dispatch is not pushed.
- [ ] Confirm 404/410 push endpoints are pruned and transient failures retry with limits.

## Scheduler reliability
- [ ] If using Render Free, configure an external scheduler to POST every minute to `/api/internal/push-sweep` with `Authorization: Bearer <PUSH_SCHEDULER_TOKEN>`.
- [ ] Verify unauthorized calls return 404.
- [ ] Verify the scheduler endpoint returns `{ok:true}` with the correct token.
- [ ] Alternatively, move the service to an always-on plan. Render Free services can sleep after 15 minutes without inbound traffic/WebSocket messages.

## Testing and data safety
- [ ] Open Guidelines, edit an existing record, and confirm the field is labeled “CLLI Code” and its existing value is retained.
- [ ] Open a saved guideline detail view and confirm it displays “CLLI Code”.
- [ ] Run `npm run check`.
- [ ] Run `npm run test:unit`.
- [ ] Run `npm test` with dependencies installed and confirm HTTP integration tests.
- [ ] Test Android, iOS Home Screen PWA, Windows Chrome and Edge.
- [ ] Verify push subscriptions are not included in portable backups and all devices must rebind after restore.
- [ ] Verify no user can see or manage another user's devices.
- [ ] Verify a device bound to one account is transferred, not duplicated, when rebound to another account.

## Important
Push notifications require HTTPS, a supported browser, an installed PWA, permission granted, a logged-in user on that exact device, and VAPID secrets configured on Render. Push notification delivery is best-effort and depends on the browser/OS push service and network availability.


## Connectivity and performance validation
- [ ] Confirm `/healthz` returns `ok: true`, `storage: neon-postgresql`, and a numeric `databaseLatencyMs`.
- [ ] Confirm `/app.js?v=2.4.4.0` returns `Cache-Control: public, max-age=31536000, immutable`.
- [ ] Confirm the HTML root and `/sw.js` revalidate and the service worker reports cache version `fiberops-shell-v2.4.4.0`.
- [ ] Confirm browser DevTools Network shows compressed large JavaScript/JSON responses where the browser advertises gzip/Brotli support.
- [ ] Confirm the Sync indicator reaches **Live Sync Connected** and switches back after briefly disabling/re-enabling network.
- [ ] Confirm a user can save a task update from one browser and see the live update in a second signed-in browser.
- [ ] Keep `PG_POOL_MAX` at its default 4 unless measured Neon connection pressure justifies a bounded override (1–10).
- [ ] Do not use production data for destructive integration tests; use a disposable database only.
