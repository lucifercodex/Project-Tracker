# FiberOps Web v2.2.2 — Staging & Deployment Checklist

This checklist is for validating the packaged v2.2.2 update before promoting it to the existing Render production service. Packaging does not itself constitute browser QA or production verification.

## Before deployment
1. Sign in as Admin and download a **Full Workspace Backup**.
2. Keep the existing Git repository, Render service, `DATABASE_URL`, `SETUP_KEY` and Neon project unchanged.
3. Deploy first to a staging service or isolated test environment using a copy of the workspace, never production data.
4. Confirm `/healthz` reports healthy and sign in using test accounts for Admin, Moderator and Employee roles.
5. Verify existing Jobs, Tasks, Guidelines, users, attendance, avatars, forecasts, Activity Logs, notifications and settings remain present.

## 2.2.2 Horizon visual acceptance checks
6. **Header:** Confirm the logo and application title remain clear, Search is centered in the header, and Inbox, Export Excel, Punch In/Out and profile/account controls remain grouped at the top-right. Check common desktop/tablet widths for collision and verify search compacts to an icon on narrow screens.
7. **Quick Actions removal:** Confirm the `+ Actions` button and its global menu are absent. Do not add another global Quick Actions button or menu. Confirm authorized Admin/Moderator users can still add a custom task contextually from Jobs & Tasks.
8. **Responsive navigation:** Test the collapsible navigation at 320px, 375px, 390px, 768px, 1024px and 1440px widths. Confirm active navigation, badges and long labels remain usable.
9. **Light Mode:** Review every page, card, table, dropdown, form, chart, calendar cell, modal, drawer and toast for readable contrast and consistent surfaces. Confirm the My To-Do List hero heading remains white against its blue gradient.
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
21. Install the declared dependencies, then run `npm run check`, `npm run test:unit` and `npm test`. The packaging environment reported 179 passing unit tests; the HTTP integration test was blocked because Express was not installed there.
22. Perform browser-level QA on current Chromium/Firefox and at least one mobile browser or responsive emulator. Record screenshots for Light and Dark modes.
23. Review all staging results before promoting the release to the existing Render service.

## Production safety
- Keep the existing Neon project and current `fiberops_state` JSONB workspace.
- Do not reset the workspace, recreate accounts, rotate deployment secrets or run destructive SQL as part of this visual release.
- Keep `DATABASE_URL` and `SETUP_KEY` unchanged.
- Take and retain a Full Workspace Backup before deployment.
- Production deployment must be a normal code update and should occur only after staging acceptance.
