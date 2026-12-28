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

test('buildEngagementSummary strictly isolates kudos, checkins, handoffs, polls, ideas, jobs, streak, and availability by project', () => {
  const now = new Date('2026-12-27T10:00:00.000Z');
  const today = '2026-12-27';
  const db = {
    projects: [
      { id: 'proj-ziply-permit', name: 'Ziply Permit Project', code: 'ZPP', memberUserIds: ['u1', 'u2'] },
      { id: 'proj-lld', name: 'LLD Design', code: 'LLD', memberUserIds: ['u1', 'u3'] }
    ],
    users: [
      { id: 'u1', name: 'Ada', role: 'Admin', enabled: true },
      { id: 'u2', name: 'Raj', role: 'User', enabled: true },
      { id: 'u3', name: 'Priya', role: 'User', enabled: true }
    ],
    jobs: [
      { id: 'j1', projectId: 'proj-ziply-permit', projectNumber: 'PRJ-1', status: 'Delivered', deliveredAt: '2026-12-26T08:00:00.000Z', tasks: [{ status: 'Have Doubt' }] },
      { id: 'j2', projectId: 'proj-lld', projectNumber: 'PRJ-1', status: 'Production In Progress', dueDate: today, tasks: [] }
    ],
    leaveRecords: [
      { userId: 'u2', userName: 'Raj', date: today, type: 'PL' },
      { userId: 'u3', userName: 'Priya', date: today, type: 'WFH' }
    ],
    activityLogs: [
      { id: 'l1', projectId: 'proj-ziply-permit', action: 'OTP Miss', timestamp: '2026-12-25T08:00:00.000Z', note: 'ZPP miss' },
      { id: 'l2', projectId: 'proj-lld', action: 'OTP Miss', timestamp: '2026-12-26T08:00:00.000Z', note: 'LLD miss' }
    ],
    teamEngagement: {
      kudos: [
        { id: 'k-legacy', fromUserId: 'u1', fromName: 'Ada', toUserId: 'u2', toName: 'Raj', tag: 'Quality Catch', note: 'Legacy ZPP', createdAt: now.toISOString() },
        { id: 'k-lld', projectId: 'proj-lld', fromUserId: 'u1', fromName: 'Ada', toUserId: 'u3', toName: 'Priya', tag: 'Unblocker', note: 'LLD win', createdAt: now.toISOString() }
      ],
      checkins: [
        { id: 'chk-zpp', projectId: 'proj-ziply-permit', userId: 'u1', userName: 'Ada', date: today, status: 'clear', note: 'ZPP ready', updatedAt: now.toISOString() },
        { id: 'chk-lld', projectId: 'proj-lld', userId: 'u1', userName: 'Ada', date: today, status: 'swamped', note: 'LLD busy', updatedAt: now.toISOString() }
      ],
      handoffs: [
        { id: 'h-zpp', projectId: 'proj-ziply-permit', userId: 'u2', userName: 'Raj', shift: 'General', date: today, note: 'ZPP note', createdAt: now.toISOString() },
        { id: 'h-lld', projectId: 'proj-lld', userId: 'u3', userName: 'Priya', shift: 'General', date: today, note: 'LLD note', createdAt: now.toISOString() }
      ],
      polls: [
        { id: 'p-zpp', projectId: 'proj-ziply-permit', question: 'ZPP poll?', options: [{ id: 'a', label: 'Yes', voterIds: [] }, { id: 'b', label: 'No', voterIds: [] }], createdBy: 'u1', createdByName: 'Ada', createdAt: now.toISOString() },
        { id: 'p-lld', projectId: 'proj-lld', question: 'LLD poll?', options: [{ id: 'a', label: 'Yes', voterIds: [] }, { id: 'b', label: 'No', voterIds: [] }], createdBy: 'u1', createdByName: 'Ada', createdAt: now.toISOString() }
      ],
      ideas: [
        { id: 'i-zpp', projectId: 'proj-ziply-permit', title: 'ZPP shipped', status: 'shipped', authorId: 'u1', authorName: 'Ada', upvoterIds: ['u1'], createdAt: now.toISOString(), updatedAt: now.toISOString() },
        { id: 'i-lld', projectId: 'proj-lld', title: 'LLD open', status: 'new', authorId: 'u3', authorName: 'Priya', upvoterIds: ['u3'], createdAt: now.toISOString(), updatedAt: now.toISOString() }
      ]
    }
  };

  const zpp = buildEngagementSummary(db, { id: 'u1', name: 'Ada' }, now, 'proj-ziply-permit');
  assert.equal(zpp.projectCode, 'ZPP');
  assert.equal(zpp.milestones.deliveredThisWeek, 1);
  assert.equal(zpp.milestones.openDoubtCount, 1);
  assert.equal(zpp.milestones.cleanStreakDays, 2);
  assert.equal(zpp.milestones.kudosThisWeek, 1);
  assert.equal(zpp.milestones.ideasShipped, 1);
  assert.equal(zpp.kudos[0].id, 'k-legacy');
  assert.equal(zpp.myCheckin.status, 'clear');
  assert.equal(zpp.handoffs[0].id, 'h-zpp');
  assert.equal(zpp.polls[0].id, 'p-zpp');
  assert.equal(zpp.ideas[0].id, 'i-zpp');
  assert.deepEqual(zpp.outToday.map(o => o.userName), ['Raj']);
  assert.deepEqual(zpp.teamUsers.map(u => u.id).sort(), ['u1', 'u2']);

  const lld = buildEngagementSummary(db, { id: 'u1', name: 'Ada' }, now, 'proj-lld');
  assert.equal(lld.projectCode, 'LLD');
  assert.equal(lld.milestones.deliveredThisWeek, 0);
  assert.equal(lld.milestones.openDoubtCount, 0);
  assert.equal(lld.milestones.activeOtpRisk, 1);
  assert.equal(lld.milestones.cleanStreakDays, 1);
  assert.equal(lld.milestones.kudosThisWeek, 1);
  assert.equal(lld.milestones.ideasShipped, 0);
  assert.equal(lld.kudos[0].id, 'k-lld');
  assert.equal(lld.myCheckin.status, 'swamped');
  assert.equal(lld.handoffs[0].id, 'h-lld');
  assert.equal(lld.polls[0].id, 'p-lld');
  assert.equal(lld.ideas[0].id, 'i-lld');
  assert.deepEqual(lld.outToday.map(o => o.userName), ['Priya']);
  assert.deepEqual(lld.teamUsers.map(u => u.id).sort(), ['u1', 'u3']);
});
