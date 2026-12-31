'use strict';

const ROLES = new Set(['Admin', 'Moderator', 'User']);
const SHIFTS = new Set(['Morning', 'General', 'Evening', 'Night']);
const USER_LOCATIONS = new Set(['Berhampur', 'Bhubaneshwar', 'Balasore', 'Delhi']);
const JOB_STATUSES = new Set(['Not Started', 'Production In Progress', 'QC In Progress', 'Delivery Today', 'In Query', 'Hold By Client', 'Completed', 'Delivered']);
const JOB_PRIORITIES = new Set(['Normal', 'Low', 'Medium', 'High', 'Critical']);
const TASK_STATUSES = new Set(['Not Started', 'In Progress', 'Completed', 'QC Required', 'Have Doubt', 'Need Query Raise']);
const { validateForecastPlans } = require('./forecast-planning');
const { validateEngagementBackup } = require('./engagement');
const { DEFAULT_PROJECT_ID, validateProjectsBackup } = require('./projects');
const text = (v, max = 4000, required = false) => typeof v === 'string' && v.length <= max && (!required || Boolean(v.trim()));
const uniqueBy = (items, key) => new Set(items.map(item => item && item[key])).size === items.length;
const validId = v => text(v, 100, true) && /^[A-Za-z0-9_-]+$/.test(v);
const validDate = v => typeof v === 'string' && Number.isFinite(Date.parse(v));
const validDateOnly = v => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const parsed = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
};

function validateBackupEnvelope(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Backup must be a JSON object.' };
  if (input.format === 'fiberops-backup' || input.format === 'fiberops-safety-backup') {
    if (input.version !== 1) return { error: `Unsupported FiberOps backup version: ${String(input.version)}.` };
    if (!input.data || typeof input.data !== 'object' || Array.isArray(input.data)) return { error: 'Backup data section is missing.' };
    return { data: input.data };
  }
  // Accept an unwrapped pre-envelope workspace export for compatibility.
  if (Array.isArray(input.users) && Array.isArray(input.jobs)) return { data: input };
  return { error: 'Unrecognized FiberOps backup format.' };
}

