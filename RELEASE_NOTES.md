# FiberOps Web Release 2.3.0 — Horizon Workspace Redesign

## Login screen regression correction

The Horizon workspace uses a two-column CSS grid on the root `#app` element. Public authentication views now explicitly opt out of that workspace grid. This restores full-width rendering for the boot splash, login screen, first-administrator setup and forced password-change screen. The login panel is centered and fluid on phone/tablet widths and uses the two-panel layout on desktop. The authenticated workspace restores the Horizon grid after successful authentication. No login API or account behavior changed.

## Workspace and navigation
- Reorganized the authenticated application into a persistent left-side workspace navigation and a clean top utility bar.
- Added desktop sidebar collapse/expand with a per-browser saved preference.
- Added a mobile off-canvas navigation drawer, backdrop and Escape-key dismissal.
- Grouped existing pages into Workspace, Operations, Resources and Administration without changing role visibility or tab destinations.
- Moved Profile, Theme, Password and Sign Out into the sidebar footer/personal settings area while retaining existing destinations and handlers.

## Visual design
- Applied the FiberOps Horizon design system to dashboard surfaces, cards, tables, filters, controls, forms, dialogs, notifications, typography and spacing.
- Refined Light and Dark themes independently for the sidebar, topbar, form controls, tables, cards, borders, text contrast and hover states.
- Added responsive desktop/mobile behavior, visible keyboard focus and reduced-motion refinements.

## Jobs & Tasks cards
- Clicking a Card View job card opens its Job Details; the redundant card-level Open Details control is absent.
- Added restrained hover elevation, accent feedback, focus-visible styling and Enter/Space keyboard activation.
- Standardized card heights and reserved a team/avatar row so cards with and without assigned employees align evenly.
- Kept the Admin/Moderator Delete control independent from card navigation and anchored it at the lower-right.
- Preserved the separate List View navigation and action controls.

## Explicit toolbar requirement
- Removed the global **+ Actions / Quick Actions** button and its global menu. No replacement global Quick Actions control is introduced.
- Retained authorized custom-task creation contextually inside Jobs & Tasks through **Add Custom Task** beside **New Job**.

## Compatibility and deployment safety
- Web-only; no Android package is included.
- No SQL migration, database reset, workspace recreation or destructive data operation is included.
- Preserve the existing Render service, Neon project, `DATABASE_URL` and `SETUP_KEY`.
- Take a Full Workspace Backup and validate in staging before promoting to production.

## Verification results
- `npm run check`: passed (JavaScript syntax checks for server, browser application, feature modules and tests).
- `npm run test:unit`: 209 passed, 0 failed.
- `npm test`: 209 passed, 1 HTTP integration test could not start because Express is declared in `package.json` but is not installed in this offline build workspace (`Cannot find module 'express'`). The integration server did not start; this is an environment/dependency blocker, not a passing test.
- Full-workspace backup validation: passed for assignment, mention and Smart Reminder notification records, including job-level reminders with no task ID and acknowledgement/escalation history.
- Python HTML parsing: passed.
- Inline CSS parsing with tinycss2: 0 parse errors.
- ZIP CRC/integrity: passed; package re-extracted and verified.
- Authenticated production browser workflow, Render staging, live Neon verification and real-time scheduled reminder timing were not performed in this build environment.

## 2.3.0 Dashboard and Header Refinements

- Added a **Market Wise** Dashboard view that groups jobs by City/Market and State, displays per-market total, active and delivered counts, and lists the job numbers in each market.
- Each listed job number opens its existing Job Details view; the view uses the existing job data and does not add or migrate database fields.
- Kept Dashboard view selection compatible with saved view state.
- Corrected the Horizon header so Search remains centered and Inbox (bell), Export Excel, Punch In/Out and the avatar-only profile control stay in the top header row.
- Replaced the Inbox text label with a bell icon and the profile text block with the signed-in user's configured avatar.


## Admin Panel shift display correction
- Admin Panel shift selectors now display only the shift name (Morning, General, Evening, or Night), without showing the scheduled time range.
- Underlying shift start/end times and hours remain unchanged for attendance, reminders, and overtime calculations.

