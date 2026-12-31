'use strict';

function parsePaginationQuery(query = {}, { defaultLimit = 50, maxLimit = 200 } = {}) {
  const hasExplicit = query && (query.page !== undefined || query.limit !== undefined || query.offset !== undefined);
  const rawLimit = Number.parseInt(String(query?.limit ?? defaultLimit), 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(maxLimit, rawLimit) : defaultLimit;
  const rawPage = Number.parseInt(String(query?.page ?? '1'), 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const rawOffset = Number.parseInt(String(query?.offset ?? ''), 10);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : (page - 1) * limit;
  return { hasExplicit, page, limit, offset };
}

function paginateArray(items, query = {}, options = {}) {
  const source = Array.isArray(items) ? items : [];
  const total = source.length;
  const { hasExplicit, page, limit, offset } = parsePaginationQuery(query, options);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const safeOffset = query && query.offset !== undefined ? Math.min(offset, total) : (safePage - 1) * limit;
  const slice = source.slice(safeOffset, safeOffset + limit);
  const hasMore = safeOffset + slice.length < total;
  return {
    isPaginatedRequest: hasExplicit,
    items: slice,
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
      hasMore,
      nextPage: hasMore ? safePage + 1 : null
    }
  };
}

function applyPaginationHeaders(res, pagination) {
  if (!res || !pagination || typeof res.setHeader !== 'function') return;
  res.setHeader('X-Total-Count', String(pagination.total));
  res.setHeader('X-Page', String(pagination.page));
  res.setHeader('X-Limit', String(pagination.limit));
  res.setHeader('X-Total-Pages', String(pagination.totalPages));
  res.setHeader('X-Has-More', String(Boolean(pagination.hasMore)));
}

module.exports = { parsePaginationQuery, paginateArray, applyPaginationHeaders };
