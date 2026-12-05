'use strict';

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}

// Compare JSON values independent of object insertion order. PostgreSQL JSONB
// canonicalizes object keys, so a plain JSON.stringify comparison is unstable.
function same(a, b) {
  return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
}

// Keep the server's append-only history authoritative. The browser may submit a
// partial/stale copy after missing a realtime event; only unseen IDs are added.
// Validation of duplicate IDs and changed existing entries happens server-side
// before this merge is called.
function mergeNewEntries(existingEntries, submittedEntries) {
  const knownIds = new Set(existingEntries.map(entry => entry.id));
  const additions = submittedEntries.filter(entry => !knownIds.has(entry.id));
  return [...additions, ...existingEntries];
}

module.exports = { same, mergeNewEntries };
