# FiberOps Web Release 2.0.2

## Included
- **Jobs & Tasks:** Advanced filters (project/city search plus status, employee, priority, due date and task category filters), saved job/task views, an Admin/Moderator Create Task quick action for audited custom tasks, individual task deadlines and prerequisite dependencies. Prerequisite completion is enforced by the server. Task planning changes are audited.
- **Employee productivity:** Persistent personal Notification Centre for assignments and task-note @mentions, unread/read state, mark-all-read and links to associated tasks.
- **Monitoring:** Custom date-range reports, this week vs last week, this month vs last month, employee workload and completion comparison, delivery performance percentage, planned-versus-actual delivery and CSV export of the currently selected report. Employee workload is explicitly labelled as the current assigned-task snapshot.
- **Delivery planning:** Overdue and approaching-deadline risk indicators on the Delivery Calendar with direct navigation to jobs.
- **Attendance:** In-app reminder after shift start for employees who have not punched in; shift-end Punch Out reminder with five-minute snooze, immediate Punch Out or explicit shift extension. Explicit extension is Activity Log audited and overtime is calculated from the extension start through Punch Out.
- **Guidelines:** Duplicate warning for matching County + State + Market, search across all guideline fields including Special Requirements, and personal bookmarks under Important Guidelines.
- **UI/UX:** Global Search across Jobs, Tasks and Guidelines; Quick Actions; collapsible mobile navigation; improved table sorting and column visibility; skeleton loading and empty states; responsive modal/form styling; keyboard focus visibility; Escape to close/cancel, with unsaved-change confirmation.
- **Data protection:** Task deadline/dependency data and persistent personal notifications are included in full and Project Data backup/restore validation. Older backups without the new notification collection remain compatible.

## Important behavior notes
- Saved Views are stored locally in the browser/device and do not synchronize between devices.
- Shift reminders are in-app reminders and require the user to be signed in with FiberOps open and visible. They do not send operating-system or email notifications when the browser is closed or the app is not active.
- Employee workload figures in Monitoring are a current snapshot, not historical workload reconstructed for the selected date range.
- The standard 48-task job template remains intact. Admin/Moderator can append up to 200 total task records per job; existing task records cannot be removed. Custom task additions are audited.

## Data safety
- Keep the existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY` unchanged.
- Existing Neon PostgreSQL JSONB workspace and production records are retained. New `notifications`, task `dueDate` / `dependsOn` and per-user `favoriteGuidelineIds` fields default safely for existing records.
- No destructive SQL migration, workspace reset, account recreation or production deployment is performed by packaging.
- Take a full workspace backup before deploying the release.

## Verification
- `npm run check`: passed.
- `npm run test:unit`: **176 passed, 0 failed**.
- `npm test`: HTTP integration test blocked because Express was not installed in the build environment; dependency installation timed out. Do not interpret the full integration suite as passed.
- `public/index.html` parsed successfully with Python HTMLParser. Final ZIP integrity is checked after packaging and recorded in `BUILD_VALIDATION.txt`.
- Browser-level manual QA and production Render deployment were not performed during packaging.
