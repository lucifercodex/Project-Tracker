'use strict';

const CHAT_RETENTION_DAYS = 15;
const CHAT_RETENTION_MS = CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const BOARDROOM_CHANNEL_ID = 'boardroom';
const MAX_CHAT_TEXT_LENGTH = 2000;
const MAX_CHAT_IMAGE_CHARS = 1750000; // ~1.25 MB binary image after base64 encoding
const MAX_CHAT_MESSAGES = 1000;

const ALLOWED_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function dmChannelId(userIdA, userIdB) {
  const a = String(userIdA || '').trim();
  const b = String(userIdB || '').trim();
  if (!a || !b || a === b) return '';
  return `dm:${[a, b].sort((x, y) => x.localeCompare(y)).join('__')}`;
}

function canUserAccessChannel(user, channelId) {
  if (!user || !user.id) return false;
  if (channelId === BOARDROOM_CHANNEL_ID) return true;
  if (typeof channelId === 'string' && channelId.startsWith('dm:')) {
    const parts = channelId.slice(3).split('__');
    return parts.length === 2 && parts.includes(user.id);
  }
  return false;
}

function canUserAccessMessage(user, message) {
  if (!user || !user.id || !message) return false;
  if (message.channelId === BOARDROOM_CHANNEL_ID || message.channelType === 'boardroom') return true;
  return message.senderId === user.id || message.recipientId === user.id;
}

function expiresAtFor(createdAtIso) {
  const base = Date.parse(createdAtIso);
  const ts = Number.isFinite(base) ? base : Date.now();
  return new Date(ts + CHAT_RETENTION_MS).toISOString();
}

function pruneExpiredChatMessages(db, nowMs = Date.now()) {
  if (!db || typeof db !== 'object') return { changed: false, removedCount: 0 };
  const list = Array.isArray(db.chatMessages) ? db.chatMessages : [];
  const cutoff = nowMs - CHAT_RETENTION_MS;
  const kept = [];
  for (let i = 0; i < list.length; i++) {
    const msg = list[i];
    if (!msg || typeof msg !== 'object' || !msg.id) continue;
    const createdMs = Date.parse(msg.createdAt || '');
    if (!Number.isFinite(createdMs) || createdMs < cutoff) continue;
    kept.push(msg);
  }
  kept.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const capped = kept.length > MAX_CHAT_MESSAGES ? kept.slice(kept.length - MAX_CHAT_MESSAGES) : kept;
  const removedCount = list.length - capped.length;
  const changed = removedCount > 0 || !Array.isArray(db.chatMessages);
  if (changed) db.chatMessages = capped;
  return { changed, removedCount };
}

function validateChatImageData(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, imageData: '' };
  if (typeof raw !== 'string') return { ok: false, error: 'Image attachment must be a valid image file.' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, imageData: '' };
  if (trimmed.length > MAX_CHAT_IMAGE_CHARS) {
    return { ok: false, error: 'Image is too large. Please choose a smaller image (under ~1.2 MB).' };
  }
  if (!ALLOWED_IMAGE_RE.test(trimmed)) {
    return { ok: false, error: 'Only PNG, JPG, WEBP, and GIF images are supported in chat.' };
  }
  return { ok: true, imageData: trimmed };
}

function validateChatImageName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/[\r\n<>]/g, '').trim().slice(0, 120);
}

