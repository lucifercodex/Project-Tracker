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
  // =========================================================================
  // OAUTH POPUP FLOW (LinkedIn & Google)
  // =========================================================================
  const PROVIDER_META = {
    linkedin: {
      id: 'linkedin',
      label: 'LinkedIn',
      svg: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#0A66C2" d="M19 3A2 2 0 0 1 21 5v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>'
    },
    google: {
      id: 'google',
      label: 'Google',
      svg: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M21.8 12.23c0-.71-.06-1.4-.18-2.05H12v3.88h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.47z"/><path fill="#34A853" d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.3 13.74a6 6 0 0 1 0-3.48V7.62H2.89a10 10 0 0 0 0 8.76l3.41-2.64z"/><path fill="#EA4335" d="M12 6.06c1.5 0 2.84.51 3.9 1.52l2.92-2.92C17.05 2.99 14.74 2 12 2a10 10 0 0 0-9.11 5.62L6.3 10.26C7.1 7.85 9.35 6.06 12 6.06z"/></svg>'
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
    const qrBtn = mode === 'login'
      ? `
          <button id="login-qr-btn" type="button" class="fiber-oauth-btn" title="Scan QR / Microsoft Auth" aria-label="Scan QR / Microsoft Auth">
            <i data-lucide="qr-code" class="w-5 h-5" aria-hidden="true"></i>
          </button>
        `
      : '';
    return `
      <div class="fiber-oauth-divider"><span>or ${mode === 'signup' ? 'join quickly' : 'continue'} with</span></div>
      <div class="fiber-oauth-row" role="group" aria-label="Alternative sign-in options">
        ${qrBtn}
        ${['linkedin', 'google'].map(id => {
          const p = PROVIDER_META[id];
          const label = `${labelPrefix} ${p.label}`;
          return `
            <button type="button" class="fiber-oauth-btn" data-oauth-provider="${id}" data-oauth-mode="${escHtml(mode)}" title="${escHtml(label)}" aria-label="${escHtml(label)}">
              ${p.svg}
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
          if (isReady) visibleCount += 1;
        });
        const hasQrBtn = Boolean(row.querySelector('#login-qr-btn'));
        if (visibleCount === 0 && !hasQrBtn) {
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

})();
