/* Multi-Project UI helper for FiberOps: Login Project Picker, Admin-only Header Switcher, and Admin Projects/Templates/Job-Fields Manager. */
(function () {
  'use strict';

  const projState = {
    selectedProjectId: '',
    innerTab: 'members',
    memberSearch: '',
    draftCategories: null,
    draftJobFields: null,
    draftMeta: null,
    draftProjectId: '',
    loginOptionsCache: null
  };

  function safeEsc(val) {
    if (typeof esc === 'function') return esc(val);
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeToast(msg, type) {
    if (typeof showToast === 'function') showToast(msg, type || 'success');
  }

  function activeUser() {
    return typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  }

  function allProjects() {
    return (typeof state === 'object' && state && Array.isArray(state.projects)) ? state.projects : [];
  }

  function getActiveProject() {
    if (typeof state === 'object' && state && state.activeProject) return state.activeProject;
    const list = allProjects();
    return list.find(p => p && p.id === (state && state.activeProjectId)) || list[0] || null;
  }

  function getProjectTaskCategories() {
    const p = getActiveProject();
    if (p && Array.isArray(p.taskCategories)) return p.taskCategories;
    return typeof TASK_TEMPLATE !== 'undefined' && Array.isArray(TASK_TEMPLATE) ? TASK_TEMPLATE : [];
  }

  function getProjectJobFields() {
    const p = getActiveProject();
    if (p && Array.isArray(p.jobFields) && p.jobFields.length) return p.jobFields;
    return [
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
  }

  function countTasks(categories) {
    let n = 0;
    for (const c of Array.isArray(categories) ? categories : []) {
      for (const sg of Array.isArray(c.subgroups) ? c.subgroups : []) {
        n += Array.isArray(sg.tasks) ? sg.tasks.length : 0;
      }
    }
    return n;
  }

  async function populateLoginProjectSelect(selectId = 'fiber-login-project') {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    try {
      const res = await fetch('/api/projects/login-options', { credentials: 'same-origin' });
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.projects) && data.projects.length) {
        projState.loginOptionsCache = data.projects;
      }
    } catch (_) {
      // Keep fallback option rendered
    }
    const options = Array.isArray(projState.loginOptionsCache) && projState.loginOptionsCache.length
      ? projState.loginOptionsCache
      : [{ id: 'proj-ziply-permit', name: 'Ziply Permit Project', code: 'ZPP' }];
    const current = sel.value;
    sel.innerHTML = options.map(p => `<option value="${safeEsc(p.id)}">${safeEsc(p.name)} (${safeEsc(p.code)})</option>`).join('');
    if (current && options.some(p => p.id === current)) sel.value = current;
    else sel.value = options[0].id;
  }

  async function switchActiveProject(nextId, resetValueFn) {
    if (!nextId || nextId === (state && state.activeProjectId)) return;
    try {
      const res = await apiRequest('/api/projects/switch', {
        method: 'POST',
        body: JSON.stringify({ projectId: nextId })
      });
      if (res && res.state) {
        if (typeof resetProjectScopedCaches === 'function') resetProjectScopedCaches();
        applyServerState(res.state, true);
        if (typeof tabPanelCache !== 'undefined' && tabPanelCache.clear) tabPanelCache.clear();
        if (typeof writeBrowserStateCache === 'function' && activeUser()?.id) {
          void writeBrowserStateCache(activeUser().id, res.state, {});
        }
        state.selectedJobId = null;
        state.jobViewMode = 'list';
        render();
        if (window.FiberOpsEngagement && typeof window.FiberOpsEngagement.resetForProjectSwitch === 'function') {
          window.FiberOpsEngagement.resetForProjectSwitch();
        } else if (window.FiberOpsEngagement) {
          window.FiberOpsEngagement.handleSocketUpdate();
        }
        safeToast(`Switched to ${res.state.activeProject?.name || 'project'}.`);
      }
    } catch (err) {
      safeToast(err.message || 'Could not switch project.', 'error');
      if (typeof resetValueFn === 'function') resetValueFn();
    }
  }

  function renderHeaderProjectBadge(user) {
    if (!user || user.role === 'Store') return '';
    const active = getActiveProject();
    if (!active) return '';
    const list = allProjects();
    if (user.role === 'Admin' || list.length > 1) {
      return `
        <div class="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 px-2 py-1" title="${user.role === 'Admin' ? 'Admin Project Switcher' : 'Switch Active Project'}">
          <i data-lucide="folder-git-2" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
          <select id="header-project-switcher" aria-label="Switch active project" class="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-1 max-w-[170px] truncate">
            ${list.map(p => `<option value="${safeEsc(p.id)}" ${p.id === active.id ? 'selected' : ''}>${safeEsc(p.name)}${p.status === 'archived' ? ' (Archived)' : ''}</option>`).join('')}
          </select>
        </div>
      `;
    }
    return `
      <span class="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 max-w-[175px] truncate" title="Signed in to ${safeEsc(active.name)}">
        <i data-lucide="folder-lock" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
        <span class="truncate">${safeEsc(active.name)}</span>
      </span>
    `;
  }

  function renderMobileProjectRow(user) {
    if (!user || user.role === 'Store') return '';
    const active = getActiveProject();
    if (!active) return '';
    const list = allProjects();
    if (user.role === 'Admin' || list.length > 1) {
      return `
        <div id="fiber-mobile-project-slot" class="fiber-mobile-project-row">
          <div class="flex items-center gap-2 min-w-0">
            <i data-lucide="folder-git-2" class="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0"></i>
            <label for="mobile-project-switcher" class="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">Project</label>
          </div>
          <select id="mobile-project-switcher" aria-label="Switch active project on mobile" class="fiber-mobile-project-select">
            ${list.map(p => `<option value="${safeEsc(p.id)}" ${p.id === active.id ? 'selected' : ''}>${safeEsc(p.name)}${p.code ? ` (${safeEsc(p.code)})` : ''}${p.status === 'archived' ? ' · Archived' : ''}</option>`).join('')}
          </select>
        </div>
      `;
    }
    return `
      <div id="fiber-mobile-project-slot" class="fiber-mobile-project-row">
        <div class="flex items-center gap-2 min-w-0">
          <i data-lucide="folder-lock" class="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0"></i>
          <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">Project</span>
        </div>
        <span class="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">${safeEsc(active.name)}${active.code ? ` (${safeEsc(active.code)})` : ''}</span>
      </div>
    `;
  }

  function bindHeaderProjectSwitcher() {
    const sel = document.getElementById('header-project-switcher');
    if (!sel) return;
    sel.onchange = () => {
      void switchActiveProject(sel.value, () => { sel.value = (state && state.activeProjectId) || ''; });
    };
  }

  function bindMobileProjectSwitcher() {
    const sel = document.getElementById('mobile-project-switcher');
    if (!sel) return;
    sel.onchange = () => {
      if (typeof setMobileMoreOpen === 'function') setMobileMoreOpen(false);
      void switchActiveProject(sel.value, () => { sel.value = (state && state.activeProjectId) || ''; });
    };
  }

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function syncDraftForProject(project) {
    if (!project) return;
    if (projState.draftProjectId !== project.id) {
      projState.draftProjectId = project.id;
      projState.draftMeta = {
        name: project.name,
        code: project.code,
        description: project.description || '',
        status: project.status || 'active',
        memberUserIds: [...(project.memberUserIds || [])]
      };
      projState.draftCategories = clone(project.taskCategories || []);
      projState.draftJobFields = clone(project.jobFields || []);
    }
  }

  function renderAdminProjectsSection() {
    const u = activeUser();
    if (!u || u.role !== 'Admin') return '';
    const projects = allProjects();
    if (!projects.length) return '<p class="text-xs text-slate-500">No projects configured.</p>';
    let selected = projects.find(p => p.id === projState.selectedProjectId) || getActiveProject() || projects[0];
    projState.selectedProjectId = selected.id;
    syncDraftForProject(selected);

    const allUsers = (typeof usersSortedByName === 'function' ? usersSortedByName() : (state.users || []));
    const memberSet = new Set(projState.draftMeta.memberUserIds || []);
    const searchNeedle = String(projState.memberSearch || '').trim().toLowerCase();
    const filteredUsers = allUsers.filter(usr => {
      if (!searchNeedle) return true;
      return `${usr.name || ''} ${usr.employeeId || ''} ${usr.role || ''}`.toLowerCase().includes(searchNeedle);
    });
    const cats = projState.draftCategories || [];
    const fields = projState.draftJobFields || [];
    const totalTplTasks = countTasks(cats);

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-base font-bold text-slate-900">Projects, Templates &amp; Create Job Fields</h3>
            <p class="text-xs text-slate-500">Users choose their project at login and can only access assigned projects. Only Admin gets the header Project Switcher.</p>
          </div>
          <button type="button" id="proj-open-create-btn" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <i data-lucide="folder-plus" class="w-4 h-4"></i><span>New Project</span>
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          ${projects.map(p => {
            const isSel = p.id === selected.id;
            const isCur = p.id === state.activeProjectId;
            return `
              <button type="button" data-proj-select="${safeEsc(p.id)}" class="text-left rounded-xl border p-3.5 transition cursor-pointer ${isSel ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/30' : 'border-slate-200 bg-white hover:border-blue-300'}">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <span class="text-xs font-bold text-slate-900 block truncate">${safeEsc(p.name)}</span>
                    <span class="text-[11px] font-mono text-slate-500">${safeEsc(p.code)}${p.isDefault ? ' · Default' : ''}${p.status === 'archived' ? ' · Archived' : ''}</span>
                  </div>
                  ${isCur ? '<span class="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold shrink-0">Active</span>' : ''}
                </div>
                <div class="flex flex-wrap items-center gap-3 mt-2.5 text-[11px] text-slate-600">
                  <span><strong>${Number(p.jobCount || 0)}</strong> jobs</span>
                  <span><strong>${Number(p.taskCount || countTasks(p.taskCategories))}</strong> tasks</span>
                  <span><strong>${(p.memberUserIds || []).length}</strong> members</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div class="px-4 sm:px-5 pt-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1 overflow-x-auto">
              ${[
                { id: 'members', label: 'Details & Members', icon: 'users' },
                { id: 'tasks', label: `Tasks & Categories (${totalTplTasks})`, icon: 'list-checks' },
                { id: 'fields', label: `Create Job Fields (${fields.length})`, icon: 'form-input' }
              ].map(tab => `
                <button type="button" data-proj-inner-tab="${tab.id}" class="inline-flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition cursor-pointer ${projState.innerTab === tab.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}">
                  <i data-lucide="${tab.icon}" class="w-3.5 h-3.5"></i><span>${tab.label}</span>
                </button>
              `).join('')}
            </div>
            <div class="flex items-center gap-2 pb-2">
              <button type="button" id="proj-save-all-btn" class="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <i data-lucide="save" class="w-3.5 h-3.5"></i><span>Save Changes</span>
              </button>
            </div>
          </div>

          <div class="p-4 sm:p-5">
            ${projState.innerTab === 'members' ? `
              <div class="space-y-4">
                <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div class="sm:col-span-2">
                    <label class="block text-[11px] font-semibold text-slate-600 mb-1">Project Name</label>
                    <input type="text" id="proj-meta-name" value="${safeEsc(projState.draftMeta.name)}" maxlength="100" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-semibold text-slate-600 mb-1">Code</label>
                    <input type="text" id="proj-meta-code" value="${safeEsc(projState.draftMeta.code)}" maxlength="16" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono uppercase" />
                  </div>
                  <div>
                    <label class="block text-[11px] font-semibold text-slate-600 mb-1">Status</label>
                    <select id="proj-meta-status" ${selected.isDefault ? 'disabled' : ''} class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white">
                      <option value="active" ${projState.draftMeta.status === 'active' ? 'selected' : ''}>Active</option>
                      <option value="archived" ${projState.draftMeta.status === 'archived' ? 'selected' : ''}>Archived</option>
                    </select>
                  </div>
                  <div class="sm:col-span-4">
                    <label class="block text-[11px] font-semibold text-slate-600 mb-1">Description</label>
                    <input type="text" id="proj-meta-desc" value="${safeEsc(projState.draftMeta.description)}" maxlength="300" placeholder="Short description for Admins" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  </div>
                </div>

                <div class="border-t border-slate-200 pt-4 space-y-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 class="text-xs font-bold text-slate-900">Assigned Members (${memberSet.size} selected)</h4>
                      <p class="text-[11px] text-slate-500">Admins always have access to all projects. Moderators &amp; Users can only log into projects checked below.</p>
                    </div>
                    <input type="search" id="proj-member-search" value="${safeEsc(projState.memberSearch)}" placeholder="Filter users…" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs w-48" />
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto custom-scroll pr-1">
                    ${filteredUsers.map(usr => `
                      <label class="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs cursor-pointer hover:bg-slate-50">
                        <input type="checkbox" data-proj-member="${safeEsc(usr.id)}" ${memberSet.has(usr.id) ? 'checked' : ''} class="rounded border-slate-300" />
                        <span class="min-w-0">
                          <span class="font-semibold text-slate-800 block truncate">${safeEsc(usr.name)}</span>
                          <span class="text-[10px] text-slate-500">${safeEsc(usr.employeeId)} · ${safeEsc(usr.role)}</span>
                        </span>
                      </label>
                    `).join('')}
                  </div>
                </div>

                ${!selected.isDefault && Number(selected.jobCount || 0) === 0 ? `
                  <div class="border-t border-slate-200 pt-3 flex justify-end">
                    <button type="button" id="proj-delete-btn" class="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer">Delete Empty Project</button>
                  </div>
                ` : ''}
              </div>
            ` : ''}

            ${projState.innerTab === 'tasks' ? `
              <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-xs text-slate-500">Define task categories and tasks for <strong>${safeEsc(selected.name)}</strong>. New jobs automatically copy this template.</p>
                  <button type="button" id="proj-sync-open-jobs-btn" class="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer">Apply Missing Tasks to Open Jobs</button>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <input type="text" id="proj-new-cat-input" maxlength="100" placeholder="New category name (e.g. Survey Review)" class="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  <button type="button" id="proj-add-cat-btn" class="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer">+ Add Category</button>
                </div>

                <div class="space-y-3">
                  ${cats.map((cat, cIdx) => `
                    <div class="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                      <div class="flex items-center justify-between gap-2">
                        <input type="text" data-proj-cat-name="${cIdx}" value="${safeEsc(cat.category)}" class="font-bold text-xs text-slate-900 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 flex-1 max-w-sm" />
                        <button type="button" data-proj-del-cat="${cIdx}" class="text-rose-600 hover:bg-rose-50 px-2 py-1 rounded text-xs font-semibold cursor-pointer">Remove Category</button>
                      </div>
                      ${(cat.subgroups || []).map((sg, sIdx) => `
                        <div class="pl-3 border-l-2 border-blue-200 space-y-2">
                          <div class="flex items-center justify-between gap-2">
                            <input type="text" data-proj-sg-name="${cIdx}:${sIdx}" value="${safeEsc(sg.subgroup)}" class="text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded px-2 py-1" placeholder="Subgroup name" />
                          </div>
                          <div class="flex flex-wrap gap-1.5">
                            ${(sg.tasks || []).map((tName, tIdx) => `
                              <span class="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] text-slate-800">
                                <span>${safeEsc(tName)}</span>
                                <button type="button" data-proj-del-task="${cIdx}:${sIdx}:${tIdx}" class="text-slate-400 hover:text-rose-600 cursor-pointer" aria-label="Remove task">×</button>
                              </span>
                            `).join('')}
                          </div>
                          <div class="flex items-center gap-2">
                            <input type="text" data-proj-new-task-input="${cIdx}:${sIdx}" maxlength="160" placeholder="Add task to ${safeEsc(sg.subgroup)}…" class="flex-1 max-w-sm rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                            <button type="button" data-proj-add-task="${cIdx}:${sIdx}" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer">+ Add Task</button>
                          </div>
                        </div>
                      `).join('')}
                    </div>
                  `).join('') || '<p class="text-xs text-slate-500 py-4 text-center">No task categories yet (blank template). Add your first category above and click Save Changes.</p>'}
                </div>
              </div>
            ` : ''}

            ${projState.innerTab === 'fields' ? `
              <div class="space-y-4">
                <p class="text-xs text-slate-500">Choose which fields appear in <strong>Create New Job</strong> for <strong>${safeEsc(selected.name)}</strong>, rename labels, mark required fields, or add custom fields.</p>
                <div class="overflow-x-auto custom-scroll">
                  <table class="w-full text-left text-xs min-w-[640px]">
                    <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                      <tr>
                        <th class="px-3 py-2">Field Label</th>
                        <th class="px-3 py-2">Key / Type</th>
                        <th class="px-3 py-2">Placeholder</th>
                        <th class="px-3 py-2 text-center">Show</th>
                        <th class="px-3 py-2 text-center">Required</th>
                        <th class="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      ${fields.map((f, fIdx) => {
                        const locked = f.key === 'projectNumber';
                        return `
                          <tr>
                            <td class="px-3 py-2"><input type="text" data-proj-field-label="${fIdx}" value="${safeEsc(f.label)}" class="w-full rounded border border-slate-300 px-2 py-1 text-xs" /></td>
                            <td class="px-3 py-2 font-mono text-[11px] text-slate-500">${safeEsc(f.key)}<span class="block font-sans text-[10px] text-slate-400">${safeEsc(f.type)}${f.builtIn ? ' · built-in' : ' · custom'}</span></td>
                            <td class="px-3 py-2"><input type="text" data-proj-field-ph="${fIdx}" value="${safeEsc(f.placeholder || '')}" ${['status','priority','date'].includes(f.type) ? 'disabled' : ''} class="w-full rounded border border-slate-300 px-2 py-1 text-xs" /></td>
                            <td class="px-3 py-2 text-center"><input type="checkbox" data-proj-field-vis="${fIdx}" ${f.visible !== false ? 'checked' : ''} ${locked ? 'disabled' : ''} /></td>
                            <td class="px-3 py-2 text-center"><input type="checkbox" data-proj-field-req="${fIdx}" ${f.required ? 'checked' : ''} ${locked ? 'disabled' : ''} /></td>
                            <td class="px-3 py-2 text-right">${f.builtIn ? '<span class="text-[10px] text-slate-400">Core</span>' : `<button type="button" data-proj-del-field="${fIdx}" class="text-rose-600 hover:underline text-[11px] font-semibold cursor-pointer">Remove</button>`}</td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>

                <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                  <h4 class="text-xs font-bold text-slate-900">Add Custom Create Job Field</h4>
                  <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input type="text" id="proj-cf-label" placeholder="Label (e.g. Permit Type)" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                    <select id="proj-cf-type" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="date">Date</option>
                      <option value="select">Dropdown (Select)</option>
                    </select>
                    <input type="text" id="proj-cf-options" placeholder="Dropdown options (comma-separated)" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                    <button type="button" id="proj-add-cf-btn" class="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer">+ Add Field</button>
                  </div>
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function openCreateProjectModal() {
    const projects = allProjects();
    if (typeof openModal !== 'function') return;
    openModal(`
      <div class="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-lg font-bold text-slate-900">Create New Project</h3>
            <p class="text-xs text-slate-500">Set up a separate project with its own team, tasks, and job fields.</p>
          </div>
          <button type="button" id="proj-create-close" class="text-slate-400 hover:text-slate-600 cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="proj-create-form" class="space-y-3">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Project Name *</label>
            <input name="name" required maxlength="100" placeholder="e.g. Frontier Fiber Rollout" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Short Code *</label>
            <input name="code" required maxlength="16" placeholder="e.g. FFR" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono uppercase" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Description</label>
            <input name="description" maxlength="300" placeholder="Optional short summary" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div class="space-y-2">
            <label class="block text-xs font-semibold text-slate-600">Starting Template</label>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label class="flex items-start gap-2 rounded-lg border border-slate-300 p-2.5 cursor-pointer hover:bg-slate-50">
                <input type="radio" name="templateMode" value="blank" class="mt-0.5" checked />
                <span class="min-w-0">
                  <span class="block text-xs font-bold text-slate-900">Blank Template</span>
                  <span class="block text-[11px] text-slate-500">0 tasks &amp; minimal job fields. Build from scratch.</span>
                </span>
              </label>
              <label class="flex items-start gap-2 rounded-lg border border-slate-300 p-2.5 cursor-pointer hover:bg-slate-50">
                <input type="radio" name="templateMode" value="clone" class="mt-0.5" />
                <span class="min-w-0">
                  <span class="block text-xs font-bold text-slate-900">Copy Existing</span>
                  <span class="block text-[11px] text-slate-500">Duplicate tasks &amp; job fields from another project.</span>
                </span>
              </label>
            </div>
          </div>
          <div id="proj-clone-source-wrap" class="hidden">
            <label class="block text-xs font-semibold text-slate-600 mb-1">Copy Tasks &amp; Job Fields From</label>
            <select name="cloneFromProjectId" id="proj-clone-source-select" disabled class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              ${projects.map(p => `<option value="${safeEsc(p.id)}">${safeEsc(p.name)} (${safeEsc(p.code)})</option>`).join('')}
            </select>
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" id="proj-create-cancel" class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">Create Project</button>
          </div>
        </form>
      </div>
    `);
    document.getElementById('proj-create-close').onclick = closeModal;
    document.getElementById('proj-create-cancel').onclick = closeModal;
    const createForm = document.getElementById('proj-create-form');
    const cloneWrap = document.getElementById('proj-clone-source-wrap');
    const cloneSelect = document.getElementById('proj-clone-source-select');
    const syncTemplateModeUi = () => {
      const mode = createForm.elements.templateMode?.value || 'blank';
      const isClone = mode === 'clone';
      if (cloneWrap) cloneWrap.classList.toggle('hidden', !isClone);
      if (cloneSelect) cloneSelect.disabled = !isClone;
    };
    createForm.querySelectorAll('input[name="templateMode"]').forEach(radio => {
      radio.addEventListener('change', syncTemplateModeUi);
    });
    syncTemplateModeUi();
    createForm.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const templateMode = fd.get('templateMode') === 'clone' ? 'clone' : 'blank';
      try {
        const res = await apiRequest('/api/admin/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: fd.get('name'),
            code: fd.get('code'),
            description: fd.get('description'),
            templateMode,
            cloneFromProjectId: templateMode === 'clone' ? fd.get('cloneFromProjectId') : ''
          })
        });
        if (res && res.state) {
          applyServerState(res.state, true);
          projState.selectedProjectId = res.project?.id || projState.selectedProjectId;
          projState.draftProjectId = '';
          projState.innerTab = templateMode === 'blank' ? 'tasks' : 'members';
          closeModal();
          render();
          safeToast(templateMode === 'blank'
            ? `Created blank project "${res.project?.name || ''}". Add your task categories & fields anytime.`
            : `Created project "${res.project?.name || ''}".`);
        }
      } catch (err) {
        safeToast(err.message || 'Could not create project.', 'error');
      }
    };
  }

  function bindAdminProjectsEvents() {
    const root = document.getElementById('admin-projects-panel');
    if (!root) return;
    const rerender = () => { if (typeof render === 'function') render(); };

    root.querySelector('#proj-open-create-btn')?.addEventListener('click', openCreateProjectModal);

    root.querySelectorAll('[data-proj-select]').forEach(btn => {
      btn.onclick = () => {
        projState.selectedProjectId = btn.dataset.projSelect;
        projState.draftProjectId = '';
        rerender();
      };
    });

    root.querySelectorAll('[data-proj-inner-tab]').forEach(btn => {
      btn.onclick = () => {
        projState.innerTab = btn.dataset.projInnerTab;
        rerender();
      };
    });

    root.querySelector('#proj-meta-name')?.addEventListener('input', e => { projState.draftMeta.name = e.target.value; });
    root.querySelector('#proj-meta-code')?.addEventListener('input', e => { projState.draftMeta.code = e.target.value.toUpperCase(); });
    root.querySelector('#proj-meta-desc')?.addEventListener('input', e => { projState.draftMeta.description = e.target.value; });
    root.querySelector('#proj-meta-status')?.addEventListener('change', e => { projState.draftMeta.status = e.target.value; });

    root.querySelector('#proj-member-search')?.addEventListener('input', e => {
      projState.memberSearch = e.target.value;
      rerender();
      const next = document.getElementById('proj-member-search');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });

    root.querySelectorAll('[data-proj-member]').forEach(cb => {
      cb.onchange = () => {
        const uid = cb.dataset.projMember;
        const set = new Set(projState.draftMeta.memberUserIds || []);
        if (cb.checked) set.add(uid); else set.delete(uid);
        projState.draftMeta.memberUserIds = [...set];
      };
    });

    root.querySelector('#proj-add-cat-btn')?.addEventListener('click', () => {
      const inp = root.querySelector('#proj-new-cat-input');
      const name = String(inp?.value || '').trim();
      if (!name) return;
      projState.draftCategories.push({ category: name, subgroups: [{ subgroup: 'General', tasks: [] }] });
      rerender();
    });

    root.querySelectorAll('[data-proj-cat-name]').forEach(inp => {
      inp.oninput = () => {
        const idx = Number(inp.dataset.projCatName);
        if (projState.draftCategories[idx]) projState.draftCategories[idx].category = inp.value;
      };
    });

    root.querySelectorAll('[data-proj-del-cat]').forEach(btn => {
      btn.onclick = () => {
        projState.draftCategories.splice(Number(btn.dataset.projDelCat), 1);
        rerender();
      };
    });

    root.querySelectorAll('[data-proj-sg-name]').forEach(inp => {
      inp.oninput = () => {
        const [c, s] = inp.dataset.projSgName.split(':').map(Number);
        if (projState.draftCategories[c]?.subgroups[s]) projState.draftCategories[c].subgroups[s].subgroup = inp.value;
      };
    });

    root.querySelectorAll('[data-proj-add-task]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.projAddTask;
        const [c, s] = key.split(':').map(Number);
        const inp = root.querySelector(`[data-proj-new-task-input="${key}"]`);
        const tName = String(inp?.value || '').trim();
        if (!tName || !projState.draftCategories[c]?.subgroups[s]) return;
        projState.draftCategories[c].subgroups[s].tasks.push(tName);
        rerender();
      };
    });

    root.querySelectorAll('[data-proj-del-task]').forEach(btn => {
      btn.onclick = () => {
        const [c, s, t] = btn.dataset.projDelTask.split(':').map(Number);
        if (projState.draftCategories[c]?.subgroups[s]?.tasks) {
          projState.draftCategories[c].subgroups[s].tasks.splice(t, 1);
          rerender();
        }
      };
    });

    root.querySelectorAll('[data-proj-field-label]').forEach(inp => {
      inp.oninput = () => { const f = projState.draftJobFields[Number(inp.dataset.projFieldLabel)]; if (f) f.label = inp.value; };
    });
    root.querySelectorAll('[data-proj-field-ph]').forEach(inp => {
      inp.oninput = () => { const f = projState.draftJobFields[Number(inp.dataset.projFieldPh)]; if (f) f.placeholder = inp.value; };
    });
    root.querySelectorAll('[data-proj-field-vis]').forEach(cb => {
      cb.onchange = () => {
        const f = projState.draftJobFields[Number(cb.dataset.projFieldVis)];
        if (f) { f.visible = cb.checked; if (!f.visible) f.required = false; rerender(); }
      };
    });
    root.querySelectorAll('[data-proj-field-req]').forEach(cb => {
      cb.onchange = () => {
        const f = projState.draftJobFields[Number(cb.dataset.projFieldReq)];
        if (f) { f.required = cb.checked; if (f.required) f.visible = true; }
      };
    });
    root.querySelectorAll('[data-proj-del-field]').forEach(btn => {
      btn.onclick = () => {
        projState.draftJobFields.splice(Number(btn.dataset.projDelField), 1);
        rerender();
      };
    });

    root.querySelector('#proj-add-cf-btn')?.addEventListener('click', () => {
      const label = String(root.querySelector('#proj-cf-label')?.value || '').trim();
      const type = String(root.querySelector('#proj-cf-type')?.value || 'text');
      const rawOpts = String(root.querySelector('#proj-cf-options')?.value || '');
      if (!label) return safeToast('Enter a label for the custom field.', 'error');
      const key = `cf_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || Date.now().toString(36)}`;
      if (projState.draftJobFields.some(f => f.key === key)) return safeToast('A field with that name already exists.', 'error');
      const options = type === 'select' ? rawOpts.split(',').map(v => v.trim()).filter(Boolean) : [];
      if (type === 'select' && !options.length) return safeToast('Enter comma-separated options for dropdown fields.', 'error');
      projState.draftJobFields.push({ key, label, type, required: false, visible: true, placeholder: '', builtIn: false, ...(type === 'select' ? { options } : {}) });
      rerender();
    });

    root.querySelector('#proj-save-all-btn')?.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/api/admin/projects/${encodeURIComponent(projState.selectedProjectId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...projState.draftMeta,
            taskCategories: projState.draftCategories,
            jobFields: projState.draftJobFields
          })
        });
        if (res && res.state) {
          applyServerState(res.state, true);
          projState.draftProjectId = '';
          rerender();
          safeToast('Project settings saved.');
        }
      } catch (err) {
        safeToast(err.message || 'Could not save project settings.', 'error');
      }
    });

    root.querySelector('#proj-sync-open-jobs-btn')?.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/api/admin/projects/${encodeURIComponent(projState.selectedProjectId)}/sync-tasks`, { method: 'POST' });
        if (res && res.state) {
          applyServerState(res.state, true);
          rerender();
          safeToast(`Added ${res.addedCount} new task(s) across ${res.updatedJobs} open job(s).`);
        }
      } catch (err) {
        safeToast(err.message || 'Could not sync tasks.', 'error');
      }
    });

    root.querySelector('#proj-delete-btn')?.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/api/admin/projects/${encodeURIComponent(projState.selectedProjectId)}`, { method: 'DELETE' });
        if (res && res.state) {
          applyServerState(res.state, true);
          projState.selectedProjectId = res.state.activeProjectId || '';
          projState.draftProjectId = '';
          rerender();
          safeToast('Project deleted.');
        }
      } catch (err) {
        safeToast(err.message || 'Could not delete project.', 'error');
      }
    });
  }

  window.FiberOpsProjects = {
    populateLoginProjectSelect,
    renderHeaderProjectBadge,
    renderMobileProjectRow,
    bindHeaderProjectSwitcher,
    bindMobileProjectSwitcher,
    getActiveProject,
    getProjectTaskCategories,
    getProjectJobFields,
    countTasks,
    renderAdminProjectsSection,
    bindAdminProjectsEvents
  };
})();
