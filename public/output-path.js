(function (root) {
  'use strict';

  function encodeSegments(value) {
    return String(value || '').split('/').map((part, index) => {
      if (index === 0 && /^[A-Za-z]:$/.test(part)) return part;
      return encodeURIComponent(part);
    }).join('/');
  }

  function toOpenUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';

    if (/^https?:\/\//i.test(raw)) {
      try {
        const url = new URL(raw);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
        return url.href;
      } catch (_) { return ''; }
    }

    if (/^file:\/\//i.test(raw)) {
      try {
        const url = new URL(raw);
        return url.protocol === 'file:' ? url.href : '';
      } catch (_) { return ''; }
    }

    // UNC path: \\server\share\folder
    if (/^\\\\/.test(raw)) {
      const parts = raw.slice(2).replace(/\\/g, '/').split('/').filter(Boolean);
      if (parts.length < 2) return '';
      const host = parts.shift();
      if (!/^[A-Za-z0-9._-]+$/.test(host)) return '';
      return `file://${host}/${parts.map(encodeURIComponent).join('/')}`;
    }

    // Windows drive path: Z:\folder\sub folder
    if (/^[A-Za-z]:[\\/]/.test(raw)) {
      const drive = raw.slice(0, 2).toUpperCase();
      const rest = raw.slice(3).replace(/\\/g, '/');
      return `file:///${drive}/${encodeSegments(rest)}`;
    }

    // Absolute POSIX path.
    if (raw.startsWith('/') && !raw.startsWith('//')) return `file://${encodeSegments(raw)}`;
    return '';
  }

  const api = Object.freeze({ toOpenUrl });
  root.FiberOpsOutputPath = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