## 2.3.0 Responsive Header and Admin Mobile Layout Correction

- Fixed the root header layout conflict: the old two-row `display:grid !important` rule was overriding the later flex correction and forcing header actions below the header's fixed height. The header now explicitly lays out Brand, centered Search and right-side controls in one desktop row.
- At tablet and phone widths, the header has an intentional two-row layout: brand plus compact icon controls on the first row, centered Search on the second row. Bell, Export Excel, Punch In/Out and the signed-in user's avatar remain separate, non-overlapping controls.
- Added responsive control sizing and breakpoints for narrow phones; Export and Punch labels collapse to icons while retaining accessible control titles/labels.
- Reworked the Admin Panel User Directory into labeled employee cards on phone widths. User details, role, shift, login access and actions are readable without forcing the full desktop table width; action buttons wrap safely.
- Changed the Add New User Employee ID / Initials row to a single column on narrow phones. The Protected Admin Audit Trail remains a separate horizontally scrollable table.
- Shift selectors continue to display only Morning, General, Evening or Night; scheduled time values remain unchanged.
- Updated app.js cache-busting to `v=2.3.0.5`.

## Mobile navigation drawer correction (2.3.0)

- Fixed the mobile sidebar flex ordering so the Navigation list appears immediately below its heading and the signed-in profile/settings footer stays at the bottom.
- Forced navigation groups into a single vertical column on mobile; removed inherited wrapping/ordering behavior from the legacy mobile tab bar styles.
- Kept the navigation list independently scrollable inside the drawer and added safe-area padding for phones with gesture navigation.
- Desktop layout and navigation behavior are unchanged.


## 2.3.0 — Market Intelligence & Smart Notifications

### Market Intelligence Dashboard
- Expanded Dashboard → Market Wise into Market Intelligence, grouped by City/Market + State.
- Added State and Market filters and cards for total jobs, delivered jobs, active jobs and overdue jobs.
- Added a 12-month delivered-job trend based on the existing append-only Job Status Updated / Completed activity history.
- Added side-by-side Market A / Market B comparisons for total, delivered, active and overdue job counts.
- Added a Market Job Directory with each project number linking directly to its existing Job Details view.
- Added filtered CSV export honoring the selected State and Market filters.
- Market reporting uses existing job City/State, due dates, status, tasks and activity-history data; no new database fields are required.

### Smart Notification & Escalation Rules
- Added a server-side reminder sweep that runs at startup and then every 60 seconds, using `APP_TIME_ZONE` (Render is configured for `Asia/Kolkata`).
- Alerts enabled Admin/Moderator users about unassigned active tasks; overdue task/job work is alerted to the responsible employee and managers.
- Alerts the assigned employee when an active task is due today or tomorrow.
- Alerts the assigned employee when a task remains in `Have Doubt` or `Need Query Raise`; if no employee is assigned, managers receive the query reminder.
- Unacknowledged approaching-deadline and unresolved-query reminders escalate to enabled Admin/Moderator users after four hours.
- Added recipient-only Acknowledge actions and persisted creation, acknowledgement, resolution and escalation history in the existing Notification Centre.
- Automatically marks reminders resolved when the related task/job no longer meets the reminder condition, preventing stale escalations after completion, reassignment, due-date changes or query resolution.
- Reminder deduplication prevents repeated messages within the same reminder window; overdue and unassigned alerts can repeat once per local calendar day while still unresolved.
- Smart reminders are **in-app notifications** in the existing Notification Centre. They do not send email, SMS, operating-system push or browser push notifications.

### Data safety and deployment
- Extended full-workspace backup validation to accept Smart Reminder notifications, nullable task IDs for job-level alerts, and acknowledgement/escalation history. Existing assignment and mention notification restore compatibility is retained.
- Project Data backups continue to include the existing `notifications` collection.
- No database schema migration, workspace reset, destructive SQL or production data operation is included. Existing Neon JSONB storage is retained.
- The scheduler assumes the Render service runs a single application instance (`numInstances: 1`), as configured in `render.yaml`; do not increase instance count without adding distributed scheduler locking.
- Web-only release; no Android APK is included.
