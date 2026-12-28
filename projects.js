'use strict';

const DEFAULT_PROJECT_ID = 'proj-ziply-permit';
const DEFAULT_PROJECT_NAME = 'Ziply Permit Project';
const DEFAULT_PROJECT_CODE = 'ZPP';

const DEFAULT_TASK_CATEGORIES = [
  {
    category: 'Basemap',
    subgroups: [
      {
        subgroup: 'Basemap Features',
        tasks: [
          'EOP Line', 'BOC Line', 'Centerline', 'Sidewalk Line', 'Parcel Line Fix',
          'Fence Line', 'ROW Line According to Plat', 'PUE Line According to Plat',
          'Driveway', 'Driveway text'
        ]
      }
    ]
  },
  {
    category: 'Utility Capture',
    subgroups: [
      {
        subgroup: 'Point Utilities',
        tasks: [
          'SD Manhole', 'SS Manhole', 'Catch Basin', 'Fire Hydrant', 'Water Manhole',
          'Water Valve', 'Water Meter', 'Existing Manhole/Handhole', 'Mail Box',
          'Street Light', 'Traffic Light', 'Poles', 'Street Sign Board', 'Other Telecom Features'
        ]
      },
      {
        subgroup: 'Line Utilities',
        tasks: ['SD Lines', 'SS Lines', 'Water Lines', 'Culvert']
      }
    ]
  },
  {
    category: 'Placement',
    subgroups: [
      {
        subgroup: 'Cable Placement',
        tasks: ['Inside PUE - ROW', 'Inside BOC - ROW']
      },
      {
        subgroup: 'Structure Placement',
        tasks: ['Handhole', 'Flowerpot', 'Borepit', 'Pothole']
      }
    ]
  },
  {
    category: 'VP Setup',
    subgroups: [
      {
        subgroup: 'Viewport & Keymaps',
        tasks: ['Grid Placement', 'Grid Numbering', 'Viewport Setup', 'Vicinity Map Set', 'Keymap Set']
      }
    ]
  },
  {
    category: 'Annotations',
    subgroups: [
      {
        subgroup: 'Callouts',
        tasks: [
          'Cable Callout (Linear and Crossing)',
          'Structure Callout (HH and FP and Borepit)',
          'Structure Callout HUB and Grounding',
          'F1 Cable Callout Update'
        ]
      }
    ]
  },
  {
    category: 'Dimensions',
    subgroups: [
      {
        subgroup: 'Clearances & Dimensions',
        tasks: [
          'Road Dimension', 'Cable Dimension', 'Clearance Dimension to Cable',
          'Clearance Dimension to Structure', 'Clearance Dimension to HUB'
        ]
      }
    ]
  }
];

const DEFAULT_JOB_FIELDS = [
  { key: 'state', label: 'State', type: 'text', required: true, visible: true, placeholder: 'e.g. Texas', builtIn: true },
  { key: 'cityName', label: 'City Name', type: 'text', required: true, visible: true, placeholder: 'e.g. Austin', builtIn: true },
  { key: 'projectNumber', label: 'Project Number', type: 'text', required: true, visible: true, placeholder: 'e.g. PRJ-2026-6001', builtIn: true },
  { key: 'hubId', label: 'HUB ID', type: 'text', required: true, visible: true, placeholder: 'e.g. HUB-AUS-11', builtIn: true },
  { key: 'infiniumId', label: 'Infinium ID', type: 'text', required: true, visible: true, placeholder: 'e.g. INF-55210', builtIn: true },
  { key: 'clliCode', label: 'CLLI Code', type: 'text', required: true, visible: true, placeholder: 'e.g. AUSTTX02DS0', builtIn: true },
  { key: 'receivedDate', label: 'Received Date', type: 'date', required: true, visible: true, placeholder: '', builtIn: true },
  { key: 'dueDate', label: 'Due Date', type: 'date', required: true, visible: true, placeholder: '', builtIn: true },
  { key: 'inputDataPath', label: 'INPUT Data Path', type: 'text', required: true, visible: true, placeholder: '\\\\NAS01\\Input\\State-City\\PRJ_Raw', builtIn: true },
  { key: 'outputFilePath', label: 'Job Output File Path', type: 'text', required: false, visible: true, placeholder: '\\\\NAS01\\Projects\\State-City\\PRJ_Output', builtIn: true },
  { key: 'status', label: 'Initial Job Status', type: 'status', required: true, visible: true, placeholder: '', builtIn: true },
  { key: 'priority', label: 'Job Priority', type: 'priority', required: true, visible: true, placeholder: '', builtIn: true }
];

