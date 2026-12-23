'use strict';

function attendanceForViewer(attendanceLogs, viewer) {
  const logs = Array.isArray(attendanceLogs) ? attendanceLogs : [];
  if (viewer && (viewer.role === 'Admin' || viewer.role === 'Moderator')) return logs;
  if (!viewer || !viewer.id) return [];
  return logs.filter(entry => entry.userId === viewer.id);
}

function activityLogsForViewer(activityLogs, viewer) {
  const logs = Array.isArray(activityLogs) ? activityLogs : [];
  if (viewer && (viewer.role === 'Admin' || viewer.role === 'Moderator')) return logs;
  if (!viewer || !viewer.id) return [];
  // Attendance events can reveal an employee's working pattern. Team-wide
  // attendance visibility belongs to managers, so keep these entries out of
  // regular employee activity feeds as well as the attendance collection.
  const privateAttendanceActions = new Set(['Punch In', 'Punch Out', 'Attendance Corrected', 'Leave Marked', 'Leave Removed']);
  return logs.filter(log => !privateAttendanceActions.has(log && log.action));
}

function mergeAttendanceForEmployee(serverLogs, submittedLogs, actor) {
  if (!actor || actor.role !== 'User') return { logs: submittedLogs, error: null };
  if (!Array.isArray(submittedLogs)) return { logs: null, error: 'Invalid attendance state.' };
  if (submittedLogs.some(entry => entry && entry.userId !== actor.id)) {
    return { logs: null, error: 'Employees may submit only their own attendance records.' };
  }
  return {
    logs: [
      ...(Array.isArray(serverLogs) ? serverLogs : []).filter(entry => entry.userId !== actor.id),
      ...submittedLogs
    ],
    error: null
  };
}

const TEAM_VISIBLE_LEAVE_TYPES = new Set(['PL', 'CO']);

function leavesForViewer(leaveRecords, viewer) {
  const records = Array.isArray(leaveRecords) ? leaveRecords : [];
  if (viewer && (viewer.role === 'Admin' || viewer.role === 'Moderator')) return records;
  if (!viewer || !viewer.id) return [];
  const visible = [];
  for (const entry of records) {
    if (!entry) continue;
    if (entry.userId === viewer.id) {
      visible.push(entry);
    } else if (TEAM_VISIBLE_LEAVE_TYPES.has(entry.type)) {
      visible.push({
        id: entry.id,
        userId: entry.userId,
        userName: entry.userName,
        date: entry.date,
        type: entry.type,
        note: '',
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt
      });
    }
  }
  return visible;
}

module.exports = { attendanceForViewer, leavesForViewer, activityLogsForViewer, mergeAttendanceForEmployee };
