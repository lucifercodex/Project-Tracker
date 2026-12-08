# FiberOps 2.3.0 — Smart Notification Rules

## Delivery channel
Smart reminders are persisted in the existing `notifications` collection and displayed in each recipient's authenticated Notification Centre. Delivery uses the existing personalized state synchronization. This release does not send email, SMS, browser push or operating-system notifications.

## Scheduler
- Runs once when the server finishes initializing storage, then every 60 seconds.
- Uses `APP_TIME_ZONE`; Render is set to `Asia/Kolkata`.
- The current Render Blueprint is configured with one instance. Keep `numInstances: 1` while using this in-process scheduler; multi-instance deployment requires a shared scheduler lock/leader mechanism.
- Each sweep is guarded against overlapping execution within the same process and persists changes through the existing storage layer.

## Reminder rules
| Condition | Recipient | Deduplication |
|---|---|---|
| Active task has no assignee | Enabled Admin and Moderator users | Once per local calendar day while unassigned |
| Active task is overdue | Assigned employee and enabled Admin/Moderator users | Once per local calendar day while overdue |
| Task is due today or tomorrow | Assigned employee | Once per task and due date |
| Task status is `Have Doubt` or `Need Query Raise` | Assigned employee; if unassigned, enabled Admin/Moderator users | Once per task/status/update event |
| Job is past due, not Completed, and has no tasks or no remaining open tasks | Enabled Admin/Moderator users | Once per local calendar day while condition remains |

An overdue task alert uses the task due date when present, otherwise the parent job due date. Tasks marked Completed or archived are not treated as active reminder work. Jobs marked Completed or archived are excluded.

## Acknowledgement and escalation
- The Acknowledge action is accepted only for a smart reminder owned by the authenticated recipient.
- The system records the acknowledgement timestamp, actor name and event in the notification history.
- An approaching-deadline or unresolved-query reminder addressed to an employee escalates to enabled Admin/Moderator users after four hours if it remains unacknowledged.
- Overdue and unassigned reminders already notify managers directly; they are not subject to the four-hour escalation rule.
- Escalation is recorded on the source reminder and as a separate notification for each manager recipient.
- If the task/job no longer meets the original reminder condition (for example it is completed, reassigned, its due date moves out of the reminder window, or a query status is cleared), the reminder is marked resolved and does not escalate afterward.
- Reminder history is bounded to the most recent 30 history events per notification; notification storage retains the existing 50,000-record cap.

## Backup and restore
Full-workspace backup validation accepts `smart-reminder` notifications, nullable task IDs for job-level alerts, acknowledgement timestamps, event keys, severity/category fields, and acknowledgement/escalation history. Project Data backups already carry the existing `notifications` collection. No schema migration is required.

## Operational notes
- This is a reminder workflow, not a guaranteed real-time push service. A recipient sees reminders when signed in and viewing FiberOps or when the app receives its normal authenticated state refresh.
- The scheduler logs failures but does not send an external alert if the server itself is down.
- Test timing/escalation using a staging workspace and test accounts; do not manipulate production due dates to test reminders.
