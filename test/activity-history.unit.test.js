'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { same, mergeNewEntries } = require('../activity-history');

function entry(id, note = '') {
  return {
    id,
    timestamp: '2026-12-05T10:00:00.000Z',
    userName: 'Test User',
    userRole: 'User',
    action: 'Task Status Updated',
    projectNumber: 'PRJ-001',
    taskName: 'Sidewalk Line',
    oldStatus: 'In Progress',
    newStatus: 'Completed',
    filePath: '',
    note
  };
}

test('activity comparisons ignore JSON object key order (Neon JSONB compatibility)', () => {
  const original = entry('act-1', 'complete');
  const reordered = Object.fromEntries(Object.entries(original).reverse());
  assert.equal(same(original, reordered), true);
});

test('append-only merge preserves server history missing from a stale browser snapshot', () => {
  const oldA = entry('act-old-a');
  const oldB = entry('act-old-b');
  const next = entry('act-new');
  const merged = mergeNewEntries([oldA, oldB], [next]);
  assert.deepEqual(merged, [next, oldA, oldB]);
});

test('append-only merge does not duplicate existing IDs when the browser resubmits its full log', () => {
  const oldA = entry('act-old-a');
  const oldB = entry('act-old-b');
  const next = entry('act-new');
  const merged = mergeNewEntries([oldA, oldB], [next, oldA, oldB]);
  assert.deepEqual(merged, [next, oldA, oldB]);
});
