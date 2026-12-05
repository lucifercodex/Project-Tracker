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

    const JOB_STATUSES = [
      'Not Started',
      'Production In Progress',
      'QC In Progress',
      'Delivery Today',
      'In Query',
      'Hold By Client',
      'Completed'
    ];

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
              locked: p.status === 'Completed'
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
        revision: 0,
        currentUserId: null,
        activeTab: 'jobs',
        selectedJobId: null,
        jobViewMode: 'list',
        jobSearchQuery: '',
        jobStatusFilter: 'All',
        dashboardMode: 'job',
        searchQuery: '',
        statusFilter: 'All',
        categoryFilter: 'All'
      };
    }

    let state = createInitialState();
    let socket = null;
    let currentSessionUser = null;
    let saveQueue = Promise.resolve();
    let savesPending = 0;
    let connectionState = 'connecting';

    function updateSyncIndicator() {
      const label = document.getElementById('sync-status-text');
      const dot = document.getElementById('sync-status-dot');
      if (!label || !dot) return;
      if (savesPending > 0) {
        label.textContent = 'Saving changes…';
        dot.className = 'inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse';
      } else if (connectionState === 'connected') {
        label.textContent = 'Live Sync Connected';
        dot.className = 'inline-block w-2 h-2 rounded-full bg-emerald-500';
      } else if (connectionState === 'degraded') {
        label.textContent = 'Sync Issue';
        dot.className = 'inline-block w-2 h-2 rounded-full bg-rose-500';
      } else {
        label.textContent = 'Reconnecting…';
        dot.className = 'inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse';
      }
    }

    async function apiRequest(url, options = {}) {
      const response = await fetch(url, {
        credentials: 'same-origin',
        ...options,
        headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401 && currentSessionUser) {
          currentSessionUser = null;
          if (socket) { socket.disconnect(); socket = null; }
          state.currentUserId = null;
          renderLoginPage();
        }
        throw new Error(data.error || `Request failed (${response.status})`);
      }
      return data;
    }

    function applyServerState(serverState, preserveView = true) {
      // Server state contains business records only. Always restore the client-side view
      // defaults after login/setup so the user lands on Jobs & Tasks instead of a blank page.
      const viewSource = preserveView ? state : createInitialState();
      const view = {
        activeTab: viewSource.activeTab || 'jobs',
        selectedJobId: viewSource.selectedJobId || null,
        jobViewMode: viewSource.jobViewMode || 'list',
        jobSearchQuery: viewSource.jobSearchQuery || '',
        jobStatusFilter: viewSource.jobStatusFilter || 'All',
        dashboardMode: viewSource.dashboardMode || 'job',
        searchQuery: viewSource.searchQuery || '',
        statusFilter: viewSource.statusFilter || 'All',
        categoryFilter: viewSource.categoryFilter || 'All'
      };
      state = { ...serverState, ...view, currentUserId: currentSessionUser ? currentSessionUser.id : null };
    }

    function startSocket() {
      if (socket || !window.io || !currentSessionUser || currentSessionUser.mustChangePassword) return;
      connectionState = 'connecting';
      socket = io({ withCredentials: true, reconnection: true, reconnectionAttempts: Infinity, reconnectionDelayMax: 5000 });
      socket.on('connect', () => { connectionState = 'connected'; updateSyncIndicator(); });
      socket.on('disconnect', () => { connectionState = 'connecting'; updateSyncIndicator(); });
      socket.on('state:sync', serverState => {
        if (!serverState || !Array.isArray(serverState.jobs) || savesPending > 0) return;
        if (Number(serverState.revision || 0) <= Number(state.revision || 0)) return;
        applyServerState(serverState, true);
        render();
      });
      socket.on('connect_error', () => { connectionState = 'degraded'; updateSyncIndicator(); });
      updateSyncIndicator();
    }

    function setAuthenticated(data) {
      if (socket) { socket.disconnect(); socket = null; }
      currentSessionUser = data.user;
      applyServerState(data.state, false);
      startSocket();
    }

    async function saveState(broadcast = true) {
      if (!broadcast || !currentSessionUser) return true;
      const snapshot = JSON.parse(JSON.stringify({ jobs: state.jobs, activityLogs: state.activityLogs, attendanceLogs: state.attendanceLogs }));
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
      try {
        const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
        const session = await response.json();
        if (session.setupRequired) return renderSetupPage();
        if (session.authenticated) {
          setAuthenticated(session);
          return render();
        }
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
    function showToast(msg, type = 'success') {
      const container = document.getElementById('toast-container');
      const colors = {
        success: 'bg-emerald-600 text-white',
        error: 'bg-rose-600 text-white',
        info: 'bg-slate-800 text-white',
        warn: 'bg-amber-500 text-slate-950'
      };
      const el = document.createElement('div');
      el.className = `px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium flex items-center gap-2 transition-all ${colors[type] || colors.info}`;
      el.textContent = msg;
      container.appendChild(el);
      setTimeout(() => { el.remove(); }, 3500);
    }

    function openModal(html) {
      const root = document.getElementById('modal-root');
      root.innerHTML = html;
      root.classList.remove('hidden');
      if (window.lucide) lucide.createIcons();
    }

    function closeModal() {
      const root = document.getElementById('modal-root');
      root.classList.add('hidden');
      root.innerHTML = '';
    }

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

    function buildEmployeeMetrics() {
      const metrics = new Map();
      state.users.forEach(user => metrics.set(user.name, { name: user.name, employeeId: user.employeeId, role: user.role, updates: 0, completed: 0, queries: 0, lastActive: '' }));
      state.activityLogs.forEach(log => {
        const name = log.userName || 'Unknown';
        if (!metrics.has(name)) metrics.set(name, { name, employeeId: '', role: log.userRole || '', updates: 0, completed: 0, queries: 0, lastActive: '' });
        const item = metrics.get(name);
        if (/Task|Query|Doubt|Job Status|File Path/i.test(log.action || '')) item.updates += 1;
        if (log.action === 'Task Completed' || log.newStatus === 'Completed') item.completed += 1;
        if (['Have Doubt', 'Need Query Raise'].includes(log.newStatus) || ['Doubt Raised', 'Query Raised'].includes(log.action)) item.queries += 1;
        if (Date.parse(log.timestamp || '') > Date.parse(item.lastActive || '')) item.lastActive = log.timestamp;
      });
      return [...metrics.values()].sort((a, b) => b.completed - a.completed || b.updates - a.updates || a.name.localeCompare(b.name));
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
        'Completed': 'bg-emerald-50 text-emerald-700 border-emerald-200'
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
            <button type="submit" class="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">Sign In</button>
          </form>
        </div>
      `);
      document.getElementById('close-modal-btn').onclick = closeModal;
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
              <label class="block text-xs font-semibold text-slate-600 mb-1">Job Completed / Output File Path (Optional)</label>
              <input name="outputFilePath" placeholder="\\\\NAS01\\Projects\\State-City\\PRJ_Output" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-xs font-semibold text-slate-600 mb-1">Initial Job Status</label>
              <select name="status" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                ${JOB_STATUSES.map(s => `<option value="${s}">${s}</option>`).join('')}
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
          if (window.lucide) lucide.createIcons();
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
            <div class="sm:col-span-2"><label class="block text-xs font-semibold text-slate-600 mb-1">Input Data Path *</label><input name="inputDataPath" required value="${esc(job.inputDataPath)}" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono" /></div>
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
        const metadataKeys = ['state', 'cityName', 'projectNumber', 'hubId', 'infiniumId', 'clliCode', 'receivedDate', 'dueDate', 'inputDataPath'];
        if (metadataKeys.some(key => before[key] !== job[key])) logActivity('Job Details Updated', job.projectNumber, 'Job', previousProject, nextProject, job.inputDataPath, 'Job metadata edited');
        if (before.outputFilePath !== job.outputFilePath) logActivity('Job Output Path Updated', job.projectNumber, 'Job Level', job.status, job.status, job.outputFilePath, 'Output path edited');
        await saveState();
        closeModal();
        render();
        showToast(`Updated ${job.projectNumber}.`);
      };
    }

    async function handleTaskStatusChange(jobId, taskId, newStatus) {
      const job = state.jobs.find(j => j.id === jobId);
      const task = job && job.tasks.find(t => t.id === taskId);
      if (!job || !task) return;
      const u = getCurrentUser();

      if (task.locked && u.role === 'User') {
        showToast('Completed tasks are locked. Ask a Moderator or Admin to revert.', 'error');
        render();
        return;
      }

      const oldStatus = task.status;
      if (oldStatus === newStatus) return;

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
          closeModal(); render(); showToast(`Resolved query for "${task.name}"`);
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
          render();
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
          closeModal();
          render();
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
      render();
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
      document.getElementById('revert-form').onsubmit = (e) => {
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
        saveState();
        closeModal();
        render();
        showToast(`Reverted "${task.name}" to ${targetStatus}`);
      };
    }

    function updateTaskFilePath(jobId, taskId, newPath) {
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
      saveState();
      render();
      showToast('Task file path saved');
    }

    function updateJobFilePath(jobId, newPath) {
      const job = state.jobs.find(j => j.id === jobId);
      if (!job) return;
      const trimmed = newPath.trim();
      if (trimmed === job.outputFilePath) return;
      job.outputFilePath = trimmed;
      logActivity('Job Output Path Updated', job.projectNumber, 'Job Level', job.status, job.status, trimmed, '');
      saveState();
      render();
      showToast('Job output file path saved');
    }

    function updateJobStatus(jobId, newStatus) {
      const current = getCurrentUser();
      if (!current || !['Admin', 'Moderator'].includes(current.role)) { showToast('Only Admin or Moderator can change job status.', 'error'); render(); return; }
      const job = state.jobs.find(j => j.id === jobId);
      if (!job || job.status === newStatus) return;
      const old = job.status;
      job.status = newStatus;
      logActivity('Job Status Updated', job.projectNumber, 'Job Level', old, newStatus, job.outputFilePath, '');
      saveState();
      render();
      showToast(`Job ${job.projectNumber} → ${newStatus}`);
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
      } else {
        const now = new Date();
        const inTime = new Date(open.punchIn);
        const diffHours = Math.max(0, (now - inTime) / 3600000);
        const ot = Math.max(0, diffHours - open.scheduledHours);
        open.punchOut = now.toISOString();
        open.workedHours = Number(diffHours.toFixed(2));
        open.overtimeHours = Number(ot.toFixed(2));
        logActivity('Punch Out', 'Attendance', `${open.shift} Shift`, 'Punched In', 'Punched Out', '', `Worked: ${open.workedHours}h, OT: ${open.overtimeHours}h`);
        saveState();
        render();
        showToast(`Punched Out — Worked ${open.workedHours}h (OT: ${open.overtimeHours}h)`);
      }
    }

    // =========================================================================
    // 5. RENDERING
    // =========================================================================
    let chartInstances = [];
    function destroyCharts() {
      chartInstances.forEach(c => { try { c.destroy(); } catch (e) {} });
      chartInstances = [];
    }

    function renderSetupPage() {
      const app = document.getElementById('app');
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
      if (window.lucide) lucide.createIcons();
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

    function renderLoginPage() {
      const app = document.getElementById('app');
      app.innerHTML = `
        <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-slate-100 p-4">
          <div class="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 sm:p-8">
            <div class="flex items-center gap-3 mb-6"><div class="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center"><i data-lucide="layers" class="w-6 h-6"></i></div><div><h1 class="text-xl font-bold text-slate-900">FiberOps Task Logger</h1><p class="text-xs text-slate-500">Secure employee sign in</p></div></div>
            <form id="page-login-form" class="space-y-4">
              <div><label class="block text-xs font-semibold text-slate-700 mb-1">Employee ID *</label><input name="employeeId" required autocomplete="username" placeholder="e.g. EMP-001" class="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm font-mono uppercase" /></div>
              <div><label class="block text-xs font-semibold text-slate-700 mb-1">Password *</label><input name="password" type="password" required autocomplete="current-password" class="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm" /></div>
              <button type="submit" class="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold shadow-xs">Sign In</button>
              <p class="text-[11px] text-center text-slate-500">Forgot your password? Contact an Administrator for a one-time temporary password.</p>
            </form>
          </div>
        </div>`;
      if (window.lucide) lucide.createIcons();
      document.getElementById('page-login-form').onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const data = await apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ employeeId: String(fd.get('employeeId')).trim(), password: fd.get('password') }) });
          setAuthenticated(data);
          render();
          showToast(`Welcome, ${data.user.name}`);
        } catch (error) { showToast(error.message, 'error'); }
      };
    }

    function renderSetPasswordPage(u) {
      const app = document.getElementById('app');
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
      if (window.lucide) lucide.createIcons();
      document.getElementById('cancel-set-pw-btn').onclick = async () => {
        try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch (_) {}
        currentSessionUser = null;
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

    function render() {
      destroyCharts();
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
      app.innerHTML = `
        <header class="bg-white border-b border-slate-200 sticky top-0 z-30">
          <div class="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
                <i data-lucide="layers" class="w-5 h-5"></i>
              </div>
              <div>
                <h1 class="text-base font-bold text-slate-900 leading-tight">FiberOps Task Logger</h1>
                <p class="text-xs text-slate-500 flex items-center gap-1.5">
                  <span id="sync-status-dot" class="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                  <span id="sync-status-text">${savesPending > 0 ? 'Saving changes…' : connectionState === 'connected' ? 'Live Sync Connected' : 'Reconnecting…'}</span>
                  <span>• ${state.jobs.length} Jobs</span>
                </p>
              </div>
            </div>

            <nav class="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
              ${[
                { id: 'jobs', label: 'Jobs & Tasks', icon: 'folder-kanban' },
                { id: 'dashboard', label: 'Monitoring', icon: 'bar-chart-3' },
                { id: 'activity', label: 'Activity Log', icon: 'history' },
                { id: 'attendance', label: 'Shifts & OT', icon: 'clock' },
                ...(canManageShifts ? [{ id: 'admin', label: canManageUsers ? 'Users & Shifts' : 'Assign Shifts', icon: 'users' }] : [])
              ].map(t => `
                <button data-tab="${t.id}" class="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition ${state.activeTab === t.id ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
                  <i data-lucide="${t.icon}" class="w-3.5 h-3.5"></i>
                  ${t.label}
                </button>
              `).join('')}
            </nav>

            <div class="flex items-center gap-2">
              <button id="punch-btn" class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${openPunch ? 'bg-rose-600 hover:bg-rose-700 text-white' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                <i data-lucide="${openPunch ? 'log-out' : 'log-in'}" class="w-3.5 h-3.5"></i>
                ${openPunch ? 'Punch Out' : 'Punch In'}
              </button>
              <button id="switch-user-btn" class="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs">
                <span class="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">${esc(u.initials)}</span>
                <span class="font-semibold text-slate-800">${esc(u.name)}</span>
                <span class="font-mono text-[11px] text-slate-500">${esc(u.employeeId)}</span>
                <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">${u.role}</span>
                <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-slate-400"></i>
              </button>
              <button id="signout-btn" title="Sign Out" class="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-600 text-slate-600 text-xs">
                <i data-lucide="power" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
        </header>

        <main class="flex-1 max-w-7xl w-full mx-auto px-4 py-5">
          ${state.activeTab === 'jobs' ? renderJobsTab(canCreateJob) : ''}
          ${state.activeTab === 'dashboard' ? renderDashboardTab() : ''}
          ${state.activeTab === 'activity' ? renderActivityTab() : ''}
          ${state.activeTab === 'attendance' ? renderAttendanceTab() : ''}
          ${state.activeTab === 'admin' ? renderAdminTab(canManageUsers, canManageShifts) : ''}
        </main>
      `;

      if (window.lucide) lucide.createIcons();
      bindEvents();
      if (state.activeTab === 'dashboard') initDashboardCharts();
    }

    function renderJobsTab(canCreateJob) {
      const u = getCurrentUser();
      const canRevert = u.role === 'Admin' || u.role === 'Moderator';
      const canDeleteJobs = u.role === 'Admin';
      const viewMode = state.jobViewMode || 'list';

      // PAGE 1: ALL JOBS & CURRENT STATUS
      if (viewMode === 'list') {
        const q = (state.jobSearchQuery || '').trim().toLowerCase();
        const stFilter = state.jobStatusFilter || 'All';
        const showArchived = Boolean(state.showArchivedJobs);
        const filteredJobs = state.jobs.filter(j => {
          const matchArchive = Boolean(j.archivedAt) === showArchived;
          const matchSt = stFilter === 'All' || j.status === stFilter;
          const matchQ = !q || j.projectNumber.toLowerCase().includes(q) || j.cityName.toLowerCase().includes(q) || j.state.toLowerCase().includes(q) || j.hubId.toLowerCase().includes(q) || j.clliCode.toLowerCase().includes(q);
          return matchArchive && matchSt && matchQ;
        });

        return `
          <div class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-bold text-slate-900">${showArchived ? 'Archived Jobs' : 'Active Jobs'} (${filteredJobs.length})</h2>
                <p class="text-xs text-slate-500">${showArchived ? 'Archived jobs are retained for historical reference.' : 'View active jobs, progress and all 48 tasks.'}</p>
              </div>
              <div class="flex items-center gap-2">
                <button id="toggle-archived-jobs" class="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-xs font-semibold">${showArchived ? 'View Active Jobs' : 'View Archived'}</button>
              ${canCreateJob && !showArchived ? `
                <button type="button" id="new-job-btn" class="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-xs">
                  <i data-lucide="plus" class="w-4 h-4"></i> New Job
                </button>
              ` : ''}
              </div>
            </div>

            <div class="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
              <div class="relative flex-1 min-w-[200px]">
                <input id="job-search-input" value="${esc(state.jobSearchQuery || '')}" placeholder="Search by Project #, City, State, HUB ID, or CLLI..." class="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
                <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2"></i>
              </div>
              <select id="job-list-status-filter" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
                <option value="All">All Job Statuses</option>
                ${JOB_STATUSES.map(st => `<option value="${st}" ${stFilter === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>

            <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                  <tr>
                    <th class="px-4 py-3">Project #</th>
                    <th class="px-4 py-3">Location</th>
                    <th class="px-4 py-3">HUB / Infinium / CLLI</th>
                    <th class="px-4 py-3">Due Date</th>
                    <th class="px-4 py-3">Current Status</th>
                    <th class="px-4 py-3">Task Progress</th>
                    <th class="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${filteredJobs.length === 0 ? `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-500">No jobs match your filter.</td></tr>` : ''}
                  ${filteredJobs.map(j => {
                    const done = j.tasks.filter(t => t.status === 'Completed').length;
                    const pct = Math.round((done / j.tasks.length) * 100);
                    const doubts = j.tasks.filter(t => t.status === 'Have Doubt' || t.status === 'Need Query Raise').length;
                    return `
                      <tr class="hover:bg-blue-50/40 transition">
                        <td class="px-4 py-3 font-bold text-slate-900">
                          <button data-open-job="${j.id}" class="text-left hover:text-blue-600 hover:underline">${esc(j.projectNumber)}</button>
                          ${doubts > 0 ? `<span class="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">${doubts} Doubt/Query</span>` : ''}
                        </td>
                        <td class="px-4 py-3 text-slate-700">${esc(j.cityName)}, ${esc(j.state)}</td>
                        <td class="px-4 py-3 text-slate-500">${esc(j.hubId)} • ${esc(j.infiniumId)} • ${esc(j.clliCode)}</td>
                        <td class="px-4 py-3 font-medium text-slate-800">${esc(j.dueDate)}</td>
                        <td class="px-4 py-3">
                          <span class="px-2.5 py-0.5 rounded-full border font-semibold ${statusBadgeClass(j.status)}">${esc(j.status)}</span>
                        </td>
                        <td class="px-4 py-3 min-w-[140px]">
                          <div class="flex items-center justify-between text-[11px] mb-1">
                            <span class="font-semibold text-slate-700">${done}/${j.tasks.length}</span>
                            <span class="text-slate-500">${pct}%</span>
                          </div>
                          <div class="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                            <div class="bg-blue-600 h-1.5 rounded-full" style="width:${pct}%"></div>
                          </div>
                        </td>
                        <td class="px-4 py-3 text-right">
                          <div class="inline-flex items-center justify-end gap-1.5">
                            <button data-open-job="${j.id}" class="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-blue-600 text-white rounded-lg text-xs font-semibold transition">
                              Open Details <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
                            </button>
                            ${canDeleteJobs ? `<button type="button" data-delete-job="${esc(j.id)}" title="Permanently delete ${esc(j.projectNumber)}" aria-label="Permanently delete ${esc(j.projectNumber)}" class="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:border-rose-300" ><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      // PAGE 2: JOB DETAILS & 48 TASKS
      const selectedJob = state.jobs.find(j => j.id === state.selectedJobId) || state.jobs[0];
      if (!selectedJob) {
        return `<div class="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">No job selected. <button id="back-to-jobs-btn" class="text-blue-600 font-semibold underline ml-1">Back to All Jobs</button></div>`;
      }

      const filteredTasks = selectedJob.tasks.filter(t => {
        const matchCat = state.categoryFilter === 'All' || t.category === state.categoryFilter;
        const matchStatus = state.statusFilter === 'All' || t.status === state.statusFilter;
        const q = state.searchQuery.trim().toLowerCase();
        const matchQ = !q || String(t.name || '').toLowerCase().includes(q) || String(t.subgroup || '').toLowerCase().includes(q) || String(t.filePath || '').toLowerCase().includes(q);
        return matchCat && matchStatus && matchQ;
      });

      const grouped = {};
      filteredTasks.forEach(t => {
        if (!grouped[t.category]) grouped[t.category] = [];
        grouped[t.category].push(t);
      });

      const doneCount = selectedJob.tasks.filter(t => t.status === 'Completed').length;
      const doubtCount = selectedJob.tasks.filter(t => t.status === 'Have Doubt' || t.status === 'Need Query Raise').length;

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
                  <span class="text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">${doneCount}/${selectedJob.tasks.length} Completed</span>
                  ${doubtCount > 0 ? `<span class="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">${doubtCount} Doubt/Query</span>` : ''}
                </div>
                <p class="text-xs text-slate-500 mt-1">Created by ${esc(selectedJob.createdBy)} • Received: ${esc(selectedJob.receivedDate)} • Due: <strong class="text-slate-700">${esc(selectedJob.dueDate)}</strong></p>
              </div>
              <div class="flex items-center gap-2">
                <label class="text-xs font-semibold text-slate-600">Job Status:</label>
                <select id="job-status-select" data-job-id="${selectedJob.id}" ${!['Admin', 'Moderator'].includes(getCurrentUser().role) ? 'disabled title="Only Admin or Moderator can change job status"' : ''} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white">
                  ${JOB_STATUSES.map(st => `<option value="${st}" ${selectedJob.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200/80 mb-3">
              <div><span class="text-slate-500 block">HUB ID</span><span class="font-semibold text-slate-800">${esc(selectedJob.hubId)}</span></div>
              <div><span class="text-slate-500 block">Infinium ID</span><span class="font-semibold text-slate-800">${esc(selectedJob.infiniumId)}</span></div>
              <div><span class="text-slate-500 block">CLLI Code</span><span class="font-semibold text-slate-800">${esc(selectedJob.clliCode)}</span></div>
              <div><span class="text-slate-500 block">Input Data Path</span><span class="font-mono text-[11px] text-blue-700 break-all">${esc(selectedJob.inputDataPath)}</span></div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <label class="text-xs font-semibold text-slate-700 whitespace-nowrap">Job Completed Output Path:</label>
              <input id="job-output-path-input" data-job-id="${selectedJob.id}" value="${esc(selectedJob.outputFilePath)}" placeholder="Paste or type shared folder path / link (Optional)..." class="flex-1 min-w-[220px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white" />
              <button id="save-job-path-btn" data-job-id="${selectedJob.id}" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold">Save Path</button>
              ${selectedJob.outputFilePath ? `<button data-copy-path="${esc(selectedJob.outputFilePath)}" class="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium hover:bg-slate-50">Copy</button>` : ''}
            </div>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
            <div class="relative flex-1 min-w-[180px]">
              <input id="task-search-input" value="${esc(state.searchQuery)}" placeholder="Search 48 tasks or file paths..." class="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs" />
              <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2"></i>
            </div>
            <select id="cat-filter-select" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
              <option value="All">All Categories</option>
              ${TASK_TEMPLATE.map(c => `<option value="${c.category}" ${state.categoryFilter === c.category ? 'selected' : ''}>${c.category}</option>`).join('')}
            </select>
            <select id="status-filter-select" class="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white">
              <option value="All">All Statuses</option>
              ${TASK_STATUSES.map(st => `<option value="${st}" ${state.statusFilter === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </div>

          <div class="space-y-3">
            ${Object.keys(grouped).length === 0 ? `<div class="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">No tasks match your filter.</div>` : ''}
            ${Object.entries(grouped).map(([cat, tasks]) => `
              <div class="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                <div class="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <h3 class="text-xs font-bold uppercase tracking-wider text-slate-700">${esc(cat)}</h3>
                  <span class="text-xs text-slate-500 font-medium">${tasks.filter(t => t.status === 'Completed').length}/${tasks.length} Done</span>
                </div>
                <div class="divide-y divide-slate-100">
                  ${tasks.map(t => `
                    <div class="p-3 hover:bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="text-sm font-semibold text-slate-800">${esc(t.name)}</span>
                          <span class="text-[11px] text-slate-400">${esc(t.subgroup)}</span>
                          ${t.locked ? `<span class="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded"><i data-lucide="lock" class="w-3 h-3"></i>Locked</span>` : ''}
                        </div>
                        ${t.note ? `<p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1 inline-block"><strong>Note:</strong> ${esc(t.note)}</p>` : ''}
                        ${t.assignedTo ? `<p class="text-[11px] text-blue-700 mt-0.5">Assigned to ${esc((state.users.find(employee => employee.id === t.assignedTo) || {}).name || 'Unavailable employee')}</p>` : `<p class="text-[11px] text-slate-400 mt-0.5">Unassigned · the first user to update the status will automatically own this task</p>`}
                        ${t.updatedBy ? `<p class="text-[11px] text-slate-400 mt-0.5">Last updated by ${esc(t.updatedBy)} • ${formatDT(t.updatedAt)}</p>` : ''}
                      </div>

                      <div class="flex flex-wrap items-center gap-2">
                        ${canRevert ? `<select data-assign-task="${t.id}" data-job-id="${selectedJob.id}" title="Assign task to employee" class="max-w-40 px-2 py-1 border border-slate-300 rounded-md text-xs bg-white"><option value="">Unassigned</option>${state.users.map(employee => `<option value="${employee.id}" ${t.assignedTo === employee.id ? 'selected' : ''}>${esc(employee.name)}</option>`).join('')}</select>` : ''}
                        <div class="flex items-center gap-1">
                          <input data-task-path-input="${t.id}" data-job-id="${selectedJob.id}" ${(t.locked && !canRevert) || (!canRevert && t.assignedTo !== u.id) ? 'disabled title="Completed or assigned to another employee"' : ''} value="${esc(t.filePath)}" placeholder="Task file path (optional)..." class="w-48 sm:w-56 px-2.5 py-1 border border-slate-300 rounded-md text-xs font-mono bg-white" />
                          ${t.filePath ? `<button data-copy-path="${esc(t.filePath)}" title="Copy Path" class="p-1.5 border border-slate-200 rounded-md hover:bg-slate-100 text-slate-600"><i data-lucide="copy" class="w-3.5 h-3.5"></i></button>` : ''}
                        </div>

                        <select data-task-status="${t.id}" data-job-id="${selectedJob.id}" ${t.locked || (!canRevert && Boolean(t.assignedTo) && t.assignedTo !== u.id) ? 'disabled title="Completed or assigned to another employee"' : ''} class="px-2.5 py-1 rounded-md border text-xs font-semibold ${statusBadgeClass(t.status)} ${t.locked || (!canRevert && Boolean(t.assignedTo) && t.assignedTo !== u.id) ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}">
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
            `).join('')}
          </div>
        </div>
      `;
    }

    function renderDashboardTab() {
      const modes = [
        { id: 'job', label: 'Job Wise' },
        { id: 'task', label: 'Task Wise' },
        { id: 'delivery', label: 'Delivery Wise' },
        { id: 'employee', label: 'Employee Wise' },
        { id: 'weekly', label: 'Weekly' },
        { id: 'monthly', label: 'Monthly' }
      ];

      const totalJobs = state.jobs.length;
      const totalTasks = state.jobs.reduce((acc, j) => acc + j.tasks.length, 0);
      const completedTasks = state.jobs.reduce((acc, j) => acc + j.tasks.filter(t => t.status === 'Completed').length, 0);
      const doubtTasks = state.jobs.reduce((acc, j) => acc + j.tasks.filter(t => t.status === 'Have Doubt' || t.status === 'Need Query Raise').length, 0);

      let contentHtml = '';
      if (state.dashboardMode === 'job') {
        contentHtml = `
          <div class="overflow-x-auto bg-white rounded-xl border border-slate-200">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                <tr>
                  <th class="px-4 py-3">Project #</th>
                  <th class="px-4 py-3">Location</th>
                  <th class="px-4 py-3">Job Status</th>
                  <th class="px-4 py-3">Due Date</th>
                  <th class="px-4 py-3">Completed</th>
                  <th class="px-4 py-3">In Progress</th>
                  <th class="px-4 py-3">Doubt / Query</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${state.jobs.map(j => {
                  const done = j.tasks.filter(t => t.status === 'Completed').length;
                  const ip = j.tasks.filter(t => t.status === 'In Progress').length;
                  const dq = j.tasks.filter(t => t.status === 'Have Doubt' || t.status === 'Need Query Raise').length;
                  return `
                    <tr class="hover:bg-slate-50">
                      <td class="px-4 py-3 font-bold text-slate-900">${esc(j.projectNumber)}</td>
                      <td class="px-4 py-3">${esc(j.cityName)}, ${esc(j.state)}</td>
                      <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full border font-semibold ${statusBadgeClass(j.status)}">${esc(j.status)}</span></td>
                      <td class="px-4 py-3 font-medium">${esc(j.dueDate)}</td>
                      <td class="px-4 py-3 font-semibold text-emerald-700">${done}/${j.tasks.length}</td>
                      <td class="px-4 py-3 text-blue-700 font-semibold">${ip}</td>
                      <td class="px-4 py-3 text-amber-700 font-semibold">${dq}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `;
      } else if (state.dashboardMode === 'task') {
        const taskAgg = {};
        state.jobs.forEach(j => j.tasks.forEach(t => {
          if (!taskAgg[t.name]) taskAgg[t.name] = { category: t.category, total: 0, Completed: 0, 'In Progress': 0, 'Not Started': 0, 'Have Doubt': 0, 'Need Query Raise': 0, 'QC Required': 0 };
          taskAgg[t.name].total++;
          taskAgg[t.name][t.status] = (taskAgg[t.name][t.status] || 0) + 1;
        }));
        contentHtml = `
          <div class="overflow-x-auto bg-white rounded-xl border border-slate-200 max-h-[55vh] overflow-y-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase sticky top-0">
                <tr>
                  <th class="px-4 py-3">Task Name</th>
                  <th class="px-4 py-3">Category</th>
                  <th class="px-4 py-3">Completed</th>
                  <th class="px-4 py-3">In Progress</th>
                  <th class="px-4 py-3">QC Req</th>
                  <th class="px-4 py-3">Doubt/Query</th>
                  <th class="px-4 py-3">Not Started</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${Object.entries(taskAgg).map(([name, c]) => `
                  <tr class="hover:bg-slate-50">
                    <td class="px-4 py-2.5 font-semibold text-slate-800">${esc(name)}</td>
                    <td class="px-4 py-2.5 text-slate-500">${esc(c.category)}</td>
                    <td class="px-4 py-2.5 text-emerald-700 font-bold">${c.Completed}</td>
                    <td class="px-4 py-2.5 text-blue-700 font-semibold">${c['In Progress']}</td>
                    <td class="px-4 py-2.5 text-indigo-700 font-semibold">${c['QC Required']}</td>
                    <td class="px-4 py-2.5 text-amber-700 font-semibold">${c['Have Doubt'] + c['Need Query Raise']}</td>
                    <td class="px-4 py-2.5 text-slate-500">${c['Not Started']}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;
      } else if (state.dashboardMode === 'delivery') {
        const today = isoDaysOffset(0);
        const sorted = [...state.jobs].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        contentHtml = `
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${sorted.map(j => {
              const bucket = j.status === 'Completed' ? 'Delivered' : j.dueDate < today ? 'Overdue' : j.dueDate === today ? 'Delivery Today' : 'Upcoming';
              const bClass = bucket === 'Overdue' ? 'bg-rose-100 text-rose-800' : bucket === 'Delivery Today' ? 'bg-purple-100 text-purple-800' : bucket === 'Delivered' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800';
              const done = j.tasks.filter(t => t.status === 'Completed').length;
              return `
                <div class="bg-white rounded-xl border border-slate-200 p-4">
                  <div class="flex items-center justify-between mb-2">
                    <span class="font-bold text-sm text-slate-900">${esc(j.projectNumber)}</span>
                    <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${bClass}">${bucket}</span>
                  </div>
                  <p class="text-xs text-slate-600 mb-2">${esc(j.cityName)}, ${esc(j.state)} • Due: <strong>${esc(j.dueDate)}</strong></p>
                  <p class="text-xs text-slate-700">Progress: <strong>${done}/${j.tasks.length}</strong> tasks completed</p>
                </div>
              `;
            }).join('')}
          </div>
        `;
      } else if (state.dashboardMode === 'employee') {
        const employees = buildEmployeeMetrics();
        contentHtml = `
          <div class="overflow-x-auto bg-white rounded-xl border border-slate-200">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase"><tr><th class="px-4 py-3">Employee</th><th class="px-4 py-3">Employee ID</th><th class="px-4 py-3">Role</th><th class="px-4 py-3">Tracked Updates</th><th class="px-4 py-3">Tasks Completed</th><th class="px-4 py-3">Doubts / Queries</th><th class="px-4 py-3">Last Activity</th></tr></thead>
              <tbody class="divide-y divide-slate-100">
                ${employees.map(employee => `<tr><td class="px-4 py-3 font-semibold text-slate-800">${esc(employee.name)}</td><td class="px-4 py-3 font-mono">${esc(employee.employeeId || '—')}</td><td class="px-4 py-3">${esc(employee.role || 'Historical')}</td><td class="px-4 py-3">${employee.updates}</td><td class="px-4 py-3 text-emerald-700 font-bold">${employee.completed}</td><td class="px-4 py-3 text-amber-700">${employee.queries}</td><td class="px-4 py-3">${employee.lastActive ? formatDT(employee.lastActive) : '—'}</td></tr>`).join('')}
                ${employees.length === 0 ? '<tr><td colspan="7" class="px-4 py-6 text-center text-slate-500">No employee activity recorded yet.</td></tr>' : ''}
              </tbody>
            </table>
          </div>
          <p class="text-[11px] text-slate-500">Counts are based on recorded activity events; historical names remain visible even if an account has since been removed.</p>
        `;
      } else {
        contentHtml = `
          <div class="bg-white rounded-xl border border-slate-200 p-5">
            <h3 class="text-sm font-bold text-slate-800 mb-3">${state.dashboardMode === 'weekly' ? 'Weekly' : 'Monthly'} Task & Job Completion Trend</h3>
            <div class="relative h-72">
              <canvas id="trend-chart"></canvas>
            </div>
          </div>
        `;
      }

      return `
        <div class="space-y-5">
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="bg-white rounded-xl border border-slate-200 p-4">
              <span class="text-xs text-slate-500 font-medium">Total Jobs</span>
              <p class="text-2xl font-bold text-slate-900 mt-1">${totalJobs}</p>
            </div>
            <div class="bg-white rounded-xl border border-slate-200 p-4">
              <span class="text-xs text-slate-500 font-medium">Total Tasks Tracked</span>
              <p class="text-2xl font-bold text-slate-900 mt-1">${totalTasks}</p>
            </div>
            <div class="bg-white rounded-xl border border-slate-200 p-4">
              <span class="text-xs text-slate-500 font-medium">Completed Tasks</span>
              <p class="text-2xl font-bold text-emerald-600 mt-1">${completedTasks}</p>
            </div>
            <div class="bg-white rounded-xl border border-slate-200 p-4">
              <span class="text-xs text-slate-500 font-medium">Open Doubts / Queries</span>
              <p class="text-2xl font-bold text-amber-600 mt-1">${doubtTasks}</p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg">
              ${modes.map(m => `
                <button data-dash-mode="${m.id}" class="px-3 py-1.5 rounded-md text-xs font-semibold ${state.dashboardMode === m.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}">${m.label}</button>
              `).join('')}
            </div>
            <button id="export-dashboard-csv" class="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold">
              <i data-lucide="download" class="w-3.5 h-3.5"></i> Export ${modes.find(m => m.id === state.dashboardMode).label} CSV
            </button>
          </div>

          ${contentHtml}
        </div>
      `;
    }

    function initDashboardCharts() {
      const canvas = document.getElementById('trend-chart');
      if (!canvas || !window.Chart) return;
      const now = new Date();
      let buckets = [];
      if (state.dashboardMode === 'weekly') {
        for (let i = 6; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
          const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
          buckets.push({ key, label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }), start: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), end: new Date(d.getFullYear(), d.getMonth(), d.getDate()+1).getTime() });
        }
      } else {
        for (let i = 5; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          buckets.push({ key: `${d.getFullYear()}-${d.getMonth()+1}`, label: d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }), start: d.getTime(), end: new Date(d.getFullYear(), d.getMonth()+1, 1).getTime() });
        }
      }
      const completed = buckets.map(() => 0);
      const queries = buckets.map(() => 0);
      const indexed = new Set();
      state.activityLogs.forEach(log => {
        const stamp = Date.parse(log.timestamp || '');
        const bucketIndex = buckets.findIndex(b => stamp >= b.start && stamp < b.end);
        if (bucketIndex < 0) return;
        const key = `${log.projectNumber}|${log.taskName}|${log.timestamp}`;
        indexed.add(`${log.projectNumber}|${log.taskName}`);
        if (log.action === 'Task Completed' || log.newStatus === 'Completed') completed[bucketIndex] += 1;
        if (['Have Doubt', 'Need Query Raise'].includes(log.newStatus) || ['Doubt Raised', 'Query Raised'].includes(log.action)) queries[bucketIndex] += 1;
      });
      // Legacy/sample records did not have completion events. Count their latest timestamp once.
      state.jobs.forEach(job => job.tasks.forEach(task => {
        const stamp = Date.parse(task.updatedAt || '');
        const bucketIndex = buckets.findIndex(b => stamp >= b.start && stamp < b.end);
        const key = `${job.projectNumber}|${task.name}`;
        if (bucketIndex < 0 || indexed.has(key)) return;
        if (task.status === 'Completed') completed[bucketIndex] += 1;
        if (['Have Doubt', 'Need Query Raise'].includes(task.status)) queries[bucketIndex] += 1;
      }));
      const chart = new Chart(canvas, {
        type: 'bar',
        data: { labels: buckets.map(b => b.label), datasets: [
          { label: 'Tasks Completed', data: completed, backgroundColor: '#10b981', borderRadius: 6 },
          { label: 'Doubts / Queries Raised', data: queries, backgroundColor: '#f59e0b', borderRadius: 6 }
        ] },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { tooltip: { mode: 'index', intersect: false } } }
      });
      chartInstances.push(chart);
    }

    function renderActivityTab() {
      return `
        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-base font-bold text-slate-900">Real-Time Activity Log</h2>
              <p class="text-xs text-slate-500">Every status update, file path change, revert, and shift punch is recorded with user attribution.</p>
            </div>
            <button id="export-activity-csv" class="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-semibold">
              <i data-lucide="download" class="w-3.5 h-3.5"></i> Export Activity CSV
            </button>
          </div>
          <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table class="w-full text-left text-xs">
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
              <tbody class="divide-y divide-slate-100">
                ${state.activityLogs.map(a => `
                  <tr class="hover:bg-slate-50">
                    <td class="px-4 py-2.5 whitespace-nowrap text-slate-500">${formatDT(a.timestamp)}</td>
                    <td class="px-4 py-2.5 font-semibold text-slate-800">${esc(a.userName)} <span class="text-[10px] text-slate-400">(${esc(a.userRole)})</span></td>
                    <td class="px-4 py-2.5">${esc(a.action)}</td>
                    <td class="px-4 py-2.5 font-semibold">${esc(a.projectNumber)}</td>
                    <td class="px-4 py-2.5">${esc(a.taskName)}</td>
                    <td class="px-4 py-2.5">${esc(a.oldStatus)} → <strong>${esc(a.newStatus)}</strong></td>
                    <td class="px-4 py-2.5 max-w-xs truncate">
                      ${a.filePath ? `<span class="font-mono text-[11px] text-blue-700 block truncate">${esc(a.filePath)}</span>` : ''}
                      ${a.note ? `<span class="text-amber-800 block truncate">${esc(a.note)}</span>` : ''}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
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

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            ${Object.values(SHIFTS).map(s => `
              <div class="bg-white rounded-xl border border-slate-200 p-3.5">
                <span class="text-xs font-bold text-blue-700">${s.name} Shift</span>
                <p class="text-xs text-slate-700 font-medium mt-1">${s.label.replace(s.name + ' ', '')}</p>
                <p class="text-[11px] text-slate-500 mt-0.5">Standard: ${formatHours(s.hours)}</p>
              </div>
            `).join('')}
          </div>

          <div class="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                <tr>
                  <th class="px-4 py-3">Date</th>
                  <th class="px-4 py-3">User</th>
                  <th class="px-4 py-3">Shift</th>
                  <th class="px-4 py-3">Punch In</th>
                  <th class="px-4 py-3">Punch Out</th>
                  <th class="px-4 py-3">Worked (hrs)</th>
                  <th class="px-4 py-3">Overtime (hrs)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${logs.map(a => `
                  <tr class="hover:bg-slate-50">
                    <td class="px-4 py-2.5 font-medium">${esc(a.date)}</td>
                    <td class="px-4 py-2.5 font-semibold text-slate-800">${esc(a.userName)}</td>
                    <td class="px-4 py-2.5">${esc(a.shift)}</td>
                    <td class="px-4 py-2.5">${formatDT(a.punchIn)}</td>
                    <td class="px-4 py-2.5">${a.punchOut ? formatDT(a.punchOut) : '<span class="text-emerald-600 font-semibold">Active</span>'}</td>
                    <td class="px-4 py-2.5 font-semibold">${a.punchOut ? a.workedHours.toFixed(2) : '—'}</td>
                    <td class="px-4 py-2.5 font-bold ${a.overtimeHours > 0 ? 'text-amber-700' : 'text-slate-500'}">${a.punchOut ? a.overtimeHours.toFixed(2) : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderAdminTab(canManageUsers, canManageShifts) {
      const currentU = getCurrentUser();
      return `
        <div class="space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-bold text-slate-900">${canManageUsers ? 'Admin Panel — User Management & Shifts' : 'Moderator — Shift Assignments'}</h2>
              <p class="text-xs text-slate-500">${canManageUsers ? 'Create user accounts, manage roles, assign shifts, or remove inactive accounts.' : 'Assign Morning, General, Evening, or Night shifts to team members.'}</p>
            </div>
            <div class="flex items-center gap-2 text-xs">
              <span class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold text-slate-700">Total Users: ${state.users.length}</span>
            </div>
          </div>

          <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            ${canManageUsers ? `
              <div class="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-5 h-fit shadow-xs">
                <div class="flex items-center gap-2 mb-3">
                  <i data-lucide="user-plus" class="w-4 h-4 text-blue-600"></i>
                  <h3 class="text-sm font-bold text-slate-900">Add New User</h3>
                </div>
                <form id="create-user-form" class="space-y-3">
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">User Name *</label>
                    <input name="name" required placeholder="e.g. Kiran Rao" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label class="block text-xs font-semibold text-slate-600 mb-1">Employee ID *</label>
                      <input name="employeeId" required placeholder="e.g. EMP-106" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono uppercase" />
                    </div>
                    <div>
                      <label class="block text-xs font-semibold text-slate-600 mb-1">Initials *</label>
                      <input name="initials" required maxlength="4" placeholder="e.g. KR" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm uppercase" />
                    </div>
                  </div>
                  <div class="rounded-lg border border-blue-100 bg-blue-50 p-3 text-[11px] text-blue-800">FiberOps generates a unique temporary password for this employee. Share it privately; the employee must replace it at first sign-in.</div>
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Account Type</label>
                    <select name="role" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                      <option value="User">User</option>
                      <option value="Moderator">Moderator</option>
                      <option value="Admin">Admin</option>
                    </select>
                  </div>
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Assigned Shift</label>
                    <select name="shift" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
                      ${Object.keys(SHIFTS).map(st => `<option value="${st}">${SHIFTS[st].label}</option>`).join('')}
                    </select>
                  </div>
                  <button type="submit" class="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">Add User Account</button>
                </form>
              </div>
            ` : ''}

            <div class="${canManageUsers ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
              <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 class="text-sm font-bold text-slate-900">User Directory & Shift Assignments</h3>
              </div>
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                  <tr>
                    <th class="px-4 py-3">User Name</th>
                    <th class="px-4 py-3">Employee ID</th>
                    <th class="px-4 py-3">Initials</th>
                    <th class="px-4 py-3">Account Role</th>
                    <th class="px-4 py-3">Shift</th>
                    ${canManageUsers ? '<th class="px-4 py-3 text-right">Actions</th>' : ''}
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${state.users.map(usr => `
                    <tr class="hover:bg-slate-50">
                      <td class="px-4 py-3 font-semibold text-slate-900">${esc(usr.name)} ${usr.id === currentU.id ? '<span class="text-[10px] text-blue-600 font-bold">(You)</span>' : ''}</td>
                      <td class="px-4 py-3 font-mono text-slate-700 font-semibold">${esc(usr.employeeId)}</td>
                      <td class="px-4 py-3"><span class="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold">${esc(usr.initials)}</span></td>
                      <td class="px-4 py-3">
                        ${canManageUsers ? `
                          <select data-change-role="${usr.id}" ${usr.id === currentU.id ? 'disabled' : ''} class="px-2 py-1 border border-slate-300 rounded-md text-xs bg-white font-semibold">
                            <option value="User" ${usr.role === 'User' ? 'selected' : ''}>User</option>
                            <option value="Moderator" ${usr.role === 'Moderator' ? 'selected' : ''}>Moderator</option>
                            <option value="Admin" ${usr.role === 'Admin' ? 'selected' : ''}>Admin</option>
                          </select>
                        ` : `<span class="font-semibold">${esc(usr.role)}</span>`}
                      </td>
                      <td class="px-4 py-3">
                        <select data-assign-shift="${usr.id}" ${!canManageShifts ? 'disabled' : ''} class="px-2.5 py-1 border border-slate-300 rounded-md text-xs bg-white">
                          ${Object.keys(SHIFTS).map(st => `<option value="${st}" ${usr.shift === st ? 'selected' : ''}>${SHIFTS[st].label}</option>`).join('')}
                        </select>
                      </td>
                      ${canManageUsers ? `
                        <td class="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          <button data-reset-pw="${usr.id}" ${usr.id === currentU.id ? 'disabled title="Use Change Password for your own account"' : ''} class="px-2.5 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold">Reset PW</button>
                          ${usr.id !== currentU.id ? `
                            <button data-delete-user="${usr.id}" class="px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold">Remove</button>
                          ` : ''}
                        </td>
                      ` : ''}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    // =========================================================================
    // 6. EVENT BINDINGS
    // =========================================================================
    function bindEvents() {
      document.querySelectorAll('[data-tab]').forEach(b => {
        b.onclick = () => { state.activeTab = b.dataset.tab; saveState(false); render(); };
      });
      const switchBtn = document.getElementById('switch-user-btn');
      if (switchBtn) switchBtn.onclick = openLoginModal;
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
        button.onclick = () => {
          const job = state.jobs.find(item => item.id === button.dataset.deleteJob);
          if (job) openDeleteJobModal(job);
        };
      });

      const toggleArchived = document.getElementById('toggle-archived-jobs');
      if (toggleArchived) toggleArchived.onclick = () => { state.showArchivedJobs = !state.showArchivedJobs; state.jobSearchQuery = ''; render(); };

      const punchBtn = document.getElementById('punch-btn');
      if (punchBtn) punchBtn.onclick = togglePunch;

      document.querySelectorAll('[data-open-job]').forEach(b => {
        b.onclick = () => { state.selectedJobId = b.dataset.openJob; state.jobViewMode = 'detail'; saveState(false); render(); };
      });
      const backBtn = document.getElementById('back-to-jobs-btn');
      if (backBtn) backBtn.onclick = () => { state.jobViewMode = 'list'; saveState(false); render(); };

      const jobSearchInp = document.getElementById('job-search-input');
      if (jobSearchInp) jobSearchInp.oninput = (e) => { state.jobSearchQuery = e.target.value; render(); };

      const jobListSt = document.getElementById('job-list-status-filter');
      if (jobListSt) jobListSt.onchange = (e) => { state.jobStatusFilter = e.target.value; render(); };

      const jobStatusSel = document.getElementById('job-status-select');
      if (jobStatusSel) jobStatusSel.onchange = (e) => updateJobStatus(e.target.dataset.jobId, e.target.value);

      const saveJobPathBtn = document.getElementById('save-job-path-btn');
      if (saveJobPathBtn) {
        saveJobPathBtn.onclick = () => {
          const inp = document.getElementById('job-output-path-input');
          if (inp) updateJobFilePath(inp.dataset.jobId, inp.value);
        };
      }

      document.querySelectorAll('[data-copy-path]').forEach(b => {
        b.onclick = () => copyText(b.dataset.copyPath);
      });

      const searchInp = document.getElementById('task-search-input');
      if (searchInp) searchInp.oninput = (e) => { state.searchQuery = e.target.value; render(); };

      const catSel = document.getElementById('cat-filter-select');
      if (catSel) catSel.onchange = (e) => { state.categoryFilter = e.target.value; render(); };

      const stSel = document.getElementById('status-filter-select');
      if (stSel) stSel.onchange = (e) => { state.statusFilter = e.target.value; render(); };

      document.querySelectorAll('[data-assign-task]').forEach(sel => {
        sel.onchange = async e => {
          const job = state.jobs.find(j => j.id === sel.dataset.jobId);
          const task = job && job.tasks.find(t => t.id === sel.dataset.assignTask);
          if (!job || !task) return;
          const previous = task.assignedTo || '';
          task.assignedTo = e.target.value;
          const employee = state.users.find(x => x.id === task.assignedTo);
          logActivity('Task Assigned', job.projectNumber, task.name, previous ? (state.users.find(x => x.id === previous) || {}).name || 'Assigned' : 'Unassigned', employee ? employee.name : 'Unassigned', '', '');
          await saveState();
          render();
        };
      });

      document.querySelectorAll('[data-task-status]').forEach(sel => {
        sel.onchange = (e) => handleTaskStatusChange(sel.dataset.jobId, sel.dataset.taskStatus, e.target.value);
      });

      document.querySelectorAll('[data-task-path-input]').forEach(inp => {
        inp.onchange = (e) => updateTaskFilePath(inp.dataset.jobId, inp.dataset.taskPathInput, e.target.value);
      });

      document.querySelectorAll('[data-revert-task]').forEach(b => {
        b.onclick = () => revertCompletedTask(b.dataset.jobId, b.dataset.revertTask);
      });

      document.querySelectorAll('[data-dash-mode]').forEach(b => {
        b.onclick = () => { state.dashboardMode = b.dataset.dashMode; render(); };
      });

      const expDash = document.getElementById('export-dashboard-csv');
      if (expDash) {
        expDash.onclick = () => {
          if (state.dashboardMode === 'task') {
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

      const expOt = document.getElementById('export-ot-csv');
      if (expOt) {
        expOt.onclick = () => {
          const rows = state.attendanceLogs.map(a => [a.date, a.userName, a.shift, a.punchIn, a.punchOut || 'Active', a.workedHours, a.scheduledHours, a.overtimeHours]);
          downloadCSV('attendance_overtime_report.csv', ['Date', 'User', 'Shift', 'Punch In', 'Punch Out', 'Worked Hours', 'Scheduled Hours', 'Overtime Hours'], rows);
        };
      }

      const signoutBtn = document.getElementById('signout-btn');
      if (signoutBtn) {
        signoutBtn.onclick = async () => {
          try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch (_) {}
          currentSessionUser = null;
          state.currentUserId = null;
          if (socket) { socket.disconnect(); socket = null; }
          renderLoginPage();
          showToast('Signed out', 'info');
        };
      }

      const createUserForm = document.getElementById('create-user-form');
      if (createUserForm) {
        createUserForm.onsubmit = async e => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const payload = {
            name: String(fd.get('name')).trim(), employeeId: String(fd.get('employeeId')).trim().toUpperCase(),
            initials: String(fd.get('initials')).trim().toUpperCase(), role: fd.get('role'), shift: fd.get('shift')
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
          } catch (error) { showToast(error.message, 'error'); }
        };
      }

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

    initializeApp();
