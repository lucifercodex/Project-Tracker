# FiberOps Task Logger — v2.3.1 (Web-only)

## v2.3.0 — Market Intelligence & Smart Notifications

- Dashboard → Market Wise now provides Market Intelligence by City/Market + State, including job counts, Delivered/Active/Overdue status breakdown, 12-month delivery trends, market comparisons, project drill-down and filtered CSV export.
- Smart Notification Rules create persistent in-app reminders for unassigned work, overdue work, approaching deadlines and unresolved doubts/queries. Approaching-deadline and unresolved-query alerts escalate to enabled Admin/Moderator users after four hours without acknowledgement.
- The Notification Centre records acknowledgement, automatic resolution and escalation history. Reminder generation runs server-side each minute using `APP_TIME_ZONE` and deduplicates active reminders.
- Full-workspace backup validation now accepts Smart Reminder records and history, including job-level reminders without a task ID.
- Reminders are in-app only; no email/SMS/browser push channel is added in this release.
- No Neon schema migration, workspace reset or destructive data operation is included. Preserve the existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY`.

## Release 2.3.0 operational feature notes

See `RELEASE_NOTES.md` and `SMART_NOTIFICATION_RULES.md` for Market Intelligence and Smart Notification / Escalation behavior, reminder timing, supported in-app channels, backup compatibility and staging acceptance.

## v2.3.0 login layout correction

- Fixed the login screen being trapped in the left 252px workspace grid track. Boot, login, setup and forced password-change screens now use a full-width public layout.
- Desktop retains the side-by-side branded welcome and sign-in panels; tablet and phone widths use a centered single-column sign-in panel with fluid inputs.
- Authenticated rendering removes the public-page state and restores the normal Horizon workspace layout.

## v2.3.0 — FiberOps Horizon Workspace Redesign

- Replaces the horizontal multi-page navigation with a persistent left sidebar grouped into Workspace, Operations, Resources and Administration.
- Adds desktop sidebar collapse/expand with a saved per-browser preference and a responsive mobile off-canvas drawer with backdrop and Escape-key dismissal.
- Simplifies the top utility bar to brand/sync status, Search, Inbox, authorized Excel export, Punch In/Out and account switching.
- Moves Theme, Password and Sign Out to the sidebar personal-settings area while retaining their existing handlers.
- Applies a shared Horizon visual system to dashboard panels, cards, tables, filters, forms, dialogs, notifications, typography, spacing and surfaces.
- Refines Light and Dark theme surfaces independently, including sidebar, topbar, form controls, tables and hover states.
- Jobs & Tasks Card View uses consistent card heights and a reserved team row; clicking the card opens details, while the independent Delete control remains at the lower-right.
- Removes the global **+ Actions / Quick Actions** button and menu. No replacement global Quick Actions control is introduced.
- Retains authorized custom-task creation contextually inside Jobs & Tasks through **Add Custom Task**, beside **New Job**.
- Retains the operational features, permissions, backup workflows, notifications, calendar/forecast behavior and Neon JSONB persistence from the approved v2.2.0 baseline.

## Compatibility and data safety

This is a web-only application update. The 2.3.0 visual overhaul does not add a database migration, reset the workspace, recreate accounts or modify production data. Keep the existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY` unchanged. Take a Full Workspace Backup before deployment and use a staging environment with a separate test workspace for acceptance checks.

## Verification status

- `npm run check` — passed.
- `npm run test:unit` — 209 passed, 0 failed.
- `npm test` — 209 passed, 1 HTTP integration test could not start because Express is declared but not installed in this build workspace (`Cannot find module 'express'`); the test server did not start.
- Python HTML parser — passed.
- Final ZIP integrity — verified after archive assembly.
- Browser visual QA, Render staging and live Neon verification — not performed in this environment.

To run the full verification in a dependency-enabled environment, install the declared dependencies and run `npm run check`, `npm run test:unit` and `npm test`. Do not use production Neon credentials for integration tests.

## Deployment guidance

