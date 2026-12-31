'use strict';

const crypto = require('crypto');

const MAX_PRODUCTS = 500;
const MAX_QUOTATIONS = 400;
const MAX_REQUESTS = 500;
const MAX_COMMENTS_PER_PRODUCT = 200;
const MAX_IMAGE_DATA_BYTES = 2 * 1024 * 1024; // ~2 MB data URL cap (resized client-side)

const REQUEST_STATUSES = new Set(['open', 'in_progress', 'restocked', 'unavailable']);
const QUOTATION_STATUSES = new Set(['active', 'expired', 'draft']);
const OPEN_DAYS_ALLOWED = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

function emptyMarketplace() {
  return {
    stores: {}, // keyed by store user.id
    products: [],
    quotations: [],
    requests: []
  };
}

function cleanText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function cleanSingleLine(value, maxLen = 140) {
  return cleanText(value, maxLen).replace(/\s+/g, ' ').trim();
}

function validateImageDataUrl(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') {
    const err = new Error('Product image must be a valid base64 image.');
    err.status = 400;
    throw err;
  }
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_IMAGE_DATA_BYTES) {
    const err = new Error('Image is too large. Please upload an image under 1.5 MB.');
    err.status = 400;
    throw err;
  }
  // Strictly allow raster image data URLs only (never SVG or javascript:).
  if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    const err = new Error('Only PNG, JPG, WebP, or GIF images are allowed.');
    err.status = 400;
    throw err;
  }
  return trimmed.replace(/\s+/g, '');
}

function cleanPrice(value, allowZero = true) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 10000000) {
    const err = new Error('Please enter a valid price.');
    err.status = 400;
    throw err;
  }
  if (!allowZero && num <= 0) {
    const err = new Error('Price must be greater than zero.');
    err.status = 400;
    throw err;
  }
  return Math.round(num * 100) / 100;
}

