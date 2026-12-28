'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const { buildAdminProjectSummary } = require('../project-summary');
const { validateForecastPlans } = require('../forecast-planning');

const root = path.join(__dirname, '..');

function makeScryptHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
  return { passwordHash: hash, passwordSalt: salt };
}

test('forecast-planning validates optional per-project monthly targets cleanly', () => {
  const validErr = validateForecastPlans([
    {
      month: '2026-12',
      monthlyTarget: 15,
      weeklyTargets: [],
      plannedJobs: [],
      projectTargets: { 'proj-ziply-permit': 8, 'proj-beta': 7 }
    }
  ], [], 'Admin');
  assert.equal(validErr, null);

  const badTypeErr = validateForecastPlans([
    {
      month: '2026-12',
      monthlyTarget: 15,
      weeklyTargets: [],
      plannedJobs: [],
      projectTargets: ['not-an-object']
    }
  ], [], 'Admin');
  assert.match(String(badTypeErr || ''), /per-project targets/i);

  const badValueErr = validateForecastPlans([
    {
      month: '2026-12',
      monthlyTarget: 15,
      weeklyTargets: [],
      plannedJobs: [],
      projectTargets: { 'proj-beta': -3 }
    }
  ], [], 'Admin');
  assert.match(String(badValueErr || ''), /per-project target/i);
});

