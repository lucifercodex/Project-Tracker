'use strict';

const { randomUUID } = require('node:crypto');

const SHIFT_WINDOWS = Object.freeze({
  Morning: { start: '06:30', end: '14:30' },
  General: { start: '09:30', end: '19:00' },
  Evening: { start: '14:20', end: '22:30' },
  Night: { start: '22:30', end: '06:30' }
});

function dateKeyInZone(value, timeZone = 'Asia/Kolkata') {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function addDateDays(dateKey, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return '';
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function zonedWallTimeToUtc(dateKey, time, timeZone = 'Asia/Kolkata') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = target;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(guess));
    const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const represented = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour), Number(map.minute), Number(map.second), 0);
    const adjustment = target - represented;
    guess += adjustment;
    if (adjustment === 0) break;
  }
  return new Date(guess);
}

function shiftWindow(dateKey, shiftName, timeZone = 'Asia/Kolkata') {
  const shift = SHIFT_WINDOWS[shiftName] || SHIFT_WINDOWS.General;
  const start = zonedWallTimeToUtc(dateKey, shift.start, timeZone);
  let end = zonedWallTimeToUtc(dateKey, shift.end, timeZone);
  if (!start || !end) return null;
  if (end <= start) end = zonedWallTimeToUtc(addDateDays(dateKey, 1), shift.end, timeZone);
  if (!end || end <= start) return null;
  return { start, end };
}

function appendShiftReminder(db, user, details, nowIso, createId) {
  const eventKey = details.eventKey;
  const exists = db.notifications.some(item => item && item.type === 'shift-reminder' && item.userId === user.id && item.eventKey === eventKey);
  if (exists) return false;
  const snooze = (Array.isArray(db.shiftReminderSnoozes) ? db.shiftReminderSnoozes : []).find(item => item && item.userId === user.id && item.eventKey === eventKey);
  db.notifications.unshift({
    id: createId(), userId: user.id, type: 'shift-reminder',
    category: details.category,
    severity: details.category === 'punch-out' ? 'warning' : 'info',
    title: details.category === 'punch-in' ? 'Punch In reminder' : 'Punch Out reminder',
    message: details.category === 'punch-in'
      ? `Your ${details.shift} shift has started. Please Punch In to record your attendance.`
      : `Your ${details.shift} shift has ended. Please Punch Out or extend your shift to record overtime.`,
    shift: details.shift,
    shiftDate: details.shiftDate,
    attendanceId: details.attendanceId || null,
    shiftStartAt: details.window.start.toISOString(),
    shiftEndAt: details.window.end.toISOString(),
    createdAt: nowIso,
    snoozeUntil: snooze && snooze.snoozeUntil || null,
    readAt: null,
    acknowledgedAt: null,
    eventKey,
    history: [{ action: 'created', at: nowIso, actor: 'System', note: `Automatic ${details.category} shift reminder generated.` }]
  });
  return true;
}

function isShiftReminderStillRelevant(notification, db, nowValue = Date.now()) {
  if (!notification || notification.type !== 'shift-reminder') return true;
  const now = nowValue instanceof Date ? nowValue.getTime() : Number(nowValue);
  if (!Number.isFinite(now)) return false;
  const attendance = Array.isArray(db && db.attendanceLogs) ? db.attendanceLogs : [];
  const startAt = Date.parse(notification.shiftStartAt || '');
  const endAt = Date.parse(notification.shiftEndAt || '');
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) return false;
  if (notification.category === 'punch-in') {
    const alreadyPunched = attendance.some(entry => entry && entry.userId === notification.userId
      && entry.date === notification.shiftDate && entry.shift === notification.shift && entry.punchIn);
    return !alreadyPunched && now >= startAt && now < endAt;
  }
  if (notification.category === 'punch-out') {
    const entry = attendance.find(item => item && item.id === notification.attendanceId && item.userId === notification.userId);
    return Boolean(entry && !entry.punchOut && !entry.overtimeStartedAt && now >= endAt);
  }
  return false;
}

