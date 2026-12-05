# Changelog

## 1.2.1 — New Job workflow hotfix

- Fixed the missing `isoDaysOffset()` local-calendar helper. Its absence caused the New Job button to throw before opening the creation form; it also affected attendance punch-in date defaults and Delivery monitoring.
- Added a document-level delegated click handler for New Job so the action remains active after page re-renders.
- Added a cache-busting query string for the frontend asset to prevent stale browser copies after deployment.
- New Job submission now waits for the server/database save to succeed before closing the form or displaying success. Failed saves keep the form available and show the server error.
- Restored client-side view defaults when loading server business data, so an authenticated user opens the Jobs & Tasks page instead of a blank main area.
- Added a create-job regression case covering 48 task records and duplicate project-number rejection.
