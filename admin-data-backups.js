'use strict';

const TYPES = Object.freeze({
  projects: {
    format: 'fiberops-project-data-backup',
    collections: ['jobs', 'forecastPlans', 'assignmentNotifications', 'notifications', 'activityLogs']
  },
  users: {
    format: 'fiberops-user-data-backup',
    collections: ['users', 'attendanceLogs']
  }
});

function createTypedDataBackup(type, db, exportedAt = new Date().toISOString()) {
  const definition = TYPES[type];
  if (!definition) throw new Error('Unknown FiberOps data backup type.');
  const data = {};
  for (const collection of definition.collections) {
    data[collection] = Array.isArray(db[collection]) ? db[collection] : [];
  }
  if (type === 'users') data.userPreferences = db.userPreferences && typeof db.userPreferences === 'object' && !Array.isArray(db.userPreferences) ? db.userPreferences : {};
  return { format: definition.format, version: 1, dataType: type, exportedAt, data };
}

function validateTypedDataBackup(input, expectedType) {
  const definition = TYPES[expectedType];
  if (!definition) return { error: 'Unknown FiberOps data backup type.' };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Backup must be a JSON object.' };

  let source = input;
  // A full workspace backup or server-generated safety copy can be selected
  // in either typed Restore control. Only the matching collections are used.
  // This makes the automatic pre-clean/pre-restore safety snapshot recoverable
  // without adding a fourth button to either Admin data section.
  if (input.format === 'fiberops-backup' || input.format === 'fiberops-safety-backup') {
    if (input.version !== 1 || !input.data || typeof input.data !== 'object' || Array.isArray(input.data)) {
      return { error: 'The full-workspace backup or safety copy is malformed or unsupported.' };
    }
    source = input.data;
  } else if (input.format !== definition.format || input.dataType !== expectedType || input.version !== 1) {
    return { error: `This file is not a supported ${expectedType === 'projects' ? 'Project Data' : 'User Data'} backup.` };
  } else {
    source = input.data;
    if (!source || typeof source !== 'object' || Array.isArray(source)) return { error: 'Backup data section is missing.' };
    const allowed = new Set([...definition.collections, ...(expectedType === 'users' ? ['userPreferences'] : [])]);
    if (Object.keys(source).some(key => !allowed.has(key))) return { error: 'Backup contains collections not allowed for this data type.' };
  }

  const data = {};
  for (const collection of definition.collections) {
    const fallback = (expectedType === 'projects' && ['forecastPlans', 'assignmentNotifications', 'notifications'].includes(collection)) ? [] : undefined;
    const value = source[collection] === undefined ? fallback : source[collection];
    if (!Array.isArray(value)) return { error: `Backup is missing the ${collection} collection.` };
    data[collection] = value;
  }
  if (expectedType === 'users') {
    const preferences = source.userPreferences === undefined ? {} : source.userPreferences;
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return { error: 'User backup contains invalid account preferences.' };
    const allowedColumns = new Set(['project','location','hub','infinium','clli','dueDate','priority','status','progress','team','actions']);
    for (const [userId, settings] of Object.entries(preferences)) {
      const columns = settings && settings.jobsListColumns;
      const invalidColumns = columns !== undefined && (
        !columns || columns.version !== 1 || !Array.isArray(columns.order) ||
        columns.order.length !== allowedColumns.size || new Set(columns.order).size !== allowedColumns.size ||
        columns.order.some(id => !allowedColumns.has(id)) || !Array.isArray(columns.visible) ||
        columns.visible.length < 2 || new Set(columns.visible).size !== columns.visible.length ||
        columns.visible.some(id => !allowedColumns.has(id)) || !columns.visible.includes('project') ||
        !columns.visible.includes('actions')
      );
      if (!userId || !settings || typeof settings !== 'object' || Array.isArray(settings) || invalidColumns) return { error: 'User backup contains invalid Jobs & Tasks column preferences.' };
    }
    data.userPreferences = preferences;
  }
  if (expectedType === 'projects' && (data.jobs.length > 10000 || data.activityLogs.length > 500000 || data.assignmentNotifications.length > 50000 || data.notifications.length > 50000)) {
    return { error: 'Project backup exceeds supported limits.' };
  }
  if (expectedType === 'users' && (data.users.length < 1 || data.users.length > 5000 || data.attendanceLogs.length > 500000)) {
    return { error: 'User backup exceeds supported limits.' };
  }
  return { data };
}

module.exports = { TYPES, createTypedDataBackup, validateTypedDataBackup };
