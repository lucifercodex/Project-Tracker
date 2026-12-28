'use strict';

const { DEFAULT_PROJECT_ID } = require('./projects');
const { filterActivityLogsForProject } = require('./state-security');

const KUDOS_TAGS = ['Unblocker', 'Quality Catch', 'Fast Turnaround', 'Great Teamwork'];
const WORKLOAD_STATUSES = ['clear', 'steady', 'swamped'];
const IDEA_STATUSES = ['new', 'reviewing', 'planned', 'shipped'];

const MAX_KUDOS = 200;
const MAX_CHECKINS = 300;
const MAX_HANDOFFS = 150;
const MAX_POLLS = 60;
const MAX_IDEAS = 200;

const DEFAULT_MICRO_TIPS = [
  'Mark open Doubt or Query items early so teammates on the next shift can jump in fast.',
  'Leave a 1-line shift handoff note before punching out to save the next team 10 minutes of catch-up.',
  'Check the daily Leave & WFH snapshot at the start of shift to balance workload smoothly.',
  'Turn repeat fixes into a Help Community post so everyone benefits from your solution.',
  'Celebrate small wins—send a one-tap Kudos when a teammate saves you time or spots a quality catch.'
];

function dateKeyInZone(date = new Date(), timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata') {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);
    const get = type => (parts.find(p => p.type === type) || {}).value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch (_) {
    return new Date(date).toISOString().slice(0, 10);
  }
}

function cleanText(value, max = 300) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, max);
}

function cleanSingleLine(value, max = 160) {
  return cleanText(value, max).replace(/[\r\n]+/g, ' ');
}

function normalizeProjectId(value) {
  return cleanSingleLine(value, 100) || DEFAULT_PROJECT_ID;
}

function emptyTeamEngagement() {
  return {
    kudos: [],
    checkins: [],
    handoffs: [],
    polls: [],
    ideas: []
  };
}

function normalizeKudosItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id, 100);
  const fromUserId = cleanSingleLine(raw.fromUserId, 100);
  const toUserId = cleanSingleLine(raw.toUserId, 100);
  if (!id || !fromUserId || !toUserId) return null;
  const tag = KUDOS_TAGS.includes(raw.tag) ? raw.tag : KUDOS_TAGS[0];
  return {
    id,
    projectId: normalizeProjectId(raw.projectId),
    fromUserId,
    fromName: cleanSingleLine(raw.fromName || 'Teammate', 100),
    toUserId,
    toName: cleanSingleLine(raw.toName || 'Teammate', 100),
    tag,
    note: cleanSingleLine(raw.note || '', 240),
    createdAt: typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString()
  };
}

function normalizeCheckinItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const userId = cleanSingleLine(raw.userId, 100);
  const date = cleanSingleLine(raw.date, 10);
  if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const status = WORKLOAD_STATUSES.includes(raw.status) ? raw.status : 'steady';
  return {
    id: cleanSingleLine(raw.id || `chk_${userId}_${date}`, 120),
    projectId: normalizeProjectId(raw.projectId),
    userId,
    userName: cleanSingleLine(raw.userName || 'Teammate', 100),
    date,
    status,
    note: cleanSingleLine(raw.note || '', 160),
    updatedAt: typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt)) ? raw.updatedAt : new Date().toISOString()
  };
}

function normalizeHandoffItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id, 100);
  const userId = cleanSingleLine(raw.userId, 100);
  const note = cleanText(raw.note || '', 400);
  if (!id || !userId || !note) return null;
  return {
    id,
    projectId: normalizeProjectId(raw.projectId),
    userId,
    userName: cleanSingleLine(raw.userName || 'Teammate', 100),
    shift: cleanSingleLine(raw.shift || 'General', 30),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '')) ? String(raw.date) : dateKeyInZone(),
    note,
    createdAt: typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString()
  };
}

function normalizePollOption(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id || `opt_${idx + 1}`, 80);
  const label = cleanSingleLine(raw.label || '', 120);
  if (!id || !label) return null;
  const voterIds = Array.isArray(raw.voterIds)
    ? [...new Set(raw.voterIds.map(v => cleanSingleLine(v, 100)).filter(Boolean))]
    : [];
  return { id, label, voterIds };
}

function normalizePollItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id, 100);
  const question = cleanSingleLine(raw.question || '', 200);
  const options = Array.isArray(raw.options)
    ? raw.options.map(normalizePollOption).filter(Boolean).slice(0, 6)
    : [];
  if (!id || !question || options.length < 2) return null;
  return {
    id,
    projectId: normalizeProjectId(raw.projectId),
    question,
    options,
    createdBy: cleanSingleLine(raw.createdBy || '', 100),
    createdByName: cleanSingleLine(raw.createdByName || 'Teammate', 100),
    closed: Boolean(raw.closed),
    createdAt: typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString()
  };
}

function normalizeIdeaItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanSingleLine(raw.id, 100);
  const title = cleanSingleLine(raw.title || '', 160);
  if (!id || !title) return null;
  const status = IDEA_STATUSES.includes(raw.status) ? raw.status : 'new';
  const upvoterIds = Array.isArray(raw.upvoterIds)
    ? [...new Set(raw.upvoterIds.map(v => cleanSingleLine(v, 100)).filter(Boolean))]
    : [];
  return {
    id,
    projectId: normalizeProjectId(raw.projectId),
    title,
    details: cleanText(raw.details || '', 600),
    status,
    authorId: cleanSingleLine(raw.authorId || '', 100),
    authorName: cleanSingleLine(raw.authorName || 'Teammate', 100),
    upvoterIds,
    createdAt: typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt)) ? raw.updatedAt : new Date().toISOString()
  };
}

function normalizeTeamEngagement(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    kudos: (Array.isArray(src.kudos) ? src.kudos.map(normalizeKudosItem).filter(Boolean) : []).slice(0, MAX_KUDOS),
    checkins: (Array.isArray(src.checkins) ? src.checkins.map(normalizeCheckinItem).filter(Boolean) : []).slice(0, MAX_CHECKINS),
    handoffs: (Array.isArray(src.handoffs) ? src.handoffs.map(normalizeHandoffItem).filter(Boolean) : []).slice(0, MAX_HANDOFFS),
    polls: (Array.isArray(src.polls) ? src.polls.map(normalizePollItem).filter(Boolean) : []).slice(0, MAX_POLLS),
    ideas: (Array.isArray(src.ideas) ? src.ideas.map(normalizeIdeaItem).filter(Boolean) : []).slice(0, MAX_IDEAS)
  };
}

function canManageEngagementItem(user, ownerId) {
  if (!user || !user.id) return false;
  if (user.role === 'Admin' || user.role === 'Moderator') return true;
  return Boolean(ownerId && user.id === ownerId);
}

function validateEngagementBackup(raw) {
  if (raw === undefined) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'Backup contains invalid team engagement data.';
  }
  for (const key of ['kudos', 'checkins', 'handoffs', 'polls', 'ideas']) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) {
      return `Backup contains invalid team engagement ${key} records.`;
    }
  }
  if ((raw.kudos || []).length > 2000 || (raw.checkins || []).length > 5000 || (raw.handoffs || []).length > 2000 || (raw.polls || []).length > 500 || (raw.ideas || []).length > 2000) {
    return 'Backup team engagement data exceeds supported limits.';
  }
  return null;
}

