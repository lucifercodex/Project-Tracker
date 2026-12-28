/* Admin-only Cross-Project Summary Dashboard (All Projects, Jobs, Delivery Status, Forecast, Employees, Vital Info). */
(function () {
  'use strict';

  const summaryState = {
    data: null,
    loadedRevision: -1,
    loadedMonth: '',
    loading: false,
    error: '',
    monthKey: '',
    statusFilter: 'all', // 'all' | 'active' | 'archived'
    searchQuery: '',
    selectedProjectId: '',
    detailTab: 'overview', // 'overview' | 'jobs' | 'forecast' | 'employees'
    jobSearch: '',
    jobStatusFilter: 'All',
    employeeSearch: '',
    savingForecastProjectId: ''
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

  function safeCurrentUser() {
    return typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  }

  function activeMonthKey() {
    if (summaryState.monthKey && /^\d{4}-\d{2}$/.test(summaryState.monthKey)) return summaryState.monthKey;
    if (typeof currentMonthKey === 'function') return currentMonthKey();
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  function shiftMonth(monthKey, delta) {
    if (typeof addMonthsToKey === 'function') return addMonthsToKey(monthKey, delta);
    const [y, m] = String(monthKey || '').split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  function fmtMonth(monthKey) {
    if (typeof formatMonthLabel === 'function') return formatMonthLabel(monthKey);
    const [y, m] = String(monthKey || '').split('-').map(Number);
    if (!y || !m) return monthKey;
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  function fmtTimeAgoOrDT(iso) {
    if (!iso) return 'No recent activity';
    if (typeof formatDT === 'function') return formatDT(iso);
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return String(iso);
    return new Date(ms).toLocaleString();
  }

  function renderMainOnlyIfActive() {
    if (typeof state === 'object' && state && state.activeTab === 'project-summary' && typeof render === 'function') {
      render();
    }
  }

  async function loadSummary(force = false) {
    const u = safeCurrentUser();
    if (!u || u.role !== 'Admin') return;
    const targetMonth = activeMonthKey();
    const currentRev = typeof state === 'object' && state ? Number(state.revision || 0) : 0;
    if (summaryState.loading) return;
    if (!force && summaryState.data && summaryState.loadedMonth === targetMonth && summaryState.loadedRevision === currentRev) {
      return;
    }
    summaryState.loading = true;
    summaryState.error = '';
    if (!summaryState.data) renderMainOnlyIfActive();
    try {
      const res = await apiRequest(`/api/admin/project-summary?month=${encodeURIComponent(targetMonth)}`, {
        skipOverlay: true
      });
      if (res && res.summary) {
        summaryState.data = res.summary;
        summaryState.loadedMonth = res.summary.monthKey || targetMonth;
        summaryState.monthKey = summaryState.loadedMonth;
        summaryState.loadedRevision = currentRev;
        if (!summaryState.selectedProjectId || !res.summary.projects.some(p => p.id === summaryState.selectedProjectId)) {
          const activePid = typeof state === 'object' && state ? state.activeProjectId : '';
          summaryState.selectedProjectId = res.summary.projects.some(p => p.id === activePid)
            ? activePid
            : (res.summary.projects[0]?.id || '');
        }
      }
    } catch (err) {
      summaryState.error = err.message || 'Unable to load cross-project summary.';
    } finally {
      summaryState.loading = false;
      renderMainOnlyIfActive();
    }
  }

  function invalidateCache() {
    summaryState.loadedRevision = -1;
  }

  async function saveProjectForecastTarget(projectId, monthKey, rawValue) {
    if (!projectId || !monthKey) return;
    const cleaned = String(rawValue == null ? '' : rawValue).trim();
    const payloadVal = cleaned === '' ? null : Number(cleaned);
    if (payloadVal !== null && (!Number.isInteger(payloadVal) || payloadVal < 0 || payloadVal > 50000)) {
      safeToast('Enter a whole number from 0 to 50,000, or leave blank for Auto.', 'error');
      return;
    }
    summaryState.savingForecastProjectId = projectId;
    renderMainOnlyIfActive();
    try {
      const res = await apiRequest('/api/admin/project-summary/forecast', {
        method: 'PATCH',
        body: JSON.stringify({ projectId, month: monthKey, monthlyTarget: payloadVal })
      });
      if (res && res.summary) {
        summaryState.data = res.summary;
        summaryState.loadedMonth = res.summary.monthKey || monthKey;
      }
      if (res && res.state && typeof applyServerState === 'function') {
        applyServerState(res.state, true);
        summaryState.loadedRevision = Number(res.state.revision || 0);
      }
      safeToast(payloadVal === null ? 'Project forecast target reset to due-date baseline.' : `Project forecast target updated to ${payloadVal}.`);
    } catch (err) {
      safeToast(err.message || 'Could not update project forecast target.', 'error');
    } finally {
      summaryState.savingForecastProjectId = '';
      renderMainOnlyIfActive();
    }
  }

  async function switchWorkspaceToProject(projectId, targetTab = 'dashboard', selectedJobId = '') {
    if (!projectId) return;
    try {
      let nextState = null;
      if (typeof state === 'object' && state && projectId !== state.activeProjectId) {
        const res = await apiRequest('/api/projects/switch', {
          method: 'POST',
          body: JSON.stringify({ projectId })
        });
        nextState = res && res.state ? res.state : null;
        if (nextState) {
          if (typeof resetProjectScopedCaches === 'function') resetProjectScopedCaches();
          applyServerState(nextState, true);
          if (typeof tabPanelCache !== 'undefined' && tabPanelCache.clear) tabPanelCache.clear();
          if (window.FiberOpsEngagement && typeof window.FiberOpsEngagement.resetForProjectSwitch === 'function') {
            window.FiberOpsEngagement.resetForProjectSwitch();
          }
        }
      }
      if (typeof state === 'object' && state) {
        state.activeTab = targetTab || 'dashboard';
        if (selectedJobId && state.jobs.some(j => j.id === selectedJobId)) {
          state.selectedJobId = selectedJobId;
          state.jobViewMode = 'detail';
          state.activeTab = 'jobs';
        } else {
          state.selectedJobId = null;
          state.jobViewMode = 'list';
        }
        if (typeof persistViewState === 'function') persistViewState();
        if (typeof render === 'function') render({ fromTabSwitch: true });
      }
      if (nextState && nextState.activeProject) {
        safeToast(`Switched workspace to ${nextState.activeProject.name}.`);
      }
    } catch (err) {
      safeToast(err.message || 'Could not switch project workspace.', 'error');
    }
  }

  function exportSummaryCsv(summary, filteredProjects) {
    if (!summary || !Array.isArray(filteredProjects)) return;
    const headers = [
      'Project Name', 'Code', 'Status', 'Health',
      'Total Jobs', 'Active Jobs', 'Open Jobs', 'Delivered Jobs',
      'On-Time Delivered', 'Late Delivered', 'OTP %',
      'Overdue Jobs', 'Due Today', 'Upcoming', 'Unscheduled', 'Open Doubts',
      'Tasks Completed', 'Total Tasks', 'Task Completion %',
      `Forecast Month (${summary.monthKey})`, 'Project Forecast Target', 'Delivered In Month', 'Open Due In Month', 'Next Month Pipeline',
      'Assigned Members', 'Active Contributors', 'Out Today', 'Punched In Today', 'Unassigned Open Tasks',
      'Clean Streak Days', 'Template Tasks', 'Custom Fields', '7d Activity Count', 'Last Activity'
    ];
    const escapeCell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows = filteredProjects.map(p => [
      p.name, p.code, p.status, p.healthState,
      p.jobs.total, p.jobs.active, p.jobs.open, p.jobs.delivered,
      p.delivery.onTimeDeliveredCount, p.delivery.missedOtpDeliveredCount, p.delivery.otpPct === null ? 'N/A' : `${p.delivery.otpPct}%`,
      p.delivery.overdueCount, p.delivery.dueTodayCount, p.delivery.upcomingCount, p.delivery.unscheduledCount, p.jobs.openDoubtCount,
      p.jobs.completedTasks, p.jobs.totalTasks, `${p.jobs.taskCompletionPct}%`,
      summary.monthKey, p.forecast.projectTarget === null ? 'Auto (Due)' : p.forecast.projectTarget, p.forecast.deliveredInMonth, p.forecast.openDueInMonth, p.forecast.nextMonthDuePipeline,
      p.team.assignedMembersCount, p.team.activeContributorsCount, p.team.outTodayCount, p.team.punchedInCount, p.team.unassignedOpenTasks,
      p.vital.cleanStreakDays, p.template.taskCount, p.template.customFieldCount, p.vital.activityCountLast7d, p.vital.lastActivityAt || ''
    ].map(escapeCell).join(','));

    const csv = [headers.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fiberops-project-summary-${summary.monthKey}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    safeToast('Project Summary CSV exported.');
  }

  function healthMeta(healthState) {
    if (healthState === 'archived') return { label: 'Archived', cls: 'text-slate-500 dark:text-slate-400' };
    if (healthState === 'at-risk') return { label: 'At Risk', cls: 'text-rose-600 dark:text-rose-400' };
    if (healthState === 'attention') return { label: 'Needs Attention', cls: 'text-amber-600 dark:text-amber-400' };
    return { label: 'On Track', cls: 'text-emerald-600 dark:text-emerald-400' };
  }

  function scheduleStateMeta(onTimeState) {
    switch (onTimeState) {
      case 'delivered-ontime': return { label: 'Delivered On Time', cls: 'text-emerald-600 dark:text-emerald-400' };
      case 'delivered-late': return { label: 'Delivered Late', cls: 'text-rose-600 dark:text-rose-400' };
      case 'delivered-unscheduled': return { label: 'Delivered (No Due)', cls: 'text-slate-600 dark:text-slate-300' };
      case 'overdue': return { label: 'Overdue', cls: 'text-rose-600 dark:text-rose-400 font-semibold' };
      case 'due-today': return { label: 'Due Today', cls: 'text-amber-600 dark:text-amber-400 font-semibold' };
      case 'upcoming': return { label: 'Scheduled', cls: 'text-blue-600 dark:text-blue-400' };
      default: return { label: 'Unscheduled', cls: 'text-slate-500 dark:text-slate-400' };
    }
  }

  function checkinTone(status) {
    if (status === 'clear') return { label: 'Clear', cls: 'text-emerald-600 dark:text-emerald-400' };
    if (status === 'swamped') return { label: 'Swamped', cls: 'text-rose-600 dark:text-rose-400' };
    return { label: 'Steady', cls: 'text-blue-600 dark:text-blue-400' };
  }

  function renderLoadingSkeleton() {
    return `
      <section class="fiber-project-summary space-y-5 min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Administration · Cross-Project Rollup</p>
            <h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">Project Summary</h2>
          </div>
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
          ${Array.from({ length: 5 }).map(() => `<div class="fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 p-4 h-24 animate-pulse bg-white dark:bg-slate-900/60"></div>`).join('')}
        </div>
        <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 bg-white dark:bg-slate-900/60">
          ${Array.from({ length: 4 }).map(() => `<div class="h-11 rounded-lg bg-slate-100 dark:bg-slate-800/70 animate-pulse"></div>`).join('')}
        </div>
      </section>
    `;
  }

  function renderProjectSummaryTab() {
    const u = safeCurrentUser();
    if (!u || u.role !== 'Admin') {
      return `
        <section class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 p-8 text-center">
          <h2 class="text-lg font-bold text-slate-900 dark:text-slate-100">Administrator Access Required</h2>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">Only Administrators can view cross-project summaries.</p>
        </section>
      `;
    }

    const currentRev = typeof state === 'object' && state ? Number(state.revision || 0) : 0;
    const targetMonth = activeMonthKey();
    if (!summaryState.data || summaryState.loadedMonth !== targetMonth || summaryState.loadedRevision !== currentRev) {
      if (!summaryState.loading && !summaryState.error) {
        setTimeout(() => void loadSummary(false), 0);
      }
    }

    if (!summaryState.data && summaryState.loading) {
      return renderLoadingSkeleton();
    }

    if (!summaryState.data && summaryState.error) {
      return `
        <section class="fiber-data-panel rounded-2xl border border-rose-200 dark:border-rose-900/60 p-6 space-y-3 bg-white dark:bg-slate-900/70">
          <h2 class="text-lg font-bold text-slate-900 dark:text-slate-100">Unable to load Project Summary</h2>
          <p class="text-sm text-rose-600 dark:text-rose-400">${safeEsc(summaryState.error)}</p>
          <button type="button" id="ps-retry-btn" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">Try Again</button>
        </section>
      `;
    }

    const summary = summaryState.data;
    if (!summary) return renderLoadingSkeleton();

    const portfolio = summary.portfolio;
    const allProjects = Array.isArray(summary.projects) ? summary.projects : [];
    const needle = String(summaryState.searchQuery || '').trim().toLowerCase();

    const filteredProjects = allProjects.filter(p => {
      if (summaryState.statusFilter === 'active' && p.status !== 'active') return false;
      if (summaryState.statusFilter === 'archived' && p.status !== 'archived') return false;
      if (!needle) return true;
      const empMatch = (p.team?.employees || []).some(e =>
        `${e.name} ${e.employeeId} ${e.location}`.toLowerCase().includes(needle)
      );
      const jobMatch = (p.jobs?.items || []).some(j =>
        `${j.projectNumber} ${j.cityName} ${j.state}`.toLowerCase().includes(needle)
      );
      return `${p.name} ${p.code} ${p.description}`.toLowerCase().includes(needle) || empMatch || jobMatch;
    });

    let selected = filteredProjects.find(p => p.id === summaryState.selectedProjectId)
      || allProjects.find(p => p.id === summaryState.selectedProjectId)
      || filteredProjects[0]
      || allProjects[0]
      || null;
    if (selected) summaryState.selectedProjectId = selected.id;

    const forecastTargetDisplay = portfolio.sumProjectTargets > 0
      ? portfolio.sumProjectTargets
      : (portfolio.workspaceMonthlyTarget > 0 ? portfolio.workspaceMonthlyTarget : portfolio.dueCommittedInMonth);
    const forecastPct = forecastTargetDisplay > 0
      ? Math.round((portfolio.deliveredInMonth / forecastTargetDisplay) * 100)
      : null;

    return `
      <section class="fiber-project-summary space-y-5 min-w-0">
        <!-- Executive Top Bar -->
        <div class="fiber-page-head flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">Administration · Cross-Project Rollup</p>
            <div class="flex flex-wrap items-baseline gap-2.5 mt-0.5">
              <h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100">Project Summary</h2>
              <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">${allProjects.length} project${allProjects.length === 1 ? '' : 's'} · live metrics derived per workspace</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <div class="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 p-0.5 text-xs">
              <button type="button" data-ps-month-nav="-1" class="px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer" title="Previous month" aria-label="Previous month">
                <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
              </button>
              <span class="px-2.5 font-semibold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">${safeEsc(fmtMonth(summary.monthKey))}</span>
              <button type="button" data-ps-month-nav="1" class="px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer" title="Next month" aria-label="Next month">
                <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <button type="button" id="ps-export-csv-btn" class="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
              <i data-lucide="download" class="w-3.5 h-3.5"></i><span>Export CSV</span>
            </button>
            <button type="button" id="ps-refresh-btn" class="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer">
              <i data-lucide="refresh-cw" class="w-3.5 h-3.5 ${summaryState.loading ? 'animate-spin' : ''}"></i><span>Refresh</span>
            </button>
          </div>
        </div>

        <!-- Single-Row Portfolio KPI Strip -->
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">All Projects</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.totalProjects}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${portfolio.activeProjects} active · ${portfolio.archivedProjects} archived</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Portfolio Jobs</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.totalJobs}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${portfolio.openJobs} open · ${portfolio.deliveredJobs} delivered · ${portfolio.taskCompletionPct}% tasks</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Delivery &amp; OTP</p>
            <p class="text-2xl font-bold mt-1 tabular-nums ${portfolio.otpPct === null ? 'text-slate-900 dark:text-slate-100' : (portfolio.otpPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : portfolio.otpPct >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}">${portfolio.otpPct === null ? '—' : `${portfolio.otpPct}%`}</p>
            <p class="text-xs mt-1 tabular-nums text-slate-500 dark:text-slate-400">
              <span class="${portfolio.overdueJobs > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}">${portfolio.overdueJobs} overdue</span> · ${portfolio.dueTodayJobs} due today
            </p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Forecast (${safeEsc(summary.monthKey)})</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.deliveredInMonth}<span class="text-sm font-medium text-slate-400 dark:text-slate-500"> / ${forecastTargetDisplay}</span></p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${forecastPct !== null ? `${forecastPct}% attainment · ` : ''}${portfolio.nextMonthDuePipeline} due next mo</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4 col-span-2 lg:col-span-1">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Workforce Across Projects</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.uniqueAssignedMembersCount}<span class="text-sm font-medium text-slate-400 dark:text-slate-500"> / ${portfolio.activeUsersCount}</span></p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${portfolio.punchedInTotal} punched in · ${portfolio.outTodayTotal} away today</p>
          </div>
        </div>

        <!-- Master Comparison Table -->
        <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 overflow-hidden">
          <div class="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <div class="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs font-semibold">
                ${[
                  { id: 'all', label: `All (${allProjects.length})` },
                  { id: 'active', label: `Active (${portfolio.activeProjects})` },
                  { id: 'archived', label: `Archived (${portfolio.archivedProjects})` }
                ].map(f => `
                  <button type="button" data-ps-status-filter="${f.id}" class="px-2.5 py-1 rounded-md transition cursor-pointer ${summaryState.statusFilter === f.id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}">${f.label}</button>
                `).join('')}
              </div>
              <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">Click any project row to inspect jobs, delivery, forecast, employees &amp; vital info</span>
            </div>

            <div class="relative w-full sm:w-72">
              <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
              <input type="search" id="ps-search-input" value="${safeEsc(summaryState.searchQuery)}" placeholder="Search project, code, job # or employee…" class="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-100" />
            </div>
          </div>

          <div class="overflow-x-auto custom-scroll">
            <table class="w-full text-left text-xs min-w-[980px]" data-no-row-anim="true">
              <thead class="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th class="px-4 py-3">Project</th>
                  <th class="px-3 py-3 text-right">Jobs &amp; Tasks</th>
                  <th class="px-3 py-3">Delivery Status</th>
                  <th class="px-3 py-3">Forecast (${safeEsc(summary.monthKey)})</th>
                  <th class="px-3 py-3">Employees</th>
                  <th class="px-3 py-3">Vital Info</th>
                  <th class="px-4 py-3 text-right">Workspace</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200/80 dark:divide-slate-800">
                ${filteredProjects.length ? filteredProjects.map(p => {
                  const isSelected = selected && selected.id === p.id;
                  const isActiveWorkspace = typeof state === 'object' && state && state.activeProjectId === p.id;
                  const hMeta = healthMeta(p.healthState);
                  const fTarget = p.forecast.projectTarget !== null ? p.forecast.projectTarget : p.forecast.dueCommittedInMonth;
                  const fPct = fTarget > 0 ? Math.min(100, Math.round((p.forecast.deliveredInMonth / fTarget) * 100)) : 0;
                  return `
                    <tr data-ps-select-project="${safeEsc(p.id)}" class="cursor-pointer transition ${isSelected ? 'bg-blue-50/75 dark:bg-blue-950/35' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}">
                      <td class="px-4 py-3 align-top">
                        <div class="flex items-start gap-2.5 min-w-0">
                          <div class="min-w-0">
                            <div class="flex items-center gap-2">
                              <span class="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">${safeEsc(p.name)}</span>
                              ${isActiveWorkspace ? '<span class="text-[10px] font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400">Current</span>' : ''}
                            </div>
                            <p class="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                              ${safeEsc(p.code)}${p.isDefault ? ' · Default' : ''}${p.status === 'archived' ? ' · Archived' : ''} · <span class="font-sans font-semibold ${hMeta.cls}">${hMeta.label}</span>
                            </p>
                          </div>
                        </div>
                      </td>

                      <td class="px-3 py-3 text-right align-top tabular-nums">
                        <p class="font-bold text-slate-900 dark:text-slate-100 text-sm">${p.jobs.total} <span class="text-[11px] font-normal text-slate-500">total</span></p>
                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${p.jobs.open} open · ${p.jobs.taskCompletionPct}% tasks</p>
                        ${p.jobs.openDoubtCount > 0 ? `<p class="text-[11px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5">${p.jobs.openDoubtCount} open doubts</p>` : ''}
                      </td>

                      <td class="px-3 py-3 align-top tabular-nums">
                        <p class="font-semibold text-slate-800 dark:text-slate-100">
                          ${p.delivery.deliveredCount} delivered
                          ${p.delivery.otpPct !== null ? `<span class="ml-1 ${p.delivery.otpPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : p.delivery.otpPct >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}">(${p.delivery.otpPct}% OTP)</span>` : ''}
                        </p>
                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          <span class="${p.delivery.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}">${p.delivery.overdueCount} overdue</span>
                          · <span class="${p.delivery.dueTodayCount > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}">${p.delivery.dueTodayCount} today</span>
                          · ${p.delivery.upcomingCount} upcoming
                        </p>
                      </td>

                      <td class="px-3 py-3 align-top tabular-nums min-w-[165px]">
                        <div class="flex items-baseline justify-between gap-2 text-[11px]">
                          <span class="font-semibold text-slate-800 dark:text-slate-100">${p.forecast.deliveredInMonth} / ${fTarget}</span>
                          <span class="text-slate-500 dark:text-slate-400">${p.forecast.projectTarget !== null ? 'Target' : 'Due scope'}</span>
                        </div>
                        <div class="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-700/80 overflow-hidden mt-1.5">
                          <div class="h-full rounded-full ${fPct >= 100 ? 'bg-emerald-500' : 'bg-blue-600'}" style="width:${fPct}%"></div>
                        </div>
                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">${p.forecast.nextMonthDuePipeline} due next month</p>
                      </td>

                      <td class="px-3 py-3 align-top tabular-nums">
                        <p class="font-semibold text-slate-800 dark:text-slate-100">${p.team.assignedMembersCount} assigned <span class="text-[11px] font-normal text-slate-500">(${p.team.activeContributorsCount} active)</span></p>
                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${p.team.punchedInCount} punched in · ${p.team.outTodayCount} away</p>
                        ${p.team.unassignedOpenTasks > 0 ? `<p class="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">${p.team.unassignedOpenTasks} unassigned tasks</p>` : ''}
                      </td>

                      <td class="px-3 py-3 align-top tabular-nums">
                        <p class="font-semibold text-slate-800 dark:text-slate-100">${p.vital.cleanStreakDays}d clean streak · ${p.template.taskCount} tpl tasks</p>
                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[200px]" title="${safeEsc(p.vital.lastActivitySummary || 'No project activity yet')}">${p.vital.activityCountLast7d} events (7d) · ${safeEsc(p.vital.lastActivityAt ? fmtTimeAgoOrDT(p.vital.lastActivityAt) : 'No activity')}</p>
                      </td>

                      <td class="px-4 py-3 text-right align-top whitespace-nowrap">
                        <button type="button" data-ps-switch-project="${safeEsc(p.id)}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                          ${isActiveWorkspace ? 'Open Jobs' : 'Switch & Open'}
                        </button>
                      </td>
                    </tr>
                  `;
                }).join('') : `
                  <tr>
                    <td colspan="7" class="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No projects match your current filter. <button type="button" id="ps-clear-filters-btn" class="text-blue-600 hover:underline font-semibold ml-1 cursor-pointer">Reset filters</button>
                    </td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Selected Project Deep Dive -->
        ${selected ? renderSelectedProjectDetail(selected, summary) : ''}
      </section>
    `;
  }

  function renderSelectedProjectDetail(project, summary) {
    const hMeta = healthMeta(project.healthState);
    const isActiveWorkspace = typeof state === 'object' && state && state.activeProjectId === project.id;
    const activeTab = ['overview', 'jobs', 'forecast', 'employees'].includes(summaryState.detailTab)
      ? summaryState.detailTab
      : 'overview';

    return `
      <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 overflow-hidden">
        <!-- Project Detail Header -->
        <div class="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">${safeEsc(project.code)}</span>
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">${safeEsc(project.name)}</h3>
              <span class="text-xs font-semibold ${hMeta.cls}">· ${hMeta.label}</span>
            </div>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${safeEsc(project.description || 'Individual project workspace telemetry, jobs, delivery performance, forecast, and assigned team.')}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" data-ps-switch-project="${safeEsc(project.id)}" class="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
              <span>${isActiveWorkspace ? 'Go to Jobs & Tasks' : 'Switch Workspace to Project'}</span>
            </button>
          </div>
        </div>

        <!-- Detail Navigation Tabs -->
        <div class="px-4 sm:px-6 border-b border-slate-200 dark:border-slate-700/80 flex items-center gap-1 overflow-x-auto custom-scroll" role="tablist">
          ${[
            { id: 'overview', label: 'Delivery & Vital Info', icon: 'activity' },
            { id: 'jobs', label: `Jobs (${project.jobs.total})`, icon: 'folder-kanban' },
            { id: 'forecast', label: `Forecast (${summary.monthKey})`, icon: 'calendar-range' },
            { id: 'employees', label: `Employees (${project.team.employees.length})`, icon: 'users' }
          ].map(tab => `
            <button type="button" role="tab" aria-selected="${activeTab === tab.id}" data-ps-detail-tab="${tab.id}" class="inline-flex shrink-0 items-center gap-1.5 px-3.5 py-3 text-xs font-semibold border-b-2 transition cursor-pointer ${activeTab === tab.id ? 'border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}">
              <i data-lucide="${tab.icon}" class="w-3.5 h-3.5"></i><span>${tab.label}</span>
            </button>
          `).join('')}
        </div>

        <div class="p-4 sm:p-6">
          ${activeTab === 'overview' ? renderDetailOverview(project) : ''}
          ${activeTab === 'jobs' ? renderDetailJobs(project) : ''}
          ${activeTab === 'forecast' ? renderDetailForecast(project, summary) : ''}
          ${activeTab === 'employees' ? renderDetailEmployees(project) : ''}
        </div>
      </div>
    `;
  }

  function renderDetailOverview(p) {
    const statuses = Object.entries(p.jobs.statusCounts || {});
    const totalJobs = Math.max(1, p.jobs.total);
    return `
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <!-- Left: Job Status & Delivery Status -->
        <div class="xl:col-span-7 space-y-6">
          <div>
            <div class="flex items-baseline justify-between gap-2 mb-2.5">
              <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">Job Status Breakdown</h4>
              <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">${p.jobs.completedTasks} / ${p.jobs.totalTasks} tasks complete (${p.jobs.taskCompletionPct}%)</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              ${statuses.map(([label, count]) => {
                const pct = p.jobs.total > 0 ? Math.round((count / totalJobs) * 100) : 0;
                const accent = label === 'Delivered' ? 'text-emerald-600 dark:text-emerald-400'
                  : (label === 'In Query' || label === 'Hold By Client') ? 'text-amber-600 dark:text-amber-400'
                  : (label === 'Delivery Today') ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-900 dark:text-slate-100';
                return `
                  <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 px-3 py-2.5">
                    <p class="text-[11px] text-slate-500 dark:text-slate-400 truncate" title="${safeEsc(label)}">${safeEsc(label)}</p>
                    <p class="text-lg font-bold mt-0.5 tabular-nums ${accent}">${count} <span class="text-[11px] font-normal text-slate-400">(${pct}%)</span></p>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="border-t border-slate-200 dark:border-slate-800 pt-5">
            <div class="flex items-baseline justify-between gap-2 mb-3">
              <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">Delivery Performance &amp; Schedule Risk</h4>
              <span class="text-xs font-semibold tabular-nums ${p.delivery.otpPct === null ? 'text-slate-500' : (p.delivery.otpPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')}">
                ${p.delivery.otpPct === null ? 'No scheduled deliveries yet' : `${p.delivery.otpPct}% On-Time Delivery (${p.delivery.onTimeDeliveredCount}/${p.delivery.onTimeDeliveredCount + p.delivery.missedOtpDeliveredCount})`}
              </span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs tabular-nums">
              <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3">
                <span class="text-slate-500 dark:text-slate-400 block">On-Time Delivered</span>
                <strong class="text-base text-emerald-600 dark:text-emerald-400">${p.delivery.onTimeDeliveredCount}</strong>
                <span class="text-[11px] text-slate-400 ml-1">· ${p.delivery.deliveredLast7dCount} in 7d</span>
              </div>
              <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3">
                <span class="text-slate-500 dark:text-slate-400 block">Late Delivered</span>
                <strong class="text-base ${p.delivery.missedOtpDeliveredCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}">${p.delivery.missedOtpDeliveredCount}</strong>
                <span class="text-[11px] text-slate-400 ml-1">· ${p.delivery.unscheduledDeliveredCount} unscheduled</span>
              </div>
              <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3">
                <span class="text-slate-500 dark:text-slate-400 block">Active Schedule</span>
                <strong class="text-base ${p.delivery.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}">${p.delivery.overdueCount} overdue</strong>
                <span class="text-[11px] text-slate-400 block mt-0.5">${p.delivery.dueTodayCount} today · ${p.delivery.upcomingCount} upcoming</span>
              </div>
            </div>

            ${p.delivery.overdueJobs.length ? `
              <div class="mt-4">
                <h5 class="text-xs font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400 mb-2">Overdue Jobs Requiring Action (${p.delivery.overdueJobs.length})</h5>
                <div class="divide-y divide-slate-200/80 dark:divide-slate-800 border border-rose-200/80 dark:border-rose-900/60 rounded-xl overflow-hidden">
                  ${p.delivery.overdueJobs.slice(0, 5).map(j => `
                    <div class="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div class="min-w-0">
                        <span class="font-bold text-slate-900 dark:text-slate-100">${safeEsc(j.projectNumber)}</span>
                        <span class="text-slate-500 dark:text-slate-400 ml-1.5">${safeEsc([j.cityName, j.state].filter(Boolean).join(', ') || 'No location')} · ${safeEsc(j.status)}</span>
                      </div>
                      <div class="flex items-center gap-3 shrink-0 tabular-nums">
                        <span class="text-rose-600 dark:text-rose-400 font-semibold">${j.daysOverdue}d overdue (Due ${safeEsc(j.dueDate)})</span>
                        <button type="button" data-ps-open-job="${safeEsc(j.id)}" data-ps-job-project="${safeEsc(p.id)}" class="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer">Inspect</button>
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            ${p.delivery.recentDeliveries.length ? `
              <div class="mt-4">
                <h5 class="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">Recent Deliveries</h5>
                <div class="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                  ${p.delivery.recentDeliveries.slice(0, 5).map(d => `
                    <div class="px-3.5 py-2 flex items-center justify-between gap-3 text-xs tabular-nums">
                      <div class="min-w-0">
                        <span class="font-semibold text-slate-900 dark:text-slate-100">${safeEsc(d.projectNumber)}</span>
                        <span class="text-slate-500 dark:text-slate-400 ml-1.5">${safeEsc(d.cityName || d.state || '')}${d.employee ? ` · by ${safeEsc(d.employee)}` : ''}</span>
                      </div>
                      <div class="shrink-0 flex items-center gap-2">
                        <span class="text-slate-500 dark:text-slate-400">Delivered ${safeEsc(d.deliveredDate || '—')}</span>
                        <span class="font-semibold ${d.onTime === true ? 'text-emerald-600 dark:text-emerald-400' : d.onTime === false ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}">
                          ${d.onTime === true ? 'On Time' : d.onTime === false ? 'Late' : 'Unscheduled'}
                        </span>
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Right: Vital Project Information -->
        <div class="xl:col-span-5 space-y-4">
          <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">Vital Project Information</h4>
          <dl class="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs">
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">Clean Delivery Streak</dt>
              <dd class="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">${p.vital.cleanStreakDays} consecutive days</dd>
            </div>
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">Workflow Template</dt>
              <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.template.categoryCount} categories · ${p.template.taskCount} tasks</dd>
            </div>
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">Create Job Form Schema</dt>
              <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.template.jobFieldsCount} fields (${p.template.customFieldCount} custom)</dd>
            </div>
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">Open Task Doubts / Queries</dt>
              <dd class="font-semibold tabular-nums ${p.jobs.openDoubtCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}">${p.jobs.openDoubtCount} open · ${p.team.unassignedOpenTasks} unassigned tasks</dd>
            </div>
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">Team Pulse (Project-Scoped)</dt>
              <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.vital.kudosThisWeek} kudos (7d) · ${p.vital.todayCheckinsCount} check-ins today</dd>
            </div>
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">Handoffs, Polls &amp; Ideas</dt>
              <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.vital.handoffsCount} handoffs · ${p.vital.openPollsCount} open polls · ${p.vital.ideasShippedCount}/${p.vital.ideasCount} ideas</dd>
            </div>
            <div class="px-4 py-3 flex items-center justify-between gap-3">
              <dt class="text-slate-500 dark:text-slate-400">7-Day Activity Volume</dt>
              <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.vital.activityCountLast7d} logged events</dd>
            </div>
            <div class="px-4 py-3 space-y-1">
              <dt class="text-slate-500 dark:text-slate-400">Latest Project Activity</dt>
              <dd class="font-medium text-slate-800 dark:text-slate-200">${safeEsc(p.vital.lastActivitySummary || 'No project activity logged yet')}</dd>
              ${p.vital.lastActivityAt ? `<dd class="text-[11px] text-slate-400 tabular-nums">${safeEsc(fmtTimeAgoOrDT(p.vital.lastActivityAt))}</dd>` : ''}
            </div>
          </dl>
        </div>
      </div>
    `;
  }

  function renderDetailJobs(p) {
    const items = Array.isArray(p.jobs.items) ? p.jobs.items : [];
    const jNeedle = String(summaryState.jobSearch || '').trim().toLowerCase();
    const statusF = summaryState.jobStatusFilter || 'All';
    const filtered = items.filter(j => {
      if (statusF !== 'All' && j.status !== statusF) return false;
      if (!jNeedle) return true;
      return `${j.projectNumber} ${j.cityName} ${j.state} ${j.hubId}`.toLowerCase().includes(jNeedle);
    });
    const uniqueStatuses = ['All', ...Object.keys(p.jobs.statusCounts || {})];

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <input type="search" id="ps-job-search" value="${safeEsc(summaryState.jobSearch)}" placeholder="Search project #, city, HUB ID…" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs w-60" />
            <select id="ps-job-status-filter" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs">
              ${uniqueStatuses.map(s => `<option value="${safeEsc(s)}" ${statusF === s ? 'selected' : ''}>${safeEsc(s)}</option>`).join('')}
            </select>
          </div>
          <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">Showing ${filtered.length} of ${items.length} jobs</span>
        </div>

        <div class="overflow-x-auto custom-scroll border border-slate-200 dark:border-slate-700/80 rounded-xl">
          <table class="w-full text-left text-xs min-w-[780px]" data-no-row-anim="true">
            <thead class="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th class="px-3.5 py-2.5">Project #</th>
                <th class="px-3 py-2.5">Market / HUB</th>
                <th class="px-3 py-2.5">Status</th>
                <th class="px-3 py-2.5">Due / Delivered</th>
                <th class="px-3 py-2.5">Schedule State</th>
                <th class="px-3 py-2.5 text-right">Tasks</th>
                <th class="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/80 dark:divide-slate-800">
              ${filtered.length ? filtered.slice(0, 120).map(j => {
                const st = scheduleStateMeta(j.onTimeState);
                return `
                  <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td class="px-3.5 py-2.5 font-bold text-slate-900 dark:text-slate-100">
                      ${safeEsc(j.projectNumber)}
                      ${j.archived ? '<span class="ml-1 text-[10px] font-normal text-slate-400">(Archived)</span>' : ''}
                    </td>
                    <td class="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      ${safeEsc([j.cityName, j.state].filter(Boolean).join(', ') || '—')}
                      ${j.hubId ? `<span class="block text-[10px] font-mono text-slate-400">${safeEsc(j.hubId)}</span>` : ''}
                    </td>
                    <td class="px-3 py-2.5 font-semibold text-slate-800 dark:text-slate-200">${safeEsc(j.status)}</td>
                    <td class="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-300">
                      ${j.dueDate ? safeEsc(j.dueDate) : '<span class="text-slate-400">Unscheduled</span>'}
                      ${j.deliveredDate ? `<span class="block text-[10px] text-emerald-600 dark:text-emerald-400">Deliv: ${safeEsc(j.deliveredDate)}</span>` : ''}
                    </td>
                    <td class="px-3 py-2.5 ${st.cls}">${st.label}</td>
                    <td class="px-3 py-2.5 text-right tabular-nums">
                      <span class="font-semibold text-slate-900 dark:text-slate-100">${j.completedTasks}/${j.totalTasks}</span>
                      <span class="text-slate-400 ml-1">(${j.progressPct}%)</span>
                      ${j.openDoubts > 0 ? `<span class="block text-[10px] font-semibold text-amber-600 dark:text-amber-400">${j.openDoubts} doubt${j.openDoubts === 1 ? '' : 's'}</span>` : ''}
                    </td>
                    <td class="px-3.5 py-2.5 text-right whitespace-nowrap">
                      <button type="button" data-ps-open-job="${safeEsc(j.id)}" data-ps-job-project="${safeEsc(p.id)}" class="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer">Open Job</button>
                    </td>
                  </tr>
                `;
              }).join('') : `
                <tr><td colspan="7" class="px-4 py-8 text-center text-slate-500 dark:text-slate-400">No jobs in ${safeEsc(p.name)} match your filter.</td></tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderDetailForecast(p, summary) {
    const f = p.forecast;
    const isSaving = summaryState.savingForecastProjectId === p.id;
    const baseline = f.projectTarget !== null ? f.projectTarget : f.dueCommittedInMonth;
    const pct = baseline > 0 ? Math.round((f.deliveredInMonth / baseline) * 100) : 0;
    const fill = Math.min(100, Math.max(0, pct));
    const pacePct = summary.portfolio?.monthProgressPct ?? 0;

    return `
      <div class="space-y-5">
        <div class="flex flex-wrap items-end justify-between gap-4 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4">
          <div class="space-y-1">
            <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">${safeEsc(fmtMonth(summary.monthKey))} Forecast Target — ${safeEsc(p.name)}</h4>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              ${f.projectTarget !== null
                ? `Dedicated project monthly target set to ${f.projectTarget} deliveries.`
                : `No custom target set yet — using ${f.dueCommittedInMonth} due-committed jobs in ${safeEsc(summary.monthKey)} as baseline.`}
            </p>
          </div>
          <form id="ps-forecast-form" data-ps-forecast-project="${safeEsc(p.id)}" data-ps-forecast-month="${safeEsc(summary.monthKey)}" class="flex flex-wrap items-center gap-2">
            <label class="text-xs font-semibold text-slate-600 dark:text-slate-300" for="ps-forecast-target-input">Monthly Target</label>
            <input id="ps-forecast-target-input" type="number" min="0" max="50000" placeholder="Auto (${f.dueCommittedInMonth})" value="${f.projectTarget !== null ? f.projectTarget : ''}" class="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold tabular-nums text-right" />
            <button type="submit" ${isSaving ? 'disabled' : ''} class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">${isSaving ? 'Saving…' : 'Save Target'}</button>
            ${f.projectTarget !== null ? `<button type="button" id="ps-forecast-reset-btn" ${isSaving ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">Auto</button>` : ''}
          </form>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
          <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5">
            <p class="text-[11px] text-slate-500 dark:text-slate-400">Delivered (${safeEsc(summary.monthKey)})</p>
            <p class="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">${f.deliveredInMonth}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">Prev month (${safeEsc(summary.prevMonthKey)}): ${f.deliveredPrevMonth}</p>
          </div>
          <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5">
            <p class="text-[11px] text-slate-500 dark:text-slate-400">Remaining Open Due (${safeEsc(summary.monthKey)})</p>
            <p class="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">${f.openDueInMonth}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">Total committed: ${f.dueCommittedInMonth}</p>
          </div>
          <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5">
            <p class="text-[11px] text-slate-500 dark:text-slate-400">Remaining to Target</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">${f.remainingToTarget}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">${f.attainmentPct !== null ? `${f.attainmentPct}% attained` : 'No baseline set'}</p>
          </div>
          <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5">
            <p class="text-[11px] text-slate-500 dark:text-slate-400">Next Month Pipeline (${safeEsc(summary.nextMonthKey)})</p>
            <p class="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">${f.nextMonthDuePipeline}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">${f.nextProjectTarget !== null ? `Next target: ${f.nextProjectTarget}` : 'Open jobs due next mo'}</p>
          </div>
          <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5 col-span-2 lg:col-span-1">
            <p class="text-[11px] text-slate-500 dark:text-slate-400">Named Forecast Items</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">${f.plannedItemsCount}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">Matched in ${safeEsc(summary.monthKey)} plan</p>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-2 tabular-nums">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-semibold text-slate-800 dark:text-slate-200">${f.deliveredInMonth} delivered vs ${baseline} baseline (${pct}%)</span>
            <span class="text-slate-500 dark:text-slate-400">Month elapsed pace: ${pacePct}%</span>
          </div>
          <div class="fiber-forecast-bar-track relative h-2.5 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800">
            <div class="h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : (pct + 10 < pacePct ? 'bg-amber-500' : 'bg-blue-600')}" style="width:${fill}%"></div>
            <span class="fiber-forecast-pace-marker" style="left:${pacePct}%" title="Month elapsed pace: ${pacePct}%"></span>
          </div>
        </div>
      </div>
    `;
  }

  function renderDetailEmployees(p) {
    const employees = Array.isArray(p.team.employees) ? p.team.employees : [];
    const eNeedle = String(summaryState.employeeSearch || '').trim().toLowerCase();
    const filtered = employees.filter(e => {
      if (!eNeedle) return true;
      return `${e.name} ${e.employeeId} ${e.role} ${e.shift} ${e.location}`.toLowerCase().includes(eNeedle);
    });

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3 text-xs tabular-nums text-slate-600 dark:text-slate-300">
            <input type="search" id="ps-employee-search" value="${safeEsc(summaryState.employeeSearch)}" placeholder="Search employee, ID, role, shift, location…" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs w-64" />
            <span><strong>${p.team.assignedMembersCount}</strong> assigned members</span>
            <span>· <strong>${p.team.punchedInCount}</strong> punched in</span>
            <span>· <strong>${p.team.outTodayCount}</strong> away today</span>
            ${p.team.unassignedOpenTasks > 0 ? `<span class="text-amber-600 dark:text-amber-400 font-semibold">· ${p.team.unassignedOpenTasks} unassigned open tasks</span>` : ''}
          </div>
        </div>

        <div class="overflow-x-auto custom-scroll border border-slate-200 dark:border-slate-700/80 rounded-xl">
          <table class="w-full text-left text-xs min-w-[820px]" data-no-row-anim="true">
            <thead class="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th class="px-3.5 py-2.5">Employee</th>
                <th class="px-3 py-2.5">Role &amp; Shift</th>
                <th class="px-3 py-2.5">Location</th>
                <th class="px-3 py-2.5">Membership</th>
                <th class="px-3 py-2.5">Today</th>
                <th class="px-3 py-2.5 text-right">Open Tasks</th>
                <th class="px-3 py-2.5 text-right">Completed</th>
                <th class="px-3.5 py-2.5 text-right">Last Project Activity</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/80 dark:divide-slate-800">
              ${filtered.length ? filtered.map(e => {
                const chk = e.todayCheckin ? checkinTone(e.todayCheckin.status) : null;
                return `
                  <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${!e.enabled ? 'opacity-60' : ''}">
                    <td class="px-3.5 py-2.5">
                      <span class="font-bold text-slate-900 dark:text-slate-100 block">${safeEsc(e.name)}</span>
                      <span class="text-[11px] font-mono text-slate-400">${safeEsc(e.employeeId)}${!e.enabled ? ' · Disabled' : ''}</span>
                    </td>
                    <td class="px-3 py-2.5 text-slate-700 dark:text-slate-200">
                      ${safeEsc(e.role)}
                      <span class="block text-[11px] text-slate-400">${safeEsc(e.shift)}</span>
                    </td>
                    <td class="px-3 py-2.5 text-slate-600 dark:text-slate-300">${safeEsc(e.location || '—')}</td>
                    <td class="px-3 py-2.5 text-slate-600 dark:text-slate-300">${e.isExplicitMember ? 'Assigned Member' : 'Task Contributor'}</td>
                    <td class="px-3 py-2.5">
                      ${e.awayToday
                        ? `<span class="font-semibold text-amber-600 dark:text-amber-400">Away (${safeEsc(e.awayToday)})</span>`
                        : (e.punchedInToday ? '<span class="font-semibold text-emerald-600 dark:text-emerald-400">Punched In</span>' : '<span class="text-slate-400">Offline</span>')}
                      ${chk ? `<span class="block text-[10px] font-semibold ${chk.cls}">Pulse: ${chk.label}</span>` : ''}
                    </td>
                    <td class="px-3 py-2.5 text-right tabular-nums">
                      <span class="font-bold text-slate-900 dark:text-slate-100">${e.assignedOpenTasks}</span>
                      ${e.overdueTasks > 0 ? `<span class="block text-[10px] font-semibold text-rose-600 dark:text-rose-400">${e.overdueTasks} overdue</span>` : ''}
                      ${e.doubtTasks > 0 ? `<span class="block text-[10px] font-semibold text-amber-600 dark:text-amber-400">${e.doubtTasks} doubt</span>` : ''}
                    </td>
                    <td class="px-3 py-2.5 text-right tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">${e.completedTasks}</td>
                    <td class="px-3.5 py-2.5 text-right tabular-nums text-slate-500 dark:text-slate-400">${e.lastActivityAt ? safeEsc(fmtTimeAgoOrDT(e.lastActivityAt)) : '—'}</td>
                  </tr>
                `;
              }).join('') : `
                <tr><td colspan="8" class="px-4 py-8 text-center text-slate-500 dark:text-slate-400">No employees match your filter for ${safeEsc(p.name)}.</td></tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindProjectSummaryEvents() {
    const root = document.getElementById('fiber-main-content');
    if (!root) return;

    root.querySelector('#ps-retry-btn')?.addEventListener('click', () => void loadSummary(true));
    root.querySelector('#ps-refresh-btn')?.addEventListener('click', () => void loadSummary(true));

    root.querySelectorAll('[data-ps-month-nav]').forEach(btn => {
      btn.onclick = () => {
        const delta = Number(btn.dataset.psMonthNav || 0);
        summaryState.monthKey = shiftMonth(activeMonthKey(), delta);
        void loadSummary(true);
      };
    });

    root.querySelectorAll('[data-ps-status-filter]').forEach(btn => {
      btn.onclick = () => {
        summaryState.statusFilter = btn.dataset.psStatusFilter || 'all';
        renderMainOnlyIfActive();
      };
    });

    const searchInp = root.querySelector('#ps-search-input');
    if (searchInp) {
      searchInp.oninput = () => {
        const pos = searchInp.selectionStart;
        summaryState.searchQuery = searchInp.value;
        renderMainOnlyIfActive();
        const refreshed = document.getElementById('ps-search-input');
        if (refreshed) {
          refreshed.focus({ preventScroll: true });
          if (typeof pos === 'number') try { refreshed.setSelectionRange(pos, pos); } catch (_) {}
        }
      };
    }

    root.querySelector('#ps-clear-filters-btn')?.addEventListener('click', () => {
      summaryState.statusFilter = 'all';
      summaryState.searchQuery = '';
      renderMainOnlyIfActive();
    });

    root.querySelector('#ps-export-csv-btn')?.addEventListener('click', () => {
      if (!summaryState.data) return;
      const needle = String(summaryState.searchQuery || '').trim().toLowerCase();
      const projects = (summaryState.data.projects || []).filter(p => {
        if (summaryState.statusFilter === 'active' && p.status !== 'active') return false;
        if (summaryState.statusFilter === 'archived' && p.status !== 'archived') return false;
        if (!needle) return true;
        return `${p.name} ${p.code} ${p.description}`.toLowerCase().includes(needle);
      });
      exportSummaryCsv(summaryState.data, projects);
    });

    root.querySelectorAll('[data-ps-select-project]').forEach(row => {
      row.onclick = e => {
        if (e.target && e.target.closest('button')) return;
        const pid = row.dataset.psSelectProject;
        if (pid && summaryState.selectedProjectId !== pid) {
          summaryState.selectedProjectId = pid;
          summaryState.jobSearch = '';
          summaryState.jobStatusFilter = 'All';
          summaryState.employeeSearch = '';
          renderMainOnlyIfActive();
        }
      };
    });

    root.querySelectorAll('[data-ps-switch-project]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const pid = btn.dataset.psSwitchProject;
        if (pid) void switchWorkspaceToProject(pid, 'jobs');
      };
    });

    root.querySelectorAll('[data-ps-open-job]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const jobId = btn.dataset.psOpenJob;
        const pid = btn.dataset.psJobProject;
        if (pid && jobId) void switchWorkspaceToProject(pid, 'jobs', jobId);
      };
    });

    root.querySelectorAll('[data-ps-detail-tab]').forEach(btn => {
      btn.onclick = () => {
        summaryState.detailTab = btn.dataset.psDetailTab || 'overview';
        renderMainOnlyIfActive();
      };
    });

    const jobSearchInp = root.querySelector('#ps-job-search');
    if (jobSearchInp) {
      jobSearchInp.oninput = () => {
        const pos = jobSearchInp.selectionStart;
        summaryState.jobSearch = jobSearchInp.value;
        renderMainOnlyIfActive();
        const refreshed = document.getElementById('ps-job-search');
        if (refreshed) {
          refreshed.focus({ preventScroll: true });
          if (typeof pos === 'number') try { refreshed.setSelectionRange(pos, pos); } catch (_) {}
        }
      };
    }

    root.querySelector('#ps-job-status-filter')?.addEventListener('change', e => {
      summaryState.jobStatusFilter = e.target.value || 'All';
      renderMainOnlyIfActive();
    });

    const empSearchInp = root.querySelector('#ps-employee-search');
    if (empSearchInp) {
      empSearchInp.oninput = () => {
        const pos = empSearchInp.selectionStart;
        summaryState.employeeSearch = empSearchInp.value;
        renderMainOnlyIfActive();
        const refreshed = document.getElementById('ps-employee-search');
        if (refreshed) {
          refreshed.focus({ preventScroll: true });
          if (typeof pos === 'number') try { refreshed.setSelectionRange(pos, pos); } catch (_) {}
        }
      };
    }

    const forecastForm = root.querySelector('#ps-forecast-form');
    if (forecastForm) {
      forecastForm.onsubmit = e => {
        e.preventDefault();
        const pid = forecastForm.dataset.psForecastProject;
        const month = forecastForm.dataset.psForecastMonth;
        const inp = forecastForm.querySelector('#ps-forecast-target-input');
        void saveProjectForecastTarget(pid, month, inp ? inp.value : '');
      };
    }

    root.querySelector('#ps-forecast-reset-btn')?.addEventListener('click', () => {
      const form = root.querySelector('#ps-forecast-form');
      if (!form) return;
      void saveProjectForecastTarget(form.dataset.psForecastProject, form.dataset.psForecastMonth, '');
    });
  }

  window.FiberOpsProjectSummary = {
    renderProjectSummaryTab,
    bindProjectSummaryEvents,
    loadSummary,
    invalidateCache
  };
})();
