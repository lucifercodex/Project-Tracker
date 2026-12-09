## 2.3.4 — Current Job Status Controls Live Delivery Counts

- Fixed Delivery Calendar and Forecast counting a historical Delivered transition after the job had subsequently been moved back to another job status.
- Live delivery events now require a matching current job record whose job-level status is exactly `Delivered`.
- Only the latest explicit Delivered transition is counted per currently Delivered job, preventing duplicate job counts after reopen/re-deliver cycles.
- Dashboard delivery trends and drill-downs use the same current-status-filtered delivery events.
- Historical status transitions remain intact in Activity Logs; no activity history is deleted or rewritten.
- Task completion and job-level `Completed` remain independent from delivery.
- No database migration or workspace reset is required.

## FiberOps 2.3.2 — Aurora Login & Workspace Refinements

- Replaced the split sign-in view with the Aurora-inspired centered glass login screen from the supplied HTML reference while retaining real FiberOps authentication, Employee ID/password, session creation, progress feedback and password-reset policy.
- Added a password show/hide control; excluded the reference HTML's demo credentials, fake signup and simulated reset workflow.
- Made Guidelines Add/Edit and detail cards viewport-bounded with an internal scroll region; Add/Edit header and Cancel/Save footer remain visible while the form body scrolls. Raised modal stacking above the app header.
- Removed Saved Views dropdowns and Save View buttons from both Jobs & Tasks and the task filter toolbar; kept the remaining filters and Columns control. Existing local saved-view data is not deleted.
- Updated the standalone Personal Card Layout prototype: animation-frame pointer handling without full-grid rerender per pointer event, smoother easing for drag/resize settling, and preserved invalid red boundaries and Fit to Area behavior.
- No database migration, workspace reset, authentication API change or production deployment.

## FiberOps 2.3.2 — Personal Jobs & Tasks Column Layout

- Added separate Project, Location, HUB, INFINIUM and CLLI fields in Jobs & Tasks List View; Due Date, Job Priority, Status, Progress, Team and Actions are also available as configurable columns.
- Added a Columns manager to show/hide optional fields and reorder columns by drag-and-drop.
- Added Move Up / Move Down controls so column ordering is also usable on phones and with keyboard navigation.
- Saved each employee's column order and visibility in the existing Neon-backed workspace under that user's preferences. The last saved layout is restored after login and follows the employee across browsers/devices.
- Added strict server validation; Project and Actions remain visible, and only supported column IDs/order are accepted.
- Included preferences in full-workspace backups and restore validation. Legacy workspaces without preferences continue to use the default layout.
- Preserved Job Priority create/edit/detail/filter behavior from 2.3.0.
- No SQL migration, Neon schema change, workspace reset or destructive operation is required.

## FiberOps 2.3.0 — Login Layout Regression Fix

- Fixed unauthenticated Login, first-admin Setup, boot splash and forced password-change screens being constrained by the authenticated Horizon two-column `#app` grid.
- Added an explicit `fiber-public-page` app state that restores full-viewport block layout for public/authentication screens and removes it when the authenticated workspace is rendered.
- Rebuilt the login layout with explicit desktop two-column sizing and a centered single-column form for tablet/mobile widths; inputs remain fluid and do not overflow narrow screens.
- Added regression tests covering boot/setup/login/password-reset state transitions and desktop/mobile login layout rules. Updated the app JavaScript cache key to `2.3.0.3`.
- No authentication API, credentials, permissions, workspace data, Neon storage or Render configuration was changed.

## FiberOps 2.3.0 — Market Intelligence & Smart Notifications

- Expanded the Dashboard Market Wise view into Market Intelligence with State/Market filters, total/delivered/active/overdue counts, monthly delivery trends, side-by-side market comparisons, project drill-down and filtered CSV export.
- Added server-side smart reminders for unassigned active tasks, approaching deadlines, overdue tasks/jobs and unresolved doubts/queries.
- Added a persistent one-minute notification sweep using the configured APP_TIME_ZONE; notifications are deduplicated by recipient/event and reminder period.
- Added recipient-only acknowledgement actions and per-notification creation/acknowledgement/resolution/escalation history.
- Unacknowledged approaching-deadline and unresolved-query alerts are escalated to enabled Admin/Moderator users after four hours. Overdue and unassigned work alerts are sent to managers directly. Stale reminders resolve automatically when the task/job no longer meets the rule.
- Full-workspace backup validation accepts Smart Reminder records and acknowledgement/escalation history. No database schema migration, workspace reset or production data changes are included. The scheduler assumes one Render instance (`numInstances: 1`). Smart reminders are in-app only, not email/SMS/browser push.

