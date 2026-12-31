'use strict';

const { DEFAULT_PROJECT_ID, ensureProjectsState, countTemplateTasks } = require('./projects');
const { currentDeliveredJobLogs } = require('./public/calendar-utils');
const { groupActivityLogsByProject } = require('./state-security');
const { normalizeTeamEngagement, dateKeyInZone, normalizeProjectId } = require('./engagement');
const { validMonth, validDateOnly } = require('./forecast-planning');

const JOB_STATUS_ORDER = [
  'Not Started',
  'Production In Progress',
  'QC In Progress',
  'Delivery Today',
  'In Query',
  'Hold By Client',
  'Completed',
  'Delivered'
];

const JOB_PRIORITY_ORDER = ['Critical', 'High', 'Medium', 'Normal', 'Low'];

function addMonthsToKey(monthKey, delta) {
  const [y, m] = String(monthKey || '').split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return '';
  const d = new Date(Date.UTC(y, m - 1 + Number(delta || 0), 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function diffDaysBetweenDateKeys(fromKey, toKey) {
  if (!validDateOnly(fromKey) || !validDateOnly(toKey)) return 0;
  const a = Date.parse(`${fromKey}T00:00:00.000Z`);
  const b = Date.parse(`${toKey}T00:00:00.000Z`);
  return Math.round((b - a) / 86400000);
}

function computeMonthProgressPct(monthKey, todayKey) {
  const currentMonth = todayKey.slice(0, 7);
  if (monthKey < currentMonth) return 100;
  if (monthKey > currentMonth) return 0;
  const year = Number(monthKey.slice(0, 4));
  const monthIdx = Number(monthKey.slice(5, 7)) - 1;
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const day = Math.max(1, Math.min(daysInMonth, Number(todayKey.slice(8, 10)) || 1));
  return daysInMonth > 0 ? Math.round((day / daysInMonth) * 100) : 0;
}

function buildAdminProjectSummary(db, options = {}) {
  ensureProjectsState(db);
  const timeZone = options.timeZone || process.env.APP_TIME_ZONE || 'Asia/Kolkata';
  const now = options.now instanceof Date && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  const todayKey = dateKeyInZone(now, timeZone);
  const currentMonthKey = todayKey.slice(0, 7);
  const requestedMonth = typeof options.month === 'string' ? options.month.trim() : '';
  const monthKey = validMonth(requestedMonth) ? requestedMonth : currentMonthKey;
  const prevMonthKey = addMonthsToKey(monthKey, -1);
  const nextMonthKey = addMonthsToKey(monthKey, 1);
  const monthProgressPct = computeMonthProgressPct(monthKey, todayKey);
  const weekCutoffMs = now.getTime() - 7 * 86400000;

  const allProjects = Array.isArray(db.projects) ? db.projects : [];
  const allJobs = Array.isArray(db.jobs) ? db.jobs : [];
  const allLogs = Array.isArray(db.activityLogs) ? db.activityLogs : [];
  const allUsers = Array.isArray(db.users) ? db.users : [];
  const allLeaves = Array.isArray(db.leaveRecords) ? db.leaveRecords : [];
  const allAttendance = Array.isArray(db.attendanceLogs) ? db.attendanceLogs : [];
  const forecastPlans = Array.isArray(db.forecastPlans) ? db.forecastPlans : [];
  const engagementAll = normalizeTeamEngagement(db.teamEngagement);

  const monthPlan = forecastPlans.find(p => p && p.month === monthKey) || null;
  const nextPlan = forecastPlans.find(p => p && p.month === nextMonthKey) || null;

  const orgUsers = allUsers.filter(u => u && u.role !== 'Store');
  const userById = new Map(orgUsers.map(u => [u.id, u]));
  const leaveTodayByUser = new Map();
  for (const rec of allLeaves) {
    if (rec && rec.date === todayKey && rec.type && rec.type !== 'P' && userById.has(rec.userId)) {
      leaveTodayByUser.set(rec.userId, rec.type);
    }
  }
  const openPunchUserIds = new Set();
  for (const att of allAttendance) {
    if (att && att.date === todayKey && !att.punchOut && userById.has(att.userId)) {
      openPunchUserIds.add(att.userId);
    }
  }

  const portfolio = {
    monthKey,
    prevMonthKey,
    nextMonthKey,
    today: todayKey,
    timeZone,
    monthProgressPct,
    totalProjects: allProjects.length,
    activeProjects: 0,
    archivedProjects: 0,
    totalJobs: 0,
    activeJobs: 0,
    archivedJobs: 0,
    openJobs: 0,
    deliveredJobs: 0,
    onTimeDeliveredCount: 0,
    missedOtpDeliveredCount: 0,
    unscheduledDeliveredCount: 0,
    otpPct: null,
    overdueJobs: 0,
    dueTodayJobs: 0,
    upcomingJobs: 0,
    unscheduledJobs: 0,
    openDoubtCount: 0,
    totalTasks: 0,
    completedTasks: 0,
    taskCompletionPct: 0,
    deliveredInMonth: 0,
    deliveredPrevMonth: 0,
    openDueInMonth: 0,
    dueCommittedInMonth: 0,
    nextMonthDuePipeline: 0,
    workspaceMonthlyTarget: Number(monthPlan?.monthlyTarget || 0),
    sumProjectTargets: 0,
    nextWorkspaceMonthlyTarget: Number(nextPlan?.monthlyTarget || 0),
    plannedItemsCount: Array.isArray(monthPlan?.plannedJobs) ? monthPlan.plannedJobs.length : 0,
    totalUsersCount: orgUsers.length,
    activeUsersCount: orgUsers.filter(u => u && u.enabled !== false).length,
    outTodayTotal: leaveTodayByUser.size,
    punchedInTotal: openPunchUserIds.size
  };

  const jobsByProject = new Map();
  for (const job of allJobs) {
    if (!job) continue;
    const pid = job.projectId || DEFAULT_PROJECT_ID;
    let list = jobsByProject.get(pid);
    if (!list) {
      list = [];
      jobsByProject.set(pid, list);
    }
    list.push(job);
  }
  const logsByProject = groupActivityLogsByProject(allLogs, allJobs, DEFAULT_PROJECT_ID);
  const groupEngagementByProj = (items, extraFilter = null) => {
    const map = new Map();
    for (const item of items) {
      if (!item || (extraFilter && !extraFilter(item))) continue;
      const pid = normalizeProjectId(item.projectId);
      let list = map.get(pid);
      if (!list) {
        list = [];
        map.set(pid, list);
      }
      list.push(item);
    }
    return map;
  };
  const kudosByProj = groupEngagementByProj(engagementAll.kudos);
  const checkinsTodayByProj = groupEngagementByProj(engagementAll.checkins, item => item.date === todayKey);
  const handoffsByProj = groupEngagementByProj(engagementAll.handoffs);
  const pollsByProj = groupEngagementByProj(engagementAll.polls);
  const ideasByProj = groupEngagementByProj(engagementAll.ideas);

  const uniqueMemberIds = new Set();
  const uniqueActiveProjectMemberIds = new Set();
  const projectsSummary = [];

  for (const project of allProjects) {
    const pid = project.id;
    const isArchivedProject = project.status === 'archived';
    if (isArchivedProject) portfolio.archivedProjects += 1;
    else portfolio.activeProjects += 1;

    const projectJobs = jobsByProject.get(pid) || [];
    const projectLogs = logsByProject.get(pid) || [];
    const deliveredLogs = currentDeliveredJobLogs(projectLogs, projectJobs);

    const deliveryByJobId = new Map();
    const deliveryByProjNum = new Map();
    for (const log of deliveredLogs) {
      const deliveryDate = dateKeyInZone(new Date(log.timestamp || now), timeZone);
      const dueMatch = String(log.note || '').match(/Due date at delivery:\s*(\d{4}-\d{2}-\d{2}|Unscheduled)/i);
      const dueAtDeliv = dueMatch ? (dueMatch[1] === 'Unscheduled' ? '' : dueMatch[1]) : '';
      const info = {
        logId: log.id,
        timestamp: log.timestamp,
        deliveryDate,
        dueAtDeliv,
        employee: log.userName || '',
        projectNumber: log.projectNumber || ''
      };
      if (log.jobId) deliveryByJobId.set(log.jobId, info);
      const pnKey = String(log.projectNumber || '').trim().toLowerCase();
      if (pnKey) deliveryByProjNum.set(pnKey, info);
    }

    const statusCounts = Object.fromEntries(JOB_STATUS_ORDER.map(s => [s, 0]));
    const priorityCounts = Object.fromEntries(JOB_PRIORITY_ORDER.map(p => [p, 0]));

    let activeJobs = 0;
    let archivedJobs = 0;
    let openJobs = 0;
    let deliveredCount = 0;
    let onTimeDeliveredCount = 0;
    let missedOtpDeliveredCount = 0;
    let unscheduledDeliveredCount = 0;
    let overdueCount = 0;
    let dueTodayCount = 0;
    let upcomingCount = 0;
    let unscheduledCount = 0;
    let deliveredLast7dCount = 0;
    let deliveredInMonth = 0;
    let deliveredPrevMonth = 0;
    let openDueInMonth = 0;
    let dueCommittedInMonth = 0;
    let nextMonthDuePipeline = 0;
    let totalTasks = 0;
    let completedTasks = 0;
    let inProgressTasks = 0;
    let notStartedTasks = 0;
    let openDoubtCount = 0;
    let unassignedOpenTasks = 0;

    const employeeStats = new Map();
    const ensureEmpStat = userId => {
      if (!userId || employeeStats.has(userId)) return employeeStats.get(userId);
      const user = userById.get(userId);
      if (!user) return null;
      const entry = {
        id: user.id,
        name: user.name || 'Employee',
        employeeId: user.employeeId || '',
        initials: user.initials || '',
        avatar: user.avatar || '',
        role: user.role || 'User',
        shift: user.shift || 'General',
        location: user.location || '',
        enabled: user.enabled !== false,
        isExplicitMember: false,
        awayToday: leaveTodayByUser.get(user.id) || null,
        punchedInToday: openPunchUserIds.has(user.id),
        assignedOpenTasks: 0,
        overdueTasks: 0,
        completedTasks: 0,
        doubtTasks: 0,
        lastActivityAt: '',
        todayCheckin: null
      };
      employeeStats.set(userId, entry);
      return entry;
    };

    for (const memberId of Array.isArray(project.memberUserIds) ? project.memberUserIds : []) {
      const stat = ensureEmpStat(memberId);
      if (stat) {
        stat.isExplicitMember = true;
        if (stat.enabled) {
          uniqueMemberIds.add(memberId);
          if (!isArchivedProject) uniqueActiveProjectMemberIds.add(memberId);
        }
      }
    }

    const jobsList = [];
    const recentDeliveries = [];
    const overdueJobs = [];
    const projectNumbersSet = new Set();

    for (const job of projectJobs) {
      if (!job) continue;
      const pnNorm = String(job.projectNumber || '').trim().toLowerCase();
      if (pnNorm) projectNumbersSet.add(pnNorm);

      const isJobArchived = Boolean(job.archivedAt);
      if (isJobArchived) archivedJobs += 1;
      else activeJobs += 1;

      const status = JOB_STATUS_ORDER.includes(job.status) ? job.status : 'Not Started';
      statusCounts[status] = (statusCounts[status] || 0) + 1;
      const priority = JOB_PRIORITY_ORDER.includes(job.priority) ? job.priority : 'Normal';
      priorityCounts[priority] = (priorityCounts[priority] || 0) + 1;

      const tasks = Array.isArray(job.tasks) ? job.tasks : [];
      let jobCompletedTasks = 0;
      let jobDoubts = 0;
      const jobAssignees = new Set();

      for (const task of tasks) {
        if (!task || task.archivedAt) continue;
        if (!isJobArchived) {
          totalTasks += 1;
          if (task.status === 'Completed') completedTasks += 1;
          else if (task.status === 'Not Started') notStartedTasks += 1;
          else inProgressTasks += 1;
        }
        if (task.status === 'Completed') {
          jobCompletedTasks += 1;
          if (task.assignedTo) {
            const stat = ensureEmpStat(task.assignedTo);
            if (stat) stat.completedTasks += 1;
          }
        } else {
          if (task.status === 'Have Doubt' || task.status === 'Need Query Raise') {
            jobDoubts += 1;
            if (!isJobArchived) openDoubtCount += 1;
          }
          if (!isJobArchived) {
            if (!task.assignedTo) {
              unassignedOpenTasks += 1;
            } else {
              jobAssignees.add(task.assignedTo);
              const stat = ensureEmpStat(task.assignedTo);
              if (stat) {
                stat.assignedOpenTasks += 1;
                if (task.status === 'Have Doubt' || task.status === 'Need Query Raise') {
                  stat.doubtTasks += 1;
                }
                const taskDue = validDateOnly(task.dueDate) ? task.dueDate : (validDateOnly(job.dueDate) ? job.dueDate : '');
                if (status !== 'Delivered' && taskDue && taskDue < todayKey) {
                  stat.overdueTasks += 1;
                }
              }
            }
          }
        }
      }

      const activeTaskCount = tasks.filter(t => t && !t.archivedAt).length;
      const jobProgressPct = activeTaskCount > 0 ? Math.round((jobCompletedTasks / activeTaskCount) * 100) : 0;

      const dueDate = validDateOnly(job.dueDate) ? job.dueDate : '';
      let onTimeState = 'unscheduled';
      let deliveredDate = '';

      if (status === 'Delivered') {
        deliveredCount += 1;
        const delInfo = deliveryByJobId.get(job.id) || deliveryByProjNum.get(pnNorm) || null;
        deliveredDate = delInfo
          ? delInfo.deliveryDate
          : (job.deliveredAt ? dateKeyInZone(new Date(job.deliveredAt), timeZone) : (job.updatedAt ? dateKeyInZone(new Date(job.updatedAt), timeZone) : ''));
        const baselineDue = (delInfo && delInfo.dueAtDeliv) || dueDate;
        let onTime = null;
        if (baselineDue && deliveredDate) {
          if (deliveredDate <= baselineDue) {
            onTimeDeliveredCount += 1;
            onTime = true;
            onTimeState = 'delivered-ontime';
          } else {
            missedOtpDeliveredCount += 1;
            onTime = false;
            onTimeState = 'delivered-late';
          }
        } else {
          unscheduledDeliveredCount += 1;
          onTimeState = 'delivered-unscheduled';
        }
        const delTs = Date.parse((delInfo && delInfo.timestamp) || job.deliveredAt || job.updatedAt || '');
        if (Number.isFinite(delTs) && delTs >= weekCutoffMs && !isJobArchived) {
          deliveredLast7dCount += 1;
        }
        if (deliveredDate && deliveredDate.slice(0, 7) === monthKey) {
          deliveredInMonth += 1;
          dueCommittedInMonth += 1;
        } else if (deliveredDate && deliveredDate.slice(0, 7) === prevMonthKey) {
          deliveredPrevMonth += 1;
        }
        recentDeliveries.push({
          id: job.id,
          projectNumber: job.projectNumber || '',
          cityName: job.cityName || '',
          state: job.state || '',
          dueDate: baselineDue || '',
          deliveredDate,
          employee: (delInfo && delInfo.employee) || '',
          onTime,
          timestamp: (delInfo && delInfo.timestamp) || job.deliveredAt || job.updatedAt || ''
        });
      } else if (!isJobArchived) {
        openJobs += 1;
        if (!dueDate) {
          unscheduledCount += 1;
          onTimeState = 'unscheduled';
        } else if (dueDate < todayKey) {
          overdueCount += 1;
          onTimeState = 'overdue';
          overdueJobs.push({
            id: job.id,
            projectNumber: job.projectNumber || '',
            cityName: job.cityName || '',
            state: job.state || '',
            dueDate,
            status,
            priority,
            daysOverdue: diffDaysBetweenDateKeys(dueDate, todayKey),
            openDoubts: jobDoubts,
            progressPct: jobProgressPct
          });
        } else if (dueDate === todayKey) {
          dueTodayCount += 1;
          onTimeState = 'due-today';
        } else {
          upcomingCount += 1;
          onTimeState = 'upcoming';
        }

        if (dueDate && dueDate.slice(0, 7) === monthKey) {
          openDueInMonth += 1;
          dueCommittedInMonth += 1;
        } else if (dueDate && dueDate.slice(0, 7) === nextMonthKey) {
          nextMonthDuePipeline += 1;
        }
      }

      jobsList.push({
        id: job.id,
        projectNumber: job.projectNumber || '',
        state: job.state || '',
        cityName: job.cityName || '',
        hubId: job.hubId || '',
        dueDate,
        deliveredDate,
        status,
        priority,
        archived: isJobArchived,
        totalTasks: activeTaskCount,
        completedTasks: jobCompletedTasks,
        progressPct: jobProgressPct,
        openDoubts: jobDoubts,
        assigneeCount: jobAssignees.size,
        onTimeState,
        updatedAt: job.updatedAt || job.createdAt || ''
      });
    }

    // Activity & Team Pulse engagement for this project (pre-indexed O(1) lookup)
    const projKudos = kudosByProj.get(pid) || [];
    const projCheckinsToday = checkinsTodayByProj.get(pid) || [];
    const projHandoffs = handoffsByProj.get(pid) || [];
    const projPolls = pollsByProj.get(pid) || [];
    const projIdeas = ideasByProj.get(pid) || [];

    for (const chk of projCheckinsToday) {
      const stat = employeeStats.get(chk.userId);
      if (stat) stat.todayCheckin = { status: chk.status, note: chk.note || '' };
    }

    // Map latest project activity per employee + clean delivery streak (O(1) lookup by lowercase name)
    const empStatsByNameLower = new Map();
    for (const stat of employeeStats.values()) {
      const key = stat.name.toLowerCase();
      let list = empStatsByNameLower.get(key);
      if (!list) {
        list = [];
        empStatsByNameLower.set(key, list);
      }
      list.push(stat);
    }

    let activityCountLast7d = 0;
    let lastActivityAt = '';
    let lastActivitySummary = '';
    const missedDates = new Set();
    const sortedLogs = projectLogs.slice().sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));

    for (const log of sortedLogs) {
      if (!log) continue;
      const ts = Date.parse(log.timestamp || '');
      if (Number.isFinite(ts)) {
        if (!lastActivityAt) {
          lastActivityAt = log.timestamp;
          lastActivitySummary = `${log.userName || 'Team'}: ${log.action || 'Updated'}${log.projectNumber ? ` (${log.projectNumber})` : ''}`;
        }
        if (ts >= weekCutoffMs) activityCountLast7d += 1;
      }
      if (/otp miss/i.test(`${log.action || ''} ${log.note || ''}`)) {
        missedDates.add(dateKeyInZone(new Date(log.timestamp || now), timeZone));
      }
      if (log.userName) {
        const matchedStats = empStatsByNameLower.get(String(log.userName).toLowerCase());
        if (matchedStats) {
          for (const stat of matchedStats) {
            if (!stat.lastActivityAt) stat.lastActivityAt = log.timestamp || '';
          }
        }
      }
    }

    let cleanStreakDays = 0;
    for (let i = 0; i < 30; i += 1) {
      const d = new Date(now.getTime() - i * 86400000);
      if (missedDates.has(dateKeyInZone(d, timeZone))) break;
      cleanStreakDays += 1;
    }

    const otpSample = onTimeDeliveredCount + missedOtpDeliveredCount;
    const otpPct = otpSample > 0 ? Math.round((onTimeDeliveredCount / otpSample) * 100) : null;
    const taskCompletionPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    // Project forecast
    const rawProjectTarget = monthPlan && monthPlan.projectTargets && Object.prototype.hasOwnProperty.call(monthPlan.projectTargets, pid)
      ? monthPlan.projectTargets[pid]
      : null;
    const projectTarget = Number.isInteger(rawProjectTarget) ? rawProjectTarget : null;
    const nextRawTarget = nextPlan && nextPlan.projectTargets && Object.prototype.hasOwnProperty.call(nextPlan.projectTargets, pid)
      ? nextPlan.projectTargets[pid]
      : null;
    const nextProjectTarget = Number.isInteger(nextRawTarget) ? nextRawTarget : null;

    const plannedItemsCount = (Array.isArray(monthPlan?.plannedJobs) ? monthPlan.plannedJobs : [])
      .filter(pj => pj && pj.projectNumber && projectNumbersSet.has(String(pj.projectNumber).trim().toLowerCase()))
      .length;

    const forecastBaseline = projectTarget !== null ? projectTarget : dueCommittedInMonth;
    const attainmentPct = forecastBaseline > 0 ? Math.round((deliveredInMonth / forecastBaseline) * 100) : null;

    // Sort lists nicely
    const onTimeRank = { overdue: 0, 'due-today': 1, upcoming: 2, unscheduled: 3, 'delivered-late': 4, 'delivered-ontime': 5, 'delivered-unscheduled': 6 };
    jobsList.sort((a, b) => {
      if (a.archived !== b.archived) return a.archived ? 1 : -1;
      const ra = onTimeRank[a.onTimeState] ?? 9;
      const rb = onTimeRank[b.onTimeState] ?? 9;
      if (ra !== rb) return ra - rb;
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      return Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0);
    });
    overdueJobs.sort((a, b) => b.daysOverdue - a.daysOverdue || a.projectNumber.localeCompare(b.projectNumber));
    recentDeliveries.sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));

    const employees = [...employeeStats.values()].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      if (b.assignedOpenTasks !== a.assignedOpenTasks) return b.assignedOpenTasks - a.assignedOpenTasks;
      if (a.isExplicitMember !== b.isExplicitMember) return a.isExplicitMember ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const activeProjectEmployees = employees.filter(e => e.enabled && (e.isExplicitMember || e.assignedOpenTasks > 0 || e.completedTasks > 0));
    const activeAssignedList = employees.filter(e => e.isExplicitMember && e.enabled);
    const explicitMembersCount = activeAssignedList.length;
    const activeResourcesCount = activeProjectEmployees.length;
    const activeContributorsCount = employees.filter(e => e.enabled && (e.assignedOpenTasks > 0 || e.completedTasks > 0)).length;
    const outTodayCount = employees.filter(e => e.enabled && e.awayToday).length;
    const punchedInCount = employees.filter(e => e.enabled && e.punchedInToday).length;
    const offlineActiveCount = Math.max(0, activeResourcesCount - punchedInCount - outTodayCount);
    const activeRoleCounts = { Admin: 0, Moderator: 0, User: 0 };
    for (const resEmp of activeProjectEmployees) {
      if (resEmp.role === 'Admin') activeRoleCounts.Admin += 1;
      else if (resEmp.role === 'Moderator') activeRoleCounts.Moderator += 1;
      else activeRoleCounts.User += 1;
    }

    let healthState = 'nominal';
    if (isArchivedProject) {
      healthState = 'archived';
    } else if (overdueCount >= 3 || (otpPct !== null && otpPct < 80)) {
      healthState = 'at-risk';
    } else if (overdueCount > 0 || openDoubtCount > 0) {
      healthState = 'attention';
    }

    const templateTaskCount = countTemplateTasks(project.taskCategories);
    const jobFields = Array.isArray(project.jobFields) ? project.jobFields : [];
    const customFieldCount = jobFields.filter(f => f && !f.builtIn).length;

    // Accumulate portfolio totals
    portfolio.totalJobs += projectJobs.length;
    portfolio.activeJobs += activeJobs;
    portfolio.archivedJobs += archivedJobs;
    portfolio.openJobs += openJobs;
    portfolio.deliveredJobs += deliveredCount;
    portfolio.onTimeDeliveredCount += onTimeDeliveredCount;
    portfolio.missedOtpDeliveredCount += missedOtpDeliveredCount;
    portfolio.unscheduledDeliveredCount += unscheduledDeliveredCount;
    portfolio.overdueJobs += overdueCount;
    portfolio.dueTodayJobs += dueTodayCount;
    portfolio.upcomingJobs += upcomingCount;
    portfolio.unscheduledJobs += unscheduledCount;
    portfolio.openDoubtCount += openDoubtCount;
    portfolio.totalTasks += totalTasks;
    portfolio.completedTasks += completedTasks;
    portfolio.deliveredInMonth += deliveredInMonth;
    portfolio.deliveredPrevMonth += deliveredPrevMonth;
    portfolio.openDueInMonth += openDueInMonth;
    portfolio.dueCommittedInMonth += dueCommittedInMonth;
    portfolio.nextMonthDuePipeline += nextMonthDuePipeline;
    if (projectTarget !== null) portfolio.sumProjectTargets += projectTarget;

    projectsSummary.push({
      id: pid,
      name: project.name,
      code: project.code,
      description: project.description || '',
      status: project.status,
      isDefault: Boolean(project.isDefault),
      createdAt: project.createdAt || '',
      updatedAt: project.updatedAt || '',
      healthState,
      template: {
        categoryCount: Array.isArray(project.taskCategories) ? project.taskCategories.length : 0,
        taskCount: templateTaskCount,
        jobFieldsCount: jobFields.length,
        customFieldCount
      },
      jobs: {
        total: projectJobs.length,
        active: activeJobs,
        archived: archivedJobs,
        open: openJobs,
        delivered: deliveredCount,
        statusCounts,
        priorityCounts,
        totalTasks,
        completedTasks,
        inProgressTasks,
        notStartedTasks,
        taskCompletionPct,
        openDoubtCount,
        unassignedOpenTasks,
        items: jobsList
      },
      delivery: {
        deliveredCount,
        deliveredLast7dCount,
        onTimeDeliveredCount,
        missedOtpDeliveredCount,
        unscheduledDeliveredCount,
        otpPct,
        overdueCount,
        dueTodayCount,
        upcomingCount,
        unscheduledCount,
        recentDeliveries: recentDeliveries.slice(0, 12),
        overdueJobs: overdueJobs.slice(0, 25)
      },
      forecast: {
        monthKey,
        projectTarget,
        nextProjectTarget,
        deliveredInMonth,
        deliveredPrevMonth,
        openDueInMonth,
        dueCommittedInMonth,
        nextMonthDuePipeline,
        plannedItemsCount,
        attainmentPct,
        remainingToTarget: projectTarget !== null ? Math.max(0, projectTarget - deliveredInMonth) : openDueInMonth
      },
      team: {
        assignedMembersCount: explicitMembersCount,
        activeResourcesCount,
        totalTrackedCount: employees.length,
        activeContributorsCount,
        outTodayCount,
        punchedInCount,
        offlineActiveCount,
        activeRoleCounts,
        unassignedOpenTasks,
        employees
      },
      vital: {
        cleanStreakDays,
        kudosTotal: projKudos.length,
        kudosThisWeek: projKudos.filter(k => Date.parse(k.createdAt) >= weekCutoffMs).length,
        todayCheckinsCount: projCheckinsToday.length,
        handoffsCount: projHandoffs.length,
        openPollsCount: projPolls.filter(p => !p.closed).length,
        ideasCount: projIdeas.length,
        ideasShippedCount: projIdeas.filter(i => i.status === 'shipped').length,
        activityCountLast7d,
        lastActivityAt,
        lastActivitySummary
      }
    });
  }

  const portfolioOtpSample = portfolio.onTimeDeliveredCount + portfolio.missedOtpDeliveredCount;
  portfolio.otpPct = portfolioOtpSample > 0 ? Math.round((portfolio.onTimeDeliveredCount / portfolioOtpSample) * 100) : null;
  portfolio.taskCompletionPct = portfolio.totalTasks > 0 ? Math.round((portfolio.completedTasks / portfolio.totalTasks) * 100) : 0;
  portfolio.uniqueAssignedMembersCount = uniqueMemberIds.size;
  portfolio.activeProjectResourcesCount = uniqueActiveProjectMemberIds.size;

  return {
    generatedAt: now.toISOString(),
    monthKey,
    prevMonthKey,
    nextMonthKey,
    today: todayKey,
    timeZone,
    portfolio,
    projects: projectsSummary
  };
}

module.exports = {
  buildAdminProjectSummary,
  addMonthsToKey
};
