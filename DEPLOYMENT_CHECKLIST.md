# FiberOps Web v2.3.4 — Staging & Deployment Checklist

## Before deployment
- Take a Full Workspace Backup from the existing Admin Panel.
- Preserve the current Render service and Neon project.
- Preserve `DATABASE_URL`, `SETUP_KEY`, and current one-instance scheduler configuration.
- Deploy the web ZIP to staging first; do not reset or recreate the production workspace.

## Authentication and login
- Verify Aurora login screen on desktop, tablet and phone.
- Verify Employee ID/password submission reaches `/api/auth/login`.
- Verify invalid credentials show a controlled error and valid users enter the existing workspace.
- Verify password show/hide control.
- Verify forced password change and first-admin setup still work.
- Verify no demo credentials or fake sign-up/reset flow is present.

## Guidelines
- Open Add Guideline and verify the card stays within the viewport.
- Scroll the form body while the title/header and Cancel/Save footer remain visible.
- Test long Special Requirements content, Save and Cancel.
- Open a Guideline detail and verify its body scrolls within the card.
- Repeat in Light/Dark modes and on phone widths.

## Job delivery semantics
- Confirm Job Status includes both Completed and Delivered as separate values.
- Confirm completing all tasks does not mark a job Delivered.
- Confirm only an explicit job-level status change to Delivered appears in delivery counts, trends, calendars, reports and exports.
- Confirm Completed jobs appear as Completed · Awaiting Delivery (or Overdue when past due), never as Delivered.

## Jobs & Tasks
- Confirm Saved Views dropdown and Save View button are absent from the Jobs List filter bar and Task filter bar.
- Confirm Search, Status, Columns, Employee, Priority, Due Date and Category filters remain.
- Verify List/Card toggle, job priority, task operations and existing column preferences.

## Personal Card Layout prototype
- Open the separately supplied `FiberOps-Personal-Card-Layout-Prototype.html` in Chrome.
- Test drag, resize, Fit to Area, invalid red boundary, Save Layout and Reset to Default.
- Note: prototype persistence is browser-local and is not the production server-side per-user layout service.

## Final acceptance
- Run `npm run check` and `npm run test:unit` after dependency installation.
- Run `npm test` in an environment with dependencies installed and confirm the HTTP integration test passes.
- Test separate employee accounts and confirm no user's preferences or data leak across accounts.
- Test real Android Chrome and desktop Chrome before production promotion.

## Data and deployment safety
- No SQL migration, workspace reset or destructive operation is part of this release.
- Do not change the production database URL or setup key.
- No Render deployment or production Neon write was performed during packaging.

## Release verification
- `npm run check` passes.
- `npm run test:unit` passes (248 tests).
- Run `npm test` in a dependency-enabled environment; the packaging environment could not start the HTTP integration test because Express was unavailable.

## 2.3.4 delivery-status acceptance check

- Confirm a job in `Delivery Today` or `Completed` is not counted as Delivered even if its Activity Log contains an older Delivered transition.
- Confirm only a job currently set to job-level `Delivered` appears in Delivery Calendar and Forecast Delivered totals.
- Confirm a reopened job disappears from current Delivered counts while its old status transitions remain in Activity Logs.
- Confirm task completion alone never increments Delivered totals.