# Changelog

## FiberOps 2.2.2 — Horizon Workspace Redesign

- Promoted the approved FiberOps Horizon visual overhaul to release version 2.2.2.
- Added persistent collapsible desktop sidebar navigation and a responsive mobile drawer with backdrop and Escape-key dismissal.
- Simplified the top utility bar and moved theme, password and sign-out controls into the sidebar personal-settings area while preserving their existing handlers.
- Applied the Horizon visual system across dashboard surfaces, cards, tables, filters, controls, forms, dialogs and notifications, with separate Light and Dark theme refinements.
- Kept the global **+ Actions / Quick Actions** button and menu removed; no replacement global Quick Actions control is included.
- Preserved Jobs & Tasks card interactions: entire card opens details, cards use consistent sizing, and the separate Delete control remains at the lower-right.
- Preserved current application workflows, permissions, existing workspace storage and Neon data; no database migration or reset.
- Updated static asset cache keys to release 2.2.2.

## FiberOps 2.2.0 — Horizon Workspace Redesign

- Reorganized the authenticated application into a persistent left-side workspace navigation and a clean top utility bar.
- Added desktop sidebar collapse/expand with a per-browser saved preference.
- Added a responsive off-canvas mobile navigation drawer with backdrop and Escape-key dismissal.
- Grouped existing pages into Workspace, Operations, Resources and Administration without changing role visibility or tab destinations.
- Refined the dashboard, content surfaces, cards, tables, filters, controls and typography through a shared Horizon visual layer.
- Preserved the removed global Quick Actions control; no replacement quick-action menu was introduced.
- Preserved full-card job navigation, equal card sizing and the independent bottom-right Delete action.
- Preserved existing data models, permissions, and operational workflows.
- Updated the application script cache key to `2.2.0.3`.

## 2.2.0 — Uniform Job Cards
- Standardized Jobs & Tasks Card View sizing so cards align consistently across the grid.
- Reserved a consistent team/avatar row for jobs without assigned employees.
- Kept the whole card as the Job Details target and the separate Delete control at the lower-right corner.
- Preserved Delete as an independent action that does not trigger card navigation.
- Updated the app.js cache key to 2.2.0.2.

## 2.2.0 — Job Card Interaction Refinement
- Removed the redundant Open Details button; clicking a card opens its Job Details.
- Added restrained hover elevation, accent feedback, focus-visible styling and keyboard activation.
- Preserved the Admin/Moderator Delete control as a separate action.
- Respected reduced-motion preferences.
- Updated the app.js cache key to 2.2.0.1.

## 2.2.0 — Premium Enterprise Visual Overhaul
- Established a unified visual system for typography, spacing, surfaces, borders, controls, tables, cards, dialogs and status presentation.
- Refined the authenticated header into a two-row workspace layout with primary navigation and a separate operational toolbar.
- Improved responsive header behavior, mobile navigation, Light/Dark theme consistency, focus visibility and reduced-motion handling.
- Removed the global **+ Actions / Quick Actions** button and its menu. No replacement global Quick Actions control is introduced.
- Kept authorized custom-task creation contextually inside Jobs & Tasks.
- Preserved the existing Neon workspace model and operational business rules; no destructive database migration or workspace reset.

## 2.0.2
- Added manager-controlled task due dates and same-job prerequisite dependencies, with server-side validation, cycle detection, completion blocking and Activity Log auditing.
- Added advanced job/task filters and saved views for frequently used filtered lists. Admin/Moderator can create audited custom tasks within existing jobs (maximum 200 task records per job; existing records cannot be removed).
- Added a persistent personal Notification Centre for task assignments and task-note @mentions, with read/unread state and backup/restore support.
- Added Monitoring custom date ranges, weekly/monthly comparisons, employee workload/completion comparison, delivery performance, planned-versus-actual reporting and selected-report CSV export.
- Added overdue and approaching-deadline delivery risk indicators.
- Added shift-start Punch In and shift-end Punch Out reminders, five-minute snooze and explicit audited overtime extension.
- Added Guidelines duplicate warnings, full-field/Special Requirements search and per-user bookmarks.
- Added Global Search, Quick Actions, collapsible mobile navigation, table sorting/column visibility, skeleton/empty states, accessibility focus styling and Escape-key modal handling.
- Added strict Gregorian date checks for task deadlines and included new task planning and notification data in full/typed backup workflows. Existing JSONB workspace and Neon production data are retained; no destructive SQL migration or reset.
- Web-only release; no Android package.

