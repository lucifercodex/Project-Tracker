    function passwordValidationMessage(password) {
      if (typeof password !== 'string' || password.trim().length === 0) return 'Password cannot be empty.';
      if (password.length > 256) return 'Password cannot exceed 256 characters.';
      if (/^\d{2,}$/.test(password)) {
        const digits = [...password].map(Number);
        const step = (digits[1] - digits[0] + 10) % 10;
        const isConsecutive = (step === 1 || step === 9)
          && digits.every((digit, index) => index === 0 || (digit - digits[index - 1] + 10) % 10 === step);
        if (isConsecutive) return 'Password cannot consist only of consecutive numbers (for example, 12345 or 54321).';
      }
      return null;
    }

    // =========================================================================
    // 1. CONSTANTS: SHIFTS, STATUSES, 48-TASK HIERARCHY
    // =========================================================================
    const SHIFTS = {
      Morning: { name: 'Morning', label: 'Morning (6:30 AM – 2:30 PM)', start: '06:30', end: '14:30', hours: 8.0 },
      General: { name: 'General', label: 'General (9:30 AM – 7:00 PM)', start: '09:30', end: '19:00', hours: 9.5 },
      Evening: { name: 'Evening', label: 'Evening (2:20 PM – 10:30 PM)', start: '14:20', end: '22:30', hours: 8 + 10 / 60 },
      Night:   { name: 'Night',   label: 'Night (10:30 PM – 6:30 AM)',  start: '22:30', end: '06:30', hours: 8.0 }
    };
    const OFFICE_LOCATIONS = ['Berhampur', 'Bhubaneshwar', 'Balasore', 'Delhi'];
    function locationOptionsMarkup(selected = '', placeholder = '') {
      const head = placeholder ? `<option value="" ${!selected ? 'selected' : ''}>${esc(placeholder)}</option>` : '';
      return head + OFFICE_LOCATIONS.map(loc => `<option value="${esc(loc)}" ${selected === loc ? 'selected' : ''}>${esc(loc)}</option>`).join('');
    }

    const AVATAR_PRESETS = [
      ...Array.from({ length: 10 }, (_, index) => ({ id: `male-${index + 1}`, group: 'Male', label: `Male ${index + 1}`, image: `/assets/avatars/male-${index + 1}.webp` })),
      ...Array.from({ length: 10 }, (_, index) => ({ id: `female-${index + 1}`, group: 'Female', label: `Female ${index + 1}`, image: `/assets/avatars/female-${index + 1}.webp` }))
    ];
    const AVATAR_PRESET_MAP = new Map(AVATAR_PRESETS.map(item => [item.id, item]));
    let cachedUsersSource = null;
    let cachedUsersLength = -1;
    let cachedUsersById = new Map();
    function getUserById(userId) {
      if (!userId) return null;
      const users = (typeof state === 'object' && state && Array.isArray(state.users)) ? state.users : [];
      if (users !== cachedUsersSource || users.length !== cachedUsersLength) {
        cachedUsersSource = users;
        cachedUsersLength = users.length;
        cachedUsersById = new Map();
        for (let i = 0; i < users.length; i++) {
          if (users[i] && users[i].id) cachedUsersById.set(users[i].id, users[i]);
        }
      }
      return cachedUsersById.get(userId) || null;
    }
    function avatarMarkup(user, size = 'w-9 h-9') {
      const preset = AVATAR_PRESET_MAP.get(user?.avatar);
      return preset
        ? `<img src="${preset.image}" class="${size} shrink-0 rounded-full object-cover border-2 border-white shadow-sm ring-1 ring-slate-200" alt="${esc(user?.name || preset.label)} avatar" loading="lazy" />`
        : `<span class="${size} shrink-0 rounded-full bg-blue-600 text-white inline-flex items-center justify-center text-xs font-bold border-2 border-white shadow-sm" role="img" aria-label="${esc(user?.name || 'User')} initials">${esc(user?.initials || user?.name?.slice(0,1) || '?')}</span>`;
    }
    function taskAssigneeMarkup(task, size = 'w-8 h-8') {
      if (!task?.assignedTo) return '';
      const assignee = getUserById(task.assignedTo);
      const name = assignee?.name || 'Unavailable employee';
      return `<span class="fiber-task-assignee group relative inline-flex items-center" data-task-assignee="${esc(task.id)}" tabindex="0" aria-label="Assigned to ${esc(name)}" title="${esc(name)}">${avatarMarkup(assignee, size)}<span role="tooltip" class="pointer-events-none absolute z-30 bottom-full left-1/2 -translate-x-1/2 mb-2 whitespace-nowrap rounded-lg bg-slate-950 text-white text-[11px] font-semibold px-2.5 py-1.5 shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus:opacity-100 group-focus:visible transition">${esc(name)}</span></span>`;
    }
    function jobAssigneeAvatarsMarkup(job) {
      const ids = [...new Set((job.tasks || []).map(task => task.assignedTo).filter(Boolean))];
      if (!ids.length) return '';
      return `<div class="flex items-center gap-1.5 min-w-0" aria-label="Assigned team"><span class="text-[10px] text-slate-400 mr-1">Team</span><div class="flex -space-x-2">${ids.slice(0, 6).map(id => { const person = getUserById(id); return person ? taskAssigneeMarkup({ id: `job-${job.id}-${id}`, assignedTo: id }, 'w-7 h-7') : ''; }).join('')}</div>${ids.length > 6 ? `<span class="text-[10px] text-slate-500">+${ids.length - 6}</span>` : ''}</div>`;
    }
    function usersSortedByName(users = state.users) {
      return [...users].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }) || String(a.employeeId || '').localeCompare(String(b.employeeId || ''), undefined, { sensitivity: 'base' }));
    }

    const JOB_LIST_COLUMN_DEFS = [
      { id: 'project', label: 'Project', mandatory: true },
      { id: 'location', label: 'Location' },
      { id: 'hub', label: 'HUB' },
      { id: 'infinium', label: 'INFINIUM' },
      { id: 'clli', label: 'CLLI' },
      { id: 'dueDate', label: 'Due Date' },
      { id: 'priority', label: 'Priority' },
      { id: 'status', label: 'Status' },
      { id: 'progress', label: 'Progress' },
      { id: 'team', label: 'Team' },
      { id: 'actions', label: 'Actions', mandatory: true }
    ];
    const JOB_LIST_COLUMN_DEFAULT_ORDER = JOB_LIST_COLUMN_DEFS.map(column => column.id);
    const JOB_LIST_COLUMN_DEFAULT_VISIBLE = ['project','location','hub','infinium','clli','dueDate','priority','status','progress','actions'];

    function getJobListColumnPreferences() {
      const saved = state.jobListColumnPreferences || {};
      const valid = new Set(JOB_LIST_COLUMN_DEFAULT_ORDER);
      const order = Array.isArray(saved.order) && saved.order.length === JOB_LIST_COLUMN_DEFAULT_ORDER.length && new Set(saved.order).size === JOB_LIST_COLUMN_DEFAULT_ORDER.length && saved.order.every(id => valid.has(id)) ? [...saved.order] : [...JOB_LIST_COLUMN_DEFAULT_ORDER];
      const visible = Array.isArray(saved.visible) && saved.visible.every(id => valid.has(id)) && saved.visible.includes('project') && saved.visible.includes('actions') ? [...new Set(saved.visible)] : [...JOB_LIST_COLUMN_DEFAULT_VISIBLE];
      return { order, visible };
    }

    function _otpDaysDiff(fromIso, toIso) {
      const a = String(fromIso || '').split('-').map(Number);
      const b = String(toIso || '').split('-').map(Number);
      if (a.length !== 3 || b.length !== 3) return 0;
      return Math.max(0, Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000));
    }

    function getDeliveryEventsByJobId() {
      const map = new Map();
      const events = typeof getJobDeliveryEvents === 'function' ? getJobDeliveryEvents() : [];
      for (let i = 0; i < events.length; i++) {
        const event = events[i];
        if (event.jobId) map.set(event.jobId, event);
      }
      return map;
    }

    function jobOtpInfo(job, today = isoDaysOffset(0), deliveryByJobId = null) {
      if (!job) return { missed: false, reason: '', daysLate: 0, dueDate: '', deliveryDate: '' };
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      if (job.status === 'Delivered') {
        const event = deliveryByJobId ? deliveryByJobId.get(job.id) : getDeliveryEventsByJobId().get(job.id);
        if (event && event.dueDate && event.deliveryDate && dateRe.test(event.dueDate) && event.deliveryDate > event.dueDate) {
          return { missed: true, reason: 'late-delivery', daysLate: _otpDaysDiff(event.dueDate, event.deliveryDate), dueDate: event.dueDate, deliveryDate: event.deliveryDate };
        }
        return { missed: false, reason: '', daysLate: 0, dueDate: event?.dueDate || job.dueDate || '', deliveryDate: event?.deliveryDate || '' };
      }
      if (dateRe.test(job.dueDate || '') && job.dueDate < today) {
        return { missed: true, reason: 'pending', daysLate: _otpDaysDiff(job.dueDate, today), dueDate: job.dueDate, deliveryDate: '' };
      }
      return { missed: false, reason: '', daysLate: 0, dueDate: job.dueDate || '', deliveryDate: '' };
    }

    function openOtpMissRemarkModal(job) {
      const current = getCurrentUser();
      if (!current || !['Admin', 'Moderator'].includes(current.role)) {
        return showToast('Only Admin or Moderator can add or edit OTP miss remarks.', 'error');
      }
      const otp = jobOtpInfo(job);
      const existing = String(job.otpMissRemark || '').trim();
      const quickReasons = [
        'Client dependency / delay',
        'Input data issue / missing files',
        'Query raised · awaiting response',
        'Resource / bandwidth constraint',
        'Scope change requested'
      ];
      const reasonLine = otp.reason === 'late-delivery'
        ? `Delivered on ${otp.deliveryDate} (${otp.daysLate} day${otp.daysLate === 1 ? '' : 's'} after commitment ${otp.dueDate})`
        : otp.missed
          ? `Commitment date ${otp.dueDate} missed by ${otp.daysLate} day${otp.daysLate === 1 ? '' : 's'} · still pending delivery`
          : `Commitment date: ${job.dueDate || 'Unscheduled'}`;
      openModal(`
        <div class="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-5 sm:p-6">
          <div class="flex items-start justify-between gap-3 mb-4">
            <div class="min-w-0">
              <span class="fiber-otp-miss-badge inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wide">OTP Miss</span>
              <h3 class="text-lg font-bold text-slate-900 mt-1.5">${existing ? 'Edit OTP Miss Remark' : 'Add OTP Miss Remark'}</h3>
              <p class="text-xs text-slate-500 mt-0.5">${esc(job.projectNumber)} · ${esc(reasonLine)}</p>
            </div>
            <button type="button" id="close-otp-remark-modal" aria-label="Close dialog" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="otp-miss-remark-form" class="space-y-3">
            <div>
              <p class="text-[11px] font-semibold text-slate-500 mb-1.5">Quick reasons</p>
              <div class="flex flex-wrap gap-1.5">
                ${quickReasons.map(label => `<button type="button" data-otp-quick-reason="${esc(label)}" class="px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-[11px] font-medium text-slate-600 transition">${esc(label)}</button>`).join('')}
              </div>
            </div>
            <div>
              <div class="flex items-center justify-between mb-1">
                <label for="otp-miss-remark-input" class="text-xs font-semibold text-slate-700">Why was this job's OTP missed?</label>
                <span id="otp-miss-remark-count" class="text-[11px] text-slate-400">${existing.length}/1000</span>
              </div>
              <textarea id="otp-miss-remark-input" rows="4" maxlength="1000" placeholder="Explain clearly why the commitment date was missed..." class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:border-rose-400 focus:ring-2 focus:ring-rose-100 outline-none">${esc(existing)}</textarea>
            </div>
            ${job.otpMissRemarkBy && existing ? `<p class="text-[11px] text-slate-500">Last saved by <strong>${esc(job.otpMissRemarkBy)}</strong>${job.otpMissRemarkAt ? ` · ${esc(formatDT(job.otpMissRemarkAt))}` : ''}</p>` : ''}
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2">
              ${existing ? `<button type="button" id="clear-otp-remark-btn" class="px-3 py-2 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-semibold">Clear Remark</button>` : '<span></span>'}
              <div class="flex items-center gap-2">
                <button type="button" id="cancel-otp-remark-btn" class="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="submit" id="save-otp-remark-btn" class="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-sm">Save Remark</button>
              </div>
            </div>
          </form>
        </div>
      `);
      const textarea = document.getElementById('otp-miss-remark-input');
      const countEl = document.getElementById('otp-miss-remark-count');
      const saveBtn = document.getElementById('save-otp-remark-btn');
      const clearBtn = document.getElementById('clear-otp-remark-btn');
      const updateCount = () => { if (countEl) countEl.textContent = `${textarea.value.length}/1000`; };
      textarea.oninput = updateCount;
      document.getElementById('close-otp-remark-modal').onclick = closeModal;
      document.getElementById('cancel-otp-remark-btn').onclick = closeModal;
      document.querySelectorAll('[data-otp-quick-reason]').forEach(chip => {
        chip.onclick = () => {
          const val = chip.dataset.otpQuickReason || '';
          const cur = textarea.value.trim();
          textarea.value = cur ? (cur.includes(val) ? cur : `${cur} — ${val}`) : val;
          updateCount();
          textarea.focus();
        };
      });
      const submitRemark = async (nextRemark, activeBtn) => {
        if (activeBtn) activeBtn.disabled = true;
        if (saveBtn) saveBtn.disabled = true;
        if (clearBtn) clearBtn.disabled = true;
        try {
          const data = await apiRequest(`/api/jobs/${encodeURIComponent(job.id)}/otp-remark`, {
            method: 'PATCH',
            body: JSON.stringify({ remark: nextRemark })
          });
          applyServerState(data.state, true);
          closeModal();
          render();
          showToast(nextRemark ? `Saved OTP miss remark for ${job.projectNumber}.` : `Cleared OTP miss remark for ${job.projectNumber}.`);
        } catch (error) {
          if (saveBtn) saveBtn.disabled = false;
          if (clearBtn) clearBtn.disabled = false;
          showToast(error.message, 'error');
        }
      };
      if (clearBtn) clearBtn.onclick = () => submitRemark('', clearBtn);
      document.getElementById('otp-miss-remark-form').onsubmit = event => {
        event.preventDefault();
        submitRemark(textarea.value.trim(), saveBtn);
      };
      textarea.focus();
    }

    function renderJobListCell(columnId, job, metrics, canDeleteJobs) {
      const { done, total, pct, doubts, otp } = metrics;
      switch (columnId) {
        case 'project': return `<td data-job-column="project" data-label="Project #" data-mobile-span="full" class="px-4 py-3 font-bold text-slate-900"><button data-open-job="${esc(job.id)}" class="text-left hover:text-blue-600 hover:underline">${esc(job.projectNumber)}</button>${otp && otp.missed ? `<span data-job-list-otp="${esc(job.id)}" title="${esc(job.otpMissRemark ? `OTP Miss remark: ${job.otpMissRemark}` : 'Commitment missed (OTP Miss)')}" class="fiber-otp-miss-badge ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full border font-bold whitespace-nowrap">OTP Miss</span>` : ''}${doubts ? `<span data-job-list-doubts="${esc(job.id)}" class="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">${doubts} Doubt/Query</span>` : ''}</td>`;
        case 'location': return `<td data-job-column="location" data-label="Location" class="px-4 py-3 text-slate-700">${esc(job.cityName || '—')}, ${esc(job.state || '—')}</td>`;
        case 'hub': return `<td data-job-column="hub" data-label="HUB ID" class="px-4 py-3 text-slate-600">${esc(job.hubId || '—')}</td>`;
        case 'infinium': return `<td data-job-column="infinium" data-label="Infinium" class="px-4 py-3 text-slate-600">${esc(job.infiniumId || '—')}</td>`;
        case 'clli': return `<td data-job-column="clli" data-label="CLLI" class="px-4 py-3 text-slate-600">${esc(job.clliCode || '—')}</td>`;
        case 'dueDate': return `<td data-job-column="dueDate" data-label="Due Date" class="px-4 py-3 font-medium text-slate-800 whitespace-nowrap">${esc(job.dueDate || '—')}</td>`;
        case 'priority': return `<td data-job-column="priority" data-label="Priority" class="px-4 py-3"><span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${jobPriorityBadgeClass(job.priority)}">${esc(job.priority || 'Normal')}</span></td>`;
        case 'status': return `<td data-job-column="status" data-label="Status" class="px-4 py-3"><span class="px-2.5 py-0.5 rounded-full border font-semibold ${statusBadgeClass(job.status)}">${esc(jobStatusDisplayLabel(job.status))}</span></td>`;
        case 'progress': return `<td data-job-column="progress" data-label="Progress" class="px-4 py-3 min-w-[140px]"><div class="flex items-center justify-between text-[11px] mb-1"><span data-job-list-done="${esc(job.id)}" class="font-semibold text-slate-700">${done}/${total}</span><span data-job-list-pct="${esc(job.id)}" class="text-slate-500">${pct}%</span></div><div class="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden"><div data-job-list-progress="${esc(job.id)}" class="bg-blue-600 h-1.5 rounded-full" style="width:${pct}%"></div></div></td>`;
        case 'team': return `<td data-job-column="team" data-label="Team" class="px-4 py-3">${jobAssigneeAvatarsMarkup(job) || '<span class="text-slate-400">—</span>'}</td>`;
        case 'actions': return `<td data-job-column="actions" data-label="Actions" data-mobile-span="full" class="px-4 py-3 text-right"><div class="inline-flex items-center justify-end gap-1.5"><button data-open-job="${esc(job.id)}" class="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-blue-600 text-white rounded-lg text-xs font-semibold transition">Open Details <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>${canDeleteJobs ? `<button type="button" data-delete-job="${esc(job.id)}" title="Permanently delete ${esc(job.projectNumber)}" aria-label="Permanently delete ${esc(job.projectNumber)}" class="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:border-rose-300"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}</div></td>`;
        default: return '';
      }
    }

    async function saveJobListColumnPreferences(preferences) {
      const result = await apiRequest('/api/me/preferences/jobs-list-columns', { method: 'PUT', body: JSON.stringify(preferences) });
      state.jobListColumnPreferences = result.preferences.jobsListColumns;
      state.revision = Math.max(Number(state.revision || 0), Number(result.revision || 0));
      return true;
    }

    function openJobListColumnManager() {
      const current = getJobListColumnPreferences();
      const draft = { order: [...current.order], visible: [...current.visible] };
      openModal(`<section class="w-full max-w-xl max-h-[88vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-5 sm:p-6"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">Personal list layout</p><h3 class="text-lg font-bold text-slate-900">Customize Job Columns</h3><p class="text-xs text-slate-500 mt-1">Choose the fields to display and drag rows to arrange their order. Your layout is saved to your account and follows you across devices.</p></div><button type="button" id="job-columns-close" class="text-slate-400 text-xl" aria-label="Close">×</button></div><div id="job-columns-manager-list" class="space-y-2 mt-5"></div><div class="flex flex-wrap justify-between gap-2 mt-5"><button type="button" id="job-columns-reset" class="px-3 py-2 border rounded-lg text-xs">Restore default layout</button><div class="flex gap-2"><button type="button" id="job-columns-cancel" class="px-3 py-2 border rounded-lg text-xs">Cancel</button><button type="button" id="job-columns-save" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold">Save My View</button></div></div></section>`);
      const list = document.getElementById('job-columns-manager-list');
      let dragging = '';
      const paint = () => {
        list.innerHTML = draft.order.map((id, index) => {
          const meta = JOB_LIST_COLUMN_DEFS.find(column => column.id === id);
          const checked = draft.visible.includes(id);
          const mandatory = Boolean(meta.mandatory);
          return `<div class="job-column-preference-row flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" draggable="true" data-job-column-item="${id}"><span class="cursor-grab text-slate-400 select-none" aria-hidden="true">⠿</span><label class="flex items-center gap-2 flex-1 min-w-0 text-sm font-medium text-slate-700"><input type="checkbox" data-job-column-visible="${id}" ${checked ? 'checked' : ''} ${mandatory ? 'disabled' : ''}><span>${esc(meta.label)}${mandatory ? ' (required)' : ''}</span></label><span class="text-[10px] text-slate-400 hidden sm:inline">Drag to reorder</span><button type="button" data-job-column-move="up" data-id="${id}" ${index===0?'disabled':''} class="px-2 py-1 rounded border bg-white text-xs disabled:opacity-30" aria-label="Move ${esc(meta.label)} up">↑</button><button type="button" data-job-column-move="down" data-id="${id}" ${index===draft.order.length-1?'disabled':''} class="px-2 py-1 rounded border bg-white text-xs disabled:opacity-30" aria-label="Move ${esc(meta.label)} down">↓</button></div>`;
        }).join('');
      };
      paint();
      list.addEventListener('change', event => {
        const input = event.target.closest('[data-job-column-visible]'); if (!input) return;
        const id = input.dataset.jobColumnVisible;
        if (input.checked && !draft.visible.includes(id)) draft.visible.push(id);
        if (!input.checked) draft.visible = draft.visible.filter(value => value !== id);
      });
      list.addEventListener('click', event => {
        const button = event.target.closest('[data-job-column-move]'); if (!button) return;
        const index = draft.order.indexOf(button.dataset.id); const next = button.dataset.jobColumnMove === 'up' ? index - 1 : index + 1;
        if (index < 0 || next < 0 || next >= draft.order.length) return;
        [draft.order[index], draft.order[next]] = [draft.order[next], draft.order[index]]; paint();
      });
      list.addEventListener('dragstart', event => {
        const row = event.target.closest('[data-job-column-item]'); if (!row) return;
        dragging = row.dataset.jobColumnItem; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', dragging); row.classList.add('opacity-50');
      });
      list.addEventListener('dragend', () => { list.querySelectorAll('[data-job-column-item]').forEach(row => row.classList.remove('opacity-50')); dragging = ''; });
      list.addEventListener('dragover', event => { if (event.target.closest('[data-job-column-item]')) event.preventDefault(); });
      list.addEventListener('drop', event => {
        const row = event.target.closest('[data-job-column-item]'); if (!row) return; event.preventDefault();
        const target = row.dataset.jobColumnItem; const source = dragging || event.dataTransfer.getData('text/plain');
        if (!source || source === target) return;
        const from = draft.order.indexOf(source); const to = draft.order.indexOf(target); if (from < 0 || to < 0) return;
        draft.order.splice(from, 1); draft.order.splice(from < to ? to - 1 : to, 0, source); paint();
      });
      const close = () => closeModal();
      document.getElementById('job-columns-close').onclick = close;
      document.getElementById('job-columns-cancel').onclick = close;
      document.getElementById('job-columns-reset').onclick = () => { draft.order = [...JOB_LIST_COLUMN_DEFAULT_ORDER]; draft.visible = [...JOB_LIST_COLUMN_DEFAULT_VISIBLE]; paint(); };
      document.getElementById('job-columns-save').onclick = async event => {
        const button = event.currentTarget; button.disabled = true; button.textContent = 'Saving…';
        try { await saveJobListColumnPreferences(draft); closeModal(); render(); showToast('Your Jobs & Tasks column layout was saved to your account.', 'success'); }
        catch (error) { button.disabled = false; button.textContent = 'Save My View'; showToast(error.message || 'Unable to save your column layout.', 'error'); }
      };
    }

    const JOB_PRIORITIES = ['Critical', 'High', 'Medium', 'Low', 'Normal'];

    function jobPriorityBadgeClass(priority) {
      return ({ Critical: 'bg-rose-100 text-rose-800 border-rose-300', High: 'bg-orange-100 text-orange-800 border-orange-300', Medium: 'bg-amber-100 text-amber-800 border-amber-300', Low: 'bg-sky-100 text-sky-800 border-sky-300', Normal: 'bg-slate-100 text-slate-700 border-slate-200' })[priority || 'Normal'] || 'bg-slate-100 text-slate-700 border-slate-200';
    }

    const JOB_STATUSES = [
      'Not Started',
      'Production In Progress',
      'QC In Progress',
      'Delivery Today',
      'In Query',
      'Hold By Client',
      'Completed',
      'Delivered'
    ];

    // Delivery is a distinct job-level status. Completing tasks or marking a job
    // Completed does not count as delivery; only the explicit Delivered status does.
    function jobStatusDisplayLabel(status) {
      return status || 'Not Started';
    }

    const TASK_STATUSES = [
      'Not Started',
      'In Progress',
      'Completed',
      'QC Required',
      'Have Doubt',
      'Need Query Raise'
    ];

    const TASK_TEMPLATE = [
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

    function buildTasksForJob(jobId, presets = {}) {
      const list = [];
      let idx = 1;
      TASK_TEMPLATE.forEach(cat => {
        cat.subgroups.forEach(sg => {
          sg.tasks.forEach(tName => {
            const p = presets[tName] || {};
            list.push({
              id: `${jobId}-t-${idx++}`,
              category: cat.category,
              subgroup: sg.subgroup,
              name: tName,
              assignedTo: p.assignedTo || '',
              status: p.status || 'Not Started',
              filePath: p.filePath || '',
              note: p.note || '',
              updatedBy: p.updatedBy || '',
              updatedAt: p.updatedAt || '',
              locked: p.status === 'Completed',
              dueDate: p.dueDate || '',
              dependsOn: Array.isArray(p.dependsOn) ? p.dependsOn : []
            });
          });
        });
      });
      return list;
    }

    // =========================================================================
    // 2. INITIAL STATE (SERVER-AUTHORITATIVE)
    // =========================================================================
    // Server-side storage is authoritative; browser storage is not used for business records.

    function createInitialState() {
      // Start with no fictitious jobs, employees or activity. The server is authoritative.
      return {
        users: [],
        jobs: [],
        activityLogs: [],
        attendanceLogs: [],
        forecastPlans: [],
        personalTasks: [],
        guidelines: [],
        appTimeZone: 'Asia/Kolkata',
        revision: 0,
        currentUserId: null,
        activeTab: 'dashboard',
        todoFilter: 'active',
        todoSearchQuery: '',
        selectedJobId: null,
        selectedTaskIds: [],
        showArchivedTasks: false,
        jobViewMode: 'list',
        jobListDisplayMode: 'list',
        jobSearchQuery: '',
        jobStatusFilter: 'All',
        jobAssigneeFilter: 'All',
        jobPriorityFilter: 'All',
        jobDueFilter: 'All',
        jobTaskCategoryFilter: 'All',
        jobListColumnPreferences: null,
        dashboardMode: 'job',
        searchQuery: '',
        statusFilter: 'All',
        categoryFilter: 'All',
        taskAssigneeFilter: 'All',
        taskPriorityFilter: 'All',
        taskDueFilter: 'All',
        dashboardDateFrom: '',
        dashboardDateTo: '',
        marketFilterState: 'All',
        marketFilterCity: 'All',
        marketTrendGranularity: 'monthly',
        guidelineGroupBy: 'none',
        adminSubTab: 'users',
        adminUserSearch: '',
        adminRoleFilter: 'All',
        adminLocationFilter: 'All',
        adminAccessFilter: 'all',
        selectedAdminUserIds: [],
        tableDensity: getTableDensity(null),
        sidebarCollapsed: false,
        collapsedTaskCategories: {},
        mobileNavOpen: false
      };
    }

    let currentSessionUser = null;
    let socket = null;
    let workspacePrefPending = 0;
    let workspacePrefQueue = Promise.resolve();
    let state = createInitialState();
    let serverMaintenanceMode = false;
    let serverMaintenanceMeta = { updatedAt: '', updatedBy: '' };
    const MAINTENANCE_ERROR_TEXT = '409 - Server maintenance is in the way.';
    let isRenderingMaintenanceLogout = false;

    const DEFAULT_COMPANION_NAMES = { pin: 'Clippy', dog: 'Puppy', cat: 'Kitty' };

    const ACCENT_THEMES = [
      { id: 'ocean-blue', label: 'Ocean Blue', color: '#2563eb' },
      { id: 'indigo-royal', label: 'Indigo Royal', color: '#4f46e5' },
      { id: 'violet-pulse', label: 'Violet Pulse', color: '#7c3aed' },
      { id: 'plum-berry', label: 'Plum Berry', color: '#9333ea' },
      { id: 'orchid-bloom', label: 'Orchid Bloom', color: '#c026d3' },
      { id: 'rose-crimson', label: 'Rose Crimson', color: '#e11d48' },
      { id: 'ruby-velvet', label: 'Ruby Velvet', color: '#dc2626' },
      { id: 'coral-sunset', label: 'Coral Sunset', color: '#ea580c' },
      { id: 'copper-bronze', label: 'Copper Bronze', color: '#b45309' },
      { id: 'amber-gold', label: 'Amber Gold', color: '#d97706' },
      { id: 'lime-spark', label: 'Lime Spark', color: '#65a30d' },
      { id: 'emerald-jade', label: 'Emerald Jade', color: '#059669' },
      { id: 'forest-pine', label: 'Forest Pine', color: '#15803d' },
      { id: 'mint-fresh', label: 'Mint Fresh', color: '#10b981' },
      { id: 'teal-lagoon', label: 'Teal Lagoon', color: '#0d9488' },
      { id: 'cyan-sky', label: 'Cyan Sky', color: '#0284c7' },
      { id: 'sapphire-ice', label: 'Sapphire Ice', color: '#0891b2' },
      { id: 'midnight-cobalt', label: 'Midnight Cobalt', color: '#1d4ed8' },
      { id: 'slate-steel', label: 'Slate Steel', color: '#475569' },
      { id: 'graphite-mono', label: 'Graphite Mono', color: '#27272a' }
    ];
    const ACCENT_THEME_IDS = new Set(ACCENT_THEMES.map(t => t.id));

    function getAccentTheme() {
      const serverVal = state?.viewPreferences?.accentTheme;
      if (typeof serverVal === 'string' && ACCENT_THEME_IDS.has(serverVal)) return serverVal;
      try {
        const stored = localStorage.getItem('fiberops-accent-theme');
        if (stored && ACCENT_THEME_IDS.has(stored)) return stored;
      } catch (_) {}
      return 'ocean-blue';
    }

    function applyAccentTheme(themeId, persist = false) {
      const selected = ACCENT_THEME_IDS.has(themeId) ? themeId : 'ocean-blue';
      document.documentElement.dataset.accent = selected;
      try { localStorage.setItem('fiberops-accent-theme', selected); } catch (_) {}
      if (persist && currentSessionUser) {
        saveWorkspacePreferences({ accentTheme: selected });
      }
      document.querySelectorAll('[data-accent-pick]').forEach(btn => {
        const active = btn.dataset.accentPick === selected;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    // Persistent Browser Storage (IndexedDB with localStorage fallback) + Section Delta Sync
    const STATE_CACHE_DB_NAME = 'fiberops-cache-v1';
    const STATE_CACHE_STORE = 'workspace';
    let cachedSectionHashes = {};
    let stateCacheDbPromise = null;

    function openStateCacheDb() {
      if (typeof indexedDB === 'undefined') return Promise.resolve(null);
      if (stateCacheDbPromise) return stateCacheDbPromise;
      stateCacheDbPromise = new Promise(resolve => {
        try {
          const req = indexedDB.open(STATE_CACHE_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STATE_CACHE_STORE)) {
              db.createObjectStore(STATE_CACHE_STORE);
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
      return stateCacheDbPromise;
    }

    async function writeBrowserStateCache(userId, serverStateSnapshot, hashes = null) {
      if (!userId || !serverStateSnapshot) return;
      const payload = {
        userId: String(userId),
        revision: Number(serverStateSnapshot.revision || 0),
        savedAt: Date.now(),
        hashes: hashes && typeof hashes === 'object' ? hashes : cachedSectionHashes,
        state: {
          revision: serverStateSnapshot.revision,
          users: serverStateSnapshot.users || [],
          viewPreferences: serverStateSnapshot.viewPreferences || {},
          jobs: serverStateSnapshot.jobs || [],
          activityLogs: (serverStateSnapshot.activityLogs || []).slice(0, 500),
          adminAuditLogs: (serverStateSnapshot.adminAuditLogs || []).slice(0, 300),
          attendanceLogs: serverStateSnapshot.attendanceLogs || [],
          forecastPlans: serverStateSnapshot.forecastPlans || [],
          personalTasks: serverStateSnapshot.personalTasks || [],
          guidelines: serverStateSnapshot.guidelines || [],
          notifications: serverStateSnapshot.notifications || [],
          appTimeZone: serverStateSnapshot.appTimeZone || 'Asia/Kolkata'
        }
      };
      const db = await openStateCacheDb();
      if (db) {
        await new Promise(resolve => {
          try {
            const tx = db.transaction(STATE_CACHE_STORE, 'readwrite');
            tx.objectStore(STATE_CACHE_STORE).put(payload, `state:${userId}`);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          } catch (_) { resolve(); }
        });
      } else {
        try {
          localStorage.setItem(`fiberops_state_cache_v1_${userId}`, JSON.stringify(payload));
        } catch (_) {}
      }
    }

    async function readBrowserStateCache(userId) {
      if (!userId) return null;
      const db = await openStateCacheDb();
      if (db) {
        const result = await new Promise(resolve => {
          try {
            const tx = db.transaction(STATE_CACHE_STORE, 'readonly');
            const req = tx.objectStore(STATE_CACHE_STORE).get(`state:${userId}`);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
          } catch (_) { resolve(null); }
        });
        if (result && result.state) return result;
      }
      try {
        const raw = localStorage.getItem(`fiberops_state_cache_v1_${userId}`);
        return raw ? JSON.parse(raw) : null;
      } catch (_) { return null; }
    }

    async function syncWorkspaceDelta() {
      if (!currentSessionUser) return false;
      const sinceRev = Number(state.revision || 0);
      const params = new URLSearchParams({ sinceRevision: String(sinceRev) });
      if (cachedSectionHashes && Object.keys(cachedSectionHashes).length) {
        params.set('hashes', JSON.stringify(cachedSectionHashes));
      }
      try {
        const res = await apiRequest(`/api/state/sync?${params.toString()}`);
        if (!res || !res.ok) return false;
        if (res.unchanged) return true;
        if (res.sectionHashes && typeof res.sectionHashes === 'object') {
          cachedSectionHashes = res.sectionHashes;
        }
        const merged = { ...state, revision: res.revision, ...(res.meta || {}), ...(res.sections || {}) };
        applyServerState(merged, true);
        void writeBrowserStateCache(currentSessionUser.id, merged, cachedSectionHashes);
        return true;
      } catch (_) {
        return false;
      }
    }

    // Shift-based randomized break reminder messages (friendly tone)
    const SHIFT_BREAK_SCHEDULES = {
      General: { hour: 13, minute: 0, label: '1:00 PM Lunch Break' },
      Morning: { hour: 9, minute: 0, label: '9:00 AM Break' },
      Evening: { hour: 18, minute: 30, label: '6:30 PM Break' },
      Night: { hour: 2, minute: 0, label: '2:00 AM Break' }
    };

    const SHIFT_BREAK_MESSAGES = {
      General: [
        "Hey! It's lunch break — let's go grab lunch and we'll continue once you're back.",
        "1:00 PM already! Step away for a nice lunch, I'll guard your workspace.",
        "Lunch o'clock! Refuel and relax for a bit — your tasks will be right here when you return."
      ],
      Morning: [
        "Hey! It's 9:00 AM morning break — grab a coffee or stretch, we'll pick right back up!",
        "Morning break time! Take a breather and sip some water — I'll keep an eye on your tasks.",
        "Great start to the shift! Time for your 9 AM break — go recharge!"
      ],
      Evening: [
        "Hey! It's 6:30 PM break time — grab a snack and unwind for a few minutes!",
        "Evening break check-in! Step away from the screen for a bit, we'll finish strong after.",
        "6:30 PM already — time for a quick break! I'll keep your seat warm."
      ],
      Night: [
        "Hey night owl! It's 2:00 AM break time — stretch your legs and grab a quick snack!",
        "2 AM break reminder! Take a short pause to refresh, you're doing awesome tonight.",
        "Halfway hustle! It's your 2 AM break — blink, stretch, and hydrate before we jump back in."
      ]
    };

    function maybeTriggerShiftBreakReminder() {
      const user = getCurrentUser();
      if (!user || !currentSessionUser) return;
      const shiftName = SHIFT_BREAK_SCHEDULES[user.shift] ? user.shift : 'General';
      const schedule = SHIFT_BREAK_SCHEDULES[shiftName];
      const now = new Date();
      const targetMin = schedule.hour * 60 + schedule.minute;
      const currentMin = now.getHours() * 60 + now.getMinutes();
      if (currentMin < targetMin || currentMin > targetMin + 12) return;
      const dateKey = isoDaysOffset(0);
      const dedupeKey = `fiberops-break-reminder:${user.id}:${dateKey}:${shiftName}`;
      try {
        if (localStorage.getItem(dedupeKey) === 'sent') return;
        localStorage.setItem(dedupeKey, 'sent');
      } catch (_) {}
      const pool = SHIFT_BREAK_MESSAGES[shiftName] || SHIFT_BREAK_MESSAGES.General;
      const msg = pool[Math.floor(Math.random() * pool.length)];
      showToast(msg, 'info');
      if (companionRuntime.prefs.enabled && companionRuntime.stageEl) {
        wakeCompanion({ silent: true });
        companionRuntime.stage?.triggerJump();
        showCompanionBubble(msg, { durationMs: 9000 });
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(`FiberOps · ${schedule.label}`, { body: msg, icon: '/assets/pwa-192.png' });
        } catch (_) {}
      }
    }

    const companionRuntime = {
      prefs: { enabled: true, type: 'pin', name: 'Clippy', followCursor: false, xp: 0, level: 1, tasksCompleted: 0 },
      stage: null,
      stageEl: null,
      popoverEl: null,
      houseCleanup: null,
      aiRafId: 0,
      aiLastTs: 0,
      roamTimer: null,
      sleepTimer: null,
      breakTimer: null,
      bubbleTimer: null,
      seqTimers: [],
      lastActivityAt: Date.now(),
      lastCursorMoveAt: 0,
      cursorX: null,
      cursorY: null,
      hovering: false,
      isSleeping: false,
      isTransitioning: false,
      popoverOpen: false,
      posX: 160,
      posY: 420,
      vx: 0,
      vy: 0,
      targetX: 160,
      targetY: 420,
      moveSpeed: 72,
      facingYaw: 1.25,
      behavior: 'idle',
      behaviorUntil: 0,
      onArrive: null,
      allowUnclamped: false,
      activityBound: false,
      mountRetryTimer: null
    };

    function companionStorageKey(userId) {
      return `fiberops_companion_v1_${String(userId || 'anon')}`;
    }

    function normalizeCompanionPrefs(raw, fallbackType = 'pin') {
      const base = raw && typeof raw === 'object' ? raw : {};
      const type = ['pin', 'dog', 'cat'].includes(base.type) ? base.type : fallbackType;
      const defaultName = DEFAULT_COMPANION_NAMES[type] || 'Clippy';
      const cleanName = typeof base.name === 'string' && base.name.trim()
        ? base.name.trim().replace(/[\r\n<>]/g, '').slice(0, 24)
        : defaultName;
      const xp = Number.isFinite(Number(base.xp)) ? Math.max(0, Math.min(1000000, Math.trunc(Number(base.xp)))) : 0;
      const level = Math.max(1, 1 + Math.floor(xp / 100));
      const tasksCompleted = Number.isFinite(Number(base.tasksCompleted)) ? Math.max(0, Math.min(1000000, Math.trunc(Number(base.tasksCompleted)))) : 0;
      return {
        enabled: base.enabled !== false,
        type,
        name: cleanName,
        followCursor: Boolean(base.followCursor),
        xp,
        level,
        tasksCompleted
      };
    }

    function syncCompanionPrefsFromState() {
      const userId = currentSessionUser ? currentSessionUser.id : null;
      const serverComp = state.viewPreferences && state.viewPreferences.companion;
      let chosen = serverComp;
      if (!chosen && userId) {
        try {
          chosen = JSON.parse(localStorage.getItem(companionStorageKey(userId)) || 'null');
        } catch (_) {}
      }
      companionRuntime.prefs = normalizeCompanionPrefs(chosen, 'pin');
      if (userId) {
        try {
          localStorage.setItem(companionStorageKey(userId), JSON.stringify(companionRuntime.prefs));
        } catch (_) {}
      }
      return companionRuntime.prefs;
    }

    function persistCompanionPrefs() {
      const userId = currentSessionUser ? currentSessionUser.id : null;
      companionRuntime.prefs = normalizeCompanionPrefs(companionRuntime.prefs, companionRuntime.prefs.type);
      if (userId) {
        try {
          localStorage.setItem(companionStorageKey(userId), JSON.stringify(companionRuntime.prefs));
        } catch (_) {}
      }
      updateCompanionTagUI();
      updateHeaderCompanionButton();
      if (companionRuntime.popoverOpen) renderCompanionPopover();
      return saveWorkspacePreferences({ companion: companionRuntime.prefs });
    }

    function stopCompanionAiLoop() {
      if (companionRuntime.aiRafId) {
        cancelAnimationFrame(companionRuntime.aiRafId);
        companionRuntime.aiRafId = 0;
      }
      companionRuntime.aiLastTs = 0;
    }

    function clearCompanionTimers() {
      stopCompanionAiLoop();
      clearTimeout(companionRuntime.roamTimer);
      clearTimeout(companionRuntime.sleepTimer);
      clearInterval(companionRuntime.breakTimer);
      clearTimeout(companionRuntime.bubbleTimer);
      clearTimeout(companionRuntime.mountRetryTimer);
      while (companionRuntime.seqTimers.length) {
        clearTimeout(companionRuntime.seqTimers.pop());
      }
      companionRuntime.roamTimer = null;
      companionRuntime.sleepTimer = null;
      companionRuntime.breakTimer = null;
      companionRuntime.bubbleTimer = null;
      companionRuntime.mountRetryTimer = null;
      companionRuntime.onArrive = null;
    }

    function scheduleSeqTimer(fn, ms) {
      const id = setTimeout(fn, ms);
      companionRuntime.seqTimers.push(id);
      return id;
    }

    function recordCompanionActivity() {
      companionRuntime.lastActivityAt = Date.now();
      if (companionRuntime.isSleeping && currentSessionUser && companionRuntime.prefs.enabled) {
        const hour = new Date().getHours();
        if (hour >= 6 && hour < 22) {
          wakeCompanion({ silent: true });
        }
      }
    }

    function bindCompanionGlobalActivity() {
      if (companionRuntime.activityBound) return;
      companionRuntime.activityBound = true;
      ['pointerdown', 'keydown', 'scroll'].forEach(evt => {
        window.addEventListener(evt, recordCompanionActivity, { passive: true });
      });
      // Smooth cursor tracking: simply update cursor coordinates; the rAF pet engine steers naturally toward it!
      window.addEventListener('pointermove', event => {
        companionRuntime.cursorX = event.clientX;
        companionRuntime.cursorY = event.clientY;
        companionRuntime.lastCursorMoveAt = Date.now();
      }, { passive: true });
      window.addEventListener('resize', () => {
        if (!companionRuntime.stageEl || !companionRuntime.prefs.enabled) return;
        const dims = getCompanionDims();
        companionRuntime.stage?.resize(dims.w, dims.h);
        if (!companionRuntime.allowUnclamped && !companionRuntime.isTransitioning) {
          const floorY = getCompanionFloorY();
          companionRuntime.targetY = floorY;
          companionRuntime.posY = Math.min(floorY, companionRuntime.posY);
          const maxX = Math.max(8, window.innerWidth - dims.w - 8);
          companionRuntime.posX = Math.max(8, Math.min(maxX, companionRuntime.posX));
          companionRuntime.targetX = Math.max(8, Math.min(maxX, companionRuntime.targetX));
        }
      }, { passive: true });
      document.addEventListener('click', event => {
        if (!companionRuntime.popoverOpen) return;
        if (event.target?.closest?.('#fiber-companion-popover, #fiber-companion-stage')) return;
        companionRuntime.popoverOpen = false;
        companionRuntime.popoverEl?.classList.add('hidden');
      });
    }

    function getCompanionDims() {
      return window.innerWidth <= 640 ? { w: 102, h: 86 } : { w: 124, h: 104 };
    }

    function getCompanionSize() {
      return getCompanionDims().w;
    }

    function getCompanionFloorY() {
      const dims = getCompanionDims();
      const mobileBar = document.getElementById('fiber-mobile-tabbar');
      const bottomOffset = mobileBar && window.getComputedStyle(mobileBar).display !== 'none'
        ? (mobileBar.offsetHeight || 64) + 16
        : 22;
      return Math.max(78, Math.round(window.innerHeight - bottomOffset - dims.h));
    }

    function clampCompanionPosition(x, y) {
      const dims = getCompanionDims();
      const floorY = getCompanionFloorY();
      const topMin = window.innerWidth <= 900 ? 108 : 74;
      const minX = 8;
      const maxX = Math.max(minX, window.innerWidth - dims.w - 8);
      return {
        x: Math.round(Math.max(minX, Math.min(maxX, x))),
        y: Math.round(Math.max(topMin, Math.min(floorY, y)))
      };
    }

    function getSearchOriginPoint() {
      const searchEl = document.getElementById('global-search-btn')
        || document.getElementById('fiber-header-search-slot')
        || document.querySelector('#app > .fiber-app-header');
      if (searchEl) {
        const rect = searchEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
      }
      return { x: window.innerWidth * 0.5, y: 36 };
    }

    function getTaskbarTargetPoint() {
      const dims = getCompanionDims();
      const floorY = getCompanionFloorY();
      const targetCenterX = window.innerWidth <= 640
        ? Math.max(dims.w * 0.72, window.innerWidth * 0.28)
        : Math.max(dims.w * 0.85, Math.min(window.innerWidth - dims.w, 290));
      return { x: targetCenterX, y: floorY + dims.h * 0.5 };
    }

    function ensureCompanionDOM() {
      bindCompanionGlobalActivity();
      if (!companionRuntime.stageEl || !document.body.contains(companionRuntime.stageEl)) {
        const stageEl = document.createElement('div');
        stageEl.id = 'fiber-companion-stage';
        stageEl.className = 'fiber-companion-stage is-hidden';
        stageEl.innerHTML = `
          <div id="fiber-companion-bubble" class="fiber-companion-bubble hidden" role="status" aria-live="polite"></div>
          <div id="fiber-companion-zzz" class="fiber-companion-zzz hidden" aria-hidden="true">Zzz</div>
          <div id="fiber-companion-fx" aria-hidden="true"></div>
          <button type="button" id="fiber-companion-hit" class="fiber-companion-actor-hit" aria-label="Workspace companion controls">
            <div id="fiber-companion-canvas-wrap" class="fiber-companion-canvas-wrap"></div>
            <span class="fiber-companion-tag">
              <span id="fiber-companion-tag-name"></span>
              <span id="fiber-companion-tag-lv" class="fiber-companion-tag-lv"></span>
            </span>
          </button>
        `;
        document.body.appendChild(stageEl);
        companionRuntime.stageEl = stageEl;
        const hitBtn = stageEl.querySelector('#fiber-companion-hit');
        hitBtn?.addEventListener('pointerenter', () => {
          companionRuntime.hovering = true;
        });
        hitBtn?.addEventListener('pointerleave', () => {
          companionRuntime.hovering = false;
        });
        hitBtn?.addEventListener('click', event => {
          event.stopPropagation();
          recordCompanionActivity();
          if (companionRuntime.isSleeping) {
            wakeCompanion({ silent: false });
          } else {
            // Gentle happy wiggle / sit-and-wag attention instead of jarring jumps
            companionRuntime.behavior = 'sit';
            companionRuntime.behaviorUntil = performance.now() + 3400;
            companionRuntime.vx *= 0.25;
            if (companionRuntime.prefs.type !== 'pin') {
              companionRuntime.stage?.setPose('sit', { facingX: companionRuntime.posX < window.innerWidth * 0.5 ? 0.65 : -0.65 });
            } else {
              companionRuntime.stage?.triggerJump();
            }
          }
          toggleCompanionPopover();
        });
      }
      if (!companionRuntime.popoverEl || !document.body.contains(companionRuntime.popoverEl)) {
        const pop = document.createElement('section');
        pop.id = 'fiber-companion-popover';
        pop.className = 'fiber-companion-popover hidden';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', 'Workspace companion settings');
        document.body.appendChild(pop);
        companionRuntime.popoverEl = pop;
      }
      updateCompanionTagUI();
    }

    function updateCompanionTagUI() {
      const stageEl = companionRuntime.stageEl;
      if (!stageEl) return;
      const nameEl = stageEl.querySelector('#fiber-companion-tag-name');
      const lvEl = stageEl.querySelector('#fiber-companion-tag-lv');
      if (nameEl) nameEl.textContent = companionRuntime.prefs.name || DEFAULT_COMPANION_NAMES[companionRuntime.prefs.type] || 'Clippy';
      if (lvEl) lvEl.textContent = `Lv.${companionRuntime.prefs.level || 1}`;
    }

    function mountCompanionWebGL() {
      ensureCompanionDOM();
      const wrap = companionRuntime.stageEl?.querySelector('#fiber-companion-canvas-wrap');
      if (!wrap) return;
      if (companionRuntime.stage) {
        companionRuntime.stage.setType(companionRuntime.prefs.type);
        const dims = getCompanionDims();
        companionRuntime.stage.resize(dims.w, dims.h);
        return;
      }
      if (!window.FiberCompanion3D || typeof window.FiberCompanion3D.createActorStage !== 'function') {
        wrap.innerHTML = '';
        clearTimeout(companionRuntime.mountRetryTimer);
        companionRuntime.mountRetryTimer = setTimeout(() => {
          if (currentSessionUser && companionRuntime.prefs.enabled && !companionRuntime.stage) {
            mountCompanionWebGL();
          }
        }, 160);
        return;
      }
      companionRuntime.stage = window.FiberCompanion3D.createActorStage(wrap, companionRuntime.prefs.type);
    }

    function applyCompanionTransform() {
      const stageEl = companionRuntime.stageEl;
      if (!stageEl) return;
      stageEl.style.transform = `translate3d(${companionRuntime.posX.toFixed(1)}px, ${companionRuntime.posY.toFixed(1)}px, 0)`;
      if (companionRuntime.popoverOpen) positionCompanionPopover();
    }

    function placeCompanionStageAt(x, y, options = {}) {
      ensureCompanionDOM();
      const pos = options.unclamped ? { x, y } : clampCompanionPosition(x, y);
      if (options.instant) {
        companionRuntime.posX = pos.x;
        companionRuntime.posY = pos.y;
        companionRuntime.targetX = pos.x;
        companionRuntime.targetY = pos.y;
        companionRuntime.vx = 0;
        companionRuntime.vy = 0;
        companionRuntime.allowUnclamped = Boolean(options.unclamped);
        if (typeof options.facingX === 'number') companionRuntime.facingYaw = options.facingX;
        applyCompanionTransform();
        if (companionRuntime.stage && options.pose) {
          companionRuntime.stage.setPose(options.pose, { facingX: companionRuntime.facingYaw });
        }
      } else {
        companionRuntime.allowUnclamped = Boolean(options.unclamped);
        companionRuntime.targetX = pos.x;
        companionRuntime.targetY = pos.y;
        companionRuntime.moveSpeed = options.speed || (companionRuntime.prefs.type === 'cat' ? 78 : 88);
        companionRuntime.behavior = options.behavior || 'walk';
        companionRuntime.behaviorUntil = performance.now() + 9000;
        companionRuntime.onArrive = typeof options.onArrive === 'function' ? options.onArrive : null;
      }
      if (options.jump && companionRuntime.stage) {
        companionRuntime.stage.triggerJump();
      }
    }

    function pickOrganicCompanionBehavior(now) {
      const isPin = companionRuntime.prefs.type === 'pin';
      const dims = getCompanionDims();
      const floorY = getCompanionFloorY();
      const minX = 16;
      const maxX = Math.max(minX, window.innerWidth - dims.w - 16);

      if (isPin) {
        // Classic gentle floating assistant near lower edge
        const r = Math.random();
        if (r < 0.45) {
          const span = Math.min(340, (maxX - minX) * 0.55);
          const candidate = companionRuntime.posX + (Math.random() - 0.5) * span * 2;
          companionRuntime.targetX = Math.max(minX, Math.min(maxX, candidate));
          companionRuntime.targetY = floorY - Math.random() * 24;
          companionRuntime.moveSpeed = 36 + Math.random() * 24;
          companionRuntime.behavior = 'walk';
          companionRuntime.behaviorUntil = now + 7000;
        } else {
          companionRuntime.targetX = companionRuntime.posX;
          companionRuntime.targetY = floorY - Math.random() * 14;
          companionRuntime.behavior = 'idle';
          companionRuntime.behaviorUntil = now + 3800 + Math.random() * 4800;
        }
        return;
      }

      // Weighted realistic quadruped pet AI (Puppy & Kitty) — stays grounded on floor!
      const roll = Math.random();
      if (roll < 0.46) {
        // Natural walk along the floor (short stroll OR longer curious patrol)
        const isLongWalk = Math.random() < 0.35;
        const delta = isLongWalk
          ? (Math.random() < 0.5 ? -1 : 1) * (160 + Math.random() * Math.min(420, (maxX - minX) * 0.6))
          : (Math.random() - 0.5) * 260;
        let nextX = companionRuntime.posX + delta;
        if (nextX < minX || nextX > maxX) {
          nextX = minX + Math.random() * (maxX - minX);
        }
        // Avoid tiny twitch moves
        if (Math.abs(nextX - companionRuntime.posX) < 55) {
          nextX = companionRuntime.posX < (minX + maxX) * 0.5
            ? Math.min(maxX, companionRuntime.posX + 120 + Math.random() * 110)
            : Math.max(minX, companionRuntime.posX - 120 - Math.random() * 110);
        }
        companionRuntime.targetX = Math.max(minX, Math.min(maxX, nextX));
        companionRuntime.targetY = floorY;
        const isCat = companionRuntime.prefs.type === 'cat';
        // Variable natural speed: calm stroll vs brisk trot
        companionRuntime.moveSpeed = Math.random() < 0.3
          ? (isCat ? 98 + Math.random() * 28 : 112 + Math.random() * 32)
          : (isCat ? 48 + Math.random() * 24 : 58 + Math.random() * 26);
        companionRuntime.behavior = 'walk';
        companionRuntime.behaviorUntil = now + 9000;
        companionRuntime.onArrive = null;
      } else if (roll < 0.66) {
        // Sit down nicely and watch the workspace
        companionRuntime.behavior = 'sit';
        companionRuntime.behaviorUntil = now + 3800 + Math.random() * 4800;
      } else if (roll < 0.80) {
        // Stand calmly breathing & glancing around
        companionRuntime.behavior = 'idle';
        companionRuntime.behaviorUntil = now + 2400 + Math.random() * 3400;
      } else if (roll < 0.92) {
        // Sniff the floor curiously
        companionRuntime.behavior = 'sniff';
        companionRuntime.behaviorUntil = now + 2200 + Math.random() * 2200;
      } else {
        // Playful stretch / bow
        companionRuntime.behavior = 'stretch';
        companionRuntime.behaviorUntil = now + 1800 + Math.random() * 1400;
      }
    }

    function stepCompanionAi(ts) {
      if (!currentSessionUser || !companionRuntime.prefs.enabled || !companionRuntime.stageEl) {
        companionRuntime.aiRafId = 0;
        return;
      }
      const prevTs = companionRuntime.aiLastTs || ts;
      companionRuntime.aiLastTs = ts;
      const dt = Math.min(0.05, Math.max(0.004, (ts - prevTs) / 1000));
      const now = performance.now();
      const dims = getCompanionDims();
      const isPin = companionRuntime.prefs.type === 'pin';
      const modalOpen = Boolean(document.querySelector('#modal-root:not(.hidden)'));

      // Follow cursor naturally along the ground plane when enabled (no teleporting!)
      const followActive = Boolean(
        companionRuntime.prefs.followCursor &&
        !companionRuntime.isSleeping &&
        !companionRuntime.isTransitioning &&
        !companionRuntime.popoverOpen &&
        !modalOpen &&
        companionRuntime.cursorX !== null &&
        (Date.now() - companionRuntime.lastCursorMoveAt < 3500)
      );

      if (followActive) {
        const floorY = getCompanionFloorY();
        const standOff = companionRuntime.posX < companionRuntime.cursorX ? -68 : 18;
        const desiredX = Math.max(12, Math.min(window.innerWidth - dims.w - 12, companionRuntime.cursorX + standOff));
        const dist = desiredX - companionRuntime.posX;
        if (Math.abs(dist) > 26) {
          companionRuntime.targetX = desiredX;
          companionRuntime.targetY = isPin ? Math.max(90, Math.min(floorY, companionRuntime.cursorY - dims.h * 0.5)) : floorY;
          companionRuntime.moveSpeed = Math.min(165, 62 + Math.abs(dist) * 0.42);
          companionRuntime.behavior = 'walk';
          companionRuntime.behaviorUntil = now + 2000;
        } else if (companionRuntime.behavior === 'walk') {
          companionRuntime.behavior = isPin ? 'idle' : 'sit';
          companionRuntime.behaviorUntil = now + 2500;
        }
      } else if (!companionRuntime.isTransitioning && !companionRuntime.isSleeping && !companionRuntime.popoverOpen && !companionRuntime.onArrive) {
        if (now >= companionRuntime.behaviorUntil && companionRuntime.behavior !== 'walk') {
          pickOrganicCompanionBehavior(now);
        }
      }

      // Compute smooth velocity & position with real acceleration/deceleration (inertia!)
      const dx = companionRuntime.targetX - companionRuntime.posX;
      const dy = companionRuntime.targetY - companionRuntime.posY;
      const dist = Math.hypot(dx, dy);
      const moving = (companionRuntime.behavior === 'walk' || companionRuntime.behavior === 'enter' || companionRuntime.behavior === 'exit') && !companionRuntime.isSleeping;

      if (moving && dist > 3) {
        const decelFactor = dist < 52 ? Math.max(0.28, dist / 52) : 1;
        const maxV = companionRuntime.moveSpeed * decelFactor;
        const wantVx = (dx / dist) * maxV;
        const wantVy = (dy / dist) * maxV;
        const accel = 1 - Math.exp(-7.5 * dt);
        companionRuntime.vx += (wantVx - companionRuntime.vx) * accel;
        companionRuntime.vy += (wantVy - companionRuntime.vy) * accel;
      } else {
        const brake = 1 - Math.exp(-10 * dt);
        companionRuntime.vx += (0 - companionRuntime.vx) * brake;
        companionRuntime.vy += (0 - companionRuntime.vy) * brake;
        if (moving && dist <= 3) {
          companionRuntime.posX = companionRuntime.targetX;
          companionRuntime.posY = companionRuntime.targetY;
          companionRuntime.vx = 0;
          companionRuntime.vy = 0;
          const cb = companionRuntime.onArrive;
          companionRuntime.onArrive = null;
          if (cb) {
            cb();
          } else if (!companionRuntime.isTransitioning && !companionRuntime.isSleeping) {
            // Pause naturally after arriving (sit, sniff, or idle stand)
            const r = Math.random();
            companionRuntime.behavior = isPin ? 'idle' : (r < 0.42 ? 'sit' : (r < 0.72 ? 'sniff' : 'idle'));
            companionRuntime.behaviorUntil = now + 2600 + Math.random() * 4400;
          }
        }
      }

      companionRuntime.posX += companionRuntime.vx * dt;
      companionRuntime.posY += companionRuntime.vy * dt;

      if (!companionRuntime.allowUnclamped) {
        const clamped = clampCompanionPosition(companionRuntime.posX, companionRuntime.posY);
        companionRuntime.posX = clamped.x;
        companionRuntime.posY = clamped.y;
      }

      applyCompanionTransform();

      // Calculate natural facing yaw & head tracking
      const speedPx = Math.hypot(companionRuntime.vx, companionRuntime.vy);
      let headYaw = 0;
      let headPitch = 0;
      let attention = companionRuntime.hovering ? 1 : 0;

      if (companionRuntime.prefs.followCursor && companionRuntime.cursorX !== null && !companionRuntime.isSleeping) {
        attention = Math.max(attention, 0.55);
      }

      if (isPin) {
        companionRuntime.facingYaw = speedPx > 14 ? (companionRuntime.vx > 0 ? 0.36 : -0.36) : 0.20;
      } else if (speedPx > 12) {
        // Side profile when walking so ALL 4 legs, knees, neck, snout & tail are clearly visible!
        companionRuntime.facingYaw = companionRuntime.vx >= 0 ? 1.38 : -1.38;
      } else if (companionRuntime.isSleeping) {
        companionRuntime.facingYaw = companionRuntime.posX > window.innerWidth * 0.5 ? -1.15 : 1.15;
      } else {
        // Natural 3/4 stance angled gently toward center of screen (never dead-front flat)
        const faceRight = companionRuntime.cursorX !== null && attention > 0.3
          ? (companionRuntime.cursorX >= companionRuntime.posX + dims.w * 0.5)
          : (companionRuntime.posX < window.innerWidth * 0.5);
        companionRuntime.facingYaw = faceRight ? 0.96 : -0.96;
        if (companionRuntime.cursorX !== null && attention > 0.25) {
          const cx = companionRuntime.posX + dims.w * 0.5;
          const cy = companionRuntime.posY + dims.h * 0.4;
          const lookDx = companionRuntime.cursorX - cx;
          const lookDy = companionRuntime.cursorY - cy;
          headYaw = Math.max(-0.42, Math.min(0.42, (lookDx / 420) * (faceRight ? 0.5 : -0.5)));
          headPitch = Math.max(-0.32, Math.min(0.28, lookDy / 420));
        }
      }

      if (companionRuntime.stage && typeof companionRuntime.stage.setKinematics === 'function') {
        const poseMode = companionRuntime.isSleeping
          ? 'sleep'
          : (speedPx > 10 ? 'walk' : (companionRuntime.behavior === 'enter' || companionRuntime.behavior === 'exit' ? 'walk' : companionRuntime.behavior));
        const expression = companionRuntime.isSleeping
          ? 'sleepy'
          : (companionRuntime.hovering || companionRuntime.popoverOpen || poseMode === 'wave' || poseMode === 'sit' && attention > 0.3
            ? 'happy'
            : (poseMode === 'sniff' || attention > 0.25
              ? 'curious'
              : (poseMode === 'stretch' || speedPx > 105 ? 'excited' : 'idle')));
        companionRuntime.stage.setKinematics({
          mode: poseMode,
          expression,
          vxRatio: speedPx / 78,
          facingYaw: companionRuntime.facingYaw,
          headYaw,
          headPitch,
          attention
        });
      }

      companionRuntime.aiRafId = requestAnimationFrame(stepCompanionAi);
    }

    function startCompanionAiLoop() {
      if (companionRuntime.aiRafId) return;
      companionRuntime.aiLastTs = 0;
      companionRuntime.aiRafId = requestAnimationFrame(stepCompanionAi);
    }

    function highlightTargetEl(el, durationMs = 1500) {
      if (!el || !el.classList) return;
      el.classList.add('fiber-companion-target-ring');
      scheduleSeqTimer(() => el.classList.remove('fiber-companion-target-ring'), durationMs);
    }

    function showCompanionBubble(text, opts = {}) {
      ensureCompanionDOM();
      const bubble = companionRuntime.stageEl?.querySelector('#fiber-companion-bubble');
      if (!bubble) return;
      clearTimeout(companionRuntime.bubbleTimer);
      const actions = Array.isArray(opts.actions) ? opts.actions : [];
      bubble.innerHTML = `
        <p style="margin:0;font-weight:600;">${esc(text)}</p>
        ${actions.length ? `<div class="fiber-companion-bubble-actions">${actions.map((act, idx) => `<button type="button" data-companion-act="${idx}" class="fiber-companion-bubble-btn ${act.variant === 'primary' ? 'is-primary' : act.variant === 'blue' ? 'is-blue' : ''}">${esc(act.label)}</button>`).join('')}</div>` : ''}
      `;
      bubble.classList.remove('hidden');
      bubble.querySelectorAll('[data-companion-act]').forEach(btn => {
        btn.onclick = event => {
          event.stopPropagation();
          const act = actions[Number(btn.dataset.companionAct)];
          if (act && typeof act.onClick === 'function') act.onClick();
        };
      });
      const durationMs = opts.durationMs === 0 ? 0 : (opts.durationMs || 5200);
      if (durationMs > 0) {
        companionRuntime.bubbleTimer = setTimeout(() => {
          bubble.classList.add('hidden');
        }, durationMs);
      }
    }

    function hideCompanionBubble() {
      clearTimeout(companionRuntime.bubbleTimer);
      companionRuntime.stageEl?.querySelector('#fiber-companion-bubble')?.classList.add('hidden');
    }

    function updateCompanionSleepVisuals() {
      const zzz = companionRuntime.stageEl?.querySelector('#fiber-companion-zzz');
      if (zzz) zzz.classList.toggle('hidden', !companionRuntime.isSleeping);
      if (companionRuntime.isSleeping) {
        companionRuntime.behavior = 'sleep';
        companionRuntime.vx = 0;
        companionRuntime.vy = 0;
        companionRuntime.targetX = companionRuntime.posX;
        companionRuntime.targetY = companionRuntime.posY;
      } else {
        companionRuntime.behavior = 'idle';
        companionRuntime.behaviorUntil = performance.now() + 2600;
      }
    }

    function putCompanionToSleep(reason = 'late') {
      if (!companionRuntime.prefs.enabled || companionRuntime.isTransitioning) return;
      companionRuntime.isSleeping = true;
      updateCompanionSleepVisuals();
      showCompanionBubble(
        reason === 'late'
          ? `It's getting late… ${companionRuntime.prefs.name} is curling up for a nap. Tap me anytime!`
          : `Taking a cozy nap… tap me to wake up!`,
        { durationMs: 4200 }
      );
    }

    function wakeCompanion({ silent = false } = {}) {
      companionRuntime.lastActivityAt = Date.now();
      if (!companionRuntime.isSleeping && silent) return;
      companionRuntime.isSleeping = false;
      updateCompanionSleepVisuals();
      if (!silent) {
        companionRuntime.behavior = 'stretch';
        companionRuntime.behaviorUntil = performance.now() + 1800;
        showCompanionBubble(`Wide awake! Ready to help you crush your tasks.`, { durationMs: 3600 });
      }
    }

    function evaluateCompanionSleep() {
      if (!currentSessionUser || !companionRuntime.prefs.enabled || companionRuntime.isTransitioning) return;
      const hour = new Date().getHours();
      const isLateNight = hour >= 22 || hour < 6;
      const isIdle = (Date.now() - companionRuntime.lastActivityAt) > 120000;
      if ((isLateNight || isIdle) && !companionRuntime.isSleeping && !companionRuntime.popoverOpen) {
        putCompanionToSleep(isLateNight ? 'late' : 'idle');
      }
      companionRuntime.sleepTimer = setTimeout(evaluateCompanionSleep, 25000);
    }

    function scheduleCompanionRoam() {
      // Autonomous behavior is now driven continuously by stepCompanionAi() rAF loop
      companionRuntime.behaviorUntil = performance.now() + 2400 + Math.random() * 2600;
      startCompanionAiLoop();
    }

    function navigateCompanionToAssignedTasks(u) {
      if (!currentSessionUser || !companionRuntime.prefs.enabled || companionRuntime.isSleeping) return;
      const todoBtn = document.querySelector('#fiber-mobile-tabbar [data-tab="todo"]')
        || document.querySelector('.fiber-sidebar [data-tab="todo"]')
        || document.querySelector('[data-tab="todo"]');
      const dims = getCompanionDims();
      const floorY = getCompanionFloorY();
      const destX = todoBtn
        ? Math.max(12, Math.min(window.innerWidth - dims.w - 12, todoBtn.getBoundingClientRect().right + 4))
        : 24;

      placeCompanionStageAt(destX, floorY, {
        speed: 135,
        behavior: 'walk',
        onArrive: () => {
          if (todoBtn) highlightTargetEl(todoBtn, 1600);
          companionRuntime.behavior = 'sit';
          companionRuntime.behaviorUntil = performance.now() + 4500;
          if (state.activeTab !== 'todo') {
            state.activeTab = 'todo';
            saveState(false);
            render({ fromTabSwitch: true });
          }
          const pendingCount = getMyTodoTasks().filter(item => item.task.status !== 'Completed').length;
          showCompanionBubble(
            pendingCount > 0
              ? `Opened your Assigned Tasks! You have ${pendingCount} task${pendingCount === 1 ? '' : 's'} ready.`
              : `Here are your Assigned Tasks! Check in whenever a task arrives.`,
            { durationMs: 5200 }
          );
        }
      });
      startCompanionAiLoop();
    }

    function buildCompanionOldTypeTodoCard() {
      const teamTasks = getMyTodoTasks().filter(item => item.task.status !== 'Completed');
      const personal = (state.personalTasks || []).filter(item => item.createdBy === currentSessionUser?.id && item.status !== 'Complete');
      const total = teamTasks.length + personal.length;
      const preview = [
        ...teamTasks.slice(0, 3).map(item => `${item.job.projectNumber}: ${item.task.name}`),
        ...personal.slice(0, Math.max(0, 3 - teamTasks.length)).map(item => item.task)
      ];
      return { total, preview };
    }

    function showCompanionWin98TodoMessage() {
      const info = buildCompanionOldTypeTodoCard();
      ensureCompanionDOM();
      const bubble = companionRuntime.stageEl?.querySelector('#fiber-companion-bubble');
      if (!bubble) return;
      clearTimeout(companionRuntime.bubbleTimer);
      const listHtml = info.preview.length
        ? `<ul class="fiber-win98-note-list">${info.preview.map(line => `<li>${esc(String(line).slice(0, 52))}</li>`).join('')}</ul>`
        : `<p style="margin:0;">All caught up! Click to open My To-Do List.</p>`;
      bubble.innerHTML = `
        <p style="margin:0;font-weight:700;">Great work! Let me get anything you have to work on today:</p>
        <button type="button" id="companion-win98-note-btn" class="fiber-win98-note">
          <div class="fiber-win98-note-title">
            <span>My To-Do Memo</span>
            <span>${info.total} open</span>
          </div>
          ${listHtml}
          <div style="margin-top:5px;font-size:10px;font-weight:700;color:#1d4ed8;text-align:right;">Click to open My To-Do →</div>
        </button>
      `;
      bubble.classList.remove('hidden');
      bubble.querySelector('#companion-win98-note-btn')?.addEventListener('click', event => {
        event.stopPropagation();
        navigateCompanionToAssignedTasks(getCurrentUser());
        hideCompanionBubble();
      });
      companionRuntime.bubbleTimer = setTimeout(() => bubble.classList.add('hidden'), 14000);
    }

    function notifyCompanionAfterPunchIn(user) {
      if (!user || !companionRuntime.prefs.enabled) return;
      wakeCompanion({ silent: true });
      companionRuntime.stage?.triggerCelebrate(1100);
      showCompanionWin98TodoMessage();
    }

    function runCompanionGreetingAndOnboarding(user, isFreshLogin = false) {
      if (!user || !companionRuntime.prefs.enabled) return;
      const firstName = String(user.name || 'teammate').trim().split(/\s+/)[0] || 'teammate';
      const openPunch = getOpenPunch(user.id);
      companionRuntime.behavior = companionRuntime.prefs.type === 'pin' ? 'wave' : 'sit';
      companionRuntime.behaviorUntil = performance.now() + 5000;

      if (!openPunch) {
        showCompanionBubble(
          `Hi ${firstName}! Welcome back! Let's get you started today — first Punch yourself in.`,
          {
            durationMs: 11000,
            actions: [
              {
                label: 'Punch In Now',
                variant: 'primary',
                onClick: () => {
                  togglePunch();
                }
              },
              {
                label: 'View My To-Do',
                variant: 'blue',
                onClick: () => showCompanionWin98TodoMessage()
              }
            ]
          }
        );
        const punchBtn = document.getElementById('punch-btn');
        if (punchBtn) highlightTargetEl(punchBtn, 2600);
      } else {
        showCompanionWin98TodoMessage();
      }
      if (isFreshLogin && !companionRuntime.breakTimer) {
        companionRuntime.breakTimer = setInterval(maybeTriggerShiftBreakReminder, 30000);
        scheduleSeqTimer(maybeTriggerShiftBreakReminder, 4000);
      }
    }

    function spawnCompanionWithChoreography({ isFreshLogin = false, silentGreeting = false } = {}) {
      if (!currentSessionUser || !companionRuntime.prefs.enabled) return;
      clearCompanionTimers();
      companionRuntime.isSleeping = false;
      companionRuntime.isTransitioning = true;
      companionRuntime.allowUnclamped = false;
      if (companionRuntime.houseCleanup) {
        companionRuntime.houseCleanup();
        companionRuntime.houseCleanup = null;
      }

      ensureCompanionDOM();
      mountCompanionWebGL();
      const stageEl = companionRuntime.stageEl;
      const dims = getCompanionDims();
      const floorY = getCompanionFloorY();
      const targetPt = getTaskbarTargetPoint();
      const finalPos = clampCompanionPosition(targetPt.x - dims.w / 2, floorY);
      const user = getCurrentUser();

      const finishSpawn = () => {
        companionRuntime.isTransitioning = false;
        companionRuntime.allowUnclamped = false;
        if (!silentGreeting && user) {
          runCompanionGreetingAndOnboarding(user, isFreshLogin);
        }
        scheduleCompanionRoam();
        evaluateCompanionSleep();
        if (!companionRuntime.breakTimer) {
          companionRuntime.breakTimer = setInterval(maybeTriggerShiftBreakReminder, 30000);
        }
      };

      // OG Win98 Office Pin ("Clippy"): NO doghouse/cathouse — glides in smoothly from the window edge
      if (companionRuntime.prefs.type === 'pin') {
        const startEdgeX = window.innerWidth + 28;
        placeCompanionStageAt(startEdgeX, finalPos.y, { instant: true, unclamped: true, pose: 'walk', facingX: -0.35 });
        stageEl?.classList.remove('is-hidden');
        companionRuntime.behavior = 'enter';
        companionRuntime.targetX = finalPos.x;
        companionRuntime.targetY = finalPos.y;
        companionRuntime.moveSpeed = 240;
        companionRuntime.onArrive = () => {
          companionRuntime.behavior = 'wave';
          companionRuntime.behaviorUntil = performance.now() + 2200;
          finishSpawn();
        };
        startCompanionAiLoop();
        return;
      }

      // 3D Puppy / Kitty: Doghouse / Cathouse drops out of the Search Bar onto the taskbar, pet steps out, house vanishes!
      stageEl?.classList.add('is-hidden');
      const origin = getSearchOriginPoint();
      const landPoint = { x: finalPos.x + dims.w / 2, y: floorY + dims.h * 0.42 };

      if (window.FiberCompanion3D && typeof window.FiberCompanion3D.playHouseDropSequence === 'function') {
        companionRuntime.houseCleanup = window.FiberCompanion3D.playHouseDropSequence({
          houseType: companionRuntime.prefs.type,
          startX: origin.x,
          startY: origin.y,
          targetX: landPoint.x,
          targetY: landPoint.y,
          mode: 'enter',
          onHouseLanded: () => {
            placeCompanionStageAt(finalPos.x, floorY, { instant: true, pose: 'walk', facingX: 1.38 });
            stageEl?.classList.remove('is-hidden');
            // Step naturally out from the doorway!
            companionRuntime.targetX = Math.min(window.innerWidth - dims.w - 18, finalPos.x + 76);
            companionRuntime.targetY = floorY;
            companionRuntime.moveSpeed = 95;
            companionRuntime.behavior = 'enter';
            startCompanionAiLoop();
          },
          onComplete: () => {
            companionRuntime.houseCleanup = null;
            companionRuntime.behavior = 'sit';
            companionRuntime.behaviorUntil = performance.now() + 2600;
            finishSpawn();
          }
        });
      } else {
        placeCompanionStageAt(finalPos.x, floorY, { instant: true, pose: 'idle' });
        stageEl?.classList.remove('is-hidden');
        startCompanionAiLoop();
        finishSpawn();
      }
    }

    function dismissCompanionWithChoreography(onDone) {
      clearCompanionTimers();
      companionRuntime.popoverOpen = false;
      companionRuntime.popoverEl?.classList.add('hidden');
      hideCompanionBubble();
      if (!companionRuntime.stageEl) {
        onDone?.();
        return;
      }
      companionRuntime.isTransitioning = true;
      companionRuntime.isSleeping = false;
      companionRuntime.allowUnclamped = true;
      const floorY = getCompanionFloorY();

      // Turning OFF: Clippy, Kitty, and Puppy ALL walk smoothly off the right edge of the window!
      companionRuntime.targetX = window.innerWidth + 40;
      companionRuntime.targetY = floorY;
      companionRuntime.moveSpeed = companionRuntime.prefs.type === 'pin' ? 240 : 185;
      companionRuntime.behavior = 'exit';
      companionRuntime.onArrive = () => {
        unmountCompanionStage();
        companionRuntime.isTransitioning = false;
        companionRuntime.allowUnclamped = false;
        onDone?.();
      };
      startCompanionAiLoop();
    }

    function unmountCompanionStage() {
      clearCompanionTimers();
      if (companionRuntime.houseCleanup) {
        companionRuntime.houseCleanup();
        companionRuntime.houseCleanup = null;
      }
      if (companionRuntime.stage) {
        companionRuntime.stage.dispose();
        companionRuntime.stage = null;
      }
      if (companionRuntime.stageEl) {
        companionRuntime.stageEl.remove();
        companionRuntime.stageEl = null;
      }
      if (companionRuntime.popoverEl) {
        companionRuntime.popoverEl.remove();
        companionRuntime.popoverEl = null;
      }
      companionRuntime.popoverOpen = false;
      companionRuntime.isSleeping = false;
      companionRuntime.isTransitioning = false;
    }

    async function setCompanionEnabled(enabled) {
      const next = Boolean(enabled);
      if (next === companionRuntime.prefs.enabled) return;
      companionRuntime.prefs.enabled = next;
      await persistCompanionPrefs();
      if (state.activeTab === 'profile') render();
      if (next) {
        spawnCompanionWithChoreography({ isFreshLogin: false, silentGreeting: false });
      } else {
        dismissCompanionWithChoreography();
      }
    }

    async function setCompanionType(nextType) {
      if (!['pin', 'dog', 'cat'].includes(nextType)) return;
      const oldType = companionRuntime.prefs.type;
      if (oldType === nextType) return;
      const oldDefault = DEFAULT_COMPANION_NAMES[oldType];
      if (!companionRuntime.prefs.name || companionRuntime.prefs.name === oldDefault) {
        companionRuntime.prefs.name = DEFAULT_COMPANION_NAMES[nextType];
      }
      companionRuntime.prefs.type = nextType;
      await persistCompanionPrefs();
      if (state.activeTab === 'profile') render();
      if (companionRuntime.prefs.enabled) {
        spawnCompanionWithChoreography({ isFreshLogin: false, silentGreeting: false });
      }
    }

    async function renameCompanion(newName) {
      const clean = String(newName || '').trim().replace(/[\r\n<>]/g, '').slice(0, 24);
      if (!clean) {
        showToast('Enter a companion name.', 'error');
        return;
      }
      companionRuntime.prefs.name = clean;
      await persistCompanionPrefs();
      if (state.activeTab === 'profile') render();
      showCompanionBubble(`Nice! Call me ${clean} from now on.`, { durationMs: 3600 });
    }

    function awardCompanionTaskXp(xpAmount = 25, taskLabel = '') {
      if (!currentSessionUser) return;
      const prevLevel = companionRuntime.prefs.level || 1;
      companionRuntime.prefs.xp = (companionRuntime.prefs.xp || 0) + xpAmount;
      companionRuntime.prefs.tasksCompleted = (companionRuntime.prefs.tasksCompleted || 0) + 1;
      const newLevel = 1 + Math.floor(companionRuntime.prefs.xp / 100);
      companionRuntime.prefs.level = newLevel;
      const leveledUp = newLevel > prevLevel;
      void persistCompanionPrefs();

      if (companionRuntime.prefs.enabled && companionRuntime.stageEl) {
        wakeCompanion({ silent: true });
        companionRuntime.stage?.triggerCelebrate(leveledUp ? 2200 : 1500);
        const fxHost = companionRuntime.stageEl.querySelector('#fiber-companion-fx');
        if (fxHost) {
          const pill = document.createElement('div');
          pill.className = 'fiber-companion-xp-toast';
          pill.textContent = leveledUp ? `LEVEL UP! Lv.${newLevel}` : `+${xpAmount} XP`;
          fxHost.appendChild(pill);
          setTimeout(() => pill.remove(), 1950);
        }
        showCompanionBubble(
          leveledUp
            ? `Woohoo! ${companionRuntime.prefs.name} reached Level ${newLevel}!${taskLabel ? ` (${taskLabel})` : ''}`
            : `Awesome job completing "${taskLabel || 'task'}"! +${xpAmount} XP`,
          { durationMs: 4200 }
        );
      } else if (leveledUp) {
        showToast(`${companionRuntime.prefs.name} reached Level ${newLevel}!`, 'success');
      }
    }

    function updateHeaderCompanionButton() {
      const btn = document.getElementById('companion-toggle-btn');
      if (!btn) return;
      const active = Boolean(companionRuntime.prefs.enabled);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      const label = companionRuntime.prefs.type === 'dog' ? '3D Dog' : companionRuntime.prefs.type === 'cat' ? '3D Cat' : 'Office Pin';
      btn.title = `${companionRuntime.prefs.name} (${label}) · Lv.${companionRuntime.prefs.level} · Click to toggle`;
    }

    function positionCompanionPopover() {
      const pop = companionRuntime.popoverEl;
      if (!pop || !companionRuntime.popoverOpen) return;
      const size = getCompanionSize();
      const popW = Math.min(320, window.innerWidth - 24);
      const popH = pop.offsetHeight || 280;
      const left = Math.max(12, Math.min(window.innerWidth - popW - 12, companionRuntime.posX + size / 2 - popW / 2));
      const top = Math.max(76, Math.min(window.innerHeight - popH - 16, companionRuntime.posY - popH - 12));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }

    function renderCompanionPopover() {
      ensureCompanionDOM();
      const pop = companionRuntime.popoverEl;
      if (!pop) return;
      const prefs = companionRuntime.prefs;
      const xpInLevel = (prefs.xp || 0) % 100;
      pop.innerHTML = `
        <div class="flex items-center justify-between gap-2 mb-2.5">
          <div class="min-w-0">
            <p class="text-[10px] font-bold uppercase tracking-wider text-blue-600">Workspace Companion</p>
            <h4 class="text-sm font-extrabold truncate">${esc(prefs.name)} · Level ${prefs.level}</h4>
          </div>
          <button type="button" id="companion-pop-close" class="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400" aria-label="Close companion menu">×</button>
        </div>
        <div class="mb-3">
          <div class="flex items-center justify-between text-[11px] font-semibold opacity-80 mb-1">
            <span>XP ${prefs.xp} (${xpInLevel}/100 to next level)</span>
            <span>${prefs.tasksCompleted} tasks</span>
          </div>
          <div class="fiber-companion-xp-track"><div class="fiber-companion-xp-fill" style="width:${xpInLevel}%"></div></div>
        </div>
        <form id="companion-pop-rename" class="flex gap-1.5 mb-3">
          <input name="companionName" value="${esc(prefs.name)}" maxlength="24" placeholder="Rename companion…" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-xs font-semibold" />
          <button type="submit" class="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold">Rename</button>
        </form>
        <p class="text-[10px] font-bold uppercase tracking-wider opacity-65 mb-1.5">Choose Assistant</p>
        <div class="fiber-companion-type-grid mb-3">
          <button type="button" data-comp-type="pin" class="fiber-companion-type-btn ${prefs.type === 'pin' ? 'is-active' : ''}"><span>📎</span><span>Clippy</span></button>
          <button type="button" data-comp-type="dog" class="fiber-companion-type-btn ${prefs.type === 'dog' ? 'is-active' : ''}"><span>🐶</span><span>Puppy</span></button>
          <button type="button" data-comp-type="cat" class="fiber-companion-type-btn ${prefs.type === 'cat' ? 'is-active' : ''}"><span>🐱</span><span>Kitty</span></button>
        </div>
        <label class="flex items-center justify-between gap-2 text-xs font-semibold mb-3 cursor-pointer">
          <span>Follow mouse cursor</span>
          <input type="checkbox" id="companion-pop-follow" ${prefs.followCursor ? 'checked' : ''} class="rounded" />
        </label>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" id="companion-pop-todo" class="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold">My To-Do Note</button>
          <button type="button" id="companion-pop-sleep" class="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold">${companionRuntime.isSleeping ? 'Wake Up' : 'Sleep'}</button>
          <button type="button" id="companion-pop-jump" class="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold">Jump / Roam</button>
          <button type="button" id="companion-pop-toggle" class="px-2.5 py-1.5 rounded-lg border border-rose-300 text-rose-600 text-xs font-bold">Turn Off</button>
        </div>
      `;
      pop.querySelector('#companion-pop-close').onclick = () => {
        companionRuntime.popoverOpen = false;
        pop.classList.add('hidden');
      };
      pop.querySelector('#companion-pop-rename').onsubmit = event => {
        event.preventDefault();
        renameCompanion(new FormData(event.currentTarget).get('companionName'));
      };
      pop.querySelector('#companion-pop-follow')?.addEventListener('change', event => {
        companionRuntime.prefs.followCursor = Boolean(event.currentTarget.checked);
        void persistCompanionPrefs();
        if (state.activeTab === 'profile') render();
      });
      pop.querySelectorAll('[data-comp-type]').forEach(btn => {
        btn.onclick = () => {
          companionRuntime.popoverOpen = false;
          pop.classList.add('hidden');
          setCompanionType(btn.dataset.compType);
        };
      });
      pop.querySelector('#companion-pop-todo').onclick = () => {
        companionRuntime.popoverOpen = false;
        pop.classList.add('hidden');
        showCompanionWin98TodoMessage();
      };
      pop.querySelector('#companion-pop-sleep').onclick = () => {
        if (companionRuntime.isSleeping) wakeCompanion({ silent: false });
        else putCompanionToSleep('manual');
        renderCompanionPopover();
      };
      pop.querySelector('#companion-pop-jump').onclick = () => {
        const target = pickCompanionRoamTarget();
        placeCompanionStageAt(target.x, target.y, { pose: 'walk', jump: true });
        companionRuntime.stage?.triggerJump();
      };
      pop.querySelector('#companion-pop-toggle').onclick = () => {
        companionRuntime.popoverOpen = false;
        pop.classList.add('hidden');
        setCompanionEnabled(false);
      };
      positionCompanionPopover();
    }

    function toggleCompanionPopover() {
      ensureCompanionDOM();
      companionRuntime.popoverOpen = !companionRuntime.popoverOpen;
      if (!companionRuntime.popoverOpen) {
        companionRuntime.popoverEl?.classList.add('hidden');
        return;
      }
      companionRuntime.popoverEl?.classList.remove('hidden');
      renderCompanionPopover();
    }

    function renderPersonalizationCard() {
      const prefs = companionRuntime.prefs;
      const xpInLevel = (prefs.xp || 0) % 100;
      const activeAccent = getAccentTheme();
      const user = getCurrentUser();
      const shiftCfg = SHIFT_BREAK_SCHEDULES[user?.shift] || SHIFT_BREAK_SCHEDULES.General;
      return `
        <div class="fiber-profile-panel bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 class="font-bold text-slate-900 text-base">Personalization</h3>
              <p class="text-xs text-slate-500 mt-1">Choose from 20 app-wide color themes, customize your workspace companion, and manage shift break reminders.</p>
            </div>
            <button type="button" id="profile-companion-toggle" class="px-3.5 py-2 rounded-lg text-xs font-bold ${prefs.enabled ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' : 'bg-blue-600 hover:bg-blue-700 text-white'}">${prefs.enabled ? 'Turn Companion Off' : 'Turn Companion On'}</button>
          </div>

          <div>
            <div class="flex items-center justify-between mb-2">
              <label class="block text-xs font-bold uppercase tracking-wider text-slate-500">App Color Theme (20 Options)</label>
              <span class="text-[11px] font-semibold text-slate-500">Applies across the whole app</span>
            </div>
            <div class="fiber-accent-grid">
              ${ACCENT_THEMES.map(theme => `
                <button type="button" data-accent-pick="${theme.id}" aria-pressed="${activeAccent === theme.id ? 'true' : 'false'}" class="fiber-accent-swatch ${activeAccent === theme.id ? 'is-active' : ''}">
                  <span class="fiber-accent-dot" style="background:${theme.color};"></span>
                  <span class="truncate">${esc(theme.label)}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <div class="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label class="block text-xs font-semibold text-slate-600">Companion Assistant</label>
                <span class="px-2 py-0.5 rounded-md text-[10px] font-bold ${prefs.enabled ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}">${prefs.enabled ? `ON · LV.${prefs.level}` : 'OFF'}</span>
              </div>
              <div class="fiber-companion-type-grid">
                <button type="button" data-profile-comp-type="pin" class="fiber-companion-type-btn ${prefs.type === 'pin' ? 'is-active' : ''}"><span>📎</span><span>Clippy (OG)</span></button>
                <button type="button" data-profile-comp-type="dog" class="fiber-companion-type-btn ${prefs.type === 'dog' ? 'is-active' : ''}"><span>🐶</span><span>Puppy + House</span></button>
                <button type="button" data-profile-comp-type="cat" class="fiber-companion-type-btn ${prefs.type === 'cat' ? 'is-active' : ''}"><span>🐱</span><span>Kitty + House</span></button>
              </div>
              <label class="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 mt-3 cursor-pointer">
                <span>Follow my mouse cursor while roaming</span>
                <input type="checkbox" id="profile-companion-follow" ${prefs.followCursor ? 'checked' : ''} class="rounded" />
              </label>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1.5">Rename &amp; Level Up Progress</label>
              <form id="profile-companion-rename" class="flex gap-2 mb-2">
                <input name="companionName" value="${esc(prefs.name)}" maxlength="24" placeholder="Companion name" class="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold" />
                <button type="submit" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">Save Name</button>
              </form>
              <div class="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1">
                <span>Level ${prefs.level} · ${prefs.xp} XP</span>
                <span>${prefs.tasksCompleted} job tasks completed</span>
              </div>
              <div class="fiber-companion-xp-track"><div class="fiber-companion-xp-fill" style="width:${xpInLevel}%"></div></div>
              <p class="text-[11px] text-slate-500 mt-2">Break reminder for your <strong>${esc(user?.shift || 'General')} Shift</strong>: <strong>${esc(shiftCfg.label)}</strong> (randomized friendly reminders).</p>
            </div>
          </div>
        </div>
      `;
    }

    function openForgotPasswordModal(prefillEmployeeId = '') {
      const cleanPrefill = String(prefillEmployeeId || '').trim();
      openModal(`
        <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
          <div class="flex items-start justify-between gap-3 mb-4">
            <div>
              <p class="text-xs font-bold uppercase tracking-wider text-blue-600">Password Recovery</p>
              <h3 class="text-xl font-bold text-slate-900 mt-1">Reset Password</h3>
              <p class="text-xs text-slate-500 mt-1">Use your bound Microsoft Authenticator code to reset your password.</p>
            </div>
            <button type="button" id="close-forgot-modal" class="p-2 rounded-lg hover:bg-slate-100" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <div id="forgot-password-body"></div>
        </div>
      `);
      document.getElementById('close-forgot-modal').onclick = closeModal;
      const bodyEl = document.getElementById('forgot-password-body');

      const renderStepCheck = (initialId = '', noticeHtml = '') => {
        bodyEl.innerHTML = `
          ${noticeHtml}
          <form id="forgot-check-form" class="space-y-3">
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Employee ID</label>
              <input name="employeeId" value="${esc(initialId)}" required autocomplete="username" placeholder="Enter your Employee ID" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase" />
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" id="forgot-cancel-btn" class="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold">Cancel</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">Continue</button>
            </div>
          </form>
        `;
        bodyEl.querySelector('#forgot-cancel-btn').onclick = closeModal;
        bodyEl.querySelector('#forgot-check-form').onsubmit = async event => {
          event.preventDefault();
          const empId = String(new FormData(event.currentTarget).get('employeeId') || '').trim();
          if (!empId) return;
          const btn = event.currentTarget.querySelector('button[type="submit"]');
          if (btn) btn.disabled = true;
          try {
            const res = await apiRequest('/api/auth/forgot-password/check', {
              method: 'POST',
              body: JSON.stringify({ employeeId: empId })
            });
            if (!res.authenticatorBound) {
              renderStepUnbound(empId, res.message || 'Authenticator is not bound to this Employee ID. Please contact your FiberOps Administrator to reset your password.');
              return;
            }
            renderStepReset(res.employeeId || empId);
          } catch (error) {
            showToast(error.message || 'Could not verify Employee ID.', 'error');
            if (btn) btn.disabled = false;
          }
        };
      };

      const renderStepUnbound = (empId, message) => {
        bodyEl.innerHTML = `
          <div class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 space-y-2">
            <p class="font-bold">Authenticator Not Bound</p>
            <p class="text-xs leading-relaxed">${esc(message)}</p>
          </div>
          <div class="flex justify-between gap-2 pt-4">
            <button type="button" id="forgot-try-another" class="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Try Another Employee ID</button>
            <button type="button" id="forgot-close-unbound" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Got It</button>
          </div>
        `;
        bodyEl.querySelector('#forgot-try-another').onclick = () => renderStepCheck(empId);
        bodyEl.querySelector('#forgot-close-unbound').onclick = closeModal;
      };

      const renderStepReset = empId => {
        bodyEl.innerHTML = `
          <div class="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 mb-3">
            Resetting password for <span class="font-mono uppercase">${esc(empId)}</span> using Microsoft Authenticator
          </div>
          <form id="forgot-reset-form" class="space-y-3">
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">6-Digit Authenticator Code</label>
              <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="one-time-code" placeholder="000000" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-base font-mono tracking-[0.25em] text-center" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
              <input name="newPassword" type="password" required autocomplete="new-password" placeholder="Enter new password" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm" />
              <p class="text-[11px] text-slate-500 mt-1">Cannot be empty or consist only of consecutive numbers.</p>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password</label>
              <input name="confirmPassword" type="password" required autocomplete="new-password" placeholder="Re-enter new password" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm" />
            </div>
            <div class="flex justify-between gap-2 pt-2">
              <button type="button" id="forgot-back-btn" class="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Back</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">Reset Password &amp; Sign In</button>
            </div>
          </form>
        `;
        bodyEl.querySelector('#forgot-back-btn').onclick = () => renderStepCheck(empId);
        bodyEl.querySelector('input[name="code"]')?.focus();
        bodyEl.querySelector('#forgot-reset-form').onsubmit = async event => {
          event.preventDefault();
          const fd = new FormData(event.currentTarget);
          const code = String(fd.get('code') || '').replace(/\s+/g, '');
          const newPassword = String(fd.get('newPassword') || '');
          const confirmPassword = String(fd.get('confirmPassword') || '');
          if (!/^\d{6}$/.test(code)) return showToast('Enter the 6-digit code from your Authenticator app.', 'error');
          if (passwordValidationMessage(newPassword)) return showToast(passwordValidationMessage(newPassword), 'error');
          if (newPassword !== confirmPassword) return showToast('New passwords do not match.', 'error');
          const btn = event.currentTarget.querySelector('button[type="submit"]');
          if (btn) btn.disabled = true;
          try {
            const data = await apiRequest('/api/auth/forgot-password/reset', {
              method: 'POST',
              body: JSON.stringify({ employeeId: empId, code, newPassword })
            });
            closeModal();
            setAuthenticated(data);
            render();
            showToast(data.message || `Password reset. Signed in as ${data.user.name}.`, 'success');
          } catch (error) {
            showToast(error.message || 'Password reset failed.', 'error');
            if (btn) btn.disabled = false;
          }
        };
      };

      renderStepCheck(cleanPrefill);
    }

    function setMaintenanceMeta(source) {
      if (!source || typeof source !== 'object') return;
      if (typeof source.maintenanceMode === 'boolean') serverMaintenanceMode = source.maintenanceMode;
      if (typeof source.maintenanceUpdatedAt === 'string') serverMaintenanceMeta.updatedAt = source.maintenanceUpdatedAt;
      if (typeof source.maintenanceUpdatedBy === 'string') serverMaintenanceMeta.updatedBy = source.maintenanceUpdatedBy;
    }
    function isMaintenancePayload(status, data, msg = '') {
      if (data && data.maintenance === true) return true;
      return Number(status) === 409 && String(msg || (data && data.error) || '').includes('Server maintenance is in the way');
    }
    let qrLoginPollTimer = null;
    let qrLoginCountdownTimer = null;
    function stopQrLoginTimers() {
      if (qrLoginPollTimer) { clearInterval(qrLoginPollTimer); qrLoginPollTimer = null; }
      if (qrLoginCountdownTimer) { clearInterval(qrLoginCountdownTimer); qrLoginCountdownTimer = null; }
    }
    let saveQueue = Promise.resolve();
    let savesPending = 0;
    let requestsPending = 0;
    let connectionState = 'connecting';
    let assignmentNotificationQueue = [];
    let assignmentPopupTimer = null;
    let modalHasUnsavedChanges = false;
    let shiftReminderInterval = null;
    let shiftReminderModalOpen = false;
    let activeShiftReminderType = '';
    let activeShiftReminderKey = '';
    let deferredPwaInstallPrompt = null;
    let pwaServiceWorkerPromise = null;
    let cachedPwaPushConfig = null;
    let pwaInstallEventRegistered = false;
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      deferredPwaInstallPrompt = event;
    });
    window.addEventListener('appinstalled', () => {
      deferredPwaInstallPrompt = null;
      showToast('FiberOps has been installed on this device.', 'success');
    });

    function updateSyncIndicator() {
      const label = document.getElementById('sync-status-text');
      const dot = document.getElementById('sync-status-dot');
      const globalProgress = document.querySelector('.fiber-global-progress');
      if (globalProgress) globalProgress.classList.toggle('is-active', savesPending > 0 || requestsPending > 0);
      if (!label || !dot) return;
      if (savesPending > 0) {
        label.textContent = 'Saving changes…';
        dot.className = 'fiber-sync-dot is-pending';
      } else if (connectionState === 'connected') {
        label.textContent = 'Live sync connected';
        dot.className = 'fiber-sync-dot is-connected';
      } else if (connectionState === 'degraded') {
        label.textContent = 'Sync issue';
        dot.className = 'fiber-sync-dot is-degraded';
      } else {
        label.textContent = 'Reconnecting…';
        dot.className = 'fiber-sync-dot is-pending';
      }
    }

    async function apiRequest(url, options = {}) {
      requestsPending += 1;
      updateSyncIndicator();
      const method = String(options.method || 'GET').toUpperCase();
      const safeToRetry = method === 'GET' || method === 'HEAD';
      const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Math.max(3000, Math.min(60000, Number(options.timeoutMs))) : 20000;
      const { timeoutMs: _timeoutMs, ...fetchOptions } = options;
      let attempt = 0;
      try {
        while (true) {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const response = await fetch(url, {
              credentials: 'same-origin',
              cache: 'no-store',
              ...fetchOptions,
              signal: controller.signal,
              headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
            });
            const data = await response.json().catch(() => ({}));
            const retryableStatus = [502, 503, 504].includes(response.status);
            if (safeToRetry && retryableStatus && attempt < 2) {
              attempt += 1;
              await new Promise(resolve => setTimeout(resolve, 250 * (2 ** (attempt - 1))));
              continue;
            }
            if (!response.ok) {
              const errMsg = data.error || `Request failed (${response.status})`;
              if (isMaintenancePayload(response.status, data, errMsg)) {
                setMaintenanceMeta({ ...data, maintenanceMode: true });
                const err = new Error(data.error || MAINTENANCE_ERROR_TEXT);
                err.status = 409;
                err.maintenance = true;
                err.data = data;
                if (currentSessionUser && currentSessionUser.role !== 'Admin') {
                  forceMaintenanceLogout({ ...data, reason: 'session' });
                }
                throw err;
              }
              if (response.status === 401 && currentSessionUser) {
                currentSessionUser = null;
                assignmentNotificationQueue = [];
                if (socket) { socket.disconnect(); socket = null; }
                state.currentUserId = null;
                renderLoginPage();
              }
              const err = new Error(errMsg);
              err.status = response.status;
              err.data = data;
              throw err;
            }
            return data;
          } catch (error) {
            if (safeToRetry && attempt < 2 && (error.name === 'AbortError' || error instanceof TypeError)) {
              attempt += 1;
              await new Promise(resolve => setTimeout(resolve, 250 * (2 ** (attempt - 1))));
              continue;
            }
            if (error.name === 'AbortError') throw new Error('The server took too long to respond. Check the connection and try again.');
            throw error;
          } finally {
            clearTimeout(timeout);
          }
        }
      } finally {
        requestsPending = Math.max(0, requestsPending - 1);
        updateSyncIndicator();
      }
    }

    function applyServerState(serverState, preserveView = true) {
      // Server state contains business records and per-user durable UI preferences.
      // Fresh logins always land on the Dashboard while restoring that account's saved
      // sidebar state and Jobs & Tasks layout preferences.
      const viewSource = preserveView ? state : createInitialState();
      const prefs = serverState && serverState.viewPreferences && typeof serverState.viewPreferences === 'object'
        ? serverState.viewPreferences
        : {};
      const userId = currentSessionUser ? currentSessionUser.id : null;
      const acceptServerPrefs = !preserveView || workspacePrefPending === 0;
      const resolvedSidebarCollapsed = acceptServerPrefs && typeof prefs.sidebarCollapsed === 'boolean'
        ? prefs.sidebarCollapsed
        : (preserveView ? Boolean(viewSource.sidebarCollapsed) : getStoredSidebarCollapsed(userId));
      const resolvedJobListDisplayMode = acceptServerPrefs && (prefs.jobListDisplayMode === 'card' || prefs.jobListDisplayMode === 'list')
        ? prefs.jobListDisplayMode
        : (viewSource.jobListDisplayMode === 'card' ? 'card' : 'list');
      const resolvedTableDensity = acceptServerPrefs && (prefs.tableDensity === 'compact' || prefs.tableDensity === 'comfortable')
        ? prefs.tableDensity
        : (preserveView && (viewSource.tableDensity === 'compact' || viewSource.tableDensity === 'comfortable')
          ? viewSource.tableDensity
          : getTableDensity(userId));
      const resolvedTodoFilter = acceptServerPrefs && ['active', 'completed', 'all'].includes(prefs.todoFilter)
        ? prefs.todoFilter
        : (['active', 'completed', 'all'].includes(viewSource.todoFilter) ? viewSource.todoFilter : 'active');
      const view = {
        activeTab: viewSource.activeTab || 'dashboard',
        todoFilter: resolvedTodoFilter,
        todoSearchQuery: viewSource.todoSearchQuery || '',
        selectedJobId: viewSource.selectedJobId || null,
        selectedTaskIds: Array.isArray(viewSource.selectedTaskIds) ? viewSource.selectedTaskIds : [],
        showArchivedTasks: Boolean(viewSource.showArchivedTasks),
        jobViewMode: viewSource.jobViewMode || 'list',
        jobListDisplayMode: resolvedJobListDisplayMode,
        jobSearchQuery: viewSource.jobSearchQuery || '',
        jobStatusFilter: viewSource.jobStatusFilter || 'All',
        jobAssigneeFilter: viewSource.jobAssigneeFilter || 'All',
        jobPriorityFilter: viewSource.jobPriorityFilter || 'All',
        jobDueFilter: viewSource.jobDueFilter || 'All',
        jobTaskCategoryFilter: viewSource.jobTaskCategoryFilter || 'All',
        jobListColumnPreferences: prefs.jobsListColumns ? prefs.jobsListColumns : (viewSource.jobListColumnPreferences || null),
        dashboardMode: viewSource.dashboardMode || 'job',
        calendarMonthKey: validMonthKey(viewSource.calendarMonthKey) ? viewSource.calendarMonthKey : currentMonthKey(),
        searchQuery: viewSource.searchQuery || '',
        statusFilter: viewSource.statusFilter || 'All',
        categoryFilter: viewSource.categoryFilter || 'All',
        taskAssigneeFilter: viewSource.taskAssigneeFilter || 'All',
        taskPriorityFilter: viewSource.taskPriorityFilter || 'All',
        taskDueFilter: viewSource.taskDueFilter || 'All',
        dashboardDateFrom: viewSource.dashboardDateFrom || '',
        dashboardDateTo: viewSource.dashboardDateTo || '',
        marketFilterState: viewSource.marketFilterState || 'All',
        marketFilterCity: viewSource.marketFilterCity || 'All',
        marketTrendGranularity: viewSource.marketTrendGranularity === 'weekly' ? 'weekly' : 'monthly',
        guidelineGroupBy: ['none','city','county','state'].includes(viewSource.guidelineGroupBy) ? viewSource.guidelineGroupBy : 'none',
        adminSubTab: ['users','backups','audit'].includes(viewSource.adminSubTab) ? viewSource.adminSubTab : 'users',
        adminUserSearch: typeof viewSource.adminUserSearch === 'string' ? viewSource.adminUserSearch : '',
        adminRoleFilter: viewSource.adminRoleFilter || 'All',
        adminLocationFilter: viewSource.adminLocationFilter || 'All',
        adminAccessFilter: ['all','pending','revoked','active'].includes(viewSource.adminAccessFilter) ? viewSource.adminAccessFilter : 'all',
        selectedAdminUserIds: Array.isArray(viewSource.selectedAdminUserIds) ? viewSource.selectedAdminUserIds : [],
        tableDensity: resolvedTableDensity,
        sidebarCollapsed: resolvedSidebarCollapsed,
        collapsedTaskCategories: viewSource.collapsedTaskCategories && typeof viewSource.collapsedTaskCategories === 'object' ? viewSource.collapsedTaskCategories : {},
        mobileNavOpen: false
      };
      setMaintenanceMeta(serverState);
      state = { ...serverState, users: usersSortedByName(Array.isArray(serverState.users) ? serverState.users : []), notifications: Array.isArray(serverState.notifications) ? serverState.notifications : [], forecastPlans: Array.isArray(serverState.forecastPlans) ? serverState.forecastPlans : [], personalTasks: Array.isArray(serverState.personalTasks) ? serverState.personalTasks : [], appTimeZone: serverState.appTimeZone || 'Asia/Kolkata', ...view, currentUserId: userId };
      if (userId) {
        setStoredSidebarCollapsed(resolvedSidebarCollapsed, userId);
        applyTableDensity(resolvedTableDensity, { userId });
      }
    }

    const VIEW_STATE_STORAGE_PREFIX = 'fiberops-view-state:v1:';
    const VALID_VIEW_TABS = new Set(['profile', 'jobs', 'current-work', 'guidelines', 'todo', 'dashboard', 'calendar', 'forecast', 'activity', 'attendance', 'admin']);
    let pendingViewScrollRestore = null;

    function viewStateStorageKey(userId) {
      return `${VIEW_STATE_STORAGE_PREFIX}${String(userId || '')}`;
    }

    function persistViewState() {
      if (!currentSessionUser || !state) return;
      const viewOnly = {
        version: 1,
        activeTab: state.activeTab,
        selectedJobId: state.selectedJobId || null,
        jobViewMode: state.jobViewMode || 'list',
        jobListDisplayMode: state.jobListDisplayMode || 'list',
        jobSearchQuery: state.jobSearchQuery || '',
        jobStatusFilter: state.jobStatusFilter || 'All',
        showArchivedJobs: Boolean(state.showArchivedJobs),
        showArchivedTasks: Boolean(state.showArchivedTasks),
        dashboardMode: state.dashboardMode || 'job',
        calendarMonthKey: state.calendarMonthKey || currentMonthKey(),
        searchQuery: state.searchQuery || '',
        statusFilter: state.statusFilter || 'All',
        categoryFilter: state.categoryFilter || 'All',
        todoFilter: state.todoFilter || 'active',
        todoSearchQuery: state.todoSearchQuery || '',
        marketFilterState: state.marketFilterState || 'All',
        marketFilterCity: state.marketFilterCity || 'All',
        marketTrendGranularity: state.marketTrendGranularity === 'weekly' ? 'weekly' : 'monthly',
        guidelineGroupBy: ['none','city','county','state'].includes(state.guidelineGroupBy) ? state.guidelineGroupBy : 'none',
        adminSubTab: ['users','backups','audit'].includes(state.adminSubTab) ? state.adminSubTab : 'users',
        sidebarCollapsed: Boolean(state.sidebarCollapsed),
        tableDensity: state.tableDensity === 'compact' ? 'compact' : 'comfortable',
        // While a refresh is restoring a saved position, keep the original value
        // until the browser has applied it; otherwise the first render would store 0.
        scrollY: pendingViewScrollRestore !== null
          ? pendingViewScrollRestore
          : Math.max(0, Math.round(window.scrollY || 0))
      };
      try { localStorage.setItem(viewStateStorageKey(currentSessionUser.id), JSON.stringify(viewOnly)); }
      catch (_) { /* Private browsing/storage restrictions must not block the workspace. */ }
    }

    function restoreViewState() {
      if (!currentSessionUser) return false;
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(viewStateStorageKey(currentSessionUser.id)) || 'null'); }
      catch (_) { return false; }
      if (!saved || saved.version !== 1) return false;
      const prefs = state.viewPreferences && typeof state.viewPreferences === 'object' ? state.viewPreferences : {};
      const canOpenAdmin = ['Admin', 'Moderator'].includes(currentSessionUser.role);
      const safeTab = VALID_VIEW_TABS.has(saved.activeTab) && (saved.activeTab !== 'admin' || canOpenAdmin)
        ? saved.activeTab : 'dashboard';
      state.activeTab = safeTab;
      state.selectedJobId = saved.selectedJobId && state.jobs.some(job => job.id === saved.selectedJobId) ? saved.selectedJobId : null;
      state.jobViewMode = state.selectedJobId && saved.jobViewMode === 'detail' ? 'detail' : 'list';
      if (prefs.jobListDisplayMode !== 'card' && prefs.jobListDisplayMode !== 'list') {
        state.jobListDisplayMode = ['list', 'card'].includes(saved.jobListDisplayMode) ? saved.jobListDisplayMode : 'list';
      }
      if (typeof prefs.sidebarCollapsed !== 'boolean' && typeof saved.sidebarCollapsed === 'boolean') {
        state.sidebarCollapsed = saved.sidebarCollapsed;
      }
      if (prefs.tableDensity !== 'compact' && prefs.tableDensity !== 'comfortable' && (saved.tableDensity === 'compact' || saved.tableDensity === 'comfortable')) {
        applyTableDensity(saved.tableDensity);
      }
      state.jobSearchQuery = typeof saved.jobSearchQuery === 'string' ? saved.jobSearchQuery.slice(0, 250) : '';
      state.jobStatusFilter = JOB_STATUSES.includes(saved.jobStatusFilter) || saved.jobStatusFilter === 'All' ? saved.jobStatusFilter : 'All';
      state.showArchivedJobs = Boolean(saved.showArchivedJobs);
      state.showArchivedTasks = Boolean(saved.showArchivedTasks);
      const dashboardModes = new Set(['job', 'task', 'delivery', 'market', 'employee', 'weekly', 'monthly']);
      state.dashboardMode = dashboardModes.has(saved.dashboardMode) ? saved.dashboardMode : 'job';
      state.calendarMonthKey = validMonthKey(saved.calendarMonthKey) ? saved.calendarMonthKey : currentMonthKey();
      state.searchQuery = typeof saved.searchQuery === 'string' ? saved.searchQuery.slice(0, 250) : '';
      state.statusFilter = TASK_STATUSES.includes(saved.statusFilter) || saved.statusFilter === 'All' ? saved.statusFilter : 'All';
      state.categoryFilter = TASK_TEMPLATE.some(item => item.category === saved.categoryFilter) || saved.categoryFilter === 'All' ? saved.categoryFilter : 'All';
      if (!['active', 'completed', 'all'].includes(prefs.todoFilter)) {
        state.todoFilter = ['active', 'completed', 'all'].includes(saved.todoFilter) ? saved.todoFilter : 'active';
      }
      state.todoSearchQuery = typeof saved.todoSearchQuery === 'string' ? saved.todoSearchQuery.slice(0, 250) : '';
      state.marketFilterState = typeof saved.marketFilterState === 'string' ? saved.marketFilterState : 'All';
      state.marketFilterCity = typeof saved.marketFilterCity === 'string' ? saved.marketFilterCity : 'All';
      state.marketTrendGranularity = saved.marketTrendGranularity === 'weekly' ? 'weekly' : 'monthly';
      state.guidelineGroupBy = ['none','city','county','state'].includes(saved.guidelineGroupBy) ? saved.guidelineGroupBy : 'none';
      state.adminSubTab = currentSessionUser.role === 'Admin' && ['users','backups','audit'].includes(saved.adminSubTab) ? saved.adminSubTab : 'users';
      pendingViewScrollRestore = Number.isFinite(Number(saved.scrollY)) ? Math.max(0, Number(saved.scrollY)) : 0;
      return true;
    }

    const TAB_DATA_DEPENDENCIES = {
      profile: ['users', 'attendanceLogs', 'jobs'],
      jobs: ['jobs', 'users', 'viewPreferences'],
      'current-work': ['jobs', 'users'],
      todo: ['jobs', 'users', 'personalTasks'],
      dashboard: ['jobs', 'users', 'attendanceLogs', 'forecastPlans', 'activityLogs'],
      calendar: ['jobs', 'activityLogs', 'users'],
      forecast: ['forecastPlans', 'jobs', 'activityLogs', 'users'],
      attendance: ['attendanceLogs', 'users'],
      guidelines: ['guidelines', 'users'],
      activity: ['activityLogs', 'users'],
      messages: ['users', 'jobs'],
      admin: ['users', 'jobs', 'attendanceLogs', 'adminAuditLogs', 'activityLogs', 'guidelines']
    };

    function fastDeepEqual(a, b) {
      if (Object.is(a, b)) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
      const isArrA = Array.isArray(a);
      if (isArrA !== Array.isArray(b)) return false;
      if (isArrA) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
          if (!fastDeepEqual(a[i], b[i])) return false;
        }
        return true;
      }
      const keysA = Object.keys(a);
      const keysB = Object.keys(b);
      if (keysA.length !== keysB.length) return false;
      for (let i = 0; i < keysA.length; i++) {
        const key = keysA[i];
        if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
        if (!fastDeepEqual(a[key], b[key])) return false;
      }
      return true;
    }

    function getChangedStateSlices(previous, next) {
      if (!previous || !next) return null;
      const keys = ['users', 'jobs', 'activityLogs', 'adminAuditLogs', 'attendanceLogs', 'forecastPlans', 'personalTasks', 'guidelines', 'notifications', 'viewPreferences'];
      const changed = [];
      for (const key of keys) {
        if (!fastDeepEqual(previous[key] ?? null, next[key] ?? null)) changed.push(key);
      }
      return changed;
    }

    function updateNotificationBadgeUI() {
      const btn = document.getElementById('notification-center-btn');
      if (!btn) return;
      const count = notificationCount();
      let badge = btn.querySelector('.fiber-notification-count');
      if (count > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'fiber-notification-count';
          btn.appendChild(badge);
        }
        if (badge.textContent !== String(count)) badge.textContent = String(count);
      } else if (badge) {
        badge.remove();
      }
    }

    function isEditingInsideMain() {
      const main = document.getElementById('fiber-main-content');
      const active = document.activeElement;
      if (!main || !active || !main.contains(active)) return false;
      const tag = active.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable;
    }

    function updateShellChrome(u, openPunch, todoCount) {
      updateSyncIndicator();
      const jobCountEl = document.getElementById('header-job-count');
      if (jobCountEl) jobCountEl.textContent = `${state.jobs.length} jobs`;
      updateNotificationBadgeUI();
      updateHeaderTodoCount();
      const punchBtn = document.getElementById('punch-btn');
      if (punchBtn) {
        const punchedIn = Boolean(openPunch);
        const targetState = punchedIn ? 'in' : 'out';
        if (punchBtn.dataset.punchState !== targetState) {
          punchBtn.dataset.punchState = targetState;
          punchBtn.className = `fiber-punch-control ${punchedIn ? 'is-punched-in' : 'is-punched-out'}`;
          punchBtn.innerHTML = `<i data-lucide="${punchedIn ? 'log-out' : 'log-in'}" class="w-4 h-4"></i><span>${punchedIn ? 'Punch Out' : 'Punch In'}</span>`;
          if (window.lucide) lucide.createIcons({ nodes: [punchBtn] });
        }
      }
      const switchBtn = document.getElementById('switch-user-btn');
      if (switchBtn && u) {
        const nextTitle = `My Profile · ${u.name} · ${u.employeeId} · ${u.role}`;
        if (switchBtn.title !== nextTitle) switchBtn.title = nextTitle;
        switchBtn.setAttribute('aria-label', `Open My Profile for ${u.name}`);
        const avatarSig = `${u.avatar || ''}|${u.initials || ''}|${u.name || ''}`;
        if (switchBtn.dataset.avatarSig !== avatarSig) {
          switchBtn.dataset.avatarSig = avatarSig;
          switchBtn.innerHTML = avatarMarkup(u, 'w-9 h-9');
        }
      }
      document.querySelectorAll('.fiber-sidebar [data-tab], #fiber-mobile-tabbar [data-tab], #fiber-mobile-more-sheet [data-tab]').forEach(link => {
        const isActive = link.dataset.tab === state.activeTab;
        link.classList.toggle('is-active', isActive);
        link.setAttribute('aria-current', isActive ? 'page' : 'false');
      });
      const moreBtn = document.getElementById('fiber-mobile-more-btn');
      if (moreBtn) {
        const moreActive = ['current-work', 'calendar', 'forecast', 'attendance', 'guidelines', 'activity', 'admin', 'profile'].includes(state.activeTab);
        moreBtn.classList.toggle('is-active', moreActive || mobileMoreOpen);
      }
      const mobileMoreProfile = document.getElementById('fiber-mobile-more-profile');
      if (mobileMoreProfile && u) {
        const nameEl = mobileMoreProfile.querySelector('strong');
        if (nameEl && nameEl.textContent !== String(u.name || '')) nameEl.textContent = u.name || '';
      }
      document.querySelectorAll('[data-header-todo-count]').forEach(todoBadge => {
        const text = String(todoCount);
        if (todoBadge.textContent !== text) todoBadge.textContent = text;
        if (todoBadge.classList.contains('fiber-mobile-tab-badge')) {
          todoBadge.classList.toggle('hidden', Number(todoCount) <= 0);
        }
      });
      applySidebarCollapsed(Boolean(state.sidebarCollapsed), { persistLocal: false });
    }

    function startSocket() {
      if (socket || !window.io || !currentSessionUser || currentSessionUser.mustChangePassword) return;
      connectionState = 'connecting';
      socket = io({
        withCredentials: true,
        transports: ['websocket', 'polling'],
        tryAllTransports: true,
        timeout: 12000,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 750,
        reconnectionDelayMax: 5000,
        randomizationFactor: 0.5,
        auth: { knownRevision: Number(state.revision || 0) }
      });
      socket.on('connect', () => {
        connectionState = 'connected';
        if (socket.auth) socket.auth.knownRevision = Number(state.revision || 0);
        updateSyncIndicator();
        if (currentSessionUser && !currentSessionUser.mustChangePassword) {
          void fetchChatMessages({ silent: true });
          void fetchHelpPosts({ silent: true });
        }
      });
      socket.on('disconnect', () => { connectionState = 'connecting'; updateSyncIndicator(); });
      socket.on('assignment:notifications', notifications => receiveAssignmentNotifications(notifications));
      socket.on('assignment:notifications:acknowledged', ids => removeAssignmentNotifications(ids));
      socket.on('chat:message', payload => handleIncomingChatMessage(payload));
      socket.on('chat:message:deleted', payload => handleDeletedChatMessage(payload));
      socket.on('chat:pruned', payload => handlePrunedChatMessages(payload));
      socket.on('help:post:created', payload => handleHelpPostCreated(payload));
      socket.on('help:post:updated', payload => handleHelpPostUpdated(payload));
      socket.on('help:post:deleted', payload => handleHelpPostDeleted(payload));
      socket.on('notifications:sync', payload => {
        if (!payload || !Array.isArray(payload.notifications)) return;
        if (Number(payload.revision || 0) > Number(state.revision || 0)) state.revision = Number(payload.revision);
        state.notifications = payload.notifications;
        updateNotificationBadgeUI();
      });
      socket.on('state:sync', serverState => {
        if (!serverState || !Array.isArray(serverState.jobs) || savesPending > 0) return;
        if (Number(serverState.revision || 0) <= Number(state.revision || 0)) return;
        const previousState = state;
        const taskChanges = collectTaskOnlyChanges(previousState, serverState);
        if (taskChanges) {
          applyServerState(serverState, true);
          if (socket && socket.auth) socket.auth.knownRevision = Number(state.revision || 0);
          taskChanges.forEach(change => syncTaskRowUI(change.jobId, change.taskId));
          refreshTaskDependentPanels(taskChanges);
          updateHeaderTodoCount();
          updateNotificationBadgeUI();
          return;
        }
        const changedSlices = getChangedStateSlices(previousState, serverState);
        applyServerState(serverState, true);
        if (socket && socket.auth) socket.auth.knownRevision = Number(state.revision || 0);
        if (Array.isArray(changedSlices) && changedSlices.length === 0) return;
        if (Array.isArray(changedSlices) && changedSlices.length === 1 && changedSlices[0] === 'notifications') {
          updateNotificationBadgeUI();
          return;
        }
        const relevantKeys = TAB_DATA_DEPENDENCIES[state.activeTab] || [];
        const affectsActiveTab = !Array.isArray(changedSlices) || changedSlices.some(key => relevantKeys.includes(key));
        const u = getCurrentUser();
        const todoCount = getMyTodoTasks().filter(item => item.task.status !== 'Completed').length;
        updateShellChrome(u, u ? getOpenPunch(u.id) : null, todoCount);
        if (!affectsActiveTab || isEditingInsideMain()) return;
        render({ preserveCharts: state.activeTab === 'dashboard' });
      });
      socket.on('maintenance:logout', payload => {
        forceMaintenanceLogout({ ...(payload || {}), reason: 'forced' });
      });
      socket.on('auth:force-logout', payload => {
        stopQrLoginTimers();
        if (shiftReminderInterval) { clearInterval(shiftReminderInterval); shiftReminderInterval = null; }
        shiftReminderModalOpen = false;
        activeShiftReminderType = '';
        activeShiftReminderKey = '';
        if (assignmentPopupTimer) { clearTimeout(assignmentPopupTimer); assignmentPopupTimer = null; }
        assignmentNotificationQueue = [];
        try { closeModal(); } catch (_) {}
        closeFiberQuickLinks();
        stopDashboardGreetingCycle();
        resetChatState();
        const message = payload?.message || 'Your session was signed out by an administrator.';
        triggerDustSwitch(() => {
          currentSessionUser = null;
          state.currentUserId = null;
          if (socket) {
            try { socket.disconnect(); } catch (_) {}
            socket = null;
          }
          renderLoginPage();
        }, { exitSelector: '#app', enterSelector: '#fiber-orbis-card', label: getRandomLogoutMessage(currentSessionUser) })
          .then(() => showToast(message, 'info'));
      });
      socket.on('connect_error', err => {
        if (err && err.message === 'maintenance_mode') {
          forceMaintenanceLogout({ error: MAINTENANCE_ERROR_TEXT, reason: 'forced' });
          return;
        }
        connectionState = 'degraded';
        updateSyncIndicator();
      });
      updateSyncIndicator();
    }

    const tabPanelCache = new Map();
    const tabScrollPositions = new Map();
    let lastRenderedTab = null;

    function clearTabPanelCache() {
      tabPanelCache.clear();
      tabScrollPositions.clear();
      lastRenderedTab = null;
    }

    function tabCacheKey(tabId, canCreateJob, canManageUsers, canManageShifts) {
      const rev = Number(state.revision || 0);
      const u = getCurrentUser();
      const base = `${rev}:${u ? u.id : ''}:${u ? u.avatar || '' : ''}`;
      if (tabId === 'jobs') {
        const collapsedSig = Object.keys(state.collapsedTaskCategories || {}).filter(k => state.collapsedTaskCategories[k]).sort().join(',');
        return `${base}:${canCreateJob}:${state.jobViewMode}:${state.jobListDisplayMode}:${state.selectedJobId || ''}:${state.jobSearchQuery}:${state.jobStatusFilter}:${state.jobAssigneeFilter}:${state.jobPriorityFilter}:${state.jobDueFilter}:${state.jobTaskCategoryFilter}:${state.showArchivedJobs}:${state.showArchivedTasks}:${state.searchQuery}:${state.statusFilter}:${state.categoryFilter}:${state.taskAssigneeFilter}:${state.taskPriorityFilter}:${state.taskDueFilter}:${collapsedSig}:${JSON.stringify(state.jobListColumnPreferences || null)}:${getTableDensity()}`;
      }
      if (tabId === 'todo') return `${base}:${state.todoFilter}:${state.todoSearchQuery}`;
      if (tabId === 'calendar') return `${base}:${state.calendarMonthKey}`;
      if (tabId === 'guidelines') return `${base}:${state.guidelineGroupBy}`;
      if (tabId === 'admin') return `${base}:${canManageUsers}:${canManageShifts}:${state.adminSubTab}:${state.adminUserSearch}:${state.adminRoleFilter}:${state.adminLocationFilter}:${state.adminAccessFilter}:${(state.selectedAdminUserIds || []).join(',')}:${getTableDensity()}`;
      return base;
    }

    function setAuthenticated(data, options = {}) {
      if (socket) { socket.disconnect(); socket = null; }
      clearTabPanelCache();
      currentSessionUser = data.user;
      assignmentNotificationQueue = [];
      applyServerState(data.state, false);
      if (options.restoreView) restoreViewState();
      else {
        state.activeTab = 'dashboard';
        persistViewState();
      }
      startSocket();
      startShiftReminderMonitor();
      ensureChatShellMounted();
      void fetchChatMessages({ silent: true });
      applyAccentTheme(getAccentTheme(), false);
      if (data.state && data.user && data.user.id) {
        void writeBrowserStateCache(data.user.id, data.state);
      }
      syncCompanionPrefsFromState();
      updateHeaderCompanionButton();
      if (companionRuntime.prefs.enabled) {
        const isFresh = !options.restoreView;
        setTimeout(() => {
          if (currentSessionUser && companionRuntime.prefs.enabled) {
            spawnCompanionWithChoreography({ isFreshLogin: isFresh, silentGreeting: false });
          }
        }, isFresh ? 480 : 320);
      }
    }

    async function saveState(broadcast = true) {
      if (!broadcast || !currentSessionUser) return true;
      const snapshot = JSON.parse(JSON.stringify({ jobs: state.jobs, activityLogs: state.activityLogs, attendanceLogs: state.attendanceLogs, forecastPlans: state.forecastPlans || [], personalTasks: (state.personalTasks || []).filter(item => item.createdBy === currentSessionUser.id) }));
      let saved = false;
      savesPending += 1;
      updateSyncIndicator();
      saveQueue = saveQueue.then(async () => {
        try {
          const baseRevision = Number(state.revision || 0);
          const data = await apiRequest('/api/state', {
            method: 'POST',
            body: JSON.stringify({ state: snapshot, baseRevision })
          });
          if (data.state && Number(data.state.revision) >= Number(state.revision || 0)) {
            // Keep the authoritative server snapshot, including audit records that
            // may have been appended by another request while this browser was busy.
            state.revision = data.state.revision;
            if (savesPending === 1) applyServerState(data.state, true);
          }
          saved = true;
        } catch (error) {
          // Every rejected write is rolled back to the authoritative server snapshot.
          try {
            const latest = await apiRequest('/api/state');
            applyServerState(latest.state, true);
            render();
          } catch (_) { /* A network outage is reported below; the server remains authoritative. */ }
          connectionState = 'degraded';
          showToast(error.message, 'error');
        } finally {
          savesPending = Math.max(0, savesPending - 1);
          updateSyncIndicator();
        }
      });
      await saveQueue;
      return saved;
    }

    async function initializeApp() {
      renderBootSplash();
      registerPwaServiceWorker().catch(error => console.warn('FiberOps PWA service worker unavailable:', error.message));
      loadPwaPushConfig().catch(() => { cachedPwaPushConfig = { enabled: false, publicKey: '' }; });
      try {
        const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
        const session = await response.json();
        setMaintenanceMeta(session);
        if (session.setupRequired) return renderSetupPage();
        if (location.pathname === '/qr-login') return renderQrApprovePage();
        if (session.maintenanceBlocked) {
          return renderMaintenancePage({
            reason: 'forced',
            updatedAt: session.maintenanceUpdatedAt || '',
            updatedBy: session.maintenanceUpdatedBy || ''
          });
        }
        if (session.authenticated) {
          const cached = session.user?.id ? await readBrowserStateCache(session.user.id) : null;
          if (cached && cached.hashes) cachedSectionHashes = cached.hashes;
          setAuthenticated(session, { restoreView: true });
          render();
          if (cached && Number(cached.revision || 0) !== Number(session.state?.revision || 0)) {
            void syncWorkspaceDelta();
          }
          promptInstallOrRebindOnPhone();
          const pushNotificationId = new URLSearchParams(location.search).get('notificationId');
          if (pushNotificationId) { history.replaceState({}, '', location.pathname); setTimeout(openNotificationCenter, 450); }
          if (pendingViewScrollRestore !== null) {
            const y = pendingViewScrollRestore;
            pendingViewScrollRestore = null;
            requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
          }
          return;
        }
        if (location.pathname === '/maintenance' && session.maintenanceMode) {
          return renderMaintenancePage({
            reason: 'direct',
            updatedAt: session.maintenanceUpdatedAt || '',
            updatedBy: session.maintenanceUpdatedBy || ''
          });
        }
        if (location.pathname === '/signup') return renderSignupPage();
        renderLoginPage();
      } catch (_) {
        document.getElementById('app').innerHTML = '<div class="min-h-screen flex items-center justify-center p-6"><div class="max-w-md bg-white border border-rose-200 rounded-xl p-6"><h1 class="font-bold text-slate-900">Cannot connect to FiberOps server</h1><p class="text-sm text-slate-600 mt-2">Check your network connection and refresh this page. Data is stored on the server, not in this browser.</p></div></div>';
      }
    }

    function getCurrentUser() {
      if (!state.currentUserId) return null;
      return state.users.find(u => u.id === state.currentUserId) || null;
    }

    // =========================================================================
    // 3. UTILITIES: TOASTS, MODALS, CSV EXPORT, BADGES
    // =========================================================================
    let activeUndoToastCleanup = null;
    function showToast(msg, type = 'success', options = {}) {
      const container = document.getElementById('toast-container');
      if (!container) return;
      const colors = {
        success: 'bg-emerald-600 text-white',
        error: 'bg-rose-600 text-white',
        info: 'bg-slate-800 text-white',
        warn: 'bg-amber-500 text-slate-950'
      };
      const el = document.createElement('div');
      el.className = `fiber-toast px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium flex items-center gap-3 transition-all ${colors[type] || colors.info}`;
      const textSpan = document.createElement('span');
      textSpan.className = 'flex-1 min-w-0';
      textSpan.textContent = msg;
      el.appendChild(textSpan);
      const duration = Math.max(2000, Number(options.duration || 3500));
      let timer = null;
      const dismiss = () => {
        if (timer) clearTimeout(timer);
        if (el.isConnected) el.remove();
      };
      if (options.actionLabel && typeof options.onAction === 'function') {
        if (activeUndoToastCleanup) { try { activeUndoToastCleanup(); } catch (_) {} }
        activeUndoToastCleanup = dismiss;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fiber-toast-action px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-white text-xs font-bold whitespace-nowrap shrink-0';
        btn.textContent = options.actionLabel;
        btn.onclick = async () => {
          btn.disabled = true;
          btn.textContent = 'Undoing…';
          dismiss();
          if (activeUndoToastCleanup === dismiss) activeUndoToastCleanup = null;
          await options.onAction();
        };
        el.appendChild(btn);
      }
      container.appendChild(el);
      timer = setTimeout(() => {
        if (activeUndoToastCleanup === dismiss) activeUndoToastCleanup = null;
        dismiss();
      }, duration);
    }

    function openKeyboardShortcutsModal() {
      const shortcuts = [
        ['/', 'Focus search on the current page'],
        ['Ctrl + K / ⌘ + K', 'Open global search across jobs, tasks & guidelines'],
        ['Esc', 'Close active modal, clear task selection, or close menu'],
        ['?', 'Show this keyboard shortcuts guide']
      ];
      openModal(`
        <div class="fiber-shortcuts-modal bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-[11px] font-bold uppercase tracking-wider text-blue-600">Productivity</p>
              <h3 class="text-lg font-bold text-slate-900 mt-0.5">Keyboard Shortcuts</h3>
              <p class="text-xs text-slate-500 mt-1">Move faster across tasks, jobs, and global search.</p>
            </div>
            <button id="close-modal-btn" type="button" class="text-2xl leading-none text-slate-400 hover:text-slate-600" aria-label="Close">×</button>
          </div>
          <div class="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            ${shortcuts.map(([key, desc]) => `
              <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <span class="text-slate-700">${esc(desc)}</span>
                <kbd class="fiber-kbd px-2 py-1 rounded-md font-mono text-[11px] font-semibold whitespace-nowrap shrink-0">${esc(key)}</kbd>
              </div>
            `).join('')}
          </div>
          <div class="flex justify-end">
            <button id="shortcuts-done-btn" type="button" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Done</button>
          </div>
        </div>
      `);
      document.getElementById('close-modal-btn')?.addEventListener('click', closeModal);
      document.getElementById('shortcuts-done-btn')?.addEventListener('click', closeModal);
    }

    function openModal(html) {
      const root = document.getElementById('modal-root');
      const wasOpen = Boolean(root && !root.classList.contains('hidden'));
      const prevDialog = wasOpen ? root.querySelector('[role="dialog"]') : null;
      const prevLabel = prevDialog ? (prevDialog.getAttribute('aria-label') || '') : '';
      const savedScrolls = wasOpen ? captureScrollPositions(root) : [];
      modalHasUnsavedChanges = false;
      root.innerHTML = html;
      root.classList.remove('hidden');
      if (window.lucide) lucide.createIcons({ nodes: [root] });
      if (wasOpen && savedScrolls.length) {
        const nextDialog = root.querySelector('[role="dialog"]');
        const nextLabel = nextDialog ? (nextDialog.getAttribute('aria-label') || '') : '';
        if (prevLabel === nextLabel) {
          restoreScrollPositions(root, savedScrolls);
        }
      }
    }

    function closeModal(force = false) {
      const root = document.getElementById('modal-root');
      if (force === 'confirm' && modalHasUnsavedChanges && !confirm('Discard your unsaved changes?')) return false;
      modalHasUnsavedChanges = false;
      stopQrLoginTimers();
      root.classList.add('hidden');
      root.innerHTML = '';
      return true;
    }

    function isPwaInstalled() {
      return Boolean((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true);
    }

    function isAppleMobileDevice() {
      return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function isMobileInstallDevice() {
      return isAppleMobileDevice() || /Android/i.test(navigator.userAgent);
    }

    async function promptInstallOrRebindOnPhone() {
      if (!currentSessionUser || !isMobileInstallDevice()) return;
      // The employee must install FiberOps first, then bind the installed app's
      // subscription to the current authenticated session on this same device.
      if (!isPwaInstalled()) {
        setTimeout(() => openPwaInstallCenter().catch(() => {}), 700);
        return;
      }
      try {
        const config = await loadPwaPushConfig();
        if (!config.enabled) return;
        const status = await apiRequest('/api/my/push/devices');
        if (!status.currentDeviceBound) setTimeout(() => openPwaInstallCenter().catch(() => {}), 700);
      } catch (_) { /* Users can always open the install/device centre manually. */ }
    }

    function getPwaInstallInstructions() {
      if (isAppleMobileDevice()) return 'On iPhone/iPad: open FiberOps in Safari, tap Share, choose Add to Home Screen, then open the FiberOps icon you added.';
      if (/Android/i.test(navigator.userAgent)) return 'On Android: open FiberOps in Chrome, tap the browser menu, choose Install app or Add to Home screen, then open the FiberOps icon.';
      return 'On Windows or desktop: use the Install icon in Chrome/Edge or open the browser menu and choose Install FiberOps. Launch the installed app before binding notifications.';
    }

    async function registerPwaServiceWorker() {
      if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;
      if (!pwaServiceWorkerPromise) {
        pwaServiceWorkerPromise = navigator.serviceWorker.register('/sw.js', { scope: '/' })
          .then(() => navigator.serviceWorker.ready)
          .catch(error => { pwaServiceWorkerPromise = null; throw error; });
      }
      return pwaServiceWorkerPromise;
    }

    async function loadPwaPushConfig(force = false) {
      if (cachedPwaPushConfig && !force) return cachedPwaPushConfig;
      const response = await fetch('/api/push/config', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to load FiberOps notification setup.');
      cachedPwaPushConfig = await response.json();
      return cachedPwaPushConfig;
    }

    function uint8ArrayFromBase64Url(value) {
      const padding = '='.repeat((4 - value.length % 4) % 4);
      const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
      const raw = atob(base64);
      return Uint8Array.from(raw, char => char.charCodeAt(0));
    }

    function getPwaDeviceLabel() {
      const ua = navigator.userAgent || '';
      const platform = /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Browser';
      const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS\//.test(ua) ? 'Chrome' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
      return `${platform} · ${browser}`;
    }

    async function bindCurrentDeviceToPush(config) {
      if (!currentSessionUser) throw new Error('Sign in on this phone or computer before binding it to your account.');
      if (!isPwaInstalled()) throw new Error(`Install FiberOps and open its app icon first. ${getPwaInstallInstructions()}`);
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !window.isSecureContext) {
        throw new Error('This browser does not support secure web push notifications. Use an up-to-date Chrome, Edge or Safari browser.');
      }
      if (!config || !config.enabled || !config.publicKey) throw new Error('Push delivery is not configured on the FiberOps server yet. Ask your Administrator to configure the VAPID keys in Render.');
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for FiberOps in this browser. Enable them in browser or device settings first.' : 'Notification permission was not granted.');
      const registration = await registerPwaServiceWorker();
      if (!registration) throw new Error('FiberOps could not register its notification worker. Open the secure HTTPS app and retry.');
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: uint8ArrayFromBase64Url(config.publicKey) });
      const result = await apiRequest('/api/my/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ subscription: subscription.toJSON(), deviceName: getPwaDeviceLabel() })
      });
      return result;
    }

    async function openPwaInstallCenter() {
      const dynamicQrSrc = `/install/qr.svg?v=${encodeURIComponent(location.origin)}&t=${Date.now()}`;
      openModal(`<section class="w-full max-w-2xl max-h-[90vh] overflow-y-auto custom-scroll bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-5 sm:p-6">
        <div class="flex items-start justify-between gap-3"><div><p class="text-[10px] font-bold uppercase tracking-wider text-blue-600">FiberOps app</p><h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">Install & Device Notifications</h3><p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Install FiberOps, then bind this device to your signed-in employee account.</p></div><button id="pwa-center-close" type="button" class="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500" aria-label="Close">×</button></div>
        <div class="grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-5 mt-5">
          ${isMobileInstallDevice() ? '' : `<div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-center"><img src="${esc(dynamicQrSrc)}" alt="Scan to open FiberOps installation page" class="w-full max-w-[170px] mx-auto rounded-xl bg-white p-2"><p class="text-[11px] font-semibold text-slate-700 dark:text-slate-200 mt-2">Scan with your phone camera</p><a href="${esc(location.origin)}/" class="text-[10px] text-blue-600 dark:text-blue-400 break-all">${esc(location.origin)}</a></div>`}
          <div class="space-y-3 min-w-0">
            <div class="rounded-xl border border-slate-200 dark:border-slate-700 p-3"><h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">1. Install FiberOps</h4><p id="pwa-install-help" class="text-xs leading-5 text-slate-500 dark:text-slate-400 mt-1">${esc(getPwaInstallInstructions())}</p><button id="pwa-install-action" type="button" class="mt-3 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">${deferredPwaInstallPrompt ? 'Install FiberOps' : isPwaInstalled() ? 'Installed on this device' : 'Show install instructions'}</button></div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-700 p-3"><h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">2. Bind this device</h4><p id="pwa-device-status" class="text-xs text-slate-500 dark:text-slate-400 mt-1">Checking account and device binding…</p>${currentSessionUser ? '<button id="pwa-bind-action" type="button" class="mt-3 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Bind this device & enable notifications</button><button id="pwa-test-action" type="button" class="mt-3 ml-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold">Send test</button>' : '<p class="text-xs text-amber-700 mt-3">Sign in on the phone or computer you want to bind. A desktop login does not bind your phone.</p>'}</div>
            <div id="pwa-device-list" class="space-y-2"></div>
            <p id="pwa-vapid-note" class="text-[10px] text-amber-700 dark:text-amber-300"></p>
          </div>
        </div>
      </section>`);
      document.getElementById('pwa-center-close').onclick = closeModal;
      const installButton = document.getElementById('pwa-install-action');
      installButton.onclick = async () => {
        if (deferredPwaInstallPrompt) {
          const promptEvent = deferredPwaInstallPrompt;
          deferredPwaInstallPrompt = null;
          await promptEvent.prompt();
          const result = await promptEvent.userChoice.catch(() => null);
          if (result && result.outcome === 'accepted') showToast('FiberOps installation started.', 'success');
          else showToast('Installation was not completed.', 'info');
          installButton.textContent = isPwaInstalled() ? 'Installed on this device' : 'Show install instructions';
          return;
        }
        document.getElementById('pwa-install-help').textContent = getPwaInstallInstructions();
        showToast(isPwaInstalled() ? 'FiberOps is already installed on this device.' : 'Follow the installation instructions shown in this window.', 'info');
      };
      try {
        const config = await loadPwaPushConfig();
        const note = document.getElementById('pwa-vapid-note');
        if (!config.enabled && note) note.textContent = 'Push is not active yet. An Administrator must add the VAPID public/private keys and subject to the Render environment before devices can bind.';
        if (currentSessionUser) {
          const data = await apiRequest('/api/my/push/devices');
          const current = (data.devices || []).find(item => item.currentSession);
          document.getElementById('pwa-device-status').textContent = current
            ? `This device is bound as “${current.deviceName}”. Bound ${formatDT(current.boundAt)}. Signing out removes this binding; sign in again here and rebind to resume push delivery.`
            : 'This browser session is not bound. Sign in on this device and bind it here. Logging out removes the binding, so the next login on this device must bind again.';
          const list = document.getElementById('pwa-device-list');
          if (list) list.innerHTML = (data.devices || []).length ? `<h4 class="text-xs font-bold text-slate-600 dark:text-slate-300">Your registered devices</h4>${data.devices.map(item => `<div class="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-800 p-2.5"><div class="min-w-0"><p class="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">${esc(item.deviceName)} ${item.currentSession ? '<span class="text-emerald-600">· This device</span>' : ''}</p><p class="text-[10px] text-slate-500">Last bound ${esc(formatDT(item.boundAt))}</p></div><button type="button" data-pwa-remove="${esc(item.id)}" class="px-2 py-1.5 rounded-md border border-rose-200 text-rose-600 text-[10px] font-semibold">Remove</button></div>`).join('')}` : '<p class="text-[11px] text-slate-500">No devices are bound to this account yet.</p>';
          list?.querySelectorAll('[data-pwa-remove]').forEach(button => button.onclick = async () => {
            try { await apiRequest(`/api/my/push/devices/${encodeURIComponent(button.dataset.pwaRemove)}`, { method: 'DELETE' }); showToast('Device binding removed.'); await openPwaInstallCenter(); }
            catch (error) { showToast(error.message, 'error'); }
          });
          document.getElementById('pwa-bind-action')?.addEventListener('click', async event => {
            const button = event.currentTarget; button.disabled = true; button.textContent = 'Binding…';
            try { const result = await bindCurrentDeviceToPush(config); showToast(result.message || 'Device bound.'); await openPwaInstallCenter(); }
            catch (error) { showToast(error.message, 'error'); button.disabled = false; button.textContent = 'Bind this device & enable notifications'; }
          });
          document.getElementById('pwa-test-action')?.addEventListener('click', async event => {
            const button = event.currentTarget; button.disabled = true;
            try { const result = await apiRequest('/api/my/push/test', { method: 'POST', body: '{}' }); showToast(result.message || 'Test notification sent.'); }
            catch (error) { showToast(error.message, 'error'); }
            finally { button.disabled = false; }
          });
        }
      } catch (error) {
        const status = document.getElementById('pwa-device-status');
        if (status) status.textContent = error.message;
      }
    }

    document.addEventListener('input', event => { if (event.target.closest && event.target.closest('#modal-root') && ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)) modalHasUnsavedChanges = true; });
    document.addEventListener('change', event => { if (event.target.closest && event.target.closest('#modal-root') && ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)) modalHasUnsavedChanges = true; });
    document.addEventListener('keydown', event => {
      const target = event.target;
      const inEditable = Boolean(target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable));
      if (event.key === 'Escape') {
        const root = document.getElementById('modal-root');
        if (root && !root.classList.contains('hidden')) {
          event.preventDefault();
          if (shiftReminderModalOpen && activeShiftReminderType === 'punch-out' && activeShiftReminderKey) {
            try { const reminder = JSON.parse(localStorage.getItem(activeShiftReminderKey) || '{}'); reminder.snoozeUntil = Date.now() + 5 * 60 * 1000; localStorage.setItem(activeShiftReminderKey, JSON.stringify(reminder)); } catch (_) {}
          }
          shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = ''; closeModal('confirm');
        } else if (currentSessionUser && Array.isArray(state.selectedTaskIds) && state.selectedTaskIds.length) {
          event.preventDefault();
          state.selectedTaskIds = [];
          document.querySelectorAll('[data-select-bulk-task]').forEach(cb => { cb.checked = false; });
          const toolbar = document.getElementById('bulk-task-toolbar');
          if (toolbar) toolbar.classList.add('hidden');
          showToast('Task selection cleared.', 'info');
        } else if (document.getElementById('fiber-header-search-slot')?.classList.contains('is-search-expanded')) {
          event.preventDefault();
          closeInlineHeaderSearch();
        } else if (document.querySelector('.fiber-chat-lightbox')) {
          event.preventDefault();
          document.querySelector('.fiber-chat-lightbox')?.remove();
        } else if (typeof closeHelpDrawer === 'function' && helpState.open) {
          event.preventDefault();
          closeHelpDrawer();
        } else {
          closeFiberQuickLinks();
          if (chatState.widgetOpen) {
            chatState.widgetOpen = false;
            syncChatFloatingVisibility();
          }
          const app = document.getElementById('app');
          if (app?.classList.contains('fiber-mobile-open')) { app.classList.remove('fiber-mobile-open'); document.getElementById('mobile-nav-toggle')?.setAttribute('aria-expanded', 'false'); }
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && currentSessionUser) { event.preventDefault(); closeFiberQuickLinks(); closeInlineHeaderSearch(); openGlobalSearch(); return; }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'q' && currentSessionUser) { event.preventDefault(); toggleFiberQuickLinks(); return; }
      if (!currentSessionUser || inEditable || event.ctrlKey || event.metaKey || event.altKey) return;
      const modalOpen = Boolean(document.getElementById('modal-root') && !document.getElementById('modal-root').classList.contains('hidden'));
      if (modalOpen) return;
      if (event.key === '/') {
        const searchTarget = ['#task-search-input', '#current-work-search', '#job-search-input', '#guideline-search-input']
          .map(sel => document.querySelector(sel))
          .find(el => el && el.offsetParent !== null);
        event.preventDefault();
        if (searchTarget) { searchTarget.focus(); searchTarget.select?.(); }
        else openGlobalSearch();
      } else if (event.key === '?') {
        event.preventDefault();
        openKeyboardShortcutsModal();
      }
    });
    window.addEventListener('beforeunload', event => { if (modalHasUnsavedChanges) { event.preventDefault(); event.returnValue = ''; } });

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    // Return a YYYY-MM-DD value using the browser's local calendar, not UTC.
    // This helper is used by New Job defaults, attendance punch-in and delivery monitoring.
    function isoDaysOffset(offset = 0) {
      const days = Number.isFinite(Number(offset)) ? Math.trunc(Number(offset)) : 0;
      const date = new Date();
      date.setHours(12, 0, 0, 0);
      date.setDate(date.getDate() + days);
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }

    function formatHours(hours) { const total = Math.round(Number(hours || 0) * 60); return `${Math.floor(total / 60)}h ${total % 60}m`; }

    const MONITORING_UPDATE_ACTION_RE = /Task|Query|Doubt|Job Status|File Path/i;

    function buildEmployeeMetrics() {
      const metrics = new Map();
      state.users.forEach(user => metrics.set(user.name, { name: user.name, employeeId: user.employeeId, role: user.role, updates: 0, completed: 0, queries: 0, lastActive: '', _lastActiveMs: -Infinity }));
      state.activityLogs.forEach(log => {
        const name = log.userName || 'Unknown';
        let item = metrics.get(name);
        if (!item) {
          item = { name, employeeId: '', role: log.userRole || '', updates: 0, completed: 0, queries: 0, lastActive: '', _lastActiveMs: -Infinity };
          metrics.set(name, item);
        }
        const action = log.action || '';
        if (MONITORING_UPDATE_ACTION_RE.test(action)) item.updates += 1;
        if (action === 'Task Completed' || (log.newStatus === 'Completed' && log.taskName !== 'Job Level')) item.completed += 1;
        if (log.newStatus === 'Have Doubt' || log.newStatus === 'Need Query Raise' || action === 'Doubt Raised' || action === 'Query Raised') item.queries += 1;
        if (log.timestamp) {
          const ts = Date.parse(log.timestamp);
          if (ts > item._lastActiveMs) { item._lastActiveMs = ts; item.lastActive = log.timestamp; }
        }
      });
      return [...metrics.values()].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    }

    function formatDT(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function statusBadgeClass(status) {
      const map = {
        'Not Started': 'bg-slate-100 text-slate-700 border-slate-200',
        'In Progress': 'bg-blue-50 text-blue-700 border-blue-200',
        'Production In Progress': 'bg-blue-50 text-blue-700 border-blue-200',
        'QC Required': 'bg-indigo-50 text-indigo-700 border-indigo-200',
        'QC In Progress': 'bg-indigo-50 text-indigo-700 border-indigo-200',
        'Have Doubt': 'bg-amber-50 text-amber-800 border-amber-300',
        'Need Query Raise': 'bg-orange-50 text-orange-800 border-orange-300',
        'In Query': 'bg-orange-50 text-orange-800 border-orange-300',
        'Delivery Today': 'bg-purple-50 text-purple-700 border-purple-200',
        'Hold By Client': 'bg-rose-50 text-rose-700 border-rose-200',
        'Completed': 'bg-indigo-50 text-indigo-700 border-indigo-200',
        'Delivered': 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
      return map[status] || 'bg-slate-100 text-slate-700 border-slate-200';
    }

    function downloadCSV(filename, headers, rows) {
      const escapeCell = v => {
        let value = String(v ?? '');
        if (/^[\s]*[=+@\-]/.test(value)) value = "'" + value;
        return `"${value.replace(/"/g, '""')}"`;
      };
      const csv = [headers.map(escapeCell).join(','), ...rows.map(r => r.map(escapeCell).join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported ${filename}`);
    }

    function copyText(text) {
      if (!text) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast('Path copied to clipboard')).catch(() => fallbackCopy(text));
      } else {
        fallbackCopy(text);
      }
    }
    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); showToast('Path copied to clipboard'); } catch (e) {}
      ta.remove();
    }

    function openSharedOutputPath(value) {
      const raw = String(value || '').trim();
      const target = window.FiberOpsOutputPath ? window.FiberOpsOutputPath.toOpenUrl(raw) : '';
      if (!target) {
        if (raw) copyText(raw);
        showToast('This path is not a web link or supported file path. The path was copied instead.', 'error');
        return;
      }
      const link = document.createElement('a');
      link.href = target;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (/^file:/i.test(target)) {
        showToast('Requested to open the shared folder. If your browser blocks file links, use Copy Path or ask IT for a shared web link.');
      } else {
        showToast('Opening shared output link…');
      }
    }

    // =========================================================================
    // 4. CORE BUSINESS LOGIC & ACTIONS
    // =========================================================================
    function logActivity(action, projectNumber, taskName, oldStatus, newStatus, filePath, note) {
      const u = getCurrentUser();
      state.activityLogs.unshift({
        id: 'act-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        timestamp: new Date().toISOString(),
        userName: u.name,
        userRole: u.role,
        action,
        projectNumber,
        taskName: taskName || '—',
        oldStatus: oldStatus || '—',
        newStatus: newStatus || '—',
        filePath: filePath || '',
        note: note || ''
      });
    }

    function openLoginModal() {
      openModal(`
        <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-lg font-bold text-slate-900">Sign In</h3>
            <button id="close-modal-btn" class="text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
          </div>
          <form id="login-form" class="space-y-3">
            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Employee ID</label><input name="employeeId" required autocomplete="username" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono uppercase" /></div>
            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Password</label><input name="password" type="password" required autocomplete="current-password" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div class="flex justify-end">
              <button type="button" id="login-modal-forgot-btn" class="text-xs font-semibold text-blue-600 hover:underline">Forgot password? Reset with Authenticator</button>
            </div>
            <button type="submit" class="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">Sign In</button>
          </form>
        </div>
      `);
      document.getElementById('close-modal-btn').onclick = closeModal;
      document.getElementById('login-modal-forgot-btn')?.addEventListener('click', () => {
        const emp = document.querySelector('#login-form input[name="employeeId"]')?.value || '';
        openForgotPasswordModal(emp);
      });
      document.getElementById('login-form').onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const data = await apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ employeeId: String(fd.get('employeeId')).trim(), password: fd.get('password') }) });
          setAuthenticated(data);
          closeModal();
          render();
          showToast(`Signed in as ${data.user.name}`);
        } catch (error) { showToast(error.message, 'error'); }
      };
    }

    function openCreateJobModal() {
      const u = getCurrentUser();
      if (u.role === 'User') {
        showToast('Only Admin or Moderator can create jobs', 'error');
        return;
      }
      openModal(`
        <div class="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
          <div class="flex items-center justify-between mb-4">
            <div>
              <h3 class="text-lg font-bold text-slate-900">Create New Job</h3>
              <p class="text-xs text-slate-500">All 48 tasks across 6 categories will be automatically added.</p>
            </div>
            <button id="close-modal-btn" class="text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
          </div>
          <form id="create-job-form" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">State *</label>
              <input name="state" required placeholder="e.g. Texas" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">City Name *</label>
              <input name="cityName" required placeholder="e.g. Austin" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Project Number *</label>
              <input name="projectNumber" required placeholder="e.g. PRJ-2026-6001" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">HUB ID *</label>
              <input name="hubId" required placeholder="e.g. HUB-AUS-11" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Infinium ID *</label>
              <input name="infiniumId" required placeholder="e.g. INF-55210" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">CLLI Code *</label>
              <input name="clliCode" required placeholder="e.g. AUSTTX02DS0" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Received Date *</label>
              <input name="receivedDate" type="date" required value="${isoDaysOffset(0)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Due Date *</label>
              <input name="dueDate" type="date" required value="${isoDaysOffset(5)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-xs font-semibold text-slate-600 mb-1">INPUT Data Path *</label>
              <input name="inputDataPath" required placeholder="\\\\NAS01\\Input\\State-City\\PRJ_Raw" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-xs font-semibold text-slate-600 mb-1">Job Output File Path (Optional)</label>
              <input name="outputFilePath" placeholder="\\\\NAS01\\Projects\\State-City\\PRJ_Output" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Initial Job Status</label>
              <select name="status" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                ${JOB_STATUSES.filter(s => !['Completed', 'Delivered'].includes(s)).map(s => `<option value="${s}">${s}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Job Priority</label>
              <select name="priority" required class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                ${JOB_PRIORITIES.map(value => `<option value="${value}" ${value === 'Normal' ? 'selected' : ''}>${value}</option>`).join('')}
              </select>
            </div>
            <div class="sm:col-span-2 flex justify-end gap-2 pt-2">
              <button type="button" id="cancel-job-btn" class="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">Create Job (48 Tasks)</button>
            </div>
          </form>
        </div>
      `);
      document.getElementById('close-modal-btn').onclick = closeModal;
      document.getElementById('cancel-job-btn').onclick = closeModal;
      const createJobForm = document.getElementById('create-job-form');
      createJobForm.onsubmit = async (e) => {
        e.preventDefault();
        const submitButton = createJobForm.querySelector('button[type="submit"]');
        if (submitButton?.disabled) return;
        if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'Saving job…'; }
        const fd = new FormData(createJobForm);
        const newId = 'job-' + Date.now();
        const job = {
          id: newId,
          state: String(fd.get('state') || '').trim(),
          cityName: String(fd.get('cityName') || '').trim(),
          projectNumber: String(fd.get('projectNumber') || '').trim(),
          hubId: String(fd.get('hubId') || '').trim(),
          infiniumId: String(fd.get('infiniumId') || '').trim(),
          clliCode: String(fd.get('clliCode') || '').trim(),
          receivedDate: String(fd.get('receivedDate') || ''),
          dueDate: String(fd.get('dueDate') || ''),
          inputDataPath: String(fd.get('inputDataPath') || '').trim(),
          outputFilePath: String(fd.get('outputFilePath') || '').trim(),
          status: String(fd.get('status') || 'Not Started'),
          priority: String(fd.get('priority') || 'Normal'),
          archivedAt: null,
          createdBy: u.name,
          createdAt: new Date().toISOString(),
          tasks: buildTasksForJob(newId)
        };
        state.jobs.unshift(job);
        state.selectedJobId = newId;
        state.jobViewMode = 'detail';
        logActivity('Job Created', job.projectNumber, 'All 48 Tasks', '—', job.status, job.inputDataPath, `Created by ${u.name}`);
        const saved = await saveState();
        if (!saved) {
          if (submitButton?.isConnected) {
            submitButton.disabled = false;
            submitButton.textContent = 'Create Job (48 Tasks)';
          }
          return;
        }
        closeModal();
        render();
        showToast(`Created ${job.projectNumber} with 48 tasks`);
      };
    }

    function openCreateTaskModal() {
      const current = getCurrentUser();
      if (!current || !['Admin', 'Moderator'].includes(current.role)) {
        showToast('Only Admin or Moderator can add tasks to an existing job.', 'error');
        return;
      }
      const jobs = (state.jobs || []).filter(job => !job.archivedAt).sort((a,b)=>String(a.projectNumber).localeCompare(String(b.projectNumber)));
      if (!jobs.length) return showToast('Create a job before adding a task.', 'info');
      const people = usersSortedByName((state.users || []).filter(user => user.enabled !== false));
      const categoriesFor = job => [...new Set((job?.tasks || []).map(task => task.category).filter(Boolean))].sort();
      const initialCategories = categoriesFor(jobs[0]);
      openModal(`<section class="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-5 sm:p-6"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">Task management</p><h3 class="text-lg font-bold text-slate-900">Create Custom Task</h3><p class="text-xs text-slate-500 mt-1">Add an audited task to an existing job. Standard template tasks remain unchanged.</p></div><button type="button" id="create-task-close" class="text-slate-400 text-xl" aria-label="Close">×</button></div><form id="create-task-form" class="space-y-3 mt-5"><label class="block text-xs font-semibold text-slate-600">Job<select name="jobId" required class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">${jobs.map(job=>`<option value="${esc(job.id)}">${esc(job.projectNumber)} · ${esc(job.cityName)}, ${esc(job.state)}</option>`).join('')}</select></label><label class="block text-xs font-semibold text-slate-600">Category<select name="category" required id="create-task-category" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">${initialCategories.map(category=>`<option value="${esc(category)}">${esc(category)}</option>`).join('')}</select></label><label class="block text-xs font-semibold text-slate-600">Subgroup<input name="subgroup" required maxlength="160" placeholder="e.g. Additional Design Work" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"></label><label class="block text-xs font-semibold text-slate-600">Task Name<input name="name" required maxlength="200" placeholder="Enter custom task name" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"></label><div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="block text-xs font-semibold text-slate-600">Task Due Date (optional)<input name="dueDate" type="date" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"></label><label class="block text-xs font-semibold text-slate-600">Assign To (optional)<select name="assignedTo" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"><option value="">Unassigned</option>${people.map(user=>`<option value="${esc(user.id)}">${esc(user.name)} (${esc(user.employeeId)})</option>`).join('')}</select></label></div><p class="text-[11px] text-slate-500">New tasks start as Not Started with Normal priority. You can set dependencies and adjust planning after creation.</p><div class="flex justify-end gap-2 pt-2"><button type="button" id="create-task-cancel" class="px-4 py-2 rounded-lg border text-sm">Cancel</button><button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Create Task</button></div></form></section>`);
      const form = document.getElementById('create-task-form');
      const jobSelect = form.elements.jobId;
      const categorySelect = form.elements.category;
      const updateCategories = () => { const job = jobs.find(item=>item.id===jobSelect.value); const categories = categoriesFor(job); categorySelect.innerHTML = categories.map(category=>`<option value="${esc(category)}">${esc(category)}</option>`).join(''); };
      jobSelect.addEventListener('change', updateCategories);
      document.getElementById('create-task-close').onclick = () => closeModal('confirm');
      document.getElementById('create-task-cancel').onclick = () => closeModal('confirm');
      form.onsubmit = async event => {
        event.preventDefault();
        const submit = form.querySelector('button[type="submit"]');
        if (submit.disabled) return;
        const job = (state.jobs || []).find(item=>item.id===jobSelect.value);
        const name = String(form.elements.name.value || '').trim();
        const subgroup = String(form.elements.subgroup.value || '').trim();
        if (!job || !name || !subgroup || !categoriesFor(job).includes(categorySelect.value)) return showToast('Choose a valid job, category, subgroup and task name.', 'error');
        if ((job.tasks || []).some(task=>task.name.toLowerCase()===name.toLowerCase())) return showToast('A task with this name already exists in this job.', 'error');
        submit.disabled = true; submit.textContent = 'Creating task…';
        const task = { id: `custom-${Date.now()}-${Math.random().toString(36).slice(2,8)}`, category: categorySelect.value, subgroup, name, status: 'Not Started', filePath: '', note: '', updatedBy: current.name, updatedAt: new Date().toISOString(), locked: false, assignedTo: form.elements.assignedTo.value || '', priority: 'Normal', dueDate: form.elements.dueDate.value || '', dependsOn: [] };
        job.tasks.push(task);
        logActivity('Task Created', job.projectNumber, task.name, '—', 'Not Started', '', `Custom task added under ${task.category} / ${task.subgroup}.`);
        const saved = await saveState();
        if (!saved) { submit.disabled = false; submit.textContent = 'Create Task'; return; }
        state.activeTab = 'jobs'; state.jobViewMode = 'detail'; state.selectedJobId = job.id; state.searchQuery = task.name; state.statusFilter = 'All'; state.categoryFilter = 'All';
        closeModal(); render(); showToast(`Created task: ${task.name}`);
      };
    }

    function openDeleteJobModal(job) {
      const current = getCurrentUser();
      if (!current || current.role !== 'Admin') {
        showToast('Only Admin can permanently delete jobs. Use Archive Job if you only need to hide a job.', 'error');
        return;
      }
      if (!job) return;
      const projectNumber = String(job.projectNumber || '');
      openModal(`
        <div class="bg-white rounded-2xl shadow-2xl border border-rose-100 max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
          <div class="flex items-start gap-3 mb-4">
            <div class="w-11 h-11 shrink-0 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <i data-lucide="trash-2" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0 flex-1">
              <h3 class="text-lg font-bold text-slate-900">Permanently Delete Job?</h3>
              <p class="text-xs text-slate-500 mt-1">This action cannot be undone.</p>
            </div>
            <button type="button" id="close-modal-btn" aria-label="Close dialog" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <div class="rounded-xl border border-rose-200 bg-rose-50/80 p-4 mb-4">
            <p class="text-sm font-semibold text-rose-900">${esc(projectNumber)}</p>
            <p class="text-xs text-rose-800 mt-1">${esc(job.cityName)}, ${esc(job.state)} · ${Array.isArray(job.tasks) ? job.tasks.length : 0} task records</p>
            <p class="text-xs text-rose-800 mt-2">The job and all its tasks will be removed from the workspace. Existing activity-log history will be retained.</p>
          </div>
          <form id="delete-job-form" class="space-y-3">
            <label for="delete-job-confirmation" class="block text-xs font-semibold text-slate-700">Type <span class="font-mono text-rose-700">${esc(projectNumber)}</span> to confirm</label>
            <input id="delete-job-confirmation" name="confirmation" required autocomplete="off" spellcheck="false" placeholder="Enter exact project number" class="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm font-mono focus:border-rose-400 focus:ring-2 focus:ring-rose-100 outline-none" />
            <div class="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" id="cancel-delete-job-btn" class="px-4 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" id="confirm-delete-job-btn" disabled class="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 text-white rounded-lg text-sm font-semibold shadow-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-rose-700">
                <i data-lucide="trash-2" class="w-4 h-4"></i> Delete Permanently
              </button>
            </div>
          </form>
        </div>
      `);

      const form = document.getElementById('delete-job-form');
      const input = document.getElementById('delete-job-confirmation');
      const confirmButton = document.getElementById('confirm-delete-job-btn');
      document.getElementById('close-modal-btn').onclick = closeModal;
      document.getElementById('cancel-delete-job-btn').onclick = closeModal;
      input.oninput = () => { confirmButton.disabled = input.value.trim() !== projectNumber; };
      input.focus();
      form.onsubmit = async event => {
        event.preventDefault();
        if (input.value.trim() !== projectNumber || confirmButton.disabled) return;
        confirmButton.disabled = true;
        confirmButton.innerHTML = '<span class="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"></span> Deleting…';
        try {
          const data = await apiRequest(`/api/jobs/${encodeURIComponent(job.id)}`, {
            method: 'DELETE',
            body: JSON.stringify({ confirmation: input.value.trim() })
          });
          applyServerState(data.state, true);
          state.selectedJobId = null;
          state.jobViewMode = 'list';
          state.showArchivedJobs = false;
          closeModal();
          render();
          showToast(`Permanently deleted ${data.deletedProjectNumber}. Activity history was retained.`);
        } catch (error) {
          confirmButton.disabled = false;
          confirmButton.innerHTML = '<i data-lucide="trash-2" class="w-4 h-4"></i> Delete Permanently';
          if (window.lucide) lucide.createIcons({ nodes: [confirmButton] });
          showToast(error.message, 'error');
        }
      };
    }

    function openEditJobModal(job) {
      const current = getCurrentUser();
      if (!current || !['Admin', 'Moderator'].includes(current.role)) return showToast('Only Admin or Moderator can edit job details.', 'error');
      openModal(`
        <div class="bg-white rounded-xl shadow-xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
          <h3 class="text-lg font-bold text-slate-900 mb-1">Edit Job Details</h3>
          <p class="text-xs text-slate-500 mb-4">Update project metadata. Existing task history and task hierarchy will be preserved.</p>
          <form id="edit-job-form" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${[['state','State'],['cityName','City Name'],['projectNumber','Project Number'],['hubId','HUB ID'],['infiniumId','Infinium ID'],['clliCode','CLLI Code']].map(([key,label]) => `<div><label class="block text-xs font-semibold text-slate-600 mb-1">${label} *</label><input name="${key}" required value="${esc(job[key])}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>`).join('')}
            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Received Date *</label><input name="receivedDate" type="date" required value="${esc(job.receivedDate)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Due Date *</label><input name="dueDate" type="date" required value="${esc(job.dueDate)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Job Priority</label><select name="priority" required class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">${JOB_PRIORITIES.map(value => `<option value="${value}" ${value === (job.priority || 'Normal') ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Input Data Path *</label><input name="inputDataPath" required value="${esc(job.inputDataPath)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" /></div>
            <div class="sm:col-span-2"><label class="block text-xs font-semibold text-slate-600 mb-1">Output File Path</label><input name="outputFilePath" value="${esc(job.outputFilePath)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" /></div>
            <div class="sm:col-span-2 flex justify-end gap-2 pt-2"><button type="button" id="cancel-edit-job" class="px-4 py-2 border border-slate-300 rounded-lg text-sm">Cancel</button><button type="submit" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold">Save Job Details</button></div>
          </form>
        </div>`);
      document.getElementById('cancel-edit-job').onclick = closeModal;
      document.getElementById('edit-job-form').onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const before = { ...job };
        const previousProject = job.projectNumber;
        const nextProject = String(fd.get('projectNumber') || '').trim();
        if (state.jobs.some(other => other.id !== job.id && other.projectNumber.toLowerCase() === nextProject.toLowerCase())) return showToast('That project number is already in use.', 'error');
        for (const key of ['state', 'cityName', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath', 'outputFilePath']) job[key] = String(fd.get(key) || '').trim();
        job.projectNumber = nextProject;
        const nextPriority = String(fd.get('priority') || 'Normal');
        if (!JOB_PRIORITIES.includes(nextPriority)) return showToast('Select a valid job priority.', 'error');
        const previousPriority = before.priority || 'Normal';
        job.priority = nextPriority;
        const metadataKeys = ['state', 'cityName', 'projectNumber', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath'];
        if (metadataKeys.some(key => before[key] !== job[key])) logActivity('Job Details Updated', job.projectNumber, 'Job', previousProject, nextProject, job.inputDataPath, 'Job metadata edited');
        if (previousPriority !== nextPriority) logActivity('Job Priority Updated', job.projectNumber, 'Job Level', previousPriority, nextPriority, '', 'Job priority changed');
        if (before.outputFilePath !== job.outputFilePath) logActivity('Job Output Path Updated', job.projectNumber, 'Job Level', job.status, job.status, job.outputFilePath, 'Output path edited');
        await saveState();
        closeModal();
        render();
        showToast(`Updated ${job.projectNumber}.`);
      };
    }

    async function clearTaskNote(jobId, taskId) {
      const job = state.jobs.find(item => item.id === jobId);
      const task = job && job.tasks.find(item => item.id === taskId);
      const user = getCurrentUser();
      if (!job || !task || !String(task.note || '').trim()) return;
      const isManager = user.role === 'Admin' || user.role === 'Moderator';
      if (!isManager && (task.assignedTo !== user.id || task.locked)) {
        showToast('Only the assigned employee or a manager can clear this note.', 'error');
        return;
      }
      const previousNote = String(task.note);
      openModal(`
        <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
          <div class="flex items-start gap-3 mb-3">
            <div class="w-10 h-10 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center"><i data-lucide="eraser" class="w-5 h-5"></i></div>
            <div><h3 class="text-lg font-bold text-slate-900">Clear task note?</h3><p class="text-xs text-slate-500 mt-1">${esc(job.projectNumber)} · ${esc(task.name)}</p></div>
          </div>
          <div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 whitespace-pre-wrap break-words">${esc(previousNote)}</div>
          <p class="text-xs text-slate-500 mt-3">The note will be removed from the current task view. Its previous text will remain in the append-only Activity Log.</p>
          <div class="flex justify-end gap-2 mt-4">
            <button type="button" id="cancel-clear-task-note" class="px-4 py-2 border border-slate-300 rounded-lg text-sm">Cancel</button>
            <button type="button" id="confirm-clear-task-note" class="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-sm font-semibold">Clear Note</button>
          </div>
        </div>`);
      document.getElementById('cancel-clear-task-note').onclick = closeModal;
      document.getElementById('confirm-clear-task-note').onclick = async event => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = 'Clearing…';
        task.note = '';
        task.updatedBy = user.name;
        task.updatedAt = new Date().toISOString();
        logActivity('Task Note Cleared', job.projectNumber, task.name, task.status, task.status, task.filePath, previousNote);
        const saved = await saveState();
        if (!saved) { closeModal(); return; }
        closeModal();
        refreshAfterTaskMutation(jobId, taskId);
        showToast(`Note cleared for "${task.name}". Previous text remains in Activity Log.`, 'success');
      };
    }

    async function handleTaskStatusChange(jobId, taskId, newStatus) {
      const job = state.jobs.find(j => j.id === jobId);
      const task = job && job.tasks.find(t => t.id === taskId);
      if (!job || !task) return;
      const u = getCurrentUser();

      if (task.locked && u.role === 'User') {
        showToast('Completed tasks are locked. Ask a Moderator or Admin to revert.', 'error');
        syncTaskRowUI(jobId, taskId);
        return;
      }

      const oldStatus = task.status;
      if (oldStatus === newStatus) return;
      if (newStatus === 'Completed') { const blocked = (task.dependsOn || []).map(id => job.tasks.find(item => item.id === id)).filter(item => item && item.status !== 'Completed'); if (blocked.length) { showToast(`Complete prerequisites first: ${blocked.map(item => item.name).join(', ')}`, 'error'); syncTaskRowUI(jobId, taskId); return; } }

      if (['Have Doubt', 'Need Query Raise'].includes(oldStatus) && !['Have Doubt', 'Need Query Raise'].includes(newStatus)) {
        openModal(`
          <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h3 class="text-lg font-bold text-slate-900 mb-1">Resolve Doubt / Query</h3>
            <p class="text-xs text-slate-500 mb-3">${esc(job.projectNumber)} • ${esc(task.name)}</p>
            <form id="resolve-query-form" class="space-y-3">
              <div><label class="block text-xs font-semibold text-slate-700 mb-1">Resolution / answer *</label><textarea name="resolution" required minlength="5" rows="3" placeholder="Record the answer or action taken..." class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"></textarea></div>
              ${newStatus === 'Completed' ? `<div><label class="block text-xs font-semibold text-slate-700 mb-1">Completed File Path (Optional)</label><input name="filePath" value="${esc(task.filePath)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" /></div>` : ''}
              <div class="flex justify-end gap-2"><button type="button" id="cancel-query-resolution" class="px-4 py-2 border border-slate-300 rounded-lg text-sm">Cancel</button><button type="submit" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold">Resolve & Update</button></div>
            </form>
          </div>`);
        document.getElementById('cancel-query-resolution').onclick = () => { closeModal(); render(); };
        document.getElementById('resolve-query-form').onsubmit = async e => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const resolution = String(fd.get('resolution') || '').trim();
          if (resolution.length < 5) return showToast('Please enter a resolution of at least 5 characters.', 'error');
          if (!task.assignedTo) task.assignedTo = u.id;
          task.status = newStatus;
          task.note = `Resolved: ${resolution}`;
          if (newStatus === 'Completed') task.filePath = String(fd.get('filePath') || '').trim();
          task.updatedBy = u.name;
          task.updatedAt = new Date().toISOString();
          task.locked = newStatus === 'Completed';
          logActivity('Query Resolved', job.projectNumber, task.name, oldStatus, newStatus, task.filePath, resolution);
          if (newStatus === 'Completed') logActivity('Task Completed', job.projectNumber, task.name, oldStatus, 'Completed', task.filePath, 'Query resolved: ' + resolution);
          const saved = await saveState();
          if (!saved) return;
          if (newStatus === 'Completed' && oldStatus !== 'Completed') awardCompanionTaskXp(25, task.name);
          closeModal(); refreshAfterTaskMutation(jobId, taskId); showToast(`Resolved query for "${task.name}"`);
        };
        return;
      }

      if (newStatus === 'Have Doubt' || newStatus === 'Need Query Raise') {
        openModal(`
          <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h3 class="text-lg font-bold text-slate-900 mb-1">${newStatus}</h3>
            <p class="text-xs text-slate-500 mb-3">Task: <span class="font-semibold text-slate-700">${esc(task.name)}</span> (${esc(job.projectNumber)})</p>
            <form id="note-form" class="space-y-3">
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Please explain the doubt or query *</label>
                <textarea name="note" required rows="3" placeholder="Describe the issue, missing data, or question..." class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-500 outline-none"></textarea>
              </div>
              <div class="flex justify-end gap-2">
                <button type="button" id="cancel-note" class="px-4 py-2 border border-slate-300 rounded-lg text-sm">Cancel</button>
                <button type="submit" class="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-semibold">Save Status & Note</button>
              </div>
            </form>
          </div>
        `);
        document.getElementById('cancel-note').onclick = () => { closeModal(); render(); };
        document.getElementById('note-form').onsubmit = async (e) => {
          e.preventDefault();
          const note = new FormData(e.target).get('note').trim();
          if (!task.assignedTo) task.assignedTo = u.id;
          task.status = newStatus;
          task.note = note;
          task.updatedBy = u.name;
          task.updatedAt = new Date().toISOString();
          task.locked = false;
          logActivity('Task Status Updated', job.projectNumber, task.name, oldStatus, newStatus, task.filePath, note);
          const saved = await saveState();
          if (!saved) return;
          closeModal();
          refreshAfterTaskMutation(jobId, taskId);
          showToast(`Marked "${task.name}" as ${newStatus}`);
        };
        return;
      }

      if (newStatus === 'Completed') {
        openModal(`
          <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h3 class="text-lg font-bold text-slate-900 mb-1">Finalize Completed File Path</h3>
            <p class="text-xs text-slate-500 mb-3">Marking <span class="font-semibold text-slate-700">${esc(task.name)}</span> as Completed (will lock for regular users).</p>
            <form id="complete-form" class="space-y-3">
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Task Completed File Path (Optional)</label>
                <input name="filePath" value="${esc(task.filePath)}" placeholder="\\\\NAS01\\Projects\\...\\file.dwg or URL" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" />
              </div>
              <div class="flex justify-end gap-2">
                <button type="button" id="cancel-complete" class="px-4 py-2 border border-slate-300 rounded-lg text-sm">Cancel</button>
                <button type="submit" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold">Complete Task</button>
              </div>
            </form>
          </div>
        `);
        document.getElementById('cancel-complete').onclick = () => { closeModal(); render(); };
        document.getElementById('complete-form').onsubmit = async (e) => {
          e.preventDefault();
          const fp = new FormData(e.target).get('filePath').trim();
          if (!task.assignedTo) task.assignedTo = u.id;
          task.status = 'Completed';
          task.filePath = fp;
          task.updatedBy = u.name;
          task.updatedAt = new Date().toISOString();
          task.locked = true;
          logActivity('Task Completed', job.projectNumber, task.name, oldStatus, 'Completed', fp, '');
          const saved = await saveState();
          if (!saved) return;
          if (oldStatus !== 'Completed') awardCompanionTaskXp(25, task.name);
          closeModal();
          refreshAfterTaskMutation(jobId, taskId);
          showToast(`Completed "${task.name}"`);
        };
        return;
      }

      if (!task.assignedTo) task.assignedTo = u.id;
      task.status = newStatus;
      task.updatedBy = u.name;
      task.updatedAt = new Date().toISOString();
      task.locked = false;
      logActivity('Task Status Updated', job.projectNumber, task.name, oldStatus, newStatus, task.filePath, '');
      const saved = await saveState();
      if (!saved) return;
      refreshAfterTaskMutation(jobId, taskId);
      showToast(`Updated "${task.name}" → ${newStatus}`);
    }

    function revertCompletedTask(jobId, taskId) {
      const u = getCurrentUser();
      if (u.role !== 'Admin' && u.role !== 'Moderator') {
        showToast('Only Admin or Moderator can revert completed tasks', 'error');
        return;
      }
      const job = state.jobs.find(j => j.id === jobId);
      const task = job && job.tasks.find(t => t.id === taskId);
      if (!job || !task) return;

      openModal(`
        <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
          <h3 class="text-lg font-bold text-slate-900 mb-1">Revert / Reopen Completed Task</h3>
          <p class="text-xs text-slate-500 mb-3">Task: <span class="font-semibold">${esc(task.name)}</span></p>
          <form id="revert-form" class="space-y-3">
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Reopen As</label>
              <select name="targetStatus" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                <option value="In Progress">In Progress</option>
                <option value="Not Started">Not Started</option>
                <option value="QC Required">QC Required</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Reason for Reverting *</label>
              <input name="reason" required placeholder="e.g. QC found missing callout" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div class="flex justify-end gap-2">
              <button type="button" id="cancel-rev" class="px-4 py-2 border border-slate-300 rounded-lg text-sm">Cancel</button>
              <button type="submit" class="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-sm font-semibold">Revert & Unlock</button>
            </div>
          </form>
        </div>
      `);
      document.getElementById('cancel-rev').onclick = closeModal;
      document.getElementById('revert-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const targetStatus = fd.get('targetStatus');
        const reason = fd.get('reason').trim();
        const old = task.status;
        task.status = targetStatus;
        task.locked = false;
        task.note = reason;
        task.updatedBy = u.name;
        task.updatedAt = new Date().toISOString();
        logActivity('Task Reverted', job.projectNumber, task.name, old, targetStatus, task.filePath, `Reverted by ${u.name}: ${reason}`);
        const saved = await saveState();
        if (!saved) return;
        closeModal();
        refreshAfterTaskMutation(jobId, taskId);
        showToast(`Reverted "${task.name}" to ${targetStatus}`);
      };
    }

    async function updateTaskFilePath(jobId, taskId, newPath) {
      const job = state.jobs.find(j => j.id === jobId);
      const task = job && job.tasks.find(t => t.id === taskId);
      if (!job || !task) return;
      const u = getCurrentUser();
      const trimmed = newPath.trim();
      if (trimmed === task.filePath) return;
      task.filePath = trimmed;
      task.updatedBy = u.name;
      task.updatedAt = new Date().toISOString();
      logActivity('Task File Path Updated', job.projectNumber, task.name, task.status, task.status, trimmed, '');
      const saved = await saveState();
      if (!saved) return;
      refreshAfterTaskMutation(jobId, taskId);
      showToast('Task file path saved');
    }

    async function updateJobFilePath(jobId, newPath) {
      const job = state.jobs.find(j => j.id === jobId);
      if (!job) return;
      const trimmed = String(newPath || '').trim();
      if (trimmed.length > 4000) { showToast('Output path must be 4,000 characters or fewer.', 'error'); return; }
      if (trimmed === job.outputFilePath) { showToast('Output path is already up to date.'); return; }
      job.outputFilePath = trimmed;
      logActivity('Job Output Path Updated', job.projectNumber, 'Job Level', job.status, job.status, trimmed, 'Updated by ' + getCurrentUser().name);
      const saved = await saveState();
      if (!saved) return;
      render();
      showToast('Shared job output path saved for all users');
    }

    async function updateJobStatus(jobId, newStatus) {
      const current = getCurrentUser();
      if (!current || !['Admin', 'Moderator'].includes(current.role)) { showToast('Only Admin or Moderator can change job status.', 'error'); render(); return; }
      const job = state.jobs.find(j => j.id === jobId);
      if (!job || job.status === newStatus) return;
      const old = job.status;
      job.status = newStatus;
      logActivity('Job Status Updated', job.projectNumber, 'Job Level', old, newStatus, job.outputFilePath, '');
      const saved = await saveState();
      if (!saved) return;
      if (state.activeTab === 'dashboard') {
        updateDashboardKpis();
        initDashboardCharts({ animate: false });
      } else render();
      showToast(`Job ${job.projectNumber} → ${jobStatusDisplayLabel(newStatus)}`);
    }

    async function updateJobPriority(jobId, newPriority) {
      const current = getCurrentUser();
      if (!current || !['Admin', 'Moderator'].includes(current.role)) { showToast('Only Admin or Moderator can change job priority.', 'error'); render(); return; }
      if (!JOB_PRIORITIES.includes(newPriority)) { showToast('Select a valid job priority.', 'error'); render(); return; }
      const job = state.jobs.find(item => item.id === jobId);
      if (!job) return;
      const oldPriority = job.priority || 'Normal';
      if (oldPriority === newPriority) return;
      job.priority = newPriority;
      logActivity('Job Priority Updated', job.projectNumber, 'Job Level', oldPriority, newPriority, '', 'Job priority changed');
      const saved = await saveState();
      if (!saved) return;
      render();
      showToast(`Job ${job.projectNumber} priority → ${newPriority}`, 'success');
    }

    function getOpenPunch(userId) {
      return state.attendanceLogs.find(a => a.userId === userId && !a.punchOut);
    }

    function togglePunch() {
      const u = getCurrentUser();
      const open = getOpenPunch(u.id);
      const shiftCfg = SHIFTS[u.shift] || SHIFTS.General;
      if (!open) {
        state.attendanceLogs.unshift({
          id: 'att-' + Date.now(),
          userId: u.id,
          userName: u.name,
          shift: u.shift,
          date: isoDaysOffset(0),
          punchIn: new Date().toISOString(),
          punchOut: null,
          workedHours: 0,
          scheduledHours: shiftCfg.hours,
          overtimeHours: 0
        });
        logActivity('Punch In', 'Attendance', `${u.shift} Shift`, '—', 'Punched In', '', '');
        saveState();
        render();
        showToast(`Punched In (${u.shift} Shift — ${shiftCfg.hours}h scheduled)`);
        notifyCompanionAfterPunchIn(u);
      } else {
        const now = new Date();
        const inTime = new Date(open.punchIn);
        const diffHours = Math.max(0, (now - inTime) / 3600000);
        const ot = open.overtimeStartedAt ? Math.max(0, (now - new Date(open.overtimeStartedAt)) / 3600000) : Math.max(0, diffHours - open.scheduledHours);
        open.punchOut = now.toISOString();
        open.workedHours = Number(diffHours.toFixed(2));
        open.overtimeHours = Number(ot.toFixed(2));
        logActivity('Punch Out', 'Attendance', `${open.shift} Shift`, 'Punched In', 'Punched Out', '', `Worked: ${open.workedHours}h, OT: ${open.overtimeHours}h`);
        saveState();
        render();
        showToast(`Punched Out — Worked ${open.workedHours}h (OT: ${open.overtimeHours}h)`);
      }
    }

    function reminderStorageKey(userId, recordId, kind) { return `fiberops-shift-reminder:${userId}:${recordId || isoDaysOffset(0)}:${kind}`; }
    function localDateAtTime(dateKey, time) { const [year, month, day] = dateKey.split('-').map(Number); const [hour, minute] = time.split(':').map(Number); return new Date(year, month - 1, day, hour, minute, 0, 0); }
    function shiftWindowForDate(dateKey, shiftName) {
      const cfg = SHIFTS[shiftName] || SHIFTS.General; const start = localDateAtTime(dateKey, cfg.start); let end = localDateAtTime(dateKey, cfg.end);
      if (end <= start) end = new Date(end.getTime() + 86400000);
      return { start, end, cfg };
    }
    function checkShiftReminders() {
      const user = getCurrentUser(); if (!user || !currentSessionUser || shiftReminderModalOpen || document.hidden) return;
      const now = new Date(); const today = isoDaysOffset(0); const cfg = SHIFTS[user.shift] || SHIFTS.General;
      const open = getOpenPunch(user.id);
      if (!open) {
        const window = shiftWindowForDate(today, user.shift); const key = reminderStorageKey(user.id, today, 'punch-in');
        const alreadyPunchedToday = (state.attendanceLogs || []).some(entry => entry.userId === user.id && entry.date === today && entry.shift === user.shift);
        let already = false; try { already = localStorage.getItem(key) === 'shown'; } catch (_) {}
        if (!alreadyPunchedToday && !already && now >= window.start && now < window.end) {
          try { localStorage.setItem(key, 'shown'); } catch (_) {}
          shiftReminderModalOpen = true; activeShiftReminderType = 'punch-in'; activeShiftReminderKey = key;
          openModal(`<section class="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5" role="dialog" aria-modal="true"><div class="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl">◷</div><h3 class="text-lg font-bold text-slate-900 mt-3">Your ${esc(user.shift || 'General')} shift has started</h3><p class="text-sm text-slate-600 mt-1">Please Punch In to record your attendance.</p><div class="flex justify-end gap-2 mt-5"><button type="button" id="shift-reminder-dismiss" class="px-4 py-2 rounded-lg border text-sm">Dismiss</button><button type="button" id="shift-reminder-punch-in" class="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">Punch In</button></div></section>`);
          document.getElementById('shift-reminder-dismiss').onclick = () => { shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = ''; closeModal(); };
          document.getElementById('shift-reminder-punch-in').onclick = () => { shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = ''; closeModal(); togglePunch(); };
        }
        return;
      }
      const window = shiftWindowForDate(open.date || today, open.shift || user.shift);
      const reminderKey = reminderStorageKey(user.id, open.id, 'punch-out');
      let reminder = {}; try { reminder = JSON.parse(localStorage.getItem(reminderKey) || '{}'); } catch (_) {}
      if (now < window.end || open.overtimeStartedAt || reminder.extended || reminder.dismissed) return;
      if (reminder.snoozeUntil && now.getTime() < Number(reminder.snoozeUntil)) return;
      shiftReminderModalOpen = true; activeShiftReminderType = 'punch-out'; activeShiftReminderKey = reminderKey;
      reminder.shownAt = now.toISOString(); reminder.snoozeUntil = null;
      try { localStorage.setItem(reminderKey, JSON.stringify(reminder)); } catch (_) {}
      const scheduledEndLabel = window.end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      openModal(`<section class="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5" role="dialog" aria-modal="true"><div class="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center text-xl">⏰</div><h3 class="text-lg font-bold text-slate-900 mt-3">Your shift has ended</h3><p class="text-sm text-slate-600 mt-1">Your ${esc(open.shift)} shift ended at ${esc(scheduledEndLabel)}. Punch Out now, snooze this reminder for 5 minutes, or explicitly extend your shift to record overtime.</p><div class="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-5"><button type="button" id="shift-reminder-snooze" class="px-3 py-2 rounded-lg border text-xs font-semibold">Snooze 5 min</button><button type="button" id="shift-reminder-extend" class="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">Extend Shift (OT)</button><button type="button" id="shift-reminder-punch-out" class="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold">Punch Out</button></div></section>`);
      document.getElementById('shift-reminder-snooze').onclick = async () => {
        reminder.snoozeUntil = Date.now() + 5 * 60 * 1000;
        try { localStorage.setItem(reminderKey, JSON.stringify(reminder)); } catch (_) {}
        try { await apiRequest('/api/my/shift-reminders/snooze', { method: 'POST', body: JSON.stringify({ attendanceId: open.id }) }); }
        catch (error) { showToast(error.message || 'The server could not save the reminder snooze.', 'warn'); }
        shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = ''; closeModal(); showToast('Shift reminder snoozed for 5 minutes.', 'info');
      };
      document.getElementById('shift-reminder-extend').onclick = async () => {
        const latest = getOpenPunch(user.id); if (!latest) { shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = ''; return closeModal(); }
        latest.overtimeStartedAt = window.end.toISOString(); latest.overtimeExtensionAcknowledgedAt = new Date().toISOString();
        logActivity('Shift Extended for Overtime', 'Attendance', `${latest.shift} Shift`, 'Scheduled Shift End', 'Overtime Started', '', `Employee explicitly extended shift at ${new Date().toISOString()}.`);
        const saved = await saveState();
        shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = '';
        if (saved) { reminder.extended = true; try { localStorage.setItem(reminderKey, JSON.stringify(reminder)); } catch (_) {} closeModal(); render(); showToast('Shift extension recorded. Additional time will be logged as overtime.'); }
      };
      document.getElementById('shift-reminder-punch-out').onclick = () => { shiftReminderModalOpen = false; activeShiftReminderType = ''; activeShiftReminderKey = ''; closeModal(); togglePunch(); };
    }
    function startShiftReminderMonitor() {
      if (shiftReminderInterval) clearInterval(shiftReminderInterval);
      checkShiftReminders();
      shiftReminderInterval = setInterval(checkShiftReminders, 30000);
    }

    function notificationCount() { return (state.notifications || []).filter(item => !item.readAt).length; }
    async function markNotificationsRead(ids = [], all = false) {
      try { const result = await apiRequest('/api/my/notifications/read', { method: 'POST', body: JSON.stringify({ ids, all }) }); if (result.state) applyServerState(result.state, true); return true; }
      catch (error) { showToast(error.message || 'Could not update notifications.', 'error'); return false; }
    }
    async function acknowledgeNotification(ids) {
      try {
        const result = await apiRequest('/api/my/notifications/ack', { method: 'POST', body: JSON.stringify({ ids }) });
        if (result.state) applyServerState(result.state, true);
        return Number(result.acknowledged || 0);
      } catch (error) {
        showToast(error.message || 'Could not acknowledge the reminder.', 'error');
        return 0;
      }
    }
    let activeNotificationFilter = 'all';
    function openNotificationCenter(filter = activeNotificationFilter) {
      const validFilters = new Set(['all', 'unread', 'reminders', 'mentions']);
      activeNotificationFilter = validFilters.has(filter) ? filter : 'all';
      const allNotifications = [...(state.notifications || [])].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
      const unreadNotifications = allNotifications.filter(item => !item.readAt);
      const reminderNotifications = allNotifications.filter(item => item.type === 'smart-reminder' || item.type === 'shift-reminder' || item.category === 'escalation' || Number(item.escalationLevel || 0) > 0);
      const mentionNotifications = allNotifications.filter(item => item.type === 'mention');
      const notifications = activeNotificationFilter === 'unread'
        ? unreadNotifications
        : activeNotificationFilter === 'reminders'
          ? reminderNotifications
          : activeNotificationFilter === 'mentions'
            ? mentionNotifications
            : allNotifications;
      const filterTabs = [
        ['all', 'All', allNotifications.length],
        ['unread', 'Unread', unreadNotifications.length],
        ['reminders', 'Reminders & Escalations', reminderNotifications.length],
        ['mentions', 'Mentions', mentionNotifications.length]
      ];
      const emptyLabel = activeNotificationFilter === 'unread'
        ? 'All caught up — no unread notifications'
        : activeNotificationFilter === 'reminders'
          ? 'No automatic reminders or escalations right now'
          : activeNotificationFilter === 'mentions'
            ? 'No @mentions yet'
            : 'No notifications yet';
      const historyMarkup = item => {
        const history = Array.isArray(item.history) ? item.history : [];
        if (!history.length) return '';
        return `<details class="mt-2 text-[10px] text-slate-500"><summary class="cursor-pointer font-semibold hover:text-blue-700">Acknowledgement & escalation history (${history.length})</summary><ol class="mt-2 ml-4 list-decimal space-y-1">${history.map(entry=>`<li><span class="font-semibold">${esc(String(entry.action||'event').replace(/-/g,' '))}</span> · ${esc(entry.at ? formatDT(entry.at) : '')}${entry.actor ? ` · ${esc(entry.actor)}` : ''}${entry.note ? `<p class="mt-0.5">${esc(entry.note)}</p>` : ''}</li>`).join('')}</ol></details>`;
      };
      openModal(`<section class="w-full max-w-2xl max-h-[88vh] overflow-hidden bg-white rounded-2xl shadow-2xl border border-slate-200"><header class="p-5 pb-3 border-b border-slate-200 space-y-3"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider text-blue-600 font-bold">Personal inbox</p><h3 class="text-lg font-bold text-slate-900">Notification Centre</h3><p class="text-xs text-slate-500 mt-1">Assignments, mentions, automatic reminders and their acknowledgement / escalation history.</p></div><div class="flex items-center gap-2 shrink-0"><button type="button" id="notifications-mark-all" ${unreadNotifications.length === 0 ? 'disabled' : ''} class="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed">Mark all read</button><button type="button" id="notifications-close" class="w-8 h-8 rounded-lg hover:bg-slate-100 text-xl text-slate-400 flex items-center justify-center" aria-label="Close">×</button></div></div><div class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label="Filter notifications">${filterTabs.map(([id, label, count]) => `<button type="button" role="tab" aria-selected="${activeNotificationFilter === id ? 'true' : 'false'}" data-notification-filter="${id}" class="px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition border ${activeNotificationFilter === id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}">${esc(label)} <span class="tabular-nums opacity-80 ml-0.5">(${count})</span></button>`).join('')}</div></header><div class="max-h-[64vh] overflow-y-auto custom-scroll divide-y divide-slate-100">${notifications.length ? notifications.map(item=>{
        const smart = item.type === 'smart-reminder';
        const shiftReminder = item.type === 'shift-reminder';
        const icon = item.type === 'mention' ? 'at-sign' : shiftReminder ? 'clock' : smart ? 'bell-ring' : 'list-checks';
        const iconStyle = item.type === 'mention' ? 'bg-violet-100 text-violet-700' : shiftReminder ? 'bg-emerald-100 text-emerald-800' : smart ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-700';
        const acknowledged = Boolean(item.acknowledgedAt);
        const resolved = Boolean(item.resolvedAt);
        const escalationLabel = item.category === 'escalation' || Number(item.escalationLevel || 0) > 0 ? '<span class="inline-flex px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-bold">Escalated</span>' : '';
        const severityLabel = smart
          ? `<span class="inline-flex px-2 py-0.5 rounded-md ${item.severity==='critical'?'bg-rose-100 text-rose-700':item.severity==='high'?'bg-amber-100 text-amber-800':'bg-blue-100 text-blue-700'} text-[10px] font-bold">${esc(item.severity || 'reminder')}</span>`
          : shiftReminder
            ? `<span class="inline-flex px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">${item.category==='punch-in'?'Punch In':'Punch Out'}</span>`
            : item.category === 'everyone-mention'
              ? '<span class="inline-flex px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-bold">Priority · @Everyone</span>'
              : item.type === 'mention' && item.priority === 'high'
                ? '<span class="inline-flex px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">Priority</span>'
                : '';
        const unreadText = !item.readAt ? '<span class="text-[10px] font-bold text-blue-600 uppercase tracking-wide">Unread</span>' : '';
        const relatedAction = shiftReminder
          ? `<button type="button" data-notification-shift="${esc(item.id)}" class="text-xs text-blue-700 font-semibold hover:underline">Open attendance reminder →</button>`
          : item.helpPostId
            ? `<button type="button" data-notification-help="${esc(item.id)}" data-help-post-id="${esc(item.helpPostId)}" class="text-xs text-blue-700 font-semibold hover:underline">Open Help post →</button>`
          : item.chatChannelId
            ? `<button type="button" data-notification-chat="${esc(item.id)}" data-chat-channel-id="${esc(item.chatChannelId)}" class="text-xs text-blue-700 font-semibold hover:underline">${item.chatChannelId === 'boardroom' ? 'Open BoardRoom →' : 'Open chat →'}</button>`
            : item.jobId ? `<button type="button" data-notification-open="${esc(item.id)}" data-job-id="${esc(item.jobId||'')}" data-task-name="${esc(item.taskName||'')}" class="text-xs text-blue-700 font-semibold hover:underline">Open related task →</button>` : '';
        return `<article class="p-4 flex items-start gap-3 ${item.readAt?'bg-white':'bg-blue-50/50'}"><span class="w-9 h-9 rounded-xl ${iconStyle} flex items-center justify-center shrink-0"><i data-lucide="${icon}" class="w-4 h-4"></i></span><div class="min-w-0 flex-1"><div class="flex flex-wrap items-start justify-between gap-2"><h4 class="text-sm font-bold text-slate-900">${esc(item.title||'Notification')}</h4><div class="flex flex-wrap items-center gap-1.5">${severityLabel}${escalationLabel}${unreadText}</div></div><p class="text-xs text-slate-600 mt-1">${esc(item.message||'')}</p><p class="text-[10px] text-slate-400 mt-1">${esc(item.projectNumber||item.shift||'')} ${item.taskName?`· ${esc(item.taskName)}`:''} · ${esc(item.createdAt ? formatDT(item.createdAt) : '')}</p>${acknowledged?`<p class="mt-2 text-[10px] font-semibold text-emerald-700">Acknowledged ${esc(formatDT(item.acknowledgedAt))}</p>`:''}${resolved?`<p class="mt-2 text-[10px] font-semibold text-slate-500">Resolved ${esc(formatDT(item.resolvedAt))}</p>`:''}${historyMarkup(item)}<div class="flex flex-wrap items-center gap-2 mt-2">${relatedAction}${smart&&!acknowledged&&!resolved?`<button type="button" data-notification-ack="${esc(item.id)}" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700">Acknowledge</button>`:''}</div></div></article>`;
      }).join('') : `<div class="fiber-empty-state m-3"><p class="text-sm font-semibold text-slate-700">${esc(emptyLabel)}</p><p class="text-xs text-slate-500 mt-1">Assignments, mentions and automatic reminders appear here.</p></div>`}</div></section>`);
      document.getElementById('notifications-close').onclick = closeModal;
      document.querySelectorAll('[data-notification-filter]').forEach(button => {
        button.onclick = () => openNotificationCenter(button.dataset.notificationFilter);
      });
      document.getElementById('notifications-mark-all').onclick = async () => { if (await markNotificationsRead([], true)) { closeModal(); render(); showToast('Notifications marked as read.'); } };
      document.querySelectorAll('[data-notification-ack]').forEach(button => button.onclick = async () => {
        const count = await acknowledgeNotification([button.dataset.notificationAck]);
        if (count) { openNotificationCenter(activeNotificationFilter); showToast('Reminder acknowledged. Its history has been saved.'); }
      });
      document.querySelectorAll('[data-notification-help]').forEach(button => button.onclick = async () => {
        const postId = button.dataset.helpPostId || '';
        await markNotificationsRead([button.dataset.notificationHelp]);
        closeModal();
        if (typeof openHelpDrawer === 'function') openHelpDrawer('community', { postId });
      });
      document.querySelectorAll('[data-notification-chat]').forEach(button => button.onclick = async () => {
        const channelId = button.dataset.chatChannelId || CHAT_BOARDROOM_ID;
        await markNotificationsRead([button.dataset.notificationChat]);
        closeModal();
        chatState.widgetOpen = false;
        chatState.activeChannelId = channelId;
        state.activeTab = 'messages';
        persistViewState();
        render({ fromTabSwitch: true });
        void markChatChannelRead(channelId);
      });
      document.querySelectorAll('[data-notification-open]').forEach(button => button.onclick = async () => { await markNotificationsRead([button.dataset.notificationOpen]); closeModal(); const job=state.jobs.find(entry=>entry.id===button.dataset.jobId); if(job){state.activeTab='jobs';state.jobViewMode='detail';state.selectedJobId=job.id;state.searchQuery=button.dataset.taskName||'';state.statusFilter='All';state.categoryFilter='All';state.taskAssigneeFilter='All';render();} else showToast('The related job is no longer available.', 'info'); });
      document.querySelectorAll('[data-notification-shift]').forEach(button => button.onclick = async () => {
        await markNotificationsRead([button.dataset.notificationShift]);
        closeModal();
        shiftReminderModalOpen = false;
        activeShiftReminderType = '';
        activeShiftReminderKey = '';
        checkShiftReminders();
        if (!shiftReminderModalOpen) showToast('Your current attendance does not need another reminder.', 'info');
      });
    }
    let headerSearchActiveIndex = -1;
    let headerSearchItems = [];
    let headerSearchGlobalListenersBound = false;

    function findGlobalSearchResults(rawQuery) {
      const q = String(rawQuery || '').trim().toLowerCase();
      if (!q) return [];
      const found = [];
      for (const job of state.jobs || []) {
        const jobText = [job.projectNumber, job.cityName, job.state, job.hubId, job.clliCode].join(' ').toLowerCase();
        if (jobText.includes(q)) {
          found.push({ type: 'Job', label: job.projectNumber, detail: `${job.cityName}, ${job.state}`, jobId: job.id });
        }
        for (const task of job.tasks || []) {
          if ([task.name, task.category, task.subgroup, task.note, task.dueDate].join(' ').toLowerCase().includes(q)) {
            found.push({ type: 'Task', label: task.name, detail: `${job.projectNumber} · ${job.cityName}`, jobId: job.id, taskName: task.name });
          }
        }
      }
      for (const guideline of state.guidelines || []) {
        if (Object.values(guideline).join(' ').toLowerCase().includes(q)) {
          found.push({ type: 'Guideline', label: guideline.market || 'Guideline', detail: `${guideline.county || ''}, ${guideline.state || ''}`, guidelineId: guideline.id });
        }
      }
      return found.slice(0, 60);
    }

    function navigateToGlobalSearchResult(item) {
      if (!item) return;
      closeInlineHeaderSearch({ clear: true });
      if (item.guidelineId) { openGuidelineDetail(item.guidelineId); return; }
      const job = (state.jobs || []).find(entry => entry.id === item.jobId);
      if (job) {
        state.activeTab = 'jobs';
        state.jobViewMode = 'detail';
        state.selectedJobId = job.id;
        state.searchQuery = item.taskName || '';
        state.statusFilter = 'All';
        state.categoryFilter = 'All';
        persistViewState();
        render();
      }
    }

    function renderInlineHeaderSearchResults() {
      const input = document.getElementById('header-inline-search-input');
      const dropdown = document.getElementById('header-inline-search-results');
      const clearBtn = document.getElementById('header-inline-search-clear');
      if (!input || !dropdown) return;
      const raw = input.value || '';
      const q = raw.trim();
      if (clearBtn) clearBtn.classList.toggle('hidden', !q);
      if (!q) {
        headerSearchItems = [];
        headerSearchActiveIndex = -1;
        dropdown.innerHTML = `<div class="fiber-header-search-empty"><p class="text-xs font-semibold text-slate-600">Type a project #, task name, city or guideline</p><p class="text-[11px] text-slate-400 mt-1">Press <kbd>Ctrl+K</kbd> anytime for popup search · <kbd>Esc</kbd> to collapse</p></div>`;
        return;
      }
      headerSearchItems = findGlobalSearchResults(q);
      headerSearchActiveIndex = headerSearchItems.length ? 0 : -1;
      if (!headerSearchItems.length) {
        dropdown.innerHTML = `<div class="fiber-header-search-empty"><p class="text-xs font-semibold text-slate-600">No matching jobs, tasks or guidelines found.</p></div>`;
        return;
      }
      dropdown.innerHTML = `<div class="fiber-header-search-summary"><span>${headerSearchItems.length}${headerSearchItems.length === 60 ? '+' : ''} match${headerSearchItems.length === 1 ? '' : 'es'}</span><span>↑↓ navigate · Enter open</span></div>`
        + headerSearchItems.map((item, index) => `
          <button type="button" data-inline-search-result="${index}" role="option" aria-selected="${index === headerSearchActiveIndex ? 'true' : 'false'}" class="fiber-header-search-item ${index === headerSearchActiveIndex ? 'is-active' : ''}">
            <span class="fiber-header-search-badge is-${item.type.toLowerCase()}">${item.type === 'Task' ? 'TSK' : item.type === 'Job' ? 'JOB' : 'GUIDE'}</span>
            <span class="min-w-0 flex-1 text-left">
              <strong class="block text-xs font-bold text-slate-900 truncate">${esc(item.label)}</strong>
              <span class="block text-[11px] text-slate-500 truncate">${esc(item.detail)} · ${item.type}</span>
            </span>
          </button>`).join('');
      dropdown.querySelectorAll('[data-inline-search-result]').forEach(btn => {
        btn.onclick = () => {
          const item = headerSearchItems[Number(btn.dataset.inlineSearchResult)];
          navigateToGlobalSearchResult(item);
        };
      });
    }

    function updateInlineHeaderSearchHighlight() {
      const dropdown = document.getElementById('header-inline-search-results');
      if (!dropdown) return;
      const items = [...dropdown.querySelectorAll('[data-inline-search-result]')];
      items.forEach((el, idx) => {
        const active = idx === headerSearchActiveIndex;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-selected', String(active));
        if (active) el.scrollIntoView({ block: 'nearest' });
      });
    }

    function closeInlineHeaderSearch(options = {}) {
      const topbar = document.querySelector('#app > .fiber-app-header > .fiber-topbar-inner');
      const slot = document.getElementById('fiber-header-search-slot');
      const trigger = document.getElementById('global-search-btn');
      const box = document.getElementById('header-inline-search-box');
      const input = document.getElementById('header-inline-search-input');
      const dropdown = document.getElementById('header-inline-search-results');
      topbar?.classList.remove('is-search-expanded');
      slot?.classList.remove('is-search-expanded');
      trigger?.classList.remove('hidden');
      box?.classList.add('hidden');
      box?.setAttribute('aria-expanded', 'false');
      dropdown?.classList.add('hidden');
      headerSearchActiveIndex = -1;
      if (options.clear && input) {
        input.value = '';
        headerSearchItems = [];
      }
    }

    function openInlineHeaderSearch() {
      if (window.innerWidth <= 900) {
        openGlobalSearch();
        return;
      }
      const topbar = document.querySelector('#app > .fiber-app-header > .fiber-topbar-inner');
      const slot = document.getElementById('fiber-header-search-slot');
      const trigger = document.getElementById('global-search-btn');
      const box = document.getElementById('header-inline-search-box');
      const input = document.getElementById('header-inline-search-input');
      const dropdown = document.getElementById('header-inline-search-results');
      if (!slot || !box || !input || !dropdown) {
        openGlobalSearch();
        return;
      }
      closeFiberQuickLinks();
      topbar?.classList.add('is-search-expanded');
      slot.classList.add('is-search-expanded');
      trigger?.classList.add('hidden');
      box.classList.remove('hidden');
      box.setAttribute('aria-expanded', 'true');
      dropdown.classList.remove('hidden');
      renderInlineHeaderSearchResults();
      requestAnimationFrame(() => {
        input.focus();
        input.select?.();
      });
    }

    function handleHeaderSearchTrigger() {
      if (window.innerWidth > 900) openInlineHeaderSearch();
      else openGlobalSearch();
    }

    function bindInlineHeaderSearchEvents() {
      const input = document.getElementById('header-inline-search-input');
      const clearBtn = document.getElementById('header-inline-search-clear');
      const closeBtn = document.getElementById('header-inline-search-close');
      if (input && !input.dataset.searchBound) {
        input.dataset.searchBound = 'true';
        input.addEventListener('input', renderInlineHeaderSearchResults);
        input.addEventListener('keydown', event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeInlineHeaderSearch();
            document.getElementById('global-search-btn')?.focus();
            return;
          }
          if (!headerSearchItems.length) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            headerSearchActiveIndex = (headerSearchActiveIndex + 1) % headerSearchItems.length;
            updateInlineHeaderSearchHighlight();
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            headerSearchActiveIndex = (headerSearchActiveIndex - 1 + headerSearchItems.length) % headerSearchItems.length;
            updateInlineHeaderSearchHighlight();
          } else if (event.key === 'Enter') {
            const targetItem = headerSearchItems[headerSearchActiveIndex >= 0 ? headerSearchActiveIndex : 0];
            if (targetItem) {
              event.preventDefault();
              navigateToGlobalSearchResult(targetItem);
            }
          }
        });
      }
      if (clearBtn && !clearBtn.dataset.searchBound) {
        clearBtn.dataset.searchBound = 'true';
        clearBtn.addEventListener('click', () => {
          if (input) {
            input.value = '';
            input.focus();
          }
          renderInlineHeaderSearchResults();
        });
      }
      if (closeBtn && !closeBtn.dataset.searchBound) {
        closeBtn.dataset.searchBound = 'true';
        closeBtn.addEventListener('click', () => closeInlineHeaderSearch());
      }
      if (!headerSearchGlobalListenersBound) {
        headerSearchGlobalListenersBound = true;
        document.addEventListener('click', event => {
          const slot = document.getElementById('fiber-header-search-slot');
          if (!slot || !slot.classList.contains('is-search-expanded')) return;
          if (!event.target?.closest?.('#fiber-header-search-slot')) {
            closeInlineHeaderSearch();
          }
        });
        window.addEventListener('resize', () => {
          if (window.innerWidth <= 900) closeInlineHeaderSearch();
        });
      }
    }

    function openGlobalSearch() {
      closeInlineHeaderSearch();
      openModal(`<section class="w-full max-w-2xl max-h-[86vh] overflow-hidden bg-white rounded-2xl shadow-2xl border border-slate-200"><header class="p-4 border-b"><div class="flex items-center justify-between"><h3 class="font-bold text-slate-900">Search FiberOps</h3><button type="button" id="global-search-close" class="text-xl text-slate-400" aria-label="Close">×</button></div><input id="global-search-input" autofocus autocomplete="off" placeholder="Search project number, task, city or guideline…" class="mt-3 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" /></header><div id="global-search-results" class="max-h-[65vh] overflow-y-auto p-3"><p class="text-xs text-slate-500 p-3">Start typing to search your workspace.</p></div><p class="px-4 py-2 border-t text-[10px] text-slate-400">Tip: press Ctrl+K to open search and Esc to close</p></section>`);
      const input=document.getElementById('global-search-input'); const results=document.getElementById('global-search-results'); document.getElementById('global-search-close').onclick=closeModal;
      const draw=()=>{const q=input.value.trim().toLowerCase(); if(!q){results.innerHTML='<p class="text-xs text-slate-500 p-3">Start typing to search your workspace.</p>';return;}
        const limited=findGlobalSearchResults(q);results.innerHTML=limited.length?limited.map((item,index)=>`<button type="button" data-global-result="${index}" class="w-full text-left p-3 rounded-xl hover:bg-blue-50 flex items-center gap-3"><span class="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-600">${item.type==='Task'?'TSK':item.type==='Job'?'JOB':'GUIDE'}</span><span class="min-w-0"><strong class="block text-sm text-slate-900">${esc(item.label)}</strong><span class="block text-xs text-slate-500">${esc(item.detail)} · ${item.type}</span></span></button>`).join(''):'<p class="text-xs text-slate-500 p-6 text-center">No matching jobs, tasks or guidelines found.</p>';
        results.querySelectorAll('[data-global-result]').forEach(button=>button.onclick=()=>{const item=limited[Number(button.dataset.globalResult)];closeModal();navigateToGlobalSearchResult(item);});
      };
      input.oninput=draw; input.focus();
    }
    function riskForJob(job, today = isoDaysOffset(0)) {
      if (!job || job.status === 'Delivered' || !job.dueDate) return 'None';
      const left = Math.round((Date.parse(`${job.dueDate}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86400000);
      if (left < 0) return 'Overdue';
      const tasks = job.tasks || []; const done = tasks.filter(task=>task.status==='Completed').length; const pct=tasks.length?done/tasks.length*100:0;
      if (left <= 1 && pct < 90) return 'High';
      if (left <= 3 && pct < 100) return 'Medium';
      return 'Low';
    }


    // =========================================================================
    // 5. RENDERING
    // =========================================================================
    let chartInstances = [];
    function destroyCharts() {
      chartInstances.forEach(c => { try { c.destroy(); } catch (e) {} });
      chartInstances = [];
    }


    function preparePublicAppLayout() {
      const app = document.getElementById('app');
      // The Horizon workspace turns #app into a two-column CSS grid. Public/auth
      // screens must explicitly opt out of that shell so login/setup content uses
      // the full viewport instead of being trapped in the 252px sidebar column.
      app.classList.add('fiber-public-page');
      app.classList.remove('fiber-sidebar-collapsed', 'fiber-mobile-open');
      delete app.dataset.shellSignature;
      document.getElementById('fiber-chat-fab')?.classList.add('hidden');
      document.getElementById('fiber-chat-widget')?.classList.add('hidden');
      document.getElementById('fiber-chat-incoming-peek')?.classList.add('hidden');
      document.getElementById('fiber-chat-help-drawer-unused')?.classList.add('hidden');
      closeInlineHeaderSearch?.({ clear: true });
      document.getElementById('fiber-help-drawer')?.classList.add('hidden');
      document.getElementById('fiber-help-backdrop')?.classList.add('hidden');
      unmountCompanionStage();
      return app;
    }

    function renderBootSplash() {
      const app = preparePublicAppLayout();
      app.innerHTML = `
        <section class="fiber-boot-screen">
          <div class="fiber-boot-grid"></div>
          <div class="fiber-boot-orbit orbit-one"></div><div class="fiber-boot-orbit orbit-two"></div>
          <div class="fiber-boot-content">
            <div class="fiber-boot-logo"><img src="/assets/fiberops-logo.png" alt="FiberOps" /></div>
            <p class="fiber-brand-kicker">FIBEROPS WORKSPACE</p>
            <h1>Everything connected.</h1>
            <p class="fiber-boot-caption">Preparing your workspace and synchronizing task data</p>
            <div class="fiber-boot-skeletons" aria-hidden="true"><div class="fiber-boot-skeleton-card"><span class="fiber-skeleton h-2 w-16"></span><span class="fiber-skeleton h-5 w-24 mt-3"></span><span class="fiber-skeleton h-2 w-full mt-3"></span></div><div class="fiber-boot-skeleton-card"><span class="fiber-skeleton h-2 w-20"></span><span class="fiber-skeleton h-5 w-16 mt-3"></span><span class="fiber-skeleton h-2 w-4/5 mt-3"></span></div><div class="fiber-boot-skeleton-card"><span class="fiber-skeleton h-2 w-14"></span><span class="fiber-skeleton h-5 w-20 mt-3"></span><span class="fiber-skeleton h-2 w-full mt-3"></span></div></div>
            <div class="fiber-boot-progress"><span></span></div>
            <p class="fiber-boot-status"><i></i> Establishing secure connection</p>
          </div>
        </section>`;
    }

    function removeAssignmentNotifications(ids) {
      const removed = new Set(Array.isArray(ids) ? ids : []);
      assignmentNotificationQueue = assignmentNotificationQueue.filter(item => !removed.has(item.id));
      const root = document.getElementById('modal-root');
      if (!assignmentNotificationQueue.length && root && root.querySelector('.fiber-assignment-modal')) closeModal();
      else if (assignmentNotificationQueue.length && root && root.querySelector('.fiber-assignment-modal')) {
        closeModal();
        clearTimeout(assignmentPopupTimer);
        assignmentPopupTimer = setTimeout(showAssignmentPopup, 250);
      }
    }

    function receiveAssignmentNotifications(notifications) {
      if (!Array.isArray(notifications) || !currentSessionUser) return;
      const known = new Set(assignmentNotificationQueue.map(item => item.id));
      for (const item of notifications) {
        if (item && item.id && item.userId === currentSessionUser.id && !item.acknowledgedAt && !known.has(item.id)) {
          assignmentNotificationQueue.push(item);
          known.add(item.id);
        }
      }
      if (assignmentNotificationQueue.length) {
        const modalRoot = document.getElementById('modal-root');
        if (modalRoot && !modalRoot.classList.contains('hidden') && modalRoot.querySelector('.fiber-assignment-modal')) return;
        clearTimeout(assignmentPopupTimer);
        assignmentPopupTimer = setTimeout(showAssignmentPopup, 650);
      }
    }

    function showAssignmentPopup() {
      if (!currentSessionUser || !assignmentNotificationQueue.length) return;
      const root = document.getElementById('modal-root');
      if (!root || !root.classList.contains('hidden')) {
        assignmentPopupTimer = setTimeout(showAssignmentPopup, 900);
        return;
      }
      const items = assignmentNotificationQueue.slice(0, 12);
      const extra = Math.max(0, assignmentNotificationQueue.length - items.length);
      openModal(`
        <div class="fiber-assignment-modal bg-white rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden">
          <div class="fiber-assignment-hero px-6 py-6 text-white relative overflow-hidden">
            <div class="absolute -right-8 -top-12 w-48 h-48 rounded-full border border-white/20"></div>
            <div class="absolute -right-2 -top-6 w-36 h-36 rounded-full border border-white/20"></div>
            <div class="relative flex items-start gap-4">
              <div class="w-14 h-14 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0"><i data-lucide="inbox" class="w-7 h-7"></i></div>
              <div><p class="text-[10px] font-bold tracking-[.22em] text-cyan-100">YOUR WORK QUEUE</p><h2 class="text-2xl font-bold mt-1">New tasks assigned to you</h2><p class="text-sm text-blue-100 mt-1">These tasks are already waiting in your personal To-Do list.</p></div>
            </div>
          </div>
          <div class="p-5 sm:p-6">
            <div class="flex items-center justify-between mb-3"><p class="text-xs font-bold uppercase tracking-wider text-slate-500">New assignments</p><span class="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold">${assignmentNotificationQueue.length} new</span></div>
            <div class="space-y-2 max-h-[45vh] overflow-y-auto custom-scroll">
              ${items.map(item => `
                <div class="fiber-assignment-item flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/80">
                  <div class="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0"><i data-lucide="clipboard-list" class="w-4 h-4"></i></div>
                  <div class="min-w-0 flex-1"><p class="text-sm font-bold text-slate-900 truncate">${esc(item.taskName)}</p><p class="text-[11px] text-slate-500 truncate">${esc(item.projectNumber)} · ${esc(item.assignedByName || 'Assigned to you')}</p></div>
                  <span class="text-[10px] font-semibold px-2 py-1 rounded-full bg-blue-100 text-blue-700">${esc(item.taskStatus || 'Assigned')}</span>
                </div>`).join('')}
            </div>
            ${extra ? `<p class="text-xs text-slate-500 mt-2">And ${extra} more assignment${extra === 1 ? '' : 's'} in your To-Do list.</p>` : ''}
            <div class="flex flex-col sm:flex-row justify-end gap-2 mt-5">
              <button type="button" id="assignment-got-it" class="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50">Got it</button>
              <button type="button" id="assignment-open-todo" class="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow-lg shadow-blue-600/20 hover:bg-blue-700"><i data-lucide="list-checks" class="w-4 h-4 inline mr-1"></i> Open My To-Do</button>
            </div>
          </div>
        </div>`);
      const acknowledge = async openTodo => {
        const ids = items.map(item => item.id);
        const gotIds = new Set(ids);
        try {
          const ackResult = await apiRequest('/api/my/assignment-notifications/ack', { method: 'POST', body: JSON.stringify({ ids }) });
          if (Number.isFinite(Number(ackResult.revision))) state.revision = Math.max(Number(state.revision || 0), Number(ackResult.revision));
          assignmentNotificationQueue = assignmentNotificationQueue.filter(item => !gotIds.has(item.id));
          closeModal();
          if (openTodo) { state.activeTab = 'todo'; render(); }
          if (assignmentNotificationQueue.length) assignmentPopupTimer = setTimeout(showAssignmentPopup, 350);
        } catch (error) { showToast(error.message, 'error'); }
      };
      document.getElementById('assignment-got-it').onclick = () => acknowledge(false);
      document.getElementById('assignment-open-todo').onclick = () => acknowledge(true);
    }

    function getMyTodoTasks() {
      const user = getCurrentUser();
      if (!user) return [];
      const items = [];
      for (const job of state.jobs || []) {
        for (const task of job.tasks || []) {
          if (task.assignedTo === user.id && !task.archivedAt) items.push({ job, task });
        }
      }
      return items.sort((a, b) => {
        const aDone = a.task.status === 'Completed' ? 1 : 0;
        const bDone = b.task.status === 'Completed' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return String(a.job.dueDate || '9999-12-31').localeCompare(String(b.job.dueDate || '9999-12-31'))
          || String(a.job.projectNumber).localeCompare(String(b.job.projectNumber))
          || String(a.task.name).localeCompare(String(b.task.name));
      });
    }

    function renderTodoTab() {
      const user = getCurrentUser();
      const all = getMyTodoTasks();
      const active = all.filter(item => item.task.status !== 'Completed');
      const completed = all.filter(item => item.task.status === 'Completed');
      const q = (state.todoSearchQuery || '').trim().toLowerCase();
      const filtered = all.filter(item => {
        const matchFilter = state.todoFilter === 'all' || (state.todoFilter === 'completed' ? item.task.status === 'Completed' : item.task.status !== 'Completed');
        const matchQuery = !q || [item.job.projectNumber, item.job.cityName, item.job.state, item.task.name, item.task.category, item.task.subgroup, item.task.note].some(value => String(value || '').toLowerCase().includes(q));
        return matchFilter && matchQuery;
      });
      const completion = all.length ? Math.round((completed.length / all.length) * 100) : 0;
      const statusClass = status => status === 'Completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : status === 'Have Doubt' || status === 'Need Query Raise' ? 'bg-amber-50 text-amber-700 border-amber-200' : status === 'QC Required' ? 'bg-violet-50 text-violet-700 border-violet-200' : 'bg-blue-50 text-blue-700 border-blue-200';
      return `
        <section class="fiber-todo-page space-y-5">
          <div class="fiber-todo-hero rounded-3xl p-5 sm:p-7 text-white overflow-hidden relative">
            <div class="absolute -right-12 -top-16 w-72 h-72 rounded-full border border-white/15"></div><div class="absolute right-10 -bottom-28 w-64 h-64 rounded-full border border-white/10"></div>
            <div class="relative flex flex-col lg:flex-row lg:items-end justify-between gap-5">
              <div><p class="text-[10px] tracking-[.24em] font-bold text-cyan-100">PERSONAL WORKSPACE</p><h2 class="text-2xl sm:text-3xl font-bold mt-1">My To-Do List</h2><p class="text-sm text-blue-100 mt-2">Your assigned tasks, in one place. Welcome back, ${esc(user.name)}.</p></div>
              <div class="grid grid-cols-3 gap-2 sm:gap-3 min-w-0 lg:min-w-[360px]">
                <div class="rounded-2xl bg-white/10 border border-white/15 px-3 py-3"><p class="text-[10px] text-blue-100">Active</p><p data-todo-active-count class="text-2xl font-bold">${active.length}</p></div>
                <div class="rounded-2xl bg-white/10 border border-white/15 px-3 py-3"><p class="text-[10px] text-blue-100">Completed</p><p data-todo-completed-count class="text-2xl font-bold">${completed.length}</p></div>
                <div class="rounded-2xl bg-white/10 border border-white/15 px-3 py-3"><p class="text-[10px] text-blue-100">Progress</p><p data-todo-completion-count class="text-2xl font-bold">${completion}%</p></div>
              </div>
            </div>
            <div class="relative mt-5"><div class="flex items-center justify-between text-[11px] text-blue-100 mb-1.5"><span>Personal completion</span><span data-todo-progress-label>${completed.length} of ${all.length} tasks</span></div><div class="h-2.5 rounded-full bg-white/15 overflow-hidden"><div data-todo-progress class="fiber-todo-progress h-full rounded-full" style="width:${completion}%"></div></div></div>
          </div>
          <div class="flex justify-end"><button type="button" id="add-personal-todo" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">+ Add Personal Task</button></div>
          <div class="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
            <div class="flex flex-wrap gap-2">
              ${[['active',`Active (${active.length})`],['completed',`Completed (${completed.length})`],['all',`All (${all.length})`]].map(([key,label]) => `<button type="button" data-todo-filter="${key}" class="px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${state.todoFilter === key ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/15' : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'}">${label}</button>`).join('')}
            </div>
            <div class="relative w-full lg:max-w-sm"><i data-lucide="search" class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i><input id="todo-search-input" type="search" autocomplete="off" spellcheck="false" value="${esc(state.todoSearchQuery || '')}" placeholder="Search your tasks or projects..." class="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm" /></div>
          </div>
          ${filtered.length ? `<div class="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-3">${filtered.map(({job,task}) => `
            <article class="fiber-todo-card bg-white rounded-2xl border border-slate-200 p-4 sm:p-5" data-todo-task-card="${esc(task.id)}" data-job-id="${esc(job.id)}">
              <div class="flex items-start justify-between gap-3"><div class="min-w-0"><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">${esc(job.projectNumber)}</p><div class="flex items-center gap-2 mt-1">${taskAssigneeMarkup(task, 'w-8 h-8')}<h3 class="text-sm sm:text-base font-bold text-slate-900">${esc(task.name)}</h3></div><p class="text-xs text-slate-500 mt-1">${esc(task.category)} · ${esc(task.subgroup)}</p></div><span data-todo-status="${esc(task.id)}" class="shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${statusClass(task.status)}">${esc(task.status)}</span></div>
              <div class="grid grid-cols-2 gap-3 mt-4 py-3 border-y border-slate-100"><div><p class="text-[10px] uppercase tracking-wide text-slate-400">Location</p><p class="text-xs font-semibold text-slate-700 mt-1 truncate">${esc(job.cityName)}, ${esc(job.state)}</p></div><div><p class="text-[10px] uppercase tracking-wide text-slate-400">Task / Job due</p><p class="text-xs font-semibold text-slate-700 mt-1">${esc(task.dueDate || job.dueDate || 'Not set')}</p></div></div>
              <p data-todo-note="${esc(task.id)}" class="text-xs ${task.note ? 'text-slate-600' : 'text-slate-400'} mt-3 line-clamp-2">${task.note ? `<span class="font-semibold">Latest note:</span> ${esc(task.note)}` : 'No additional notes.'}</p>
              <div class="flex justify-between items-center mt-4"><span data-todo-updated="${esc(task.id)}" class="text-[10px] text-slate-400">${task.updatedAt ? `Updated ${esc(new Date(task.updatedAt).toLocaleString())}` : 'Awaiting first update'}</span><button type="button" data-open-todo-task data-job-id="${esc(job.id)}" data-task-name="${esc(task.name)}" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold">Open task <i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i></button></div>
            </article>`).join('')}</div>` : `
            <div class="bg-white rounded-3xl border border-dashed border-slate-300 p-10 sm:p-14 text-center">
              <div class="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center"><i data-lucide="clipboard-check" class="w-8 h-8"></i></div>
              <h3 class="text-lg font-bold text-slate-900 mt-4">${q ? 'No matching tasks' : state.todoFilter === 'completed' ? 'No completed tasks yet' : 'Your task list is clear'}</h3>
              <p class="text-sm text-slate-500 mt-1">${q ? 'Try another search term.' : 'Tasks assigned to you will appear here automatically.'}</p>
            </div>`}
          ${(state.personalTasks || []).filter(item => item.createdBy === user.id && (state.todoFilter === 'all' || (state.todoFilter === 'completed' ? item.status === 'Complete' : item.status !== 'Complete')) && (!q || [item.task,item.details,item.taskFor].some(value => String(value||'').toLowerCase().includes(q)))).map(item => `<article class="fiber-todo-card bg-white rounded-2xl border border-violet-200 p-4 sm:p-5"><div class="flex justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-violet-600">PERSONAL TASK</p><h3 class="font-bold text-slate-900 mt-1">${esc(item.task)}</h3><p class="text-xs text-slate-500 mt-1">${esc(item.details || '')}</p><p class="text-xs text-slate-500 mt-2">Task For: ${esc(item.taskFor || '—')} · Deadline: ${esc(item.deadline || 'Not set')}</p></div><select data-personal-status="${esc(item.id)}" class="h-9 rounded-lg border px-2 text-xs"><option ${item.status==='Open'?'selected':''}>Open</option><option ${item.status==='In Progress'?'selected':''}>In Progress</option><option ${item.status==='Complete'?'selected':''}>Complete</option></select></div><div class="flex justify-end gap-2 mt-3"><button data-edit-personal="${esc(item.id)}" class="text-xs text-blue-700 font-semibold">Edit</button><button data-delete-personal="${esc(item.id)}" class="text-xs text-rose-600 font-semibold">Delete</button></div></article>`).join('')}
        </section>`;
    }


    function openPersonalTaskModal(id = '') {
      const existing = (state.personalTasks || []).find(item => item.id === id && item.createdBy === currentSessionUser.id);
      openModal(`<section class="w-full max-w-xl bg-white rounded-2xl p-6"><h3 class="text-lg font-bold">${existing ? 'Edit Personal Task' : 'Add Personal Task'}</h3><form id="personal-task-form" class="space-y-3 mt-4"><label class="block text-xs font-semibold">Task<input name="task" required maxlength="200" value="${esc(existing?.task || '')}" class="mt-1 w-full border rounded-lg p-2.5"></label><label class="block text-xs font-semibold">Task Details<textarea name="details" maxlength="4000" rows="3" class="mt-1 w-full border rounded-lg p-2.5">${esc(existing?.details || '')}</textarea></label><label class="block text-xs font-semibold">Task For<input name="taskFor" maxlength="200" value="${esc(existing?.taskFor || '')}" placeholder="Free text" class="mt-1 w-full border rounded-lg p-2.5"></label><label class="block text-xs font-semibold">Deadline<input name="deadline" type="date" value="${esc(existing?.deadline || '')}" class="mt-1 w-full border rounded-lg p-2.5"></label><label class="block text-xs font-semibold">Status<select name="status" class="mt-1 w-full border rounded-lg p-2.5"><option ${!existing || existing.status==='Open'?'selected':''}>Open</option><option ${existing?.status==='In Progress'?'selected':''}>In Progress</option><option ${existing?.status==='Complete'?'selected':''}>Complete</option></select></label><div class="flex justify-end gap-2"><button type="button" id="personal-cancel" class="px-4 py-2 border rounded-lg">Cancel</button><button class="px-4 py-2 bg-blue-600 text-white rounded-lg">Save Task</button></div></form></section>`);
      document.getElementById('personal-cancel').onclick=closeModal;
      document.getElementById('personal-task-form').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));const item={id:existing?.id||`pt-${crypto.randomUUID()}`,createdBy:currentSessionUser.id,...data,createdAt:existing?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};state.personalTasks=state.personalTasks||[];const index=state.personalTasks.findIndex(x=>x.id===item.id);if(index>=0)state.personalTasks[index]=item;else state.personalTasks.push(item);const saved=await saveState();if(saved){closeModal();render();}};
    }

    function renderCurrentWorkTab() {
      const currentUser = getCurrentUser();
      const managerView = ['Admin', 'Moderator'].includes(currentUser?.role);
      const workItems = (state.jobs || []).filter(job => !job.archivedAt).flatMap(job =>
        (job.tasks || []).filter(task => task.assignedTo && task.status !== 'Completed' && !task.archivedAt).map(task => ({ job, task }))
      );
      const visibleUsers = managerView
        ? usersSortedByName(state.users || []).filter(user => user.enabled !== false || workItems.some(item => item.task.assignedTo === user.id))
        : (currentUser ? [currentUser] : []);
      const employeeGroups = visibleUsers.map(user => ({
        user,
        items: workItems.filter(item => item.task.assignedTo === user.id).sort((a, b) =>
          String(a.job.projectNumber || '').localeCompare(String(b.job.projectNumber || ''), undefined, { sensitivity: 'base' }) ||
          String(a.task.name || '').localeCompare(String(b.task.name || ''), undefined, { sensitivity: 'base' })
        )
      }));
      const activeEmployeeCount = employeeGroups.filter(group => group.items.length).length;
      const totalTasks = employeeGroups.reduce((sum, group) => sum + group.items.length, 0);
      const today = isoDaysOffset(0);
      const rows = employeeGroups.map(({ user, items }) => `
        <section class="current-work-employee-card rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden" data-current-work-employee="${esc(user.id)}" data-current-work-search="${esc([user.name, user.employeeId, ...items.flatMap(({job,task}) => [job.projectNumber, job.cityName, job.state, job.hubId, job.infiniumId, job.clliCode, job.status, task.name, task.category, task.subgroup, task.status, task.priority, task.note])].filter(Boolean).join(' '))}">
          <header class="current-work-card-header flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5 border-b border-slate-100">
            <div class="flex items-center gap-3 min-w-0">${avatarMarkup(user, 'w-11 h-11')}<div class="min-w-0"><h3 class="font-bold text-slate-900 truncate">${esc(user.name)}</h3><p class="text-xs text-slate-500">${esc(user.employeeId || 'No Employee ID')} · ${esc(user.role || 'Employee')}${user.enabled === false ? ' · Login disabled' : ''}</p></div></div>
            <span class="current-work-count-badge ${items.length ? 'is-active' : 'is-idle'} px-3 py-1.5 rounded-full text-xs font-bold">${items.length} active ${items.length === 1 ? 'task' : 'tasks'}</span>
          </header>
          ${items.length ? `<div class="divide-y divide-slate-100">${items.map(({job,task}) => {
            const dueDate = task.dueDate || job.dueDate || '';
            const isOverdue = dueDate && dueDate < today;
            const statusTone = task.status === 'Have Doubt' || task.status === 'Need Query Raise' ? 'bg-amber-50 text-amber-700 border-amber-200' : task.status === 'QC Required' ? 'bg-violet-50 text-violet-700 border-violet-200' : 'bg-blue-50 text-blue-700 border-blue-200';
            return `<article class="current-work-task-row p-4 sm:px-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3" data-current-work-row data-current-work-search="${esc([job.projectNumber,job.cityName,job.state,job.hubId,job.infiniumId,job.clliCode,job.status,task.name,task.category,task.subgroup,task.status,task.priority,task.note].filter(Boolean).join(' '))}">
              <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2"><span class="current-work-project-tag text-[10px] uppercase tracking-wider font-bold">${esc(job.projectNumber || 'Unnumbered Job')}</span><span class="px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusTone}">${esc(task.status || 'Not Started')}</span>${dueDate ? `<span class="text-[10px] font-semibold ${isOverdue ? 'current-work-overdue' : 'text-slate-400'}">Due ${esc(dueDate)}${isOverdue ? ' · Overdue' : ''}</span>` : ''}</div>
                <h4 class="text-sm font-bold text-slate-900 mt-1">${esc(task.name || 'Unnamed task')}</h4><p class="text-xs text-slate-500 mt-1">${esc(task.category || 'Uncategorized')} · ${esc(task.subgroup || 'No subgroup')} · ${esc(job.cityName || 'City not specified')}, ${esc(job.state || 'State not specified')}</p>
                <div class="current-work-meta flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[10px] text-slate-500"><span>Job status: <b class="text-slate-700">${esc(jobStatusDisplayLabel(job.status) || 'Not set')}</b></span>${job.hubId ? `<span>HUB: <b class="text-slate-700">${esc(job.hubId)}</b></span>` : ''}${job.infiniumId ? `<span>Infinium: <b class="text-slate-700">${esc(job.infiniumId)}</b></span>` : ''}${job.clliCode ? `<span>CLLI: <b class="text-slate-700">${esc(job.clliCode)}</b></span>` : ''}${task.priority ? `<span>Priority: <b class="text-slate-700">${esc(task.priority)}</b></span>` : ''}</div>
                ${task.note ? `<p class="text-xs text-slate-500 mt-2 line-clamp-2">${esc(task.note)}</p>` : ''}
              </div>
              <button type="button" data-current-work-open-job="${esc(job.id)}" class="current-work-open-btn shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold">Job Details <i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i></button>
            </article>`;
          }).join('')}</div>` : '<div class="current-work-empty-row p-5 text-sm text-slate-400">No active assigned tasks.</div>'}
        </section>
      `).join('');
      return `<section class="fiber-module-page current-work-page space-y-5">
        <div class="flex flex-wrap items-end justify-between gap-3"><div><p class="current-work-kicker text-[10px] tracking-[.22em] uppercase font-bold">Employee workload · Live assignments</p><h2 class="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">Current Work</h2><p class="text-sm text-slate-500 mt-1">Active, non-completed tasks grouped by employee with their related job details.</p></div><div class="w-full sm:w-auto"><input id="current-work-search" type="search" autocomplete="off" placeholder="Search employee, job or task…" class="current-work-search w-full sm:w-72 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"></div></div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3"><div class="current-work-kpi rounded-2xl border border-slate-200 bg-white p-4"><p class="text-[10px] uppercase tracking-wide text-slate-500">Employees with work</p><p class="text-2xl font-bold text-slate-900 mt-1 tabular-nums">${activeEmployeeCount}</p></div><div class="current-work-kpi rounded-2xl border border-slate-200 bg-white p-4"><p class="text-[10px] uppercase tracking-wide text-slate-500">Active tasks</p><p class="text-2xl font-bold text-slate-900 mt-1 tabular-nums">${totalTasks}</p></div><div class="current-work-kpi hidden sm:block rounded-2xl border border-slate-200 bg-white p-4"><p class="text-[10px] uppercase tracking-wide text-slate-500">Employees shown</p><p class="text-2xl font-bold text-slate-900 mt-1 tabular-nums">${employeeGroups.length}</p></div></div>
        ${rows || '<div class="current-work-empty-card rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">No employee records are available.</div>'}
      </section>`;
    }

    function renderSetupPage() {
      const app = preparePublicAppLayout();
      app.innerHTML = `
        <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-100 p-4">
          <div class="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-lg w-full p-6 sm:p-8">
            <div class="flex items-center gap-3 mb-5"><div class="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center"><i data-lucide="shield-check" class="w-6 h-6"></i></div><div><h1 class="text-xl font-bold">Set up FiberOps</h1><p class="text-xs text-slate-500">Create the first administrator account</p></div></div>
            <div class="rounded-lg border border-amber-200 bg-amber-50 p-3 mb-4 text-xs text-amber-900">Before opening this service to the internet, configure <strong>SETUP_KEY</strong> in your cloud host's environment variables. This one-time key prevents strangers from claiming the first administrator account.</div>
            <form id="first-admin-form" class="space-y-3">
              <div><label class="block text-xs font-semibold mb-1">One-time Setup Key *</label><input name="setupKey" required type="password" autocomplete="off" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label class="block text-xs font-semibold mb-1">Administrator Name *</label><input name="name" required minlength="2" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label class="block text-xs font-semibold mb-1">Employee ID *</label><input name="employeeId" required pattern="[A-Za-z0-9_-]{3,40}" placeholder="e.g. EMP-001" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono uppercase" /></div>
              <div><label class="block text-xs font-semibold mb-1">Password *</label><input name="password" type="password" required autocomplete="new-password" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <div><label class="block text-xs font-semibold mb-1">Confirm Password *</label><input name="confirmPassword" type="password" required autocomplete="new-password" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" /></div>
              <p class="text-[11px] text-slate-500">Any length is accepted. Password cannot be blank or consist only of consecutive numbers (such as 12345 or 54321).</p>
              <button class="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">Create Administrator & Start</button>
            </form>
            <p class="text-[11px] text-slate-400 mt-4">No sample passwords or quick-login accounts are installed.</p>
          </div>
        </div>`;
      if (window.lucide) lucide.createIcons({ nodes: [app] });
      document.getElementById('first-admin-form').onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const passwordError = passwordValidationMessage(fd.get('password'));
        if (passwordError) return showToast(passwordError, 'error');
        if (fd.get('password') !== fd.get('confirmPassword')) return showToast('Passwords do not match.', 'error');
        try {
          const data = await apiRequest('/api/setup', { method: 'POST', body: JSON.stringify({ setupKey: fd.get('setupKey'), name: fd.get('name'), employeeId: fd.get('employeeId'), password: fd.get('password'), initialState: { jobs: [], activityLogs: [], attendanceLogs: [] } }) });
          setAuthenticated(data);
          render();
          showToast('Administrator account created. Welcome to FiberOps.');
        } catch (error) { showToast(error.message, 'error'); }
      };
    }

    function forceMaintenanceLogout(payload = {}) {
      if (isRenderingMaintenanceLogout) return;
      resetChatState();
      isRenderingMaintenanceLogout = true;
      try {
        setMaintenanceMeta({ ...payload, maintenanceMode: true });
        stopQrLoginTimers();
        if (shiftReminderInterval) { clearInterval(shiftReminderInterval); shiftReminderInterval = null; }
        shiftReminderModalOpen = false;
        activeShiftReminderType = '';
        activeShiftReminderKey = '';
        if (assignmentPopupTimer) { clearTimeout(assignmentPopupTimer); assignmentPopupTimer = null; }
        assignmentNotificationQueue = [];
        if (socket) {
          try { socket.disconnect(); } catch (_) {}
          socket = null;
        }
        try { closeModal(); } catch (_) {}
        currentSessionUser = null;
        state.currentUserId = null;
        renderMaintenancePage({
          reason: payload.reason || 'forced',
          message: payload.error || MAINTENANCE_ERROR_TEXT,
          updatedAt: payload.maintenanceUpdatedAt || serverMaintenanceMeta.updatedAt || '',
          updatedBy: payload.maintenanceUpdatedBy || serverMaintenanceMeta.updatedBy || ''
        });
      } finally {
        setTimeout(() => { isRenderingMaintenanceLogout = false; }, 120);
      }
    }

    function renderMaintenancePage(options = {}) {
      const app = preparePublicAppLayout();
      stopQrLoginTimers();
      try { closeModal(); } catch (_) {}
      const reason = options.reason || 'direct';
      const updatedAt = options.updatedAt || serverMaintenanceMeta.updatedAt || '';
      const updatedBy = options.updatedBy || serverMaintenanceMeta.updatedBy || '';
      const errorHeadline = options.message || MAINTENANCE_ERROR_TEXT;
      const reasonNote = reason === 'forced' || reason === 'session'
        ? 'Your active session was signed out safely when Maintenance Mode was turned on. Only Administrator accounts can access FiberOPS right now.'
        : reason === 'qr'
          ? 'QR / Microsoft Authenticator sign-in is paused for non-Administrator accounts while maintenance is in progress.'
          : reason === 'login'
            ? 'Standard workspace sign-in is temporarily paused. Only Administrator accounts can sign in right now.'
            : 'FiberOPS is temporarily paused for maintenance. Non-Administrator access will resume once maintenance finishes.';
      const updatedLabel = updatedAt ? (() => {
        try {
          const formatted = new Date(updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
          return `${updatedBy ? `Updated by ${esc(updatedBy)} · ` : 'Updated '}${esc(formatted)}`;
        } catch (_) {
          return updatedBy ? `Updated by ${esc(updatedBy)}` : '';
        }
      })() : (updatedBy ? `Updated by ${esc(updatedBy)}` : '');

      app.innerHTML = `
        <main class="fiber-maint-page" aria-labelledby="fiber-maint-title">
          <header class="fiber-maint-header">
            <a href="/" id="maint-brand-link" class="fiber-maint-brand" aria-label="FiberOPS">
              <span class="fiber-brand-mark" aria-hidden="true">
                <img src="/assets/fiberops-logo.png" alt="" />
              </span>
              <span class="fiber-brand-title">FiberOPS</span>
            </a>
            <button id="maint-theme-toggle" type="button" class="fiber-maint-theme-btn" aria-label="Switch day or night mode">
              <i data-lucide="moon" class="w-4 h-4"></i>
              <span>Night mode</span>
            </button>
          </header>

          <section class="fiber-maint-content" role="alert" aria-live="polite">
            <div class="fiber-maint-card">
              <div class="fiber-maint-top-row">
                <div class="fiber-maint-code tabular-nums" aria-hidden="true">409</div>
                <div class="fiber-maint-icon" aria-hidden="true">
                  <i data-lucide="wrench" class="w-6 h-6"></i>
                </div>
              </div>

              <div class="fiber-maint-copy">
                <p class="fiber-maint-kicker">Maintenance Mode Active${updatedLabel ? ` · ${updatedLabel}` : ''}</p>
                <h1 id="fiber-maint-title" class="fiber-maint-title">${esc(errorHeadline)}</h1>
                <p class="fiber-maint-desc">${esc(reasonNote)}</p>
              </div>

              <div class="fiber-maint-actions">
                <button id="maint-check-status-btn" type="button" class="fiber-maint-btn fiber-maint-btn--primary">
                  <i data-lucide="refresh-cw" class="w-4 h-4"></i>
                  <span>Check status</span>
                </button>
                <button id="maint-admin-login-btn" type="button" class="fiber-maint-btn fiber-maint-btn--secondary">
                  <i data-lucide="shield" class="w-4 h-4"></i>
                  <span>Administrator sign in</span>
                </button>
              </div>

              <p id="maint-status-feedback" class="fiber-maint-feedback hidden" aria-live="polite"></p>

              <div class="fiber-maint-details">
                <div class="fiber-maint-detail-item">
                  <strong>Your work is safe</strong>
                  <span>All saved jobs, tasks, attendance records, and logs stay securely stored on the server.</span>
                </div>
                <div class="fiber-maint-detail-item">
                  <strong>Automatic access restore</strong>
                  <span>As soon as an Administrator turns Maintenance Mode off, you can sign back in normally.</span>
                </div>
              </div>
            </div>
          </section>

          <footer class="fiber-maint-footer">
            <span>FiberOPS</span>
            <span aria-hidden="true">·</span>
            <span>HTTP 409 Conflict</span>
            <span aria-hidden="true">·</span>
            <span>Non-Admin sessions signed out</span>
          </footer>
        </main>`;

      applyTheme(getTheme(), false);
      if (window.lucide) lucide.createIcons({ nodes: [app] });

      const themeBtn = document.getElementById('maint-theme-toggle');
      const syncMaintThemeBtn = () => {
        if (!themeBtn) return;
        const dark = getTheme() === 'dark';
        themeBtn.innerHTML = dark
          ? '<i data-lucide="sun" class="w-4 h-4"></i><span>Day mode</span>'
          : '<i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span>';
        themeBtn.setAttribute('aria-pressed', String(!dark));
        if (window.lucide) lucide.createIcons({ nodes: [themeBtn] });
      };
      if (themeBtn) {
        themeBtn.onclick = () => {
          applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true);
          syncMaintThemeBtn();
        };
      }
      syncMaintThemeBtn();

      const goToLogin = () => {
        try { if (location.pathname === '/maintenance') history.replaceState({}, '', '/'); } catch (_) {}
        renderLoginPage();
      };
      document.getElementById('maint-admin-login-btn')?.addEventListener('click', goToLogin);
      document.getElementById('maint-brand-link')?.addEventListener('click', e => {
        e.preventDefault();
        goToLogin();
      });

      const checkBtn = document.getElementById('maint-check-status-btn');
      const feedback = document.getElementById('maint-status-feedback');
      if (checkBtn) {
        checkBtn.onclick = async () => {
          const originalHtml = checkBtn.innerHTML;
          checkBtn.disabled = true;
          checkBtn.innerHTML = '<i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i><span>Checking…</span>';
          if (window.lucide) lucide.createIcons({ nodes: [checkBtn] });
          try {
            const resp = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
            const session = await resp.json().catch(() => ({}));
            setMaintenanceMeta(session);
            if (!session.maintenanceMode) {
              if (feedback) {
                feedback.className = 'fiber-maint-feedback is-ok';
                feedback.textContent = 'Maintenance Mode is now off. Redirecting you to sign in…';
              }
              setTimeout(goToLogin, 500);
              return;
            }
            if (feedback) {
              feedback.className = 'fiber-maint-feedback is-warn';
              feedback.textContent = 'Still in maintenance (409). Please check again shortly.';
            }
          } catch (_) {
            if (feedback) {
              feedback.className = 'fiber-maint-feedback is-warn';
              feedback.textContent = 'Unable to reach the server right now. Please try again.';
            }
          } finally {
            checkBtn.disabled = false;
            checkBtn.innerHTML = originalHtml;
            if (window.lucide) lucide.createIcons({ nodes: [checkBtn] });
          }
        };
      }
    }

    function renderLoginPage() {
      resetChatState();
      const app = preparePublicAppLayout();
      const waveSvgPaths = `
        <path class="fiber-orbis-wave-path-secondary" d="M0,0 L70,0 C114,96 22,190 76,288 C122,374 42,468 78,560 L0,560 Z"></path>
        <path class="fiber-orbis-wave-path-primary" d="M0,0 L56,0 C98,96 12,188 62,286 C108,376 28,468 62,560 L0,560 Z"></path>`;
      app.innerHTML = `
        <section class="fiber-aurora-login" aria-label="FiberOps sign in">
          <div class="fiber-orbis-backdrop" aria-hidden="true">
            <span class="fiber-orbis-sphere sphere-lg"></span>
            <span class="fiber-orbis-sphere sphere-sm"></span>
          </div>
          <button id="login-theme-toggle" type="button" class="fiber-aurora-theme-toggle" aria-label="Switch day or night mode"><i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span></button>
          <main class="fiber-aurora-stage">
            <section id="fiber-orbis-card" class="fiber-orbis-card" aria-labelledby="fiber-login-title">
              <!-- Left pane (revealed when swapped): App Install & Access Info -->
              <div class="fiber-orbis-pane fiber-orbis-pane--access" aria-label="Install app and access help">
                <div class="fiber-aurora-heading">
                  <p class="fiber-aurora-kicker">FiberOps Workspace</p>
                  <h2>App &amp; access</h2>
                  <p>Install FiberOps on your phone or request workspace credentials from your administrator.</p>
                </div>
                <ul class="fiber-orbis-access-steps">
                  <li>
                    <strong>New account or password reset</strong>
                    <span>Employee IDs and temporary passwords are issued by your FiberOps administrator.</span>
                  </li>
                  <li>
                    <strong>Install on mobile or desktop</strong>
                    <span>Open the QR setup flow to pin FiberOps to your home screen and enable alerts.</span>
                  </li>
                </ul>
                <button id="fiber-login-install-btn" type="button" class="fiber-orbis-install-btn"><i data-lucide="smartphone" class="w-4 h-4"></i><span>Install FiberOps / Scan QR</span></button>
                <button type="button" class="fiber-orbis-inline-swap" data-open-signup><i data-lucide="user-plus" class="w-3.5 h-3.5"></i><span>New user? Apply for access</span></button>
                <button type="button" class="fiber-orbis-inline-swap" data-orbis-swap="signin"><i data-lucide="arrow-left" class="w-3.5 h-3.5"></i><span>Back to sign in</span></button>
              </div>

              <!-- Right pane (default visible): Sign In Form -->
              <div class="fiber-orbis-pane fiber-orbis-pane--signin">
                <div class="fiber-aurora-heading">
                  <p class="fiber-aurora-kicker">FiberOps · Task &amp; Delivery</p>
                  <h1 id="fiber-login-title">Sign in</h1>
                  <p>Enter your Employee ID to continue to your workspace.</p>
                </div>
                ${serverMaintenanceMode ? `<div class="fiber-maintenance-banner" role="alert"><i data-lucide="alert-triangle" class="w-4 h-4"></i><div>409 - Server maintenance is in the way.<div style="font-weight:500;opacity:.9;margin-top:2px;">Administrator sign-in remains available.</div></div></div>` : ''}
                <form id="page-login-form" class="fiber-aurora-form" novalidate>
                  <div class="fiber-aurora-field">
                    <label for="fiber-login-employee">Employee ID</label>
                    <div class="fiber-aurora-input-wrap"><i data-lucide="user-round" aria-hidden="true"></i><input id="fiber-login-employee" name="employeeId" required autocomplete="username" placeholder="Enter your Employee ID" /></div>
                  </div>
                  <div class="fiber-aurora-field">
                    <label for="fiber-login-password">Password</label>
                    <div class="fiber-aurora-input-wrap"><i data-lucide="lock-keyhole" aria-hidden="true"></i><input id="fiber-login-password" name="password" type="password" required autocomplete="current-password" placeholder="Enter your password" /><button type="button" id="fiber-login-password-toggle" class="fiber-aurora-eye" aria-label="Show password"><i data-lucide="eye" class="w-4 h-4"></i></button></div>
                  </div>
                  <button id="login-submit-btn" type="submit" class="fiber-aurora-submit"><span class="login-btn-label">Sign in securely</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
                  <button id="login-qr-btn" type="button" class="fiber-qr-login-btn"><i data-lucide="qr-code" class="w-4 h-4"></i><span>Scan QR / Microsoft Auth</span></button>
                  <div id="login-progress-panel" class="fiber-aurora-progress-panel hidden" aria-live="polite"><div class="flex items-center justify-between gap-3"><span id="login-progress-label">Verifying credentials…</span><span class="fiber-aurora-progress-dots">● ● ●</span></div><div class="fiber-aurora-progress"><span id="login-progress-fill"></span></div></div>
                </form>
                <div class="fiber-aurora-footer">
                  <button type="button" class="fiber-orbis-inline-swap fiber-orbis-inline-swap--compact" data-open-signup>New user? Apply / Sign up</button>
                  <button type="button" class="fiber-orbis-inline-swap fiber-orbis-inline-swap--compact" id="login-forgot-password-btn">Forgot password?</button>
                  <button type="button" class="fiber-orbis-inline-swap fiber-orbis-inline-swap--compact" data-orbis-swap="access">Need help? →</button>
                </div>
              </div>

              <!-- Liquid sliding wave overlay panel -->
              <aside class="fiber-orbis-liquid" aria-label="Switch panel">
                <div class="fiber-orbis-wave-fill" aria-hidden="true">
                  <div class="fiber-orbis-wave-ribbon"></div>
                  <svg class="fiber-orbis-wave-svg fiber-orbis-wave-svg--right" viewBox="0 0 120 560" preserveAspectRatio="none" aria-hidden="true">${waveSvgPaths}</svg>
                  <svg class="fiber-orbis-wave-svg fiber-orbis-wave-svg--left" viewBox="0 0 120 560" preserveAspectRatio="none" aria-hidden="true">${waveSvgPaths}</svg>
                </div>
                <div class="fiber-orbis-liquid-inner">
                  <div class="fiber-orbis-liquid-copy fiber-orbis-liquid-copy--access">
                    <div class="fiber-orbis-logo-badge"><img src="/assets/fiberops-logo.png" alt="FiberOps logo"></div>
                    <h2>Hello, welcome back</h2>
                    <p>New to this device or need access help? Open the quick guide and QR installer.</p>
                    <button type="button" class="fiber-orbis-swap-btn" data-orbis-swap="access"><span>App &amp; access</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
                  </div>
                  <div class="fiber-orbis-liquid-copy fiber-orbis-liquid-copy--signin">
                    <div class="fiber-orbis-logo-badge"><img src="/assets/fiberops-logo.png" alt="FiberOps logo"></div>
                    <h2>Ready to sign in?</h2>
                    <p>Keep your jobs, shifts, and delivery timelines in sync with your team.</p>
                    <button type="button" class="fiber-orbis-swap-btn" data-orbis-swap="signin"><i data-lucide="arrow-left" class="w-4 h-4"></i><span>Sign in</span></button>
                  </div>
                </div>
              </aside>
            </section>
          </main>
        </section>`;
      applyTheme(getTheme(), false);
      if (window.lucide) lucide.createIcons({ nodes: [app] });

      const orbisCard = document.getElementById('fiber-orbis-card');
      const accessPane = orbisCard?.querySelector('.fiber-orbis-pane--access');
      const signinPane = orbisCard?.querySelector('.fiber-orbis-pane--signin');
      let swapTimer = null;
      const setOrbisSide = side => {
        if (!orbisCard) return;
        const showAccess = side === 'access';
        orbisCard.classList.add('is-animating');
        orbisCard.classList.toggle('is-swapped', showAccess);
        if (accessPane) accessPane.setAttribute('aria-hidden', String(!showAccess));
        if (signinPane) signinPane.setAttribute('aria-hidden', String(showAccess));
        if (swapTimer) clearTimeout(swapTimer);
        swapTimer = setTimeout(() => orbisCard.classList.remove('is-animating'), 740);
        if (!showAccess) {
          setTimeout(() => document.getElementById('fiber-login-employee')?.focus({ preventScroll: true }), 260);
        }
      };
      if (accessPane) accessPane.setAttribute('aria-hidden', 'true');
      if (signinPane) signinPane.setAttribute('aria-hidden', 'false');
      app.querySelectorAll('[data-orbis-swap]').forEach(btn => {
        btn.addEventListener('click', () => setOrbisSide(btn.getAttribute('data-orbis-swap')));
      });
      app.querySelectorAll('[data-open-signup]').forEach(btn => {
        btn.addEventListener('click', () => {
          renderSignupPage();
        });
      });

      const loginThemeToggle = document.getElementById('login-theme-toggle');
      const syncLoginThemeLabel = () => {
        const dark = getTheme() === 'dark';
        if (loginThemeToggle) {
          loginThemeToggle.innerHTML = dark ? '<i data-lucide="sun" class="w-4 h-4"></i><span>Day mode</span>' : '<i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span>';
          loginThemeToggle.setAttribute('aria-pressed', String(!dark));
          loginThemeToggle.title = dark ? 'Switch to Day mode' : 'Switch to Night mode';
          if (window.lucide) lucide.createIcons({ nodes: [loginThemeToggle] });
        }
      };
      if (loginThemeToggle) loginThemeToggle.onclick = () => {
        const nextTheme = getTheme() === 'dark' ? 'light' : 'dark';
        applyTheme(nextTheme, true);
        syncLoginThemeLabel();
      };
      syncLoginThemeLabel();
      document.getElementById('fiber-login-install-btn')?.addEventListener('click', openPwaInstallCenter);
      document.getElementById('login-qr-btn')?.addEventListener('click', openQrLoginModal);
      document.getElementById('login-forgot-password-btn')?.addEventListener('click', () => {
        const emp = document.getElementById('fiber-login-employee')?.value || '';
        openForgotPasswordModal(emp);
      });
      const passwordInput = document.getElementById('fiber-login-password');
      const passwordToggle = document.getElementById('fiber-login-password-toggle');
      if (passwordToggle && passwordInput) passwordToggle.onclick = () => {
        const show = passwordInput.type === 'password';
        passwordInput.type = show ? 'text' : 'password';
        passwordToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        passwordToggle.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}" class="w-4 h-4"></i>`;
        if (window.lucide) lucide.createIcons({ nodes: [passwordToggle] });
      };
      document.getElementById('page-login-form').onsubmit = async e => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const button = document.getElementById('login-submit-btn');
        const panel = document.getElementById('login-progress-panel');
        const fill = document.getElementById('login-progress-fill');
        const label = document.getElementById('login-progress-label');
        const buttonLabel = button.querySelector('.login-btn-label');
        let progress = 10;
        button.disabled = true;
        buttonLabel.textContent = 'Connecting…';
        panel.classList.remove('hidden');
        fill.style.width = `${progress}%`;
        const progressTimer = setInterval(() => {
          progress = Math.min(91, progress + Math.max(2, (92 - progress) * .14));
          fill.style.width = `${progress}%`;
          if (label) label.textContent = progress < 45 ? 'Verifying credentials…' : progress < 75 ? 'Opening secure session…' : 'Preparing your workspace…';
        }, 180);
        try {
          const data = await apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ employeeId: String(fd.get('employeeId')).trim(), password: fd.get('password') }) });
          clearInterval(progressTimer);
          fill.style.width = '100%';
          if (label) label.textContent = 'Workspace ready';
          buttonLabel.textContent = 'Welcome';
          const welcomeMsg = getRandomLoginMessage(data.user);
          await triggerDustSwitch(() => {
            setAuthenticated(data);
            render();
          }, {
            exitSelector: '#fiber-orbis-card',
            enterSelector: '#app',
            originEl: button,
            label: welcomeMsg
          });
          promptInstallOrRebindOnPhone();
          const pushNotificationId = new URLSearchParams(location.search).get('notificationId');
          if (pushNotificationId) { history.replaceState({}, '', location.pathname); setTimeout(openNotificationCenter, 450); }
          showToast(welcomeMsg);
        } catch (error) {
          clearInterval(progressTimer);
          panel.classList.add('hidden');
          button.disabled = false;
          buttonLabel.textContent = 'Sign in securely';
          if (isMaintenancePayload(error.status, error.data, error.message)) {
            setMaintenanceMeta({ ...(error.data || {}), maintenanceMode: true });
            renderMaintenancePage({
              reason: 'login',
              message: error.message || MAINTENANCE_ERROR_TEXT,
              updatedAt: (error.data && error.data.maintenanceUpdatedAt) || serverMaintenanceMeta.updatedAt || '',
              updatedBy: (error.data && error.data.maintenanceUpdatedBy) || serverMaintenanceMeta.updatedBy || ''
            });
            return;
          }
          showToast(error.message, 'error');
        }
      };
    }

    function renderMsAuthDetailsMarkup(data, ids) {
      const accountName = data.accountName || 'FiberOPS';
      const secretKey = data.secretKey || data.manualKey || '';
      return `
        <div class="text-center">
          <div class="fiber-qr-frame">${data.qrSvg}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 space-y-2.5 text-left">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Account Name</span>
              <code class="text-xs font-mono font-bold text-slate-900 dark:text-slate-100 select-all">${esc(accountName)}</code>
            </div>
            <button type="button" id="${ids.copyAccount}" class="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold shrink-0 hover:bg-white dark:hover:bg-slate-700">Copy</button>
          </div>
          <div class="border-t border-slate-200 dark:border-slate-700 pt-2 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Secret Key</span>
              <code class="text-[11px] font-mono font-bold text-slate-900 dark:text-slate-100 break-all select-all">${esc(secretKey)}</code>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" id="${ids.copyKey}" class="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold hover:bg-white dark:hover:bg-slate-700">Copy</button>
              <button type="button" id="${ids.regenKey}" title="Generate new Secret Key" class="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold hover:bg-white dark:hover:bg-slate-700 inline-flex items-center gap-1"><i data-lucide="refresh-cw" class="w-3 h-3"></i><span>New</span></button>
            </div>
          </div>
        </div>
        <ol class="text-xs text-slate-600 dark:text-slate-300 space-y-1 list-decimal pl-4 text-left">
          <li>Open <strong>Microsoft Authenticator</strong> on your phone.</li>
          <li>Tap <strong>+ → Other account</strong> and scan the QR code (or enter Account Name <strong>${esc(accountName)}</strong> + Secret Key).</li>
          <li>Enter the 6-digit code shown under <strong>${esc(accountName)}</strong> below.</li>
        </ol>
        <a href="${esc(data.otpauthUrl)}" class="w-full py-2 px-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-200 text-xs font-bold flex items-center justify-center gap-2 hover:bg-blue-100 dark:hover:bg-blue-900/50">
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
          <span>Open in Microsoft Authenticator</span>
        </a>`;
    }

    async function openMsAuthSetupModal(targetUserId = '', targetUserName = '') {
      stopQrLoginTimers();
      openModal(`
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">Microsoft Authenticator Setup</p>
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">${targetUserName ? `Setup ${esc(targetUserName)}` : 'Setup FiberOPS'}</h3>
            </div>
            <button type="button" id="ms-setup-close-top" class="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <div id="ms-setup-body" class="text-center py-8 text-sm text-slate-500 dark:text-slate-400">Generating FiberOPS Account &amp; Secret Key…</div>
        </div>`);
      document.getElementById('ms-setup-close-top')?.addEventListener('click', closeModal);

      const loadSetup = async () => {
        const body = document.getElementById('ms-setup-body');
        if (!body) return;
        body.className = 'text-center py-8 text-sm text-slate-500 dark:text-slate-400';
        body.textContent = 'Generating FiberOPS Account & Secret Key…';
        try {
          const data = await apiRequest('/api/auth/ms-auth/setup', {
            method: 'POST',
            body: JSON.stringify(targetUserId ? { userId: targetUserId } : {})
          });
          if (!document.getElementById('ms-setup-body')) return;
          body.className = 'space-y-3 text-left';
          body.innerHTML = `
            ${renderMsAuthDetailsMarkup(data, { copyAccount: 'ms-setup-copy-acct', copyKey: 'ms-setup-copy-key', regenKey: 'ms-setup-regen-key' })}
            <form id="ms-auth-verify-form" class="space-y-2.5 pt-1">
              <label class="block">
                <span class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">6-Digit Code from Microsoft Authenticator</span>
                <input id="ms-auth-verify-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required placeholder="000000" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-center font-mono text-xl font-bold tracking-[0.35em]" />
              </label>
              <div id="ms-auth-verify-error" class="hidden text-xs font-semibold text-rose-600 dark:text-rose-400"></div>
              <div class="flex items-center gap-2">
                <button type="button" id="ms-setup-cancel" class="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">Cancel</button>
                <button type="submit" id="ms-setup-submit" class="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">Verify &amp; Bind</button>
              </div>
            </form>`;
          if (window.lucide) lucide.createIcons({ nodes: [body] });
          document.getElementById('ms-setup-cancel')?.addEventListener('click', closeModal);
          document.getElementById('ms-setup-copy-acct')?.addEventListener('click', () => copyText(data.accountName || 'FiberOPS'));
          document.getElementById('ms-setup-copy-key')?.addEventListener('click', () => copyText(data.secretKey || data.manualKey || ''));
          document.getElementById('ms-setup-regen-key')?.addEventListener('click', loadSetup);
          const codeInput = document.getElementById('ms-auth-verify-code');
          codeInput?.addEventListener('input', () => { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6); });
          document.getElementById('ms-auth-verify-form')?.addEventListener('submit', async e => {
            e.preventDefault();
            const code = String(codeInput?.value || '').trim();
            const errEl = document.getElementById('ms-auth-verify-error');
            const submitBtn = document.getElementById('ms-setup-submit');
            errEl.classList.add('hidden');
            submitBtn.disabled = true;
            submitBtn.textContent = 'Verifying…';
            try {
              const res = await apiRequest('/api/auth/ms-auth/verify', {
                method: 'POST',
                body: JSON.stringify(targetUserId ? { userId: targetUserId, code } : { code })
              });
              applyServerState(res.state, true);
              closeModal();
              render();
              showToast(res.message || 'FiberOPS connected to Microsoft Authenticator!');
            } catch (error) {
              submitBtn.disabled = false;
              submitBtn.textContent = 'Verify & Bind';
              errEl.textContent = error.message || 'Invalid code.';
              errEl.classList.remove('hidden');
            }
          });
        } catch (error) {
          body.innerHTML = `<div class="py-4 text-xs font-semibold text-rose-600 dark:text-rose-400">${esc(error.message || 'Unable to generate Microsoft Authenticator setup.')}</div>`;
        }
      };
      await loadSetup();
    }

    async function openQrLoginModal(initialMode = 'signin') {
      stopQrLoginTimers();
      let activeToken = '';
      let activePollSecret = '';
      let activeSetupToken = '';
      let closed = false;
      let mode = initialMode === 'setup' ? 'setup' : 'signin';

      openModal(`
        <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center space-y-4 max-h-[92vh] overflow-y-auto">
          <div class="flex items-start justify-between gap-3 text-left">
            <div>
              <p class="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">Microsoft Authenticator</p>
              <h3 id="qr-modal-heading" class="text-lg font-bold text-slate-900 dark:text-slate-100">Scan QR to Sign In</h3>
            </div>
            <button type="button" id="qr-login-close-top" class="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold">
            <button type="button" id="qr-tab-signin" class="py-2 rounded-lg transition">Sign In (No ID/Pass)</button>
            <button type="button" id="qr-tab-setup" class="py-2 rounded-lg transition">Setup FiberOPS</button>
          </div>
          <div id="qr-login-body" class="space-y-3">
            <div class="py-10 text-sm text-slate-500 dark:text-slate-400">Generating secure QR code…</div>
          </div>
          <div id="qr-login-footer" class="flex items-center justify-center gap-2 pt-1">
            <button type="button" id="qr-login-refresh-btn" class="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>Refresh QR</button>
            <button type="button" id="qr-login-cancel-btn" class="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">Cancel</button>
          </div>
        </div>`);

      const cleanupAndClose = () => {
        closed = true;
        stopQrLoginTimers();
        closeModal();
      };
      document.getElementById('qr-login-close-top')?.addEventListener('click', cleanupAndClose);
      document.getElementById('qr-login-cancel-btn')?.addEventListener('click', cleanupAndClose);

      const syncTabs = () => {
        const signinTab = document.getElementById('qr-tab-signin');
        const setupTab = document.getElementById('qr-tab-setup');
        const refreshBtn = document.getElementById('qr-login-refresh-btn');
        const heading = document.getElementById('qr-modal-heading');
        if (heading) heading.textContent = mode === 'setup' ? 'Setup FiberOPS Key' : 'Scan QR to Sign In';
        if (refreshBtn) refreshBtn.classList.toggle('hidden', mode === 'setup');
        const activeCls = 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs';
        const idleCls = 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white';
        if (signinTab) signinTab.className = `py-2 rounded-lg transition ${mode === 'signin' ? activeCls : idleCls}`;
        if (setupTab) setupTab.className = `py-2 rounded-lg transition ${mode === 'setup' ? activeCls : idleCls}`;
      };

      const renderSetupStep1 = () => {
        stopQrLoginTimers();
        mode = 'setup';
        activeSetupToken = '';
        syncTabs();
        const body = document.getElementById('qr-login-body');
        if (!body || closed) return;
        body.innerHTML = `
          ${serverMaintenanceMode ? '<div class="fiber-maintenance-banner text-left"><i data-lucide="alert-triangle" class="w-4 h-4"></i><span>409 - Server maintenance is in the way. Only Admin setup can proceed right now.</span></div>' : ''}
          <p class="text-xs text-slate-600 dark:text-slate-300 text-left leading-relaxed">Verify your account once to create <strong>Account Name: FiberOPS</strong> and generate your <strong>Secret Key</strong> for Microsoft Authenticator. After setup, no ID or password is required to sign in.</p>
          <div id="qr-setup-error" class="hidden text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2 text-left"></div>
          <form id="qr-setup-cred-form" class="space-y-3 text-left">
            <label class="block">
              <span class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Employee ID</span>
              <input id="qr-setup-empid" name="employeeId" required autocomplete="username" placeholder="Enter your Employee ID" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm" />
            </label>
            <label class="block">
              <span class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Password</span>
              <input id="qr-setup-password" name="password" type="password" required autocomplete="current-password" placeholder="Enter your password" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm" />
            </label>
            <button type="submit" id="qr-setup-gen-btn" class="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"><i data-lucide="key-round" class="w-4 h-4"></i><span>Generate FiberOPS &amp; Secret Key</span></button>
          </form>`;
        if (window.lucide) lucide.createIcons({ nodes: [body] });
        document.getElementById('qr-setup-cred-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          const empId = String(document.getElementById('qr-setup-empid')?.value || '').trim();
          const pw = String(document.getElementById('qr-setup-password')?.value || '');
          const errEl = document.getElementById('qr-setup-error');
          const btn = document.getElementById('qr-setup-gen-btn');
          errEl.classList.add('hidden');
          btn.disabled = true;
          btn.textContent = 'Generating…';
          try {
            const data = await apiRequest('/api/auth/ms-auth/setup-with-credentials', {
              method: 'POST',
              body: JSON.stringify({ employeeId: empId, password: pw })
            });
            if (closed) return;
            activeSetupToken = String(data.setupToken || '');
            renderSetupStep2(data);
          } catch (error) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="key-round" class="w-4 h-4"></i><span>Generate FiberOPS &amp; Secret Key</span>';
            if (window.lucide) lucide.createIcons({ nodes: [btn] });
            const msg = error.message || 'Unable to verify credentials.';
            errEl.textContent = msg;
            errEl.classList.remove('hidden');
            showToast(msg, 'error');
          }
        });
      };

      const renderSetupStep2 = data => {
        const body = document.getElementById('qr-login-body');
        if (!body || closed) return;
        body.innerHTML = `
          ${renderMsAuthDetailsMarkup(data, { copyAccount: 'qr-s2-copy-acct', copyKey: 'qr-s2-copy-key', regenKey: 'qr-s2-regen-key' })}
          <form id="qr-s2-verify-form" class="space-y-2.5 pt-1 text-left">
            <label class="block">
              <span class="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">6-Digit Code from Microsoft Authenticator</span>
              <input id="qr-s2-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required placeholder="000000" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-center font-mono text-xl font-bold tracking-[0.35em]" />
            </label>
            <div id="qr-s2-error" class="hidden text-xs font-semibold text-rose-600 dark:text-rose-400"></div>
            <button type="submit" id="qr-s2-submit" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Verify, Bind &amp; Sign In</button>
          </form>`;
        if (window.lucide) lucide.createIcons({ nodes: [body] });
        document.getElementById('qr-s2-copy-acct')?.addEventListener('click', () => copyText(data.accountName || 'FiberOPS'));
        document.getElementById('qr-s2-copy-key')?.addEventListener('click', () => copyText(data.secretKey || data.manualKey || ''));
        document.getElementById('qr-s2-regen-key')?.addEventListener('click', async () => {
          try {
            const next = await apiRequest('/api/auth/ms-auth/setup-with-credentials', {
              method: 'POST',
              body: JSON.stringify({ setupToken: activeSetupToken })
            });
            if (closed) return;
            activeSetupToken = String(next.setupToken || activeSetupToken);
            renderSetupStep2(next);
            showToast('Generated a new Secret Key.');
          } catch (error) {
            showToast(error.message || 'Unable to regenerate Secret Key.', 'error');
            renderSetupStep1();
          }
        });
        const codeInput = document.getElementById('qr-s2-code');
        codeInput?.addEventListener('input', () => { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6); });
        document.getElementById('qr-s2-verify-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          const code = String(codeInput?.value || '').trim();
          const errEl = document.getElementById('qr-s2-error');
          const btn = document.getElementById('qr-s2-submit');
          errEl.classList.add('hidden');
          btn.disabled = true;
          btn.textContent = 'Verifying…';
          try {
            const result = await apiRequest('/api/auth/ms-auth/verify-with-credentials', {
              method: 'POST',
              body: JSON.stringify({ setupToken: activeSetupToken, code })
            });
            closed = true;
            stopQrLoginTimers();
            closeModal();
            const welcomeMsg = getRandomLoginMessage(result.user);
            await triggerDustSwitch(() => {
              setAuthenticated(result);
              render();
            }, { exitSelector: '#fiber-orbis-card', enterSelector: '#app', label: welcomeMsg });
            promptInstallOrRebindOnPhone();
            showToast(result.message || welcomeMsg);
          } catch (error) {
            btn.disabled = false;
            btn.textContent = 'Verify, Bind & Sign In';
            const msg = error.message || 'Invalid 6-digit code.';
            errEl.textContent = msg;
            errEl.classList.remove('hidden');
            showToast(msg, 'error');
          }
        });
      };

      const loadChallenge = async () => {
        stopQrLoginTimers();
        mode = 'signin';
        syncTabs();
        activeToken = '';
        activePollSecret = '';
        const body = document.getElementById('qr-login-body');
        if (!body || closed) return;
        body.innerHTML = '<div class="py-10 text-sm text-slate-500 dark:text-slate-400">Generating secure QR code…</div>';
        try {
          const data = await apiRequest('/api/auth/qr/create', { method: 'POST', body: '{}' });
          if (closed || mode !== 'signin') return;
          activeToken = String(data.qrToken || '');
          activePollSecret = String(data.pollSecret || '');
          if (typeof data.maintenanceMode === 'boolean') serverMaintenanceMode = data.maintenanceMode;
          const expiresMs = Date.parse(data.expiresAt) || (Date.now() + 120000);
          body.innerHTML = `
            ${serverMaintenanceMode ? '<div class="fiber-maintenance-banner text-left"><i data-lucide="alert-triangle" class="w-4 h-4"></i><span>409 - Server maintenance is in the way. Only Admin approvals can sign in right now.</span></div>' : ''}
            <div class="fiber-qr-frame">${data.qrSvg}</div>
            <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">Scan with your phone camera to approve with <strong>Microsoft Authenticator</strong> (<strong>FiberOPS</strong>) — <strong>no Employee ID or Password required</strong>.</p>
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span id="qr-login-status-text">Waiting for Microsoft Auth…</span>
              <span id="qr-login-countdown" class="font-mono text-slate-500 dark:text-slate-400"></span>
            </div>
            <form id="qr-modal-totp-form" class="pt-3 mt-1 border-t border-slate-200 dark:border-slate-700 space-y-2 text-left">
              <label class="block">
                <span class="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1 text-center">Or enter the 6-digit code under FiberOPS</span>
                <input id="qr-modal-totp-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required placeholder="000000" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-center font-mono text-xl font-bold tracking-[0.35em]" />
              </label>
              <div id="qr-modal-totp-error" class="hidden text-[11px] font-semibold text-rose-600 dark:text-rose-400 text-center"></div>
              <button type="submit" id="qr-modal-totp-submit" class="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">Sign In with 6-Digit Code</button>
            </form>
            <button type="button" id="qr-go-setup-btn" class="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline">${data.enrolledCount === 0 ? 'First time? Click here to Setup FiberOPS & Secret Key →' : 'Need to link a phone? Setup FiberOPS & Secret Key →'}</button>`;
          if (window.lucide) lucide.createIcons({ nodes: [body] });
          document.getElementById('qr-go-setup-btn')?.addEventListener('click', renderSetupStep1);

          const totpInput = document.getElementById('qr-modal-totp-code');
          totpInput?.addEventListener('input', () => { totpInput.value = totpInput.value.replace(/\D/g, '').slice(0, 6); });
          document.getElementById('qr-modal-totp-form')?.addEventListener('submit', async e => {
            e.preventDefault();
            const code = String(totpInput?.value || '').trim();
            const errEl = document.getElementById('qr-modal-totp-error');
            const submitBtn = document.getElementById('qr-modal-totp-submit');
            errEl.classList.add('hidden');
            submitBtn.disabled = true;
            submitBtn.textContent = 'Verifying…';
            try {
              const result = await apiRequest('/api/auth/ms-auth/login', {
                method: 'POST',
                body: JSON.stringify({ code })
              });
              closed = true;
              stopQrLoginTimers();
              setAuthenticated(result);
              closeModal();
              render();
              promptInstallOrRebindOnPhone();
              showToast(`Signed in via Microsoft Authenticator as ${result.user.name}`);
            } catch (error) {
              submitBtn.disabled = false;
              submitBtn.textContent = 'Sign In with 6-Digit Code';
              const msg = error.message || 'Invalid Microsoft Authenticator code.';
              errEl.textContent = msg;
              errEl.classList.remove('hidden');
              showToast(msg, 'error');
            }
          });

          const updateCountdown = () => {
            const el = document.getElementById('qr-login-countdown');
            if (!el) return;
            const remaining = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
            const mins = Math.floor(remaining / 60);
            const secs = String(remaining % 60).padStart(2, '0');
            el.textContent = `${mins}:${secs}`;
            if (remaining <= 0) {
              stopQrLoginTimers();
              const statusEl = document.getElementById('qr-login-status-text');
              if (statusEl) statusEl.textContent = 'QR expired — click Refresh QR';
            }
          };
          updateCountdown();
          qrLoginCountdownTimer = setInterval(updateCountdown, 1000);

          qrLoginPollTimer = setInterval(async () => {
            if (closed || mode !== 'signin' || !activeToken || !activePollSecret) return;
            try {
              const resp = await fetch(`/api/auth/qr/status?token=${encodeURIComponent(activeToken)}`, {
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { 'X-QR-Poll-Secret': activePollSecret }
              });
              const result = await resp.json().catch(() => ({}));
              if (closed) return;
              if (resp.status === 409) {
                closed = true;
                stopQrLoginTimers();
                const msg = result.error || MAINTENANCE_ERROR_TEXT;
                setMaintenanceMeta({ ...result, maintenanceMode: true });
                closeModal();
                renderMaintenancePage({
                  reason: 'qr',
                  message: msg,
                  updatedAt: result.maintenanceUpdatedAt || serverMaintenanceMeta.updatedAt || '',
                  updatedBy: result.maintenanceUpdatedBy || serverMaintenanceMeta.updatedBy || ''
                });
                return;
              }
              if (result.status === 'expired') {
                stopQrLoginTimers();
                const statusEl = document.getElementById('qr-login-status-text');
                if (statusEl) statusEl.textContent = 'QR expired — click Refresh QR';
                return;
              }
              if (resp.ok && result.status === 'approved' && result.user && result.state) {
                closed = true;
                stopQrLoginTimers();
                closeModal();
                const welcomeMsg = getRandomLoginMessage(result.user);
                await triggerDustSwitch(() => {
                  setAuthenticated(result);
                  render();
                }, { exitSelector: '#fiber-orbis-card', enterSelector: '#app', label: welcomeMsg });
                promptInstallOrRebindOnPhone();
                showToast(welcomeMsg);
              }
            } catch (_) { /* Retry on next poll cycle while QR remains valid. */ }
          }, 1000);
        } catch (error) {
          if (closed) return;
          body.innerHTML = `<div class="py-6 text-xs text-rose-600 dark:text-rose-400 font-semibold">${esc(error.message || 'Unable to generate QR login code.')}</div>`;
        }
      };

      document.getElementById('qr-tab-signin')?.addEventListener('click', loadChallenge);
      document.getElementById('qr-tab-setup')?.addEventListener('click', renderSetupStep1);
      document.getElementById('qr-login-refresh-btn')?.addEventListener('click', loadChallenge);
      if (mode === 'setup') renderSetupStep1();
      else await loadChallenge();
    }

    function renderQrApprovePage() {
      const app = preparePublicAppLayout();
      const token = String(new URLSearchParams(location.search).get('token') || '').trim();
      const bindThemeToggle = () => {
        const toggle = document.getElementById('qr-approve-theme-toggle');
        const syncLabel = () => {
          const dark = getTheme() === 'dark';
          if (toggle) {
            toggle.innerHTML = dark ? '<i data-lucide="sun" class="w-4 h-4"></i><span>Day mode</span>' : '<i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span>';
            toggle.setAttribute('aria-pressed', String(!dark));
            if (window.lucide) lucide.createIcons({ nodes: [toggle] });
          }
        };
        if (toggle) toggle.onclick = () => { applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true); syncLabel(); };
        syncLabel();
      };
      const goToLogin = () => {
        try { history.replaceState({}, '', '/'); } catch (_) {}
        renderLoginPage();
      };

      app.innerHTML = `
        <section class="fiber-aurora-login" aria-label="FiberOps Microsoft Authenticator approval">
          <div class="fiber-orbis-backdrop" aria-hidden="true">
            <span class="fiber-orbis-sphere sphere-lg"></span>
            <span class="fiber-orbis-sphere sphere-sm"></span>
          </div>
          <button id="qr-approve-theme-toggle" type="button" class="fiber-aurora-theme-toggle" aria-label="Switch day or night mode"><i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span></button>
          <main class="fiber-aurora-stage">
            <section class="fiber-signup-card" aria-labelledby="fiber-qr-approve-title">
              <div class="fiber-signup-brand">
                <div class="fiber-signup-logo"><img src="/assets/fiberops-logo.png" alt="FiberOps logo"></div>
                <div>
                  <p class="fiber-aurora-kicker" style="margin-bottom:2px;">Microsoft Authenticator</p>
                  <h1 id="fiber-qr-approve-title" style="color:var(--orbis-ink);font-size:22px;line-height:1.15;font-weight:800;letter-spacing:-.03em;margin:0;">Approve with 6-Digit Code</h1>
                </div>
              </div>
              ${serverMaintenanceMode ? `<div class="fiber-maintenance-banner" role="alert"><i data-lucide="alert-triangle" class="w-4 h-4"></i><div>409 - Server maintenance is in the way.<div style="font-weight:500;opacity:.9;margin-top:2px;">Administrator approvals remain available.</div></div></div>` : ''}
              <div id="qr-approve-content">
                ${!token ? `
                  <div class="fiber-signup-notice" style="margin-bottom:14px;">
                    <i data-lucide="alert-circle" class="w-4 h-4"></i>
                    <span>This QR login link is missing a valid token. Open the login screen on your computer and scan a fresh QR code.</span>
                  </div>
                  <button type="button" id="qr-approve-back-login" class="fiber-aurora-submit"><span>Go to Sign In</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
                ` : `
                  <div id="qr-approve-auto-status" class="py-4 text-center space-y-2">
                    <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-200 text-xs font-semibold">
                      <span class="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                      <span>Checking bound phone…</span>
                    </div>
                  </div>
                  <div id="qr-approve-fallback" class="hidden">
                    <p style="color:var(--orbis-muted);font-size:13px;line-height:1.5;margin:0 0 14px;">First time on this phone? Enter the 6-digit code under <strong>FiberOPS</strong> in <strong>Microsoft Authenticator</strong> once to bind this phone. Future QR scans will log you in instantly — <strong>no ID, password, or code needed</strong>.</p>
                    <div id="qr-approve-error" class="hidden mb-3 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-700 px-3 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"></div>
                    <form id="qr-approve-form" class="fiber-aurora-form">
                      <div class="fiber-aurora-field">
                        <label for="qr-approve-code">FiberOPS Code (Microsoft Authenticator)</label>
                        <div class="fiber-aurora-input-wrap">
                          <i data-lucide="shield-check" aria-hidden="true"></i>
                          <input id="qr-approve-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required placeholder="000000" style="text-align:center;font-family:ui-monospace,monospace;font-size:22px;font-weight:800;letter-spacing:0.35em;" />
                        </div>
                      </div>
                      <button id="qr-approve-submit-btn" type="submit" class="fiber-aurora-submit"><span class="qr-approve-btn-label">Bind Phone &amp; Sign In Desktop</span><i data-lucide="check-circle-2" class="w-4 h-4"></i></button>
                    </form>
                    <div class="fiber-signup-notice" style="margin-top:14px;">
                      <i data-lucide="info" class="w-4 h-4"></i>
                      <span>Not set up yet? On your computer click <strong>Scan QR / Microsoft Auth → Setup FiberOPS</strong> to generate your Account Name &amp; Secret Key.</span>
                    </div>
                  </div>
                  <div class="fiber-aurora-footer" style="margin-top:14px;justify-content:center;">
                    <button type="button" id="qr-approve-back-login" class="fiber-orbis-inline-swap fiber-orbis-inline-swap--compact"><i data-lucide="arrow-left" class="w-3.5 h-3.5"></i><span>Back to sign in</span></button>
                  </div>
                `}
              </div>
            </section>
          </main>
        </section>`;
      applyTheme(getTheme(), false);
      if (window.lucide) lucide.createIcons({ nodes: [app] });
      bindThemeToggle();
      document.getElementById('qr-approve-back-login')?.addEventListener('click', goToLogin);

      const showApprovedState = (data, headline) => {
        const content = document.getElementById('qr-approve-content');
        if (!content) return;
        content.innerHTML = `
          <div class="space-y-4">
            <div class="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-left space-y-1.5">
              <div class="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm"><i data-lucide="check-circle-2" class="w-4 h-4"></i><span>${esc(headline)}</span></div>
              <p class="text-xs text-emerald-800 dark:text-emerald-200">${esc(data.message || 'Your desktop session is now signing in.')}</p>
              <p class="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300">Linked Device: ${esc(data.deviceLabel || 'MS-AUTH')}</p>
            </div>
            <p class="text-xs text-center" style="color:var(--orbis-muted);">You can return to your computer now. Your workspace is opening automatically.</p>
            <button type="button" id="qr-approve-done-login" class="fiber-aurora-submit"><span>Go to Sign In</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
          </div>`;
        if (window.lucide) lucide.createIcons({ nodes: [content] });
        document.getElementById('qr-approve-done-login')?.addEventListener('click', goToLogin);
      };

      const revealFallback = (errMsg = '') => {
        document.getElementById('qr-approve-auto-status')?.classList.add('hidden');
        document.getElementById('qr-approve-fallback')?.classList.remove('hidden');
        if (errMsg) {
          const errBox = document.getElementById('qr-approve-error');
          if (errBox) { errBox.textContent = errMsg; errBox.classList.remove('hidden'); }
        }
      };

      if (token) {
        (async () => {
          try {
            const resp = await fetch('/api/auth/qr/auto-approve', {
              method: 'POST',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token })
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok && data.approved) {
              showApprovedState(data, 'Instant QR Sign-In Complete');
              showToast(data.message || 'Desktop signed in!');
              return;
            }
            if (!resp.ok) {
              const msg = data.error || 'Unable to verify QR code.';
              revealFallback(msg);
              showToast(msg, 'error');
              return;
            }
            revealFallback();
          } catch (_) {
            revealFallback();
          }
        })();
      }

      const codeInput = document.getElementById('qr-approve-code');
      codeInput?.addEventListener('input', () => { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6); });

      const form = document.getElementById('qr-approve-form');
      if (form) form.onsubmit = async e => {
        e.preventDefault();
        const code = String(codeInput?.value || '').trim();
        const btn = document.getElementById('qr-approve-submit-btn');
        const label = btn.querySelector('.qr-approve-btn-label');
        const errBox = document.getElementById('qr-approve-error');
        errBox.classList.add('hidden');
        errBox.textContent = '';
        btn.disabled = true;
        label.textContent = 'Verifying…';
        try {
          const data = await apiRequest('/api/auth/qr/approve', {
            method: 'POST',
            body: JSON.stringify({ token, code })
          });
          const content = document.getElementById('qr-approve-content');
          if (content) {
            content.innerHTML = `
              <div class="space-y-4">
                <div class="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-left space-y-1.5">
                  <div class="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm"><i data-lucide="check-circle-2" class="w-4 h-4"></i><span>Approved via Microsoft Authenticator</span></div>
                  <p class="text-xs text-emerald-800 dark:text-emerald-200">${esc(data.message || 'Your desktop session is now signing in.')}</p>
                  <p class="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300">Linked Device: ${esc(data.deviceLabel || 'MS-AUTH')}</p>
                </div>
                <p class="text-xs text-center" style="color:var(--orbis-muted);">You can return to your computer now. It will open your workspace automatically.</p>
                <button type="button" id="qr-approve-done-login" class="fiber-aurora-submit"><span>Go to Sign In</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
              </div>`;
            if (window.lucide) lucide.createIcons({ nodes: [content] });
            document.getElementById('qr-approve-done-login')?.addEventListener('click', goToLogin);
          }
          showToast(data.message || 'Approved via Microsoft Authenticator!');
        } catch (error) {
          btn.disabled = false;
          label.textContent = 'Verify & Sign In Desktop';
          const msg = error.message || 'Unable to verify Microsoft Authenticator code.';
          errBox.textContent = msg;
          errBox.classList.remove('hidden');
          showToast(msg, 'error');
        }
      };
    }

    function renderSignupPage() {
      if (location.pathname !== '/signup') {
        try { history.replaceState({}, '', '/signup'); } catch (_) {}
      }
      const app = preparePublicAppLayout();
      const bindThemeToggle = () => {
        const toggle = document.getElementById('signup-theme-toggle');
        const syncLabel = () => {
          const dark = getTheme() === 'dark';
          if (toggle) {
            toggle.innerHTML = dark ? '<i data-lucide="sun" class="w-4 h-4"></i><span>Day mode</span>' : '<i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span>';
            toggle.setAttribute('aria-pressed', String(!dark));
            toggle.title = dark ? 'Switch to Day mode' : 'Switch to Night mode';
            if (window.lucide) lucide.createIcons({ nodes: [toggle] });
          }
        };
        if (toggle) toggle.onclick = () => { applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true); syncLabel(); };
        syncLabel();
      };
      const goBackToLogin = () => {
        if (location.pathname === '/signup') {
          try { history.replaceState({}, '', '/'); } catch (_) {}
        }
        renderLoginPage();
      };

      const renderForm = () => {
        app.innerHTML = `
          <section class="fiber-aurora-login" aria-label="FiberOps new user signup">
            <div class="fiber-orbis-backdrop" aria-hidden="true">
              <span class="fiber-orbis-sphere sphere-lg"></span>
              <span class="fiber-orbis-sphere sphere-sm"></span>
            </div>
            <button id="signup-theme-toggle" type="button" class="fiber-aurora-theme-toggle" aria-label="Switch day or night mode"><i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span></button>
            <main class="fiber-aurora-stage">
              <section class="fiber-signup-card" aria-labelledby="fiber-signup-title">
                <div class="fiber-signup-brand">
                  <div class="fiber-signup-logo"><img src="/assets/fiberops-logo.png" alt="FiberOps logo"></div>
                  <div>
                    <p class="fiber-aurora-kicker" style="margin-bottom:2px;">FiberOps · New Account</p>
                    <h1 id="fiber-signup-title" style="color:var(--orbis-ink);font-size:24px;line-height:1.15;font-weight:800;letter-spacing:-.03em;margin:0;">Apply for access</h1>
                  </div>
                </div>
                <p style="color:var(--orbis-muted);font-size:13px;line-height:1.5;margin:0 0 18px;">Complete the application below to receive your one-time password (OTP). Your account will be created as a <strong>User</strong> with login revoked until an Admin approves it.</p>
                <form id="page-signup-form" class="fiber-aurora-form">
                  <div class="fiber-aurora-field">
                    <label for="fiber-signup-name">Full Name *</label>
                    <div class="fiber-aurora-input-wrap"><i data-lucide="user-round" aria-hidden="true"></i><input id="fiber-signup-name" name="name" required minlength="2" maxlength="100" autocomplete="name" placeholder="Enter your full name" /></div>
                  </div>
                  <div class="fiber-signup-grid">
                    <div class="fiber-aurora-field">
                      <label for="fiber-signup-employee">Employee ID *</label>
                      <div class="fiber-aurora-input-wrap"><i data-lucide="id-card" aria-hidden="true"></i><input id="fiber-signup-employee" name="employeeId" required minlength="3" maxlength="40" pattern="[A-Za-z0-9_-]{3,40}" autocomplete="off" placeholder="e.g. EMP-106" style="text-transform:uppercase;" /></div>
                    </div>
                    <div class="fiber-aurora-field">
                      <label for="fiber-signup-initials">Initials *</label>
                      <div class="fiber-aurora-input-wrap"><input id="fiber-signup-initials" name="initials" required minlength="1" maxlength="4" pattern="[A-Za-z0-9]+(\\.[A-Za-z0-9]+)*" autocomplete="off" placeholder="e.g. A.M" style="text-transform:uppercase;text-align:center;" /></div>
                    </div>
                  </div>
                  <div class="fiber-aurora-field">
                    <label for="fiber-signup-location">Location *</label>
                    <div class="fiber-aurora-input-wrap"><i data-lucide="map-pin" aria-hidden="true"></i><select id="fiber-signup-location" name="location" required>${locationOptionsMarkup('', 'Select your office location')}</select></div>
                  </div>
                  <div class="fiber-signup-notice">
                    <i data-lucide="shield-check" class="w-4 h-4"></i>
                    <span>After applying, save the OTP shown on the next screen. You can sign in once an Admin restores your login access.</span>
                  </div>
                  <button id="signup-submit-btn" type="submit" class="fiber-aurora-submit"><span class="signup-btn-label">Submit Application &amp; Get OTP</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
                </form>
                <div class="fiber-aurora-footer" style="margin-top:16px;justify-content:center;">
                  <button type="button" id="signup-back-login" class="fiber-orbis-inline-swap fiber-orbis-inline-swap--compact"><i data-lucide="arrow-left" class="w-3.5 h-3.5"></i><span>Already have an account? Back to sign in</span></button>
                </div>
              </section>
            </main>
          </section>`;
        applyTheme(getTheme(), false);
        if (window.lucide) lucide.createIcons({ nodes: [app] });
        bindThemeToggle();
        document.getElementById('signup-back-login')?.addEventListener('click', goBackToLogin);
        document.getElementById('page-signup-form').onsubmit = async e => {
          e.preventDefault();
          const form = e.currentTarget;
          const fd = new FormData(form);
          const payload = {
            name: String(fd.get('name') || '').trim(),
            initials: String(fd.get('initials') || '').trim().toUpperCase(),
            employeeId: String(fd.get('employeeId') || '').trim().toUpperCase(),
            location: String(fd.get('location') || '').trim()
          };
          if (!OFFICE_LOCATIONS.includes(payload.location)) {
            return showToast('Please select an office location.', 'error');
          }
          const btn = document.getElementById('signup-submit-btn');
          const label = btn.querySelector('.signup-btn-label');
          btn.disabled = true;
          label.textContent = 'Submitting application…';
          try {
            const data = await apiRequest('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) });
            showToast('Application submitted! Save your OTP below.');
            renderSuccess(data);
          } catch (error) {
            btn.disabled = false;
            label.textContent = 'Submit Application & Get OTP';
            showToast(error.message, 'error');
          }
        };
      };

      const renderSuccess = data => {
        const usr = data.user || {};
        const otp = String(data.otp || '');
        const summaryText = `FiberOps Account Application\nName: ${usr.name || ''}\nEmployee ID: ${usr.employeeId || ''}\nInitials: ${usr.initials || ''}\nLocation: ${usr.location || ''}\nOne-Time Password (OTP): ${otp}`;
        app.innerHTML = `
          <section class="fiber-aurora-login" aria-label="FiberOps signup confirmation">
            <div class="fiber-orbis-backdrop" aria-hidden="true">
              <span class="fiber-orbis-sphere sphere-lg"></span>
              <span class="fiber-orbis-sphere sphere-sm"></span>
            </div>
            <button id="signup-theme-toggle" type="button" class="fiber-aurora-theme-toggle" aria-label="Switch day or night mode"><i data-lucide="moon" class="w-4 h-4"></i><span>Night mode</span></button>
            <main class="fiber-aurora-stage">
              <section class="fiber-signup-card" aria-labelledby="fiber-signup-done-title" style="display:grid;gap:16px;">
                <div class="fiber-signup-brand" style="margin-bottom:0;">
                  <div class="fiber-signup-logo" style="background:rgba(16,185,129,.14);border-color:rgba(16,185,129,.35);color:#10b981;"><i data-lucide="check-circle-2" class="w-6 h-6"></i></div>
                  <div>
                    <p class="fiber-aurora-kicker" style="margin-bottom:2px;color:#10b981;">Application Submitted</p>
                    <h1 id="fiber-signup-done-title" style="color:var(--orbis-ink);font-size:22px;line-height:1.15;font-weight:800;letter-spacing:-.03em;margin:0;">Save your one-time OTP</h1>
                  </div>
                </div>
                <div class="fiber-signup-summary">
                  <div><span>Full Name</span><strong>${esc(usr.name || '')}</strong></div>
                  <div><span>Employee ID</span><strong style="font-family:ui-monospace,monospace;">${esc(usr.employeeId || '')}</strong></div>
                  <div><span>Initials</span><strong>${esc(usr.initials || '')}</strong></div>
                  <div><span>Location</span><strong>${esc(usr.location || '')}</strong></div>
                  <div><span>Account Role</span><strong>User</strong></div>
                  <div><span>Login State</span><span class="fiber-signup-status-pill">REVOKED · Pending Approval</span></div>
                </div>
                <div>
                  <label style="display:block;color:var(--orbis-label);font-size:12px;font-weight:600;margin:0 0 6px 2px;">Your One-Time Password (OTP)</label>
                  <div class="fiber-otp-box" id="signup-otp-value">${esc(otp)}</div>
                </div>
                <div class="fiber-signup-actions">
                  <button type="button" id="copy-signup-otp" class="fiber-signup-secondary-btn"><i data-lucide="copy" class="w-4 h-4"></i><span>Copy OTP</span></button>
                  <button type="button" id="copy-signup-all" class="fiber-signup-secondary-btn"><i data-lucide="clipboard-list" class="w-4 h-4"></i><span>Copy Details</span></button>
                </div>
                <div class="fiber-signup-notice">
                  <i data-lucide="clock" class="w-4 h-4"></i>
                  <span>This OTP will not be shown again. Your profile is created with login access <strong>revoked</strong>. After an Admin approves and restores your access, sign in with your Employee ID and this OTP, then set your own password.</span>
                </div>
                <button type="button" id="signup-done-login" class="fiber-aurora-submit"><span>Back to Sign In</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
              </section>
            </main>
          </section>`;
        applyTheme(getTheme(), false);
        if (window.lucide) lucide.createIcons({ nodes: [app] });
        bindThemeToggle();
        document.getElementById('copy-signup-otp')?.addEventListener('click', () => copyText(otp));
        document.getElementById('copy-signup-all')?.addEventListener('click', () => copyText(summaryText));
        document.getElementById('signup-done-login')?.addEventListener('click', goBackToLogin);
      };

      renderForm();
    }

    function renderSetPasswordPage(u) {
      const app = preparePublicAppLayout();
      app.innerHTML = `
        <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-100 p-4">
          <div class="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 sm:p-8">
            <div class="flex items-center gap-3 mb-5">
              <div class="w-11 h-11 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
                <i data-lucide="key-round" class="w-6 h-6"></i>
              </div>
              <div>
                <h1 class="text-lg font-bold text-slate-900">Set Your Own Password</h1>
                <p class="text-xs text-slate-500">${esc(u.name)} (${esc(u.employeeId)}) • First-time or reset login</p>
              </div>
            </div>
            <p class="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4">
              Your account is using a temporary password. Create a private password to continue.
            </p>
            <form id="set-own-password-form" class="space-y-4">
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">New Password *</label>
                <input name="newPassword" type="password" required placeholder="Enter a new password" class="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                <p class="text-[11px] text-slate-500 mt-1">Any length is accepted. It cannot be blank or consist only of consecutive numbers.</p>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password *</label>
                <input name="confirmPassword" type="password" required placeholder="Confirm your new password" class="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>
              <div class="flex gap-2">
                <button type="button" id="cancel-set-pw-btn" class="px-4 py-2.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50">Sign Out</button>
                <button type="submit" class="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold shadow-xs">Save Password & Continue</button>
              </div>
            </form>
          </div>
        </div>
      `;
      if (window.lucide) lucide.createIcons({ nodes: [app] });
      document.getElementById('cancel-set-pw-btn').onclick = async () => {
        try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch (_) {}
        currentSessionUser = null;
        assignmentNotificationQueue = [];
        clearTimeout(assignmentPopupTimer);
        state.currentUserId = null;
        if (socket) { socket.disconnect(); socket = null; }
        renderLoginPage();
      };
      document.getElementById('set-own-password-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const np = fd.get('newPassword');
        const cp = fd.get('confirmPassword');
        const passwordError = passwordValidationMessage(np);
        if (passwordError) {
          showToast(passwordError, 'error');
          return;
        }
        if (np !== cp) {
          showToast('Passwords do not match', 'error');
          return;
        }
        try {
          const data = await apiRequest('/api/auth/password', { method: 'POST', body: JSON.stringify({ newPassword: np }) });
          currentSessionUser = data.user;
          applyServerState(data.state, true);
          startSocket();
          render();
          showToast('Your password has been updated.');
        } catch (error) { showToast(error.message, 'error'); }
      };
    }

    function getTheme() { return localStorage.getItem('fiberops-theme') === 'dark' ? 'dark' : 'light'; }
    function updateChartTheme(selected) {
      if (!window.Chart) return;
      const isDark = selected === 'dark';
      const textColor = isDark ? '#b7c6da' : '#64748b';
      const gridColor = isDark ? 'rgba(148,163,184,.16)' : 'rgba(100,116,139,.12)';
      Chart.defaults.color = textColor;
      const liveCharts = [];
      for (const chart of chartInstances || []) {
        if (!chart || !chart.canvas || !chart.canvas.isConnected || !chart.ctx) {
          try { if (chart && typeof chart.destroy === 'function') chart.destroy(); } catch (_) {}
          continue;
        }
        try {
          const chartType = chart.config && chart.config.type;
          const isRadial = chartType === 'doughnut' || chartType === 'pie';
          if (!isRadial && chart.options && chart.options.scales) {
            for (const axis of Object.values(chart.options.scales)) {
              if (!axis || typeof axis !== 'object') continue;
              if (!axis.ticks || typeof axis.ticks !== 'object') axis.ticks = {};
              axis.ticks.color = textColor;
              if (!axis.grid || typeof axis.grid !== 'object') axis.grid = {};
              axis.grid.color = gridColor;
              if (!axis.border || typeof axis.border !== 'object') axis.border = {};
              axis.border.color = gridColor;
              if (axis.title && typeof axis.title === 'object') axis.title.color = textColor;
            }
          }
          if (chart.options && chart.options.plugins && chart.options.plugins.legend) {
            if (!chart.options.plugins.legend.labels || typeof chart.options.plugins.legend.labels !== 'object') {
              chart.options.plugins.legend.labels = {};
            }
            chart.options.plugins.legend.labels.color = textColor;
          }
          if (chart.options && chart.options.plugins && chart.options.plugins.tooltip) {
            chart.options.plugins.tooltip.backgroundColor = isDark ? '#09111f' : '#0f172a';
            chart.options.plugins.tooltip.borderColor = isDark ? '#334155' : 'rgba(15,23,42,.08)';
            chart.options.plugins.tooltip.borderWidth = 1;
          }
          chart.update('none');
          liveCharts.push(chart);
        } catch (_) {
          try { chart.destroy(); } catch (__) {}
        }
      }
      chartInstances = liveCharts;
    }

    let mobileMoreOpen = false;
    function setMobileMoreOpen(open) {
      mobileMoreOpen = Boolean(open);
      const sheet = document.getElementById('fiber-mobile-more-sheet');
      const backdrop = document.getElementById('fiber-mobile-more-backdrop');
      const btn = document.getElementById('fiber-mobile-more-btn');
      if (sheet) {
        sheet.classList.toggle('is-open', mobileMoreOpen);
        sheet.setAttribute('aria-hidden', mobileMoreOpen ? 'false' : 'true');
      }
      if (backdrop) backdrop.classList.toggle('is-open', mobileMoreOpen);
      if (btn) {
        btn.setAttribute('aria-expanded', mobileMoreOpen ? 'true' : 'false');
        const moreActive = ['current-work', 'calendar', 'forecast', 'attendance', 'guidelines', 'activity', 'admin', 'profile'].includes(state.activeTab);
        btn.classList.toggle('is-active', moreActive || mobileMoreOpen);
      }
    }

    function applyTheme(theme, animate = true) {
      const selected = theme === 'dark' ? 'dark' : 'light';
      document.documentElement.dataset.theme = selected;
      document.documentElement.style.colorScheme = selected;
      localStorage.setItem('fiberops-theme', selected);
      if (animate) document.documentElement.classList.add('fiber-theme-transition');
      const button = document.getElementById('theme-toggle-btn');
      if (button) {
        button.innerHTML = selected === 'dark' ? '<i data-lucide="sun" class="w-4 h-4"></i><span class="hidden sm:inline">Day</span>' : '<i data-lucide="moon" class="w-4 h-4"></i><span class="hidden sm:inline">Night</span>';
        if (window.lucide) lucide.createIcons({ nodes: [button] });
      }
      const mobileButton = document.getElementById('mobile-theme-toggle-btn');
      if (mobileButton) {
        mobileButton.innerHTML = selected === 'dark' ? '<i data-lucide="sun" class="w-4 h-4"></i><span>Day Mode</span>' : '<i data-lucide="moon" class="w-4 h-4"></i><span>Night Mode</span>';
        if (window.lucide) lucide.createIcons({ nodes: [mobileButton] });
      }
      updateChartTheme(selected);
      if (animate) window.setTimeout(() => document.documentElement.classList.remove('fiber-theme-transition'), 650);
    }
    function resolvePreferenceUserId(explicitUserId) {
      if (explicitUserId) return explicitUserId;
      return (currentSessionUser && currentSessionUser.id) || (state && state.currentUserId) || null;
    }
    function sidebarStorageKey(userId) {
      return userId ? `fiberops-sidebar-collapsed:${String(userId)}` : 'fiberops-sidebar-collapsed';
    }
    function getStoredSidebarCollapsed(userId) {
      const targetUserId = userId === undefined ? resolvePreferenceUserId() : userId;
      try {
        if (targetUserId) {
          const perUser = localStorage.getItem(sidebarStorageKey(targetUserId));
          if (perUser === '1' || perUser === '0') return perUser === '1';
        }
        return false;
      } catch (_) {
        return false;
      }
    }
    function setStoredSidebarCollapsed(collapsed, userId) {
      const targetUserId = userId === undefined ? resolvePreferenceUserId() : userId;
      const flag = collapsed ? '1' : '0';
      try {
        if (targetUserId) localStorage.setItem(sidebarStorageKey(targetUserId), flag);
        else localStorage.setItem('fiberops-sidebar-collapsed', flag);
      } catch (_) {}
    }
    function applySidebarCollapsed(collapsed, options = {}) {
      const selected = Boolean(collapsed);
      if (typeof state === 'object' && state) state.sidebarCollapsed = selected;
      const appShell = document.getElementById('app');
      if (appShell && !appShell.classList.contains('fiber-public-page')) {
        appShell.classList.toggle('fiber-sidebar-collapsed', selected);
      }
      if (options.persistLocal !== false) setStoredSidebarCollapsed(selected);
      const button = document.getElementById('sidebar-collapse-toggle');
      if (button) {
        const nextTitle = selected ? 'Expand sidebar' : 'Collapse sidebar';
        if (button.title !== nextTitle) button.title = nextTitle;
        button.setAttribute('aria-label', nextTitle);
        button.setAttribute('aria-expanded', String(!selected));
        const expectedIcon = selected ? 'panel-left-open' : 'panel-left-close';
        if (button.dataset.sidebarIcon !== expectedIcon) {
          button.dataset.sidebarIcon = expectedIcon;
          button.innerHTML = `<i data-lucide="${expectedIcon}" class="w-4 h-4"></i>`;
          if (window.lucide) lucide.createIcons({ nodes: [button] });
        }
      }
    }
    function densityStorageKey(userId) {
      return userId ? `fiberops-table-density:${String(userId)}` : 'fiberops-table-density';
    }
    function getTableDensity(userId) {
      const targetUserId = userId === undefined ? resolvePreferenceUserId() : userId;
      try {
        if (targetUserId) {
          const perUser = localStorage.getItem(densityStorageKey(targetUserId));
          if (perUser === 'compact' || perUser === 'comfortable') return perUser;
        }
        return localStorage.getItem('fiberops-table-density') === 'compact' ? 'compact' : 'comfortable';
      } catch (_) {
        return 'comfortable';
      }
    }
    function applyTableDensity(density = getTableDensity(), options = {}) {
      const selected = density === 'compact' ? 'compact' : 'comfortable';
      const userId = resolvePreferenceUserId(options.userId);
      document.documentElement.dataset.density = selected;
      if (typeof state === 'object' && state) state.tableDensity = selected;
      try {
        if (userId) localStorage.setItem(densityStorageKey(userId), selected);
        localStorage.setItem('fiberops-table-density', selected);
      } catch (_) {}
      document.querySelectorAll('[data-set-density]').forEach(button => {
        const active = button.dataset.setDensity === selected;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }
    function saveWorkspacePreferences(patch = {}) {
      if (!currentSessionUser || !patch || typeof patch !== 'object') return Promise.resolve(false);
      state.viewPreferences = { ...(state.viewPreferences || {}), ...patch };
      workspacePrefPending += 1;
      workspacePrefQueue = workspacePrefQueue.then(async () => {
        try {
          const result = await apiRequest('/api/me/preferences/workspace', {
            method: 'PUT',
            body: JSON.stringify(patch)
          });
          if (result && result.preferences) state.viewPreferences = result.preferences;
          if (result && result.revision) state.revision = Math.max(Number(state.revision || 0), Number(result.revision || 0));
          return true;
        } catch (_) {
          return false;
        } finally {
          workspacePrefPending = Math.max(0, workspacePrefPending - 1);
        }
      });
      return workspacePrefQueue;
    }
    applyTheme(getTheme(), false);
    applyAccentTheme(getAccentTheme(), false);
    applyTableDensity(getTableDensity());

    function openSelfPasswordModal() {
      openModal(`<div class="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
        <div class="flex items-start justify-between gap-3 mb-5"><div><p class="text-xs font-bold uppercase tracking-wider text-blue-600">Account security</p><h3 class="text-xl font-bold text-slate-900 mt-1">Change your password</h3><p class="text-xs text-slate-500 mt-1">Update your own sign-in password securely.</p></div><button id="close-self-password" class="p-2 rounded-lg hover:bg-slate-100" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button></div>
        <form id="self-password-form" class="space-y-3">
          <div><label class="block text-xs font-semibold text-slate-700 mb-1">Current password</label><input name="currentPassword" type="password" autocomplete="current-password" required class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"></div>
          <div><label class="block text-xs font-semibold text-slate-700 mb-1">New password</label><input name="newPassword" type="password" autocomplete="new-password" required class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"><p class="text-[11px] text-slate-500 mt-1">Cannot be empty or consist only of consecutive numbers.</p></div>
          <div><label class="block text-xs font-semibold text-slate-700 mb-1">Confirm new password</label><input name="confirmPassword" type="password" autocomplete="new-password" required class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"></div>
          <div class="flex items-center justify-between gap-2 pt-2"><button type="button" id="self-forgot-auth-btn" class="text-xs font-semibold text-blue-600 hover:underline">Forgot current password?</button><div class="flex gap-2"><button type="button" id="cancel-self-password" class="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold">Cancel</button><button class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">Update password</button></div></div>
        </form></div>`);
      const close = () => closeModal();
      document.getElementById('close-self-password').onclick = close;
      document.getElementById('cancel-self-password').onclick = close;
      document.getElementById('self-forgot-auth-btn')?.addEventListener('click', () => {
        const u = getCurrentUser();
        openForgotPasswordModal(u ? u.employeeId : '');
      });
      document.getElementById('self-password-form').onsubmit = async event => {
        event.preventDefault();
        const fd = new FormData(event.currentTarget);
        const currentPassword = String(fd.get('currentPassword') || '');
        const newPassword = String(fd.get('newPassword') || '');
        if (passwordValidationMessage(newPassword)) return showToast(passwordValidationMessage(newPassword), 'error');
        if (newPassword !== fd.get('confirmPassword')) return showToast('New passwords do not match.', 'error');
        const submit = event.currentTarget.querySelector('button[type="submit"],button:not([type])');
        if (submit) submit.disabled = true;
        try {
          const data = await apiRequest('/api/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
          if (data.state) applyServerState(data.state, true);
          closeModal();
          showToast('Your password was updated successfully.');
        } catch (error) { showToast(error.message, 'error'); if (submit) submit.disabled = false; }
      };
    }

    // Filter task rows in place. This keeps the focused search element mounted,
    // so keyboard input never loses focus or caret position between keystrokes.
    function applyTaskSearchFilter(query) {
      const container = document.getElementById('task-groups-container');
      if (!container) return;
      const normalized = String(query || '').trim().toLocaleLowerCase();
      const allRows = Array.from(container.querySelectorAll('[data-task-row]'));
      const today = isoDaysOffset(0);
      let visibleTotal = 0;
      allRows.forEach(row => {
        const haystack = String(row.dataset.taskSearch || '').toLocaleLowerCase();
        const matchesSearch = !normalized || haystack.includes(normalized);
        const matchesCategory = state.categoryFilter === 'All' || row.dataset.taskCategoryValue === state.categoryFilter;
        const matchesStatus = state.statusFilter === 'All' || row.dataset.taskStatusValue === state.statusFilter;
        const matchesAssignee = state.taskAssigneeFilter === 'All' || row.dataset.taskAssigneeValue === state.taskAssigneeFilter;
        const matchesPriority = state.taskPriorityFilter === 'All' || row.dataset.taskPriorityValue === state.taskPriorityFilter;
        const due = row.dataset.taskDueValue || '';
        const matchesDue = state.taskDueFilter === 'All' || (state.taskDueFilter === 'No deadline' ? !due : state.taskDueFilter === 'Overdue' ? Boolean(due && due < today && row.dataset.taskStatusValue !== 'Completed') : state.taskDueFilter === 'Today' ? due === today : state.taskDueFilter === 'Upcoming' ? Boolean(due && due > today) : true);
        const visible = matchesSearch && matchesCategory && matchesStatus && matchesAssignee && matchesPriority && matchesDue;
        row.classList.toggle('hidden', !visible);
        if (visible) visibleTotal += 1;
      });
      container.querySelectorAll('[data-task-category-card]').forEach(card => {
        const rows = Array.from(card.querySelectorAll('[data-task-row]'));
        const visibleRows = rows.filter(row => !row.classList.contains('hidden'));
        card.classList.toggle('hidden', visibleRows.length === 0);
        const completed = visibleRows.filter(row => row.dataset.taskStatusValue === 'Completed').length;
        const count = card.querySelector('[data-task-category-count]');
        if (count) count.textContent = `${completed}/${visibleRows.length} Done`;
        const body = card.querySelector('[data-task-category-body]');
        if (body) {
          const catKey = `${state.selectedJobId || ''}:${card.dataset.taskCategoryCard || ''}`;
          const isCollapsed = Boolean(state.collapsedTaskCategories && state.collapsedTaskCategories[catKey]);
          body.classList.toggle('hidden', !normalized && isCollapsed);
        }
      });
      const empty = document.getElementById('task-search-empty-state');
      if (empty) empty.classList.toggle('hidden', visibleTotal > 0);
      const count = document.getElementById('task-search-result-count');
      if (count) {
        count.textContent = normalized ? `${visibleTotal} matching task${visibleTotal === 1 ? '' : 's'}` : '';
        count.classList.toggle('hidden', !normalized);
      }
    }

    function getTaskRecordMap(source) {
      const map = new Map();
      for (const job of source?.jobs || []) for (const task of job.tasks || []) map.set(`${job.id}::${task.id}`, { job, task });
      return map;
    }

    // Returns a list only when the snapshot changes task fields and nothing else
    // structural. Other workspace changes deliberately fall back to full render.
    const stableViewCompareCache = new WeakMap();
    function stableViewCompare(value) {
      if (Array.isArray(value)) return value.map(stableViewCompare);
      if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableViewCompare(value[key])]));
      return value;
    }
    function stableViewString(value) {
      if (value && typeof value === 'object') {
        const cached = stableViewCompareCache.get(value);
        if (cached !== undefined) return cached;
        const encoded = JSON.stringify(stableViewCompare(value));
        stableViewCompareCache.set(value, encoded);
        return encoded;
      }
      return JSON.stringify(value);
    }
    function jobScalarPropsEqual(a, b) {
      if (Object.is(a, b)) return true;
      if (!a || !b) return false;
      const keysA = Object.keys(a);
      const keysB = Object.keys(b);
      if (keysA.length !== keysB.length) return false;
      for (let i = 0; i < keysA.length; i++) {
        const key = keysA[i];
        if (key === 'tasks') continue;
        if (!Object.prototype.hasOwnProperty.call(b, key) || !fastDeepEqual(a[key], b[key])) return false;
      }
      return true;
    }

    function collectTaskOnlyChanges(previous, next) {
      if (!previous || !next || !Array.isArray(previous.jobs) || !Array.isArray(next.jobs)) return null;
      if (!fastDeepEqual(previous.users || [], next.users || [])) return null;
      if (!fastDeepEqual(previous.attendanceLogs || [], next.attendanceLogs || [])) return null;
      // Task operations may append activity entries, but must never rewrite or remove old entries.
      const stable = stableViewString;
      const oldLogs = previous.activityLogs || [], newLogs = next.activityLogs || [];
      if (newLogs.length < oldLogs.length || oldLogs.some((log, index) => stable(log) !== stable(newLogs[index]))) return null;
      const oldJobs = new Map((previous.jobs || []).map(job => [job.id, job]));
      if (oldJobs.size !== (next.jobs || []).length) return null;
      for (const job of next.jobs || []) {
        const oldJob = oldJobs.get(job.id);
        if (!oldJob || !jobScalarPropsEqual(oldJob, job)) return null;
      }
      const before = getTaskRecordMap(previous), after = getTaskRecordMap(next);
      if (before.size !== after.size) return null;
      const changes = [];
      const fields = ['status', 'assignedTo', 'filePath', 'note', 'updatedBy', 'updatedAt', 'locked'];
      for (const [key, current] of after) {
        const old = before.get(key);
        if (!old) return null;
        if (fields.some(field => String(old.task[field] ?? '') !== String(current.task[field] ?? ''))) {
          changes.push({ jobId: current.job.id, taskId: current.task.id });
        }
      }
      return changes.length ? changes : null;
    }

    function syncTaskRowUI(jobId, taskId) {
      const job = state.jobs.find(item => item.id === jobId);
      const task = job && (job.tasks || []).find(item => item.id === taskId);
      const row = document.querySelector(`[data-task-row="${CSS.escape(String(taskId))}"]`);
      if (!job || !task || !row) return;
      const user = getCurrentUser();
      const canManage = user && ['Admin', 'Moderator'].includes(user.role);
      row.dataset.taskStatusValue = task.status || '';
      row.dataset.taskCategoryValue = task.category || '';
      row.dataset.taskSearch = [task.name, task.subgroup, task.category, task.status, task.filePath, task.note].filter(Boolean).join(' ').toLowerCase();

      const statusSelect = row.querySelector('[data-task-status]');
      if (statusSelect) {
        statusSelect.value = task.status;
        const disabled = Boolean(task.locked || (!canManage && task.assignedTo && task.assignedTo !== user?.id));
        statusSelect.disabled = disabled;
        statusSelect.className = `fiber-task-status-select px-2.5 py-1 rounded-md border text-xs font-semibold ${statusBadgeClass(task.status)} ${disabled ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}`;
      }
      const assignmentSelect = row.querySelector('[data-assign-task]');
      if (assignmentSelect) assignmentSelect.value = task.assignedTo || '';
      const pathInput = row.querySelector('[data-task-path-input]');
      if (pathInput) {
        if (document.activeElement !== pathInput) pathInput.value = task.filePath || '';
        pathInput.disabled = Boolean((task.locked && !canManage) || (!canManage && task.assignedTo !== user?.id));
      }

      const noteHost = row.querySelector('[data-task-note-display]');
      if (noteHost) {
        const canClear = Boolean(task.note && (canManage || (task.assignedTo === user?.id && !task.locked)));
        noteHost.innerHTML = task.note ? `<div class="flex flex-wrap items-start gap-2 mt-1"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-block whitespace-pre-wrap"><strong>Note:</strong> ${esc(task.note)}</p>${canClear ? `<button type="button" data-clear-task-note="${esc(task.id)}" data-job-id="${esc(job.id)}" class="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:text-rose-800 border border-rose-200 bg-rose-50 hover:bg-rose-100 rounded px-2 py-1" title="Clear current note; history is retained"><i data-lucide="eraser" class="w-3 h-3"></i>Clear Note</button>` : ''}</div>` : '';
      }
      const oldAssigneeChip = row.querySelector('[data-task-assignee]');
      if (oldAssigneeChip) oldAssigneeChip.remove();
      const titleLineForAssignee = row.querySelector('[data-task-title-line]') || row.querySelector('.flex.items-center.gap-2.flex-wrap');
      if (titleLineForAssignee && task.assignedTo) titleLineForAssignee.insertAdjacentHTML('afterbegin', taskAssigneeMarkup(task, 'w-8 h-8'));
      const assignmentLabel = row.querySelector('[data-task-assignment-label]');
      if (assignmentLabel) {
        const assignedName = getUserById(task.assignedTo)?.name;
        assignmentLabel.textContent = task.assignedTo ? `Assigned to ${assignedName || 'Unavailable employee'}` : 'Unassigned · the first user to update the status will automatically own this task';
        assignmentLabel.className = `text-[11px] ${task.assignedTo ? 'text-blue-700' : 'text-slate-400'} mt-0.5`;
      }
      const updatedLabel = row.querySelector('[data-task-updated-label]');
      if (updatedLabel) updatedLabel.textContent = task.updatedBy ? `Last updated by ${task.updatedBy} • ${formatDT(task.updatedAt)}` : '';
      let lockBadge = row.querySelector('[data-task-lock-indicator]');
      const titleLine = row.querySelector('[data-task-title-line]');
      if (task.locked && !lockBadge && titleLine) {
        lockBadge = document.createElement('span');
        lockBadge.dataset.taskLockIndicator = task.id;
        lockBadge.className = 'inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded';
        lockBadge.textContent = 'Locked';
        titleLine.appendChild(lockBadge);
      } else if (!task.locked && lockBadge) lockBadge.remove();

      const pathControls = row.querySelector('[data-task-path-controls]');
      if (pathControls) {
        let copy = pathControls.querySelector('[data-task-copy-path]');
        if (task.filePath && !copy) {
          copy = document.createElement('button');
          copy.type = 'button'; copy.dataset.taskCopyPath = task.id; copy.title = 'Copy Path';
          copy.className = 'p-1.5 border border-slate-200 rounded-md hover:bg-slate-100 text-slate-600';
          copy.innerHTML = '<i data-lucide="copy" class="w-3.5 h-3.5"></i>';
          copy.onclick = () => copyText(task.filePath);
          pathControls.appendChild(copy);
        } else if (!task.filePath && copy) copy.remove();
        if (copy && task.filePath) { copy.dataset.copyPath = task.filePath; copy.onclick = () => copyText(task.filePath); }
      }

      const controls = row.querySelector('.fiber-task-row-controls');
      if (controls) {
        let revert = controls.querySelector('[data-revert-task]');
        if (task.locked && canManage && !revert) {
          revert = document.createElement('button');
          revert.type = 'button'; revert.dataset.revertTask = task.id; revert.dataset.jobId = job.id;
          revert.className = 'px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold';
          revert.textContent = 'Revert'; revert.onclick = () => revertCompletedTask(job.id, task.id);
          controls.appendChild(revert);
        } else if ((!task.locked || !canManage) && revert) revert.remove();
      }
      if (window.lucide) lucide.createIcons({ nodes: [row] });
      applyTaskSearchFilter(state.searchQuery);
      updateSelectedJobSummary(job);
    }

    function updateSelectedJobSummary(job) {
      if (!job || state.selectedJobId !== job.id) return;
      const completed = (job.tasks || []).filter(task => task.status === 'Completed').length;
      const doubts = (job.tasks || []).filter(task => ['Have Doubt', 'Need Query Raise'].includes(task.status)).length;
      const completeEl = document.querySelector('[data-job-completed-count]');
      if (completeEl) completeEl.textContent = `${completed}/${(job.tasks || []).length} Completed`;
      const doubtEl = document.querySelector('[data-job-doubt-count]');
      if (doubtEl) { doubtEl.textContent = `${doubts} Doubt/Query`; doubtEl.classList.toggle('hidden', doubts === 0); }
    }

    function updateHeaderTodoCount() {
      const count = getMyTodoTasks().filter(item => item.task.status !== 'Completed').length;
      document.querySelectorAll('[data-header-todo-count]').forEach(badge => {
        badge.textContent = count;
        if (badge.classList.contains('fiber-mobile-tab-badge')) {
          badge.classList.toggle('hidden', count <= 0);
        }
      });
    }

    function updateJobListProgress(job) {
      if (!job) return;
      const done = (job.tasks || []).filter(task => task.status === 'Completed').length;
      const doubts = (job.tasks || []).filter(task => ['Have Doubt', 'Need Query Raise'].includes(task.status)).length;
      const pct = job.tasks?.length ? Math.round(done / job.tasks.length * 100) : 0;
      const doneNode = document.querySelector(`[data-job-list-done="${CSS.escape(String(job.id))}"]`);
      const pctNode = document.querySelector(`[data-job-list-pct="${CSS.escape(String(job.id))}"]`);
      const progressNode = document.querySelector(`[data-job-list-progress="${CSS.escape(String(job.id))}"]`);
      const doubtsNode = document.querySelector(`[data-job-list-doubts="${CSS.escape(String(job.id))}"]`);
      if (doneNode) doneNode.textContent = `${done}/${(job.tasks || []).length}`;
      if (pctNode) pctNode.textContent = `${pct}%`;
      if (progressNode) progressNode.style.width = `${pct}%`;
      if (doubtsNode) { doubtsNode.textContent = `${doubts} Doubt/Query`; doubtsNode.classList.toggle('hidden', doubts === 0); }
    }

    function updateTodoSummary() {
      const all = getMyTodoTasks();
      const completed = all.filter(item => item.task.status === 'Completed').length;
      const active = all.length - completed;
      const pct = all.length ? Math.round(completed / all.length * 100) : 0;
      const activeNode = document.querySelector('[data-todo-active-count]');
      const completedNode = document.querySelector('[data-todo-completed-count]');
      const pctNode = document.querySelector('[data-todo-completion-count]');
      const progress = document.querySelector('[data-todo-progress]');
      const label = document.querySelector('[data-todo-progress-label]');
      if (activeNode) activeNode.textContent = active;
      if (completedNode) completedNode.textContent = completed;
      if (pctNode) pctNode.textContent = `${pct}%`;
      if (progress) progress.style.width = `${pct}%`;
      if (label) label.textContent = `${completed} of ${all.length} tasks`;
      document.querySelectorAll('[data-todo-filter]').forEach(button => {
        const key = button.dataset.todoFilter;
        const count = key === 'active' ? active : key === 'completed' ? completed : all.length;
        const labelText = key === 'active' ? 'Active' : key === 'completed' ? 'Completed' : 'All';
        button.textContent = `${labelText} (${count})`;
      });
    }

    function updateProfileTaskStats() {
      const user = getCurrentUser();
      if (!user) return;
      const mine = state.jobs.flatMap(job => (job.tasks || []).filter(task => task.assignedTo === user.id));
      const done = mine.filter(task => task.status === 'Completed').length;
      const assignedNode = document.querySelector('[data-profile-assigned-count]');
      const completedNode = document.querySelector('[data-profile-completed-count]');
      const pctNode = document.querySelector('[data-profile-completion-pct]');
      if (assignedNode) assignedNode.textContent = mine.length;
      if (completedNode) completedNode.textContent = done;
      if (pctNode) pctNode.textContent = `${mine.length ? Math.round(done / mine.length * 100) : 0}%`;
    }

    function refreshTodoTaskCards(changes) {
      const currentUser = getCurrentUser();
      if (!currentUser || state.activeTab !== 'todo') return;
      let needsMainRefresh = false;
      for (const change of changes || []) {
        const job = state.jobs.find(item => item.id === change.jobId);
        const task = job && (job.tasks || []).find(item => item.id === change.taskId);
        const card = document.querySelector(`[data-todo-task-card="${CSS.escape(String(change.taskId))}"]`);
        const owned = Boolean(task && task.assignedTo === currentUser.id);
        const matchesFilter = owned && (state.todoFilter === 'all' || (state.todoFilter === 'completed' ? task.status === 'Completed' : task.status !== 'Completed'));
        const q = String(state.todoSearchQuery || '').trim().toLowerCase();
        const matchesSearch = !q || [job?.projectNumber, job?.cityName, job?.state, task?.name, task?.category, task?.subgroup, task?.note].some(value => String(value || '').toLowerCase().includes(q));
        if (card && (!matchesFilter || !matchesSearch)) { card.remove(); needsMainRefresh = true; continue; }
        if (!card && matchesFilter && matchesSearch) { needsMainRefresh = true; continue; }
        if (!card || !task || !job) continue;
        const badge = card.querySelector(`[data-todo-status="${CSS.escape(String(task.id))}"]`);
        const badgeClass = task.status === 'Completed' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : ['Have Doubt', 'Need Query Raise'].includes(task.status) ? 'bg-amber-50 text-amber-700 border-amber-200' : task.status === 'QC Required' ? 'bg-violet-50 text-violet-700 border-violet-200' : 'bg-blue-50 text-blue-700 border-blue-200';
        if (badge) { badge.textContent = task.status; badge.className = `shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${badgeClass}`; }
        const note = card.querySelector(`[data-todo-note="${CSS.escape(String(task.id))}"]`);
        if (note) { note.textContent = task.note ? `Latest note: ${task.note}` : 'No additional notes.'; note.className = `text-xs ${task.note ? 'text-slate-600' : 'text-slate-400'} mt-3 line-clamp-2`; }
        const updated = card.querySelector(`[data-todo-updated="${CSS.escape(String(task.id))}"]`);
        if (updated) updated.textContent = task.updatedAt ? `Updated ${new Date(task.updatedAt).toLocaleString()}` : 'Awaiting first update';
      }
      updateTodoSummary();
      if (needsMainRefresh) {
        const main = document.getElementById('fiber-main-content');
        if (main) { main.innerHTML = renderTodoTab(); if (window.lucide) lucide.createIcons({ nodes: [main] }); bindEvents(); }
      }
    }

    function updateDashboardKpis() {
      const jobs = state.jobs || [];
      const tasks = jobs.flatMap(job => job.tasks || []);
      const totalJobs = jobs.length;
      const deliveredJobs = jobs.filter(job => job.status === 'Delivered').length;
      const completedTasks = tasks.filter(task => task.status === 'Completed').length;
      const doubtTasks = tasks.filter(task => ['Have Doubt', 'Need Query Raise'].includes(task.status)).length;
      const totalTasks = tasks.length;
      const completion = totalTasks ? Math.round(completedTasks / totalTasks * 100) : 0;
      const setText = (selector, value) => {
        const element = document.querySelector(selector);
        if (element) element.textContent = value;
      };
      setText('[data-monitor-total-jobs-value]', totalJobs.toLocaleString());
      setText('[data-monitor-delivered-jobs-value]', deliveredJobs.toLocaleString());
      setText('[data-monitor-delivered-jobs-detail]', `${totalJobs ? Math.round(deliveredJobs / totalJobs * 100) : 0}% · Click to view delivered jobs`);
      setText('[data-monitor-completion-value]', `${completion}%`);
      setText('[data-monitor-completion-detail]', `${completedTasks.toLocaleString()} of ${totalTasks.toLocaleString()} · Click to view`);
      setText('[data-monitor-doubts-value]', doubtTasks.toLocaleString());
      const doubtsButton = document.getElementById('monitor-open-doubts');
      if (doubtsButton) doubtsButton.setAttribute('aria-label', `Open ${doubtTasks} doubt and query tasks`);
    }

    function refreshTaskDependentPanels(changes = []) {
      updateHeaderTodoCount();
      const changedJobs = new Set((changes || []).map(change => change.jobId));
      changedJobs.forEach(jobId => updateJobListProgress(state.jobs.find(item => item.id === jobId)));
      if (state.activeTab === 'todo') refreshTodoTaskCards(changes);
      else if (state.activeTab === 'profile') updateProfileTaskStats();
      else if (state.activeTab === 'dashboard') {
        updateDashboardKpis();
        initDashboardCharts({ animate: false });
      }
      else if (state.activeTab === 'activity') refreshActivityLogRows();
    }

    const DEFAULT_ACTIVITY_LOG_WINDOW = 150;
    let activityLogVisibleLimit = DEFAULT_ACTIVITY_LOG_WINDOW;

    function activityLogRowsMarkup(logs) {
      return logs.slice(0, activityLogVisibleLimit).map(a => `
        <tr class="hover:bg-slate-50">
          <td data-label="Time" data-mobile-span="full" class="px-4 py-2.5 whitespace-nowrap text-slate-500">${formatDT(a.timestamp)}</td>
          <td data-label="User" class="px-4 py-2.5 font-semibold text-slate-800">${esc(a.userName)} <span class="text-[10px] text-slate-400">(${esc(a.userRole)})</span></td>
          <td data-label="Action" class="px-4 py-2.5">${esc(a.action)}</td><td data-label="Project #" class="px-4 py-2.5 font-semibold">${esc(a.projectNumber)}</td>
          <td data-label="Task" class="px-4 py-2.5">${esc(a.taskName)}</td><td data-label="Change" class="px-4 py-2.5">${esc(a.oldStatus)} → <strong>${esc(a.newStatus)}</strong></td>
          <td data-label="File Path / Note" data-mobile-span="full" class="px-4 py-2.5 max-w-xs truncate">${a.filePath ? `<span class="font-mono text-[11px] text-blue-700 block truncate">${esc(a.filePath)}</span>` : ''}${a.note ? `<span class="text-amber-800 block truncate">${esc(a.note)}</span>` : ''}</td>
        </tr>`).join('');
    }

    function activityLogFooterMarkup(total) {
      const shown = Math.min(total, activityLogVisibleLimit);
      const remaining = Math.max(0, total - shown);
      return `
        <span class="text-xs text-slate-500 tabular-nums">Showing <strong>${shown.toLocaleString()}</strong> of <strong>${total.toLocaleString()}</strong> events</span>
        ${remaining > 0 ? `<div class="flex items-center gap-2"><button type="button" data-activity-more class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold">Show ${Math.min(250, remaining)} more</button><button type="button" data-activity-all class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Show all (${total.toLocaleString()})</button></div>` : ''}
      `;
    }

    function bindActivityFooterActions() {
      document.querySelector('[data-activity-more]')?.addEventListener('click', () => {
        activityLogVisibleLimit += 250;
        refreshActivityLogRows();
      });
      document.querySelector('[data-activity-all]')?.addEventListener('click', () => {
        activityLogVisibleLimit = (state.activityLogs || []).length + 1000;
        refreshActivityLogRows();
      });
    }

    function refreshActivityLogRows() {
      const body = document.getElementById('activity-log-tbody');
      if (!body) return;
      const logs = state.activityLogs || [];
      body.innerHTML = activityLogRowsMarkup(logs);
      const footer = document.getElementById('activity-log-footer');
      if (footer) {
        footer.innerHTML = activityLogFooterMarkup(logs.length);
        bindActivityFooterActions();
      }
    }

    function refreshAfterTaskMutation(jobId, taskId) {
      syncTaskRowUI(jobId, taskId);
      refreshTaskDependentPanels([{ jobId, taskId }]);
      updateHeaderTodoCount();
    }

    // Re-rendering other SPA search fields may replace their input nodes; the
    // App-wide scroll preservation: capture vertical & horizontal scroll positions
    // for every scrolled container inside a root before replacing DOM markup, then
    // restore them immediately (and once more after layout/icons settle).
    function getScrollContainerKey(el, root, indexBySig) {
      if (el.dataset && el.dataset.scrollKey) return `k:${el.dataset.scrollKey}`;
      if (el.id) return `id:${el.id}`;
      const cls = typeof el.className === 'string'
        ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 4).join('.')
        : '';
      const base = `p:${el.tagName}:${cls}`;
      const idx = indexBySig.get(base) || 0;
      indexBySig.set(base, idx + 1);
      return `${base}#${idx}`;
    }

    function captureScrollPositions(root) {
      const entries = [];
      if (!root || typeof root.querySelectorAll !== 'function') return entries;
      const indexBySig = new Map();
      const candidates = root.querySelectorAll('*');
      for (let i = 0; i < candidates.length; i += 1) {
        const el = candidates[i];
        const key = getScrollContainerKey(el, root, indexBySig);
        const top = el.scrollTop || 0;
        const left = el.scrollLeft || 0;
        if (top > 0 || left > 0) {
          const maxTop = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
          entries.push({
            key,
            top,
            left,
            nearBottom: maxTop > 0 && (maxTop - top) <= 48
          });
        }
      }
      return entries;
    }

    function restoreScrollPositions(root, snapshot, { followBottomIds = [] } = {}) {
      if (!root || !Array.isArray(snapshot) || !snapshot.length) return;
      const followSet = new Set(followBottomIds);
      const apply = () => {
        const indexBySig = new Map();
        const byKey = new Map();
        const candidates = root.querySelectorAll('*');
        for (let i = 0; i < candidates.length; i += 1) {
          const el = candidates[i];
          const key = getScrollContainerKey(el, root, indexBySig);
          byKey.set(key, el);
        }
        for (const entry of snapshot) {
          const el = byKey.get(entry.key);
          if (!el) continue;
          if (entry.nearBottom && el.id && followSet.has(el.id)) {
            el.scrollTop = el.scrollHeight;
          } else {
            el.scrollTop = entry.top;
          }
          if (entry.left > 0) el.scrollLeft = entry.left;
        }
      };
      apply();
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(apply);
      }
    }

    // task search itself uses applyTaskSearchFilter and never needs this helper.
    function renderKeepingInputFocus(inputId, sourceInput) {
      const wasFocused = Boolean(sourceInput && document.activeElement === sourceInput);
      const selectionStart = sourceInput && typeof sourceInput.selectionStart === 'number'
        ? sourceInput.selectionStart : (sourceInput?.value || '').length;
      const selectionEnd = sourceInput && typeof sourceInput.selectionEnd === 'number'
        ? sourceInput.selectionEnd : selectionStart;
      const selectionDirection = sourceInput?.selectionDirection || 'none';
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      render();
      if (!wasFocused) return;
      const replacement = document.getElementById(inputId);
      if (!replacement) return;
      replacement.focus({ preventScroll: true });
      if (typeof replacement.setSelectionRange === 'function') {
        const end = (replacement.value || '').length;
        replacement.setSelectionRange(
          Math.min(selectionStart, end),
          Math.min(selectionEnd, end),
          selectionDirection
        );
      }
      window.scrollTo(scrollX, scrollY);
    }

    function render(options = {}) {
      closeFloatingAdminMenu();
      const preserveDashboardCharts = Boolean(options.preserveCharts && state.activeTab === 'dashboard' && chartInstances.length);
      if (!preserveDashboardCharts) destroyCharts();
      const u = getCurrentUser();
      if (!u) {
        renderLoginPage();
        return;
      }
      if (u.mustChangePassword) {
        renderSetPasswordPage(u);
        return;
      }
      const openPunch = getOpenPunch(u.id);
      const canCreateJob = u.role === 'Admin' || u.role === 'Moderator';
      const canManageUsers = u.role === 'Admin';
      const canManageShifts = u.role === 'Admin' || u.role === 'Moderator';

      const app = document.getElementById('app');
      app.classList.remove('fiber-public-page');
      const sidebarCollapsed = Boolean(state.sidebarCollapsed);
      app.classList.toggle('fiber-sidebar-collapsed', sidebarCollapsed);
      app.classList.remove('fiber-mobile-open');
      const todoCount = getMyTodoTasks().filter(item => item.task.status !== 'Completed').length;
      const shellSignature = `${u.id}:${canManageUsers ? 1 : 0}:${canManageShifts ? 1 : 0}`;
      const existingMain = document.getElementById('fiber-main-content');
      const shellMounted = Boolean(existingMain && app.dataset.shellSignature === shellSignature);
      if (shellMounted) {
        // Persistent shell mode: never tear down <header> or <aside> on tab/filter/sync updates.
        const activeTab = state.activeTab;
        const previousTab = lastRenderedTab;
        const switchingTab = Boolean(previousTab && previousTab !== activeTab);
        if (switchingTab) {
          tabScrollPositions.set(previousTab, Math.max(0, Math.round(window.scrollY || 0)));
          if (previousTab !== 'dashboard') {
            const cachedPrev = tabPanelCache.get(previousTab);
            if (cachedPrev) {
              cachedPrev.nodes = Array.from(existingMain.childNodes);
            }
          }
        }
        updateShellChrome(u, openPunch, todoCount);

        const cacheableTab = activeTab !== 'dashboard';
        const nextCacheKey = cacheableTab ? tabCacheKey(activeTab, canCreateJob, canManageUsers, canManageShifts) : '';
        const cachedEntry = cacheableTab && options.fromTabSwitch ? tabPanelCache.get(activeTab) : null;
        if (cachedEntry && cachedEntry.key === nextCacheKey && cachedEntry.nodes && cachedEntry.nodes.length) {
          // Restore cached DOM nodes BEFORE running any tab render function so switching back is instant.
          existingMain.replaceChildren(...cachedEntry.nodes);
          lastRenderedTab = activeTab;
          persistViewState();
          const savedScroll = pendingViewScrollRestore !== null
            ? pendingViewScrollRestore
            : (tabScrollPositions.get(activeTab) || 0);
          pendingViewScrollRestore = null;
          requestAnimationFrame(() => window.scrollTo({ top: savedScroll, behavior: 'auto' }));
          return;
        }

        const mainMarkup = `
          ${activeTab === 'profile' ? renderProfileTab() : ''}
          ${activeTab === 'jobs' ? renderJobsTab(canCreateJob) : ''}
          ${activeTab === 'current-work' ? renderCurrentWorkTab() : ''}
          ${activeTab === 'guidelines' ? renderGuidelinesTab() : ''}
          ${activeTab === 'todo' ? renderTodoTab() : ''}
          ${activeTab === 'dashboard' ? renderDashboardTab() : ''}
          ${activeTab === 'calendar' ? renderCalendarTab() : ''}
          ${activeTab === 'forecast' ? renderForecastTab() : ''}
          ${activeTab === 'activity' ? renderActivityTab() : ''}
          ${activeTab === 'attendance' ? renderAttendanceTab() : ''}
          ${activeTab === 'messages' ? renderMessagesTab() : ''}
          ${activeTab === 'admin' ? renderAdminTab(canManageUsers, canManageShifts) : ''}
        `;

        const savedContainerScrolls = !switchingTab ? captureScrollPositions(existingMain) : [];
        const savedWindowScrollX = !switchingTab ? (window.scrollX || 0) : 0;
        const savedWindowScrollY = !switchingTab ? (window.scrollY || 0) : 0;

        if (preserveDashboardCharts) {
          const nextMain = document.createElement('div');
          nextMain.innerHTML = mainMarkup;
          const activeCharts = [];
          for (const chart of chartInstances) {
            if (!chart || !chart.canvas || !chart.canvas.id || !chart.ctx) {
              try { if (chart && typeof chart.destroy === 'function') chart.destroy(); } catch (_) {}
              continue;
            }
            const currentPanel = chart.canvas.closest('.fiber-chart-panel');
            const nextCanvas = nextMain.querySelector(`#${chart.canvas.id}`);
            const nextPanel = nextCanvas && nextCanvas.closest('.fiber-chart-panel');
            if (currentPanel && nextPanel) {
              nextPanel.replaceWith(currentPanel);
              activeCharts.push(chart);
            } else {
              try { chart.destroy(); } catch (_) {}
            }
          }
          chartInstances = activeCharts;
          existingMain.replaceChildren(...Array.from(nextMain.childNodes));
        } else {
          existingMain.innerHTML = mainMarkup;
        }
        if (window.lucide) lucide.createIcons({ nodes: [existingMain] });
        applyTableDensity(getTableDensity());
        bindEvents();
        if (cacheableTab) {
          tabPanelCache.set(activeTab, { key: nextCacheKey, nodes: Array.from(existingMain.childNodes) });
        }
        lastRenderedTab = activeTab;
        if (activeTab === 'dashboard') initDashboardCharts({ animate: !preserveDashboardCharts });
        if (!switchingTab) {
          if (savedContainerScrolls.length) restoreScrollPositions(existingMain, savedContainerScrolls);
          if (pendingViewScrollRestore === null && (savedWindowScrollY > 0 || savedWindowScrollX > 0)) {
            window.scrollTo({ left: savedWindowScrollX, top: savedWindowScrollY, behavior: 'auto' });
            requestAnimationFrame(() => window.scrollTo({ left: savedWindowScrollX, top: savedWindowScrollY, behavior: 'auto' }));
          }
        }
        persistViewState();
        if (pendingViewScrollRestore !== null) {
          const y = pendingViewScrollRestore;
          pendingViewScrollRestore = null;
          requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
        } else if (switchingTab) {
          const targetY = tabScrollPositions.get(activeTab) || 0;
          requestAnimationFrame(() => window.scrollTo({ top: targetY, behavior: 'auto' }));
        }
        return;
      }

      const mainMarkup = `
          ${state.activeTab === 'profile' ? renderProfileTab() : ''}
          ${state.activeTab === 'jobs' ? renderJobsTab(canCreateJob) : ''}
          ${state.activeTab === 'current-work' ? renderCurrentWorkTab() : ''}
          ${state.activeTab === 'guidelines' ? renderGuidelinesTab() : ''}
          ${state.activeTab === 'todo' ? renderTodoTab() : ''}
          ${state.activeTab === 'dashboard' ? renderDashboardTab() : ''}
          ${state.activeTab === 'calendar' ? renderCalendarTab() : ''}
          ${state.activeTab === 'forecast' ? renderForecastTab() : ''}
          ${state.activeTab === 'activity' ? renderActivityTab() : ''}
          ${state.activeTab === 'attendance' ? renderAttendanceTab() : ''}
          ${state.activeTab === 'messages' ? renderMessagesTab() : ''}
          ${state.activeTab === 'admin' ? renderAdminTab(canManageUsers, canManageShifts) : ''}
      `;
      const navProfile = { id: 'profile', label: 'My Profile' };
      const navGroups = [
        { label: 'Workspace', items: [
          { id: 'dashboard', label: 'Dashboard', detail: 'Monitoring & performance', icon: 'layout-dashboard' },
          { id: 'jobs', label: 'Jobs & Tasks', detail: 'Projects and assignments', icon: 'folder-kanban' },
          { id: 'current-work', label: 'Current Work', detail: 'Employee-wise active assignments', icon: 'briefcase-business' },
          { id: 'todo', label: 'My To-Do', detail: 'Your assigned work', icon: 'list-checks', count: todoCount },
          { id: 'messages', label: 'Messages', detail: 'BoardRoom & team chat (15d)', icon: 'message-square-text', chatUnread: chatState.unreadTotal }
        ]},
        { label: 'Operations', items: [
          { id: 'calendar', label: 'Delivery Calendar', detail: 'Committed deliveries', icon: 'calendar-days' },
          { id: 'forecast', label: 'Forecast & Planning', detail: 'Targets and planning', icon: 'calendar-range' },
          { id: 'attendance', label: 'Shifts & Overtime', detail: 'Attendance and shifts', icon: 'clock-3' }
        ]},
        { label: 'Resources', items: [
          { id: 'guidelines', label: 'Guidelines', detail: 'Knowledge library', icon: 'book-open-check' }
        ]},
        { label: 'Administration', items: [
          { id: 'activity', label: 'Activity Logs', detail: 'Workspace history', icon: 'history' },
          ...(canManageShifts ? [{ id: 'admin', label: canManageUsers ? 'Admin Panel' : 'Assign Shifts', detail: 'Users and controls', icon: 'shield-check' }] : [])
        ]}
      ];
      const avatarSig = `${u.avatar || ''}|${u.initials || ''}|${u.name || ''}`;
      const pageMarkup = `
        <header class="fiber-app-header sticky top-0 z-40">
          <div class="fiber-topbar-inner w-full px-4 sm:px-6 xl:px-7 flex items-center justify-between gap-3">
            <div class="fiber-brand-group flex items-center gap-3 min-w-0">
              <button type="button" id="mobile-nav-toggle" class="fiber-mobile-nav-toggle" aria-label="Open navigation" aria-expanded="false" title="Open navigation"><i data-lucide="menu" class="w-5 h-5"></i></button>
              <button type="button" id="fiber-brand-quicklinks-btn" class="fiber-brand-mark" aria-haspopup="menu" aria-expanded="false" aria-controls="fiber-quicklinks-menu" title="FiberOps Quick Links (Alt+Q)">
                <span class="fiber-brand-orbit" aria-hidden="true"></span>
                <img src="/assets/fiberops-logo.png" alt="FiberOps Quick Links" />
              </button>
              <div id="fiber-quicklinks-menu" class="fiber-quicklinks-popover hidden" role="menu" aria-label="FiberOps Quick Links"></div>
              <div class="min-w-0">
                <div class="flex items-center gap-2"><h1 class="fiber-brand-title truncate">FiberOps</h1><span class="fiber-brand-version">WORKSPACE</span></div>
                <p class="fiber-brand-status"><span id="sync-status-dot" class="fiber-sync-dot ${savesPending > 0 ? 'is-pending' : connectionState === 'connected' ? 'is-connected' : connectionState === 'degraded' ? 'is-degraded' : 'is-pending'}"></span><span id="sync-status-text">${savesPending > 0 ? 'Saving changes…' : connectionState === 'connected' ? 'Live sync connected' : connectionState === 'degraded' ? 'Sync issue' : 'Reconnecting…'}</span><span class="fiber-brand-separator">·</span><span id="header-job-count">${state.jobs.length} jobs</span></p>
              </div>
            </div>

            <div id="fiber-header-search-slot" class="fiber-header-search-slot">
              <button type="button" id="global-search-btn" title="Search FiberOps (Click to expand · Ctrl+K for popup)" aria-label="Search FiberOps" class="fiber-header-control fiber-search-control"><i data-lucide="search" class="w-4 h-4"></i><span>Search</span><kbd>Ctrl K</kbd></button>
              <div id="header-inline-search-box" class="fiber-header-inline-search hidden" role="combobox" aria-expanded="false" aria-owns="header-inline-search-results">
                <i data-lucide="search" class="w-4 h-4 fiber-header-inline-search-icon"></i>
                <input id="header-inline-search-input" type="search" autocomplete="off" spellcheck="false" placeholder="Search project #, task, city or guideline…" aria-label="Search workspace" />
                <button type="button" id="header-inline-search-clear" class="fiber-header-inline-clear hidden" aria-label="Clear search" title="Clear"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
                <button type="button" id="header-inline-search-close" class="fiber-header-inline-esc" aria-label="Collapse search" title="Collapse (Esc)">Esc</button>
              </div>
              <div id="header-inline-search-results" class="fiber-header-search-dropdown hidden" role="listbox" aria-label="Workspace search results"></div>
            </div>

            <div class="fiber-header-actions flex items-center gap-2 min-w-0">
              <button type="button" id="companion-toggle-btn" title="Workspace Companion" class="fiber-header-icon-control ${companionRuntime.prefs.enabled ? 'is-active' : ''}" aria-label="Toggle Workspace Companion" aria-pressed="${companionRuntime.prefs.enabled ? 'true' : 'false'}"><i data-lucide="sparkles" class="w-4 h-4"></i></button>
              <button type="button" id="fiber-install-center-btn" title="Install FiberOps & bind this device" class="fiber-header-icon-control" aria-label="Install FiberOps and manage devices"><i data-lucide="smartphone" class="w-4 h-4"></i></button>
              <button type="button" id="help-drawer-btn" title="Help Guide & Community" class="fiber-header-icon-control relative" aria-label="Open Help Guide and Community"><i data-lucide="circle-help" class="w-4 h-4"></i><span id="help-open-badge" class="fiber-help-open-dot ${(helpState.posts || []).some(p => p && p.status === 'open') ? '' : 'hidden'}" aria-hidden="true"></span></button>
              <button type="button" id="notification-center-btn" title="Notification Centre" class="fiber-header-icon-control relative" aria-label="Notification Centre"><i data-lucide="bell" class="w-4 h-4"></i>${notificationCount() ? `<span class="fiber-notification-count">${notificationCount()}</span>` : ''}</button>
              ${canManageUsers ? `<button id="export-workspace-excel" class="fiber-header-control fiber-export-control"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i><span>Export Excel</span></button>` : ''}
              <button id="punch-btn" data-punch-state="${openPunch ? 'in' : 'out'}" class="fiber-punch-control ${openPunch ? 'is-punched-in' : 'is-punched-out'}"><i data-lucide="${openPunch ? 'log-out' : 'log-in'}" class="w-4 h-4"></i><span>${openPunch ? 'Punch Out' : 'Punch In'}</span></button>
              <button id="switch-user-btn" type="button" data-avatar-sig="${esc(avatarSig)}" title="My Profile · ${esc(u.name)} · ${esc(u.employeeId)} · ${esc(u.role)}" aria-label="Open My Profile for ${esc(u.name)}" class="fiber-account-control fiber-account-avatar-only">${avatarMarkup(u, 'w-9 h-9')}</button>
              <span class="fiber-header-divider" aria-hidden="true"></span>
            </div>
          </div>
          <div class="fiber-global-progress ${savesPending > 0 ? 'is-active' : ''}"><span></span></div>
        </header>

        <aside class="fiber-sidebar" aria-label="Primary navigation">
          <div class="fiber-sidebar-topline">
            <span class="fiber-sidebar-caption">NAVIGATION</span>
            <button type="button" id="sidebar-collapse-toggle" data-sidebar-icon="${sidebarCollapsed ? 'panel-left-open' : 'panel-left-close'}" class="fiber-sidebar-collapse" title="${sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}" aria-label="${sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}" aria-expanded="${sidebarCollapsed ? 'false' : 'true'}"><i data-lucide="${sidebarCollapsed ? 'panel-left-open' : 'panel-left-close'}" class="w-4 h-4"></i></button>
          </div>
          <nav class="fiber-app-nav custom-scroll" aria-label="Main navigation">
            ${navGroups.map(group => `
              <section class="fiber-nav-group">
                <h2 class="fiber-sidebar-section-label">${group.label}</h2>
                <div class="fiber-nav-group-items">
                  ${group.items.map(item => `
                    <button type="button" data-tab="${item.id}" title="${item.label}${item.detail ? ` · ${item.detail}` : ''}" aria-current="${state.activeTab === item.id ? 'page' : 'false'}" class="fiber-sidebar-link ${state.activeTab === item.id ? 'is-active' : ''}">
                      <span class="fiber-sidebar-link-icon"><i data-lucide="${item.icon}" class="w-[18px] h-[18px]"></i></span>
                      <span class="fiber-sidebar-link-text">${item.label}</span>
                      ${item.count !== undefined ? `<span data-header-todo-count class="fiber-sidebar-count">${item.count}</span>` : ''}
                      ${item.chatUnread !== undefined ? `<span data-header-chat-count class="fiber-sidebar-count ${item.chatUnread > 0 ? '' : 'hidden'}">${item.chatUnread}</span>` : ''}
                    </button>
                  `).join('')}
                </div>
              </section>
            `).join('')}
          </nav>
          <div class="fiber-sidebar-footer">
            <div class="fiber-sidebar-footer-actions" aria-label="Personal settings">
              <button id="theme-toggle-btn" title="Switch day/night mode" class="fiber-sidebar-tool" aria-label="Switch theme"></button>
              <button id="self-password-btn" title="Change your password" class="fiber-sidebar-tool" aria-label="Change password"><i data-lucide="key-round" class="w-4 h-4"></i></button>
              <button id="signout-btn" title="Sign Out" class="fiber-sidebar-tool fiber-signout-control" aria-label="Sign out"><i data-lucide="power" class="w-4 h-4"></i></button>
            </div>
          </div>
        </aside>
        <button type="button" id="fiber-sidebar-backdrop" class="fiber-sidebar-backdrop" aria-label="Close navigation"></button>

        <main id="fiber-main-content" class="fiber-app-main min-w-0">${mainMarkup}</main>

        ${(() => {
          const chatCount = Number(chatState.unreadTotal || 0);
          const chatBadge = chatCount > 99 ? '99+' : String(chatCount);
          const moreActive = ['current-work', 'calendar', 'forecast', 'attendance', 'guidelines', 'activity', 'admin', 'profile'].includes(state.activeTab);
          const moreItems = [
            { id: 'current-work', label: 'Current Work', icon: 'briefcase-business' },
            { id: 'calendar', label: 'Delivery Calendar', icon: 'calendar-days' },
            { id: 'forecast', label: 'Forecast & Planning', icon: 'calendar-range' },
            { id: 'attendance', label: 'Shifts & Overtime', icon: 'clock-3' },
            { id: 'guidelines', label: 'Guidelines', icon: 'book-open-check' },
            { id: 'activity', label: 'Activity Logs', icon: 'history' },
            ...(canManageShifts ? [{ id: 'admin', label: canManageUsers ? 'Admin Panel' : 'Assign Shifts', icon: 'shield-check' }] : []),
            { id: 'profile', label: 'My Profile', icon: 'user-round' }
          ];
          return `
            <nav id="fiber-mobile-tabbar" class="fiber-mobile-tabbar" aria-label="Phone bottom navigation">
              <button type="button" data-tab="dashboard" class="fiber-mobile-tab ${state.activeTab === 'dashboard' ? 'is-active' : ''}" aria-current="${state.activeTab === 'dashboard' ? 'page' : 'false'}">
                <i data-lucide="layout-dashboard" class="w-5 h-5"></i>
                <span>Home</span>
              </button>
              <button type="button" data-tab="jobs" class="fiber-mobile-tab ${state.activeTab === 'jobs' ? 'is-active' : ''}" aria-current="${state.activeTab === 'jobs' ? 'page' : 'false'}">
                <i data-lucide="folder-kanban" class="w-5 h-5"></i>
                <span>Jobs</span>
              </button>
              <button type="button" data-tab="todo" class="fiber-mobile-tab ${state.activeTab === 'todo' ? 'is-active' : ''}" aria-current="${state.activeTab === 'todo' ? 'page' : 'false'}">
                <i data-lucide="list-checks" class="w-5 h-5"></i>
                <span>To-Do</span>
                <span data-header-todo-count class="fiber-mobile-tab-badge ${todoCount > 0 ? '' : 'hidden'}">${todoCount}</span>
              </button>
              <button type="button" data-tab="messages" class="fiber-mobile-tab ${state.activeTab === 'messages' ? 'is-active' : ''}" aria-current="${state.activeTab === 'messages' ? 'page' : 'false'}">
                <i data-lucide="message-square-text" class="w-5 h-5"></i>
                <span>Messages</span>
                <span data-header-chat-count class="fiber-mobile-tab-badge ${chatCount > 0 ? '' : 'hidden'}">${chatBadge}</span>
              </button>
              <button type="button" id="fiber-mobile-more-btn" class="fiber-mobile-tab ${moreActive ? 'is-active' : ''}" aria-expanded="false" aria-controls="fiber-mobile-more-sheet">
                <i data-lucide="layout-grid" class="w-5 h-5"></i>
                <span>More</span>
              </button>
            </nav>
            <button type="button" id="fiber-mobile-more-backdrop" class="fiber-mobile-more-backdrop" aria-label="Close workspace menu"></button>
            <section id="fiber-mobile-more-sheet" class="fiber-mobile-more-sheet" role="dialog" aria-modal="true" aria-label="All workspace pages" aria-hidden="true">
              <div class="fiber-mobile-sheet-handle" aria-hidden="true"><span></span></div>
              <div class="fiber-mobile-more-head">
                <button type="button" id="fiber-mobile-more-profile" data-tab="profile" class="fiber-mobile-more-profile ${state.activeTab === 'profile' ? 'is-active' : ''}">
                  ${avatarMarkup(u, 'w-10 h-10')}
                  <span class="min-w-0 text-left">
                    <strong class="block text-sm font-bold truncate">${esc(u.name)}</strong>
                    <small class="block text-[11px] opacity-75 truncate">${esc(u.employeeId)} · ${esc(u.role)}</small>
                  </span>
                </button>
                <button type="button" id="fiber-mobile-more-close" class="fiber-mobile-more-close" aria-label="Close menu"><i data-lucide="x" class="w-5 h-5"></i></button>
              </div>
              <div class="fiber-mobile-more-grid custom-scroll">
                ${moreItems.map(item => `
                  <button type="button" data-tab="${item.id}" class="fiber-mobile-more-item ${state.activeTab === item.id ? 'is-active' : ''}" aria-current="${state.activeTab === item.id ? 'page' : 'false'}">
                    <span class="fiber-mobile-more-icon"><i data-lucide="${item.icon}" class="w-[18px] h-[18px]"></i></span>
                    <span class="fiber-mobile-more-label">${esc(item.label)}</span>
                  </button>
                `).join('')}
              </div>
              <div class="fiber-mobile-more-actions">
                <button type="button" id="mobile-theme-toggle-btn" class="fiber-mobile-action-btn" aria-label="Switch theme"></button>
                <button type="button" id="mobile-self-password-btn" class="fiber-mobile-action-btn"><i data-lucide="key-round" class="w-4 h-4"></i><span>Password</span></button>
                <button type="button" id="mobile-signout-btn" class="fiber-mobile-action-btn is-danger"><i data-lucide="power" class="w-4 h-4"></i><span>Sign Out</span></button>
              </div>
            </section>
          `;
        })()}
      `;

      const savedAppScrolls = existingMain ? captureScrollPositions(app) : [];
      const savedFullWinX = existingMain ? (window.scrollX || 0) : 0;
      const savedFullWinY = existingMain ? (window.scrollY || 0) : 0;

      mobileMoreOpen = false;
      app.innerHTML = pageMarkup;
      app.dataset.shellSignature = shellSignature;
      clearTabPanelCache();
      lastRenderedTab = state.activeTab;

      applyTheme(getTheme(), false);
      applyTableDensity(getTableDensity());
      if (window.lucide) lucide.createIcons({ nodes: [app] });
      bindEvents();
      const mountedMain = document.getElementById('fiber-main-content');
      if (mountedMain && state.activeTab !== 'dashboard') {
        tabPanelCache.set(state.activeTab, {
          key: tabCacheKey(state.activeTab, canCreateJob, canManageUsers, canManageShifts),
          nodes: Array.from(mountedMain.childNodes)
        });
      }
      if (state.activeTab === 'dashboard') initDashboardCharts({ animate: true });
      if (savedAppScrolls.length) restoreScrollPositions(app, savedAppScrolls);
      persistViewState();
      if (pendingViewScrollRestore !== null) {
        const y = pendingViewScrollRestore;
        pendingViewScrollRestore = null;
        requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
      } else if (existingMain && (savedFullWinY > 0 || savedFullWinX > 0)) {
        requestAnimationFrame(() => window.scrollTo({ left: savedFullWinX, top: savedFullWinY, behavior: 'auto' }));
      }
    }

    function canManageGuidelines() { return ['Admin','Moderator'].includes(getCurrentUser()?.role); }
    function isGuidelineFavorite(id) { return (getCurrentUser()?.favoriteGuidelineIds || []).includes(id); }
    async function toggleGuidelineFavorite(id) { try { const result=await apiRequest('/api/my/guidelines/favorite',{method:'POST',body:JSON.stringify({id})}); applyServerState(result.state,true); render(); showToast(result.added?'Guideline bookmarked.':'Bookmark removed.'); } catch(error){ showToast(error.message||'Could not update bookmark.','error'); } }
    function guidelinesSortedByName(items = state.guidelines || []) {
      return [...items].sort((a, b) =>
        String(a.market || '').localeCompare(String(b.market || ''), undefined, { sensitivity: 'base' }) ||
        String(a.county || '').localeCompare(String(b.county || ''), undefined, { sensitivity: 'base' }) ||
        String(a.state || '').localeCompare(String(b.state || ''), undefined, { sensitivity: 'base' }) ||
        String(a.authority || '').localeCompare(String(b.authority || ''), undefined, { sensitivity: 'base' })
      );
    }

    function guidelineGroupCard(groupBy, group) {
      const items = guidelinesSortedByName(group.items);
      const first = items[0] || {};
      const uniqueCities = new Set(items.map(item => String(item.market || '').trim()).filter(Boolean));
      const uniqueCounties = new Set(items.map(item => String(item.county || '').trim()).filter(Boolean));
      const heading = groupBy === 'city'
        ? (first.market || 'City not specified')
        : groupBy === 'county'
          ? (first.county || 'County not specified')
          : (first.state || 'State not specified');
      const subtitle = groupBy === 'city'
        ? [first.county, first.state].filter(Boolean).join(' · ')
        : groupBy === 'county'
          ? (first.state || 'State not specified')
          : `${uniqueCounties.size} ${uniqueCounties.size === 1 ? 'county' : 'counties'} · ${uniqueCities.size} ${uniqueCities.size === 1 ? 'city' : 'cities'}`;
      const kind = groupBy === 'city' ? 'City collection' : groupBy === 'county' ? 'County collection' : 'State collection';
      const searchText = items.map(item => Object.values(item).map(value => String(value ?? '')).join(' ')).join(' ');
      const preview = items.slice(0, 4).map(item => `<span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs">${esc(item.market || item.county || item.state || 'Unnamed guideline')}</span>`).join('');
      return `<button type="button" data-guideline-search="${esc(searchText)}" data-guideline-stack="${esc(items.map(item => item.id).join(','))}" class="fiber-guideline-card text-left rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all relative overflow-hidden cursor-pointer">
        <div class="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 to-cyan-400"></div>
        <div class="flex items-start justify-between gap-3"><div class="min-w-0"><p class="text-[10px] uppercase tracking-widest text-blue-600 font-bold">${kind}</p><h3 class="text-lg font-bold text-slate-900 mt-2">${esc(heading)}</h3><p class="text-sm text-slate-500">${esc(subtitle || 'Location not specified')}</p></div><span class="shrink-0 rounded-xl bg-blue-50 text-blue-700 px-3 py-2 text-xs font-bold">${items.length} ${items.length === 1 ? 'Guideline' : 'Guidelines'}</span></div>
        <div class="mt-4 flex flex-wrap gap-2">${preview}${items.length > 4 ? `<span class="text-xs text-slate-400">+${items.length - 4} more</span>` : ''}</div>
        <p class="text-xs text-blue-600 font-semibold mt-4">Choose a guideline <span aria-hidden="true">→</span></p>
      </button>`;
    }

    function renderGuidelinesTab() {
      const items = guidelinesSortedByName(Array.isArray(state.guidelines) ? state.guidelines : []);
      const groupBy = ['none', 'city', 'county', 'state'].includes(state.guidelineGroupBy) ? state.guidelineGroupBy : 'none';
      let cards = '';
      if (groupBy === 'none') {
        cards = items.map(guidelineCard).join('');
      } else {
        const groups = new Map();
        for (const item of items) {
          const norm = value => String(value || '').trim().toLocaleLowerCase();
          const key = groupBy === 'city'
            ? `${norm(item.market)}|${norm(item.county)}|${norm(item.state)}`
            : groupBy === 'county'
              ? `${norm(item.county)}|${norm(item.state)}`
              : norm(item.state);
          if (!groups.has(key)) groups.set(key, { items: [], title: groupBy === 'city' ? item.market : groupBy === 'county' ? item.county : item.state });
          groups.get(key).items.push(item);
        }
        const grouped = [...groups.values()].sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }));
        cards = grouped.map(group => group.items.length > 1 ? guidelineGroupCard(groupBy, group) : guidelineCard(group.items[0])).join('');
      }
      const isAdmin = getCurrentUser()?.role === 'Admin';
      const groupingButtons = [['none', 'None'], ['city', 'City'], ['county', 'County'], ['state', 'State']].map(([key, label]) => `<button type="button" data-guideline-group="${key}" aria-pressed="${groupBy === key ? 'true' : 'false'}" class="px-3.5 py-2 rounded-xl border text-xs font-semibold transition ${groupBy === key ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'}">${label}</button>`).join('');
      return `<section class="fiber-module-page fiber-guidelines-page space-y-5">
        <div class="flex flex-wrap items-end justify-between gap-3"><div><p class="text-[10px] tracking-[.22em] uppercase text-blue-600 font-bold">Knowledge base · Field reference</p><h2 class="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">Guidelines</h2><p class="text-sm text-slate-500 mt-1">County, city and village standards, websites and special requirements.</p></div><div class="flex flex-wrap gap-2">${canManageGuidelines() ? '<button id="guideline-add" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">＋ Add Guideline</button>' : ''}<button type="button" id="guidelines-export" class="px-3 py-2.5 rounded-xl border border-blue-200 bg-white text-blue-700 text-xs font-bold"><i data-lucide="download" class="w-3.5 h-3.5 inline mr-1"></i>Export All Fields</button>${isAdmin ? '<button type="button" id="guidelines-backup" class="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold"><i data-lucide="shield-check" class="w-3.5 h-3.5 inline mr-1"></i>Backup</button><button type="button" id="guidelines-restore" class="px-3 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-bold"><i data-lucide="upload" class="w-3.5 h-3.5 inline mr-1"></i>Restore</button><input id="guidelines-restore-file" type="file" accept="application/json,.json" class="hidden"><button type="button" id="guidelines-clean" class="px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold"><i data-lucide="trash-2" class="w-3.5 h-3.5 inline mr-1"></i>Clean Database</button>' : ''}</div></div>
        <div class="flex flex-wrap items-center gap-2"><span class="text-xs font-bold text-slate-500 mr-1">Categorize:</span>${groupingButtons}</div>
        <div class="flex flex-wrap gap-3"><input id="guideline-search" placeholder="Search all fields, including Special Requirements…" class="flex-1 min-w-[220px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"><select id="guideline-favorite-filter" class="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs"><option value="all">All Guidelines</option><option value="favorites">Important Guidelines</option></select><span class="px-3 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold">${items.length} Guidelines</span></div>
        <div id="guideline-card-grid" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">${cards || '<div class="fiber-empty-state col-span-full"><p class="font-semibold">No guidelines added yet</p><p class="text-sm mt-1">Admin or Moderator can add the first guideline.</p></div>'}</div>
      </section>`;
    }
    function guidelineCard(g) { return `<article data-guideline-search="${esc(Object.values(g).join(' '))}" class="fiber-guideline-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all"><div class="flex items-start justify-between gap-3"><div><span class="text-[10px] uppercase tracking-widest text-blue-600 font-bold">${esc(g.authority||'Authority not set')}</span><h3 class="text-lg font-bold text-slate-900 mt-1">${esc(g.market||'Unnamed market')}</h3><p class="text-xs text-slate-500">${esc(g.county||'County not specified')} · ${esc(g.state||'')}</p></div><div class="flex items-center gap-2"><button type="button" data-guideline-favorite="${esc(g.id)}" class="text-xs font-bold ${isGuidelineFavorite(g.id)?'text-amber-600':'text-slate-400'}" aria-label="${isGuidelineFavorite(g.id)?'Remove bookmark':'Bookmark guideline'}" title="Important Guideline">${isGuidelineFavorite(g.id)?'★':'☆'}</button><button data-guideline-open="${esc(g.id)}" class="text-blue-600 text-xs font-bold">Open ↗</button></div></div><div class="mt-4 space-y-1.5 text-xs text-slate-600"><p><b>Template:</b> ${esc(g.template||'—')}</p><p><b>Engineer:</b> ${esc(g.engineer||'—')}</p><p><b>Scale:</b> ${esc(g.scale||'—')}</p></div><div class="mt-4 pt-3 border-t border-slate-100 flex justify-between gap-2 text-[10px] text-slate-400"><span>Added ${esc((g.createdAt||'').slice(0,10)||'—')}</span><span>Updated ${esc(g.updationDate||'—')}</span></div><button data-guideline-open="${esc(g.id)}" class="w-full mt-3 py-2 rounded-lg bg-slate-50 hover:bg-blue-50 text-blue-700 text-xs font-semibold">View guideline details</button></article>`; }
    
function openGuidelineDetail(id) {
  const g = (state.guidelines || []).find(x => x.id === id);
  if (!g) return;

  const links = [
    ['County GIS Website', 'countyGis'],
    ['Utility Website', 'utility'],
    ['Plats Download Website', 'plats'],
    ['Other Website 1', 'otherWebsite1'],
    ['Other Website 2', 'otherWebsite2'],
    ['Jurisdiction Verification Website', 'jurisdiction']
  ];

  // Validate external links before rendering them.
  const safeWebsiteUrl = value => {
    try {
      const url = new URL(String(value || '').trim());
      return ['http:', 'https:'].includes(url.protocol)
        ? esc(url.href)
        : '';
    } catch (_) {
      return '';
    }
  };

  const websiteLinks = links.map(([label, key]) => {
    const href = safeWebsiteUrl(g[key]);
    if (!href) return '';

    return `
      <a href="${href}"
         target="_blank" rel="noopener noreferrer"
         class="block rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm font-semibold text-blue-700 hover:bg-blue-100">
        ${label} ↗
      </a>
    `;
  });

  // Retain support for records created with the older Other Plat Links field.
  const legacyOtherPlatLinks = String(g.otherPlatLinks || '')
    .split(/\r?\n/)
    .map(link => link.trim())
    .filter(Boolean);

  legacyOtherPlatLinks.forEach((link, index) => {
    const href = safeWebsiteUrl(link);
    if (!href) return;

    websiteLinks.push(`
      <a href="${href}"
         target="_blank" rel="noopener noreferrer"
         class="block rounded-xl border border-cyan-100 bg-cyan-50 p-3 text-sm font-semibold text-cyan-800 hover:bg-cyan-100">
        Other Plat Link ${index + 1} ↗
      </a>
    `);
  });

  const website = websiteLinks.join('');

  const fields = [
    ['Authority', g.authority],
    ['Market', g.market],
    ['State', g.state],
    ['Template', g.template],
    ['Engineer Name', g.engineer],
    ['Engineer Phone Number', g.phone],
    // Keep the legacy coArea data key so existing Neon records remain compatible.
    ['CLLI Code', g.coArea],
    ['EXCH Code', g.exch],
    ['Tax District', g.taxDistrict],
    ['County Name', g.county],
    ['Drawing Scale', g.scale]
  ];

  const details = fields.map(([label, value]) => `
    <div class="rounded-xl bg-slate-50 p-3">
      <p class="text-[10px] uppercase tracking-wide text-slate-500">
        ${label}
      </p>
      <div class="flex items-center justify-between gap-2 mt-1">
        <span class="text-sm font-semibold text-slate-800 break-words">
          ${esc(value || '—')}
        </span>
        ${value ? `
          <button data-copy-value="${esc(value)}"
                  class="text-blue-600 text-xs font-bold">
            Copy
          </button>
        ` : ''}
      </div>
    </div>
  `).join('');

  openModal(`
    <div class="fiber-guideline-modal fixed inset-0 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 z-50">
      <div class="fiber-guideline-modal__card fiber-guideline-detail-card w-full max-w-4xl bg-white rounded-2xl shadow-2xl">

        <div class="fiber-guideline-modal__header bg-white/95 backdrop-blur border-b border-slate-200 p-5 flex justify-between gap-3">
          <div>
            <p class="text-[10px] uppercase tracking-widest text-blue-600 font-bold">
              ${esc(g.authority || 'Guideline')}
            </p>
            <h3 class="text-xl font-bold text-slate-900">
              ${esc(g.market || 'Market')} · ${esc(g.state || '')}
            </h3>
            <p class="text-xs text-slate-500">
              ${esc(g.county || '')}
            </p>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-2 shrink-0">
            ${canManageGuidelines() ? `<button data-guideline-edit="${esc(g.id)}" class="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Edit</button><button data-guideline-delete="${esc(g.id)}" class="px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold">Delete</button>` : ''}
            <button id="close-modal-btn" type="button" class="text-2xl text-slate-500 rounded-lg w-9 h-9 hover:bg-slate-100" aria-label="Close guideline details">×</button>
          </div>
        </div>

        <div class="fiber-guideline-modal__body p-5 space-y-5">

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            ${details}
          </div>

          <div>
            <h4 class="text-sm font-bold text-slate-900 mb-3">
              Reference Websites
            </h4>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${website || '<p class="text-sm text-slate-400">No website links provided.</p>'}
            </div>
          </div>

          <section class="rounded-xl border border-slate-200 p-4">
            <div class="flex flex-wrap justify-between gap-2">
              <h4 class="text-sm font-bold">Special Requirements</h4>

              <button data-copy-value="${esc((g.requirements || '').replace(/<[^>]*>/g, ' '))}"
                      class="text-xs text-blue-600 font-bold">
                Copy text
              </button>
            </div>

            <div class="prose prose-sm max-w-none mt-3 text-slate-700">
              ${g.requirements || '<p>No special requirements specified.</p>'}
            </div>
          </section>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">

            <div class="rounded-xl bg-slate-50 p-3">
              <p class="text-[10px] uppercase text-slate-500">
                Added Date · system generated
              </p>

              <div class="flex justify-between gap-2">
                <p class="text-sm font-semibold mt-1">
                  ${esc((g.createdAt || '').slice(0, 10) || '—')}
                </p>

                <button data-copy-value="${esc((g.createdAt || '').slice(0, 10))}"
                        class="text-blue-600 text-xs font-bold">
                  Copy
                </button>
              </div>
            </div>

            <div class="rounded-xl bg-blue-50 p-3">
              <p class="text-[10px] uppercase text-blue-600">
                Updation Date · team communication
              </p>

              <div class="flex justify-between gap-2">
                <p class="text-sm font-semibold mt-1">
                  ${esc(g.updationDate || 'Not specified')}
                </p>

                ${g.updationDate ? `
                  <button data-copy-value="${esc(g.updationDate)}"
                          class="text-blue-600 text-xs font-bold">
                    Copy
                  </button>
                ` : ''}
              </div>
            </div>

          </div>


        </div>
      </div>
    </div>
  `);

  document.getElementById('close-modal-btn')
    ?.addEventListener('click', closeModal);

  document.querySelector('[data-guideline-edit]')
    ?.addEventListener('click', e =>
      openGuidelineForm(e.currentTarget.dataset.guidelineEdit)
    );

  document.querySelector('[data-guideline-delete]')
    ?.addEventListener('click', async e => {
      if (!confirm('Delete this guideline permanently?')) return;

      try {
        const result = await apiRequest(
          `/api/guidelines/${encodeURIComponent(e.currentTarget.dataset.guidelineDelete)}`,
          { method: 'DELETE' }
        );

        applyServerState(result.state, true);
        closeModal();
        render();
        showToast('Guideline deleted.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

  document.querySelectorAll('[data-copy-value]')
    .forEach(button => {
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(button.dataset.copyValue);
          showToast('Copied to clipboard.');
        } catch (_) {
          showToast('Clipboard access was blocked.', 'error');
        }
      });
    });
}


function openGuidelineForm(id = null) {
  const g = (state.guidelines || []).find(x => x.id === id) || {};

  // Guideline form fields.
  const names = [
    ['authority', 'Authority', 'select'],
    ['market', 'Market (City Name)'],
    ['state', 'State'],
    ['template', 'Template'],
    ['county', 'County Name'],
    ['countyGis', 'County GIS Website'],
    ['utility', 'Utility Website'],
    ['plats', 'Plats Download Website'],
    ['jurisdiction', 'Jurisdiction Verification Website'],
    ['engineer', 'Engineer Name'],
    ['phone', 'Engineer Phone Number'],
    // Keep the legacy coArea data key so existing Neon records remain compatible.
    ['coArea', 'CLLI Code'],
    ['exch', 'EXCH Code'],
    ['taxDistrict', 'Tax District'],
    ['scale', 'Drawing Scale'],
    ['updationDate', 'Updation Date', 'date'],

    // Two additional optional website fields.
    ['otherWebsite1', 'Other Website 1', 'url'],
    ['otherWebsite2', 'Other Website 2', 'url']
  ];

  const fields = names.map(([key, label, type]) => {
    let inputType = 'text';

    if (type === 'date') {
      inputType = 'date';
    } else if (
      type === 'url' ||
      ['countyGis', 'utility', 'plats', 'jurisdiction'].includes(key)
    ) {
      inputType = 'url';
    }

    if (type === 'select') {
      return `
        <label class="block">
          <span class="block text-xs font-semibold text-slate-600 mb-1">
            ${label}
          </span>

          <select name="${key}"
                  class="fiber-guideline-input w-full rounded-lg border border-slate-200 p-2.5 text-sm">
            <option value="">Select authority</option>
            <option value="Village" ${g[key] === 'Village' ? 'selected' : ''}>
              Village
            </option>
            <option value="City" ${g[key] === 'City' ? 'selected' : ''}>
              City
            </option>
          </select>
        </label>
      `;
    }

    return `
      <label class="block">
        <span class="block text-xs font-semibold text-slate-600 mb-1">
          ${label}
        </span>

        <input
          name="${key}"
          type="${inputType}"
          value="${esc(g[key] || '')}"
          ${inputType === 'url' ? 'placeholder="https://example.com"' : ''}
          class="fiber-guideline-input w-full rounded-lg border border-slate-200 p-2.5 text-sm"
        />
      </label>
    `;
  }).join('');

  openModal(`
    <div class="fiber-guideline-modal fixed inset-0 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div class="fiber-guideline-modal__card fiber-guideline-form-card w-full max-w-4xl bg-white rounded-2xl shadow-2xl">
        <div class="fiber-guideline-modal__header p-4 sm:p-5 border-b border-slate-200 bg-white/95 backdrop-blur flex flex-wrap justify-between items-center gap-3">
          <div class="min-w-0"><p class="text-[10px] uppercase tracking-widest text-blue-600 font-bold">Knowledge Base</p><h3 class="text-lg font-bold text-slate-900">${id ? 'Edit' : 'Add'} Guideline</h3><p class="text-xs text-slate-500 mt-1">All fields are optional. Save the details you have and edit the guideline later.</p></div>
          <div class="flex items-center gap-2 shrink-0"><button type="button" id="close-form" class="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button><button id="guideline-save-top" type="submit" form="guideline-form" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Save Guideline</button><button id="close-modal-btn" type="button" class="text-2xl text-slate-500 rounded-lg w-9 h-9 hover:bg-slate-100" aria-label="Close guideline form">×</button></div>
        </div>
        <form id="guideline-form" class="fiber-guideline-form">
          <div class="fiber-guideline-form__body p-5 space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              ${fields}
            </div>
            <section>
              <label class="text-xs font-bold text-slate-700">Special Requirements · Rich Text</label>
              <div class="flex flex-wrap gap-1 mt-2 mb-1">
                ${[
                  ['bold', 'B'], ['italic', 'I'], ['underline', 'U'],
                  ['insertUnorderedList', '• List'], ['insertOrderedList', '1. List']
                ].map(([cmd, label]) => `
                  <button type="button" data-editor-command="${cmd}" class="px-3 py-1.5 border rounded text-xs">${label}</button>
                `).join('')}
              </div>
              <div id="guideline-requirements" contenteditable="true" class="fiber-guideline-editor min-h-[220px] max-h-[420px] overflow-y-auto border border-slate-200 rounded-xl p-4 text-sm prose max-w-none" data-placeholder="Enter detailed requirements…">${g.requirements || ''}</div>
            </section>
          </div>
        </form>
      </div>
    </div>
  `);

  document.getElementById('close-modal-btn')
    ?.addEventListener('click', closeModal);

  document.getElementById('close-form')
    ?.addEventListener('click', closeModal);

  document.querySelectorAll('[data-editor-command]')
    .forEach(button => {
      button.onclick = () => {
        document.getElementById('guideline-requirements').focus();
        document.execCommand(button.dataset.editorCommand, false, null);
      };
    });

  document.getElementById('guideline-form')
    ?.addEventListener('submit', async e => {
      e.preventDefault();

      const form = new FormData(e.currentTarget);
      const data = Object.fromEntries(form.entries());

      data.requirements = document.getElementById(
        'guideline-requirements'
      ).innerHTML;
      const normalise = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const duplicate = (state.guidelines || []).find(item => item.id !== id && normalise(item.county) === normalise(data.county) && normalise(item.state) === normalise(data.state) && normalise(item.market) === normalise(data.market));
      if (duplicate && !confirm(`A similar Guideline already exists: ${duplicate.market || 'Market'} · ${duplicate.county || 'County'}, ${duplicate.state || 'State'}. Save another record anyway?`)) return;

      try {
        const result = await apiRequest(
          id
            ? `/api/guidelines/${encodeURIComponent(id)}`
            : '/api/guidelines',
          {
            method: id ? 'PATCH' : 'POST',
            body: JSON.stringify(data)
          }
        );

        applyServerState(result.state, true);
        closeModal();
        render();
        showToast('Guideline saved successfully.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
}


    function openTaskPlanningModal(jobId, taskId) {
      const job = state.jobs.find(item => item.id === jobId);
      const task = job?.tasks.find(item => item.id === taskId);
      if (!job || !task) return;
      if (!['Admin','Moderator'].includes(getCurrentUser()?.role)) return showToast('Only Admin or Moderator can set task deadlines and dependencies.', 'error');
      const dependencies = (task.dependsOn || []).filter(id => job.tasks.some(item => item.id === id));
      openModal(`<section class="w-full max-w-xl max-h-[88vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-5 sm:p-6"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">Task planning</p><h3 class="text-lg font-bold text-slate-900">${esc(task.name)}</h3><p class="text-xs text-slate-500">${esc(job.projectNumber)} · ${esc(job.cityName)}, ${esc(job.state)}</p></div><button type="button" id="task-plan-close" class="text-slate-400 text-xl" aria-label="Close">×</button></div><form id="task-plan-form" class="space-y-4 mt-5"><label class="block text-xs font-semibold text-slate-600">Individual task due date<input name="dueDate" type="date" value="${esc(task.dueDate || '')}" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><fieldset><legend class="text-xs font-semibold text-slate-600 mb-2">Prerequisite tasks</legend><p class="text-[11px] text-slate-500 mb-2">This task cannot be marked Completed until every selected prerequisite is completed.</p><div class="max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">${job.tasks.filter(item => item.id !== task.id).map(item => `<label class="flex items-center gap-2 p-2.5 text-xs hover:bg-slate-50"><input type="checkbox" name="dependsOn" value="${esc(item.id)}" ${dependencies.includes(item.id) ? 'checked' : ''}><span class="flex-1">${esc(item.name)}</span><span class="text-[10px] text-slate-400">${esc(item.status)}</span></label>`).join('')}</div></fieldset><div class="flex justify-end gap-2"><button type="button" id="task-plan-cancel" class="px-4 py-2 rounded-lg border text-sm">Cancel</button><button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save Planning</button></div></form></section>`);
      const close = () => closeModal();
      document.getElementById('task-plan-close').onclick = close;
      document.getElementById('task-plan-cancel').onclick = close;
      document.getElementById('task-plan-form').onsubmit = async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const previousDueDate = task.dueDate || '';
        const previousDependencies = [...(task.dependsOn || [])].sort();
        const nextDueDate = String(data.get('dueDate') || '');
        const nextDependencies = data.getAll('dependsOn').map(String);
        if (nextDependencies.includes(task.id)) return showToast('A task cannot depend on itself.', 'error');
        const allTasks = job.tasks || [];
        const graph = new Map(allTasks.map(item => [item.id, item.id === task.id ? nextDependencies : (item.dependsOn || [])]));
        const visiting = new Set(); const visited = new Set();
        const hasCycle = id => { if (visiting.has(id)) return true; if (visited.has(id)) return false; visiting.add(id); for (const dep of graph.get(id) || []) if (hasCycle(dep)) return true; visiting.delete(id); visited.add(id); return false; };
        if ([...graph.keys()].some(hasCycle)) return showToast('These prerequisites would create a dependency cycle. Review the selected tasks.', 'error');
        if (previousDueDate === nextDueDate && previousDependencies.join('|') === [...nextDependencies].sort().join('|')) return closeModal();
        task.dueDate = nextDueDate;
        task.dependsOn = nextDependencies;
        task.updatedBy = getCurrentUser()?.name || '';
        task.updatedAt = new Date().toISOString();
        logActivity('Task Planning Updated', job.projectNumber, task.name, previousDueDate || 'No deadline', nextDueDate || 'No deadline', '', `Prerequisites: ${nextDependencies.map(id => allTasks.find(item => item.id === id)?.name || id).join(', ') || 'None'}`);
        const saved = await saveState();
        if (saved) { closeModal(); refreshAfterTaskMutation(jobId, taskId); showToast('Task deadline and dependencies saved.', 'success'); }
      };
    }
    async function editTaskNote(jobId, taskId) {
      const job = state.jobs.find(item => item.id === jobId); const task = job?.tasks.find(item => item.id === taskId); const user = getCurrentUser();
      if (!job || !task) return;
      const manager = ['Admin','Moderator'].includes(user?.role);
      if (!manager && (task.assignedTo !== user?.id || task.locked || task.archivedAt)) return showToast('Only the assigned employee or a manager can add a task note.', 'error');
      const teammates = usersSortedByName((state.users || []).filter(emp => emp.enabled !== false && emp.id !== user.id));
      openModal(`<section class="w-full max-w-xl bg-white rounded-2xl shadow-2xl p-5"><div class="flex items-start justify-between gap-3"><div><h3 class="text-lg font-bold text-slate-900">${task.note ? 'Update' : 'Add'} Task Note</h3><p class="text-xs text-slate-500 mt-1">${esc(job.projectNumber)} · ${esc(task.name)}</p></div><button type="button" id="task-note-close" class="w-8 h-8 rounded-lg hover:bg-slate-100 text-xl text-slate-400 flex items-center justify-center" aria-label="Close">×</button></div><form id="task-note-form" class="space-y-3 mt-4"><textarea id="task-note-textarea" name="note" maxlength="4000" rows="5" class="w-full rounded-lg border border-slate-300 p-3 text-sm" placeholder="Add an update. Click a teammate below or type @Employee Name / @EmployeeID to notify them.">${esc(task.note || '')}</textarea>${teammates.length ? `<div class="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2"><div class="flex items-center justify-between gap-2"><span class="text-[11px] font-semibold text-slate-600">Quick @mention teammate</span>${teammates.length > 6 ? `<input type="search" id="mention-picker-filter" placeholder="Filter teammates…" class="px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] w-40">` : ''}</div><div id="mention-picker-list" class="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto custom-scroll">${teammates.map(emp => `<button type="button" data-insert-mention="${esc(emp.name)}" data-mention-search="${esc(`${emp.name} ${emp.employeeId || ''}`.toLowerCase())}" class="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:border-blue-300 hover:text-blue-700 text-[11px] font-semibold whitespace-nowrap shrink-0">@${esc(emp.name)}</button>`).join('')}</div></div>` : ''}<p class="text-[11px] text-slate-500">Mentioned teammates automatically receive a notification when you save.</p><div class="flex justify-end gap-2"><button type="button" id="task-note-cancel" class="px-4 py-2 border rounded-lg text-sm">Cancel</button><button type="submit" class="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold">Save Note</button></div></form></section>`);
      document.getElementById('task-note-close').onclick = closeModal;
      document.getElementById('task-note-cancel').onclick = closeModal;
      const textarea = document.getElementById('task-note-textarea');
      const mentionFilter = document.getElementById('mention-picker-filter');
      if (mentionFilter) {
        mentionFilter.oninput = () => {
          const q = mentionFilter.value.trim().toLowerCase();
          document.querySelectorAll('#mention-picker-list [data-insert-mention]').forEach(btn => {
            btn.classList.toggle('hidden', Boolean(q && !String(btn.dataset.mentionSearch || '').includes(q)));
          });
        };
      }
      document.querySelectorAll('#mention-picker-list [data-insert-mention]').forEach(btn => {
        btn.onclick = () => {
          if (!textarea) return;
          const handle = `@${btn.dataset.insertMention}`;
          const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
          const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;
          const before = textarea.value.slice(0, start);
          const after = textarea.value.slice(end);
          const prefix = before && !/\s$/.test(before) ? ' ' : '';
          const suffix = after && !/^\s/.test(after) ? ' ' : ' ';
          const insertion = `${prefix}${handle}${suffix}`;
          textarea.value = before + insertion + after;
          const nextCursor = before.length + insertion.length;
          textarea.focus();
          if (typeof textarea.setSelectionRange === 'function') textarea.setSelectionRange(nextCursor, nextCursor);
        };
      });
      document.getElementById('task-note-form').onsubmit = async event => {
        event.preventDefault(); const value = String(new FormData(event.currentTarget).get('note') || '').trim();
        if (value.length > 4000) return showToast('Task note cannot exceed 4,000 characters.', 'error');
        const previous = task.note || ''; if (previous === value) return closeModal();
        task.note = value; task.updatedBy = user.name; task.updatedAt = new Date().toISOString();
        logActivity('Task Status Updated', job.projectNumber, task.name, task.status, task.status, task.filePath, value || 'Task note cleared');
        const saved = await saveState(); if (saved) { closeModal(); refreshAfterTaskMutation(jobId, taskId); showToast('Task note saved. Mentioned employees will receive a notification.', 'success'); }
      };
    }

    function updateBulkTaskToolbar() {
      const toolbar = document.getElementById('bulk-task-toolbar');
      const count = document.getElementById('bulk-selection-count');
      const selected = new Set(state.selectedTaskIds || []);
      const available = [...document.querySelectorAll('[data-select-bulk-task]')];
      const visible = available.filter(box => { const row = box.closest('[data-task-row]'); return !box.disabled && row && row.style.display !== 'none' && !row.classList.contains('hidden'); });
      if (toolbar) toolbar.classList.toggle('hidden', selected.size === 0);
      if (count) count.textContent = `${selected.size} selected`;
      const selectVisible = document.getElementById('bulk-select-visible');
      if (selectVisible) {
        selectVisible.checked = visible.length > 0 && visible.every(box => selected.has(box.dataset.selectBulkTask));
        selectVisible.indeterminate = visible.some(box => selected.has(box.dataset.selectBulkTask)) && !selectVisible.checked;
      }
    }

    function openBulkTaskActions() {
      const job = state.jobs.find(item => item.id === state.selectedJobId);
      const ids = [...new Set(state.selectedTaskIds || [])];
      const selected = job ? ids.map(id => (job.tasks || []).find(task => task.id === id)).filter(Boolean) : [];
      if (!job || !selected.length) return showToast('Select at least one task first.', 'warn');
      const manager = ['Admin', 'Moderator'].includes(getCurrentUser()?.role);
      const actionOptions = `${manager ? '<option value="assign">Bulk Reassign</option>' : ''}<option value="status">Bulk Status Update</option>${manager ? '<option value="priority">Bulk Priority Update</option><option value="archive">Bulk Archive</option><option value="restore">Restore Archived Tasks</option>' : ''}`;
      openModal(`<div class="fiber-bulk-modal w-full max-w-xl bg-white rounded-2xl shadow-2xl p-5 sm:p-6 space-y-4"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-widest text-blue-600 font-bold">Bulk task operations</p><h3 class="text-lg font-bold text-slate-900">Update ${selected.length} selected task${selected.length === 1 ? '' : 's'}</h3><p class="text-xs text-slate-500 mt-1">${esc(job.projectNumber)} · Changes are applied together and recorded in Activity Log.</p></div><button id="close-modal-btn" type="button" class="text-2xl text-slate-400">×</button></div><form id="bulk-task-form" class="space-y-3"><label class="block"><span class="block text-xs font-semibold text-slate-600 mb-1">Action</span><select id="bulk-action-type" name="action" class="w-full rounded-lg border border-slate-300 p-2.5 text-sm">${actionOptions}</select></label>${manager ? `<label id="bulk-assignee-wrap" class="hidden block"><span class="block text-xs font-semibold text-slate-600 mb-1">Assign to</span><select name="assignee" class="w-full rounded-lg border border-slate-300 p-2.5 text-sm"><option value="">Unassigned</option>${usersSortedByName(state.users.filter(user => user.enabled !== false)).map(user => `<option value="${esc(user.id)}">${esc(user.name)}</option>`).join('')}</select></label>` : ''}<label id="bulk-status-wrap" class="hidden block"><span class="block text-xs font-semibold text-slate-600 mb-1">New status</span><select name="status" class="w-full rounded-lg border border-slate-300 p-2.5 text-sm">${TASK_STATUSES.map(status => `<option value="${esc(status)}">${esc(status)}</option>`).join('')}</select></label>${manager ? `<label id="bulk-priority-wrap" class="hidden block"><span class="block text-xs font-semibold text-slate-600 mb-1">New priority</span><select name="priority" class="w-full rounded-lg border border-slate-300 p-2.5 text-sm">${['Normal','Low','Medium','High','Critical'].map(priority => `<option value="${priority}">${priority}</option>`).join('')}</select></label>` : ''}<label id="bulk-reason-wrap" class="hidden block"><span class="block text-xs font-semibold text-slate-600 mb-1">Resolution / Reopen reason</span><textarea name="reason" rows="3" class="w-full rounded-lg border border-slate-300 p-2.5 text-sm" placeholder="Required when resolving doubts/queries or reopening completed tasks"></textarea></label><p id="bulk-action-hint" class="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">Select an action to see its details.</p><div class="flex justify-end gap-2"><button type="button" id="bulk-cancel" class="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button><button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Apply to ${selected.length} Tasks</button></div></form></div>`);
      const actionSelect = document.getElementById('bulk-action-type');
      const syncFields = () => {
        const action = actionSelect?.value;
        const show = (id, yes) => { const node = document.getElementById(id); if (node) node.classList.toggle('hidden', !yes); };
        show('bulk-assignee-wrap', action === 'assign'); show('bulk-status-wrap', action === 'status'); show('bulk-priority-wrap', action === 'priority');
        const needsReason = action === 'status' && selected.some(task => ['Have Doubt','Need Query Raise'].includes(task.status)) || action === 'status' && selected.some(task => task.status === 'Completed');
        show('bulk-reason-wrap', needsReason);
        const hint = document.getElementById('bulk-action-hint');
        if (hint) hint.textContent = action === 'assign' ? 'Only Admins and Moderators can reassign tasks. Existing assignments will be replaced.' : action === 'status' ? 'Status changes follow normal task rules. Resolving queries or reopening completed tasks requires a reason.' : action === 'priority' ? 'Priority updates are manager-only and will be logged for every changed task.' : action === 'archive' ? 'Archived tasks are hidden from the active task list. You can restore them from View Archived Tasks.' : 'Selected archived tasks will be restored to the active task list.';
      };
      actionSelect?.addEventListener('change', syncFields); syncFields();
      document.getElementById('close-modal-btn')?.addEventListener('click', closeModal);
      document.getElementById('bulk-cancel')?.addEventListener('click', closeModal);
      document.getElementById('bulk-task-form')?.addEventListener('submit', async event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget); const action = String(form.get('action') || '');
        const actor = getCurrentUser(); const now = new Date().toISOString();
        const targetStatus = String(form.get('status') || ''); const reason = String(form.get('reason') || '').trim();
        if (action === 'status') {
          const requiresReason = selected.some(task => (['Have Doubt','Need Query Raise'].includes(task.status) && !['Have Doubt','Need Query Raise'].includes(targetStatus)) || (task.status === 'Completed' && targetStatus !== 'Completed'));
          if (requiresReason && reason.length < 5) return showToast('Enter a resolution or reopen reason of at least 5 characters.', 'error');
          if (selected.some(task => task.status === 'Completed' && targetStatus !== 'Completed') && !manager) return showToast('Only Admin or Moderator can reopen completed tasks.', 'error');
          if (selected.some(task => task.assignedTo && task.assignedTo !== actor.id) && !manager) return showToast('One or more selected tasks are assigned to another employee.', 'error');
        }
        if (['assign','priority','archive','restore'].includes(action) && !manager) return showToast('Only Admin or Moderator can perform this bulk action.', 'error');
        if (['archive','restore'].includes(action) && !confirm(`${action === 'archive' ? 'Archive' : 'Restore'} ${selected.length} selected tasks?`)) return;
        let changed = 0;
        const undoSnapshots = [];
        for (const task of selected) {
          const previous = { ...task };
          let mutated = false;
          if (action === 'assign') {
            const assigneeId = String(form.get('assignee') || '');
            if ((task.assignedTo || '') === assigneeId) continue;
            task.assignedTo = assigneeId;
            mutated = true;
            const oldName = (state.users.find(user => user.id === previous.assignedTo) || {}).name || 'Unassigned';
            const newName = (state.users.find(user => user.id === assigneeId) || {}).name || 'Unassigned';
            logActivity('Task Assigned', job.projectNumber, task.name, oldName, newName, '', 'Bulk reassignment');
          } else if (action === 'status') {
            if (task.status === targetStatus) continue;
            const oldStatus = task.status;
            if (!task.assignedTo) task.assignedTo = actor.id;
            task.status = targetStatus; task.locked = targetStatus === 'Completed';
            mutated = true;
            if (['Have Doubt','Need Query Raise'].includes(oldStatus) && !['Have Doubt','Need Query Raise'].includes(targetStatus)) {
              task.note = `Resolved: ${reason}`;
              logActivity('Query Resolved', job.projectNumber, task.name, oldStatus, targetStatus, task.filePath, reason);
            } else if (oldStatus === 'Completed' && targetStatus !== 'Completed') {
              logActivity('Task Reverted', job.projectNumber, task.name, oldStatus, targetStatus, task.filePath, reason);
            } else {
              logActivity(targetStatus === 'Completed' ? 'Task Completed' : 'Task Status Updated', job.projectNumber, task.name, oldStatus, targetStatus, task.filePath, 'Bulk status update');
              if (targetStatus === 'Completed' && oldStatus !== 'Completed') awardCompanionTaskXp(25, task.name);
            }
          } else if (action === 'priority') {
            const priority = String(form.get('priority') || 'Normal');
            if ((task.priority || 'Normal') === priority) continue;
            task.priority = priority;
            mutated = true;
            logActivity('Task Priority Updated', job.projectNumber, task.name, previous.priority || 'Normal', priority, '', 'Bulk priority update');
          } else if (action === 'archive') {
            if (task.archivedAt) continue;
            task.archivedAt = now;
            mutated = true;
            logActivity('Task Archived', job.projectNumber, task.name, 'Active', 'Archived', '', 'Bulk task archive');
          } else if (action === 'restore') {
            if (!task.archivedAt) continue;
            task.archivedAt = null;
            mutated = true;
            logActivity('Task Restored', job.projectNumber, task.name, 'Archived', 'Active', '', 'Bulk task restore');
          } else return showToast('Choose a valid bulk action.', 'error');
          if (mutated) {
            undoSnapshots.push({
              taskId: task.id,
              assignedTo: previous.assignedTo || '',
              status: previous.status,
              locked: Boolean(previous.locked),
              note: previous.note || '',
              priority: previous.priority || 'Normal',
              archivedAt: previous.archivedAt || null,
              updatedBy: previous.updatedBy || '',
              updatedAt: previous.updatedAt || ''
            });
            task.updatedBy = actor.name; task.updatedAt = now; changed += 1;
          }
        }
        if (!changed) return showToast('No selected tasks required changes.', 'info');
        const saved = await saveState();
        if (!saved) return;
        const jobIdForUndo = job.id;
        state.selectedTaskIds = []; closeModal(); render();
        showToast(`Updated ${changed} task${changed === 1 ? '' : 's'}.`, 'success', {
          duration: 5000,
          actionLabel: 'Undo',
          onAction: async () => {
            const liveJob = state.jobs.find(item => item.id === jobIdForUndo);
            if (!liveJob) return showToast('Job is no longer available to undo.', 'error');
            let restored = 0;
            for (const snap of undoSnapshots) {
              const liveTask = (liveJob.tasks || []).find(t => t.id === snap.taskId);
              if (!liveTask) continue;
              liveTask.assignedTo = snap.assignedTo;
              liveTask.status = snap.status;
              liveTask.locked = snap.locked;
              liveTask.note = snap.note;
              liveTask.priority = snap.priority;
              liveTask.archivedAt = snap.archivedAt;
              liveTask.updatedBy = actor.name;
              liveTask.updatedAt = new Date().toISOString();
              logActivity('Bulk Change Undone', liveJob.projectNumber, liveTask.name, '', snap.status, liveTask.filePath || '', 'Undo within 5 seconds');
              restored += 1;
            }
            if (!restored) return;
            const undone = await saveState();
            if (undone) { render(); showToast(`Reverted ${restored} task${restored === 1 ? '' : 's'}.`, 'info'); }
          }
        });
      });
    }

    function renderJobsTab(canCreateJob) {
      const u = getCurrentUser();
      const canRevert = u.role === 'Admin' || u.role === 'Moderator';
      const canDeleteJobs = u.role === 'Admin';
      const viewMode = state.jobViewMode || 'list';
      const listDisplayMode = state.jobListDisplayMode === 'card' ? 'card' : 'list';

      // PAGE 1: ALL JOBS & CURRENT STATUS
      if (viewMode === 'list') {
        const q = (state.jobSearchQuery || '').trim().toLowerCase();
        const stFilter = state.jobStatusFilter || 'All';
        const showArchived = Boolean(state.showArchivedJobs);
        const filterToday = isoDaysOffset(0);
        const filteredJobs = state.jobs.filter(j => {
          const matchArchive = Boolean(j.archivedAt) === showArchived;
          const matchSt = stFilter === 'All' || j.status === stFilter;
          const matchQ = !q || [j.projectNumber,j.cityName,j.state,j.hubId,j.clliCode].some(value=>String(value||'').toLowerCase().includes(q));
          const tasks = j.tasks || []; const due = j.dueDate || '';
          const matchAssignee = state.jobAssigneeFilter === 'All' || tasks.some(task=>task.assignedTo===state.jobAssigneeFilter);
          const matchPriority = state.jobPriorityFilter === 'All' || (j.priority || 'Normal') === state.jobPriorityFilter;
          const matchCategory = state.jobTaskCategoryFilter === 'All' || tasks.some(task=>task.category===state.jobTaskCategoryFilter);
          const matchDue = state.jobDueFilter === 'All' || (state.jobDueFilter === 'No deadline' ? !due : state.jobDueFilter === 'Overdue' ? Boolean(due && due < filterToday && j.status !== 'Delivered') : state.jobDueFilter === 'Today' ? due === filterToday : state.jobDueFilter === 'Upcoming' ? Boolean(due && due > filterToday) : true);
          return matchArchive && matchSt && matchQ && matchAssignee && matchPriority && matchCategory && matchDue;
        });

        const activeBlockersCount = getActiveJobBlockers().length;
        return `
          <div class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-bold text-slate-900">${showArchived ? 'Archived Jobs' : 'Active Jobs'} (${filteredJobs.length})</h2>
                <p class="text-xs text-slate-500">${showArchived ? 'Archived jobs are retained for historical reference.' : 'View active jobs, progress and project tasks.'}</p>
              </div>
              <div class="flex items-center gap-2 flex-wrap justify-end">
                <button type="button" id="open-qc-doubt-queue" class="inline-flex items-center gap-1.5 px-3 py-2 border rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${activeBlockersCount > 0 ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}">
                  <i data-lucide="shield-alert" class="w-3.5 h-3.5"></i>
                  <span>QC &amp; Doubts <span class="tabular-nums">(${activeBlockersCount})</span></span>
                </button>
                <div class="fiber-job-view-toggle inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1" role="group" aria-label="Jobs display mode">
                  <button type="button" data-job-list-layout="list" aria-pressed="${listDisplayMode === 'list'}" class="fiber-job-view-button ${listDisplayMode === 'list' ? 'is-active' : ''}"><i data-lucide="list" class="w-3.5 h-3.5"></i><span>List</span></button>
                  <button type="button" data-job-list-layout="card" aria-pressed="${listDisplayMode === 'card'}" class="fiber-job-view-button ${listDisplayMode === 'card' ? 'is-active' : ''}"><i data-lucide="layout-grid" class="w-3.5 h-3.5"></i><span>Cards</span></button>
                </div>
                <button id="toggle-archived-jobs" class="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0">${showArchived ? 'View Active Jobs' : 'View Archived'}</button>
              ${canCreateJob && !showArchived ? `
                <button type="button" id="new-job-btn" class="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs whitespace-nowrap shrink-0">
                  <i data-lucide="plus" class="w-4 h-4"></i> New Job
                </button>
              ` : ''}
              </div>
            </div>

            <div class="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
              <div class="relative flex-1 min-w-[200px]">
                <input id="job-search-input" type="search" autocomplete="off" spellcheck="false" value="${esc(state.jobSearchQuery || '')}" placeholder="Search by Project #, City, State, HUB ID, or CLLI..." class="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
                <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2"></i>
              </div>
              <select id="job-list-status-filter" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="All">All Job Statuses</option>
                ${JOB_STATUSES.map(st => `<option value="${st}" ${stFilter === st ? 'selected' : ''}>${jobStatusDisplayLabel(st)}</option>`).join('')}
              </select>
              <button type="button" id="manage-job-columns" class="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"><i data-lucide="columns-3" class="w-3.5 h-3.5"></i> Columns</button>
              <select id="job-list-assignee-filter" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"><option value="All">All Employees</option>${usersSortedByName(state.users).map(user=>`<option value="${esc(user.id)}" ${state.jobAssigneeFilter===user.id?'selected':''}>${esc(user.name)}</option>`).join('')}</select>
              <select id="job-list-priority-filter" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"><option value="All">All Job Priorities</option>${['Critical','High','Medium','Low','Normal'].map(value=>`<option value="${value}" ${state.jobPriorityFilter===value?'selected':''}>${value}</option>`).join('')}</select>
              <select id="job-list-due-filter" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"><option value="All">All Due Dates</option>${['Overdue','Today','Upcoming','No deadline'].map(value=>`<option value="${value}" ${state.jobDueFilter===value?'selected':''}>${value}</option>`).join('')}</select>
              <select id="job-list-category-filter" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"><option value="All">All Task Categories</option>${[...new Set((state.jobs||[]).flatMap(job=>(job.tasks||[]).map(task=>task.category)).filter(Boolean))].sort().map(value=>`<option value="${esc(value)}" ${state.jobTaskCategoryFilter===value?'selected':''}>${esc(value)}</option>`).join('')}</select>
              ${listDisplayMode === 'list' ? `<div class="fiber-density-switch ml-auto inline-flex items-center rounded-lg border border-slate-200 p-0.5 text-[11px] font-semibold" role="group" aria-label="Table row density"><button type="button" data-set-density="comfortable" aria-pressed="${getTableDensity() === 'comfortable' ? 'true' : 'false'}" class="px-2.5 py-1 rounded-md ${getTableDensity() === 'comfortable' ? 'is-active' : ''}">Comfortable</button><button type="button" data-set-density="compact" aria-pressed="${getTableDensity() === 'compact' ? 'true' : 'false'}" class="px-2.5 py-1 rounded-md ${getTableDensity() === 'compact' ? 'is-active' : ''}">Compact</button></div>` : ''}
            </div>

            ${(() => {
              const today = isoDaysOffset(0);
              const deliveryByJobId = getDeliveryEventsByJobId();
              if (listDisplayMode === 'card') {
                return `<div class="fiber-job-card-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                  ${filteredJobs.map(j => {
                    const done = j.tasks.filter(t => t.status === 'Completed').length;
                    const total = j.tasks.length || 0;
                    const pct = total ? Math.round((done / total) * 100) : 0;
                    const doubts = j.tasks.filter(t => t.status === 'Have Doubt' || t.status === 'Need Query Raise').length;
                    const otp = jobOtpInfo(j, today, deliveryByJobId);
                    const remark = String(j.otpMissRemark || '').trim();
                    return `<div class="fiber-job-card-shell relative min-w-0">
                      <article class="fiber-job-card ${otp.missed ? 'is-otp-miss' : ''} rounded-xl border p-4 min-w-0 flex flex-col gap-3" data-job-card="${esc(j.id)}" data-open-job="${esc(j.id)}" role="button" tabindex="0" aria-label="Open details for ${esc(j.projectNumber)}">
                        <div class="flex items-start justify-between gap-2"><div class="min-w-0"><h3 class="fiber-job-card-project text-left font-bold text-sm break-words">${esc(j.projectNumber)}</h3><p class="fiber-job-card-location text-xs mt-1">${esc(j.cityName)}, ${esc(j.state)}</p></div><div class="flex flex-col items-end gap-1 shrink-0"><span class="fiber-job-card-status px-2 py-1 rounded-full border text-[10px] font-semibold">${esc(jobStatusDisplayLabel(j.status))}</span>${otp.missed ? `<span class="fiber-otp-miss-badge px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap">OTP Miss${otp.daysLate > 0 ? ` · ${otp.daysLate}d late` : ''}</span>` : ''}<span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${jobPriorityBadgeClass(j.priority)}">${esc(j.priority || 'Normal')} Priority</span></div></div>
                        <div class="fiber-job-card-meta grid grid-cols-2 gap-2 text-[11px]"><div><span class="block">HUB ID</span><strong>${esc(j.hubId || '—')}</strong></div><div><span class="block">${otp.missed ? 'Commitment (Missed)' : 'Due date'}</span><strong class="${otp.missed ? 'text-rose-600 dark:text-rose-300' : ''}">${esc(j.dueDate || '—')}</strong></div><div><span class="block">Infinium</span><strong>${esc(j.infiniumId || '—')}</strong></div><div><span class="block">CLLI</span><strong>${esc(j.clliCode || '—')}</strong></div></div>
                        ${otp.missed || remark ? `<div class="fiber-otp-miss-box rounded-lg border px-2.5 py-2 text-[11px] space-y-1.5" data-no-card-open>
                          <div class="flex items-center justify-between gap-2">
                            <span class="font-bold uppercase tracking-wide text-[10px]">OTP Miss Remark</span>
                            ${canRevert ? `<button type="button" data-otp-remark-job="${esc(j.id)}" class="fiber-otp-miss-btn px-2 py-0.5 rounded-md border text-[10px] font-semibold shrink-0">${remark ? 'Edit Remark' : 'Add Remark'}</button>` : ''}
                          </div>
                          ${remark ? `<p class="leading-snug whitespace-pre-wrap break-words">${esc(remark)}</p>${j.otpMissRemarkBy ? `<p class="text-[10px] opacity-75">By ${esc(j.otpMissRemarkBy)}${j.otpMissRemarkAt ? ` · ${esc(formatDT(j.otpMissRemarkAt))}` : ''}</p>` : ''}` : `<p class="text-[10px] opacity-75">${otp.reason === 'late-delivery' ? `Delivered ${otp.daysLate}d after due date. ` : ''}No remark added yet${canRevert ? ' — explain why OTP was missed.' : ' (Admin / Moderator).'}</p>`}
                        </div>` : ''}
                        <div class="fiber-job-card-team-slot">${jobAssigneeAvatarsMarkup(j) || '<span class="fiber-job-card-team-placeholder" aria-hidden="true"></span>'}</div>
                        <p class="text-[11px] text-slate-500">Active workload: <strong>${j.tasks.filter(task=>task.status!=='Completed'&&!task.archivedAt).length}</strong> tasks across this job</p>
                        <div><div class="flex items-center justify-between text-[11px] mb-1"><span class="fiber-job-card-meta-label">Task progress</span><strong>${done}/${total} · ${pct}%</strong></div><div class="fiber-job-card-progress rounded-full h-2 overflow-hidden"><div class="bg-blue-600 h-full rounded-full" style="width:${pct}%"></div></div></div>
                        <div class="flex items-center justify-between gap-2 mt-auto"><span class="text-[10px] ${doubts ? 'text-amber-700 font-semibold' : 'text-slate-400'} ${canDeleteJobs ? 'pr-10' : ''}">${doubts ? `${doubts} Doubt/Query` : 'No open doubts'}</span></div>
                      </article>
                      ${canDeleteJobs ? `<button type="button" data-delete-job="${esc(j.id)}" title="Permanently delete ${esc(j.projectNumber)}" aria-label="Permanently delete ${esc(j.projectNumber)}" class="fiber-job-card-delete absolute right-4 bottom-4 inline-flex items-center justify-center w-8 h-8 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
                    </div>`;
                  }).join('') || '<div class="fiber-empty-state fiber-job-card-empty col-span-full text-sm">No jobs match your filter.</div>'}
                </div>`;
              }
              const preferences = getJobListColumnPreferences();
              const visibleColumns = preferences.order.filter(id => preferences.visible.includes(id));
              return `<div class="fiber-mobile-table-wrap bg-white rounded-xl border border-slate-200 max-h-[68vh] overflow-auto custom-scroll shadow-xs">
                <table id="jobs-list-table" data-no-column-tools="true" class="fiber-sticky-table fiber-mobile-cards w-full min-w-[980px] text-left text-xs">
                  <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase"><tr>${visibleColumns.map(id => { const column = JOB_LIST_COLUMN_DEFS.find(item => item.id === id); return `<th data-job-column="${id}" class="px-4 py-3 whitespace-nowrap">${esc(column.label)}</th>`; }).join('')}</tr></thead>
                  <tbody class="divide-y divide-slate-100">
                    ${filteredJobs.length === 0 ? `<tr><td colspan="${visibleColumns.length}" class="px-4 py-8 text-center text-slate-500">No jobs match your filter.</td></tr>` : ''}
                    ${filteredJobs.map(job => {
                      const done = (job.tasks || []).filter(task => task.status === 'Completed').length;
                      const total = (job.tasks || []).length;
                      const pct = total ? Math.round((done / total) * 100) : 0;
                      const doubts = (job.tasks || []).filter(task => task.status === 'Have Doubt' || task.status === 'Need Query Raise').length;
                      const otp = jobOtpInfo(job, today, deliveryByJobId);
                      const metrics = { done, total, pct, doubts, otp };
                      return `<tr class="hover:bg-blue-50/40 transition" data-job-list-row="${esc(job.id)}">${visibleColumns.map(id => renderJobListCell(id, job, metrics, canDeleteJobs)).join('')}</tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>`;
            })()}
          </div>
        `;
      }

      // PAGE 2: JOB DETAILS & 48 TASKS
      const selectedJob = state.jobs.find(j => j.id === state.selectedJobId) || state.jobs[0];
      if (!selectedJob) {
        return `<div class="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">No job selected. <button id="back-to-jobs-btn" class="text-blue-600 font-semibold underline ml-1">Back to All Jobs</button></div>`;
      }

      // Keep all tasks matching the dropdown filters mounted. The text search
      // filters existing rows in-place, so typing never replaces the input node.
      const taskFilterToday = isoDaysOffset(0);
      const filteredTasks = selectedJob.tasks.filter(t => {
        const matchCat = state.categoryFilter === 'All' || t.category === state.categoryFilter;
        const matchStatus = state.statusFilter === 'All' || t.status === state.statusFilter;
        const matchAssignee = state.taskAssigneeFilter === 'All' || t.assignedTo === state.taskAssigneeFilter;
        const matchPriority = state.taskPriorityFilter === 'All' || (t.priority || 'Normal') === state.taskPriorityFilter;
        const due = t.dueDate || '';
        const matchDue = state.taskDueFilter === 'All' || (state.taskDueFilter === 'No deadline' ? !due : state.taskDueFilter === 'Overdue' ? Boolean(due && due < taskFilterToday && t.status !== 'Completed') : state.taskDueFilter === 'Today' ? due === taskFilterToday : state.taskDueFilter === 'Upcoming' ? Boolean(due && due > taskFilterToday) : true);
        const matchArchive = Boolean(t.archivedAt) === Boolean(state.showArchivedTasks);
        return matchCat && matchStatus && matchAssignee && matchPriority && matchDue && matchArchive;
      });

      const grouped = {};
      filteredTasks.forEach(t => {
        if (!grouped[t.category]) grouped[t.category] = [];
        grouped[t.category].push(t);
      });

      const doneCount = selectedJob.tasks.filter(t => t.status === 'Completed').length;
      const doubtCount = selectedJob.tasks.filter(t => t.status === 'Have Doubt' || t.status === 'Need Query Raise').length;
      const selectedOtp = jobOtpInfo(selectedJob);
      const selectedOtpRemark = String(selectedJob.otpMissRemark || '').trim();

      return `
        <div class="space-y-4">
          <div class="flex items-center justify-between gap-3">
            <button id="back-to-jobs-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold shadow-xs">
              <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i> Back to All Jobs
            </button>
            <div class="flex items-center gap-2">
              <span class="text-xs text-slate-500">Job Details • ${esc(selectedJob.projectNumber)}</span>
              ${canRevert ? `<button id="edit-job-details-btn" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold hover:bg-slate-50">Edit Details</button><button id="archive-job-btn" data-archived="${Boolean(selectedJob.archivedAt)}" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold hover:bg-slate-50">${selectedJob.archivedAt ? 'Restore Job' : 'Archive Job'}</button>` : ''}
              ${canDeleteJobs ? `<button id="delete-job-btn" data-job-id="${esc(selectedJob.id)}" class="inline-flex items-center gap-1 px-3 py-1.5 border border-rose-200 bg-rose-50 text-rose-700 rounded-lg text-xs font-semibold hover:bg-rose-100"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Delete</button>` : ''}
            </div>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-xs">
            <div class="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h2 class="text-lg font-bold text-slate-900">${esc(selectedJob.projectNumber)}</h2>
                  <span class="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">${esc(selectedJob.cityName)}, ${esc(selectedJob.state)}</span>
                  ${selectedOtp.missed ? `<span class="fiber-otp-miss-badge text-xs px-2 py-0.5 rounded-full border font-bold">OTP Miss${selectedOtp.daysLate > 0 ? ` · ${selectedOtp.daysLate}d late` : ''}</span>` : ''}
                  <span data-job-completed-count class="text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">${doneCount}/${selectedJob.tasks.length} Completed</span>
                  <span data-job-doubt-count class="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold ${doubtCount ? '' : 'hidden'}">${doubtCount} Doubt/Query</span>
                </div>
                <p class="text-xs text-slate-500 mt-1">Created by ${esc(selectedJob.createdBy)} • Received: ${esc(selectedJob.receivedDate)} • Due: <strong class="text-slate-700">${esc(selectedJob.dueDate)}</strong></p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <label class="text-xs font-semibold text-slate-600" for="job-priority-select">Job Priority:</label>
                <select id="job-priority-select" data-job-id="${selectedJob.id}" ${!['Admin', 'Moderator'].includes(getCurrentUser().role) ? 'disabled title="Only Admin or Moderator can change job priority"' : ''} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white">
                  ${JOB_PRIORITIES.map(value => `<option value="${value}" ${(selectedJob.priority || 'Normal') === value ? 'selected' : ''}>${value}</option>`).join('')}
                </select>
                <label class="text-xs font-semibold text-slate-600" for="job-status-select">Job Status:</label>
                <select id="job-status-select" data-job-id="${selectedJob.id}" ${!['Admin', 'Moderator'].includes(getCurrentUser().role) ? 'disabled title="Only Admin or Moderator can change job status"' : ''} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white">
                  ${JOB_STATUSES.map(st => `<option value="${st}" ${selectedJob.status === st ? 'selected' : ''}>${jobStatusDisplayLabel(st)}</option>`).join('')}
                </select>
              </div>
              <p class="text-[10px] text-slate-500 mt-2">Delivery is recorded only when Job Status is explicitly set to Delivered. Completing every task or setting the job to Completed does not mark it as delivered.</p>
            </div>

            ${selectedOtp.missed || selectedOtpRemark ? `<div class="fiber-otp-miss-box rounded-lg border p-3 mb-3 space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <span class="font-bold text-xs uppercase tracking-wide">OTP Miss Remark</span>
                  ${selectedOtp.missed ? `<span class="text-[11px] opacity-80">${selectedOtp.reason === 'late-delivery' ? `Delivered ${selectedOtp.daysLate}d late (${esc(selectedOtp.deliveryDate)})` : `Commitment ${esc(selectedOtp.dueDate)} missed by ${selectedOtp.daysLate}d`}</span>` : ''}
                </div>
                ${canRevert ? `<button type="button" data-otp-remark-job="${esc(selectedJob.id)}" class="fiber-otp-miss-btn px-2.5 py-1 rounded-md border text-[11px] font-semibold">${selectedOtpRemark ? 'Edit Remark' : 'Add Remark'}</button>` : ''}
              </div>
              ${selectedOtpRemark ? `<p class="text-xs whitespace-pre-wrap break-words">${esc(selectedOtpRemark)}</p>${selectedJob.otpMissRemarkBy ? `<p class="text-[10px] opacity-75">Last updated by ${esc(selectedJob.otpMissRemarkBy)}${selectedJob.otpMissRemarkAt ? ` · ${esc(formatDT(selectedJob.otpMissRemarkAt))}` : ''}</p>` : ''}` : `<p class="text-xs opacity-75">No remark added yet${canRevert ? ' — explain why this job missed its OTP commitment.' : ' (Admin / Moderator can add a remark).'}</p>`}
            </div>` : ''}

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200/80 mb-3">
              <div><span class="text-slate-500 block">HUB ID</span><span class="font-semibold text-slate-800">${esc(selectedJob.hubId)}</span></div>
              <div><span class="text-slate-500 block">Infinium ID</span><span class="font-semibold text-slate-800">${esc(selectedJob.infiniumId)}</span></div>
              <div><span class="text-slate-500 block">CLLI Code</span><span class="font-semibold text-slate-800">${esc(selectedJob.clliCode)}</span></div>
              <div><span class="text-slate-500 block">Input Data Path</span><span class="font-mono text-[11px] text-blue-700 break-all">${esc(selectedJob.inputDataPath)}</span></div>
            </div>

            <div class="rounded-lg border border-blue-100 bg-blue-50/60 p-3 space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <label class="text-xs font-semibold text-slate-700 whitespace-nowrap" for="job-output-path-input">Shared Job Output Path:</label>
                <span class="text-[11px] text-blue-700">All employees with access to this job can save and open this path.</span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <input id="job-output-path-input" data-job-id="${selectedJob.id}" value="${esc(selectedJob.outputFilePath)}" placeholder="Paste a shared folder path or HTTPS link..." class="flex-1 min-w-[220px] px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono bg-white" />
                <button id="save-job-path-btn" data-job-id="${selectedJob.id}" class="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold">Save Path</button>
                ${selectedJob.outputFilePath ? `<button data-open-output-path="${esc(selectedJob.outputFilePath)}" class="inline-flex items-center gap-1 px-3 py-2 border border-blue-200 bg-white text-blue-700 rounded-lg text-xs font-semibold hover:bg-blue-50"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> Open</button><button data-copy-path="${esc(selectedJob.outputFilePath)}" class="px-3 py-2 border border-slate-300 bg-white rounded-lg text-xs font-medium hover:bg-slate-50">Copy</button>` : ''}
              </div>
              <p class="text-[11px] text-slate-500">Use an HTTPS/HTTP link for reliable browser opening. Windows network paths (\\server\share) can be copied by everyone; the browser may block direct file opening depending on device security settings.</p>
            </div>
          </div>

          <div id="task-filters" class="fiber-task-filters bg-white rounded-xl border border-slate-200 p-3">
            <div class="fiber-task-search-wrap relative">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
              <input id="task-search-input" type="search" autocomplete="off" spellcheck="false" value="${esc(state.searchQuery)}" placeholder="Search tasks or file paths..." class="fiber-task-search-input w-full pl-9 pr-3 border border-slate-300 rounded-lg text-sm" />
            </div>
            <select id="cat-filter-select" class="fiber-task-filter-select border border-slate-300 rounded-lg text-sm bg-white">
              <option value="All">All Categories</option>
              ${TASK_TEMPLATE.map(c => `<option value="${c.category}" ${state.categoryFilter === c.category ? 'selected' : ''}>${c.category}</option>`).join('')}
            </select>
            <select id="status-filter-select" class="fiber-task-filter-select border border-slate-300 rounded-lg text-sm bg-white">
              <option value="All">All Statuses</option>
              ${TASK_STATUSES.map(st => `<option value="${st}" ${state.statusFilter === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
            <select id="task-assignee-filter" class="fiber-task-filter-select border border-slate-300 rounded-lg text-sm bg-white"><option value="All">All Employees</option>${usersSortedByName(state.users).map(user => `<option value="${esc(user.id)}" ${state.taskAssigneeFilter === user.id ? 'selected' : ''}>${esc(user.name)}</option>`).join('')}</select>
            <select id="task-priority-filter" class="fiber-task-filter-select border border-slate-300 rounded-lg text-sm bg-white"><option value="All">All Priorities</option>${['Critical','High','Medium','Low','Normal'].map(value => `<option value="${value}" ${state.taskPriorityFilter === value ? 'selected' : ''}>${value}</option>`).join('')}</select>
            <select id="task-due-filter" class="fiber-task-filter-select border border-slate-300 rounded-lg text-sm bg-white"><option value="All">All Due Dates</option>${['Overdue','Today','Upcoming','No deadline'].map(value => `<option value="${value}" ${state.taskDueFilter === value ? 'selected' : ''}>${value}</option>`).join('')}</select>
            <div class="col-span-full flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div class="flex flex-wrap items-center gap-2">
                ${(() => {
                  const myTaskCount = (selectedJob.tasks || []).filter(t => t.assignedTo === u.id && Boolean(t.archivedAt) === Boolean(state.showArchivedTasks)).length;
                  const myActive = state.taskAssigneeFilter === u.id;
                  const categoryEntries = Object.keys(grouped);
                  const allCollapsed = categoryEntries.length > 0 && categoryEntries.every(cat => Boolean(state.collapsedTaskCategories && state.collapsedTaskCategories[`${selectedJob.id}:${cat}`]));
                  return `
                    <button type="button" id="toggle-my-tasks-only" aria-pressed="${myActive ? 'true' : 'false'}" class="inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${myActive ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}">
                      <i data-lucide="user-check" class="w-3.5 h-3.5"></i>
                      <span>My Tasks <span class="tabular-nums">(${myTaskCount})</span></span>
                    </button>
                    <button type="button" id="toggle-all-task-categories" data-all-collapsed="${allCollapsed ? 'true' : 'false'}" class="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0">
                      <i data-lucide="${allCollapsed ? 'chevrons-up-down' : 'chevrons-down-up'}" class="w-3.5 h-3.5"></i>
                      <span>${allCollapsed ? 'Expand All Categories' : 'Collapse All Categories'}</span>
                    </button>
                  `;
                })()}
                <button type="button" id="toggle-archived-tasks" class="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 whitespace-nowrap shrink-0">${state.showArchivedTasks ? 'View Active Tasks' : 'View Archived Tasks'}</button>
              </div>
              <span id="task-search-result-count" class="fiber-task-result-count hidden text-xs font-medium text-slate-500" aria-live="polite"></span>
            </div>
          </div>
          <div id="bulk-task-toolbar" class="fiber-bulk-toolbar hidden rounded-xl border border-blue-200 bg-blue-50/80 p-3 flex flex-wrap items-center justify-between gap-3" aria-live="polite">
            <div class="flex items-center gap-3 flex-wrap"><label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700"><input id="bulk-select-visible" type="checkbox" class="rounded border-slate-300"> Select visible</label><span id="bulk-selection-count" class="text-xs font-bold text-blue-700">0 selected</span></div>
            <div class="flex items-center gap-2"><button type="button" id="bulk-open-actions" class="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">Bulk Actions</button><button type="button" id="bulk-clear-selection" class="px-3 py-2 rounded-lg border border-blue-200 bg-white text-blue-700 text-xs font-semibold">Clear Selection</button></div>
          </div>

          <div id="task-groups-container" class="space-y-3">
            ${Object.entries(grouped).map(([cat, tasks]) => {
              const catKey = `${selectedJob.id}:${cat}`;
              const isCollapsed = !String(state.searchQuery || '').trim() && Boolean(state.collapsedTaskCategories && state.collapsedTaskCategories[catKey]);
              return `
              <div data-task-category-card="${esc(cat)}" class="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                <button type="button" data-toggle-task-category="${esc(cat)}" aria-expanded="${isCollapsed ? 'false' : 'true'}" class="w-full text-left bg-slate-50 hover:bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 transition-colors">
                  <span class="inline-flex items-center gap-2 min-w-0">
                    <i data-lucide="${isCollapsed ? 'chevron-right' : 'chevron-down'}" class="w-4 h-4 text-slate-400 shrink-0"></i>
                    <h3 class="text-xs font-bold uppercase tracking-wider text-slate-700 min-w-0 break-words">${esc(cat)}</h3>
                  </span>
                  <span data-task-category-count class="text-xs text-slate-500 font-medium whitespace-nowrap tabular-nums">${tasks.filter(t => t.status === 'Completed').length}/${tasks.length} Done</span>
                </button>
                <div data-task-category-body="${esc(cat)}" class="divide-y divide-slate-100 ${isCollapsed ? 'hidden' : ''}">
                  ${tasks.map(t => `
                    <div data-task-row="${esc(t.id)}" data-task-status-value="${esc(t.status)}" data-task-category-value="${esc(t.category)}" data-task-assignee-value="${esc(t.assignedTo || '')}" data-task-priority-value="${esc(t.priority || 'Normal')}" data-task-due-value="${esc(t.dueDate || '')}" data-task-search="${esc([t.name, t.subgroup, t.category, t.status, t.filePath, t.note, t.priority || 'Normal', t.dueDate || '', getUserById(t.assignedTo)?.name || ''].filter(Boolean).join(' ').toLowerCase())}" class="fiber-task-row p-3 hover:bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 transition-colors">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2 flex-wrap">
                          <input type="checkbox" data-select-bulk-task="${esc(t.id)}" aria-label="Select ${esc(t.name)}" ${state.selectedTaskIds.includes(t.id) ? 'checked' : ''} ${!canRevert && (Boolean(t.archivedAt) || t.locked || (t.assignedTo && t.assignedTo !== u.id)) ? 'disabled title="Archived/completed tasks or another employee’s tasks cannot be bulk-updated"' : ''} class="rounded border-slate-300 text-blue-600 focus:ring-blue-500">
                          ${taskAssigneeMarkup(t, 'w-8 h-8')}
                          <span class="text-sm font-semibold text-slate-800">${esc(t.name)}</span>
                          <span class="text-[11px] text-slate-400">${esc(t.subgroup)}</span>
                          <span class="fiber-priority-chip fiber-priority-${String(t.priority || 'Normal').toLowerCase()} text-[10px] px-2 py-0.5 rounded-full font-bold">${esc(t.priority || 'Normal')}</span>${t.dueDate ? `<span class="text-[10px] px-2 py-0.5 rounded-full ${t.dueDate < taskFilterToday && t.status !== 'Completed' ? 'bg-rose-100 text-rose-700' : t.dueDate === taskFilterToday ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}">Due ${esc(t.dueDate)}</span>` : ''}${(t.dependsOn || []).length ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">${t.dependsOn.length} prerequisite(s)</span>` : ''}
                          ${t.archivedAt ? `<span class="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">Archived</span>` : ''}
                          ${t.locked ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded"><i data-lucide="lock" class="w-3 h-3"></i>Locked</span>` : ''}
                        </div>
                        <div data-task-note-display="${esc(t.id)}">${t.note ? `<div class="flex flex-wrap items-start gap-2 mt-1"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-block whitespace-pre-wrap"><strong>Note:</strong> ${esc(t.note)}</p>${(canRevert || (t.assignedTo === u.id && !t.locked)) ? `<button type="button" data-clear-task-note="${esc(t.id)}" data-job-id="${esc(selectedJob.id)}" class="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:text-rose-800 border border-rose-200 bg-rose-50 hover:bg-rose-100 rounded px-2 py-1" title="Clear current note; history is retained"><i data-lucide="eraser" class="w-3 h-3"></i>Clear Note</button>` : ''}</div>` : ''}</div>
                        <p data-task-assignment-label="${esc(t.id)}" class="text-[11px] ${t.assignedTo ? 'text-blue-700' : 'text-slate-400'} mt-0.5">${t.assignedTo ? `Assigned to ${esc(getUserById(t.assignedTo)?.name || 'Unavailable employee')}` : 'Unassigned · the first user to update the status will automatically own this task'}</p>
                        <p data-task-updated-label="${esc(t.id)}" class="text-[11px] text-slate-400 mt-0.5">${t.updatedBy ? `Last updated by ${esc(t.updatedBy)} • ${formatDT(t.updatedAt)}` : ''}</p>
                      </div>

                      <div class="fiber-task-row-controls flex flex-wrap items-center gap-2">
                        ${(canRevert || (t.assignedTo === u.id && !t.locked && !t.archivedAt)) ? `<button type="button" data-edit-task-note="${esc(t.id)}" data-job-id="${esc(selectedJob.id)}" class="px-2 py-1 border border-slate-200 rounded-md text-xs">${t.note ? 'Edit Note' : 'Add Note'}</button>` : ''}
                        ${canRevert ? `<button type="button" data-edit-task-plan="${esc(t.id)}" data-job-id="${esc(selectedJob.id)}" class="px-2 py-1 border border-violet-200 bg-violet-50 text-violet-700 rounded-md text-xs">Plan</button>` : ''}
                        ${canRevert ? `<select data-assign-task="${t.id}" data-job-id="${selectedJob.id}" title="Assign task to employee" class="fiber-task-assign-select max-w-40 px-2 py-1 border border-slate-300 rounded-md text-xs bg-white"><option value="">Unassigned</option>${usersSortedByName(state.users.filter(employee => employee.enabled !== false || t.assignedTo === employee.id)).map(employee => `<option value="${employee.id}" ${t.assignedTo === employee.id ? 'selected' : ''}>${esc(employee.name)}${employee.enabled === false ? ' · Login Revoked (current assignment)' : ''}</option>`).join('')}</select>` : ''}
                        <div class="fiber-task-path-controls flex items-center gap-1 min-w-0" data-task-path-controls="${esc(t.id)}">
                          <input data-task-path-input="${t.id}" data-job-id="${selectedJob.id}" ${(t.locked && !canRevert) || (!canRevert && (Boolean(t.archivedAt) || t.assignedTo !== u.id)) ? 'disabled title="Archived, completed or assigned to another employee"' : ''} value="${esc(t.filePath)}" placeholder="Task file path (optional)..." class="fiber-task-path-input w-48 sm:w-56 px-2.5 py-1 border border-slate-300 rounded-md text-xs font-mono bg-white" />
                          ${t.filePath ? `<button data-copy-path="${esc(t.filePath)}" data-task-copy-path="${esc(t.id)}" title="Copy Path" class="p-1.5 border border-slate-200 rounded-md hover:bg-slate-100 text-slate-600"><i data-lucide="copy" class="w-3.5 h-3.5"></i></button>` : ''}
                        </div>

                        <select data-task-status="${t.id}" data-job-id="${selectedJob.id}" ${t.locked || (!canRevert && (Boolean(t.archivedAt) || (Boolean(t.assignedTo) && t.assignedTo !== u.id))) ? 'disabled title="Archived, completed or assigned to another employee"' : ''} class="fiber-task-status-select px-2.5 py-1 rounded-md border text-xs font-semibold ${statusBadgeClass(t.status)} ${t.locked || (!canRevert && Boolean(t.assignedTo) && t.assignedTo !== u.id) ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}">
                          ${TASK_STATUSES.map(st => `<option value="${st}" ${t.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                        </select>

                        ${t.locked && canRevert ? `
                          <button data-revert-task="${t.id}" data-job-id="${selectedJob.id}" class="px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold">Revert</button>
                        ` : ''}
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            `; }).join('')}
            <div id="task-search-empty-state" class="fiber-empty-state hidden text-xs" role="status">No tasks match your search and selected filters.</div>
          </div>
        </div>
      `;
    }

    function getActiveJobBlockers() {
      const priorityRank = { Critical: 0, High: 1, Medium: 2, Normal: 3, Low: 4 };
      const blockerStatuses = new Set(['QC Required', 'Have Doubt', 'Need Query Raise']);
      const list = [];
      for (const job of state.jobs || []) {
        if (job.archivedAt) continue;
        for (const task of job.tasks || []) {
          if (task.archivedAt || !blockerStatuses.has(task.status)) continue;
          list.push({ job, task });
        }
      }
      return list.sort((a, b) => {
        const pa = priorityRank[a.task.priority || 'Normal'] ?? 3;
        const pb = priorityRank[b.task.priority || 'Normal'] ?? 3;
        if (pa !== pb) return pa - pb;
        return String(a.job.projectNumber || '').localeCompare(String(b.job.projectNumber || ''));
      });
    }

    let activeBlockerFilter = 'all';
    function openBlockerQueueModal(filter = activeBlockerFilter) {
      const validFilters = new Set(['all', 'qc', 'doubt']);
      activeBlockerFilter = validFilters.has(filter) ? filter : 'all';
      const all = getActiveJobBlockers();
      const qcItems = all.filter(item => item.task.status === 'QC Required');
      const doubtItems = all.filter(item => item.task.status === 'Have Doubt' || item.task.status === 'Need Query Raise');
      const items = activeBlockerFilter === 'qc' ? qcItems : activeBlockerFilter === 'doubt' ? doubtItems : all;
      const tabs = [
        ['all', 'All Blockers & QC', all.length],
        ['qc', 'QC Required', qcItems.length],
        ['doubt', 'Doubts & Queries', doubtItems.length]
      ];
      openModal(`<section class="w-full max-w-3xl max-h-[88vh] overflow-hidden bg-white rounded-2xl shadow-2xl border border-slate-200" role="dialog" aria-modal="true" aria-label="QC and Doubt Queue"><header class="p-5 pb-3 border-b border-slate-200 space-y-3"><div class="flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-amber-700">Cross-job triage</p><h3 class="text-lg font-bold text-slate-900">QC &amp; Doubt Queue</h3><p class="text-xs text-slate-500 mt-1">Tasks awaiting QC review or blocked on doubts across active jobs.</p></div><button type="button" id="blocker-queue-close" class="w-8 h-8 rounded-lg hover:bg-slate-100 text-xl text-slate-400 flex items-center justify-center" aria-label="Close">×</button></div><div class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label="Filter blockers">${tabs.map(([id, label, count]) => `<button type="button" role="tab" aria-selected="${activeBlockerFilter === id ? 'true' : 'false'}" data-blocker-filter="${id}" class="px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition border ${activeBlockerFilter === id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}">${esc(label)} <span class="tabular-nums opacity-80 ml-0.5">(${count})</span></button>`).join('')}</div></header><div class="max-h-[64vh] overflow-y-auto custom-scroll divide-y divide-slate-100">${items.length ? items.map(({ job, task }) => {
        const owner = getUserById(task.assignedTo);
        const statusTone = task.status === 'QC Required' ? 'bg-violet-50 text-violet-700 border-violet-200' : 'bg-amber-50 text-amber-800 border-amber-200';
        return `<article class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50"><div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2"><strong class="text-sm text-slate-900">${esc(task.name)}</strong><span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusTone}">${esc(task.status)}</span></div><p class="text-xs text-slate-500 mt-1">${esc(job.projectNumber)} · ${esc(job.cityName)}, ${esc(job.state)} · ${owner ? `Assigned to ${esc(owner.name)}` : 'Unassigned'}${task.dueDate || job.dueDate ? ` · Due ${esc(task.dueDate || job.dueDate)}` : ''}</p>${task.note ? `<p class="text-xs text-amber-800 mt-1.5 line-clamp-2">${esc(task.note)}</p>` : ''}</div><button type="button" data-blocker-open-task="${esc(task.id)}" data-job-id="${esc(job.id)}" class="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5">Open Task <i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i></button></article>`;
      }).join('') : `<div class="fiber-empty-state m-4"><p class="text-sm font-semibold text-slate-700">No matching QC or doubt tasks</p><p class="text-xs text-slate-500 mt-1">All active project tasks in this category are clear.</p></div>`}</div></section>`);
      document.getElementById('blocker-queue-close').onclick = closeModal;
      document.querySelectorAll('[data-blocker-filter]').forEach(btn => {
        btn.onclick = () => openBlockerQueueModal(btn.dataset.blockerFilter);
      });
      document.querySelectorAll('[data-blocker-open-task]').forEach(btn => {
        btn.onclick = () => {
          state.taskAssigneeFilter = 'All';
          state.taskPriorityFilter = 'All';
          state.taskDueFilter = 'All';
          openMonitoringTask(btn.dataset.jobId, btn.dataset.blockerOpenTask);
        };
      });
    }


    // Interactive Monitoring drill-downs. Every dashboard panel opens real
    // workspace records; no duplicate or synthetic data is created.
    function monitoringTaskRefs(predicate = () => true) {
      return state.jobs.flatMap(job => (job.tasks || [])
        .filter(task => predicate(task, job))
        .map(task => ({ job, task })));
    }

    function openMonitoringTask(jobId, taskId) {
      const job = state.jobs.find(item => item.id === jobId);
      const task = job && (job.tasks || []).find(item => item.id === taskId);
      if (!job || !task) {
        closeModal();
        showToast('That task is no longer available. Monitoring has been refreshed.', 'warn');
        return;
      }
      closeModal();
      state.activeTab = 'jobs';
      state.selectedJobId = job.id;
      state.jobViewMode = 'detail';
      state.searchQuery = task.name;
      state.statusFilter = 'All';
      state.categoryFilter = 'All';
      render();
      window.setTimeout(() => {
        const row = Array.from(document.querySelectorAll('[data-task-row]')).find(node => node.dataset.taskRow === task.id);
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          row.classList.add('ring-2', 'ring-blue-400', 'bg-blue-50');
          window.setTimeout(() => row.classList.remove('ring-2', 'ring-blue-400', 'bg-blue-50'), 2400);
        }
      }, 80);
    }

    function openMonitoringTaskDrilldown(title, refs, subtitle = 'Select a record to open its job and task details.') {
      const unique = [];
      const seen = new Set();
      (refs || []).forEach(ref => {
        if (!ref || !ref.job || !ref.task) return;
        const key = `${ref.job.id}|${ref.task.id}`;
        if (!seen.has(key)) { seen.add(key); unique.push(ref); }
      });
      const body = unique.length ? unique.map(({ job, task }) => {
        const owner = state.users.find(user => user.id === task.assignedTo);
        const statusClass = task.status === 'Completed' ? 'text-emerald-700 bg-emerald-50' : ['Have Doubt', 'Need Query Raise'].includes(task.status) ? 'text-amber-800 bg-amber-50' : task.status === 'QC Required' ? 'text-violet-700 bg-violet-50' : 'text-blue-700 bg-blue-50';
        return `<div class="flex flex-col sm:flex-row sm:items-center gap-3 p-3 border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
          <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2"><strong class="text-sm text-slate-900">${esc(task.name)}</strong><span class="text-[10px] font-semibold rounded-full px-2 py-1 ${statusClass}">${esc(task.status)}</span></div><p class="text-xs text-slate-500 mt-1">Project ${esc(job.projectNumber)} · ${esc(job.cityName)}, ${esc(job.state)} · Due ${esc(job.dueDate || '—')}</p><p class="text-[11px] text-slate-500 mt-0.5">${owner ? `Assigned to ${esc(owner.name)}` : 'Unassigned'}${task.updatedBy ? ` · Last updated by ${esc(task.updatedBy)}` : ''}</p>${task.note ? `<p class="text-xs mt-1 text-amber-800">${esc(task.note)}</p>` : ''}</div>
          <button type="button" data-monitor-open-task="${esc(task.id)}" data-job-id="${esc(job.id)}" class="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"><i data-lucide="external-link" class="w-3.5 h-3.5"></i>Open Task</button>
        </div>`;
      }).join('') : '<div class="p-8 text-center text-sm text-slate-500">No matching tasks were found in the current workspace.</div>';
      openModal(`<section class="w-full max-w-3xl max-h-[85vh] overflow-hidden bg-white rounded-2xl shadow-2xl border border-slate-200" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="p-5 border-b border-slate-200 flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">Monitoring drill-down · ${unique.length} task${unique.length === 1 ? '' : 's'}</p><h3 class="text-lg font-bold text-slate-900 mt-1">${esc(title)}</h3><p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p></div><button type="button" id="monitor-drilldown-close" class="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button></header><div class="overflow-y-auto max-h-[65vh]">${body}</div><footer class="p-3 bg-slate-50 border-t border-slate-200 flex justify-end"><button type="button" id="monitor-drilldown-done" class="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold">Close</button></footer></section>`);
      const close = () => closeModal();
      document.getElementById('monitor-drilldown-close')?.addEventListener('click', close);
      document.getElementById('monitor-drilldown-done')?.addEventListener('click', close);
      document.getElementById('modal-root')?.querySelectorAll('[data-monitor-open-task]').forEach(button => {
        button.addEventListener('click', () => openMonitoringTask(button.dataset.jobId, button.dataset.monitorOpenTask));
      });
    }

    function openMonitoringJob(jobId) {
      const job = state.jobs.find(item => item.id === jobId);
      if (!job) return showToast('That job is no longer available.', 'warn');
      closeModal();
      state.activeTab = 'jobs';
      state.selectedJobId = job.id;
      state.jobViewMode = 'detail';
      state.searchQuery = '';
      state.statusFilter = 'All';
      state.categoryFilter = 'All';
      render();
    }

    function openMonitoringJobDrilldown(title, jobs, subtitle = 'Select a project to open its details.') {
      const unique = [...new Map((jobs || []).filter(Boolean).map(job => [job.id, job])).values()];
      const body = unique.length ? unique.map(job => {
        const tasks = job.tasks || [];
        const done = tasks.filter(task => task.status === 'Completed').length;
        const attention = tasks.filter(task => ['Have Doubt', 'Need Query Raise'].includes(task.status)).length;
        return `<div class="flex items-center gap-3 p-3 border-b border-slate-100 last:border-b-0 hover:bg-slate-50"><div class="min-w-0 flex-1"><strong class="text-sm text-slate-900">${esc(job.projectNumber)}</strong><p class="text-xs text-slate-500 mt-1">${esc(job.cityName)}, ${esc(job.state)} · Due ${esc(job.dueDate || '—')}</p><p class="text-[11px] text-slate-500 mt-0.5">${done}/${tasks.length} tasks completed · ${attention} doubts / queries</p></div><button type="button" data-monitor-open-job="${esc(job.id)}" class="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold">Open Job</button></div>`;
      }).join('') : '<div class="p-8 text-center text-sm text-slate-500">No matching jobs were found.</div>';
      openModal(`<section class="w-full max-w-2xl max-h-[85vh] overflow-hidden bg-white rounded-2xl shadow-2xl border border-slate-200" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="p-5 border-b border-slate-200 flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">Monitoring drill-down · ${unique.length} job${unique.length === 1 ? '' : 's'}</p><h3 class="text-lg font-bold text-slate-900 mt-1">${esc(title)}</h3><p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p></div><button type="button" id="monitor-drilldown-close" class="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button></header><div class="overflow-y-auto max-h-[65vh]">${body}</div></section>`);
      document.getElementById('monitor-drilldown-close')?.addEventListener('click', closeModal);
      document.getElementById('modal-root')?.querySelectorAll('[data-monitor-open-job]').forEach(button => button.addEventListener('click', () => openMonitoringJob(button.dataset.monitorOpenJob)));
    }

    function openMonitoringActivityDrilldown(title, logs, subtitle = 'Activity records for the selected chart point.') {
      const rows = (logs || []).slice().sort((a, b) => Date.parse(b.timestamp || '') - Date.parse(a.timestamp || '')).slice(0, 150);
      const body = rows.length ? rows.map(log => {
        const job = state.jobs.find(item => item.projectNumber === log.projectNumber);
        const task = job && (job.tasks || []).find(item => item.name === log.taskName);
        return `<div class="flex items-center gap-3 p-3 border-b border-slate-100 last:border-b-0"><div class="min-w-0 flex-1"><strong class="text-xs text-slate-900">${esc(log.action || 'Activity')}</strong><p class="text-xs text-slate-500 mt-1">${esc(log.projectNumber || '—')} · ${esc(log.taskName || '—')} · ${esc(log.userName || 'Unknown')}</p><p class="text-[11px] text-slate-500 mt-0.5">${esc(formatDT(log.timestamp))} · ${esc(log.oldStatus || '—')} → ${esc(log.newStatus || '—')}</p></div>${job ? `<button type="button" data-monitor-open-activity-job="${esc(job.id)}" data-monitor-open-activity-task="${esc(task ? task.id : '')}" class="shrink-0 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold">${task ? 'Open Task' : 'Open Job'}</button>` : '<span class="text-[10px] text-slate-400">Historical record</span>'}</div>`;
      }).join('') : '<div class="p-8 text-center text-sm text-slate-500">No activity records match this chart selection.</div>';
      openModal(`<section class="w-full max-w-3xl max-h-[85vh] overflow-hidden bg-white rounded-2xl shadow-2xl border border-slate-200" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="p-5 border-b border-slate-200 flex items-start justify-between gap-3"><div><p class="text-[10px] uppercase tracking-wider font-bold text-blue-600">Monitoring drill-down · ${rows.length} records</p><h3 class="text-lg font-bold text-slate-900 mt-1">${esc(title)}</h3><p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p></div><button type="button" id="monitor-drilldown-close" class="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button></header><div class="overflow-y-auto max-h-[65vh]">${body}</div></section>`);
      document.getElementById('monitor-drilldown-close')?.addEventListener('click', closeModal);
      document.getElementById('modal-root')?.querySelectorAll('[data-monitor-open-activity-job]').forEach(button => button.addEventListener('click', () => {
        const jobId = button.dataset.monitorOpenActivityJob;
        const taskId = button.dataset.monitorOpenActivityTask;
        if (taskId) openMonitoringTask(jobId, taskId); else openMonitoringJob(jobId);
      }));
    }

    function monitoringChartClickOptions(handler) {
      return {
        onClick: (event, activeElements, chart) => {
          if (!activeElements || !activeElements.length) return;
          handler(activeElements[0], chart);
        },
        onHover: (event, activeElements) => {
          const canvas = event && event.native && event.native.target;
          if (canvas) canvas.style.cursor = activeElements && activeElements.length ? 'pointer' : 'default';
        }
      };
    }

    function dashboardChartPanel(title, subtitle, canvasId, heightClass = 'h-72 sm:h-80') {
      return `
        <section class="fiber-chart-panel bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 min-w-0">
          <div class="flex items-start justify-between gap-3 mb-4">
            <div class="min-w-0">
              <h3 class="text-sm sm:text-base font-bold text-slate-900">${title}</h3>
              <p class="text-[11px] sm:text-xs text-slate-500 mt-1">${subtitle}</p><p class="text-[10px] text-blue-600 mt-1">Click a chart segment or bar to open matching records</p>
            </div>
            <span class="shrink-0 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-2.5 py-1">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Live data
            </span>
          </div>
          <div class="fiber-chart-canvas-wrap ${heightClass.includes('h-80') || heightClass.includes('h-96') ? 'fiber-chart-tall' : ''}">
            <canvas id="${canvasId}" role="img" aria-label="${title}"></canvas>
          </div>
        </section>
      `;
    }

    function deliveryBucketForJob(job, today = isoDaysOffset(0)) {
      if (job.status === 'Delivered') return 'Delivered';
      if (!job.dueDate) return 'Unscheduled';
      if (job.dueDate < today) return 'Overdue';
      if (job.dueDate === today) return 'Due Today';
      return 'Upcoming';
    }

    function renderDashboardTab() {
      const modes = [
        { id: 'job', label: 'Job Wise', icon: 'briefcase-business' },
        { id: 'task', label: 'Task Wise', icon: 'list-checks' },
        { id: 'delivery', label: 'Delivery Wise', icon: 'truck' },
        { id: 'market', label: 'Market Wise', icon: 'map-pinned' },
        { id: 'employee', label: 'Employee Wise', icon: 'users' },
        { id: 'weekly', label: 'Weekly', icon: 'calendar-days' },
        { id: 'monthly', label: 'Monthly', icon: 'calendar-range' }
      ];
      if (!modes.some(mode => mode.id === state.dashboardMode)) state.dashboardMode = 'job';

      const jobs = state.jobs;
      const totalJobs = jobs.length;
      let totalTasks = 0;
      let completedTasks = 0;
      let doubtTasks = 0;
      let deliveredJobs = 0;
      for (let j = 0; j < jobs.length; j++) {
        const job = jobs[j];
        if (job.status === 'Delivered') deliveredJobs += 1;
        const tasks = job.tasks;
        if (!tasks) continue;
        totalTasks += tasks.length;
        for (let t = 0; t < tasks.length; t++) {
          const st = tasks[t].status;
          if (st === 'Completed') completedTasks += 1;
          else if (st === 'Have Doubt' || st === 'Need Query Raise') doubtTasks += 1;
        }
      }
      const completionPct = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;

      let contentHtml = '';
      if (state.dashboardMode === 'job') {
        contentHtml = `
          <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 min-w-0">
            ${dashboardChartPanel('Job Progress by Project', 'Completed, in-progress, attention-needed and not-started tasks for each job', 'dash-job-progress', 'h-80 sm:h-96')}
            ${dashboardChartPanel('Job Status Distribution', 'Current status of all active and archived job records', 'dash-job-status', 'h-80 sm:h-96')}
          </div>
          <section class="fiber-data-panel bg-white rounded-2xl border border-slate-200 overflow-hidden min-w-0">
            <div class="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2"><div><h3 class="text-sm font-bold text-slate-900">Job Detail Report</h3><p class="text-xs text-slate-500 mt-1">Exact task counts and due dates for each project</p></div><span class="text-xs text-slate-500">${jobs.length} jobs</span></div>
            <div class="overflow-x-auto custom-scroll"><table class="fiber-mobile-cards w-full min-w-[820px] text-left text-xs"><thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase"><tr><th class="px-4 py-3">Project #</th><th class="px-4 py-3">Location</th><th class="px-4 py-3">Job Status</th><th class="px-4 py-3">Due Date</th><th class="px-4 py-3">Completed</th><th class="px-4 py-3">In Progress</th><th class="px-4 py-3">Doubt / Query</th></tr></thead><tbody class="divide-y divide-slate-100">
              ${jobs.map(job => { const tasks = job.tasks || []; let done = 0, inProgress = 0, attention = 0; for (let t = 0; t < tasks.length; t++) { const st = tasks[t].status; if (st === 'Completed') done++; else if (st === 'In Progress') inProgress++; else if (st === 'Have Doubt' || st === 'Need Query Raise') attention++; } return `<tr class="hover:bg-blue-50/50"><td data-label="Project #" data-mobile-span="full" class="px-4 py-3 font-bold text-slate-900"><button type="button" data-monitor-open-job="${esc(job.id)}" class="text-blue-700 hover:underline font-bold">${esc(job.projectNumber)}</button></td><td data-label="Location" class="px-4 py-3">${esc(job.cityName)}, ${esc(job.state)}</td><td data-label="Job Status" class="px-4 py-3"><span class="px-2 py-1 rounded-full border text-[11px] font-semibold ${statusBadgeClass(job.status)}">${esc(jobStatusDisplayLabel(job.status))}</span></td><td data-label="Due Date" class="px-4 py-3">${esc(job.dueDate || '—')}</td><td data-label="Completed" class="px-4 py-3 text-emerald-700 font-bold">${done}/${tasks.length}</td><td data-label="In Progress" class="px-4 py-3 text-blue-700 font-semibold">${inProgress}</td><td data-label="Doubt / Query" class="px-4 py-3 text-amber-700 font-semibold"><button type="button" data-monitor-job-doubts="${esc(job.id)}" class="hover:underline">${attention}</button></td></tr>`; }).join('')}
              ${jobs.length === 0 ? '<tr><td colspan="7" class="px-4 py-10 text-center text-slate-500">No job data available yet. Create a job to populate monitoring.</td></tr>' : ''}
            </tbody></table></div>
          </section>
        `;
      } else if (state.dashboardMode === 'market') {
        const marketGroupMap = new Map();
        for (let j = 0; j < jobs.length; j++) {
          const job = jobs[j];
          const marketName = String(job.cityName || '').trim() || 'Unspecified Market';
          const marketState = String(job.state || '').trim() || 'Unspecified State';
          const key = `${marketName.toLocaleLowerCase()}|${marketState.toLocaleLowerCase()}`;
          let group = marketGroupMap.get(key);
          if (!group) { group = { key, name: marketName, state: marketState, jobs: [] }; marketGroupMap.set(key, group); }
          group.jobs.push(job);
        }
        const marketGroups = [...marketGroupMap.values()].sort((a, b) => a.name.localeCompare(b.name) || a.state.localeCompare(b.state));
        const marketStateOptions = [...new Set(marketGroups.map(market => market.state))].sort((a, b) => a.localeCompare(b));
        const filteredMarketGroups = marketGroups.filter(market =>
          (state.marketFilterState === 'All' || market.state === state.marketFilterState)
          && (state.marketFilterCity === 'All' || market.key === state.marketFilterCity)
        );
        const today = isoDaysOffset(0);
        const dateRe = /^\d{4}-\d{2}-\d{2}$/;
        const marketMetricsMap = new Map();
        for (let i = 0; i < marketGroups.length; i++) {
          const market = marketGroups[i];
          let delivered = 0, overdue = 0, completedAwaitingDelivery = 0, active = 0;
          for (let j = 0; j < market.jobs.length; j++) {
            const job = market.jobs[j];
            const due = job.dueDate || '';
            const isPast = Boolean(due && due < today);
            if (job.status === 'Delivered') delivered++;
            else if (dateRe.test(due) && due < today) overdue++;
            else if (job.status === 'Completed' && !isPast) completedAwaitingDelivery++;
            else if (job.status !== 'Completed' && !isPast) active++;
          }
          marketMetricsMap.set(market.key, { total: market.jobs.length, delivered, completedAwaitingDelivery, active, overdue });
        }
        const allMarketCount = marketGroups.length;
        let marketJobCount = 0, filteredDeliveredCount = 0, filteredCompletedAwaitingCount = 0, filteredActiveCount = 0, filteredOverdueCount = 0;
        for (let i = 0; i < filteredMarketGroups.length; i++) {
          const metrics = marketMetricsMap.get(filteredMarketGroups[i].key);
          marketJobCount += metrics.total;
          filteredDeliveredCount += metrics.delivered;
          filteredCompletedAwaitingCount += metrics.completedAwaitingDelivery;
          filteredActiveCount += metrics.active;
          filteredOverdueCount += metrics.overdue;
        }
        const marketWeekly = state.marketTrendGranularity === 'weekly';
        const marketOverviewHeight = Math.max(288, Math.min(900, filteredMarketGroups.length * 34 + 64));
        const option = (value, label, selected) => `<option value="${esc(value)}" ${selected === value ? 'selected' : ''}>${esc(label)}</option>`;
        contentHtml = `
          <section class="fiber-data-panel rounded-2xl border border-slate-200 bg-white overflow-hidden min-w-0">
            <div class="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2"><div><h3 class="text-sm font-bold text-slate-900">Market Intelligence</h3><p class="text-xs text-slate-500 mt-1">All markets so far across job workload, delivery health, and monthly or weekly delivery trends.</p></div><button type="button" id="export-market-report" class="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"><i data-lucide="download" class="w-3.5 h-3.5"></i> Export filtered markets</button></div>
            <div class="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 items-end">
              <label class="text-[11px] font-semibold text-slate-600">Filter by State<select id="market-filter-state" class="block w-full mt-1 rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white">${option('All','All States',state.marketFilterState)}${marketStateOptions.map(value=>option(value,value,state.marketFilterState)).join('')}</select></label>
              <label class="text-[11px] font-semibold text-slate-600">Filter by Market<select id="market-filter-city" class="block w-full mt-1 rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white">${option('All','All Markets',state.marketFilterCity)}${marketGroups.filter(market=>state.marketFilterState==='All'||market.state===state.marketFilterState).map(market=>option(market.key,`${market.name}, ${market.state}`,state.marketFilterCity)).join('')}</select></label>
              <div>
                <span class="block text-[11px] font-semibold text-slate-600">Delivery Trend View</span>
                <div class="fiber-market-cadence mt-1 inline-flex w-full rounded-lg border border-slate-200 p-0.5 bg-slate-100" role="group" aria-label="Market delivery cadence">
                  <button type="button" data-market-granularity="monthly" class="flex-1 px-3 py-1.5 rounded-md text-xs font-semibold transition ${!marketWeekly ? 'is-active' : ''}" aria-pressed="${String(!marketWeekly)}">Monthly</button>
                  <button type="button" data-market-granularity="weekly" class="flex-1 px-3 py-1.5 rounded-md text-xs font-semibold transition ${marketWeekly ? 'is-active' : ''}" aria-pressed="${String(marketWeekly)}">Weekly</button>
                </div>
              </div>
            </div>
            <div class="grid grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3 px-3 sm:px-4 pb-4">
              ${[['Markets',filteredMarketGroups.length,'map-pinned','blue'],['Total Jobs',marketJobCount,'briefcase-business','slate'],['Delivered',filteredDeliveredCount,'package-check','emerald'],['Completed · Awaiting Delivery',filteredCompletedAwaitingCount,'clipboard-check','indigo'],['Active',filteredActiveCount,'activity','blue'],['Overdue',filteredOverdueCount,'alarm-clock','rose']].map(([label,value,icon,color])=>`<div class="rounded-xl border border-slate-200 bg-slate-50/80 p-3"><div class="flex items-center justify-between gap-2"><span class="text-[11px] font-semibold text-slate-500">${label}</span><i data-lucide="${icon}" class="w-4 h-4 text-${color}-600"></i></div><p class="text-2xl font-bold text-slate-900 mt-1 tabular-nums">${value}</p></div>`).join('')}
            </div>
            <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 px-3 sm:px-4 pb-4">
              ${dashboardChartPanel(`${marketWeekly ? 'Weekly' : 'Monthly'} Market Delivery Trends`, `All ${filteredMarketGroups.length} filtered market${filteredMarketGroups.length === 1 ? '' : 's'} so far (${marketWeekly ? 'last 12 Monday–Sunday weeks' : 'last 12 months'}), starting from 0 based only on explicit job-level Delivered status history`, 'dash-market-trend', 'h-72 sm:h-80')}
              <section class="fiber-chart-panel bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 min-w-0">
                <div class="flex items-start justify-between gap-3 mb-4">
                  <div class="min-w-0">
                    <h3 class="text-sm sm:text-base font-bold text-slate-900">All Markets Overview (So Far)</h3>
                    <p class="text-[11px] sm:text-xs text-slate-500 mt-1">All ${filteredMarketGroups.length} filtered market${filteredMarketGroups.length === 1 ? '' : 's'} comparing Delivered, Completed awaiting delivery, Active, and Overdue jobs from 0</p>
                    <p class="text-[10px] text-blue-600 mt-1">Click any market bar to open matching projects</p>
                  </div>
                  <span class="shrink-0 text-[11px] font-semibold text-slate-500 tabular-nums">${filteredMarketGroups.length} markets</span>
                </div>
                <div class="overflow-y-auto custom-scroll max-h-80 sm:max-h-96 pr-1">
                  <div class="fiber-chart-canvas-wrap" style="height:${marketOverviewHeight}px;">
                    <canvas id="dash-market-all" role="img" aria-label="All Markets Overview Chart"></canvas>
                  </div>
                </div>
              </section>
            </div>
            <div class="px-4 py-3 border-y border-slate-100 bg-slate-50/60 flex flex-wrap justify-between gap-2"><div><h4 class="text-sm font-bold text-slate-900">Market Job Directory</h4><p class="text-[11px] text-slate-500">${marketJobCount} projects across ${filteredMarketGroups.length} filtered markets · select a project number to open details.</p></div><span class="text-[11px] text-slate-500 tabular-nums">${allMarketCount} markets overall</span></div>
            <div class="grid grid-cols-1 xl:grid-cols-2 gap-3 p-3 sm:p-4">
              ${filteredMarketGroups.map(market => {
                const metrics = marketMetricsMap.get(market.key);
                const marketLabel = `${market.name}, ${market.state}`;
                return `<article class="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
                  <div class="px-4 py-3 border-b border-slate-200/80"><div class="flex flex-wrap items-start justify-between gap-2"><div class="min-w-0"><h4 class="text-sm font-bold text-slate-900">${esc(marketLabel)}</h4><p class="text-[11px] text-slate-500 mt-0.5">${metrics.total} ${metrics.total === 1 ? 'job' : 'jobs'} in this market</p></div><span class="rounded-lg bg-blue-100 text-blue-800 px-2.5 py-1 text-xs font-bold">${metrics.total} Total</span></div><div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3"><span class="rounded-lg bg-emerald-50 text-emerald-800 px-2 py-1.5 text-center text-[10px] font-bold">${metrics.delivered} Delivered</span><span class="rounded-lg bg-indigo-50 text-indigo-800 px-2 py-1.5 text-center text-[10px] font-bold">${metrics.completedAwaitingDelivery} Completed · Awaiting Delivery</span><span class="rounded-lg bg-blue-50 text-blue-800 px-2 py-1.5 text-center text-[10px] font-bold">${metrics.active} Active</span><span class="rounded-lg bg-rose-50 text-rose-800 px-2 py-1.5 text-center text-[10px] font-bold">${metrics.overdue} Overdue</span></div></div>
                  <div class="divide-y divide-slate-200/80">${market.jobs.slice().sort((a,b)=>String(a.projectNumber||'').localeCompare(String(b.projectNumber||''))).map(job => { const tasks = job.tasks || []; let done = 0; for (let t = 0; t < tasks.length; t++) if (tasks[t].status === 'Completed') done++; const pct = tasks.length ? Math.round(done / tasks.length * 100) : 0; const isOverdue = job.status !== 'Delivered' && dateRe.test(job.dueDate || '') && job.dueDate < today; return `<div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2"><div class="min-w-0"><button type="button" data-monitor-open-job="${esc(job.id)}" class="text-xs font-bold text-blue-700 hover:underline text-left">${esc(job.projectNumber || 'Unnamed Job')}</button><p class="text-[11px] text-slate-500 mt-0.5">Hub ${esc(job.hubId || '—')} · Due ${esc(job.dueDate || 'Unscheduled')} · ${done}/${tasks.length} tasks</p></div><div class="flex items-center gap-2"><span class="text-[10px] font-semibold px-2 py-1 rounded-full border ${statusBadgeClass(job.status)}">${isOverdue ? 'Overdue' : esc(jobStatusDisplayLabel(job.status))}</span><span class="text-[11px] font-bold text-slate-600">${pct}%</span></div></div>`; }).join('')}</div>
                </article>`;
              }).join('')}
              ${filteredMarketGroups.length === 0 ? '<div class="col-span-full py-12 text-center text-sm text-slate-500">No jobs match the selected State / Market filters.</div>' : ''}
            </div>
            <div class="px-4 py-3 border-t border-slate-100 text-[11px] text-slate-500">Filtered summary: ${marketJobCount} jobs across ${filteredMarketGroups.length} markets · ${filteredDeliveredCount} delivered · ${filteredCompletedAwaitingCount} completed awaiting delivery · ${filteredActiveCount} active · ${filteredOverdueCount} overdue.</div>
          </section>
        `;
      } else if (state.dashboardMode === 'task') {
        const taskAgg = {};
        for (let j = 0; j < jobs.length; j++) {
          const tasks = jobs[j].tasks;
          if (!tasks) continue;
          for (let t = 0; t < tasks.length; t++) {
            const task = tasks[t];
            let entry = taskAgg[task.name];
            if (!entry) {
              entry = { category: task.category, total: 0, Completed: 0, 'In Progress': 0, 'Not Started': 0, 'Have Doubt': 0, 'Need Query Raise': 0, 'QC Required': 0 };
              taskAgg[task.name] = entry;
            }
            entry.total += 1;
            entry[task.status] = (entry[task.status] || 0) + 1;
          }
        }
        contentHtml = `
          <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 min-w-0">
            ${dashboardChartPanel('Task Status Breakdown', 'Live distribution across all task records', 'dash-task-status')}
            ${dashboardChartPanel('Completion by Work Category', 'Completed task percentage and items needing attention by category', 'dash-task-category')}
          </div>
          <section class="fiber-data-panel bg-white rounded-2xl border border-slate-200 overflow-hidden min-w-0">
            <div class="px-4 sm:px-5 py-4 border-b border-slate-100"><h3 class="text-sm font-bold text-slate-900">Task Wise Detail Report</h3><p class="text-xs text-slate-500 mt-1">Aggregated task status across every job</p></div>
            <div class="overflow-x-auto custom-scroll"><table class="fiber-mobile-cards w-full min-w-[760px] text-left text-xs"><thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase"><tr><th class="px-4 py-3">Task Name</th><th class="px-4 py-3">Category</th><th class="px-4 py-3">Total</th><th class="px-4 py-3">Completed</th><th class="px-4 py-3">In Progress</th><th class="px-4 py-3">QC Req</th><th class="px-4 py-3">Doubt / Query</th><th class="px-4 py-3">Not Started</th></tr></thead><tbody class="divide-y divide-slate-100">
              ${Object.entries(taskAgg).map(([name, item]) => `<tr class="hover:bg-blue-50/50"><td data-label="Task Name" data-mobile-span="full" class="px-4 py-2.5 font-semibold text-slate-800"><button type="button" data-monitor-task-name="${esc(name)}" class="text-blue-700 hover:underline text-left">${esc(name)}</button></td><td data-label="Category" class="px-4 py-2.5 text-slate-500">${esc(item.category)}</td><td data-label="Total" class="px-4 py-2.5 font-semibold">${item.total}</td><td data-label="Completed" class="px-4 py-2.5 text-emerald-700 font-bold">${item.Completed}</td><td data-label="In Progress" class="px-4 py-2.5 text-blue-700 font-semibold">${item['In Progress']}</td><td data-label="QC Req" class="px-4 py-2.5 text-indigo-700 font-semibold">${item['QC Required']}</td><td data-label="Doubt / Query" class="px-4 py-2.5 text-amber-700 font-semibold">${item['Have Doubt'] + item['Need Query Raise']}</td><td data-label="Not Started" class="px-4 py-2.5 text-slate-500">${item['Not Started']}</td></tr>`).join('')}
              ${Object.keys(taskAgg).length === 0 ? '<tr><td colspan="8" class="px-4 py-10 text-center text-slate-500">No task data available yet.</td></tr>' : ''}
            </tbody></table></div>
          </section>
        `;
      } else if (state.dashboardMode === 'delivery') {
        const today = isoDaysOffset(0);
        const sorted = [...jobs].sort((a, b) => String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99')));
        const countsByBucket = { Delivered: 0, Overdue: 0, 'Due Today': 0, Upcoming: 0, Unscheduled: 0 };
        for (let j = 0; j < jobs.length; j++) {
          const b = deliveryBucketForJob(jobs[j], today);
          countsByBucket[b] = (countsByBucket[b] || 0) + 1;
        }
        const deliveryCards = [
          { label: 'Delivered', count: countsByBucket.Delivered, style: 'text-emerald-700 bg-emerald-50 border-emerald-100', icon: 'package-check' },
          { label: 'Overdue', count: countsByBucket.Overdue, style: 'text-rose-700 bg-rose-50 border-rose-100', icon: 'alarm-clock' },
          { label: 'Due Today', count: countsByBucket['Due Today'], style: 'text-violet-700 bg-violet-50 border-violet-100', icon: 'calendar-clock' },
          { label: 'Upcoming', count: countsByBucket.Upcoming, style: 'text-blue-700 bg-blue-50 border-blue-100', icon: 'calendar-check' }
        ];
        contentHtml = `
          <div class="grid grid-cols-2 xl:grid-cols-4 gap-3">
            ${deliveryCards.map(card => `<button type="button" data-monitor-delivery-bucket="${esc(card.label)}" class="text-left rounded-xl border ${card.style} p-3 sm:p-4 cursor-pointer hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-blue-400 transition"><div class="flex items-center justify-between gap-2"><span class="text-xs font-semibold">${card.label}</span><i data-lucide="${card.icon}" class="w-4 h-4 opacity-70"></i></div><p class="text-2xl sm:text-3xl font-bold mt-2">${card.count}</p><p class="text-[10px] opacity-70 mt-1">Click to view jobs</p></button>`).join('')}
          </div>
          <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 min-w-0">
            ${dashboardChartPanel('Delivery Pipeline', 'Jobs grouped by current delivery position using job status and due date', 'dash-delivery-status')}
            ${dashboardChartPanel('Task Readiness by Delivery', 'Task completion percentage for jobs ordered by their due date', 'dash-delivery-readiness', 'h-80 sm:h-96')}
          </div>
          <section class="fiber-data-panel bg-white rounded-2xl border border-slate-200 overflow-hidden min-w-0">
            <div class="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap justify-between items-center gap-2"><div><h3 class="text-sm font-bold text-slate-900">Delivery Monitoring</h3><p class="text-xs text-slate-500 mt-1">Delivery classification and completion progress for each job</p></div><span class="text-xs text-slate-500">As of ${esc(today)}</span></div>
            <div class="overflow-x-auto custom-scroll"><table class="fiber-mobile-cards w-full min-w-[780px] text-left text-xs"><thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase"><tr><th class="px-4 py-3">Project #</th><th class="px-4 py-3">Location</th><th class="px-4 py-3">Due Date</th><th class="px-4 py-3">Delivery Stage</th><th class="px-4 py-3">Task Progress</th><th class="px-4 py-3">Progress</th></tr></thead><tbody class="divide-y divide-slate-100">
              ${sorted.map(job => { const tasks = job.tasks || []; let done = 0; for (let t = 0; t < tasks.length; t++) if (tasks[t].status === 'Completed') done++; const pct = tasks.length ? Math.round(done / tasks.length * 100) : 0; const bucket = deliveryBucketForJob(job, today); const stageClass = bucket === 'Delivered' ? 'bg-emerald-50 text-emerald-700' : bucket === 'Overdue' ? 'bg-rose-50 text-rose-700' : bucket === 'Due Today' ? 'bg-violet-50 text-violet-700' : bucket === 'Upcoming' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'; return `<tr class="hover:bg-blue-50/50"><td data-label="Project #" data-mobile-span="full" class="px-4 py-3 font-bold text-slate-900"><button type="button" data-monitor-open-job="${esc(job.id)}" class="text-blue-700 hover:underline">${esc(job.projectNumber)}</button></td><td data-label="Location" class="px-4 py-3">${esc(job.cityName)}, ${esc(job.state)}</td><td data-label="Due Date" class="px-4 py-3">${esc(job.dueDate || 'Unscheduled')}</td><td data-label="Delivery Stage" class="px-4 py-3"><span class="px-2 py-1 rounded-full text-[11px] font-bold ${stageClass}">${bucket}</span></td><td data-label="Task Progress" class="px-4 py-3 font-semibold">${done}/${tasks.length}</td><td data-label="Progress" data-mobile-span="full" class="px-4 py-3 min-w-[150px]"><div class="flex items-center gap-2"><div class="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-emerald-500" style="width:${pct}%"></div></div><span class="font-bold text-slate-700 w-10 text-right">${pct}%</span></div></td></tr>`; }).join('')}
              ${sorted.length === 0 ? '<tr><td colspan="6" class="px-4 py-10 text-center text-slate-500">No deliveries to monitor yet. Create jobs with due dates to populate this report.</td></tr>' : ''}
            </tbody></table></div>
          </section>
        `;
      } else if (state.dashboardMode === 'employee') {
        const employees = buildEmployeeMetrics();
        const userIdByName = new Map();
        for (let i = 0; i < state.users.length; i++) userIdByName.set(state.users[i].name, state.users[i].id);
        const activeWorkloadByUserId = new Map();
        for (let j = 0; j < jobs.length; j++) {
          const tasks = jobs[j].tasks;
          if (!tasks) continue;
          for (let t = 0; t < tasks.length; t++) {
            const task = tasks[t];
            if (task.assignedTo && task.status !== 'Completed' && !task.archivedAt) {
              activeWorkloadByUserId.set(task.assignedTo, (activeWorkloadByUserId.get(task.assignedTo) || 0) + 1);
            }
          }
        }
        contentHtml = `
          <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 min-w-0">
            ${dashboardChartPanel('Employee Productivity', 'Task completions and recorded work updates by employee', 'dash-employee-productivity', 'h-80 sm:h-96')}
            ${dashboardChartPanel('Doubts & Queries by Employee', 'Doubt and query status events recorded in the activity history', 'dash-employee-queries', 'h-80 sm:h-96')}
          </div>
          <section class="fiber-data-panel bg-white rounded-2xl border border-slate-200 overflow-hidden min-w-0">
            <div class="px-4 sm:px-5 py-4 border-b border-slate-100"><h3 class="text-sm font-bold text-slate-900">Employee Performance Detail</h3><p class="text-xs text-slate-500 mt-1">Metrics are calculated from recorded activity events</p></div>
            <div class="overflow-x-auto custom-scroll"><table class="fiber-mobile-cards w-full min-w-[820px] text-left text-xs"><thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase"><tr><th class="px-4 py-3">Employee</th><th class="px-4 py-3">Employee ID</th><th class="px-4 py-3">Role</th><th class="px-4 py-3">Tracked Updates</th><th class="px-4 py-3">Tasks Completed</th><th class="px-4 py-3">Active Workload</th><th class="px-4 py-3">Doubts / Queries</th><th class="px-4 py-3">Last Activity</th></tr></thead><tbody class="divide-y divide-slate-100">
              ${employees.map(employee => { const uid = userIdByName.get(employee.name); const activeCount = uid ? (activeWorkloadByUserId.get(uid) || 0) : 0; return `<tr class="hover:bg-blue-50/50"><td data-label="Employee" data-mobile-span="full" class="px-4 py-3 font-semibold text-slate-800"><button type="button" data-monitor-employee-name="${esc(employee.name)}" class="text-blue-700 hover:underline text-left">${esc(employee.name)}</button></td><td data-label="Employee ID" class="px-4 py-3 font-mono">${esc(employee.employeeId || '—')}</td><td data-label="Role" class="px-4 py-3">${esc(employee.role || 'Historical')}</td><td data-label="Tracked Updates" class="px-4 py-3">${employee.updates}</td><td data-label="Tasks Completed" class="px-4 py-3 text-emerald-700 font-bold">${employee.completed}</td><td data-label="Active Workload" class="px-4 py-3 font-semibold">${activeCount}</td><td data-label="Doubts / Queries" class="px-4 py-3 text-amber-700">${employee.queries}</td><td data-label="Last Activity" class="px-4 py-3">${employee.lastActive ? formatDT(employee.lastActive) : '—'}</td></tr>`; }).join('')}
              ${employees.length === 0 ? '<tr><td colspan="8" class="px-4 py-10 text-center text-slate-500">No employee activity recorded yet.</td></tr>' : ''}
            </tbody></table></div>
            <p class="px-4 sm:px-5 py-3 text-[11px] text-slate-500 border-t border-slate-100">Historical names remain visible even if an account has since been removed.</p>
          </section>
        `;
      } else {
        const label = state.dashboardMode === 'weekly' ? 'Weekly' : 'Monthly';
        contentHtml = `
          <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 min-w-0">
            ${dashboardChartPanel(`${label} Work Trend`, 'Task completions and doubts/queries from permanent activity history', 'dash-period-trend', 'h-80 sm:h-96')}
            ${dashboardChartPanel(`${label} Workload Snapshot`, 'Recorded task updates and task completions by calendar period', 'dash-period-workload', 'h-80 sm:h-96')}
            <div class="2xl:col-span-2">${dashboardChartPanel(`${label} Job Delivery Trend`, 'Jobs entering active production and jobs delivered in each calendar period', 'dash-delivery-trend', 'h-80 sm:h-96')}</div>
          </div>
        `;
      }

      const selectedMode = modes.find(mode => mode.id === state.dashboardMode);
      const currentUser = getCurrentUser();
      const greetingPanelHtml = renderDashboardGreetingPanel(currentUser, {
        totalJobs,
        deliveredJobs,
        completionPct,
        doubtTasks
      });
      return `
        <div class="fiber-monitoring space-y-5 sm:space-y-6 min-w-0">
          ${greetingPanelHtml}
          <div class="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
            <div><div class="flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-emerald-500"></span><span class="text-[10px] font-bold uppercase tracking-[.16em] text-emerald-700">Live analytics</span></div><h2 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 mt-1">Monitoring & Performance</h2><p class="text-xs sm:text-sm text-slate-500 mt-1">Operational overview across jobs, delivery, task execution and employee activity.</p></div>
            <button id="export-dashboard-csv" class="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold shadow-sm"><i data-lucide="download" class="w-4 h-4"></i> Export ${selectedMode.label} CSV</button>
          </div>

          <div class="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
            <button type="button" id="monitor-total-jobs" class="fiber-kpi-card text-left rounded-2xl border border-blue-100 bg-gradient-to-br from-white to-blue-50 p-4 sm:p-5 cursor-pointer hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-blue-400 transition"><div class="flex items-center justify-between gap-2"><span class="text-[11px] sm:text-xs font-semibold text-slate-500">Total Jobs</span><span class="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center"><i data-lucide="briefcase-business" class="w-4 h-4"></i></span></div><p data-monitor-total-jobs-value class="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 mt-2">${totalJobs}</p><p class="text-[10px] text-slate-500 mt-1">Click to view all projects</p></button>
            <button type="button" id="monitor-delivered-jobs" class="fiber-kpi-card text-left rounded-2xl border border-emerald-100 bg-gradient-to-br from-white to-emerald-50 p-4 sm:p-5 cursor-pointer hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-emerald-400 transition"><div class="flex items-center justify-between gap-2"><span class="text-[11px] sm:text-xs font-semibold text-slate-500">Delivered Jobs</span><span class="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center"><i data-lucide="package-check" class="w-4 h-4"></i></span></div><p data-monitor-delivered-jobs-value class="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 mt-2">${deliveredJobs}</p><p data-monitor-delivered-jobs-detail class="text-[10px] text-slate-500 mt-1">${totalJobs ? Math.round(deliveredJobs / totalJobs * 100) : 0}% · Click to view delivered jobs</p></button>
            <button type="button" id="monitor-completed-tasks" class="fiber-kpi-card text-left rounded-2xl border border-violet-100 bg-gradient-to-br from-white to-violet-50 p-4 sm:p-5 cursor-pointer hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-violet-400 transition"><div class="flex items-center justify-between gap-2"><span class="text-[11px] sm:text-xs font-semibold text-slate-500">Task Completion</span><span class="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center"><i data-lucide="chart-no-axes-combined" class="w-4 h-4"></i></span></div><p data-monitor-completion-value class="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 mt-2">${completionPct}%</p><p data-monitor-completion-detail class="text-[10px] text-slate-500 mt-1">${completedTasks.toLocaleString()} of ${totalTasks.toLocaleString()} · Click to view</p></button>
            <button type="button" id="monitor-open-doubts" aria-label="Open ${doubtTasks} doubt and query tasks" class="fiber-kpi-card text-left rounded-2xl border border-amber-100 bg-gradient-to-br from-white to-amber-50 p-4 sm:p-5 cursor-pointer hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-amber-400 transition"><div class="flex items-center justify-between gap-2"><span class="text-[11px] sm:text-xs font-semibold text-slate-500">Open Doubts / Queries</span><span class="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center"><i data-lucide="message-circle-warning" class="w-4 h-4"></i></span></div><p data-monitor-doubts-value class="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 mt-2">${doubtTasks}</p><p class="text-[10px] text-slate-500 mt-1">Click to open the matching tasks <i data-lucide="arrow-up-right" class="inline w-3 h-3"></i></p></button>
          </div>

          <div class="fiber-monitor-tabs flex items-center gap-1.5 overflow-x-auto custom-scroll p-1.5 bg-white border border-slate-200 rounded-2xl shadow-sm w-full">
            ${modes.map(mode => `<button data-dash-mode="${mode.id}" class="inline-flex shrink-0 items-center gap-2 px-3 sm:px-4 py-2.5 rounded-xl text-xs font-semibold transition ${state.dashboardMode === mode.id ? 'bg-blue-600 text-white shadow-md shadow-blue-600/15' : 'text-slate-600 hover:bg-slate-100'}"><i data-lucide="${mode.icon}" class="w-3.5 h-3.5"></i>${mode.label}</button>`).join('')}
          </div>
          ${contentHtml}
          <p class="text-[10px] text-slate-400 text-right">Charts reflect synchronized workspace data and permanent activity history.</p>
        </div>
      `;
    }

    function initDashboardCharts({ animate = true } = {}) {
      if (!window.Chart) {
        document.querySelectorAll('.fiber-chart-panel').forEach(panel => {
          if (panel.querySelector('.fiber-chart-cdn-note')) return;
          const note = document.createElement('p');
          note.className = 'fiber-chart-cdn-note text-xs text-amber-700 mt-2';
          note.textContent = 'Charts could not load. Check access to the Chart.js CDN and refresh this page.';
          panel.appendChild(note);
        });
        return;
      }
      const isDark = getTheme() === 'dark';
      Chart.defaults.font.family = "Inter, system-ui, -apple-system, sans-serif";
      Chart.defaults.color = isDark ? '#b7c6da' : '#64748b';
      if (Chart.defaults.plugins && Chart.defaults.plugins.legend && Chart.defaults.plugins.legend.labels) {
        Chart.defaults.plugins.legend.labels.usePointStyle = true;
      }
      // Chart entrances animate when Monitoring is first opened or the report
      // mode changes. Live socket refreshes reuse the mounted charts and update
      // them with update('none'), so animation never restarts on background sync.
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const animateCharts = Boolean(animate && !reduceMotion);
      const palette = { blue: '#3b82f6', green: '#10b981', amber: '#f59e0b', violet: '#8b5cf6', rose: '#f43f5e', slate: '#94a3b8', cyan: '#06b6d4', indigo: '#6366f1' };
      const themeGridColor = isDark ? 'rgba(148,163,184,.16)' : 'rgba(100,116,139,.12)';
      const themeTextColor = isDark ? '#b7c6da' : '#64748b';
      const tooltipBg = isDark ? '#09111f' : '#0f172a';
      const tooltipBorder = isDark ? '#334155' : 'rgba(15,23,42,.08)';
      const common = {
        responsive: true,
        maintainAspectRatio: false,
        // Keep layout/resize stable, but allow a deliberate entrance animation.
        // Background live refreshes are handled separately with update('none').
        resizeDelay: 180,
        devicePixelRatio: Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1)),
        normalized: true,
        animation: animateCharts ? {
          duration: 1050,
          easing: 'easeOutQuart'
        } : false,
        transitions: {
          active: { animation: { duration: 120 } },
          resize: { animation: { duration: 0 } },
          show: { animation: { duration: 500, easing: 'easeOutQuart' } },
          hide: { animation: { duration: 180 } }
        },
        interaction: { mode: 'index', intersect: false },
        scales: { x: { ticks: { color: themeTextColor, maxRotation: 0, autoSkip: true }, grid: { color: themeGridColor } }, y: { ticks: { color: themeTextColor, autoSkip: true }, grid: { color: themeGridColor } } },
        plugins: { legend: { position: 'bottom', labels: { color: themeTextColor, boxWidth: 9, boxHeight: 9, padding: 16, font: { size: 10, weight: '600' } } }, tooltip: { backgroundColor: tooltipBg, borderColor: tooltipBorder, borderWidth: 1, padding: 11, cornerRadius: 9, titleFont: { weight: '700' }, bodyFont: { size: 11 }, animation: { duration: 0 } } }
      };
      const mount = (id, type, data, options = {}) => {
        const canvas = document.getElementById(id);
        if (!canvas || !canvas.parentElement) return;
        const { allowZeroData = false, ...chartLibOptions } = options;
        const previous = typeof Chart.getChart === 'function' ? Chart.getChart(canvas) : null;
        const hasValues = (data.labels || []).length > 0 && (
          allowZeroData
            ? (data.datasets || []).length > 0
            : (data.datasets || []).some(dataset => (dataset.data || []).some(value => Number(value) > 0))
        );
        const existingNotes = canvas.parentElement.querySelectorAll('.fiber-chart-empty-note');
        existingNotes.forEach(node => node.remove());
        if (!hasValues) {
          if (previous) {
            try { previous.destroy(); } catch (_) {}
            chartInstances = chartInstances.filter(item => item !== previous);
          }
          const note = document.createElement('div');
          note.className = 'fiber-chart-empty-note absolute inset-0 flex items-center justify-center text-center text-xs text-slate-400 px-5';
          note.textContent = 'Not enough recorded data to draw this chart yet.';
          canvas.parentElement.appendChild(note);
          return;
        }
        const isRadial = type === 'doughnut' || type === 'pie';
        const mergedOptions = {
          ...common,
          ...chartLibOptions,
          scales: isRadial ? (chartLibOptions.scales || {}) : (chartLibOptions.scales || common.scales)
        };
        const mergedLegend = {
          ...common.plugins.legend,
          ...(chartLibOptions.plugins && chartLibOptions.plugins.legend ? chartLibOptions.plugins.legend : {}),
          labels: {
            ...common.plugins.legend.labels,
            ...(chartLibOptions.plugins && chartLibOptions.plugins.legend && chartLibOptions.plugins.legend.labels ? chartLibOptions.plugins.legend.labels : {})
          }
        };
        const mergedTooltip = {
          ...common.plugins.tooltip,
          ...(chartLibOptions.plugins && chartLibOptions.plugins.tooltip ? chartLibOptions.plugins.tooltip : {})
        };
        // Horizontal bar charts use their row axis for hit testing. The default
        // index/x interaction can select a neighboring project at the same x position.
        if (chartLibOptions.indexAxis === 'y' && !chartLibOptions.interaction) mergedOptions.interaction = { mode: 'nearest', intersect: true, axis: 'xy' };
        const chartConfig = {
          type,
          data,
          options: {
            ...mergedOptions,
            plugins: {
              ...common.plugins,
              ...(chartLibOptions.plugins || {}),
              legend: mergedLegend,
              tooltip: mergedTooltip
            }
          }
        };
        // Reuse an existing chart on live socket refreshes; replacing datasets and
        // updating without animation avoids blank frames and repeated canvas setup.
        if (previous && previous.canvas === canvas && previous.ctx && canvas.isConnected && previous.config && previous.config.type === type) {
          try {
            previous.data = data;
            if (!isRadial && previous.options && previous.options.scales) {
              for (const axis of Object.values(previous.options.scales)) {
                if (!axis || typeof axis !== 'object') continue;
                if (!axis.ticks || typeof axis.ticks !== 'object') axis.ticks = {};
                axis.ticks.color = themeTextColor;
                if (!axis.grid || typeof axis.grid !== 'object') axis.grid = {};
                axis.grid.color = themeGridColor;
              }
            }
            if (previous.options && previous.options.plugins && previous.options.plugins.legend && previous.options.plugins.legend.labels) {
              previous.options.plugins.legend.labels.color = themeTextColor;
            }
            if (previous.options && previous.options.plugins && previous.options.plugins.tooltip) {
              previous.options.plugins.tooltip.backgroundColor = tooltipBg;
              previous.options.plugins.tooltip.borderColor = tooltipBorder;
              previous.options.plugins.tooltip.borderWidth = 1;
            }
            previous.options.animation = false;
            previous.update('none');
            if (!chartInstances.includes(previous)) chartInstances.push(previous);
            return;
          } catch (_) {
            try { previous.destroy(); } catch (__) {}
            chartInstances = chartInstances.filter(item => item !== previous);
          }
        } else if (previous) {
          try { previous.destroy(); } catch (_) {}
          chartInstances = chartInstances.filter(item => item !== previous);
        }
        try {
          const chart = new Chart(canvas, chartConfig);
          chartInstances.push(chart);
        } catch (_) {
          const note = document.createElement('div');
          note.className = 'fiber-chart-empty-note absolute inset-0 flex items-center justify-center text-center text-xs text-slate-400 px-5';
          note.textContent = 'Chart could not be rendered. Try refreshing this view.';
          canvas.parentElement.appendChild(note);
        }
      };
      const doughnutOptions = { cutout: '68%', radius: '94%', hoverOffset: 0, spacing: 2, animation: animateCharts ? { animateRotate: true, animateScale: true, duration: 1050, easing: 'easeOutQuart' } : false, plugins: { legend: { position: 'bottom' } } };
      const today = isoDaysOffset(0);

      if (state.dashboardMode === 'job') {
        const jobs = [...state.jobs].sort((a, b) => String(a.projectNumber).localeCompare(String(b.projectNumber))).slice(0, 30);
        const jobIds = jobs.map(job => job.id);
        const compArr = [], progArr = [], qcArr = [], doubtArr = [], otherArr = [];
        for (let i = 0; i < jobs.length; i++) {
          const tasks = jobs[i].tasks || [];
          let c = 0, p = 0, q = 0, d = 0, o = 0;
          for (let t = 0; t < tasks.length; t++) {
            const st = tasks[t].status;
            if (st === 'Completed') c++;
            else if (st === 'In Progress') p++;
            else if (st === 'QC Required') q++;
            else if (st === 'Have Doubt' || st === 'Need Query Raise') d++;
            else o++;
          }
          compArr.push(c); progArr.push(p); qcArr.push(q); doubtArr.push(d); otherArr.push(o);
        }
        mount('dash-job-progress', 'bar', {
          labels: jobs.map(job => job.projectNumber),
          datasets: [
            { label: 'Completed', jobIds, data: compArr, backgroundColor: palette.green, borderRadius: 4 },
            { label: 'In Progress', jobIds, data: progArr, backgroundColor: palette.blue, borderRadius: 4 },
            { label: 'QC Required', jobIds, data: qcArr, backgroundColor: palette.violet, borderRadius: 4 },
            { label: 'Doubt / Query', jobIds, data: doubtArr, backgroundColor: palette.amber, borderRadius: 4 },
            { label: 'Not Started / Other', jobIds, data: otherArr, backgroundColor: palette.slate, borderRadius: 4 }
          ]
        }, { indexAxis: 'y', scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: themeGridColor } }, y: { stacked: true, grid: { display: false } } }, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { title: items => { const item = items && items[0]; const id = item?.dataset?.jobIds?.[item.dataIndex]; const job = state.jobs.find(entry => entry.id === id); return job ? job.projectNumber : String(item?.label || ''); }, label: context => ` ${context.dataset.label}: ${context.parsed.x} tasks` } } }, ...monitoringChartClickOptions((active, chart) => { const dataset = chart.data.datasets[active.datasetIndex]; const jobId = dataset?.jobIds?.[active.index]; const job = state.jobs.find(item => item.id === jobId); if (!job) return; const datasetLabel = dataset?.label || ''; const statusMap = { 'Completed': ['Completed'], 'In Progress': ['In Progress'], 'QC Required': ['QC Required'], 'Doubt / Query': ['Have Doubt', 'Need Query Raise'], 'Not Started / Other': ['Not Started'] }; const statuses = statusMap[datasetLabel] || []; if (statuses.length) openMonitoringTaskDrilldown(`${job.projectNumber} · ${datasetLabel}`, (job.tasks || []).filter(task => statuses.includes(task.status)).map(task => ({ job, task })), 'Tasks represented by this project segment.'); else openMonitoringJob(job.id); }) });
        const jobStatusLabels = JOB_STATUSES.map(jobStatusDisplayLabel);
        const jobStatusCounts = Object.create(null);
        for (let i = 0; i < state.jobs.length; i++) {
          const st = state.jobs[i].status;
          jobStatusCounts[st] = (jobStatusCounts[st] || 0) + 1;
        }
        mount('dash-job-status', 'doughnut', { labels: jobStatusLabels, datasets: [{ data: JOB_STATUSES.map(status => jobStatusCounts[status] || 0), backgroundColor: [palette.slate, palette.blue, palette.indigo, palette.violet, palette.amber, palette.rose, palette.indigo, palette.green], borderWidth: 0, hoverOffset: 0 }] }, { ...doughnutOptions, ...monitoringChartClickOptions((active) => { const status = JOB_STATUSES[active.index]; const label = jobStatusDisplayLabel(status); openMonitoringJobDrilldown(`Jobs · ${label}`, state.jobs.filter(job => job.status === status)); }) });
      } else if (state.dashboardMode === 'task') {
        const statusCounts = Object.create(null);
        const categories = Object.create(null);
        for (let j = 0; j < state.jobs.length; j++) {
          const tasks = state.jobs[j].tasks;
          if (!tasks) continue;
          for (let t = 0; t < tasks.length; t++) {
            const task = tasks[t];
            statusCounts[task.status] = (statusCounts[task.status] || 0) + 1;
            const key = task.category || 'Other';
            let cat = categories[key];
            if (!cat) { cat = { total: 0, complete: 0, attention: 0 }; categories[key] = cat; }
            cat.total++;
            if (task.status === 'Completed') cat.complete++;
            else if (task.status === 'Have Doubt' || task.status === 'Need Query Raise') cat.attention++;
          }
        }
        mount('dash-task-status', 'doughnut', { labels: TASK_STATUSES, datasets: [{ data: TASK_STATUSES.map(status => statusCounts[status] || 0), backgroundColor: [palette.slate, palette.blue, palette.green, palette.violet, palette.amber, palette.rose], borderWidth: 0, hoverOffset: 0 }] }, { ...doughnutOptions, ...monitoringChartClickOptions((active, chart) => { const status = chart.data.labels[active.index]; openMonitoringTaskDrilldown(`Tasks · ${status}`, monitoringTaskRefs(task => task.status === status)); }) });
        const entries = Object.entries(categories).sort((a, b) => b[1].total - a[1].total);
        mount('dash-task-category', 'bar', { labels: entries.map(([name]) => name), datasets: [ { label: 'Completed (%)', data: entries.map(([, item]) => item.total ? Math.round(item.complete / item.total * 100) : 0), backgroundColor: palette.green, borderRadius: 5 }, { label: 'Needs Attention (%)', data: entries.map(([, item]) => item.total ? Math.round(item.attention / item.total * 100) : 0), backgroundColor: palette.amber, borderRadius: 5 } ] }, { indexAxis: 'y', scales: { x: { beginAtZero: true, max: 100, ticks: { callback: value => `${value}%` }, grid: { color: themeGridColor } }, y: { grid: { display: false } } }, ...monitoringChartClickOptions((active, chart) => { const category = chart.data.labels[active.index]; const datasetLabel = chart.data.datasets[active.datasetIndex]?.label || ''; const onlyAttention = datasetLabel === 'Needs Attention (%)'; const refs = monitoringTaskRefs(task => (task.category || 'Other') === category && (!onlyAttention || ['Have Doubt', 'Need Query Raise'].includes(task.status))); openMonitoringTaskDrilldown(`${category} · ${datasetLabel}`, refs); }) });
      } else if (state.dashboardMode === 'delivery') {
        const order = ['Delivered', 'Overdue', 'Due Today', 'Upcoming', 'Unscheduled'];
        const countsByBucket = Object.create(null);
        for (let j = 0; j < state.jobs.length; j++) {
          const b = deliveryBucketForJob(state.jobs[j], today);
          countsByBucket[b] = (countsByBucket[b] || 0) + 1;
        }
        const counts = order.map(bucket => countsByBucket[bucket] || 0);
        mount('dash-delivery-status', 'doughnut', { labels: order, datasets: [{ data: counts, backgroundColor: [palette.green, palette.rose, palette.violet, palette.blue, palette.slate], borderWidth: 0, hoverOffset: 0 }] }, { ...doughnutOptions, ...monitoringChartClickOptions((active, chart) => { const bucket = chart.data.labels[active.index]; openMonitoringJobDrilldown(`Delivery · ${bucket}`, state.jobs.filter(job => deliveryBucketForJob(job, today) === bucket)); }) });
        const jobs = [...state.jobs].sort((a, b) => String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'))).slice(0, 30);
        mount('dash-delivery-readiness', 'bar', { labels: jobs.map(job => `${job.projectNumber}${job.dueDate ? ` · ${job.dueDate}` : ''}`), datasets: [{ label: 'Task completion %', jobIds: jobs.map(job => job.id), data: jobs.map(job => { const tasks = job.tasks || []; let done = 0; for (let t = 0; t < tasks.length; t++) if (tasks[t].status === 'Completed') done++; return tasks.length ? Math.round(done / tasks.length * 100) : 0; }), backgroundColor: jobs.map(job => { const bucket = deliveryBucketForJob(job, today); return bucket === 'Delivered' ? palette.green : bucket === 'Overdue' ? palette.rose : bucket === 'Due Today' ? palette.violet : palette.blue; }), borderRadius: 5 }] }, { indexAxis: 'y', scales: { x: { beginAtZero: true, max: 100, ticks: { callback: value => `${value}%` }, grid: { color: themeGridColor } }, y: { grid: { display: false } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { title: items => { const item = items && items[0]; const id = item?.dataset?.jobIds?.[item.dataIndex]; const job = state.jobs.find(entry => entry.id === id); return job ? `${job.projectNumber}${job.dueDate ? ` · ${job.dueDate}` : ''}` : String(item?.label || ''); }, label: context => ` ${context.parsed.x}% complete` } } }, ...monitoringChartClickOptions((active, chart) => { const jobId = chart.data.datasets[active.datasetIndex]?.jobIds?.[active.index]; const job = state.jobs.find(item => item.id === jobId); if (job) openMonitoringJob(job.id); }) });
      } else if (state.dashboardMode === 'market') {
        const groupMap = new Map();
        const jobs = state.jobs || [];
        const dateRe = /^\d{4}-\d{2}-\d{2}$/;
        for (let j = 0; j < jobs.length; j++) {
          const job = jobs[j];
          const name = String(job.cityName || '').trim() || 'Unspecified Market';
          const region = String(job.state || '').trim() || 'Unspecified State';
          const key = `${name.toLocaleLowerCase()}|${region.toLocaleLowerCase()}`;
          let group = groupMap.get(key);
          if (!group) {
            group = { name, state: region, key, jobs: [], total: 0, delivered: 0, completedAwaitingDelivery: 0, active: 0, overdue: 0 };
            groupMap.set(key, group);
          }
          group.jobs.push(job);
          group.total += 1;
          const due = job.dueDate || '';
          const isPast = Boolean(due && due < today);
          if (job.status === 'Delivered') group.delivered += 1;
          else if (dateRe.test(due) && due < today) group.overdue += 1;
          else if (job.status === 'Completed' && !isPast) group.completedAwaitingDelivery += 1;
          else if (job.status !== 'Completed' && !isPast) group.active += 1;
        }
        const filteredMarkets = [...groupMap.values()]
          .filter(market =>
            (state.marketFilterState === 'All' || market.state === state.marketFilterState)
            && (state.marketFilterCity === 'All' || market.key === state.marketFilterCity)
          )
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name) || a.state.localeCompare(b.state));

        const marketWeekly = state.marketTrendGranularity === 'weekly';
        const nowKey = dateKeyInAppTime(new Date());
        const buckets = [];
        if (marketWeekly) {
          const nowDate = new Date(`${nowKey}T12:00:00.000Z`);
          const mondayOffset = (nowDate.getUTCDay() + 6) % 7;
          const currentMonday = addDaysToKey(nowKey, -mondayOffset);
          for (let i = 11; i >= 0; i--) {
            const startKey = addDaysToKey(currentMonday, -7 * i);
            const endKey = addDaysToKey(startKey, 7);
            const endLabel = addDaysToKey(endKey, -1);
            buckets.push({ key: startKey, startKey, endKey, label: `${formatCompactDateWithYear(startKey)} – ${formatCompactDateWithYear(endLabel)}` });
          }
        } else {
          for (let i = 11; i >= 0; i--) {
            const month = addMonthsToKey(nowKey.slice(0, 7), -i);
            const nextMonth = addMonthsToKey(month, 1);
            buckets.push({ key: month, startKey: `${month}-01`, endKey: `${nextMonth}-01`, label: formatMonthLabel(month) });
          }
        }
        const minStart = buckets[0].startKey;
        const maxEnd = buckets[buckets.length - 1].endKey;
        const deliveries = getJobDeliveryEvents();
        const marketBucketCounts = new Map();
        for (let i = 0; i < deliveries.length; i++) {
          const event = deliveries[i];
          if (!event.job || !event.deliveryDate || event.deliveryDate < minStart || event.deliveryDate >= maxEnd) continue;
          let bucketKey = '';
          for (let b = 0; b < buckets.length; b++) {
            if (event.deliveryDate >= buckets[b].startKey && event.deliveryDate < buckets[b].endKey) {
              bucketKey = buckets[b].key;
              break;
            }
          }
          if (!bucketKey) continue;
          const mKey = `${String(event.job.cityName || 'Unspecified Market').trim().toLocaleLowerCase()}|${String(event.job.state || 'Unspecified State').trim().toLocaleLowerCase()}|${bucketKey}`;
          marketBucketCounts.set(mKey, (marketBucketCounts.get(mKey) || 0) + 1);
        }
        const marketPalette = [
          palette.blue, palette.green, palette.violet, palette.amber, palette.cyan,
          palette.rose, palette.indigo, '#0ea5e9', '#10b981', '#ec4899', '#eab308', '#64748b'
        ];
        const trendDatasets = filteredMarkets.map((market, index) => ({
          label: `${market.name}, ${market.state}`,
          marketKey: market.key,
          data: buckets.map(bucket => marketBucketCounts.get(`${market.key}|${bucket.key}`) || 0),
          borderColor: marketPalette[index % marketPalette.length],
          backgroundColor: 'transparent',
          tension: 0.3,
          pointRadius: 3,
          borderWidth: 2
        }));
        const maxTrendVal = trendDatasets.reduce((max, ds) => Math.max(max, ...ds.data), 0);
        mount('dash-market-trend', 'line', {
          labels: buckets.map(bucket => bucket.label),
          datasets: trendDatasets
        }, {
          allowZeroData: true,
          scales: {
            x: { grid: { display: false } },
            y: { beginAtZero: true, suggestedMax: maxTrendVal > 0 ? undefined : 1, ticks: { precision: 0 }, grid: { color: themeGridColor } }
          },
          plugins: { legend: { position: 'bottom' } },
          ...monitoringChartClickOptions((active, chart) => {
            const ds = chart.data.datasets[active.datasetIndex];
            const market = filteredMarkets.find(m => m.key === ds?.marketKey);
            if (!market) return;
            const bucket = buckets[active.index];
            const matchingIds = new Set(
              deliveries
                .filter(ev => ev.job && bucket && ev.deliveryDate >= bucket.startKey && ev.deliveryDate < bucket.endKey)
                .map(ev => ev.job.id)
            );
            const jobsInBucket = market.jobs.filter(j => matchingIds.has(j.id));
            openMonitoringJobDrilldown(
              `${market.name}, ${market.state} · ${bucket ? bucket.label : ''}`,
              jobsInBucket.length ? jobsInBucket : market.jobs,
              jobsInBucket.length ? 'Delivered jobs in this period.' : 'No deliveries recorded in this period yet (showing all market jobs).'
            );
          })
        });

        const overviewMarketKeys = filteredMarkets.map(m => m.key);
        const maxOverviewTotal = filteredMarkets.reduce((max, m) => Math.max(max, m.total), 0);
        mount('dash-market-all', 'bar', {
          labels: filteredMarkets.map(m => `${m.name}, ${m.state}`),
          datasets: [
            { label: 'Delivered', marketKeys: overviewMarketKeys, data: filteredMarkets.map(m => m.delivered), backgroundColor: palette.green, borderRadius: 4 },
            { label: 'Completed · Awaiting Delivery', marketKeys: overviewMarketKeys, data: filteredMarkets.map(m => m.completedAwaitingDelivery), backgroundColor: palette.indigo, borderRadius: 4 },
            { label: 'Active', marketKeys: overviewMarketKeys, data: filteredMarkets.map(m => m.active), backgroundColor: palette.blue, borderRadius: 4 },
            { label: 'Overdue', marketKeys: overviewMarketKeys, data: filteredMarkets.map(m => m.overdue), backgroundColor: palette.rose, borderRadius: 4 }
          ]
        }, {
          allowZeroData: true,
          indexAxis: 'y',
          scales: {
            x: { stacked: true, beginAtZero: true, suggestedMax: maxOverviewTotal > 0 ? undefined : 1, ticks: { precision: 0 }, grid: { color: themeGridColor } },
            y: { stacked: true, ticks: { autoSkip: false }, grid: { display: false } }
          },
          plugins: {
            legend: { position: 'bottom' },
            tooltip: {
              callbacks: {
                footer: items => {
                  const total = (items || []).reduce((sum, item) => sum + Number(item.parsed?.x || 0), 0);
                  return `Total jobs so far: ${total}`;
                }
              }
            }
          },
          ...monitoringChartClickOptions((active, chart) => {
            const key = chart.data.datasets[active.datasetIndex]?.marketKeys?.[active.index];
            const market = filteredMarkets.find(m => m.key === key);
            if (market) openMonitoringJobDrilldown(`${market.name}, ${market.state} · All Projects`, market.jobs);
          })
        });
      } else if (state.dashboardMode === 'employee') {
        const employees = buildEmployeeMetrics().slice(0, 25);
        mount('dash-employee-productivity', 'bar', { labels: employees.map(employee => employee.name), datasets: [{ label: 'Tasks Completed', data: employees.map(employee => employee.completed), backgroundColor: palette.green, borderRadius: 4 }, { label: 'Tracked Updates', data: employees.map(employee => employee.updates), backgroundColor: palette.blue, borderRadius: 4 }] }, { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: themeGridColor } }, y: { grid: { display: false } } }, ...monitoringChartClickOptions((active, chart) => { const name = chart.data.labels[active.index]; const user = state.users.find(item => item.name === name); if (user) openMonitoringTaskDrilldown(`${name} · Assigned Tasks`, monitoringTaskRefs(task => task.assignedTo === user.id)); else openMonitoringActivityDrilldown(`${name} · Activity`, state.activityLogs.filter(log => log.userName === name)); }) });
        mount('dash-employee-queries', 'bar', { labels: employees.map(employee => employee.name), datasets: [{ label: 'Doubts / Queries', data: employees.map(employee => employee.queries), backgroundColor: palette.amber, borderRadius: 5 }] }, { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: themeGridColor } }, y: { grid: { display: false } } }, plugins: { legend: { display: false } }, ...monitoringChartClickOptions((active, chart) => { const name = chart.data.labels[active.index]; const logs = state.activityLogs.filter(log => log.userName === name && (['Have Doubt', 'Need Query Raise'].includes(log.newStatus) || /Doubt|Query/i.test(log.action || ''))); openMonitoringActivityDrilldown(`${name} · Doubts & Queries`, logs); }) });
      } else {
        const weekly = state.dashboardMode === 'weekly';
        const nowKey = dateKeyInAppTime(new Date());
        const nowDate = new Date(`${nowKey}T12:00:00.000Z`);
        const buckets = [];
        if (weekly) {
          const mondayOffset = (nowDate.getUTCDay() + 6) % 7;
          const currentMonday = addDaysToKey(nowKey, -mondayOffset);
          // Permanent calendar weeks: last 12 Monday–Sunday periods, including the current week.
          for (let i = 11; i >= 0; i--) {
            const startKey = addDaysToKey(currentMonday, -7 * i);
            const endKey = addDaysToKey(startKey, 7);
            const endLabel = addDaysToKey(endKey, -1);
            buckets.push({ key: startKey, startKey, endKey, label: `${formatCompactDateWithYear(startKey)} – ${formatCompactDateWithYear(endLabel)}` });
          }
        } else {
          // Retain and display a full year of monthly history from append-only activity records.
          for (let i = 11; i >= 0; i--) {
            const month = addMonthsToKey(nowKey.slice(0, 7), -i);
            const nextMonth = addMonthsToKey(month, 1);
            buckets.push({ key: month, startKey: `${month}-01`, endKey: `${nextMonth}-01`, label: formatMonthLabel(month) });
          }
        }
        const minStart = buckets[0].startKey;
        const maxEnd = buckets[buckets.length - 1].endKey;
        const findBucketIndex = eventDate => {
          if (!eventDate || eventDate < minStart || eventDate >= maxEnd) return -1;
          for (let i = 0; i < buckets.length; i++) {
            if (eventDate >= buckets[i].startKey && eventDate < buckets[i].endKey) return i;
          }
          return -1;
        };
        const completed = buckets.map(() => 0), queries = buckets.map(() => 0), delivered = buckets.map(() => 0), updates = buckets.map(() => 0), inProgress = buckets.map(() => 0);
        const completedKeys = new Set();
        const activeStatuses = new Set(['Production In Progress', 'QC In Progress', 'Delivery Today', 'In Query', 'Hold By Client']);
        const deliveryEvents = getJobDeliveryEvents();
        const activeProjectSets = buckets.map(() => new Set());
        const logs = state.activityLogs;
        for (let l = 0; l < logs.length; l++) {
          const log = logs[l];
          const eventDate = dateKeyInAppTime(log.timestamp || '');
          const index = findBucketIndex(eventDate);
          if (index < 0) continue;
          const action = log.action || '';
          if (MONITORING_UPDATE_ACTION_RE.test(action)) updates[index]++;
          if (action === 'Task Completed' || (log.newStatus === 'Completed' && log.taskName !== 'Job Level' && /Task|Query/i.test(action))) {
            const key = `${log.projectNumber}|${log.taskName}|${buckets[index].key}`;
            if (!completedKeys.has(key)) { completed[index]++; completedKeys.add(key); }
          }
          if (log.newStatus === 'Have Doubt' || log.newStatus === 'Need Query Raise' || action === 'Doubt Raised' || action === 'Query Raised') queries[index]++;
          // Count distinct projects entering an active production stage in each week/month.
          if ((action === 'Job Created' || action === 'Job Status Updated') && activeStatuses.has(log.newStatus)) {
            activeProjectSets[index].add(String(log.projectNumber || ''));
          }
        }
        for (let i = 0; i < deliveryEvents.length; i++) {
          const index = findBucketIndex(deliveryEvents[i].deliveryDate);
          if (index >= 0) delivered[index]++;
        }
        activeProjectSets.forEach((set, index) => { inProgress[index] = set.size; });
        mount('dash-period-trend', 'line', { labels: buckets.map(bucket => bucket.label), datasets: [ { label: 'Tasks Completed', data: completed, borderColor: palette.green, backgroundColor: 'rgba(16,185,129,.12)', fill: true, tension: .35, pointRadius: 3, pointHoverRadius: 5 }, { label: 'Doubts / Queries', data: queries, borderColor: palette.amber, backgroundColor: 'rgba(245,158,11,.08)', fill: false, tension: .35, pointRadius: 3 } ] }, { scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: themeGridColor } } }, ...monitoringChartClickOptions((active, chart) => { const bucket = buckets[active.index]; if (!bucket) return; const label = chart.data.datasets[active.datasetIndex]?.label || 'Activity'; let logs = state.activityLogs.filter(log => { const eventDate = dateKeyInAppTime(log.timestamp || ''); return eventDate >= bucket.startKey && eventDate < bucket.endKey; }); if (label === 'Doubts / Queries') logs = logs.filter(log => ['Have Doubt', 'Need Query Raise'].includes(log.newStatus) || /Doubt|Query/i.test(log.action || '')); else if (label === 'Tasks Completed') logs = logs.filter(log => log.action === 'Task Completed' || (log.newStatus === 'Completed' && log.taskName !== 'Job Level')); openMonitoringActivityDrilldown(`${bucket.label} · ${label}`, logs); }) });
        mount('dash-period-workload', 'bar', { labels: buckets.map(bucket => bucket.label), datasets: [{ label: 'Tracked work updates', data: updates, backgroundColor: palette.blue, borderRadius: 5 }, { label: 'Tasks completed', data: completed, backgroundColor: palette.green, borderRadius: 5 }] }, { scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: themeGridColor } } }, ...monitoringChartClickOptions((active, chart) => { const bucket = buckets[active.index]; if (!bucket) return; let logs = state.activityLogs.filter(log => { const eventDate = dateKeyInAppTime(log.timestamp || ''); return eventDate >= bucket.startKey && eventDate < bucket.endKey; }); const label = chart.data.datasets[active.datasetIndex]?.label || ''; if (label === 'Tasks completed') logs = logs.filter(log => log.action === 'Task Completed' || (log.newStatus === 'Completed' && log.taskName !== 'Job Level')); openMonitoringActivityDrilldown(`${bucket.label} · ${label || 'Workload Activity'}`, logs); }) });
        mount('dash-delivery-trend', 'bar', { labels: buckets.map(bucket => bucket.label), datasets: [{ label: 'In Progress', data: inProgress, backgroundColor: palette.blue, borderRadius: 5 }, { label: 'Delivered', data: delivered, backgroundColor: palette.green, borderRadius: 5 }] }, { scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: themeGridColor } } }, ...monitoringChartClickOptions((active, chart) => { const bucket = buckets[active.index]; const label = chart.data.datasets[active.datasetIndex]?.label || ''; if (!bucket) return; let jobs = []; if (label === 'Delivered') { const ids = new Set(deliveryEvents.filter(event => event.deliveryDate >= bucket.startKey && event.deliveryDate < bucket.endKey).map(event => event.jobId).filter(Boolean)); jobs = state.jobs.filter(job => ids.has(job.id) && job.status === 'Delivered'); } else { const projectNumbers = new Set(); state.activityLogs.forEach(log => { const eventDate = dateKeyInAppTime(log.timestamp || ''); if (eventDate < bucket.startKey || eventDate >= bucket.endKey || !['Job Created', 'Job Status Updated'].includes(log.action)) return; if (label === 'In Progress' && activeStatuses.has(log.newStatus)) projectNumbers.add(log.projectNumber); }); jobs = state.jobs.filter(job => projectNumbers.has(job.projectNumber)); } openMonitoringJobDrilldown(`${bucket.label} · ${label} Jobs`, jobs); }) });
      }
    }

    function renderActivityTab() {
      const logs = state.activityLogs || [];
      return `
        <div class="space-y-4">
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 class="text-base font-bold text-slate-900">Real-Time Activity Log</h2>
              <p class="text-xs text-slate-500">Every status update, file path change, revert, and shift punch is recorded with user attribution.</p>
            </div>
            <button id="export-activity-csv" class="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold">
              <i data-lucide="download" class="w-3.5 h-3.5"></i> Export Activity CSV
            </button>
          </div>
          <div class="fiber-mobile-table-wrap bg-white rounded-xl border border-slate-200 max-h-[70vh] overflow-auto custom-scroll">
            <table class="fiber-sticky-table fiber-mobile-cards w-full text-left text-xs" data-no-row-anim="true">
              <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                <tr>
                  <th class="px-4 py-3">Time</th>
                  <th class="px-4 py-3">User</th>
                  <th class="px-4 py-3">Action</th>
                  <th class="px-4 py-3">Project #</th>
                  <th class="px-4 py-3">Task</th>
                  <th class="px-4 py-3">Change</th>
                  <th class="px-4 py-3">File Path / Note</th>
                </tr>
              </thead>
              <tbody id="activity-log-tbody" class="divide-y divide-slate-100">
                ${activityLogRowsMarkup(logs)}
              </tbody>
            </table>
          </div>
          <div id="activity-log-footer" class="flex flex-wrap items-center justify-between gap-2 px-1">
            ${activityLogFooterMarkup(logs.length)}
          </div>
        </div>
      `;
    }

    let shiftPresenceFilter = 'all';
    let shiftPresenceGlobalListenersBound = false;

    function formatDurationHM(hoursValue) {
      const totalMinutes = Math.max(0, Math.floor((Number(hoursValue) || 0) * 60));
      const hours = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      return `${hours}h ${String(mins).padStart(2, '0')}m`;
    }

    function formatShiftElapsed(startIso) {
      const startMs = Date.parse(startIso || '');
      if (!Number.isFinite(startMs)) return 'Active';
      const totalMinutes = Math.max(0, Math.floor((Date.now() - startMs) / 60000));
      const hours = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      return `${hours}h ${String(mins).padStart(2, '0')}m`;
    }

    function getShiftScheduledHours(entry) {
      const saved = Number(entry?.scheduledHours);
      if (Number.isFinite(saved) && saved > 0) return saved;
      return (SHIFTS[entry?.shift] || SHIFTS.General).hours;
    }

    function getOpenAttendanceMeta(entry, nowMs = Date.now()) {
      const startMs = Date.parse(entry?.punchIn || '');
      const scheduledHours = getShiftScheduledHours(entry);
      const elapsedHours = Number.isFinite(startMs) ? Math.max(0, (nowMs - startMs) / 3600000) : 0;
      const overtimeHours = Math.max(0, elapsedHours - scheduledHours);
      const isOverdue = Number.isFinite(startMs) && elapsedHours > scheduledHours;
      const isCriticalOverdue = isOverdue && overtimeHours >= 2;
      return {
        scheduledHours,
        elapsedHours,
        overtimeHours,
        isOverdue,
        isCriticalOverdue,
        elapsedLabel: Number.isFinite(startMs) ? formatDurationHM(elapsedHours) : 'Active',
        overtimeLabel: formatDurationHM(overtimeHours)
      };
    }

    function getClockedInEntries(nowMs = Date.now()) {
      const openByUserId = new Map();
      (state.attendanceLogs || []).forEach(entry => {
        if (!entry || entry.punchOut || !entry.userId) return;
        const prev = openByUserId.get(entry.userId);
        if (!prev || String(entry.punchIn || '') > String(prev.punchIn || '')) openByUserId.set(entry.userId, entry);
      });
      return [...openByUserId.values()]
        .map(entry => ({ entry, meta: getOpenAttendanceMeta(entry, nowMs) }))
        .sort((a, b) => {
          if (a.meta.isOverdue !== b.meta.isOverdue) return a.meta.isOverdue ? -1 : 1;
          if (a.meta.isOverdue && b.meta.isOverdue) return b.meta.overtimeHours - a.meta.overtimeHours;
          return String(b.entry.punchIn || '').localeCompare(String(a.entry.punchIn || ''));
        });
    }

    function closeShiftPresenceMenus() {
      const mainMenu = document.getElementById('presence-more-actions-menu');
      if (mainMenu) mainMenu.classList.add('hidden');
      const mainBtn = document.getElementById('presence-more-actions-btn');
      if (mainBtn) mainBtn.setAttribute('aria-expanded', 'false');
      document.querySelectorAll('[data-member-actions-menu]').forEach(el => el.classList.add('hidden'));
      document.querySelectorAll('[data-member-actions-toggle]').forEach(btn => btn.setAttribute('aria-expanded', 'false'));
    }

    async function copyTextWithFeedback(text, successMsg = 'Copied to clipboard.') {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          showToast(successMsg, 'success');
          return;
        }
      } catch (_) {}
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(successMsg, 'success');
      } catch (_) {
        showToast('Could not copy automatically. Please try again.', 'error');
      }
    }

    function openForcePunchOutModal(recordId, options = {}) {
      closeShiftPresenceMenus();
      const u = getCurrentUser();
      const isAdmin = u?.role === 'Admin';
      const record = (state.attendanceLogs || []).find(item => item && item.id === recordId);
      if (!record || record.punchOut) return showToast('This shift session is no longer active.', 'info');
      const meta = getOpenAttendanceMeta(record);
      const isSelf = record.userId === u?.id;
      const defaultLogout = Boolean(options.defaultLogout && isAdmin && !isSelf);
      const nowLocal = toLocalDateTimeValue(new Date().toISOString());
      openModal(`
        <div class="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 sm:p-6">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h3 class="text-lg font-bold text-slate-900">${defaultLogout ? 'Force Punch Out & Logout' : 'Force Punch Out Member'}</h3>
              <p class="text-xs text-slate-500 mt-1">${esc(record.userName)} · ${esc(record.shift || 'General')} Shift · Punched in ${esc(formatDT(record.punchIn))}</p>
            </div>
            <button type="button" id="force-punchout-close" class="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close">×</button>
          </div>
          <div class="mt-4 rounded-xl border ${meta.isOverdue ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200 bg-slate-50'} p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="text-slate-700 font-medium">Elapsed: <strong class="tabular-nums text-slate-900">${esc(meta.elapsedLabel)}</strong> / ${formatHours(meta.scheduledHours)} scheduled</span>
            ${meta.isOverdue
              ? `<span class="font-bold text-amber-700 tabular-nums">+${esc(meta.overtimeLabel)} over shift</span>`
              : '<span class="text-emerald-700 font-semibold">Within shift hours</span>'}
          </div>
          <form id="force-punchout-form" class="space-y-3.5 mt-4">
            <label class="block text-xs font-semibold text-slate-600">Punch-out time
              <input name="punchOut" type="datetime-local" required value="${esc(nowLocal)}" max="${esc(nowLocal)}" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white">
            </label>
            <label class="block text-xs font-semibold text-slate-600">Reason (optional, saved in Activity Log)
              <textarea name="reason" maxlength="1000" rows="2" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white" placeholder="e.g. Forgot to punch out after shift ended">${meta.isOverdue ? 'Over-punched-in shift closed by supervisor.' : ''}</textarea>
            </label>
            ${isAdmin && !isSelf ? `
              <label class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3 cursor-pointer">
                <input type="checkbox" name="logoutSession" ${defaultLogout ? 'checked' : ''} class="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500">
                <span class="text-xs text-rose-800">
                  <strong class="block font-bold">Also force logout active session</strong>
                  Signs ${esc(record.userName)} out of all connected devices immediately.
                </span>
              </label>
            ` : ''}
            ${isAdmin && isSelf ? `<p class="text-[11px] text-slate-500">Your own Admin login session cannot be force-logged out here.</p>` : ''}
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" id="force-punchout-cancel" class="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" id="force-punchout-submit" class="px-4 py-2 rounded-lg ${defaultLogout ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'} text-white text-xs font-semibold whitespace-nowrap">${defaultLogout ? 'Force Punch Out & Logout' : 'Confirm Force Punch Out'}</button>
            </div>
          </form>
        </div>
      `);
      const close = () => closeModal();
      document.getElementById('force-punchout-close').onclick = close;
      document.getElementById('force-punchout-cancel').onclick = close;
      const formEl = document.getElementById('force-punchout-form');
      const logoutCheckbox = formEl.querySelector('input[name="logoutSession"]');
      const submitBtn = document.getElementById('force-punchout-submit');
      if (logoutCheckbox && submitBtn) {
        logoutCheckbox.addEventListener('change', () => {
          const checked = logoutCheckbox.checked;
          submitBtn.textContent = checked ? 'Force Punch Out & Logout' : 'Confirm Force Punch Out';
          submitBtn.className = `px-4 py-2 rounded-lg ${checked ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'} text-white text-xs font-semibold whitespace-nowrap`;
        });
      }
      formEl.onsubmit = async event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const punchOutRaw = String(form.get('punchOut') || '');
        const punchOutDate = new Date(punchOutRaw);
        if (!Number.isFinite(punchOutDate.getTime())) return showToast('Enter a valid punch-out time.', 'error');
        if (punchOutDate.getTime() < Date.parse(record.punchIn)) return showToast('Punch-out time cannot be earlier than punch-in.', 'error');
        const logoutSession = Boolean(logoutCheckbox && logoutCheckbox.checked);
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing…';
        try {
          const result = await apiRequest(`/api/attendance/${encodeURIComponent(recordId)}/force-punch-out`, {
            method: 'POST',
            body: JSON.stringify({
              punchOut: punchOutDate.toISOString(),
              reason: String(form.get('reason') || '').trim(),
              logoutSession
            })
          });
          applyServerState(result.state, true);
          closeModal();
          render();
          showToast(result.message || 'Member force punched out.', 'success');
        } catch (error) {
          showToast(error.message || 'Force punch-out failed.', 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = logoutSession ? 'Force Punch Out & Logout' : 'Confirm Force Punch Out';
        }
      };
    }

    function openForcePunchOutOverdueModal(options = {}) {
      closeShiftPresenceMenus();
      const u = getCurrentUser();
      const isAdmin = u?.role === 'Admin';
      const overdue = getClockedInEntries().filter(item => item.meta.isOverdue);
      if (!overdue.length) return showToast('No over-punched-in members found right now.', 'info');
      const defaultLogout = Boolean(options.defaultLogout && isAdmin);
      const includesSelf = overdue.some(item => item.entry.userId === u?.id);
      openModal(`
        <div class="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 sm:p-6">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h3 class="text-lg font-bold text-slate-900">${defaultLogout ? 'Force Punch Out & Logout Overdue' : 'Force Punch Out Overdue Members'}</h3>
              <p class="text-xs text-slate-500 mt-1">${overdue.length} active member${overdue.length === 1 ? ' has' : 's have'} exceeded their scheduled shift hours.</p>
            </div>
            <button type="button" id="force-overdue-close" class="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close">×</button>
          </div>
          <div class="mt-4 max-h-52 overflow-auto custom-scroll rounded-xl border border-slate-200 divide-y divide-slate-100">
            ${overdue.map(({ entry, meta }) => {
              const member = getUserById(entry.userId) || { name: entry.userName, initials: String(entry.userName || 'U').slice(0, 2).toUpperCase() };
              return `<div class="px-3 py-2.5 flex items-center gap-3 text-xs">
                ${avatarMarkup(member, 'w-7 h-7')}
                <div class="min-w-0 flex-1">
                  <p class="font-semibold text-slate-900 truncate">${esc(member.name || entry.userName)}${entry.userId === u?.id ? ' <span class="text-slate-400 font-normal">(You)</span>' : ''}</p>
                  <p class="text-[11px] text-slate-500 truncate">${esc(entry.shift || 'General')} · Punched in ${esc(formatDT(entry.punchIn))}</p>
                </div>
                <div class="text-right tabular-nums shrink-0">
                  <p class="font-bold text-slate-900">${esc(meta.elapsedLabel)}</p>
                  <p class="text-[11px] font-semibold ${meta.isCriticalOverdue ? 'text-rose-600' : 'text-amber-700'}">+${esc(meta.overtimeLabel)} over</p>
                </div>
              </div>`;
            }).join('')}
          </div>
          <form id="force-overdue-form" class="space-y-3.5 mt-4">
            <label class="block text-xs font-semibold text-slate-600">Reason (optional, saved in Activity Log)
              <textarea name="reason" maxlength="1000" rows="2" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white">Bulk force punch-out for members past scheduled shift hours.</textarea>
            </label>
            ${isAdmin ? `
              <label class="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3 cursor-pointer">
                <input type="checkbox" name="logoutSessions" ${defaultLogout ? 'checked' : ''} class="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500">
                <span class="text-xs text-rose-800">
                  <strong class="block font-bold">Also force logout their active login sessions</strong>
                  Signs all listed members out of connected devices immediately.${includesSelf ? ' Your own Admin session will stay signed in.' : ''}
                </span>
              </label>
            ` : ''}
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" id="force-overdue-cancel" class="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" id="force-overdue-submit" class="px-4 py-2 rounded-lg ${defaultLogout ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'} text-white text-xs font-semibold whitespace-nowrap">${defaultLogout ? `Force Out & Logout (${overdue.length})` : `Force Out Overdue (${overdue.length})`}</button>
            </div>
          </form>
        </div>
      `);
      const close = () => closeModal();
      document.getElementById('force-overdue-close').onclick = close;
      document.getElementById('force-overdue-cancel').onclick = close;
      const formEl = document.getElementById('force-overdue-form');
      const logoutCheckbox = formEl.querySelector('input[name="logoutSessions"]');
      const submitBtn = document.getElementById('force-overdue-submit');
      if (logoutCheckbox && submitBtn) {
        logoutCheckbox.addEventListener('change', () => {
          const checked = logoutCheckbox.checked;
          submitBtn.textContent = checked ? `Force Out & Logout (${overdue.length})` : `Force Out Overdue (${overdue.length})`;
          submitBtn.className = `px-4 py-2 rounded-lg ${checked ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'} text-white text-xs font-semibold whitespace-nowrap`;
        });
      }
      formEl.onsubmit = async event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const logoutSessions = Boolean(logoutCheckbox && logoutCheckbox.checked);
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing…';
        try {
          const result = await apiRequest('/api/attendance/force-punch-out-overdue', {
            method: 'POST',
            body: JSON.stringify({
              reason: String(form.get('reason') || '').trim(),
              logoutSessions
            })
          });
          applyServerState(result.state, true);
          closeModal();
          render();
          showToast(result.message || 'Overdue members force punched out.', 'success');
        } catch (error) {
          showToast(error.message || 'Bulk force punch-out failed.', 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = logoutSessions ? `Force Out & Logout (${overdue.length})` : `Force Out Overdue (${overdue.length})`;
        }
      };
    }

    function renderShiftPresencePanel(u, canViewAll) {
      const activeUsers = (state.users || []).filter(user => user.enabled !== false);
      const shiftRosterCounts = Object.keys(SHIFTS).reduce((acc, key) => ({ ...acc, [key]: 0 }), {});
      activeUsers.forEach(user => {
        const key = SHIFTS[user.shift] ? user.shift : 'General';
        shiftRosterCounts[key] = (shiftRosterCounts[key] || 0) + 1;
      });
      if (canViewAll) {
        const isAdmin = u?.role === 'Admin';
        const nowMs = Date.now();
        const clockedInAll = getClockedInEntries(nowMs);
        const overdueEntries = clockedInAll.filter(item => item.meta.isOverdue);
        const activeFilter = shiftPresenceFilter;
        const visibleEntries = activeFilter === 'overdue' ? overdueEntries : clockedInAll;
        return `
          <section class="relative bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3.5" aria-label="Live Shift Presence">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-sm font-bold text-slate-900">Clocked In Now <span class="tabular-nums text-blue-600">(${clockedInAll.length})</span></h3>
                  ${overdueEntries.length ? `<span class="text-xs font-semibold text-amber-700 tabular-nums">· ${overdueEntries.length} over shift</span>` : ''}
                </div>
                <p class="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                  ${Object.entries(SHIFTS).map(([key, s]) => {
                    const onShift = clockedInAll.filter(item => (item.entry.shift || 'General') === key).length;
                    return `<span><strong class="text-slate-700 font-semibold">${esc(s.name)}</strong> ${onShift}/${shiftRosterCounts[key] || 0}</span>`;
                  }).join('<span aria-hidden="true" class="text-slate-300">·</span>')}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <div class="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 border border-slate-200" role="group" aria-label="Filter active members">
                  <button type="button" data-presence-filter="all" class="px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${activeFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}">All <span class="tabular-nums">(${clockedInAll.length})</span></button>
                  <button type="button" data-presence-filter="overdue" class="px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${activeFilter === 'overdue' ? 'bg-white text-amber-700 shadow-sm' : overdueEntries.length ? 'text-amber-700 hover:text-amber-800' : 'text-slate-500 hover:text-slate-800'}">Over Shift <span class="tabular-nums">(${overdueEntries.length})</span></button>
                </div>
                ${overdueEntries.length ? `
                  <button type="button" id="force-punchout-overdue-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap shrink-0">
                    <i data-lucide="log-out" class="w-3.5 h-3.5"></i>
                    <span>Force Out Overdue (${overdueEntries.length})</span>
                  </button>
                ` : ''}
                <div class="relative">
                  <button type="button" id="presence-more-actions-btn" aria-haspopup="menu" aria-expanded="false" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0">
                    <i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i>
                    <span>Quick Actions</span>
                    <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-slate-400"></i>
                  </button>
                  <div id="presence-more-actions-menu" role="menu" class="hidden absolute right-0 top-full mt-1.5 w-64 rounded-xl border border-slate-200 bg-white shadow-xl p-1.5 z-30 text-xs">
                    <button type="button" id="presence-action-force-out-overdue" role="menuitem" ${overdueEntries.length ? '' : 'disabled'} class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left font-medium ${overdueEntries.length ? 'text-amber-700 hover:bg-amber-50' : 'text-slate-400 cursor-not-allowed'}">
                      <i data-lucide="clock-alert" class="w-3.5 h-3.5 shrink-0"></i>
                      <span>Force punch out overdue (${overdueEntries.length})</span>
                    </button>
                    ${isAdmin ? `
                      <button type="button" id="presence-action-force-logout-overdue" role="menuitem" ${overdueEntries.length ? '' : 'disabled'} class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left font-medium ${overdueEntries.length ? 'text-rose-700 hover:bg-rose-50' : 'text-slate-400 cursor-not-allowed'}">
                        <i data-lucide="log-out" class="w-3.5 h-3.5 shrink-0"></i>
                        <span>Force punch out &amp; logout overdue</span>
                      </button>
                    ` : ''}
                    <div class="my-1 border-t border-slate-100"></div>
                    <button type="button" id="presence-action-export-csv" role="menuitem" ${clockedInAll.length ? '' : 'disabled'} class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left font-medium ${clockedInAll.length ? 'text-slate-700 hover:bg-slate-50' : 'text-slate-400 cursor-not-allowed'}">
                      <i data-lucide="download" class="w-3.5 h-3.5 shrink-0"></i>
                      <span>Export active sessions CSV</span>
                    </button>
                    <button type="button" id="presence-action-copy-summary" role="menuitem" ${clockedInAll.length ? '' : 'disabled'} class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left font-medium ${clockedInAll.length ? 'text-slate-700 hover:bg-slate-50' : 'text-slate-400 cursor-not-allowed'}">
                      <i data-lucide="copy" class="w-3.5 h-3.5 shrink-0"></i>
                      <span>Copy active summary</span>
                    </button>
                    <button type="button" id="presence-action-refresh" role="menuitem" class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left font-medium text-slate-700 hover:bg-slate-50">
                      <i data-lucide="refresh-cw" class="w-3.5 h-3.5 shrink-0"></i>
                      <span>Refresh elapsed times</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
            ${visibleEntries.length ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">${visibleEntries.map(({ entry, meta }) => {
              const member = getUserById(entry.userId) || { name: entry.userName, initials: String(entry.userName || 'U').slice(0, 2).toUpperCase() };
              const isSelf = entry.userId === u?.id;
              const cardTone = meta.isCriticalOverdue
                ? 'border-rose-300 bg-rose-50/80'
                : meta.isOverdue
                  ? 'border-amber-300 bg-amber-50/60'
                  : 'border-slate-200 bg-slate-50';
              const elapsedTone = meta.isCriticalOverdue
                ? 'text-rose-700'
                : meta.isOverdue
                  ? 'text-amber-700'
                  : 'text-emerald-700';
              return `<div class="relative rounded-xl border ${cardTone} p-3 flex items-center gap-2.5 min-w-0">
                ${avatarMarkup(member, 'w-9 h-9')}
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-bold text-slate-900 truncate">${esc(member.name || entry.userName)}</p>
                  <p class="text-[11px] text-slate-500 truncate">${esc(entry.shift || 'General')} · Since ${esc(formatDT(entry.punchIn).split(',').pop()?.trim() || '')}</p>
                  ${meta.isOverdue ? `<p class="text-[10px] font-bold ${elapsedTone} tabular-nums mt-0.5">+${esc(meta.overtimeLabel)} over shift</p>` : ''}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <div class="text-right tabular-nums">
                    <span class="block text-xs font-bold ${elapsedTone}">${esc(meta.elapsedLabel)}</span>
                    ${meta.isOverdue ? `<button type="button" data-force-punchout="${esc(entry.id)}" class="mt-0.5 text-[10px] font-bold text-rose-700 hover:text-rose-800 underline underline-offset-2 whitespace-nowrap">Force out</button>` : ''}
                  </div>
                  <div class="relative">
                    <button type="button" data-member-actions-toggle="${esc(entry.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Quick actions for ${esc(member.name || entry.userName)}" class="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-transparent hover:border-slate-200 hover:bg-white text-slate-500 hover:text-slate-800">
                      <i data-lucide="more-vertical" class="w-3.5 h-3.5"></i>
                    </button>
                    <div data-member-actions-menu="${esc(entry.id)}" role="menu" class="hidden absolute right-0 top-full mt-1 w-52 rounded-xl border border-slate-200 bg-white shadow-xl p-1.5 z-30 text-xs">
                      <button type="button" data-force-punchout="${esc(entry.id)}" role="menuitem" class="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left font-medium text-amber-700 hover:bg-amber-50">
                        <i data-lucide="clock-alert" class="w-3.5 h-3.5 shrink-0"></i>
                        <span>Force punch out</span>
                      </button>
                      ${isAdmin && !isSelf ? `
                        <button type="button" data-force-logout="${esc(entry.id)}" role="menuitem" class="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left font-medium text-rose-700 hover:bg-rose-50">
                          <i data-lucide="log-out" class="w-3.5 h-3.5 shrink-0"></i>
                          <span>Force out &amp; logout</span>
                        </button>
                      ` : ''}
                      <button type="button" data-correct-attendance="${esc(entry.id)}" role="menuitem" class="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left font-medium text-slate-700 hover:bg-slate-50">
                        <i data-lucide="pencil" class="w-3.5 h-3.5 shrink-0"></i>
                        <span>Correct attendance</span>
                      </button>
                      <button type="button" data-presence-copy-member="${esc(entry.id)}" role="menuitem" class="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left font-medium text-slate-700 hover:bg-slate-50">
                        <i data-lucide="copy" class="w-3.5 h-3.5 shrink-0"></i>
                        <span>Copy shift details</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>`;
            }).join('')}</div>` : activeFilter === 'overdue'
              ? `<div class="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">All clocked-in members are currently within their scheduled shift hours. <button type="button" data-presence-filter="all" class="font-semibold text-blue-600 hover:underline ml-1">Show all active (${clockedInAll.length})</button></div>`
              : `<div class="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">No employees are currently punched in.</div>`}
          </section>
        `;
      }
      const myOpenPunch = getOpenPunch(u.id);
      return `
        <section class="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4" aria-label="Your Shift Presence">
          <div>
            <p class="text-[11px] font-bold uppercase tracking-wider text-blue-600">Current session</p>
            <h3 class="text-sm font-bold text-slate-900 mt-0.5">${myOpenPunch ? `Clocked In · <span class="tabular-nums text-emerald-700">${esc(formatShiftElapsed(myOpenPunch.punchIn))}</span> elapsed` : 'Not Currently Clocked In'}</h3>
            <p class="text-xs text-slate-500 mt-0.5">${myOpenPunch ? `Punched in at ${esc(formatDT(myOpenPunch.punchIn))} · ${esc(myOpenPunch.shift || shiftNameOrDefault(u))} shift` : 'Use Punch In when your shift begins. Team shift roster: '}${!myOpenPunch ? Object.entries(SHIFTS).map(([key, s]) => `${esc(s.name)} (${shiftRosterCounts[key] || 0})`).join(' · ') : ''}</p>
          </div>
          <button type="button" id="attendance-quick-punch" class="px-4 py-2 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0 ${myOpenPunch ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}">${myOpenPunch ? 'Punch Out Now' : 'Punch In Now'}</button>
        </section>
      `;
    }

    function shiftNameOrDefault(u) {
      return (SHIFTS[u?.shift] || SHIFTS.General).name;
    }

    function renderAttendanceTab() {
      const u = getCurrentUser();
      const canViewAll = u.role === 'Admin' || u.role === 'Moderator';
      const logs = canViewAll ? state.attendanceLogs : state.attendanceLogs.filter(a => a.userId === u.id);
      const shiftInfo = SHIFTS[u.shift] || SHIFTS.General;

      return `
        <div class="space-y-5">
          <div class="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 class="text-base font-bold text-slate-900">Your Assigned Shift: ${esc(shiftInfo.label)}</h2>
              <p class="text-xs text-slate-500 mt-0.5">Standard working hours: <strong>${formatHours(shiftInfo.hours)}</strong>. Any time beyond ${formatHours(shiftInfo.hours)} is automatically logged as Overtime.</p>
            </div>
            ${canViewAll ? `
              <button id="export-ot-csv" class="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold">
                <i data-lucide="download" class="w-3.5 h-3.5"></i> Export Overtime Report CSV
              </button>
            ` : ''}
          </div>

          ${renderShiftPresencePanel(u, canViewAll)}

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            ${Object.values(SHIFTS).map(s => `
              <div class="bg-white rounded-xl border border-slate-200 p-3.5">
                <span class="text-xs font-bold text-blue-700">${s.name} Shift</span>
                <p class="text-xs text-slate-700 font-medium mt-1">${s.label.replace(s.name + ' ', '')}</p>
                <p class="text-[11px] text-slate-500 mt-0.5">Standard: ${formatHours(s.hours)}</p>
              </div>
            `).join('')}
          </div>

          <div class="fiber-mobile-table-wrap bg-white rounded-xl border border-slate-200 max-h-[70vh] overflow-auto custom-scroll">
            <table class="fiber-sticky-table fiber-mobile-cards w-full text-left text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                <tr>
                  <th class="px-4 py-3">Date</th>
                  <th class="px-4 py-3">User</th>
                  <th class="px-4 py-3">Shift</th>
                  <th class="px-4 py-3">Punch In</th>
                  <th class="px-4 py-3">Punch Out</th>
                  <th class="px-4 py-3">Worked (hrs)</th>
                  <th class="px-4 py-3">Overtime (hrs)</th>
                  ${canViewAll ? '<th class="px-4 py-3 text-right">Action</th>' : ''}
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${logs.map(a => `
                  <tr class="hover:bg-slate-50">
                    <td data-label="Date" class="px-4 py-2.5 font-medium">${esc(a.date)}</td>
                    <td data-label="User" class="px-4 py-2.5 font-semibold text-slate-800">${esc(a.userName)}</td>
                    <td data-label="Shift" class="px-4 py-2.5">${esc(a.shift)}</td>
                    <td data-label="Punch In" class="px-4 py-2.5">${formatDT(a.punchIn)}</td>
                    <td data-label="Punch Out" class="px-4 py-2.5">${a.punchOut ? formatDT(a.punchOut) : '<span class="text-emerald-600 font-semibold">Active</span>'}</td>
                    <td data-label="Worked (hrs)" class="px-4 py-2.5 font-semibold">${a.punchOut ? a.workedHours.toFixed(2) : '—'}</td>
                    <td data-label="Overtime (hrs)" class="px-4 py-2.5 font-bold ${a.overtimeHours > 0 ? 'text-amber-700' : 'text-slate-500'}">${a.punchOut ? a.overtimeHours.toFixed(2) : '—'}</td>
                    ${canViewAll ? `<td data-label="Actions" data-mobile-span="full" class="px-4 py-2.5 text-right"><button type="button" data-correct-attendance="${esc(a.id)}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50">Correct</button></td>` : ''}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function toLocalDateTimeValue(value) {
      if (!value) return '';
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return '';
      const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
      return local.toISOString().slice(0, 16);
    }

    function openAttendanceCorrectionModal(recordId) {
      const record = state.attendanceLogs.find(item => item.id === recordId);
      if (!record) return showToast('Attendance record was not found. Refresh and try again.', 'error');
      const options = Object.keys(SHIFTS).map(key => `<option value="${esc(key)}" ${record.shift === key ? 'selected' : ''}>${esc(key)}</option>`).join('');
      openModal(`
        <div class="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 sm:p-6">
          <div class="flex items-start justify-between gap-3"><div><h3 class="text-lg font-bold text-slate-900">Correct Attendance Record</h3><p class="text-xs text-slate-500 mt-1">${esc(record.userName)} · ${esc(record.userId)}</p></div><button type="button" id="attendance-correction-close" class="p-2 rounded-lg hover:bg-slate-100" aria-label="Close">×</button></div>
          <form id="attendance-correction-form" class="space-y-3 mt-5">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label class="text-xs font-semibold text-slate-600">Date<input name="date" type="date" required value="${esc(record.date)}" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"></label>
              <label class="text-xs font-semibold text-slate-600">Shift<select name="shift" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">${options}</select></label>
              <label class="text-xs font-semibold text-slate-600">Punch In<input name="punchIn" type="datetime-local" required value="${esc(toLocalDateTimeValue(record.punchIn))}" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"></label>
              <label class="text-xs font-semibold text-slate-600">Punch Out<input name="punchOut" type="datetime-local" value="${esc(toLocalDateTimeValue(record.punchOut))}" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"></label>
            </div>
            <label class="block text-xs font-semibold text-slate-600">Correction reason (required)<textarea name="reason" minlength="8" maxlength="1000" required rows="3" class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="Explain why this attendance record needs correction"></textarea></label>
            <p class="text-[11px] text-amber-700 bg-amber-50 rounded-lg p-3">The original values and correction reason will be preserved in Activity Log. Worked hours and overtime are recalculated by the server.</p>
            <div class="flex justify-end gap-2"><button type="button" id="attendance-correction-cancel" class="px-3 py-2 rounded-lg border border-slate-200 text-sm">Cancel</button><button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save Correction</button></div>
          </form>
        </div>`);
      const close = () => closeModal();
      document.getElementById('attendance-correction-close').onclick = close;
      document.getElementById('attendance-correction-cancel').onclick = close;
      document.getElementById('attendance-correction-form').onsubmit = async event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const punchIn = new Date(String(form.get('punchIn')));
        const punchOutValue = String(form.get('punchOut') || '');
        const punchOut = punchOutValue ? new Date(punchOutValue) : null;
        if (!Number.isFinite(punchIn.getTime()) || (punchOut && !Number.isFinite(punchOut.getTime()))) return showToast('Enter valid punch-in and punch-out times.', 'error');
        if (punchOut && punchOut < punchIn) return showToast('Punch-out must be later than punch-in.', 'error');
        const submit = event.currentTarget.querySelector('[type="submit"]');
        submit.disabled = true; submit.textContent = 'Saving…';
        try {
          const result = await apiRequest(`/api/attendance/${encodeURIComponent(recordId)}/correct`, { method: 'PATCH', body: JSON.stringify({ date: String(form.get('date')), shift: String(form.get('shift')), punchIn: punchIn.toISOString(), punchOut: punchOut ? punchOut.toISOString() : null, reason: String(form.get('reason') || '') }) });
          applyServerState(result.state, true); closeModal(); state.activeTab = 'attendance'; render(); showToast(result.message, 'success');
        } catch (error) { showToast(error.message || 'Attendance correction failed.', 'error'); submit.disabled = false; submit.textContent = 'Save Correction'; }
      };
    }

    // =========================================================================
    // DELIVERY CALENDAR & FORECAST PLANNING
    // Live delivery counts reflect only jobs whose CURRENT job-level status is
    // explicitly Delivered. Prior delivery transitions remain in Activity Log,
    // but stop counting as delivered as soon as a job is reopened or rescheduled.
    // =========================================================================
    function validMonthKey(value) {
      return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
    }

    const _dateKeyFormatterCache = new Map();
    const _dateKeyResultCache = new Map();
    const _monthLabelFormatter = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const _calendarDayFormatter = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const _compactDateWithYearFormatter = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

    function getDateKeyFormatter(timeZone) {
      let formatter = _dateKeyFormatterCache.get(timeZone);
      if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
        _dateKeyFormatterCache.set(timeZone, formatter);
      }
      return formatter;
    }

    function dateKeyInAppTime(value) {
      if (value === null || value === undefined || value === '') return '';
      const timeZone = state.appTimeZone || 'Asia/Kolkata';
      const cacheKey = typeof value === 'string' ? `${timeZone}|${value}` : '';
      if (cacheKey) {
        const cached = _dateKeyResultCache.get(cacheKey);
        if (cached !== undefined) return cached;
      }
      const date = value instanceof Date ? value : new Date(value);
      if (!Number.isFinite(date.getTime())) return '';
      const parts = getDateKeyFormatter(timeZone).formatToParts(date);
      let year = '', month = '', day = '';
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part.type === 'year') year = part.value;
        else if (part.type === 'month') month = part.value;
        else if (part.type === 'day') day = part.value;
      }
      const result = `${year}-${month}-${day}`;
      if (cacheKey) {
        if (_dateKeyResultCache.size > 20000) _dateKeyResultCache.clear();
        _dateKeyResultCache.set(cacheKey, result);
      }
      return result;
    }

    function currentMonthKey() { return dateKeyInAppTime(new Date()).slice(0, 7); }

    function addMonthsToKey(monthKey, offset) {
      const [year, month] = String(monthKey).split('-').map(Number);
      const date = new Date(Date.UTC(year, month - 1 + Number(offset || 0), 1));
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    }

    function addDaysToKey(dateKey, offset) {
      const date = new Date(`${dateKey}T12:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + Number(offset || 0));
      return date.toISOString().slice(0, 10);
    }

    function monthCalendarDays(monthKey) {
      const [year, month] = monthKey.split('-').map(Number);
      const first = new Date(Date.UTC(year, month - 1, 1));
      const last = new Date(Date.UTC(year, month, 0));
      const mondayOffset = (first.getUTCDay() + 6) % 7;
      const days = [];
      const start = new Date(Date.UTC(year, month - 1, 1 - mondayOffset));
      const count = Math.ceil((mondayOffset + last.getUTCDate()) / 7) * 7;
      for (let i = 0; i < count; i++) {
        const date = new Date(start);
        date.setUTCDate(start.getUTCDate() + i);
        days.push({ key: date.toISOString().slice(0, 10), day: date.getUTCDate(), inMonth: date.getUTCMonth() === month - 1 });
      }
      return days;
    }

    function calendarWeekStarts(monthKey) {
      const days = monthCalendarDays(monthKey).filter(day => day.inMonth);
      const starts = [];
      for (const day of days) {
        const date = new Date(`${day.key}T12:00:00.000Z`);
        const mondayOffset = (date.getUTCDay() + 6) % 7;
        const monday = addDaysToKey(day.key, -mondayOffset);
        if (!starts.includes(monday)) starts.push(monday);
      }
      return starts;
    }

    function formatMonthLabel(monthKey) {
      const [year, month] = monthKey.split('-').map(Number);
      return _monthLabelFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
    }

    function formatCalendarDay(dateKey) {
      const date = new Date(`${dateKey}T12:00:00.000Z`);
      return _calendarDayFormatter.format(date);
    }

    function formatCompactDateWithYear(dateKey) {
      const date = new Date(`${dateKey}T12:00:00.000Z`);
      return _compactDateWithYearFormatter.format(date);
    }

    function renderCalendarLegend() {
      return `<div class="fiber-calendar-legend flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] sm:text-xs">
        <span class="inline-flex items-center gap-1.5"><span class="fiber-calendar-legend-swatch holiday" aria-hidden="true">7</span>Holiday · red date (Sunday &amp; 1st/3rd Saturday, work permitted)</span>
        <span class="inline-flex items-center gap-1.5"><span class="fiber-calendar-legend-swatch target"></span>Daily target</span>
        <span class="inline-flex items-center gap-1.5"><span class="fiber-calendar-legend-swatch delivered"></span>Delivered</span>
        <span class="inline-flex items-center gap-1.5"><span class="fiber-calendar-legend-swatch due"></span>Delivery commitment</span>
        <span class="inline-flex items-center gap-1.5"><span class="fiber-calendar-legend-swatch planned"></span>Planned job</span>
      </div>`;
    }

    let _deliveryEventsCache = null;
    function getJobDeliveryEvents() {
      const logs = state.activityLogs || [];
      const jobs = state.jobs || [];
      const timeZone = state.appTimeZone || 'Asia/Kolkata';
      const lastLog = logs.length ? logs[logs.length - 1] : null;
      let statusSig = '';
      for (let i = 0; i < jobs.length; i++) {
        const j = jobs[i];
        statusSig += `${j.id}:${j.status === 'Delivered' ? '1' : '0'}:${j.dueDate || ''}|`;
      }
      if (
        _deliveryEventsCache
        && _deliveryEventsCache.logsLen === logs.length
        && _deliveryEventsCache.lastLogId === (lastLog?.id || '')
        && _deliveryEventsCache.lastLogTs === (lastLog?.timestamp || '')
        && _deliveryEventsCache.timeZone === timeZone
        && _deliveryEventsCache.statusSig === statusSig
        && _deliveryEventsCache.logsRef === logs
        && _deliveryEventsCache.jobsRef === jobs
      ) {
        return _deliveryEventsCache.events;
      }
      const jobsByProject = new Map(jobs.map(job => [String(job.projectNumber).trim().toLocaleLowerCase(), job]));
      const currentDeliveredLogs = window.FiberOpsCalendarUtils?.currentDeliveredJobLogs(logs, jobs) || [];
      const events = currentDeliveredLogs.map(log => {
        const job = jobsByProject.get(String(log.projectNumber || '').trim().toLocaleLowerCase()) || null;
        const dueMatch = String(log.note || '').match(/Due date at delivery:\s*(\d{4}-\d{2}-\d{2}|Unscheduled)/i);
        const deliveryDate = dateKeyInAppTime(log.timestamp);
        const dueDate = dueMatch ? (dueMatch[1] === 'Unscheduled' ? '' : dueMatch[1]) : (job?.dueDate || '');
        return { id: log.id, projectNumber: log.projectNumber || '', timestamp: log.timestamp, deliveryDate, dueDate, employee: log.userName || '', jobId: job?.id || null, job, onTime: Boolean(dueDate && deliveryDate && deliveryDate <= dueDate), overdue: Boolean(dueDate && deliveryDate && deliveryDate > dueDate), unscheduled: !dueDate };
      }).filter(event => event.deliveryDate && event.job?.status === 'Delivered')
        .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || String(a.projectNumber).localeCompare(String(b.projectNumber)));
      _deliveryEventsCache = {
        logsRef: logs,
        jobsRef: jobs,
        logsLen: logs.length,
        lastLogId: lastLog?.id || '',
        lastLogTs: lastLog?.timestamp || '',
        timeZone,
        statusSig,
        events
      };
      return events;
    }

    function getForecastPlan(monthKey) {
      const found = (state.forecastPlans || []).find(plan => plan.month === monthKey);
      if (found) return JSON.parse(JSON.stringify(found));
      return { month: monthKey, monthlyTarget: 0, weeklyTargets: calendarWeekStarts(monthKey).map(weekStart => ({ weekStart, targetCount: 0 })), plannedJobs: [] };
    }

    function getMonthEvents(monthKey) {
      return getJobDeliveryEvents().filter(event => event.deliveryDate.slice(0, 7) === monthKey);
    }

    function getMonthDueJobs(monthKey) {
      // Exclude Delivered jobs so completed deliveries stop appearing as pending due items.
      return state.jobs.filter(job => job.status !== 'Delivered' && /^\d{4}-\d{2}-\d{2}$/.test(job.dueDate || '') && job.dueDate.slice(0, 7) === monthKey);
    }

    // Backward-compatible alias for older callers while all calendar views use commitments.
    function getMonthOngoingDueJobs(monthKey) { return getMonthDueJobs(monthKey); }

    function renderCalendarMonthGrid(monthKey, mode, plan = null, compact = false) {
      const days = monthCalendarDays(monthKey);
      const todayKey = dateKeyInAppTime(new Date());
      const deliveries = getMonthEvents(monthKey);
      const dueJobs = getMonthOngoingDueJobs(monthKey);
      const plannedJobs = plan?.plannedJobs || [];
      const dailyTargets = mode === 'planned' && plan && window.FiberOpsCalendarUtils
        ? window.FiberOpsCalendarUtils.splitWeeklyTargetByDay(monthKey, plan.weeklyTargets || [])
        : {};
      const headings = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const cellHeight = compact ? 'min-h-[42px] sm:min-h-[50px]' : 'min-h-[76px] sm:min-h-[104px]';
      const cellPadding = compact ? 'p-1' : 'p-1.5 sm:p-2';
      return `
        <div class="fiber-calendar-scroll custom-scroll">
        <div class="fiber-calendar-grid grid grid-cols-7 gap-1 ${compact ? 'fiber-calendar-compact' : ''}">
          ${headings.map((label, index) => `<div class="text-center text-[9px] sm:text-[10px] font-bold uppercase tracking-wide py-1 ${index === 6 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}">${label}</div>`).join('')}
          ${days.map(day => {
            const dayDeliveries = ['delivered', 'ongoing', 'count'].includes(mode) ? deliveries.filter(event => event.deliveryDate === day.key) : [];
            const dayDue = ['delivered', 'ongoing', 'count', 'planned'].includes(mode) ? dueJobs.filter(job => job.dueDate === day.key) : [];
            const dayPlanned = mode === 'planned' ? plannedJobs.filter(job => job.plannedDate === day.key) : [];
            const count = dayDeliveries.length + dayDue.length + dayPlanned.length;
            const dim = !day.inMonth ? ' fiber-calendar-outside' : '';
            const today = day.key === todayKey ? ' fiber-calendar-today' : '';
            const holidayLabel = window.FiberOpsCalendarUtils?.calendarHolidayLabel(day.key) || '';
            const holiday = holidayLabel ? ' fiber-calendar-holiday' : '';
            const dailyTarget = Number(dailyTargets[day.key] || 0);
            const eventLimit = compact ? 1 : 2;
            const eventLabels = mode === 'count' || mode === 'planned'
              ? [
                  dayDue.length ? `<span class="fiber-calendar-event fiber-calendar-due">Due ${dayDue.length}</span>` : '',
                  dayDeliveries.length ? `<span class="fiber-calendar-event fiber-calendar-delivered">Delivered ${dayDeliveries.length}</span>` : '',
                  dayPlanned.length ? `<span class="fiber-calendar-event fiber-calendar-planned">Planned ${dayPlanned.length}</span>` : ''
                ].join('')
              : [
                  ...dayDeliveries.slice(0, eventLimit).map(event => `<span class="fiber-calendar-event fiber-calendar-delivered">${esc(event.projectNumber)}</span>`),
                  ...dayDue.slice(0, eventLimit).map(job => `<span class="fiber-calendar-event fiber-calendar-due">Due: ${esc(job.projectNumber)}</span>`),
                  ...dayPlanned.slice(0, eventLimit).map(job => `<span class="fiber-calendar-event fiber-calendar-planned">${esc(job.title)}</span>`)
                ].join('');
            const moreCount = Math.max(0, dayDeliveries.length - eventLimit) + Math.max(0, dayDue.length - eventLimit) + Math.max(0, dayPlanned.length - eventLimit);
            const dateLabel = `${formatCalendarDay(day.key)}${holidayLabel ? ` · ${holidayLabel} (work permitted)` : ''}`;
            return `<button type="button" data-calendar-day="${day.key}" data-calendar-mode="${mode}" title="${esc(dateLabel)}" aria-label="${esc(dateLabel)}" class="fiber-calendar-day ${cellHeight} ${cellPadding} min-w-0 text-left rounded-lg border transition ${holiday}${dim}${today}">
              <div class="flex items-center justify-between gap-1"><span class="fiber-calendar-day-number text-xs font-bold">${day.day}</span>${count ? `<span class="fiber-calendar-count">${count}</span>` : ''}</div>
              ${dailyTarget > 0 ? `<div class="fiber-calendar-day-target" title="Daily allocation from weekly target">${compact ? 'Tgt' : 'Target'} ${dailyTarget}</div>` : ''}
              <div class="fiber-calendar-events mt-1 space-y-0.5 text-[8px] sm:text-[9px] leading-tight">${eventLabels}</div>
              ${moreCount ? `<span class="fiber-calendar-more">+${moreCount} more</span>` : ''}
            </button>`;
          }).join('')}
        </div>
        </div>`;
    }

    function openCalendarDayModal(dateKey, mode) {
      const deliveries = getMonthEvents(dateKey.slice(0, 7)).filter(event => event.deliveryDate === dateKey);
      const dueJobs = ['ongoing', 'delivered', 'count', 'planned'].includes(mode) ? getMonthDueJobs(dateKey.slice(0, 7)).filter(job => job.dueDate === dateKey) : [];
      if (mode === 'count' || mode === 'planned') {
        const plannedCount = getForecastPlan(dateKey.slice(0, 7)).plannedJobs.filter(job => job.plannedDate === dateKey).length;
        openModal(`<div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-md w-full p-5"><div class="flex items-center justify-between mb-4"><div><p class="text-xs font-bold uppercase tracking-wide text-blue-600">Monthly planning counts</p><h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">${esc(formatCalendarDay(dateKey))}</h3></div><button id="close-modal-btn" class="text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button></div><div class="grid grid-cols-3 gap-2 text-center"><div class="rounded-xl bg-amber-50 dark:bg-amber-950/30 p-3"><p class="text-xs text-amber-700 dark:text-amber-300">Due</p><p class="text-2xl font-bold">${dueJobs.length}</p></div><div class="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-3"><p class="text-xs text-emerald-700 dark:text-emerald-300">Delivered</p><p class="text-2xl font-bold">${deliveries.length}</p></div><div class="rounded-xl bg-blue-50 dark:bg-blue-950/30 p-3"><p class="text-xs text-blue-700 dark:text-blue-300">Planned</p><p class="text-2xl font-bold">${plannedCount}</p></div></div></div>`);
        document.getElementById('close-modal-btn')?.addEventListener('click', closeModal);
        return;
      }
      const plan = getForecastPlan(dateKey.slice(0, 7));
      const planned = mode === 'planned' ? plan.plannedJobs.filter(job => job.plannedDate === dateKey) : [];
      const rows = [
        ...deliveries.map(event => ({ type: 'Delivered', project: event.projectNumber, label: event.overdue ? 'Delivered overdue' : event.onTime ? 'Delivered on time' : 'Delivered · due date unavailable', jobId: event.jobId })),
        ...dueJobs.map(job => ({ type: 'Due', project: job.projectNumber, label: `Due commitment · ${job.status || 'Active'}`, jobId: job.id })),
        ...planned.map(job => ({ type: 'Planned', project: job.projectNumber || 'Not linked', label: job.title, jobId: null }))
      ];
      openModal(`<div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-2xl w-full p-5 sm:p-6"><div class="flex items-center justify-between gap-3 mb-4"><div><p class="text-xs font-bold uppercase tracking-wide text-blue-600">Calendar details</p><h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">${esc(formatCalendarDay(dateKey))}</h3></div><button id="close-modal-btn" class="text-slate-400 hover:text-slate-700"><i data-lucide="x" class="w-5 h-5"></i></button></div>${rows.length ? `<div class="space-y-2 max-h-[60vh] overflow-y-auto">${rows.map(row => `<div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"><div class="min-w-0"><p class="text-sm font-bold text-slate-900 dark:text-slate-100">${esc(row.project)}</p><p class="text-xs text-slate-500 dark:text-slate-400">${esc(row.label)}</p></div>${row.jobId ? `<button type="button" data-calendar-open-job="${esc(row.jobId)}" class="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Open Job</button>` : ''}</div>`).join('')}</div>` : '<p class="text-sm text-slate-500 py-8 text-center">No matching delivery, due-date or planned-job records for this date.</p>'}</div>`);
      document.getElementById('close-modal-btn')?.addEventListener('click', closeModal);
      document.querySelectorAll('#modal-root [data-calendar-open-job]').forEach(button => button.addEventListener('click', () => { closeModal(); openMonitoringJob(button.dataset.calendarOpenJob); }));
    }

    function renderCalendarTab() {
      const monthKey = validMonthKey(state.calendarMonthKey) ? state.calendarMonthKey : currentMonthKey();
      const deliveries = getMonthEvents(monthKey);
      const onTime = deliveries.filter(event => event.onTime).length;
      const overdue = deliveries.filter(event => event.overdue).length;
      const unscheduled = deliveries.filter(event => event.unscheduled).length;
      const riskJobs = state.jobs.filter(job => ['Overdue','High','Medium'].includes(riskForJob(job)));
      return `<section class="space-y-5 min-w-0">
        <div class="flex flex-wrap items-end justify-between gap-3"><div><p class="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-600 dark:text-emerald-400">Delivery operations</p><h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100">Delivery Calendar</h2><p class="text-sm font-semibold text-blue-700 dark:text-blue-300">${esc(formatMonthLabel(monthKey))}</p><p class="text-sm text-slate-500 dark:text-slate-400">Open due commitments and completed delivery history. Weeks run Monday through Sunday.</p></div><div class="flex items-center gap-2"><button data-calendar-nav="-1" class="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-medium">Previous</button><button data-calendar-nav="0" class="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-medium">Today</button><button data-calendar-nav="1" class="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-medium">Next</button></div></div>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3"><div class="fiber-data-panel bg-white border border-slate-200 rounded-xl p-4"><p class="text-xs text-slate-500 dark:text-slate-400">Delivered jobs</p><p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">${deliveries.length}</p></div><div class="fiber-data-panel bg-white border border-slate-200 rounded-xl p-4"><p class="text-xs text-slate-500 dark:text-slate-400">On time</p><p class="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">${onTime}</p></div><div class="fiber-data-panel bg-white border border-slate-200 rounded-xl p-4"><p class="text-xs text-slate-500 dark:text-slate-400">Overdue</p><p class="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">${overdue}</p></div><div class="fiber-data-panel bg-white border border-slate-200 rounded-xl p-4"><p class="text-xs text-slate-500 dark:text-slate-400">No due date at delivery</p><p class="text-2xl font-bold text-slate-700 dark:text-slate-200 mt-1">${unscheduled}</p></div></div>
        ${riskJobs.length ? `<section class="fiber-data-panel bg-white border border-slate-200 rounded-2xl p-4 space-y-3"><div><h3 class="font-bold text-slate-900 dark:text-slate-100">Overdue & Delivery Risk</h3><p class="text-xs text-slate-500 dark:text-slate-400">Open jobs past due or approaching their deadlines with incomplete work.</p></div><div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">${riskJobs.map(job=>`<div class="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-2"><div class="min-w-0"><p class="text-xs font-bold text-slate-900 dark:text-slate-100">${esc(job.projectNumber)}</p><p class="text-[11px] text-slate-500 dark:text-slate-400">${esc(job.cityName)}, ${esc(job.state)} · Due ${esc(job.dueDate)}</p></div><span class="shrink-0 text-[10px] font-bold px-2 py-1 rounded-full ${riskForJob(job)==='Overdue'?'bg-rose-100 text-rose-700':riskForJob(job)==='High'?'bg-orange-100 text-orange-700':'bg-amber-100 text-amber-700'}">${riskForJob(job)==='Overdue'?'Overdue':`${riskForJob(job)} Risk`}</span><button type="button" data-calendar-open-job="${esc(job.id)}" class="shrink-0 text-xs text-blue-700 dark:text-blue-300 font-semibold">Open</button></div>`).join('')}</div></section>` : ''}${renderCalendarLegend()}<section class="fiber-data-panel bg-white border border-slate-200 rounded-2xl p-3 sm:p-5"><div class="flex items-center justify-between gap-3 mb-4"><h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">${esc(formatMonthLabel(monthKey))}</h3><span class="text-xs text-slate-500 dark:text-slate-400">${deliveries.length} deliveries</span></div>${renderCalendarMonthGrid(monthKey, 'delivered')}</section>
        <section class="fiber-data-panel bg-white border border-slate-200 rounded-2xl overflow-hidden"><div class="px-4 py-3 border-b border-slate-200 dark:border-slate-700"><h3 class="font-bold text-slate-900 dark:text-slate-100">Delivery records</h3><p class="text-xs text-slate-500 dark:text-slate-400">Only jobs currently marked Delivered appear here. If a job is reopened or moved to another status, it is removed from live delivery totals; its previous status transitions remain available in Activity Logs. Task completion and job status Completed do not count as delivery.</p></div><div class="overflow-x-auto"><table class="fiber-mobile-cards w-full min-w-[700px] text-xs text-slate-700 dark:text-slate-200"><thead class="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase"><tr><th class="p-3 text-left">Delivered</th><th class="p-3 text-left">Project #</th><th class="p-3 text-left">Due date at delivery</th><th class="p-3 text-left">Performance</th><th class="p-3 text-left">Submitted by</th><th class="p-3 text-left">Open</th></tr></thead><tbody class="bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">${deliveries.map(event => `<tr class="hover:bg-slate-50 dark:hover:bg-slate-800/60"><td data-label="Delivered" data-mobile-span="full" class="p-3">${esc(formatDT(event.timestamp))}</td><td data-label="Project #" class="p-3 font-semibold text-slate-900 dark:text-slate-100">${esc(event.projectNumber)}</td><td data-label="Due Date" class="p-3">${esc(event.dueDate || 'Unscheduled')}</td><td data-label="Performance" class="p-3"><span class="px-2 py-1 rounded-full ${event.overdue ? 'bg-rose-100 text-rose-700' : event.onTime ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}">${event.overdue ? 'Overdue' : event.onTime ? 'On time' : 'Unscheduled'}</span></td><td data-label="Submitted by" class="p-3">${esc(event.employee)}</td><td data-label="Actions" data-mobile-span="full" class="p-3">${event.jobId ? `<button data-calendar-open-job="${esc(event.jobId)}" class="text-blue-700 dark:text-blue-300 font-semibold">Open</button>` : 'Historical job'}</td></tr>`).join('') || '<tr><td colspan="6" class="p-8 text-center text-slate-500 dark:text-slate-400">No jobs were delivered in this month.</td></tr>'}</tbody></table></div></section>
      </section>`;
    }

    function canManageForecasts() { return ['Admin', 'Moderator'].includes(getCurrentUser()?.role); }

    async function saveForecastPlan(monthKey, updater) {
      if (!canManageForecasts()) { showToast('Only Admin or Moderator can edit forecasts.', 'error'); return false; }
      const previous = getForecastPlan(monthKey);
      const next = JSON.parse(JSON.stringify(previous));
      updater(next);
      next.updatedAt = new Date().toISOString();
      next.updatedBy = getCurrentUser()?.name || '';
      const plans = (state.forecastPlans || []).filter(plan => plan.month !== monthKey);
      plans.push(next);
      state.forecastPlans = plans.sort((a, b) => a.month.localeCompare(b.month));
      const saved = await saveState();
      if (saved) {
        render();
        showToast(`Forecast for ${formatMonthLabel(monthKey)} saved.`);
      }
      return saved;
    }

    function openPlannedJobModal(monthKey, plannedJobId = '') {
      if (!canManageForecasts()) return;
      const plan = getForecastPlan(monthKey);
      const existing = plan.plannedJobs.find(job => job.id === plannedJobId) || null;
      const initialDate = existing?.plannedDate || `${monthKey}-01`;
      openModal(`<div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-xl w-full p-5 sm:p-6"><div class="flex items-center justify-between mb-4"><div><p class="text-xs font-bold uppercase tracking-wide text-blue-600">${existing ? 'Edit' : 'Add'} planned job</p><h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">${esc(formatMonthLabel(monthKey))}</h3></div><button id="close-modal-btn" class="text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button></div><form id="planned-job-form" class="space-y-3"><div><label class="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">Planned job / work package *</label><input name="title" required maxlength="160" value="${esc(existing?.title || '')}" class="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" placeholder="Project / work package name" /></div><div><label class="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">Project number (optional)</label><input name="projectNumber" maxlength="100" value="${esc(existing?.projectNumber || '')}" class="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" placeholder="Project number if known" /></div><div><label class="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">Planned delivery date *</label><input name="plannedDate" type="date" required min="${monthKey}-01" max="${monthKey}-${String(new Date(Date.UTC(Number(monthKey.slice(0,4)), Number(monthKey.slice(5,7)), 0)).getUTCDate()).padStart(2,'0')}" value="${initialDate}" class="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" /></div><div><label class="block text-xs font-semibold mb-1 text-slate-600 dark:text-slate-300">Planning notes</label><textarea name="notes" maxlength="2000" rows="3" class="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm">${esc(existing?.notes || '')}</textarea></div><div class="flex justify-end gap-2 pt-2"><button type="button" id="cancel-planned-job" class="px-4 py-2 rounded-lg border text-sm">Cancel</button><button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Save Planned Job</button></div></form></div>`);
      document.getElementById('close-modal-btn')?.addEventListener('click', closeModal);
      document.getElementById('cancel-planned-job')?.addEventListener('click', closeModal);
      document.getElementById('planned-job-form')?.addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const plannedDate = String(data.get('plannedDate') || '');
        if (plannedDate.slice(0, 7) !== monthKey) return showToast('Planned delivery date must fall within the forecast month.', 'error');
        const item = { id: existing?.id || `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: String(data.get('title') || '').trim(), projectNumber: String(data.get('projectNumber') || '').trim(), plannedDate, notes: String(data.get('notes') || '').trim() };
        if (!item.title) return showToast('Enter a planned job name.', 'error');
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        const saved = await saveForecastPlan(monthKey, target => {
          const index = target.plannedJobs.findIndex(job => job.id === item.id);
          if (index >= 0) target.plannedJobs[index] = item;
          else target.plannedJobs.push(item);
        });
        if (saved) closeModal(); else if (button.isConnected) button.disabled = false;
      });
    }

    function renderForecastProgressBar({ monthKey, delivered, target, showPace = false, manager = false }) {
      const safeDelivered = Math.max(0, Number(delivered || 0));
      const safeTarget = Math.max(0, Number(target || 0));
      if (!safeTarget) {
        return `
          <div class="fiber-forecast-progress-card rounded-xl border border-dashed border-slate-300 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="text-xs font-semibold text-slate-700">No target set for ${esc(formatMonthLabel(monthKey))}</p>
              <p class="text-xs text-slate-500 mt-0.5 tabular-nums">${safeDelivered} delivered so far · set a monthly target to track pace and progress.</p>
            </div>
            ${manager ? `<button type="button" data-focus-forecast-target="${esc(monthKey)}" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0">Set target</button>` : ''}
          </div>
        `;
      }
      const pct = Math.round((safeDelivered / safeTarget) * 100);
      const fillWidth = Math.min(100, Math.max(0, pct));
      const delta = safeDelivered - safeTarget;
      const statusText = delta >= 0 ? `${delta === 0 ? 'Target met' : `${delta} ahead of target`}` : `${Math.abs(delta)} remaining`;
      let pacePct = null;
      let paceLabel = '';
      if (showPace) {
        const now = new Date();
        const year = Number(monthKey.slice(0, 4));
        const monthIndex = Number(monthKey.slice(5, 7)) - 1;
        const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
        if (daysInMonth > 0) {
          const day = Math.min(daysInMonth, Math.max(1, now.getDate()));
          pacePct = Math.round((day / daysInMonth) * 100);
          const expectedByToday = Math.round((safeTarget * day) / daysInMonth);
          paceLabel = `Expected pace today: ${expectedByToday} (${pacePct}%)`;
        }
      }
      const barTone = pct >= 100 ? 'is-complete' : (pacePct !== null && pct + 10 < pacePct ? 'is-behind' : 'is-on-track');
      return `
        <div class="fiber-forecast-progress-card rounded-xl border border-slate-200 p-3.5 space-y-2">
          <div class="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span class="font-semibold text-slate-800 tabular-nums">${safeDelivered} delivered · ${safeTarget} planned (${pct}%)</span>
            <span class="font-semibold tabular-nums ${delta >= 0 ? 'text-emerald-700' : 'text-amber-700'}">${esc(statusText)}</span>
          </div>
          <div class="fiber-forecast-bar-track relative h-2.5 rounded-full overflow-hidden" role="progressbar" aria-valuenow="${fillWidth}" aria-valuemin="0" aria-valuemax="100" aria-label="Monthly delivery target progress">
            <div class="fiber-forecast-bar-fill ${barTone} h-full rounded-full" style="width:${fillWidth}%"></div>
            ${pacePct !== null ? `<span class="fiber-forecast-pace-marker" style="left:${pacePct}%" title="${esc(paceLabel)}"></span>` : ''}
          </div>
          ${paceLabel ? `<p class="text-[11px] text-slate-500 tabular-nums">${esc(paceLabel)}</p>` : ''}
        </div>
      `;
    }

    function renderForecastTab() {
      const current = currentMonthKey();
      const previous = addMonthsToKey(current, -1);
      const upcoming = addMonthsToKey(current, 1);
      const currentPlan = getForecastPlan(current);
      const plan = getForecastPlan(upcoming);
      const weekStarts = calendarWeekStarts(upcoming);
      const weeklyTargets = new Map(plan.weeklyTargets.map(item => [item.weekStart, item.targetCount]));
      const weeklyTotal = weekStarts.reduce((sum, weekStart) => sum + Number(weeklyTargets.get(weekStart) || 0), 0);
      const manager = canManageForecasts();
      const deliveredPrevious = getMonthEvents(previous).length;
      const duePrevious = getMonthDueJobs(previous).length;
      const dueCurrent = getMonthDueJobs(current).length;
      const deliveredCurrent = getMonthEvents(current).length;
      const dueUpcoming = getMonthDueJobs(upcoming).length;
      const plannedCount = Number(plan.monthlyTarget || 0);
      const currentTargetCount = Number(currentPlan.monthlyTarget || 0);
      const weeklyDelta = weeklyTotal - plannedCount;
      return `<section class="fiber-forecast-page space-y-5 min-w-0"><div class="fiber-forecast-heading"><p class="text-[10px] font-bold uppercase tracking-[.18em] text-blue-600 dark:text-blue-400">Production planning</p><h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100">Forecast & Planning</h2><p class="text-sm text-slate-500 dark:text-slate-400">Monthly job volumes, delivery pace, and numeric targets. Job names are intentionally hidden in this view.</p></div>
        <section class="fiber-data-panel fiber-forecast-panel fiber-forecast-previous bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3"><div class="flex items-center justify-between gap-3"><div><p class="text-xs font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Previous month · historical</p><h3 class="text-xl font-bold text-slate-900 dark:text-slate-100">${esc(formatMonthLabel(previous))}</h3><p class="text-xs text-slate-500 dark:text-slate-400">Monthly totals only</p></div><span class="text-xs font-semibold text-emerald-700">Historical</span></div><div class="grid grid-cols-2 gap-3"><div class="fiber-forecast-metric rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900 p-4"><p class="text-xs text-emerald-700 dark:text-emerald-300">Delivered jobs</p><p class="text-3xl font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">${deliveredPrevious}</p></div><div class="fiber-forecast-metric rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900 p-4"><p class="text-xs text-amber-700 dark:text-amber-300">Jobs with due commitments</p><p class="text-3xl font-bold text-amber-900 dark:text-amber-100 tabular-nums">${duePrevious}</p></div></div>${renderCalendarMonthGrid(previous, 'count', null, true)}<p class="text-xs text-slate-500 dark:text-slate-400">Daily cells show counts only; no job names are displayed.</p></section>
        <section class="fiber-data-panel fiber-forecast-panel fiber-forecast-current bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3"><div class="flex flex-wrap items-center justify-between gap-3"><div><p class="text-xs font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">This month · live workload</p><h3 class="text-xl font-bold text-slate-900 dark:text-slate-100">${esc(formatMonthLabel(current))}</h3><p class="text-xs text-slate-500 dark:text-slate-400">Live delivery pace against your monthly target</p></div>${manager ? `<label class="flex items-center gap-2 text-xs text-slate-600"><span class="whitespace-nowrap">Monthly target</span><input data-forecast-monthly-target="${current}" type="number" min="0" max="50000" value="${currentTargetCount}" aria-label="Current month delivery target" class="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold tabular-nums text-right" /></label>` : `<span class="text-xs font-semibold text-amber-700">Current month</span>`}</div><div class="grid grid-cols-2 gap-3"><div class="fiber-forecast-metric rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900 p-4"><p class="text-xs text-amber-700 dark:text-amber-300">Jobs with due commitments</p><p class="text-3xl font-bold text-amber-900 dark:text-amber-100 tabular-nums">${dueCurrent}</p></div><div class="fiber-forecast-metric rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900 p-4"><p class="text-xs text-emerald-700 dark:text-emerald-300">Delivered jobs</p><p class="text-3xl font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">${deliveredCurrent}</p></div></div>${renderForecastProgressBar({ monthKey: current, delivered: deliveredCurrent, target: currentTargetCount, showPace: true, manager })}${renderCalendarMonthGrid(current, 'count', null, true)}<p class="text-xs text-slate-500 dark:text-slate-400">Daily cells show the number of due commitments and deliveries only.</p></section>
        <section class="fiber-data-panel fiber-forecast-panel fiber-forecast-upcoming bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3"><div class="flex flex-wrap items-center justify-between gap-3"><div><p class="text-xs font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400">Upcoming month · forecast</p><h3 class="text-xl font-bold text-slate-900 dark:text-slate-100">${esc(formatMonthLabel(upcoming))}</h3><p class="text-xs text-slate-500 dark:text-slate-400">Job volume and weekly numeric targets</p></div><span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">${dueUpcoming} jobs currently due this month</span></div>
          <div class="fiber-forecast-metrics grid grid-cols-2 xl:grid-cols-3 gap-3"><div class="fiber-forecast-metric rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 p-3"><p class="text-xs text-blue-700 dark:text-blue-300">Monthly job target</p><p class="text-3xl font-bold text-blue-900 dark:text-blue-100 tabular-nums">${plannedCount}</p></div><div class="fiber-forecast-metric rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3"><p class="text-xs text-slate-600 dark:text-slate-300">Weekly targets total</p><p class="text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">${weeklyTotal}</p></div><div class="fiber-forecast-metric rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 p-3"><p class="text-xs text-emerald-700 dark:text-emerald-300">Jobs with due commitments</p><p class="text-3xl font-bold text-emerald-900 dark:text-emerald-100 tabular-nums">${dueUpcoming}</p></div></div>
          <div class="grid grid-cols-1 xl:grid-cols-12 gap-5"><div class="xl:col-span-8 space-y-3"><h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">Monthly count calendar</h4>${renderCalendarMonthGrid(upcoming, 'planned', plan, true)}<p class="text-xs text-slate-500 dark:text-slate-400">Calendar cells show numeric planned allocations only. No individual job names are shown.</p></div><div class="xl:col-span-4 space-y-3"><div class="fiber-forecast-side-card rounded-xl border border-slate-200 dark:border-slate-700 p-3"><h4 class="font-bold text-sm text-slate-900 dark:text-slate-100">Monthly job target</h4>${manager ? `<label class="block text-xs text-slate-500 dark:text-slate-400 mt-2 mb-1">Total jobs planned</label><input data-forecast-monthly-target="${upcoming}" type="number" min="0" max="50000" value="${plan.monthlyTarget}" class="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm font-semibold tabular-nums" />` : `<p class="text-3xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-nums">${plan.monthlyTarget}</p>`}</div><div class="fiber-forecast-side-card rounded-xl border border-slate-200 dark:border-slate-700 p-3"><h4 class="font-bold text-sm text-slate-900 dark:text-slate-100 mb-2">Weekly job targets</h4><div class="space-y-3">${weekStarts.map((weekStart, index) => { const end = addDaysToKey(weekStart, 6); const count = weeklyTargets.get(weekStart) || 0; return `<div class="border-t border-slate-200/80 dark:border-slate-800 pt-2 flex items-center justify-between gap-2"><div><p class="text-xs font-semibold text-slate-800 dark:text-slate-200">Week ${index + 1}</p><p class="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">${weekStart.slice(5)} – ${end.slice(5)}</p></div>${manager ? `<input data-forecast-week-target="${weekStart}" data-forecast-month="${upcoming}" type="number" min="0" max="10000" value="${count}" aria-label="Week ${index + 1} target" class="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2 py-1.5 text-sm text-right tabular-nums" />` : `<strong class="text-lg text-slate-900 dark:text-slate-100 tabular-nums">${count}</strong>`}</div>`; }).join('')}</div></div></div></div>
          ${weeklyTotal > 0 && plannedCount > 0 && weeklyDelta !== 0 ? `<div class="rounded-xl border ${weeklyDelta > 0 ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'} px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold"><span>${weeklyDelta > 0 ? `Weekly targets exceed the monthly target by ${weeklyDelta}.` : `Weekly targets are ${Math.abs(weeklyDelta)} below the monthly target.`}</span>${manager ? `<button type="button" data-match-forecast-target="${upcoming}" data-match-forecast-value="${weeklyTotal}" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 text-xs font-semibold whitespace-nowrap">Match monthly target (${weeklyTotal})</button>` : ''}</div>` : ''}
          <p class="text-[10px] text-slate-500 dark:text-slate-400">${plan.updatedAt ? `Last updated by ${esc(plan.updatedBy || 'Manager')} · ${esc(formatDT(plan.updatedAt))}` : 'Forecast not saved yet.'}</p>
        </section></section>`;
    }

    function renderProfileTab() {
      const u = getCurrentUser();
      const mine = state.jobs.flatMap(job => (job.tasks || []).filter(task => task.assignedTo === u.id).map(task => ({ job, task })));
      const done = mine.filter(item => item.task.status === 'Completed').length;
      const openPunch = getOpenPunch(u.id);
      return `
        <section class="max-w-5xl mx-auto space-y-5">
          <div class="fiber-profile-panel bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div class="fiber-profile-hero-banner h-32 sm:h-40 bg-gradient-to-r from-blue-800 via-blue-600 to-cyan-500"></div>
            <div class="px-5 sm:px-8 pb-7 -mt-12 relative">
              <div class="w-24 h-24 rounded-2xl bg-white border-4 border-white text-3xl font-black flex items-center justify-center shadow-xl overflow-hidden">${avatarMarkup(u, 'w-full h-full text-5xl')}</div>
              <div class="mt-4 flex flex-wrap items-start justify-between gap-3"><div><h2 class="text-2xl font-bold text-slate-900">${esc(u.name)}</h2><p class="text-sm text-slate-500 mt-1">${esc(u.employeeId)} · ${esc(u.role)}</p></div><span class="px-3 py-1.5 rounded-full text-xs font-bold ${openPunch ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}">${openPunch ? 'Currently punched in' : 'Not punched in'}</span></div>
              <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
                <div class="rounded-xl bg-slate-50 p-4"><p class="text-xs text-slate-500">Assigned tasks</p><p data-profile-assigned-count class="text-2xl font-bold text-slate-900 mt-1">${mine.length}</p></div>
                <div class="rounded-xl bg-slate-50 p-4"><p class="text-xs text-slate-500">Completed</p><p data-profile-completed-count class="text-2xl font-bold text-emerald-600 mt-1">${done}</p></div>
                <div class="rounded-xl bg-slate-50 p-4"><p class="text-xs text-slate-500">Completion</p><p data-profile-completion-pct class="text-2xl font-bold text-slate-900 mt-1">${mine.length ? Math.round(done / mine.length * 100) : 0}%</p></div>
                <div class="rounded-xl bg-slate-50 p-4"><p class="text-xs text-slate-500">Shift</p><p class="text-lg font-bold text-slate-900 mt-2">${esc(u.shift || 'Not set')}</p></div>
              </div>
              <div class="flex flex-wrap gap-2 mt-6"><button id="profile-avatar-action" class="px-4 py-2.5 rounded-xl border border-blue-200 text-blue-700 text-sm font-semibold"><i data-lucide="user-round" class="w-4 h-4 inline mr-1"></i>Choose Avatar</button><button id="profile-password-action" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"><i data-lucide="key-round" class="w-4 h-4 inline mr-1"></i>Change Password</button><button id="profile-todo-action" class="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold"><i data-lucide="list-checks" class="w-4 h-4 inline mr-1"></i>Open My To-Do</button></div>
            </div>
          </div>
          ${renderPersonalizationCard()}
          <div class="fiber-profile-panel bg-white border border-slate-200 rounded-2xl p-5 sm:p-6"><h3 class="font-bold text-slate-900">Account information</h3><dl class="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 text-sm"><div><dt class="text-xs text-slate-500">Employee name</dt><dd class="font-semibold mt-1">${esc(u.name)}</dd></div><div><dt class="text-xs text-slate-500">Employee ID</dt><dd class="font-semibold font-mono mt-1">${esc(u.employeeId)}</dd></div><div><dt class="text-xs text-slate-500">Account role</dt><dd class="font-semibold mt-1">${esc(u.role)}</dd></div><div><dt class="text-xs text-slate-500">Assigned shift</dt><dd class="font-semibold mt-1">${esc(u.shift || 'Not set')}</dd></div></dl></div>
          <div class="fiber-profile-panel bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="font-bold text-slate-900">Microsoft Authenticator (Passwordless Login)</h3>
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-bold ${u.msAuthEnabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}">${u.msAuthEnabled ? `CONNECTED · ${esc(u.boundDeviceLabel || 'MS-AUTH')}` : 'NOT CONNECTED'}</span>
                </div>
                <p class="text-xs text-slate-500 mt-1">Scan the QR code with Microsoft Authenticator to sign in later using QR or a 6-digit code — no Employee ID or password required.</p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button id="profile-msauth-setup" type="button" class="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"><i data-lucide="qr-code" class="w-4 h-4 inline mr-1"></i>${u.msAuthEnabled ? 'Reconnect Microsoft Auth' : 'Connect Microsoft Auth'}</button>
                ${u.msAuthEnabled ? '<button id="profile-msauth-disconnect" type="button" class="px-3 py-2 rounded-lg border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 text-xs font-semibold">Disconnect</button>' : ''}
              </div>
            </div>
          </div>
          <div class="fiber-profile-panel bg-white border border-slate-200 rounded-2xl p-5 sm:p-6"><div class="flex flex-wrap items-center justify-between gap-3"><div><h3 class="font-bold text-slate-900">Install & Device Notifications</h3><p class="text-xs text-slate-500 mt-1">Bind this phone or computer after signing in on that same device. Signing out removes its binding.</p></div><button id="profile-push-manage" type="button" class="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"><i data-lucide="smartphone" class="w-4 h-4 inline mr-1"></i>Manage Devices</button></div></div>
        </section>`;
    }

    function buildAdminUserWorkloadMap() {
      const map = new Map();
      const today = isoDaysOffset(0);
      for (const job of (state.jobs || [])) {
        for (const task of (job.tasks || [])) {
          if (!task.assignedTo || task.status === 'Completed' || task.archivedAt) continue;
          let entry = map.get(task.assignedTo);
          if (!entry) {
            entry = { activeTasks: 0, overdueTasks: 0 };
            map.set(task.assignedTo, entry);
          }
          entry.activeTasks += 1;
          const due = task.dueDate || job.dueDate || '';
          if (job.status !== 'Delivered' && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today) {
            entry.overdueTasks += 1;
          }
        }
      }
      return map;
    }

    function openCreateUserModal() {
      openModal(`
        <div class="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
          <div class="flex items-start justify-between gap-3 mb-4">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i data-lucide="user-plus" class="w-5 h-5"></i></div>
              <div class="min-w-0">
                <h3 class="text-base font-bold text-slate-900">Add New User</h3>
                <p class="text-xs text-slate-500 mt-0.5">Provision an employee account with a one-time temporary password.</p>
              </div>
            </div>
            <button type="button" id="close-create-user-modal" aria-label="Close modal" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="create-user-form" class="space-y-3.5">
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">User Name *</label>
              <input name="name" required minlength="2" maxlength="100" placeholder="e.g. Kiran Rao" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Employee ID *</label>
                <input name="employeeId" required minlength="3" maxlength="40" placeholder="e.g. EMP-106" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono uppercase" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Initials *</label>
                <input name="initials" required maxlength="4" pattern="[A-Za-z0-9]+(\\.[A-Za-z0-9]+)*" placeholder="e.g. KR or A.M" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm uppercase" />
              </div>
            </div>
            <div class="rounded-lg border border-blue-100 bg-blue-50 p-3 text-[11px] text-blue-800">FiberOps generates a unique temporary password for this employee. Share it privately; the employee must replace it at first sign-in.</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Account Type</label>
                <select name="role" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  <option value="User">User</option>
                  <option value="Moderator">Moderator</option>
                  <option value="Admin">Admin</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Location</label>
                <select name="location" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                  ${locationOptionsMarkup('', 'Select location')}
                </select>
              </div>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Assigned Shift</label>
              <select name="shift" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                ${Object.keys(SHIFTS).map(st => `<option value="${st}">${SHIFTS[st].name}</option>`).join('')}
              </select>
            </div>
            <div class="flex items-center justify-end gap-2 pt-2">
              <button type="button" id="cancel-create-user" class="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm">Add User Account</button>
            </div>
          </form>
        </div>
      `);
      document.getElementById('close-create-user-modal')?.addEventListener('click', closeModal);
      document.getElementById('cancel-create-user')?.addEventListener('click', closeModal);
      const createUserForm = document.getElementById('create-user-form');
      if (createUserForm) {
        createUserForm.onsubmit = async e => {
          e.preventDefault();
          const submitBtn = createUserForm.querySelector('button[type="submit"]');
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Creating…';
          }
          const fd = new FormData(e.target);
          const payload = {
            name: String(fd.get('name')).trim(),
            employeeId: String(fd.get('employeeId')).trim().toUpperCase(),
            initials: String(fd.get('initials')).trim().toUpperCase(),
            location: String(fd.get('location') || '').trim(),
            role: fd.get('role'),
            shift: fd.get('shift')
          };
          try {
            const data = await apiRequest('/api/users', { method: 'POST', body: JSON.stringify(payload) });
            applyServerState(data.state, true);
            openModal(`
              <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6">
                <h3 class="text-lg font-bold text-slate-900 mb-2">Account Created</h3>
                <p class="text-sm text-slate-600 mb-4">Share this one-time password privately with <strong>${esc(data.user.name)}</strong>. It will not be shown again.</p>
                <div class="rounded-lg bg-slate-100 p-3 font-mono text-sm break-all select-all">${esc(data.temporaryPassword)}</div>
                <div class="flex justify-end gap-2 mt-4"><button id="copy-temp-password" class="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold">Copy Password</button><button id="close-temp-password" class="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold">Done</button></div>
              </div>`);
            document.getElementById('copy-temp-password').onclick = () => copyText(data.temporaryPassword);
            document.getElementById('close-temp-password').onclick = () => { closeModal(); render(); };
            showToast(`Created account for ${data.user.name}`);
          } catch (error) {
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.textContent = 'Add User Account';
            }
            showToast(error.message, 'error');
          }
        };
      }
    }

    function renderAdminBulkBarMarkup(canManageUsers, canManageShifts) {
      const count = (state.selectedAdminUserIds || []).length;
      if (!count) return '';
      return `
        <div id="admin-bulk-bar" class="fiber-bulk-toolbar flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs">
          <div class="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
            <span class="px-2 py-0.5 rounded-md bg-blue-600 text-white font-bold tabular-nums">${count}</span>
            <span>selected</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${canManageShifts ? `
              <select id="admin-bulk-shift" aria-label="Bulk assign shift" class="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="">Assign Shift…</option>
                ${Object.entries(SHIFTS).map(([key, info]) => `<option value="${key}">${info.name}</option>`).join('')}
              </select>
            ` : ''}
            ${canManageUsers ? `
              <select id="admin-bulk-location" aria-label="Bulk assign location" class="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="__unchanged__">Assign Location…</option>
                ${locationOptionsMarkup('', '')}
                <option value="">Clear location</option>
              </select>
            ` : ''}
            <button type="button" id="admin-bulk-apply" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold">Apply</button>
            <button type="button" id="admin-bulk-clear" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold">Clear</button>
          </div>
        </div>
      `;
    }

    function renderAdminTab(canManageUsers, canManageShifts) {
      const currentU = getCurrentUser();
      const allUsers = usersSortedByName();
      const pendingCount = allUsers.filter(u => u.enabled === false && u.pendingApproval).length;
      const revokedCount = allUsers.filter(u => u.enabled === false && !u.pendingApproval).length;
      const activeCount = allUsers.filter(u => u.enabled !== false).length;
      const activeSubTab = canManageUsers && ['users', 'backups', 'audit'].includes(state.adminSubTab) ? state.adminSubTab : 'users';
      const searchVal = String(state.adminUserSearch || '').trim();
      const searchNeedle = searchVal.toLowerCase();
      const roleFilter = state.adminRoleFilter || 'All';
      const locationFilter = state.adminLocationFilter || 'All';
      const accessFilter = canManageUsers ? (state.adminAccessFilter || 'all') : 'all';
      const density = getTableDensity();
      const workloadMap = buildAdminUserWorkloadMap();

      const filteredUsers = allUsers.filter(usr => {
        if (searchNeedle) {
          const haystack = `${usr.name || ''} ${usr.employeeId || ''} ${usr.initials || ''} ${usr.location || ''}`.toLowerCase();
          if (!haystack.includes(searchNeedle)) return false;
        }
        if (roleFilter !== 'All' && usr.role !== roleFilter) return false;
        if (locationFilter === 'Unassigned') {
          if (String(usr.location || '').trim()) return false;
        } else if (locationFilter !== 'All' && usr.location !== locationFilter) {
          return false;
        }
        if (accessFilter === 'pending' && !(usr.enabled === false && usr.pendingApproval)) return false;
        if (accessFilter === 'revoked' && !(usr.enabled === false && !usr.pendingApproval)) return false;
        if (accessFilter === 'active' && usr.enabled === false) return false;
        return true;
      });

      const validUserIds = new Set(allUsers.map(u => u.id));
      state.selectedAdminUserIds = (state.selectedAdminUserIds || []).filter(id => validUserIds.has(id));
      const selectedSet = new Set(state.selectedAdminUserIds);
      const selectedFilteredCount = filteredUsers.filter(u => selectedSet.has(u.id)).length;
      const allFilteredSelected = filteredUsers.length > 0 && selectedFilteredCount === filteredUsers.length;
      const hasActiveFilters = Boolean(searchNeedle || roleFilter !== 'All' || locationFilter !== 'All' || accessFilter !== 'all');

      return `
        <div class="space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-bold text-slate-900">${canManageUsers ? 'Admin Panel — User Management & Shifts' : 'Moderator — Shift Assignments'}</h2>
              <p class="text-xs text-slate-500">${canManageUsers ? 'Create user accounts, manage roles, balance team workload, assign shifts, or manage workspace backups.' : 'Assign Morning, General, Evening, or Night shifts to team members.'}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              ${pendingCount ? `<button type="button" data-admin-access-filter="pending" class="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 font-bold text-amber-800 dark:text-amber-200 tabular-nums hover:bg-amber-100 transition">Pending Approval: ${pendingCount}</button>` : ''}
              <span class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-semibold text-slate-700 tabular-nums">Total Users: ${allUsers.length}</span>
              <div class="fiber-density-switch inline-flex items-center rounded-lg border border-slate-200 p-0.5 text-[11px] font-semibold" role="group" aria-label="Table row density">
                <button type="button" data-set-density="comfortable" aria-pressed="${density === 'comfortable' ? 'true' : 'false'}" class="px-2.5 py-1 rounded-md ${density === 'comfortable' ? 'is-active' : ''}">Comfortable</button>
                <button type="button" data-set-density="compact" aria-pressed="${density === 'compact' ? 'true' : 'false'}" class="px-2.5 py-1 rounded-md ${density === 'compact' ? 'is-active' : ''}">Compact</button>
              </div>
              ${canManageUsers ? `<button type="button" id="open-add-user-modal" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"><i data-lucide="user-plus" class="w-4 h-4"></i><span>Add New User</span></button>` : ''}
            </div>
          </div>

          ${canManageUsers ? `
            <div class="fiber-admin-subtabs inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1" role="tablist" aria-label="Admin sections">
              <button type="button" role="tab" aria-selected="${activeSubTab === 'users'}" data-admin-subtab="users" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${activeSubTab === 'users' ? 'is-active' : ''}">
                <i data-lucide="users" class="w-3.5 h-3.5"></i><span>Users</span><span class="opacity-75 tabular-nums">(${allUsers.length})</span>
              </button>
              <button type="button" role="tab" aria-selected="${activeSubTab === 'backups'}" data-admin-subtab="backups" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${activeSubTab === 'backups' ? 'is-active' : ''}">
                <i data-lucide="hard-drive-download" class="w-3.5 h-3.5"></i><span>Backups</span>
              </button>
              <button type="button" role="tab" aria-selected="${activeSubTab === 'audit'}" data-admin-subtab="audit" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${activeSubTab === 'audit' ? 'is-active' : ''}">
                <i data-lucide="scroll-text" class="w-3.5 h-3.5"></i><span>Audit Logs</span><span class="opacity-75 tabular-nums">(${(state.adminAuditLogs || []).length})</span>
              </button>
            </div>
          ` : ''}

          <section class="${activeSubTab === 'users' ? 'space-y-4' : 'hidden space-y-4'}" aria-label="Users and shift assignments">
            ${canManageUsers ? `
              <div class="fiber-maintenance-card ${state.maintenanceMode ? 'is-active' : ''} shadow-xs">
                <div class="space-y-1 min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <i data-lucide="${state.maintenanceMode ? 'alert-triangle' : 'shield-check'}" class="w-4 h-4 ${state.maintenanceMode ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}"></i>
                    <h3 class="text-sm font-bold text-slate-900 dark:text-slate-100">Maintenance Mode</h3>
                    <span class="px-2 py-0.5 rounded-md text-[10px] font-bold ${state.maintenanceMode ? 'bg-amber-200/80 text-amber-900 dark:bg-amber-800/60 dark:text-amber-100' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}">${state.maintenanceMode ? 'MAINTENANCE ON' : 'ONLINE'}</span>
                  </div>
                  <p class="text-xs text-slate-600 dark:text-slate-300">${state.maintenanceMode ? 'All non-Admin users are signed out and shown the full <strong>409 - Server maintenance is in the way.</strong> error page.' : 'Workspace sign-in is open to all active users. Enabling Maintenance Mode immediately signs out non-Admin users and shows the 409 Maintenance Error Page.'}</p>
                  ${state.maintenanceUpdatedAt ? `<p class="text-[11px] text-slate-500 dark:text-slate-400">Last updated by ${esc(state.maintenanceUpdatedBy || 'Admin')} · ${formatDT(state.maintenanceUpdatedAt)}</p>` : ''}
                </div>
                <button type="button" id="toggle-maintenance-btn" class="px-4 py-2 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-2 transition ${state.maintenanceMode ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-amber-500 hover:bg-amber-600 text-slate-950'}">
                  <i data-lucide="${state.maintenanceMode ? 'power' : 'wrench'}" class="w-3.5 h-3.5"></i>
                  <span>${state.maintenanceMode ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}</span>
                </button>
              </div>
            ` : ''}

            <div class="fiber-admin-user-directory lg:col-span-12 bg-white rounded-xl border border-slate-200 shadow-xs">
              <div class="px-4 sm:px-5 py-3.5 border-b border-slate-200 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="text-sm font-bold text-slate-900">User Directory &amp; Shift Assignments</h3>
                  <span class="text-[11px] text-slate-500 tabular-nums">Showing <strong>${filteredUsers.length}</strong> of <strong>${allUsers.length}</strong> user${allUsers.length === 1 ? '' : 's'}</span>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <div class="relative flex-1 min-w-[210px] max-w-sm">
                    <i data-lucide="search" class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
                    <input id="admin-user-search" type="search" autocomplete="off" spellcheck="false" value="${esc(state.adminUserSearch || '')}" placeholder="Search name, Employee ID, or initials…" class="w-full pl-8 pr-8 py-1.5 border border-slate-300 rounded-lg text-xs" />
                    ${searchVal ? `<button type="button" id="admin-user-search-clear" aria-label="Clear search" class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>` : ''}
                  </div>
                  <select id="admin-role-filter" aria-label="Filter by role" class="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                    <option value="All" ${roleFilter === 'All' ? 'selected' : ''}>All Roles</option>
                    <option value="Admin" ${roleFilter === 'Admin' ? 'selected' : ''}>Admin</option>
                    <option value="Moderator" ${roleFilter === 'Moderator' ? 'selected' : ''}>Moderator</option>
                    <option value="User" ${roleFilter === 'User' ? 'selected' : ''}>User</option>
                  </select>
                  <select id="admin-location-filter" aria-label="Filter by location" class="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                    <option value="All" ${locationFilter === 'All' ? 'selected' : ''}>All Locations</option>
                    ${OFFICE_LOCATIONS.map(loc => `<option value="${esc(loc)}" ${locationFilter === loc ? 'selected' : ''}>${esc(loc)}</option>`).join('')}
                    <option value="Unassigned" ${locationFilter === 'Unassigned' ? 'selected' : ''}>Unassigned</option>
                  </select>
                  ${hasActiveFilters ? `<button type="button" id="admin-reset-filters" class="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50">Reset filters</button>` : ''}
                </div>

                ${canManageUsers ? `
                  <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick user access filters">
                    <button type="button" data-admin-access-filter="all" class="fiber-quick-pill ${accessFilter === 'all' ? 'is-active' : ''}">All <span class="tabular-nums opacity-75">(${allUsers.length})</span></button>
                    <button type="button" data-admin-access-filter="pending" class="fiber-quick-pill ${accessFilter === 'pending' ? 'is-active is-amber' : ''}">Pending Approvals <span class="tabular-nums opacity-75">(${pendingCount})</span></button>
                    <button type="button" data-admin-access-filter="revoked" class="fiber-quick-pill ${accessFilter === 'revoked' ? 'is-active is-rose' : ''}">Revoked <span class="tabular-nums opacity-75">(${revokedCount})</span></button>
                    <button type="button" data-admin-access-filter="active" class="fiber-quick-pill ${accessFilter === 'active' ? 'is-active is-emerald' : ''}">Active <span class="tabular-nums opacity-75">(${activeCount})</span></button>
                  </div>
                ` : ''}

                <div id="admin-bulk-bar-slot">
                  ${renderAdminBulkBarMarkup(canManageUsers, canManageShifts)}
                </div>
              </div>

              <div class="fiber-admin-table-scroll max-h-[68vh] overflow-auto custom-scroll rounded-b-xl">
                <table class="fiber-admin-user-table fiber-sticky-table w-full text-left text-xs" data-no-column-tools="true" data-no-row-anim="true">
                  <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th data-no-sort="true" class="w-10 px-3 py-3 text-center">
                        <input id="admin-select-all-users" type="checkbox" aria-label="Select all visible users" ${allFilteredSelected ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer" />
                      </th>
                      <th class="px-4 py-3">User Name</th>
                      <th class="px-4 py-3">Employee ID</th>
                      <th class="px-4 py-3">Initials</th>
                      <th class="px-4 py-3">Location</th>
                      <th class="px-4 py-3">Account Role</th>
                      <th class="px-4 py-3">Shift</th>
                      <th class="px-4 py-3">Active Tasks</th>
                      ${canManageUsers ? '<th class="px-4 py-3">Device</th>' : ''}
                      ${canManageUsers ? '<th class="px-4 py-3">Login Access</th>' : ''}
                      ${canManageUsers ? '<th data-no-sort="true" class="px-4 py-3 text-right">Actions</th>' : ''}
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${filteredUsers.length === 0 ? `
                      <tr>
                        <td colspan="${canManageUsers ? 11 : 8}" class="px-4 py-10 text-center text-slate-500">
                          No users match the current search or filters.
                        </td>
                      </tr>
                    ` : filteredUsers.map(usr => {
                      const workload = workloadMap.get(usr.id) || { activeTasks: 0, overdueTasks: 0 };
                      const isSelected = selectedSet.has(usr.id);
                      return `
                        <tr class="hover:bg-slate-50 ${isSelected ? 'bg-blue-50/50 dark:bg-blue-950/25' : ''}">
                          <td data-label="Select" class="px-3 py-3 text-center">
                            <input type="checkbox" data-select-admin-user="${usr.id}" aria-label="Select ${esc(usr.name)}" ${isSelected ? 'checked' : ''} class="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer" />
                          </td>
                          <td data-label="User Name" class="px-4 py-3 font-semibold text-slate-900"><span class="inline-flex items-center gap-2">${avatarMarkup(usr, 'w-8 h-8')}<span>${esc(usr.name)} ${usr.id === currentU.id ? '<span class="text-[10px] text-blue-600 font-bold">(You)</span>' : ''}</span></span></td>
                          <td data-label="Employee ID" class="px-4 py-3 font-mono text-slate-700 font-semibold">${esc(usr.employeeId)}</td>
                          <td data-label="Initials" class="px-4 py-3"><span class="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold">${esc(usr.initials)}</span></td>
                          <td data-label="Location" class="px-4 py-3">
                            <select data-assign-location="${usr.id}" ${!canManageUsers ? 'disabled' : ''} class="px-2.5 py-1 border border-slate-300 rounded-md text-xs bg-white">
                              ${locationOptionsMarkup(usr.location || '', 'Select location')}
                            </select>
                          </td>
                          <td data-label="Account Role" class="px-4 py-3">
                            ${canManageUsers ? `
                              <select data-change-role="${usr.id}" ${usr.id === currentU.id ? 'disabled' : ''} class="px-2 py-1 border border-slate-300 rounded-md text-xs bg-white font-semibold">
                                <option value="User" ${usr.role === 'User' ? 'selected' : ''}>User</option>
                                <option value="Moderator" ${usr.role === 'Moderator' ? 'selected' : ''}>Moderator</option>
                                <option value="Admin" ${usr.role === 'Admin' ? 'selected' : ''}>Admin</option>
                              </select>
                            ` : `<span class="font-semibold">${esc(usr.role)}</span>`}
                          </td>
                          <td data-label="Shift" class="px-4 py-3">
                            <select data-assign-shift="${usr.id}" ${!canManageShifts ? 'disabled' : ''} class="px-2.5 py-1 border border-slate-300 rounded-md text-xs bg-white">
                              ${Object.keys(SHIFTS).map(st => `<option value="${st}" ${usr.shift === st ? 'selected' : ''}>${SHIFTS[st].name}</option>`).join('')}
                            </select>
                          </td>
                          <td data-label="Active Tasks" class="px-4 py-3 whitespace-nowrap tabular-nums">
                            ${workload.activeTasks > 0 ? `
                              <div class="inline-flex items-center gap-1.5">
                                <span class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">${workload.activeTasks} active</span>
                                ${workload.overdueTasks > 0 ? `<span class="text-[11px] font-semibold text-rose-600">${workload.overdueTasks} overdue</span>` : ''}
                              </div>
                            ` : '<span class="text-slate-400">0 active</span>'}
                          </td>
                          ${canManageUsers ? `<td data-label="Device" class="px-4 py-3 whitespace-nowrap">${usr.msAuthEnabled ? `<span class="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 font-mono" title="Connected to Microsoft Authenticator">MS AUTH · ${esc(usr.boundDeviceLabel || 'LINKED')}</span>` : (usr.deviceBound ? `<span class="px-2 py-1 rounded-md text-[10px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200 font-mono" title="Bound device">BOUND · ${esc(usr.boundDeviceLabel || 'LINKED')}</span>` : '<span class="px-2 py-1 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">UNBOUND</span>')}</td>` : ''}
                          ${canManageUsers ? `<td data-label="Login Access" class="px-4 py-3"><span class="px-2 py-1 rounded-md text-[10px] font-bold ${usr.enabled === false ? (usr.pendingApproval ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700') : 'bg-emerald-100 text-emerald-700'}">${usr.enabled === false ? (usr.pendingApproval ? 'PENDING APPROVAL' : 'REVOKED') : 'ACTIVE'}</span></td>` : ''}
                          ${canManageUsers ? `
                            <td data-label="Actions" class="px-4 py-3 text-right whitespace-nowrap">
                              <div class="relative inline-flex items-center justify-end gap-1.5">
                                <button type="button" data-edit-user="${usr.id}" class="px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold">Edit</button>
                                <button type="button" data-admin-menu-toggle="${usr.id}" aria-haspopup="menu" aria-expanded="false" aria-label="More actions for ${esc(usr.name)}" class="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold inline-flex items-center justify-center"><i data-lucide="more-horizontal" class="w-4 h-4"></i></button>
                              </div>
                            </td>
                          ` : ''}
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          ${canManageUsers ? `
            <section class="${activeSubTab === 'backups' ? 'space-y-5' : 'hidden space-y-5'}" aria-label="Workspace backups and data recovery">
              <section class="fiber-data-panel fiber-admin-data-panel rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
                <div><h3 class="fiber-admin-title text-base font-bold">Admin Data Management</h3><p class="fiber-admin-description text-xs mt-1">Separate, typed backups keep Project Data and User Data independent. Only Admins can download, restore or clean these records.</p></div>
                <div class="fiber-full-backup-toolbar" aria-label="Full workspace backup actions">
                  <div class="fiber-full-backup-copy"><span class="fiber-full-backup-kicker">Complete workspace</span><strong>Full Backup &amp; Recovery</strong><span>Download or restore the entire FiberOps workspace, including project and user records.</span></div>
                  <div class="fiber-full-backup-actions">
                    <button id="admin-download-backup" type="button" class="fiber-full-action fiber-full-action-primary"><i data-lucide="download" class="w-4 h-4"></i><span>Download Full Backup</span></button>
                    <button id="admin-download-safety-backup" type="button" class="fiber-full-action fiber-full-action-secondary"><i data-lucide="shield-check" class="w-4 h-4"></i><span>Download Safety Copy</span></button>
                    <button id="admin-restore-trigger" type="button" class="fiber-full-action fiber-full-action-secondary"><i data-lucide="upload" class="w-4 h-4"></i><span>Restore Full Workspace</span></button>
                    <input id="admin-restore-file" type="file" accept="application/json,.json" class="hidden" />
                  </div>
                </div>
                <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <section class="fiber-admin-typed-card fiber-admin-project-card rounded-xl p-4 space-y-3">
                    <div><h4 class="fiber-admin-card-title text-sm font-bold">Project Data</h4><p class="fiber-admin-card-description text-xs mt-1">Jobs, 48 task sets, assignments, output paths, forecast plans and project activity history. Cleaning removes jobs and forecasts but retains the live append-only audit history.</p></div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button id="download-project-data" type="button" class="px-3 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"><i data-lucide="download" class="w-3.5 h-3.5 inline mr-1"></i>Download</button>
                      <button id="restore-project-data" type="button" class="px-3 py-2.5 rounded-lg border border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40"><i data-lucide="upload" class="w-3.5 h-3.5 inline mr-1"></i>Restore</button>
                      <input id="restore-project-data-file" type="file" accept="application/json,.json" class="hidden" />
                      <button id="cleanup-project-data" type="button" class="px-3 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"><i data-lucide="trash-2" class="w-3.5 h-3.5 inline mr-1"></i>Clean</button>
                    </div>
                  </section>
                  <section class="fiber-admin-typed-card fiber-admin-user-card rounded-xl p-4 space-y-3">
                    <div><h4 class="fiber-admin-card-title text-sm font-bold">User Data</h4><p class="fiber-admin-card-description text-xs mt-1">Current employee accounts, password hashes and salts, roles, shifts and attendance history. Session tokens are never included. Restore keeps the current signed-in Admin session and clears assignments for users absent from the backup.</p></div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button id="download-user-data" type="button" class="px-3 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"><i data-lucide="download" class="w-3.5 h-3.5 inline mr-1"></i>Download</button>
                      <button id="restore-user-data" type="button" class="px-3 py-2.5 rounded-lg border border-sky-400 dark:border-sky-700 text-sky-950 dark:text-sky-200 text-xs font-bold hover:bg-sky-100 dark:hover:bg-sky-900/40"><i data-lucide="upload" class="w-3.5 h-3.5 inline mr-1"></i>Restore</button>
                      <input id="restore-user-data-file" type="file" accept="application/json,.json" class="hidden" />
                      <button id="cleanup-user-data" type="button" class="px-3 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"><i data-lucide="trash-2" class="w-3.5 h-3.5 inline mr-1"></i>Clean</button>
                    </div>
                  </section>
                </div>
                <p class="fiber-admin-footnote text-[11px]">Project and User backups are separate. Each section Restore accepts its matching typed backup or the corresponding section from a full-workspace/safety backup. Full Workspace Restore replaces all workspace records. Every restore and clean operation creates an automatic private safety copy before changing data. Treat User Data backup files as confidential because they contain password hashes and salts.</p>
              </section>
            </section>

            <section class="${activeSubTab === 'audit' ? 'space-y-5' : 'hidden space-y-5'}" aria-label="Activity maintenance and protected audit logs">
              <section class="fiber-admin-maintenance rounded-2xl border border-amber-200 bg-amber-50/60 p-5 sm:p-6 space-y-4">
                <div><h3 class="text-base font-bold text-slate-900">Activity Log Maintenance</h3><p class="text-xs text-slate-600 mt-1">Remove all activity records or retain records from a selected date onward. A protected Admin audit entry and a full safety copy are created before cleanup.</p></div>
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div class="rounded-xl border border-rose-200 bg-white p-4 space-y-2"><div class="text-xs font-bold text-rose-700 uppercase tracking-wide">Clear All Activity Logs</div><p class="text-xs text-slate-600">Remove every Activity Log record. The separate protected Admin audit trail remains.</p><button id="admin-clear-all-activity" type="button" class="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">Clear All Activity Logs</button></div>
                  <div class="rounded-xl border border-amber-200 bg-white p-4 space-y-2"><div class="text-xs font-bold text-amber-800 uppercase tracking-wide">Clear Logs Older Than</div><p class="text-xs text-slate-600">Remove records dated before the selected date. Records on or after that date are retained.</p><div class="flex flex-wrap gap-2"><input id="admin-activity-before-date" type="date" class="min-w-[160px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"><button id="admin-clear-old-activity" type="button" class="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold">Clear Older Logs</button></div></div>
                </div>
                <p class="text-[11px] text-slate-600">Current Activity Log records: <strong class="tabular-nums">${(state.activityLogs || []).length}</strong></p>
              </section>
              <section class="fiber-admin-audit rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-3">
                <div><h3 class="text-base font-bold text-slate-900">Protected Admin Audit Trail</h3><p class="text-xs text-slate-500 mt-1">Separate from the employee Activity Log. Activity Log cleanup does not erase these administrative records.</p></div>
                <div class="fiber-mobile-table-wrap max-h-[58vh] overflow-auto custom-scroll rounded-lg border border-slate-100"><table class="fiber-admin-audit-table fiber-sticky-table fiber-mobile-cards w-full text-left text-xs" data-no-column-tools="true"><thead class="bg-slate-50 text-slate-500 uppercase"><tr><th class="px-3 py-2">Date</th><th class="px-3 py-2">Administrator</th><th class="px-3 py-2">Action</th><th class="px-3 py-2">Details</th></tr></thead><tbody class="divide-y divide-slate-100">${(state.adminAuditLogs || []).slice(0,100).map(entry => `<tr><td data-label="Date" class="px-3 py-2 whitespace-nowrap text-slate-500">${formatDT(entry.timestamp)}</td><td data-label="Administrator" class="px-3 py-2 font-semibold text-slate-700">${esc(entry.adminName || 'Admin')}</td><td data-label="Action" data-mobile-span="full" class="px-3 py-2 font-semibold text-slate-800">${esc(entry.action || '')}</td><td data-label="Details" data-mobile-span="full" class="px-3 py-2 text-slate-600">${esc(entry.details || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="px-3 py-5 text-center text-slate-400">No protected Admin actions recorded yet.</td></tr>'}</tbody></table></div>
              </section>
            </section>
          ` : ''}
        </div>
      `;
    }

    function configureInteractiveTables() {
      document.querySelectorAll('#app table').forEach((table, tableIndex) => {
        if (table.dataset.fiberTableReady === 'true') return;
        table.dataset.fiberTableReady = 'true';
        const headers = [...table.querySelectorAll('thead th')];
        headers.forEach((header, columnIndex) => {
          if (header.dataset.noSort === 'true') return;
          header.classList.add('fiber-sortable-header');
          header.setAttribute('tabindex', '0');
          header.setAttribute('aria-label', `${header.textContent.trim()}. Activate to sort.`);
          const sort = () => {
            const body = table.tBodies[0]; if (!body) return;
            const ascending = table.dataset.sortColumn === String(columnIndex) ? table.dataset.sortDirection !== 'asc' : true;
            const rows = [...body.rows];
            rows.sort((a,b)=>{const av=(a.cells[columnIndex]?.innerText||'').trim();const bv=(b.cells[columnIndex]?.innerText||'').trim();const an=Number(av.replace(/[^0-9.-]/g,''));const bn=Number(bv.replace(/[^0-9.-]/g,''));const cmp=av && bv && Number.isFinite(an) && Number.isFinite(bn) && /\d/.test(av) && /\d/.test(bv) ? an-bn : av.localeCompare(bv,undefined,{numeric:true,sensitivity:'base'});return (ascending?1:-1)*cmp;});
            rows.forEach(row=>body.appendChild(row)); table.dataset.sortColumn=String(columnIndex);table.dataset.sortDirection=ascending?'asc':'desc';
            headers.forEach((item,index)=>item.setAttribute('aria-sort',index===columnIndex?(ascending?'ascending':'descending'):'none'));
          };
          header.addEventListener('click',sort); header.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();sort();}});
        });
        if (headers.length && table.dataset.noColumnTools !== 'true') {
          const toolbar=document.createElement('div'); toolbar.className='fiber-table-tools';
          const button=document.createElement('button');button.type='button';button.className='fiber-table-columns-btn';button.textContent='Columns';button.setAttribute('aria-label','Choose visible table columns');
          button.onclick=()=>{
            const id=table.id||`table-${tableIndex}`; const current=Array.from(table.querySelectorAll('thead th')).map((th,index)=>({index,label:th.innerText.trim()||`Column ${index+1}`,visible:th.dataset.hidden!=='true'}));
            openModal(`<section class="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5"><div class="flex items-center justify-between"><h3 class="font-bold text-slate-900">Table Columns</h3><button type="button" id="table-columns-close" class="text-xl text-slate-400">×</button></div><p class="text-xs text-slate-500 mt-1">Choose which columns are visible in this table.</p><div class="space-y-2 mt-4">${current.map(item=>`<label class="flex items-center gap-2 text-sm"><input type="checkbox" data-table-column-toggle="${item.index}" ${item.visible?'checked':''}>${esc(item.label)}</label>`).join('')}</div><div class="flex justify-end gap-2 mt-5"><button type="button" id="table-columns-reset" class="px-3 py-2 border rounded-lg text-xs">Show all</button><button type="button" id="table-columns-done" class="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs">Done</button></div></section>`);
            const apply=()=>{document.querySelectorAll('[data-table-column-toggle]').forEach(box=>{const index=Number(box.dataset.tableColumnToggle);const hidden=!box.checked;table.querySelectorAll('tr').forEach(row=>{if(row.cells[index])row.cells[index].style.display=hidden?'none':'';});const th=table.querySelectorAll('thead th')[index];if(th)th.dataset.hidden=String(hidden);});};
            document.querySelectorAll('[data-table-column-toggle]').forEach(box=>box.onchange=apply);
            document.getElementById('table-columns-reset').onclick=()=>{document.querySelectorAll('[data-table-column-toggle]').forEach(box=>box.checked=true);apply();};
            document.getElementById('table-columns-close').onclick=()=>closeModal();document.getElementById('table-columns-done').onclick=()=>closeModal();
            try {const saved=JSON.parse(localStorage.getItem(`fiberops-table-columns:${getCurrentUser()?.id||'guest'}:${id}`)||'null');if(Array.isArray(saved)){saved.forEach(index=>{const box=document.querySelector(`[data-table-column-toggle="${index}"]`);if(box)box.checked=false;});apply();}}catch(_){}
            document.querySelectorAll('[data-table-column-toggle]').forEach(box=>box.addEventListener('change',()=>{const hidden=[...document.querySelectorAll('[data-table-column-toggle]')].filter(item=>!item.checked).map(item=>Number(item.dataset.tableColumnToggle));try{localStorage.setItem(`fiberops-table-columns:${getCurrentUser()?.id||'guest'}:${id}`,JSON.stringify(hidden));}catch(_){}}));
          };
          toolbar.appendChild(button); table.parentElement.insertBefore(toolbar,table);
        }
      });
    }

    // =========================================================================
    // 6. EVENT BINDINGS
    // =========================================================================
    function bindEvents() {
      configureInteractiveTables();
      document.getElementById('manage-job-columns')?.addEventListener('click', openJobListColumnManager);
      const appShell = document.getElementById('app');
      const mobileNavToggle = document.getElementById('mobile-nav-toggle');
      const closeMobileNavigation = () => {
        appShell?.classList.remove('fiber-mobile-open');
        mobileNavToggle?.setAttribute('aria-expanded', 'false');
        setMobileMoreOpen(false);
      };
      const bindShellOnce = (id, handler) => {
        const el = document.getElementById(id);
        if (!el || el.dataset.shellBound === '1') return;
        el.dataset.shellBound = '1';
        el.addEventListener('click', handler);
      };
      bindShellOnce('mobile-nav-toggle', () => {
        const open = appShell?.classList.toggle('fiber-mobile-open') || false;
        mobileNavToggle?.setAttribute('aria-expanded', String(open));
      });
      bindShellOnce('fiber-sidebar-backdrop', closeMobileNavigation);
      bindShellOnce('fiber-mobile-more-btn', () => setMobileMoreOpen(!mobileMoreOpen));
      bindShellOnce('fiber-mobile-more-backdrop', () => setMobileMoreOpen(false));
      bindShellOnce('fiber-mobile-more-close', () => setMobileMoreOpen(false));
      bindShellOnce('sidebar-collapse-toggle', () => {
        if (!appShell) return;
        const nextCollapsed = !Boolean(state.sidebarCollapsed);
        applySidebarCollapsed(nextCollapsed);
        persistViewState();
        saveWorkspacePreferences({ sidebarCollapsed: nextCollapsed });
      });
      bindShellOnce('global-search-btn', handleHeaderSearchTrigger);
      bindInlineHeaderSearchEvents();
      bindShellOnce('notification-center-btn', openNotificationCenter);
      bindShellOnce('companion-toggle-btn', () => setCompanionEnabled(!companionRuntime.prefs.enabled));
      bindShellOnce('fiber-install-center-btn', openPwaInstallCenter);
      bindShellOnce('fiber-brand-quicklinks-btn', event => {
        if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
        toggleFiberQuickLinks();
      });
      document.getElementById('profile-push-manage')?.addEventListener('click', openPwaInstallCenter);
      document.getElementById('profile-companion-toggle')?.addEventListener('click', () => setCompanionEnabled(!companionRuntime.prefs.enabled));
      document.querySelectorAll('[data-accent-pick]').forEach(btn => {
        btn.onclick = () => {
          applyAccentTheme(btn.dataset.accentPick, true);
          showToast(`Theme changed to ${btn.textContent.trim()}.`, 'success');
        };
      });
      document.querySelectorAll('[data-profile-comp-type]').forEach(btn => {
        btn.onclick = () => setCompanionType(btn.dataset.profileCompType);
      });
      document.getElementById('profile-companion-follow')?.addEventListener('change', event => {
        companionRuntime.prefs.followCursor = Boolean(event.currentTarget.checked);
        void persistCompanionPrefs();
      });
      document.getElementById('profile-companion-rename')?.addEventListener('submit', event => {
        event.preventDefault();
        renameCompanion(new FormData(event.currentTarget).get('companionName'));
      });
      document.getElementById('profile-msauth-setup')?.addEventListener('click', () => openMsAuthSetupModal());
      document.getElementById('profile-msauth-disconnect')?.addEventListener('click', async () => {
        if (!confirm('Disconnect Microsoft Authenticator from your account?')) return;
        try {
          const res = await apiRequest('/api/auth/ms-auth/disconnect', { method: 'POST', body: '{}' });
          applyServerState(res.state, true);
          render();
          showToast(res.message || 'Microsoft Authenticator disconnected.');
        } catch (error) { showToast(error.message, 'error'); }
      });
      document.getElementById('guideline-add')?.addEventListener('click',()=>openGuidelineForm());
      document.getElementById('current-work-search')?.addEventListener('input', () => { const query = document.getElementById('current-work-search').value.trim().toLowerCase(); document.querySelectorAll('.current-work-employee-card').forEach(card => { const employeeMatch = (card.dataset.currentWorkSearch || '').toLowerCase().includes(query); let visibleTasks = 0; card.querySelectorAll('[data-current-work-row]').forEach(row => { const match = !query || (row.dataset.currentWorkSearch || '').toLowerCase().includes(query) || (card.querySelector('header')?.textContent || '').toLowerCase().includes(query); row.style.display = match ? '' : 'none'; if (match) visibleTasks += 1; }); card.style.display = !query || employeeMatch ? '' : 'none'; if (query && employeeMatch && card.querySelectorAll('[data-current-work-row]').length && !visibleTasks && !(card.querySelector('header')?.textContent || '').toLowerCase().includes(query)) card.style.display = 'none'; }); });
      document.querySelectorAll('[data-current-work-open-job]').forEach(button => button.addEventListener('click', () => { const job = state.jobs.find(item => item.id === button.dataset.currentWorkOpenJob); if (!job) return; state.activeTab = 'jobs'; state.jobViewMode = 'detail'; state.selectedJobId = job.id; state.jobSearchQuery = ''; state.showArchivedTasks = false; persistViewState(); render(); }));
      const downloadGuidelines = async (url, fallbackName, label) => {
        try {
          const response = await fetch(url, { credentials: 'same-origin' });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `${label} failed.`);
          const blob = await response.blob(); const objectUrl = URL.createObjectURL(blob); const a = document.createElement('a');
          a.href = objectUrl; a.download = (response.headers.get('content-disposition') || '').match(/filename=\"?([^\";]+)\"?/i)?.[1] || fallbackName;
          document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(objectUrl); showToast(`${label} downloaded.`, 'success');
        } catch (error) { showToast(error.message || `${label} failed.`, 'error'); }
      };
      document.getElementById('guidelines-export')?.addEventListener('click', () => downloadGuidelines('/api/guidelines/export', 'fiberops-guidelines-export.json', 'Guidelines export'));
      document.getElementById('guidelines-backup')?.addEventListener('click', () => downloadGuidelines('/api/admin/guidelines/backup', 'fiberops-guidelines-backup.json', 'Guidelines backup'));
      document.getElementById('guidelines-restore')?.addEventListener('click', () => document.getElementById('guidelines-restore-file')?.click());
      const guidelinesRestoreFile = document.getElementById('guidelines-restore-file');
      if (guidelinesRestoreFile) guidelinesRestoreFile.onchange = async () => {
        const file = guidelinesRestoreFile.files?.[0]; if (!file) return;
        try {
          const backup = JSON.parse(await file.text());
          if (!confirm(`Restore Guidelines records from ${file.name}? This replaces only Guidelines records. An automatic safety copy will be created; Jobs, Tasks and Users will remain untouched.`)) return;
          const result = await apiRequest('/api/admin/guidelines/restore', { method: 'POST', body: JSON.stringify(backup) });
          applyServerState(result.state, true); state.activeTab = 'guidelines'; render(); showToast(result.message, 'success');
        } catch (error) { showToast(error.message || 'Guidelines restore failed.', 'error'); }
        finally { guidelinesRestoreFile.value = ''; }
      };
      document.getElementById('guidelines-clean')?.addEventListener('click', async () => {
        const typed = prompt(`This permanently deletes only Guidelines records. Jobs, Tasks, Users and other FiberOps data will remain unchanged. An automatic safety copy will be created.\n\nType exactly: DELETE GUIDELINES`);
        if (typed === null) return;
        try { const result = await apiRequest('/api/admin/guidelines/cleanup', { method: 'POST', body: JSON.stringify({ confirmation: typed }) }); applyServerState(result.state, true); state.activeTab = 'guidelines'; render(); showToast(result.message, 'success'); }
        catch (error) { showToast(error.message || 'Guidelines cleanup failed.', 'error'); }
      });
      const filterGuidelines = () => { const q=(document.getElementById('guideline-search')?.value||'').toLowerCase(); const favoritesOnly=document.getElementById('guideline-favorite-filter')?.value==='favorites'; document.querySelectorAll('#guideline-card-grid article,#guideline-card-grid > button').forEach(card=>{const ids=(card.dataset.guidelineStack||'').split(',').filter(Boolean);const favorite=favoritesOnly && (ids.length?ids.some(id=>isGuidelineFavorite(id)):isGuidelineFavorite(card.querySelector('[data-guideline-favorite]')?.dataset.guidelineFavorite));const matches=(card.dataset.guidelineSearch||card.textContent).toLowerCase().includes(q);card.style.display=matches&&(!favoritesOnly||favorite)?'':'none';}); };
      document.querySelectorAll('[data-guideline-group]').forEach(button => button.addEventListener('click', () => { state.guidelineGroupBy = button.dataset.guidelineGroup; persistViewState(); render(); }));
      document.getElementById('guideline-search')?.addEventListener('input',filterGuidelines);
      document.getElementById('guideline-favorite-filter')?.addEventListener('change',filterGuidelines);
      document.querySelectorAll('[data-guideline-favorite]').forEach(button=>button.addEventListener('click',event=>{event.stopPropagation();toggleGuidelineFavorite(button.dataset.guidelineFavorite);}));
      document.querySelectorAll('[data-guideline-open]').forEach(b=>b.addEventListener('click',()=>openGuidelineDetail(b.dataset.guidelineOpen)));
      document.querySelectorAll('[data-guideline-stack]').forEach(b=>b.addEventListener('click',()=>{const ids=b.dataset.guidelineStack.split(',');const list=ids.map(id=>(state.guidelines||[]).find(g=>g.id===id)).filter(Boolean);openModal(`<div class="fiber-guideline-modal fixed inset-0 bg-slate-950/50 flex items-center justify-center p-3 z-50"><div class="w-full max-w-lg bg-white rounded-2xl p-5"><div class="flex justify-between mb-4"><h3 class="font-bold text-lg">Choose a Market</h3><button id="close-modal-btn" class="text-2xl" aria-label="Close market chooser">×</button></div>${list.map(g=>`<div class="flex items-center gap-2 mb-2"><button type="button" data-guideline-pick="${esc(g.id)}" class="flex-1 min-w-0 text-left p-3 border rounded-xl hover:bg-blue-50"><b>${esc(g.market)}</b><p class="text-xs text-slate-500">${esc(g.authority)} · ${esc(g.template||'')}</p></button><button type="button" data-guideline-favorite="${esc(g.id)}" class="shrink-0 w-10 h-10 rounded-xl border text-lg ${isGuidelineFavorite(g.id)?'text-amber-600 border-amber-200 bg-amber-50':'text-slate-400 border-slate-200'}" aria-label="${isGuidelineFavorite(g.id)?'Remove bookmark':'Bookmark guideline'}" title="Important Guideline">${isGuidelineFavorite(g.id)?'★':'☆'}</button></div>`).join('')}</div></div>`);document.getElementById('close-modal-btn')?.addEventListener('click',closeModal);document.querySelectorAll('[data-guideline-pick]').forEach(x=>x.onclick=()=>openGuidelineDetail(x.dataset.guidelinePick));document.querySelectorAll('#modal-root [data-guideline-favorite]').forEach(button=>button.onclick=async event=>{event.stopPropagation();const result=await apiRequest('/api/my/guidelines/favorite',{method:'POST',body:JSON.stringify({id:button.dataset.guidelineFavorite})});applyServerState(result.state,true);const parent=button.parentElement;const favorite=isGuidelineFavorite(button.dataset.guidelineFavorite);button.textContent=favorite?'★':'☆';button.className=`shrink-0 w-10 h-10 rounded-xl border text-lg ${favorite?'text-amber-600 border-amber-200 bg-amber-50':'text-slate-400 border-slate-200'}`;button.setAttribute('aria-label',favorite?'Remove bookmark':'Bookmark guideline');showToast(favorite?'Guideline bookmarked.':'Bookmark removed.');});}));
      document.querySelectorAll('[data-copy-value]').forEach(b=>b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(b.dataset.copyValue);showToast('Copied to clipboard.');}catch(_){showToast('Clipboard access was blocked.','error');}}));
      document.querySelectorAll('[data-guideline-edit]').forEach(b=>b.addEventListener('click',()=>openGuidelineForm(b.dataset.guidelineEdit)));
      document.querySelectorAll('[data-guideline-delete]').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Delete this guideline permanently?'))return;try{const result=await apiRequest(`/api/guidelines/${encodeURIComponent(b.dataset.guidelineDelete)}`,{method:'DELETE'});applyServerState(result.state,true);closeModal();render();showToast('Guideline deleted.');}catch(err){showToast(err.message,'error');}}));
      document.querySelectorAll('[data-tab]').forEach(b => {
        b.onclick = () => {
          closeMobileNavigation();
          if (state.activeTab === b.dataset.tab) return;
          state.activeTab = b.dataset.tab;
          saveState(false);
          render({ fromTabSwitch: true });
        };
      });
      document.querySelectorAll('[data-calendar-nav]').forEach(button => {
        button.onclick = () => {
          const offset = Number(button.dataset.calendarNav || 0);
          state.calendarMonthKey = offset === 0 ? currentMonthKey() : addMonthsToKey(state.calendarMonthKey || currentMonthKey(), offset);
          persistViewState();
          render();
        };
      });
      document.querySelectorAll('[data-calendar-day]').forEach(button => {
        button.onclick = () => openCalendarDayModal(button.dataset.calendarDay, button.dataset.calendarMode || 'delivered');
      });
      document.querySelectorAll('[data-calendar-open-job]').forEach(button => {
        button.onclick = () => openMonitoringJob(button.dataset.calendarOpenJob);
      });
      document.querySelectorAll('[data-add-planned-job]').forEach(button => {
        button.onclick = () => openPlannedJobModal(button.dataset.addPlannedJob);
      });
      document.querySelectorAll('[data-edit-planned-job]').forEach(button => {
        button.onclick = () => openPlannedJobModal(button.dataset.forecastMonth, button.dataset.editPlannedJob);
      });
      document.querySelectorAll('[data-delete-planned-job]').forEach(button => {
        button.onclick = async () => {
          const monthKey = button.dataset.forecastMonth;
          const jobId = button.dataset.deletePlannedJob;
          const plan = getForecastPlan(monthKey);
          const item = plan.plannedJobs.find(job => job.id === jobId);
          if (!item || !confirm(`Remove planned job “${item.title}” from ${formatMonthLabel(monthKey)}?`)) return;
          await saveForecastPlan(monthKey, target => { target.plannedJobs = target.plannedJobs.filter(job => job.id !== jobId); });
        };
      });
      document.querySelectorAll('[data-forecast-monthly-target]').forEach(input => {
        input.onchange = async () => {
          const value = Math.max(0, Math.min(50000, Math.trunc(Number(input.value) || 0)));
          await saveForecastPlan(input.dataset.forecastMonthlyTarget, plan => { plan.monthlyTarget = value; });
        };
      });
      document.querySelectorAll('[data-focus-forecast-target]').forEach(button => {
        button.onclick = () => {
          const input = document.querySelector(`[data-forecast-monthly-target="${button.dataset.focusForecastTarget}"]`);
          if (input) {
            input.scrollIntoView({ behavior: 'smooth', block: 'center' });
            input.focus();
            input.select?.();
          }
        };
      });
      document.querySelectorAll('[data-match-forecast-target]').forEach(button => {
        button.onclick = async () => {
          const monthKey = button.dataset.matchForecastTarget;
          const value = Math.max(0, Math.min(50000, Math.trunc(Number(button.dataset.matchForecastValue) || 0)));
          await saveForecastPlan(monthKey, plan => { plan.monthlyTarget = value; });
          showToast(`Monthly target matched to ${value}.`, 'success');
        };
      });
      document.querySelectorAll('[data-forecast-week-target]').forEach(input => {
        input.onchange = async () => {
          const monthKey = input.dataset.forecastMonth;
          const weekStart = input.dataset.forecastWeekTarget;
          const value = Math.max(0, Math.min(10000, Math.trunc(Number(input.value) || 0)));
          await saveForecastPlan(monthKey, plan => {
            const existing = plan.weeklyTargets.find(item => item.weekStart === weekStart);
            if (existing) existing.targetCount = value;
            else plan.weeklyTargets.push({ weekStart, targetCount: value });
            plan.weeklyTargets.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
          });
        };
      });
      const switchBtn = document.getElementById('switch-user-btn');
      if (switchBtn) switchBtn.onclick = () => {
        closeMobileNavigation();
        if (state.activeTab === 'profile') return;
        state.activeTab = 'profile';
        saveState(false);
        render({ fromTabSwitch: true });
      };
      const themeBtn = document.getElementById('theme-toggle-btn');
      if (themeBtn) { applyTheme(getTheme(), false); themeBtn.onclick = () => applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true); }
      const mobileThemeBtn = document.getElementById('mobile-theme-toggle-btn');
      if (mobileThemeBtn && mobileThemeBtn.dataset.shellBound !== '1') {
        mobileThemeBtn.dataset.shellBound = '1';
        mobileThemeBtn.onclick = () => applyTheme(getTheme() === 'dark' ? 'light' : 'dark', true);
      }
      const selfPasswordBtn = document.getElementById('self-password-btn');
      if (selfPasswordBtn) selfPasswordBtn.onclick = openSelfPasswordModal;
      const mobileSelfPasswordBtn = document.getElementById('mobile-self-password-btn');
      if (mobileSelfPasswordBtn && mobileSelfPasswordBtn.dataset.shellBound !== '1') {
        mobileSelfPasswordBtn.dataset.shellBound = '1';
        mobileSelfPasswordBtn.onclick = () => { setMobileMoreOpen(false); openSelfPasswordModal(); };
      }
      const profileAvatar = document.getElementById('profile-avatar-action');
      if (profileAvatar) profileAvatar.onclick = () => {
        const current = getCurrentUser();
        const groups = ['Male', 'Female'];
        openModal(`<div class="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6"><div class="flex items-center justify-between mb-2"><h3 class="text-lg font-bold text-slate-900">Choose Your 3D Avatar</h3><button id="close-avatar-picker" class="p-2 rounded-lg hover:bg-slate-100" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button></div><p class="text-sm text-slate-500 mb-5">20 custom 3D avatars · 10 male and 10 female. Choose one to represent you across FiberOps.</p>${groups.map(group => `<h4 class="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 mt-4">${group} Avatars</h4><div class="grid grid-cols-4 sm:grid-cols-5 gap-2 sm:gap-3">${AVATAR_PRESETS.filter(item => item.group === group).map(item => `<button type="button" data-pick-avatar="${item.id}" class="rounded-xl border-2 ${current.avatar === item.id ? 'border-blue-600 bg-blue-50 shadow-md shadow-blue-100' : 'border-slate-200 hover:border-blue-300'} p-1.5 sm:p-2 flex flex-col items-center gap-1.5 transition"><img src="${item.image}" alt="${item.label}" class="w-full aspect-square rounded-lg object-cover" loading="lazy"><span class="text-[10px] sm:text-[11px] font-semibold text-slate-700">${item.label}</span>${current.avatar === item.id ? '<span class="text-[9px] text-blue-700 font-bold">SELECTED</span>' : ''}</button>`).join('')}</div>`).join('')}<div class="flex justify-between items-center mt-5"><button id="avatar-use-initials" class="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold">Use Initials</button><span class="text-[10px] text-slate-400">Your choice appears beside your assigned tasks</span></div></div>`);
        document.getElementById('close-avatar-picker').onclick = closeModal;
        document.getElementById('avatar-use-initials').onclick = async () => saveAvatar('');
        document.querySelectorAll('[data-pick-avatar]').forEach(button => button.onclick = async () => saveAvatar(button.dataset.pickAvatar));
        async function saveAvatar(avatar) {
          try {
            const result = await apiRequest(`/api/users/${encodeURIComponent(current.id)}`, { method: 'PATCH', body: JSON.stringify({ avatar }) });
            applyServerState(result.state, true); closeModal(); render(); showToast('Profile avatar updated.', 'success');
          } catch (error) { showToast(error.message || 'Unable to update avatar.', 'error'); }
        }
      };
      const profilePassword = document.getElementById('profile-password-action');
      if (profilePassword) profilePassword.onclick = openSelfPasswordModal;
      const profileTodo = document.getElementById('profile-todo-action');
      if (profileTodo) profileTodo.onclick = () => { state.activeTab = 'todo'; render(); };
      const editJobDetailsBtn = document.getElementById('edit-job-details-btn');
      if (editJobDetailsBtn) editJobDetailsBtn.onclick = () => {
        const job = state.jobs.find(j => j.id === state.selectedJobId);
        if (job) openEditJobModal(job);
      };
      const archiveJobBtn = document.getElementById('archive-job-btn');
      if (archiveJobBtn) archiveJobBtn.onclick = async () => {
        const job = state.jobs.find(j => j.id === archiveJobBtn.dataset.jobId || j.id === state.selectedJobId);
        if (!job) return;
        const archived = archiveJobBtn.dataset.archived !== 'true';
        try {
          const data = await apiRequest(`/api/jobs/${encodeURIComponent(job.id)}/archive`, { method: 'PATCH', body: JSON.stringify({ archived }) });
          applyServerState(data.state, true);
          state.jobViewMode = 'list';
          render();
          showToast(archived ? 'Job archived.' : 'Job restored.');
        } catch (error) { showToast(error.message, 'error'); }
      };
      const deleteJobBtn = document.getElementById('delete-job-btn');
      if (deleteJobBtn) deleteJobBtn.onclick = () => {
        const job = state.jobs.find(item => item.id === deleteJobBtn.dataset.jobId);
        if (job) openDeleteJobModal(job);
      };
      document.querySelectorAll('[data-delete-job]').forEach(button => {
        button.onclick = event => {
          // The delete control is a separate action inside a clickable job card.
          event.stopPropagation();
          const job = state.jobs.find(item => item.id === button.dataset.deleteJob);
          if (job) openDeleteJobModal(job);
        };
      });
      document.querySelectorAll('[data-otp-remark-job]').forEach(button => {
        button.onclick = event => {
          event.stopPropagation();
          const job = state.jobs.find(item => item.id === button.dataset.otpRemarkJob);
          if (job) openOtpMissRemarkModal(job);
        };
      });

      document.querySelectorAll('[data-job-list-layout]').forEach(button => {
        button.onclick = () => {
          const nextMode = button.dataset.jobListLayout === 'card' ? 'card' : 'list';
          if (state.jobListDisplayMode === nextMode) return;
          state.jobListDisplayMode = nextMode;
          persistViewState();
          render();
          saveWorkspacePreferences({ jobListDisplayMode: nextMode });
        };
      });
      const toggleArchived = document.getElementById('toggle-archived-jobs');
      if (toggleArchived) toggleArchived.onclick = () => { state.showArchivedJobs = !state.showArchivedJobs; state.jobSearchQuery = ''; render(); };

      const punchBtn = document.getElementById('punch-btn');
      if (punchBtn) punchBtn.onclick = togglePunch;
      document.getElementById('attendance-quick-punch')?.addEventListener('click', togglePunch);
      document.getElementById('open-qc-doubt-queue')?.addEventListener('click', () => openBlockerQueueModal());

      document.querySelectorAll('[data-open-job]').forEach(b => {
        const openJob = () => {
          state.selectedJobId = b.dataset.openJob;
          state.selectedTaskIds = [];
          state.showArchivedTasks = false;
          state.jobViewMode = 'detail';
          saveState(false);
          render();
        };
        b.onclick = event => {
          if (b.matches('[data-job-card]') && event.target instanceof Element && event.target.closest('button, a, input, select, textarea, [data-no-card-open]')) return;
          openJob();
        };
        if (b.matches('[data-job-card]')) {
          b.onkeydown = event => {
            if (event.target !== b || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            openJob();
          };
        }
      });
      const backBtn = document.getElementById('back-to-jobs-btn');
      if (backBtn) backBtn.onclick = () => { state.jobViewMode = 'list'; saveState(false); render(); };

      document.querySelectorAll('[data-open-todo-task]').forEach(button => {
        button.onclick = () => {
          state.selectedJobId = button.dataset.jobId;
          state.jobViewMode = 'detail';
          state.activeTab = 'jobs';
          state.searchQuery = button.dataset.taskName || '';
          state.statusFilter = 'All';
          state.categoryFilter = 'All';
          render();
        };
      });
      document.querySelectorAll('[data-todo-filter]').forEach(button => {
        button.onclick = () => {
          const nextFilter = ['active', 'completed', 'all'].includes(button.dataset.todoFilter) ? button.dataset.todoFilter : 'active';
          if (state.todoFilter === nextFilter) return;
          state.todoFilter = nextFilter;
          persistViewState();
          render();
          saveWorkspacePreferences({ todoFilter: nextFilter });
        };
      });
      const addPersonal = document.getElementById('add-personal-todo');
      if (addPersonal) addPersonal.onclick = () => openPersonalTaskModal();
      document.querySelectorAll('[data-personal-status]').forEach(select => select.onchange = async () => { const item=(state.personalTasks||[]).find(x=>x.id===select.dataset.personalStatus); if(!item)return; const prev=item.status; item.status=select.value; await saveState(); if(select.value==='Complete'&&prev!=='Complete') awardCompanionTaskXp(20, item.task); render(); });
      document.querySelectorAll('[data-edit-personal]').forEach(button => button.onclick = () => openPersonalTaskModal(button.dataset.editPersonal));
      document.querySelectorAll('[data-delete-personal]').forEach(button => button.onclick = async () => { if(!confirm('Delete this personal task?'))return; state.personalTasks=(state.personalTasks||[]).filter(x=>x.id!==button.dataset.deletePersonal); await saveState(); render(); });
      const todoSearch = document.getElementById('todo-search-input');
      if (todoSearch) todoSearch.oninput = event => { state.todoSearchQuery = event.target.value; renderKeepingInputFocus('todo-search-input', event.currentTarget); };

      const jobSearchInp = document.getElementById('job-search-input');
      if (jobSearchInp) jobSearchInp.oninput = (e) => { state.jobSearchQuery = e.target.value; renderKeepingInputFocus('job-search-input', e.currentTarget); };

      const jobListSt = document.getElementById('job-list-status-filter');
      if (jobListSt) jobListSt.onchange = (e) => { state.jobStatusFilter = e.target.value; render(); };
      document.getElementById('job-list-assignee-filter')?.addEventListener('change',e=>{state.jobAssigneeFilter=e.target.value;render();});
      document.getElementById('job-list-priority-filter')?.addEventListener('change',e=>{state.jobPriorityFilter=e.target.value;render();});
      document.getElementById('job-list-due-filter')?.addEventListener('change',e=>{state.jobDueFilter=e.target.value;render();});
      document.getElementById('job-list-category-filter')?.addEventListener('change',e=>{state.jobTaskCategoryFilter=e.target.value;render();});

      const jobStatusSel = document.getElementById('job-status-select');
      if (jobStatusSel) jobStatusSel.onchange = (e) => updateJobStatus(e.target.dataset.jobId, e.target.value);
      const jobPrioritySel = document.getElementById('job-priority-select');
      if (jobPrioritySel) jobPrioritySel.onchange = (e) => updateJobPriority(e.target.dataset.jobId, e.target.value);

      const saveJobPathBtn = document.getElementById('save-job-path-btn');
      if (saveJobPathBtn) {
        saveJobPathBtn.onclick = async () => {
          const inp = document.getElementById('job-output-path-input');
          if (!inp) return;
          saveJobPathBtn.disabled = true;
          saveJobPathBtn.textContent = 'Saving…';
          try { await updateJobFilePath(inp.dataset.jobId, inp.value); }
          finally {
            if (saveJobPathBtn.isConnected) { saveJobPathBtn.disabled = false; saveJobPathBtn.textContent = 'Save Path'; }
          }
        };
      }

      document.querySelectorAll('[data-open-output-path]').forEach(b => {
        b.onclick = () => openSharedOutputPath(b.dataset.openOutputPath);
      });
      document.querySelectorAll('[data-copy-path]').forEach(b => {
        b.onclick = () => copyText(b.dataset.copyPath);
      });

      const searchInp = document.getElementById('task-search-input');
      if (searchInp) {
        searchInp.oninput = (e) => {
          state.searchQuery = e.currentTarget.value;
          persistViewState();
          applyTaskSearchFilter(state.searchQuery);
        };
        // Apply a retained query after category/status changes or tab navigation.
        applyTaskSearchFilter(state.searchQuery);
      }

      const catSel = document.getElementById('cat-filter-select');
      if (catSel) catSel.onchange = (e) => { state.categoryFilter = e.target.value; render(); };

      const stSel = document.getElementById('status-filter-select');
      if (stSel) stSel.onchange = (e) => { state.statusFilter = e.target.value; render(); };
      const assigneeSel = document.getElementById('task-assignee-filter'); if (assigneeSel) assigneeSel.onchange = event => { state.taskAssigneeFilter = event.target.value; render(); };
      const prioritySel = document.getElementById('task-priority-filter'); if (prioritySel) prioritySel.onchange = event => { state.taskPriorityFilter = event.target.value; render(); };
      const dueSel = document.getElementById('task-due-filter'); if (dueSel) dueSel.onchange = event => { state.taskDueFilter = event.target.value; render(); };
      document.getElementById('toggle-my-tasks-only')?.addEventListener('click', () => {
        const u = getCurrentUser();
        if (!u) return;
        state.taskAssigneeFilter = state.taskAssigneeFilter === u.id ? 'All' : u.id;
        render();
      });
      document.getElementById('toggle-all-task-categories')?.addEventListener('click', event => {
        const jobId = state.selectedJobId || '';
        const shouldCollapse = event.currentTarget.dataset.allCollapsed !== 'true';
        state.collapsedTaskCategories = { ...(state.collapsedTaskCategories || {}) };
        document.querySelectorAll('[data-task-category-card]').forEach(card => {
          const cat = card.dataset.taskCategoryCard;
          if (!cat || card.classList.contains('hidden')) return;
          state.collapsedTaskCategories[`${jobId}:${cat}`] = shouldCollapse;
        });
        render();
      });
      document.querySelectorAll('[data-toggle-task-category]').forEach(button => {
        button.onclick = () => {
          const cat = button.dataset.toggleTaskCategory;
          if (!cat) return;
          const jobId = state.selectedJobId || '';
          const key = `${jobId}:${cat}`;
          state.collapsedTaskCategories = { ...(state.collapsedTaskCategories || {}) };
          state.collapsedTaskCategories[key] = !Boolean(state.collapsedTaskCategories[key]);
          render();
        };
      });
      document.querySelectorAll('[data-edit-task-plan]').forEach(button => button.onclick = () => openTaskPlanningModal(button.dataset.jobId, button.dataset.editTaskPlan));
      document.querySelectorAll('[data-edit-task-note]').forEach(button => button.onclick = () => editTaskNote(button.dataset.jobId, button.dataset.editTaskNote));
      const showArchivedTasks = document.getElementById('toggle-archived-tasks');
      if (showArchivedTasks) showArchivedTasks.onclick = () => { state.showArchivedTasks = !state.showArchivedTasks; state.selectedTaskIds = []; state.searchQuery = ''; render(); };
      document.querySelectorAll('[data-select-bulk-task]').forEach(box => {
        box.onchange = () => {
          const selected = new Set(state.selectedTaskIds || []);
          if (box.checked) selected.add(box.dataset.selectBulkTask); else selected.delete(box.dataset.selectBulkTask);
          state.selectedTaskIds = [...selected]; updateBulkTaskToolbar();
        };
      });
      const selectVisibleTasks = document.getElementById('bulk-select-visible');
      if (selectVisibleTasks) selectVisibleTasks.onchange = () => {
        const selected = new Set(state.selectedTaskIds || []);
        document.querySelectorAll('[data-select-bulk-task]').forEach(box => {
          const row = box.closest('[data-task-row]');
          if (box.disabled || !row || row.style.display === 'none' || row.classList.contains('hidden')) return;
          if (selectVisibleTasks.checked) selected.add(box.dataset.selectBulkTask); else selected.delete(box.dataset.selectBulkTask);
          box.checked = selectVisibleTasks.checked;
        });
        state.selectedTaskIds = [...selected]; updateBulkTaskToolbar();
      };
      document.getElementById('bulk-open-actions')?.addEventListener('click', openBulkTaskActions);
      document.getElementById('bulk-clear-selection')?.addEventListener('click', () => { state.selectedTaskIds = []; document.querySelectorAll('[data-select-bulk-task]').forEach(box => { box.checked = false; }); updateBulkTaskToolbar(); });
      updateBulkTaskToolbar();

      document.querySelectorAll('[data-assign-task]').forEach(sel => {
        sel.onchange = async e => {
          const job = state.jobs.find(j => j.id === sel.dataset.jobId);
          const task = job && job.tasks.find(t => t.id === sel.dataset.assignTask);
          if (!job || !task) return;
          const previous = task.assignedTo || '';
          task.assignedTo = e.target.value;
          const employee = state.users.find(x => x.id === task.assignedTo);
          logActivity('Task Assigned', job.projectNumber, task.name, previous ? (state.users.find(x => x.id === previous) || {}).name || 'Assigned' : 'Unassigned', employee ? employee.name : 'Unassigned', '', '');
          const saved = await saveState();
          if (!saved) return;
          refreshAfterTaskMutation(job.id, task.id);
        };
      });

      document.querySelectorAll('[data-task-status]').forEach(sel => {
        sel.onchange = (e) => handleTaskStatusChange(sel.dataset.jobId, sel.dataset.taskStatus, e.target.value);
      });

      document.querySelectorAll('[data-clear-task-note]').forEach(button => {
        button.onclick = () => clearTaskNote(button.dataset.jobId, button.dataset.clearTaskNote);
      });

      document.querySelectorAll('[data-task-path-input]').forEach(inp => {
        inp.onchange = (e) => updateTaskFilePath(inp.dataset.jobId, inp.dataset.taskPathInput, e.target.value);
      });

      document.querySelectorAll('[data-revert-task]').forEach(b => {
        b.onclick = () => revertCompletedTask(b.dataset.jobId, b.dataset.revertTask);
      });



      document.querySelectorAll('[data-dash-mode]').forEach(b => {
        b.onclick = () => {
          if (b.dataset.dashMode === state.dashboardMode) return;
          state.dashboardMode = b.dataset.dashMode;
          render();
        };
      });
      document.getElementById('market-filter-state')?.addEventListener('change', event => { state.marketFilterState = event.target.value || 'All'; state.marketFilterCity = 'All'; render(); });
      document.getElementById('market-filter-city')?.addEventListener('change', event => { state.marketFilterCity = event.target.value || 'All'; render(); });
      document.querySelectorAll('[data-market-granularity]').forEach(btn => {
        btn.addEventListener('click', () => {
          const next = btn.dataset.marketGranularity === 'weekly' ? 'weekly' : 'monthly';
          if (state.marketTrendGranularity === next) return;
          state.marketTrendGranularity = next;
          render();
        });
      });
      document.getElementById('export-market-report')?.addEventListener('click', () => {
        const today = isoDaysOffset(0);
        const matching = (state.jobs || []).filter(job => {
          const city = String(job.cityName || '').trim() || 'Unspecified Market';
          const region = String(job.state || '').trim() || 'Unspecified State';
          const key = `${city.toLocaleLowerCase()}|${region.toLocaleLowerCase()}`;
          return (state.marketFilterState === 'All' || region === state.marketFilterState) && (state.marketFilterCity === 'All' || key === state.marketFilterCity);
        });
        const deliveryEvents = getJobDeliveryEvents();
        const rows = matching.map(job => {
          const tasks = job.tasks || [];
          const completedTasks = tasks.filter(task => task.status === 'Completed').length;
          const overdue = job.status !== 'Delivered' && /^\d{4}-\d{2}-\d{2}$/.test(job.dueDate || '') && job.dueDate < today;
          const delivery = deliveryEvents.find(event => event.jobId === job.id || String(event.projectNumber).toLowerCase() === String(job.projectNumber).toLowerCase());
          return [job.cityName || 'Unspecified Market', job.state || 'Unspecified State', job.projectNumber, jobStatusDisplayLabel(job.status), overdue ? 'Overdue' : job.status === 'Delivered' ? 'Delivered' : job.status === 'Completed' ? 'Completed - Awaiting Delivery' : 'Active', job.dueDate || '', delivery?.deliveryDate || '', completedTasks, tasks.length];
        });
        downloadCSV('fiberops-market-intelligence-filtered.csv', ['Market','State','Project Number','Job Status','Delivery Group','Due Date','Actual Delivery Date','Completed Tasks','Total Tasks'], rows);
      });
      const totalJobsButton = document.getElementById('monitor-total-jobs');
      if (totalJobsButton) totalJobsButton.onclick = () => openMonitoringJobDrilldown('All Jobs', state.jobs);
      const deliveredJobsButton = document.getElementById('monitor-delivered-jobs');
      if (deliveredJobsButton) deliveredJobsButton.onclick = () => openMonitoringJobDrilldown('Delivered Jobs', state.jobs.filter(job => job.status === 'Delivered'));
      const completedTasksButton = document.getElementById('monitor-completed-tasks');
      if (completedTasksButton) completedTasksButton.onclick = () => openMonitoringTaskDrilldown('Completed Tasks', monitoringTaskRefs(task => task.status === 'Completed'));
      const openDoubtsButton = document.getElementById('monitor-open-doubts');
      if (openDoubtsButton) openDoubtsButton.onclick = () => openMonitoringTaskDrilldown('Open Doubts & Queries', monitoringTaskRefs(task => ['Have Doubt', 'Need Query Raise'].includes(task.status)), 'These tasks currently need clarification or query resolution. Open any task to jump directly to its project and task row.');
      document.querySelectorAll('[data-monitor-open-job]').forEach(button => button.onclick = () => openMonitoringJob(button.dataset.monitorOpenJob));
      document.querySelectorAll('[data-monitor-job-doubts]').forEach(button => button.onclick = () => {
        const job = state.jobs.find(item => item.id === button.dataset.monitorJobDoubts);
        if (job) openMonitoringTaskDrilldown(`${job.projectNumber} · Open Doubts / Queries`, monitoringTaskRefs(task => ['Have Doubt', 'Need Query Raise'].includes(task.status)).filter(ref => ref.job.id === job.id));
      });
      document.querySelectorAll('[data-monitor-task-name]').forEach(button => button.onclick = () => {
        const name = button.dataset.monitorTaskName;
        openMonitoringTaskDrilldown(`${name} · All Projects`, monitoringTaskRefs(task => task.name === name));
      });
      document.querySelectorAll('[data-monitor-delivery-bucket]').forEach(button => button.onclick = () => {
        const bucket = button.dataset.monitorDeliveryBucket;
        openMonitoringJobDrilldown(`Delivery · ${bucket}`, state.jobs.filter(job => deliveryBucketForJob(job) === bucket));
      });
      document.querySelectorAll('[data-monitor-employee-name]').forEach(button => button.onclick = () => {
        const name = button.dataset.monitorEmployeeName;
        const employee = state.users.find(user => user.name === name);
        if (employee) openMonitoringTaskDrilldown(`${name} · Assigned Tasks`, monitoringTaskRefs(task => task.assignedTo === employee.id));
        else openMonitoringActivityDrilldown(`${name} · Historical Activity`, state.activityLogs.filter(log => log.userName === name));
      });
      document.querySelectorAll('[data-monitor-open-log]').forEach(button => button.onclick = () => {
        const log = state.activityLogs[Number(button.dataset.monitorOpenLog)];
        if (!log) return showToast('This activity record is no longer available.', 'warn');
        const job = state.jobs.find(item => item.projectNumber === log.projectNumber);
        const task = job && (job.tasks || []).find(item => item.name === log.taskName);
        if (task) openMonitoringTask(job.id, task.id);
        else if (job) openMonitoringJob(job.id);
        else showToast('No current job or task is linked to this historical activity.', 'info');
      });

      bindDashboardGreetingPanel();
      if (state.activeTab === 'messages') bindMessagesTab();
      syncChatFloatingVisibility();

      const expDash = document.getElementById('export-dashboard-csv');
      if (expDash) {
        expDash.onclick = () => {
          if (state.dashboardMode === 'market') {
            const today = isoDaysOffset(0);
            const rows = state.jobs.filter(job => {
              const city = String(job.cityName || '').trim() || 'Unspecified Market';
              const region = String(job.state || '').trim() || 'Unspecified State';
              const key = `${city.toLocaleLowerCase()}|${region.toLocaleLowerCase()}`;
              return (state.marketFilterState === 'All' || region === state.marketFilterState) && (state.marketFilterCity === 'All' || key === state.marketFilterCity);
            }).map(job => {
              const tasks = job.tasks || [];
              const done = tasks.filter(task => task.status === 'Completed').length;
              const overdue = job.status !== 'Delivered' && /^\d{4}-\d{2}-\d{2}$/.test(job.dueDate || '') && job.dueDate < today;
              return [job.cityName || 'Unspecified Market', job.state || 'Unspecified State', job.projectNumber, jobStatusDisplayLabel(job.status), overdue ? 'Overdue' : job.status === 'Delivered' ? 'Delivered' : job.status === 'Completed' ? 'Completed - Awaiting Delivery' : 'Active', job.dueDate, `${done}/${tasks.length}`];
            });
            downloadCSV('market_wise_filtered_report.csv', ['Market','State','Project #','Job Status','Delivery Group','Due Date','Task Progress'], rows);
          } else if (state.dashboardMode === 'task') {
            const rows = [];
            state.jobs.forEach(j => j.tasks.forEach(t => rows.push([j.projectNumber, t.category, t.subgroup, t.name, t.status, t.filePath, t.updatedBy, t.note])));
            downloadCSV('task_wise_report.csv', ['Project #', 'Category', 'Subgroup', 'Task', 'Status', 'File Path', 'Updated By', 'Note'], rows);
          } else if (state.dashboardMode === 'employee') {
            const rows = buildEmployeeMetrics().map(employee => [employee.name, employee.employeeId, employee.role, employee.updates, employee.completed, employee.queries, employee.lastActive]);
            downloadCSV('employee_productivity_report.csv', ['Employee', 'Employee ID', 'Role', 'Tracked Updates', 'Tasks Completed', 'Doubts / Queries', 'Last Activity'], rows);
          } else if (state.dashboardMode === 'weekly' || state.dashboardMode === 'monthly') {
            const cutoff = state.dashboardMode === 'weekly' ? Date.now() - 7 * 86400000 : Date.now() - 183 * 86400000;
            const rows = state.activityLogs.filter(a => Date.parse(a.timestamp) >= cutoff).map(a => [a.timestamp, a.userName, a.action, a.projectNumber, a.taskName, a.oldStatus, a.newStatus, a.note]);
            downloadCSV(`${state.dashboardMode}_activity_report.csv`, ['Timestamp', 'Employee', 'Action', 'Project #', 'Task', 'Old Status', 'New Status', 'Note'], rows);
          } else {
            const rows = state.jobs.filter(j => state.dashboardMode !== 'delivery' || j.dueDate).map(j => {
              const done = j.tasks.filter(t => t.status === 'Completed').length;
              return [j.projectNumber, j.state, j.cityName, j.hubId, j.infiniumId, j.clliCode, j.status, j.receivedDate, j.dueDate, `${done}/${j.tasks.length}`, j.outputFilePath];
            });
            downloadCSV(`${state.dashboardMode}_monitoring_report.csv`, ['Project #', 'State', 'City', 'HUB ID', 'Infinium ID', 'CLLI', 'Status', 'Received', 'Due Date', 'Progress', 'Output Path'], rows);
          }
        };
      }

      const expAct = document.getElementById('export-activity-csv');
      if (expAct) {
        expAct.onclick = () => {
          const rows = state.activityLogs.map(a => [a.timestamp, a.userName, a.userRole, a.action, a.projectNumber, a.taskName, a.oldStatus, a.newStatus, a.filePath, a.note]);
          downloadCSV('activity_log.csv', ['Timestamp', 'User', 'Role', 'Action', 'Project #', 'Task', 'Old Status', 'New Status', 'File Path', 'Note'], rows);
        };
      }
      bindActivityFooterActions();

      document.querySelectorAll('[data-correct-attendance]').forEach(button => {
        button.onclick = () => {
          closeShiftPresenceMenus();
          openAttendanceCorrectionModal(button.dataset.correctAttendance);
        };
      });

      document.querySelectorAll('[data-presence-filter]').forEach(button => {
        button.onclick = () => {
          shiftPresenceFilter = button.dataset.presenceFilter === 'overdue' ? 'overdue' : 'all';
          render();
        };
      });

      document.getElementById('force-punchout-overdue-btn')?.addEventListener('click', () => openForcePunchOutOverdueModal({ defaultLogout: false }));
      document.getElementById('presence-action-force-out-overdue')?.addEventListener('click', () => openForcePunchOutOverdueModal({ defaultLogout: false }));
      document.getElementById('presence-action-force-logout-overdue')?.addEventListener('click', () => openForcePunchOutOverdueModal({ defaultLogout: true }));

      document.getElementById('presence-action-export-csv')?.addEventListener('click', () => {
        closeShiftPresenceMenus();
        const active = getClockedInEntries();
        if (!active.length) return showToast('No active sessions to export.', 'info');
        const rows = active.map(({ entry, meta }) => [
          entry.date,
          entry.userName,
          entry.shift,
          entry.punchIn,
          meta.elapsedHours.toFixed(2),
          meta.scheduledHours.toFixed(2),
          meta.isOverdue ? meta.overtimeHours.toFixed(2) : '0.00',
          meta.isOverdue ? 'Over Shift' : 'Active'
        ]);
        downloadCSV('active_shift_sessions.csv', ['Date', 'User', 'Shift', 'Punch In', 'Elapsed Hours', 'Scheduled Hours', 'Overtime Hours', 'Status'], rows);
      });

      document.getElementById('presence-action-copy-summary')?.addEventListener('click', () => {
        closeShiftPresenceMenus();
        const active = getClockedInEntries();
        if (!active.length) return showToast('No active sessions to copy.', 'info');
        const overdueCount = active.filter(item => item.meta.isOverdue).length;
        const lines = [
          `Clocked In Now (${active.length})${overdueCount ? ` · ${overdueCount} over shift` : ''}:`,
          ...active.map(({ entry, meta }) => `- ${entry.userName} (${entry.shift || 'General'}) · ${meta.elapsedLabel}${meta.isOverdue ? ` (+${meta.overtimeLabel} over)` : ''}`)
        ];
        copyTextWithFeedback(lines.join('\n'), 'Active shift summary copied.');
      });

      document.getElementById('presence-action-refresh')?.addEventListener('click', () => {
        closeShiftPresenceMenus();
        render();
        showToast('Shift presence elapsed times refreshed.', 'info');
      });

      const moreActionsBtn = document.getElementById('presence-more-actions-btn');
      const moreActionsMenu = document.getElementById('presence-more-actions-menu');
      if (moreActionsBtn && moreActionsMenu) {
        moreActionsBtn.onclick = event => {
          event.stopPropagation();
          const willOpen = moreActionsMenu.classList.contains('hidden');
          closeShiftPresenceMenus();
          if (willOpen) {
            moreActionsMenu.classList.remove('hidden');
            moreActionsBtn.setAttribute('aria-expanded', 'true');
            if (window.lucide) lucide.createIcons({ nodes: [moreActionsMenu] });
          }
        };
      }

      document.querySelectorAll('[data-member-actions-toggle]').forEach(button => {
        button.onclick = event => {
          event.stopPropagation();
          const id = button.dataset.memberActionsToggle;
          const menu = Array.from(document.querySelectorAll('[data-member-actions-menu]')).find(el => el.dataset.memberActionsMenu === id);
          if (!menu) return;
          const willOpen = menu.classList.contains('hidden');
          closeShiftPresenceMenus();
          if (willOpen) {
            menu.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            if (window.lucide) lucide.createIcons({ nodes: [menu] });
          }
        };
      });

      document.querySelectorAll('[data-force-punchout]').forEach(button => {
        button.onclick = () => openForcePunchOutModal(button.dataset.forcePunchout, { defaultLogout: false });
      });

      document.querySelectorAll('[data-force-logout]').forEach(button => {
        button.onclick = () => openForcePunchOutModal(button.dataset.forceLogout, { defaultLogout: true });
      });

      document.querySelectorAll('[data-presence-copy-member]').forEach(button => {
        button.onclick = () => {
          closeShiftPresenceMenus();
          const entry = (state.attendanceLogs || []).find(item => item && item.id === button.dataset.presenceCopyMember);
          if (!entry) return;
          const meta = getOpenAttendanceMeta(entry);
          copyTextWithFeedback(
            `${entry.userName} · ${entry.shift || 'General'} Shift · Punched in ${formatDT(entry.punchIn)} · Elapsed ${meta.elapsedLabel}${meta.isOverdue ? ` (+${meta.overtimeLabel} over shift)` : ''}`,
            'Member shift details copied.'
          );
        };
      });

      if (!shiftPresenceGlobalListenersBound) {
        shiftPresenceGlobalListenersBound = true;
        document.addEventListener('click', event => {
          if (!event.target?.closest?.('#presence-more-actions-btn, #presence-more-actions-menu, [data-member-actions-toggle], [data-member-actions-menu]')) {
            closeShiftPresenceMenus();
          }
        });
        document.addEventListener('keydown', event => {
          if (event.key === 'Escape') closeShiftPresenceMenus();
        });
      }

      const expOt = document.getElementById('export-ot-csv');
      if (expOt) {
        expOt.onclick = () => {
          const rows = state.attendanceLogs.map(a => [a.date, a.userName, a.shift, a.punchIn, a.punchOut || 'Active', a.workedHours, a.scheduledHours, a.overtimeHours]);
          downloadCSV('attendance_overtime_report.csv', ['Date', 'User', 'Shift', 'Punch In', 'Punch Out', 'Worked Hours', 'Scheduled Hours', 'Overtime Hours'], rows);
        };
      }

      const backupBtn = document.getElementById('admin-download-backup');
      if (backupBtn) backupBtn.onclick = async () => {
        try {
          const response = await fetch('/api/admin/backup', { credentials: 'same-origin' });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Backup download failed.');
          const blob = await response.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a');
          a.href = url; a.download = (response.headers.get('content-disposition') || '').match(/filename="?([^";]+)"?/i)?.[1] || 'fiberops-backup.json';
          document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); showToast('Full workspace backup downloaded.', 'success');
        } catch (error) { showToast(error.message, 'error'); }
      };
      const safetyBackupButton = document.getElementById('admin-download-safety-backup');
      if (safetyBackupButton) safetyBackupButton.onclick = async () => {
        try {
          const response = await fetch('/api/admin/safety-backup/latest', { credentials: 'same-origin' });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Safety backup download failed.');
          const blob = await response.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a');
          a.href = url; a.download = 'FiberOps-pre-restore-safety-backup.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
          showToast('Pre-restore safety copy downloaded.', 'success');
        } catch (error) { showToast(error.message, 'error'); }
      };
      const restoreInput = document.getElementById('admin-restore-file');
      const fullRestoreTrigger = document.getElementById('admin-restore-trigger');
      if (fullRestoreTrigger && restoreInput) fullRestoreTrigger.onclick = () => restoreInput.click();
      if (restoreInput) restoreInput.onchange = async () => {
        const file = restoreInput.files && restoreInput.files[0]; if (!file) return;
        if (!confirm(`Restore workspace from ${file.name}? This replaces current workspace records. Download a backup first.`)) { restoreInput.value = ''; return; }
        try {
          const backup = JSON.parse(await file.text());
          const result = await apiRequest('/api/admin/restore', { method: 'POST', body: JSON.stringify(backup) });
          applyServerState(result.state, true); state.activeTab = 'profile'; render(); showToast(result.message, 'success');
        } catch (error) { showToast(error.message || 'Restore failed.', 'error'); }
        finally { restoreInput.value = ''; }
      };
      const downloadTypedAdminData = async (type) => {
        try {
          const response = await fetch(`/api/admin/data/${type}/download`, { credentials: 'same-origin' });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `${type} data download failed.`);
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = (response.headers.get('content-disposition') || '').match(/filename="?([^";]+)"?/i)?.[1] || `fiberops-${type}-data.json`;
          document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
          showToast(`${type === 'projects' ? 'Project' : 'User'} Data downloaded. Store the backup securely.`, 'success');
        } catch (error) { showToast(error.message || 'Data download failed.', 'error'); }
      };
      document.getElementById('download-project-data')?.addEventListener('click', () => downloadTypedAdminData('projects'));
      document.getElementById('download-user-data')?.addEventListener('click', () => downloadTypedAdminData('users'));

      const submitTypedRestore = async (type, backup, sourceLabel) => {
        const label = type === 'projects' ? 'Project Data' : 'User Data';
        const warning = type === 'projects'
          ? `Restore ${label} from ${sourceLabel}? This replaces current jobs, tasks, assignments and forecast plans, and merges missing project history. An automatic safety copy will be created. If this backup references employees who are no longer present, restore User Data first.`
          : `Restore ${label} from ${sourceLabel}? This replaces current employee accounts and attendance, including passwords captured in the backup. Tasks assigned to accounts absent from this backup will become unassigned. Other sessions will be signed out. An automatic safety copy will be created.`;
        if (!confirm(warning)) return;
        try {
          const result = await apiRequest(`/api/admin/data/${type}/restore`, { method: 'POST', body: JSON.stringify(backup) });
          applyServerState(result.state, true);
          state.activeTab = 'admin';
          render();
          showToast(result.message || `${label} restored successfully.`, 'success');
        } catch (error) { showToast(error.message || `${label} restore failed.`, 'error'); }
      };

      const bindTypedRestore = (type, inputId) => {
        const input = document.getElementById(inputId);
        const button = document.getElementById(type === 'projects' ? 'restore-project-data' : 'restore-user-data');
        if (!input || !button) return;
        button.onclick = () => {
          const label = type === 'projects' ? 'Project Data' : 'User Data';
          openModal(`<div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4"><div class="flex items-center justify-between gap-3"><div><p class="text-xs font-bold uppercase tracking-wide text-blue-600">${label} restore</p><h3 class="text-lg font-bold text-slate-900 dark:text-slate-100">Choose restore source</h3></div><button id="close-modal-btn" type="button" class="text-slate-500 hover:text-slate-800 dark:hover:text-slate-100"><i data-lucide="x" class="w-5 h-5"></i></button></div><p class="text-xs text-slate-500 dark:text-slate-400">Restore accepts a matching typed backup or the corresponding section from a full-workspace backup.</p><div class="grid grid-cols-1 sm:grid-cols-2 gap-2"><button id="restore-from-file-choice" type="button" class="px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"><i data-lucide="file-up" class="w-4 h-4 inline mr-1"></i>Choose Backup File</button><button id="restore-from-safety-choice" type="button" class="px-4 py-3 rounded-xl border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-sm font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/30"><i data-lucide="shield-check" class="w-4 h-4 inline mr-1"></i>Latest Safety Copy</button></div><p class="text-[11px] text-slate-500 dark:text-slate-400">Latest Safety Copy uses the most recent server-side pre-restore or pre-cleanup snapshot and restores only ${type === 'projects' ? 'Project Data' : 'User Data'}.</p><div class="flex justify-end"><button id="cancel-typed-restore" type="button" class="px-3 py-2 rounded-lg text-sm text-slate-600 dark:text-slate-300">Cancel</button></div></div>`);
          document.getElementById('close-modal-btn')?.addEventListener('click', closeModal);
          document.getElementById('cancel-typed-restore')?.addEventListener('click', closeModal);
          document.getElementById('restore-from-file-choice')?.addEventListener('click', () => { closeModal(); input.click(); });
          document.getElementById('restore-from-safety-choice')?.addEventListener('click', async () => {
            closeModal();
            try {
              const response = await fetch('/api/admin/safety-backup/latest', { credentials: 'same-origin' });
              if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'No server-side safety copy is available.');
              const backup = await response.json();
              await submitTypedRestore(type, backup, 'the latest server-side safety copy');
            } catch (error) { showToast(error.message || 'Safety copy restore failed.', 'error'); }
          });
        };
        input.onchange = async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          try {
            const backup = JSON.parse(await file.text());
            await submitTypedRestore(type, backup, file.name);
          } catch (error) { showToast(error.message || 'The selected backup file is not valid JSON.', 'error'); }
          finally { input.value = ''; }
        };
      };
      bindTypedRestore('projects', 'restore-project-data-file');
      bindTypedRestore('users', 'restore-user-data-file');

      const clearActivityLogs = async (mode) => {
        const beforeDate = document.getElementById('admin-activity-before-date')?.value || '';
        if (mode === 'before' && !/^\d{4}-\d{2}-\d{2}$/.test(beforeDate)) return showToast('Choose a valid cutoff date first.', 'error');
        const expected = mode === 'all' ? 'CLEAR ALL ACTIVITY LOGS' : `CLEAR LOGS BEFORE ${beforeDate}`;
        const typed = prompt(`${mode === 'all' ? 'This clears every Activity Log record.' : `This clears Activity Log records dated before ${beforeDate}. Newer records remain.`}\n\nA full pre-cleanup safety copy will be created, and the protected Admin audit trail will record this action.\n\nType exactly: ${expected}`);
        if (typed === null) return;
        try {
          const result = await apiRequest('/api/admin/activity-logs/clear', { method: 'POST', body: JSON.stringify({ mode, beforeDate, confirmation: typed }) });
          applyServerState(result.state, true); state.activeTab = 'admin'; render(); showToast(result.message, 'success');
        } catch (error) { showToast(error.message || 'Activity Log cleanup failed.', 'error'); }
      };
      document.getElementById('admin-clear-all-activity')?.addEventListener('click', () => clearActivityLogs('all'));
      document.getElementById('admin-clear-old-activity')?.addEventListener('click', () => clearActivityLogs('before'));

      const runCleanup = async (type) => {
        const title = type === 'projects' ? 'DELETE PROJECT DATA' : 'DELETE USER DATA';
        const warning = type === 'projects' ? 'This permanently removes every job and task.' : 'This permanently removes every other user account and attendance record. The signed-in Admin remains.';
        const typed = prompt(`${warning}\n\nType exactly: ${title}`);
        if (typed === null) return;
        try {
          const result = await apiRequest('/api/admin/cleanup', { method: 'POST', body: JSON.stringify({ type, confirmation: typed }) });
          applyServerState(result.state, true); state.activeTab = 'admin'; render(); showToast(result.message, 'success');
        } catch (error) { showToast(error.message, 'error'); }
      };
      const cleanupProjects = document.getElementById('cleanup-project-data');
      if (cleanupProjects) cleanupProjects.onclick = () => runCleanup('projects');
      const cleanupUsers = document.getElementById('cleanup-user-data');
      if (cleanupUsers) cleanupUsers.onclick = () => runCleanup('users');

      const handleUserSignout = async (buttonEl, event) => {
        setMobileMoreOpen(false);
        const clickPointer = getEventPointer(event, buttonEl);
        const farewellMsg = getRandomLogoutMessage(getCurrentUser());
        closeFiberQuickLinks();
        stopDashboardGreetingCycle();
        resetChatState();
        resetHelpState();
        if (buttonEl) buttonEl.disabled = true;
        try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch (_) {}
        await triggerDustSwitch(() => {
          currentSessionUser = null;
          assignmentNotificationQueue = [];
          clearTimeout(assignmentPopupTimer);
          state.currentUserId = null;
          if (socket) { socket.disconnect(); socket = null; }
          renderLoginPage();
        }, {
          exitSelector: '#app',
          enterSelector: '#fiber-orbis-card',
          pointer: clickPointer,
          originEl: buttonEl,
          label: farewellMsg
        });
        showToast(farewellMsg, 'info');
      };
      const signoutBtn = document.getElementById('signout-btn');
      if (signoutBtn) {
        signoutBtn.onclick = event => handleUserSignout(signoutBtn, event);
      }
      const mobileSignoutBtn = document.getElementById('mobile-signout-btn');
      if (mobileSignoutBtn && mobileSignoutBtn.dataset.shellBound !== '1') {
        mobileSignoutBtn.dataset.shellBound = '1';
        mobileSignoutBtn.onclick = event => handleUserSignout(mobileSignoutBtn, event);
      }

      const exportExcelButton = document.getElementById('export-workspace-excel');
      if (exportExcelButton) {
        exportExcelButton.onclick = async () => {
          const originalLabel = exportExcelButton.innerHTML;
          exportExcelButton.disabled = true;
          exportExcelButton.innerHTML = '<i data-lucide="loader-circle" class="w-3.5 h-3.5 animate-spin"></i><span>Preparing Excel…</span>';
          if (window.lucide) lucide.createIcons({ nodes: [exportExcelButton] });
          try {
            const response = await fetch('/api/export.xlsx', { credentials: 'same-origin' });
            if (!response.ok) {
              const error = await response.json().catch(() => ({}));
              throw new Error(error.error || `Excel export failed (${response.status}).`);
            }
            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = objectUrl;
            const disposition = response.headers.get('content-disposition') || '';
            const match = disposition.match(/filename="?([^";]+)"?/i);
            link.download = match ? match[1] : 'FiberOps-Workspace.xlsx';
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(objectUrl);
            showToast('Excel workbook downloaded.', 'success');
          } catch (error) {
            showToast(error.message || 'Unable to export Excel workbook.', 'error');
          } finally {
            exportExcelButton.disabled = false;
            exportExcelButton.innerHTML = originalLabel;
            if (window.lucide) lucide.createIcons({ nodes: [exportExcelButton] });
          }
        };
      }

      document.querySelectorAll('[data-edit-user]').forEach(button => {
        button.onclick = () => openEditUserModal(button.dataset.editUser);
      });

      document.getElementById('open-add-user-modal')?.addEventListener('click', openCreateUserModal);

      const helpBtn = document.getElementById('help-drawer-btn');
      if (helpBtn) helpBtn.onclick = () => toggleHelpDrawer();
      ensureHelpDrawerMounted();

      document.querySelectorAll('[data-set-density]').forEach(button => {
        button.onclick = () => {
          const nextDensity = button.dataset.setDensity === 'compact' ? 'compact' : 'comfortable';
          applyTableDensity(nextDensity);
          persistViewState();
          render();
          saveWorkspacePreferences({ tableDensity: nextDensity });
        };
      });

      document.querySelectorAll('[data-admin-subtab]').forEach(button => {
        button.onclick = () => {
          state.adminSubTab = button.dataset.adminSubtab;
          persistViewState();
          render();
        };
      });

      const adminSearchInput = document.getElementById('admin-user-search');
      if (adminSearchInput) {
        adminSearchInput.oninput = event => {
          state.adminUserSearch = event.target.value;
          renderKeepingInputFocus('admin-user-search', event.currentTarget);
        };
      }
      document.getElementById('admin-user-search-clear')?.addEventListener('click', () => {
        state.adminUserSearch = '';
        render();
      });
      document.getElementById('admin-role-filter')?.addEventListener('change', event => {
        state.adminRoleFilter = event.target.value;
        render();
      });
      document.getElementById('admin-location-filter')?.addEventListener('change', event => {
        state.adminLocationFilter = event.target.value;
        render();
      });
      document.getElementById('admin-reset-filters')?.addEventListener('click', () => {
        state.adminUserSearch = '';
        state.adminRoleFilter = 'All';
        state.adminLocationFilter = 'All';
        state.adminAccessFilter = 'all';
        render();
      });
      document.querySelectorAll('[data-admin-access-filter]').forEach(button => {
        button.onclick = () => {
          const next = button.dataset.adminAccessFilter;
          state.adminAccessFilter = state.adminAccessFilter === next && next !== 'all' ? 'all' : next;
          state.adminSubTab = 'users';
          render();
        };
      });

      // Row action menu toggling & actions are handled resiliently via document-level
      // portal delegation below so table transforms and scroll wrappers never clip them.

      const bindAdminBulkBar = () => {
        document.getElementById('admin-bulk-clear')?.addEventListener('click', () => {
          state.selectedAdminUserIds = [];
          syncAdminSelectionUI();
        });
        document.getElementById('admin-bulk-apply')?.addEventListener('click', async () => {
          const userIds = [...(state.selectedAdminUserIds || [])];
          if (!userIds.length) return showToast('Select at least one user first.', 'warn');
          const shiftEl = document.getElementById('admin-bulk-shift');
          const locationEl = document.getElementById('admin-bulk-location');
          const payload = { userIds };
          if (shiftEl && shiftEl.value) payload.shift = shiftEl.value;
          if (locationEl && locationEl.value !== '__unchanged__') payload.location = locationEl.value;
          if (!Object.hasOwn(payload, 'shift') && !Object.hasOwn(payload, 'location')) {
            return showToast('Choose a Shift or Location to apply.', 'warn');
          }
          const applyBtn = document.getElementById('admin-bulk-apply');
          if (applyBtn) {
            applyBtn.disabled = true;
            applyBtn.textContent = 'Applying…';
          }
          try {
            const data = await apiRequest('/api/users/bulk', { method: 'PATCH', body: JSON.stringify(payload) });
            applyServerState(data.state, true);
            state.selectedAdminUserIds = [];
            render();
            showToast(data.message || 'Bulk assignments applied.', 'success');
          } catch (error) {
            if (applyBtn) {
              applyBtn.disabled = false;
              applyBtn.textContent = 'Apply';
            }
            showToast(error.message || 'Bulk assignment failed.', 'error');
          }
        });
      };

      const syncAdminSelectionUI = () => {
        const u = getCurrentUser();
        const canUsers = Boolean(u && u.role === 'Admin');
        const canShifts = Boolean(u && (u.role === 'Admin' || u.role === 'Moderator'));
        const selectedSet = new Set(state.selectedAdminUserIds || []);
        const rowCheckboxes = [...document.querySelectorAll('[data-select-admin-user]')];
        let checkedVisible = 0;
        rowCheckboxes.forEach(cb => {
          const isChecked = selectedSet.has(cb.dataset.selectAdminUser);
          cb.checked = isChecked;
          if (isChecked) checkedVisible += 1;
          const row = cb.closest('tr');
          if (row) {
            row.classList.toggle('bg-blue-50/50', isChecked);
            row.classList.toggle('dark:bg-blue-950/25', isChecked);
          }
        });
        const selectAll = document.getElementById('admin-select-all-users');
        if (selectAll) {
          selectAll.checked = rowCheckboxes.length > 0 && checkedVisible === rowCheckboxes.length;
        }
        const slot = document.getElementById('admin-bulk-bar-slot');
        if (slot) {
          const winY = window.scrollY;
          const scroller = document.querySelector('.fiber-admin-table-scroll');
          const tableY = scroller ? scroller.scrollTop : 0;
          const beforeH = slot.offsetHeight;
          slot.innerHTML = renderAdminBulkBarMarkup(canUsers, canShifts);
          bindAdminBulkBar();
          const deltaH = slot.offsetHeight - beforeH;
          if (scroller && scroller.scrollTop !== tableY) scroller.scrollTop = tableY;
          if (deltaH !== 0 && winY > 0) window.scrollTo({ top: Math.max(0, winY + deltaH), behavior: 'auto' });
          else if (window.scrollY !== winY) window.scrollTo({ top: winY, behavior: 'auto' });
        }
      };

      bindAdminBulkBar();
      document.getElementById('admin-select-all-users')?.addEventListener('change', event => {
        const visibleIds = [...document.querySelectorAll('[data-select-admin-user]')].map(cb => cb.dataset.selectAdminUser);
        const selected = new Set(state.selectedAdminUserIds || []);
        if (event.target.checked) visibleIds.forEach(id => selected.add(id));
        else visibleIds.forEach(id => selected.delete(id));
        state.selectedAdminUserIds = [...selected];
        syncAdminSelectionUI();
      });
      document.querySelectorAll('[data-select-admin-user]').forEach(checkbox => {
        checkbox.onchange = () => {
          const id = checkbox.dataset.selectAdminUser;
          const selected = new Set(state.selectedAdminUserIds || []);
          if (checkbox.checked) selected.add(id);
          else selected.delete(id);
          state.selectedAdminUserIds = [...selected];
          syncAdminSelectionUI();
        };
      });

      document.querySelectorAll('[data-change-role]').forEach(sel => {
        sel.onchange = async e => {
          const usr = state.users.find(u => u.id === sel.dataset.changeRole);
          if (!usr) return;
          try {
            const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify({ role: e.target.value }) });
            applyServerState(data.state, true);
            render();
            showToast(`Updated ${usr.name}'s role.`);
          } catch (error) { showToast(error.message, 'error'); render(); }
        };
      });

      document.querySelectorAll('[data-reset-pw]').forEach(btn => {
        btn.onclick = async () => {
          const usr = state.users.find(u => u.id === btn.dataset.resetPw);
          if (!usr) return;
          try {
            const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}/reset-password`, { method: 'POST', body: '{}' });
            applyServerState(data.state, true);
            openModal(`
              <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6"><h3 class="text-lg font-bold mb-2">Temporary Password Reset</h3><p class="text-sm text-slate-600 mb-4">Share this one-time password privately with <strong>${esc(usr.name)}</strong>. Their other sessions have been signed out.</p><div class="rounded-lg bg-slate-100 p-3 font-mono text-sm break-all select-all">${esc(data.temporaryPassword)}</div><div class="flex justify-end gap-2 mt-4"><button id="copy-reset-password" class="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold">Copy Password</button><button id="close-reset-password" class="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold">Done</button></div></div>`);
            document.getElementById('copy-reset-password').onclick = () => copyText(data.temporaryPassword);
            document.getElementById('close-reset-password').onclick = () => { closeModal(); render(); };
          } catch (error) { showToast(error.message, 'error'); }
        };
      });

      document.querySelectorAll('[data-delete-user]').forEach(btn => {
        btn.onclick = () => {
          const usr = state.users.find(u => u.id === btn.dataset.deleteUser);
          if (!usr) return;
          openModal(`
            <div class="bg-white rounded-xl shadow-xl max-w-sm w-full p-6"><h3 class="text-base font-bold text-slate-900 mb-1">Remove User Account?</h3><p class="text-xs text-slate-600 mb-4">Remove <strong>${esc(usr.name)}</strong> (${esc(usr.employeeId)})? Historical activity remains recorded. The user must have no active punch session.</p><div class="flex justify-end gap-2"><button id="cancel-del-usr" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium">Cancel</button><button id="confirm-del-usr" class="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-semibold">Remove User</button></div></div>`);
          document.getElementById('cancel-del-usr').onclick = closeModal;
          document.getElementById('confirm-del-usr').onclick = async () => {
            try {
              const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'DELETE' });
              applyServerState(data.state, true);
              closeModal(); render(); showToast(`Removed ${usr.name}.`);
            } catch (error) { showToast(error.message, 'error'); }
          };
        };
      });

      const toggleMaintenanceBtn = document.getElementById('toggle-maintenance-btn');
      if (toggleMaintenanceBtn) {
        toggleMaintenanceBtn.onclick = async () => {
          const nextEnabled = !Boolean(state.maintenanceMode);
          const promptMsg = nextEnabled
            ? 'Enable Maintenance Mode? Active non-Admin users will be signed out immediately and shown the full "409 - Server maintenance is in the way." error page.'
            : 'Disable Maintenance Mode and restore login access for all active users?';
          if (!confirm(promptMsg)) return;
          toggleMaintenanceBtn.disabled = true;
          try {
            const data = await apiRequest('/api/admin/maintenance', { method: 'PATCH', body: JSON.stringify({ enabled: nextEnabled }) });
            setMaintenanceMeta({ maintenanceMode: Boolean(data.maintenanceMode), maintenanceUpdatedAt: data.state?.maintenanceUpdatedAt || '', maintenanceUpdatedBy: data.state?.maintenanceUpdatedBy || '' });
            applyServerState(data.state, true);
            render();
            showToast(data.message || (nextEnabled ? 'Maintenance Mode enabled.' : 'Maintenance Mode disabled.'), nextEnabled ? 'warn' : 'success');
          } catch (error) {
            toggleMaintenanceBtn.disabled = false;
            showToast(error.message, 'error');
          }
        };
      }
      document.querySelectorAll('[data-msauth-setup]').forEach(btn => {
        btn.onclick = () => {
          const usr = state.users.find(u => u.id === btn.dataset.msauthSetup);
          if (!usr) return;
          openMsAuthSetupModal(usr.id, usr.name);
        };
      });
      document.querySelectorAll('[data-reset-device]').forEach(btn => {
        btn.onclick = async () => {
          const usr = state.users.find(u => u.id === btn.dataset.resetDevice);
          if (!usr) return;
          if (!confirm(`Reset bound device & Microsoft Authenticator (${usr.boundDeviceLabel || 'linked phone'}) for ${usr.name}? They will need to reconnect a new phone.`)) return;
          try {
            const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify({ resetDevice: true }) });
            applyServerState(data.state, true);
            render();
            showToast(`Reset bound device & Microsoft Authenticator for ${usr.name}.`);
          } catch (error) { showToast(error.message, 'error'); }
        };
      });
      document.querySelectorAll('[data-toggle-login]').forEach(button => { button.onclick = async () => { const usr=state.users.find(u=>u.id===button.dataset.toggleLogin); if(!usr)return; const enabled=usr.enabled===false; const promptText=enabled?(usr.pendingApproval?`Approve signup and restore login access for ${usr.name}?`:`Restore login access for ${usr.name}?`):`Revoke login access for ${usr.name}? This immediately signs them out on all devices.`; if(!confirm(promptText))return; try{const data=await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`,{method:'PATCH',body:JSON.stringify({enabled})});applyServerState(data.state,true);render();showToast(enabled?(usr.pendingApproval?`Approved and restored login for ${usr.name}.`:`Login restored for ${usr.name}.`):`Login revoked for ${usr.name}; all sessions terminated.`);}catch(error){showToast(error.message,'error');}}; });
      document.querySelectorAll('[data-assign-location]').forEach(sel => {
        sel.onchange = async e => {
          const usr = state.users.find(u => u.id === sel.dataset.assignLocation);
          if (!usr) return;
          const location = String(e.target.value || '').trim();
          try {
            const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify({ location }) });
            applyServerState(data.state, true);
            render(); showToast(location ? `Updated ${usr.name}'s location to ${location}.` : `Cleared location for ${usr.name}.`);
          } catch (error) { showToast(error.message, 'error'); render(); }
        };
      });
      document.querySelectorAll('[data-assign-shift]').forEach(sel => {
        sel.onchange = async e => {
          const usr = state.users.find(u => u.id === sel.dataset.assignShift);
          if (!usr) return;
          try {
            const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify({ shift: e.target.value }) });
            applyServerState(data.state, true);
            render(); showToast(`Assigned ${usr.name} to ${e.target.value} shift.`);
          } catch (error) { showToast(error.message, 'error'); render(); }
        };
      });
    }

    // Keep the New Job action resilient to complete app re-renders. A document-level
    // delegated listener survives DOM replacement and also catches clicks on the icon/text.
    document.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target.closest('#new-job-btn') : null;
      if (!target) return;
      event.preventDefault();
      openCreateJobModal();
    }, true);

    let activeFloatingAdminAnchor = null;

    function closeFloatingAdminMenu() {
      const portal = document.getElementById('fiber-floating-menu-root');
      if (portal) portal.remove();
      document.querySelectorAll('[data-admin-menu-toggle]').forEach(btn => btn.setAttribute('aria-expanded', 'false'));
      activeFloatingAdminAnchor = null;
    }

    async function handleAdminResetPassword(usr) {
      if (!usr) return;
      try {
        const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}/reset-password`, { method: 'POST', body: '{}' });
        applyServerState(data.state, true);
        openModal(`
          <div class="bg-white rounded-xl shadow-xl max-w-md w-full p-6"><h3 class="text-lg font-bold mb-2">Temporary Password Reset</h3><p class="text-sm text-slate-600 mb-4">Share this one-time password privately with <strong>${esc(usr.name)}</strong>. Their other sessions have been signed out.</p><div class="rounded-lg bg-slate-100 p-3 font-mono text-sm break-all select-all">${esc(data.temporaryPassword)}</div><div class="flex justify-end gap-2 mt-4"><button id="copy-reset-password" class="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold">Copy Password</button><button id="close-reset-password" class="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold">Done</button></div></div>`);
        document.getElementById('copy-reset-password').onclick = () => copyText(data.temporaryPassword);
        document.getElementById('close-reset-password').onclick = () => { closeModal(); render(); };
      } catch (error) { showToast(error.message, 'error'); }
    }

    function handleAdminDeleteUser(usr) {
      if (!usr) return;
      openModal(`
        <div class="bg-white rounded-xl shadow-xl max-w-sm w-full p-6"><h3 class="text-base font-bold text-slate-900 mb-1">Remove User Account?</h3><p class="text-xs text-slate-600 mb-4">Remove <strong>${esc(usr.name)}</strong> (${esc(usr.employeeId)})? Historical activity remains recorded. The user must have no active punch session.</p><div class="flex justify-end gap-2"><button id="cancel-del-usr" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium">Cancel</button><button id="confirm-del-usr" class="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-semibold">Remove User</button></div></div>`);
      document.getElementById('cancel-del-usr').onclick = closeModal;
      document.getElementById('confirm-del-usr').onclick = async () => {
        try {
          const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'DELETE' });
          applyServerState(data.state, true);
          closeModal(); render(); showToast(`Removed ${usr.name}.`);
        } catch (error) { showToast(error.message, 'error'); }
      };
    }

    async function handleAdminResetDevice(usr) {
      if (!usr) return;
      if (!confirm(`Reset bound device & Microsoft Authenticator (${usr.boundDeviceLabel || 'linked phone'}) for ${usr.name}? They will need to reconnect a new phone.`)) return;
      try {
        const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify({ resetDevice: true }) });
        applyServerState(data.state, true);
        render();
        showToast(`Reset bound device & Microsoft Authenticator for ${usr.name}.`);
      } catch (error) { showToast(error.message, 'error'); }
    }

    async function handleAdminToggleLogin(usr) {
      if (!usr) return;
      const enabled = usr.enabled === false;
      const promptText = enabled
        ? (usr.pendingApproval ? `Approve signup and restore login access for ${usr.name}?` : `Restore login access for ${usr.name}?`)
        : `Revoke login access for ${usr.name}? This immediately signs them out on all devices.`;
      if (!confirm(promptText)) return;
      try {
        const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
        applyServerState(data.state, true);
        render();
        showToast(enabled ? (usr.pendingApproval ? `Approved and restored login for ${usr.name}.` : `Login restored for ${usr.name}.`) : `Login revoked for ${usr.name}; all sessions terminated.`);
      } catch (error) { showToast(error.message, 'error'); }
    }

    function openFloatingAdminMenu(anchorButton, userId) {
      const existing = document.getElementById('fiber-floating-menu-root');
      const wasSameAnchor = existing && existing.dataset.userId === userId;
      closeFloatingAdminMenu();
      if (wasSameAnchor) return;

      const usr = state.users.find(u => u.id === userId);
      const currentU = getCurrentUser();
      if (!usr || !currentU || currentU.role !== 'Admin') return;

      const menu = document.createElement('div');
      menu.id = 'fiber-floating-menu-root';
      menu.dataset.userId = usr.id;
      menu.setAttribute('role', 'menu');
      menu.className = 'fiber-row-actions-menu';
      menu.style.visibility = 'hidden';
      menu.innerHTML = `
        <button type="button" role="menuitem" data-admin-portal-action="msauth" class="fiber-row-menu-item"><i data-lucide="qr-code" class="w-3.5 h-3.5 text-emerald-600"></i><span>${usr.msAuthEnabled ? 'Relink MS Auth' : 'MS Auth QR'}</span></button>
        ${usr.id !== currentU.id ? `<button type="button" role="menuitem" data-admin-portal-action="toggle-login" class="fiber-row-menu-item"><i data-lucide="${usr.enabled === false ? 'user-check' : 'user-x'}" class="w-3.5 h-3.5 ${usr.enabled === false ? 'text-emerald-600' : 'text-amber-600'}"></i><span>${usr.enabled === false ? (usr.pendingApproval ? 'Approve & Restore' : 'Restore Login') : 'Revoke Login'}</span></button>` : ''}
        ${usr.deviceBound ? `<button type="button" role="menuitem" data-admin-portal-action="reset-device" class="fiber-row-menu-item"><i data-lucide="smartphone" class="w-3.5 h-3.5 text-sky-600"></i><span>Reset Device</span></button>` : ''}
        <button type="button" role="menuitem" data-admin-portal-action="reset-pw" ${usr.id === currentU.id ? 'disabled title="Use Change Password for your own account"' : ''} class="fiber-row-menu-item"><i data-lucide="key-round" class="w-3.5 h-3.5 text-amber-600"></i><span>Reset PW</span></button>
        ${usr.id !== currentU.id ? `<div class="fiber-row-menu-divider"></div><button type="button" role="menuitem" data-admin-portal-action="delete" class="fiber-row-menu-item is-danger"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i><span>Remove User</span></button>` : ''}
      `;
      document.body.appendChild(menu);
      if (window.lucide) lucide.createIcons({ nodes: [menu] });

      const rect = anchorButton.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const menuHeight = menuRect.height || 185;
      const menuWidth = menuRect.width || 190;
      const openUp = rect.bottom + menuHeight + 8 > window.innerHeight && rect.top > menuHeight + 8;
      const top = openUp
        ? Math.max(8, rect.top - menuHeight - 4)
        : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 4);
      const left = Math.min(window.innerWidth - menuWidth - 8, Math.max(8, rect.right - menuWidth));
      menu.style.position = 'fixed';
      menu.style.top = `${Math.round(top)}px`;
      menu.style.left = `${Math.round(left)}px`;
      menu.style.right = 'auto';
      menu.style.visibility = 'visible';

      anchorButton.setAttribute('aria-expanded', 'true');
      activeFloatingAdminAnchor = anchorButton;

      menu.addEventListener('click', event => {
        const item = event.target instanceof Element ? event.target.closest('[data-admin-portal-action]') : null;
        if (!item || item.disabled) return;
        const action = item.dataset.adminPortalAction;
        closeFloatingAdminMenu();
        if (action === 'msauth') openMsAuthSetupModal(usr.id, usr.name);
        else if (action === 'toggle-login') handleAdminToggleLogin(usr);
        else if (action === 'reset-device') handleAdminResetDevice(usr);
        else if (action === 'reset-pw') handleAdminResetPassword(usr);
        else if (action === 'delete') handleAdminDeleteUser(usr);
      });
    }

    function openEditUserModal(userId) {
      const usr = state.users.find(user => user.id === userId);
      if (!usr) return;
      const currentUser = getCurrentUser();
      const selfEdit = usr.id === currentUser.id;
      openModal(`
        <div class="bg-white rounded-2xl shadow-2xl max-w-xl w-full p-6 sm:p-7 max-h-[90vh] overflow-y-auto">
          <div class="flex items-start justify-between gap-3 mb-5">
            <div><div class="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mb-3"><i data-lucide="user-round-pen" class="w-5 h-5"></i></div><h3 class="text-lg font-bold text-slate-900">Edit Employee Details</h3><p class="text-xs text-slate-500 mt-1">Update this account without removing it or losing its history.</p></div>
            <button type="button" id="cancel-edit-user-top" class="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form id="edit-user-form" class="space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label class="block sm:col-span-2"><span class="block text-xs font-semibold text-slate-600 mb-1.5">Full Name *</span><input name="name" required minlength="2" maxlength="100" value="${esc(usr.name)}" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm" /></label>
              <label class="block"><span class="block text-xs font-semibold text-slate-600 mb-1.5">Employee ID *</span><input name="employeeId" required minlength="3" maxlength="40" value="${esc(usr.employeeId)}" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase" /></label>
              <label class="block"><span class="block text-xs font-semibold text-slate-600 mb-1.5">Initials *</span><input name="initials" required minlength="1" maxlength="4" pattern="[A-Za-z0-9]+(\\.[A-Za-z0-9]+)*" value="${esc(usr.initials)}" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm uppercase" /></label>
              <label class="block"><span class="block text-xs font-semibold text-slate-600 mb-1.5">Location</span><select name="location" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white">${locationOptionsMarkup(usr.location || '', 'Select location')}</select></label>
              <label class="block"><span class="block text-xs font-semibold text-slate-600 mb-1.5">Account Role</span><select name="role" ${selfEdit ? 'disabled' : ''} class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"><option value="User" ${usr.role === 'User' ? 'selected' : ''}>User</option><option value="Moderator" ${usr.role === 'Moderator' ? 'selected' : ''}>Moderator</option><option value="Admin" ${usr.role === 'Admin' ? 'selected' : ''}>Admin</option></select>${selfEdit ? '<span class="text-[10px] text-slate-400">You cannot change your own role.</span>' : ''}</label>
              <label class="block sm:col-span-2"><span class="block text-xs font-semibold text-slate-600 mb-1.5">Assigned Shift</span><select name="shift" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white">${Object.keys(SHIFTS).map(st => `<option value="${st}" ${usr.shift === st ? 'selected' : ''}>${SHIFTS[st].name}</option>`).join('')}</select></label>
            </div>
            <div class="rounded-xl border border-blue-100 bg-blue-50 px-3.5 py-3 text-xs text-blue-800 flex gap-2"><i data-lucide="shield-check" class="w-4 h-4 shrink-0 mt-0.5"></i><span>The account ID stays unchanged. Existing task assignments, attendance, passwords and historical activity remain linked to this account.</span></div>
            <div class="flex justify-end gap-2 pt-2"><button type="button" id="cancel-edit-user" class="px-4 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold text-slate-700">Cancel</button><button type="submit" class="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold">Save Changes</button></div>
          </form>
        </div>`);
      const form = document.getElementById('edit-user-form');
      document.getElementById('cancel-edit-user').onclick = closeModal;
      document.getElementById('cancel-edit-user-top').onclick = closeModal;
      form.onsubmit = async event => {
        event.preventDefault();
        const fd = new FormData(form);
        const payload = {
          name: String(fd.get('name') || '').trim(),
          employeeId: String(fd.get('employeeId') || '').trim().toUpperCase(),
          initials: String(fd.get('initials') || '').trim().toUpperCase(),
          location: String(fd.get('location') || '').trim(),
          role: String(fd.get('role') || usr.role),
          shift: String(fd.get('shift') || usr.shift)
        };
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        submit.textContent = 'Saving…';
        try {
          const data = await apiRequest(`/api/users/${encodeURIComponent(usr.id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
          applyServerState(data.state, true);
          closeModal();
          render();
          showToast(`Updated ${data.user.name}'s details. Existing history was retained.`, 'success');
        } catch (error) {
          submit.disabled = false;
          submit.textContent = 'Save Changes';
          showToast(error.message, 'error');
        }
      };
    }

    document.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target : null;
      const editUserBtn = target ? target.closest('[data-edit-user]') : null;
      if (editUserBtn) {
        event.preventDefault();
        event.stopPropagation();
        closeFloatingAdminMenu();
        openEditUserModal(editUserBtn.dataset.editUser);
        return;
      }
      const menuToggle = target ? target.closest('[data-admin-menu-toggle]') : null;
      if (menuToggle) {
        event.preventDefault();
        event.stopPropagation();
        openFloatingAdminMenu(menuToggle, menuToggle.dataset.adminMenuToggle);
        return;
      }
      if (target && !target.closest('#fiber-floating-menu-root')) {
        closeFloatingAdminMenu();
      }
      const addTaskBtn = target ? target.closest('#add-custom-task-btn') : null;
      if (!addTaskBtn) return;
      event.preventDefault();
      openCreateTaskModal();
    }, true);

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeFloatingAdminMenu();
    });

    window.addEventListener('scroll', event => {
      if (!activeFloatingAdminAnchor) return;
      if (event.target === document || event.target === window || (event.target instanceof Node && event.target.contains(activeFloatingAdminAnchor))) {
        closeFloatingAdminMenu();
      }
    }, true);

    window.addEventListener('resize', closeFloatingAdminMenu);

    window.addEventListener('pagehide', persistViewState);
    // =========================================================================
    // TURN-TO-DUST / REFORM-FROM-DUST TRANSITIONS & FIBEROPS QUICK LINKS
    // =========================================================================
    let isDustTransitionRunning = false;
    let fiberQuickLinksListenerBound = false;
    let lastPointerPosition = { x: 0, y: 0, hasValue: false, updatedAt: 0 };

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      const recordPointer = event => {
        if (!event || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
        lastPointerPosition = { x: event.clientX, y: event.clientY, hasValue: true, updatedAt: Date.now() };
      };
      document.addEventListener('pointermove', recordPointer, { passive: true });
      document.addEventListener('pointerdown', recordPointer, { passive: true });
    }

    function getEventPointer(event, fallbackEl) {
      if (event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY) && (event.clientX > 0 || event.clientY > 0)) {
        lastPointerPosition = { x: event.clientX, y: event.clientY, hasValue: true, updatedAt: Date.now() };
        return { x: event.clientX, y: event.clientY };
      }
      if (lastPointerPosition.hasValue) return { x: lastPointerPosition.x, y: lastPointerPosition.y };
      if (fallbackEl && typeof fallbackEl.getBoundingClientRect === 'function') {
        const rect = fallbackEl.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
      return null;
    }

    function resolveDustOrigin(options, rect, width, height) {
      let x = width * 0.5;
      let y = height * 0.5;
      if (options?.pointer && Number.isFinite(options.pointer.x) && Number.isFinite(options.pointer.y)) {
        x = options.pointer.x;
        y = options.pointer.y;
      } else if (lastPointerPosition.hasValue) {
        x = lastPointerPosition.x;
        y = lastPointerPosition.y;
      } else if (options?.originEl && typeof options.originEl.getBoundingClientRect === 'function') {
        const r = options.originEl.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) {
          x = r.left + r.width * 0.5;
          y = r.top + r.height * 0.5;
        }
      } else if (rect && (rect.width > 0 || rect.height > 0)) {
        x = rect.left + rect.width * 0.5;
        y = rect.top + rect.height * 0.5;
      }
      return {
        x: Math.max(24, Math.min(width - 24, Math.round(x))),
        y: Math.max(24, Math.min(height - 24, Math.round(y)))
      };
    }

    function closeFiberQuickLinks() {
      const btn = document.getElementById('fiber-brand-quicklinks-btn');
      const menu = document.getElementById('fiber-quicklinks-menu');
      if (menu) menu.classList.add('hidden');
      if (btn) {
        btn.setAttribute('aria-expanded', 'false');
        btn.closest('.fiber-brand-group')?.classList.remove('is-quicklinks-open');
      }
    }

    function renderFiberQuickLinksMarkup() {
      const u = getCurrentUser();
      if (!u) return '';
      const canManage = u.role === 'Admin' || u.role === 'Moderator';
      const isAdmin = u.role === 'Admin';
      const todoPending = getMyTodoTasks().filter(item => item.task.status !== 'Completed').length;
      const blockersCount = typeof getActiveJobBlockers === 'function' ? getActiveJobBlockers().length : 0;
      const unreadCount = notificationCount();
      const openPunch = getOpenPunch(u.id);
      const isDark = getTheme() === 'dark';
      const navLinks = [
        { tab: 'dashboard', label: 'Dashboard', icon: 'layout-grid' },
        { tab: 'jobs', label: 'Jobs & Tasks', icon: 'folder-kanban' },
        { tab: 'todo', label: 'My To-Do', icon: 'list-checks', count: todoPending },
        { tab: 'messages', label: 'Messages', icon: 'message-square-text', count: chatState.unreadTotal },
        { tab: 'calendar', label: 'Calendar', icon: 'calendar-days' },
        { tab: 'attendance', label: 'Shifts', icon: 'clock' },
        { tab: 'guidelines', label: 'Guidelines', icon: 'book-open-check' }
      ];
      return `
        <div class="fiber-ql-head">
          <div class="fiber-ql-brand">
            <span class="fiber-ql-logo" aria-hidden="true"><img src="/assets/fiberops-logo.png" alt="" /></span>
            <div class="min-w-0">
              <p class="text-xs font-extrabold leading-tight truncate">FiberOps Quick Links</p>
              <p class="text-[10px] opacity-65 truncate">${esc(u.name)} · ${esc(u.role)}</p>
            </div>
          </div>
          <span class="fiber-ql-kbd">Alt+Q</span>
        </div>
        <p class="fiber-ql-section-label">Navigate</p>
        <div class="fiber-ql-grid">
          ${navLinks.map(item => `
            <button type="button" role="menuitem" data-ql-tab="${item.tab}" class="fiber-ql-item ${state.activeTab === item.tab ? 'is-active' : ''}">
              <i data-lucide="${item.icon}" class="fiber-ql-item-icon"></i>
              <span class="fiber-ql-item-label">${esc(item.label)}</span>
              ${typeof item.count === 'number' && item.count > 0 ? `<span class="fiber-ql-count">${item.count}</span>` : ''}
            </button>
          `).join('')}
        </div>
        <p class="fiber-ql-section-label">Quick Actions</p>
        <div class="fiber-ql-actions">
          ${canManage ? `<button type="button" role="menuitem" data-ql-action="new-job" class="fiber-ql-action"><i data-lucide="plus-circle" class="w-4 h-4 text-blue-500"></i><span>Create New Job</span></button>` : ''}
          <button type="button" role="menuitem" data-ql-action="blocker-queue" class="fiber-ql-action">
            <i data-lucide="alert-circle" class="w-4 h-4 text-amber-500"></i>
            <span>QC &amp; Doubt Queue</span>
            ${blockersCount > 0 ? `<span class="fiber-ql-count ml-auto">${blockersCount}</span>` : ''}
          </button>
          <button type="button" role="menuitem" data-ql-action="search" class="fiber-ql-action"><i data-lucide="search" class="w-4 h-4 text-sky-500"></i><span>Global Search</span><span class="fiber-ql-kbd">Ctrl+K</span></button>
          <button type="button" role="menuitem" data-ql-action="notifications" class="fiber-ql-action">
            <i data-lucide="bell" class="w-4 h-4 text-violet-500"></i>
            <span>Notification Centre</span>
            ${unreadCount > 0 ? `<span class="fiber-ql-count ml-auto">${unreadCount}</span>` : ''}
          </button>
          <button type="button" role="menuitem" data-ql-action="punch" class="fiber-ql-action">
            <i data-lucide="${openPunch ? 'log-out' : 'log-in'}" class="w-4 h-4 ${openPunch ? 'text-rose-500' : 'text-emerald-500'}"></i>
            <span>${openPunch ? 'Punch Out Shift' : 'Punch In Shift'}</span>
          </button>
          <button type="button" role="menuitem" data-ql-action="companion" class="fiber-ql-action">
            <i data-lucide="sparkles" class="w-4 h-4 text-blue-500"></i>
            <span>${companionRuntime.prefs.enabled ? 'Turn Companion Off' : 'Turn Companion On'}</span>
          </button>
          <button type="button" role="menuitem" data-ql-action="theme" class="fiber-ql-action">
            <i data-lucide="${isDark ? 'sun' : 'moon'}" class="w-4 h-4 text-amber-500"></i>
            <span>Switch to ${isDark ? 'Day' : 'Night'} Mode</span>
          </button>
          ${canManage ? `<button type="button" role="menuitem" data-ql-tab="admin" class="fiber-ql-action"><i data-lucide="shield-check" class="w-4 h-4 text-indigo-500"></i><span>${isAdmin ? 'Admin Panel' : 'Assign Shifts'}</span></button>` : ''}
          <button type="button" role="menuitem" data-ql-tab="profile" class="fiber-ql-action"><i data-lucide="user-circle" class="w-4 h-4 text-slate-400"></i><span>My Profile</span></button>
        </div>
      `;
    }

    function toggleFiberQuickLinks(forceState) {
      const btn = document.getElementById('fiber-brand-quicklinks-btn');
      const menu = document.getElementById('fiber-quicklinks-menu');
      if (!btn || !menu) return;
      const isOpen = !menu.classList.contains('hidden');
      const nextOpen = typeof forceState === 'boolean' ? forceState : !isOpen;
      if (!nextOpen) {
        closeFiberQuickLinks();
        return;
      }
      closeInlineHeaderSearch?.();
      menu.innerHTML = renderFiberQuickLinksMarkup();
      menu.classList.remove('hidden');
      btn.setAttribute('aria-expanded', 'true');
      btn.closest('.fiber-brand-group')?.classList.add('is-quicklinks-open');
      if (window.lucide) lucide.createIcons({ nodes: [menu] });
      menu.querySelectorAll('[data-ql-tab]').forEach(el => {
        el.onclick = () => {
          const targetTab = el.dataset.qlTab;
          closeFiberQuickLinks();
          if (targetTab && state.activeTab !== targetTab) {
            state.activeTab = targetTab;
            persistViewState();
            render({ fromTabSwitch: true });
          }
        };
      });
      menu.querySelectorAll('[data-ql-action]').forEach(el => {
        el.onclick = () => {
          const action = el.dataset.qlAction;
          closeFiberQuickLinks();
          if (action === 'new-job') openCreateJobModal();
          else if (action === 'blocker-queue') openBlockerQueueModal();
          else if (action === 'search') openGlobalSearch();
          else if (action === 'notifications') openNotificationCenter();
          else if (action === 'punch') togglePunch();
          else if (action === 'companion') setCompanionEnabled(!companionRuntime.prefs.enabled);
          else if (action === 'theme') applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
        };
      });
      if (!fiberQuickLinksListenerBound) {
        fiberQuickLinksListenerBound = true;
        document.addEventListener('click', event => {
          if (!event.target?.closest?.('#fiber-brand-quicklinks-btn, #fiber-quicklinks-menu')) {
            closeFiberQuickLinks();
          }
        });
      }
    }

    function createDustParticles(phase, originRect, originPoint, width, height) {
      const isDark = getTheme() === 'dark';
      const palette = isDark
        ? ['#60a5fa', '#38bdf8', '#93c5fd', '#bae6fd', '#e2e8f0']
        : ['#2563eb', '#0ea5e9', '#3b82f6', '#7dd3fc', '#94a3b8'];
      const ox = originPoint ? originPoint.x : width * 0.5;
      const oy = originPoint ? originPoint.y : height * 0.5;
      const rx = originRect ? Math.max(0, originRect.left) : width * 0.1;
      const ry = originRect ? Math.max(0, originRect.top) : height * 0.1;
      const rw = originRect ? Math.max(220, Math.min(width - rx, originRect.width)) : width * 0.8;
      const rh = originRect ? Math.max(180, Math.min(height - ry, originRect.height)) : height * 0.8;
      const isCompact = width < 700;
      const cols = isCompact ? 14 : 20;
      const rows = isCompact ? 11 : 14;
      const maxDist = Math.max(
        260,
        Math.hypot(Math.max(ox - rx, rx + rw - ox), Math.max(oy - ry, ry + rh - oy))
      );
      const particles = [];

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const homeX = rx + ((c + 0.15 + Math.random() * 0.7) / cols) * rw;
          const homeY = ry + ((r + 0.15 + Math.random() * 0.7) / rows) * rh;
          const dx = homeX - ox;
          const dy = homeY - oy;
          const dist = Math.hypot(dx, dy);
          const normDist = Math.min(1, dist / maxDist);
          const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.34;
          const spread = (phase === 'out' ? 110 : 145) + normDist * 190 + Math.random() * 110;
          const swirlSign = (r + c) % 2 === 0 ? 1 : -1;
          particles.push({
            homeX,
            homeY,
            scatterX: homeX + Math.cos(angle) * spread,
            scatterY: homeY + Math.sin(angle) * spread - (phase === 'out' ? 20 + Math.random() * 28 : 0),
            size: 1.35 + Math.random() * 2.5,
            delay: (phase === 'out' ? normDist * 0.34 : normDist * 0.32) + Math.random() * 0.08,
            color: palette[(r + c + Math.floor(Math.random() * palette.length)) % palette.length],
            swirl: swirlSign * (14 + Math.random() * 26) * (0.5 + normDist * 0.5),
            glow: dist < maxDist * 0.28 || Math.random() > 0.86
          });
        }
      }

      // Extra silky spark halo directly centered at the mouse pointer
      const sparkCount = isCompact ? 34 : 52;
      for (let i = 0; i < sparkCount; i++) {
        const angle = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
        const innerR = 4 + Math.random() * 26;
        const outerR = 110 + Math.random() * 260;
        particles.push({
          homeX: ox + Math.cos(angle) * innerR,
          homeY: oy + Math.sin(angle) * innerR,
          scatterX: ox + Math.cos(angle) * outerR,
          scatterY: oy + Math.sin(angle) * outerR - (phase === 'out' ? 18 : 0),
          size: 1.8 + Math.random() * 2.9,
          delay: Math.random() * 0.14,
          color: palette[i % palette.length],
          swirl: ((i % 2 === 0 ? 1 : -1) * (18 + Math.random() * 24)),
          glow: true
        });
      }
      return particles;
    }

    function playDustCanvas(canvas, phase, originRect, originPoint, durationMs) {
      return new Promise(resolve => {
        if (!canvas || typeof canvas.getContext !== 'function') { resolve(); return; }
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(); return; }
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const width = Math.max(320, window.innerWidth || 1280);
        const height = Math.max(240, window.innerHeight || 720);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.scale(dpr, dpr);

        const ox = originPoint ? originPoint.x : width * 0.5;
        const oy = originPoint ? originPoint.y : height * 0.5;
        const maxRadius = Math.hypot(Math.max(ox, width - ox), Math.max(oy, height - oy));
        const isDark = getTheme() === 'dark';
        const particles = createDustParticles(phase, originRect, originPoint, width, height);
        const start = performance.now();
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const fallbackTimer = setTimeout(finish, durationMs + 140);

        const frame = now => {
          if (done) return;
          const elapsed = Math.max(0, now - start);
          const rawT = Math.min(1, elapsed / durationMs);
          ctx.clearRect(0, 0, width, height);

          // Soft expanding/contracting radial wave ring anchored right at the mouse pointer
          if (typeof ctx.strokeStyle !== 'undefined' || typeof ctx.stroke === 'function') {
            const waveEase = phase === 'out' ? 1 - Math.pow(1 - rawT, 3) : 1 - Math.pow(1 - rawT, 2.6);
            const waveRadius = phase === 'out' ? Math.max(12, maxRadius * 0.85 * waveEase) : Math.max(12, maxRadius * 0.82 * (1 - waveEase));
            const waveAlpha = Math.sin(rawT * Math.PI) * (isDark ? 0.24 : 0.20);
            if (waveAlpha > 0.01 && typeof ctx.stroke === 'function') {
              ctx.globalAlpha = waveAlpha;
              ctx.strokeStyle = isDark ? '#60a5fa' : '#2563eb';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(ox, oy, waveRadius, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          for (let i = 0; i < particles.length; i++) {
            const p = particles[i];
            const span = Math.max(0.25, 1 - p.delay);
            const localT = Math.max(0, Math.min(1, (rawT - p.delay) / span));
            if (localT <= 0 && phase === 'out') {
              // Subtle pre-dissolve shimmer directly on home coordinates
              const shimmer = Math.min(0.45, rawT * 2.2);
              if (shimmer > 0.02) {
                ctx.globalAlpha = shimmer;
                ctx.fillStyle = p.color;
                ctx.beginPath();
                ctx.arc(p.homeX, p.homeY, p.size * 0.72, 0, Math.PI * 2);
                ctx.fill();
              }
              continue;
            }
            if (phase === 'out') {
              const ease = 1 - Math.pow(1 - localT, 3.4);
              const curl = Math.sin(ease * Math.PI) * p.swirl;
              const x = p.homeX + (p.scatterX - p.homeX) * ease + curl * 0.65;
              const y = p.homeY + (p.scatterY - p.homeY) * ease + curl * 0.35;
              const alpha = Math.max(0, Math.pow(1 - localT, 1.35) * Math.min(1, localT * 5) * 0.94);
              if (alpha <= 0.01) continue;
              const radius = p.size * (1 - ease * 0.38);
              if (p.glow) {
                ctx.globalAlpha = alpha * 0.24;
                ctx.fillStyle = p.color;
                ctx.beginPath();
                ctx.arc(x, y, radius * 2.25, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.globalAlpha = alpha;
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, Math.PI * 2);
              ctx.fill();
            } else {
              const ease = 1 - Math.pow(1 - localT, 3.8);
              const curl = Math.sin((1 - ease) * Math.PI) * p.swirl;
              const x = p.scatterX + (p.homeX - p.scatterX) * ease + curl * 0.6;
              const y = p.scatterY + (p.homeY - p.scatterY) * ease + curl * 0.35;
              const alpha = Math.max(0, Math.sin(localT * Math.PI) * 0.96);
              if (alpha <= 0.01) continue;
              const radius = p.size * (0.65 + ease * 0.42);
              if (p.glow) {
                ctx.globalAlpha = alpha * 0.22;
                ctx.fillStyle = p.color;
                ctx.beginPath();
                ctx.arc(x, y, radius * 2.15, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.globalAlpha = alpha;
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.arc(x, y, radius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.globalAlpha = 1;
          if (rawT < 1) requestAnimationFrame(frame);
          else { clearTimeout(fallbackTimer); finish(); }
        };
        requestAnimationFrame(frame);
      });
    }

    async function triggerDustSwitch(renderNextFn, options = {}) {
      const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (reducedMotion || isDustTransitionRunning || typeof document.createElement !== 'function') {
        renderNextFn();
        return;
      }
      isDustTransitionRunning = true;
      const outDuration = 580;
      const inDuration = 680;
      const width = Math.max(320, window.innerWidth || 1280);
      const height = Math.max(240, window.innerHeight || 720);
      const exitEl = (options.exitSelector && document.querySelector(options.exitSelector)) || document.getElementById('app');
      const exitRect = exitEl && typeof exitEl.getBoundingClientRect === 'function' ? exitEl.getBoundingClientRect() : null;
      const originPoint = resolveDustOrigin(options, exitRect, width, height);
      const crestX = Math.max(96, Math.min(width - 96, originPoint.x));
      const crestY = Math.max(96, Math.min(height - 96, originPoint.y));

      const applyOriginVars = (el, point) => {
        if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
        el.style.setProperty('--dust-origin-x', `${point.x}px`);
        el.style.setProperty('--dust-origin-y', `${point.y}px`);
      };
      const clearOriginVars = el => {
        if (!el || !el.style || typeof el.style.removeProperty !== 'function') return;
        el.style.removeProperty('--dust-origin-x');
        el.style.removeProperty('--dust-origin-y');
      };

      const overlay = document.createElement('div');
      overlay.className = 'fiber-dust-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      applyOriginVars(overlay, originPoint);
      if (overlay.style && typeof overlay.style.setProperty === 'function') {
        overlay.style.setProperty('--dust-crest-x', `${crestX}px`);
        overlay.style.setProperty('--dust-crest-y', `${crestY}px`);
      }

      const canvas = document.createElement('canvas');
      canvas.className = 'fiber-dust-canvas';
      overlay.appendChild(canvas);

      const rippleOut = document.createElement('span');
      rippleOut.className = 'fiber-dust-ripple';
      overlay.appendChild(rippleOut);

      const crest = document.createElement('div');
      crest.className = 'fiber-dust-crest';
      crest.innerHTML = `<div class="fiber-dust-crest-ring"><img src="/assets/fiberops-logo.png" alt="" /></div>${options.label ? `<span class="fiber-dust-crest-label">${esc(options.label)}</span>` : ''}`;
      overlay.appendChild(crest);
      document.body.appendChild(overlay);

      let enterEl = null;
      try {
        if (exitEl) {
          applyOriginVars(exitEl, originPoint);
          exitEl.classList.add('fiber-dust-disintegrate');
        }
        await playDustCanvas(canvas, 'out', exitRect, originPoint, outDuration);
        if (exitEl) {
          exitEl.classList.remove('fiber-dust-disintegrate');
          clearOriginVars(exitEl);
        }

        renderNextFn();

        enterEl = (options.enterSelector && document.querySelector(options.enterSelector)) || document.getElementById('app');
        const enterRect = enterEl && typeof enterEl.getBoundingClientRect === 'function' ? enterEl.getBoundingClientRect() : null;
        if (enterEl) {
          applyOriginVars(enterEl, originPoint);
          enterEl.classList.remove('fiber-dust-disintegrate');
          enterEl.classList.add('fiber-dust-reform');
        }
        const rippleIn = document.createElement('span');
        rippleIn.className = 'fiber-dust-ripple is-reform';
        overlay.appendChild(rippleIn);

        await playDustCanvas(canvas, 'in', enterRect, originPoint, inDuration);
        if (enterEl) {
          enterEl.classList.remove('fiber-dust-reform');
          clearOriginVars(enterEl);
        }
      } finally {
        if (exitEl) { exitEl.classList.remove('fiber-dust-disintegrate'); clearOriginVars(exitEl); }
        if (enterEl) { enterEl.classList.remove('fiber-dust-reform'); clearOriginVars(enterEl); }
        overlay.remove();
        isDustTransitionRunning = false;
      }
    }

    // =========================================================================
    // RANDOM WELCOME / FAREWELL MESSAGES & DASHBOARD GREETING PANEL
    // =========================================================================
    let lastLoginGreetingIndex = -1;
    let lastLogoutGreetingIndex = -1;
    let dashboardGreetingIndex = 0;
    let dashboardGreetingTimer = null;
    let dashboardGreetingCache = [];
    const DASHBOARD_GREETING_INTERVAL_MS = 6500;

    function getDaypartGreeting(date = new Date()) {
      const hour = date.getHours();
      if (hour < 12) return 'Good Morning';
      if (hour < 17) return 'Good Afternoon';
      return 'Good Evening';
    }

    function getFirstName(user) {
      const raw = String(user?.name || '').trim();
      if (!raw) return 'there';
      return raw.split(/\s+/)[0];
    }

    function pickNonRepeatingIndex(length, lastIdx) {
      if (length <= 1) return 0;
      let idx = Math.floor(Math.random() * length);
      if (idx === lastIdx) idx = (idx + 1 + Math.floor(Math.random() * (length - 1))) % length;
      return idx;
    }

    function getRandomLoginMessage(user) {
      const name = getFirstName(user);
      const daypart = getDaypartGreeting();
      const messages = [
        `${daypart}, ${name}! Ready to roll?`,
        `Let's get back to work, ${name}!`,
        `Welcome back, ${name} — let's make it a great shift.`,
        `Hey ${name}, good to see you online!`,
        `Coffee ready, ${name}? Your workspace is set.`,
        `Fresh start, ${name} — let's keep things moving.`,
        `Back in action, ${name}! Let's knock out today.`,
        `${daypart}, ${name}! Hope today's treating you well.`,
        `All systems green, ${name}. Let's dive in!`,
        `Hey ${name}, glad you're here — let's do this.`
      ];
      lastLoginGreetingIndex = pickNonRepeatingIndex(messages.length, lastLoginGreetingIndex);
      return messages[lastLoginGreetingIndex];
    }

    function getRandomLogoutMessage(user) {
      const name = getFirstName(user);
      const messages = [
        `See you soon, ${name}!`,
        `Great work today, ${name} — catch you next shift.`,
        `Signing off, ${name}. Enjoy your break!`,
        `All wrapped up, ${name}. Take it easy!`,
        `Until next time, ${name} — stay awesome.`,
        `Nice hustle, ${name}! Rest up and see you soon.`,
        `Have a great rest of your day, ${name}.`,
        `Take care, ${name}! Your work is safely saved.`,
        `Catch you later, ${name}!`
      ];
      lastLogoutGreetingIndex = pickNonRepeatingIndex(messages.length, lastLogoutGreetingIndex);
      return messages[lastLogoutGreetingIndex];
    }

    function buildDashboardEngagementMessages(user, metrics = {}) {
      const name = getFirstName(user);
      const daypart = getDaypartGreeting();
      const todoPending = typeof getMyTodoTasks === 'function'
        ? getMyTodoTasks().filter(item => item.task.status !== 'Completed').length
        : 0;
      const openPunch = user && typeof getOpenPunch === 'function' ? getOpenPunch(user.id) : null;
      const totalJobs = Number(metrics.totalJobs || 0);
      const deliveredJobs = Number(metrics.deliveredJobs || 0);
      const completionPct = Number(metrics.completionPct || 0);
      const doubtTasks = Number(metrics.doubtTasks || 0);

      const pool = [
        { tag: daypart, text: `${daypart}, ${name}! Small steady steps turn big projects into wins.` },
        { tag: 'Focus', text: `Let's get back to work, ${name} — clear one priority at a time.` },
        { tag: 'Team Pulse', text: `${completionPct}% of all tasks are completed across ${totalJobs} active and archived jobs.` },
        { tag: 'Check-In', text: openPunch ? `You're clocked in and rolling, ${name}. Remember to stretch and hydrate!` : `Not clocked in yet? Hit Punch In whenever your shift begins.` },
        { tag: 'Momentum', text: deliveredJobs > 0 ? `${deliveredJobs} project${deliveredJobs === 1 ? ' is' : 's are'} already delivered. Awesome team effort!` : `Every task moved forward today gets the first delivery across the line.` },
        { tag: 'My To-Do', text: todoPending > 0 ? `You have ${todoPending} pending task${todoPending === 1 ? '' : 's'} waiting in My To-Do.` : `Inbox zero vibes! You have no pending items in My To-Do right now.` },
        { tag: 'Tip', text: `Pro tip: Press Alt+Q anytime for FiberOps Quick Links or Ctrl+K to jump straight to any job.` },
        { tag: 'Good Vibes', text: `A clear update note saves a teammate ten minutes later. Thanks for keeping everyone in sync!` }
      ];
      if (doubtTasks > 0) {
        pool.splice(2, 0, {
          tag: 'Heads Up',
          text: `${doubtTasks} open doubt or query item${doubtTasks === 1 ? '' : 's'} could use a quick look from the team.`
        });
      }
      return pool;
    }

    function renderDashboardGreetingPanel(user, metrics = {}) {
      if (!user) return '';
      const name = getFirstName(user);
      const daypart = getDaypartGreeting();
      const dateStr = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const messages = buildDashboardEngagementMessages(user, metrics);
      dashboardGreetingCache = messages;
      if (dashboardGreetingIndex >= messages.length) dashboardGreetingIndex = 0;
      const current = messages[dashboardGreetingIndex] || messages[0];
      const iconName = daypart === 'Good Morning' ? 'sunrise' : daypart === 'Good Afternoon' ? 'sun' : 'moon-star';
      const todoPending = typeof getMyTodoTasks === 'function'
        ? getMyTodoTasks().filter(item => item.task.status !== 'Completed').length
        : 0;
      const doubtTasks = Number(metrics.doubtTasks || 0);
      return `
        <section id="dashboard-greeting-panel" class="fiber-greeting-panel" aria-label="Welcome and live team messages">
          <div class="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
            <div class="flex items-start gap-3.5 min-w-0 flex-1">
              <span class="fiber-greeting-icon" aria-hidden="true">
                <i data-lucide="${iconName}" class="w-5 h-5"></i>
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span class="fiber-greeting-kicker">${esc(dateStr)}</span>
                </div>
                <h3 class="fiber-greeting-title mt-0.5">${esc(daypart)}, ${esc(name)}</h3>
                <div class="fiber-greeting-stage" aria-live="polite">
                  <span id="dash-greeting-tag" class="fiber-greeting-tag">${esc(current.tag)}</span>
                  <p id="dash-greeting-text" class="fiber-greeting-msg truncate sm:whitespace-normal">${esc(current.text)}</p>
                </div>
              </div>
            </div>
            ${(todoPending > 0 || doubtTasks > 0) ? `
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                ${todoPending > 0 ? `<button type="button" id="dash-greeting-todo-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer"><i data-lucide="list-checks" class="w-3.5 h-3.5"></i><span>My To-Do (${todoPending})</span></button>` : ''}
                ${doubtTasks > 0 ? `<button type="button" id="dash-greeting-doubt-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-700 dark:text-amber-300 text-xs font-semibold transition cursor-pointer"><i data-lucide="alert-circle" class="w-3.5 h-3.5"></i><span>${doubtTasks} Doubt${doubtTasks === 1 ? '' : 's'}</span></button>` : ''}
              </div>
            ` : ''}
          </div>
        </section>
      `;
    }

    function stopDashboardGreetingCycle() {
      if (dashboardGreetingTimer) {
        clearInterval(dashboardGreetingTimer);
        dashboardGreetingTimer = null;
      }
    }

    function advanceDashboardGreeting(step = 1) {
      const panel = document.getElementById('dashboard-greeting-panel');
      if (!panel || state.activeTab !== 'dashboard') {
        stopDashboardGreetingCycle();
        return;
      }
      if (!dashboardGreetingCache.length) return;
      dashboardGreetingIndex = (dashboardGreetingIndex + step + dashboardGreetingCache.length) % dashboardGreetingCache.length;
      const item = dashboardGreetingCache[dashboardGreetingIndex];
      const tagEl = document.getElementById('dash-greeting-tag');
      const textEl = document.getElementById('dash-greeting-text');
      if (tagEl) tagEl.textContent = item.tag;
      if (textEl) {
        textEl.classList.remove('is-entering');
        void textEl.offsetWidth;
        textEl.textContent = item.text;
        textEl.classList.add('is-entering');
      }
    }

    function startDashboardGreetingCycle() {
      stopDashboardGreetingCycle();
      const panel = document.getElementById('dashboard-greeting-panel');
      if (!panel || state.activeTab !== 'dashboard') return;
      const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (reducedMotion) return;
      dashboardGreetingTimer = setInterval(() => advanceDashboardGreeting(1), DASHBOARD_GREETING_INTERVAL_MS);
    }

    function bindDashboardGreetingPanel() {
      const panel = document.getElementById('dashboard-greeting-panel');
      if (!panel) {
        stopDashboardGreetingCycle();
        return;
      }
      const todoBtn = document.getElementById('dash-greeting-todo-btn');
      const doubtBtn = document.getElementById('dash-greeting-doubt-btn');
      if (todoBtn) {
        todoBtn.onclick = () => {
          state.activeTab = 'todo';
          persistViewState();
          render({ fromTabSwitch: true });
        };
      }
      if (doubtBtn) {
        doubtBtn.onclick = () => openBlockerQueueModal();
      }
      startDashboardGreetingCycle();
    }

    // =========================================================================
    // INTERNAL CHATBOX, BOARDROOM & MESSAGES TAB (15-DAY AUTO-DISPOSAL)
    // Supports @User, #Job (click opens Job Tasks), !Task (click opens Task),
    // images (compressed + lightbox), emojis, and real-time Socket.IO sync.
    // =========================================================================
    const CHAT_BOARDROOM_ID = 'boardroom';
    const CHAT_EMOJI_LIST = [
      '😀', '😄', '😁', '😊', '😍', '🤩', '😎', '🤔',
      '🙌', '👏', '👍', '👎', '🤝', '🙏', '🔥', '🚀',
      '✅', '⚠️', '❗', '❓', '📌', '📍', '🛠️', '⚡',
      '🎉', '💯', '☕', '💡', '📊', '📁', '🕒', '💬',
      '❤️', '💙', '👀', '😅', '🤗', '🥳', '💪', '🌟'
    ];
    const chatState = {
      loaded: false,
      loading: false,
      retentionDays: 15,
      messages: [],
      reads: {},
      unreadTotal: 0,
      unreadByChannel: {},
      activeChannelId: CHAT_BOARDROOM_ID,
      widgetOpen: false,
      mobileThreadOpen: false,
      searchQuery: '',
      widgetSearchQuery: '',
      widgetSearchOpen: false,
      incomingPeek: null,
      incomingPeekTimer: null,
      sending: false,
      pickerOpen: { widget: '', page: '', peek: '' },
      mentionState: { widget: null, page: null, peek: null },
      drafts: {
        widget: { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false },
        page: { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false },
        peek: { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false }
      }
    };

    function chatDmChannelId(userA, userB) {
      const a = String(userA || '').trim();
      const b = String(userB || '').trim();
      if (!a || !b || a === b) return '';
      return `dm:${[a, b].sort((x, y) => x.localeCompare(y)).join('__')}`;
    }

    function getChatPartnerFromChannel(channelId) {
      const u = getCurrentUser();
      if (!u || !channelId || !channelId.startsWith('dm:')) return null;
      const parts = channelId.slice(3).split('__');
      const otherId = parts.find(id => id !== u.id) || '';
      return (state.users || []).find(item => item.id === otherId) || null;
    }

    function getChatDraft(surface) {
      const key = surface === 'widget' ? 'widget' : surface === 'peek' ? 'peek' : 'page';
      if (!chatState.drafts[key]) {
        chatState.drafts[key] = { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false };
      }
      return chatState.drafts[key];
    }

    function recomputeChatUnread() {
      const u = getCurrentUser();
      const myId = u ? u.id : '';
      const reads = chatState.reads || {};
      const byChannel = {};
      let total = 0;
      for (const msg of chatState.messages) {
        if (!msg || !msg.channelId || msg.senderId === myId) continue;
        const msgMs = Date.parse(msg.createdAt || '');
        const readMs = Date.parse(reads[msg.channelId] || '');
        if (!Number.isFinite(msgMs)) continue;
        if (!Number.isFinite(readMs) || msgMs > readMs) {
          byChannel[msg.channelId] = (byChannel[msg.channelId] || 0) + 1;
          total += 1;
        }
      }
      chatState.unreadByChannel = byChannel;
      chatState.unreadTotal = total;
      updateChatUnreadBadges();
    }

    function updateChatUnreadBadges() {
      const total = Number(chatState.unreadTotal || 0);
      document.querySelectorAll('[data-header-chat-count]').forEach(el => {
        el.textContent = total > 99 ? '99+' : String(total);
        el.classList.toggle('hidden', total <= 0);
      });
      const fabBadge = document.getElementById('fiber-chat-fab-badge');
      if (fabBadge) {
        fabBadge.textContent = total > 99 ? '99+' : String(total);
        fabBadge.classList.toggle('hidden', total <= 0);
      }
    }

    function resetChatState() {
      chatState.loaded = false;
      chatState.loading = false;
      chatState.messages = [];
      chatState.reads = {};
      chatState.unreadTotal = 0;
      chatState.unreadByChannel = {};
      chatState.activeChannelId = CHAT_BOARDROOM_ID;
      chatState.widgetOpen = false;
      chatState.mobileThreadOpen = false;
      chatState.widgetSearchQuery = '';
      chatState.widgetSearchOpen = false;
      if (chatState.incomingPeekTimer) { clearTimeout(chatState.incomingPeekTimer); chatState.incomingPeekTimer = null; }
      chatState.incomingPeek = null;
      chatState.sending = false;
      chatState.pickerOpen = { widget: '', page: '', peek: '' };
      chatState.mentionState = { widget: null, page: null, peek: null };
      chatState.drafts = {
        widget: { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false },
        page: { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false },
        peek: { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false }
      };
      const fab = document.getElementById('fiber-chat-fab');
      const widget = document.getElementById('fiber-chat-widget');
      const peek = document.getElementById('fiber-chat-incoming-peek');
      if (fab) fab.classList.add('hidden');
      if (widget) widget.classList.add('hidden');
      if (peek) peek.classList.add('hidden');
      document.querySelector('.fiber-chat-lightbox')?.remove();
      updateChatUnreadBadges();
    }

    function chatDaysRemaining(expiresAtIso) {
      const exp = Date.parse(expiresAtIso || '');
      if (!Number.isFinite(exp)) return chatState.retentionDays || 15;
      const diffMs = exp - Date.now();
      if (diffMs <= 0) return 0;
      return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
    }

    function chatDisposalLabel(expiresAtIso) {
      const days = chatDaysRemaining(expiresAtIso);
      if (days <= 0) return 'Disposes soon';
      if (days === 1) return 'Disposes in 1d';
      return `Disposes in ${days}d`;
    }

    function formatChatTime(iso) {
      const d = new Date(iso || '');
      if (Number.isNaN(d.getTime())) return '';
      const today = new Date();
      const sameDay = d.toDateString() === today.toDateString();
      const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return sameDay ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${time}`;
    }

    function isUserMentionedInMessage(msg, user) {
      if (!msg || !user || msg.senderId === user.id) return false;
      if (msg.mentionEveryone && msg.channelType === 'boardroom') return true;
      if (Array.isArray(msg.mentions) && msg.mentions.some(m => m && m.id === user.id)) return true;
      return false;
    }

    function formatChatMessageHtml(msg) {
      const raw = String(msg?.text || '');
      if (!raw) return '';
      const tokens = [];
      const addToken = html => {
        const key = `\u0000CHAT_TOK_${tokens.length}\u0000`;
        tokens.push({ key, html });
        return key;
      };
      let escaped = esc(raw);

      // Replace verified !Task mentions first (longest first to avoid partial collisions)
      const taskRefs = [...(Array.isArray(msg?.taskMentions) ? msg.taskMentions : [])]
        .filter(t => t && t.jobId && t.taskId && t.taskName)
        .sort((a, b) => b.taskName.length - a.taskName.length);
      for (const ref of taskRefs) {
        const needle = `!${esc(ref.taskName)}`;
        const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        escaped = escaped.replace(re, matched => addToken(
          `<button type="button" class="fiber-chat-task-token" data-chat-jump-task="${esc(ref.jobId)}:::${esc(ref.taskId)}" title="Open task ${esc(ref.taskName)} in #${esc(ref.projectNumber || 'job')}">${matched}</button>`
        ));
      }

      // Replace verified #Job mentions (clickable -> opens that Job's tasks!)
      const jobRefs = [...(Array.isArray(msg?.jobMentions) ? msg.jobMentions : [])]
        .filter(j => j && j.id && j.projectNumber)
        .sort((a, b) => b.projectNumber.length - a.projectNumber.length);
      for (const ref of jobRefs) {
        const needle = `#${esc(ref.projectNumber)}`;
        const re = new RegExp(`${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`, 'gi');
        escaped = escaped.replace(re, matched => addToken(
          `<button type="button" class="fiber-chat-job-token" data-chat-jump-job="${esc(ref.id)}" title="Open Job #${esc(ref.projectNumber)} tasks">${matched}</button>`
        ));
      }

      // Also link any live job projectNumber typed with # even if matched client-side
      if (escaped.includes('#')) {
        for (const job of state.jobs || []) {
          if (!job || !job.id || !job.projectNumber) continue;
          const needle = `#${esc(job.projectNumber)}`;
          if (!escaped.toLowerCase().includes(needle.toLowerCase())) continue;
          const re = new RegExp(`${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`, 'gi');
          escaped = escaped.replace(re, matched => addToken(
            `<button type="button" class="fiber-chat-job-token" data-chat-jump-job="${esc(job.id)}" title="Open Job #${esc(job.projectNumber)} tasks">${matched}</button>`
          ));
        }
      }

      // Replace @Everyone priority mention in BoardRoom
      if (msg?.channelType === 'boardroom' || msg?.mentionEveryone) {
        escaped = escaped.replace(/(^|[\s(])(@everyone)(?![A-Za-z0-9_])/gi, (full, pre, matched) => (
          `${pre}${addToken(`<span class="fiber-chat-everyone-token" title="Priority alert sent to all team members">${matched}</span>`)}`
        ));
      }

      // Replace verified @User mentions
      const userRefs = [...(Array.isArray(msg?.mentions) ? msg.mentions : [])]
        .filter(u => u && u.id && u.name)
        .sort((a, b) => b.name.length - a.name.length);
      for (const ref of userRefs) {
        const first = String(ref.name).trim().split(/\s+/)[0] || '';
        const candidates = [ref.name, first].filter(Boolean).map(v => `@${esc(v)}`);
        for (const c of candidates) {
          const re = new RegExp(`${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'gi');
          escaped = escaped.replace(re, matched => addToken(
            `<span class="fiber-chat-mention-token" data-chat-jump-user="${esc(ref.id)}" title="${esc(ref.name)}">${matched}</span>`
          ));
        }
      }

      // Preserve line breaks cleanly
      escaped = escaped.replace(/\n/g, '<br />');
      for (const tok of tokens) {
        escaped = escaped.split(tok.key).join(tok.html);
      }
      return escaped;
    }

    async function fetchChatMessages({ silent = false } = {}) {
      if (!currentSessionUser || chatState.loading) return;
      chatState.loading = true;
      try {
        const data = await apiRequest('/api/chat/messages');
        chatState.retentionDays = Number(data.retentionDays || 15);
        chatState.messages = Array.isArray(data.messages) ? data.messages : [];
        chatState.reads = data.reads && typeof data.reads === 'object' ? data.reads : {};
        chatState.loaded = true;
        recomputeChatUnread();
        refreshOpenChatViews({ scrollBottom: true });
      } catch (error) {
        if (!silent) showToast(error.message || 'Unable to load messages.', 'error');
      } finally {
        chatState.loading = false;
      }
    }

    async function markChatChannelRead(channelId) {
      if (!currentSessionUser || !channelId) return;
      const nowIso = new Date().toISOString();
      chatState.reads = { ...(chatState.reads || {}), [channelId]: nowIso };
      recomputeChatUnread();
      try {
        const res = await apiRequest('/api/chat/read', {
          method: 'POST',
          body: JSON.stringify({ channelId })
        });
        if (res && res.reads) {
          chatState.reads = res.reads;
          recomputeChatUnread();
        }
      } catch (_) { /* Non-fatal read sync */ }
    }

    function handleIncomingChatMessage(payload) {
      const msg = payload && payload.message;
      if (!msg || !msg.id) return;
      if (chatState.messages.some(item => item && item.id === msg.id)) return; // idempotent guard
      chatState.messages.push(msg);
      if (chatState.messages.length > 1000) chatState.messages = chatState.messages.slice(chatState.messages.length - 1000);
      const u = getCurrentUser();
      const viewingChannel = (state.activeTab === 'messages' || chatState.widgetOpen) && chatState.activeChannelId === msg.channelId;
      if (viewingChannel && u && msg.senderId !== u.id) {
        void markChatChannelRead(msg.channelId);
      } else {
        recomputeChatUnread();
        if (u && msg.senderId !== u.id) {
          const isMention = isUserMentionedInMessage(msg, u);
          if (!chatState.widgetOpen && state.activeTab !== 'messages') {
            showIncomingChatPeek(msg);
          } else if (isMention || msg.channelType === 'dm') {
            showToast(
              msg.channelType === 'dm'
                ? `💬 ${msg.senderName}: ${(msg.text || 'Sent an image').slice(0, 60)}`
                : msg.mentionEveryone
                  ? `📢 ${msg.senderName} mentioned @Everyone in BoardRoom`
                  : `🔔 ${msg.senderName} mentioned you in BoardRoom`,
              'info'
            );
          }
        }
      }
      refreshOpenChatViews({ scrollBottom: viewingChannel });
    }

    function handleDeletedChatMessage(payload) {
      const id = payload && payload.id;
      if (!id) return;
      const before = chatState.messages.length;
      chatState.messages = chatState.messages.filter(item => item && item.id !== id);
      if (chatState.messages.length !== before) {
        recomputeChatUnread();
        refreshOpenChatViews({ scrollBottom: false });
      }
    }

    function handlePrunedChatMessages(payload) {
      const cutoffMs = Date.parse(payload && payload.cutoffIso || '');
      if (!Number.isFinite(cutoffMs)) return;
      chatState.messages = chatState.messages.filter(item => {
        const ms = Date.parse(item && item.createdAt || '');
        return Number.isFinite(ms) && ms >= cutoffMs;
      });
      recomputeChatUnread();
      refreshOpenChatViews({ scrollBottom: false });
    }

    function compressImageFile(file) {
      return new Promise((resolve, reject) => {
        const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
        if (!file || !allowed.includes(file.type)) {
          reject(new Error('Please choose a PNG, JPG, WEBP, or GIF image.'));
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the selected image.'));
        reader.onload = () => {
          const rawDataUrl = String(reader.result || '');
          // Preserve animated GIFs directly if within size cap
          if (file.type === 'image/gif' && rawDataUrl.length <= 1650000) {
            resolve({ imageData: rawDataUrl, imageName: file.name || 'image.gif' });
            return;
          }
          if (rawDataUrl.length <= 450000) {
            resolve({ imageData: rawDataUrl, imageName: file.name || 'image.png' });
            return;
          }
          const img = new Image();
          img.onerror = () => reject(new Error('Could not process that image file.'));
          img.onload = () => {
            const maxDim = 1280;
            const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) { resolve({ imageData: rawDataUrl, imageName: file.name || 'image.jpg' }); return; }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            let out = canvas.toDataURL('image/webp', 0.82);
            if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', 0.82);
            if (out.length > 1700000) out = canvas.toDataURL('image/jpeg', 0.65);
            if (out.length > 1700000) {
              reject(new Error('Image is still too large after compression. Try a smaller photo.'));
              return;
            }
            resolve({ imageData: out, imageName: file.name || 'image.jpg' });
          };
          img.src = rawDataUrl;
        };
        reader.readAsDataURL(file);
      });
    }

    function openChatLightbox(src, title = '') {
      if (!src) return;
      document.querySelector('.fiber-chat-lightbox')?.remove();
      const box = document.createElement('div');
      box.className = 'fiber-chat-lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', title || 'Chat image preview');
      box.innerHTML = `
        <img src="${esc(src)}" alt="${esc(title || 'Shared image')}" />
        <div class="mt-3 flex items-center gap-3 text-xs text-slate-200">
          ${title ? `<span class="opacity-85">${esc(title)}</span>` : ''}
          <button type="button" class="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold">Close</button>
        </div>
      `;
      box.addEventListener('click', event => {
        if (event.target === box || event.target.tagName === 'BUTTON') box.remove();
      });
      document.body.appendChild(box);
    }

    function renderChatMessagesStreamHtml(channelId) {
      const u = getCurrentUser();
      const myId = u ? u.id : '';
      const list = chatState.messages.filter(msg => msg && msg.channelId === channelId);
      if (!list.length) {
        const isBoard = channelId === CHAT_BOARDROOM_ID;
        return `
          <div class="m-auto text-center px-6 py-10 max-w-xs">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-blue-500/10 text-blue-600 dark:text-sky-400 flex items-center justify-center mb-3">
              <i data-lucide="${isBoard ? 'messages-square' : 'message-circle'}" class="w-6 h-6"></i>
            </div>
            <p class="text-sm font-bold text-slate-800 dark:text-slate-100">${isBoard ? 'Welcome to BoardRoom' : 'Start a conversation'}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Type <strong>@</strong> for people, <strong>#</strong> for jobs, or <strong>!</strong> for tasks. Messages &amp; images auto-dispose after ${chatState.retentionDays} days.</p>
          </div>
        `;
      }
      return list.map(msg => {
        const isSelf = msg.senderId === myId;
        const isMention = isUserMentionedInMessage(msg, u);
        const canDelete = isSelf || (u && u.role === 'Admin');
        const senderUser = (state.users || []).find(item => item.id === msg.senderId) || {
          id: msg.senderId,
          name: msg.senderName || 'User',
          initials: msg.senderInitials || ''
        };
        return `
          <div class="fiber-chat-row ${isSelf ? 'is-self' : ''} ${isMention ? 'is-mention' : ''} ${msg.mentionEveryone ? 'is-everyone' : ''}" data-chat-msg-id="${esc(msg.id)}">
            ${!isSelf ? `<span class="shrink-0">${avatarMarkup(senderUser, 'w-7 h-7')}</span>` : ''}
            <div class="min-w-0">
              ${!isSelf ? `<p class="text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1 px-1">${esc(msg.senderName || 'Teammate')} <span class="font-medium opacity-75">· ${esc(msg.senderRole || '')}</span>${msg.mentionEveryone ? ' <span class="text-rose-600 dark:text-rose-400 font-extrabold">· Priority</span>' : ''}</p>` : ''}
              <div class="fiber-chat-bubble">
                ${msg.text ? `<div>${formatChatMessageHtml(msg)}</div>` : ''}
                ${msg.imageData ? `<img src="${esc(msg.imageData)}" alt="${esc(msg.imageName || 'Shared image')}" class="fiber-chat-image" data-chat-lightbox-name="${esc(msg.imageName || '')}" loading="lazy" />` : ''}
              </div>
              <div class="fiber-chat-meta">
                <span>${esc(formatChatTime(msg.createdAt))}</span>
                <span>·</span>
                <span title="Automatically deleted after ${chatState.retentionDays} days">${esc(chatDisposalLabel(msg.expiresAt))}</span>
                ${canDelete ? `<button type="button" class="fiber-chat-delete-btn" data-chat-delete="${esc(msg.id)}">Delete</button>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    function detectChatMentionToken(text, cursorPos) {
      const pos = typeof cursorPos === 'number' ? cursorPos : String(text || '').length;
      const before = String(text || '').slice(0, pos);
      const match = before.match(/(^|[\s(,])([@#!])([^\s@#!]{0,36})$/);
      if (!match) return null;
      return {
        trigger: match[2],
        query: match[3] || '',
        startIndex: before.length - match[3].length - 1,
        endIndex: pos,
        selectedIndex: 0
      };
    }

    function getMentionSuggestions(trigger, query, channelIdOverride = '') {
      const q = String(query || '').trim().toLowerCase();
      const u = getCurrentUser();
      const targetChannelId = channelIdOverride || chatState.activeChannelId;
      if (trigger === '@') {
        const isBoard = targetChannelId === CHAT_BOARDROOM_ID;
        const enabledOthers = (state.users || []).filter(item => item && item.enabled !== false && (!u || item.id !== u.id));
        const everyoneOption = isBoard && (!q || 'everyone'.startsWith(q) || 'all'.startsWith(q))
          ? [{
              type: 'everyone',
              id: 'everyone',
              insert: '@Everyone ',
              title: '@Everyone',
              sub: `Priority push notification to all ${enabledOthers.length} teammates`
            }]
          : [];
        const userOptions = enabledOthers
          .filter(item => !q || String(item.name || '').toLowerCase().includes(q) || String(item.employeeId || '').toLowerCase().includes(q))
          .slice(0, 8)
          .map(item => ({
            type: 'user',
            id: item.id,
            insert: `@${String(item.name || '').trim().split(/\s+/)[0]} `,
            title: item.name,
            sub: `${item.employeeId || ''} · ${item.role || ''}`
          }));
        return [...everyoneOption, ...userOptions];
      }
      if (trigger === '#') {
        return (state.jobs || [])
          .filter(job => job && job.id && job.projectNumber)
          .filter(job => !q || String(job.projectNumber || '').toLowerCase().includes(q) || String(job.cityName || '').toLowerCase().includes(q) || String(job.state || '').toLowerCase().includes(q))
          .slice(0, 8)
          .map(job => ({
            type: 'job',
            id: job.id,
            insert: `#${job.projectNumber} `,
            title: `#${job.projectNumber}`,
            sub: `${job.cityName || ''}${job.state ? `, ${job.state}` : ''} · ${(job.tasks || []).length} tasks`
          }));
      }
      if (trigger === '!') {
        const out = [];
        for (const job of state.jobs || []) {
          if (!job || !Array.isArray(job.tasks)) continue;
          for (const task of job.tasks) {
            if (!task || !task.id || !task.name) continue;
            const hay = `${task.name} ${job.projectNumber}`.toLowerCase();
            if (q && !hay.includes(q)) continue;
            out.push({
              type: 'task',
              jobId: job.id,
              taskId: task.id,
              insert: `!${task.name} `,
              title: `!${task.name}`,
              sub: `Job #${job.projectNumber} · ${task.status || 'Not Started'}`
            });
            if (out.length >= 10) return out;
          }
        }
        return out;
      }
      return [];
    }

    function extractImageFromClipboard(event) {
      const cd = event && event.clipboardData;
      if (!cd) return null;
      if (cd.items && cd.items.length) {
        for (const item of cd.items) {
          if (item && item.type && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) return file;
          }
        }
      }
      if (cd.files && cd.files.length) {
        for (const file of cd.files) {
          if (file && file.type && file.type.startsWith('image/')) return file;
        }
      }
      return null;
    }

    function renderChatComposerHtml(surface) {
      const draft = getChatDraft(surface);
      const isBoard = chatState.activeChannelId === CHAT_BOARDROOM_ID;
      const partner = isBoard ? null : getChatPartnerFromChannel(chatState.activeChannelId);
      const placeholder = isBoard
        ? 'Message BoardRoom… @user @Everyone #job !task or paste image'
        : `Message ${partner ? partner.name : 'teammate'}… #job !task or paste image`;
      return `
        <div class="fiber-chat-composer" data-chat-surface="${surface}">
          <div id="chat-popover-${surface}" class="fiber-chat-popover hidden"></div>
          ${draft.imageData ? `
            <div class="fiber-chat-preview-bar" id="chat-img-preview-${surface}">
              <div class="flex items-center gap-2 min-w-0">
                <img src="${esc(draft.imageData)}" alt="Preview" class="w-10 h-10 rounded-lg object-cover border border-slate-300/60" />
                <span class="text-xs font-semibold truncate">${esc(draft.imageName || 'Image ready')}</span>
              </div>
              <button type="button" class="fiber-chat-icon-btn" data-chat-remove-img="${surface}" title="Remove image" aria-label="Remove image"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
          ` : ''}
          <div class="flex items-end gap-1.5">
            <button type="button" class="fiber-chat-icon-btn shrink-0 mb-0.5" data-chat-tool="emoji" data-chat-surface="${surface}" title="Insert emoji" aria-label="Insert emoji"><i data-lucide="smile" class="w-4 h-4"></i></button>
            <button type="button" class="fiber-chat-icon-btn shrink-0 mb-0.5" data-chat-tool="image" data-chat-surface="${surface}" title="Attach image (or Ctrl+V paste in box)" aria-label="Attach image"><i data-lucide="image-plus" class="w-4 h-4"></i></button>
            <input type="file" id="chat-file-${surface}" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" />
            <textarea id="chat-input-${surface}" class="fiber-chat-input" rows="1" maxlength="2000" placeholder="${esc(placeholder)}">${esc(draft.text)}</textarea>
            <button type="button" id="chat-send-${surface}" class="fiber-chat-send-btn" title="Send message (15d auto-dispose)" aria-label="Send message" ${chatState.sending ? 'disabled' : ''}>
              <i data-lucide="send-horizontal" class="w-4 h-4"></i>
            </button>
          </div>
        </div>
      `;
    }

    function moveChatMentionSelection(surface, delta) {
      const pop = document.getElementById(`chat-popover-${surface}`);
      const mState = chatState.mentionState[surface];
      if (!pop || !mState || pop.classList.contains('hidden')) return false;
      const btns = Array.from(pop.querySelectorAll('[data-chat-mention-idx]'));
      if (!btns.length) return false;
      const current = Number(mState.selectedIndex || 0);
      const next = (current + delta + btns.length) % btns.length;
      mState.selectedIndex = next;
      btns.forEach((btn, idx) => btn.classList.toggle('is-selected', idx === next));
      btns[next]?.scrollIntoView({ block: 'nearest' });
      return true;
    }

    function renderChatPopover(surface, options = {}) {
      const pop = document.getElementById(`chat-popover-${surface}`);
      if (!pop) return;
      const inputId = options.inputId || `chat-input-${surface}`;
      const channelId = options.channelId || chatState.activeChannelId;
      const mode = chatState.pickerOpen[surface];
      if (mode === 'emoji') {
        pop.innerHTML = `
          <div class="flex items-center justify-between mb-1.5 px-1">
            <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Pick an emoji</span>
            <button type="button" class="text-[11px] font-semibold text-blue-600 dark:text-sky-400" data-chat-close-pop="${surface}">Close</button>
          </div>
          <div class="fiber-emoji-grid">
            ${CHAT_EMOJI_LIST.map(em => `<button type="button" class="fiber-emoji-btn" data-chat-emoji="${em}" data-chat-surface="${surface}">${em}</button>`).join('')}
          </div>
        `;
        pop.classList.remove('hidden');
        pop.querySelector('[data-chat-close-pop]')?.addEventListener('click', () => { chatState.pickerOpen[surface] = ''; pop.classList.add('hidden'); });
        pop.querySelectorAll('[data-chat-emoji]').forEach(btn => {
          btn.onclick = () => {
            const input = document.getElementById(inputId);
            const draft = getChatDraft(surface);
            const em = btn.dataset.chatEmoji || '';
            if (input) {
              const start = input.selectionStart ?? input.value.length;
              const end = input.selectionEnd ?? start;
              input.value = `${input.value.slice(0, start)}${em}${input.value.slice(end)}`;
              draft.text = input.value;
              input.focus({ preventScroll: true });
              input.setSelectionRange(start + em.length, start + em.length);
            } else {
              draft.text += em;
            }
          };
        });
        return;
      }

      const mState = chatState.mentionState[surface];
      if (mState) {
        const items = getMentionSuggestions(mState.trigger, mState.query, channelId);
        const selIdx = Math.min(Math.max(0, Number(mState.selectedIndex || 0)), Math.max(0, items.length - 1));
        mState.selectedIndex = selIdx;
        const heading = mState.trigger === '@' ? 'Mention teammate' : mState.trigger === '#' ? 'Mention job (opens tasks on click)' : 'Mention task (opens task on click)';
        pop.innerHTML = `
          <div class="flex items-center justify-between mb-1 px-1">
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">${esc(heading)}</span>
            <span class="text-[10px] font-bold text-blue-600 dark:text-sky-400">${esc(mState.trigger)}</span>
          </div>
          ${items.length ? items.map((item, idx) => `
            <button type="button" class="fiber-mention-item ${idx === selIdx ? 'is-selected' : ''}" data-chat-mention-idx="${idx}">
              <span class="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-[11px] font-extrabold ${item.type === 'everyone' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : item.type === 'user' ? 'bg-blue-500/15 text-blue-600 dark:text-sky-400' : item.type === 'job' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-violet-500/15 text-violet-600 dark:text-violet-400'}">${item.type === 'everyone' ? '📢' : item.type === 'user' ? '@' : item.type === 'job' ? '#' : '!'}</span>
              <span class="min-w-0 flex-1">
                <strong class="block truncate">${esc(item.title)}</strong>
                <small class="block opacity-70 truncate">${esc(item.sub)}</small>
              </span>
            </button>
          `).join('') : `<p class="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">No matches found.</p>`}
        `;
        pop.classList.remove('hidden');
        pop.querySelectorAll('[data-chat-mention-idx]').forEach(btn => {
          btn.onclick = () => {
            const chosen = items[Number(btn.dataset.chatMentionIdx)];
            if (!chosen) return;
            const input = document.getElementById(inputId);
            const draft = getChatDraft(surface);
            if (!input) return;
            const before = input.value.slice(0, mState.startIndex);
            const after = input.value.slice(mState.endIndex);
            input.value = `${before}${chosen.insert}${after}`;
            draft.text = input.value;
            if (chosen.type === 'everyone') draft.mentionEveryone = true;
            if (chosen.type === 'user' && !draft.mentionIds.includes(chosen.id)) draft.mentionIds.push(chosen.id);
            if (chosen.type === 'job' && !draft.jobMentionIds.includes(chosen.id)) draft.jobMentionIds.push(chosen.id);
            if (chosen.type === 'task' && !draft.taskMentions.some(t => t.jobId === chosen.jobId && t.taskId === chosen.taskId)) {
              draft.taskMentions.push({ jobId: chosen.jobId, taskId: chosen.taskId });
            }
            chatState.mentionState[surface] = null;
            pop.classList.add('hidden');
            input.focus({ preventScroll: true });
            const caret = before.length + chosen.insert.length;
            input.setSelectionRange(caret, caret);
          };
        });
        return;
      }
      pop.classList.add('hidden');
    }

    async function sendChatMessage(surface) {
      if (chatState.sending || !currentSessionUser) return;
      const draft = getChatDraft(surface);
      const input = document.getElementById(`chat-input-${surface}`);
      const text = (input ? input.value : draft.text).trim();
      if (!text && !draft.imageData) return;

      const isBoard = chatState.activeChannelId === CHAT_BOARDROOM_ID;
      const partner = isBoard ? null : getChatPartnerFromChannel(chatState.activeChannelId);
      if (!isBoard && !partner) {
        showToast('Select a valid team member to message.', 'warn');
        return;
      }

      chatState.sending = true;
      const sendBtn = document.getElementById(`chat-send-${surface}`);
      if (sendBtn) sendBtn.disabled = true;
      try {
        const res = await apiRequest('/api/chat/messages', {
          method: 'POST',
          body: JSON.stringify({
            channelType: isBoard ? 'boardroom' : 'dm',
            recipientId: partner ? partner.id : '',
            text,
            imageData: draft.imageData,
            imageName: draft.imageName,
            mentionEveryone: Boolean(isBoard && (draft.mentionEveryone || /(?:^|[\s(])@everyone(?![a-z0-9_])/i.test(text))),
            mentionIds: draft.mentionIds,
            jobMentionIds: draft.jobMentionIds,
            taskMentions: draft.taskMentions
          })
        });
        draft.text = '';
        draft.imageData = '';
        draft.imageName = '';
        draft.mentionIds = [];
        draft.jobMentionIds = [];
        draft.taskMentions = [];
        draft.mentionEveryone = false;
        chatState.pickerOpen[surface] = '';
        chatState.mentionState[surface] = null;
        if (res && res.message && !chatState.messages.some(m => m.id === res.message.id)) {
          chatState.messages.push(res.message);
        }
        recomputeChatUnread();
        refreshOpenChatViews({ scrollBottom: true, focusSurface: surface });
      } catch (error) {
        showToast(error.message || 'Could not send message.', 'error');
      } finally {
        chatState.sending = false;
        const nextSendBtn = document.getElementById(`chat-send-${surface}`);
        if (nextSendBtn) nextSendBtn.disabled = false;
      }
    }

    function bindChatStreamInteractions(container, surface) {
      if (!container) return;
      // Clickable #Job mention -> opens that job's tasks immediately!
      container.querySelectorAll('[data-chat-jump-job]').forEach(btn => {
        btn.onclick = event => {
          event.stopPropagation();
          const jobId = btn.dataset.chatJumpJob;
          if (!jobId) return;
          if (surface === 'widget') {
            chatState.widgetOpen = false;
            syncChatFloatingVisibility();
          }
          openMonitoringJob(jobId);
        };
      });
      // Clickable !Task mention -> opens that exact job & highlights that task!
      container.querySelectorAll('[data-chat-jump-task]').forEach(btn => {
        btn.onclick = event => {
          event.stopPropagation();
          const [jobId, taskId] = String(btn.dataset.chatJumpTask || '').split(':::');
          if (!jobId || !taskId) return;
          if (surface === 'widget') {
            chatState.widgetOpen = false;
            syncChatFloatingVisibility();
          }
          openMonitoringTask(jobId, taskId);
        };
      });
      // Clickable @User mention -> jumps into DM with that teammate (when not self)
      container.querySelectorAll('[data-chat-jump-user]').forEach(el => {
        el.style.cursor = 'pointer';
        el.onclick = event => {
          event.stopPropagation();
          const targetId = el.dataset.chatJumpUser;
          const u = getCurrentUser();
          if (!targetId || !u || targetId === u.id) return;
          chatState.activeChannelId = chatDmChannelId(u.id, targetId);
          void markChatChannelRead(chatState.activeChannelId);
          refreshOpenChatViews({ scrollBottom: true, focusSurface: surface });
        };
      });
      // Clickable chat image -> lightbox zoom
      container.querySelectorAll('.fiber-chat-image').forEach(img => {
        img.onclick = () => openChatLightbox(img.src, img.dataset.chatLightboxName || 'Shared image');
      });
      // Delete own (or Admin) message
      container.querySelectorAll('[data-chat-delete]').forEach(btn => {
        btn.onclick = async () => {
          const msgId = btn.dataset.chatDelete;
          if (!msgId) return;
          if (!confirm('Delete this message for everyone?')) return;
          try {
            await apiRequest(`/api/chat/messages/${encodeURIComponent(msgId)}`, { method: 'DELETE' });
            chatState.messages = chatState.messages.filter(item => item && item.id !== msgId);
            recomputeChatUnread();
            refreshOpenChatViews({ scrollBottom: false });
          } catch (error) {
            showToast(error.message || 'Could not delete message.', 'error');
          }
        };
      });
    }

    function bindChatComposer(surface) {
      const input = document.getElementById(`chat-input-${surface}`);
      const sendBtn = document.getElementById(`chat-send-${surface}`);
      const fileInput = document.getElementById(`chat-file-${surface}`);
      const draft = getChatDraft(surface);

      const handleImageFile = async file => {
        try {
          const compressed = await compressImageFile(file);
          draft.imageData = compressed.imageData;
          draft.imageName = compressed.imageName;
          refreshOpenChatViews({ scrollBottom: false, focusSurface: surface });
        } catch (error) {
          showToast(error.message || 'Could not attach image.', 'error');
        }
      };

      if (input) {
        input.addEventListener('input', () => {
          draft.text = input.value;
          input.style.height = 'auto';
          input.style.height = `${Math.min(110, Math.max(38, input.scrollHeight))}px`;
          const detected = detectChatMentionToken(input.value, input.selectionStart);
          chatState.mentionState[surface] = detected;
          if (detected) chatState.pickerOpen[surface] = '';
          renderChatPopover(surface);
        });
        input.addEventListener('keydown', event => {
          const pop = document.getElementById(`chat-popover-${surface}`);
          const mentionOpen = Boolean(chatState.mentionState[surface] && pop && !pop.classList.contains('hidden'));
          if (event.key === 'Escape') {
            chatState.pickerOpen[surface] = '';
            chatState.mentionState[surface] = null;
            renderChatPopover(surface);
            return;
          }
          if (mentionOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            moveChatMentionSelection(surface, event.key === 'ArrowDown' ? 1 : -1);
            return;
          }
          if ((event.key === 'Enter' && !event.shiftKey) || (mentionOpen && event.key === 'Tab')) {
            const selIdx = Number(chatState.mentionState[surface]?.selectedIndex || 0);
            const activeMention = mentionOpen
              ? (pop.querySelector(`[data-chat-mention-idx="${selIdx}"]`) || pop.querySelector('[data-chat-mention-idx="0"]'))
              : null;
            if (activeMention) {
              event.preventDefault();
              activeMention.click();
              return;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              void sendChatMessage(surface);
            }
          }
        });
        input.addEventListener('paste', event => {
          const pastedFile = extractImageFromClipboard(event);
          if (pastedFile) {
            event.preventDefault();
            void handleImageFile(pastedFile);
          }
        });
        input.addEventListener('dragover', event => {
          if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files')) {
            event.preventDefault();
          }
        });
        input.addEventListener('drop', event => {
          const files = event.dataTransfer && event.dataTransfer.files;
          const img = files && Array.from(files).find(f => f && f.type && f.type.startsWith('image/'));
          if (img) {
            event.preventDefault();
            void handleImageFile(img);
          }
        });
      }

      if (sendBtn) sendBtn.onclick = () => void sendChatMessage(surface);
      if (fileInput) {
        fileInput.onchange = () => {
          const file = fileInput.files && fileInput.files[0];
          fileInput.value = '';
          if (file) void handleImageFile(file);
        };
      }

      document.querySelectorAll(`[data-chat-remove-img="${surface}"]`).forEach(btn => {
        btn.onclick = () => {
          draft.imageData = '';
          draft.imageName = '';
          refreshOpenChatViews({ scrollBottom: false, focusSurface: surface });
        };
      });

      document.querySelectorAll(`[data-chat-tool][data-chat-surface="${surface}"]`).forEach(btn => {
        btn.onclick = () => {
          const tool = btn.dataset.chatTool;
          if (tool === 'emoji') {
            chatState.mentionState[surface] = null;
            chatState.pickerOpen[surface] = chatState.pickerOpen[surface] === 'emoji' ? '' : 'emoji';
            renderChatPopover(surface);
          } else if (tool === 'image') {
            fileInput?.click();
          }
        };
      });
    }

    function getSortedChatTeammates(currentUser, query = '') {
      if (!currentUser) return [];
      const q = String(query || '').trim().toLowerCase();
      return (state.users || [])
        .filter(item => item && item.enabled !== false && item.id !== currentUser.id)
        .filter(item => !q
          || String(item.name || '').toLowerCase().includes(q)
          || String(item.role || '').toLowerCase().includes(q)
          || String(item.employeeId || '').toLowerCase().includes(q))
        .sort((a, b) => {
          const cidA = chatDmChannelId(currentUser.id, a.id);
          const cidB = chatDmChannelId(currentUser.id, b.id);
          const unreadDiff = (chatState.unreadByChannel[cidB] || 0) - (chatState.unreadByChannel[cidA] || 0);
          if (unreadDiff !== 0) return unreadDiff;
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
    }

    function renderMessagesDmListHtml(u, query = '') {
      const teammates = getSortedChatTeammates(u, query);
      return `
        <p class="px-2 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Direct Messages</p>
        ${teammates.map(member => {
          const cid = chatDmChannelId(u.id, member.id);
          const unread = chatState.unreadByChannel[cid] || 0;
          return `
            <button type="button" data-chat-channel="${esc(cid)}" class="fiber-messages-channel-item ${chatState.activeChannelId === cid ? 'is-active' : ''}">
              <span class="shrink-0">${avatarMarkup(member, 'w-8 h-8')}</span>
              <span class="min-w-0 flex-1">
                <strong class="block text-xs font-bold truncate">${esc(member.name)}</strong>
                <small class="block text-[10px] opacity-65 truncate">${esc(member.role || member.employeeId || '')}</small>
              </span>
              ${unread > 0 ? `<span class="fiber-chat-unread-dot">${unread}</span>` : ''}
            </button>
          `;
        }).join('')}
        ${teammates.length === 0 ? `<p class="px-3 py-4 text-xs text-slate-400 text-center">No matching teammates.</p>` : ''}
      `;
    }

    function renderChatWidgetUserDropdownHtml(u, query = '') {
      const teammates = getSortedChatTeammates(u, query);
      if (!teammates.length) {
        return `<p class="px-3 py-3 text-xs text-slate-400 text-center">No matching teammates.</p>`;
      }
      return teammates.map(member => {
        const cid = chatDmChannelId(u.id, member.id);
        const unread = chatState.unreadByChannel[cid] || 0;
        return `
          <button type="button" data-chat-wchannel="${esc(cid)}" class="fiber-chat-user-option ${chatState.activeChannelId === cid ? 'is-active' : ''}" role="option" aria-selected="${chatState.activeChannelId === cid ? 'true' : 'false'}">
            <span class="shrink-0">${avatarMarkup(member, 'w-7 h-7')}</span>
            <span class="min-w-0 flex-1">
              <strong class="block text-xs font-bold truncate">${esc(member.name)}</strong>
              <small class="block text-[10px] opacity-65 truncate">${esc(member.role || member.employeeId || '')}</small>
            </span>
            ${unread > 0 ? `<span class="fiber-chat-unread-dot">${unread}</span>` : ''}
          </button>
        `;
      }).join('');
    }

    function renderMessagesTab() {
      const u = getCurrentUser();
      if (!u) return '';
      if (!chatState.loaded && !chatState.loading) void fetchChatMessages({ silent: true });
      const isBoard = chatState.activeChannelId === CHAT_BOARDROOM_ID;
      const partner = isBoard ? null : getChatPartnerFromChannel(chatState.activeChannelId);
      const boardUnread = chatState.unreadByChannel[CHAT_BOARDROOM_ID] || 0;
      return `
        <div class="fiber-messages-page space-y-3 min-w-0">
          <div class="fiber-messages-page-head flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 class="text-xl sm:text-2xl font-bold tracking-tight text-slate-950">Messages &amp; BoardRoom</h2>
              <p class="text-xs sm:text-sm text-slate-500 mt-0.5">Internal chat with <strong>@user</strong>, <strong>#job</strong> (opens tasks), <strong>!task</strong> mentions, images &amp; emojis.</p>
            </div>
            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700/60 text-[11px] font-bold text-amber-800 dark:text-amber-300 self-start sm:self-auto shrink-0">
              <i data-lucide="clock-alert" class="w-3.5 h-3.5"></i>
              <span>${chatState.retentionDays}-Day Auto-Disposal Active</span>
            </span>
          </div>

          <section class="fiber-messages-shell ${chatState.mobileThreadOpen ? 'is-thread-open' : ''}" aria-label="FiberOps Messaging Workspace">
            <aside class="fiber-messages-sidebar">
              <div class="p-3 border-b border-slate-200/80 dark:border-slate-800">
                <button type="button" data-chat-channel="${CHAT_BOARDROOM_ID}" class="fiber-messages-channel-item ${isBoard ? 'is-active' : ''}">
                  <span class="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shrink-0"><i data-lucide="megaphone" class="w-4 h-4"></i></span>
                  <span class="min-w-0 flex-1">
                    <strong class="block text-xs font-extrabold truncate">BoardRoom</strong>
                    <small class="block text-[11px] opacity-70 truncate">All team members</small>
                  </span>
                  ${boardUnread > 0 ? `<span class="fiber-chat-unread-dot">${boardUnread}</span>` : ''}
                </button>
                <div class="mt-3 relative">
                  <input type="search" id="chat-user-search" value="${esc(chatState.searchQuery)}" placeholder="Search teammates…" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs outline-none focus:border-blue-500" />
                </div>
              </div>
              <div id="messages-dm-list" data-scroll-key="messages-dm-list" class="flex-1 overflow-y-auto custom-scroll p-2 space-y-1">
                ${renderMessagesDmListHtml(u, chatState.searchQuery)}
              </div>
            </aside>

            <div class="fiber-messages-thread flex flex-col min-h-0 min-w-0">
              <div class="fiber-chat-widget-head">
                <div class="flex items-center gap-2 min-w-0">
                  <button type="button" id="chat-mobile-back-btn" class="fiber-messages-back-btn fiber-chat-icon-btn shrink-0" title="All conversations" aria-label="Back to conversations"><i data-lucide="chevron-left" class="w-5 h-5"></i></button>
                  ${isBoard
                    ? `<span class="w-9 h-9 rounded-xl bg-blue-600/15 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0"><i data-lucide="megaphone" class="w-4 h-4"></i></span>`
                    : `<span class="shrink-0">${avatarMarkup(partner || { name: '?', initials: '?' }, 'w-9 h-9')}</span>`}
                  <div class="min-w-0">
                    <h3 class="text-sm font-extrabold truncate">${isBoard ? 'BoardRoom' : esc(partner ? partner.name : 'Direct Chat')}</h3>
                    <p class="text-[11px] opacity-70 truncate">${isBoard ? `Shared room for all ${state.users.filter(x => x.enabled !== false).length} team members` : `Private 1-to-1 chat · ${esc(partner ? partner.role : '')}`}</p>
                  </div>
                </div>
                <button type="button" id="chat-refresh-page" class="fiber-chat-icon-btn" title="Refresh messages" aria-label="Refresh messages"><i data-lucide="refresh-cw" class="w-4 h-4"></i></button>
              </div>
              <div class="fiber-chat-disposal-banner">
                <i data-lucide="trash-2" class="w-3.5 h-3.5 shrink-0"></i>
                <span>Heads up: All messages and images are automatically disposed after <strong>${chatState.retentionDays} days</strong>. Keep permanent notes inside Jobs.</span>
              </div>
              <div id="chat-stream-page" data-scroll-key="chat-stream-page" class="fiber-chat-stream custom-scroll">
                ${renderChatMessagesStreamHtml(chatState.activeChannelId)}
              </div>
              ${renderChatComposerHtml('page')}
            </div>
          </section>
        </div>
      `;
    }

    function bindMessagesChannelButtons(scope) {
      if (!scope) return;
      scope.querySelectorAll('[data-chat-channel]').forEach(btn => {
        btn.onclick = () => {
          chatState.activeChannelId = btn.dataset.chatChannel || CHAT_BOARDROOM_ID;
          chatState.mobileThreadOpen = true;
          chatState.pickerOpen.page = '';
          chatState.mentionState.page = null;
          void markChatChannelRead(chatState.activeChannelId);
          refreshOpenChatViews({ scrollBottom: true, focusSurface: 'page' });
        };
      });
    }

    function bindMessagesTab({ scrollBottom = true } = {}) {
      const stream = document.getElementById('chat-stream-page');
      if (stream) {
        bindChatStreamInteractions(stream, 'page');
        if (scrollBottom) stream.scrollTop = stream.scrollHeight;
      }
      bindChatComposer('page');
      if ((chatState.unreadByChannel[chatState.activeChannelId] || 0) > 0) {
        void markChatChannelRead(chatState.activeChannelId);
      }
      bindMessagesChannelButtons(document.getElementById('fiber-main-content'));
      const backBtn = document.getElementById('chat-mobile-back-btn');
      if (backBtn) {
        backBtn.onclick = () => {
          chatState.mobileThreadOpen = false;
          document.querySelector('.fiber-messages-shell')?.classList.remove('is-thread-open');
        };
      }
      const refreshBtn = document.getElementById('chat-refresh-page');
      if (refreshBtn) refreshBtn.onclick = () => void fetchChatMessages();
      const searchInput = document.getElementById('chat-user-search');
      if (searchInput) {
        searchInput.oninput = () => {
          chatState.searchQuery = searchInput.value;
          const dmList = document.getElementById('messages-dm-list');
          const u = getCurrentUser();
          if (dmList && u) {
            const prevTop = dmList.scrollTop;
            dmList.innerHTML = renderMessagesDmListHtml(u, chatState.searchQuery);
            bindMessagesChannelButtons(dmList);
            dmList.scrollTop = prevTop;
          }
        };
      }
    }

    function ensureChatShellMounted() {
      if (typeof document === 'undefined' || !document.body) return;
      let fab = document.getElementById('fiber-chat-fab');
      if (!fab) {
        fab = document.createElement('button');
        fab.type = 'button';
        fab.id = 'fiber-chat-fab';
        fab.className = 'fiber-chat-fab hidden';
        fab.setAttribute('aria-label', 'Open Messages & BoardRoom');
        fab.setAttribute('title', 'Messages & BoardRoom (15-day auto-disposal)');
        fab.innerHTML = `<i data-lucide="message-square-text" class="w-6 h-6"></i><span id="fiber-chat-fab-badge" class="fiber-chat-fab-badge hidden">0</span>`;
        fab.addEventListener('click', () => {
          hideIncomingChatPeek();
          chatState.widgetOpen = !chatState.widgetOpen;
          if (chatState.widgetOpen && !chatState.loaded) void fetchChatMessages({ silent: true });
          if (chatState.widgetOpen) void markChatChannelRead(chatState.activeChannelId);
          syncChatFloatingVisibility();
          if (chatState.widgetOpen) renderChatWidget({ scrollBottom: true });
        });
        document.body.appendChild(fab);
        if (window.lucide) lucide.createIcons({ nodes: [fab] });
      }
      let widget = document.getElementById('fiber-chat-widget');
      if (!widget) {
        widget = document.createElement('section');
        widget.id = 'fiber-chat-widget';
        widget.className = 'fiber-chat-widget hidden';
        widget.setAttribute('aria-label', 'Quick ChatBox');
        document.body.appendChild(widget);
      }
      let peek = document.getElementById('fiber-chat-incoming-peek');
      if (!peek) {
        peek = document.createElement('aside');
        peek.id = 'fiber-chat-incoming-peek';
        peek.className = 'fiber-chat-peek hidden';
        peek.setAttribute('aria-label', 'Incoming message quick reply');
        document.body.appendChild(peek);
      }
      syncChatFloatingVisibility();
    }

    function hideIncomingChatPeek() {
      if (chatState.incomingPeekTimer) {
        clearTimeout(chatState.incomingPeekTimer);
        chatState.incomingPeekTimer = null;
      }
      chatState.incomingPeek = null;
      chatState.mentionState.peek = null;
      chatState.pickerOpen.peek = '';
      chatState.drafts.peek = { text: '', imageData: '', imageName: '', mentionIds: [], jobMentionIds: [], taskMentions: [], mentionEveryone: false };
      const peek = document.getElementById('fiber-chat-incoming-peek');
      if (peek) peek.classList.add('hidden');
    }

    function scheduleIncomingPeekAutoHide(msg) {
      if (chatState.incomingPeekTimer) {
        clearTimeout(chatState.incomingPeekTimer);
        chatState.incomingPeekTimer = null;
      }
      // Keep priority @Everyone alerts visible until replied to or dismissed
      if (msg && msg.mentionEveryone) return;
      chatState.incomingPeekTimer = setTimeout(() => {
        const input = document.getElementById('chat-peek-reply-input');
        const peekDraft = getChatDraft('peek');
        if (peekDraft.imageData || (input && (document.activeElement === input || input.value.trim()))) {
          scheduleIncomingPeekAutoHide(msg);
          return;
        }
        hideIncomingChatPeek();
      }, 18000);
    }

    function showIncomingChatPeek(msg, { preserveDraft = false } = {}) {
      if (!msg || !currentSessionUser || currentSessionUser.mustChangePassword || state.activeTab === 'messages' || chatState.widgetOpen) return;
      ensureChatShellMounted();
      const peek = document.getElementById('fiber-chat-incoming-peek');
      if (!peek) return;
      chatState.incomingPeek = msg;
      const peekDraft = getChatDraft('peek');
      if (!preserveDraft) {
        peekDraft.text = '';
        peekDraft.imageData = '';
        peekDraft.imageName = '';
        peekDraft.mentionIds = [];
        peekDraft.jobMentionIds = [];
        peekDraft.taskMentions = [];
        peekDraft.mentionEveryone = false;
        chatState.mentionState.peek = null;
        chatState.pickerOpen.peek = '';
      }
      const isBoard = msg.channelType === 'boardroom' || msg.channelId === CHAT_BOARDROOM_ID;
      const channelId = msg.channelId || CHAT_BOARDROOM_ID;
      const senderUser = (state.users || []).find(item => item.id === msg.senderId) || {
        id: msg.senderId,
        name: msg.senderName || 'Teammate',
        initials: msg.senderInitials || ''
      };
      const label = msg.mentionEveryone
        ? 'Priority · @Everyone'
        : isBoard
          ? 'BoardRoom'
          : 'Direct Message';
      const snippet = msg.text
        ? formatChatMessageHtml(msg)
        : `<span class="opacity-80">📷 Sent an image${msg.imageName ? `: ${esc(msg.imageName)}` : ''}</span>`;
      peek.className = `fiber-chat-peek${msg.mentionEveryone ? ' is-priority' : ''}`;
      peek.innerHTML = `
        <div class="fiber-chat-peek-head">
          <button type="button" id="chat-peek-open" class="flex items-center gap-2 min-w-0 text-left flex-1" title="Open full chat">
            <span class="shrink-0">${isBoard && msg.mentionEveryone
              ? `<span class="w-7 h-7 rounded-full bg-rose-600 text-white flex items-center justify-center"><i data-lucide="megaphone" class="w-3.5 h-3.5"></i></span>`
              : avatarMarkup(senderUser, 'w-7 h-7')}</span>
            <span class="min-w-0 flex-1">
              <strong class="block text-xs font-extrabold truncate">${esc(msg.senderName || 'Teammate')}</strong>
              <small class="block text-[10px] font-bold truncate ${msg.mentionEveryone ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-sky-400'}">${esc(label)}</small>
            </span>
          </button>
          <button type="button" id="chat-peek-close" class="fiber-chat-icon-btn shrink-0" title="Dismiss" aria-label="Dismiss incoming message"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
        </div>
        <div class="fiber-chat-peek-body custom-scroll">${snippet}</div>
        <form id="chat-peek-reply-form" class="fiber-chat-peek-form">
          <div id="chat-popover-peek" class="fiber-chat-popover hidden"></div>
          ${peekDraft.imageData ? `
            <div class="fiber-chat-preview-bar !mb-0" id="chat-img-preview-peek">
              <div class="flex items-center gap-2 min-w-0">
                <img src="${esc(peekDraft.imageData)}" alt="Preview" class="w-9 h-9 rounded-lg object-cover border border-slate-300/60" />
                <span class="text-[11px] font-semibold truncate">${esc(peekDraft.imageName || 'Image ready')}</span>
              </div>
              <button type="button" class="fiber-chat-icon-btn" id="chat-peek-remove-img" title="Remove image" aria-label="Remove image"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            </div>
          ` : ''}
          <div class="flex items-center gap-1.5">
            <input type="text" id="chat-peek-reply-input" class="fiber-chat-peek-input" value="${esc(peekDraft.text)}" maxlength="2000" placeholder="Quick reply… @ # ! or paste image" autocomplete="off" aria-label="Quick reply to ${esc(msg.senderName || 'message')}" />
            <button type="submit" id="chat-peek-reply-send" class="fiber-chat-send-btn !w-8 !h-8 !rounded-[10px]" title="Send reply" aria-label="Send quick reply">
              <i data-lucide="send-horizontal" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </form>
      `;
      if (window.lucide) lucide.createIcons({ nodes: [peek] });
      peek.querySelectorAll('[data-chat-jump-job]').forEach(btn => {
        btn.onclick = () => {
          const jobId = btn.dataset.chatJumpJob;
          if (jobId) { hideIncomingChatPeek(); openMonitoringJob(jobId); }
        };
      });
      peek.querySelectorAll('[data-chat-jump-task]').forEach(btn => {
        btn.onclick = () => {
          const [jobId, taskId] = String(btn.dataset.chatJumpTask || '').split(':::');
          if (jobId && taskId) { hideIncomingChatPeek(); openMonitoringTask(jobId, taskId); }
        };
      });
      document.getElementById('chat-peek-close')?.addEventListener('click', () => hideIncomingChatPeek());
      document.getElementById('chat-peek-remove-img')?.addEventListener('click', () => {
        peekDraft.imageData = '';
        peekDraft.imageName = '';
        showIncomingChatPeek(msg, { preserveDraft: true });
        document.getElementById('chat-peek-reply-input')?.focus({ preventScroll: true });
      });
      document.getElementById('chat-peek-open')?.addEventListener('click', () => {
        chatState.activeChannelId = channelId;
        hideIncomingChatPeek();
        chatState.widgetOpen = true;
        void markChatChannelRead(chatState.activeChannelId);
        syncChatFloatingVisibility();
        renderChatWidget({ scrollBottom: true });
      });
      const form = document.getElementById('chat-peek-reply-form');
      const input = document.getElementById('chat-peek-reply-input');
      const handlePeekImage = async file => {
        try {
          const compressed = await compressImageFile(file);
          peekDraft.imageData = compressed.imageData;
          peekDraft.imageName = compressed.imageName;
          showIncomingChatPeek(msg, { preserveDraft: true });
          document.getElementById('chat-peek-reply-input')?.focus({ preventScroll: true });
        } catch (err) {
          showToast(err.message || 'Could not attach image.', 'error');
        }
      };
      if (input) {
        input.addEventListener('input', () => {
          peekDraft.text = input.value;
          const detected = detectChatMentionToken(input.value, input.selectionStart);
          chatState.mentionState.peek = detected;
          renderChatPopover('peek', { inputId: 'chat-peek-reply-input', channelId });
        });
        input.addEventListener('keydown', e => {
          const pop = document.getElementById('chat-popover-peek');
          const mentionOpen = Boolean(chatState.mentionState.peek && pop && !pop.classList.contains('hidden'));
          if (e.key === 'Escape') {
            e.stopPropagation();
            if (mentionOpen) {
              chatState.mentionState.peek = null;
              renderChatPopover('peek', { inputId: 'chat-peek-reply-input', channelId });
            } else {
              hideIncomingChatPeek();
            }
            return;
          }
          if (mentionOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            moveChatMentionSelection('peek', e.key === 'ArrowDown' ? 1 : -1);
            return;
          }
          if (mentionOpen && (e.key === 'Enter' || e.key === 'Tab')) {
            const selIdx = Number(chatState.mentionState.peek?.selectedIndex || 0);
            const activeMention = pop.querySelector(`[data-chat-mention-idx="${selIdx}"]`) || pop.querySelector('[data-chat-mention-idx="0"]');
            if (activeMention) {
              e.preventDefault();
              activeMention.click();
            }
          }
        });
        input.addEventListener('paste', e => {
          const pastedFile = extractImageFromClipboard(e);
          if (pastedFile) {
            e.preventDefault();
            void handlePeekImage(pastedFile);
          }
        });
        input.addEventListener('dragover', e => {
          if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
        });
        input.addEventListener('drop', e => {
          const files = e.dataTransfer && e.dataTransfer.files;
          const img = files && Array.from(files).find(f => f && f.type && f.type.startsWith('image/'));
          if (img) { e.preventDefault(); void handlePeekImage(img); }
        });
      }
      if (form && input) {
        form.addEventListener('submit', async e => {
          e.preventDefault();
          const replyText = input.value.trim();
          if ((!replyText && !peekDraft.imageData) || chatState.sending) return;
          chatState.sending = true;
          const sendBtn = document.getElementById('chat-peek-reply-send');
          if (sendBtn) sendBtn.disabled = true;
          try {
            const res = await apiRequest('/api/chat/messages', {
              method: 'POST',
              body: JSON.stringify({
                channelType: isBoard ? 'boardroom' : 'dm',
                recipientId: isBoard ? '' : msg.senderId,
                text: replyText,
                imageData: peekDraft.imageData,
                imageName: peekDraft.imageName,
                mentionEveryone: Boolean(isBoard && (peekDraft.mentionEveryone || /(?:^|[\s(])@everyone(?![a-z0-9_])/i.test(replyText))),
                mentionIds: peekDraft.mentionIds,
                jobMentionIds: peekDraft.jobMentionIds,
                taskMentions: peekDraft.taskMentions
              })
            });
            if (res && res.message && !chatState.messages.some(m => m.id === res.message.id)) {
              chatState.messages.push(res.message);
            }
            void markChatChannelRead(channelId);
            recomputeChatUnread();
            hideIncomingChatPeek();
            showToast(`Reply sent to ${isBoard ? 'BoardRoom' : (msg.senderName || 'teammate')}.`, 'success');
          } catch (err) {
            showToast(err.message || 'Could not send reply.', 'error');
            if (sendBtn) sendBtn.disabled = false;
          } finally {
            chatState.sending = false;
          }
        });
      }
      scheduleIncomingPeekAutoHide(msg);
    }

    function syncChatFloatingVisibility() {
      const fab = document.getElementById('fiber-chat-fab');
      const widget = document.getElementById('fiber-chat-widget');
      const peek = document.getElementById('fiber-chat-incoming-peek');
      const showFab = Boolean(currentSessionUser && !currentSessionUser.mustChangePassword && state.activeTab !== 'messages');
      if (fab) fab.classList.toggle('hidden', !showFab);
      if (widget) widget.classList.toggle('hidden', !(showFab && chatState.widgetOpen));
      if (peek) {
        const showPeek = Boolean(showFab && !chatState.widgetOpen && chatState.incomingPeek);
        peek.classList.toggle('hidden', !showPeek);
      }
      updateChatUnreadBadges();
    }

    function bindChatWidgetChannelOptions(dropdown, widget) {
      if (!dropdown) return;
      dropdown.querySelectorAll('[data-chat-wchannel]').forEach(btn => {
        btn.onclick = () => {
          chatState.activeChannelId = btn.dataset.chatWchannel || CHAT_BOARDROOM_ID;
          chatState.widgetSearchOpen = false;
          chatState.widgetSearchQuery = '';
          chatState.pickerOpen.widget = '';
          chatState.mentionState.widget = null;
          void markChatChannelRead(chatState.activeChannelId);
          renderChatWidget({ scrollBottom: true });
          const nextInput = document.getElementById('chat-input-widget');
          if (nextInput && widget) nextInput.focus({ preventScroll: true });
        };
      });
    }

    function renderChatWidget({ scrollBottom = false } = {}) {
      const widget = document.getElementById('fiber-chat-widget');
      const u = getCurrentUser();
      if (!widget || !u) return;
      const savedScrolls = captureScrollPositions(widget);
      const isBoard = chatState.activeChannelId === CHAT_BOARDROOM_ID;
      const partner = isBoard ? null : getChatPartnerFromChannel(chatState.activeChannelId);
      const boardUnread = chatState.unreadByChannel[CHAT_BOARDROOM_ID] || 0;
      const searchVal = String(chatState.widgetSearchQuery || '');
      const dropdownOpen = Boolean(chatState.widgetSearchOpen || searchVal.trim());

      widget.innerHTML = `
        <div class="fiber-chat-widget-head">
          <div class="min-w-0">
            <h3 class="text-sm font-extrabold truncate">${isBoard ? 'BoardRoom' : esc(partner ? partner.name : 'Direct Chat')}</h3>
            <p class="text-[10px] opacity-70 truncate">${isBoard ? 'Team-wide channel' : 'Private direct message'} · @user #job !task</p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" id="chat-widget-expand" class="fiber-chat-icon-btn" title="Open full Messages tab" aria-label="Open full Messages tab"><i data-lucide="maximize-2" class="w-4 h-4"></i></button>
            <button type="button" id="chat-widget-close" class="fiber-chat-icon-btn" title="Minimize ChatBox" aria-label="Minimize ChatBox"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
        </div>
        <div class="fiber-chat-nav-bar" data-chat-widget-nav>
          <button type="button" id="chat-widget-boardroom-btn" data-chat-wchannel="${CHAT_BOARDROOM_ID}" class="fiber-chat-boardroom-btn ${isBoard ? 'is-active' : ''}" aria-pressed="${isBoard ? 'true' : 'false'}">
            <i data-lucide="megaphone" class="w-3.5 h-3.5 shrink-0"></i>
            <span>BoardRoom</span>
            ${boardUnread > 0 ? `<span class="fiber-chat-unread-dot">${boardUnread}</span>` : ''}
          </button>
          <div class="fiber-chat-search-wrap">
            <span class="fiber-chat-search-icon" aria-hidden="true"><i data-lucide="search" class="w-3.5 h-3.5"></i></span>
            <input type="search" id="chat-widget-user-search" class="fiber-chat-search-input" value="${esc(searchVal)}" placeholder="Find user…" autocomplete="off" aria-label="Search teammates" aria-expanded="${dropdownOpen ? 'true' : 'false'}" aria-controls="chat-widget-user-results" />
            <button type="button" id="chat-widget-search-clear" class="fiber-chat-search-clear ${searchVal ? '' : 'hidden'}" title="Clear search" aria-label="Clear search"><i data-lucide="x" class="w-3 h-3"></i></button>
          </div>
          <div id="chat-widget-user-results" data-scroll-key="chat-widget-user-results" class="fiber-chat-user-dropdown custom-scroll ${dropdownOpen ? '' : 'hidden'}" role="listbox" aria-label="Team members">
            ${renderChatWidgetUserDropdownHtml(u, searchVal)}
          </div>
        </div>
        <div class="fiber-chat-disposal-banner">
          <i data-lucide="clock-alert" class="w-3.5 h-3.5 shrink-0"></i>
          <span>Auto-disposed after <strong>${chatState.retentionDays} days</strong> (messages &amp; images).</span>
        </div>
        <div id="chat-stream-widget" data-scroll-key="chat-stream-widget" class="fiber-chat-stream custom-scroll">
          ${renderChatMessagesStreamHtml(chatState.activeChannelId)}
        </div>
        ${renderChatComposerHtml('widget')}
      `;
      if (window.lucide) lucide.createIcons({ nodes: [widget] });
      const stream = document.getElementById('chat-stream-widget');
      if (stream) {
        bindChatStreamInteractions(stream, 'widget');
      }
      if (scrollBottom && stream) {
        stream.scrollTop = stream.scrollHeight;
      } else if (savedScrolls.length) {
        restoreScrollPositions(widget, savedScrolls, { followBottomIds: ['chat-stream-widget'] });
      } else if (stream) {
        stream.scrollTop = stream.scrollHeight;
      }
      bindChatComposer('widget');
      document.getElementById('chat-widget-close')?.addEventListener('click', () => {
        chatState.widgetOpen = false;
        chatState.widgetSearchOpen = false;
        syncChatFloatingVisibility();
      });
      document.getElementById('chat-widget-expand')?.addEventListener('click', () => {
        chatState.widgetOpen = false;
        chatState.widgetSearchOpen = false;
        state.activeTab = 'messages';
        persistViewState();
        render({ fromTabSwitch: true });
      });
      const boardBtn = document.getElementById('chat-widget-boardroom-btn');
      if (boardBtn) {
        boardBtn.onclick = () => {
          chatState.activeChannelId = CHAT_BOARDROOM_ID;
          chatState.widgetSearchOpen = false;
          chatState.widgetSearchQuery = '';
          chatState.pickerOpen.widget = '';
          chatState.mentionState.widget = null;
          void markChatChannelRead(CHAT_BOARDROOM_ID);
          renderChatWidget({ scrollBottom: true });
        };
      }
      const searchInput = document.getElementById('chat-widget-user-search');
      const clearBtn = document.getElementById('chat-widget-search-clear');
      const dropdown = document.getElementById('chat-widget-user-results');
      const navBar = widget.querySelector('[data-chat-widget-nav]');
      bindChatWidgetChannelOptions(dropdown, widget);

      const syncDropdown = (open) => {
        chatState.widgetSearchOpen = open;
        if (dropdown) dropdown.classList.toggle('hidden', !open);
        if (searchInput) searchInput.setAttribute('aria-expanded', open ? 'true' : 'false');
      };

      if (searchInput) {
        searchInput.addEventListener('focus', () => syncDropdown(true));
        searchInput.addEventListener('input', () => {
          chatState.widgetSearchQuery = searchInput.value;
          if (clearBtn) clearBtn.classList.toggle('hidden', !searchInput.value);
          if (dropdown) {
            const prevTop = dropdown.scrollTop;
            dropdown.innerHTML = renderChatWidgetUserDropdownHtml(u, chatState.widgetSearchQuery);
            bindChatWidgetChannelOptions(dropdown, widget);
            dropdown.scrollTop = prevTop;
          }
          syncDropdown(true);
        });
        searchInput.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            if (searchInput.value) {
              searchInput.value = '';
              chatState.widgetSearchQuery = '';
              if (clearBtn) clearBtn.classList.add('hidden');
              if (dropdown) {
                dropdown.innerHTML = renderChatWidgetUserDropdownHtml(u, '');
                bindChatWidgetChannelOptions(dropdown, widget);
              }
            }
            syncDropdown(false);
            searchInput.blur();
          }
        });
      }
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          chatState.widgetSearchQuery = '';
          if (searchInput) {
            searchInput.value = '';
            searchInput.focus({ preventScroll: true });
          }
          clearBtn.classList.add('hidden');
          if (dropdown) {
            dropdown.innerHTML = renderChatWidgetUserDropdownHtml(u, '');
            bindChatWidgetChannelOptions(dropdown, widget);
          }
          syncDropdown(true);
        });
      }
      if (navBar) {
        widget.onclick = (e) => {
          if (chatState.widgetSearchOpen && !navBar.contains(e.target)) {
            syncDropdown(false);
          }
        };
      }
    }

    function refreshOpenChatViews({ scrollBottom = false, focusSurface = '' } = {}) {
      syncChatFloatingVisibility();
      if (state.activeTab === 'messages') {
        const main = document.getElementById('fiber-main-content');
        if (main) {
          const savedScrolls = captureScrollPositions(main);
          main.innerHTML = renderMessagesTab();
          if (window.lucide) lucide.createIcons({ nodes: [main] });
          bindMessagesTab({ scrollBottom });
          if (savedScrolls.length) {
            restoreScrollPositions(main, savedScrolls, {
              followBottomIds: scrollBottom ? [] : ['chat-stream-page']
            });
          }
          if (scrollBottom) {
            const st = document.getElementById('chat-stream-page');
            if (st) st.scrollTop = st.scrollHeight;
          }
        }
      }
      if (chatState.widgetOpen && state.activeTab !== 'messages') {
        renderChatWidget({ scrollBottom });
      }
      if (focusSurface) {
        const nextInput = document.getElementById(`chat-input-${focusSurface}`);
        if (nextInput) nextInput.focus({ preventScroll: true });
      }
    }

    const HELP_COMMUNITY_CATEGORIES = [
      'Jobs & Tasks',
      'Shifts & Punch',
      'Calendar & Forecast',
      'Messages',
      'Account & Access',
      'Bug Report',
      'General'
    ];

    const HELP_ROLE_GUIDES = {
      User: {
        role: 'User',
        tagline: 'Everyday task execution, shift attendance, communication, and progress tracking.',
        highlights: [
          'Punch In/Out from the top header & track shift hours',
          'Update personal To-Do statuses, output file paths, and @mention teammates',
          'Stay synced via BoardRoom DMs, priority alerts, and quick-reply toasts'
        ],
        chapters: [
          {
            id: 'user-shifts',
            title: '01. Starting Your Shift & Attendance',
            summary: 'Clock in at shift start and monitor breaks or overtime accurately.',
            jumpTab: 'attendance',
            jumpLabel: 'Open Shifts & Overtime',
            steps: [
              'Click Punch In in the top header bar whenever you start your shift.',
              'Visit Shifts & Overtime to review live active clock-in timers, shift windows, and personal attendance history.',
              'Remember to click Punch Out at the end of your shift so daily totals stay accurate.'
            ]
          },
          {
            id: 'user-todo',
            title: '02. Working on My To-Do & Job Tasks',
            summary: 'Move assigned tasks cleanly across production statuses and save output locations.',
            jumpTab: 'todo',
            jumpLabel: 'Open My To-Do',
            steps: [
              'Open My To-Do to see every task assigned to you across active projects.',
              'Update task status directly in each row (Not Started, In Progress, QC Required, Have Doubt, Need Query Raise, or Completed).',
              'Paste output folder paths cleanly and add task notes with @teammate mentions when clarification is needed.'
            ]
          },
          {
            id: 'user-jobs-calendar',
            title: '03. Viewing Jobs, Delivery Calendar & Forecast',
            summary: 'Check project details, due dates, and monthly team delivery schedules.',
            jumpTab: 'jobs',
            jumpLabel: 'Open Jobs & Tasks',
            steps: [
              'Use Jobs & Tasks (Card or List view) or Ctrl+K global search to jump straight to any project number.',
              'Open Delivery Calendar to check committed delivery dates and historical delivery performance.',
              'Use Guidelines under Resources to check client or project-specific SOPs anytime.'
            ]
          },
          {
            id: 'user-messages',
            title: '04. BoardRoom Chat, @Mentions & Quick Reply',
            summary: 'Collaborate in real time without switching away from your active work.',
            jumpTab: 'messages',
            jumpLabel: 'Open Messages',
            steps: [
              'Use the floating ChatBox icon or Messages page for BoardRoom announcements and 1-to-1 DMs.',
              'Type @ for teammates (@Everyone in BoardRoom triggers priority push alerts), # for job references, or ! for direct task links.',
              'Press Ctrl+V inside the message composer (or incoming quick-reply box) to attach screenshots inline.'
            ]
          },
          {
            id: 'user-profile',
            title: '05. Profile, Shortcuts & Phone Navigation',
            summary: 'Personalize your theme, upload a profile photo, and navigate fast on desktop or mobile.',
            jumpTab: 'profile',
            jumpLabel: 'Open My Profile',
            steps: [
              'Click your avatar in the top-right corner (or Profile inside Mobile More) to update your photo and view account details.',
              'Use the bottom sidebar icons to switch Day/Night mode, change your password, or sign out safely.',
              'Press Ctrl+K for Search, Alt+Q for Quick Links, or use the phone bottom tab bar when on mobile.'
            ]
          }
        ]
      },
      Moderator: {
        role: 'Moderator',
        tagline: 'Production flow leadership, job setup, bulk task orchestration, shift oversight, and SOP authoring.',
        highlights: [
          'Create & edit jobs, assign tasks in bulk, and resolve team Doubt/Query blockers',
          'Monitor employee workload, Market Intelligence KPIs, and monthly Forecast plans',
          'Manage Guidelines library, shift attendance corrections, and Help Community solutions'
        ],
        chapters: [
          {
            id: 'mod-jobs',
            title: '01. Creating Jobs & Clearing QC / Doubt Blockers',
            summary: 'Launch new projects and triage blocked tasks before delivery deadlines slip.',
            jumpTab: 'jobs',
            jumpLabel: 'Open Jobs & Tasks',
            steps: [
              'Click New Job inside Jobs & Tasks to set project number, market/city/state, due date, and job priority.',
              'Open the QC & Doubt Queue modal from Jobs & Tasks to see all blocked tasks across projects in one list.',
              'Update job statuses across production stages through Completed and Delivered as milestones finish.'
            ]
          },
          {
            id: 'mod-bulk',
            title: '02. Assigning Tasks, Bulk Actions & Reopening Work',
            summary: 'Distribute workload across employees efficiently using multi-row bulk operations.',
            jumpTab: 'jobs',
            jumpLabel: 'Manage Task Assignments',
            steps: [
              'Inside any Job detail screen, check multiple tasks to reveal the Bulk Task Operations toolbar.',
              'Reassign tasks, change statuses, resolve Doubt/Query items with a recorded resolution note, or reopen completed tasks when revisions arrive.',
              'Assignee changes trigger immediate queue notifications to the selected teammate.'
            ]
          },
          {
            id: 'mod-monitoring',
            title: '03. Current Work, Dashboard & Forecast Planning',
            summary: 'Balance team capacity and keep monthly delivery commitments realistic.',
            jumpTab: 'dashboard',
            jumpLabel: 'Open Dashboard',
            steps: [
              'Use Dashboard Market Intelligence to inspect delivered vs. active vs. overdue counts grouped by market and state.',
              'Check Current Work to review active workload per employee and rebalance bottlenecks.',
              'Open Forecast & Planning to schedule planned work packages and track monthly completion targets.'
            ]
          },
          {
            id: 'mod-shifts-guidelines',
            title: '04. Shift Presence, Force Punch-Out & Guidelines',
            summary: 'Keep attendance logs accurate and publish clean documentation.',
            jumpTab: 'attendance',
            jumpLabel: 'Open Shifts & Overtime',
            steps: [
              'Review Clocked In Now inside Shifts & Overtime to close overdue or forgotten shifts via audited force punch-out or attendance corrections.',
              'Use Assign Shifts in the Administration area to keep team schedules current.',
              'Create, edit, or export SOP entries inside Guidelines so everyone follows the latest standards.'
            ]
          },
          {
            id: 'mod-community',
            title: '05. Solving Issues in Help Community',
            summary: 'Verify teammate solutions and mark resolved questions for future reference.',
            steps: [
              'Switch to the Help Community tab in this drawer to inspect open questions from teammates.',
              'Post step-by-step answers or attach reference screenshots directly in replies.',
              'Click Mark as Solution on the verified answer (or Mark Solved) so future users see the green Solved solution banner.'
            ]
          }
        ]
      },
      Admin: {
        role: 'Admin',
        tagline: 'Full workspace governance: user provisioning, role control, audits, exports, backups, and maintenance.',
        highlights: [
          'Create user accounts, change roles (User / Moderator / Admin), and manage login access',
          'Export full multi-sheet Excel workbooks and inspect protected Admin Audit Logs',
          'Run full/typed backups, restore validated workspace snapshots, and toggle Maintenance Mode'
        ],
        chapters: [
          {
            id: 'admin-users',
            title: '01. Provisioning Users, Roles & Access Control',
            summary: 'Onboard teammates securely and enforce least-privilege role assignments.',
            jumpTab: 'admin',
            jumpLabel: 'Open Admin Panel',
            steps: [
              'Open Admin Panel and click Add User to create an account with Name, Employee ID, Role, Shift, Location, and temporary password.',
              'Change any member’s role between User, Moderator, and Admin or toggle Login Access directly from the directory.',
              'Trigger Force Password Reset whenever a member needs a mandatory password update on next login.'
            ]
          },
          {
            id: 'admin-exports-audit',
            title: '02. Multi-Sheet Excel Exports & Audit Trails',
            summary: 'Generate executive reports and review permanent operational records.',
            jumpTab: 'activity',
            jumpLabel: 'Open Activity Logs',
            steps: [
              'Use Export Excel in the top header bar to download a formatted multi-sheet workbook covering jobs, tasks, attendance, and monitoring stats.',
              'Inspect Activity Logs for chronological workspace changes filtered by employee, project, or action type.',
              'Review Protected Admin Audit Logs inside Admin Panel to verify sensitive user, role, backup, and cleanup events.'
            ]
          },
          {
            id: 'admin-backups',
            title: '03. Workspace Backups, Restore & Safety Snapshots',
            summary: 'Safeguard operational history before major cleanups or restores.',
            jumpTab: 'admin',
            jumpLabel: 'Open Backups & Controls',
            steps: [
              'Download complete workspace JSON backups or targeted project/user/guideline backups directly from Admin Panel.',
              'Before applying any restore or cleanup, FiberOps automatically generates an internal safety backup snapshot.',
              'Enable Maintenance Mode in Admin Panel during planned maintenance windows to pause non-admin edits cleanly.'
            ]
          },
          {
            id: 'admin-governance',
            title: '04. Help Community Governance & Push Device Oversight',
            summary: 'Keep community solutions accurate and manage team notification hygiene.',
            steps: [
              'Admins can mark any Help Community post Solved/Open, pin an accepted solution, or remove duplicate/outdated threads or replies.',
              'Encourage teammates to bind their desktop/mobile devices via the Install button in the header so priority BoardRoom alerts and shift reminders reach them promptly.'
            ]
          }
        ]
      }
    };

    const helpState = {
      open: false,
      wide: false,
      activeSection: 'guide', // 'guide' | 'community'
      selectedRole: '',
      guideSearch: '',
      loaded: false,
      loading: false,
      posts: [],
      communityFilter: 'all', // 'all' | 'open' | 'solved'
      communityCategory: 'all',
      communitySearch: '',
      communitySort: 'recent', // 'recent' | 'upvotes' | 'unanswered'
      activePostId: '',
      askOpen: false,
      submittingPost: false,
      submittingReply: false,
      askDraft: { title: '', category: 'Jobs & Tasks', body: '', imageData: '', imageName: '' },
      replyDraft: { body: '', imageData: '', imageName: '' }
    };

    function resetHelpState() {
      helpState.open = false;
      helpState.activeSection = 'guide';
      helpState.selectedRole = '';
      helpState.guideSearch = '';
      helpState.loaded = false;
      helpState.loading = false;
      helpState.posts = [];
      helpState.activePostId = '';
      helpState.askOpen = false;
      helpState.askDraft = { title: '', category: 'Jobs & Tasks', body: '', imageData: '', imageName: '' };
      helpState.replyDraft = { body: '', imageData: '', imageName: '' };
      document.getElementById('fiber-help-drawer')?.classList.add('hidden');
      document.getElementById('fiber-help-backdrop')?.classList.add('hidden');
      updateHelpOpenBadge();
    }

    function updateHelpOpenBadge() {
      const openCount = (helpState.posts || []).filter(p => p && p.status === 'open').length;
      const badge = document.getElementById('help-open-badge');
      if (badge) badge.classList.toggle('hidden', openCount <= 0);
      const countEl = document.getElementById('help-community-open-count');
      if (countEl) countEl.textContent = String(openCount);
    }

    function canModerateHelpPostClient(user, post) {
      if (!user || !post) return false;
      if (user.role === 'Admin' || user.role === 'Moderator') return true;
      return post.authorId === user.id;
    }

    function canDeleteHelpReplyClient(user, post, reply) {
      if (!user || !reply) return false;
      if (user.role === 'Admin' || user.role === 'Moderator') return true;
      if (post && post.authorId === user.id) return true;
      return reply.authorId === user.id;
    }

    function formatHelpRelativeTime(iso) {
      const ts = Date.parse(iso || '');
      if (!Number.isFinite(ts)) return '';
      const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (diffSec < 60) return 'Just now';
      if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
      if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
      if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
      return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
    }

    async function fetchHelpPosts({ silent = false } = {}) {
      if (!currentSessionUser || currentSessionUser.mustChangePassword) return;
      if (!silent) helpState.loading = true;
      try {
        const res = await apiRequest('/api/help/posts', { method: 'GET', skipOverlay: silent });
        if (res && res.ok && Array.isArray(res.posts)) {
          helpState.posts = res.posts;
          helpState.loaded = true;
          updateHelpOpenBadge();
        }
      } catch (err) {
        if (!silent) showToast(err.message || 'Could not load Help Community posts.', 'error');
      } finally {
        helpState.loading = false;
        if (helpState.open && helpState.activeSection === 'community') {
          renderHelpDrawer({ preserveScroll: true });
        }
      }
    }

    function handleHelpPostCreated(payload) {
      const post = payload && payload.post;
      if (!post || !post.id) return;
      if (helpState.posts.some(p => p && p.id === post.id)) return;
      helpState.posts.unshift(post);
      updateHelpOpenBadge();
      if (helpState.open && helpState.activeSection === 'community') {
        renderHelpDrawer({ preserveScroll: true });
      }
    }

    function handleHelpPostUpdated(payload) {
      const post = payload && payload.post;
      if (!post || !post.id) return;
      const idx = helpState.posts.findIndex(p => p && p.id === post.id);
      if (idx === -1) helpState.posts.unshift(post);
      else helpState.posts[idx] = post;
      updateHelpOpenBadge();
      if (helpState.open && helpState.activeSection === 'community') {
        renderHelpDrawer({ preserveScroll: true });
      }
    }

    function handleHelpPostDeleted(payload) {
      const id = payload && payload.id;
      if (!id) return;
      helpState.posts = helpState.posts.filter(p => p && p.id !== id);
      if (helpState.activePostId === id) helpState.activePostId = '';
      updateHelpOpenBadge();
      if (helpState.open && helpState.activeSection === 'community') {
        renderHelpDrawer({ preserveScroll: true });
      }
    }

    function ensureHelpDrawerMounted() {
      if (typeof document === 'undefined' || !document.body) return;
      let backdrop = document.getElementById('fiber-help-backdrop');
      if (!backdrop) {
        backdrop = document.createElement('button');
        backdrop.type = 'button';
        backdrop.id = 'fiber-help-backdrop';
        backdrop.className = 'fiber-help-backdrop hidden';
        backdrop.setAttribute('aria-label', 'Close Help drawer');
        backdrop.addEventListener('click', () => closeHelpDrawer());
        document.body.appendChild(backdrop);
      }
      let drawer = document.getElementById('fiber-help-drawer');
      if (!drawer) {
        drawer = document.createElement('aside');
        drawer.id = 'fiber-help-drawer';
        drawer.className = 'fiber-help-drawer hidden';
        drawer.setAttribute('role', 'dialog');
        drawer.setAttribute('aria-modal', 'true');
        drawer.setAttribute('aria-label', 'FiberOps Help & Community');
        document.body.appendChild(drawer);
      }
    }

    function openHelpDrawer(section = '', options = {}) {
      const u = getCurrentUser();
      if (!u) return;
      ensureHelpDrawerMounted();
      if (section === 'guide' || section === 'community') {
        helpState.activeSection = section;
      }
      if (options && typeof options.postId === 'string' && options.postId) {
        helpState.activeSection = 'community';
        helpState.activePostId = options.postId;
        helpState.askOpen = false;
      }
      if (!helpState.selectedRole || !HELP_ROLE_GUIDES[helpState.selectedRole]) {
        helpState.selectedRole = HELP_ROLE_GUIDES[u.role] ? u.role : 'User';
      }
      helpState.open = true;
      setMobileMoreOpen(false);
      closeFiberQuickLinks();
      if (!helpState.loaded && !helpState.loading) void fetchHelpPosts({ silent: true });
      renderHelpDrawer();
      document.getElementById('fiber-help-backdrop')?.classList.remove('hidden');
      document.getElementById('fiber-help-drawer')?.classList.remove('hidden');
    }

    function closeHelpDrawer() {
      helpState.open = false;
      document.getElementById('fiber-help-drawer')?.classList.add('hidden');
      document.getElementById('fiber-help-backdrop')?.classList.add('hidden');
    }

    function toggleHelpDrawer(forceSection = '') {
      if (helpState.open && (!forceSection || forceSection === helpState.activeSection)) {
        closeHelpDrawer();
      } else {
        openHelpDrawer(forceSection);
      }
    }

    function renderHelpGuideHtml(u) {
      const roleKey = HELP_ROLE_GUIDES[helpState.selectedRole] ? helpState.selectedRole : (HELP_ROLE_GUIDES[u.role] ? u.role : 'User');
      const roleData = HELP_ROLE_GUIDES[roleKey];
      const q = String(helpState.guideSearch || '').trim().toLowerCase();
      const filteredChapters = (roleData.chapters || []).filter(ch => {
        if (!q) return true;
        const hay = `${ch.title} ${ch.summary} ${(ch.steps || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });

      return `
        <div class="space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div class="fiber-help-role-tabs" role="tablist" aria-label="Role guide selector">
              ${['User', 'Moderator', 'Admin'].map(role => {
                const isOwn = u.role === role;
                const active = roleKey === role;
                return `<button type="button" role="tab" aria-selected="${active ? 'true' : 'false'}" data-help-role="${role}" class="fiber-help-role-tab ${active ? 'is-active' : ''}">${role}${isOwn ? ' <span class="opacity-70 font-normal">(You)</span>' : ''}</button>`;
              }).join('')}
            </div>
            <div class="relative flex-1 sm:max-w-[230px]">
              <input type="search" id="help-guide-search" value="${esc(helpState.guideSearch)}" placeholder="Search ${esc(roleKey)} guide…" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs outline-none focus:border-blue-500" />
            </div>
          </div>

          <section class="fiber-help-role-banner">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="text-sm font-extrabold">${esc(roleData.role)} Workspace Guide</h4>
              <span class="text-[11px] font-semibold opacity-75">${filteredChapters.length} chapter${filteredChapters.length === 1 ? '' : 's'}</span>
            </div>
            <p class="text-xs opacity-80 mt-1">${esc(roleData.tagline)}</p>
            <ul class="mt-2.5 space-y-1 text-xs">
              ${roleData.highlights.map(item => `<li class="flex items-start gap-2"><span class="text-blue-600 dark:text-sky-400 font-bold">✓</span><span>${esc(item)}</span></li>`).join('')}
            </ul>
          </section>

          <div class="space-y-3">
            ${filteredChapters.length ? filteredChapters.map(ch => `
              <article class="fiber-help-chapter">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="min-w-0 flex-1">
                    <h5 class="text-sm font-bold text-slate-900 dark:text-slate-100">${esc(ch.title)}</h5>
                    <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${esc(ch.summary)}</p>
                  </div>
                  ${ch.jumpTab ? `<button type="button" data-help-jump-tab="${esc(ch.jumpTab)}" class="fiber-help-jump-btn shrink-0"><span>${esc(ch.jumpLabel || 'Open')}</span><i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i></button>` : ''}
                </div>
                <ol class="mt-3 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  ${ch.steps.map((step, i) => `
                    <li class="flex items-start gap-2">
                      <span class="fiber-help-step-num tabular-nums">${i + 1}</span>
                      <span class="leading-relaxed">${esc(step)}</span>
                    </li>
                  `).join('')}
                </ol>
              </article>
            `).join('') : `
              <div class="fiber-empty-state py-8 text-center">
                <p class="text-xs font-semibold">No guide sections match "${esc(helpState.guideSearch)}" under ${esc(roleKey)}.</p>
                <button type="button" id="help-guide-clear-search" class="mt-2 text-xs font-bold text-blue-600 dark:text-sky-400">Clear search</button>
              </div>
            `}
          </div>
        </div>
      `;
    }

    function getFilteredHelpPosts() {
      const q = String(helpState.communitySearch || '').trim().toLowerCase();
      let list = (Array.isArray(helpState.posts) ? helpState.posts : []).filter(post => {
        if (!post) return false;
        if (helpState.communityFilter === 'open' && post.status !== 'open') return false;
        if (helpState.communityFilter === 'solved' && post.status !== 'solved') return false;
        if (helpState.communityCategory !== 'all' && post.category !== helpState.communityCategory) return false;
        if (q) {
          const hay = `${post.title} ${post.body} ${post.category} ${post.authorName} ${(post.replies || []).map(r => r.body).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (helpState.communitySort === 'upvotes') {
        list = [...list].sort((a, b) => (b.upvoterIds?.length || 0) - (a.upvoterIds?.length || 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
      } else if (helpState.communitySort === 'unanswered') {
        list = [...list].sort((a, b) => (a.replies?.length || 0) - (b.replies?.length || 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
      } else {
        list = [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      }
      return list;
    }

    function renderHelpCommunityPostDetailHtml(u, post) {
      const canMod = canModerateHelpPostClient(u, post);
      const upvoters = Array.isArray(post.upvoterIds) ? post.upvoterIds : [];
      const hasUpvoted = upvoters.includes(u.id);
      const replies = Array.isArray(post.replies) ? post.replies : [];

      return `
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <button type="button" id="help-back-list-btn" class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-400">
              <i data-lucide="chevron-left" class="w-4 h-4"></i>
              <span>All Help Questions</span>
            </button>
            <div class="flex flex-wrap items-center gap-2">
              ${canMod ? `
                <button type="button" id="help-detail-solve-btn" data-help-solve-post="${esc(post.id)}" data-next-status="${post.status === 'solved' ? 'open' : 'solved'}" class="fiber-help-solve-btn ${post.status === 'solved' ? 'is-solved' : ''}">
                  <i data-lucide="${post.status === 'solved' ? 'rotate-ccw' : 'check-circle-2'}" class="w-3.5 h-3.5"></i>
                  <span>${post.status === 'solved' ? 'Reopen Issue' : 'Mark Solved'}</span>
                </button>
                <button type="button" id="help-detail-delete-btn" data-help-delete-post="${esc(post.id)}" class="fiber-help-danger-btn" title="Delete post">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  <span>Delete</span>
                </button>
              ` : ''}
            </div>
          </div>

          <article class="fiber-help-detail-card">
            <div class="flex items-start gap-3">
              <button type="button" data-help-upvote="${esc(post.id)}" class="fiber-help-upvote-btn ${hasUpvoted ? 'is-active' : ''}" title="${hasUpvoted ? 'Remove upvote' : 'Upvote this issue'}">
                <i data-lucide="chevron-up" class="w-4 h-4"></i>
                <span class="tabular-nums">${upvoters.length}</span>
              </button>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="fiber-help-status ${post.status === 'solved' ? 'is-solved' : 'is-open'}">${post.status === 'solved' ? '✓ Solved' : 'Open'}</span>
                  <span class="text-[11px] text-slate-500 dark:text-slate-400">${esc(post.category)} · ${esc(post.authorName)} (${esc(post.authorRole)}) · ${esc(formatHelpRelativeTime(post.createdAt))}</span>
                </div>
                <h3 class="text-base font-extrabold text-slate-900 dark:text-slate-100 mt-1.5 break-words">${esc(post.title)}</h3>
                <p class="text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 mt-2 whitespace-pre-wrap leading-relaxed break-words">${esc(post.body)}</p>
                ${post.imageData ? `
                  <div class="mt-3">
                    <img src="${esc(post.imageData)}" alt="${esc(post.imageName || 'Issue screenshot')}" data-help-zoom-img class="fiber-help-attachment-img" title="Click to view full screenshot" />
                  </div>
                ` : ''}
                ${post.status === 'solved' && post.solvedByName ? `
                  <p class="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold mt-2.5">Marked solved by ${esc(post.solvedByName)} · ${esc(formatHelpRelativeTime(post.solvedAt || post.updatedAt))}</p>
                ` : ''}
              </div>
            </div>
          </article>

          <div class="space-y-2.5">
            <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 tabular-nums">${replies.length} Repl${replies.length === 1 ? 'y' : 'ies'}</h4>
            ${replies.length ? replies.map(reply => {
              const isAccepted = post.status === 'solved' && post.acceptedReplyId === reply.id;
              const canDelReply = canDeleteHelpReplyClient(u, post, reply);
              return `
                <div class="fiber-help-reply ${isAccepted ? 'is-accepted' : ''}">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-xs">
                      <strong class="font-bold text-slate-900 dark:text-slate-100">${esc(reply.authorName)}</strong>
                      <span class="text-slate-500 dark:text-slate-400"> · ${esc(reply.authorRole)} · ${esc(formatHelpRelativeTime(reply.createdAt))}</span>
                      ${isAccepted ? `<span class="ml-2 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">✓ Accepted Solution</span>` : ''}
                    </div>
                    <div class="flex items-center gap-1.5">
                      ${canMod && !isAccepted ? `<button type="button" data-help-accept-reply="${esc(reply.id)}" data-help-post-id="${esc(post.id)}" class="fiber-help-accept-btn">Mark as Solution</button>` : ''}
                      ${canDelReply ? `<button type="button" data-help-delete-reply="${esc(reply.id)}" data-help-post-id="${esc(post.id)}" class="fiber-chat-delete-btn" title="Delete reply">Delete</button>` : ''}
                    </div>
                  </div>
                  ${reply.body ? `<p class="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 mt-1.5 whitespace-pre-wrap leading-relaxed break-words">${esc(reply.body)}</p>` : ''}
                  ${reply.imageData ? `<img src="${esc(reply.imageData)}" alt="${esc(reply.imageName || 'Reply screenshot')}" data-help-zoom-img class="fiber-help-attachment-img mt-2" title="Click to zoom" />` : ''}
                </div>
              `;
            }).join('') : `<p class="text-xs text-slate-500 dark:text-slate-400 py-3">No replies yet. Share troubleshooting steps or paste a helpful screenshot below.</p>`}
          </div>

          <form id="help-reply-form" class="fiber-help-reply-box space-y-2">
            ${helpState.replyDraft.imageData ? `
              <div class="fiber-chat-preview-bar">
                <div class="flex items-center gap-2 min-w-0">
                  <img src="${esc(helpState.replyDraft.imageData)}" alt="Preview" class="w-10 h-10 rounded-lg object-cover border border-slate-300/60" />
                  <span class="text-xs font-semibold truncate">${esc(helpState.replyDraft.imageName || 'Screenshot ready')}</span>
                </div>
                <button type="button" id="help-reply-remove-img" class="fiber-chat-icon-btn" title="Remove screenshot"><i data-lucide="x" class="w-4 h-4"></i></button>
              </div>
            ` : ''}
            <textarea id="help-reply-input" rows="2" maxlength="2500" placeholder="Write a helpful reply or paste a screenshot (Ctrl+V)…" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs outline-none focus:border-blue-500">${esc(helpState.replyDraft.body)}</textarea>
            <div class="flex items-center justify-between gap-2">
              <div>
                <input type="file" id="help-reply-file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" />
                <button type="button" id="help-reply-attach-btn" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <i data-lucide="image-plus" class="w-3.5 h-3.5"></i>
                  <span>Screenshot</span>
                </button>
              </div>
              <button type="submit" id="help-reply-submit" class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold" ${helpState.submittingReply ? 'disabled' : ''}>Post Reply</button>
            </div>
          </form>
        </div>
      `;
    }

    function renderHelpCommunityHtml(u) {
      if (helpState.activePostId) {
        const activePost = (helpState.posts || []).find(p => p && p.id === helpState.activePostId);
        if (activePost) return renderHelpCommunityPostDetailHtml(u, activePost);
        helpState.activePostId = '';
      }

      const posts = getFilteredHelpPosts();
      const allPosts = Array.isArray(helpState.posts) ? helpState.posts : [];
      const openCount = allPosts.filter(p => p && p.status === 'open').length;
      const solvedCount = allPosts.filter(p => p && p.status === 'solved').length;

      return `
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              ${[['all', `All (${allPosts.length})`], ['open', `Open (${openCount})`], ['solved', `Solved (${solvedCount})`]].map(([key, label]) => `
                <button type="button" data-help-filter="${key}" class="fiber-help-filter-btn ${helpState.communityFilter === key ? 'is-active' : ''} tabular-nums">${label}</button>
              `).join('')}
            </div>
            <button type="button" id="help-ask-toggle-btn" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs">
              <i data-lucide="${helpState.askOpen ? 'x' : 'plus'}" class="w-3.5 h-3.5"></i>
              <span>${helpState.askOpen ? 'Cancel' : 'Ask Question'}</span>
            </button>
          </div>

          ${helpState.askOpen ? `
            <form id="help-ask-form" class="fiber-help-ask-card space-y-3">
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div class="sm:col-span-2">
                  <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Question or Issue Title *</label>
                  <input type="text" id="help-ask-title" required minlength="4" maxlength="160" value="${esc(helpState.askDraft.title)}" placeholder="e.g. Cannot resolve Doubt task or Punch button missing" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Category</label>
                  <select id="help-ask-category" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs outline-none focus:border-blue-500">
                    ${HELP_COMMUNITY_CATEGORIES.map(cat => `<option value="${esc(cat)}" ${helpState.askDraft.category === cat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Describe what happened *</label>
                <textarea id="help-ask-body" required minlength="6" maxlength="4000" rows="3" placeholder="Explain steps or paste a screenshot (Ctrl+V) directly here…" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs outline-none focus:border-blue-500">${esc(helpState.askDraft.body)}</textarea>
              </div>
              ${helpState.askDraft.imageData ? `
                <div class="fiber-chat-preview-bar">
                  <div class="flex items-center gap-2 min-w-0">
                    <img src="${esc(helpState.askDraft.imageData)}" alt="Preview" class="w-10 h-10 rounded-lg object-cover border border-slate-300/60" />
                    <span class="text-xs font-semibold truncate">${esc(helpState.askDraft.imageName || 'Screenshot attached')}</span>
                  </div>
                  <button type="button" id="help-ask-remove-img" class="fiber-chat-icon-btn" title="Remove screenshot"><i data-lucide="x" class="w-4 h-4"></i></button>
                </div>
              ` : ''}
              <div class="flex items-center justify-between gap-2">
                <div>
                  <input type="file" id="help-ask-file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" />
                  <button type="button" id="help-ask-attach-btn" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
                    <i data-lucide="image-plus" class="w-3.5 h-3.5"></i>
                    <span>Attach Screenshot</span>
                  </button>
                </div>
                <button type="submit" id="help-ask-submit" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold" ${helpState.submittingPost ? 'disabled' : ''}>Post Question</button>
              </div>
            </form>
          ` : ''}

          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input type="search" id="help-community-search" value="${esc(helpState.communitySearch)}" placeholder="Search questions & solutions…" class="sm:col-span-2 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs outline-none focus:border-blue-500" />
            <select id="help-community-category" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500">
              <option value="all" ${helpState.communityCategory === 'all' ? 'selected' : ''}>All categories</option>
              ${HELP_COMMUNITY_CATEGORIES.map(cat => `<option value="${esc(cat)}" ${helpState.communityCategory === cat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}
            </select>
            <select id="help-community-sort" class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500">
              <option value="recent" ${helpState.communitySort === 'recent' ? 'selected' : ''}>Newest first</option>
              <option value="upvotes" ${helpState.communitySort === 'upvotes' ? 'selected' : ''}>Most upvoted</option>
              <option value="unanswered" ${helpState.communitySort === 'unanswered' ? 'selected' : ''}>Needs answer</option>
            </select>
          </div>

          <div class="space-y-2.5">
            ${posts.length ? posts.map(post => {
              const upvoters = Array.isArray(post.upvoterIds) ? post.upvoterIds : [];
              const hasUpvoted = upvoters.includes(u.id);
              const replyCount = Array.isArray(post.replies) ? post.replies.length : 0;
              return `
                <article class="fiber-help-post-row">
                  <button type="button" data-help-upvote="${esc(post.id)}" class="fiber-help-upvote-btn ${hasUpvoted ? 'is-active' : ''}" title="${hasUpvoted ? 'Remove upvote' : 'Upvote question'}">
                    <i data-lucide="chevron-up" class="w-4 h-4"></i>
                    <span class="tabular-nums">${upvoters.length}</span>
                  </button>
                  <button type="button" data-help-open-post="${esc(post.id)}" class="min-w-0 flex-1 text-left">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="fiber-help-status ${post.status === 'solved' ? 'is-solved' : 'is-open'}">${post.status === 'solved' ? '✓ Solved' : 'Open'}</span>
                      <span class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${esc(post.category)} · ${esc(post.authorName)} · ${esc(formatHelpRelativeTime(post.createdAt))}</span>
                    </div>
                    <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1 break-words">${esc(post.title)}</h4>
                    <p class="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2 break-words">${esc(post.body)}</p>
                    <div class="mt-2 flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>${replyCount} repl${replyCount === 1 ? 'y' : 'ies'}</span>
                      ${post.imageData ? '<span>· Screenshot attached</span>' : ''}
                    </div>
                  </button>
                </article>
              `;
            }).join('') : `
              <div class="fiber-empty-state py-10 text-center">
                <p class="text-sm font-bold text-slate-800 dark:text-slate-100">${allPosts.length ? 'No matching issues found' : 'No Help Community questions yet'}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${allPosts.length ? 'Try clearing filters or posting a new question.' : 'Ask the first question or share a common solution with the team.'}</p>
              </div>
            `}
          </div>
        </div>
      `;
    }

    function renderHelpDrawer({ preserveScroll = false } = {}) {
      const drawer = document.getElementById('fiber-help-drawer');
      const u = getCurrentUser();
      if (!drawer || !u) return;
      const prevBodyScroll = preserveScroll ? (drawer.querySelector('.fiber-help-drawer-body')?.scrollTop || 0) : 0;
      drawer.classList.toggle('is-wide', Boolean(helpState.wide));
      const openCount = (helpState.posts || []).filter(p => p && p.status === 'open').length;

      drawer.innerHTML = `
        <div class="fiber-help-drawer-head">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0"><i data-lucide="circle-help" class="w-4 h-4"></i></span>
            <div class="min-w-0">
              <h3 class="text-sm font-extrabold truncate">Help &amp; Community</h3>
              <p class="text-[11px] opacity-70 truncate">Role workflows &amp; live team Q&amp;A</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" id="help-drawer-expand" class="fiber-chat-icon-btn hidden sm:grid" title="${helpState.wide ? 'Compact drawer' : 'Expand drawer'}" aria-label="Toggle drawer width">
              <i data-lucide="${helpState.wide ? 'minimize-2' : 'maximize-2'}" class="w-4 h-4"></i>
            </button>
            <button type="button" id="help-drawer-close" class="fiber-chat-icon-btn" title="Close" aria-label="Close Help drawer">
              <i data-lucide="x" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <div class="fiber-help-mode-bar">
          <button type="button" data-help-section="guide" class="fiber-help-mode-btn ${helpState.activeSection === 'guide' ? 'is-active' : ''}">
            <i data-lucide="book-open-text" class="w-3.5 h-3.5"></i>
            <span>App Guide by Role</span>
          </button>
          <button type="button" data-help-section="community" class="fiber-help-mode-btn ${helpState.activeSection === 'community' ? 'is-active' : ''}">
            <i data-lucide="life-buoy" class="w-3.5 h-3.5"></i>
            <span>Help Community</span>
            <span id="help-community-open-count" class="fiber-help-mode-count tabular-nums ${openCount > 0 ? '' : 'hidden'}">${openCount}</span>
          </button>
        </div>

        <div class="fiber-help-drawer-body custom-scroll">
          ${helpState.activeSection === 'guide' ? renderHelpGuideHtml(u) : renderHelpCommunityHtml(u)}
        </div>
      `;
      if (window.lucide) lucide.createIcons({ nodes: [drawer] });
      bindHelpDrawerEvents(drawer, u);
      const bodyEl = drawer.querySelector('.fiber-help-drawer-body');
      if (preserveScroll && bodyEl) bodyEl.scrollTop = prevBodyScroll;
    }

    function bindHelpDrawerEvents(drawer, u) {
      drawer.querySelector('#help-drawer-close')?.addEventListener('click', () => closeHelpDrawer());
      drawer.querySelector('#help-drawer-expand')?.addEventListener('click', () => {
        helpState.wide = !helpState.wide;
        renderHelpDrawer({ preserveScroll: true });
      });

      drawer.querySelectorAll('[data-help-section]').forEach(btn => {
        btn.onclick = () => {
          helpState.activeSection = btn.dataset.helpSection === 'community' ? 'community' : 'guide';
          if (helpState.activeSection === 'community' && !helpState.loaded && !helpState.loading) {
            void fetchHelpPosts({ silent: true });
          }
          renderHelpDrawer();
        };
      });

      drawer.querySelectorAll('[data-help-role]').forEach(btn => {
        btn.onclick = () => {
          const role = btn.dataset.helpRole;
          if (HELP_ROLE_GUIDES[role]) {
            helpState.selectedRole = role;
            renderHelpDrawer();
          }
        };
      });

      const guideSearch = drawer.querySelector('#help-guide-search');
      if (guideSearch) {
        guideSearch.oninput = () => {
          helpState.guideSearch = guideSearch.value;
          const pos = guideSearch.selectionStart;
          renderHelpDrawer();
          const next = document.getElementById('help-guide-search');
          if (next) {
            next.focus({ preventScroll: true });
            if (typeof pos === 'number') next.setSelectionRange(pos, pos);
          }
        };
      }
      drawer.querySelector('#help-guide-clear-search')?.addEventListener('click', () => {
        helpState.guideSearch = '';
        renderHelpDrawer();
      });

      drawer.querySelectorAll('[data-help-jump-tab]').forEach(btn => {
        btn.onclick = () => {
          const targetTab = btn.dataset.helpJumpTab;
          closeHelpDrawer();
          if (targetTab) {
            state.activeTab = targetTab;
            if (targetTab === 'admin' && !canManageUsersCheck(u) && u.role !== 'Moderator') state.activeTab = 'dashboard';
            persistViewPreferences();
            render();
          }
        };
      });

      drawer.querySelectorAll('[data-help-filter]').forEach(btn => {
        btn.onclick = () => {
          helpState.communityFilter = btn.dataset.helpFilter || 'all';
          renderHelpDrawer();
        };
      });

      drawer.querySelector('#help-ask-toggle-btn')?.addEventListener('click', () => {
        helpState.askOpen = !helpState.askOpen;
        renderHelpDrawer();
      });

      const cSearch = drawer.querySelector('#help-community-search');
      if (cSearch) {
        cSearch.oninput = () => {
          helpState.communitySearch = cSearch.value;
          const pos = cSearch.selectionStart;
          renderHelpDrawer();
          const next = document.getElementById('help-community-search');
          if (next) {
            next.focus({ preventScroll: true });
            if (typeof pos === 'number') next.setSelectionRange(pos, pos);
          }
        };
      }

      drawer.querySelector('#help-community-category')?.addEventListener('change', e => {
        helpState.communityCategory = e.target.value || 'all';
        renderHelpDrawer();
      });
      drawer.querySelector('#help-community-sort')?.addEventListener('change', e => {
        helpState.communitySort = e.target.value || 'recent';
        renderHelpDrawer();
      });

      const bindHelpImageInputs = (textareaId, fileInputId, attachBtnId, removeBtnId, draftTarget) => {
        const ta = drawer.querySelector(`#${textareaId}`);
        const fileIn = drawer.querySelector(`#${fileInputId}`);
        const attachBtn = drawer.querySelector(`#${attachBtnId}`);
        const removeBtn = drawer.querySelector(`#${removeBtnId}`);

        const processImg = async file => {
          try {
            const compressed = await compressImageFile(file);
            draftTarget.imageData = compressed.imageData;
            draftTarget.imageName = compressed.imageName;
            renderHelpDrawer({ preserveScroll: true });
          } catch (err) {
            showToast(err.message || 'Could not attach screenshot.', 'error');
          }
        };

        if (ta) {
          ta.oninput = () => { draftTarget.body = ta.value; };
          ta.addEventListener('paste', e => {
            const pasted = extractImageFromClipboard(e);
            if (pasted) { e.preventDefault(); void processImg(pasted); }
          });
          ta.addEventListener('dragover', e => {
            if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
          });
          ta.addEventListener('drop', e => {
            const files = e.dataTransfer && e.dataTransfer.files;
            const img = files && Array.from(files).find(f => f && f.type && f.type.startsWith('image/'));
            if (img) { e.preventDefault(); void processImg(img); }
          });
        }
        if (attachBtn && fileIn) attachBtn.onclick = () => fileIn.click();
        if (fileIn) {
          fileIn.onchange = () => {
            const f = fileIn.files && fileIn.files[0];
            fileIn.value = '';
            if (f) void processImg(f);
          };
        }
        if (removeBtn) {
          removeBtn.onclick = () => {
            draftTarget.imageData = '';
            draftTarget.imageName = '';
            renderHelpDrawer({ preserveScroll: true });
          };
        }
      };

      const askTitle = drawer.querySelector('#help-ask-title');
      if (askTitle) askTitle.oninput = () => { helpState.askDraft.title = askTitle.value; };
      const askCategory = drawer.querySelector('#help-ask-category');
      if (askCategory) askCategory.onchange = () => { helpState.askDraft.category = askCategory.value; };
      bindHelpImageInputs('help-ask-body', 'help-ask-file', 'help-ask-attach-btn', 'help-ask-remove-img', helpState.askDraft);
      bindHelpImageInputs('help-reply-input', 'help-reply-file', 'help-reply-attach-btn', 'help-reply-remove-img', helpState.replyDraft);

      drawer.querySelector('#help-ask-form')?.addEventListener('submit', async e => {
        e.preventDefault();
        if (helpState.submittingPost) return;
        const title = String(helpState.askDraft.title || '').trim();
        const body = String(helpState.askDraft.body || '').trim();
        if (title.length < 4 || body.length < 6) {
          showToast('Please enter a short title and description.', 'warning');
          return;
        }
        helpState.submittingPost = true;
        renderHelpDrawer({ preserveScroll: true });
        try {
          const res = await apiRequest('/api/help/posts', {
            method: 'POST',
            body: JSON.stringify({
              title,
              category: helpState.askDraft.category,
              body,
              imageData: helpState.askDraft.imageData,
              imageName: helpState.askDraft.imageName
            })
          });
          if (res && res.post) {
            handleHelpPostCreated({ post: res.post });
            helpState.askOpen = false;
            helpState.activePostId = res.post.id;
            helpState.askDraft = { title: '', category: helpState.askDraft.category, body: '', imageData: '', imageName: '' };
            showToast('Question posted to Help Community.', 'success');
          }
        } catch (err) {
          showToast(err.message || 'Could not post question.', 'error');
        } finally {
          helpState.submittingPost = false;
          renderHelpDrawer();
        }
      });

      drawer.querySelectorAll('[data-help-open-post]').forEach(btn => {
        btn.onclick = () => {
          helpState.activePostId = btn.dataset.helpOpenPost || '';
          helpState.replyDraft = { body: '', imageData: '', imageName: '' };
          renderHelpDrawer();
        };
      });

      drawer.querySelector('#help-back-list-btn')?.addEventListener('click', () => {
        helpState.activePostId = '';
        renderHelpDrawer();
      });

      drawer.querySelectorAll('[data-help-upvote]').forEach(btn => {
        btn.onclick = async () => {
          const postId = btn.dataset.helpUpvote;
          if (!postId) return;
          try {
            const res = await apiRequest(`/api/help/posts/${encodeURIComponent(postId)}/upvote`, { method: 'POST', skipOverlay: true });
            if (res && res.post) handleHelpPostUpdated({ post: res.post });
          } catch (err) {
            showToast(err.message || 'Could not update vote.', 'error');
          }
        };
      });

      drawer.querySelectorAll('[data-help-solve-post]').forEach(btn => {
        btn.onclick = async () => {
          const postId = btn.dataset.helpSolvePost;
          const status = btn.dataset.nextStatus === 'open' ? 'open' : 'solved';
          try {
            const res = await apiRequest(`/api/help/posts/${encodeURIComponent(postId)}/solve`, {
              method: 'PATCH',
              body: JSON.stringify({ status })
            });
            if (res && res.post) {
              handleHelpPostUpdated({ post: res.post });
              showToast(status === 'solved' ? 'Marked as Solved.' : 'Issue reopened.', 'success');
            }
          } catch (err) {
            showToast(err.message || 'Could not update status.', 'error');
          }
        };
      });

      drawer.querySelectorAll('[data-help-accept-reply]').forEach(btn => {
        btn.onclick = async () => {
          const replyId = btn.dataset.helpAcceptReply;
          const postId = btn.dataset.helpPostId;
          if (!postId || !replyId) return;
          try {
            const res = await apiRequest(`/api/help/posts/${encodeURIComponent(postId)}/solve`, {
              method: 'PATCH',
              body: JSON.stringify({ status: 'solved', acceptedReplyId: replyId })
            });
            if (res && res.post) {
              handleHelpPostUpdated({ post: res.post });
              showToast('Accepted solution and marked Solved.', 'success');
            }
          } catch (err) {
            showToast(err.message || 'Could not accept solution.', 'error');
          }
        };
      });

      drawer.querySelectorAll('[data-help-delete-post]').forEach(btn => {
        btn.onclick = async () => {
          const postId = btn.dataset.helpDeletePost;
          if (!postId) return;
          try {
            await apiRequest(`/api/help/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
            handleHelpPostDeleted({ id: postId });
            showToast('Help post removed.', 'info');
          } catch (err) {
            showToast(err.message || 'Could not delete post.', 'error');
          }
        };
      });

      drawer.querySelectorAll('[data-help-delete-reply]').forEach(btn => {
        btn.onclick = async () => {
          const replyId = btn.dataset.helpDeleteReply;
          const postId = btn.dataset.helpPostId;
          if (!postId || !replyId) return;
          try {
            const res = await apiRequest(`/api/help/posts/${encodeURIComponent(postId)}/replies/${encodeURIComponent(replyId)}`, { method: 'DELETE' });
            if (res && res.post) handleHelpPostUpdated({ post: res.post });
          } catch (err) {
            showToast(err.message || 'Could not delete reply.', 'error');
          }
        };
      });

      drawer.querySelectorAll('[data-help-zoom-img]').forEach(img => {
        img.onclick = () => openChatLightbox(img.src, img.alt);
      });

      drawer.querySelector('#help-reply-form')?.addEventListener('submit', async e => {
        e.preventDefault();
        if (helpState.submittingReply || !helpState.activePostId) return;
        const body = String(helpState.replyDraft.body || '').trim();
        if (!body && !helpState.replyDraft.imageData) {
          showToast('Type a reply or attach a screenshot.', 'warning');
          return;
        }
        helpState.submittingReply = true;
        renderHelpDrawer({ preserveScroll: true });
        try {
          const res = await apiRequest(`/api/help/posts/${encodeURIComponent(helpState.activePostId)}/replies`, {
            method: 'POST',
            body: JSON.stringify({
              body,
              imageData: helpState.replyDraft.imageData,
              imageName: helpState.replyDraft.imageName
            })
          });
          if (res && res.post) {
            handleHelpPostUpdated({ post: res.post });
            helpState.replyDraft = { body: '', imageData: '', imageName: '' };
          }
        } catch (err) {
          showToast(err.message || 'Could not post reply.', 'error');
        } finally {
          helpState.submittingReply = false;
          renderHelpDrawer({ preserveScroll: true });
        }
      });
    }

    function canManageUsersCheck(u) {
      return Boolean(u && u.role === 'Admin');
    }

    initializeApp();