function resolveObsoleteShiftReminders(db, nowIso) {
  let resolved = 0;
  for (const item of db.notifications) {
    if (!item || item.type !== 'shift-reminder' || item.resolvedAt || item.readAt) continue;
    if (isShiftReminderStillRelevant(item, db, Date.parse(nowIso))) continue;
    item.resolvedAt = nowIso;
    item.readAt = item.readAt || nowIso;
    if (!Array.isArray(item.history)) item.history = [];
    item.history.push({ action: 'resolved', at: nowIso, actor: 'System', note: 'Attendance status changed or the reminder window ended; push delivery stopped.' });
    if (item.history.length > 50) item.history = item.history.slice(-50);
    resolved += 1;
  }
  return resolved;
}

function processShiftPushReminders(db, options = {}) {
  if (!db || typeof db !== 'object') throw new TypeError('A database state object is required.');
  if (!Array.isArray(db.users)) db.users = [];
  if (!Array.isArray(db.attendanceLogs)) db.attendanceLogs = [];
  if (!Array.isArray(db.notifications)) db.notifications = [];
  if (!Array.isArray(db.shiftReminderSnoozes)) db.shiftReminderSnoozes = [];
  const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  if (!Number.isFinite(now.getTime())) throw new TypeError('A valid current time is required.');
  const nowIso = now.toISOString();
  const timeZone = options.timeZone || 'Asia/Kolkata';
  const today = dateKeyInZone(now, timeZone);
  const priorDay = addDateDays(today, -1);
  const createId = options.createId || (() => `shf-${randomUUID()}`);
  let created = 0;
  const resolved = resolveObsoleteShiftReminders(db, nowIso);
  const beforeSnoozes = db.shiftReminderSnoozes.length;
  const enabledUsers = new Set(db.users.filter(user => user && user.enabled !== false).map(user => user.id));
  db.shiftReminderSnoozes = db.shiftReminderSnoozes.filter(marker => {
    const entry = marker && db.attendanceLogs.find(item => item && item.id === marker.attendanceId && item.userId === marker.userId);
    return Boolean(marker && enabledUsers.has(marker.userId) && entry && !entry.punchOut && !entry.overtimeStartedAt);
  });
  const prunedSnoozes = beforeSnoozes - db.shiftReminderSnoozes.length;

  for (const user of db.users.filter(item => item && item.enabled !== false && SHIFT_WINDOWS[item.shift])) {
    const openAttendance = db.attendanceLogs.find(entry => entry && entry.userId === user.id && !entry.punchOut);
    if (openAttendance) {
      const window = shiftWindow(openAttendance.date, openAttendance.shift || user.shift, timeZone);
      if (window && !openAttendance.overtimeStartedAt && now >= window.end) {
        const eventKey = `shift-punch-out:${openAttendance.id}:${window.end.toISOString()}`;
        if (appendShiftReminder(db, user, {
          category: 'punch-out', shift: openAttendance.shift || user.shift,
          shiftDate: openAttendance.date, attendanceId: openAttendance.id, window, eventKey
        }, nowIso, createId)) created += 1;
      }
      continue;
    }

    // Check today and the previous date so an overnight Night shift can still
    // generate its Punch In reminder after midnight before the shift ends.
    for (const shiftDate of [today, priorDay]) {
      const window = shiftWindow(shiftDate, user.shift, timeZone);
      if (!window || now < window.start || now >= window.end) continue;
      const alreadyPunchedForShift = db.attendanceLogs.some(entry => entry && entry.userId === user.id && entry.shift === user.shift && entry.date === shiftDate);
      if (alreadyPunchedForShift) break;
      const eventKey = `shift-punch-in:${user.id}:${shiftDate}:${user.shift}`;
      if (appendShiftReminder(db, user, {
        category: 'punch-in', shift: user.shift, shiftDate, attendanceId: null, window, eventKey
      }, nowIso, createId)) created += 1;
      break;
    }
  }

  if (db.notifications.length > 50000) db.notifications.length = 50000;
  return { created, resolved, prunedSnoozes, changed: created > 0 || resolved > 0 || prunedSnoozes > 0, today };
}

module.exports = {
  SHIFT_WINDOWS,
  dateKeyInZone,
  addDateDays,
  zonedWallTimeToUtc,
  shiftWindow,
  isShiftReminderStillRelevant,
  resolveObsoleteShiftReminders,
  processShiftPushReminders
};
