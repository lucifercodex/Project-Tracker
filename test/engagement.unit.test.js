'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  KUDOS_TAGS,
  WORKLOAD_STATUSES,
  IDEA_STATUSES,
  emptyTeamEngagement,
  normalizeTeamEngagement,
  canManageEngagementItem,
  validateEngagementBackup,
  buildEngagementSummary,
  awardCompanionXp
} = require('../engagement');

test('normalizeTeamEngagement sanitizes malformed records and strips invalid entries', () => {
  const normalized = normalizeTeamEngagement({
    kudos: [
      { id: 'k1', fromUserId: 'u1', fromName: 'Ada', toUserId: 'u2', toName: 'Raj', tag: 'InvalidTag', note: '  Nice work\nfast! ' },
      { id: '', fromUserId: 'u1', toUserId: 'u2' }
    ],
    checkins: [
      { userId: 'u1', userName: 'Ada', date: '2026-12-24', status: 'swamped', note: 'Heavy queue' },
      { userId: 'u1', date: 'not-a-date', status: 'clear' }
    ],
    polls: [
      { id: 'p1', question: 'Lunch?', options: [{ id: 'o1', label: 'A', voterIds: ['u1', 'u1'] }, { id: 'o2', label: 'B', voterIds: [] }] },
      { id: 'p2', question: 'Too few options', options: [{ id: 'o1', label: 'Only one' }] }
    ],
    ideas: [
      { id: 'i1', title: 'Shortcut key', status: 'shipped', upvoterIds: ['u1', 'u1', 'u2'] }
    ]
  });

  assert.equal(normalized.kudos.length, 1);
  assert.equal(normalized.kudos[0].tag, KUDOS_TAGS[0]);
  assert.equal(normalized.kudos[0].note, 'Nice work fast!');
  assert.equal(normalized.checkins.length, 1);
  assert.equal(normalized.checkins[0].status, 'swamped');
  assert.equal(normalized.polls.length, 1);
  assert.deepEqual(normalized.polls[0].options[0].voterIds, ['u1']);
  assert.equal(normalized.ideas.length, 1);
  assert.deepEqual(normalized.ideas[0].upvoterIds, ['u1', 'u2']);
  assert.deepEqual(WORKLOAD_STATUSES, ['clear', 'steady', 'swamped']);
  assert.deepEqual(IDEA_STATUSES, ['new', 'reviewing', 'planned', 'shipped']);
});

test('canManageEngagementItem enforces owner or Admin/Moderator access', () => {
  assert.equal(canManageEngagementItem({ id: 'u1', role: 'User' }, 'u1'), true);
  assert.equal(canManageEngagementItem({ id: 'u1', role: 'User' }, 'u2'), false);
  assert.equal(canManageEngagementItem({ id: 'u3', role: 'Moderator' }, 'u2'), true);
  assert.equal(canManageEngagementItem({ id: 'u4', role: 'Admin' }, 'u2'), true);
  assert.equal(canManageEngagementItem(null, 'u2'), false);
});

test('buildEngagementSummary computes collective milestones, outToday without private notes, and micro-tips', () => {
  const now = new Date('2026-12-24T10:00:00.000Z');
  const today = '2026-12-24';
  const db = {
    users: [
      { id: 'u1', name: 'Ada', enabled: true },
      { id: 'u2', name: 'Raj', enabled: true }
    ],
    jobs: [
      { id: 'j1', status: 'Delivered', deliveredAt: '2026-12-23T08:00:00.000Z', tasks: [] },
      { id: 'j2', status: 'Production In Progress', dueDate: today, tasks: [{ status: 'Have Doubt' }] }
    ],
    leaveRecords: [
      { userId: 'u2', userName: 'Raj', date: today, type: 'WFH', note: 'Private medical detail' }
    ],
    activityLogs: [
      { action: 'OTP Miss', timestamp: '2026-12-21T08:00:00.000Z', note: 'Missed target' }
    ],
    guidelines: [{ title: 'Double check hub ID before QC.' }],
    teamEngagement: {
      ...emptyTeamEngagement(),
      kudos: [{ id: 'k1', fromUserId: 'u1', fromName: 'Ada', toUserId: 'u2', toName: 'Raj', tag: 'Unblocker', note: 'Great help', createdAt: now.toISOString() }],
      ideas: [{ id: 'i1', title: 'Fast filter', status: 'shipped', authorId: 'u1', authorName: 'Ada', upvoterIds: ['u1'], createdAt: now.toISOString(), updatedAt: now.toISOString() }],
      checkins: [{ id: 'c1', userId: 'u1', userName: 'Ada', date: today, status: 'clear', note: 'Ready', updatedAt: now.toISOString() }]
    }
  };

  const summary = buildEngagementSummary(db, { id: 'u1', name: 'Ada' }, now);
  assert.equal(summary.milestones.deliveredThisWeek, 1);
  assert.equal(summary.milestones.openDoubtCount, 1);
  assert.equal(summary.milestones.activeOtpRisk, 1);
  assert.equal(summary.milestones.kudosThisWeek, 1);
  assert.equal(summary.milestones.ideasShipped, 1);
  assert.equal(summary.milestones.cleanStreakDays, 3);
  assert.equal(summary.outToday.length, 1);
  assert.equal(summary.outToday[0].note, undefined);
  assert.equal(summary.myCheckin.status, 'clear');
  assert.ok(summary.microTips.includes('Double check hub ID before QC.'));
});

test('awardCompanionXp increments XP and levels up safely', () => {
  const db = { userPreferences: { u1: { companion: { xp: 95, level: 1 } } } };
  awardCompanionXp(db, 'u1', 10);
  assert.equal(db.userPreferences.u1.companion.xp, 105);
  assert.equal(db.userPreferences.u1.companion.level, 2);
});

test('validateEngagementBackup accepts valid or omitted data and rejects invalid shapes', () => {
  assert.equal(validateEngagementBackup(undefined), null);
  assert.equal(validateEngagementBackup(emptyTeamEngagement()), null);
  assert.match(validateEngagementBackup('bad'), /invalid team engagement/i);
  assert.match(validateEngagementBackup({ kudos: 'not-array' }), /kudos/i);
});
