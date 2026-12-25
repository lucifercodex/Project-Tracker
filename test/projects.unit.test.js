'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_NAME,
  DEFAULT_PROJECT_CODE,
  DEFAULT_TASK_CATEGORIES,
  DEFAULT_JOB_FIELDS,
  countTemplateTasks,
  createBlankJobFields,
  normalizeProject,
  normalizeTaskCategories,
  normalizeJobFields,
  ensureProjectsState,
  userCanAccessProject,
  projectsForUser,
  resolveSessionProject,
  loginProjectOptions,
  publicProjectSummary,
  validateProjectsBackup,
  validateCustomFields,
  syncTemplateTasksToOpenJobs
} = require('../projects');
const { validateBackupData } = require('../backup-validation');

test('default template preserves all 48 tasks across 6 categories and 12 built-in fields', () => {
  assert.equal(DEFAULT_TASK_CATEGORIES.length, 6);
  assert.equal(countTemplateTasks(DEFAULT_TASK_CATEGORIES), 48);
  assert.equal(DEFAULT_JOB_FIELDS.length, 12);
});

test('ensureProjectsState migrates legacy jobs into Ziply Permit Project with zero data loss', () => {
  const db = {
    users: [{ id: 'u1', role: 'Admin' }, { id: 'u2', role: 'User' }],
    jobs: [
      { id: 'job-1', projectNumber: 'PRJ-001', tasks: [{ id: 't1', name: 'EOP Line' }] },
      { id: 'job-2', projectNumber: 'PRJ-002', tasks: [] }
    ],
    projects: []
  };
  ensureProjectsState(db);
  assert.equal(db.projects.length, 1);
  assert.equal(db.projects[0].id, DEFAULT_PROJECT_ID);
  assert.equal(db.projects[0].name, DEFAULT_PROJECT_NAME);
  assert.equal(db.projects[0].code, DEFAULT_PROJECT_CODE);
  assert.deepEqual(db.projects[0].memberUserIds, ['u1', 'u2']);
  assert.equal(db.jobs[0].projectId, DEFAULT_PROJECT_ID);
  assert.equal(db.jobs[1].projectId, DEFAULT_PROJECT_ID);
  assert.equal(db.jobs[0].tasks.length, 1);
});

test('userCanAccessProject and resolveSessionProject enforce strict Admin vs non-Admin isolation', () => {
  const admin = { id: 'u-admin', role: 'Admin' };
  const userA = { id: 'u-a', role: 'User' };
  const userB = { id: 'u-b', role: 'Moderator' };
  const db = {
    users: [admin, userA, userB],
    jobs: [],
    projects: [
      { id: DEFAULT_PROJECT_ID, name: 'Ziply', code: 'ZPP', status: 'active', isDefault: true, memberUserIds: ['u-a'] },
      { id: 'proj-frontier', name: 'Frontier', code: 'FFR', status: 'active', memberUserIds: ['u-b'] },
      { id: 'proj-old', name: 'Legacy', code: 'OLD', status: 'archived', memberUserIds: ['u-a', 'u-b'] }
    ]
  };
  ensureProjectsState(db);
  const [ziply, frontier, old] = db.projects;

  // Admin accesses everything including archived projects
  assert.equal(userCanAccessProject(admin, ziply), true);
  assert.equal(userCanAccessProject(admin, frontier), true);
  assert.equal(userCanAccessProject(admin, old), true);
  assert.equal(projectsForUser(db, admin).length, 3);
  assert.equal(resolveSessionProject(db, { activeProjectId: 'proj-old' }, admin).id, 'proj-old');

  // Non-Admins only access assigned active projects
  assert.equal(userCanAccessProject(userA, ziply), true);
  assert.equal(userCanAccessProject(userA, frontier), false);
  assert.equal(userCanAccessProject(userA, old), false);
  assert.deepEqual(projectsForUser(db, userA).map(p => p.id), [DEFAULT_PROJECT_ID]);
  assert.equal(resolveSessionProject(db, { activeProjectId: 'proj-frontier' }, userA).id, DEFAULT_PROJECT_ID);

  assert.equal(userCanAccessProject(userB, frontier), true);
  assert.equal(userCanAccessProject(userB, ziply), false);
  assert.equal(resolveSessionProject(db, { activeProjectId: DEFAULT_PROJECT_ID }, userB).id, 'proj-frontier');
});

