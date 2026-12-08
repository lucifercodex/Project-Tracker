'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { requiredTaskAuditActions } = require('../task-audit');

function task(overrides = {}) {
  return {
    status: 'Not Started',
    assignedTo: '',
    filePath: '',
    note: '',
    ...overrides
  };
}

const actorId = 'user-101';

test('first status update auto-claim requires the normal status audit, not manual assignment audit', () => {
  for (const status of ['In Progress', 'Have Doubt', 'QC Required', 'Need Query Raise']) {
    assert.deepEqual(
      requiredTaskAuditActions(task(), task({ status, assignedTo: actorId }), actorId),
      ['Task Status Updated'],
      `${status} should require Task Status Updated while auto-claim is recorded by the server`
    );
  }
});

test('first update to Completed requires Task Completed while auto-claim remains automatic', () => {
  assert.deepEqual(
    requiredTaskAuditActions(task(), task({ status: 'Completed', assignedTo: actorId }), actorId),
    ['Task Completed']
  );
});

test('manual assignment-only change requires Task Assigned', () => {
  assert.deepEqual(
    requiredTaskAuditActions(task(), task({ assignedTo: 'user-202' }), actorId),
    ['Task Assigned']
  );
});

test('status update and manual reassignment require both audit events', () => {
  assert.deepEqual(
    requiredTaskAuditActions(task({ assignedTo: 'user-202' }), task({ status: 'In Progress', assignedTo: 'user-303' }), actorId),
    ['Task Status Updated', 'Task Assigned']
  );
});

test('query resolution and completed-task reversion keep their specific audit action', () => {
  assert.deepEqual(
    requiredTaskAuditActions(task({ status: 'Need Query Raise', assignedTo: actorId }), task({ status: 'In Progress', assignedTo: actorId }), actorId),
    ['Query Resolved']
  );
  assert.deepEqual(
    requiredTaskAuditActions(task({ status: 'Completed', assignedTo: actorId }), task({ status: 'QC Required', assignedTo: actorId }), actorId),
    ['Task Reverted']
  );
});

test('file-path-only and note-only changes keep their expected audit actions', () => {
  assert.deepEqual(
    requiredTaskAuditActions(task({ assignedTo: actorId }), task({ assignedTo: actorId, filePath: '/deliverable/file.dwg' }), actorId),
    ['Task File Path Updated']
  );
  assert.deepEqual(
    requiredTaskAuditActions(task({ assignedTo: actorId }), task({ assignedTo: actorId, note: 'Please review' }), actorId),
    ['Task Status Updated']
  );
});


test('bulk priority and archive changes require dedicated management audit actions', () => {
  assert.deepEqual(
    requiredTaskAuditActions(task({ assignedTo: actorId, priority: 'Normal' }), task({ assignedTo: actorId, priority: 'High' }), actorId),
    ['Task Priority Updated']
  );
  assert.deepEqual(
    requiredTaskAuditActions(task({ assignedTo: actorId }), task({ assignedTo: actorId, archivedAt: '2026-12-08T00:00:00.000Z' }), actorId),
    ['Task Archived']
  );
  assert.deepEqual(
    requiredTaskAuditActions(task({ assignedTo: actorId, archivedAt: '2026-12-08T00:00:00.000Z' }), task({ assignedTo: actorId, archivedAt: null }), actorId),
    ['Task Restored']
  );
});
