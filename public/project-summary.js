/* Admin-only Cross-Project Summary Dashboard (Tabs, Job Counts Only KPIs, Active Project Resources & Chart.js Visualizations). */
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
    viewTab: 'portfolio', // 'portfolio' | 'project'
    selectedProjectId: '',
    detailTab: 'overview', // 'overview' | 'jobs' | 'forecast' | 'employees'
    jobSearch: '',
    jobStatusFilter: 'All',
    employeeSearch: '',
    employeeRoleFilter: 'All',
    savingForecastProjectId: ''
  };

  let summaryChartInstances = [];
  let lastChartMountKey = '';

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

  function isDarkTheme() {
    return document.documentElement.dataset.theme === 'dark' || document.documentElement.classList.contains('dark');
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

  function destroySummaryCharts() {
    const list = Array.isArray(summaryChartInstances) ? summaryChartInstances : [];
    summaryChartInstances = [];
    for (const c of list) {
      if (!c) continue;
      try { c.__fiberDestroyed = true; } catch (_) {}
      try { if (typeof c.stop === 'function') c.stop(); } catch (_) {}
      try { if (typeof c.destroy === 'function') c.destroy(); } catch (_) {}
    }
  }

  function updateChartTheme() {
    if (!window.Chart) return;
    const isDark = isDarkTheme();
    const textColor = isDark ? '#b7c6da' : '#64748b';
    const gridColor = isDark ? 'rgba(148,163,184,.16)' : 'rgba(100,116,139,.12)';
    const tooltipBg = isDark ? '#09111f' : '#0f172a';
    const tooltipBorder = isDark ? '#334155' : 'rgba(15,23,42,.08)';
    const live = [];
    for (const chart of summaryChartInstances) {
      if (!chart || !chart.canvas || !chart.canvas.isConnected || !chart.ctx || chart.__fiberDestroyed) {
        try { if (chart && typeof chart.destroy === 'function') chart.destroy(); } catch (_) {}
        continue;
      }
      try {
        const isRadial = chart.config?.type === 'doughnut' || chart.config?.type === 'pie';
        if (!isRadial && chart.options?.scales) {
          for (const axis of Object.values(chart.options.scales)) {
            if (!axis || typeof axis !== 'object') continue;
            if (!axis.ticks || typeof axis.ticks !== 'object') axis.ticks = {};
            axis.ticks.color = textColor;
            if (!axis.grid || typeof axis.grid !== 'object') axis.grid = {};
            axis.grid.color = gridColor;
          }
        }
        if (chart.options?.plugins?.legend?.labels) {
          chart.options.plugins.legend.labels.color = textColor;
        }
        if (chart.options?.plugins?.tooltip) {
          chart.options.plugins.tooltip.backgroundColor = tooltipBg;
          chart.options.plugins.tooltip.borderColor = tooltipBorder;
        }
        chart.update('none');
        live.push(chart);
      } catch (_) {
        try { chart.destroy(); } catch (__) {}
      }
    }
    summaryChartInstances = live;
  }

  function psDebounce(fn, waitMs = 180) {
    let timer = null;
    return function (...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, waitMs);
    };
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

  async function switchWorkspaceToProject(projectId, targetTab = 'jobs', selectedJobId = '') {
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
        state.activeTab = targetTab || 'jobs';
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
      'Overdue Jobs', 'Due Today', 'Upcoming', 'Unscheduled',
      `Forecast Month (${summary.monthKey})`, 'Project Forecast Target', 'Delivered In Month', 'Open Due In Month', 'Next Month Pipeline',
      'Active Project Resources', 'Assigned Members', 'Punched In Today', 'Away Today',
      'Clean Streak Days', '7d Activity Count', 'Last Activity'
    ];
    const escapeCell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows = filteredProjects.map(p => [
      p.name, p.code, p.status, p.healthState,
      p.jobs.total, p.jobs.active, p.jobs.open, p.jobs.delivered,
      p.delivery.onTimeDeliveredCount, p.delivery.missedOtpDeliveredCount, p.delivery.otpPct === null ? 'N/A' : `${p.delivery.otpPct}%`,
      p.delivery.overdueCount, p.delivery.dueTodayCount, p.delivery.upcomingCount, p.delivery.unscheduledCount,
      summary.monthKey, p.forecast.projectTarget === null ? 'Auto (Due)' : p.forecast.projectTarget, p.forecast.deliveredInMonth, p.forecast.openDueInMonth, p.forecast.nextMonthDuePipeline,
      p.team.activeResourcesCount ?? p.team.assignedMembersCount, p.team.assignedMembersCount, p.team.punchedInCount, p.team.outTodayCount,
      p.vital.cleanStreakDays, p.vital.activityCountLast7d, p.vital.lastActivityAt || ''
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

  function getFilteredProjects(summary) {
    const allProjects = Array.isArray(summary?.projects) ? summary.projects : [];
    return allProjects.filter(p => {
      if (summaryState.statusFilter === 'active' && p.status !== 'active') return false;
      if (summaryState.statusFilter === 'archived' && p.status !== 'archived') return false;
      return true;
    });
  }

  function resolveViewContext(summary) {
    const allProjects = Array.isArray(summary?.projects) ? summary.projects : [];
    const filteredProjects = getFilteredProjects(summary);
    const pool = filteredProjects.length ? filteredProjects : allProjects;
    let selected = pool.find(p => p.id === summaryState.selectedProjectId)
      || allProjects.find(p => p.id === summaryState.selectedProjectId)
      || pool[0]
      || null;
    if (selected) summaryState.selectedProjectId = selected.id;
    const isPortfolioView = summaryState.viewTab !== 'project' || !selected;
    return { allProjects, filteredProjects, selected, isPortfolioView };
  }

  function chartPanelMarkup(title, subtitle, canvasId, tall = false) {
    return `
      <section class="fiber-chart-panel bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 min-w-0">
        <div class="mb-3 min-w-0">
          <h3 class="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">${title}</h3>
          <p class="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">${subtitle}</p>
        </div>
        <div class="fiber-chart-canvas-wrap ${tall ? 'fiber-chart-tall' : ''}">
          <canvas id="${canvasId}" role="img" aria-label="${safeEsc(title)}"></canvas>
        </div>
      </section>
    `;
  }

  function renderLoadingSkeleton() {
    return `
      <section class="fiber-project-summary space-y-5 min-w-0" aria-busy="true" aria-label="Loading Project Summary">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Administration · Cross-Project Rollup</p>
            <h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">Project Summary</h2>
          </div>
          <div class="flex items-center gap-2">
            <span class="fiber-skeleton h-9 w-36 rounded-lg"></span>
            <span class="fiber-skeleton h-9 w-24 rounded-lg"></span>
          </div>
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
          ${Array.from({ length: 5 }).map(() => `
            <div class="fiber-skeleton-card p-4 space-y-2.5">
              <span class="fiber-skeleton fiber-skeleton-line w-24"></span>
              <span class="fiber-skeleton h-7 w-16"></span>
              <span class="fiber-skeleton fiber-skeleton-line w-28 opacity-75"></span>
            </div>
          `).join('')}
        </div>
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          ${Array.from({ length: 2 }).map(() => `
            <div class="fiber-skeleton-card p-5 space-y-3">
              <span class="fiber-skeleton fiber-skeleton-line w-40"></span>
              <span class="fiber-skeleton fiber-skeleton-line w-56 opacity-75"></span>
              <span class="fiber-skeleton h-48 w-full rounded-xl mt-2"></span>
            </div>
          `).join('')}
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
    const { allProjects, filteredProjects, selected, isPortfolioView } = resolveViewContext(summary);

    const forecastTargetDisplay = portfolio.sumProjectTargets > 0
      ? portfolio.sumProjectTargets
      : (portfolio.workspaceMonthlyTarget > 0 ? portfolio.workspaceMonthlyTarget : portfolio.dueCommittedInMonth);
    const forecastPct = forecastTargetDisplay > 0
      ? Math.round((portfolio.deliveredInMonth / forecastTargetDisplay) * 100)
      : null;

    const activeProjResources = portfolio.activeProjectResourcesCount ?? portfolio.uniqueAssignedMembersCount ?? 0;

    return `
      <section class="fiber-project-summary space-y-5 min-w-0">
        <!-- Executive Top Bar -->
        <div class="fiber-page-head flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-600 dark:text-blue-400">Administration · Cross-Project Rollup</p>
            <div class="flex flex-wrap items-baseline gap-2.5 mt-0.5">
              <h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100">Project Summary</h2>
              <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">${allProjects.length} project${allProjects.length === 1 ? '' : 's'} · Job counts, delivery &amp; active resources</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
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

        <!-- Single-Row Portfolio KPI Strip (Jobs & Active Project Resources Only) -->
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Projects Portfolio</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.totalProjects}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${portfolio.activeProjects} active · ${portfolio.archivedProjects} archived</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Portfolio Jobs</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.totalJobs}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${portfolio.openJobs} open · ${portfolio.deliveredJobs} delivered · ${portfolio.activeJobs} active</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Delivery &amp; OTP</p>
            <p class="text-2xl font-bold mt-1 tabular-nums ${portfolio.otpPct === null ? 'text-slate-900 dark:text-slate-100' : (portfolio.otpPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : portfolio.otpPct >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}">${portfolio.otpPct === null ? '—' : `${portfolio.otpPct}%`}</p>
            <p class="text-xs mt-1 tabular-nums text-slate-500 dark:text-slate-400">
              <span class="${portfolio.overdueJobs > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}">${portfolio.overdueJobs} overdue</span> · ${portfolio.dueTodayJobs} due today · ${portfolio.onTimeDeliveredCount} on time
            </p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Job Forecast (${safeEsc(summary.monthKey)})</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${portfolio.deliveredInMonth}<span class="text-sm font-medium text-slate-400 dark:text-slate-500"> / ${forecastTargetDisplay}</span></p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${forecastPct !== null ? `${forecastPct}% attained · ` : ''}${portfolio.openDueInMonth} open due · ${portfolio.nextMonthDuePipeline} next mo</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4 col-span-2 lg:col-span-1">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Active Project Resources</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${activeProjResources}<span class="text-sm font-medium text-slate-400 dark:text-slate-500"> / ${portfolio.activeUsersCount}</span></p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${portfolio.punchedInTotal} punched in · ${portfolio.outTodayTotal} away today</p>
          </div>
        </div>

        <!-- Project Selector Tabs Bar (Replaces Comparison Table Rows) -->
        <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 overflow-hidden">
          <div class="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div class="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs font-semibold">
              ${[
                { id: 'all', label: `All (${allProjects.length})` },
                { id: 'active', label: `Active (${portfolio.activeProjects})` },
                { id: 'archived', label: `Archived (${portfolio.archivedProjects})` }
              ].map(f => `
                <button type="button" data-ps-status-filter="${f.id}" class="px-2.5 py-1 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${summaryState.statusFilter === f.id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}">${f.label}</button>
              `).join('')}
            </div>

            <p class="text-xs text-slate-500 dark:text-slate-400">Select a tab below to switch between Portfolio Charts and individual Project Details</p>
          </div>

          <div class="ps-project-tablist px-3 sm:px-5 flex items-center gap-1.5 overflow-x-auto custom-scroll" role="tablist" aria-label="Project Summary Tabs">
            <button type="button" role="tab" aria-selected="${isPortfolioView ? 'true' : 'false'}" data-ps-main-tab="portfolio" class="ps-project-tab whitespace-nowrap shrink-0 inline-flex items-center gap-2 px-3.5 py-3 text-xs font-semibold border-b-2 transition cursor-pointer ${isPortfolioView ? 'is-active border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}">
              <i data-lucide="bar-chart-3" class="w-3.5 h-3.5"></i>
              <span>Portfolio Overview</span>
              <span class="text-[11px] font-normal opacity-75 tabular-nums">(${filteredProjects.length})</span>
            </button>

            ${filteredProjects.map(p => {
              const isSelectedTab = !isPortfolioView && selected && selected.id === p.id;
              const hMeta = healthMeta(p.healthState);
              return `
                <button type="button" role="tab" aria-selected="${isSelectedTab ? 'true' : 'false'}" data-ps-main-tab="project" data-ps-project-tab="${safeEsc(p.id)}" class="ps-project-tab whitespace-nowrap shrink-0 inline-flex items-center gap-2 px-3.5 py-3 text-xs font-semibold border-b-2 transition cursor-pointer ${isSelectedTab ? 'is-active border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}">
                  <span class="font-mono text-[11px] opacity-80">${safeEsc(p.code)}</span>
                  <span>${safeEsc(p.name)}</span>
                  <span class="text-[11px] font-normal tabular-nums opacity-75">· ${p.jobs.total} jobs · ${p.team.activeResourcesCount ?? p.team.assignedMembersCount} res</span>
                  ${p.delivery.overdueCount > 0 ? `<span class="text-[10px] font-bold ${hMeta.cls}" title="${safeEsc(hMeta.label)}">(${p.delivery.overdueCount} late)</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Tabbed Content Body -->
        ${isPortfolioView
          ? renderPortfolioOverview(summary, filteredProjects)
          : renderSelectedProjectDetail(selected, summary)}
      </section>
    `;
  }

  function renderPortfolioOverview(summary, projects) {
    if (!projects.length) {
      return `
        <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 p-8 text-center">
          <p class="text-sm font-semibold text-slate-700 dark:text-slate-200">No projects match the selected status filter.</p>
          <button type="button" id="ps-clear-filters-btn" class="mt-3 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">Show All Projects</button>
        </div>
      `;
    }

    return `
      <div class="space-y-5">
        <!-- Cross-Project Charts (Jobs, Active Resources, Delivery, Forecast) -->
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          ${chartPanelMarkup(
            'Job Counts by Project',
            'Open on-schedule, overdue, and delivered job counts across each workspace',
            'ps-chart-portfolio-jobs'
          )}
          ${chartPanelMarkup(
            'Active Resources per Project',
            'Active assigned members, punched-in today, and away today for every project',
            'ps-chart-portfolio-resources'
          )}
          ${chartPanelMarkup(
            'Portfolio Delivery & Schedule Health',
            'Live job distribution across on-time deliveries, late deliveries, overdue, and scheduled queues',
            'ps-chart-portfolio-delivery'
          )}
          ${chartPanelMarkup(
            `Monthly Job Forecast vs Delivered (${safeEsc(summary.monthKey)})`,
            'Committed baseline or custom target compared with delivered jobs and next month pipeline',
            'ps-chart-portfolio-forecast'
          )}
        </div>

        <!-- Active Resources & Job Snapshot Per Project (Click any block to open its tab) -->
        <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 overflow-hidden">
          <div class="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-bold text-slate-900 dark:text-slate-100">Active Resources &amp; Job Snapshot by Project</h3>
              <p class="text-xs text-slate-500 dark:text-slate-400">Select any project below to open its dedicated detail tab</p>
            </div>
            <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">${projects.length} project${projects.length === 1 ? '' : 's'} shown</span>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200/80 dark:divide-slate-800">
            ${projects.map(p => {
              const hMeta = healthMeta(p.healthState);
              const resTotal = p.team.activeResourcesCount ?? p.team.assignedMembersCount ?? 0;
              const roles = p.team.activeRoleCounts || {};
              const fTarget = p.forecast.projectTarget !== null ? p.forecast.projectTarget : p.forecast.dueCommittedInMonth;
              return `
                <div class="p-4 sm:p-5 flex flex-col justify-between gap-4 border-b md:border-b border-slate-200/80 dark:border-slate-800">
                  <div>
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <p class="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">${safeEsc(p.code)} · <span class="font-sans ${hMeta.cls}">${hMeta.label}</span></p>
                        <h4 class="text-base font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">${safeEsc(p.name)}</h4>
                      </div>
                      <button type="button" data-ps-open-project-tab="${safeEsc(p.id)}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer">
                        Open Tab
                      </button>
                    </div>

                    <div class="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800 text-xs tabular-nums">
                      <div>
                        <span class="text-[11px] text-slate-500 dark:text-slate-400 block">Jobs</span>
                        <strong class="text-sm font-bold text-slate-900 dark:text-slate-100">${p.jobs.total}</strong>
                        <span class="block text-[11px] text-slate-500 dark:text-slate-400">${p.jobs.open} open · ${p.jobs.delivered} deliv</span>
                      </div>
                      <div>
                        <span class="text-[11px] text-slate-500 dark:text-slate-400 block">OTP / Due</span>
                        <strong class="text-sm font-bold ${p.delivery.otpPct === null ? 'text-slate-900 dark:text-slate-100' : (p.delivery.otpPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : p.delivery.otpPct >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}">${p.delivery.otpPct === null ? '—' : `${p.delivery.otpPct}%`}</strong>
                        <span class="block text-[11px] ${p.delivery.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}">${p.delivery.overdueCount} overdue</span>
                      </div>
                      <div>
                        <span class="text-[11px] text-slate-500 dark:text-slate-400 block">Forecast</span>
                        <strong class="text-sm font-bold text-slate-900 dark:text-slate-100">${p.forecast.deliveredInMonth}/${fTarget}</strong>
                        <span class="block text-[11px] text-slate-500 dark:text-slate-400">${p.forecast.nextMonthDuePipeline} next mo</span>
                      </div>
                    </div>
                  </div>

                  <div class="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <div>
                      <span class="text-slate-500 dark:text-slate-400">Active Resources:</span>
                      <strong class="text-slate-900 dark:text-slate-100 ml-1">${resTotal}</strong>
                      <span class="text-[11px] text-slate-500 dark:text-slate-400 ml-1">(${roles.Admin || 0} Adm · ${roles.Moderator || 0} Mod · ${roles.User || 0} Usr)</span>
                    </div>
                    <span class="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">${p.team.punchedInCount} in · ${p.team.outTodayCount} away</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderSelectedProjectDetail(project, summary) {
    if (!project) return '';
    const hMeta = healthMeta(project.healthState);
    const isActiveWorkspace = typeof state === 'object' && state && state.activeProjectId === project.id;
    const activeTab = ['overview', 'jobs', 'forecast', 'employees'].includes(summaryState.detailTab)
      ? summaryState.detailTab
      : 'overview';
    const activeResCount = project.team.activeResourcesCount ?? project.team.assignedMembersCount ?? 0;
    const fTarget = project.forecast.projectTarget !== null ? project.forecast.projectTarget : project.forecast.dueCommittedInMonth;
    const fPct = fTarget > 0 ? Math.round((project.forecast.deliveredInMonth / fTarget) * 100) : null;

    return `
      <div class="space-y-4">
        <!-- Project-Level KPI Strip (Jobs & Active Resources Only) -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Project Jobs</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${project.jobs.total}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${project.jobs.open} open · ${project.jobs.delivered} delivered · ${project.jobs.active} active</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">On-Time Delivery</p>
            <p class="text-2xl font-bold mt-1 tabular-nums ${project.delivery.otpPct === null ? 'text-slate-900 dark:text-slate-100' : (project.delivery.otpPct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : project.delivery.otpPct >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}">${project.delivery.otpPct === null ? '—' : `${project.delivery.otpPct}%`}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${project.delivery.onTimeDeliveredCount} on time · <span class="${project.delivery.overdueCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}">${project.delivery.overdueCount} overdue</span> · ${project.delivery.dueTodayCount} today</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Forecast (${safeEsc(summary.monthKey)})</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${project.forecast.deliveredInMonth}<span class="text-sm font-medium text-slate-400 dark:text-slate-500"> / ${fTarget}</span></p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${fPct !== null ? `${fPct}% attained · ` : ''}${project.forecast.nextMonthDuePipeline} next mo</p>
          </div>

          <div class="fiber-kpi-card fiber-data-panel rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/75 p-4">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Active Resources</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">${activeResCount}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">${project.team.punchedInCount} punched in · ${project.team.outTodayCount} away · ${project.team.offlineActiveCount ?? Math.max(0, activeResCount - project.team.punchedInCount - project.team.outTodayCount)} offline</p>
          </div>
        </div>

        <div class="fiber-data-panel rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/80 overflow-hidden">
          <!-- Project Detail Header -->
          <div class="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">${safeEsc(project.code)}</span>
                <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">${safeEsc(project.name)}</h3>
                <span class="text-xs font-semibold ${hMeta.cls}">· ${hMeta.label}</span>
                ${isActiveWorkspace ? '<span class="text-xs font-semibold text-blue-600 dark:text-blue-400">· Current Workspace</span>' : ''}
              </div>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${safeEsc(project.description || 'Project job counts, delivery schedule, forecast targets, and active assigned resources.')}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" data-ps-switch-project="${safeEsc(project.id)}" class="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
                <span>${isActiveWorkspace ? 'Open Jobs' : 'Switch & Open Jobs'}</span>
              </button>
            </div>
          </div>

          <!-- Detail Navigation Tabs -->
          <div class="px-4 sm:px-6 border-b border-slate-200 dark:border-slate-700/80 flex items-center gap-1 overflow-x-auto custom-scroll" role="tablist" aria-label="Selected project sections">
            ${[
              { id: 'overview', label: 'Charts & Delivery Info', icon: 'bar-chart-2' },
              { id: 'jobs', label: `Jobs (${project.jobs.total})`, icon: 'folder-kanban' },
              { id: 'forecast', label: `Forecast (${summary.monthKey})`, icon: 'calendar-range' },
              { id: 'employees', label: `Active Resources (${activeResCount})`, icon: 'users' }
            ].map(tab => `
              <button type="button" role="tab" aria-selected="${activeTab === tab.id}" data-ps-detail-tab="${tab.id}" class="inline-flex shrink-0 items-center gap-1.5 px-3.5 py-3 text-xs font-semibold border-b-2 transition cursor-pointer whitespace-nowrap ${activeTab === tab.id ? 'border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}">
                <i data-lucide="${tab.icon}" class="w-3.5 h-3.5"></i><span>${tab.label}</span>
              </button>
            `).join('')}
          </div>

          <div class="p-4 sm:p-6">
            ${activeTab === 'overview' ? renderDetailOverview(project, summary) : ''}
            ${activeTab === 'jobs' ? renderDetailJobs(project) : ''}
            ${activeTab === 'forecast' ? renderDetailForecast(project, summary) : ''}
            ${activeTab === 'employees' ? renderDetailEmployees(project) : ''}
          </div>
        </div>
      </div>
    `;
  }

  function renderDetailOverview(p, summary) {
    const statuses = Object.entries(p.jobs.statusCounts || {});
    const totalJobs = Math.max(1, p.jobs.total);
    const roles = p.team.activeRoleCounts || { Admin: 0, Moderator: 0, User: 0 };
    const activeResCount = p.team.activeResourcesCount ?? p.team.assignedMembersCount ?? 0;

    return `
      <div class="space-y-6">
        <!-- Project Charts Grid (4 Visualizations) -->
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          ${chartPanelMarkup(
            'Job Status Distribution',
            `Job counts across every workflow stage for ${safeEsc(p.name)}`,
            'ps-chart-proj-job-status'
          )}
          ${chartPanelMarkup(
            'Delivery & Schedule Health',
            'On-time vs late deliveries paired with overdue, today, and upcoming job counts',
            'ps-chart-proj-delivery'
          )}
          ${chartPanelMarkup(
            'Active Project Resources',
            `${activeResCount} active resources (${roles.Admin || 0} Admin · ${roles.Moderator || 0} Moderator · ${roles.User || 0} User)`,
            'ps-chart-proj-resources'
          )}
          ${chartPanelMarkup(
            `Delivery Forecast Trend (${safeEsc(summary.monthKey)})`,
            `Previous month (${safeEsc(summary.prevMonthKey)}), current target vs delivered, and next month (${safeEsc(summary.nextMonthKey)}) pipeline`,
            'ps-chart-proj-forecast'
          )}
        </div>

        <!-- Job Status Counts & Vital Info Split -->
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div class="xl:col-span-7 space-y-5">
            <div>
              <div class="flex items-baseline justify-between gap-2 mb-3">
                <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">Job Count by Status</h4>
                <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">${p.jobs.total} total · ${p.jobs.open} open · ${p.jobs.delivered} delivered</span>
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

            ${p.delivery.overdueJobs.length ? `
              <div>
                <h5 class="text-xs font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400 mb-2">Overdue Jobs Requiring Action (${p.delivery.overdueJobs.length})</h5>
                <div class="divide-y divide-slate-200/80 dark:divide-slate-800 border border-rose-200/80 dark:border-rose-900/60 rounded-xl overflow-hidden">
                  ${p.delivery.overdueJobs.slice(0, 6).map(j => `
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
              <div>
                <h5 class="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">Recent Job Deliveries</h5>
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

          <!-- Right: Vital Project & Active Resource Info (No Task Clutter) -->
          <div class="xl:col-span-5 space-y-4">
            <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">Vital Project &amp; Resource Summary</h4>
            <dl class="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs">
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <dt class="text-slate-500 dark:text-slate-400">Active Assigned Resources</dt>
                <dd class="font-bold text-slate-900 dark:text-slate-100 tabular-nums">${activeResCount} active (${roles.Admin || 0} Adm · ${roles.Moderator || 0} Mod · ${roles.User || 0} Usr)</dd>
              </div>
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <dt class="text-slate-500 dark:text-slate-400">Today Attendance</dt>
                <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.team.punchedInCount} punched in · ${p.team.outTodayCount} away</dd>
              </div>
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <dt class="text-slate-500 dark:text-slate-400">Clean Delivery Streak</dt>
                <dd class="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">${p.vital.cleanStreakDays} consecutive days</dd>
              </div>
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <dt class="text-slate-500 dark:text-slate-400">Delivery Performance</dt>
                <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.delivery.onTimeDeliveredCount} on time · ${p.delivery.missedOtpDeliveredCount} late · ${p.delivery.deliveredLast7dCount} in 7d</dd>
              </div>
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <dt class="text-slate-500 dark:text-slate-400">Job Form Fields</dt>
                <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.template.jobFieldsCount} fields (${p.template.customFieldCount} custom)</dd>
              </div>
              <div class="px-4 py-3 flex items-center justify-between gap-3">
                <dt class="text-slate-500 dark:text-slate-400">Team Pulse (Project-Scoped)</dt>
                <dd class="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">${p.vital.kudosThisWeek} kudos (7d) · ${p.vital.todayCheckinsCount} check-ins today</dd>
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
      return `${j.projectNumber} ${j.cityName} ${j.state} ${j.hubId} ${j.priority}`.toLowerCase().includes(jNeedle);
    });
    const uniqueStatuses = ['All', ...Object.keys(p.jobs.statusCounts || {})];

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative w-64">
              <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
              <input type="search" id="ps-job-search" value="${safeEsc(summaryState.jobSearch)}" placeholder="Search project #, city, HUB ID…" class="ps-search-input rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pr-3 py-1.5 text-xs w-full" />
            </div>
            <select id="ps-job-status-filter" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs">
              ${uniqueStatuses.map(s => `<option value="${safeEsc(s)}" ${statusF === s ? 'selected' : ''}>${safeEsc(s)}</option>`).join('')}
            </select>
          </div>
          <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">Showing ${filtered.length} of ${items.length} jobs</span>
        </div>

        <div class="overflow-x-auto custom-scroll border border-slate-200 dark:border-slate-700/80 rounded-xl">
          <table class="w-full text-left text-xs min-w-[740px]" data-no-row-anim="true" data-no-column-tools="true">
            <thead class="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th class="px-3.5 py-2.5">Project #</th>
                <th class="px-3 py-2.5">Market / HUB</th>
                <th class="px-3 py-2.5">Priority</th>
                <th class="px-3 py-2.5">Status</th>
                <th class="px-3 py-2.5">Due / Delivered</th>
                <th class="px-3 py-2.5">Schedule State</th>
                <th class="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/80 dark:divide-slate-800">
              ${filtered.length ? filtered.slice(0, 150).map(j => {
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
                    <td class="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-300">${safeEsc(j.priority || 'Normal')}</td>
                    <td class="px-3 py-2.5 font-semibold text-slate-800 dark:text-slate-200">${safeEsc(j.status)}</td>
                    <td class="px-3 py-2.5 tabular-nums text-slate-600 dark:text-slate-300">
                      ${j.dueDate ? safeEsc(j.dueDate) : '<span class="text-slate-400">Unscheduled</span>'}
                      ${j.deliveredDate ? `<span class="block text-[10px] text-emerald-600 dark:text-emerald-400">Deliv: ${safeEsc(j.deliveredDate)}</span>` : ''}
                    </td>
                    <td class="px-3 py-2.5 ${st.cls}">${st.label}</td>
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
            <h4 class="text-sm font-bold text-slate-900 dark:text-slate-100">${safeEsc(fmtMonth(summary.monthKey))} Job Forecast Target — ${safeEsc(p.name)}</h4>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              ${f.projectTarget !== null
                ? `Dedicated project monthly target set to ${f.projectTarget} job deliveries.`
                : `Using ${f.dueCommittedInMonth} due-committed jobs in ${safeEsc(summary.monthKey)} as baseline.`}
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
            <p class="text-[11px] text-slate-500 dark:text-slate-400">Named Forecast Jobs</p>
            <p class="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">${f.plannedItemsCount}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">Matched in ${safeEsc(summary.monthKey)} plan</p>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-2 tabular-nums">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-semibold text-slate-800 dark:text-slate-200">${f.deliveredInMonth} jobs delivered vs ${baseline} baseline (${pct}%)</span>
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
    const employees = Array.isArray(p.team.employees) ? p.team.employees.filter(e => e.enabled) : [];
    const eNeedle = String(summaryState.employeeSearch || '').trim().toLowerCase();
    const roleFilter = summaryState.employeeRoleFilter || 'All';
    const roles = p.team.activeRoleCounts || { Admin: 0, Moderator: 0, User: 0 };
    const filtered = employees.filter(e => {
      if (roleFilter !== 'All' && e.role !== roleFilter) return false;
      if (!eNeedle) return true;
      return `${e.name} ${e.employeeId} ${e.role} ${e.shift} ${e.location}`.toLowerCase().includes(eNeedle);
    });

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative w-64">
              <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
              <input type="search" id="ps-employee-search" value="${safeEsc(summaryState.employeeSearch)}" placeholder="Search resource, ID, shift, location…" class="ps-search-input rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pr-3 py-1.5 text-xs w-full" />
            </div>
            <select id="ps-employee-role-filter" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs">
              <option value="All" ${roleFilter === 'All' ? 'selected' : ''}>All Roles (${employees.length})</option>
              <option value="Admin" ${roleFilter === 'Admin' ? 'selected' : ''}>Admins (${roles.Admin || 0})</option>
              <option value="Moderator" ${roleFilter === 'Moderator' ? 'selected' : ''}>Moderators (${roles.Moderator || 0})</option>
              <option value="User" ${roleFilter === 'User' ? 'selected' : ''}>Users (${roles.User || 0})</option>
            </select>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs tabular-nums text-slate-600 dark:text-slate-300">
            <span><strong>${p.team.activeResourcesCount ?? p.team.assignedMembersCount}</strong> active</span>
            <span>· <strong class="text-emerald-600 dark:text-emerald-400">${p.team.punchedInCount}</strong> punched in</span>
            <span>· <strong class="text-amber-600 dark:text-amber-400">${p.team.outTodayCount}</strong> away today</span>
            <span>· <strong>${p.team.offlineActiveCount ?? Math.max(0, (p.team.activeResourcesCount ?? p.team.assignedMembersCount) - p.team.punchedInCount - p.team.outTodayCount)}</strong> offline</span>
          </div>
        </div>

        <div class="overflow-x-auto custom-scroll border border-slate-200 dark:border-slate-700/80 rounded-xl">
          <table class="w-full text-left text-xs min-w-[740px]" data-no-row-anim="true" data-no-column-tools="true">
            <thead class="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th class="px-3.5 py-2.5">Resource</th>
                <th class="px-3 py-2.5">Role &amp; Shift</th>
                <th class="px-3 py-2.5">Location</th>
                <th class="px-3 py-2.5">Project Access</th>
                <th class="px-3 py-2.5">Today Status</th>
                <th class="px-3.5 py-2.5 text-right">Last Project Activity</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200/80 dark:divide-slate-800">
              ${filtered.length ? filtered.map(e => {
                const chk = e.todayCheckin ? checkinTone(e.todayCheckin.status) : null;
                return `
                  <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td class="px-3.5 py-2.5">
                      <span class="font-bold text-slate-900 dark:text-slate-100 block">${safeEsc(e.name)}</span>
                      <span class="text-[11px] font-mono text-slate-400">${safeEsc(e.employeeId)}</span>
                    </td>
                    <td class="px-3 py-2.5 text-slate-700 dark:text-slate-200">
                      ${safeEsc(e.role)}
                      <span class="block text-[11px] text-slate-400">${safeEsc(e.shift)}</span>
                    </td>
                    <td class="px-3 py-2.5 text-slate-600 dark:text-slate-300">${safeEsc(e.location || '—')}</td>
                    <td class="px-3 py-2.5 text-slate-600 dark:text-slate-300">${e.isExplicitMember ? 'Assigned Active Member' : 'Project Contributor'}</td>
                    <td class="px-3 py-2.5">
                      ${e.awayToday
                        ? `<span class="font-semibold text-amber-600 dark:text-amber-400">Away (${safeEsc(e.awayToday)})</span>`
                        : (e.punchedInToday ? '<span class="font-semibold text-emerald-600 dark:text-emerald-400">Punched In</span>' : '<span class="text-slate-400">Offline</span>')}
                      ${chk ? `<span class="block text-[10px] font-semibold ${chk.cls}">Pulse: ${chk.label}</span>` : ''}
                    </td>
                    <td class="px-3.5 py-2.5 text-right tabular-nums text-slate-500 dark:text-slate-400">${e.lastActivityAt ? safeEsc(fmtTimeAgoOrDT(e.lastActivityAt)) : '—'}</td>
                  </tr>
                `;
              }).join('') : `
                <tr><td colspan="6" class="px-4 py-8 text-center text-slate-500 dark:text-slate-400">No active resources match your filter for ${safeEsc(p.name)}.</td></tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function mountSummaryCharts(options = {}) {
    if (!window.Chart || !summaryState.data) return;
    if (typeof state !== 'object' || !state || state.activeTab !== 'project-summary') return;

    const summary = summaryState.data;
    const { filteredProjects, selected, isPortfolioView } = resolveViewContext(summary);
    const mountKey = isPortfolioView
      ? `portfolio:${summaryState.statusFilter}:${summary.monthKey}`
      : `project:${selected?.id || ''}:${summaryState.detailTab}:${summary.monthKey}`;
    const shouldAnimate = options.animate !== undefined ? Boolean(options.animate) : (lastChartMountKey !== mountKey);
    lastChartMountKey = mountKey;

    destroySummaryCharts();

    const isDark = isDarkTheme();
    const themeTextColor = isDark ? '#b7c6da' : '#64748b';
    const themeGridColor = isDark ? 'rgba(148,163,184,.16)' : 'rgba(100,116,139,.12)';
    const tooltipBg = isDark ? '#09111f' : '#0f172a';
    const tooltipBorder = isDark ? '#334155' : 'rgba(15,23,42,.08)';

    const palette = {
      blue: '#2563eb',
      green: '#16a34a',
      amber: '#d97706',
      rose: '#dc2626',
      indigo: '#4f46e5',
      violet: '#7c3aed',
      cyan: '#0891b2',
      slate: isDark ? '#64748b' : '#94a3b8'
    };

    const createChart = (id, type, data, customOptions = {}) => {
      const canvas = document.getElementById(id);
      if (!canvas || !canvas.parentElement) return;
      canvas.parentElement.querySelectorAll('.fiber-chart-empty-note').forEach(el => el.remove());

      const hasValues = (data.labels || []).length > 0 && (
        customOptions.allowZeroData
          ? (data.datasets || []).length > 0
          : (data.datasets || []).some(ds => (ds.data || []).some(v => Number(v) > 0))
      );
      if (!hasValues) {
        const note = document.createElement('div');
        note.className = 'fiber-chart-empty-note absolute inset-0 flex items-center justify-center text-center text-xs text-slate-400 px-5';
        note.textContent = 'No recorded data for this breakdown yet.';
        canvas.parentElement.appendChild(note);
        return;
      }

      const isRadial = type === 'doughnut' || type === 'pie';
      const baseScales = isRadial ? {} : {
        x: { ticks: { color: themeTextColor, maxRotation: 0, autoSkip: true }, grid: { color: themeGridColor } },
        y: { beginAtZero: true, ticks: { color: themeTextColor, precision: 0, autoSkip: true }, grid: { color: themeGridColor } }
      };

      try {
        const chart = new window.Chart(canvas, {
          type,
          data,
          options: {
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 0,
            devicePixelRatio: Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1)),
            animation: shouldAnimate ? { duration: 750, easing: 'easeOutQuart' } : false,
            interaction: customOptions.interaction || { mode: 'index', intersect: false },
            indexAxis: customOptions.indexAxis || 'x',
            cutout: customOptions.cutout,
            scales: customOptions.scales || baseScales,
            plugins: {
              legend: {
                position: 'bottom',
                labels: { color: themeTextColor, boxWidth: 9, boxHeight: 9, padding: 14, font: { size: 10, weight: '600' } },
                ...(customOptions.legend || {})
              },
              tooltip: {
                backgroundColor: tooltipBg,
                borderColor: tooltipBorder,
                borderWidth: 1,
                padding: 10,
                cornerRadius: 8,
                titleFont: { weight: '700' },
                bodyFont: { size: 11 },
                animation: { duration: 0 }
              }
            }
          }
        });
        summaryChartInstances.push(chart);
      } catch (_) {}
    };

    if (isPortfolioView) {
      const labels = filteredProjects.map(p => p.code || p.name);
      createChart('ps-chart-portfolio-jobs', 'bar', {
        labels,
        datasets: [
          { label: 'On-Schedule Open', data: filteredProjects.map(p => Math.max(0, p.jobs.open - p.delivery.overdueCount)), backgroundColor: palette.blue, borderRadius: 4 },
          { label: 'Overdue Open', data: filteredProjects.map(p => p.delivery.overdueCount), backgroundColor: palette.rose, borderRadius: 4 },
          { label: 'Delivered', data: filteredProjects.map(p => p.jobs.delivered), backgroundColor: palette.green, borderRadius: 4 }
        ]
      }, {
        allowZeroData: true,
        scales: {
          x: { stacked: true, ticks: { color: themeTextColor }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { color: themeTextColor, precision: 0 }, grid: { color: themeGridColor } }
        }
      });

      createChart('ps-chart-portfolio-resources', 'bar', {
        labels,
        datasets: [
          { label: 'Active Assigned', data: filteredProjects.map(p => p.team.activeResourcesCount ?? p.team.assignedMembersCount), backgroundColor: palette.indigo, borderRadius: 4 },
          { label: 'Punched In Today', data: filteredProjects.map(p => p.team.punchedInCount), backgroundColor: palette.green, borderRadius: 4 },
          { label: 'Away Today', data: filteredProjects.map(p => p.team.outTodayCount), backgroundColor: palette.amber, borderRadius: 4 }
        ]
      }, { allowZeroData: true });

      const pf = summary.portfolio;
      createChart('ps-chart-portfolio-delivery', 'doughnut', {
        labels: ['Delivered On Time', 'Delivered Late', 'Delivered (No Due)', 'Overdue Open', 'Due Today', 'Upcoming Open', 'Unscheduled Open'],
        datasets: [{
          data: [
            pf.onTimeDeliveredCount,
            pf.missedOtpDeliveredCount,
            pf.unscheduledDeliveredCount,
            pf.overdueJobs,
            pf.dueTodayJobs,
            pf.upcomingJobs,
            pf.unscheduledJobs
          ],
          backgroundColor: [palette.green, palette.rose, palette.cyan, '#e11d48', palette.amber, palette.blue, palette.slate],
          borderWidth: 0
        }]
      }, { cutout: '64%' });

      createChart('ps-chart-portfolio-forecast', 'bar', {
        labels,
        datasets: [
          { label: `Target / Committed (${summary.monthKey})`, data: filteredProjects.map(p => p.forecast.projectTarget !== null ? p.forecast.projectTarget : p.forecast.dueCommittedInMonth), backgroundColor: palette.slate, borderRadius: 4 },
          { label: `Delivered (${summary.monthKey})`, data: filteredProjects.map(p => p.forecast.deliveredInMonth), backgroundColor: palette.green, borderRadius: 4 },
          { label: `Next Month (${summary.nextMonthKey})`, data: filteredProjects.map(p => p.forecast.nextMonthDuePipeline), backgroundColor: palette.blue, borderRadius: 4 }
        ]
      }, { allowZeroData: true });
    } else if (selected && summaryState.detailTab === 'overview') {
      const statusEntries = Object.entries(selected.jobs.statusCounts || {});
      createChart('ps-chart-proj-job-status', 'doughnut', {
        labels: statusEntries.map(([name]) => name),
        datasets: [{
          data: statusEntries.map(([, count]) => count),
          backgroundColor: [palette.slate, palette.blue, palette.indigo, palette.cyan, palette.amber, palette.rose, palette.violet, palette.green],
          borderWidth: 0
        }]
      }, { cutout: '64%' });

      createChart('ps-chart-proj-delivery', 'bar', {
        labels: ['On-Time Deliv', 'Late Deliv', 'Overdue', 'Due Today', 'Upcoming', 'Unscheduled'],
        datasets: [{
          label: 'Jobs',
          data: [
            selected.delivery.onTimeDeliveredCount,
            selected.delivery.missedOtpDeliveredCount,
            selected.delivery.overdueCount,
            selected.delivery.dueTodayCount,
            selected.delivery.upcomingCount,
            selected.delivery.unscheduledCount
          ],
          backgroundColor: [palette.green, palette.rose, '#e11d48', palette.amber, palette.blue, palette.slate],
          borderRadius: 5
        }]
      }, { allowZeroData: true, legend: { display: false } });

      const activeResCount = selected.team.activeResourcesCount ?? selected.team.assignedMembersCount ?? 0;
      const offlineCount = selected.team.offlineActiveCount ?? Math.max(0, activeResCount - selected.team.punchedInCount - selected.team.outTodayCount);
      createChart('ps-chart-proj-resources', 'doughnut', {
        labels: ['Punched In Today', 'Active Offline', 'Away Today'],
        datasets: [{
          data: [selected.team.punchedInCount, offlineCount, selected.team.outTodayCount],
          backgroundColor: [palette.green, palette.blue, palette.amber],
          borderWidth: 0
        }]
      }, { cutout: '64%' });

      const f = selected.forecast;
      const targetOrBaseline = f.projectTarget !== null ? f.projectTarget : f.dueCommittedInMonth;
      createChart('ps-chart-proj-forecast', 'bar', {
        labels: [`Prev (${summary.prevMonthKey})`, `Delivered (${summary.monthKey})`, `Target (${summary.monthKey})`, `Pipeline (${summary.nextMonthKey})`],
        datasets: [{
          label: 'Jobs',
          data: [f.deliveredPrevMonth, f.deliveredInMonth, targetOrBaseline, f.nextMonthDuePipeline],
          backgroundColor: [palette.slate, palette.green, palette.indigo, palette.blue],
          borderRadius: 5
        }]
      }, { allowZeroData: true, legend: { display: false } });
    }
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

    root.querySelector('#ps-clear-filters-btn')?.addEventListener('click', () => {
      summaryState.statusFilter = 'all';
      summaryState.viewTab = 'portfolio';
      renderMainOnlyIfActive();
    });

    root.querySelector('#ps-export-csv-btn')?.addEventListener('click', () => {
      if (!summaryState.data) return;
      const projects = getFilteredProjects(summaryState.data);
      exportSummaryCsv(summaryState.data, projects);
    });

    root.querySelectorAll('[data-ps-main-tab]').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.psMainTab;
        if (mode === 'portfolio') {
          summaryState.viewTab = 'portfolio';
        } else {
          const pid = btn.dataset.psProjectTab;
          if (pid) {
            if (summaryState.selectedProjectId !== pid) {
              summaryState.jobSearch = '';
              summaryState.jobStatusFilter = 'All';
              summaryState.employeeSearch = '';
              summaryState.employeeRoleFilter = 'All';
            }
            summaryState.selectedProjectId = pid;
          }
          summaryState.viewTab = 'project';
        }
        renderMainOnlyIfActive();
      };
    });

    root.querySelectorAll('[data-ps-open-project-tab]').forEach(btn => {
      btn.onclick = () => {
        const pid = btn.dataset.psOpenProjectTab;
        if (!pid) return;
        summaryState.selectedProjectId = pid;
        summaryState.viewTab = 'project';
        summaryState.detailTab = 'overview';
        summaryState.jobSearch = '';
        summaryState.jobStatusFilter = 'All';
        summaryState.employeeSearch = '';
        summaryState.employeeRoleFilter = 'All';
        renderMainOnlyIfActive();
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
      const debouncedJobSearch = psDebounce(() => {
        const currentInp = document.getElementById('ps-job-search');
        const pos = currentInp && typeof currentInp.selectionStart === 'number' ? currentInp.selectionStart : null;
        renderMainOnlyIfActive();
        const refreshed = document.getElementById('ps-job-search');
        if (refreshed) {
          refreshed.focus({ preventScroll: true });
          if (typeof pos === 'number') try { refreshed.setSelectionRange(pos, pos); } catch (_) {}
        }
      }, 180);
      jobSearchInp.oninput = () => {
        summaryState.jobSearch = jobSearchInp.value;
        debouncedJobSearch();
      };
    }

    root.querySelector('#ps-job-status-filter')?.addEventListener('change', e => {
      summaryState.jobStatusFilter = e.target.value || 'All';
      renderMainOnlyIfActive();
    });

    const empSearchInp = root.querySelector('#ps-employee-search');
    if (empSearchInp) {
      const debouncedEmpSearch = psDebounce(() => {
        const currentInp = document.getElementById('ps-employee-search');
        const pos = currentInp && typeof currentInp.selectionStart === 'number' ? currentInp.selectionStart : null;
        renderMainOnlyIfActive();
        const refreshed = document.getElementById('ps-employee-search');
        if (refreshed) {
          refreshed.focus({ preventScroll: true });
          if (typeof pos === 'number') try { refreshed.setSelectionRange(pos, pos); } catch (_) {}
        }
      }, 180);
      empSearchInp.oninput = () => {
        summaryState.employeeSearch = empSearchInp.value;
        debouncedEmpSearch();
      };
    }

    root.querySelector('#ps-employee-role-filter')?.addEventListener('change', e => {
      summaryState.employeeRoleFilter = e.target.value || 'All';
      renderMainOnlyIfActive();
    });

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
    mountSummaryCharts,
    destroySummaryCharts,
    updateChartTheme,
    loadSummary,
    invalidateCache
  };
})();