function validateBackupData(db, currentAdminId) {
  if (!db || typeof db !== 'object' || Array.isArray(db)) return 'Backup workspace data must be an object.';
  for (const key of ['users', 'jobs', 'activityLogs', 'attendanceLogs']) {
    if (!Array.isArray(db[key])) return `Backup is missing the ${key} collection.`;
  }
  const notifications = Array.isArray(db.assignmentNotifications) ? db.assignmentNotifications : [];
  const persistentNotifications = Array.isArray(db.notifications) ? db.notifications : [];
  // Push subscriptions are intentionally excluded from portable backups. They are
  // browser/session-bound credentials and every device must be rebound after restore.
  if (db.pushSubscriptions !== undefined && (!Array.isArray(db.pushSubscriptions) || db.pushSubscriptions.length > 0)) {
    return 'Backup must not contain browser push subscriptions. Rebind devices after restoring the workspace.';
  }
  if (db.shiftReminderSnoozes !== undefined && (!Array.isArray(db.shiftReminderSnoozes) || db.shiftReminderSnoozes.length > 50000)) return 'Backup contains invalid shift reminder snooze records.';
  const forecastError = validateForecastPlans(Array.isArray(db.forecastPlans) ? db.forecastPlans : [], [], 'Admin');
  if (forecastError) return `Backup forecast data is invalid: ${forecastError}`;
  if (db.users.length < 1 || db.users.length > 5000 || db.jobs.length > 10000 || db.activityLogs.length > 500000 || db.attendanceLogs.length > 500000 || notifications.length > 50000 || persistentNotifications.length > 50000) {
    return 'Backup exceeds supported workspace limits.';
  }
  if (!uniqueBy(db.users, 'id') || !uniqueBy(db.users, 'employeeId') || !uniqueBy(db.jobs, 'id') || !uniqueBy(db.activityLogs, 'id') || !uniqueBy(db.attendanceLogs, 'id') || !uniqueBy(notifications, 'id') || !uniqueBy(persistentNotifications, 'id')) {
    return 'Backup contains duplicate user, job, activity, attendance or notification IDs.';
  }

  if (db.userPreferences !== undefined) {
    if (!db.userPreferences || typeof db.userPreferences !== 'object' || Array.isArray(db.userPreferences)) return 'Backup contains invalid user view preferences.';
    const allowedJobColumns = new Set(['project','location','hub','infinium','clli','dueDate','priority','status','progress','team','actions']);
    for (const [userId, preferences] of Object.entries(db.userPreferences)) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(userId) || !preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return 'Backup contains invalid user view preferences.';
      if (preferences.accentTheme !== undefined) {
        const validThemes = new Set([
          'ocean-blue','indigo-royal','violet-pulse','plum-berry','rose-crimson',
          'coral-sunset','amber-gold','emerald-jade','teal-lagoon','cyan-sky',
          'slate-steel','midnight-cobalt','mint-fresh','lime-spark','copper-bronze',
          'graphite-mono','orchid-bloom','ruby-velvet','sapphire-ice','forest-pine'
        ]);
        if (typeof preferences.accentTheme !== 'string' || !validThemes.has(preferences.accentTheme)) {
          return 'Backup contains invalid accent theme preference.';
        }
      }
      if (preferences.companion !== undefined) {
        const comp = preferences.companion;
        if (!comp || typeof comp !== 'object' || Array.isArray(comp)
          || typeof comp.enabled !== 'boolean'
          || !['pin', 'dog', 'cat'].includes(comp.type)
          || !text(comp.name || '', 32, true)
          || (comp.followCursor !== undefined && typeof comp.followCursor !== 'boolean')
          || !Number.isInteger(Number(comp.xp ?? 0)) || Number(comp.xp ?? 0) < 0
          || !Number.isInteger(Number(comp.level ?? 1)) || Number(comp.level ?? 1) < 1) {
          return 'Backup contains invalid companion preferences.';
        }
      }
      if (preferences.profileBanner !== undefined) {
        const banner = preferences.profileBanner;
        const validPresets = new Set([
          'aurora-midnight', 'sunset-horizon', 'emerald-matrix', 'obsidian-mesh',
          'electric-violet', 'golden-dusk', 'cyber-grid', 'ocean-wave'
        ]);
        if (!banner || typeof banner !== 'object' || Array.isArray(banner)) {
          return 'Backup contains invalid profile banner preferences.';
        }
        if (banner.mode === 'accent') {
          // Valid default theme banner
        } else if (banner.mode === 'preset') {
          if (typeof banner.presetId !== 'string' || !validPresets.has(banner.presetId)) {
            return 'Backup contains an invalid profile banner preset.';
          }
        } else if (banner.mode === 'image') {
          if (typeof banner.imageData !== 'string' || !/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(banner.imageData) || banner.imageData.length > 950000) {
            return 'Backup contains an invalid custom profile banner image.';
          }
        } else {
          return 'Backup contains an invalid profile banner mode.';
        }
      }
      const columns = preferences.jobsListColumns;
      if (columns === undefined) continue;
      if (!columns || columns.version !== 1 || !Array.isArray(columns.order) || columns.order.length !== allowedJobColumns.size || new Set(columns.order).size !== allowedJobColumns.size || columns.order.some(id => !allowedJobColumns.has(id)) || !Array.isArray(columns.visible) || columns.visible.length < 2 || new Set(columns.visible).size !== columns.visible.length || columns.visible.some(id => !allowedJobColumns.has(id)) || !columns.visible.includes('project') || !columns.visible.includes('actions') || (columns.updatedAt && !validDate(columns.updatedAt))) return 'Backup contains invalid Jobs & Tasks column preferences.';
    }
  }

  if (db.settings !== undefined) {
    if (!db.settings || typeof db.settings !== 'object' || Array.isArray(db.settings)) return 'Backup contains invalid workspace settings.';
    if (db.settings.maintenanceMode !== undefined && typeof db.settings.maintenanceMode !== 'boolean') return 'Backup contains an invalid maintenance mode flag.';
    if (db.settings.maintenanceUpdatedAt !== undefined && db.settings.maintenanceUpdatedAt !== '' && !validDate(db.settings.maintenanceUpdatedAt)) return 'Backup contains an invalid maintenance mode timestamp.';
    if (db.settings.maintenanceUpdatedBy !== undefined && !text(db.settings.maintenanceUpdatedBy, 100)) return 'Backup contains an invalid maintenance mode actor.';
  }

  const users = new Map();
  const employeeIds = new Set();
  for (const user of db.users) {
    if (!user || !validId(user.id) || !text(user.employeeId, 40, true) || !/^[A-Za-z0-9_-]{3,40}$/.test(user.employeeId) || !text(user.name, 100, true) || !ROLES.has(user.role) || !SHIFTS.has(user.shift)) return 'Backup contains an invalid employee account.';
    if (user.location !== undefined && user.location !== '' && !USER_LOCATIONS.has(user.location)) return 'Backup contains an invalid employee location.';
    if (user.pendingApproval !== undefined && typeof user.pendingApproval !== 'boolean') return 'Backup contains an invalid account approval flag.';
    if (user.boundDeviceIdHash !== undefined && user.boundDeviceIdHash !== '' && !/^[a-f0-9]{64}$/i.test(user.boundDeviceIdHash)) return 'Backup contains an invalid bound device ID hash.';
    if (user.boundDeviceLabel !== undefined && !text(user.boundDeviceLabel, 40)) return 'Backup contains an invalid bound device label.';
    if (user.boundDeviceAt !== undefined && user.boundDeviceAt !== '' && !validDate(user.boundDeviceAt)) return 'Backup contains an invalid bound device timestamp.';
    if (user.totpSecretEnc !== undefined && user.totpSecretEnc !== '' && !text(user.totpSecretEnc, 512)) return 'Backup contains an invalid authenticator secret.';
    if (user.totpPendingSecretEnc !== undefined && user.totpPendingSecretEnc !== '' && !text(user.totpPendingSecretEnc, 512)) return 'Backup contains an invalid pending authenticator secret.';
    if (user.totpLastStep !== undefined && (!Number.isInteger(user.totpLastStep) || user.totpLastStep < -1)) return 'Backup contains an invalid authenticator step counter.';
    if (user.msAuthBoundAt !== undefined && user.msAuthBoundAt !== '' && !validDate(user.msAuthBoundAt)) return 'Backup contains an invalid authenticator binding timestamp.';
    const employeeId = user.employeeId.toLowerCase();
    if (employeeIds.has(employeeId)) return 'Backup contains duplicate employee IDs.';
    employeeIds.add(employeeId);
    if (user.enabled !== undefined && typeof user.enabled !== 'boolean') return 'Backup contains an invalid account enabled flag.';
    const isArgon2 = typeof user.passwordHash === 'string' && /^\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+$/.test(user.passwordHash);
    if (user.passwordHash !== undefined && !isArgon2 && !/^[a-f0-9]{128}$/i.test(user.passwordHash)) return 'Backup contains an invalid password hash.';
    if (user.passwordSalt !== undefined && !(isArgon2 && user.passwordSalt === '') && !/^[a-f0-9]{32}$/i.test(user.passwordSalt)) return 'Backup contains an invalid password salt.';
    if (typeof user.passwordHash !== 'string' || typeof user.passwordSalt !== 'string') return 'Backup contains an account without password credentials.';
    users.set(user.id, user);
  }
  if (db.userPreferences && Object.keys(db.userPreferences).some(userId => !users.has(userId))) return 'Backup contains view preferences for an unavailable employee account.';
  if (Array.isArray(db.shiftReminderSnoozes)) {
    const seenSnoozes = new Set();
    for (const marker of db.shiftReminderSnoozes) {
      const key = marker && `${marker.userId}|${marker.eventKey}`;
      if (!marker || !users.has(marker.userId) || marker.category !== 'punch-out' || !validId(marker.attendanceId) || !SHIFTS.has(marker.shift) || !validDateOnly(marker.shiftDate) || !validDate(marker.snoozeUntil) || (marker.createdAt && !validDate(marker.createdAt)) || !text(marker.eventKey, 240, true) || seenSnoozes.has(key)) return 'Backup contains invalid shift reminder snooze records.';
      seenSnoozes.add(key);
    }
  }
  if (!db.users.some(user => user.role === 'Admin' && user.enabled !== false)) return 'Backup must contain at least one enabled Admin account.';
  if (!db.users.some(user => user.id === currentAdminId && user.role === 'Admin' && user.enabled !== false)) return 'Backup must contain the currently signed-in Admin account.';

  const projectsError = validateProjectsBackup(db.projects);
  if (projectsError) return projectsError;
  const projectNumbers = new Set();
  for (const job of db.jobs) {
    if (!job || !validId(job.id) || !text(job.projectNumber, 100, true) || !JOB_STATUSES.has(job.status) || !JOB_PRIORITIES.has(job.priority === undefined ? 'Normal' : job.priority) || !Array.isArray(job.tasks) || job.tasks.length > 200) return 'Backup contains an invalid job record.';
    const scopeId = job.projectId && validId(job.projectId) ? job.projectId : DEFAULT_PROJECT_ID;
    const project = `${scopeId}::${job.projectNumber.trim().toLowerCase()}`;
    if (projectNumbers.has(project)) return `Backup contains duplicate project number ${job.projectNumber}.`;
    projectNumbers.add(project);
    if (job.archivedAt != null && !validDate(job.archivedAt)) return `Backup contains an invalid archive date for ${job.projectNumber}.`;
    const taskIds = new Set();
    for (const task of job.tasks) {
      if (!task || !validId(task.id) || taskIds.has(task.id) || !text(task.name, 200, true) || !TASK_STATUSES.has(task.status) || !text(task.filePath || '', 4000) || !text(task.note || '', 4000)) return `Backup contains an invalid task in ${job.projectNumber}.`;
      taskIds.add(task.id);
      if (Boolean(task.locked) !== (task.status === 'Completed')) return `Backup contains an inconsistent completion lock in ${job.projectNumber}.`;
      if (task.assignedTo && (!users.has(task.assignedTo) || users.get(task.assignedTo).enabled === false)) return `Backup contains a task assigned to an unavailable user in ${job.projectNumber}.`;
      if (task.dueDate !== undefined && task.dueDate !== '' && !validDateOnly(task.dueDate)) return `Backup contains an invalid task due date in ${job.projectNumber}.`;
      if (task.dependsOn !== undefined && (!Array.isArray(task.dependsOn) || task.dependsOn.length > 48 || new Set(task.dependsOn).size !== task.dependsOn.length || task.dependsOn.some(id => typeof id !== 'string' || id === task.id || !job.tasks.some(candidate => candidate.id === id)))) return `Backup contains an invalid task dependency in ${job.projectNumber}.`;
    }
    const dependencyGraph = new Map(job.tasks.map(task => [task.id, Array.isArray(task.dependsOn) ? task.dependsOn : []]));
    const visiting = new Set(); const visited = new Set();
    const hasDependencyCycle = id => { if (visiting.has(id)) return true; if (visited.has(id)) return false; visiting.add(id); for (const dependency of dependencyGraph.get(id) || []) if (hasDependencyCycle(dependency)) return true; visiting.delete(id); visited.add(id); return false; };
    if ([...dependencyGraph.keys()].some(hasDependencyCycle)) return `Backup contains a circular task dependency in ${job.projectNumber}.`;
  }

  for (const log of db.activityLogs) {
    if (!log || !validId(log.id) || !validDate(log.timestamp) || !text(log.userName, 100, true) || !text(log.action, 120, true) || !text(log.projectNumber || '', 120) || !text(log.taskName || '', 200) || !text(log.note || '', 4000)) return 'Backup contains an invalid activity history record.';
  }
  for (const entry of db.attendanceLogs) {
    if (!entry || !validId(entry.id) || !validId(entry.userId) || !text(entry.userName, 100, true) || !SHIFTS.has(entry.shift) || !validDateOnly(entry.date) || !validDate(entry.punchIn) || (entry.punchOut && (!validDate(entry.punchOut) || Date.parse(entry.punchOut) < Date.parse(entry.punchIn)))) return 'Backup contains an invalid attendance record.';
    // Historical attendance may refer to a user account removed after the entry was recorded.
  }
  if (db.leaveRecords !== undefined) {
    const LEAVE_TYPES = new Set(['PL', 'CO', 'P', 'WFH']);
    if (!Array.isArray(db.leaveRecords) || db.leaveRecords.length > 100000 || !uniqueBy(db.leaveRecords, 'id')) {
      return 'Backup contains invalid leave records.';
    }
    for (const entry of db.leaveRecords) {
      if (!entry || !validId(entry.id) || !validId(entry.userId) || !text(entry.userName || '', 100, true)
        || !validDateOnly(entry.date) || !LEAVE_TYPES.has(entry.type) || !text(entry.note || '', 500)
        || (entry.createdAt && !validDate(entry.createdAt)) || (entry.updatedAt && !validDate(entry.updatedAt))) {
        return 'Backup contains an invalid leave record.';
      }
    }
  }
  const jobIds = new Map(db.jobs.map(job => [job.id, job]));
  for (const notification of notifications) {
    const job = notification && jobIds.get(notification.jobId);
    const task = job && job.tasks.find(item => item.id === notification.taskId);
    if (!notification || !validId(notification.id) || !users.has(notification.userId) || !job || !task || !validDate(notification.assignedAt)) return 'Backup contains an invalid assignment notification.';
    if (!notification.acknowledgedAt && task.assignedTo !== notification.userId) return 'Backup contains an active notification for a task no longer assigned to that employee.';
    if (notification.acknowledgedAt && !validDate(notification.acknowledgedAt)) return 'Backup contains an invalid notification acknowledgement date.';
  }
  for (const notification of persistentNotifications) {
    if (!notification || !validId(notification.id) || !validId(notification.userId) || !['assignment','mention','smart-reminder','shift-reminder','chat','help'].includes(notification.type) || !text(notification.title, 200, true) || !text(notification.message, 1200, true) || !validDate(notification.createdAt) || (notification.readAt !== null && notification.readAt !== undefined && !validDate(notification.readAt))) return 'Backup contains an invalid personal notification record.';
    if (notification.type === 'shift-reminder') {
      const shiftCategories = new Set(['punch-in', 'punch-out']);
      if (!users.has(notification.userId) || !shiftCategories.has(notification.category) || !SHIFTS.has(notification.shift)
        || !validDateOnly(notification.shiftDate) || !validDate(notification.shiftStartAt) || !validDate(notification.shiftEndAt)
        || Date.parse(notification.shiftEndAt) <= Date.parse(notification.shiftStartAt)
        || !text(notification.eventKey, 300, true)
        || (notification.attendanceId !== null && notification.attendanceId !== undefined && !validId(notification.attendanceId))
        || (notification.acknowledgedAt && !validDate(notification.acknowledgedAt))) return 'Backup contains an invalid shift reminder record.';
      if (notification.history !== undefined && (!Array.isArray(notification.history) || notification.history.length > 30)) return 'Backup contains invalid shift reminder history.';
      for (const historyEntry of notification.history || []) {
        if (!historyEntry || !['created','acknowledged','resolved'].includes(historyEntry.action) || !validDate(historyEntry.at) || !text(historyEntry.actor, 100, true) || !text(historyEntry.note || '', 500)) return 'Backup contains invalid shift reminder history.';
      }
    } else if (notification.type === 'smart-reminder') {
      const smartCategories = new Set(['unassigned','approaching','overdue','unresolved-query','escalation']);
      const smartSeverities = new Set(['info','warning','high','critical']);
      if (!validId(notification.jobId) || !users.has(notification.userId) || !smartCategories.has(notification.category) || !smartSeverities.has(notification.severity) || !text(notification.eventKey, 600, true) || !text(notification.projectNumber || '', 120) || !text(notification.taskName || '', 200) || !text(notification.dueDate || '', 10) || (notification.dueDate && !validDateOnly(notification.dueDate)) || (notification.taskId !== null && notification.taskId !== undefined && !validId(notification.taskId)) || (notification.acknowledgedAt && !validDate(notification.acknowledgedAt)) || (notification.escalatedAt && !validDate(notification.escalatedAt)) || (notification.resolvedAt && !validDate(notification.resolvedAt)) || (notification.targetRole !== undefined && !['employee','manager'].includes(notification.targetRole)) || !Number.isInteger(Number(notification.escalationLevel || 0)) || Number(notification.escalationLevel || 0) < 0 || Number(notification.escalationLevel || 0) > 5) return 'Backup contains an invalid smart reminder record.';
      if (notification.history !== undefined && (!Array.isArray(notification.history) || notification.history.length > 30)) return 'Backup contains invalid smart reminder acknowledgement or escalation history.';
      for (const historyEntry of notification.history || []) {
        if (!historyEntry || !['created','acknowledged','escalated','resolved'].includes(historyEntry.action) || !validDate(historyEntry.at) || !text(historyEntry.actor, 100, true) || !text(historyEntry.note || '', 500)) return 'Backup contains invalid smart reminder acknowledgement or escalation history.';
      }
      if (notification.escalationHistory !== undefined && (!Array.isArray(notification.escalationHistory) || notification.escalationHistory.length > 10 || notification.escalationHistory.some(entry => !entry || !validDate(entry.at) || !Number.isInteger(entry.level) || !text(entry.target, 100, true)))) return 'Backup contains invalid smart reminder escalation history.';
      if (notification.sourceNotificationId !== undefined && !validId(notification.sourceNotificationId)) return 'Backup contains an invalid smart reminder escalation reference.';
    } else if (notification.type === 'chat' || notification.chatChannelId) {
      if (!users.has(notification.userId) || (notification.chatChannelId !== undefined && !text(notification.chatChannelId, 240, true))) {
        return 'Backup contains an invalid chat notification record.';
      }
    } else if (notification.type === 'help' || notification.helpPostId) {
      if (!users.has(notification.userId) || (notification.helpPostId !== undefined && !validId(notification.helpPostId))) {
        return 'Backup contains an invalid help notification record.';
      }
    } else {
      const notificationJob = jobIds.get(notification.jobId);
      const task = notificationJob && notificationJob.tasks.find(item => item.id === notification.taskId);
      if (!validId(notification.jobId) || !notificationJob || !validId(notification.taskId) || !task) return 'Backup contains an invalid personal notification record.';
    }
  }
  if (db.helpPosts !== undefined) {
    if (!Array.isArray(db.helpPosts) || db.helpPosts.length > 5000 || !uniqueBy(db.helpPosts, 'id')) {
      return 'Backup contains invalid Help Community posts.';
    }
    for (const post of db.helpPosts) {
      if (!post || !validId(post.id) || !text(post.title, 200, true) || !text(post.body || '', 5000) || (post.status !== 'open' && post.status !== 'solved')) {
        return 'Backup contains an invalid Help Community post.';
      }
    }
  }
  const engagementError = validateEngagementBackup(db.teamEngagement);
  if (engagementError) return engagementError;
  return null;
}

module.exports = { validateBackupEnvelope, validateBackupData };
