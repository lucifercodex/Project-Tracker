'use strict';

(function () {
  function escHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function formatShortDate(iso) {
    const ts = Date.parse(iso || '');
    if (!Number.isFinite(ts)) return '';
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fileIconName(att) {
    if (!att) return 'file';
    if (att.source === 'external_link') return 'link-2';
    const ext = String(att.ext || '').toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) return 'image';
    if (['.xls', '.xlsx', '.csv'].includes(ext)) return 'file-spreadsheet';
    if (['.pdf'].includes(ext)) return 'file-text';
    if (['.zip'].includes(ext)) return 'file-archive';
    if (['.kmz', '.kml', '.dwg', '.dxf'].includes(ext)) return 'map';
    return 'file';
  }

  function isSafeHttpsUrl(url) {
    try {
      const parsed = new URL(String(url || ''));
      return parsed.protocol === 'https:';
    } catch (_) {
      return false;
    }
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const idx = result.indexOf(';base64,');
        resolve(idx !== -1 ? result.slice(idx + 8) : result);
      };
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });
  }

  async function downloadAuthenticatedFile(fileId, fileName, showToast) {
    try {
      const res = await fetch(`/api/drive/files/${encodeURIComponent(fileId)}/download`, {
        credentials: 'same-origin'
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Download failed.');
      }
      const ct = String(res.headers.get('content-type') || '');
      if (ct.includes('application/json')) {
        const data = await res.json();
        if (data && data.externalUrl && isSafeHttpsUrl(data.externalUrl)) {
          window.open(data.externalUrl, '_blank', 'noopener,noreferrer');
          return;
        }
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
    } catch (error) {
      if (showToast) showToast(error.message || 'Could not download file.', 'error');
    }
  }

  // =========================================================================
  // OAUTH POPUP FLOW (LinkedIn, Gmail, Outlook)
  // =========================================================================
  const PROVIDER_META = {
    linkedin: {
      id: 'linkedin',
      label: 'LinkedIn',
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="#0A66C2" d="M19 3A2 2 0 0 1 21 5v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>'
    },
    google: {
      id: 'google',
      label: 'Google',
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12S6.6 21.8 12 21.8c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z"/></svg>'
    }
  };

  let activeOAuthPopup = null;
  let activeOAuthPoll = null;
  let oauthMessageBound = false;
  let activeOAuthHandler = null;

  function stopOAuthPolling() {
    if (activeOAuthPoll) {
      clearInterval(activeOAuthPoll);
      activeOAuthPoll = null;
    }
  }

  function ensureOAuthListener() {
    if (oauthMessageBound) return;
    oauthMessageBound = true;
    window.addEventListener('message', event => {
      if (event.origin !== window.location.origin) return;
      if (!activeOAuthPopup || event.source !== activeOAuthPopup) return;
      const data = event.data;
      if (!data || (data.type !== 'OAUTH_AUTH_SUCCESS' && data.type !== 'OAUTH_AUTH_ERROR')) return;
      stopOAuthPolling();
      activeOAuthPopup = null;
      const cb = activeOAuthHandler;
      activeOAuthHandler = null;
      if (typeof cb === 'function') cb(data);
    });
  }

  function renderButtonsMarkup(mode = 'login') {
    const labelPrefix = mode === 'signup' ? 'Join with' : 'Continue with';
    return `
      <div class="fiber-oauth-divider"><span>or ${mode === 'signup' ? 'join quickly' : 'continue'} with</span></div>
      <div class="fiber-oauth-row" role="group" aria-label="Single sign-on options">
        ${['linkedin', 'google'].map(id => {
          const p = PROVIDER_META[id];
          return `
            <button type="button" class="fiber-oauth-btn" data-oauth-provider="${id}" data-oauth-mode="${escHtml(mode)}" title="${escHtml(labelPrefix)} ${escHtml(p.label)}">
              ${p.svg}
              <span>${escHtml(mode === 'signup' ? `Join with ${p.label}` : p.label)}</span>
            </button>
          `;
        }).join('')}
      </div>
      <div id="fiber-oauth-status" class="fiber-oauth-status hidden" role="status"></div>
    `;
  }

  async function startOAuthFlow(providerId, mode, options = {}) {
    ensureOAuthListener();
    const { projectId = '', onResult, showToast } = options;
    const statusEl = document.getElementById('fiber-oauth-status');
    const setStatus = (msg, isErr = false) => {
      if (!statusEl) return;
      if (!msg) {
        statusEl.classList.add('hidden');
        statusEl.textContent = '';
        return;
      }
      statusEl.classList.remove('hidden');
      statusEl.classList.toggle('is-error', isErr);
      statusEl.textContent = msg;
    };

    try {
      const qs = new URLSearchParams({ mode });
      if (projectId) qs.set('projectId', projectId);
      const res = await fetch(`/api/auth/oauth/${encodeURIComponent(providerId)}/url?${qs.toString()}`, {
        credentials: 'same-origin'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        const msg = data.error || 'Provider sign-in is not available right now.';
        setStatus(msg, true);
        if (showToast) showToast(msg, 'error');
        return;
      }
      const popup = window.open(data.url, 'fiberops_oauth_popup', 'width=560,height=680');
      if (!popup) {
        const msg = 'Please allow popups for this site to continue with sign-in.';
        setStatus(msg, true);
        if (showToast) showToast(msg, 'warn');
        return;
      }
      activeOAuthPopup = popup;
      setStatus(`Waiting for ${PROVIDER_META[providerId]?.label || providerId} verification…`, false);
      activeOAuthHandler = payload => {
        setStatus('');
        if (payload.type === 'OAUTH_AUTH_ERROR') {
          const msg = payload.error || 'Sign-in failed.';
          setStatus(msg, true);
          if (showToast) showToast(msg, 'error');
          return;
        }
        if (payload.status === 'pending_approval') {
          const msg = payload.message || 'Application submitted and pending Admin approval.';
          setStatus(msg, false);
          if (showToast) showToast(msg, 'success');
        } else if (payload.status === 'linked') {
          if (showToast) showToast(`${PROVIDER_META[providerId]?.label || providerId} account connected.`);
        }
        if (typeof onResult === 'function') onResult(payload);
      };
      stopOAuthPolling();
      activeOAuthPoll = setInterval(() => {
        if (!popup.closed) return;
        stopOAuthPolling();
        activeOAuthPopup = null;
        if (activeOAuthHandler) {
          activeOAuthHandler = null;
          setStatus('');
        }
      }, 500);
    } catch (err) {
      const msg = err.message || 'Unable to start sign-in.';
      setStatus(msg, true);
      if (showToast) showToast(msg, 'error');
    }
  }

  function bindButtons(container, options = {}) {
    if (!container) return;
    container.querySelectorAll('[data-oauth-provider]').forEach(btn => {
      btn.addEventListener('click', () => {
        const providerId = btn.dataset.oauthProvider;
        const mode = btn.dataset.oauthMode || 'login';
        const projEl = document.getElementById('fiber-login-project');
        const projectId = projEl ? projEl.value : '';
        void startOAuthFlow(providerId, mode, { ...options, projectId });
      });
    });
    fetch('/api/auth/oauth/providers', { credentials: 'same-origin' })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!data || !data.providers) return;
        const row = container.querySelector('.fiber-oauth-row');
        const divider = container.querySelector('.fiber-oauth-divider');
        if (!row) return;
        let visibleCount = 0;
        row.querySelectorAll('[data-oauth-provider]').forEach(btn => {
          const pid = btn.dataset.oauthProvider;
          const isReady = Boolean(data.providers[pid] && data.providers[pid].configured);
          btn.classList.toggle('hidden', !isReady);
          if (isReady) {
            visibleCount += 1;
            const span = btn.querySelector('span');
            if (span && PROVIDER_META[pid]) {
              const mode = btn.dataset.oauthMode || 'login';
              span.textContent = mode === 'signup'
                ? `Join with ${PROVIDER_META[pid].label}`
                : `Continue with ${PROVIDER_META[pid].label}`;
            }
          }
        });
        row.style.gridTemplateColumns = visibleCount === 1 ? '1fr' : 'repeat(2, minmax(0, 1fr))';
        if (visibleCount === 0) {
          row.classList.add('hidden');
          if (divider) divider.classList.add('hidden');
        } else {
          row.classList.remove('hidden');
          if (divider) divider.classList.remove('hidden');
        }
      })
      .catch(() => {});
  }

  async function loadProfileConnectedAccounts(containerId, deps = {}) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const { showToast, apiRequest } = deps;
    try {
      const data = await apiRequest('/api/profile/oauth-identities');
      const byProvider = new Map();
      for (const item of data.identities || []) {
        if (item && item.provider) byProvider.set(item.provider, item);
      }
      const providers = data.providers || {};
      const visibleProviders = ['linkedin', 'google'].filter(id => Boolean(byProvider.get(id) || (providers[id] && providers[id].configured)));
      const displayProviders = visibleProviders.length ? visibleProviders : ['linkedin'];
      el.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 class="font-bold text-slate-900">Connected Accounts</h3>
            <p class="text-xs text-slate-500 mt-0.5">Link ${displayProviders.map(id => PROVIDER_META[id].label).join(' or ')} to sign in quickly.</p>
          </div>
        </div>
        <div class="grid grid-cols-1 ${displayProviders.length > 1 ? 'sm:grid-cols-2' : ''} gap-2.5">
          ${displayProviders.map(id => {
            const p = PROVIDER_META[id];
            const ident = byProvider.get(id);
            const configured = Boolean(providers[id] && providers[id].configured);
            return `
              <div class="fiber-oauth-card">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="fiber-oauth-card-icon">${p.svg}</span>
                  <div class="min-w-0">
                    <div class="text-xs font-bold text-slate-900 truncate">${escHtml(p.label)}</div>
                    <div class="text-[11px] text-slate-500 truncate">${ident ? escHtml(ident.displayName || ident.email || 'Connected') : (configured ? 'Not linked' : 'Setup required')}</div>
                    ${ident && ident.providerUserId ? `<div class="text-[10px] font-mono text-slate-400 truncate mt-0.5" title="${escHtml(ident.providerUserId)}">ID: ${escHtml(ident.providerUserId)}</div>` : ''}
                  </div>
                </div>
                <div class="mt-2.5 flex items-center gap-1.5">
                  ${ident
                    ? `<button type="button" class="w-full px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold" data-oauth-unlink="${id}">Disconnect</button>`
                    : `<button type="button" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-semibold" data-oauth-link="${id}">Connect ${escHtml(p.label)}</button>`
                  }
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
      el.querySelectorAll('[data-oauth-link]').forEach(btn => {
        btn.onclick = () => {
          void startOAuthFlow(btn.dataset.oauthLink, 'link', {
            showToast,
            onResult: () => void loadProfileConnectedAccounts(containerId, deps)
          });
        };
      });
      el.querySelectorAll('[data-oauth-unlink]').forEach(btn => {
        btn.onclick = async () => {
          const pid = btn.dataset.oauthUnlink;
          if (!confirm(`Disconnect your ${PROVIDER_META[pid]?.label || pid} account?`)) return;
          try {
            await apiRequest(`/api/profile/oauth-identities/${encodeURIComponent(pid)}`, { method: 'DELETE' });
            if (showToast) showToast(`${PROVIDER_META[pid]?.label || pid} disconnected.`);
            void loadProfileConnectedAccounts(containerId, deps);
          } catch (err) {
            if (showToast) showToast(err.message || 'Could not disconnect.', 'error');
          }
        };
      });
    } catch (_) {
      el.innerHTML = `<p class="text-xs text-slate-500">Connected accounts unavailable right now.</p>`;
    }
  }

  window.FiberOpsOAuth = {
    PROVIDER_META,
    renderButtonsMarkup,
    bindButtons,
    startOAuthFlow,
    loadProfileConnectedAccounts
  };

  // =========================================================================
  // PER-PROFILE DRIVE STORAGE, SHARE TO USER & CHAT FILE ATTACHMENTS
  // =========================================================================
  async function loadProfileDriveSummary(containerId, deps = {}) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const { apiRequest, showToast } = deps;
    try {
      const data = await apiRequest('/api/drive/files');
      const st = data.storage || { usedBytes: 0, quotaBytes: 100 * 1024 * 1024, fileCount: 0, percent: 0 };
      const sharedCount = Array.isArray(data.sharedWithMe) ? data.sharedWithMe.length : 0;
      el.innerHTML = `
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h3 class="font-bold text-slate-900">My Drive &amp; Personal Storage</h3>
            <p class="text-xs text-slate-500 mt-1">Store your own files and Drive links, and send them directly to teammates.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="profile-drive-open" class="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Open My Drive</button>
          </div>
        </div>
        <div class="mt-4">
          <div class="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1.5">
            <span>${formatBytes(st.usedBytes)} of ${formatBytes(st.quotaBytes)} used</span>
            <span>${st.fileCount} my file${st.fileCount === 1 ? '' : 's'} · ${sharedCount} shared with me</span>
          </div>
          <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full rounded-full bg-blue-600 transition-all" style="width:${Math.max(2, Math.min(100, st.percent || 0))}%"></div>
          </div>
        </div>
      `;
      document.getElementById('profile-drive-open')?.addEventListener('click', () => openDriveModal(deps));
    } catch (_) {
      el.innerHTML = `
        <div class="flex items-center justify-between gap-3">
          <div>
            <h3 class="font-bold text-slate-900">My Drive &amp; Personal Storage</h3>
            <p class="text-xs text-slate-500 mt-0.5">Could not load storage usage right now.</p>
          </div>
          <button type="button" id="profile-drive-open" class="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">Open My Drive</button>
        </div>
      `;
      document.getElementById('profile-drive-open')?.addEventListener('click', () => openDriveModal(deps));
    }
  }

  function openSendToUserModal(file, deps = {}, onDone) {
    const { openModal, closeModal, apiRequest, showToast, users = [], currentUserId = '' } = deps;
    const teammates = (Array.isArray(users) ? users : []).filter(u => u && u.enabled !== false && u.id !== currentUserId);
    openModal(`
      <div class="bg-white rounded-2xl shadow-2xl max-w-md w-full p-5 max-h-[90vh] flex flex-col">
        <div class="flex items-start justify-between gap-3 mb-3">
          <div class="min-w-0">
            <h3 class="text-base font-bold text-slate-900">Send to User</h3>
            <p class="text-xs text-slate-500 mt-0.5 truncate">${escHtml(file.name)}</p>
          </div>
          <button type="button" id="drive-share-close" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close">×</button>
        </div>
        <label class="block text-[11px] font-bold text-slate-600 mb-1.5">Choose teammate(s)</label>
        <div class="space-y-1.5 overflow-y-auto max-h-52 border border-slate-200 rounded-xl p-2 bg-slate-50/70">
          ${teammates.length ? teammates.map(u => {
            const already = Array.isArray(file.sharedWithUserIds) && file.sharedWithUserIds.includes(u.id);
            return `
              <label class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-white cursor-pointer text-xs">
                <span class="flex items-center gap-2 min-w-0">
                  <input type="checkbox" name="drive-recipient" value="${escHtml(u.id)}" class="rounded border-slate-300" />
                  <span class="font-semibold text-slate-800 truncate">${escHtml(u.name)}</span>
                  <span class="text-slate-400 text-[11px] shrink-0">${escHtml(u.role || '')}</span>
                </span>
                ${already ? '<span class="text-[10px] font-semibold text-emerald-600 shrink-0">Shared</span>' : ''}
              </label>
            `;
          }).join('') : '<p class="text-xs text-slate-500 p-2">No other active users found.</p>'}
        </div>
        <label class="block text-[11px] font-bold text-slate-600 mt-3 mb-1">Message note (optional)</label>
        <input id="drive-share-note" type="text" maxlength="500" placeholder="Add a short note for this file…" class="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs" />
        <label class="flex items-center gap-2 text-xs text-slate-600 mt-2.5 cursor-pointer">
          <input id="drive-share-send-dm" type="checkbox" checked class="rounded border-slate-300" />
          <span>Also send directly to their DM chat</span>
        </label>
        <div class="flex items-center justify-end gap-2 mt-4">
          <button type="button" id="drive-share-cancel" class="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">Cancel</button>
          <button type="button" id="drive-share-submit" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Send File</button>
        </div>
      </div>
    `);
    document.getElementById('drive-share-close')?.addEventListener('click', () => (onDone ? onDone() : closeModal()));
    document.getElementById('drive-share-cancel')?.addEventListener('click', () => (onDone ? onDone() : closeModal()));
    document.getElementById('drive-share-submit')?.addEventListener('click', async () => {
      const checked = Array.from(document.querySelectorAll('input[name="drive-recipient"]:checked')).map(el => el.value);
      if (!checked.length) {
        if (showToast) showToast('Select at least one teammate.', 'warn');
        return;
      }
      const note = (document.getElementById('drive-share-note')?.value || '').trim();
      const sendToChat = Boolean(document.getElementById('drive-share-send-dm')?.checked);
      const btn = document.getElementById('drive-share-submit');
      if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
      try {
        await apiRequest(`/api/drive/files/${encodeURIComponent(file.id)}/share`, {
          method: 'POST',
          body: JSON.stringify({ recipientIds: checked, note, sendToChat })
        });
        if (showToast) showToast(`Sent "${file.name}" to ${checked.length} user${checked.length === 1 ? '' : 's'}.`);
        if (onDone) onDone();
        else closeModal();
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = 'Send File'; }
        if (showToast) showToast(err.message || 'Could not share file.', 'error');
      }
    });
  }

  async function openDriveModal(deps = {}, options = {}) {
    const { openModal, closeModal, apiRequest, showToast, copyText } = deps;
    const { pickMode = false, onPick = null, initialTab = 'mine' } = options;
    let activeTab = initialTab === 'shared' ? 'shared' : 'mine';
    let showLinkForm = false;
    let driveData = { files: [], sharedWithMe: [], storage: { usedBytes: 0, quotaBytes: 100 * 1024 * 1024, fileCount: 0, percent: 0 } };

    const reload = async () => {
      driveData = await apiRequest('/api/drive/files');
      renderModalBody();
      const profSum = document.getElementById('profile-drive-card');
      if (profSum) void loadProfileDriveSummary('profile-drive-card', deps);
    };

    const renderModalBody = () => {
      const st = driveData.storage || { usedBytes: 0, quotaBytes: 100 * 1024 * 1024, fileCount: 0, percent: 0 };
      const list = activeTab === 'shared' ? (driveData.sharedWithMe || []) : (driveData.files || []);
      openModal(`
        <div class="fiber-drive-modal bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-5 sm:p-6 max-h-[90vh] flex flex-col">
          <div class="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
            <div class="min-w-0">
              <h3 class="text-base font-bold text-slate-900">${pickMode ? 'Attach from My Drive' : 'My Drive & Personal Storage'}</h3>
              <p class="text-xs text-slate-500 mt-0.5">${formatBytes(st.usedBytes)} / ${formatBytes(st.quotaBytes)} used · Private per-profile storage</p>
            </div>
            <button type="button" id="drive-modal-close" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">×</button>
          </div>

          <div class="mt-3">
            <div class="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div class="h-full rounded-full bg-blue-600 transition-all" style="width:${Math.max(1, Math.min(100, st.percent || 0))}%"></div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 mt-3.5">
            <div class="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-semibold">
              <button type="button" data-drive-tab="mine" class="px-3 py-1 rounded-md ${activeTab === 'mine' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}">My Files (${(driveData.files || []).length})</button>
              <button type="button" data-drive-tab="shared" class="px-3 py-1 rounded-md ${activeTab === 'shared' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}">Shared With Me (${(driveData.sharedWithMe || []).length})</button>
            </div>
            <div class="flex items-center gap-2">
              <input type="file" id="drive-upload-input" class="hidden" />
              <button type="button" id="drive-add-link-toggle" class="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700">Add Drive Link</button>
              <button type="button" id="drive-upload-btn" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Upload File</button>
            </div>
          </div>

          ${showLinkForm ? `
            <form id="drive-link-form" class="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input name="name" maxlength="120" placeholder="Label (e.g. Permit Package PDF)" class="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white" required />
                <input name="url" type="url" maxlength="1500" placeholder="https://drive.google.com/..." class="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white" required />
              </div>
              <div class="flex items-center justify-end gap-2">
                <button type="button" id="drive-link-cancel" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600">Cancel</button>
                <button type="submit" class="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Save Link</button>
              </div>
            </form>
          ` : ''}

          <div id="drive-dropzone" class="mt-3 overflow-y-auto flex-1 space-y-2 pr-1 min-h-[180px]">
            ${list.length ? list.map(file => {
              const isExt = file.source === 'external_link';
              const sharedCount = (file.sharedUsers || []).length;
              return `
                <div class="fiber-drive-item">
                  <div class="flex items-center gap-3 min-w-0">
                    <span class="fiber-drive-item-icon">${isExt ? '🔗' : '📄'}</span>
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-slate-900 truncate" title="${escHtml(file.name)}">${escHtml(file.name)}</div>
                      <div class="text-[11px] text-slate-500 mt-0.5 truncate">
                        ${isExt ? escHtml(file.linkProvider || 'Drive Link') : formatBytes(file.size)}
                        · ${activeTab === 'shared' ? `From ${escHtml(file.ownerName || 'Teammate')}` : formatShortDate(file.createdAt)}
                        ${sharedCount > 0 && activeTab === 'mine' ? ` · Shared with ${sharedCount}` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    ${pickMode ? `<button type="button" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold" data-drive-pick="${escHtml(file.id)}">Attach</button>` : ''}
                    ${isExt
                      ? `<button type="button" class="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700" data-drive-open-link="${escHtml(file.externalUrl)}">Open</button>`
                      : `<button type="button" class="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700" data-drive-download="${escHtml(file.id)}" data-drive-name="${escHtml(file.name)}">Download</button>`
                    }
                    ${activeTab === 'mine' && !pickMode ? `
                      <button type="button" class="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-700" data-drive-share="${escHtml(file.id)}">Send</button>
                      <button type="button" class="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-600" data-drive-copy="${escHtml(file.id)}" title="Copy link">Link</button>
                      <button type="button" class="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold" data-drive-delete="${escHtml(file.id)}">Delete</button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('') : `
              <div class="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                <p class="text-sm font-semibold text-slate-700">${activeTab === 'shared' ? 'No files shared with you yet' : 'Your Drive is empty'}</p>
                <p class="text-xs text-slate-500 mt-1">${activeTab === 'shared' ? 'Files teammates send to you will appear here.' : 'Upload files (up to 10 MB each) or save a Google Drive / OneDrive link.'}</p>
              </div>
            `}
          </div>
        </div>
      `);

      document.getElementById('drive-modal-close')?.addEventListener('click', closeModal);
      document.querySelectorAll('[data-drive-tab]').forEach(btn => {
        btn.onclick = () => { activeTab = btn.dataset.driveTab; renderModalBody(); };
      });
      document.getElementById('drive-add-link-toggle')?.addEventListener('click', () => {
        showLinkForm = !showLinkForm;
        renderModalBody();
      });
      document.getElementById('drive-link-cancel')?.addEventListener('click', () => {
        showLinkForm = false;
        renderModalBody();
      });
      document.getElementById('drive-link-form')?.addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const name = String(fd.get('name') || '').trim();
        const url = String(fd.get('url') || '').trim();
        try {
          await apiRequest('/api/drive/files/link', { method: 'POST', body: JSON.stringify({ name, url }) });
          showLinkForm = false;
          if (showToast) showToast('Drive link saved to My Drive.');
          await reload();
        } catch (err) {
          if (showToast) showToast(err.message || 'Could not save link.', 'error');
        }
      });

      const uploadInput = document.getElementById('drive-upload-input');
      document.getElementById('drive-upload-btn')?.addEventListener('click', () => uploadInput?.click());
      const doUpload = async file => {
        if (!file) return;
        const btn = document.getElementById('drive-upload-btn');
        if (btn) { btn.disabled = true; btn.textContent = 'Uploading…'; }
        try {
          const dataBase64 = await readFileAsBase64(file);
          await apiRequest('/api/drive/files', {
            method: 'POST',
            body: JSON.stringify({ name: file.name, mimeType: file.type, dataBase64 })
          });
          if (showToast) showToast(`Uploaded "${file.name}" to My Drive.`);
          activeTab = 'mine';
          await reload();
        } catch (err) {
          if (btn) { btn.disabled = false; btn.textContent = 'Upload File'; }
          if (showToast) showToast(err.message || 'Upload failed.', 'error');
        }
      };
      if (uploadInput) {
        uploadInput.onchange = () => {
          const f = uploadInput.files && uploadInput.files[0];
          uploadInput.value = '';
          if (f) void doUpload(f);
        };
      }
      const dz = document.getElementById('drive-dropzone');
      if (dz) {
        dz.addEventListener('dragover', e => { e.preventDefault(); });
        dz.addEventListener('drop', e => {
          e.preventDefault();
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) void doUpload(f);
        });
      }

      document.querySelectorAll('[data-drive-pick]').forEach(btn => {
        btn.onclick = () => {
          const file = list.find(f => f.id === btn.dataset.drivePick);
          if (file && typeof onPick === 'function') {
            closeModal();
            onPick(file);
          }
        };
      });
      document.querySelectorAll('[data-drive-download]').forEach(btn => {
        btn.onclick = () => void downloadAuthenticatedFile(btn.dataset.driveDownload, btn.dataset.driveName, showToast);
      });
      document.querySelectorAll('[data-drive-open-link]').forEach(btn => {
        btn.onclick = () => {
          const url = btn.dataset.driveOpenLink;
          if (isSafeHttpsUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
        };
      });
      document.querySelectorAll('[data-drive-share]').forEach(btn => {
        btn.onclick = () => {
          const file = (driveData.files || []).find(f => f.id === btn.dataset.driveShare);
          if (file) openSendToUserModal(file, deps, () => void reload());
        };
      });
      document.querySelectorAll('[data-drive-copy]').forEach(btn => {
        btn.onclick = () => {
          const file = (driveData.files || []).find(f => f.id === btn.dataset.driveCopy);
          if (!file) return;
          const link = file.source === 'external_link'
            ? file.externalUrl
            : `${window.location.origin}${file.downloadUrl}`;
          if (copyText) copyText(link);
          else if (navigator.clipboard) navigator.clipboard.writeText(link).catch(() => {});
          if (showToast) showToast('Share link copied.');
        };
      });
      document.querySelectorAll('[data-drive-delete]').forEach(btn => {
        btn.onclick = async () => {
          const file = (driveData.files || []).find(f => f.id === btn.dataset.driveDelete);
          if (!file || !confirm(`Delete "${file.name}" from My Drive?`)) return;
          try {
            await apiRequest(`/api/drive/files/${encodeURIComponent(file.id)}`, { method: 'DELETE' });
            if (showToast) showToast(`Deleted "${file.name}".`);
            await reload();
          } catch (err) {
            if (showToast) showToast(err.message || 'Could not delete file.', 'error');
          }
        };
      });
    };

    try {
      await reload();
    } catch (err) {
      if (showToast) showToast(err.message || 'Could not load My Drive.', 'error');
    }
  }

  function renderChatAttachmentCardHtml(att) {
    if (!att || !att.name) return '';
    const isExt = att.source === 'external_link';
    const metaText = isExt ? (att.linkProvider || 'Drive Link') : formatBytes(att.size);
    const actionAttr = isExt
      ? `data-chat-file-open="${escHtml(att.url || '')}"`
      : `data-chat-file-dl="${escHtml(att.fileId || '')}" data-chat-file-name="${escHtml(att.name)}"`;
    return `
      <div class="fiber-chat-file-card">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="fiber-chat-file-icon"><i data-lucide="${fileIconName(att)}" class="w-4 h-4"></i></span>
          <div class="min-w-0">
            <div class="fiber-chat-file-name" title="${escHtml(att.name)}">${escHtml(att.name)}</div>
            <div class="fiber-chat-file-meta">${escHtml(metaText)}</div>
          </div>
        </div>
        <button type="button" class="fiber-chat-file-btn" ${actionAttr}>${isExt ? 'Open' : 'Download'}</button>
      </div>
    `;
  }

  function bindChatAttachmentCards(container, deps = {}) {
    if (!container) return;
    const { showToast } = deps;
    container.querySelectorAll('[data-chat-file-dl]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        void downloadAuthenticatedFile(btn.dataset.chatFileDl, btn.dataset.chatFileName, showToast);
      };
    });
    container.querySelectorAll('[data-chat-file-open]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const url = btn.dataset.chatFileOpen;
        if (isSafeHttpsUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
      };
    });
  }

  window.FiberOpsDrive = {
    formatBytes,
    readFileAsBase64,
    downloadAuthenticatedFile,
    loadProfileDriveSummary,
    openDriveModal,
    openSendToUserModal,
    renderChatAttachmentCardHtml,
    bindChatAttachmentCards
  };
})();