test('loginProjectOptions returns only safe public metadata for active projects', () => {
  const db = {
    users: [{ id: 'u1', role: 'Admin' }],
    jobs: [{ id: 'j1', projectId: DEFAULT_PROJECT_ID, projectNumber: 'SECRET-1' }],
    projects: [
      { id: DEFAULT_PROJECT_ID, name: 'Ziply', code: 'ZPP', status: 'active', memberUserIds: ['u1'] },
      { id: 'proj-arch', name: 'Archived', code: 'ARC', status: 'archived', memberUserIds: ['u1'] }
    ]
  };
  const opts = loginProjectOptions(db);
  assert.equal(opts.length, 1);
  assert.deepEqual(Object.keys(opts[0]).sort(), ['code', 'id', 'name']);
  assert.equal(opts[0].id, DEFAULT_PROJECT_ID);
  assert.equal(opts[0].memberUserIds, undefined);
  const nonAdminSummary = publicProjectSummary(db.projects[0], 1, false);
  assert.equal(nonAdminSummary.memberUserIds, undefined);
  const adminSummary = publicProjectSummary(db.projects[0], 1, true);
  assert.deepEqual(adminSummary.memberUserIds, ['u1']);
});

test('normalizeTaskCategories deduplicates categories, subgroups, and tasks', () => {
  const cats = normalizeTaskCategories([
    { category: 'Survey', subgroups: [{ subgroup: 'Field', tasks: ['Pole Check', 'pole check', 'Span Check'] }] },
    { category: 'survey', subgroups: [{ subgroup: 'Other', tasks: ['Ignored'] }] }
  ]);
  assert.equal(cats.length, 1);
  assert.equal(cats[0].category, 'Survey');
  assert.deepEqual(cats[0].subgroups[0].tasks, ['Pole Check', 'Span Check']);
});

test('normalizeJobFields locks projectNumber visible+required and sanitizes custom fields', () => {
  const fields = normalizeJobFields([
    { key: 'projectNumber', label: 'Permit #', visible: false, required: false },
    { key: 'cf_permit_type', label: 'Permit Type', type: 'select', options: ['City', 'State', 'City'], visible: true, required: true },
    { key: 'cf_bad_type', label: 'Weird', type: 'script', visible: false, required: true }
  ]);
  const pn = fields.find(f => f.key === 'projectNumber');
  assert.equal(pn.visible, true);
  assert.equal(pn.required, true);
  assert.equal(pn.label, 'Permit #');

  const pt = fields.find(f => f.key === 'cf_permit_type');
  assert.equal(pt.type, 'select');
  assert.equal(pt.builtIn, false);
  assert.deepEqual(pt.options, ['City', 'State']);

  const bt = fields.find(f => f.key === 'cf_bad_type');
  assert.equal(bt.type, 'text');
  assert.equal(bt.visible, false);
  assert.equal(bt.required, false);

  // All 12 built-ins are always preserved
  for (const def of DEFAULT_JOB_FIELDS) {
    assert.ok(fields.some(f => f.key === def.key), `missing built-in field ${def.key}`);
  }
});

test('validateCustomFields accepts clean flat strings/numbers and rejects invalid keys/objects', () => {
  assert.deepEqual(validateCustomFields({ cf_permit: 'City', cf_count: 12 }), {
    ok: true,
    value: { cf_permit: 'City', cf_count: '12' }
  });
  assert.equal(validateCustomFields([]).ok, false);
  assert.equal(validateCustomFields({ 'bad key': 'x' }).ok, false);
  assert.equal(validateCustomFields({ cf_nested: { a: 1 } }).ok, false);
});

