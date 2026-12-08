# FiberOps Web Release 2.0.1 Deployment Checklist

1. Sign in as Admin and download a **Full Workspace Backup** before deployment. Keep the existing GitHub repository, Render service, `DATABASE_URL`, `SETUP_KEY`, and Neon project unchanged.
2. Replace the repository application files with this web-only source package and push the release. Do not include an Android build.
3. Confirm `/healthz` reports the service healthy and sign in with an existing Admin account. Verify current Jobs, Tasks, Guidelines, users, attendance, avatars, forecasts and Activity Logs remain intact.
4. In Guidelines, verify every signed-in role can export. As Admin, test backup and restore with a test backup, then verify Clean Database requires the exact confirmation and affects only Guidelines records. Do not perform destructive tests on production records.
5. In Admin Data Management, verify **Clear All Activity Logs** and **Clear Logs Older Than** require confirmation, create safety copies and write to the separate Protected Admin Audit Trail. Verify that logs on the selected cutoff date are retained.
6. In Jobs & Tasks, test bulk selection in List and Card job modes, bulk reassignment, status updates, priority changes, archive and restore. Confirm archived tasks are absent from active views and My To-Do, then return after restore. Confirm audit records are appended.
7. Verify Modern SaaS layout in Light and Night modes on desktop and mobile widths. Check page transitions, modal/toast motion and reduced-motion behavior.
8. Run `npm run check`, `npm run test:unit` and `npm test` in a dependency-installed environment. Review the release report for any integration tests not run locally.

Do not test login revocation on the only active Admin account; the server prevents disabling the last active Admin. Do not run database cleanup against production data during smoke testing.