const BUILT_IN_FIELD_KEYS = new Set(DEFAULT_JOB_FIELDS.map(f => f.key));
const ALLOWED_CUSTOM_FIELD_TYPES = new Set(['text', 'number', 'date', 'select']);

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function cleanSingle(value, max = 160) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

function safeId(value, fallback = '') {
  const cleaned = String(value || '').trim();
  if (/^[A-Za-z0-9_-]{2,80}$/.test(cleaned)) return cleaned;
  return fallback;
}

function slugifyProjectId(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `proj-${slug || 'workspace'}-${Math.random().toString(36).slice(2, 6)}`;
}

function slugifyFieldKey(label) {
  const slug = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return slug ? `cf_${slug}` : `cf_${Date.now().toString(36)}`;
}

function normalizeTaskCategories(raw) {
  const src = Array.isArray(raw) ? raw : [];
  const categories = [];
  const seenCats = new Set();
  for (const cat of src) {
    if (!cat || typeof cat !== 'object') continue;
    const categoryName = cleanSingle(cat.category, 100);
    if (!categoryName || seenCats.has(categoryName.toLowerCase())) continue;
    seenCats.add(categoryName.toLowerCase());

    const subgroups = [];
    const seenSubgroups = new Set();
    const rawSubgroups = Array.isArray(cat.subgroups) && cat.subgroups.length
      ? cat.subgroups
      : (Array.isArray(cat.tasks) ? [{ subgroup: 'General', tasks: cat.tasks }] : []);
    for (const sg of rawSubgroups) {
      if (!sg || typeof sg !== 'object') continue;
      const sgName = cleanSingle(sg.subgroup || 'General', 120) || 'General';
      if (seenSubgroups.has(sgName.toLowerCase())) continue;
      seenSubgroups.add(sgName.toLowerCase());
      const tasks = [];
      const seenTasks = new Set();
      for (const task of Array.isArray(sg.tasks) ? sg.tasks : []) {
        const taskName = cleanSingle(typeof task === 'string' ? task : (task && task.name), 160);
        if (!taskName || seenTasks.has(taskName.toLowerCase())) continue;
        seenTasks.add(taskName.toLowerCase());
        tasks.push(taskName);
      }
      if (tasks.length) subgroups.push({ subgroup: sgName, tasks });
    }
    categories.push({ category: categoryName, subgroups: subgroups.length ? subgroups : [{ subgroup: 'General', tasks: [] }] });
  }
  return categories.slice(0, 40);
}

function countTemplateTasks(categories) {
  let total = 0;
  for (const cat of Array.isArray(categories) ? categories : []) {
    for (const sg of Array.isArray(cat.subgroups) ? cat.subgroups : []) {
      total += Array.isArray(sg.tasks) ? sg.tasks.length : 0;
    }
  }
  return total;
}

function normalizeJobFields(raw) {
  const src = Array.isArray(raw) ? raw : [];
  const fields = [];
  const seenKeys = new Set();
  for (const f of src) {
    if (!f || typeof f !== 'object') continue;
    const rawKey = cleanSingle(f.key, 60);
    if (!rawKey || !/^[A-Za-z][A-Za-z0-9_]{1,59}$/.test(rawKey)) continue;
    if (seenKeys.has(rawKey)) continue;
    seenKeys.add(rawKey);
    const builtIn = BUILT_IN_FIELD_KEYS.has(rawKey);
    const def = builtIn ? DEFAULT_JOB_FIELDS.find(d => d.key === rawKey) : null;
    const label = cleanSingle(f.label || (def ? def.label : rawKey), 80) || (def ? def.label : rawKey);
    let type = cleanSingle(f.type || (def ? def.type : 'text'), 20);
    if (builtIn) type = def.type;
    else if (!ALLOWED_CUSTOM_FIELD_TYPES.has(type)) type = 'text';
    const isProjectNumber = rawKey === 'projectNumber';
    const visible = isProjectNumber ? true : (f.visible !== false);
    const required = isProjectNumber ? true : Boolean(f.required && visible);
    const options = type === 'select'
      ? [...new Set((Array.isArray(f.options) ? f.options : []).map(o => cleanSingle(o, 80)).filter(Boolean))].slice(0, 30)
      : [];
    fields.push({
      key: rawKey,
      label,
      type,
      required,
      visible,
      placeholder: cleanSingle(f.placeholder || (def ? def.placeholder : ''), 140),
      builtIn,
      ...(type === 'select' ? { options } : {})
    });
  }
  // Ensure every built-in field exists so older configs never drop required system keys.
  for (const def of DEFAULT_JOB_FIELDS) {
    if (!seenKeys.has(def.key)) fields.push(deepClone(def));
  }
  return fields.slice(0, 40);
}