Replace the application files in the existing Git repository and deploy to the existing Render service only after staging checks. Preserve `.git`, `DATABASE_URL`, `SETUP_KEY` and the existing Neon project. No Android project or APK is included.

---

Historical release notes below.

## v1.4.7 — Profile initials and alphabetical user directory

- Accepts dotted initials such as `A.M` (still limited to 1–4 characters).
- Adds eight initial built-in avatar choices (four male and four female); v1.4.8 upgrades these to 20 custom 3D portraits.
- User Directory & Shift Assignments is sorted alphabetically by employee name, with Employee ID as a stable tie-breaker.


## v1.4.6 — Theme selection and restore-date validation

- Bound Tailwind `dark:` utilities to FiberOps' explicit `data-theme` setting so Light Mode remains light even when the device/browser prefers dark appearance.
- Kept the existing Night Mode palette and the app's current Day/Night preference storage.
- Tightened backup attendance date validation to reject impossible Gregorian dates while preserving valid leap days.
- No changes to Neon workspace structure or business records; no production data reset or migration. Web-only release.

## v1.4.0 — Search and compact-window layout
Task text search now filters existing rows without replacing the active input element, so continuous typing does not lose focus. It searches task name, subgroup, category, status and file path. Task search/filter controls have consistent heights and responsive grid breakpoints; row controls reflow on tablets and narrow phones to avoid uneven input boundaries and overflow.

Upgrade by replacing the app files in the existing GitHub repository and pushing to Render. Keep `.git`, `DATABASE_URL`, `SETUP_KEY` and the existing Neon project unchanged. No database migration is required.

## v1.3.8 — Interactive Monitoring

Monitoring KPIs, chart segments, delivery cards and report rows now open filtered record-level drill-downs. The Open Doubts / Queries KPI shows the current doubt/query task list; choosing Open Task navigates to the corresponding job, filters to the task, scrolls it into view and briefly highlights it. Job, task, delivery, employee, weekly and monthly charts provide contextual drill-downs. All changes are client-side navigation only and do not alter Neon records or the database schema.

## v1.3.8 Interactive Monitoring update

Monitoring charts now animate smoothly when the dashboard is first opened or when the user selects a different monitoring view. Live background synchronization and theme changes update existing chart instances without tweening, preserving the anti-jitter behavior. Users with reduced-motion enabled receive static chart entry.

# FiberOps Task Logger — v1.3.8

## v1.3.6 — Render regression hotfix

This release fixes the critical page-rendering regression in v1.3.4. The authenticated render path now defines its HTML markup before the standard or chart-preserving DOM update. The boot splash also correctly writes to the app root. v1.3.4 chart stability behavior is retained.


A secure multi-user task, job, attendance, monitoring, delivery-calendar and forecasting application. This distribution is **web-only**; no Android project or APK is included. It supports **Neon PostgreSQL** for cloud persistence and local JSON-file storage for Windows development. The current v1.4.5 release keeps the existing Neon JSONB workspace and requires no production database migration.

## v1.3.4 — Stable Monitoring graphs

- Charts no longer animate through every live-state redraw, preventing visual jumps when workspace updates arrive.
- Fixed responsive canvas containers to keep chart card heights stable across desktop, tablet and phone widths.
- Debounced chart resize handling and capped device pixel ratio at 2 to reduce redraw cost on high-DPI screens.
- Reduced doughnut hover movement and disabled animated tooltip transitions.
- No changes to chart calculations, task data, Neon storage or server APIs.

## v1.3.3 — Stabilization, access control and restore safety

