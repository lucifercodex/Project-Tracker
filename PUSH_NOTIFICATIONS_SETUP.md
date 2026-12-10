# FiberOps 2.4.0 — PWA & Push Notification Setup

## What employees do

1. Open FiberOps from the login screen's **Install FiberOps / Scan QR** button, or scan the QR shown on a desktop.
2. Install FiberOps using the browser's native install action.
3. Launch the installed FiberOps icon.
4. Sign in on that same device with the employee's own account.
5. Select **Bind this device & enable notifications** and allow notifications.
6. Select **Send test** and confirm the phone/PC receives the notification.

Each installed browser/device is a separate subscription. A desktop login does not bind the phone. If a phone has no binding, the installation centre opens after login and asks the employee to bind it. Logout removes only that session's binding; the next login on that device requires rebinding.

### Install guidance

- Android: use current Chrome; browser menu → Install app / Add to Home Screen; then open the installed icon.
- iPhone/iPad: on iOS/iPadOS 16.4 or later, open FiberOps in Safari (or supported browser flow), Share → Add to Home Screen, then launch the Home Screen app and bind from inside it. Web Push on iOS/iPadOS is for Home Screen web apps.
- Windows: install from current Chrome/Edge using the browser's Install action, launch the installed app and bind.
- macOS: use a supported current Safari/Chrome/Edge installation and notification-permission flow.

A QR code opens FiberOps; it cannot bypass the browser's install confirmation or permission prompt.

## Administrator setup — VAPID keys

1. From the project root, install the dependencies with `npm install`.
2. Generate one VAPID pair: `npm run generate:vapid`.
3. Store the following values in the existing Render service's Environment settings:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY` (secret; never add to Git)
   - `VAPID_SUBJECT` (the live HTTPS app URL or a valid `mailto:` contact)
4. Keep `PUBLIC_APP_URL=https://fiberops-task-logger.onrender.com`.
5. Verify `PUSH_SCHEDULER_TOKEN` exists. If not, generate a long random secret and add it as a Render environment variable.
6. Save and deploy the environment changes.
7. Open `https://fiberops-task-logger.onrender.com/api/push/config` and verify it returns `enabled: true` and a public key. The private key must never be returned by this endpoint.

For an existing Render Blueprint service, newly added `sync: false` secret variables are not automatically prompted during subsequent Blueprint updates. Add VAPID keys manually from the service's Environment page. Verify the generated scheduler token also exists there.

## Scheduler on Render Free

The server runs reminder generation and push dispatch loops while it is awake. Render Free web services spin down after 15 minutes without inbound HTTP or WebSocket traffic. While asleep, shift/deadline timers cannot run until a request wakes the service.

For scheduled reminders on Render Free, configure an external cron service to send an HTTPS request every minute:

- Method: `POST`
- URL: `https://fiberops-task-logger.onrender.com/api/internal/push-sweep`
- Header: `Authorization: Bearer <PUSH_SCHEDULER_TOKEN>`
- Content-Type: `application/json`
- Body: `{}`

Verify the response is `{ "ok": true, ... }`. Calls without the correct token return 404.

An external ping every minute keeps a Free web service active and can consume roughly 720–744 instance hours in a 30/31-day month, close to Render's 750-hour monthly Free allowance. For dependable time-based reminders without relying on a wake-up ping, use an always-on compute plan. If the service sleeps, a push may be delayed by its cold start.

## Notification behavior

- Assignment and mention notifications are sent to devices currently bound to the intended employee's active login session.
- Smart Notifications cover approaching deadlines, overdue work, unassigned tasks and unresolved doubts/queries.
- Shift reminders are generated server-side for employees who have not punched in or who remain punched in after their shift ends.
- Before sending a shift reminder, FiberOps verifies the attendance record. Existing Punch In, Punch Out or overtime extension resolves the reminder and prevents a stale push.
- A shift push opens FiberOps' attendance reminder flow. The user can Punch In, Punch Out, snooze the Punch Out reminder for five minutes (persisted server-side), or explicitly extend the shift for overtime.
- Push delivery is best-effort and depends on browser/OS push service availability and user permission.

## Security and data behavior

- Private VAPID keys and scheduler token are never committed to source control.
- Device push endpoints and encryption keys are not returned to the browser's device list.
- Device binding is session-scoped. Sign-out, session expiry, password reset/change, account disable/revocation/deletion and workspace restore require a fresh sign-in and binding.
- Portable backup files exclude device subscription credentials. After restore, every device must rebind.
- The app stores subscriptions in the existing Neon-backed workspace data; no new SQL schema or destructive migration is required.