function createBlankJobFields() {
  const keepVisible = new Set(['projectNumber', 'status', 'priority']);
  return DEFAULT_JOB_FIELDS.map(f => {
    const item = deepClone(f);
    const isCore = keepVisible.has(item.key);
    item.visible = isCore;
    item.required = isCore;
    return item;
  });
}

function createDefaultProject(memberUserIds = []) {
  const now = new Date().toISOString();
  return {
    id: DEFAULT_PROJECT_ID,
    name: DEFAULT_PROJECT_NAME,
    code: DEFAULT_PROJECT_CODE,
    description: 'Default workspace containing all existing permit jobs and standard 48-task workflow.',
    status: 'active',
    isDefault: true,
    memberUserIds: [...new Set((Array.isArray(memberUserIds) ? memberUserIds : []).filter(Boolean))],
    taskCategories: deepClone(DEFAULT_TASK_CATEGORIES),
    jobFields: deepClone(DEFAULT_JOB_FIELDS),
    createdAt: now,
    updatedAt: now
  };
}

function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = safeId(raw.id);
  const name = cleanSingle(raw.name, 100);
  if (!id || !name) return null;
  const code = cleanSingle(raw.code || '', 16).toUpperCase() || name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'PRJ';
  const taskCategories = Array.isArray(raw.taskCategories) ? normalizeTaskCategories(raw.taskCategories) : deepClone(DEFAULT_TASK_CATEGORIES);
  const jobFields = Array.isArray(raw.jobFields) ? normalizeJobFields(raw.jobFields) : deepClone(DEFAULT_JOB_FIELDS);
  const now = new Date().toISOString();
  return {
    id,
    name,
    code,
    description: cleanSingle(raw.description || '', 300),
    status: raw.status === 'archived' ? 'archived' : 'active',
    isDefault: Boolean(raw.isDefault || id === DEFAULT_PROJECT_ID),
    memberUserIds: [...new Set((Array.isArray(raw.memberUserIds) ? raw.memberUserIds : []).map(v => cleanSingle(v, 100)).filter(Boolean))],
    taskCategories,
    jobFields,
    createdAt: typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt)) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt)) ? raw.updatedAt : now
  };
}

function ensureProjectsState(db) {
  if (!db || typeof db !== 'object') return db;
  const userIds = Array.isArray(db.users) ? db.users.map(u => u && u.id).filter(Boolean) : [];
  const rawProjects = Array.isArray(db.projects) ? db.projects : [];
  const normalized = [];
  const seen = new Set();
  for (const p of rawProjects) {
    const item = normalizeProject(p);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    normalized.push(item);
  }
  if (!normalized.length) {
    normalized.push(createDefaultProject(userIds));
  } else if (!normalized.some(p => p.id === DEFAULT_PROJECT_ID)) {
    // Only synthesize the default project if legacy jobs lack a projectId.
    const hasUnassignedJobs = Array.isArray(db.jobs) && db.jobs.some(j => j && !j.projectId);
    if (hasUnassignedJobs) normalized.unshift(createDefaultProject(userIds));
  }
  db.projects = normalized;
  const validProjectIds = new Set(db.projects.map(p => p.id));
  const fallbackId = validProjectIds.has(DEFAULT_PROJECT_ID) ? DEFAULT_PROJECT_ID : db.projects[0].id;
  if (Array.isArray(db.jobs)) {
    for (const job of db.jobs) {
      if (job && (!job.projectId || !validProjectIds.has(job.projectId))) {
        job.projectId = fallbackId;
      }
    }
  }
  return db;
}

function userCanAccessProject(user, project) {
  if (!user || !project) return false;
  if (user.role === 'Store') return false;
  if (user.role === 'Admin') return true;
  if (project.status !== 'active') return false;
  return Array.isArray(project.memberUserIds) && project.memberUserIds.includes(user.id);
}

function projectsForUser(db, user) {
  const list = Array.isArray(db && db.projects) ? db.projects : [];
  if (!user || user.role === 'Store') return [];
  if (user.role === 'Admin') return list;
  return list.filter(p => userCanAccessProject(user, p));
}

function resolveSessionProject(db, session, user) {
  ensureProjectsState(db);
  const accessible = projectsForUser(db, user);
  if (!accessible.length) return null;
  const requestedId = session && session.activeProjectId ? String(session.activeProjectId) : '';
  if (requestedId) {
    const match = accessible.find(p => p.id === requestedId);
    if (match) return match;
  }
  const def = accessible.find(p => p.id === DEFAULT_PROJECT_ID && p.status === 'active');
  if (def) return def;
  return accessible.find(p => p.status === 'active') || accessible[0];
}

