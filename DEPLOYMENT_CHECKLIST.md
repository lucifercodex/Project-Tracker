## 2.3.1 Personal Jobs & Tasks Column Layout acceptance checks
- Sign in as two different users; confirm each receives their own default Jobs & Tasks List View layout.
- In the Columns manager, show/hide optional fields and rearrange Project, Location, HUB, INFINIUM, CLLI and other fields using drag-and-drop.
- On a phone, use Move Up / Move Down controls and confirm the same arrangement can be saved without desktop drag support.
- Confirm Project and Actions cannot be hidden.
- Save a layout, sign out and sign back in; confirm the exact order and visible fields are restored.
- Sign in as the same employee from another browser/device; confirm the saved layout follows that account. Sign in as a different employee; confirm their independent layout is not affected.
- Download a Full Workspace Backup containing custom column preferences, restore it in an isolated test workspace and confirm preferences remain intact.
- Restore a legacy backup without `userPreferences`; confirm Jobs & Tasks uses the default columns.
- Confirm columns remain independent of Card View and do not affect job/task records or Job Priority values.

## Login screen regression acceptance checks
- Open the site in a signed-out browser at desktop width. Confirm the branded welcome panel and sign-in panel both fit the viewport with no narrow left-column clipping.
- At phone widths (320px, 360px, 390px and 430px), confirm the sign-in panel is centered, the employee ID/password fields and Sign In button fit, and the theme control remains reachable.
- Test the first-admin setup screen and forced password-change screen; both should use the full viewport rather than the Horizon sidebar grid.
- Sign in and confirm the normal Horizon sidebar/header layout is restored.
- Repeat the login check in Light and Dark modes and after a hard refresh.

# FiberOps Web v2.3.1 — Staging & Deployment Checklist

This checklist is for validating the packaged v2.3.1 update before promoting it to the existing Render production service. Packaging does not itself constitute browser QA or production verification.


## 2.3.0 Market Intelligence acceptance checks
- Open Dashboard → Market Wise. Confirm jobs are grouped by City/Market + State, including the Unspecified Market/State bucket where applicable.
- Apply a State filter and then a Market filter; verify the KPI totals, comparison view, market directory and CSV export reflect the selected filters.
- Select two different markets. Confirm the comparison shows Total, Delivered, Active and Overdue counts for both markets.
- Confirm each project number opens the matching Job Details record.
- Review the 12-month delivery trend. Historical points are derived from recorded Job Status Updated → Completed activity events; jobs completed before event history was introduced may not have historical trend points.

## 2.3.0 Smart Notification acceptance checks
- Use test accounts with Admin, Moderator and Employee roles in a staging workspace.
- Leave an active task unassigned; confirm enabled Admin/Moderator users receive a persistent in-app reminder.
- Assign a task with a past due date; confirm the assigned employee and managers receive an overdue reminder.
- Assign a task due today/tomorrow; confirm the employee receives an approaching-deadline reminder.
- Set a task to Have Doubt or Need Query Raise; confirm its assignee receives the unresolved-query reminder. For an unassigned query, confirm managers are notified.
- Leave an approaching/query reminder unacknowledged for four hours in a controlled test; confirm Admin/Moderator escalation and the escalation history.
- Acknowledge a reminder as the intended recipient; confirm another account cannot acknowledge it and the history records the actor/time.
- Complete, reassign or change the due date of an alerted task; confirm the old reminder is marked resolved and does not escalate later.
- Download and restore a full-workspace backup containing smart reminders; confirm acknowledgement/escalation history is retained.
- Smart reminders are in-app Notification Centre messages only. No email, SMS, browser push or OS push is included.
- Keep the Render instance count at one (`numInstances: 1`) while using the in-process reminder scheduler.

## Before deployment
1. Sign in as Admin and download a **Full Workspace Backup**.
2. Keep the existing Git repository, Render service, `DATABASE_URL`, `SETUP_KEY` and Neon project unchanged.
3. Deploy first to a staging service or isolated test environment using a copy of the workspace, never production data.
4. Confirm `/healthz` reports healthy and sign in using test accounts for Admin, Moderator and Employee roles.
5. Verify existing Jobs, Tasks, Guidelines, users, attendance, avatars, forecasts, Activity Logs, notifications and settings remain present.

