'use strict';

const { randomUUID } = require('node:crypto');

function taskIndex(jobs) {
  const index = new Map();
  for (const job of Array.isArray(jobs) ? jobs : []) {
    for (const task of Array.isArray(job.tasks) ? job.tasks : []) {
      index.set(`${job.id}:${task.id}`, { job, task });
    }
  }
  return index;
}

function createAssignmentNotifications(previousJobs, nextJobs, actor, options = {}) {
  const previous = taskIndex(previousJobs);
  const now = options.now || new Date().toISOString();
  const createId = options.createId || (() => `asn-${randomUUID()}`);
  const notifications = [];

  for (const job of Array.isArray(nextJobs) ? nextJobs : []) {
    for (const task of Array.isArray(job.tasks) ? job.tasks : []) {
      const before = previous.get(`${job.id}:${task.id}`);
      const oldAssignee = before?.task?.assignedTo || '';
      const newAssignee = task.assignedTo || '';
      if (!newAssignee || newAssignee === oldAssignee || newAssignee === actor.id || task.status === 'Completed') continue;
      notifications.push({
        id: createId(), userId: newAssignee, jobId: job.id, taskId: task.id,
        projectNumber: job.projectNumber, taskName: task.name, taskStatus: task.status,
        dueDate: job.dueDate || '', assignedById: actor.id, assignedByName: actor.name,
        assignedAt: now, acknowledgedAt: null, source: 'assignment'
      });
    }
  }
  return notifications;
}

function backfillExistingAssignments(db, userId, options = {}) {
  if (!Array.isArray(db.assignmentNotifications)) db.assignmentNotifications = [];
  const now = options.now || new Date().toISOString();
  const createId = options.createId || (() => `asn-${randomUUID()}`);
  const existing = new Set(db.assignmentNotifications
    .filter(item => item.userId === userId)
    .map(item => `${item.jobId}:${item.taskId}`));
  const created = [];

  for (const job of Array.isArray(db.jobs) ? db.jobs : []) {
    for (const task of Array.isArray(job.tasks) ? job.tasks : []) {
      const key = `${job.id}:${task.id}`;
      if (task.assignedTo !== userId || task.status === 'Completed' || existing.has(key)) continue;
      const wasSelfClaimed = (Array.isArray(db.activityLogs) ? db.activityLogs : []).some(log =>
        log.action === 'Task Auto-Assigned' && log.projectNumber === job.projectNumber
        && log.taskName === task.name
      );
      if (wasSelfClaimed) continue;
      const notification = {
        id: createId(), userId, jobId: job.id, taskId: task.id,
        projectNumber: job.projectNumber, taskName: task.name, taskStatus: task.status,
        dueDate: job.dueDate || '', assignedById: '', assignedByName: 'Existing assignment',
        assignedAt: task.updatedAt || job.createdAt || now, acknowledgedAt: null,
        source: 'existing'
      };
      db.assignmentNotifications.unshift(notification);
      created.push(notification);
      existing.add(key);
    }
  }
  return created;
}

function pendingAssignmentNotifications(db, userId) {
  return (Array.isArray(db.assignmentNotifications) ? db.assignmentNotifications : [])
    .filter(item => item.userId === userId && !item.acknowledgedAt)
    .sort((a, b) => String(b.assignedAt).localeCompare(String(a.assignedAt)));
}

function acknowledgeAssignmentNotifications(db, userId, ids, now = new Date().toISOString()) {
  const requested = new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
  let count = 0;
  for (const item of Array.isArray(db.assignmentNotifications) ? db.assignmentNotifications : []) {
    if (item.userId === userId && !item.acknowledgedAt && (!requested.size || requested.has(item.id))) {
      item.acknowledgedAt = now;
      count += 1;
    }
  }
  return count;
}

module.exports = {
  createAssignmentNotifications,
  backfillExistingAssignments,
  pendingAssignmentNotifications,
  acknowledgeAssignmentNotifications
};