function publicProjectSummary(project, jobCount = 0, includeAdminMeta = false) {
  if (!project) return null;
  const base = {
    id: project.id,
    name: project.name,
    code: project.code,
    description: project.description || '',
    status: project.status,
    isDefault: Boolean(project.isDefault),
    taskCategories: deepClone(project.taskCategories || []),
    taskCount: countTemplateTasks(project.taskCategories),
    jobFields: deepClone(project.jobFields || []),
    jobCount
  };
  if (includeAdminMeta) {
    base.memberUserIds = [...(project.memberUserIds || [])];
    base.updatedAt = project.updatedAt;
    base.createdAt = project.createdAt;
  }
  return base;
}

function loginProjectOptions(db) {
  ensureProjectsState(db);
  return db.projects
    .filter(p => p && p.status === 'active')
    .map(p => ({ id: p.id, name: p.name, code: p.code }));
}

function validateProjectsBackup(raw) {
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) return 'Backup contains invalid projects collection.';
  if (raw.length > 200) return 'Backup exceeds supported project limit.';
  const seen = new Set();
  for (const p of raw) {
    const norm = normalizeProject(p);
    if (!norm) return 'Backup contains an invalid project record.';
    if (seen.has(norm.id)) return `Backup contains duplicate project ID ${norm.id}.`;
    seen.add(norm.id);
  }
  return null;
}

function validateCustomFields(raw) {
  if (raw === undefined || raw === null) return { ok: true, value: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Custom job fields must be an object.' };
  const entries = Object.entries(raw);
  if (entries.length > 40) return { ok: false, error: 'Too many custom job fields.' };
  const out = {};
  for (const [k, v] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{1,59}$/.test(k)) return { ok: false, error: `Invalid custom field key: ${k}.` };
    if (v === undefined || v === null) { out[k] = ''; continue; }
    if (typeof v !== 'string' && typeof v !== 'number') return { ok: false, error: `Invalid value for custom field ${k}.` };
    out[k] = String(v).slice(0, 500);
  }
  return { ok: true, value: out };
}

function syncTemplateTasksToOpenJobs(db, project) {
  let addedCount = 0;
  let updatedJobs = 0;
  const closedStatuses = new Set(['Completed', 'Delivered']);
  const categories = Array.isArray(project.taskCategories) ? project.taskCategories : [];
  for (const job of Array.isArray(db.jobs) ? db.jobs : []) {
    if (!job || job.projectId !== project.id || job.archivedAt || closedStatuses.has(job.status)) continue;
    if (!Array.isArray(job.tasks)) job.tasks = [];
    const existingNames = new Set(job.tasks.map(t => String(t && t.name || '').trim().toLowerCase()));
    let jobAdded = 0;
    for (const cat of categories) {
      for (const sg of Array.isArray(cat.subgroups) ? cat.subgroups : []) {
        for (const taskName of Array.isArray(sg.tasks) ? sg.tasks : []) {
          const key = String(taskName || '').trim().toLowerCase();
          if (!key || existingNames.has(key)) continue;
          if (job.tasks.length >= 200) break;
          existingNames.add(key);
          job.tasks.push({
            id: `${job.id}-tpl-${job.tasks.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
            category: cat.category,
            subgroup: sg.subgroup,
            name: taskName,
            status: 'Not Started',
            filePath: '',
            note: '',
            updatedBy: 'System',
            updatedAt: new Date().toISOString(),
            locked: false,
            assignedTo: '',
            priority: 'Normal'
          });
          jobAdded += 1;
          addedCount += 1;
        }
      }
    }
    if (jobAdded > 0) updatedJobs += 1;
  }
  return { addedCount, updatedJobs };
}

module.exports = {
  DEFAULT_PROJECT_ID,
  DEFAULT_PROJECT_NAME,
  DEFAULT_PROJECT_CODE,
  DEFAULT_TASK_CATEGORIES,
  DEFAULT_JOB_FIELDS,
  BUILT_IN_FIELD_KEYS,
  ALLOWED_CUSTOM_FIELD_TYPES,
  slugifyProjectId,
  slugifyFieldKey,
  normalizeTaskCategories,
  normalizeJobFields,
  countTemplateTasks,
  createBlankJobFields,
  createDefaultProject,
  normalizeProject,
  ensureProjectsState,
  userCanAccessProject,
  projectsForUser,
  resolveSessionProject,
  publicProjectSummary,
  loginProjectOptions,
  validateProjectsBackup,
  validateCustomFields,
  syncTemplateTasksToOpenJobs
};