function cleanInt(value, { min = 0, max = 1000000, fallback = 0 } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

function cleanDateOnly(value) {
  const str = cleanSingleLine(value, 20);
  if (!str) return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(str) ? str : '';
}

function cleanPhone(value) {
  const str = cleanSingleLine(value, 32);
  if (!str) return '';
  if (!/^[+\d()\-\s]{5,32}$/.test(str)) {
    const err = new Error('Please enter a valid phone number.');
    err.status = 400;
    throw err;
  }
  return str;
}

function cleanTimeHHMM(value) {
  const s = cleanSingleLine(value, 16);
  if (!s) return '';
  const m = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return '';
  return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
}

function formatTime12h(hhmm) {
  const norm = cleanTimeHHMM(hhmm);
  if (!norm) return '';
  const [hStr, mStr] = norm.split(':');
  let h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${mStr} ${suffix}`;
}

function formatStoreTiming(openingTime, closingTime) {
  const o = formatTime12h(openingTime);
  const c = formatTime12h(closingTime);
  if (o && c) return `${o} – ${c}`;
  return o || c || '';
}

function parseLegacyTiming(timing) {
  const s = cleanSingleLine(timing, 100);
  if (!s) return { openingTime: '', closingTime: '' };
  const parts = s.split(/\s*(?:–|—|-|to)\s*/i).filter(Boolean);
  if (parts.length !== 2) return { openingTime: '', closingTime: '' };
  const toHHMM = raw => {
    const t = raw.trim().toUpperCase();
    const m12 = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/);
    if (m12) {
      let h = Number(m12[1]);
      const mins = m12[2] || '00';
      if (h < 1 || h > 12 || Number(mins) > 59) return '';
      if (m12[3] === 'PM' && h !== 12) h += 12;
      if (m12[3] === 'AM' && h === 12) h = 0;
      return `${String(h).padStart(2, '0')}:${mins}`;
    }
    return cleanTimeHHMM(t);
  };
  return { openingTime: toHHMM(parts[0]), closingTime: toHHMM(parts[1]) };
}

function stockStatusFor(qty, threshold = 5) {
  const n = Number(qty || 0);
  if (n <= 0) return 'out_of_stock';
  if (n <= Math.max(1, Number(threshold || 5))) return 'low_stock';
  return 'in_stock';
}

function normalizeMarketplace(raw) {
  const base = emptyMarketplace();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  if (raw.stores && typeof raw.stores === 'object' && !Array.isArray(raw.stores)) {
    for (const [storeId, profile] of Object.entries(raw.stores)) {
      if (!storeId || !profile || typeof profile !== 'object') continue;
      const parsed = (!profile.openingTime || !profile.closingTime) ? parseLegacyTiming(profile.timing || '') : { openingTime: '', closingTime: '' };
      const openingTime = cleanTimeHHMM(profile.openingTime) || parsed.openingTime || '';
      const closingTime = cleanTimeHHMM(profile.closingTime) || parsed.closingTime || '';
      const timing = formatStoreTiming(openingTime, closingTime) || cleanSingleLine(profile.timing || '', 100);
      base.stores[storeId] = {
        storeUserId: storeId,
        storeCode: cleanSingleLine(profile.storeCode || '', 40),
        storeName: cleanSingleLine(profile.storeName || '', 120),
        openingTime,
        closingTime,
        timing,
        openDays: Array.isArray(profile.openDays)
          ? [...new Set(profile.openDays.map(d => cleanSingleLine(d, 10)).filter(d => OPEN_DAYS_ALLOWED.has(d)))]
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        phone: cleanSingleLine(profile.phone || '', 32),
        address: cleanSingleLine(profile.address || '', 220),
        tagline: cleanSingleLine(profile.tagline || '', 160),
        updatedAt: cleanSingleLine(profile.updatedAt || '', 40)
      };
    }
  }
  if (Array.isArray(raw.products)) {
    base.products = raw.products.filter(p => p && typeof p === 'object' && p.id && p.storeUserId).slice(0, MAX_PRODUCTS).map(p => {
      const qty = cleanInt(p.stockQty, { min: 0, max: 1000000, fallback: 0 });
      const threshold = cleanInt(p.lowStockThreshold, { min: 1, max: 1000, fallback: 5 });
      const img = typeof p.imageData === 'string' && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(p.imageData) && p.imageData.length <= MAX_IMAGE_DATA_BYTES
        ? p.imageData
        : '';
      return {
        id: cleanSingleLine(p.id, 80),
        storeUserId: cleanSingleLine(p.storeUserId, 80),
        name: cleanSingleLine(p.name || 'Untitled Product', 120),
        category: cleanSingleLine(p.category || 'General', 60),
        price: Number.isFinite(Number(p.price)) && Number(p.price) >= 0 ? Math.round(Number(p.price) * 100) / 100 : 0,
        currency: cleanSingleLine(p.currency || 'INR', 8) || 'INR',
        unit: cleanSingleLine(p.unit || 'pc', 24) || 'pc',
        stockQty: qty,
        lowStockThreshold: threshold,
        stockStatus: stockStatusFor(qty, threshold),
        isNewArrival: Boolean(p.isNewArrival),
        description: cleanText(p.description || '', 800),
        imageData: img,
        likes: Array.isArray(p.likes) ? [...new Set(p.likes.map(id => cleanSingleLine(id, 80)).filter(Boolean))] : [],
        comments: Array.isArray(p.comments)
          ? p.comments.filter(c => c && typeof c === 'object' && c.id && c.body).slice(-MAX_COMMENTS_PER_PRODUCT).map(c => ({
              id: cleanSingleLine(c.id, 80),
              authorId: cleanSingleLine(c.authorId || '', 80),
              authorName: cleanSingleLine(c.authorName || 'Member', 100),
              authorRole: cleanSingleLine(c.authorRole || 'User', 20),
              body: cleanText(c.body, 500),
              createdAt: cleanSingleLine(c.createdAt || '', 40)
            }))
          : [],
        createdAt: cleanSingleLine(p.createdAt || '', 40),
        updatedAt: cleanSingleLine(p.updatedAt || '', 40)
      };
    });
  }
  if (Array.isArray(raw.quotations)) {
    base.quotations = raw.quotations.filter(q => q && typeof q === 'object' && q.id && q.storeUserId).slice(0, MAX_QUOTATIONS).map(q => ({
      id: cleanSingleLine(q.id, 80),
      storeUserId: cleanSingleLine(q.storeUserId, 80),
      productId: cleanSingleLine(q.productId || '', 80),
      title: cleanSingleLine(q.title || 'Quotation', 140),
      unitPrice: Number.isFinite(Number(q.unitPrice)) && Number(q.unitPrice) >= 0 ? Math.round(Number(q.unitPrice) * 100) / 100 : 0,
      currency: cleanSingleLine(q.currency || 'INR', 8) || 'INR',
      minQty: cleanInt(q.minQty, { min: 1, max: 100000, fallback: 1 }),
      unit: cleanSingleLine(q.unit || 'pc', 24) || 'pc',
      bulkNote: cleanSingleLine(q.bulkNote || '', 160),
      validUntil: cleanDateOnly(q.validUntil),
      notes: cleanText(q.notes || '', 600),
      status: QUOTATION_STATUSES.has(q.status) ? q.status : 'active',
      createdAt: cleanSingleLine(q.createdAt || '', 40),
      updatedAt: cleanSingleLine(q.updatedAt || '', 40)
    }));
  }
  if (Array.isArray(raw.requests)) {
    base.requests = raw.requests.filter(r => r && typeof r === 'object' && r.id && r.requesterId).slice(0, MAX_REQUESTS).map(r => ({
      id: cleanSingleLine(r.id, 80),
      storeUserId: cleanSingleLine(r.storeUserId || '', 80), // empty string = open to all stores
      productId: cleanSingleLine(r.productId || '', 80),
      productName: cleanSingleLine(r.productName || '', 140),
      quantity: cleanInt(r.quantity, { min: 1, max: 100000, fallback: 1 }),
      notes: cleanText(r.notes || '', 600),
      requesterId: cleanSingleLine(r.requesterId, 80),
      requesterName: cleanSingleLine(r.requesterName || 'Member', 100),
      requesterInitials: cleanSingleLine(r.requesterInitials || '', 6),
      status: REQUEST_STATUSES.has(r.status) ? r.status : 'open',
      replies: Array.isArray(r.replies)
        ? r.replies.filter(rep => rep && typeof rep === 'object' && rep.id && rep.message).slice(-50).map(rep => ({
            id: cleanSingleLine(rep.id, 80),
            authorId: cleanSingleLine(rep.authorId || '', 80),
            authorName: cleanSingleLine(rep.authorName || 'Store', 100),
            authorRole: cleanSingleLine(rep.authorRole || 'Store', 20),
            storeUserId: cleanSingleLine(rep.storeUserId || '', 80),
            message: cleanText(rep.message, 500),
            markedRestocked: Boolean(rep.markedRestocked),
            createdAt: cleanSingleLine(rep.createdAt || '', 40)
          }))
        : [],
      restockedAt: cleanSingleLine(r.restockedAt || '', 40),
      restockedByStoreId: cleanSingleLine(r.restockedByStoreId || '', 80),
      createdAt: cleanSingleLine(r.createdAt || '', 40),
      updatedAt: cleanSingleLine(r.updatedAt || '', 40)
    }));
  }
  return base;
}

function ensureMarketplaceState(db) {
  if (!db || typeof db !== 'object') return emptyMarketplace();
  if (!db.marketplace || typeof db.marketplace !== 'object' || Array.isArray(db.marketplace)) {
    db.marketplace = emptyMarketplace();
  }
  if (!db.marketplace.stores || typeof db.marketplace.stores !== 'object' || Array.isArray(db.marketplace.stores)) db.marketplace.stores = {};
  if (!Array.isArray(db.marketplace.products)) db.marketplace.products = [];
  if (!Array.isArray(db.marketplace.quotations)) db.marketplace.quotations = [];
  if (!Array.isArray(db.marketplace.requests)) db.marketplace.requests = [];
  return db.marketplace;
}

function getStoreProfile(db, storeUser) {
  const mp = ensureMarketplaceState(db);
  const existing = storeUser && mp.stores[storeUser.id] ? mp.stores[storeUser.id] : null;
  const fallbackCode = storeUser ? String(storeUser.storeId || storeUser.employeeId || '') : '';
  const fallbackName = storeUser ? String(storeUser.name || 'Store') : 'Store';
  const profile = existing ? { ...existing } : {
    storeUserId: storeUser ? storeUser.id : '',
    storeCode: fallbackCode,
    storeName: fallbackName,
    openingTime: '',
    closingTime: '',
    timing: '',
    openDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    phone: '',
    address: '',
    tagline: '',
    updatedAt: ''
  };
  if (!profile.storeCode && fallbackCode) profile.storeCode = fallbackCode;
  if (!profile.storeName && fallbackName) profile.storeName = fallbackName;
  const parsedLegacy = (!profile.openingTime || !profile.closingTime) ? parseLegacyTiming(profile.timing || '') : { openingTime: '', closingTime: '' };
  profile.openingTime = cleanTimeHHMM(profile.openingTime) || parsedLegacy.openingTime || '';
  profile.closingTime = cleanTimeHHMM(profile.closingTime) || parsedLegacy.closingTime || '';
  profile.timing = formatStoreTiming(profile.openingTime, profile.closingTime) || cleanSingleLine(profile.timing || '', 100);
  profile.isComplete = Boolean(profile.storeName && (profile.openingTime && profile.closingTime || profile.timing) && profile.phone);
  return profile;
}

function publicStoreSummary(db, storeUser) {
  const mp = ensureMarketplaceState(db);
  const profile = getStoreProfile(db, storeUser);
  const productCount = mp.products.filter(p => p && p.storeUserId === storeUser.id).length;
  const newArrivalCount = mp.products.filter(p => p && p.storeUserId === storeUser.id && p.isNewArrival).length;
  const quotationCount = mp.quotations.filter(q => q && q.storeUserId === storeUser.id && q.status === 'active').length;
  return {
    ...profile,
    avatar: storeUser.avatar || '',
    initials: storeUser.initials || 'ST',
    productCount,
    newArrivalCount,
    quotationCount
  };
}

function buildStorePortalPayload(db, storeUser) {
  const mp = ensureMarketplaceState(db);
  const profile = getStoreProfile(db, storeUser);
  const products = mp.products
    .filter(p => p && p.storeUserId === storeUser.id)
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    .map(p => ({
      ...p,
      likeCount: Array.isArray(p.likes) ? p.likes.length : 0,
      likes: undefined,
      storeName: profile.storeName,
      storeCode: profile.storeCode,
      storeTiming: profile.timing,
      storePhone: profile.phone
    }));
  const quotations = mp.quotations
    .filter(q => q && q.storeUserId === storeUser.id)
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  // Only show requests targeting this store OR open to any store.
  // Never expose requester employee IDs, emails, roles, or projects.
  const requests = mp.requests
    .filter(r => r && (!r.storeUserId || r.storeUserId === storeUser.id))
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    .map(r => ({
      id: r.id,
      storeUserId: r.storeUserId,
      isOpenToAll: !r.storeUserId,
      productId: r.productId,
      productName: r.productName,
      quantity: r.quantity,
      notes: r.notes,
      requesterName: r.requesterName,
      requesterInitials: r.requesterInitials,
      status: r.status,
      replies: r.replies || [],
      restockedAt: r.restockedAt || '',
      createdAt: r.createdAt,
      updatedAt: r.updatedAt
    }));

  const stats = {
    totalProducts: products.length,
    inStock: products.filter(p => p.stockStatus === 'in_stock').length,
    lowStock: products.filter(p => p.stockStatus === 'low_stock').length,
    outOfStock: products.filter(p => p.stockStatus === 'out_of_stock').length,
    newArrivals: products.filter(p => p.isNewArrival).length,
    activeQuotations: quotations.filter(q => q.status === 'active').length,
    openRequests: requests.filter(r => r.status === 'open' || r.status === 'in_progress').length,
    totalLikes: products.reduce((sum, p) => sum + Number(p.likeCount || 0), 0),
    totalComments: products.reduce((sum, p) => sum + (Array.isArray(p.comments) ? p.comments.length : 0), 0)
  };
  return { profile, stats, products, quotations, requests };
}

function buildMarketplaceFeedPayload(db, viewer) {
  const mp = ensureMarketplaceState(db);
  const activeStores = (Array.isArray(db.users) ? db.users : [])
    .filter(u => u && u.role === 'Store' && u.enabled !== false);

  const productCountByStore = new Map();
  const newArrivalCountByStore = new Map();
  const quotationCountByStore = new Map();
  const productById = new Map();

  for (const p of mp.products) {
    if (!p) continue;
    if (p.id) productById.set(p.id, p);
    if (p.storeUserId) {
      productCountByStore.set(p.storeUserId, (productCountByStore.get(p.storeUserId) || 0) + 1);
      if (p.isNewArrival) {
        newArrivalCountByStore.set(p.storeUserId, (newArrivalCountByStore.get(p.storeUserId) || 0) + 1);
      }
    }
  }
  for (const q of mp.quotations) {
    if (!q || !q.storeUserId || q.status !== 'active') continue;
    quotationCountByStore.set(q.storeUserId, (quotationCountByStore.get(q.storeUserId) || 0) + 1);
  }

  const storeMap = new Map();
  for (const u of activeStores) {
    const profile = getStoreProfile(db, u);
    storeMap.set(u.id, {
      ...profile,
      avatar: u.avatar || '',
      initials: u.initials || 'ST',
      productCount: productCountByStore.get(u.id) || 0,
      newArrivalCount: newArrivalCountByStore.get(u.id) || 0,
      quotationCount: quotationCountByStore.get(u.id) || 0
    });
  }

  const products = mp.products
    .filter(p => p && storeMap.has(p.storeUserId))
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    .map(p => {
      const store = storeMap.get(p.storeUserId);
      const likes = Array.isArray(p.likes) ? p.likes : [];
      return {
        ...p,
        likes: undefined,
        likeCount: likes.length,
        likedByMe: Boolean(viewer && likes.includes(viewer.id)),
        storeName: store.storeName,
        storeCode: store.storeCode,
        storeTiming: store.timing,
        storeOpenDays: store.openDays,
        storePhone: store.phone,
        storeAddress: store.address
      };
    });

  const quotations = mp.quotations
    .filter(q => q && q.status !== 'draft' && storeMap.has(q.storeUserId))
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    .map(q => {
      const store = storeMap.get(q.storeUserId);
      const prod = q.productId ? (productById.get(q.productId) || null) : null;
      return {
        ...q,
        productName: prod ? prod.name : q.title,
        productImage: prod ? prod.imageData : '',
        storeName: store.storeName,
        storeCode: store.storeCode,
        storeTiming: store.timing,
        storePhone: store.phone
      };
    });

  const isManager = Boolean(viewer && (viewer.role === 'Admin' || viewer.role === 'Moderator'));
  const myRequests = mp.requests
    .filter(r => r && viewer && (r.requesterId === viewer.id || isManager))
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    .map(r => {
      const store = r.storeUserId ? storeMap.get(r.storeUserId) : null;
      return {
        ...r,
        storeName: store ? store.storeName : (r.storeUserId ? 'Store' : 'All Stores'),
        storePhone: store ? store.phone : ''
      };
    });

  return {
    stores: Array.from(storeMap.values()),
    products,
    quotations,
    requests: myRequests
  };
}

function updateStoreProfile(db, storeUser, input = {}) {
  const mp = ensureMarketplaceState(db);
  const storeName = cleanSingleLine(input.storeName, 120);
  let openingTime = cleanTimeHHMM(input.openingTime || '');
  let closingTime = cleanTimeHHMM(input.closingTime || '');
  const rawTiming = cleanSingleLine(input.timing || '', 100);
  if ((!openingTime || !closingTime) && rawTiming) {
    const parsed = parseLegacyTiming(rawTiming);
    if (!openingTime) openingTime = parsed.openingTime;
    if (!closingTime) closingTime = parsed.closingTime;
  }
  const timing = formatStoreTiming(openingTime, closingTime) || rawTiming;
  const phone = cleanPhone(input.phone || '');
  const address = cleanSingleLine(input.address || '', 220);
  const tagline = cleanSingleLine(input.tagline || '', 160);
  const openDays = Array.isArray(input.openDays)
    ? [...new Set(input.openDays.map(d => cleanSingleLine(d, 10)).filter(d => OPEN_DAYS_ALLOWED.has(d)))]
    : (mp.stores[storeUser.id]?.openDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

  if (storeName.length < 2) {
    const err = new Error('Store Name must be at least 2 characters.');
    err.status = 400;
    throw err;
  }
  if ((!openingTime || !closingTime) && timing.length < 3) {
    const err = new Error('Please set both opening time and closing time.');
    err.status = 400;
    throw err;
  }
  if (!phone) {
    const err = new Error('Please enter a store phone number so users can reach you.');
    err.status = 400;
    throw err;
  }

  const now = new Date().toISOString();
  mp.stores[storeUser.id] = {
    storeUserId: storeUser.id,
    storeCode: String(storeUser.storeId || storeUser.employeeId || ''),
    storeName,
    openingTime,
    closingTime,
    timing,
    openDays: openDays.length ? openDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    phone,
    address,
    tagline,
    updatedAt: now
  };
  return getStoreProfile(db, storeUser);
}

function createProduct(db, storeUser, input = {}) {
  const mp = ensureMarketplaceState(db);
  if (mp.products.length >= MAX_PRODUCTS) {
    const err = new Error('Maximum product limit reached.');
    err.status = 400;
    throw err;
  }
  const name = cleanSingleLine(input.name, 120);
  if (name.length < 2) {
    const err = new Error('Product name must be at least 2 characters.');
    err.status = 400;
    throw err;
  }
  const category = cleanSingleLine(input.category || 'General', 60) || 'General';
  const price = cleanPrice(input.price, true);
  const unit = cleanSingleLine(input.unit || 'pc', 24) || 'pc';
  const stockQty = cleanInt(input.stockQty, { min: 0, max: 1000000, fallback: 0 });
  const lowStockThreshold = cleanInt(input.lowStockThreshold, { min: 1, max: 1000, fallback: 5 });
  const isNewArrival = Boolean(input.isNewArrival);
  const description = cleanText(input.description || '', 800);
  const imageData = validateImageDataUrl(input.imageData);
  const now = new Date().toISOString();

  const product = {
    id: 'prd-' + crypto.randomUUID(),
    storeUserId: storeUser.id,
    name,
    category,
    price,
    currency: 'INR',
    unit,
    stockQty,
    lowStockThreshold,
    stockStatus: stockStatusFor(stockQty, lowStockThreshold),
    isNewArrival,
    description,
    imageData,
    likes: [],
    comments: [],
    createdAt: now,
    updatedAt: now
  };
  mp.products.unshift(product);
  return product;
}

function updateProduct(db, storeUser, productId, input = {}) {
  const mp = ensureMarketplaceState(db);
  const product = mp.products.find(p => p && p.id === productId);
  if (!product) {
    const err = new Error('Product not found.');
    err.status = 404;
    throw err;
  }
  if (product.storeUserId !== storeUser.id && storeUser.role !== 'Admin') {
    const err = new Error('You can only manage your own store products.');
    err.status = 403;
    throw err;
  }
  if (Object.hasOwn(input, 'name')) {
    const name = cleanSingleLine(input.name, 120);
    if (name.length < 2) {
      const err = new Error('Product name must be at least 2 characters.');
      err.status = 400;
      throw err;
    }
    product.name = name;
  }
  if (Object.hasOwn(input, 'category')) product.category = cleanSingleLine(input.category || 'General', 60) || 'General';
  if (Object.hasOwn(input, 'price')) product.price = cleanPrice(input.price, true);
  if (Object.hasOwn(input, 'unit')) product.unit = cleanSingleLine(input.unit || 'pc', 24) || 'pc';
  if (Object.hasOwn(input, 'stockQty')) product.stockQty = cleanInt(input.stockQty, { min: 0, max: 1000000, fallback: product.stockQty });
  if (Object.hasOwn(input, 'lowStockThreshold')) product.lowStockThreshold = cleanInt(input.lowStockThreshold, { min: 1, max: 1000, fallback: product.lowStockThreshold || 5 });
  if (Object.hasOwn(input, 'stockDelta')) {
    const delta = cleanInt(input.stockDelta, { min: -100000, max: 100000, fallback: 0 });
    product.stockQty = Math.max(0, Math.min(1000000, product.stockQty + delta));
  }
  if (Object.hasOwn(input, 'isNewArrival')) product.isNewArrival = Boolean(input.isNewArrival);
  if (Object.hasOwn(input, 'description')) product.description = cleanText(input.description || '', 800);
  if (Object.hasOwn(input, 'imageData')) product.imageData = validateImageDataUrl(input.imageData);
  product.stockStatus = stockStatusFor(product.stockQty, product.lowStockThreshold);
  product.updatedAt = new Date().toISOString();
  return product;
}

function deleteProduct(db, storeUser, productId) {
  const mp = ensureMarketplaceState(db);
  const idx = mp.products.findIndex(p => p && p.id === productId);
  if (idx < 0) {
    const err = new Error('Product not found.');
    err.status = 404;
    throw err;
  }
  if (mp.products[idx].storeUserId !== storeUser.id && storeUser.role !== 'Admin') {
    const err = new Error('You can only delete your own store products.');
    err.status = 403;
    throw err;
  }
  const [removed] = mp.products.splice(idx, 1);
  return removed;
}

function createQuotation(db, storeUser, input = {}) {
  const mp = ensureMarketplaceState(db);
  if (mp.quotations.length >= MAX_QUOTATIONS) {
    const err = new Error('Maximum quotation limit reached.');
    err.status = 400;
    throw err;
  }
  const productId = cleanSingleLine(input.productId || '', 80);
  let linkedProduct = null;
  if (productId) {
    linkedProduct = mp.products.find(p => p && p.id === productId && p.storeUserId === storeUser.id) || null;
    if (!linkedProduct) {
      const err = new Error('Selected product was not found in your store.');
      err.status = 404;
      throw err;
    }
  }
  const title = cleanSingleLine(input.title || (linkedProduct ? linkedProduct.name : ''), 140);
  if (title.length < 2) {
    const err = new Error('Quotation title must be at least 2 characters.');
    err.status = 400;
    throw err;
  }
  const unitPrice = cleanPrice(input.unitPrice, false);
  const minQty = cleanInt(input.minQty, { min: 1, max: 100000, fallback: 1 });
  const unit = cleanSingleLine(input.unit || (linkedProduct ? linkedProduct.unit : 'pc'), 24) || 'pc';
  const bulkNote = cleanSingleLine(input.bulkNote || '', 160);
  const validUntil = cleanDateOnly(input.validUntil);
  const notes = cleanText(input.notes || '', 600);
  const status = QUOTATION_STATUSES.has(input.status) ? input.status : 'active';
  const now = new Date().toISOString();

  const quotation = {
    id: 'quo-' + crypto.randomUUID(),
    storeUserId: storeUser.id,
    productId: linkedProduct ? linkedProduct.id : '',
    title,
    unitPrice,
    currency: 'INR',
    minQty,
    unit,
    bulkNote,
    validUntil,
    notes,
    status,
    createdAt: now,
    updatedAt: now
  };
  mp.quotations.unshift(quotation);
  return quotation;
}

function updateQuotation(db, storeUser, quotationId, input = {}) {
  const mp = ensureMarketplaceState(db);
  const q = mp.quotations.find(item => item && item.id === quotationId);
  if (!q) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }
  if (q.storeUserId !== storeUser.id && storeUser.role !== 'Admin') {
    const err = new Error('You can only edit your own store quotations.');
    err.status = 403;
    throw err;
  }
  if (Object.hasOwn(input, 'title')) {
    const t = cleanSingleLine(input.title, 140);
    if (t.length < 2) { const err = new Error('Quotation title must be at least 2 characters.'); err.status = 400; throw err; }
    q.title = t;
  }
  if (Object.hasOwn(input, 'unitPrice')) q.unitPrice = cleanPrice(input.unitPrice, false);
  if (Object.hasOwn(input, 'minQty')) q.minQty = cleanInt(input.minQty, { min: 1, max: 100000, fallback: q.minQty || 1 });
  if (Object.hasOwn(input, 'unit')) q.unit = cleanSingleLine(input.unit || 'pc', 24) || 'pc';
  if (Object.hasOwn(input, 'bulkNote')) q.bulkNote = cleanSingleLine(input.bulkNote || '', 160);
  if (Object.hasOwn(input, 'validUntil')) q.validUntil = cleanDateOnly(input.validUntil);
  if (Object.hasOwn(input, 'notes')) q.notes = cleanText(input.notes || '', 600);
  if (Object.hasOwn(input, 'status') && QUOTATION_STATUSES.has(input.status)) q.status = input.status;
  q.updatedAt = new Date().toISOString();
  return q;
}

function deleteQuotation(db, storeUser, quotationId) {
  const mp = ensureMarketplaceState(db);
  const idx = mp.quotations.findIndex(item => item && item.id === quotationId);
  if (idx < 0) {
    const err = new Error('Quotation not found.');
    err.status = 404;
    throw err;
  }
  if (mp.quotations[idx].storeUserId !== storeUser.id && storeUser.role !== 'Admin') {
    const err = new Error('You can only delete your own store quotations.');
    err.status = 403;
    throw err;
  }
  const [removed] = mp.quotations.splice(idx, 1);
  return removed;
}

function toggleProductLike(db, viewer, productId) {
  const mp = ensureMarketplaceState(db);
  const product = mp.products.find(p => p && p.id === productId);
  if (!product) {
    const err = new Error('Product post not found.');
    err.status = 404;
    throw err;
  }
  if (!Array.isArray(product.likes)) product.likes = [];
  const idx = product.likes.indexOf(viewer.id);
  let liked = false;
  if (idx >= 0) {
    product.likes.splice(idx, 1);
  } else {
    product.likes.push(viewer.id);
    liked = true;
  }
  return { productId: product.id, liked, likeCount: product.likes.length };
}

function addProductComment(db, viewer, productId, body) {
  const mp = ensureMarketplaceState(db);
  const product = mp.products.find(p => p && p.id === productId);
  if (!product) {
    const err = new Error('Product post not found.');
    err.status = 404;
    throw err;
  }
  const text = cleanText(body, 500);
  if (!text) {
    const err = new Error('Comment cannot be empty.');
    err.status = 400;
    throw err;
  }
  if (!Array.isArray(product.comments)) product.comments = [];
  const authorDisplay = viewer.role === 'Store'
    ? (getStoreProfile(db, viewer).storeName || viewer.name)
    : viewer.name;
  const comment = {
    id: 'cmt-' + crypto.randomUUID(),
    authorId: viewer.id,
    authorName: cleanSingleLine(authorDisplay, 100),
    authorRole: viewer.role,
    body: text,
    createdAt: new Date().toISOString()
  };
  product.comments.push(comment);
  if (product.comments.length > MAX_COMMENTS_PER_PRODUCT) {
    product.comments = product.comments.slice(-MAX_COMMENTS_PER_PRODUCT);
  }
  return { productId: product.id, comment };
}

function deleteProductComment(db, viewer, productId, commentId) {
  const mp = ensureMarketplaceState(db);
  const product = mp.products.find(p => p && p.id === productId);
  if (!product || !Array.isArray(product.comments)) {
    const err = new Error('Comment not found.');
    err.status = 404;
    throw err;
  }
  const idx = product.comments.findIndex(c => c && c.id === commentId);
  if (idx < 0) {
    const err = new Error('Comment not found.');
    err.status = 404;
    throw err;
  }
  const comment = product.comments[idx];
  const allowed = comment.authorId === viewer.id
    || viewer.role === 'Admin'
    || product.storeUserId === viewer.id;
  if (!allowed) {
    const err = new Error('You do not have permission to delete this comment.');
    err.status = 403;
    throw err;
  }
  product.comments.splice(idx, 1);
  return { productId: product.id, commentId };
}

function createProductRequest(db, viewer, input = {}) {
  const mp = ensureMarketplaceState(db);
  if (mp.requests.length >= MAX_REQUESTS) {
    const err = new Error('Maximum product request limit reached.');
    err.status = 400;
    throw err;
  }
  const productName = cleanSingleLine(input.productName, 140);
  if (productName.length < 2) {
    const err = new Error('Please specify the product name you want to request.');
    err.status = 400;
    throw err;
  }
  const storeUserId = cleanSingleLine(input.storeUserId || '', 80);
  if (storeUserId) {
    const exists = (Array.isArray(db.users) ? db.users : []).some(u => u && u.id === storeUserId && u.role === 'Store' && u.enabled !== false);
    if (!exists) {
      const err = new Error('Selected store was not found.');
      err.status = 404;
      throw err;
    }
  }
  const productId = cleanSingleLine(input.productId || '', 80);
  const quantity = cleanInt(input.quantity, { min: 1, max: 100000, fallback: 1 });
  const notes = cleanText(input.notes || '', 600);
  const now = new Date().toISOString();

  const reqObj = {
    id: 'mreq-' + crypto.randomUUID(),
    storeUserId,
    productId,
    productName,
    quantity,
    notes,
    requesterId: viewer.id,
    requesterName: cleanSingleLine(viewer.name, 100),
    requesterInitials: cleanSingleLine(viewer.initials || '', 6),
    status: 'open',
    replies: [],
    restockedAt: '',
    restockedByStoreId: '',
    createdAt: now,
    updatedAt: now
  };
  mp.requests.unshift(reqObj);
  return reqObj;
}

function replyProductRequest(db, actor, requestId, input = {}) {
  const mp = ensureMarketplaceState(db);
  const item = mp.requests.find(r => r && r.id === requestId);
  if (!item) {
    const err = new Error('Product request not found.');
    err.status = 404;
    throw err;
  }
  if (actor.role !== 'Store' && actor.role !== 'Admin') {
    const err = new Error('Only a Store manager can reply to product requests.');
    err.status = 403;
    throw err;
  }
  if (actor.role === 'Store' && item.storeUserId && item.storeUserId !== actor.id) {
    const err = new Error('This request was sent to a different store.');
    err.status = 403;
    throw err;
  }
  const message = cleanText(input.message || '', 500);
  const nextStatus = REQUEST_STATUSES.has(input.status) ? input.status : (input.markRestocked ? 'restocked' : item.status);
  const markedRestocked = nextStatus === 'restocked' || Boolean(input.markRestocked);
  if (!message && !markedRestocked && nextStatus === item.status) {
    const err = new Error('Please enter a reply or update the request status.');
    err.status = 400;
    throw err;
  }

  const now = new Date().toISOString();
  const storeProfile = actor.role === 'Store' ? getStoreProfile(db, actor) : null;
  const senderName = storeProfile ? (storeProfile.storeName || actor.name) : actor.name;
  const replyText = message || (markedRestocked ? `${item.productName} has been restocked and is available now!` : `Status updated to ${nextStatus.replace('_', ' ')}.`);

  if (!Array.isArray(item.replies)) item.replies = [];
  item.replies.push({
    id: 'mrep-' + crypto.randomUUID(),
    authorId: actor.id,
    authorName: cleanSingleLine(senderName, 100),
    authorRole: actor.role,
    storeUserId: actor.role === 'Store' ? actor.id : '',
    message: replyText,
    markedRestocked,
    createdAt: now
  });
  if (item.replies.length > 50) item.replies = item.replies.slice(-50);
  item.status = markedRestocked ? 'restocked' : nextStatus;
  if (markedRestocked) {
    item.restockedAt = now;
    item.restockedByStoreId = actor.role === 'Store' ? actor.id : '';
  }
  item.updatedAt = now;
  return { request: item, replyText, senderName, markedRestocked };
}

module.exports = {
  REQUEST_STATUSES,
  QUOTATION_STATUSES,
  emptyMarketplace,
  normalizeMarketplace,
  ensureMarketplaceState,
  stockStatusFor,
  getStoreProfile,
  publicStoreSummary,
  buildStorePortalPayload,
  buildMarketplaceFeedPayload,
  updateStoreProfile,
  createProduct,
  updateProduct,
  deleteProduct,
  createQuotation,
  updateQuotation,
  deleteQuotation,
  toggleProductLike,
  addProductComment,
  deleteProductComment,
  createProductRequest,
  replyProductRequest,
  cleanTimeHHMM,
  formatStoreTiming
};
