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

/** Returns non-completed jobs whose valid due date falls in the selected month. */
function ongoingJobsDueInMonth(jobs = [], monthKey) {
  if (!Array.isArray(jobs) || !/^\d{4}-\d{2}$/.test(String(monthKey || ''))) return [];
  return jobs.filter(job => job && job.status !== 'Completed' && validDateKey(job.dueDate) && job.dueDate.slice(0, 7) === monthKey)
    .slice()
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || String(a.projectNumber || '').localeCompare(String(b.projectNumber || '')));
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

const api = { splitWeeklyTargetByDay, calendarHolidayLabel, validDateKey, addDays, ongoingJobsDueInMonth };
if (typeof window !== 'undefined') window.FiberOpsCalendarUtils = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