test('buildAdminProjectSummary computes cross-project portfolio, jobs, delivery, forecast, employees, and vitals accurately', () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const db = {
    version: 1,
    revision: 42,
    users: [
      { id: 'u_admin', employeeId: 'ADM1', name: 'Adarsh Admin', role: 'Admin', shift: 'General', location: 'India', enabled: true },
      { id: 'u_mod_a', employeeId: 'MODA', name: 'Maya Alpha', role: 'Moderator', shift: 'Morning', location: 'India', enabled: true },
      { id: 'u_emp_a', employeeId: 'EMPA', name: 'Ravi Alpha', role: 'User', shift: 'Evening', location: 'USA', enabled: true },
      { id: 'u_emp_b', employeeId: 'EMPB', name: 'Neha Beta', role: 'User', shift: 'Night', location: 'India', enabled: true },
      { id: 'u_store', employeeId: 'STORE-1', storeId: 'STORE-1', name: 'Corner Hardware', role: 'Store', shift: '', location: 'India', enabled: true },
      { id: 'u_off', employeeId: 'OFF1', name: 'Inactive Emp', role: 'User', shift: 'General', location: 'India', enabled: false }
    ],
    projects: [
      {
        id: 'proj-ziply-permit',
        name: 'Ziply Permit Project',
        code: 'ZPP',
        description: 'Primary permitting queue',
        status: 'active',
        isDefault: true,
        memberUserIds: ['u_admin', 'u_mod_a', 'u_emp_a'],
        taskCategories: [
          { category: 'Drafting', subgroup: 'CAD', tasks: ['Base Map', 'Redlines'] },
          { category: 'QC', subgroup: 'Review', tasks: ['Peer Check'] }
        ],
        jobFields: [
          { key: 'state', label: 'State', type: 'text', required: true, builtIn: true, visible: true },
          { key: 'permitZone', label: 'Permit Zone', type: 'text', required: false, builtIn: false, visible: true }
        ]
      },
      {
        id: 'proj-beta',
        name: 'Beta Fiber Rollout',
        code: 'BETA',
        description: 'High-speed metro rollout',
        status: 'active',
        isDefault: false,
        memberUserIds: ['u_emp_b'],
        taskCategories: [{ category: 'Design', subgroup: 'OSP', tasks: ['Route Layout'] }],
        jobFields: [{ key: 'state', label: 'State', type: 'text', required: true, builtIn: true, visible: true }]
      },
      {
        id: 'proj-legacy',
        name: 'Legacy Archive',
        code: 'LEG',
        description: 'Completed archive project',
        status: 'archived',
        isDefault: false,
        memberUserIds: ['u_emp_b'],
        taskCategories: [{ category: 'Closeout', subgroup: 'Final', tasks: ['Signoff'] }],
        jobFields: []
      }
    ],
    jobs: [
      // ZPP: 1 delivered on-time, 1 overdue, 1 open due this month
      {
        id: 'j_zpp_1',
        projectId: 'proj-ziply-permit',
        projectNumber: 'ZPP-101',
        cityName: 'Portland',
        state: 'OR',
        priority: 'High',
        status: 'Delivered',
        receivedDate: '2026-12-01',
        dueDate: '2026-12-15',
        tasks: [
          { id: 't1', name: 'Base Map', status: 'Completed', assignedTo: 'u_emp_a' },
          { id: 't2', name: 'Peer Check', status: 'Completed', assignedTo: 'u_mod_a' }
        ]
      },
      {
        id: 'j_zpp_2',
        projectId: 'proj-ziply-permit',
        projectNumber: 'ZPP-102',
        cityName: 'Seattle',
        state: 'WA',
        priority: 'Critical',
        status: 'Production In Progress',
        receivedDate: '2026-12-05',
        dueDate: '2026-12-18', // overdue relative to Dec 20
        tasks: [
          { id: 't3', name: 'Base Map', status: 'Have Doubt', assignedTo: 'u_emp_a' },
          { id: 't4', name: 'Redlines', status: 'Not Started', assignedTo: '' } // unassigned open task
        ]
      },
      {
        id: 'j_zpp_3',
        projectId: 'proj-ziply-permit',
        projectNumber: 'ZPP-103',
        cityName: 'Bend',
        state: 'OR',
        priority: 'Normal',
        status: 'QC In Progress',
        receivedDate: '2026-12-10',
        dueDate: '2026-12-28',
        tasks: [
          { id: 't5', name: 'Peer Check', status: 'In Progress', assignedTo: 'u_mod_a' }
        ]
      },
      // BETA: 1 delivered late in Nov + 1 delivered late in Dec + 1 upcoming Jan
      {
        id: 'j_beta_1',
        projectId: 'proj-beta',
        projectNumber: 'BETA-201',
        cityName: 'Austin',
        state: 'TX',
        priority: 'Normal',
        status: 'Delivered',
        receivedDate: '2026-11-10',
        dueDate: '2026-11-20',
        tasks: [{ id: 'b1', name: 'Route Layout', status: 'Completed', assignedTo: 'u_emp_b' }]
      },
      {
        id: 'j_beta_2',
        projectId: 'proj-beta',
        projectNumber: 'BETA-202',
        cityName: 'Dallas',
        state: 'TX',
        priority: 'High',
        status: 'Delivered',
        receivedDate: '2026-12-01',
        dueDate: '2026-12-10',
        tasks: [{ id: 'b2', name: 'Route Layout', status: 'Completed', assignedTo: 'u_emp_b' }]
      },
      {
        id: 'j_beta_3',
        projectId: 'proj-beta',
        projectNumber: 'BETA-203',
        cityName: 'Plano',
        state: 'TX',
        priority: 'Normal',
        status: 'Not Started',
        receivedDate: '2026-12-19',
        dueDate: '2027-01-08',
        tasks: [{ id: 'b3', name: 'Route Layout', status: 'Not Started', assignedTo: 'u_emp_b' }]
      },
      // Archived project job
      {
        id: 'j_leg_1',
        projectId: 'proj-legacy',
        projectNumber: 'LEG-01',
        cityName: 'Reno',
        state: 'NV',
        status: 'Delivered',
        receivedDate: '2026-10-01',
        dueDate: '2026-10-15',
        archivedAt: '2026-10-20T00:00:00.000Z',
        tasks: [{ id: 'l1', name: 'Signoff', status: 'Completed', assignedTo: 'u_emp_b' }]
      }
    ],
    activityLogs: [
      { id: 'log1', projectId: 'proj-ziply-permit', projectNumber: 'ZPP-101', taskName: 'Job Level', action: 'Job Status Updated', oldStatus: 'QC In Progress', newStatus: 'Delivered', userName: 'Maya Alpha', timestamp: '2026-12-14T15:00:00.000Z' },
      { id: 'log2', projectId: 'proj-ziply-permit', projectNumber: 'ZPP-102', taskName: 'Base Map', action: 'Task Updated', oldStatus: 'In Progress', newStatus: 'Have Doubt', userName: 'Ravi Alpha', timestamp: '2026-12-19T10:00:00.000Z' },
      { id: 'log3', projectId: 'proj-beta', projectNumber: 'BETA-201', taskName: 'Job Level', action: 'Job Status Updated', oldStatus: 'QC In Progress', newStatus: 'Delivered', userName: 'Neha Beta', timestamp: '2026-11-22T12:00:00.000Z' },
      { id: 'log4', projectId: 'proj-beta', projectNumber: 'BETA-202', taskName: 'Job Level', action: 'Job Status Updated', oldStatus: 'QC In Progress', newStatus: 'Delivered', userName: 'Neha Beta', timestamp: '2026-12-16T12:00:00.000Z' },
      { id: 'log5', projectId: 'proj-legacy', projectNumber: 'LEG-01', taskName: 'Job Level', action: 'Job Status Updated', oldStatus: 'QC In Progress', newStatus: 'Delivered', userName: 'Neha Beta', timestamp: '2026-10-14T12:00:00.000Z' }
    ],
    attendanceLogs: [
      { id: 'att_1', userId: 'u_emp_a', userName: 'Ravi Alpha', date: '2026-12-20', shift: 'Evening', punchIn: '2026-12-20T09:00:00.000Z', punchOut: null }
    ],
    leaveRecords: [
      { id: 'lv_1', userId: 'u_emp_b', userName: 'Neha Beta', date: '2026-12-20', type: 'WFH', note: 'Remote' }
    ],
    forecastPlans: [
      {
        month: '2026-12',
        monthlyTarget: 10,
        weeklyTargets: [],
        plannedJobs: [
          { id: 'pj_1', title: 'Holiday batch', projectNumber: 'ZPP-103', plannedDate: '2026-12-29', notes: '' }
        ],
        projectTargets: { 'proj-ziply-permit': 6 }
      }
    ],
    teamEngagement: {
      kudos: [
        { id: 'k1', projectId: 'proj-ziply-permit', fromUserId: 'u_mod_a', fromName: 'Maya Alpha', toUserId: 'u_emp_a', toName: 'Ravi Alpha', tag: 'Quality Catch', message: 'Clean CAD', createdAt: '2026-12-19T14:00:00.000Z' },
        { id: 'k2', projectId: 'proj-beta', fromUserId: 'u_admin', fromName: 'Adarsh Admin', toUserId: 'u_emp_b', toName: 'Neha Beta', tag: 'Fast Turnaround', message: 'Quick finish', createdAt: '2026-12-19T15:00:00.000Z' }
      ],
      checkins: [
        { id: 'c1', projectId: 'proj-ziply-permit', userId: 'u_emp_a', userName: 'Ravi Alpha', date: '2026-12-20', status: 'clear', updatedAt: '2026-12-20T10:00:00.000Z' }
      ],
      handoffs: [],
      polls: [],
      ideas: [
        { id: 'i1', projectId: 'proj-beta', authorId: 'u_emp_b', authorName: 'Neha Beta', title: 'Macro cleanup', status: 'shipped', votes: ['u_emp_b'], createdAt: '2026-12-15T10:00:00.000Z' }
      ]
    }
  };

  const summary = buildAdminProjectSummary(db, { month: '2026-12', now, timeZone: 'UTC' });

  // Portfolio rollups
  assert.equal(summary.monthKey, '2026-12');
  assert.equal(summary.portfolio.totalProjects, 3);
  assert.equal(summary.portfolio.activeProjects, 2);
  assert.equal(summary.portfolio.archivedProjects, 1);
  assert.equal(summary.portfolio.totalJobs, 7);
  assert.equal(summary.portfolio.activeJobs, 6);
  assert.equal(summary.portfolio.archivedJobs, 1);
  assert.equal(summary.portfolio.openJobs, 3);
  assert.equal(summary.portfolio.deliveredJobs, 4);
  assert.equal(summary.portfolio.overdueJobs, 1);
  assert.equal(summary.portfolio.openDoubtCount, 1);
  assert.equal(summary.portfolio.deliveredInMonth, 2); // ZPP-101 + BETA-202 delivered in Dec
  assert.equal(summary.portfolio.sumProjectTargets, 6);
  assert.equal(summary.portfolio.uniqueAssignedMembersCount, 4); // 4 enabled users linked across projects
  assert.equal(summary.portfolio.activeProjectResourcesCount, 4); // 4 enabled org resources active across active projects (Store excluded)
  assert.equal(summary.portfolio.activeUsersCount, 4); // Store user excluded from workforce activeUsersCount
  assert.equal(summary.portfolio.punchedInTotal, 1);
  assert.equal(summary.portfolio.outTodayTotal, 1);

  // Per-project verification: ZPP
  const zpp = summary.projects.find(p => p.id === 'proj-ziply-permit');
  assert.ok(zpp);
  assert.equal(zpp.template.categoryCount, 2);
  assert.equal(zpp.template.taskCount, 3);
  assert.equal(zpp.template.jobFieldsCount, 13);
  assert.equal(zpp.template.customFieldCount, 1);
  assert.equal(zpp.jobs.total, 3);
  assert.equal(zpp.jobs.open, 2);
  assert.equal(zpp.jobs.openDoubtCount, 1);
  assert.equal(zpp.delivery.deliveredCount, 1);
  assert.equal(zpp.delivery.onTimeDeliveredCount, 1);
  assert.equal(zpp.delivery.otpPct, 100);
  assert.equal(zpp.delivery.overdueCount, 1);
  assert.equal(zpp.forecast.projectTarget, 6);
  assert.equal(zpp.forecast.dueCommittedInMonth, 3);
  assert.equal(zpp.forecast.deliveredInMonth, 1);
  assert.equal(zpp.forecast.plannedItemsCount, 1);
  assert.equal(zpp.team.unassignedOpenTasks, 1);
  assert.equal(zpp.team.activeResourcesCount, 3);
  assert.deepEqual(zpp.team.activeRoleCounts, { Admin: 1, Moderator: 1, User: 1 });
  assert.equal(zpp.team.punchedInCount, 1);
  assert.equal(zpp.vital.kudosTotal, 1);
  assert.equal(zpp.vital.todayCheckinsCount, 1);
  const ravi = zpp.team.employees.find(e => e.id === 'u_emp_a');
  assert.ok(ravi);
  assert.equal(ravi.punchedInToday, true);
  assert.equal(ravi.doubtTasks, 1);
  assert.equal(ravi.overdueTasks, 1);
  assert.deepEqual(ravi.todayCheckin, { status: 'clear', note: '' });

  // Per-project verification: BETA
  const beta = summary.projects.find(p => p.id === 'proj-beta');
  assert.ok(beta);
  assert.equal(beta.jobs.total, 3);
  assert.equal(beta.delivery.deliveredCount, 2);
  assert.equal(beta.delivery.missedOtpDeliveredCount, 2); // Both BETA-201 and BETA-202 delivered after dueDate
  assert.equal(beta.delivery.otpPct, 0);
  assert.equal(beta.forecast.projectTarget, null);
  assert.equal(beta.forecast.dueCommittedInMonth, 1);
  assert.equal(beta.forecast.deliveredPrevMonth, 1);
  assert.equal(beta.forecast.nextMonthDuePipeline, 1);
  assert.equal(beta.team.outTodayCount, 1);
  assert.equal(beta.vital.ideasShippedCount, 1);
});