## 2.0.1
- Added all-user Guidelines export and Admin-only Guidelines backup, restore and scoped cleanup. The cleanup affects only Guidelines records and restore/cleanup create full safety snapshots.
- Added Admin-only Clear All Activity Logs and Clear Logs Older Than a Selected Date, with full safety snapshots and a separate protected Admin audit trail.
- Added bulk task reassignment, status update, priority update, archive and restore. Bulk changes are audited and use existing task authorization rules; archived tasks leave active employee To-Do lists.
- Applied a full-app Modern SaaS visual refresh with balanced animations, responsive refinements and light/dark theme styling.
- Retained existing Guidelines, login revocation, jobs, tasks, avatars, attendance, dashboards, forecasts and deployment configuration. Web-only release.


## 2.0.0
- Added persistent Guidelines knowledge base with County + State grouped market cards, searchable cards, market chooser, detail modal, copy controls, four external website links, rich-text Special Requirements, and separate system Added Date / manually entered Updation Date.
- Admin and Moderator can add, edit and delete Guidelines; all signed-in roles can search and view.
- Added Admin login revocation and restoration controls. Revocation disables authentication, deletes all active sessions, disconnects active sockets, and protects the last active Admin account.
- Existing v1.4.8 functionality retained.


## 1.4.8
- Replaced the emoji profile presets with 20 custom 3D avatar images (10 male and 10 female).
- Added avatar selection grid with image previews and selection highlighting.
- Displayed each task assignee avatar beside the task title in task detail and personal To-Do cards.
- Added hover/focus name tooltips and accessible title/label fallback for touch devices.
- Added assigned-team avatar stacks to Jobs & Tasks card view.
- Expanded server-side avatar validation to accept the 20 preset IDs while retaining the initials fallback.


- Fixed initials validation to accept dots in initials such as `A.M`, while enforcing the 1–4 character limit.
- Added eight built-in general avatars (4 male, 4 female) and a self-service avatar picker on the Profile page.
- Added server-side avatar allow-list validation and ownership checks; avatar changes are audited.
- Sorted User Directory & Shift Assignments alphabetically by user name (case-insensitive), with Employee ID as tie-breaker.

## v1.4.6 — Theme selection and restore-date validation
- Configured Tailwind's dark variant to follow the FiberOps `data-theme` selector instead of the operating-system `prefers-color-scheme` setting.
- Light Mode therefore stays visually light on devices whose system appearance is Dark; Night Mode remains controlled by the in-app toggle.
- Backup validation now round-trips date-only values through the Gregorian calendar, rejecting dates such as February 31 while accepting valid leap days.
- No Neon workspace schema, production records, or database migration changes. Web-only patch release.
- Added regression coverage for explicit theme selection and strict backup date validation.

## v1.4.0 — Focus-stable task search and responsive task controls
- Replaced full-page re-render on every task-search keystroke with in-place filtering of already-mounted task rows. Search input retains focus and caret naturally; no focus restoration hack is needed for this field.
- Search now includes task name, subgroup, category, current status and saved file path.
- Category cards hide when no row matches; visible completion counts and a no-results message update in place.
- Rebuilt the task search/filter toolbar as a responsive grid with equal 40px control heights, aligned borders and consistent radii.
- At tablet widths, the search spans the full row and category/status filters share equal columns. At phone widths, all controls stack in one clean column.
- Task row assignment, file-path and status controls use a responsive two-column layout on compact windows and a single column on narrow phones, preventing uneven wrapping and clipped boundaries.
- Preserved task ownership, audit history, status permissions, Neon storage and all existing data. Updated asset cache-busting to v1.4.0.