test('syncTemplateTasksToOpenJobs appends missing tasks only to open jobs in that project', () => {
  const project = {
    id: 'proj-new',
    taskCategories: [
      { category: 'Survey', subgroups: [{ subgroup: 'Field', tasks: ['Task A', 'Task B'] }] }
    ]
  };
  const db = {
    jobs: [
      {
        id: 'j-open',
        projectId: 'proj-new',
        status: 'In Progress',
        tasks: [{ id: 't1', name: 'Task A', status: 'Completed', locked: true }]
      },
      {
        id: 'j-done',
        projectId: 'proj-new',
        status: 'Delivered',
        tasks: [{ id: 't2', name: 'Task A', status: 'Completed', locked: true }]
      },
      {
        id: 'j-other',
        projectId: DEFAULT_PROJECT_ID,
        status: 'In Progress',
        tasks: []
      }
    ]
  };
  const res = syncTemplateTasksToOpenJobs(db, project);
  assert.equal(res.addedCount, 1);
  assert.equal(res.updatedJobs, 1);
  assert.equal(db.jobs[0].tasks.length, 2);
  assert.equal(db.jobs[0].tasks[0].status, 'Completed');
  assert.equal(db.jobs[0].tasks[1].name, 'Task B');
  assert.equal(db.jobs[1].tasks.length, 1);
  assert.equal(db.jobs[2].tasks.length, 0);
});

test('backup validation validates projects and scopes duplicate projectNumbers per project', () => {
  assert.equal(validateProjectsBackup([{ id: 'proj-1', name: 'One', code: 'ONE' }]), null);
  assert.match(validateProjectsBackup('not-an-array'), /invalid projects/i);
  assert.match(
    validateProjectsBackup([
      { id: 'proj-1', name: 'One', code: 'ONE' },
      { id: 'proj-1', name: 'Dup', code: 'DUP' }
    ]),
    /duplicate project ID/i
  );

  const sameNumberDifferentProjects = {
    users: [{ id: 'u1', employeeId: 'EMP001', name: 'Admin', role: 'Admin', shift: 'General', enabled: true, passwordHash: 'a'.repeat(128), passwordSalt: 'b'.repeat(32) }],
    projects: [
      { id: 'proj-a', name: 'Project A', code: 'PA', status: 'active' },
      { id: 'proj-b', name: 'Project B', code: 'PB', status: 'active' }
    ],
    jobs: [
      { id: 'j1', projectId: 'proj-a', projectNumber: 'PRJ-100', status: 'Not Started', tasks: [] },
      { id: 'j2', projectId: 'proj-b', projectNumber: 'PRJ-100', status: 'Not Started', tasks: [] }
    ],
    attendanceLogs: [],
    activityLogs: [],
    adminAuditLogs: [],
    leaveRecords: [],
    forecastPlans: [],
    guidelines: [],
    personalTasks: []
  };
  assert.equal(validateBackupData(sameNumberDifferentProjects, 'u1'), null);

  const dupSameProject = JSON.parse(JSON.stringify(sameNumberDifferentProjects));
  dupSameProject.jobs[1].projectId = 'proj-a';
  assert.match(String(validateBackupData(dupSameProject, 'u1') || ''), /duplicate/i);
});

test('createBlankJobFields keeps only core fields visible and normalizeProject preserves empty taskCategories', () => {
  const fields = createBlankJobFields();
  assert.equal(fields.length, DEFAULT_JOB_FIELDS.length);
  const visibleKeys = fields.filter(f => f.visible).map(f => f.key).sort();
  assert.deepEqual(visibleKeys, ['priority', 'projectNumber', 'status']);
  const requiredKeys = fields.filter(f => f.required).map(f => f.key).sort();
  assert.deepEqual(requiredKeys, ['priority', 'projectNumber', 'status']);

  const blankProj = normalizeProject({
    id: 'proj-blank-1',
    name: 'Blank Demo',
    code: 'BLNK',
    taskCategories: [],
    jobFields: fields
  });
  assert.deepEqual(blankProj.taskCategories, []);
  assert.equal(countTemplateTasks(blankProj.taskCategories), 0);
});