- Restricted attendance data in authenticated state responses and real-time synchronization: ordinary employees receive their own attendance records; Admins and Moderators retain authorized team-wide visibility.
- Revalidated Socket.IO sessions at connection, inbound packet and periodic intervals; invalid, expired, removed or suspended sessions are disconnected before receiving further private state or notification events.
- Personalized state synchronization per authenticated socket. Removed the global workspace broadcast of attendance-bearing state.
- Hardened generic workspace updates so attendance records cannot be deleted or arbitrarily edited through a broad state snapshot. Ordinary employees may update only their own active punch session through the normal attendance workflow.
- Added an audited manager attendance-correction workflow requiring a reason. Original employee identity is preserved and worked/overtime values are recalculated server-side.
- Added strict backup envelope and workspace validation, including identity/reference uniqueness, role, task, assignment, attendance, activity and notification checks. Backups remain backward-compatible with the previous direct workspace format.
- Every restore now creates a private pre-restore safety copy before replacing the workspace. Added an Admin-only endpoint to download the latest safety copy; safety-copy files are accepted by the normal Restore workflow.
- Improved request-body error handling for oversized and malformed JSON payloads.
- Completed missing Night Mode mappings for coloured status cards, badges, borders and gradient KPI surfaces; existing chart instances refresh their text/grid colours when the theme changes.
- Kept the existing Neon `fiberops_state` JSONB data model. No destructive migration, table normalization or production-data reset is performed. A small ancillary safety-backup table is created automatically in Neon to store pre-restore snapshots.
- Added focused security, attendance, backup-validation, session-synchronization and theme regression tests.

### Upgrade notes

- Deploy this release as a normal code update to the existing Render service. Keep `DATABASE_URL`, `SETUP_KEY`, Render service and Neon project unchanged.
- No import or conversion of current `fiberops_state` data is required.
- The first deployment creates the ancillary `fiberops_safety_backups` table automatically. It stores up to five session-free pre-restore snapshots.
- Full HTTP integration testing requires installing the package dependencies. Run `npm install`, `npm run check`, `npm run test:unit`, then `npm test` in CI or a development environment. Never point destructive test database variables at production Neon.

## v1.3.0 — Animated workspace, employee To-Do and assignment notifications

- Added a custom FiberOps geospatial/fiber-optic logo used as the app icon, favicon, login brand and startup identity.
- Added an animated full-screen boot splash and redesigned sign-in page with an animated background, branded hero, secure-login progress feedback and progress-bar motion.
- Added reusable animated save progress feedback in the authenticated header and motion-enhanced personal To-Do cards and assignment dialogs. All motion respects `prefers-reduced-motion`.
- Added **My To-Do**, a separate employee page showing only tasks assigned to the signed-in employee, with Active / Completed / All filters, search, workload summary and task navigation.
- Added persistent employee-scoped assignment notifications. When an employee signs in or reconnects, outstanding assignment alerts are delivered; assignments made while the employee is online are pushed immediately through authenticated Socket.IO.
- Added notification acknowledgement endpoints. Notifications persist in the Neon JSONB workspace and can only be acknowledged by their intended employee.
- Added a first-login backfill for existing open assigned tasks, so employees can see pre-existing assignments after upgrading.
- Reassignment or unassignment clears the previous assignee's pending popup; deleting a job removes its pending assignment notifications.
- Added unit/static tests for assignment notification creation, self-claim exclusion, reassignment, existing assignment backfill, employee-scoped acknowledgement, branded assets, login progress and personal To-Do rendering.

### My To-Do and assignment notifications

- Every signed-in employee (including Admin and Moderator accounts) has a private **My To-Do** page. It is derived from tasks whose `assignedTo` matches the signed-in user's stable internal account ID.
- Admins/Moderators assign tasks in Job Details. The assigned employee receives a popup immediately if connected, or the popup appears when they next sign in/reconnect.
- The employee can open a task from the To-Do page to jump to its job and filtered task row. Existing task status rules and assignment ownership restrictions remain in force.
- Acknowledging the popup only dismisses the notification; it does not remove the task from My To-Do. The task remains there until unassigned or completed (completed items remain visible under Completed / All).
- Existing active assignments are backfilled once on the employee's first connection after this release. This may show multiple existing assigned tasks in the first notification popup.

## Cloud architecture

- **Render Free Web Service** runs the Node.js/Express application.
- **Neon PostgreSQL** stores the shared workspace in a PostgreSQL `JSONB` row, using transactions and a revision guard.
- Socket.IO sends live state updates to authenticated users.
- Do not scale this release to multiple Render instances. Render Free is a single-instance tier, and the application keeps a process-local working copy of the workspace. The PostgreSQL revision check prevents a stale app instance from silently overwriting a newer state.