## 1.3.9 - Search Focus Fix
- Fixed task, job and My To-Do search inputs losing focus after the first character.
- Search rerenders now restore the focused input, caret/selection and page scroll position.
- Disabled browser autocomplete on filtering fields to avoid native suggestion popups interrupting search.
- Added static regression tests for all three search fields.
- No database schema or Neon data changes.

## v1.3.8 — Clear current task notes safely
- Added a permission-aware **Clear Note** action beside existing task notes in Job Details.
- Clear action requires explicit confirmation and records the previous note text in a new append-only `Task Note Cleared` activity event.
- Only Admin/Moderator or the task's assigned employee can clear the current note; regular employees cannot clear notes on completed tasks.
- The current task note is cleared only after the server confirms the save; failed saves restore the authoritative server state.
- No database schema migration or existing production-data changes required.
- Added regression tests for clear-note audit requirements, authorization UI and server-side validation.

## v1.3.7 — Interactive Monitoring drill-downs
- Made the Open Doubts / Queries KPI open a filtered list of the exact tasks needing attention; each result opens its job, filters to the task, scrolls it into view and highlights it.
- Added clickable chart segments/bars across Job Wise, Task Wise, Delivery Wise, Employee Wise, Weekly and Monthly monitoring. Selections open the matching jobs, tasks or activity records.
- Made the Total Jobs, Delivered Jobs and Task Completion KPI cards interactive.
- Made Delivery Pipeline summary cards, report-table project links, task-wise summary rows, employee names and period activity rows interactive.
- Added pointer affordances and accessible drill-down modals. Modal handlers are scoped to the modal root to avoid accumulating duplicate click handlers on background panels.
- No changes to Neon schema, stored business records, server APIs or role permissions. Web-only release; no Android package.

## v1.3.6 — Animated Monitoring charts without live-update jitter

- Restored deliberate Chart.js entrance animations when Monitoring is opened or a report mode is selected.
- Added smooth 1.05-second ease-out animation for chart datasets and doughnut rotation/scale.
- Kept live Socket.IO refreshes and theme updates non-animated to avoid flicker and jitter.
- Preserved zero-duration resize transitions, fixed chart hosts, debounced resizing and reduced-motion support.
- Added regression tests distinguishing entrance animation from silent live refresh behavior.


## v1.3.5 — Render regression hotfix

- Fixed a critical render regression introduced in v1.3.4: the main render function now defines `pageMarkup` before using it, so dashboard and navigation event binding completes normally.
- Restored boot splash rendering by assigning splash markup to the application root.
- Added regression tests for both render paths and the boot splash.
- Kept v1.3.4 stable-chart behavior and existing Neon storage/data model.


## v1.3.4 — Stable Monitoring graphs

- Reduced graph jitter during live updates by disabling chart tween animations on redraw.
- Added fixed, responsive chart canvas hosts to prevent intrinsic canvas sizing and ResizeObserver feedback from changing card heights.
- Debounced Chart.js resize handling and capped device pixel ratio at 2 to reduce resize/render churn on high-DPI displays.
- Stabilized doughnut hover behavior and tooltip transitions.
- Added defensive cleanup for any Chart.js instance already attached to a canvas.
- Preserved all chart data calculations, Neon storage contracts, and existing dashboard views.

## v1.3.3 — Stabilization, access control and restore safety

- Restricted attendance data in authenticated state responses and real-time synchronization: ordinary employees receive their own attendance records; Admins and Moderators retain authorized team-wide visibility.
- Revalidated Socket.IO sessions at connection, inbound packet and periodic intervals; invalid, expired, removed or suspended sessions are disconnected before receiving further private state or notification events.
- Personalized state synchronization per authenticated socket and removed global workspace broadcasts containing other employees' attendance data.
- Hardened generic workspace updates so attendance records cannot be deleted or arbitrarily edited through a broad state snapshot. Ordinary employees may update only their own attendance through the normal punch workflow.
- Added an audited manager attendance-correction workflow requiring a reason; employee identity is preserved and worked/overtime values are recalculated server-side.
- Added strict backup envelope and workspace validation, while remaining compatible with existing direct-workspace backup files.
- Every restore creates a private pre-restore safety copy before replacing the workspace; Admins can download the latest safety copy. Downloaded safety copies are accepted by the normal Restore workflow.
- Improved malformed/oversized JSON request responses.
- Completed dark theme coverage for coloured surfaces, badges, borders, gradient KPI cards and chart axes/legends.
- Kept the existing Neon `fiberops_state` JSONB model. No destructive migration or production data reset. Added only an ancillary `fiberops_safety_backups` table for session-free safety snapshots.
- Added security, attendance, backup validation, Socket.IO session and theme regression tests.

