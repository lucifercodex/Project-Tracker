'use strict';

/* Lightweight global acknowledgement for actions and requests on every page. */
(function (window, document) {
  const MIN_VISIBLE_MS = 620;
  const USER_ACTION_WINDOW_MS = 10000;
  let indicator = null;
  let labelNode = null;
  let activeRequests = 0;
  let lastInteractionAt = 0;
  let visibleUntil = 0;
  let hideTimer = null;

  function ensureIndicator() {
    if (indicator && indicator.isConnected) return;
    indicator = document.createElement('div');
    indicator.id = 'fiber-processing-indicator';
    indicator.className = 'fiber-processing-indicator';
    indicator.setAttribute('role', 'status');
    indicator.setAttribute('aria-live', 'polite');
    indicator.setAttribute('aria-atomic', 'true');
    indicator.setAttribute('aria-hidden', 'true');
    indicator.innerHTML = '<span class="fiber-processing-spinner" aria-hidden="true"></span><span class="fiber-processing-label">Working on it…</span>';
    labelNode = indicator.querySelector('.fiber-processing-label');
    document.body.appendChild(indicator);
  }

  function setLabel(label) {
    ensureIndicator();
    if (labelNode) labelNode.textContent = label || (activeRequests > 0 ? 'Processing…' : 'Working on it…');
  }

  function show(label) {
    ensureIndicator();
    if (hideTimer) {
      window.clearTimeout(hideTimer);
      hideTimer = null;
    }
    visibleUntil = Math.max(visibleUntil, Date.now() + MIN_VISIBLE_MS);
    setLabel(label || (activeRequests > 0 ? 'Processing…' : 'Working on it…'));
    indicator.classList.add('is-visible');
    indicator.setAttribute('aria-hidden', 'false');
  }

  function scheduleHide() {
    if (hideTimer) window.clearTimeout(hideTimer);
    const delay = Math.max(80, visibleUntil - Date.now());
    hideTimer = window.setTimeout(() => {
      hideTimer = null;
      if (activeRequests > 0) return;
      if (Date.now() < visibleUntil) return scheduleHide();
      if (indicator) {
        indicator.classList.remove('is-visible');
        indicator.setAttribute('aria-hidden', 'true');
      }
    }, delay);
  }

  function acknowledge(label) {
    lastInteractionAt = Date.now();
    show(label || (activeRequests > 0 ? 'Processing…' : 'Working on it…'));
    if (activeRequests === 0) scheduleHide();
  }

  function begin(label) {
    activeRequests += 1;
    show(label || 'Processing…');
    let finished = false;
    return function finish() {
      if (finished) return;
      finished = true;
      activeRequests = Math.max(0, activeRequests - 1);
      if (activeRequests > 0) {
        setLabel('Processing…');
      } else {
        visibleUntil = Math.max(visibleUntil, Date.now() + 260);
        scheduleHide();
      }
    };
  }

  function isUserActionTarget(target) {
    if (!(target instanceof Element)) return null;
    if (target.closest('[data-processing="ignore"], [aria-disabled="true"], :disabled')) return null;
    return target.closest('button, a[href], [role="button"], [data-tab], [data-action], [data-open-job], [data-open-task], [data-guideline-open], summary');
  }

  document.addEventListener('click', event => {
    const action = isUserActionTarget(event.target);
    if (action) acknowledge();
  }, true);

  document.addEventListener('keydown', event => {
    if (event.repeat) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const isGlobalSearchShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (isGlobalSearchShortcut) { acknowledge('Opening search…'); return; }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const interactive = isUserActionTarget(target) || target.matches('th.fiber-sortable-header[tabindex]');
    const submitsForm = event.key === 'Enter' && target.closest('form') && target.matches('input:not([type="button"]):not([type="checkbox"]):not([type="radio"]), select');
    if (interactive || submitsForm) acknowledge();
  }, true);

  document.addEventListener('submit', () => acknowledge('Processing your request…'), true);
  document.addEventListener('change', event => {
    const target = event.target;
    if (target instanceof Element && target.matches('select, input[type="checkbox"], input[type="radio"]')) acknowledge();
  }, true);

  /* Track API traffic only when it follows a user action (or another active request),
     avoiding noise from boot-time configuration and background connectivity checks. */
  if (typeof window.fetch === 'function') {
    const nativeFetch = window.fetch.bind(window);
    const trackedFetch = function (input, init) {
      let requestUrl = '';
      try { requestUrl = typeof input === 'string' ? input : (input && input.url) || ''; } catch (_) { /* Ignore unusual Request objects. */ }
      const isApiRequest = /(?:^|\/)api\//.test(requestUrl);
      const recentUserAction = lastInteractionAt > 0 && Date.now() - lastInteractionAt <= USER_ACTION_WINDOW_MS;
      if (!isApiRequest || (!recentUserAction && activeRequests === 0)) return nativeFetch(input, init);

      const finish = begin('Processing…');
      let request;
      try { request = nativeFetch(input, init); }
      catch (error) { finish(); throw error; }
      return Promise.resolve(request).finally(finish);
    };
    try {
      const descriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
      if (!descriptor || descriptor.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: trackedFetch,
          writable: true,
          configurable: true,
          enumerable: descriptor ? descriptor.enumerable : true
        });
      } else if (descriptor.writable || descriptor.set) {
        window.fetch = trackedFetch;
      }
    } catch (_) {
      /* Host environment locks window.fetch as read-only; keep native fetch intact. */
    }
  }

  window.FiberProcessing = Object.freeze({ acknowledge, begin });
})(window, document);
