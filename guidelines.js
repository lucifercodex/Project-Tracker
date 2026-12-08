
'use strict';

const GUIDELINE_TEXT_FIELDS = [
  'authority', 'market', 'state', 'template',
  'countyGis', 'utility', 'plats',
  'otherWebsite1', 'otherWebsite2', 'otherPlatLinks',
  'jurisdiction', 'engineer', 'phone', 'coArea',
  'exch', 'taxDistrict', 'county', 'scale',
  'requirements', 'updationDate'
];

function cleanGuideline(input, partial = false) {
  const value = {};

  for (const key of GUIDELINE_TEXT_FIELDS) {
    if (!Object.hasOwn(input || {}, key)) {
      if (!partial) value[key] = '';
      continue;
    }

    const raw = input[key];
    const maxLength = key === 'requirements'
      ? 12000
      : key === 'otherPlatLinks' ? 10000 : 500;

    if (typeof raw !== 'string' || raw.length > maxLength) {
      throw new Error(`Invalid ${key} field.`);
    }

    value[key] = raw.trim();
  }

  if (value.authority && !['Village', 'City'].includes(value.authority)) {
    throw new Error('Authority must be Village or City.');
  }

  if (value.updationDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value.updationDate)) {
      throw new Error('Updation Date must be a valid date.');
    }

    const [year, month, day] = value.updationDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new Error('Updation Date must be a real calendar date.');
    }
  }

  const urlFields = [
    ['countyGis', 'County GIS Website'],
    ['utility', 'Utility Website'],
    ['plats', 'Plats Download Website'],
    ['otherWebsite1', 'Other Website 1'],
    ['otherWebsite2', 'Other Website 2'],
    ['jurisdiction', 'Jurisdiction Verification Website']
  ];

  for (const [key, label] of urlFields) {
    if (value[key]) {
      let url;

      try {
        url = new URL(value[key]);
      } catch (_) {
        throw new Error(`Enter a valid URL for ${label}.`);
      }

      if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error(`Only HTTP/HTTPS links are allowed for ${label}.`);
      }

      value[key] = url.href;
    }
  }

  // Preserve and validate older multiline Other Plat Links records.
  if (value.otherPlatLinks) {
    const links = value.otherPlatLinks
      .split(/\r?\n/)
      .map(link => link.trim())
      .filter(Boolean);

    const normalizedLinks = links.map((link, index) => {
      if (link.length > 500) {
        throw new Error(`Other Plat Link ${index + 1} is too long.`);
      }

      let url;

      try {
        url = new URL(link);
      } catch (_) {
        throw new Error(`Enter a valid URL for Other Plat Link ${index + 1}.`);
      }

      if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error(`Only HTTP/HTTPS links are allowed for Other Plat Link ${index + 1}.`);
      }

      return url.href;
    });

    value.otherPlatLinks = normalizedLinks.join('\n');
  }

  if (value.requirements) {
    value.requirements = value.requirements
      .replace(/<(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/<(?!\/?(?:p|br|strong|b|em|i|u|h[1-4]|ul|ol|li|blockquote)\b)[^>]*>/gi, '')
      .replace(/<(p|br|strong|b|em|i|u|h[1-4]|ul|ol|li|blockquote)\b[^>]*>/gi, '<$1>');
  }

  return value;
}

module.exports = { cleanGuideline, GUIDELINE_TEXT_FIELDS };
