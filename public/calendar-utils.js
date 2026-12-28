'use strict';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function validDateKey(key) {
  if (typeof key !== 'string' || !DATE_KEY.test(key)) return false;
  const date = new Date(`${key}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key;
}

function addDays(key, amount) {
  const date = new Date(`${key}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/**
 * Split each Monday-Sunday weekly target into seven integer daily allocations.
 * Remainders are assigned from Monday onward, so the daily values always add
 * up exactly to the saved weekly target. Holiday dates remain eligible because
 * the team may choose to work on those days.
 */
function splitWeeklyTargetByDay(monthKey, weeklyTargets = []) {
  const daily = Object.create(null);
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''));
  if (!monthMatch || Number(monthMatch[2]) < 1 || Number(monthMatch[2]) > 12 || !Array.isArray(weeklyTargets)) return daily;

  for (const week of weeklyTargets) {
    if (!week || !validDateKey(week.weekStart)) continue;
    const weekDate = new Date(`${week.weekStart}T00:00:00.000Z`);
    if (weekDate.getUTCDay() !== 1) continue;
    const total = Number(week.targetCount);
    if (!Number.isSafeInteger(total) || total < 0 || total > 10000) continue;

    // A month plan applies the weekly target to the dates from that week which
    // are actually inside the selected month. This keeps the daily labels in
    // the monthly calendar adding back to that month's weekly target, including
    // the first/last partial weeks. Holidays remain eligible for work.
    const inMonthDays = [];
    for (let day = 0; day < 7; day++) {
      const key = addDays(week.weekStart, day);
      if (key.slice(0, 7) === monthKey) inMonthDays.push(key);
    }
    if (!inMonthDays.length) continue;
    const base = Math.floor(total / inMonthDays.length);
    const remainder = total % inMonthDays.length;
    inMonthDays.forEach((key, index) => { daily[key] = base + (index < remainder ? 1 : 0); });
  }
  return daily;
}

/** Returns a label for recurring calendar holidays; null means a normal day. */
function calendarHolidayLabel(dateKey) {
  if (!validDateKey(dateKey)) return null;
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  const weekday = date.getUTCDay();
  if (weekday === 0) return 'Sunday';
  if (weekday !== 6) return null;
  const occurrence = Math.floor((date.getUTCDate() - 1) / 7) + 1;
  if (occurrence === 1) return '1st Saturday';
  if (occurrence === 3) return '3rd Saturday';
  return null;
}


/**
 * Return one current delivery event per job, only when the job's present
 * job-level status is explicitly Delivered. A historical Delivered transition
 * must stop contributing to live delivery totals as soon as the job is reopened
 * or moved to another status. Activity history itself remains untouched.
 */
function currentDeliveredJobLogs(logs = [], jobs = []) {
  if (!Array.isArray(logs) || !Array.isArray(jobs)) return [];
  const jobsByProject = new Map();
  const jobsByProjectAndNumber = new Map();
  for (const job of jobs) {
    const key = String(job?.projectNumber || '').trim().toLocaleLowerCase();
    if (!key) continue;
    const pid = String(job?.projectId || '').trim();
    if (pid) jobsByProjectAndNumber.set(`${pid}::${key}`, job);
    if (!jobsByProject.has(key)) jobsByProject.set(key, job);
  }

  const latestByJob = new Map();
  for (const log of logs) {
    if (!log || log.action !== 'Job Status Updated' || log.newStatus !== 'Delivered' || (log.taskName && log.taskName !== 'Job Level')) continue;
    const key = String(log.projectNumber || '').trim().toLocaleLowerCase();
    const logPid = String(log.projectId || '').trim();
    const job = (logPid && jobsByProjectAndNumber.get(`${logPid}::${key}`)) || jobsByProject.get(key);
    if (!job || job.status !== 'Delivered') continue;
    if (logPid && job.projectId && logPid !== String(job.projectId).trim()) continue;
    const timestamp = Date.parse(log.timestamp || '');
    if (!Number.isFinite(timestamp)) continue;
    const jobKey = String(job.id || key);
    const previous = latestByJob.get(jobKey);
    if (!previous || timestamp > previous.timestamp) latestByJob.set(jobKey, { log, timestamp });
  }

  return [...latestByJob.values()]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(item => item.log);
}

const api = { splitWeeklyTargetByDay, calendarHolidayLabel, validDateKey, addDays, currentDeliveredJobLogs };
if (typeof window !== 'undefined') window.FiberOpsCalendarUtils = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
