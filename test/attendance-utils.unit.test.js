'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  SHIFT_SCHEDULED_MINUTES,
  formatMinutesHM,
  formatHoursHM,
  getScheduledMinutes,
  getAttendanceWorkedMinutes,
  getAttendanceOvertimeMinutes,
  computeClosedAttendanceFields
} = require('../public/attendance-utils');

test('shift schedules use exact base-60 minute totals', () => {
  assert.equal(SHIFT_SCHEDULED_MINUTES.Morning, 480);
  assert.equal(SHIFT_SCHEDULED_MINUTES.General, 570);
  assert.equal(SHIFT_SCHEDULED_MINUTES.Evening, 490);
  assert.equal(SHIFT_SCHEDULED_MINUTES.Night, 480);
  assert.equal(formatMinutesHM(SHIFT_SCHEDULED_MINUTES.General), '9h 30m');
  assert.equal(formatMinutesHM(SHIFT_SCHEDULED_MINUTES.Evening), '8h 10m');
});

test('formats user screenshot case (08:58 AM to 06:34 PM on General shift) as 9h 36m worked and 0h 06m overtime', () => {
  const record = {
    id: 'att-case-1',
    shift: 'General',
    punchIn: '2026-12-28T03:28:00.000Z',   // 08:58 IST
    punchOut: '2026-12-28T13:04:00.000Z',  // 18:34 IST
    scheduledHours: 9.5,
    workedHours: 9.6,
    overtimeHours: 0.1
  };
  const workedMins = getAttendanceWorkedMinutes(record);
  const otMins = getAttendanceOvertimeMinutes(record);
  assert.equal(workedMins, 576);
  assert.equal(otMins, 6);
  assert.equal(formatMinutesHM(workedMins), '9h 36m');
  assert.equal(formatMinutesHM(otMins), '0h 06m');
});

test('avoids 1-minute floor truncation loss on decimal fallback values like 10.63 (10h 38m) and 1.35 (1h 21m)', () => {
  assert.equal(formatHoursHM(10.63), '10h 38m');
  assert.equal(formatHoursHM(10.39), '10h 23m');
  assert.equal(formatHoursHM(9.38), '9h 23m');
  assert.equal(formatHoursHM(9.33), '9h 20m');
  assert.equal(formatHoursHM(3.67), '3h 40m');
  assert.equal(formatHoursHM(1.35), '1h 21m');
  assert.equal(formatHoursHM(0), '0h 00m');
});

test('Evening shift (8h 10m) overtime computes exact base-60 minutes', () => {
  const record = {
    shift: 'Evening',
    punchIn: '2026-12-28T08:50:00.000Z',
    punchOut: '2026-12-28T17:05:00.000Z' // 8h 15m elapsed = 495m
  };
  const closed = computeClosedAttendanceFields(record, record.punchOut, { useShiftSchedule: true });
  assert.equal(closed.scheduledMinutes, 490);
  assert.equal(closed.workedMinutes, 495);
  assert.equal(closed.overtimeMinutes, 5);
  assert.equal(formatMinutesHM(closed.workedMinutes), '8h 15m');
  assert.equal(formatMinutesHM(closed.overtimeMinutes), '0h 05m');
});

test('attendance table and correction modal render base-60 Xh XXm counts without workedHours.toFixed(2)', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.equal(app.includes('a.workedHours.toFixed('), false);
  assert.equal(app.includes('a.overtimeHours.toFixed('), false);
  assert.match(app, /id="attendance-correction-preview"/);
  assert.match(app, /formatMinutesHM\(workedMins\)/);
  assert.match(app, /formatMinutesHM\(otMins\)/);
});
