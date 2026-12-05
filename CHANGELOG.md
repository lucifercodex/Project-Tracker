## 1.2.4 — Automatic task assignment on first status update
- Enabled status changes on unassigned tasks for ordinary employees.
- The first user to change an unassigned task's status automatically becomes its assignee.
- Enforced auto-claim server-side and added a server-generated `Task Auto-Assigned` activity event.
- Kept assigned tasks restricted to their assignee and managers; other employees cannot take over an assigned task.
- Added UI ownership/claim hints and integration scenarios for first claim, another employee claiming a separate task, and cross-user takeover rejection.

# Changelog

## 1.2.3 — Task dropdown save reliability
- Fixed append-only audit validation for stale browser snapshots: the server now preserves existing history and merges only validated new activity entries.
- Made audit comparison independent of JSON object key order to support PostgreSQL JSONB round-trips.
- Task-status dropdowns now show success only after the server confirms the save; rejected changes reload authoritative state.
- Added integration coverage for sequential task updates, stale audit snapshots, JSONB key ordering, and rejection of modified historical records.

## 1.2.2 - 2026-12-05
- Added permanent job deletion for Admin accounts only.
- Added exact project-number confirmation to prevent accidental deletion.
- Preserved historical activity logs when a job and its task records are deleted.
- Added delete actions to the Jobs list and Job Details views.
- Added smooth page, table-row, toast and modal transitions with `prefers-reduced-motion` support.
- Improved focus treatment, button feedback, card elevation and page background styling.
- Added integration assertions for delete permissions, confirmation, audit retention and animation accessibility.

## 1.2.1 — New Job workflow hotfix

- Fixed the missing `isoDaysOffset()` local-calendar helper. Its absence caused the New Job button to throw before opening the creation form; it also affected attendance punch-in date defaults and Delivery monitoring.
- Added a document-level delegated click handler for New Job so the action remains active after page re-renders.
- Added a cache-busting query string for the frontend asset to prevent stale browser copies after deployment.
- New Job submission now waits for the server/database save to succeed before closing the form or displaying success. Failed saves keep the form available and show the server error.
- Restored client-side view defaults when loading server business data, so an authenticated user opens the Jobs & Tasks page instead of a blank main area.
- Added a create-job regression case covering 48 task records and duplicate project-number rejection.

## 1.2.3 — Task dropdown save reliability
- Fixed append-only audit validation for stale browser snapshots: the server now preserves existing history and merges only validated new activity entries.
- Made audit comparison independent of JSON object key order to support PostgreSQL JSONB round-trips.
- Task-status dropdowns now show success only after the server confirms the save; rejected changes reload authoritative state.
- Added integration coverage for sequential task updates, stale audit snapshots, JSONB key ordering, and rejection of modified historical records.