The database is PostgreSQL-backed but intentionally keeps the current application data model as one JSON document in `fiberops_state`. It is not yet a normalized per-user/per-job relational schema. This keeps the existing UI and API compatible while moving durable storage off Render's temporary filesystem.

## Neon setup

1. Create a Neon project. Select the region closest to the Render service and to most employees. Neon project region cannot be changed after creation.
2. Open the project and select **Connect**. Choose the `main` branch, database `neondb` (or your selected database), and the intended role.
3. Leave **Connection pooling** enabled. Copy the pooled connection string; its hostname contains `-pooler`.
4. Keep the supplied `sslmode=require` and `channel_binding=require` parameters when shown.
5. Never commit the connection string or paste it into chat. Store it only as the `DATABASE_URL` secret in Render.

Neon creates the `fiberops_state` table automatically when FiberOps first starts. No manual SQL query or table creation is required.

### Region choice

Render currently offers Oregon, Ohio, Virginia, Frankfurt and Singapore. For users primarily in India, Singapore is usually the sensible Render region. If your Neon project is in another region, the connection still works over TLS, but requests and saves may have higher latency. Prefer a Neon region close to the chosen Render region when creating a future project; Neon does not allow changing a project's region in place.

## Deploy to Render Free

1. Extract the ZIP. Create a **private GitHub repository** and upload the contents of this folder to its root. Ensure `render.yaml`, `package.json`, `server.js`, `storage.js` and `public/` are at repository root.
2. In Render, choose **New → Blueprint** and connect the repository. Review the Blueprint and select the **Free** web-service plan. The included `render.yaml` requests a Free web service in Singapore and does not request a paid disk.
3. During Blueprint setup, Render asks for the unsynced `DATABASE_URL` value. Paste the pooled Neon connection string there. If the field is not prompted, create it in the Render service's **Environment** page with the exact key `DATABASE_URL`.
4. Confirm these environment variables exist:
   - `NODE_ENV=production`
   - `APP_TIME_ZONE=Asia/Kolkata`
   - `TRUST_PROXY=1`
   - `SETUP_KEY` (generated by Render; keep it private)
   - `DATABASE_URL` (your Neon pooled connection string; keep it secret)
5. Deploy. The `/healthz` route tests the database connection and should return HTTP 200 with `storage: neon-postgresql`.
6. Open the Render HTTPS URL. Use the `SETUP_KEY` from Render's Environment page to create the first Admin account.

**Free-plan limits:** Render Free web services spin down after 15 minutes without inbound traffic and can take about a minute to wake up. They have an ephemeral filesystem, so FiberOps must use Neon rather than local files in production. Render documents 750 free instance-hours per workspace per calendar month; limits and availability can change. This is appropriate for a trial or low-traffic internal pilot, not a service with guaranteed uptime.

## Password rules

- Passwords no longer have a 12-character minimum. Short passwords are accepted.
- Passwords must not be empty or whitespace-only.
- Numeric-only consecutive sequences such as `12345`, `54321` or `0123` are rejected.
- Digits are allowed when combined with letters or symbols (for example, `Road123!`).
- Passwords are limited to 256 characters as a technical safety limit.

## First-time administrator setup

1. Open the deployed HTTPS URL. The first-run page appears while no administrator exists.
2. Copy `SETUP_KEY` from Render's Environment settings and enter it on the setup page.
3. Enter the administrator's name, employee ID and a non-empty password that is not only a consecutive-number sequence (for example, 12345 or 54321). Keep credentials private.
4. Sign in. The setup key is only for claiming the first Admin account; it is not an employee login password.

## Create employees and assign access

1. Open **Users & Shifts**.
2. In **Add New User**, enter the employee's name, unique employee ID, initials, role and assigned shift.
3. Copy the generated temporary password once and send it privately to the employee.
4. The employee signs in using the employee ID and temporary password, then must create a private password.

## Job and task workflow

