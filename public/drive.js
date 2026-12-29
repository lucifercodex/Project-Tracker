(function () {
  'use strict';

  const LINKEDIN_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="#0A66C2"><path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M18.5 18.5V13.2A3.26 3.26 0 0 0 15.24 9.94C14.39 9.94 13.4 10.46 12.92 11.24V10.13H10.13V18.5H12.92V13.57C12.92 12.8 13.54 12.17 14.31 12.17A1.4 1.4 0 0 1 15.71 13.57V18.5H18.5M6.88 8.56A1.68 1.68 0 0 0 8.56 6.88C8.56 5.95 7.81 5.19 6.88 5.19A1.69 1.69 0 0 0 5.19 6.88C5.19 7.81 5.95 8.56 6.88 8.56M8.27 18.5V10.13H5.5V18.5H8.27Z"/></svg>`;

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  let activePopup = null;
  let popupPollTimer = null;
  let activeMessageHandler = null;

  function cleanupPopupWatcher() {
    if (popupPollTimer !== null) {
      window.clearInterval(popupPollTimer);
      popupPollTimer = null;
    }
    if (activeMessageHandler) {
      window.removeEventListener('message', activeMessageHandler);
      activeMessageHandler = null;
    }
    activePopup = null;
  }

  const QR_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M20 17v4h-4M14 20h.01"/></svg>`;

  function renderButtonsMarkup(mode) {
    const label = mode === 'signup' ? 'Join with LinkedIn' : 'Continue with LinkedIn';
    const divider = mode === 'signup' ? 'Or apply with' : 'Or continue with';
    const qrButton = mode === 'login'
      ? `<button type="button" id="login-qr-btn" class="fiber-oauth-btn" title="Sign in with QR / Authenticator" aria-label="Sign in with QR / Authenticator">${QR_ICON}</button>`
      : '';
    return `
      <div class="fiber-oauth-divider"><span>${esc(divider)}</span></div>
      <div class="fiber-oauth-row">
        ${qrButton}
        <button type="button" class="fiber-oauth-btn" data-oauth-provider="linkedin" data-oauth-mode="${esc(mode)}" title="${esc(label)}" aria-label="${esc(label)}">
          ${LINKEDIN_ICON}
        </button>
      </div>
      <div class="fiber-oauth-status hidden" data-oauth-status role="status" aria-live="polite"></div>`;
  }

  function setStatus(container, message, isError) {
    const el = container ? container.querySelector('[data-oauth-status]') : null;
    if (!el) return;
    if (!message) {
      el.textContent = '';
      el.classList.add('hidden');
      el.classList.remove('is-error');
      return;
    }
    el.textContent = message;
    el.classList.remove('hidden');
    el.classList.toggle('is-error', Boolean(isError));
  }

  function setStatusWithCopy(container, message, copyUrl) {
    const el = container ? container.querySelector('[data-oauth-status]') : null;
    if (!el) return;
    el.textContent = '';
    el.classList.remove('hidden', 'is-error');
    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    el.appendChild(textSpan);
    if (copyUrl) {
      const codeEl = document.createElement('div');
      codeEl.className = 'mt-1 flex flex-wrap items-center gap-1.5 justify-center';
      const uriSpan = document.createElement('span');
      uriSpan.className = 'font-mono text-[10.5px] select-all break-all opacity-90';
      uriSpan.textContent = copyUrl;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'px-2 py-0.5 rounded border border-current text-[10px] font-semibold opacity-85 hover:opacity-100 cursor-pointer';
      copyBtn.textContent = 'Copy URL';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(copyUrl);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy URL'; }, 1800);
        } catch (_) {
          copyBtn.textContent = 'Select & copy';
        }
      });
      codeEl.appendChild(uriSpan);
      codeEl.appendChild(copyBtn);
      el.appendChild(codeEl);
    }
  }

  async function launchLinkedInPopup({ mode, projectId, container, button, showToast, onResult, onClosedCheck }) {
    cleanupPopupWatcher();
    if (button) button.disabled = true;
    setStatus(container, 'Opening LinkedIn sign-in…', false);

    try {
      const qs = new URLSearchParams({ mode: mode || 'login', clientOrigin: window.location.origin });
      if (projectId) qs.set('projectId', projectId);
      const resp = await fetch(`/api/auth/oauth/linkedin/url?${qs.toString()}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' }
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.url) {
        throw new Error(data.error || 'LinkedIn sign-in is not available right now.');
      }

      const sentRedirectUri = typeof data.redirectUri === 'string' ? data.redirectUri : '';
      if (sentRedirectUri) {
        setStatusWithCopy(container, 'Opening LinkedIn… If LinkedIn reports a redirect_uri mismatch, register this exact URL:', sentRedirectUri);
      }

      const width = 600;
      const height = 700;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        data.url,
        'fiberops_linkedin_oauth',
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
      );
      if (!popup) {
        throw new Error('Popup blocked. Please allow popups for this site and try LinkedIn again.');
      }

      activePopup = popup;
      let settled = false;

      const handleMessage = event => {
        if (event.origin !== window.location.origin) return;
        if (activePopup && event.source !== activePopup) return;
        const payload = event.data;
        if (!payload || (payload.type !== 'OAUTH_AUTH_SUCCESS' && payload.type !== 'OAUTH_AUTH_ERROR')) return;
        settled = true;
        cleanupPopupWatcher();
        if (button) button.disabled = false;

        if (payload.type === 'OAUTH_AUTH_ERROR') {
          const msg = payload.error || 'LinkedIn authentication failed.';
          setStatus(container, msg, true);
          if (showToast) showToast(msg, 'error');
          return;
        }

        if (payload.status === 'pending_approval') {
          const msg = payload.message || `Application created via LinkedIn${payload.employeeId ? ` (${payload.employeeId})` : ''}. An Admin must approve your account before signing in.`;
          setStatus(container, msg, false);
          if (showToast) showToast(msg, 'success');
          if (typeof onResult === 'function') onResult(payload);
          return;
        }

        if (payload.status === 'linked') {
          setStatus(container, 'LinkedIn account connected.', false);
          if (showToast) showToast('LinkedIn account connected.', 'success');
          if (typeof onResult === 'function') onResult(payload);
          return;
        }

        setStatus(container, 'LinkedIn sign-in verified. Loading workspace…', false);
        if (typeof onResult === 'function') onResult(payload);
      };

      activeMessageHandler = handleMessage;
      window.addEventListener('message', handleMessage);

      popupPollTimer = window.setInterval(async () => {
        if (!popup.closed) return;
        cleanupPopupWatcher();
        if (button) button.disabled = false;
        if (settled) return;
        if (sentRedirectUri) {
          setStatusWithCopy(container, 'Sign-in window closed. If LinkedIn showed a redirect_uri error, add this exact URL:', sentRedirectUri);
        } else {
          setStatus(container, '', false);
        }
        if (typeof onClosedCheck === 'function') {
          try { await onClosedCheck(); } catch (_) {}
        }
      }, 500);
    } catch (err) {
      cleanupPopupWatcher();
      if (button) button.disabled = false;
      const msg = err && err.message ? err.message : 'Unable to start LinkedIn sign-in.';
      setStatus(container, msg, true);
      if (showToast) showToast(msg, 'error');
    }
  }

  function bindButtons(root, options = {}) {
    if (!root) return;
    const { showToast, onResult } = options;
    root.querySelectorAll('[data-oauth-provider="linkedin"]').forEach(btn => {
      if (btn.dataset.oauthBound === '1') return;
      btn.dataset.oauthBound = '1';
      btn.addEventListener('click', () => {
        const mode = btn.dataset.oauthMode || 'login';
        const projectSelect = document.getElementById('fiber-login-project') || document.getElementById('modal-login-project');
        const projectId = projectSelect ? String(projectSelect.value || '').trim() : '';
        launchLinkedInPopup({
          mode,
          projectId,
          container: btn.closest('.fiber-orbis-pane, .fiber-signup-card, form, section') || root,
          button: btn,
          showToast,
          onResult,
          onClosedCheck: async () => {
            if (typeof onResult !== 'function') return;
            const resp = await fetch('/api/auth/session', { credentials: 'include' });
            if (!resp.ok) return;
            const session = await resp.json().catch(() => null);
            if (session && session.authenticated) {
              onResult({ type: 'OAUTH_AUTH_SUCCESS', status: 'signed_in', provider: 'linkedin' });
            }
          }
        });
      });
    });
  }

  async function loadProfileConnectedAccounts(containerId, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const { apiRequest, showToast, onChanged } = options;

    try {
      const data = await apiRequest(`/api/profile/oauth-identities?clientOrigin=${encodeURIComponent(window.location.origin)}`);
      const identities = Array.isArray(data && data.identities) ? data.identities : [];
      const providers = Array.isArray(data && data.providers) ? data.providers : [];
      const liProvider = providers.find(p => p && p.id === 'linkedin') || { id: 'linkedin', label: 'LinkedIn', configured: false, redirectUri: '' };
      const liIdent = identities.find(item => item && item.provider === 'linkedin') || null;
      const fallbackCallbackUrl = `${window.location.origin}/auth/callback/linkedin`;
      const callbackUrl = liProvider.redirectUri || fallbackCallbackUrl;
      let originMismatch = false;
      try {
        originMismatch = Boolean(liProvider.redirectUri && new URL(liProvider.redirectUri).origin !== window.location.origin);
      } catch (_) {
        originMismatch = false;
      }

      container.innerHTML = `
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-bold text-slate-900">Connected Accounts</h3>
            <p class="text-xs text-slate-500 mt-1">Link your LinkedIn account for faster sign-in.</p>
          </div>
          <span class="px-2 py-0.5 rounded-md text-[10px] font-bold ${liIdent ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}">${liIdent ? 'LINKED' : 'NOT LINKED'}</span>
        </div>
        <div class="fiber-oauth-card mt-4 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="fiber-oauth-card-icon">${LINKEDIN_ICON}</span>
            <div class="min-w-0">
              <p class="text-sm font-bold text-slate-900">LinkedIn</p>
              ${liIdent
                ? `<p class="text-xs text-slate-600 truncate">${esc(liIdent.displayName || liIdent.email || 'Connected')}</p><p class="text-[11px] font-mono text-slate-400 truncate">ID: ${esc(liIdent.providerUserId)}</p>`
                : `<p class="text-xs text-slate-500">${liProvider.configured ? 'Not connected yet.' : 'Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Secrets to enable.'}</p>`}
            </div>
          </div>
          <div class="flex items-center gap-2" id="profile-linkedin-actions">
            ${liIdent
              ? `<button type="button" id="profile-linkedin-disconnect" class="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold">Disconnect</button>`
              : `<button type="button" id="profile-linkedin-connect" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50" ${liProvider.configured ? '' : 'disabled'}>Connect LinkedIn</button>`}
          </div>
        </div>
        <p class="text-[11px] text-slate-400 mt-2 break-all">Redirect URL: <span class="font-mono select-all">${esc(callbackUrl)}</span></p>
        ${originMismatch ? `<p class="text-[11px] text-amber-600 mt-1 break-all">Current site origin (<span class="font-mono">${esc(window.location.origin)}</span>) differs from the server Redirect URL above. Match <span class="font-mono">APP_URL</span> / <span class="font-mono">PUBLIC_APP_URL</span> and your LinkedIn app settings for live login to succeed.</p>` : ''}
        <div class="fiber-oauth-status hidden" data-oauth-status role="status" aria-live="polite"></div>`;

      const connectBtn = document.getElementById('profile-linkedin-connect');
      if (connectBtn) {
        connectBtn.addEventListener('click', () => {
          launchLinkedInPopup({
            mode: 'link',
            container,
            button: connectBtn,
            showToast,
            onResult: async () => {
              await loadProfileConnectedAccounts(containerId, options);
              if (typeof onChanged === 'function') onChanged();
            },
            onClosedCheck: async () => {
              try {
                const check = await apiRequest(`/api/profile/oauth-identities?clientOrigin=${encodeURIComponent(window.location.origin)}`);
                const checkIdentities = Array.isArray(check && check.identities) ? check.identities : [];
                const nowLinked = checkIdentities.some(item => item && item.provider === 'linkedin');
                if (nowLinked) {
                  await loadProfileConnectedAccounts(containerId, options);
                  if (typeof onChanged === 'function') onChanged();
                }
              } catch (_) {}
            }
          });
        });
      }

      const disconnectBtn = document.getElementById('profile-linkedin-disconnect');
      if (disconnectBtn) {
        disconnectBtn.addEventListener('click', () => {
          const actionsWrap = document.getElementById('profile-linkedin-actions');
          if (!actionsWrap) return;
          actionsWrap.innerHTML = `
            <span class="text-[11px] font-semibold text-rose-700">Disconnect LinkedIn?</span>
            <button type="button" id="profile-linkedin-disconnect-confirm" class="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Yes</button>
            <button type="button" id="profile-linkedin-disconnect-cancel" class="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold">Cancel</button>`;
          document.getElementById('profile-linkedin-disconnect-cancel')?.addEventListener('click', () => {
            void loadProfileConnectedAccounts(containerId, options);
          });
          document.getElementById('profile-linkedin-disconnect-confirm')?.addEventListener('click', async () => {
            const confirmBtn = document.getElementById('profile-linkedin-disconnect-confirm');
            if (confirmBtn) confirmBtn.disabled = true;
            try {
              const res = await apiRequest('/api/profile/oauth-identities/linkedin', { method: 'DELETE' });
              if (showToast) showToast('LinkedIn account disconnected.', 'success');
              if (typeof onChanged === 'function') {
                await onChanged(res);
              } else {
                await loadProfileConnectedAccounts(containerId, options);
              }
            } catch (err) {
              if (confirmBtn) confirmBtn.disabled = false;
              if (showToast) showToast(err.message || 'Could not disconnect LinkedIn.', 'error');
            }
          });
        });
      }
    } catch (err) {
      container.innerHTML = `
        <h3 class="font-bold text-slate-900">Connected Accounts</h3>
        <p class="text-xs text-rose-600 mt-1">${esc(err.message || 'Could not load LinkedIn connection.')}</p>`;
    }
  }

  window.FiberOpsOAuth = {
    renderButtonsMarkup,
    bindButtons,
    loadProfileConnectedAccounts
  };
})();
