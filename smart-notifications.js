'use strict';

const { randomUUID } = require('node:crypto');
const QUERY_STATUSES = new Set(['Have Doubt', 'Need Query Raise']);
const ACTIVE_TASK_STATUSES = new Set(['Not Started', 'In Progress', 'QC Required', 'Have Doubt', 'Need Query Raise']);
const DEFAULT_ESCALATION_MS = 4 * 60 * 60 * 1000;

const dateFormatterCache = new Map();
function dateKeyInZone(value, timeZone = 'Asia/Kolkata') {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  let formatter = dateFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    });
    dateFormatterCache.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(date);
  const data = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${data.year}-${data.month}-${data.day}`;
}

function dayDifference(from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
}

function appendHistory(item, entry) {
  item.history = Array.isArray(item.history) ? item.history : [];
  item.history.push(entry);
  if (item.history.length > 30) item.history = item.history.slice(-30);
}

function processSmartNotifications(db, options = {}) {
  if (!db || typeof db !== 'object') throw new TypeError('A database state object is required.');
  if (!Array.isArray(db.notifications)) db.notifications = [];
  const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const timeZone = options.timeZone || 'Asia/Kolkata';
  const today = dateKeyInZone(now, timeZone);
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const escalationAfterMs = Number.isFinite(options.escalationAfterMs) ? options.escalationAfterMs : DEFAULT_ESCALATION_MS;
  const idFactory = options.createId || (() => `smt-${randomUUID()}`);
  const users = (Array.isArray(db.users) ? db.users : []).filter(user => user && user.enabled !== false);
  const managers = users.filter(user => ['Admin', 'Moderator'].includes(user.role));
  const userById = new Map(users.map(user => [user.id, user]));
  let created = 0;
  let updated = 0;

  const keyFor = (userId, eventKey) => `${userId}\0${eventKey}`;
  const existingKeys = new Set();
  const notificationById = new Map();
  for (const item of db.notifications) {
    if (!item) continue;
    if (item.id) notificationById.set(item.id, item);
    if (item.type === 'smart-reminder') existingKeys.add(keyFor(item.userId, item.eventKey));
  }
  const exists = (userId, eventKey) => existingKeys.has(keyFor(userId, eventKey));
  const createdItems = [];

  function add(user, details) {
    if (!user || !user.id || exists(user.id, details.eventKey)) return null;
    const item = {
      id: idFactory(), userId: user.id, type: 'smart-reminder',
      category: details.category, severity: details.severity || 'warning',
      title: details.title, message: details.message,
      jobId: details.job.id, taskId: details.task ? details.task.id : null,
      projectNumber: details.job.projectNumber || '',
      taskName: details.task ? details.task.name : '',
      dueDate: details.dueDate || '', taskStatus: details.task ? details.task.status : details.job.status,
      createdAt: nowIso, readAt: null, acknowledgedAt: null,
      eventKey: details.eventKey, targetRole: details.targetRole || user.role,
      escalationLevel: 0, escalationHistory: [],
      history: [{ action: 'created', at: nowIso, actor: 'System', note: 'Automatic FiberOps reminder generated.' }]
    };
    existingKeys.add(keyFor(user.id, details.eventKey));
    notificationById.set(item.id, item);
    createdItems.unshift(item);
    created += 1;
    return item;
  }

  for (const job of Array.isArray(db.jobs) ? db.jobs : []) {
    if (!job || job.archivedAt || job.status === 'Delivered') continue;
    const tasks = Array.isArray(job.tasks) ? job.tasks : [];
    for (const task of tasks) {
      if (!task || task.archivedAt || !ACTIVE_TASK_STATUSES.has(task.status)) continue;
      const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate || '') ? task.dueDate : job.dueDate;
      const assignee = task.assignedTo ? userById.get(task.assignedTo) : null;
      const base = `${job.projectNumber || job.id} · ${task.name || 'Task'}`;

      if (!assignee) {
        const eventKey = `unassigned:${job.id}:${task.id}:${today}`;
        for (const manager of managers) add(manager, {
          category: 'unassigned', severity: 'high', title: 'Unassigned task needs attention',
          message: `${base} has no responsible employee. Assign an owner to prevent delivery delay.`,
          job, task, dueDate, eventKey, targetRole: 'manager'
        });
      }

      const daysUntilDue = dueDate ? dayDifference(today, dueDate) : null;
      if (daysUntilDue !== null && daysUntilDue < 0) {
        const eventKey = `overdue:${job.id}:${task.id}:${dueDate}:${today}`;
        const details = {
          category: 'overdue', severity: 'critical', title: 'Task is overdue',
          message: `${base} is overdue. Due date: ${dueDate}. Current status: ${task.status}.`,
          job, task, dueDate, eventKey
        };
        if (assignee) add(assignee, { ...details, targetRole: 'employee' });
        for (const manager of managers) {
          if (assignee && manager.id === assignee.id) continue;
          add(manager, { ...details, eventKey: `${eventKey}:manager:${manager.id}`, targetRole: 'manager' });
        }
      } else if (daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 1 && assignee) {
        add(assignee, {
          category: 'approaching', severity: 'warning', title: daysUntilDue === 0 ? 'Task is due today' : 'Task deadline is approaching',
          message: `${base} is due ${daysUntilDue === 0 ? 'today' : 'tomorrow'} (${dueDate}). Please review its progress.`,
          job, task, dueDate, eventKey: `approaching:${job.id}:${task.id}:${dueDate}`, targetRole: 'employee'
        });
      }

      if (QUERY_STATUSES.has(task.status)) {
        const eventKey = `query:${job.id}:${task.id}:${task.status}:${task.updatedAt || job.updatedAt || ''}`;
        const details = {
          category: 'unresolved-query', severity: 'high', title: 'Unresolved doubt / query',
          message: `${base} is still marked ${task.status}. Add a resolution note and update its status when resolved.`,
          job, task, dueDate, eventKey
        };
        if (assignee) add(assignee, { ...details, targetRole: 'employee' });
        else for (const manager of managers) {
          if (assignee && manager.id === assignee.id) continue;
          add(manager, { ...details, eventKey: `${eventKey}:manager:${manager.id}`, targetRole: 'manager' });
        }
      }
    }

    const openTasks = tasks.filter(task => task && !task.archivedAt && task.status !== 'Completed');
    if (!tasks.length || !openTasks.length) {
      if (job.dueDate && job.dueDate < today) {
        const eventKey = `job-overdue:${job.id}:${job.dueDate}:${today}`;
        for (const manager of managers) add(manager, {
          category: 'overdue', severity: 'critical', title: 'Job delivery is overdue',
          message: `${job.projectNumber || job.id} in ${job.cityName || 'Unspecified Market'}, ${job.state || 'Unspecified State'} is past its due date (${job.dueDate}) and is not marked Delivered.`,
          job, task: null, dueDate: job.dueDate, eventKey: `${eventKey}:${manager.id}`, targetRole: 'manager'
        });
      }
    }
  }

  // Close reminders whose underlying work has changed before escalating them.
  // This prevents a completed task, changed due date, reassignment or resolved
  // query from generating a stale manager escalation later in the day.
  const jobsById = new Map((Array.isArray(db.jobs) ? db.jobs : []).map(job => [job.id, job]));
  for (const item of db.notifications) {
    if (!item || item.type !== 'smart-reminder' || item.resolvedAt) continue;
    if (item.category === 'escalation') {
      const source = notificationById.get(item.sourceNotificationId);
      if (source && source.resolvedAt) {
        item.resolvedAt = nowIso;
        item.readAt = item.readAt || nowIso;
        appendHistory(item, { action: 'resolved', at: nowIso, actor: 'System', note: 'The underlying reminder was resolved.' });
        updated += 1;
      }
      continue;
    }
    const job = jobsById.get(item.jobId);
    const task = job && Array.isArray(job.tasks) ? job.tasks.find(candidate => candidate.id === item.taskId) : null;
    let remainsRelevant = Boolean(job && !job.archivedAt && job.status !== 'Delivered');
    if (remainsRelevant && item.category === 'unassigned') {
      remainsRelevant = Boolean(task && !task.archivedAt && ACTIVE_TASK_STATUSES.has(task.status) && !task.assignedTo);
    } else if (remainsRelevant && item.category === 'approaching') {
      const dueDate = task && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate || '') ? task.dueDate : job.dueDate;
      const days = dueDate ? dayDifference(today, dueDate) : null;
      remainsRelevant = Boolean(task && !task.archivedAt && ACTIVE_TASK_STATUSES.has(task.status) && task.assignedTo === item.userId && days !== null && days >= 0 && days <= 1);
    } else if (remainsRelevant && item.category === 'unresolved-query') {
      remainsRelevant = Boolean(task && !task.archivedAt && QUERY_STATUSES.has(task.status));
    } else if (remainsRelevant && item.category === 'overdue') {
      if (item.taskId) {
        const dueDate = task && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate || '') ? task.dueDate : job.dueDate;
        remainsRelevant = Boolean(task && !task.archivedAt && ACTIVE_TASK_STATUSES.has(task.status) && dueDate && dueDate < today
          && (item.targetRole !== 'employee' || task.assignedTo === item.userId));
      } else {
        const openTasks = (job.tasks || []).filter(candidate => candidate && !candidate.archivedAt && candidate.status !== 'Completed');
        remainsRelevant = Boolean(job.dueDate && job.dueDate < today && (!(job.tasks || []).length || !openTasks.length));
      }
    }
    if (!remainsRelevant) {
      item.resolvedAt = nowIso;
      item.readAt = item.readAt || nowIso;
      appendHistory(item, { action: 'resolved', at: nowIso, actor: 'System', note: 'The related task or job is no longer in the reminder condition.' });
      updated += 1;
    }
  }

  // Escalate an employee-facing approaching-deadline or unresolved-query alert
  // after four hours without acknowledgement. Manager alerts are persisted as
  // separate user-owned notifications and share the originating history.
  const sourceAlerts = db.notifications.filter(item => item && item.type === 'smart-reminder'
    && ['approaching', 'unresolved-query'].includes(item.category)
    && item.targetRole === 'employee' && !item.acknowledgedAt && !item.resolvedAt && Number(item.escalationLevel || 0) < 1
    && Number.isFinite(Date.parse(item.createdAt)) && nowMs - Date.parse(item.createdAt) >= escalationAfterMs);

  const escalationItems = [];
  for (const source of sourceAlerts) {
    const targetManagers = managers.filter(manager => manager.id !== source.userId);
    if (!targetManagers.length) continue;
    const escalationAt = nowIso;
    appendHistory(source, { action: 'escalated', at: escalationAt, actor: 'System', note: 'No acknowledgement within the escalation window; managers notified.' });
    source.escalationLevel = 1;
    source.escalatedAt = escalationAt;
    source.escalationHistory = [...(source.escalationHistory || []), { at: escalationAt, level: 1, target: 'Admin / Moderator' }];
    updated += 1;
    for (const manager of targetManagers) {
      const eventKey = `${source.eventKey}:escalation:${manager.id}`;
      if (exists(manager.id, eventKey)) continue;
      const managerItem = {
        ...source,
        id: idFactory(), userId: manager.id, targetRole: 'manager',
        category: 'escalation', severity: 'critical',
        title: `Escalation: ${source.title}`,
        message: `${source.projectNumber}${source.taskName ? ` · ${source.taskName}` : ''} has not been acknowledged by the responsible employee.`,
        createdAt: escalationAt, readAt: null, acknowledgedAt: null,
        sourceNotificationId: source.id, sourceUserId: source.userId,
        eventKey, escalationLevel: 1, escalatedAt: escalationAt,
        history: (source.history || []).map(entry => ({ ...entry }))
      };
      existingKeys.add(keyFor(manager.id, eventKey));
      notificationById.set(managerItem.id, managerItem);
      escalationItems.unshift(managerItem);
      created += 1;
    }
  }

  if (escalationItems.length || createdItems.length) {
    db.notifications = escalationItems.concat(createdItems, db.notifications);
  }

  // Keep the single JSONB workspace payload compact: retain all non-smart
  // notifications, all of today's smart reminders (for same-day idempotency),
  // and recent unresolved approaching/query/escalation alerts. Drop older
  // previous-day smart reminders beyond 300 per user (the UI display limit).
  let pruned = 0;
  if (db.notifications.length > 1000) {
    const perUserSmartHistory = new Map();
    const retained = [];
    for (const item of db.notifications) {
      if (!item || item.type !== 'smart-reminder') {
        retained.push(item);
        continue;
      }
      const createdMs = Date.parse(item.createdAt || '');
      const createdDay = Number.isFinite(createdMs) ? dateKeyInZone(new Date(createdMs), timeZone) : '';
      if (createdDay === today) {
        retained.push(item);
        continue;
      }
      const isRecentActionable = !item.resolvedAt
        && ['approaching', 'unresolved-query', 'escalation'].includes(item.category)
        && Number.isFinite(createdMs) && nowMs - createdMs <= 48 * 60 * 60 * 1000;
      if (isRecentActionable) {
        retained.push(item);
        continue;
      }
      const seen = perUserSmartHistory.get(item.userId) || 0;
      if (seen < 300) {
        perUserSmartHistory.set(item.userId, seen + 1);
        retained.push(item);
      } else {
        pruned += 1;
      }
    }
    if (pruned > 0) db.notifications = retained;
  }

  if (db.notifications.length > 50000) db.notifications.length = 50000;
  return { created, updated, pruned, changed: created > 0 || updated > 0 || pruned > 0, today };
}

function acknowledgeSmartNotifications(db, userId, ids, now = new Date().toISOString(), actorName = userId) {
  if (!Array.isArray(db.notifications)) db.notifications = [];
  const requested = new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
  if (!requested.size) return 0;
  let acknowledged = 0;
  for (const item of db.notifications) {
    if (!item || item.type !== 'smart-reminder' || item.userId !== userId || item.acknowledgedAt || !requested.has(item.id)) continue;
    item.acknowledgedAt = now;
    item.readAt = item.readAt || now;
    appendHistory(item, { action: 'acknowledged', at: now, actor: actorName || userId, note: 'Reminder acknowledged by its recipient.' });
    acknowledged += 1;
  }
  return acknowledged;
}

module.exports = { processSmartNotifications, acknowledgeSmartNotifications, DEFAULT_ESCALATION_MS };