## 2.3.0 Horizon visual acceptance checks
6. **Header:** Confirm the logo and application title remain clear, primary navigation is on the first row, operational controls are on the second row, and controls do not collide at common desktop widths.
7. **Quick Actions removal:** Confirm the `+ Actions` button and its global menu are absent. Do not add another global Quick Actions button or menu. Confirm authorized Admin/Moderator users can still add a custom task contextually from Jobs & Tasks.
8. **Responsive navigation:** Test the collapsible navigation at 320px, 375px, 390px, 768px, 1024px and 1440px widths. Confirm active navigation, badges and long labels remain usable.
9. **Light Mode:** Review every page, card, table, dropdown, form, chart, calendar cell, modal, drawer and toast for readable contrast and consistent surfaces.
10. **Dark Mode:** Repeat the same page-by-page check. Pay particular attention to select menus, date inputs, hover states, disabled controls, chart labels and empty/loading states.
11. **Tables and cards:** Check spacing, sorting, column controls, list/card views, priority chips, status labels, overflow and row hover behavior.
12. **Forms and dialogs:** Check form validation, unsaved-change warnings, modal sizing, keyboard focus, Escape handling and confirmation dialogs.
13. **Motion/accessibility:** Check keyboard navigation, visible focus, reduced-motion preference, scroll behavior and ensure hover/entry animation does not cause layout shifts or interfere with data entry.

## Existing workflow regression checks
14. **Jobs & Tasks:** Test search, filters, saved views, task due dates, dependencies, dependency cycle rejection, completion blocking, bulk operations and task creation. Confirm the standard task template remains unchanged.
15. **Notification Centre:** Test private assignment and @mention notifications, unread/read behavior, acknowledgement and direct links to associated tasks.
16. **Monitoring:** Test date ranges, weekly/monthly comparisons, employee workload snapshots, delivery performance, planned-versus-actual figures and CSV exports.
17. **Delivery Calendar & Forecast:** Confirm due commitments, delivered history, numeric Forecast cells, overdue labels and delivery-risk navigation remain correct.
18. **Attendance:** With test accounts, verify shift-start Punch In reminder, shift-end Punch Out reminder, five-minute snooze, explicit OT extension, audit entry and overtime duration.
19. **Guidelines:** Test duplicate warning, full-field/Special Requirements search, bookmarks and role-based editing.
20. **Admin/data protection:** Test backups, restore preview/workflow, Guidelines-only cleanup, Activity Log cleanup, Admin audit safeguards and permissions in an isolated environment.

## Build and release checks
21. Install the declared dependencies, then run `npm run check`, `npm run test:unit` and `npm test`. The current package build reported 226/226 passing unit/static tests. One HTTP integration test could not start because Express was declared but unavailable in the build environment (`Cannot find module 'express'`); run the complete suite in a dependency-enabled CI/staging environment before production.
22. Perform browser-level QA on current Chromium/Firefox and at least one mobile browser or responsive emulator. Record screenshots for Light and Dark modes.
23. Review all staging results before promoting the release to the existing Render service.

## Production safety
- Keep the existing Neon project and current `fiberops_state` JSONB workspace.
- Do not reset the workspace, recreate accounts, rotate deployment secrets or run destructive SQL as part of this visual release.
- Keep `DATABASE_URL` and `SETUP_KEY` unchanged.
- Take and retain a Full Workspace Backup before deployment.
- Production deployment must be a normal code update and should occur only after staging acceptance.


## 2.3.1 chart and job status verification
- In Dashboard → Job Wise, hover each segment on Job Progress by Project. Tooltip project number and the click drill-down must identify the same job row. Test jobs with similar progress totals and after live data refresh.
- In Delivery Wise, hover each readiness bar and verify its project number and due date match the row.
- Verify horizontal charts respond only when the pointer is over the intended bar segment.
- Confirm job status appears as Delivered when the stored legacy value is Completed; selecting Delivered should preserve the existing delivery event and audit history. Task status Completed remains unchanged.
- Verify Job Status Distribution and Excel exports use Delivered as the job-facing label.