## 1.3.0 — Animated login, FiberOps branding and employee To-Do

- Created a new FiberOps logo and integrated it as the favicon, startup mark, login identity and authenticated app brand.
- Added a dynamic full-screen boot splash with animated orbital rings, map grid, logo motion and loading progress.
- Redesigned login with animated aurora/grid elements, floating connection points, responsive brand panel and secure sign-in progress bar.
- Added global save progress animation and enhanced motion for assignment dialogs and To-Do task cards, respecting reduced-motion preferences.
- Added a private My To-Do page for every employee, showing only tasks assigned to the signed-in user's stable ID with filters, search and progress summary.
- Added persisted assignment notifications. Employees receive a popup immediately when assigned while online, or on next sign-in/reconnect when offline.
- Added server-owned notification creation, employee-only acknowledgement, existing-assignment backfill, and stale notification cleanup on reassignment/job deletion.
- Added tests for assignment notification lifecycle, branding/login assets and personal To-Do scoping.

- Removed the fixed max-width shell from the authenticated workspace so the application uses the available browser width.
- Added responsive header/navigation behavior and tighter layouts for tablet and mobile windows.
- Rebuilt Monitoring with responsive Chart.js visualizations for Job Wise, Task Wise, Delivery Wise, Employee Wise, Weekly and Monthly views.
- Added a dedicated Delivery Pipeline chart (Delivered / Overdue / Due Today / Upcoming / Unscheduled) and delivery-readiness chart by project due date.
- Kept supporting detail tables below charts so users can inspect exact job, task and employee records.
- Charts use synchronized jobs, task statuses, due dates and append-only activity history; no sample chart data is inserted.
- Added empty-state messaging, chart CDN failure messaging, accessible chart labels and chart animations.
- Added static regression coverage for responsive layout and all monitoring chart modes.

## 1.2.6 — First status update and automatic assignment audit fix
- Fixed task status updates for unassigned tasks: the first employee status change now requires the proper status audit action (Task Status Updated / Task Completed), while the server separately appends Task Auto-Assigned.
- Manual assignment-only changes still require Task Assigned; combined status changes and manual reassignment require both audit events.
- Kept the specialized audit requirements for query resolution, completion, reversion and file-path-only updates.
- Updated the app asset cache-buster and added focused regression tests for In Progress, Have Doubt, QC Required, Need Query Raise and other task transitions.

## 1.2.5 — Flexible password rules
- Removed the 12-character minimum from initial Admin setup and password changes.
- Passwords must be non-empty and cannot consist only of consecutive ascending/descending digits.
- Kept the existing 256-character technical maximum.
- Added matching browser-side feedback and server-side enforcement.
- Added dedicated unit tests for empty values, numeric sequences, short passwords and mixed alphanumeric passwords.

## 1.2.4 — Automatic task assignment on first status update
- Enabled status changes on unassigned tasks for ordinary employees.
- The first user to change an unassigned task's status automatically becomes its assignee.
- Enforced auto-claim server-side and added a server-generated `Task Auto-Assigned` activity event.
- Kept assigned tasks restricted to their assignee and managers; other employees cannot take over an assigned task.
- Added UI ownership/claim hints and integration scenarios for first claim, another employee claiming a separate task, and cross-user takeover rejection.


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

## v1.2.8 – User Profile Editing & Excel Export

- Added Admin-only editing for employee name, employee ID, initials, role and shift without removing/recreating the user.
- Profile edits preserve the stable user ID, password, sessions, task assignments and attendance history.
- Added server-side validation for profile edits, employee ID uniqueness and role/shift permissions.
- Added server-generated `.xlsx` export for Summary, Jobs, Tasks, Users, Attendance and Activity Log.
- Added protected Admin-only `GET /api/export.xlsx` endpoint; credentials, password hashes, salts and session tokens are excluded.
- Added regression coverage for profile editing, authorization and workbook structure.


## 1.2.9 — Shared output paths for all users

