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

function leavesForViewer(leaveRecords, viewer) {
  const records = Array.isArray(leaveRecords) ? leaveRecords : [];
  if (viewer && (viewer.role === 'Admin' || viewer.role === 'Moderator')) return records;
  if (!viewer || !viewer.id) return [];
  return records.filter(entry => entry && entry.userId === viewer.id);
}

const GLOBAL_ACTIVITY_PROJECT_LABELS = new Set(['Attendance', 'Admin', 'Users', 'Shifts', 'Security', 'System', 'Guidelines']);
const GLOBAL_ACTIVITY_ACTIONS = new Set([
  'Punch In', 'Punch Out', 'Shift Extended for Overtime', 'Attendance Corrected', 'Leave Marked', 'Leave Removed',
  'User Created', 'User Removed', 'User Role Updated', 'User Signup Requested', 'Shift Assigned', 'Profile Avatar Updated',
  'Password Reset', 'Password Reset (Authenticator)', 'Bound Device Reset', 'Authenticator Connected', 'Authenticator Disconnected',
  'Maintenance Mode Enabled', 'Maintenance Mode Disabled',
  'Guideline Added', 'Guideline Updated', 'Guideline Deleted', 'Guidelines Restored', 'Guidelines Database Cleaned',
  'Project Data Restored', 'User Data Restored', 'Project Data Cleanup', 'User Data Cleanup'
]);

function filterActivityLogsForProject(activityLogs, jobs, activeProjectId, defaultProjectId = 'proj-ziply-permit', options = {}) {
  const logs = Array.isArray(activityLogs) ? activityLogs : [];
  const targetProjectId = typeof activeProjectId === 'string' && activeProjectId.trim() ? activeProjectId.trim() : defaultProjectId;
  const includeGlobal = options.includeGlobal !== false;
  const allJobs = Array.isArray(jobs) ? jobs : [];
  const jobProjectById = new Map();
  const jobProjectsByNumber = new Map();
  for (const job of allJobs) {
    if (!job) continue;
    const pid = typeof job.projectId === 'string' && job.projectId.trim() ? job.projectId.trim() : defaultProjectId;
    if (job.id) jobProjectById.set(String(job.id), pid);
    const pnKey = String(job.projectNumber || '').trim().toLocaleLowerCase();
    if (pnKey) {
      if (!jobProjectsByNumber.has(pnKey)) jobProjectsByNumber.set(pnKey, new Set());
      jobProjectsByNumber.get(pnKey).add(pid);
    }
  }
  return logs.filter(log => {
    if (!log) return false;
    const logPid = typeof log.projectId === 'string' ? log.projectId.trim() : '';
    if (logPid) return logPid === targetProjectId;
    const action = String(log.action || '');
    const pn = String(log.projectNumber || '').trim();
    const isGlobal = GLOBAL_ACTIVITY_ACTIONS.has(action) || GLOBAL_ACTIVITY_PROJECT_LABELS.has(pn);
    if (isGlobal) return includeGlobal;
    if (log.jobId && jobProjectById.has(String(log.jobId))) {
      return jobProjectById.get(String(log.jobId)) === targetProjectId;
    }
    const pnKey = pn.toLocaleLowerCase();
    if (pnKey && jobProjectsByNumber.has(pnKey)) {
      const pids = jobProjectsByNumber.get(pnKey);
      if (pids.size === 1) return pids.has(targetProjectId);
      return targetProjectId === defaultProjectId;
    }
    return targetProjectId === defaultProjectId;
  });
}

function groupActivityLogsByProject(activityLogs, jobs, defaultProjectId = 'proj-ziply-permit') {
  const logs = Array.isArray(activityLogs) ? activityLogs : [];
  const allJobs = Array.isArray(jobs) ? jobs : [];
  const jobProjectById = new Map();
  const jobProjectsByNumber = new Map();
  for (const job of allJobs) {
    if (!job) continue;
    const pid = typeof job.projectId === 'string' && job.projectId.trim() ? job.projectId.trim() : defaultProjectId;
    if (job.id) jobProjectById.set(String(job.id), pid);
    const pnKey = String(job.projectNumber || '').trim().toLocaleLowerCase();
    if (pnKey) {
      if (!jobProjectsByNumber.has(pnKey)) jobProjectsByNumber.set(pnKey, new Set());
      jobProjectsByNumber.get(pnKey).add(pid);
    }
  }
  const byProject = new Map();
  const pushTo = (pid, log) => {
    let bucket = byProject.get(pid);
    if (!bucket) {
      bucket = [];
      byProject.set(pid, bucket);
    }
    bucket.push(log);
  };
  for (const log of logs) {
    if (!log) continue;
    const logPid = typeof log.projectId === 'string' ? log.projectId.trim() : '';
    if (logPid) {
      pushTo(logPid, log);
      continue;
    }
    const action = String(log.action || '');
    const pn = String(log.projectNumber || '').trim();
    const isGlobal = GLOBAL_ACTIVITY_ACTIONS.has(action) || GLOBAL_ACTIVITY_PROJECT_LABELS.has(pn);
    if (isGlobal) continue;
    if (log.jobId && jobProjectById.has(String(log.jobId))) {
      pushTo(jobProjectById.get(String(log.jobId)), log);
      continue;
    }
    const pnKey = pn.toLocaleLowerCase();
    if (pnKey && jobProjectsByNumber.has(pnKey)) {
      const pids = jobProjectsByNumber.get(pnKey);
      if (pids.size === 1) {
        const [onlyPid] = pids;
        pushTo(onlyPid, log);
      } else {
        pushTo(defaultProjectId, log);
      }
      continue;
    }
    pushTo(defaultProjectId, log);
  }
  return byProject;
}

module.exports = { attendanceForViewer, leavesForViewer, activityLogsForViewer, mergeAttendanceForEmployee, filterActivityLogsForProject, groupActivityLogsByProject };