1. Open **Jobs & Tasks** and choose **New Job**. The action is delegated at the document level so it remains active after page re-renders. The creation form remains open until the server confirms that the new job and its 48 tasks have been saved to Neon.
2. Enter state, city, project number, HUB ID, Infinium ID, CLLI code, received/due dates and input folder. FiberOps creates its standard task list.
3. Open the job details. Admins and Moderators can manually assign or reassign tasks to employees.
4. All employees with access to a job can save or update its shared Job Output Path. They can open HTTPS/HTTP links directly or copy shared Windows network paths; browsers may block direct `file://` opening depending on local security policy. Each path update is recorded in Activity Log. Employees can change the status of an unassigned task. The first user who changes its status automatically becomes its assignee, and FiberOps records the claim in the activity history. Once a task is assigned, only that employee or a manager can update it. Employees can record task status, file paths, doubts and queries on tasks assigned to them.
5. Moving out of a query/doubt state requires a resolution note.
6. Completed tasks are locked for regular users. Admins and Moderators can reopen them with a reason.
7. Admins and Moderators can edit job details, change job status and archive/restore jobs. Archiving preserves the job history.

## Shared job output paths

- Every signed-in employee who can open a job can add, update or clear its shared **Job Output Path**; Admin and Moderator are not required for this field.
- The path is synchronized through Neon and visible to all users who can access that job. Each change records the acting employee in Activity Log.
- Use an `https://` or `http://` shared link when you need a reliable one-click **Open** action in the browser.
- Windows UNC paths such as `\\NAS01\Projects\PRJ-001\Output` and drive paths can be saved and copied by everyone. The app also requests a `file://` open, but modern browsers and operating-system policies may block a remote web page from opening local/network files. If blocked, use **Copy** and paste the path into File Explorer, or provide an authenticated web/SharePoint link.

## Attendance and monitoring

- Employees use **Punch In** and **Punch Out**. The server calculates attendance dates using `APP_TIME_ZONE` and overtime from configured shift durations.
- Attendance currently calculates punch-in to punch-out time and does not deduct breaks. There is no supervisor correction screen yet.
- Monitoring includes Job Wise, Task Wise, Delivery Wise, Employee Wise, Weekly and Monthly views. CSV export follows the selected report view.
- Activity-based charts count recorded events; they are not a direct measure of hours spent on each task.

## Multiple computers and live sync

Share the same Render HTTPS URL with all employees. Each person signs in with an individual employee ID and password. All browsers connect to the same app and Neon database. Do not create separate Render services per employee.

## Local Windows testing

1. Install Node.js 20.18 or newer.
2. Double-click `START_WINDOWS.bat`, or run `npm install` then `npm start`.
3. Local development uses `DATA_DIR` JSON-file storage when `DATABASE_URL` is not set. Do not use file storage for a Render production deployment.
4. For local Neon testing, copy `.env.example` to `.env` and set `DATABASE_URL` and `SETUP_KEY`. Keep `.env` private and never upload it to GitHub. This app does not automatically load `.env`; set environment variables in PowerShell or configure a local environment loader before running.

## Data persistence and migration

- In Neon mode, the app creates `fiberops_state` on first start and stores the entire workspace in a PostgreSQL `JSONB` payload with a revision number. Writes use SQL transactions and a row lock.
- If Neon has no `fiberops_state` row and a readable `DATA_DIR/db.json` exists at startup, FiberOps imports that legacy file once. After the row exists, Neon is authoritative.
- Render Free's filesystem is temporary. Do not rely on local `data/` or backup files in cloud deployment. Use Neon backups/restore features and periodically export business records.
- A Neon restore or branch reset should be planned while FiberOps is not receiving writes.
- Keep `DATABASE_URL` private. If it is exposed, reset the Neon role password and update Render's environment variable.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | Neon pooled PostgreSQL URL. Required in production. | unset |
| `PORT` | HTTP listening port supplied by host | `3000` |
| `DATA_DIR` | Local file storage / one-time legacy import directory | `./data` |
| `SETUP_KEY` | One-time first-admin setup secret, at least 24 characters | unset |
| `APP_TIME_ZONE` | Attendance calendar time zone | `Asia/Kolkata` |
| `NODE_ENV` | Enables secure cookies in production | `development` |
| `TRUST_PROXY` | Set to `1` behind Render's trusted proxy | `0` |

