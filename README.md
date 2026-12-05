# FiberOps — File Task Logger & Shift Tracker

FiberOps is a real-time, browser-based job/task logger with employee assignment, activity history, attendance/overtime tracking and CSV reporting.

## What's changed in v1.1.1

- Server-enforced authentication and role permissions. The browser is no longer the authority for access control.
- Passwords are stored as salted scrypt hashes. Password hashes and session tokens are never included in API state responses.
- HTTP-only, SameSite session cookies; login throttling; same-origin API checks; session revocation on password reset and account deletion.
- First-run administrator setup protected by a private `SETUP_KEY`. There are no shipped demo accounts or default passwords.
- Temporary passwords for newly provisioned employees; employees must change them before using the application.
- Server-side task/job validation, append-only activity history and revision-based conflict detection.
- Authenticated Socket.IO synchronization.
- Server-side date calculation in the configured application time zone; default `Asia/Kolkata`.
- Correct Evening shift duration: 8 hours 10 minutes.
- Employee task assignment, task ownership restrictions, query-resolution notes and reason-required task reopening.
- Job detail editing and archive/restore.
- Actual activity-based weekly/monthly reporting, employee-wise activity reporting and CSV formula-injection protection.
- Atomic JSON writes and rotating local backups (up to 10 previous database snapshots).
- Historical attendance remains accessible after an employee account is removed; future workspace saves continue to validate correctly.
- Task records validate their text fields and active employee assignments.
- Cloud deployment files: `Dockerfile` and `render.yaml`.

## Upgrade and legacy browser data

The previous release stored its workspace separately in each browser under the local-storage key `fiberops_task_logger_v3`. This secured server-backed release does **not** automatically import that browser data. Before replacing an existing installation, keep the previous app available and export/retain its data. Do not copy its old password fields into the new database: the previous format stored plaintext passwords, while this release requires newly provisioned, salted password hashes. A new cloud workspace starts empty unless data is explicitly migrated.

## Important storage and scaling note

The current cloud-ready release uses a **single Node.js instance and a JSON database file** stored under `DATA_DIR`. It is intended for a small team on one application instance. Do not run multiple app instances against the same data file, and do not use ephemeral container storage for production records.

