# FiberOps Web Release 2.0.1

## Included
- Guidelines export for all signed-in users; Admin-only Guidelines backup, restore and Clean Database, strictly limited to Guidelines records.
- Admin-only Activity Log cleanup modes: clear all records or clear records older than a selected date. A full safety snapshot is created before cleanup and a separate protected Admin audit record is retained.
- Bulk task operations: bulk reassign, status update, priority update, archive and restore. Changes use existing role and assignment permissions and generate task Activity Log records. Archived tasks are hidden from active tasks and employee To-Do lists until restored.
- Modern SaaS visual refresh across all pages and modules, with balanced/fluid animation, responsive layout, coordinated light/dark styles and reduced-motion support.
- Delivery Calendar now shows every job with a due-date commitment in the selected month, regardless of job status, alongside delivery history.
- Forecast & Planning now displays numeric monthly job totals and daily/weekly counts only; individual job names and project numbers are hidden from that module. Existing saved forecast data is retained.
- Existing v2.0.0 Guidelines and login revocation features and prior application functionality retained.

## Data safety
- Existing Neon PostgreSQL `fiberops_state` JSONB workspace and Render deployment configuration are retained.
- `adminAuditLogs` is added as a defaulted collection in the existing workspace object; no destructive SQL migration, account recreation or workspace reset is required.
- Guidelines cleanup never changes Jobs, Tasks, Users or other FiberOps collections. Activity Log cleanup affects only Activity Log rows; protected Admin audit entries and the independent pre-cleanup safety snapshot remain.
- Take a full workspace backup before deploying.

## Verification
- See the final package audit summary for the exact syntax/unit/integration test outcomes from this build environment.
- Browser-level testing and production deployment are not performed by packaging alone.