## Testing

```bash
npm install
npm run check
npm test
```

The default HTTP integration suite uses a temporary local JSON data directory. For PostgreSQL integration and restart-persistence testing, set `FIBEROPS_TEST_DATABASE_URL` to a **disposable test database only** and explicitly set `FIBEROPS_ALLOW_TEST_DB_RESET=true` before running `npm test`. The test suite drops and recreates the `fiberops_state` table in that test database. Never point these variables at production Neon data. GitHub Actions starts an isolated PostgreSQL service and runs the full HTTP suite against it.

## Known limitations

- Render Free may spin down when idle, so the first employee to visit after idle may wait for the service to wake up.
- This app uses one Render instance and a single JSONB workspace row. It is not currently designed for horizontal scaling or high write throughput.
- No automated off-site JSON exports, graphical restore control or database audit-history table exists yet.
- Attendance break deductions and supervisor attendance correction are not implemented.
- Previous browser-local data from older releases is not auto-imported. A pre-existing server `DATA_DIR/db.json` can be imported once into an empty Neon database; browser `localStorage` cannot.
- Tailwind, Chart.js, Lucide and Inter font assets load from CDNs, so full styling requires internet access.


## Version 1.2.2 – Job deletion and visual polish

- Admins can permanently delete a job from the Jobs list or Job Details screen. The confirmation dialog requires the exact project number. The job and its task records are removed from the active workspace; historical activity-log entries are retained.
- Moderators and employees cannot permanently delete jobs. Admin/Moderator archive and restore remains available separately.
- The interface includes soft page, modal, toast and table-row animations, improved focus states and hover feedback. Users who enable reduced motion in their operating system receive minimal/no motion.


### v1.2.3 task dropdown reliability fix
The server owns the append-only activity history. When a browser submits a stale snapshot that omits activity records already stored by the server, those records are preserved and only newly submitted, validated activity entries are appended. Existing activity records cannot be changed. Task status dropdowns now show success only after the write is confirmed; a rejected save reloads the authoritative server state.


## Version 1.2.3 – Task dropdown reliability
- Keep existing server-side audit history if a stale browser snapshot omits records; merge only new validated log entries.
- Compare audit events independently of object-key order after Neon JSONB serialization.
- Wait for server confirmation before showing successful task-status toasts.

Run the dependency-free unit/static checks with `npm run test:unit`; run the full HTTP integration suite with `npm test` after installing the dependencies using `npm install`.


## Version 1.2.4 – automatic task claiming

- Employees can change the status of unassigned tasks without waiting for a manager to assign them first.
- The first user to update an unassigned task's status automatically becomes its assignee. The server enforces the claim and adds a `Task Auto-Assigned` audit event.
- Once claimed, the task is restricted to its assignee and Admin/Moderator accounts; other employees cannot take it over.
- Admins and Moderators can still manually assign or reassign tasks.
- Task status dropdowns remain enabled for unassigned tasks, and the UI displays current ownership or the automatic-claim rule.
- Added integration coverage for first-user auto-claim, a second employee claiming a separate task, and rejection of cross-employee task takeovers.


## v1.2.7 Monitoring and responsive layout
The authenticated application now expands to the available browser width and adjusts the header, navigation, cards, tables and charts for desktop, tablet and mobile windows. Monitoring includes live charts for Job Wise, Task Wise, Delivery Wise, Employee Wise, Weekly and Monthly views. Delivery charts classify jobs using current job status and due dates. Supporting detail tables remain available under each chart view. Chart values are calculated from stored workspace records and activity history; no sample metrics are used.


## v1.2.8 updates

### Edit existing user details
Admins can use **Users & Shifts → Edit** to update a user's display name, Employee ID, initials, role and shift without deleting/recreating the account. The stable user ID is retained, so existing task assignment links and attendance history remain associated with the same account. Passwords are not changed by profile edits. Employee IDs must remain unique. Admins cannot change their own role, and at least one active Admin must remain.

