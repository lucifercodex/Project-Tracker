# Changelog

## 2.4.0 — PWA Installation & Smart Push Notifications

- Added installable FiberOps PWA, dynamic QR route, manifest, service worker and app icons.
- Added authenticated device binding scoped to the current user and login session.
- Added explicit install / bind / test / remove controls on login, header and Profile.
- Re-login after logout, session expiry, password reset/change, account disable/revocation/deletion or workspace restore requires rebinding.
- Added Web Push for task assignments, mentions, Smart Notifications and server-generated Punch In / Punch Out reminders; Punch Out snooze is persisted server-side for five minutes.
- Added shift reminder relevance checks so punched-in, punched-out or overtime-extended attendance is not sent as a stale push.
- Added Notification Centre attendance actions for Punch In / Punch Out reminders.
- Added retries, expired endpoint cleanup, bounded device metadata and push-service host allow-list.
- Added protected external minute-sweep endpoint for hosts that sleep while idle.
- Kept push endpoint credentials out of portable backups; all devices rebind after restore.
- Added VAPID generation, deployment checklist, push setup instructions and unit/static regression coverage.
- No SQL schema migration or production data reset required.

## 2.3.4 — Strict Job-Level Delivery Status

- Live delivery totals require the current job-level status to be exactly `Delivered`.
- Task completion and job-level `Completed` remain independent from delivery.
- Reopened jobs no longer count as Delivered in live calendar and forecast totals.