function buildEngagementSummary(db, viewer, now = new Date(), activeProjectId = '') {
  const timeZone = process.env.APP_TIME_ZONE || 'Asia/Kolkata';
  const today = dateKeyInZone(now, timeZone);
  const weekCutoffMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const targetProjectId = normalizeProjectId(activeProjectId);
  const projects = Array.isArray(db && db.projects) ? db.projects : [];
  const project = projects.find(p => p && p.id === targetProjectId) || null;
  const hasMemberScope = Boolean(project && Array.isArray(project.memberUserIds));
  const memberSet = hasMemberScope ? new Set(project.memberUserIds) : null;

  const allEngagement = normalizeTeamEngagement(db && db.teamEngagement);
  const inProject = item => item && normalizeProjectId(item.projectId) === targetProjectId;
  const engagement = {
    kudos: allEngagement.kudos.filter(inProject),
    checkins: allEngagement.checkins.filter(inProject),
    handoffs: allEngagement.handoffs.filter(inProject),
    polls: allEngagement.polls.filter(inProject),
    ideas: allEngagement.ideas.filter(inProject)
  };

  const allUsers = Array.isArray(db && db.users) ? db.users.filter(u => u && u.enabled !== false) : [];
  const projectMembers = hasMemberScope ? allUsers.filter(u => memberSet.has(u.id)) : allUsers;
  const teamUsers = hasMemberScope ? allUsers.filter(u => memberSet.has(u.id) || u.role === 'Admin') : allUsers;
  const allJobs = Array.isArray(db && db.jobs) ? db.jobs : [];
  const jobs = allJobs.filter(j => j && normalizeProjectId(j.projectId) === targetProjectId);
  const leaves = Array.isArray(db && db.leaveRecords) ? db.leaveRecords : [];
  const guidelines = Array.isArray(db && db.guidelines) ? db.guidelines : [];

  const kudosThisWeek = engagement.kudos.filter(item => Date.parse(item.createdAt) >= weekCutoffMs);
  const todayCheckins = engagement.checkins.filter(item => item.date === today);
  const myCheckin = viewer ? todayCheckins.find(item => item.userId === viewer.id) || null : null;

  // Compute today's team availability summary scoped to members of the active project (display name + leave code only; no private notes).
  const userNameById = new Map(allUsers.map(u => [u.id, u.name]));
  const outToday = leaves
    .filter(entry => entry && entry.date === today && entry.type !== 'P' && (!memberSet || memberSet.has(entry.userId)))
    .map(entry => ({
      userId: entry.userId,
      userName: entry.userName || userNameById.get(entry.userId) || 'Teammate',
      type: entry.type
    }));

  // Collective team metrics (scoped to the active project, non-competitive).
  let deliveredThisWeek = 0;
  let activeOtpRisk = 0;
  let openDoubtCount = 0;
  for (const job of jobs) {
    if (!job || job.archivedAt) continue;
    if (job.status === 'Delivered') {
      const stamp = Date.parse(job.deliveredAt || job.updatedAt || '');
      if (Number.isFinite(stamp) && stamp >= weekCutoffMs) deliveredThisWeek += 1;
    } else if (job.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(job.dueDate) && job.dueDate <= today) {
      activeOtpRisk += 1;
    }
    const tasks = Array.isArray(job.tasks) ? job.tasks : [];
    for (const task of tasks) {
      if (task && (task.status === 'Have Doubt' || task.status === 'Need Query Raise')) openDoubtCount += 1;
    }
  }

  const ideasShipped = engagement.ideas.filter(item => item.status === 'shipped').length;
  const microTips = [
    ...guidelines
      .map(g => cleanSingleLine(g && (g.summary || g.title || g.description || ''), 160))
      .filter(Boolean)
      .slice(0, 8),
    ...DEFAULT_MICRO_TIPS
  ];

  // Clean Delivery Streak: consecutive days ending today without an OTP miss recorded in this project's activity logs.
  const missedDates = new Set();
  const projectLogs = filterActivityLogsForProject(db && db.activityLogs, allJobs, targetProjectId, DEFAULT_PROJECT_ID, { includeGlobal: false });
  for (const log of projectLogs) {
    if (log && /otp miss/i.test(String(log.action || '') + ' ' + String(log.note || ''))) {
      const key = dateKeyInZone(new Date(log.timestamp || now), timeZone);
      missedDates.add(key);
    }
  }
  let cleanStreakDays = 0;
  for (let i = 0; i < 30; i += 1) {
    const d = new Date(now.getTime() - i * 86400000);
    if (missedDates.has(dateKeyInZone(d, timeZone))) break;
    cleanStreakDays += 1;
  }

  const recentCheckins = todayCheckins
    .slice()
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return {
    projectId: targetProjectId,
    projectName: project ? project.name : '',
    projectCode: project ? project.code : '',
    today,
    tags: KUDOS_TAGS,
    workloadStatuses: WORKLOAD_STATUSES,
    ideaStatuses: IDEA_STATUSES,
    milestones: {
      deliveredThisWeek,
      cleanStreakDays,
      kudosThisWeek: kudosThisWeek.length,
      ideasShipped,
      openDoubtCount,
      activeOtpRisk
    },
    kudos: engagement.kudos.slice(0, 20),
    kudosThisWeekCount: kudosThisWeek.length,
    checkins: recentCheckins,
    myCheckin,
    handoffs: engagement.handoffs.slice(0, 15),
    polls: engagement.polls.slice(0, 12),
    ideas: engagement.ideas
      .slice()
      .sort((a, b) => (b.upvoterIds.length - a.upvoterIds.length) || (Date.parse(b.createdAt) - Date.parse(a.createdAt)))
      .slice(0, 25),
    outToday,
    microTips: [...new Set(microTips)].slice(0, 12),
    teamCount: projectMembers.length,
    teamUsers: teamUsers.map(u => ({ id: u.id, name: u.name, role: u.role || 'User' }))
  };
}

function awardCompanionXp(db, userId, points = 10) {
  if (!db || !userId || !Number.isFinite(points) || points <= 0) return;
  if (!db.userPreferences || typeof db.userPreferences !== 'object') db.userPreferences = {};
  const prefs = db.userPreferences[userId];
  if (!prefs || !prefs.companion || typeof prefs.companion !== 'object') return;
  const currentXp = Math.max(0, Number.parseInt(prefs.companion.xp, 10) || 0);
  const nextXp = currentXp + Math.floor(points);
  const nextLevel = Math.max(1, Math.floor(nextXp / 100) + 1);
  prefs.companion.xp = nextXp;
  prefs.companion.level = Math.max(Number.parseInt(prefs.companion.level, 10) || 1, nextLevel);
}

module.exports = {
  KUDOS_TAGS,
  WORKLOAD_STATUSES,
  IDEA_STATUSES,
  MAX_KUDOS,
  MAX_CHECKINS,
  MAX_HANDOFFS,
  MAX_POLLS,
  MAX_IDEAS,
  dateKeyInZone,
  cleanText,
  cleanSingleLine,
  emptyTeamEngagement,
  normalizeTeamEngagement,
  normalizeKudosItem,
  normalizeCheckinItem,
  normalizeHandoffItem,
  normalizePollItem,
  normalizeIdeaItem,
  canManageEngagementItem,
  validateEngagementBackup,
  normalizeProjectId,
  buildEngagementSummary,
  awardCompanionXp
};
