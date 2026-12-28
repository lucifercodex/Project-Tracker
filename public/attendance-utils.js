'use strict';

(function initAttendanceUtils(globalScope) {
  const SHIFT_SCHEDULED_MINUTES = {
    Morning: 8 * 60,
    General: 9 * 60 + 30,
    Evening: 8 * 60 + 10,
    Night: 8 * 60
  };

  const SHIFT_SCHEDULED_HOURS = {
    Morning: 8,
    General: 9.5,
    Evening: 8 + 10 / 60,
    Night: 8
  };

  function roundHoursToMinutes(hoursValue) {
    const parsed = Number(hoursValue);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.max(0, Math.round(parsed * 60));
  }

  function formatMinutesHM(totalMinutes) {
    const parsed = Number(totalMinutes);
    const total = Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }

  function formatHoursHM(hoursValue) {
    return formatMinutesHM(roundHoursToMinutes(hoursValue));
  }

  function getScheduledHoursValue(shiftName) {
    return SHIFT_SCHEDULED_HOURS[shiftName] || SHIFT_SCHEDULED_HOURS.General;
  }

  function getScheduledMinutes(entry, forceShiftSchedule = false) {
    if (!forceShiftSchedule) {
      const saved = Number(entry?.scheduledHours);
      if (Number.isFinite(saved) && saved > 0) return roundHoursToMinutes(saved);
    }
    return SHIFT_SCHEDULED_MINUTES[entry?.shift] || SHIFT_SCHEDULED_MINUTES.General;
  }

  function getAttendanceWorkedMinutes(record, nowMs = null) {
    const inMs = Date.parse(record?.punchIn || '');
    const outMs = record?.punchOut ? Date.parse(record.punchOut) : NaN;
    if (Number.isFinite(inMs) && Number.isFinite(outMs)) {
      return Math.max(0, Math.round((outMs - inMs) / 60000));
    }
    if (nowMs !== null && Number.isFinite(Number(nowMs)) && Number.isFinite(inMs) && !record?.punchOut) {
      return Math.max(0, Math.floor((Number(nowMs) - inMs) / 60000));
    }
    return roundHoursToMinutes(record?.workedHours);
  }

  function getAttendanceOvertimeMinutes(record, nowMs = null, options = {}) {
    if (!record) return 0;
    const inMs = Date.parse(record.punchIn || '');
    const outMs = record.punchOut ? Date.parse(record.punchOut) : NaN;
    const scheduledMins = getScheduledMinutes(record, Boolean(options.useShiftSchedule));
    if (Number.isFinite(inMs) && Number.isFinite(outMs)) {
      if (!options.ignoreOvertimeExtension && record.overtimeStartedAt) {
        const otStartMs = Date.parse(record.overtimeStartedAt);
        if (Number.isFinite(otStartMs)) {
          return Math.max(0, Math.round((outMs - otStartMs) / 60000));
        }
      }
      const workedMins = Math.max(0, Math.round((outMs - inMs) / 60000));
      return Math.max(0, workedMins - scheduledMins);
    }
    if (nowMs !== null && Number.isFinite(Number(nowMs)) && Number.isFinite(inMs) && !record.punchOut) {
      const elapsedMins = Math.max(0, Math.floor((Number(nowMs) - inMs) / 60000));
      return Math.max(0, elapsedMins - scheduledMins);
    }
    return roundHoursToMinutes(record.overtimeHours);
  }

  function computeClosedAttendanceFields(record, punchOutIso, options = {}) {
    const nextRecord = { ...record, punchOut: punchOutIso };
    const useShiftSchedule = Boolean(options.useShiftSchedule);
    const scheduled = !useShiftSchedule && Number.isFinite(Number(record?.scheduledHours)) && Number(record.scheduledHours) > 0
      ? Number(record.scheduledHours)
      : getScheduledHoursValue(record?.shift);
    const workedMinutes = getAttendanceWorkedMinutes(nextRecord);
    const scheduledMinutes = getScheduledMinutes(nextRecord, useShiftSchedule);
    const overtimeMinutes = getAttendanceOvertimeMinutes(nextRecord, null, {
      useShiftSchedule,
      ignoreOvertimeExtension: Boolean(options.ignoreOvertimeExtension)
    });
    return {
      punchOut: punchOutIso,
      workedHours: Number((workedMinutes / 60).toFixed(2)),
      scheduledHours: scheduled,
      overtimeHours: Number((overtimeMinutes / 60).toFixed(2)),
      workedMinutes,
      scheduledMinutes,
      overtimeMinutes
    };
  }

  const api = {
    SHIFT_SCHEDULED_MINUTES,
    SHIFT_SCHEDULED_HOURS,
    roundHoursToMinutes,
    formatMinutesHM,
    formatHoursHM,
    getScheduledHoursValue,
    getScheduledMinutes,
    getAttendanceWorkedMinutes,
    getAttendanceOvertimeMinutes,
    computeClosedAttendanceFields
  };

  if (globalScope && typeof globalScope === 'object') {
    globalScope.FiberOpsAttendanceUtils = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
