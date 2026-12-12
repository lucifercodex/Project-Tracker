# Changelog

## 2.4.4 — CLLI Code Field Label
- Renamed the Guidelines form field label from “CO Area” to “CLLI Code”.
- Updated the Guidelines detail view to display “CLLI Code” consistently.
- Kept the existing `coArea` storage key so existing Neon records remain readable and editable without a database migration.
- Bumped frontend and service-worker cache keys to 2.4.4.0.


## 2.4.3 — Global Processing Acknowledgement
- Added a global, non-blocking loading/processing pill for clicks, keyboard activation, form actions, and pending user-initiated API requests across all pages.
- Added light/dark styling, accessibility status announcements, and reduced-motion support.
- Bumped browser/service-worker cache key to 2.4.3.0.


## 2.4.2 — Neon Connectivity & Performance

- Compressed eligible HTTP responses and Socket.IO messages to reduce transfer size for large workspace syncs and frontend bundles.
- Added atomic Neon revision compare-and-swap persistence, replacing the separate row-lock read and update round trip while preserving conflict detection.
- Tuned PostgreSQL pool defaults with bounded pool sizing, keep-alive, and explicit connection/query/statement/idle-transaction timeouts.
- Added database latency to the health response for connection monitoring.
- Added bounded request timeouts and bounded retry behavior for safe browser reads only; state-changing requests are never auto-replayed.
- Configured WebSocket-first live sync with polling fallback, reconnect backoff and Socket.IO compression.
- Deferred external bootstrap/chart/icon scripts and added origin preconnects; release-versioned frontend assets now use immutable browser caching.
- Bumped the frontend and service-worker cache key to 2.4.2.0.
- No Neon schema migration, production workspace reset, or production data modification is required.

## 2.4.1 — PWA Installation & Smart Push Notifications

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

## 2.4.1 — Guidelines Save Fix
- Fixed the missing `cleanGuideline` server import used by Add/Edit Guidelines API routes.
- All Guidelines fields are optional; blank or omitted values are saved as empty strings.
- Persisted and validated Other Website 1 and Other Website 2 fields.
- Updated the Add Guideline form text to explain that fields are optional.
- Preserved Admin/Moderator permissions, existing records and Guidelines-only backup/restore behavior.
