# Changelog

## 2.4.5 — Employee Current Work, Guideline Categories & Complete Export
- Added a new **Current Work** sidebar page. Admins and Moderators can review active assigned tasks grouped alphabetically by employee; regular employees see their own assignments. Each item includes job identifiers, location, status, due date, task details and a Job Details shortcut.
- Employee records and employee selectors now use case-insensitive alphabetical order throughout the workspace.
- Guidelines are alphabetically ordered by market. The default **None** view shows every card individually; optional **City**, **County** and **State** controls stack records at the chosen level.
- Added visible card hover feedback to the Guidelines page.
- Moved Edit/Delete actions to the top of guideline details and Cancel/Save actions to the top of the Add/Edit form so they remain available without scrolling to the bottom.
- The Guidelines page export continues to include the complete stored records. The full workspace Excel export now includes a dedicated **Guidelines** sheet with every known field, creation/update metadata and any additional legacy/future fields present in stored records.
- Retained the visible **CLLI Code** label while preserving the existing `coArea` storage key.
- No Neon schema migration, database reset or existing workspace-data rewrite.
- Updated frontend and service-worker cache keys to `2.4.5.0`.

## 2.4.3 — Global Processing Acknowledgement
- Added a global, non-blocking loading/processing pill for clicks, keyboard activation, form actions, and pending user-initiated API requests across all pages.
- Added light/dark styling, accessibility status announcements, and reduced-motion support.

## 2.4.2 — Neon Connectivity & Performance
- Compressed eligible HTTP responses and Socket.IO messages to reduce transfer size for large workspace syncs and frontend bundles.
- Added atomic Neon revision compare-and-swap persistence, replacing the separate row-lock read and update round trip while preserving conflict detection.
- Tuned PostgreSQL pool defaults with bounded pool sizing, keep-alive, and explicit connection/query/statement/idle-transaction timeouts.
- Added database latency to the health response for connection monitoring.
- Added bounded request timeouts and bounded retry behavior for safe browser reads only; state-changing requests are never auto-replayed.
- Configured WebSocket-first live sync with polling fallback, reconnect backoff and Socket.IO compression.
- Deferred external bootstrap/chart/icon scripts and added origin preconnects; release-versioned frontend assets now use immutable browser caching.
- No Neon schema migration, production workspace reset, or production data modification is required.
