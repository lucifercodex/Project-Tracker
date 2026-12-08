'use strict';

const QUERY_STATUSES = new Set(['Have Doubt', 'Need Query Raise']);

/**
 * Calculate the client audit actions required for a task update.
 *
 * A first status change on an unassigned task automatically claims the task for
 * the actor. That ownership side-effect is recorded by the server as
 * `Task Auto-Assigned`; it must not replace the normal status audit action.
 * Manual assignment changes remain separately auditable as `Task Assigned`.
 */
function requiredTaskAuditActions(previous, next, actorId) {
  const actions = [];
  const oldAssignee = previous.assignedTo || '';
  const newAssignee = next.assignedTo || '';
  const statusChanged = previous.status !== next.status;
  const assignmentChanged = oldAssignee !== newAssignee;
  const automaticSelfClaim = !oldAssignee && statusChanged && newAssignee === actorId;

  if (statusChanged) {
    if (previous.status === 'Completed' && next.status !== 'Completed') {
      actions.push('Task Reverted');
    } else if (QUERY_STATUSES.has(previous.status) && !QUERY_STATUSES.has(next.status)) {
      actions.push('Query Resolved');
    } else if (next.status === 'Completed' && previous.status !== 'Completed') {
      actions.push('Task Completed');
    } else {
      actions.push('Task Status Updated');
    }
  }

  // Only a manual assignment change needs a client Task Assigned audit event.
  // A first-status self-claim is recorded by the server as Task Auto-Assigned.
  if (assignmentChanged && !automaticSelfClaim) {
    actions.push('Task Assigned');
  }

  if ((previous.priority || 'Normal') !== (next.priority || 'Normal')) {
    actions.push('Task Priority Updated');
  }
  if ((previous.dueDate || '') !== (next.dueDate || '') || JSON.stringify(previous.dependsOn || []) !== JSON.stringify(next.dependsOn || [])) {
    actions.push('Task Planning Updated');
  }
  if (!(previous.archivedAt || null) && (next.archivedAt || null)) {
    actions.push('Task Archived');
  } else if ((previous.archivedAt || null) && !(next.archivedAt || null)) {
    actions.push('Task Restored');
  }

  // File-path-only edits have their own audit action. A path supplied as part
  // of a status/completion change is covered by that status event.
  if (!statusChanged && previous.filePath !== next.filePath && previous.note === next.note) {
    actions.push('Task File Path Updated');
  }

  // Clearing an existing note is a distinct, append-only audit event. The
  // old note content is stored in that event so the current task can be cleared
  // without erasing the historical record.
  if (!statusChanged && previous.note && !next.note) {
    actions.push('Task Note Cleared');
  } else if (!actions.length && previous.note !== next.note) {
    // Preserve the existing audit convention for adding/replacing a note.
    actions.push('Task Status Updated');
  }

  return actions;
}

module.exports = { requiredTaskAuditActions };
