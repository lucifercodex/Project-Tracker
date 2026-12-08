# FiberOps Web Release 2.0.2 Deployment Checklist

## Before deployment
1. Sign in as Admin and download a **Full Workspace Backup**. Keep the existing GitHub repository, Render service, `DATABASE_URL`, `SETUP_KEY` and Neon project unchanged.
2. Replace the application files with the v2.0.2 web source package and deploy through the existing Render workflow. Do not include an Android build.
3. Confirm `/healthz` reports healthy and sign in with an existing Admin account. Verify the current Jobs, Tasks, Guidelines, users, attendance, avatars, forecasts, Activity Logs and settings remain present.

## Functional smoke tests
4. **Jobs & Tasks:** Test search, status, employee, priority, due-date and task-category filters; save and reapply saved job/task views; create an audited custom task as Admin/Moderator and verify the standard task records remain; set and clear an individual task due date; add prerequisites; confirm dependency cycles are rejected and a task cannot be completed before its prerequisites. Confirm each planning change is audited.
5. **Notification Centre:** Assign a task to another employee and add a task note with an @mention. Sign in as the target employee, confirm notifications are private to that employee, open related tasks, mark individual/all notifications read, and verify the unread count.
6. **Monitoring:** Select a custom range, review the weekly/monthly comparisons, employee workload snapshot, delivery performance and planned-versus-actual figures; export the selected report to CSV and check the downloaded range/filters.
7. **Delivery Calendar:** Confirm overdue and approaching-deadline jobs appear with appropriate risk labels and that Open navigates to the selected job.
8. **Attendance:** With a test account, confirm the Punch In reminder appears after shift start when no attendance exists. At shift end, test Punch Out, five-minute snooze, Escape-key snooze and explicit Extend Shift (OT). Verify the extension audit entry and overtime duration after Punch Out. Do not test using production attendance records.
9. **Guidelines:** Test duplicate County + State + Market warning, full-field and Special Requirements search, per-user bookmarks and Important Guidelines filter. Confirm a legitimate duplicate can still be saved after the warning.
10. **UI/UX:** Test Global Search across Jobs, Tasks and Guidelines; Quick Actions; collapsible mobile navigation; tables; skeleton/empty states; Escape-key modal close; unsaved-change confirmation; and Light/Dark appearance at desktop and mobile widths.
11. **Backup/restore:** Take a test Full Workspace and Project Data backup, verify notification records and task planning fields are present, and test restore only in a non-production environment. Older backups without the new `notifications` collection should still be accepted.

## Build checks
12. Run `npm install`, `npm run check`, `npm run test:unit` and `npm test` in an environment with the declared dependencies installed. See `BUILD_VALIDATION.txt` for the checks completed before deployment.

## Safety reminders
- Saved Views live in local browser storage and are not shared across devices.
- Shift reminders run only while the user is signed in and the FiberOps page is open/visible; they are not OS notifications.
- Employee workload comparison is a current assigned-task snapshot.
- No destructive database migration or workspace reset is part of this release. Take and retain a backup before deployment.
