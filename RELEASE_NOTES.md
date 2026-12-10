# FiberOps 2.4.0 — PWA Installation & Smart Push Notifications

## Main release features

- Installable FiberOps PWA with a dynamic in-app QR code, manifest, service worker and generated app icons.
- Install and device-binding centre available from Login, the top header and Profile.
- Employees install FiberOps, sign in on the same installed phone/PC, explicitly grant notification permission and bind the current browser session.
- Re-login after logout/session expiry, password change/reset, account disable/revocation/deletion or workspace restore requires a fresh device bind.
- Device management includes per-account device listing/removal and a test notification.
- Web Push covers task assignments, mentions, Smart Notifications and server-generated Punch In / Punch Out reminders.
- Shift reminder notifications open the actual attendance reminder workflow; Punch Out snooze is persisted server-side for five minutes, and current attendance/overtime is checked to suppress stale reminders.
- Push endpoint host allow-list protects the server from arbitrary outbound HTTPS requests.
- External protected scheduler endpoint supports time-based reminders on hosting services that sleep when idle.
- Portable backups exclude session-bound push subscription credentials. Devices must rebind after restore.

## Configuration required

- Generate VAPID keys using `npm run generate:vapid` and add them as Render environment secrets.
- Verify `PUSH_SCHEDULER_TOKEN` exists on the existing Render service.
- For Render Free, configure an external one-minute POST to `/api/internal/push-sweep` with the Bearer token, or move to an always-on plan for dependable reminders.
- See `PUSH_NOTIFICATIONS_SETUP.md` and `DEPLOYMENT_CHECKLIST.md`.

## Compatibility and safety

- Web-only; no Android APK.
- Existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY` are retained.
- No SQL migration, workspace reset or destructive database operation.
- Real FiberOps authentication remains in place; no demo login credentials or fake authentication flow was copied from the visual reference.