- Enabled all authenticated users to save, update or clear a job's shared output path; Admin/Moderator role is no longer required for this field.
- Kept job metadata, job status, archive and permanent-delete permissions unchanged.
- Added a shared **Open** action for saved output paths and kept **Copy** available to everyone.
- HTTPS/HTTP links open in a new tab; UNC, drive and local paths are translated to `file://` requests where possible, with a clear browser-security fallback.
- Output path changes are saved before success is shown and attributed to the signed-in user in Activity Log.
- Added integration and static regression coverage for employee-saved output paths and shared open controls.


## v1.3.1 – Day/Night Theme and Self Password Change
- Added persistent Day and Night appearance toggle with smooth transitions and reduced-motion support.
- Added self-service password change for every authenticated user, requiring current password and confirmation.
- Reuses the existing authenticated `/api/auth/password` endpoint and existing password policy; no schema migration.
- Added Android WebView wrapper project which loads the deployed FiberOps web application URL, so web releases automatically appear in the Android app.

- Added Android Studio WebView wrapper project in `android-app/`; the live hosted web app is loaded from the configured Render HTTPS URL.


## v1.3.2 — Profile, Admin Data Management & Theme Coverage
- Added a My Profile landing tab for all authenticated users with account details, shift, punch state and personal task metrics.
- Expanded dark theme coverage across colored utility surfaces, modals, form controls, tables and status panels.
- Added Admin-only full JSON backup download and validated restore; restores never import old sessions and retain only the current Admin session.
- Added typed Admin-only Project Data and User Data cleanup operations. Project cleanup retains append-only activity history; user cleanup retains the signed-in Admin and project records while clearing deleted-user task ownership.
- Removed Android project and APK workflow as requested; this release is web-only.


## v1.4.1 — Partial Rendering & View Restoration
- Replaced full application re-renders after task status, assignment, note and file-path updates with targeted task-row updates.
- Updated job-list progress, To-Do summaries/cards, Profile task counts, Activity Log rows, Monitoring KPI values and existing charts without replacing the app shell.
- Added stable task-only Socket.IO snapshot detection with PostgreSQL JSONB-safe comparisons and append-only activity-log validation.
- Persisted employee-specific page, selected job, filters, dashboard mode and scroll position as UI-only browser preferences; authenticated refresh restores the last permitted view while a fresh sign-in still opens Profile.
- Preserved the existing Neon schema, business records and environment configuration; no database migration.

## v1.4.3 — Forecast Planning and Typed Admin Data Management
- Added a calendar-week delivery history, Delivery Calendar and three-month Forecast & Planning page.
- Added monthly targets, weekly numeric targets and named planned jobs with planned delivery dates.
- Added job delivery event history using Completed status transitions and due-date snapshots; repeated completions remain separate delivery events.
- Added separate Admin-only Project Data and User Data Download, Restore and Clean actions.
- Project Data backup includes jobs/tasks, assignment notifications, forecast plans and activity history; restore merges audit history append-only.
- User Data backup includes accounts, password hashes/salts and attendance history; session tokens are never exported or restored.
- Typed restores validate matching backup type, validate the merged workspace, create automatic pre-restore safety snapshots and preserve the current Admin session.
- Both Clean actions create an automatic pre-cleanup safety snapshot. Project cleanup clears jobs and forecasts while retaining audit history; User cleanup retains the current Admin and project records.
- No normalized-table migration or replacement of the existing Neon JSONB workspace was performed.


## v1.4.4 – Admin data management UI refinement

- Fixed Light Mode styling for Admin Data Management with clean white surfaces, readable neutral text, balanced accent borders, and consistent button contrast.
- Restored the upper full-workspace actions: Download Full Backup, Download Safety Copy, and Restore Full Workspace.
- Reconnected the full restore file picker to the existing Admin-only validated restore API.
- Kept separate Project Data and User Data Download / Restore / Clean actions.
- No database schema or production data changes.


## v1.4.4 – Admin Data Management UI fix

- Reworked the light-theme Admin Data Management panel with white surfaces, clean neutral text, clear accent borders, and consistent action-button contrast.
- Restored full-workspace actions above the typed data sections: Download Full Backup, Download Safety Copy, and Restore Full Workspace.
- Reconnected full restore to the existing Admin-only validated `/api/admin/restore` endpoint.
- Retained separate Project Data and User Data Download / Restore / Clean actions.
- Updated asset cache-busting to v1.4.4.
- No database schema, production data, or environment-variable changes.