test('HTTP routes enforce Admin-only Project Summary & Moderator project-wise Leave/Attendance boundaries', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiberops-summary-test-'));
  const dbPath = path.join(tmpDir, 'db.json');
  const port = 3400 + Math.floor(Math.random() * 400);
  const adminCreds = makeScryptHash('AdminPass!9');
  const modCreds = makeScryptHash('ModPass!9');
  const empCreds = makeScryptHash('EmpPass!9');

  const initialDb = {
    version: 1,
    revision: 1,
    users: [
      { id: 'u_admin', employeeId: 'ADM100', name: 'Admin One', role: 'Admin', shift: 'General', enabled: true, ...adminCreds },
      { id: 'u_mod_a', employeeId: 'MOD100', name: 'Mod ProjectA', role: 'Moderator', shift: 'General', enabled: true, ...modCreds },
      { id: 'u_emp_a', employeeId: 'EMPA1', name: 'Emp ProjectA', role: 'User', shift: 'General', enabled: true, ...empCreds },
      { id: 'u_emp_b', employeeId: 'EMPB1', name: 'Emp ProjectB', role: 'User', shift: 'General', enabled: true, ...empCreds }
    ],
    projects: [
      { id: 'proj-ziply-permit', name: 'Project Alpha', code: 'ALPHA', status: 'active', isDefault: true, memberUserIds: ['u_admin', 'u_mod_a', 'u_emp_a'], taskCategories: [], jobFields: [] },
      { id: 'proj-beta', name: 'Project Beta', code: 'BETA', status: 'active', isDefault: false, memberUserIds: ['u_admin', 'u_emp_b'], taskCategories: [], jobFields: [] }
    ],
    jobs: [],
    activityLogs: [],
    attendanceLogs: [
      {
        id: 'att_a_overdue',
        userId: 'u_emp_a',
        userName: 'Emp ProjectA',
        date: '2026-12-19',
        shift: 'General',
        punchIn: new Date(Date.now() - 14 * 3600000).toISOString(),
        punchOut: null,
        scheduledHours: 9,
        workedHours: 0,
        overtimeHours: 0
      },
      {
        id: 'att_b_overdue',
        userId: 'u_emp_b',
        userName: 'Emp ProjectB',
        date: '2026-12-19',
        shift: 'General',
        punchIn: new Date(Date.now() - 14 * 3600000).toISOString(),
        punchOut: null,
        scheduledHours: 9,
        workedHours: 0,
        overtimeHours: 0
      }
    ],
    leaveRecords: [],
    forecastPlans: [],
    personalTasks: [],
    guidelines: [],
    notifications: [],
    persistentNotifications: [],
    adminAuditLogs: [],
    helpPosts: [],
    sessions: []
  };
  fs.writeFileSync(dbPath, JSON.stringify(initialDb, null, 2));

  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: tmpDir,
      SESSION_SECRET: 'test-summary-secret-key',
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`${baseUrl}/healthz`);
        if (res.ok) { ready = true; break; }
      } catch (_) {}
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'Server should start cleanly');

    const login = async (employeeId, password, projectId) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId, password, projectId })
      });
      const json = await res.json();
      const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
      return { status: res.status, json, cookie };
    };

    const unauthRes = await fetch(`${baseUrl}/api/admin/project-summary`);
    assert.equal(unauthRes.status, 401);

    const modLogin = await login('MOD100', 'ModPass!9', 'proj-ziply-permit');
    assert.equal(modLogin.status, 200);
    assert.ok(Array.isArray(modLogin.json.state.activeProject.memberUserIds), 'Moderator should receive activeProject.memberUserIds');
    assert.deepEqual(modLogin.json.state.activeProject.memberUserIds.slice().sort(), ['u_admin', 'u_emp_a', 'u_mod_a']);

    const empLogin = await login('EMPA1', 'EmpPass!9', 'proj-ziply-permit');
    assert.equal(empLogin.status, 200);
    assert.equal(empLogin.json.state.activeProject.memberUserIds, undefined, 'Regular users must not receive memberUserIds');

    // Non-Admins get 403 on project-summary routes
    assert.equal((await fetch(`${baseUrl}/api/admin/project-summary`, { headers: { Cookie: modLogin.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/admin/project-summary`, { headers: { Cookie: empLogin.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/admin/project-summary/forecast`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: modLogin.cookie },
      body: JSON.stringify({ projectId: 'proj-ziply-permit', month: '2026-12', monthlyTarget: 9 })
    })).status, 403);

    // Moderator project-wise boundaries on leaves & attendance
    const modLeaveB = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: modLogin.cookie },
      body: JSON.stringify({ userId: 'u_emp_b', startDate: '2026-12-21', type: 'PL' })
    });
    assert.equal(modLeaveB.status, 403, 'Moderator cannot mark leave for employee in another project');

    const modLeaveA = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: modLogin.cookie },
      body: JSON.stringify({ userId: 'u_emp_a', startDate: '2026-12-21', type: 'P', note: 'Alpha shift' })
    });
    assert.equal(modLeaveA.status, 201);

    const modForceB = await fetch(`${baseUrl}/api/attendance/att_b_overdue/force-punch-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: modLogin.cookie },
      body: JSON.stringify({ punchOut: new Date().toISOString(), reason: 'Cross-project attempt' })
    });
    assert.equal(modForceB.status, 403, 'Moderator cannot force punch out employee in another project');

    // Moderator bulk overdue only punches out Alpha's overdue session, leaving Beta's active session intact!
    const modBulkOverdue = await fetch(`${baseUrl}/api/attendance/force-punch-out-overdue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: modLogin.cookie },
      body: JSON.stringify({ reason: 'Project Alpha shift cleanup' })
    });
    assert.equal(modBulkOverdue.status, 200);
    const modBulkJson = await modBulkOverdue.json();
    assert.equal(modBulkJson.count, 1);
    const attA = modBulkJson.state.attendanceLogs.find(a => a.id === 'att_a_overdue');
    const attB = modBulkJson.state.attendanceLogs.find(a => a.id === 'att_b_overdue');
    assert.ok(attA.punchOut, 'Project Alpha overdue session must be closed');
    assert.equal(attB.punchOut, null, 'Project Beta session must stay untouched');

    // Admin can fetch project summary & update/reset project forecast target
    const adminLogin = await login('ADM100', 'AdminPass!9', 'proj-beta');
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.state.activeProjectId, 'proj-beta');

    const adminSummaryRes = await fetch(`${baseUrl}/api/admin/project-summary?month=2026-12`, {
      headers: { Cookie: adminLogin.cookie }
    });
    assert.equal(adminSummaryRes.status, 200);
    const adminSummaryJson = await adminSummaryRes.json();
    assert.equal(adminSummaryJson.ok, true);
    assert.equal(adminSummaryJson.summary.projects.length, 2);

    const setForecastRes = await fetch(`${baseUrl}/api/admin/project-summary/forecast`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminLogin.cookie },
      body: JSON.stringify({ projectId: 'proj-beta', month: '2026-12', monthlyTarget: 14 })
    });
    assert.equal(setForecastRes.status, 200);
    const setForecastJson = await setForecastRes.json();
    assert.equal(setForecastJson.state.activeProjectId, 'proj-beta', 'Admin active project must remain preserved');
    const betaSummary = setForecastJson.summary.projects.find(p => p.id === 'proj-beta');
    assert.equal(betaSummary.forecast.projectTarget, 14);

    // Admin marking leave in Beta must also keep Admin on proj-beta
    const adminLeaveB = await fetch(`${baseUrl}/api/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminLogin.cookie },
      body: JSON.stringify({ userId: 'u_emp_b', startDate: '2026-12-22', type: 'PL' })
    });
    assert.equal(adminLeaveB.status, 201);
    const adminLeaveJson = await adminLeaveB.json();
    assert.equal(adminLeaveJson.state.activeProjectId, 'proj-beta');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Frontend wires Project Summary in Administration and project-wise Leave/Attendance filtering', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
  const summaryJs = fs.readFileSync(path.join(root, 'public', 'project-summary.js'), 'utf8');

  assert.match(indexHtml, /\/project-summary\.js\?v=/);
  assert.match(swJs, /\/project-summary\.js\?v=/);
  assert.match(appJs, /id:\s*'project-summary',\s*label:\s*'Project Summary'/);
  assert.match(appJs, /window\.FiberOpsProjectSummary\?\.renderProjectSummaryTab\(\)/);
  assert.match(appJs, /window\.FiberOpsProjectSummary\.bindProjectSummaryEvents\(\)/);
  assert.match(appJs, /window\.FiberOpsProjectSummary\.invalidateCache\(\)/);
  assert.match(appJs, /function getActiveProjectMemberIdSet\(/);
  assert.match(appJs, /getActiveProjectMemberIdSet\(\)/);
  assert.match(summaryJs, /\/api\/admin\/project-summary/);
  assert.match(summaryJs, /data-ps-main-tab="portfolio"/);
  assert.match(summaryJs, /data-ps-project-tab=/);
  assert.match(summaryJs, /ps-chart-portfolio-jobs/);
  assert.match(summaryJs, /ps-chart-portfolio-resources/);
  assert.match(summaryJs, /ps-chart-proj-job-status/);
  assert.match(summaryJs, /data-no-column-tools="true"/);
  assert.doesNotMatch(summaryJs, /Open Tasks|Completed Tasks|% tasks|tpl tasks/);
});
