'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SETUP_KEY = 'fiberops-test-setup-key-2026-keep-private';
const TEST_DATABASE_URL = process.env.FIBEROPS_TEST_DATABASE_URL || '';
if (TEST_DATABASE_URL && process.env.FIBEROPS_ALLOW_TEST_DB_RESET !== 'true') {
  throw new Error('FIBEROPS_TEST_DATABASE_URL is destructive: set FIBEROPS_ALLOW_TEST_DB_RESET=true only for a disposable test database.');
}
const ADMIN_PASSWORD = 'A7!'; // Short passwords are allowed when non-empty and not numeric-only sequences.
const EMPLOYEE_PASSWORD = 'B2#';

async function freePort() {
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

function cookieFrom(response) {
  const header = response.headers.get('set-cookie') || '';
  const match = header.match(/fiberops_session=[^;]+/);
  assert.ok(match, 'Expected the server to issue an HTTP-only session cookie');
  return match[0];
}

function seedState() {
  return {
    jobs: [{
      id: 'job-001', state: 'Texas', cityName: 'Austin', projectNumber: 'PRJ-TEST-001',
      hubId: 'HUB-AUS-01', infiniumId: 'INF-001', clliCode: 'AUSTTX01DS0',
      receivedDate: '2026-12-01', dueDate: '2026-12-10', inputDataPath: '/input/project-001',
      outputFilePath: '', status: 'Not Started', createdBy: 'Test Admin',
      createdAt: new Date().toISOString(), tasks: [{
        id: 'task-001', category: 'Basemap', subgroup: 'Basemap Features', name: 'EOP Line',
        status: 'Not Started', filePath: '', note: '', updatedBy: '', updatedAt: '',
        locked: false, assignedTo: ''
      }, {
        id: 'task-002', category: 'Basemap', subgroup: 'Basemap Features', name: 'Centerline',
        status: 'Not Started', filePath: '', note: '', updatedBy: '', updatedAt: '',
        locked: false, assignedTo: ''
      }]
    }],
    activityLogs: [],
    attendanceLogs: []
  };
}

async function send(base, route, { method = 'GET', cookie, body } = {}) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

function statePayload(serverState) {
  return {
    jobs: structuredClone(serverState.jobs),
    activityLogs: structuredClone(serverState.activityLogs),
    attendanceLogs: structuredClone(serverState.attendanceLogs)
  };
}

function activity(user, action, projectNumber, taskName, oldStatus, newStatus, note = '') {
  return {
    id: `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(), userName: user.name, userRole: user.role,
    action, projectNumber, taskName, oldStatus, newStatus, filePath: '', note
  };
}

test('cloud security, login, roles, audit trail, attendance, revision checks and static assets', async t => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fiberops-test-'));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env, PORT: String(port), DATA_DIR: dataDir, SETUP_KEY,
      DATABASE_URL: TEST_DATABASE_URL,
      FIBEROPS_TEST_RESET_DB: TEST_DATABASE_URL ? '1' : '0',
      NODE_ENV: 'test', TRUST_PROXY: '0', APP_TIME_ZONE: 'Asia/Kolkata'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let childOutput = '';
  child.stdout.on('data', chunk => { childOutput += chunk.toString(); });
  child.stderr.on('data', chunk => { childOutput += chunk.toString(); });
  t.after(() => {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${base}/healthz`);
      if (response.ok) { ready = true; break; }
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  assert.ok(ready, `Server did not become ready. Output: ${childOutput}`);

  const health = await fetch(`${base}/healthz`);
  assert.equal(health.status, 200);
  const csp = health.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  const appJs = await fetch(`${base}/app.js?v=2.4.3.0`);
  assert.equal(appJs.status, 200);
  assert.match(appJs.headers.get('cache-control') || '', /max-age=31536000, immutable/, 'versioned bundles should be cached immutably');
  const appSource = await appJs.text();
  assert.match(appSource, /initializeApp\(\)/);
  assert.match(appSource, /function isoDaysOffset\(/, 'local date helper must exist for New Job defaults');
  assert.match(appSource, /closest\('#new-job-btn'\)/, 'New Job click handler must use delegated event handling');
  assert.match(appSource, /function openDeleteJobModal\(/, 'Admin job deletion confirmation modal should exist');
  assert.match(appSource, /function renderTodoTab\(/, 'employees should have a personal To-Do page');
  assert.match(appSource, /function renderBootSplash\(/, 'application should show an animated boot splash');
  assert.match(appSource, /function renderTodoTab\(/, 'employees should have a personal To-Do page');
  assert.match(appSource, /data-delete-job/, 'Admin should have a delete action in the jobs list');
  assert.match(appSource, /Permanently Delete Job\?/, 'Delete must warn about permanent removal');
  assert.match(appSource, /first user to update the status will automatically own this task/, 'unassigned tasks must explain automatic ownership');
  assert.match(appSource, /Boolean\(t\.assignedTo\) && t\.assignedTo !== u\.id/, 'unassigned task status dropdown must remain enabled for employees');
  const indexResponse = await fetch(`${base}/`);
  assert.match(indexResponse.headers.get('cache-control') || '', /no-cache/, 'HTML shell must revalidate after every release');
  const indexHtml = await indexResponse.text();
  assert.match(indexHtml, /fiber-modal-in/, 'modal transition styles should be served');
  assert.match(indexHtml, /prefers-reduced-motion/, 'animations must respect reduced-motion preferences');
  assert.match(indexHtml, /fiberops-logo\.png/, 'application should serve its branded logo');
  const logoResponse = await fetch(`${base}/assets/fiberops-logo.png`);
  assert.equal(logoResponse.status, 200, 'the generated FiberOps logo should be served');
  assert.match(logoResponse.headers.get('content-type') || '', /image\/png/);

  const unauth = await send(base, '/api/state');
  assert.equal(unauth.response.status, 401);

  const emptyPasswordSetup = await send(base, '/api/setup', {
    method: 'POST', body: {
      setupKey: SETUP_KEY, employeeId: 'ADM-EMPTY', name: 'Empty Password Admin',
      password: '   ', initialState: seedState()
    }
  });
  assert.equal(emptyPasswordSetup.response.status, 400);
  assert.match(emptyPasswordSetup.data.error, /cannot be empty/i);

  const sequentialPasswordSetup = await send(base, '/api/setup', {
    method: 'POST', body: {
      setupKey: SETUP_KEY, employeeId: 'ADM-SEQUENCE', name: 'Sequential Password Admin',
      password: '123456', initialState: seedState()
    }
  });
  assert.equal(sequentialPasswordSetup.response.status, 400);
  assert.match(sequentialPasswordSetup.data.error, /consecutive numbers/i);

  const setup = await send(base, '/api/setup', {
    method: 'POST', body: {
      setupKey: SETUP_KEY, employeeId: 'ADM-001', name: 'Test Admin',
      password: ADMIN_PASSWORD, initialState: seedState()
    }
  });
  assert.equal(setup.response.status, 200, JSON.stringify(setup.data));
  assert.equal(ADMIN_PASSWORD.length, 3, 'integration setup deliberately verifies a short password');
  const adminCookie = cookieFrom(setup.response);
  assert.equal(setup.data.user.role, 'Admin');
  assert.ok(!('passwordHash' in setup.data.user));
  assert.ok(!('passwordSalt' in setup.data.user));

  const repeatedSetup = await send(base, '/api/setup', {
    method: 'POST', body: { setupKey: SETUP_KEY, employeeId: 'ADM-002', name: 'Second Admin', password: ADMIN_PASSWORD, initialState: seedState() }
  });
  assert.equal(repeatedSetup.response.status, 409);

  // Regression: the New Job form must be able to persist a complete 48-task job.
  const newJobId = 'job-created-through-ui';
  const newJob = {
    id: newJobId, state: 'Texas', cityName: 'Houston', projectNumber: 'PRJ-NEW-001',
    hubId: 'HUB-HOU-01', infiniumId: 'INF-NEW-001', clliCode: 'HOUSTTX01DS0',
    receivedDate: '2026-12-05', dueDate: '2026-12-12', inputDataPath: '/input/new-project',
    outputFilePath: '', status: 'Not Started', archivedAt: null, createdBy: 'Test Admin',
    createdAt: new Date().toISOString(),
    tasks: Array.from({ length: 48 }, (_, index) => ({
      id: `${newJobId}-t-${index + 1}`, category: 'Test Category', subgroup: 'Test Subgroup',
      name: `Test Task ${index + 1}`, status: 'Not Started', filePath: '', note: '',
      updatedBy: '', updatedAt: '', locked: false, assignedTo: ''
    }))
  };
  const createJobPayload = statePayload(setup.data.state);
  createJobPayload.jobs.push(newJob);
  createJobPayload.activityLogs.unshift(activity(setup.data.user, 'Job Created', newJob.projectNumber, 'All 48 Tasks', '—', newJob.status, 'Created by Test Admin'));
  const createJob = await send(base, '/api/state', {
    method: 'POST', cookie: adminCookie,
    body: { state: createJobPayload, baseRevision: setup.data.state.revision }
  });
  assert.equal(createJob.response.status, 200, JSON.stringify(createJob.data));
  const createdJob = createJob.data.state.jobs.find(job => job.id === newJobId);
  assert.ok(createdJob, 'new job should be returned by the authoritative server state');
  assert.equal(createdJob.tasks.length, 48, 'new job should contain all 48 standard task slots');
  assert.equal(createJob.data.state.activityLogs[0].action, 'Job Created');

  const duplicateJobPayload = statePayload(createJob.data.state);
  duplicateJobPayload.jobs.push({ ...structuredClone(newJob), id: 'job-duplicate-project' });
  duplicateJobPayload.activityLogs.unshift(activity(setup.data.user, 'Job Created', newJob.projectNumber, 'All 48 Tasks', '—', newJob.status, 'Duplicate attempt'));
  const duplicateJob = await send(base, '/api/state', {
    method: 'POST', cookie: adminCookie,
    body: { state: duplicateJobPayload, baseRevision: createJob.data.state.revision }
  });
  assert.equal(duplicateJob.response.status, 403, 'duplicate project numbers must be rejected');

  const createUser = await send(base, '/api/users', {
    method: 'POST', cookie: adminCookie,
    body: { name: 'Test Employee', employeeId: 'EMP-001', initials: 'TE', role: 'User', shift: 'General' }
  });
  assert.equal(createUser.response.status, 201, JSON.stringify(createUser.data));
  assert.ok(createUser.data.temporaryPassword);
  assert.ok(!JSON.stringify(createUser.data.state).includes('passwordHash'));
  let employee = createUser.data.user;

  // Typed Admin Data Management exports and restores are isolated by type.
  const projectExportResponse = await fetch(`${base}/api/admin/data/projects/download`, { headers: { Cookie: adminCookie } });
  assert.equal(projectExportResponse.status, 200);
  const projectExport = await projectExportResponse.json();
  assert.equal(projectExport.format, 'fiberops-project-data-backup');
  assert.ok(projectExport.data.jobs.some(job => job.id === newJobId));
  assert.ok(Array.isArray(projectExport.data.forecastPlans));
  assert.ok(!('users' in projectExport.data));
  const userExportResponse = await fetch(`${base}/api/admin/data/users/download`, { headers: { Cookie: adminCookie } });
  assert.equal(userExportResponse.status, 200);
  const userExport = await userExportResponse.json();
  assert.equal(userExport.format, 'fiberops-user-data-backup');
  assert.ok(userExport.data.users.some(user => user.id === employee.id && user.passwordHash && user.passwordSalt));
  assert.ok(Array.isArray(userExport.data.attendanceLogs));
  assert.ok(!('sessions' in userExport.data));
  assert.ok(!('jobs' in userExport.data));
  const wrongTypedRestore = await send(base, '/api/admin/data/projects/restore', { method: 'POST', cookie: adminCookie, body: userExport });
  assert.equal(wrongTypedRestore.response.status, 400, 'Project restore must reject a User Data backup');
  const projectRestore = await send(base, '/api/admin/data/projects/restore', { method: 'POST', cookie: adminCookie, body: projectExport });
  assert.equal(projectRestore.response.status, 200, JSON.stringify(projectRestore.data));
  assert.ok(projectRestore.data.state.jobs.some(job => job.id === newJobId));
  const userRestore = await send(base, '/api/admin/data/users/restore', { method: 'POST', cookie: adminCookie, body: userExport });
  assert.equal(userRestore.response.status, 200, JSON.stringify(userRestore.data));
  assert.ok(userRestore.data.state.users.some(user => user.id === employee.id));
  assert.match(userRestore.data.message, /safety copy was created/i);
  const editProfile = await send(base, `/api/users/${employee.id}`, {
    method: 'PATCH', cookie: adminCookie,
    body: { name: 'Edited Test Employee', employeeId: 'EMP-001-EDIT', initials: 'ETE' }
  });
  assert.equal(editProfile.response.status, 200, JSON.stringify(editProfile.data));
  assert.equal(editProfile.data.user.id, employee.id, 'editing details must preserve the stable account ID');
  assert.equal(editProfile.data.user.name, 'Edited Test Employee');
  assert.equal(editProfile.data.user.employeeId, 'EMP-001-EDIT');
  assert.equal(editProfile.data.user.initials, 'ETE');
  assert.ok(editProfile.data.state.activityLogs.some(log => log.action === 'User Details Updated'), 'profile edits must be audited');
  employee = editProfile.data.user;
  assert.equal(createUser.data.state.activityLogs[0].action, 'User Created', 'account creation is audited by the server');

  // Unassigned tasks are claimed automatically by the first employee who changes status.

  const employeeLogin = await send(base, '/api/auth/login', {
    method: 'POST', body: { employeeId: employee.employeeId, password: createUser.data.temporaryPassword }
  });
  assert.equal(employeeLogin.response.status, 200);
  const employeeCookie = cookieFrom(employeeLogin.response);
  assert.equal(employeeLogin.data.user.mustChangePassword, true);
  const forbiddenProjectBackup = await fetch(`${base}/api/admin/data/projects/download`, { headers: { Cookie: employeeCookie } });
  assert.equal(forbiddenProjectBackup.status, 403, 'ordinary employees cannot download Project Data backups');
  const forbiddenUserRestore = await send(base, '/api/admin/data/users/restore', { method: 'POST', cookie: employeeCookie, body: {} });
  assert.equal(forbiddenUserRestore.response.status, 403, 'ordinary employees cannot restore User Data');
  const blockedBeforePassword = await send(base, '/api/state', { cookie: employeeCookie });
  assert.equal(blockedBeforePassword.response.status, 428);

  const setPassword = await send(base, '/api/auth/password', {
    method: 'POST', cookie: employeeCookie, body: { newPassword: EMPLOYEE_PASSWORD }
  });
  assert.equal(setPassword.response.status, 200, JSON.stringify(setPassword.data));
  assert.equal(EMPLOYEE_PASSWORD.length, 3, 'integration password change deliberately verifies a short password');
  assert.equal(setPassword.data.user.mustChangePassword, false);
  const employeeStateResult = await send(base, '/api/state', { cookie: employeeCookie });
  assert.equal(employeeStateResult.response.status, 200);
  let employeeState = employeeStateResult.data.state;

  // Manager assignments generate a persistent, employee-scoped notification.
  const adminBeforeAssign = await send(base, '/api/state', { cookie: adminCookie });
  assert.equal(adminBeforeAssign.response.status, 200);
  const assignmentPayload = statePayload(adminBeforeAssign.data.state);
  const assignmentJob = assignmentPayload.jobs.find(job => job.projectNumber === 'PRJ-NEW-001');
  const assignmentTask = assignmentJob.tasks[47];
  assignmentTask.assignedTo = employee.id;
  assignmentPayload.activityLogs.unshift(activity(setup.data.user, 'Task Assigned', assignmentJob.projectNumber, assignmentTask.name, 'Unassigned', employee.name, 'Assigned for testing online notification.'));
  const assignmentSave = await send(base, '/api/state', {
    method: 'POST', cookie: adminCookie,
    body: { state: assignmentPayload, baseRevision: adminBeforeAssign.data.state.revision }
  });
  assert.equal(assignmentSave.response.status, 200, JSON.stringify(assignmentSave.data));
  const pendingAssignments = await send(base, '/api/my/assignment-notifications', { cookie: employeeCookie });
  assert.equal(pendingAssignments.response.status, 200);
  assert.ok(pendingAssignments.data.notifications.some(item => item.taskId === assignmentTask.id && item.userId === employee.id), 'assigned employee should receive a pending assignment notification');
  const notificationId = pendingAssignments.data.notifications.find(item => item.taskId === assignmentTask.id).id;
  const acknowledgeAssignment = await send(base, '/api/my/assignment-notifications/ack', {
    method: 'POST', cookie: employeeCookie, body: { ids: [notificationId] }
  });
  assert.equal(acknowledgeAssignment.response.status, 200);
  assert.equal(acknowledgeAssignment.data.acknowledged, 1);
  const unrelatedEmployeeNotification = await send(base, '/api/my/assignment-notifications/ack', {
    method: 'POST', cookie: employeeCookie, body: { ids: ['notification-for-another-user'] }
  });
  assert.equal(unrelatedEmployeeNotification.response.status, 200);
  employeeState = (await send(base, '/api/state', { cookie: employeeCookie })).data.state;

  const forbiddenExcelExport = await fetch(`${base}/api/export.xlsx`, { headers: { Cookie: employeeCookie } });
  assert.equal(forbiddenExcelExport.status, 403, 'full workspace Excel export is restricted to Admin');
  const adminExcelExport = await fetch(`${base}/api/export.xlsx`, { headers: { Cookie: adminCookie } });
  assert.equal(adminExcelExport.status, 200);
  assert.match(adminExcelExport.headers.get('content-type') || '', /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  assert.match(adminExcelExport.headers.get('content-disposition') || '', /FiberOps-Workspace-.*\.xlsx/);
  const excelBytes = Buffer.from(await adminExcelExport.arrayBuffer());
  assert.equal(excelBytes.subarray(0, 2).toString('hex'), '504b', 'Excel download must be a real XLSX ZIP container');

  const roleEscalation = await send(base, `/api/users/${employee.id}`, {
    method: 'PATCH', cookie: employeeCookie, body: { shift: 'Night' }
  });
  assert.equal(roleEscalation.response.status, 403);
  const forbiddenProfileEdit = await send(base, `/api/users/${employee.id}`, {
    method: 'PATCH', cookie: employeeCookie, body: { name: 'Hacked Employee Name' }
  });
  assert.equal(forbiddenProfileEdit.response.status, 403, 'non-admin users cannot edit employee profile details');

  // Permanent job deletion is restricted to Admin and requires an exact project-number confirmation.
  const employeeDeleteAttempt = await send(base, '/api/jobs/job-created-through-ui', {
    method: 'DELETE', cookie: employeeCookie, body: { confirmation: 'PRJ-NEW-001' }
  });
  assert.equal(employeeDeleteAttempt.response.status, 403, 'ordinary employees must not delete jobs');
  const wrongDeleteConfirmation = await send(base, '/api/jobs/job-created-through-ui', {
    method: 'DELETE', cookie: adminCookie, body: { confirmation: 'WRONG-PROJECT' }
  });
  assert.equal(wrongDeleteConfirmation.response.status, 400, 'deletion must require exact project-number confirmation');

  const forgedAdminEvent = statePayload(employeeState);
  forgedAdminEvent.activityLogs.unshift(activity(employee, 'User Removed', 'Admin', 'Someone Else', 'User', 'Removed'));
  const fakeAudit = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: forgedAdminEvent, baseRevision: employeeState.revision }
  });
  assert.equal(fakeAudit.response.status, 403);

  let payload = statePayload(employeeState);
  payload.jobs[0].outputFilePath = '\\\\NAS01\\Projects\\PRJ-TEST-001\\Output';
  payload.activityLogs.unshift(activity(employee, 'Job Output Path Updated', 'PRJ-TEST-001', 'Job Level', 'Not Started', 'Not Started', 'Shared output folder saved by employee'));
  const employeeOutputPath = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(employeeOutputPath.response.status, 200, JSON.stringify(employeeOutputPath.data));
  assert.equal(employeeOutputPath.data.state.jobs[0].outputFilePath, '\\\\NAS01\\Projects\\PRJ-TEST-001\\Output');
  assert.ok(employeeOutputPath.data.state.activityLogs.some(log => log.action === 'Job Output Path Updated' && log.userName === employee.name), 'employee output path changes must be audited');
  employeeState = employeeOutputPath.data.state;

  payload = statePayload(employeeState);
  payload.jobs[0].status = 'Completed';
  const forbiddenJobStatus = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(forbiddenJobStatus.response.status, 403);

  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].status = 'In Progress';
  payload.jobs[0].tasks[0].updatedBy = employee.name;
  // Deliberately leave assignedTo empty: the server must claim the task for this user.
  payload.activityLogs.unshift(activity(employee, 'Task Status Updated', 'PRJ-TEST-001', 'EOP Line', 'Not Started', 'In Progress'));
  const updateTask = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(updateTask.response.status, 200, JSON.stringify(updateTask.data));
  employeeState = updateTask.data.state;
  assert.equal(employeeState.jobs[0].tasks[0].updatedBy, employee.name);
  assert.equal(employeeState.jobs[0].tasks[0].assignedTo, employee.id, 'first status update must automatically assign the task to the acting user');
  assert.ok(employeeState.activityLogs.some(log => log.action === 'Task Auto-Assigned' && log.taskName === 'EOP Line' && log.userName === employee.name), 'automatic task claim must be recorded in server audit history');

  // Regression: each supported first-status transition must auto-claim the task
  // without demanding a manual Task Assigned log from the browser.
  const firstClaimStatuses = ['In Progress', 'Have Doubt', 'QC Required', 'Need Query Raise'];
  for (let index = 0; index < firstClaimStatuses.length; index++) {
    const status = firstClaimStatuses[index];
    const payloadForStatus = statePayload(employeeState);
    const targetJob = payloadForStatus.jobs.find(job => job.projectNumber === 'PRJ-NEW-001');
    const targetTask = targetJob.tasks[index];
    targetTask.status = status;
    targetTask.assignedTo = employee.id;
    if (status === 'Have Doubt' || status === 'Need Query Raise') targetTask.note = `Test note for ${status}`;
    payloadForStatus.activityLogs.unshift(activity(employee, 'Task Status Updated', targetJob.projectNumber, targetTask.name, 'Not Started', status, targetTask.note));
    const responseForStatus = await send(base, '/api/state', {
      method: 'POST', cookie: employeeCookie,
      body: { state: payloadForStatus, baseRevision: employeeState.revision }
    });
    assert.equal(responseForStatus.response.status, 200, `${status} first update should save: ${JSON.stringify(responseForStatus.data)}`);
    const savedTarget = responseForStatus.data.state.jobs.find(job => job.projectNumber === 'PRJ-NEW-001').tasks[index];
    assert.equal(savedTarget.assignedTo, employee.id, `${status} should automatically assign the task to the first updater`);
    assert.ok(responseForStatus.data.state.activityLogs.some(log => log.action === 'Task Auto-Assigned' && log.projectNumber === 'PRJ-NEW-001' && log.taskName === targetTask.name), `${status} should append a server-owned auto-assignment audit record`);
    employeeState = responseForStatus.data.state;
  }

  // A second employee can claim a different unassigned task, but cannot take over the first employee's task.
  const createSecondUser = await send(base, '/api/users', {
    method: 'POST', cookie: adminCookie,
    body: { name: 'Second Employee', employeeId: 'EMP-002', initials: 'SE', role: 'User', shift: 'General' }
  });
  assert.equal(createSecondUser.response.status, 201, JSON.stringify(createSecondUser.data));
  const duplicateEditedEmployeeId = await send(base, `/api/users/${createSecondUser.data.user.id}`, {
    method: 'PATCH', cookie: adminCookie, body: { employeeId: employee.employeeId }
  });
  assert.equal(duplicateEditedEmployeeId.response.status, 409, 'edited Employee IDs must remain unique');
  const secondLogin = await send(base, '/api/auth/login', {
    method: 'POST', body: { employeeId: 'EMP-002', password: createSecondUser.data.temporaryPassword }
  });
  assert.equal(secondLogin.response.status, 200);
  const secondCookie = cookieFrom(secondLogin.response);
  const secondPassword = await send(base, '/api/auth/password', {
    method: 'POST', cookie: secondCookie, body: { newPassword: 'SecondEmployee#2026' }
  });
  assert.equal(secondPassword.response.status, 200);
  const secondState = secondPassword.data.state;
  const secondClaimPayload = statePayload(secondState);
  secondClaimPayload.jobs[0].tasks[1].status = 'In Progress';
  secondClaimPayload.activityLogs.unshift(activity(secondLogin.data.user, 'Task Status Updated', 'PRJ-TEST-001', 'Centerline', 'Not Started', 'In Progress'));
  const secondClaim = await send(base, '/api/state', {
    method: 'POST', cookie: secondCookie,
    body: { state: secondClaimPayload, baseRevision: secondState.revision }
  });
  assert.equal(secondClaim.response.status, 200, JSON.stringify(secondClaim.data));
  assert.equal(secondClaim.data.state.jobs[0].tasks[1].assignedTo, secondLogin.data.user.id, 'second user must automatically claim the unassigned task they update');

  const secondUserOutputPayload = statePayload(secondClaim.data.state);
  secondUserOutputPayload.jobs[0].outputFilePath = 'https://files.example.test/PRJ-TEST-001/output';
  secondUserOutputPayload.activityLogs.unshift(activity(secondLogin.data.user, 'Job Output Path Updated', 'PRJ-TEST-001', 'Job Level', 'Not Started', 'Not Started', 'Updated by second employee'));
  const secondUserOutputUpdate = await send(base, '/api/state', {
    method: 'POST', cookie: secondCookie,
    body: { state: secondUserOutputPayload, baseRevision: secondClaim.data.state.revision }
  });
  assert.equal(secondUserOutputUpdate.response.status, 200, JSON.stringify(secondUserOutputUpdate.data));
  assert.equal(secondUserOutputUpdate.data.state.jobs[0].outputFilePath, 'https://files.example.test/PRJ-TEST-001/output', 'a second ordinary employee can update the shared output path too');

  const hijackPayload = statePayload(secondUserOutputUpdate.data.state);
  hijackPayload.jobs[0].tasks[0].status = 'QC Required';
  hijackPayload.activityLogs.unshift(activity(secondLogin.data.user, 'Task Status Updated', 'PRJ-TEST-001', 'EOP Line', 'In Progress', 'QC Required'));
  const hijackAttempt = await send(base, '/api/state', {
    method: 'POST', cookie: secondCookie,
    body: { state: hijackPayload, baseRevision: secondUserOutputUpdate.data.state.revision }
  });
  assert.equal(hijackAttempt.response.status, 403, 'a user cannot update a task already assigned to another employee');

  // Refresh the first employee's view after the other employee claimed a task.
  const refreshedEmployeeState = await send(base, '/api/state', { cookie: employeeCookie });
  assert.equal(refreshedEmployeeState.response.status, 200);
  employeeState = refreshedEmployeeState.data.state;

  // A task can be marked as a query and later resolved with a recorded explanation.
  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].status = 'Need Query Raise';
  payload.jobs[0].tasks[0].note = 'Awaiting clarification from the client';
  const raiseQueryLog = activity(employee, 'Task Status Updated', 'PRJ-TEST-001', 'EOP Line', 'In Progress', 'Need Query Raise', 'Awaiting clarification from the client');
  // Simulate a busy/stale browser tab that missed earlier realtime audit entries.
  // The server must preserve its authoritative history and append this new event.
  const priorActivityIds = new Set(employeeState.activityLogs.map(log => log.id));
  payload.activityLogs = [raiseQueryLog];
  const raiseQuery = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(raiseQuery.response.status, 200, JSON.stringify(raiseQuery.data));
  assert.ok([...priorActivityIds].every(id => raiseQuery.data.state.activityLogs.some(log => log.id === id)), 'missing old entries in a stale client payload must not delete server audit history');
  assert.ok(raiseQuery.data.state.activityLogs.some(log => log.id === raiseQueryLog.id));
  employeeState = raiseQuery.data.state;

  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].status = 'In Progress';
  payload.jobs[0].tasks[0].note = 'Resolved: Client confirmed the pavement edge source';
  // Reordered object keys are semantically identical, including after Neon JSONB round-trips.
  if (payload.activityLogs.length) {
    const latestExisting = payload.activityLogs[0];
    payload.activityLogs[0] = Object.fromEntries(Object.entries(latestExisting).reverse());
  }
  payload.activityLogs.unshift(activity(employee, 'Query Resolved', 'PRJ-TEST-001', 'EOP Line', 'Need Query Raise', 'In Progress', 'Client confirmed the pavement edge source'));
  const resolveQuery = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(resolveQuery.response.status, 200, JSON.stringify(resolveQuery.data));
  employeeState = resolveQuery.data.state;

  // A client still cannot alter the contents of an existing audit record.
  const tamperedHistory = statePayload(employeeState);
  tamperedHistory.activityLogs[0].note = 'Forged audit content';
  const tamperedHistoryResponse = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: tamperedHistory, baseRevision: employeeState.revision }
  });
  assert.equal(tamperedHistoryResponse.response.status, 403);
  assert.match(tamperedHistoryResponse.data.error, /append-only/);

  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].assignedTo = '';
  payload.activityLogs.unshift(activity(employee, 'Task Assigned', 'PRJ-TEST-001', 'EOP Line', 'Test Employee', 'Unassigned'));
  const selfAssign = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(selfAssign.response.status, 403);

  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].name = 'Injected Task Name';
  const immutableTask = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(immutableTask.response.status, 403);

  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].status = 'Completed';
  payload.jobs[0].tasks[0].locked = true;
  payload.activityLogs.unshift(activity(employee, 'Task Completed', 'PRJ-TEST-001', 'EOP Line', 'In Progress', 'Completed'));
  const completeTask = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(completeTask.response.status, 200, JSON.stringify(completeTask.data));
  employeeState = completeTask.data.state;

  payload = statePayload(employeeState);
  payload.jobs[0].tasks[0].status = 'In Progress';
  payload.jobs[0].tasks[0].locked = false;
  const forbiddenReopen = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: payload, baseRevision: employeeState.revision }
  });
  assert.equal(forbiddenReopen.response.status, 403);

  // Archive/restore is a manager-only route and must preserve job data.
  const archiveJob = await send(base, '/api/jobs/job-001/archive', {
    method: 'PATCH', cookie: adminCookie, body: { archived: true }
  });
  assert.equal(archiveJob.response.status, 200, JSON.stringify(archiveJob.data));
  assert.ok(archiveJob.data.state.jobs[0].archivedAt);
  const restoreJob = await send(base, '/api/jobs/job-001/archive', {
    method: 'PATCH', cookie: adminCookie, body: { archived: false }
  });
  assert.equal(restoreJob.response.status, 200, JSON.stringify(restoreJob.data));
  assert.equal(restoreJob.data.state.jobs[0].archivedAt, null);

  const adminStateResult = await send(base, '/api/state', { cookie: adminCookie });
  assert.equal(adminStateResult.response.status, 200);
  let adminState = adminStateResult.data.state;
  payload = statePayload(adminState);
  payload.jobs[0].tasks[0].status = 'In Progress';
  payload.jobs[0].tasks[0].locked = false;
  payload.activityLogs.unshift(activity(setup.data.user, 'Task Reverted', 'PRJ-TEST-001', 'EOP Line', 'Completed', 'In Progress', 'Reopen after QC review'));
  const managerReopen = await send(base, '/api/state', {
    method: 'POST', cookie: adminCookie, body: { state: payload, baseRevision: adminState.revision }
  });
  assert.equal(managerReopen.response.status, 200, JSON.stringify(managerReopen.data));
  adminState = managerReopen.data.state;

  // A stale revision must be rejected rather than overwriting the other user's update.
  const stale = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: statePayload(employeeState), baseRevision: employeeState.revision }
  });
  assert.equal(stale.response.status, 409);

  // Employee attendance dates are calculated on the server's configured time zone.
  const punchIn = new Date().toISOString();
  const attendancePayload = statePayload(adminState);
  attendancePayload.attendanceLogs.push({
    id: 'att-test-001', userId: employee.id, userName: employee.name, shift: 'General',
    date: '2000-01-01', punchIn, punchOut: null, workedHours: 0, scheduledHours: 9.5, overtimeHours: 0
  });
  attendancePayload.activityLogs.unshift(activity(employee, 'Punch In', 'Attendance', 'General Shift', '—', 'Punched In'));
  const punch = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: attendancePayload, baseRevision: adminState.revision }
  });
  assert.equal(punch.response.status, 200, JSON.stringify(punch.data));
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(punchIn)).map(part => [part.type, part.value]));
  const expectedDate = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
  assert.equal(punch.data.state.attendanceLogs[0].date, expectedDate);

  const duplicateAttendancePayload = statePayload(punch.data.state);
  duplicateAttendancePayload.attendanceLogs.push({
    id: 'att-test-002', userId: employee.id, userName: employee.name, shift: 'General',
    date: expectedDate, punchIn: new Date().toISOString(), punchOut: null, workedHours: 0, scheduledHours: 9.5, overtimeHours: 0
  });
  const duplicatePunch = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: duplicateAttendancePayload, baseRevision: punch.data.state.revision }
  });
  assert.equal(duplicatePunch.response.status, 403);

  const punchOutPayload = statePayload(punch.data.state);
  punchOutPayload.attendanceLogs[0].punchOut = new Date().toISOString();
  punchOutPayload.activityLogs.unshift(activity(employee, 'Punch Out', 'Attendance', 'General Shift', 'Punched In', 'Punched Out'));
  const punchOut = await send(base, '/api/state', {
    method: 'POST', cookie: employeeCookie, body: { state: punchOutPayload, baseRevision: punch.data.state.revision }
  });
  assert.equal(punchOut.response.status, 200, JSON.stringify(punchOut.data));
  assert.ok(punchOut.data.state.attendanceLogs[0].punchOut);

  const logout = await send(base, '/api/auth/logout', { method: 'POST', cookie: employeeCookie });
  assert.equal(logout.response.status, 200);
  const afterLogout = await send(base, '/api/state', { cookie: employeeCookie });
  assert.equal(afterLogout.response.status, 401);

  const shiftChange = await send(base, `/api/users/${employee.id}`, {
    method: 'PATCH', cookie: adminCookie, body: { shift: 'Night' }
  });
  assert.equal(shiftChange.response.status, 200);
  assert.equal(shiftChange.data.state.activityLogs[0].action, 'Shift Assigned');

  const passwordReset = await send(base, `/api/users/${employee.id}/reset-password`, {
    method: 'POST', cookie: adminCookie, body: {}
  });
  assert.equal(passwordReset.response.status, 200);
  assert.equal(passwordReset.data.state.activityLogs[0].action, 'Password Reset');

  const removeUser = await send(base, `/api/users/${employee.id}`, {
    method: 'DELETE', cookie: adminCookie
  });
  assert.equal(removeUser.response.status, 200);
  assert.equal(removeUser.data.state.activityLogs[0].action, 'User Removed');
  assert.equal(removeUser.data.state.jobs[0].tasks[0].assignedTo, '');

  // Removing a user must not make retained attendance history block future workspace saves.
  const afterRemovalPayload = statePayload(removeUser.data.state);
  afterRemovalPayload.jobs[0].tasks[0].status = 'QC Required';
  afterRemovalPayload.activityLogs.unshift(activity(setup.data.user, 'Task Status Updated', 'PRJ-TEST-001', 'EOP Line', 'In Progress', 'QC Required'));
  const saveAfterRemoval = await send(base, '/api/state', {
    method: 'POST', cookie: adminCookie,
    body: { state: afterRemovalPayload, baseRevision: removeUser.data.state.revision }
  });
  assert.equal(saveAfterRemoval.response.status, 200, JSON.stringify(saveAfterRemoval.data));
  assert.equal(saveAfterRemoval.data.state.jobs[0].tasks[0].status, 'QC Required');
  assert.ok(saveAfterRemoval.data.state.attendanceLogs.some(a => a.userId === employee.id && a.punchOut), 'historical attendance should be retained');

  const deleteJob = await send(base, '/api/jobs/job-created-through-ui', {
    method: 'DELETE', cookie: adminCookie, body: { confirmation: 'PRJ-NEW-001' }
  });
  assert.equal(deleteJob.response.status, 200, JSON.stringify(deleteJob.data));
  assert.ok(!deleteJob.data.state.jobs.some(job => job.id === 'job-created-through-ui'), 'deleted job must be removed from workspace');
  assert.ok(deleteJob.data.state.activityLogs.some(log => log.action === 'Job Deleted' && log.projectNumber === 'PRJ-NEW-001'), 'delete audit record must be retained');
  const deleteAgain = await send(base, '/api/jobs/job-created-through-ui', {
    method: 'DELETE', cookie: adminCookie, body: { confirmation: 'PRJ-NEW-001' }
  });
  assert.equal(deleteAgain.response.status, 404, 'deleting the same job again must return not found');

  if (TEST_DATABASE_URL) {
    // Start a second process against the same isolated PostgreSQL database to prove
    // the workspace survives a server restart and is not held only in process memory.
    const secondPort = await freePort();
    const secondBase = `http://127.0.0.1:${secondPort}`;
    const secondChild = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env, PORT: String(secondPort), DATA_DIR: dataDir, SETUP_KEY,
        DATABASE_URL: TEST_DATABASE_URL, FIBEROPS_TEST_RESET_DB: '0',
        NODE_ENV: 'test', TRUST_PROXY: '0', APP_TIME_ZONE: 'Asia/Kolkata'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let secondOutput = '';
    secondChild.stdout.on('data', chunk => { secondOutput += chunk.toString(); });
    secondChild.stderr.on('data', chunk => { secondOutput += chunk.toString(); });
    try {
      let secondReady = false;
      for (let attempt = 0; attempt < 80; attempt++) {
        if (secondChild.exitCode !== null) break;
        try {
          const response = await fetch(`${secondBase}/healthz`);
          if (response.ok) { secondReady = true; break; }
        } catch (_) {}
        await new Promise(resolve => setTimeout(resolve, 125));
      }
      assert.ok(secondReady, `Second server did not become ready. Output: ${secondOutput}`);
      const setupStatus = await send(secondBase, '/api/setup/status');
      assert.equal(setupStatus.response.status, 200);
      assert.equal(setupStatus.data.setupRequired, false, 'workspace should remain initialized after restart');
      const restoredSession = await send(secondBase, '/api/auth/session', { cookie: adminCookie });
      assert.equal(restoredSession.response.status, 200);
      assert.equal(restoredSession.data.authenticated, true);
      assert.equal(restoredSession.data.state.jobs[0].projectNumber, 'PRJ-TEST-001');
      assert.ok(restoredSession.data.state.attendanceLogs.some(a => a.userId === employee.id), 'attendance history should survive a restart');
    } finally {
      secondChild.kill('SIGTERM');
    }
  }

});
