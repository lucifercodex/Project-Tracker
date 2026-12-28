'use strict';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_ONLY = /^\d{4}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const PLAN_FIELDS = new Set(['month', 'monthlyTarget', 'weeklyTargets', 'plannedJobs', 'projectTargets', 'updatedAt', 'updatedBy']);
const WEEK_FIELDS = new Set(['weekStart', 'targetCount']);
const JOB_FIELDS = new Set(['id', 'title', 'projectNumber', 'plannedDate', 'notes']);
const { currentDeliveredJobLogs } = require('./public/calendar-utils');
const { same } = require('./activity-history');

function validDateOnly(value) {
  if (typeof value !== 'string' || !DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validMonth(value) {
  if (typeof value !== 'string' || !MONTH_ONLY.test(value)) return false;
  const [year, month] = value.split('-').map(Number);
  return year >= 2000 && year <= 2200 && month >= 1 && month <= 12;
}

function isMonday(value) {
  return validDateOnly(value) && new Date(`${value}T00:00:00.000Z`).getUTCDay() === 1;
}

function validateForecastPlans(plans, previousPlans = [], role = 'User') {
  if (!Array.isArray(plans) || plans.length > 120) return 'Forecast plans must be an array with no more than 120 monthly plans.';
  if (!['Admin', 'Moderator'].includes(role) && !same(plans, previousPlans || [])) {
    return 'Only Admin or Moderator can create or change forecast plans.';
  }
  if (!['Admin', 'Moderator'].includes(role)) return null;

  const months = new Set();
  const planJobIds = new Set();
  for (const plan of plans) {
    if (!plan || typeof plan !== 'object' || Array.isArray(plan) || Object.keys(plan).some(key => !PLAN_FIELDS.has(key))) return 'A forecast plan contains unsupported fields.';
    if (!validMonth(plan.month) || months.has(plan.month)) return 'Forecast months must be valid and unique.';
    months.add(plan.month);
    if (!Number.isInteger(plan.monthlyTarget) || plan.monthlyTarget < 0 || plan.monthlyTarget > 50000) return `Invalid monthly target for ${plan.month}.`;
    if (!Array.isArray(plan.weeklyTargets) || plan.weeklyTargets.length > 6) return `Invalid weekly targets for ${plan.month}.`;
    const weekStarts = new Set();
    for (const week of plan.weeklyTargets) {
      if (!week || typeof week !== 'object' || Array.isArray(week) || Object.keys(week).some(key => !WEEK_FIELDS.has(key))) return 'A weekly target contains unsupported fields.';
      if (!isMonday(week.weekStart) || weekStarts.has(week.weekStart)) return `Weekly targets for ${plan.month} must use unique Monday start dates.`;
      if (!Number.isInteger(week.targetCount) || week.targetCount < 0 || week.targetCount > 10000) return `Invalid weekly target for ${week.weekStart}.`;
      weekStarts.add(week.weekStart);
    }
    if (!Array.isArray(plan.plannedJobs) || plan.plannedJobs.length > 2000) return `Invalid planned jobs for ${plan.month}.`;
    for (const job of plan.plannedJobs) {
      if (!job || typeof job !== 'object' || Array.isArray(job) || Object.keys(job).some(key => !JOB_FIELDS.has(key))) return 'A planned job contains unsupported fields.';
      if (typeof job.id !== 'string' || !ID.test(job.id) || planJobIds.has(job.id)) return 'Planned job IDs must be valid and unique.';
      planJobIds.add(job.id);
      if (typeof job.title !== 'string' || !job.title.trim() || job.title.length > 160) return 'Each planned job needs a title of 1–160 characters.';
      if (typeof (job.projectNumber || '') !== 'string' || (job.projectNumber || '').length > 100) return 'Invalid planned project number.';
      if (!validDateOnly(job.plannedDate) || job.plannedDate.slice(0, 7) !== plan.month) return `Planned jobs must have a date inside ${plan.month}.`;
      if (typeof (job.notes || '') !== 'string' || (job.notes || '').length > 2000) return 'Planned job notes cannot exceed 2,000 characters.';
    }
    if (plan.projectTargets !== undefined) {
      if (!plan.projectTargets || typeof plan.projectTargets !== 'object' || Array.isArray(plan.projectTargets)) {
        return `Invalid per-project targets for ${plan.month}.`;
      }
      const entries = Object.entries(plan.projectTargets);
      if (entries.length > 200) return `Too many per-project targets for ${plan.month}.`;
      for (const [pid, count] of entries) {
        if (!ID.test(pid) || !Number.isInteger(count) || count < 0 || count > 50000) {
          return `Invalid per-project target for ${pid} in ${plan.month}.`;
        }
      }
    }
    if (plan.updatedAt !== undefined && (typeof plan.updatedAt !== 'string' || !Number.isFinite(Date.parse(plan.updatedAt)))) return 'Invalid forecast update timestamp.';
    if (plan.updatedBy !== undefined && (typeof plan.updatedBy !== 'string' || plan.updatedBy.length > 100)) return 'Invalid forecast editor.';
  }
  return null;
}

function deliveryEventsFromLogs(logs = [], currentJobs = []) {
  return currentDeliveredJobLogs(logs, currentJobs)
    .map(log => {
      const match = String(log.note || '').match(/Due date at delivery:\s*(\d{4}-\d{2}-\d{2}|Unscheduled)/i);
      return {
        id: log.id,
        timestamp: log.timestamp,
        projectNumber: log.projectNumber,
        employee: log.userName || '',
        dueDateAtDelivery: match ? (match[1] === 'Unscheduled' ? '' : match[1]) : '',
        oldStatus: log.oldStatus || '',
        newStatus: 'Delivered'
      };
    });
}

module.exports = { validateForecastPlans, deliveryEventsFromLogs, validDateOnly, validMonth, isMonday };