const EVERYONE_MENTION_RE = /(?:^|[\s(])@everyone(?![a-z0-9_])/i;

function hasEveryoneMention(text, explicitFlag = false) {
  if (explicitFlag === true) return true;
  return EVERYONE_MENTION_RE.test(String(text || ''));
}

function extractChatMentions(text, users, declaredIds, senderId, options = {}) {
  const enabledUsers = (Array.isArray(users) ? users : []).filter(u => u && u.enabled !== false && u.id && u.id !== senderId);
  if (options && options.allowEveryone && hasEveryoneMention(text, options.mentionEveryone)) {
    return enabledUsers;
  }
  const found = new Map();
  const safeDeclared = Array.isArray(declaredIds) ? declaredIds : [];
  for (const id of safeDeclared) {
    const match = enabledUsers.find(u => u.id === id);
    if (match) found.set(match.id, match);
  }
  const haystack = String(text || '').toLowerCase();
  if (haystack.includes('@')) {
    for (const user of enabledUsers) {
      const fullName = String(user.name || '').trim().toLowerCase();
      const firstName = fullName.split(/\s+/)[0] || '';
      const empId = String(user.employeeId || '').trim().toLowerCase();
      if (fullName && haystack.includes(`@${fullName}`)) {
        found.set(user.id, user);
        continue;
      }
      if (empId && new RegExp(`@${empId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i').test(haystack)) {
        found.set(user.id, user);
        continue;
      }
      if (firstName && firstName.length >= 2 && new RegExp(`@${firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i').test(haystack)) {
        found.set(user.id, user);
      }
    }
  }
  return [...found.values()];
}

function extractJobMentions(text, jobs, declaredIds) {
  const allJobs = Array.isArray(jobs) ? jobs : [];
  const found = new Map();
  for (const id of Array.isArray(declaredIds) ? declaredIds : []) {
    const job = allJobs.find(j => j && j.id === id);
    if (job) found.set(job.id, { id: job.id, projectNumber: String(job.projectNumber || ''), cityName: String(job.cityName || ''), state: String(job.state || '') });
  }
  const raw = String(text || '');
  if (raw.includes('#')) {
    const lower = raw.toLowerCase();
    for (const job of allJobs) {
      if (!job || !job.id || !job.projectNumber) continue;
      const pn = String(job.projectNumber).trim();
      const escaped = pn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (pn && new RegExp(`#${escaped}(?![a-z0-9_-])`, 'i').test(lower)) {
        found.set(job.id, { id: job.id, projectNumber: pn, cityName: String(job.cityName || ''), state: String(job.state || '') });
      }
    }
  }
  return [...found.values()].slice(0, 15);
}

function extractTaskMentions(text, jobs, declaredRefs) {
  const allJobs = Array.isArray(jobs) ? jobs : [];
  const found = new Map();
  for (const ref of Array.isArray(declaredRefs) ? declaredRefs : []) {
    if (!ref || !ref.jobId || !ref.taskId) continue;
    const job = allJobs.find(j => j && j.id === ref.jobId);
    const task = job && Array.isArray(job.tasks) ? job.tasks.find(t => t && t.id === ref.taskId) : null;
    if (job && task) {
      found.set(`${job.id}:${task.id}`, {
        jobId: job.id,
        taskId: task.id,
        projectNumber: String(job.projectNumber || ''),
        taskName: String(task.name || '')
      });
    }
  }
  const raw = String(text || '');
  if (raw.includes('!')) {
    const lower = raw.toLowerCase();
    for (const job of allJobs) {
      if (!job || !Array.isArray(job.tasks)) continue;
      for (const task of job.tasks) {
        if (!task || !task.id || !task.name) continue;
        const name = String(task.name).trim();
        if (name.length < 2) continue;
        const key = `${job.id}:${task.id}`;
        if (found.has(key)) continue;
        if (lower.includes(`!${name.toLowerCase()}`)) {
          found.set(key, {
            jobId: job.id,
            taskId: task.id,
            projectNumber: String(job.projectNumber || ''),
            taskName: name
          });
        }
      }
    }
  }
  return [...found.values()].slice(0, 20);
}

function computeUnreadSummary(messages, readsForUser, userId) {
  const reads = readsForUser && typeof readsForUser === 'object' ? readsForUser : {};
  const unreadByChannel = {};
  let unreadTotal = 0;
  for (const msg of Array.isArray(messages) ? messages : []) {
    if (!msg || !msg.channelId || msg.senderId === userId) continue;
    const readAtMs = Date.parse(reads[msg.channelId] || '');
    const msgMs = Date.parse(msg.createdAt || '');
    if (!Number.isFinite(msgMs)) continue;
    if (!Number.isFinite(readAtMs) || msgMs > readAtMs) {
      unreadByChannel[msg.channelId] = (unreadByChannel[msg.channelId] || 0) + 1;
      unreadTotal += 1;
    }
  }
  return { unreadTotal, unreadByChannel };
}

function collectPeerReceiptMaps(db, viewer) {
  const peerReads = {};
  const peerDelivered = {};
  if (!db || !viewer || !viewer.id) return { peerReads, peerDelivered };
  const addMap = (source, target) => {
    if (!source || typeof source !== 'object') return;
    for (const [userId, channels] of Object.entries(source)) {
      if (!userId || userId === viewer.id || !channels || typeof channels !== 'object') continue;
      for (const [channelId, iso] of Object.entries(channels)) {
        if (!iso || typeof iso !== 'string') continue;
        if (!canUserAccessChannel(viewer, channelId)) continue;
        if (!target[channelId]) target[channelId] = {};
        target[channelId][userId] = iso;
      }
    }
  };
  addMap(db.chatReads, peerReads);
  addMap(db.chatDelivered, peerDelivered);
  return { peerReads, peerDelivered };
}

function computeMessageDeliveryStatus(msg, peerReads, peerDelivered, enabledUserIds = []) {
  if (!msg || !msg.channelId || !msg.createdAt) {
    return { status: 'sent', seenCount: 0, deliveredCount: 0 };
  }
  const msgMs = Date.parse(msg.createdAt);
  if (!Number.isFinite(msgMs)) return { status: 'sent', seenCount: 0, deliveredCount: 0 };
  const chReads = (peerReads && peerReads[msg.channelId]) || {};
  const chDeliv = (peerDelivered && peerDelivered[msg.channelId]) || {};

  if (msg.channelType === 'dm' && msg.recipientId) {
    const readMs = Date.parse(chReads[msg.recipientId] || '');
    const delivMs = Date.parse(chDeliv[msg.recipientId] || '');
    if (Number.isFinite(readMs) && readMs >= msgMs) {
      return { status: 'seen', seenCount: 1, deliveredCount: 1 };
    }
    if (Number.isFinite(delivMs) && delivMs >= msgMs) {
      return { status: 'delivered', seenCount: 0, deliveredCount: 1 };
    }
    return { status: 'sent', seenCount: 0, deliveredCount: 0 };
  }

  const candidateIds = Array.isArray(enabledUserIds) && enabledUserIds.length
    ? enabledUserIds.filter(id => id && id !== msg.senderId)
    : Array.from(new Set([...Object.keys(chReads), ...Object.keys(chDeliv)])).filter(id => id && id !== msg.senderId);
  let seenCount = 0;
  let deliveredCount = 0;
  for (const uid of candidateIds) {
    const readMs = Date.parse(chReads[uid] || '');
    const delivMs = Date.parse(chDeliv[uid] || '');
    const isSeen = Number.isFinite(readMs) && readMs >= msgMs;
    const isDeliv = isSeen || (Number.isFinite(delivMs) && delivMs >= msgMs);
    if (isSeen) seenCount += 1;
    if (isDeliv) deliveredCount += 1;
  }
  const status = seenCount > 0 ? 'seen' : deliveredCount > 0 ? 'delivered' : 'sent';
  return { status, seenCount, deliveredCount };
}

module.exports = {
  CHAT_RETENTION_DAYS,
  CHAT_RETENTION_MS,
  BOARDROOM_CHANNEL_ID,
  MAX_CHAT_TEXT_LENGTH,
  MAX_CHAT_IMAGE_CHARS,
  MAX_CHAT_MESSAGES,
  dmChannelId,
  canUserAccessChannel,
  canUserAccessMessage,
  expiresAtFor,
  pruneExpiredChatMessages,
  validateChatImageData,
  validateChatImageName,
  hasEveryoneMention,
  extractChatMentions,
  extractJobMentions,
  extractTaskMentions,
  computeUnreadSummary,
  collectPeerReceiptMaps,
  computeMessageDeliveryStatus
};
