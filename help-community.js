'use strict';

const HELP_CATEGORIES = [
  'Jobs & Tasks',
  'Shifts & Punch',
  'Calendar & Forecast',
  'Messages',
  'Account & Access',
  'Bug Report',
  'General'
];

const MAX_HELP_POSTS = 500;
const MAX_HELP_REPLIES_PER_POST = 150;
const MAX_HELP_TITLE_LENGTH = 160;
const MAX_HELP_BODY_LENGTH = 4000;
const MAX_HELP_REPLY_LENGTH = 2500;
const MAX_HELP_IMAGE_CHARS = 1750000; // ~1.25 MB binary image after base64 encoding

const ALLOWED_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function normalizeHelpCategory(raw) {
  const candidate = String(raw || '').trim();
  if (!candidate) return 'General';
  const match = HELP_CATEGORIES.find(cat => cat.toLowerCase() === candidate.toLowerCase());
  return match || 'General';
}

function canModerateHelpPost(user, post) {
  if (!user || !user.id || !post) return false;
  if (user.role === 'Admin' || user.role === 'Moderator') return true;
  return post.authorId === user.id;
}

function canDeleteHelpReply(user, post, reply) {
  if (!user || !user.id || !reply) return false;
  if (user.role === 'Admin' || user.role === 'Moderator') return true;
  if (post && post.authorId === user.id) return true;
  return reply.authorId === user.id;
}

function validateHelpImageData(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, imageData: '' };
  if (typeof raw !== 'string') return { ok: false, error: 'Image attachment must be a valid image file.' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, imageData: '' };
  if (trimmed.length > MAX_HELP_IMAGE_CHARS) {
    return { ok: false, error: 'Screenshot is too large. Please choose an image under ~1.2 MB.' };
  }
  if (!ALLOWED_IMAGE_RE.test(trimmed)) {
    return { ok: false, error: 'Only PNG, JPG, WEBP, and GIF screenshots are supported.' };
  }
  return { ok: true, imageData: trimmed };
}

function validateHelpImageName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/[\r\n<>]/g, '').trim().slice(0, 120);
}

function normalizeHelpReply(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  return {
    id,
    authorId: String(raw.authorId || '').trim(),
    authorName: String(raw.authorName || 'Team Member').trim().slice(0, 120),
    authorInitials: String(raw.authorInitials || '').trim().slice(0, 8),
    authorRole: String(raw.authorRole || 'User').trim().slice(0, 40),
    body: String(raw.body || '').slice(0, MAX_HELP_REPLY_LENGTH),
    imageData: typeof raw.imageData === 'string' && ALLOWED_IMAGE_RE.test(raw.imageData) ? raw.imageData : '',
    imageName: validateHelpImageName(raw.imageName),
    createdAt: raw.createdAt || new Date().toISOString()
  };
}

function normalizeHelpPost(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const replies = Array.isArray(raw.replies)
    ? raw.replies.map(normalizeHelpReply).filter(Boolean).slice(-MAX_HELP_REPLIES_PER_POST)
    : [];
  const upvoterIds = Array.isArray(raw.upvoterIds)
    ? [...new Set(raw.upvoterIds.map(v => String(v || '').trim()).filter(Boolean))]
    : [];
  const status = raw.status === 'solved' ? 'solved' : 'open';
  const acceptedReplyId = status === 'solved' && typeof raw.acceptedReplyId === 'string' && replies.some(r => r.id === raw.acceptedReplyId)
    ? raw.acceptedReplyId
    : '';
  return {
    id,
    title: String(raw.title || '').trim().slice(0, MAX_HELP_TITLE_LENGTH),
    body: String(raw.body || '').slice(0, MAX_HELP_BODY_LENGTH),
    category: normalizeHelpCategory(raw.category),
    status,
    acceptedReplyId,
    authorId: String(raw.authorId || '').trim(),
    authorName: String(raw.authorName || 'Team Member').trim().slice(0, 120),
    authorInitials: String(raw.authorInitials || '').trim().slice(0, 8),
    authorRole: String(raw.authorRole || 'User').trim().slice(0, 40),
    imageData: typeof raw.imageData === 'string' && ALLOWED_IMAGE_RE.test(raw.imageData) ? raw.imageData : '',
    imageName: validateHelpImageName(raw.imageName),
    upvoterIds,
    replies,
    solvedById: status === 'solved' ? String(raw.solvedById || '').trim() : '',
    solvedByName: status === 'solved' ? String(raw.solvedByName || '').trim().slice(0, 120) : '',
    solvedAt: status === 'solved' ? (raw.solvedAt || '') : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString()
  };
}

function togglePostUpvote(post, userId) {
  const uid = String(userId || '').trim();
  if (!post || !uid) return false;
  const current = Array.isArray(post.upvoterIds) ? post.upvoterIds : [];
  const exists = current.includes(uid);
  post.upvoterIds = exists ? current.filter(id => id !== uid) : [...current, uid];
  return !exists;
}

module.exports = {
  HELP_CATEGORIES,
  MAX_HELP_POSTS,
  MAX_HELP_REPLIES_PER_POST,
  MAX_HELP_TITLE_LENGTH,
  MAX_HELP_BODY_LENGTH,
  MAX_HELP_REPLY_LENGTH,
  MAX_HELP_IMAGE_CHARS,
  normalizeHelpCategory,
  canModerateHelpPost,
  canDeleteHelpReply,
  validateHelpImageData,
  validateHelpImageName,
  normalizeHelpReply,
  normalizeHelpPost,
  togglePostUpvote
};
