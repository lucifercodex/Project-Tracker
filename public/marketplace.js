/* FiberOps Nearest Store & Marketplace Module */
(function () {
  'use strict';

  const mpState = {
    storeData: null,
    storeLoaded: false,
    storeLoading: false,
    storeProductSearch: '',
    storeProductFilter: 'all',
    storeRequestFilter: 'all',
    feedData: null,
    feedLoaded: false,
    feedLoading: false,
    feedTab: 'all',
    feedSearch: '',
    feedStoreId: '',
    openCommentProductIds: new Set(),
    lastError: ''
  };

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const CATEGORIES = ['General', 'Electronics', 'Hardware', 'Cables & Fiber', 'Stationery', 'Tools', 'Accessories', 'Refreshments', 'Safety Gear', 'Other'];

  function safeEsc(val) {
    if (typeof esc === 'function') return esc(val);
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeImgSrc(raw) {
    const str = typeof raw === 'string' ? raw.trim() : '';
    if (!str) return '';
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(str) ? str : '';
  }

  function safeTelHref(phone) {
    const cleaned = String(phone || '').replace(/[^\d+]/g, '');
    return cleaned.length >= 5 ? `tel:${cleaned}` : '';
  }

  function safeToast(msg, type = 'success') {
    if (typeof showToast === 'function') showToast(msg, type);
  }

  function fmtPrice(amount, currency = 'INR') {
    const num = Number(amount || 0);
    const sym = currency === 'USD' ? '$' : '₹';
    return `${sym}${num.toLocaleString('en-IN', { minimumFractionDigits: num % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
  }

  function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  function stockBadgeMarkup(status, qty) {
    if (status === 'out_of_stock' || Number(qty) <= 0) {
      return `<span class="mp-stock mp-stock-out"><span class="mp-dot"></span>Out of Stock</span>`;
    }
    if (status === 'low_stock') {
      return `<span class="mp-stock mp-stock-low"><span class="mp-dot"></span>Low Stock · ${Number(qty)}</span>`;
    }
    return `<span class="mp-stock mp-stock-in"><span class="mp-dot"></span>In Stock · ${Number(qty)}</span>`;
  }

  function reqStatusBadge(status) {
    const map = {
      open: ['Open', 'is-open'],
      in_progress: ['In Progress', 'is-progress'],
      restocked: ['Restocked', 'is-restocked'],
      unavailable: ['Unavailable', 'is-out']
    };
    const [label, cls] = map[status] || ['Open', 'is-open'];
    return `<span class="mp-req-status ${cls}">${label}</span>`;
  }

  function currentUser() {
    return typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  }

  function rerender() {
    if (typeof render === 'function') render();
  }

  function mpDebounce(fn, waitMs = 180) {
    let timer = null;
    return function (...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, waitMs);
    };
  }

  function rerenderKeepingSearchFocus(inputId, sourceInput) {
    const wasFocused = Boolean(sourceInput && document.activeElement === sourceInput);
    const pos = wasFocused && typeof sourceInput.selectionStart === 'number' ? sourceInput.selectionStart : null;
    rerender();
    if (!wasFocused) return;
    const next = document.getElementById(inputId);
    if (!next) return;
    next.focus({ preventScroll: true });
    if (pos !== null && typeof next.setSelectionRange === 'function') {
      const safePos = Math.min(pos, (next.value || '').length);
      try { next.setSelectionRange(safePos, safePos); } catch (_) {}
    }
  }

  function refreshIcons(root) {
    if (window.lucide && root) {
      try { lucide.createIcons({ nodes: [root] }); } catch (_) {}
    }
  }

  async function api(url, options = {}) {
    if (typeof apiRequest === 'function') return apiRequest(url, options);
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
    return data;
  }

  async function loadStorePortal(force = false) {
    if (mpState.storeLoading && !force) return;
    mpState.storeLoading = true;
    mpState.lastError = '';
    try {
      const data = await api('/api/marketplace/store');
      mpState.storeData = data;
      mpState.storeLoaded = true;
    } catch (err) {
      mpState.lastError = err.message || 'Unable to load store portal.';
      safeToast(mpState.lastError, 'error');
    } finally {
      mpState.storeLoading = false;
      const u = currentUser();
      if (u && u.role === 'Store') rerender();
    }
  }

  async function loadMarketplaceFeed(force = false) {
    if (mpState.feedLoading && !force) return;
    mpState.feedLoading = true;
    mpState.lastError = '';
    try {
      const data = await api('/api/marketplace/feed');
      mpState.feedData = data;
      mpState.feedLoaded = true;
    } catch (err) {
      mpState.lastError = err.message || 'Unable to load Marketplace.';
      safeToast(mpState.lastError, 'error');
    } finally {
      mpState.feedLoading = false;
      if (typeof state === 'object' && state && state.activeTab === 'marketplace') rerender();
    }
  }

  function handleSocketSync() {
    const u = currentUser();
    if (!u) return;
    if (u.role === 'Store') {
      void loadStorePortal(true);
    } else if (typeof state === 'object' && state && state.activeTab === 'marketplace') {
      void loadMarketplaceFeed(true);
    } else {
      mpState.feedLoaded = false;
    }
  }

  function resetState() {
    mpState.storeData = null;
    mpState.storeLoaded = false;
    mpState.storeLoading = false;
    mpState.feedData = null;
    mpState.feedLoaded = false;
    mpState.feedLoading = false;
    mpState.openCommentProductIds.clear();
  }

  function resizeImageFileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file) return resolve('');
      if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type || '')) {
        return reject(new Error('Please choose a PNG, JPG, WebP, or GIF image.'));
      }
      if (file.size > 10 * 1024 * 1024) {
        return reject(new Error('Image must be smaller than 10 MB.'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          const maxDim = 860;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = Math.min(maxDim / width, maxDim / height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          let out = canvas.toDataURL('image/webp', 0.82);
          if (out.startsWith('data:image/webp') && out.length > 1.8 * 1024 * 1024) {
            out = canvas.toDataURL('image/webp', 0.66);
          }
          if (!out.startsWith('data:image/webp')) {
            out = canvas.toDataURL('image/jpeg', 0.82);
          }
          if (out.length > 1.8 * 1024 * 1024) {
            out = canvas.toDataURL('image/jpeg', 0.68);
          }
          resolve(out);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  // =========================================================================
  // STORE OPERATOR PORTAL RENDERERS
  // =========================================================================
  function ensureStoreLoaded() {
    if (!mpState.storeLoaded && !mpState.storeLoading) {
      setTimeout(() => { void loadStorePortal(true); }, 0);
    }
  }

  function renderMarketplaceSkeletonCards(count = 6) {
    return `
      <div class="mp-kpi-grid" aria-hidden="true">
        ${Array.from({ length: 4 }).map(() => `
          <div class="mp-kpi-card space-y-2.5">
            <span class="fiber-skeleton fiber-skeleton-line w-24"></span>
            <span class="fiber-skeleton h-7 w-16"></span>
            <span class="fiber-skeleton fiber-skeleton-line w-28 opacity-75"></span>
          </div>
        `).join('')}
      </div>
      <div class="mp-product-grid mt-4" aria-hidden="true">
        ${Array.from({ length: count }).map(() => `
          <div class="fiber-skeleton-card space-y-3">
            <span class="fiber-skeleton h-36 w-full rounded-xl"></span>
            <div class="flex items-center justify-between gap-2">
              <span class="fiber-skeleton fiber-skeleton-line w-32"></span>
              <span class="fiber-skeleton fiber-skeleton-badge"></span>
            </div>
            <span class="fiber-skeleton fiber-skeleton-line w-3/4 opacity-80"></span>
            <span class="fiber-skeleton fiber-skeleton-line w-1/2 opacity-70"></span>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderStoreLoadingShell(title) {
    return `
      <div class="mp-page">
        <div class="mp-hero">
          <div>
            <p class="mp-kicker">Store Operator Portal</p>
            <h2 class="mp-title">${safeEsc(title)}</h2>
          </div>
        </div>
        ${mpState.lastError ? `
          <div class="mp-empty">
            <p class="text-rose-500 font-semibold">${safeEsc(mpState.lastError)}</p>
          </div>
        ` : renderMarketplaceSkeletonCards(6)}
      </div>
    `;
  }

  function renderStoreProfileWarning(profile) {
    if (!profile || profile.isComplete) return '';
    return `
      <div class="mp-setup-banner">
        <div class="min-w-0">
          <strong>Complete your store profile for shoppers</strong>
          <p>Add your Store Name, Opening Time, Closing Time, and Phone Number so users can contact and visit your store easily.</p>
        </div>
        <button type="button" data-store-nav="store-profile" class="mp-btn mp-btn-primary shrink-0">
          <i data-lucide="store" class="w-4 h-4"></i><span>Complete Profile</span>
        </button>
      </div>
    `;
  }

  function renderStoreDashboardTab() {
    ensureStoreLoaded();
    if (!mpState.storeLoaded || !mpState.storeData) return renderStoreLoadingShell('Store Dashboard');
    const { profile, stats, requests, products } = mpState.storeData;
    const openReqs = (requests || []).filter(r => r.status === 'open' || r.status === 'in_progress').slice(0, 4);
    const lowStock = (products || []).filter(p => p.stockStatus !== 'in_stock').slice(0, 4);
    const telHref = safeTelHref(profile.phone);

    return `
      <div class="mp-page">
        <section class="mp-hero">
          <div class="min-w-0">
            <p class="mp-kicker">Store ID · ${safeEsc(profile.storeCode || 'STORE')}</p>
            <h2 class="mp-title">${safeEsc(profile.storeName || 'Your Store')}</h2>
            <p class="mp-subtitle">
              ${profile.timing ? `<span><i data-lucide="clock-3" class="w-3.5 h-3.5 inline-block mr-1 -mt-0.5"></i>${safeEsc(profile.timing)}</span>` : '<span>Timing not set yet</span>'}
              ${profile.phone ? ` · <a href="${safeEsc(telHref)}" class="mp-link"><i data-lucide="phone" class="w-3.5 h-3.5 inline-block mr-1 -mt-0.5"></i>${safeEsc(profile.phone)}</a>` : ''}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" id="mp-open-add-product" class="mp-btn mp-btn-primary"><i data-lucide="plus" class="w-4 h-4"></i><span>Add Product</span></button>
            <button type="button" id="mp-open-add-quotation" class="mp-btn mp-btn-secondary"><i data-lucide="file-text" class="w-4 h-4"></i><span>New Quotation</span></button>
          </div>
        </section>

        ${renderStoreProfileWarning(profile)}

        <section class="mp-kpi-grid" aria-label="Store metrics">
          <div class="mp-kpi-card">
            <span class="mp-kpi-label">Total Products</span>
            <strong class="mp-kpi-val">${stats.totalProducts}</strong>
            <span class="mp-kpi-sub">${stats.inStock} in stock</span>
          </div>
          <div class="mp-kpi-card">
            <span class="mp-kpi-label">Low / Out of Stock</span>
            <strong class="mp-kpi-val ${stats.lowStock + stats.outOfStock > 0 ? 'text-rose-500' : ''}">${stats.lowStock + stats.outOfStock}</strong>
            <span class="mp-kpi-sub">${stats.outOfStock} out · ${stats.lowStock} low</span>
          </div>
          <div class="mp-kpi-card">
            <span class="mp-kpi-label">New Arrivals</span>
            <strong class="mp-kpi-val text-blue-500">${stats.newArrivals}</strong>
            <span class="mp-kpi-sub">${stats.activeQuotations} active quotes</span>
          </div>
          <div class="mp-kpi-card">
            <span class="mp-kpi-label">Open Requests</span>
            <strong class="mp-kpi-val ${stats.openRequests > 0 ? 'text-amber-500' : ''}">${stats.openRequests}</strong>
            <span class="mp-kpi-sub">${stats.totalLikes} likes · ${stats.totalComments} comments</span>
          </div>
        </section>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section class="mp-panel">
            <div class="mp-panel-head">
              <h3>Pending Product Requests</h3>
              <button type="button" data-store-nav="store-requests" class="mp-link text-xs font-semibold">View all</button>
            </div>
            ${openReqs.length === 0
              ? `<p class="mp-muted text-sm py-6 text-center">No open requests right now.</p>`
              : `<div class="space-y-2.5">${openReqs.map(r => `
                  <div class="mp-list-row">
                    <div class="min-w-0">
                      <p class="font-semibold text-sm truncate">${safeEsc(r.productName)} <span class="mp-muted font-normal">× ${r.quantity}</span></p>
                      <p class="mp-muted text-xs truncate">Requested by ${safeEsc(r.requesterName)} · ${safeEsc(fmtTime(r.createdAt))}</p>
                    </div>
                    <button type="button" data-store-reply-req="${safeEsc(r.id)}" class="mp-btn mp-btn-sm mp-btn-secondary shrink-0">Reply / Restock</button>
                  </div>
                `).join('')}</div>`
            }
          </section>

          <section class="mp-panel">
            <div class="mp-panel-head">
              <h3>Inventory Alerts</h3>
              <button type="button" data-store-nav="store-products" class="mp-link text-xs font-semibold">Manage inventory</button>
            </div>
            ${lowStock.length === 0
              ? `<p class="mp-muted text-sm py-6 text-center">All products are comfortably stocked.</p>`
              : `<div class="space-y-2.5">${lowStock.map(p => `
                  <div class="mp-list-row">
                    <div class="min-w-0">
                      <p class="font-semibold text-sm truncate">${safeEsc(p.name)}</p>
                      <div class="mt-0.5">${stockBadgeMarkup(p.stockStatus, p.stockQty)}</div>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                      <button type="button" data-store-stock-delta="-1" data-product-id="${safeEsc(p.id)}" class="mp-qty-btn" title="Decrease stock">−</button>
                      <button type="button" data-store-stock-delta="5" data-product-id="${safeEsc(p.id)}" class="mp-btn mp-btn-sm mp-btn-secondary">+5</button>
                    </div>
                  </div>
                `).join('')}</div>`
            }
          </section>
        </div>
      </div>
    `;
  }

  function renderStoreProductsTab() {
    ensureStoreLoaded();
    if (!mpState.storeLoaded || !mpState.storeData) return renderStoreLoadingShell('Products & Inventory');
    const { profile, products } = mpState.storeData;
    const q = mpState.storeProductSearch.trim().toLowerCase();
    const filter = mpState.storeProductFilter;
    const filtered = (products || []).filter(p => {
      if (filter === 'new' && !p.isNewArrival) return false;
      if (filter === 'in_stock' && p.stockStatus !== 'in_stock') return false;
      if (filter === 'low_stock' && p.stockStatus !== 'low_stock') return false;
      if (filter === 'out_of_stock' && p.stockStatus !== 'out_of_stock') return false;
      if (q && !`${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)) return false;
      return true;
    });

    return `
      <div class="mp-page">
        <section class="mp-hero">
          <div>
            <p class="mp-kicker">Store Catalog</p>
            <h2 class="mp-title">Products &amp; Inventory</h2>
            <p class="mp-subtitle">Publish products, images, pricing, new arrivals, and keep live stock updated.</p>
          </div>
          <button type="button" id="mp-open-add-product" class="mp-btn mp-btn-primary shrink-0"><i data-lucide="plus" class="w-4 h-4"></i><span>Add Product</span></button>
        </section>

        ${renderStoreProfileWarning(profile)}

        <div class="mp-toolbar">
          <div class="mp-search-wrap mp-search-wrap--sm">
            <i data-lucide="search" class="w-4 h-4 mp-search-icon"></i>
            <input id="mp-store-product-search" type="search" value="${safeEsc(mpState.storeProductSearch)}" placeholder="Search products or category…" class="mp-input" />
          </div>
          <div class="mp-seg" role="tablist" aria-label="Inventory filter">
            ${[['all', 'All'], ['new', 'New Arrivals'], ['in_stock', 'In Stock'], ['low_stock', 'Low'], ['out_of_stock', 'Out']].map(([k, lbl]) => `
              <button type="button" data-store-prod-filter="${k}" class="mp-seg-btn ${filter === k ? 'is-active' : ''}">${lbl}</button>
            `).join('')}
          </div>
        </div>

        ${filtered.length === 0 ? `
          <div class="mp-empty">
            <i data-lucide="package-plus" class="w-8 h-8 opacity-60"></i>
            <p class="font-semibold">No products yet</p>
            <span class="mp-muted text-sm">Add your first item to showcase it in the Marketplace for all users.</span>
          </div>
        ` : `
          <div class="mp-product-grid">
            ${filtered.map(p => {
              const img = safeImgSrc(p.imageData);
              const commentsOpen = mpState.openCommentProductIds.has(p.id);
              return `
                <article class="mp-card">
                  <div class="mp-card-media">
                    ${img ? `<img src="${img}" alt="${safeEsc(p.name)}" loading="lazy" decoding="async" />` : `<div class="mp-card-media-empty"><i data-lucide="package" class="w-8 h-8"></i></div>`}
                    ${p.isNewArrival ? `<span class="mp-badge-new">New Arrival</span>` : ''}
                  </div>
                  <div class="mp-card-body">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <p class="mp-cat">${safeEsc(p.category)}</p>
                        <h3 class="mp-card-title truncate">${safeEsc(p.name)}</h3>
                      </div>
                      <p class="mp-price shrink-0">${fmtPrice(p.price, p.currency)}<span class="mp-unit">/${safeEsc(p.unit)}</span></p>
                    </div>
                    ${p.description ? `<p class="mp-desc">${safeEsc(p.description)}</p>` : ''}
                    <div class="flex items-center justify-between gap-2 pt-1">
                      ${stockBadgeMarkup(p.stockStatus, p.stockQty)}
                      <div class="flex items-center gap-1">
                        <button type="button" data-store-stock-delta="-1" data-product-id="${safeEsc(p.id)}" class="mp-qty-btn" title="Decrease stock">−</button>
                        <span class="text-xs font-bold tabular-nums w-8 text-center">${p.stockQty}</span>
                        <button type="button" data-store-stock-delta="1" data-product-id="${safeEsc(p.id)}" class="mp-qty-btn" title="Increase stock">+</button>
                      </div>
                    </div>
                    <div class="mp-card-foot">
                      <div class="flex items-center gap-3 text-xs mp-muted">
                        <span class="inline-flex items-center gap-1"><i data-lucide="heart" class="w-3.5 h-3.5"></i>${p.likeCount || 0}</span>
                        <button type="button" data-mp-toggle-comments="${safeEsc(p.id)}" class="inline-flex items-center gap-1 hover:text-blue-500 cursor-pointer"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i>${(p.comments || []).length}</button>
                      </div>
                      <div class="flex items-center gap-1">
                        <button type="button" data-store-edit-product="${safeEsc(p.id)}" class="mp-icon-btn" title="Edit product" aria-label="Edit product"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                        <button type="button" data-store-del-product="${safeEsc(p.id)}" class="mp-icon-btn is-danger" title="Delete product" aria-label="Delete product"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                      </div>
                    </div>
                    ${commentsOpen ? renderCommentsSection(p, true) : ''}
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  function renderStoreQuotationsTab() {
    ensureStoreLoaded();
    if (!mpState.storeLoaded || !mpState.storeData) return renderStoreLoadingShell('Quotations');
    const { quotations, products } = mpState.storeData;
    const prodMap = new Map((products || []).map(p => [p.id, p]));

    return `
      <div class="mp-page">
        <section class="mp-hero">
          <div>
            <p class="mp-kicker">Pricing &amp; Bulk Quotes</p>
            <h2 class="mp-title">Quotations</h2>
            <p class="mp-subtitle">Share custom product quotations, minimum quantities, and validity dates with users.</p>
          </div>
          <button type="button" id="mp-open-add-quotation" class="mp-btn mp-btn-primary shrink-0"><i data-lucide="plus" class="w-4 h-4"></i><span>New Quotation</span></button>
        </section>

        ${(quotations || []).length === 0 ? `
          <div class="mp-empty">
            <i data-lucide="file-text" class="w-8 h-8 opacity-60"></i>
            <p class="font-semibold">No quotations added yet</p>
            <span class="mp-muted text-sm">Publish pricing quotes for single or bulk orders.</span>
          </div>
        ` : `
          <div class="mp-quote-grid">
            ${quotations.map(q => {
              const linked = q.productId ? prodMap.get(q.productId) : null;
              return `
                <article class="mp-panel mp-quote-card">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <span class="mp-cat">${safeEsc(q.status.toUpperCase())}${q.validUntil ? ` · Valid till ${safeEsc(q.validUntil)}` : ''}</span>
                      <h3 class="mp-card-title mt-0.5">${safeEsc(q.title)}</h3>
                      ${linked ? `<p class="mp-muted text-xs mt-0.5">Linked product: ${safeEsc(linked.name)}</p>` : ''}
                    </div>
                    <p class="mp-price shrink-0">${fmtPrice(q.unitPrice, q.currency)}<span class="mp-unit">/${safeEsc(q.unit)}</span></p>
                  </div>
                  <div class="text-xs mp-muted mt-2 space-y-1">
                    <p>Min Qty: <strong class="text-current">${q.minQty} ${safeEsc(q.unit)}</strong>${q.bulkNote ? ` · ${safeEsc(q.bulkNote)}` : ''}</p>
                    ${q.notes ? `<p class="mp-desc">${safeEsc(q.notes)}</p>` : ''}
                  </div>
                  <div class="flex items-center justify-end gap-1.5 mt-3 pt-2.5 border-t border-slate-500/15">
                    <button type="button" data-store-edit-quote="${safeEsc(q.id)}" class="mp-btn mp-btn-sm mp-btn-secondary"><i data-lucide="pencil" class="w-3.5 h-3.5"></i><span>Edit</span></button>
                    <button type="button" data-store-del-quote="${safeEsc(q.id)}" class="mp-icon-btn is-danger" title="Delete quotation" aria-label="Delete quotation"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  function renderStoreRequestsTab() {
    ensureStoreLoaded();
    if (!mpState.storeLoaded || !mpState.storeData) return renderStoreLoadingShell('Product Requests');
    const { requests } = mpState.storeData;
    const filter = mpState.storeRequestFilter;
    const filtered = (requests || []).filter(r => {
      if (filter === 'open') return r.status === 'open' || r.status === 'in_progress';
      if (filter === 'restocked') return r.status === 'restocked';
      return true;
    });

    return `
      <div class="mp-page">
        <section class="mp-hero">
          <div>
            <p class="mp-kicker">Customer Demand</p>
            <h2 class="mp-title">Product Requests</h2>
            <p class="mp-subtitle">Reply to user requests and mark items as restocked to notify them automatically.</p>
          </div>
          <div class="mp-seg">
            ${[['all', 'All'], ['open', 'Pending'], ['restocked', 'Restocked']].map(([k, lbl]) => `
              <button type="button" data-store-req-filter="${k}" class="mp-seg-btn ${filter === k ? 'is-active' : ''}">${lbl}</button>
            `).join('')}
          </div>
        </section>

        ${filtered.length === 0 ? `
          <div class="mp-empty">
            <i data-lucide="inbox" class="w-8 h-8 opacity-60"></i>
            <p class="font-semibold">No requests found</p>
            <span class="mp-muted text-sm">When users ask for out-of-stock or new products, they appear here.</span>
          </div>
        ` : `
          <div class="space-y-3">
            ${filtered.map(r => `
              <article class="mp-panel">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <h3 class="text-sm font-bold">${safeEsc(r.productName)}</h3>
                      <span class="text-xs mp-muted font-semibold">Qty: ${r.quantity}</span>
                      ${reqStatusBadge(r.status)}
                    </div>
                    <p class="text-xs mp-muted mt-1">From <strong>${safeEsc(r.requesterName)}</strong> · ${safeEsc(fmtTime(r.createdAt))}${r.isOpenToAll ? ' · Open to all stores' : ' · Directed to your store'}</p>
                    ${r.notes ? `<p class="text-sm mt-2">${safeEsc(r.notes)}</p>` : ''}
                  </div>
                </div>
                ${(r.replies || []).length ? `
                  <div class="mp-replies-list">
                    ${r.replies.map(rep => `
                      <div class="mp-reply-item">
                        <div class="flex items-center justify-between gap-2 text-xs">
                          <strong>${safeEsc(rep.authorName)}${rep.markedRestocked ? ' · Marked Restocked' : ''}</strong>
                          <span class="mp-muted">${safeEsc(fmtTime(rep.createdAt))}</span>
                        </div>
                        <p class="text-sm mt-0.5">${safeEsc(rep.message)}</p>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
                <form data-store-reply-form="${safeEsc(r.id)}" class="mt-3 flex flex-col sm:flex-row gap-2">
                  <input name="message" placeholder="Write a reply (e.g. Back in stock at 11 AM today)…" class="mp-input flex-1" />
                  <div class="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                    <button type="submit" name="action" value="reply" class="mp-btn mp-btn-secondary flex-1 sm:flex-none">Reply</button>
                    <button type="submit" name="action" value="restocked" class="mp-btn mp-btn-emerald flex-1 sm:flex-none"><i data-lucide="check-circle-2" class="w-4 h-4"></i><span>Mark Restocked</span></button>
                  </div>
                </form>
              </article>
            `).join('')}
          </div>
        `}
      </div>
    `;
  }

  function renderStoreProfileTab() {
    ensureStoreLoaded();
    if (!mpState.storeLoaded || !mpState.storeData) return renderStoreLoadingShell('Store Profile');
    const { profile } = mpState.storeData;
    const activeDays = new Set(Array.isArray(profile.openDays) ? profile.openDays : DAYS.slice(0, 6));

    return `
      <div class="mp-page">
        <section class="mp-hero">
          <div>
            <p class="mp-kicker">Store Feasibility Info</p>
            <h2 class="mp-title">Store Profile</h2>
            <p class="mp-subtitle">Shown on all your Marketplace posts and quotations so users can reach your store easily.</p>
          </div>
        </section>

        <form id="mp-store-profile-form" class="mp-panel max-w-2xl space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label class="block">
              <span class="mp-label">Store ID</span>
              <input value="${safeEsc(profile.storeCode || '')}" disabled class="mp-input opacity-70 font-mono" />
            </label>
            <label class="block">
              <span class="mp-label">Store Name *</span>
              <input name="storeName" required minlength="2" maxlength="120" value="${safeEsc(profile.storeName || '')}" placeholder="e.g. Apex Fiber Supply" class="mp-input" />
            </label>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label class="block">
              <span class="mp-label">Opening Time *</span>
              <input type="time" name="openingTime" required value="${safeEsc(profile.openingTime || '')}" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Closing Time *</span>
              <input type="time" name="closingTime" required value="${safeEsc(profile.closingTime || '')}" class="mp-input" />
            </label>
          </div>
          ${profile.timing ? `<p class="text-xs mp-muted -mt-2">Shown to shoppers as: <strong class="text-current">${safeEsc(profile.timing)}</strong></p>` : ''}
          <label class="block">
            <span class="mp-label">Phone Number *</span>
            <input name="phone" required maxlength="32" value="${safeEsc(profile.phone || '')}" placeholder="e.g. +91 98765 43210" class="mp-input" />
          </label>
          <div>
            <span class="mp-label">Open Days</span>
            <div class="flex flex-wrap gap-1.5 mt-1.5">
              ${DAYS.map(day => `
                <label class="mp-day-chip">
                  <input type="checkbox" name="openDays" value="${day}" ${activeDays.has(day) ? 'checked' : ''} />
                  <span>${day}</span>
                </label>
              `).join('')}
            </div>
          </div>
          <label class="block">
            <span class="mp-label">Address / Landmark</span>
            <input name="address" maxlength="220" value="${safeEsc(profile.address || '')}" placeholder="Near Main Office Gate, Sector 4" class="mp-input" />
          </label>
          <label class="block">
            <span class="mp-label">Short Tagline</span>
            <input name="tagline" maxlength="160" value="${safeEsc(profile.tagline || '')}" placeholder="Fast same-day pickup for cables, adapters & essentials" class="mp-input" />
          </label>
          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="submit" class="mp-btn mp-btn-primary"><i data-lucide="save" class="w-4 h-4"></i><span>Save Store Profile</span></button>
          </div>
        </form>

        <section class="mp-panel max-w-2xl mt-4 space-y-3">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="mp-kicker">Appearance &amp; Experience</p>
              <h3 class="text-base font-bold mt-0.5">Theme, Personalization &amp; Companion</h3>
              <p class="text-xs mp-muted mt-0.5">Switch between Classic and Dynamic Glass, Day and Night modes, accent colors, live atmosphere, and customize your Workspace Companion.</p>
            </div>
          </div>
          <div class="mp-store-actions-row flex flex-wrap items-center gap-2 pt-1">
            <button type="button" id="mp-store-open-personalization" class="mp-btn mp-btn-primary">
              <i data-lucide="palette" class="w-4 h-4"></i><span>Personalization &amp; Themes</span>
            </button>
            <button type="button" id="mp-store-toggle-theme" class="mp-btn mp-btn-secondary">
              <i data-lucide="sun-moon" class="w-4 h-4"></i><span>Day / Night</span>
            </button>
            <button type="button" id="mp-store-toggle-companion" class="mp-btn mp-btn-secondary">
              <i data-lucide="sparkles" class="w-4 h-4"></i><span>Workspace Companion</span>
            </button>
          </div>
        </section>
      </div>
    `;
  }

  // =========================================================================
  // USER MARKETPLACE RENDERER
  // =========================================================================
  function renderCommentsSection(product, isStoreOwnerView = false) {
    const u = currentUser();
    const comments = Array.isArray(product.comments) ? product.comments : [];
    return `
      <div class="mp-comments">
        ${comments.length === 0 ? `<p class="text-xs mp-muted py-1">No comments yet. Be the first to ask or comment.</p>` : `
          <div class="space-y-2 mb-2.5">
            ${comments.map(c => {
              const canDel = u && (c.authorId === u.id || u.role === 'Admin' || (u.role === 'Store' && product.storeUserId === u.id));
              return `
                <div class="mp-comment-item">
                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <strong>${safeEsc(c.authorName)}${c.authorRole === 'Store' ? ' · Store' : ''}</strong>
                    <div class="flex items-center gap-2">
                      <span class="mp-muted">${safeEsc(fmtTime(c.createdAt))}</span>
                      ${canDel ? `<button type="button" data-mp-del-comment="${safeEsc(c.id)}" data-product-id="${safeEsc(product.id)}" class="text-rose-500 hover:underline cursor-pointer">Delete</button>` : ''}
                    </div>
                  </div>
                  <p class="text-xs mt-0.5 leading-relaxed">${safeEsc(c.body)}</p>
                </div>
              `;
            }).join('')}
          </div>
        `}
        <form data-mp-comment-form="${safeEsc(product.id)}" class="flex items-center gap-1.5">
          <input name="body" required maxlength="500" placeholder="${isStoreOwnerView ? 'Reply to customer…' : 'Write a comment or question…'}" class="mp-input py-1.5 text-xs flex-1" />
          <button type="submit" class="mp-btn mp-btn-sm mp-btn-primary shrink-0">Send</button>
        </form>
      </div>
    `;
  }

  function renderMarketplaceTab() {
    if (!mpState.feedLoaded && !mpState.feedLoading) {
      setTimeout(() => { void loadMarketplaceFeed(true); }, 0);
    }
    if (!mpState.feedLoaded || !mpState.feedData) {
      return `
        <div class="mp-page">
          <div class="mp-hero">
            <div>
              <p class="mp-kicker">Nearest Store Brand</p>
              <h2 class="mp-title">Marketplace</h2>
            </div>
          </div>
          ${mpState.lastError ? `
            <div class="mp-empty">
              <p class="text-rose-500 font-semibold">${safeEsc(mpState.lastError)}</p>
            </div>
          ` : renderMarketplaceSkeletonCards(6)}
        </div>
      `;
    }
    const { stores, products, quotations, requests } = mpState.feedData;
    const q = mpState.feedSearch.trim().toLowerCase();
    const selStore = mpState.feedStoreId;
    const tab = mpState.feedTab;

    const filteredProducts = (products || []).filter(p => {
      if (selStore && p.storeUserId !== selStore) return false;
      if (tab === 'new' && !p.isNewArrival) return false;
      if (q && !`${p.name} ${p.category} ${p.description} ${p.storeName}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const filteredQuotes = (quotations || []).filter(item => {
      if (selStore && item.storeUserId !== selStore) return false;
      if (q && !`${item.title} ${item.productName} ${item.bulkNote} ${item.notes} ${item.storeName}`.toLowerCase().includes(q)) return false;
      return true;
    });

    return `
      <div class="mp-page">
        <section class="mp-hero">
          <div>
            <p class="mp-kicker">Nearest Store Brand</p>
            <h2 class="mp-title">Marketplace</h2>
            <p class="mp-subtitle">Browse live store inventory, new arrivals, and quotations. Like, comment, or request products anytime.</p>
          </div>
          <button type="button" id="mp-open-request-modal" class="mp-btn mp-btn-primary shrink-0"><i data-lucide="send" class="w-4 h-4"></i><span>Request Product</span></button>
        </section>

        ${(stores || []).length ? `
          <section class="mp-store-strip custom-scroll" aria-label="Registered stores">
            <button type="button" data-mp-filter-store="" class="mp-store-chip ${!selStore ? 'is-active' : ''}">
              <strong class="text-xs font-bold">All Stores</strong>
              <span class="text-[11px] mp-muted">${stores.length} partner${stores.length === 1 ? '' : 's'}</span>
            </button>
            ${stores.map(s => `
              <button type="button" data-mp-filter-store="${safeEsc(s.storeUserId)}" class="mp-store-chip ${selStore === s.storeUserId ? 'is-active' : ''}">
                <div class="flex items-center gap-1.5 min-w-0">
                  <i data-lucide="store" class="w-3.5 h-3.5 shrink-0"></i>
                  <strong class="text-xs font-bold truncate">${safeEsc(s.storeName)}</strong>
                </div>
                <span class="text-[11px] mp-muted truncate">${safeEsc(s.timing || 'Timing soon')}${s.phone ? ` · ${safeEsc(s.phone)}` : ''}</span>
              </button>
            `).join('')}
          </section>
        ` : ''}

        <div class="mp-toolbar">
          <div class="mp-search-wrap">
            <i data-lucide="search" class="w-4 h-4 mp-search-icon"></i>
            <input id="mp-feed-search" type="search" value="${safeEsc(mpState.feedSearch)}" placeholder="Search products, stores, or quotes…" class="mp-input" />
          </div>
          <div class="mp-seg" role="tablist" aria-label="Marketplace view">
            <button type="button" data-mp-feed-tab="all" class="mp-seg-btn ${tab === 'all' ? 'is-active' : ''}">All Posts (${(products || []).length})</button>
            <button type="button" data-mp-feed-tab="new" class="mp-seg-btn ${tab === 'new' ? 'is-active' : ''}">New Arrivals</button>
            <button type="button" data-mp-feed-tab="quotes" class="mp-seg-btn ${tab === 'quotes' ? 'is-active' : ''}">Quotations (${(quotations || []).length})</button>
            <button type="button" data-mp-feed-tab="requests" class="mp-seg-btn ${tab === 'requests' ? 'is-active' : ''}">Requests (${(requests || []).length})</button>
          </div>
        </div>

        ${tab === 'quotes' ? (
          filteredQuotes.length === 0 ? `<div class="mp-empty"><i data-lucide="file-text" class="w-8 h-8 opacity-60"></i><p class="font-semibold">No quotations posted yet</p></div>` : `
            <div class="mp-quote-grid">
              ${filteredQuotes.map(item => {
                const telHref = safeTelHref(item.storePhone);
                return `
                  <article class="mp-panel mp-quote-card">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <p class="mp-cat">${safeEsc(item.storeName)}${item.validUntil ? ` · Valid till ${safeEsc(item.validUntil)}` : ''}</p>
                        <h3 class="mp-card-title mt-0.5">${safeEsc(item.title)}</h3>
                      </div>
                      <p class="mp-price shrink-0">${fmtPrice(item.unitPrice, item.currency)}<span class="mp-unit">/${safeEsc(item.unit)}</span></p>
                    </div>
                    <p class="text-xs mp-muted mt-2">Min Qty: <strong class="text-current">${item.minQty} ${safeEsc(item.unit)}</strong>${item.bulkNote ? ` · ${safeEsc(item.bulkNote)}` : ''}</p>
                    ${item.notes ? `<p class="mp-desc mt-1.5">${safeEsc(item.notes)}</p>` : ''}
                    <div class="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-500/15 text-xs">
                      <span class="mp-muted">${safeEsc(item.storeTiming || '')}${telHref ? ` · <a href="${safeEsc(telHref)}" class="mp-link font-semibold">${safeEsc(item.storePhone)}</a>` : ''}</span>
                      <button type="button" data-mp-req-product="${safeEsc(item.title)}" data-mp-req-store="${safeEsc(item.storeUserId)}" class="mp-btn mp-btn-sm mp-btn-secondary">Request Item</button>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          `
        ) : tab === 'requests' ? (
          (requests || []).length === 0 ? `
            <div class="mp-empty">
              <i data-lucide="send" class="w-8 h-8 opacity-60"></i>
              <p class="font-semibold">No product requests yet</p>
              <span class="mp-muted text-sm">Need something restocked or sourced? Raise a request to our partner stores.</span>
            </div>
          ` : `
            <div class="space-y-3">
              ${requests.map(r => `
                <article class="mp-panel">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div class="flex flex-wrap items-center gap-2">
                        <h3 class="text-sm font-bold">${safeEsc(r.productName)}</h3>
                        <span class="text-xs mp-muted font-semibold">Qty: ${r.quantity}</span>
                        ${reqStatusBadge(r.status)}
                      </div>
                      <p class="text-xs mp-muted mt-1">Store: <strong>${safeEsc(r.storeName)}</strong> · By ${safeEsc(r.requesterName)} · ${safeEsc(fmtTime(r.createdAt))}</p>
                      ${r.notes ? `<p class="text-sm mt-2">${safeEsc(r.notes)}</p>` : ''}
                    </div>
                  </div>
                  ${(r.replies || []).length ? `
                    <div class="mp-replies-list">
                      ${r.replies.map(rep => `
                        <div class="mp-reply-item ${rep.markedRestocked ? 'is-restocked' : ''}">
                          <div class="flex items-center justify-between gap-2 text-xs">
                            <strong>${safeEsc(rep.authorName)}${rep.markedRestocked ? ' · Restocked!' : ''}</strong>
                            <span class="mp-muted">${safeEsc(fmtTime(rep.createdAt))}</span>
                          </div>
                          <p class="text-sm mt-0.5">${safeEsc(rep.message)}</p>
                        </div>
                      `).join('')}
                    </div>
                  ` : `<p class="text-xs mp-muted mt-2">Waiting for store reply…</p>`}
                </article>
              `).join('')}
            </div>
          `
        ) : (
          filteredProducts.length === 0 ? `
            <div class="mp-empty">
              <i data-lucide="store" class="w-8 h-8 opacity-60"></i>
              <p class="font-semibold">No store posts yet</p>
              <span class="mp-muted text-sm">${(stores || []).length === 0 ? 'An Admin can add a Store account to start posting inventory.' : 'Try clearing your search or choosing another store.'}</span>
            </div>
          ` : `
            <div class="mp-product-grid">
              ${filteredProducts.map(p => {
                const img = safeImgSrc(p.imageData);
                const telHref = safeTelHref(p.storePhone);
                const commentsOpen = mpState.openCommentProductIds.has(p.id);
                return `
                  <article class="mp-card">
                    <div class="mp-card-media">
                      ${img ? `<img src="${img}" alt="${safeEsc(p.name)}" loading="lazy" decoding="async" />` : `<div class="mp-card-media-empty"><i data-lucide="package" class="w-8 h-8"></i></div>`}
                      ${p.isNewArrival ? `<span class="mp-badge-new">New Arrival</span>` : ''}
                    </div>
                    <div class="mp-card-body">
                      <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                          <p class="mp-cat">${safeEsc(p.category)}</p>
                          <h3 class="mp-card-title truncate">${safeEsc(p.name)}</h3>
                        </div>
                        <p class="mp-price shrink-0">${fmtPrice(p.price, p.currency)}<span class="mp-unit">/${safeEsc(p.unit)}</span></p>
                      </div>
                      ${p.description ? `<p class="mp-desc">${safeEsc(p.description)}</p>` : ''}
                      <div class="flex items-center justify-between gap-2 pt-1">
                        ${stockBadgeMarkup(p.stockStatus, p.stockQty)}
                        ${p.stockStatus === 'out_of_stock' ? `<button type="button" data-mp-req-product="${safeEsc(p.name)}" data-mp-req-store="${safeEsc(p.storeUserId)}" class="text-xs font-semibold text-blue-500 hover:underline cursor-pointer">Request Restock</button>` : ''}
                      </div>
                      <div class="mp-store-line">
                        <span class="truncate font-semibold">${safeEsc(p.storeName)}</span>
                        <span class="mp-muted truncate">${safeEsc(p.storeTiming || '')}</span>
                        ${telHref ? `<a href="${safeEsc(telHref)}" class="mp-link ml-auto shrink-0 inline-flex items-center gap-1 font-semibold"><i data-lucide="phone" class="w-3 h-3"></i>${safeEsc(p.storePhone)}</a>` : ''}
                      </div>
                      <div class="mp-card-foot">
                        <div class="flex items-center gap-2">
                          <button type="button" data-mp-like-product="${safeEsc(p.id)}" class="mp-react-btn ${p.likedByMe ? 'is-liked' : ''}" aria-pressed="${p.likedByMe ? 'true' : 'false'}">
                            <i data-lucide="heart" class="w-3.5 h-3.5"></i><span>${p.likeCount || 0}</span>
                          </button>
                          <button type="button" data-mp-toggle-comments="${safeEsc(p.id)}" class="mp-react-btn">
                            <i data-lucide="message-circle" class="w-3.5 h-3.5"></i><span>${(p.comments || []).length}</span>
                          </button>
                        </div>
                        <button type="button" data-mp-req-product="${safeEsc(p.name)}" data-mp-req-store="${safeEsc(p.storeUserId)}" class="text-xs font-semibold mp-link cursor-pointer">Request</button>
                      </div>
                      ${commentsOpen ? renderCommentsSection(p, false) : ''}
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          `
        )}
      </div>
    `;
  }

  // =========================================================================
  // MODALS
  // =========================================================================
  function openProductModal(existing = null) {
    let pendingImage = existing ? (existing.imageData || '') : '';
    const isEdit = Boolean(existing);
    openModal(`
      <div class="mp-modal">
        <div class="flex items-center justify-between gap-2 mb-4">
          <h3 class="text-lg font-bold">${isEdit ? 'Edit Product' : 'Add Product'}</h3>
          <button type="button" id="mp-modal-close" class="mp-icon-btn" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <form id="mp-product-form" class="space-y-3.5">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label class="block">
              <span class="mp-label">Product Name *</span>
              <input name="name" required minlength="2" maxlength="120" value="${safeEsc(existing?.name || '')}" placeholder="e.g. Optical Patch Cord SC-SC" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Category</span>
              <select name="category" class="mp-input">
                ${CATEGORIES.map(c => `<option value="${safeEsc(c)}" ${(existing?.category || 'General') === c ? 'selected' : ''}>${safeEsc(c)}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="grid grid-cols-3 gap-3">
            <label class="block">
              <span class="mp-label">Price (₹) *</span>
              <input name="price" type="number" step="0.01" min="0" required value="${existing ? existing.price : ''}" placeholder="0" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Unit</span>
              <input name="unit" maxlength="24" value="${safeEsc(existing?.unit || 'pc')}" placeholder="pc / box / m" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Stock Qty *</span>
              <input name="stockQty" type="number" min="0" required value="${existing ? existing.stockQty : 10}" class="mp-input" />
            </label>
          </div>
          <label class="block">
            <span class="mp-label">Description</span>
            <textarea name="description" rows="2" maxlength="800" placeholder="Specs, brand, warranty, or availability details…" class="mp-input">${safeEsc(existing?.description || '')}</textarea>
          </label>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <label class="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input type="checkbox" name="isNewArrival" ${existing?.isNewArrival ? 'checked' : ''} class="w-4 h-4 rounded accent-blue-600" />
              <span>Highlight as New Arrival</span>
            </label>
            <label class="mp-btn mp-btn-sm mp-btn-secondary cursor-pointer">
              <i data-lucide="image-plus" class="w-4 h-4"></i><span>Upload Image</span>
              <input id="mp-product-image-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" />
            </label>
          </div>
          <div id="mp-product-image-preview" class="${safeImgSrc(pendingImage) ? '' : 'hidden'} relative">
            <img src="${safeImgSrc(pendingImage)}" alt="Preview" loading="lazy" decoding="async" class="w-full max-h-44 object-cover rounded-xl border border-slate-500/20" />
            <button type="button" id="mp-clear-product-image" class="mp-btn mp-btn-sm mp-btn-secondary absolute top-2 right-2">Remove</button>
          </div>
          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" id="mp-modal-cancel" class="mp-btn mp-btn-secondary">Cancel</button>
            <button type="submit" class="mp-btn mp-btn-primary">${isEdit ? 'Save Changes' : 'Publish Product'}</button>
          </div>
        </form>
      </div>
    `);
    const root = document.getElementById('modal-root');
    refreshIcons(root);
    document.getElementById('mp-modal-close').onclick = closeModal;
    document.getElementById('mp-modal-cancel').onclick = closeModal;
    const imgInput = document.getElementById('mp-product-image-input');
    const preview = document.getElementById('mp-product-image-preview');
    const previewImg = preview?.querySelector('img');
    document.getElementById('mp-clear-product-image').onclick = () => {
      pendingImage = '';
      if (previewImg) previewImg.src = '';
      preview?.classList.add('hidden');
      if (imgInput) imgInput.value = '';
    };
    imgInput.onchange = async () => {
      const file = imgInput.files && imgInput.files[0];
      if (!file) return;
      try {
        pendingImage = await resizeImageFileToDataUrl(file);
        if (previewImg) previewImg.src = pendingImage;
        preview?.classList.remove('hidden');
      } catch (err) {
        safeToast(err.message || 'Unable to process image.', 'error');
      }
    };
    document.getElementById('mp-product-form').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        name: String(fd.get('name') || '').trim(),
        category: String(fd.get('category') || 'General'),
        price: Number(fd.get('price') || 0),
        unit: String(fd.get('unit') || 'pc').trim(),
        stockQty: Math.max(0, Math.trunc(Number(fd.get('stockQty') || 0))),
        isNewArrival: Boolean(fd.get('isNewArrival')),
        description: String(fd.get('description') || '').trim(),
        imageData: pendingImage
      };
      try {
        const res = isEdit
          ? await api(`/api/marketplace/store/products/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body: JSON.stringify(payload) })
          : await api('/api/marketplace/store/products', { method: 'POST', body: JSON.stringify(payload) });
        mpState.storeData = res;
        mpState.storeLoaded = true;
        closeModal();
        rerender();
        safeToast(isEdit ? 'Product updated.' : 'Product published to Marketplace!');
      } catch (err) {
        safeToast(err.message || 'Could not save product.', 'error');
      }
    };
  }

  function openQuotationModal(existing = null) {
    const products = mpState.storeData?.products || [];
    const isEdit = Boolean(existing);
    openModal(`
      <div class="mp-modal">
        <div class="flex items-center justify-between gap-2 mb-4">
          <h3 class="text-lg font-bold">${isEdit ? 'Edit Quotation' : 'New Quotation'}</h3>
          <button type="button" id="mp-modal-close" class="mp-icon-btn" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <form id="mp-quote-form" class="space-y-3.5">
          ${!isEdit && products.length ? `
            <label class="block">
              <span class="mp-label">Link Product (optional)</span>
              <select name="productId" id="mp-quote-prod-select" class="mp-input">
                <option value="">— Custom quotation item —</option>
                ${products.map(p => `<option value="${safeEsc(p.id)}" data-name="${safeEsc(p.name)}" data-price="${p.price}" data-unit="${safeEsc(p.unit)}">${safeEsc(p.name)} (${fmtPrice(p.price)})</option>`).join('')}
              </select>
            </label>
          ` : ''}
          <label class="block">
            <span class="mp-label">Quotation Title *</span>
            <input name="title" id="mp-quote-title" required minlength="2" maxlength="140" value="${safeEsc(existing?.title || '')}" placeholder="e.g. Bulk Pack — 10× Fiber Patch Cords" class="mp-input" />
          </label>
          <div class="grid grid-cols-3 gap-3">
            <label class="block">
              <span class="mp-label">Quoted Price (₹) *</span>
              <input name="unitPrice" id="mp-quote-price" type="number" step="0.01" min="0.01" required value="${existing ? existing.unitPrice : ''}" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Min Qty</span>
              <input name="minQty" type="number" min="1" value="${existing ? existing.minQty : 1}" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Unit</span>
              <input name="unit" id="mp-quote-unit" maxlength="24" value="${safeEsc(existing?.unit || 'pc')}" class="mp-input" />
            </label>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label class="block">
              <span class="mp-label">Bulk / Discount Note</span>
              <input name="bulkNote" maxlength="160" value="${safeEsc(existing?.bulkNote || '')}" placeholder="e.g. 10% off on 20+ units" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Valid Until</span>
              <input name="validUntil" type="date" value="${safeEsc(existing?.validUntil || '')}" class="mp-input" />
            </label>
          </div>
          <label class="block">
            <span class="mp-label">Terms / Notes</span>
            <textarea name="notes" rows="2" maxlength="600" placeholder="Delivery/pickup timeline, taxes, warranty…" class="mp-input">${safeEsc(existing?.notes || '')}</textarea>
          </label>
          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" id="mp-modal-cancel" class="mp-btn mp-btn-secondary">Cancel</button>
            <button type="submit" class="mp-btn mp-btn-primary">${isEdit ? 'Save Quotation' : 'Publish Quotation'}</button>
          </div>
        </form>
      </div>
    `);
    refreshIcons(document.getElementById('modal-root'));
    document.getElementById('mp-modal-close').onclick = closeModal;
    document.getElementById('mp-modal-cancel').onclick = closeModal;
    const prodSel = document.getElementById('mp-quote-prod-select');
    if (prodSel) {
      prodSel.onchange = () => {
        const opt = prodSel.selectedOptions[0];
        if (!opt || !opt.value) return;
        document.getElementById('mp-quote-title').value = opt.dataset.name || '';
        document.getElementById('mp-quote-price').value = opt.dataset.price || '';
        document.getElementById('mp-quote-unit').value = opt.dataset.unit || 'pc';
      };
    }
    document.getElementById('mp-quote-form').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        productId: String(fd.get('productId') || ''),
        title: String(fd.get('title') || '').trim(),
        unitPrice: Number(fd.get('unitPrice') || 0),
        minQty: Math.max(1, Math.trunc(Number(fd.get('minQty') || 1))),
        unit: String(fd.get('unit') || 'pc').trim(),
        bulkNote: String(fd.get('bulkNote') || '').trim(),
        validUntil: String(fd.get('validUntil') || '').trim(),
        notes: String(fd.get('notes') || '').trim(),
        status: 'active'
      };
      try {
        const res = isEdit
          ? await api(`/api/marketplace/store/quotations/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body: JSON.stringify(payload) })
          : await api('/api/marketplace/store/quotations', { method: 'POST', body: JSON.stringify(payload) });
        mpState.storeData = res;
        mpState.storeLoaded = true;
        closeModal();
        rerender();
        safeToast(isEdit ? 'Quotation updated.' : 'Quotation published!');
      } catch (err) {
        safeToast(err.message || 'Could not save quotation.', 'error');
      }
    };
  }

  function openRequestModal(prefillProduct = '', prefillStoreId = '') {
    const stores = mpState.feedData?.stores || [];
    openModal(`
      <div class="mp-modal">
        <div class="flex items-center justify-between gap-2 mb-4">
          <h3 class="text-lg font-bold">Request a Product</h3>
          <button type="button" id="mp-modal-close" class="mp-icon-btn" aria-label="Close"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>
        <form id="mp-request-form" class="space-y-3.5">
          <label class="block">
            <span class="mp-label">Store</span>
            <select name="storeUserId" class="mp-input">
              <option value="">Any available store</option>
              ${stores.map(s => `<option value="${safeEsc(s.storeUserId)}" ${prefillStoreId === s.storeUserId ? 'selected' : ''}>${safeEsc(s.storeName)}</option>`).join('')}
            </select>
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label class="block sm:col-span-2">
              <span class="mp-label">Product Name *</span>
              <input name="productName" required minlength="2" maxlength="140" value="${safeEsc(prefillProduct)}" placeholder="e.g. RJ45 Crimping Tool" class="mp-input" />
            </label>
            <label class="block">
              <span class="mp-label">Quantity</span>
              <input name="quantity" type="number" min="1" value="1" class="mp-input" />
            </label>
          </div>
          <label class="block">
            <span class="mp-label">Details / Notes</span>
            <textarea name="notes" rows="2" maxlength="600" placeholder="Preferred brand, size, urgency, or pickup timing…" class="mp-input"></textarea>
          </label>
          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" id="mp-modal-cancel" class="mp-btn mp-btn-secondary">Cancel</button>
            <button type="submit" class="mp-btn mp-btn-primary"><i data-lucide="send" class="w-4 h-4"></i><span>Send Request</span></button>
          </div>
        </form>
      </div>
    `);
    refreshIcons(document.getElementById('modal-root'));
    document.getElementById('mp-modal-close').onclick = closeModal;
    document.getElementById('mp-modal-cancel').onclick = closeModal;
    document.getElementById('mp-request-form').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api('/api/marketplace/requests', {
          method: 'POST',
          body: JSON.stringify({
            storeUserId: String(fd.get('storeUserId') || ''),
            productName: String(fd.get('productName') || '').trim(),
            quantity: Math.max(1, Math.trunc(Number(fd.get('quantity') || 1))),
            notes: String(fd.get('notes') || '').trim()
          })
        });
        mpState.feedData = res;
        mpState.feedLoaded = true;
        mpState.feedTab = 'requests';
        closeModal();
        rerender();
        safeToast('Product request sent to store!');
      } catch (err) {
        safeToast(err.message || 'Could not submit request.', 'error');
      }
    };
  }

  // =========================================================================
  // EVENT BINDING
  // =========================================================================
  function bindMarketplaceEvents() {
    document.querySelectorAll('[data-store-nav]').forEach(btn => {
      btn.onclick = () => {
        if (typeof state === 'object' && state) {
          state.activeTab = btn.dataset.storeNav;
          if (typeof persistViewState === 'function') persistViewState();
          rerender();
        }
      };
    });
    document.getElementById('mp-open-add-product')?.addEventListener('click', () => openProductModal(null));
    document.getElementById('mp-open-add-quotation')?.addEventListener('click', () => openQuotationModal(null));
    document.getElementById('mp-open-request-modal')?.addEventListener('click', () => openRequestModal('', mpState.feedStoreId));

    const prodSearch = document.getElementById('mp-store-product-search');
    if (prodSearch) {
      const debouncedProdSearch = mpDebounce(() => {
        rerenderKeepingSearchFocus('mp-store-product-search', document.getElementById('mp-store-product-search'));
      }, 180);
      prodSearch.oninput = () => {
        mpState.storeProductSearch = prodSearch.value;
        debouncedProdSearch();
      };
    }
    const feedSearch = document.getElementById('mp-feed-search');
    if (feedSearch) {
      const debouncedFeedSearch = mpDebounce(() => {
        rerenderKeepingSearchFocus('mp-feed-search', document.getElementById('mp-feed-search'));
      }, 180);
      feedSearch.oninput = () => {
        mpState.feedSearch = feedSearch.value;
        debouncedFeedSearch();
      };
    }
    document.querySelectorAll('[data-store-prod-filter]').forEach(btn => {
      btn.onclick = () => { mpState.storeProductFilter = btn.dataset.storeProdFilter; rerender(); };
    });
    document.querySelectorAll('[data-store-req-filter]').forEach(btn => {
      btn.onclick = () => { mpState.storeRequestFilter = btn.dataset.storeReqFilter; rerender(); };
    });
    document.querySelectorAll('[data-mp-feed-tab]').forEach(btn => {
      btn.onclick = () => { mpState.feedTab = btn.dataset.mpFeedTab; rerender(); };
    });
    document.querySelectorAll('[data-mp-filter-store]').forEach(btn => {
      btn.onclick = () => { mpState.feedStoreId = btn.dataset.mpFilterStore || ''; rerender(); };
    });
    document.querySelectorAll('[data-mp-req-product]').forEach(btn => {
      btn.onclick = () => openRequestModal(btn.dataset.mpReqProduct || '', btn.dataset.mpReqStore || '');
    });
    document.querySelectorAll('[data-store-reply-req]').forEach(btn => {
      btn.onclick = () => {
        if (typeof state === 'object' && state) {
          state.activeTab = 'store-requests';
          rerender();
        }
      };
    });
    document.querySelectorAll('[data-store-edit-product]').forEach(btn => {
      btn.onclick = () => {
        const prod = (mpState.storeData?.products || []).find(p => p.id === btn.dataset.storeEditProduct);
        if (prod) openProductModal(prod);
      };
    });
    document.querySelectorAll('[data-store-del-product]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Delete this product from your store?')) return;
        try {
          mpState.storeData = await api(`/api/marketplace/store/products/${encodeURIComponent(btn.dataset.storeDelProduct)}`, { method: 'DELETE' });
          rerender();
          safeToast('Product removed.');
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });
    document.querySelectorAll('[data-store-stock-delta]').forEach(btn => {
      btn.onclick = async () => {
        const delta = Number(btn.dataset.storeStockDelta || 0);
        const id = btn.dataset.productId;
        try {
          mpState.storeData = await api(`/api/marketplace/store/products/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ stockDelta: delta })
          });
          rerender();
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });
    document.querySelectorAll('[data-store-edit-quote]').forEach(btn => {
      btn.onclick = () => {
        const q = (mpState.storeData?.quotations || []).find(item => item.id === btn.dataset.storeEditQuote);
        if (q) openQuotationModal(q);
      };
    });
    document.querySelectorAll('[data-store-del-quote]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Delete this quotation?')) return;
        try {
          mpState.storeData = await api(`/api/marketplace/store/quotations/${encodeURIComponent(btn.dataset.storeDelQuote)}`, { method: 'DELETE' });
          rerender();
          safeToast('Quotation deleted.');
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });

    const profileForm = document.getElementById('mp-store-profile-form');
    if (profileForm) {
      profileForm.onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(profileForm);
        const openDays = fd.getAll('openDays').map(String);
        const openingTime = String(fd.get('openingTime') || '').trim();
        const closingTime = String(fd.get('closingTime') || '').trim();
        try {
          mpState.storeData = await api('/api/marketplace/store/profile', {
            method: 'PUT',
            body: JSON.stringify({
              storeName: String(fd.get('storeName') || '').trim(),
              openingTime,
              closingTime,
              phone: String(fd.get('phone') || '').trim(),
              address: String(fd.get('address') || '').trim(),
              tagline: String(fd.get('tagline') || '').trim(),
              openDays
            })
          });
          rerender();
          safeToast('Store profile saved.');
        } catch (err) { safeToast(err.message, 'error'); }
      };
    }

    const openPersBtn = document.getElementById('mp-store-open-personalization');
    if (openPersBtn) {
      openPersBtn.onclick = () => {
        if (typeof window.FiberOpsOpenPersonalization === 'function') window.FiberOpsOpenPersonalization();
      };
    }
    const toggleThemeBtn = document.getElementById('mp-store-toggle-theme');
    if (toggleThemeBtn) {
      toggleThemeBtn.onclick = () => {
        document.getElementById('theme-toggle-btn')?.click();
      };
    }
    const toggleCompBtn = document.getElementById('mp-store-toggle-companion');
    if (toggleCompBtn) {
      toggleCompBtn.onclick = () => {
        if (typeof window.FiberOpsToggleCompanion === 'function') window.FiberOpsToggleCompanion();
        else document.getElementById('companion-toggle-btn')?.click();
      };
    }

    document.querySelectorAll('[data-store-reply-form]').forEach(form => {
      form.onsubmit = async e => {
        e.preventDefault();
        const id = form.dataset.storeReplyForm;
        const submitter = e.submitter;
        const isRestock = submitter && submitter.value === 'restocked';
        const message = String(form.elements.message?.value || '').trim();
        try {
          mpState.storeData = await api(`/api/marketplace/requests/${encodeURIComponent(id)}/reply`, {
            method: 'POST',
            body: JSON.stringify({
              message,
              markRestocked: isRestock,
              status: isRestock ? 'restocked' : 'in_progress'
            })
          });
          rerender();
          safeToast(isRestock ? 'Marked restocked & user notified!' : 'Reply sent to user.');
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });

    document.querySelectorAll('[data-mp-like-product]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.mpLikeProduct;
        try {
          const res = await api(`/api/marketplace/products/${encodeURIComponent(id)}/like`, { method: 'POST', body: '{}' });
          const prod = (mpState.feedData?.products || []).find(p => p.id === id);
          if (prod) {
            prod.likedByMe = Boolean(res.liked);
            prod.likeCount = Number(res.likeCount || 0);
          }
          rerender();
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });

    document.querySelectorAll('[data-mp-toggle-comments]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.mpToggleComments;
        if (mpState.openCommentProductIds.has(id)) mpState.openCommentProductIds.delete(id);
        else mpState.openCommentProductIds.add(id);
        rerender();
      };
    });

    document.querySelectorAll('[data-mp-comment-form]').forEach(form => {
      form.onsubmit = async e => {
        e.preventDefault();
        const id = form.dataset.mpCommentForm;
        const body = String(form.elements.body?.value || '').trim();
        if (!body) return;
        try {
          const res = await api(`/api/marketplace/products/${encodeURIComponent(id)}/comments`, {
            method: 'POST',
            body: JSON.stringify({ body })
          });
          const u = currentUser();
          const list = u && u.role === 'Store' ? mpState.storeData?.products : mpState.feedData?.products;
          const prod = (list || []).find(p => p.id === id);
          if (prod) {
            if (!Array.isArray(prod.comments)) prod.comments = [];
            prod.comments.push(res.comment);
          }
          mpState.openCommentProductIds.add(id);
          rerender();
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });

    document.querySelectorAll('[data-mp-del-comment]').forEach(btn => {
      btn.onclick = async () => {
        const prodId = btn.dataset.productId;
        const commentId = btn.dataset.mpDelComment;
        try {
          await api(`/api/marketplace/products/${encodeURIComponent(prodId)}/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
          const u = currentUser();
          const list = u && u.role === 'Store' ? mpState.storeData?.products : mpState.feedData?.products;
          const prod = (list || []).find(p => p.id === prodId);
          if (prod && Array.isArray(prod.comments)) {
            prod.comments = prod.comments.filter(c => c.id !== commentId);
          }
          rerender();
        } catch (err) { safeToast(err.message, 'error'); }
      };
    });
  }

  window.FiberOpsMarketplace = {
    renderStoreDashboardTab,
    renderStoreProductsTab,
    renderStoreQuotationsTab,
    renderStoreRequestsTab,
    renderStoreProfileTab,
    renderMarketplaceTab,
    bindMarketplaceEvents,
    handleSocketSync,
    loadStorePortal,
    loadMarketplaceFeed,
    resetState
  };
})();