### Export the current workspace to Excel
Admins can select **Export Excel** in the application header. FiberOps downloads a real `.xlsx` workbook with these sheets: Summary, Jobs, Tasks, Users, Attendance and Activity Log. The export represents the current workspace snapshot; archived jobs are included. Permanently deleted jobs are not present as current job/task rows, but their retained activity-history records remain in Activity Log. Password hashes, salts and session tokens are never exported. Access to the full-workspace export is Admin-only.


## v1.2.9 — Shared job output paths

- Every authenticated employee who can access a job can add, update or clear its shared Job Output Path. Admin/Moderator role is not required for this field.
- Output path changes are synchronized to all users and attributed in Activity Log. Other job metadata, job status, archiving and permanent deletion retain their existing role restrictions.
- HTTPS/HTTP URLs open in a new tab. Windows UNC and drive paths are saved and copied for all users; FiberOps also requests a `file://` open, but browser/OS security may block a remote website from opening a local or network path. Use Copy Path or an authenticated shared web link if blocked.


## v1.3.1 Day/Night mode and self password change
All signed-in users can switch between Day and Night mode using the header control. The selection is stored locally on that device. Use **Password** in the header to change your own password; the current password is required and the existing password policy still applies.

## Historical Android wrapper (not included in this web-only release)
A WebView wrapper was prepared in an earlier release, but the current FiberOps distribution is intentionally web-only. Future web updates are deployed through the existing GitHub → Render workflow.


## v1.3.2 Admin data controls
Only Admin accounts can download or restore full JSON backups and run typed data cleanup. Backups contain sensitive workspace information and must be stored securely. Restore requires a valid backup with at least one enabled Admin, invalidates other sessions, and retains the current Admin session. Project Data cleanup removes jobs/tasks while retaining append-only activity history. User Data cleanup removes all other accounts and attendance data, retains the current Admin and project data, and clears task assignees belonging to removed users. This release is web-only; Android files/workflows are intentionally excluded.


## v1.3.4 graph stability update

Monitoring charts now use stable responsive canvas hosts, zero-duration redraws, debounced resizing, capped high-DPI rendering and reduced doughnut hover movement. Chart calculations and the existing Neon data model are unchanged.


## Clearing an existing task note
In Job Details, an Admin/Moderator or the task's assigned employee can use **Clear Note** beside a saved note. The app asks for confirmation, clears the current note after the server confirms the save, and preserves the previous note text in the append-only Activity Log under `Task Note Cleared`. Other employees cannot clear another employee's task note, and regular employees cannot clear notes on completed tasks. No Neon schema change is needed.


## v1.3.9 Search Focus Fix

The Task Search, Job Search and My To-Do Search inputs preserve keyboard focus and caret position when the page refreshes its filtered results. Browser autocomplete is disabled on these filter fields to avoid interrupting the typing experience. No database or environment-variable changes are required.


## v1.4.1 — Partial Rendering and Page Restoration

- Task status, assignment, note and file-path updates patch the affected task row rather than rebuilding the application shell.
- Task-only Socket.IO snapshots update the changed rows and dependent panels in place, using stable comparison that tolerates PostgreSQL JSONB key ordering and only permits append-only activity history.
- Job-list progress, personal To-Do cards and counters, Profile task summaries, Activity Log rows, Monitoring KPI values and mounted charts refresh selectively.
- The current authenticated employee's last valid page, selected job, filters, dashboard report mode and scroll offset are saved as UI preferences only. No passwords, session tokens or business records are stored in browser storage.
- Refreshing an existing authenticated session restores that employee's previous page. A fresh login still opens the Profile landing page; restricted tabs are checked against the current role.
- Scroll position is saved on page hide and is not overwritten before its restoration completes.
- Existing Neon JSONB storage, API contract, database records and environment variables remain unchanged. No migration is required.

## v1.4.3 — Forecast and split Admin data controls