For Render, the included Blueprint mounts a 1 GB persistent disk at `/var/data`, sets `DATA_DIR=/var/data`, and pins the service to one instance. Render documents that persistent disks require a paid web service, are attached to one instance, and prevent horizontal scaling. A disk-backed deploy can involve a brief interruption. See [Render Persistent Disks](https://render.com/docs/disks) and [Render Blueprint Reference](https://render.com/docs/blueprint-spec).

For larger teams, higher availability, or multiple app instances, the next architecture step is a managed PostgreSQL database (and shared Socket.IO adapter); the JSON-file store is not a horizontal-scaling database.

## Deploy to Render

1. Put this project in a GitHub repository. Do not commit `data/`, `.env` files, credentials or backups.
2. In Render, create a new Blueprint from that repository and use the included `render.yaml`.
3. The Blueprint creates a Node web service in Singapore, health check (`/healthz`), a generated `SETUP_KEY`, and a persistent disk mounted at `/var/data`.
4. Confirm the service has exactly one instance and that the disk is attached. Keep `SETUP_KEY` private; retrieve it from the service's Environment page.
5. Open the service's HTTPS URL. On first launch, create the first Admin account using the setup key. Use a unique password of at least 12 characters.
6. Sign in as Admin and create employee accounts in User Management. Share each generated temporary password privately; employees must change it at first sign-in.

Do not remove the persistent disk or change `DATA_DIR` after real records have been saved unless you have first taken and verified a backup. A Render free web service has an ephemeral filesystem and is not suitable for this JSON database.

## Deploy with Docker

Build and run with a mounted persistent directory:

```bash
docker build -t fiberops-task-logger .

docker run -d \
  --name fiberops \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e DATA_DIR=/var/data \
  -e APP_TIME_ZONE=Asia/Kolkata \
  -e TRUST_PROXY=0 \
  -e SETUP_KEY="replace-with-a-random-secret-at-least-24-characters" \
  -v fiberops-data:/var/data \
  fiberops-task-logger
```

Open `http://localhost:3000`. In production, put the container behind an HTTPS reverse proxy and set `TRUST_PROXY=1` only when the app is actually behind a trusted proxy that sets the forwarded headers.

## Run on Windows for local testing

1. Install Node.js 20.18 or newer.
2. Double-click `START_WINDOWS.bat`.
3. On first run, the script generates a one-time setup key and prints it in the terminal. Keep the key private and enter it on the setup page.
4. Create the Admin account and then provision employees from User Management.

The `data` folder is created beside the application. Keep it out of shared public folders and back it up regularly.

## Using FiberOps after deployment

### First-time administrator setup

1. Open the HTTPS service URL from Render. The first-run page appears while no administrator exists.
2. In Render, open the service's Environment page and copy the generated `SETUP_KEY`. Enter it on the first-run page.
3. Enter the administrator's name, employee ID, and a unique password with at least 12 characters. Keep the password private.
4. After setup, sign in with that administrator account. The setup key is only for claiming the first administrator account; it is not an employee login password.

### Create employees and assign access

1. Open **Users & Shifts**.
2. In **Add New User**, enter the employee's name, unique employee ID, initials, role, and assigned shift.
3. FiberOps displays a generated temporary password once. Copy it and send it to that employee through a private channel. Do not post temporary passwords in a group chat.
4. The employee opens the same HTTPS URL, signs in with the employee ID and temporary password, and is required to set a private password before accessing the workspace.

### Create and manage a job

1. Open **Jobs & Tasks** and choose **New Job**.
2. Enter the state, city, project number, HUB ID, Infinium ID, CLLI code, received/due dates, and input folder path. The app adds its 48 standard tasks.
3. Open the job details. Admins and Moderators can assign individual tasks to employees using the assignment dropdown. Employees can update only tasks assigned to their account.
4. Employees select the task status and can save task file paths. Choosing **Have Doubt** or **Need Query Raise** requires a note. Moving a task out of a query/doubt state requires a resolution note.
5. Marking a task **Completed** locks it for regular users. An Admin or Moderator can use **Revert** to reopen it, with a required reason.
6. Admins and Moderators can edit job details, change job status, and archive/restore jobs. Archiving hides the job from the active-job list; it does not delete its history.

### Attendance, monitoring, and exports

- Employees use **Punch In** at the start of their shift and **Punch Out** at the end. The server calculates the calendar date in `APP_TIME_ZONE` and computes overtime from the configured shift duration.
- Admins and Moderators can review attendance records. Admins can export the attendance/overtime CSV. The app does not yet deduct breaks or provide a supervisor correction screen.
- **Monitoring** includes Job Wise, Task Wise, Delivery Wise, Employee Wise, Weekly, and Monthly views. Use **Export CSV** for the current report view. Weekly and Monthly chart buckets are based on recorded activity timestamps.
- **Activity Log** shows tracked changes and can be exported. Keep in mind that activity-based metrics count recorded events; they are not a direct measure of time spent on each task.

### Access from multiple computers

Share the single HTTPS Render URL with employees. Each employee should use their own employee ID and password. Do not create separate Render services for each employee: they must all connect to the same service and persistent data directory. The current JSON-file database is designed for one running app instance only.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP listening port (provided by most cloud hosts) | `3000` |
| `DATA_DIR` | Directory for `db.json` and rotating backups | `./data` |
| `SETUP_KEY` | One-time first-admin setup secret; at least 24 characters | unset (setup disabled) |
| `APP_TIME_ZONE` | Time zone used for attendance calendar dates | `Asia/Kolkata` |
| `NODE_ENV` | Set `production` to enable Secure session cookies | development |
| `TRUST_PROXY` | Set `1` only behind a trusted reverse proxy | `0` |

## Data, backups and recovery

- The active database is `DATA_DIR/db.json`.
- Before replacing the active database, the server copies the previous version to `DATA_DIR/backups/` and keeps up to 10 snapshots.
- Backups are created when the database is written; they are **not** a substitute for a scheduled off-site backup.
- Before an upgrade or restore, stop the service and copy the entire data directory to a safe location.
- To restore a snapshot manually, stop the service, copy the selected `backups/db-*.json` file to `DATA_DIR/db.json`, then restart. Preserve the file permissions and retain a second copy of the pre-restore database.
- The health endpoint is `GET /healthz`. It does not expose business records.

## Validation commands

```bash
npm install
npm run check
npm test
```

`npm test` starts an isolated server with a temporary data directory and tests first-run setup, private session cookies, password-change gating, server-side role checks, task assignment and locking, query resolution, archive/restore, activity log constraints, revision conflicts, attendance date handling, logout, and continued writes after an employee with historical attendance is removed. Run the suite after dependency installation and before production deployment.

## Operational and product limitations

- New deployments start with an empty workspace; no fictitious jobs, employee activity or attendance records are inserted.
- The current attendance model calculates shift time from punch-in to punch-out and does not yet subtract tracked breaks. There is no employee-facing break timer or supervisor attendance-correction screen in this release.
- User removal is blocked while that account has an open attendance punch; close the punch first.
- Front-end Tailwind, Chart.js, Lucide and Inter font assets are loaded from CDNs, so the dashboard's full visual styling requires an internet connection. The Node server and data store run locally/in your cloud service.
- This release was syntax-checked in the build environment. The HTTP integration suite is included, but the dependencies could not be fetched in this environment because the npm registry DNS lookup failed. Run `npm install && npm test` in your deployment/build environment before going live.
