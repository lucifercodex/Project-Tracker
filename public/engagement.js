/* Team Pulse — Engagement suite for FiberOps (Kudos, Workload Check-In, Shift Brief, Polls, Idea Box). */
(function () {
  'use strict';

  const pulseState = {
    projectId: '',
    data: null,
    loading: false,
    modalOpen: false,
    activeTab: 'wins',
    tipIndex: 0,
    lastFetchAt: 0
  };

  const KUDOS_TAG_STYLES = {
    'Unblocker': 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
    'Quality Catch': 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    'Fast Turnaround': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    'Great Teamwork': 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800'
  };

  const WORKLOAD_META = {
    clear: { label: 'Clear', dot: 'bg-emerald-500', active: 'bg-emerald-600 text-white border-emerald-600', idle: 'border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700' },
    steady: { label: 'Steady', dot: 'bg-blue-500', active: 'bg-blue-600 text-white border-blue-600', idle: 'border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700' },
    swamped: { label: 'Swamped', dot: 'bg-rose-500', active: 'bg-rose-600 text-white border-rose-600', idle: 'border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700' }
  };

  const IDEA_STATUS_META = {
    new: { label: 'New', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
    reviewing: { label: 'Reviewing', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    planned: { label: 'Planned', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
    shipped: { label: 'Shipped', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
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

  function formatRelativeTime(iso) {
    const ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }

  function iconsIn(root) {
    if (root && window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons({ nodes: [root] }); } catch (_) {}
    }
  }

  function isManager(user) {
    return Boolean(user && (user.role === 'Admin' || user.role === 'Moderator'));
  }

  function currentProjectId() {
    if (typeof state === 'object' && state && state.activeProjectId) return String(state.activeProjectId);
    const active = window.FiberOpsProjects?.getActiveProject?.();
    return active && active.id ? String(active.id) : '';
  }

  function currentProjectInfo(data) {
    const active = window.FiberOpsProjects?.getActiveProject?.() || null;
    const name = (data && data.projectName) || (active && active.name) || '';
    const code = (data && data.projectCode) || (active && active.code) || '';
    return { name, code, id: (data && data.projectId) || currentProjectId() };
  }

  function syncProjectContext() {
    const pid = currentProjectId();
    if (pid && pulseState.projectId && pulseState.projectId !== pid) {
      pulseState.data = null;
      pulseState.lastFetchAt = 0;
    }
    if (pid) pulseState.projectId = pid;
    return pid;
  }

  async function fetchEngagementSummary(force) {
    if (!activeUser()) return null;
    const reqProjectId = syncProjectContext();
    const projectMismatch = Boolean(pulseState.data && reqProjectId && pulseState.data.projectId && pulseState.data.projectId !== reqProjectId);
    if (projectMismatch) {
      pulseState.data = null;
      pulseState.lastFetchAt = 0;
    }
    if (pulseState.loading && !force && !projectMismatch) return pulseState.data;
    if (!force && !projectMismatch && pulseState.data && (Date.now() - pulseState.lastFetchAt) < 15000) {
      return pulseState.data;
    }
    pulseState.loading = true;
    try {
      const res = await apiRequest('/api/engagement/summary');
      const liveProjectId = currentProjectId();
      if (reqProjectId && liveProjectId && liveProjectId !== reqProjectId) {
        return pulseState.data;
      }
      if (res && res.engagement) {
        if (liveProjectId && res.engagement.projectId && res.engagement.projectId !== liveProjectId) {
          return pulseState.data;
        }
        pulseState.projectId = res.engagement.projectId || liveProjectId;
        pulseState.data = res.engagement;
        pulseState.lastFetchAt = Date.now();
        updateDashboardStrip();
        if (pulseState.modalOpen) renderPulseModalBody();
      }
    } catch (_) {
      // Keep UI calm if background fetch fails transiently
    } finally {
      pulseState.loading = false;
    }
    return pulseState.data;
  }

  function renderDashboardPulseHtml() {
    const d = pulseState.data;
    const m = (d && d.milestones) || { deliveredThisWeek: 0, cleanStreakDays: 0, kudosThisWeek: 0, ideasShipped: 0, openDoubtCount: 0, activeOtpRisk: 0 };
    const tips = (d && Array.isArray(d.microTips) && d.microTips.length) ? d.microTips : ['Leave a 1-line handoff note before punching out to help the next shift start fast.'];
    const tip = tips[pulseState.tipIndex % tips.length];
    const myStatus = d && d.myCheckin ? d.myCheckin.status : '';
    const checkins = (d && Array.isArray(d.checkins)) ? d.checkins : [];
    const counts = { clear: 0, steady: 0, swamped: 0 };
    for (const c of checkins) {
      if (counts[c.status] !== undefined) counts[c.status] += 1;
    }
    const latestKudos = d && Array.isArray(d.kudos) && d.kudos[0] ? d.kudos[0] : null;
    const latestHandoff = d && Array.isArray(d.handoffs) && d.handoffs[0] ? d.handoffs[0] : null;
    const outToday = d && Array.isArray(d.outToday) ? d.outToday : [];
    const openPolls = d && Array.isArray(d.polls) ? d.polls.filter(p => !p.closed).length : 0;
    const ideaCount = d && Array.isArray(d.ideas) ? d.ideas.length : 0;

    const proj = currentProjectInfo(d);
    const projBadge = proj.name
      ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold tracking-wide max-w-[200px] truncate" title="Project-scoped Team Pulse: ${safeEsc(proj.name)}">${safeEsc(proj.code ? `${proj.code} · ${proj.name}` : proj.name)}</span>`
      : '';

    return `
      <section id="fiber-team-pulse-strip" class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 min-w-0" aria-label="Team Pulse and Shift Brief">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="w-2 h-2 rounded-full bg-blue-500"></span>
              <span class="text-[10px] font-bold uppercase tracking-[.16em] text-blue-700">Team Pulse</span>
              ${projBadge}
            </div>
            <h3 class="text-sm sm:text-base font-bold text-slate-900 mt-0.5">Collective Progress, Availability &amp; Wins</h3>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" data-pulse-open="wins" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-xs font-semibold transition cursor-pointer">
              <i data-lucide="sparkles" class="w-3.5 h-3.5"></i><span>Send Kudos</span>
            </button>
            <button type="button" data-pulse-open="brief" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold transition cursor-pointer">
              <i data-lucide="clipboard-list" class="w-3.5 h-3.5"></i><span>Shift Brief</span>
            </button>
            <button type="button" data-pulse-open="polls" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold transition cursor-pointer">
              <i data-lucide="bar-chart-2" class="w-3.5 h-3.5"></i><span>Polls${openPolls ? ` (${openPolls})` : ''}</span>
            </button>
            <button type="button" data-pulse-open="ideas" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold transition cursor-pointer">
              <i data-lucide="lightbulb" class="w-3.5 h-3.5"></i><span>Ideas${ideaCount ? ` (${ideaCount})` : ''}</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <span class="text-[11px] font-medium text-slate-500">Delivered (7d)</span>
            <p class="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">${m.deliveredThisWeek}</p>
          </div>
          <div class="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <span class="text-[11px] font-medium text-slate-500">Clean Streak</span>
            <p class="text-lg font-bold text-emerald-700 mt-0.5 tabular-nums">${m.cleanStreakDays}d</p>
          </div>
          <div class="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <span class="text-[11px] font-medium text-slate-500">Team Wins (7d)</span>
            <p class="text-lg font-bold text-violet-700 mt-0.5 tabular-nums">${m.kudosThisWeek}</p>
          </div>
          <div class="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <span class="text-[11px] font-medium text-slate-500">Ideas Shipped</span>
            <p class="text-lg font-bold text-blue-700 mt-0.5 tabular-nums">${m.ideasShipped}</p>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div class="rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between gap-2.5 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-slate-800">Today's Workload Check-In</span>
              <span class="text-[11px] text-slate-500">${checkins.length} checked in</span>
            </div>
            <div class="flex items-center gap-1.5">
              ${['clear', 'steady', 'swamped'].map(st => {
                const meta = WORKLOAD_META[st];
                const isAct = myStatus === st;
                return `<button type="button" data-pulse-checkin="${st}" class="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${isAct ? meta.active : meta.idle}">
                  <span class="w-2 h-2 rounded-full ${isAct ? 'bg-white' : meta.dot}"></span>${meta.label}
                </button>`;
              }).join('')}
            </div>
            <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              <span class="inline-flex items-center gap-1"><i class="w-2 h-2 rounded-full bg-emerald-500 inline-block"></i>${counts.clear} Clear</span>
              <span class="inline-flex items-center gap-1"><i class="w-2 h-2 rounded-full bg-blue-500 inline-block"></i>${counts.steady} Steady</span>
              <span class="inline-flex items-center gap-1"><i class="w-2 h-2 rounded-full bg-rose-500 inline-block"></i>${counts.swamped} Swamped</span>
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between gap-2 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-slate-800">Shift Brief Snapshot</span>
              <button type="button" data-pulse-open="brief" class="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer">Open</button>
            </div>
            <p class="text-xs text-slate-600 leading-snug">
              ${outToday.length
                ? `<strong>${outToday.length}</strong> away/WFH today: ${outToday.slice(0, 3).map(o => `${safeEsc(o.userName)} (${safeEsc(o.type)})`).join(', ')}${outToday.length > 3 ? '…' : ''}`
                : 'Full team available today—no leave markings.'}
            </p>
            <p class="text-[11px] text-slate-500 truncate">
              ${latestHandoff
                ? `Handoff: "${safeEsc(latestHandoff.note)}" — ${safeEsc(latestHandoff.userName)}`
                : 'No shift handoff note yet. Add one before punch-out.'}
            </p>
          </div>

          <div class="rounded-xl border border-slate-200 p-3.5 flex flex-col justify-between gap-2 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-slate-800">Latest Team Win</span>
              <button type="button" data-pulse-open="wins" class="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer">View all</button>
            </div>
            ${latestKudos ? `
              <div class="min-w-0">
                <p class="text-xs text-slate-700 leading-snug">
                  <strong>${safeEsc(latestKudos.fromName)}</strong> recognized <strong>${safeEsc(latestKudos.toName)}</strong>
                  <span class="inline-block ml-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${KUDOS_TAG_STYLES[latestKudos.tag] || ''}">${safeEsc(latestKudos.tag)}</span>
                </p>
                ${latestKudos.note ? `<p class="text-[11px] text-slate-500 truncate mt-0.5">"${safeEsc(latestKudos.note)}"</p>` : ''}
              </div>
            ` : `<p class="text-xs text-slate-500">Be the first to send a quick shoutout to a teammate today.</p>`}
            <span class="text-[10px] text-slate-400">Kudos &amp; handoffs boost your Workspace Companion XP.</span>
          </div>
        </div>

        <div class="rounded-xl border border-blue-100 bg-blue-50/60 px-3.5 py-2 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <i data-lucide="compass" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
            <span class="text-[11px] text-slate-700 truncate"><strong>Shift tip:</strong> ${safeEsc(tip)}</span>
          </div>
          <button type="button" data-pulse-next-tip class="text-[11px] font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer">Next tip</button>
        </div>
      </section>
    `;
  }

  function bindStripEvents(host) {
    if (!host) return;
    host.querySelectorAll('[data-pulse-open]').forEach(btn => {
      btn.onclick = () => openPulseModal(btn.dataset.pulseOpen || 'wins');
    });
    host.querySelectorAll('[data-pulse-checkin]').forEach(btn => {
      btn.onclick = async () => {
        const status = btn.dataset.pulseCheckin;
        try {
          const res = await apiRequest('/api/engagement/checkin', {
            method: 'POST',
            body: JSON.stringify({ status })
          });
          if (res && res.engagement) {
            pulseState.data = res.engagement;
            pulseState.lastFetchAt = Date.now();
            updateDashboardStrip();
            if (pulseState.modalOpen) renderPulseModalBody();
            safeToast(`Checked in as ${WORKLOAD_META[status]?.label || status}.`);
          }
        } catch (err) {
          safeToast(err.message || 'Could not update check-in.', 'error');
        }
      };
    });
    host.querySelector('[data-pulse-next-tip]')?.addEventListener('click', () => {
      pulseState.tipIndex += 1;
      updateDashboardStrip();
    });
  }

  function updateDashboardStrip() {
    const slot = document.getElementById('fiber-team-pulse-slot');
    if (!slot) return;
    slot.innerHTML = renderDashboardPulseHtml();
    iconsIn(slot);
    bindStripEvents(slot);
  }

  function mountDashboardStrip() {
    const slot = document.getElementById('fiber-team-pulse-slot');
    if (!slot) return;
    const prevPid = pulseState.projectId;
    const pid = syncProjectContext();
    updateDashboardStrip();
    fetchEngagementSummary(Boolean(pid && prevPid && prevPid !== pid));
  }

  function ensureModalContainer() {
    let el = document.getElementById('fiber-pulse-modal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fiber-pulse-modal';
      el.className = 'hidden fixed inset-0 z-[140] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', 'Team Pulse');
      document.body.appendChild(el);
      el.addEventListener('click', e => {
        if (e.target === el) closePulseModal();
      });
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && pulseState.modalOpen) closePulseModal();
      });
    }
    return el;
  }

  function openPulseModal(tab) {
    pulseState.activeTab = tab || pulseState.activeTab || 'wins';
    pulseState.modalOpen = true;
    const modal = ensureModalContainer();
    modal.classList.remove('hidden');
    renderPulseModalBody();
    fetchEngagementSummary(true);
  }

  function closePulseModal() {
    pulseState.modalOpen = false;
    const modal = document.getElementById('fiber-pulse-modal');
    if (modal) modal.classList.add('hidden');
  }

  function renderWinsTab(d, me) {
    const sourceUsers = (d && Array.isArray(d.teamUsers))
      ? d.teamUsers
      : (typeof state === 'object' && state && Array.isArray(state.users) ? state.users : []);
    const teammates = sourceUsers
      .filter(u => u && u.enabled !== false && (!me || u.id !== me.id))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const tags = (d && d.tags) || ['Unblocker', 'Quality Catch', 'Fast Turnaround', 'Great Teamwork'];
    const kudos = (d && Array.isArray(d.kudos)) ? d.kudos : [];
    const checkins = (d && Array.isArray(d.checkins)) ? d.checkins : [];
    const myNote = d && d.myCheckin ? d.myCheckin.note || '' : '';
    const myStatus = d && d.myCheckin ? d.myCheckin.status : '';

    return `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="space-y-4">
          <form id="pulse-kudos-form" class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <h4 class="text-sm font-bold text-slate-900">Recognize a Teammate</h4>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[11px] font-semibold text-slate-600 mb-1">Teammate</label>
                <select name="toUserId" required class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                  <option value="">Select teammate…</option>
                  ${teammates.map(u => `<option value="${safeEsc(u.id)}">${safeEsc(u.name)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[11px] font-semibold text-slate-600 mb-1">Badge</label>
                <select name="tag" required class="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                  ${tags.map(t => `<option value="${safeEsc(t)}">${safeEsc(t)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-600 mb-1">Short note (optional)</label>
              <input type="text" name="note" maxlength="240" placeholder="Thanks for jumping in on that permit check!" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
            </div>
            <button type="submit" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
              <i data-lucide="send" class="w-3.5 h-3.5"></i><span>Send Kudos (+10 XP to teammate)</span>
            </button>
          </form>

          <form id="pulse-checkin-form" class="rounded-xl border border-slate-200 p-4 space-y-3">
            <h4 class="text-sm font-bold text-slate-900">Your Workload Status Today</h4>
            <div class="flex gap-2">
              ${['clear', 'steady', 'swamped'].map(st => {
                const meta = WORKLOAD_META[st];
                return `<label class="flex-1 cursor-pointer">
                  <input type="radio" name="status" value="${st}" class="sr-only" ${myStatus === st || (!myStatus && st === 'steady') ? 'checked' : ''} />
                  <span class="pulse-status-pill flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold ${myStatus === st ? meta.active : meta.idle}">
                    <span class="w-2 h-2 rounded-full ${myStatus === st ? 'bg-white' : meta.dot}"></span>${meta.label}
                  </span>
                </label>`;
              }).join('')}
            </div>
            <input type="text" name="note" maxlength="160" value="${safeEsc(myNote)}" placeholder="Optional note (e.g., happy to help with QC after 2 PM)" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
            <button type="submit" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer">Save Check-In</button>
          </form>
        </div>

        <div class="space-y-4">
          <div class="rounded-xl border border-slate-200 p-4 space-y-2.5">
            <h4 class="text-sm font-bold text-slate-900">Recent Team Wins</h4>
            <div class="space-y-2 max-h-56 overflow-y-auto custom-scroll pr-1">
              ${kudos.length ? kudos.map(k => `
                <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
                  <div class="flex flex-wrap items-center justify-between gap-1">
                    <span><strong>${safeEsc(k.fromName)}</strong> → <strong>${safeEsc(k.toName)}</strong></span>
                    <span class="text-[10px] text-slate-400">${safeEsc(formatRelativeTime(k.createdAt))}</span>
                  </div>
                  <div class="mt-1 flex flex-wrap items-center gap-1.5">
                    <span class="px-1.5 py-0.5 rounded border text-[10px] font-semibold ${KUDOS_TAG_STYLES[k.tag] || ''}">${safeEsc(k.tag)}</span>
                    ${k.note ? `<span class="text-slate-600">"${safeEsc(k.note)}"</span>` : ''}
                  </div>
                </div>
              `).join('') : '<p class="text-xs text-slate-500">No kudos yet. Recognize a helpful teammate to kick things off!</p>'}
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 p-4 space-y-2">
            <h4 class="text-sm font-bold text-slate-900">Today's Team Check-Ins</h4>
            <div class="space-y-1.5 max-h-48 overflow-y-auto custom-scroll pr-1">
              ${checkins.length ? checkins.map(c => {
                const meta = WORKLOAD_META[c.status] || WORKLOAD_META.steady;
                return `<div class="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-slate-100 last:border-0">
                  <div class="min-w-0">
                    <span class="inline-flex items-center gap-1.5 font-semibold text-slate-800"><span class="w-2 h-2 rounded-full ${meta.dot}"></span>${safeEsc(c.userName)}</span>
                    ${c.note ? `<p class="text-[11px] text-slate-500 mt-0.5">${safeEsc(c.note)}</p>` : ''}
                  </div>
                  <span class="text-[11px] font-semibold text-slate-500 shrink-0">${meta.label}</span>
                </div>`;
              }).join('') : '<p class="text-xs text-slate-500">No check-ins recorded today yet.</p>'}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderBriefTab(d, me) {
    const m = (d && d.milestones) || {};
    const outToday = (d && Array.isArray(d.outToday)) ? d.outToday : [];
    const handoffs = (d && Array.isArray(d.handoffs)) ? d.handoffs : [];
    const mgr = isManager(me);
    return `
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <span class="text-[11px] font-semibold text-slate-500">Away / WFH Today</span>
            <p class="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">${outToday.length}</p>
            <p class="text-[11px] text-slate-500 mt-1">${outToday.length ? outToday.map(o => `${safeEsc(o.userName)} (${safeEsc(o.type)})`).join(', ') : 'Full team marked available'}</p>
          </div>
          <div class="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
            <span class="text-[11px] font-semibold text-amber-800">Open Doubts / Queries</span>
            <p class="text-xl font-bold text-amber-900 mt-0.5 tabular-nums">${Number(m.openDoubtCount || 0)}</p>
            <p class="text-[11px] text-amber-800 mt-1">Items waiting for a teammate to help</p>
          </div>
          <div class="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5">
            <span class="text-[11px] font-semibold text-rose-800">Due Today / Overdue</span>
            <p class="text-xl font-bold text-rose-900 mt-0.5 tabular-nums">${Number(m.activeOtpRisk || 0)}</p>
            <p class="text-[11px] text-rose-800 mt-1">Jobs needing close attention this shift</p>
          </div>
        </div>

        <form id="pulse-handoff-form" class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
          <label class="block text-sm font-bold text-slate-900">Leave a 1-Line Shift Handoff Note</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input type="text" name="note" maxlength="400" required placeholder="e.g., Permit #441 waiting on client reply; QC done on #438." class="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
            <button type="submit" class="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 cursor-pointer">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i><span>Post Note (+5 XP)</span>
            </button>
          </div>
        </form>

        <div class="space-y-2 max-h-72 overflow-y-auto custom-scroll pr-1">
          ${handoffs.length ? handoffs.map(h => `
            <div class="rounded-xl border border-slate-200 p-3 flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <strong class="text-slate-800">${safeEsc(h.userName)}</strong>
                  <span>${safeEsc(h.shift)} shift</span>
                  <span>${safeEsc(formatRelativeTime(h.createdAt))}</span>
                </div>
                <p class="text-xs text-slate-700 mt-1 whitespace-pre-wrap">${safeEsc(h.note)}</p>
              </div>
              ${(mgr || (me && h.userId === me.id)) ? `<button type="button" data-pulse-del-handoff="${safeEsc(h.id)}" class="text-slate-400 hover:text-rose-600 p-1 cursor-pointer" title="Delete note"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
            </div>
          `).join('') : '<p class="text-xs text-slate-500 py-4 text-center">No shift handoff notes yet. Post one before you punch out.</p>'}
        </div>
      </div>
    `;
  }

  function renderPollsTab(d, me) {
    const polls = (d && Array.isArray(d.polls)) ? d.polls : [];
    const mgr = isManager(me);
    return `
      <div class="space-y-4">
        <form id="pulse-poll-form" class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
          <h4 class="text-sm font-bold text-slate-900">Start a Quick Team Poll</h4>
          <input type="text" name="question" maxlength="200" required placeholder="Ask a quick question (e.g., Focus block tomorrow morning?)" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" name="opt1" maxlength="120" required placeholder="Option 1" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" />
            <input type="text" name="opt2" maxlength="120" required placeholder="Option 2" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" />
            <input type="text" name="opt3" maxlength="120" placeholder="Option 3 (optional)" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" />
            <input type="text" name="opt4" maxlength="120" placeholder="Option 4 (optional)" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" />
          </div>
          <button type="submit" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
            <i data-lucide="bar-chart-2" class="w-3.5 h-3.5"></i><span>Publish Poll</span>
          </button>
        </form>

        <div class="space-y-3 max-h-80 overflow-y-auto custom-scroll pr-1">
          ${polls.length ? polls.map(p => {
            const totalVotes = p.options.reduce((sum, o) => sum + (o.voterIds ? o.voterIds.length : 0), 0);
            return `
              <div class="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <h5 class="text-xs sm:text-sm font-bold text-slate-900">${safeEsc(p.question)}</h5>
                    <p class="text-[11px] text-slate-500">By ${safeEsc(p.createdByName)} · ${totalVotes} vote${totalVotes === 1 ? '' : 's'} · ${safeEsc(formatRelativeTime(p.createdAt))}</p>
                  </div>
                  ${(mgr || (me && p.createdBy === me.id)) ? `<button type="button" data-pulse-del-poll="${safeEsc(p.id)}" class="text-slate-400 hover:text-rose-600 p-1 cursor-pointer" title="Delete poll"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
                </div>
                <div class="space-y-1.5">
                  ${p.options.map(opt => {
                    const count = opt.voterIds ? opt.voterIds.length : 0;
                    const pct = totalVotes ? Math.round((count / totalVotes) * 100) : 0;
                    const voted = Boolean(me && opt.voterIds && opt.voterIds.includes(me.id));
                    return `
                      <button type="button" data-pulse-vote-poll="${safeEsc(p.id)}" data-pulse-vote-opt="${safeEsc(opt.id)}" class="relative w-full text-left rounded-lg border px-3 py-2 text-xs overflow-hidden transition cursor-pointer ${voted ? 'border-blue-500 ring-1 ring-blue-500/30' : 'border-slate-200 hover:border-blue-300'}">
                        <span class="absolute inset-y-0 left-0 ${voted ? 'bg-blue-100/90' : 'bg-slate-100'}" style="width:${pct}%"></span>
                        <span class="relative z-10 flex items-center justify-between gap-2">
                          <span class="font-semibold text-slate-800">${voted ? '✓ ' : ''}${safeEsc(opt.label)}</span>
                          <span class="text-[11px] font-bold text-slate-600 tabular-nums">${pct}% (${count})</span>
                        </span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('') : '<p class="text-xs text-slate-500 py-4 text-center">No active polls yet. Create one above to gather quick team input.</p>'}
        </div>
      </div>
    `;
  }

  function renderIdeasTab(d, me) {
    const ideas = (d && Array.isArray(d.ideas)) ? d.ideas : [];
    const mgr = isManager(me);
    return `
      <div class="space-y-4">
        <form id="pulse-idea-form" class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
          <h4 class="text-sm font-bold text-slate-900">Share a Workflow Improvement Idea</h4>
          <input type="text" name="title" maxlength="160" required placeholder="Short title (e.g., Keyboard shortcut to jump to next doubt)" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
          <textarea name="details" maxlength="600" rows="2" placeholder="Why would this help the team? (optional)" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"></textarea>
          <button type="submit" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
            <i data-lucide="lightbulb" class="w-3.5 h-3.5"></i><span>Submit Idea (+8 XP)</span>
          </button>
        </form>

        <div class="space-y-2.5 max-h-80 overflow-y-auto custom-scroll pr-1">
          ${ideas.length ? ideas.map(idea => {
            const upvoted = Boolean(me && idea.upvoterIds && idea.upvoterIds.includes(me.id));
            const st = IDEA_STATUS_META[idea.status] || IDEA_STATUS_META.new;
            return `
              <div class="rounded-xl border border-slate-200 p-3 flex items-start gap-3">
                <button type="button" data-pulse-upvote-idea="${safeEsc(idea.id)}" class="flex flex-col items-center justify-center min-w-[46px] py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${upvoted ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-400'}">
                  <i data-lucide="chevron-up" class="w-3.5 h-3.5"></i>
                  <span class="tabular-nums">${idea.upvoterIds ? idea.upvoterIds.length : 0}</span>
                </button>
                <div class="flex-1 min-w-0">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h5 class="text-xs sm:text-sm font-bold text-slate-900">${safeEsc(idea.title)}</h5>
                    <div class="flex items-center gap-1.5">
                      ${mgr ? `
                        <select data-pulse-idea-status="${safeEsc(idea.id)}" class="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold">
                          ${Object.keys(IDEA_STATUS_META).map(k => `<option value="${k}" ${idea.status === k ? 'selected' : ''}>${IDEA_STATUS_META[k].label}</option>`).join('')}
                        </select>
                      ` : `<span class="px-2 py-0.5 rounded border text-[10px] font-semibold ${st.cls}">${st.label}</span>`}
                      ${(mgr || (me && idea.authorId === me.id)) ? `<button type="button" data-pulse-del-idea="${safeEsc(idea.id)}" class="text-slate-400 hover:text-rose-600 p-1 cursor-pointer" title="Delete idea"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : ''}
                    </div>
                  </div>
                  ${idea.details ? `<p class="text-xs text-slate-600 mt-1">${safeEsc(idea.details)}</p>` : ''}
                  <p class="text-[11px] text-slate-400 mt-1">Suggested by ${safeEsc(idea.authorName)} · ${safeEsc(formatRelativeTime(idea.createdAt))}</p>
                </div>
              </div>
            `;
          }).join('') : '<p class="text-xs text-slate-500 py-4 text-center">No suggestions yet. Drop the first workflow idea above!</p>'}
        </div>
      </div>
    `;
  }

  function renderPulseModalBody() {
    const modal = document.getElementById('fiber-pulse-modal');
    if (!modal || !pulseState.modalOpen) return;
    const d = pulseState.data;
    const me = activeUser();
    const tabs = [
      { id: 'wins', label: 'Wins & Check-In', icon: 'sparkles' },
      { id: 'brief', label: 'Shift Brief', icon: 'clipboard-list' },
      { id: 'polls', label: 'Polls', icon: 'bar-chart-2' },
      { id: 'ideas', label: 'Idea Box', icon: 'lightbulb' }
    ];
    let bodyHtml = '';
    if (pulseState.activeTab === 'brief') bodyHtml = renderBriefTab(d, me);
    else if (pulseState.activeTab === 'polls') bodyHtml = renderPollsTab(d, me);
    else if (pulseState.activeTab === 'ideas') bodyHtml = renderIdeasTab(d, me);
    else bodyHtml = renderWinsTab(d, me);

    const proj = currentProjectInfo(d);
    const modalProjBadge = proj.name
      ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">${safeEsc(proj.code ? `${proj.code} · ${proj.name}` : proj.name)}</span>`
      : '';

    modal.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-base sm:text-lg font-bold text-slate-900">Team Pulse</h3>
              ${modalProjBadge}
            </div>
            <p class="text-xs text-slate-500">Celebrate wins, coordinate handoffs, vote on polls, and share improvements for this project.</p>
          </div>
          <button type="button" id="pulse-close-btn" class="w-8 h-8 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer" aria-label="Close Team Pulse">
            <i data-lucide="x" class="w-4 h-4"></i>
          </button>
        </div>
        <div class="px-5 pt-3 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto custom-scroll">
          ${tabs.map(t => `
            <button type="button" data-pulse-tab="${t.id}" class="inline-flex shrink-0 items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition cursor-pointer ${pulseState.activeTab === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}">
              <i data-lucide="${t.icon}" class="w-3.5 h-3.5"></i><span>${t.label}</span>
            </button>
          `).join('')}
        </div>
        <div class="p-5 overflow-y-auto custom-scroll flex-1">
          ${bodyHtml}
        </div>
      </div>
    `;
    iconsIn(modal);
    bindModalEvents(modal);
  }

  function applyEngagementResponse(res, successMsg) {
    if (res && res.engagement) {
      const livePid = currentProjectId();
      if (livePid && res.engagement.projectId && res.engagement.projectId !== livePid) return;
      pulseState.projectId = res.engagement.projectId || livePid;
      pulseState.data = res.engagement;
      pulseState.lastFetchAt = Date.now();
      updateDashboardStrip();
      renderPulseModalBody();
      if (successMsg) safeToast(successMsg);
    }
  }

  function bindModalEvents(modal) {
    modal.querySelector('#pulse-close-btn')?.addEventListener('click', closePulseModal);
    modal.querySelectorAll('[data-pulse-tab]').forEach(btn => {
      btn.onclick = () => {
        pulseState.activeTab = btn.dataset.pulseTab;
        renderPulseModalBody();
      };
    });

    modal.querySelector('#pulse-kudos-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await apiRequest('/api/engagement/kudos', {
          method: 'POST',
          body: JSON.stringify({ toUserId: fd.get('toUserId'), tag: fd.get('tag'), note: fd.get('note') })
        });
        applyEngagementResponse(res, 'Kudos sent! +10 Companion XP awarded.');
      } catch (err) { safeToast(err.message || 'Could not send kudos.', 'error'); }
    });

    modal.querySelectorAll('#pulse-checkin-form input[name="status"]').forEach(radio => {
      radio.addEventListener('change', () => {
        const form = modal.querySelector('#pulse-checkin-form');
        if (!form) return;
        form.querySelectorAll('label').forEach(lbl => {
          const inp = lbl.querySelector('input[type="radio"]');
          const pill = lbl.querySelector('.pulse-status-pill');
          if (!inp || !pill) return;
          const meta = WORKLOAD_META[inp.value];
          const dot = pill.querySelector('span');
          pill.className = `pulse-status-pill flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold ${inp.checked ? meta.active : meta.idle}`;
          if (dot) dot.className = `w-2 h-2 rounded-full ${inp.checked ? 'bg-white' : meta.dot}`;
        });
      });
    });

    modal.querySelector('#pulse-checkin-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await apiRequest('/api/engagement/checkin', {
          method: 'POST',
          body: JSON.stringify({ status: fd.get('status'), note: fd.get('note') })
        });
        applyEngagementResponse(res, 'Today\'s workload check-in saved.');
      } catch (err) { safeToast(err.message || 'Could not save check-in.', 'error'); }
    });

    modal.querySelector('#pulse-handoff-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await apiRequest('/api/engagement/handoff', {
          method: 'POST',
          body: JSON.stringify({ note: fd.get('note') })
        });
        applyEngagementResponse(res, 'Shift handoff note posted (+5 XP).');
      } catch (err) { safeToast(err.message || 'Could not post handoff note.', 'error'); }
    });

    modal.querySelectorAll('[data-pulse-del-handoff]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await apiRequest(`/api/engagement/handoff/${encodeURIComponent(btn.dataset.pulseDelHandoff)}`, { method: 'DELETE' });
          applyEngagementResponse(res, 'Handoff note removed.');
        } catch (err) { safeToast(err.message || 'Could not delete note.', 'error'); }
      };
    });

    modal.querySelector('#pulse-poll-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const options = [fd.get('opt1'), fd.get('opt2'), fd.get('opt3'), fd.get('opt4')].map(v => String(v || '').trim()).filter(Boolean);
      try {
        const res = await apiRequest('/api/engagement/polls', {
          method: 'POST',
          body: JSON.stringify({ question: fd.get('question'), options })
        });
        applyEngagementResponse(res, 'Team poll published.');
      } catch (err) { safeToast(err.message || 'Could not create poll.', 'error'); }
    });

    modal.querySelectorAll('[data-pulse-vote-poll]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await apiRequest(`/api/engagement/polls/${encodeURIComponent(btn.dataset.pulseVotePoll)}/vote`, {
            method: 'POST',
            body: JSON.stringify({ optionId: btn.dataset.pulseVoteOpt })
          });
          applyEngagementResponse(res, 'Vote recorded.');
        } catch (err) { safeToast(err.message || 'Could not record vote.', 'error'); }
      };
    });

    modal.querySelectorAll('[data-pulse-del-poll]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await apiRequest(`/api/engagement/polls/${encodeURIComponent(btn.dataset.pulseDelPoll)}`, { method: 'DELETE' });
          applyEngagementResponse(res, 'Poll removed.');
        } catch (err) { safeToast(err.message || 'Could not delete poll.', 'error'); }
      };
    });

    modal.querySelector('#pulse-idea-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await apiRequest('/api/engagement/ideas', {
          method: 'POST',
          body: JSON.stringify({ title: fd.get('title'), details: fd.get('details') })
        });
        applyEngagementResponse(res, 'Idea added to the Idea Box (+8 XP).');
      } catch (err) { safeToast(err.message || 'Could not submit idea.', 'error'); }
    });

    modal.querySelectorAll('[data-pulse-upvote-idea]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await apiRequest(`/api/engagement/ideas/${encodeURIComponent(btn.dataset.pulseUpvoteIdea)}/upvote`, { method: 'POST' });
          applyEngagementResponse(res);
        } catch (err) { safeToast(err.message || 'Could not upvote idea.', 'error'); }
      };
    });

    modal.querySelectorAll('[data-pulse-idea-status]').forEach(sel => {
      sel.onchange = async () => {
        try {
          const res = await apiRequest(`/api/engagement/ideas/${encodeURIComponent(sel.dataset.pulseIdeaStatus)}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: sel.value })
          });
          applyEngagementResponse(res, sel.value === 'shipped' ? 'Marked Shipped! (+25 XP awarded to author)' : 'Idea status updated.');
        } catch (err) { safeToast(err.message || 'Could not update status.', 'error'); }
      };
    });

    modal.querySelectorAll('[data-pulse-del-idea]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await apiRequest(`/api/engagement/ideas/${encodeURIComponent(btn.dataset.pulseDelIdea)}`, { method: 'DELETE' });
          applyEngagementResponse(res, 'Idea removed.');
        } catch (err) { safeToast(err.message || 'Could not delete idea.', 'error'); }
      };
    });
  }

  function resetForProjectSwitch() {
    pulseState.projectId = currentProjectId();
    pulseState.data = null;
    pulseState.lastFetchAt = 0;
    updateDashboardStrip();
    if (pulseState.modalOpen) renderPulseModalBody();
    return fetchEngagementSummary(true);
  }

  window.FiberOpsEngagement = {
    mountDashboardStrip,
    openPulseModal,
    closePulseModal,
    resetForProjectSwitch,
    handleSocketUpdate: (payload) => {
      const livePid = currentProjectId();
      if (payload && payload.projectId && livePid && payload.projectId !== livePid) return null;
      return fetchEngagementSummary(true);
    }
  };
})();