### Delivery calendar and forecasts
- Weekly history uses Monday–Sunday calendar weeks and preserves historical periods.
- Delivery Calendar displays job delivery events by local calendar date.
- Forecast & Planning displays previous, current and upcoming months. Admins and Moderators can set monthly job targets, weekly numeric targets and individual planned jobs. All employees can view the forecast.
- Job delivery events are derived from job-level transitions to `Completed`; the due date is captured in the activity event, so later due-date edits do not rewrite historical on-time/overdue classification.

### Admin Panel: Project Data and User Data
The Admin Panel now has two separate sections, each with Download, Restore and Clean buttons.
- **Project Data** includes jobs/tasks, assignments, output paths, assignment notifications, forecast plans and activity history. Restore replaces project records and merges unseen activity events without editing existing audit history. Clean removes jobs, tasks, assignment notifications and forecast plans while retaining audit history.
- **User Data** includes employee accounts (password hashes/salts) and attendance history. It excludes session tokens. Restore replaces user and attendance records, clears task ownership for employees absent from the backup, retains the current Admin session and signs out other sessions. Clean retains the current Admin and project data, clears other user accounts/attendance and removes stale assignments.
- Each restore and clean action creates a server-side pre-operation safety backup. Backup files contain confidential information and must be stored securely. Project and User backups are not interchangeable.
- All typed download, restore and clean APIs require an Admin role on the server. The matching Restore action also accepts a full-workspace backup or server-generated pre-operation safety copy and restores only the selected data category. If a Project Data backup references employees absent from the current workspace, restore the matching User Data backup first. No Neon schema migration is required; the existing JSONB workspace is retained.


## v1.4.4 – Admin data management UI refinement

- Restored full-workspace Download Backup, Download Safety Copy, and Restore Full Workspace controls above the typed Project Data and User Data sections.
- Added explicit light-theme styling for the Admin Data Management panel, typed backup cards, descriptions, and action buttons while preserving the dark theme palette.
- Full workspace restore remains Admin-only and uses the existing validated `/api/admin/restore` endpoint.


## v1.4.4 Admin Data Management UI

The Admin Data Management panel now has a clean light-theme visual treatment while preserving its existing dark-theme appearance. Full workspace Download Backup, Download Safety Copy, and Restore Full Workspace controls are restored above the independent Project Data and User Data panels. Full backup/restore remains protected by the existing Admin-only server routes. No Neon schema changes are required.


## v1.4.5 calendar and Jobs view refinements

- Jobs & Tasks includes a per-employee List / Cards toggle immediately before View Archived. Both modes reuse the same job filters and role-controlled actions. The preference is saved in the employee's local UI view state only.
- Delivery Calendar displays the selected month and year. Forecast & Planning labels the previous, current and upcoming month with full month/year names. Weekly trend periods include year-aware date ranges.
- Forecast calendar cells are compact. Weekly numeric targets are distributed across the selected month's dates within each Monday-Sunday calendar week; displayed daily allocations sum to the saved weekly target.
- Sundays and the first and third Saturdays are highlighted red as holidays, but remain enabled for job planning and delivery.
- Forecast and calendar surfaces have explicit light/dark theme styling. Full workspace backup controls remain available above the separate Project Data and User Data download/restore/clean sections.
- The app loads `public/calendar-utils.js` before `public/app.js`; do not remove this helper from deployment packages.

### Job Priority support
- Added independent Job Priority selection (Critical, High, Medium, Low, Normal) when creating and editing jobs.
- Added a manager-only Job Priority control in Job Details and visible priority badges in List/Card views.
- Corrected the Job Priority filter to filter the job-level priority rather than task priorities.
- Admin/Moderator-only server validation and Activity Log auditing protect priority changes. Existing jobs without a stored priority default to Normal; no database migration or reset is required.


### Job delivery status display
Job records historically stored with status `Completed` are displayed to users as **Delivered** in Job Status selectors, job cards/lists, the Job Status Distribution chart, monitoring output and Excel exports. The UI selection labelled Delivered continues to submit the legacy `Completed` value so existing delivery history, backups and server validation remain compatible. Task-level `Completed` is unchanged.