## v1.4.5 — Calendar, Forecast and Jobs View Refinements

- Added an employee-specific List / Cards view toggle immediately to the left of **View Archived** on the Jobs & Tasks page. The selected layout is saved as a UI preference per employee; list and card modes share the same search/status/archive filters and existing open/delete permissions.
- Added a calendar utility loaded before the application script. Weekly numeric targets are distributed as integer daily values across the dates inside the selected month; daily allocations sum exactly to each weekly target, including first/last partial calendar weeks. Holiday dates remain eligible for planning.
- Marked every Sunday and the first and third Saturday of each month in red, with an explicit holiday legend. These dates remain clickable and available for planned work.
- Reduced the three Forecast calendars to compact month cells while retaining the larger dedicated Delivery Calendar view.
- Made the selected month and year explicit in the Delivery Calendar and Previous / Current / Upcoming Forecast sections; weekly chart labels now include full date ranges with year.
- Added consistent Light Mode and Night Mode surfaces for Forecast panels, calendars, legends, daily targets and the List / Cards controls; restored/retained full-workspace Download Backup, Download Safety Copy and Restore Full Workspace actions above separate Project Data and User Data controls.
- Retained the existing delivery-event history, weekly/monthly job delivery trend, typed Admin data controls and Neon JSONB storage. No production database migration or reset is required.

## 2.2.2 — Dashboard and Header Refinements
- Added Market Wise dashboard monitoring with market job counts and direct links to the jobs in each market (City/Market + State grouping).
- Moved all header actions into a single non-wrapping top row; changed Inbox to a bell icon and profile to the signed-in user's avatar.


### Admin Panel shift display correction
- Admin Panel shift selectors now display only the shift name (Morning, General, Evening, or Night), without showing the scheduled time range.
- Underlying shift start/end times and hours remain unchanged for attendance, reminders, and overtime calculations.

## v2.2.2 — Responsive Header and Admin Mobile Layout Correction
- Corrected the cascade conflict that kept the header action controls in a second overflowing row. Desktop now uses explicit Brand / centered Search / right Actions grid areas.
- Added an intentional compact two-row tablet/phone header: brand and icon-only actions above, Search centered below; no overlap with page content.
- Reworked the Admin Panel user directory into responsive labeled employee cards on phones, wrapped user actions, and stacked the Add New User ID/Initials fields.
- Kept the protected Admin Audit Trail separately scrollable and preserved shift schedule times behind name-only shift labels.

### Job Priority support
- Added independent Job Priority selection (Critical, High, Medium, Low, Normal) when creating and editing jobs.
- Added a manager-only Job Priority control in Job Details and visible priority badges in List/Card views.
- Corrected the Job Priority filter to filter the job-level priority rather than task priorities.
- Admin/Moderator-only server validation and Activity Log auditing protect priority changes. Existing jobs without a stored priority default to Normal; no database migration or reset is required.


## 2.3.2 — Chart Hover Accuracy and Delivered Job Label
- Corrected horizontal dashboard bar chart interaction so the hovered bar identifies its exact job rather than another row at a similar x-position.
- Bound job chart tooltip and drill-down identity to stable job IDs.
- Displayed legacy job status `Completed` as `Delivered` in job-facing UI, Dashboard status chart, monitoring output and Excel exports while preserving the existing persisted value and activity-event contract.
- Kept Task status `Completed` unchanged.


## 2.3.3 — Explicit Job Delivery Status
- Added a distinct job-level `Delivered` status. Job status `Completed` is no longer treated or labeled as Delivered.
- All delivery counts, Market Intelligence metrics, monitoring reports/charts, delivery calendars, forecasts, risk/overdue rules, Smart Notification exclusions and CSV/Excel outputs now follow the job-level `Delivered` status only. Market Intelligence separates Completed-but-not-Delivered jobs from Active and Delivered.
- Task-level `Completed` remains a task status and does not determine job delivery, even when every task in a job is complete.
- Delivery events and due-date snapshots are recorded only for the explicit transition to `Delivered`; historical `Completed` job events are not counted as deliveries.
- Added backup validation and regression coverage for the separate status values. Existing records are preserved without migration or automatic conversion. Job Details now explains the explicit delivery rule.
