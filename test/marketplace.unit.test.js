const test = require('node:test');
const assert = require('node:assert/strict');

const {
  userCanAccessProject,
  projectsForUser
} = require('../projects');

const {
  emptyMarketplace,
  normalizeMarketplace,
  updateStoreProfile,
  createProduct,
  updateProduct,
  deleteProduct,
  createQuotation,
  toggleProductLike,
  addProductComment,
  deleteProductComment,
  createProductRequest,
  replyProductRequest,
  buildStorePortalPayload,
  buildMarketplaceFeedPayload,
  cleanTimeHHMM,
  formatStoreTiming
} = require('../marketplace');

function createTestDb() {
  return {
    projects: [
      { id: 'proj-a', name: 'Alpha Fiber', code: 'ALP', status: 'active', memberUserIds: ['u-1', 'u-2'] },
      { id: 'proj-b', name: 'Beta Fiber', code: 'BET', status: 'active', memberUserIds: ['u-1'] }
    ],
    users: [
      { id: 'u-1', name: 'Multi User', employeeId: 'EMP-101', role: 'User', enabled: true },
      { id: 'u-2', name: 'Single User', employeeId: 'EMP-102', role: 'User', enabled: true },
      { id: 's-1', name: 'Fiber Depot One', employeeId: 'STR-100', storeId: 'STR-100', role: 'Store', enabled: true },
      { id: 's-2', name: 'Fiber Depot Two', employeeId: 'STR-200', storeId: 'STR-200', role: 'Store', enabled: true }
    ],
    marketplace: emptyMarketplace()
  };
}

test('Store role cannot access any workspace project while multi-project user sees assigned projects', () => {
  const db = createTestDb();
  const storeUser = db.users.find(u => u.id === 's-1');
  const multiUser = db.users.find(u => u.id === 'u-1');
  const singleUser = db.users.find(u => u.id === 'u-2');

  assert.equal(userCanAccessProject(storeUser, db.projects[0]), false);
  assert.equal(userCanAccessProject(storeUser, db.projects[1]), false);
  assert.deepEqual(projectsForUser(db, storeUser), []);

  assert.equal(projectsForUser(db, multiUser).length, 2);
  assert.equal(projectsForUser(db, singleUser).length, 1);
});

test('Store profile requires Name, Timing, and Phone Number', () => {
  const db = createTestDb();
  const store = db.users.find(u => u.id === 's-1');

  assert.throws(() => updateStoreProfile(db, store, { storeName: '', timing: '9-6', phone: '555-0100' }));
  assert.throws(() => updateStoreProfile(db, store, { storeName: 'Depot', timing: '', phone: '555-0100' }));
  assert.throws(() => updateStoreProfile(db, store, { storeName: 'Depot', timing: '9-6', phone: '' }));

  const saved = updateStoreProfile(db, store, {
    storeName: 'Metro Fiber Mart',
    timing: '08:00 AM - 08:00 PM',
    phone: '+1 555-0199',
    openDays: 'Mon-Sat',
    address: '101 Main St',
    tagline: 'Same-day splicing gear'
  });
  assert.equal(saved.storeName, 'Metro Fiber Mart');
  assert.equal(saved.phone, '+1 555-0199');
  assert.equal(db.marketplace.stores[store.id].storeName, 'Metro Fiber Mart');
});

test('Product image upload allows safe raster data URLs and blocks SVG / script URLs', () => {
  const db = createTestDb();
  const store = db.users.find(u => u.id === 's-1');
  const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const okProd = createProduct(db, store, {
    name: 'Valid Patch Cord',
    price: 120,
    stockQty: 8,
    imageData: validPng
  });
  assert.equal(okProd.imageData, validPng);

  assert.throws(() => createProduct(db, store, {
    name: 'Bad SVG',
    price: 100,
    imageData: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
  }), /image/i);

  assert.throws(() => createProduct(db, store, {
    name: 'Bad JS URL',
    price: 100,
    imageData: 'javascript:alert(1)'
  }), /image/i);
});

test('Store product CRUD, isolation, quotations, likes, comments, and restock request flow', () => {
  const db = createTestDb();
  const storeA = db.users.find(u => u.id === 's-1');
  const storeB = db.users.find(u => u.id === 's-2');
  const emp = db.users.find(u => u.id === 'u-1');
  const emp2 = db.users.find(u => u.id === 'u-2');

  updateStoreProfile(db, storeA, { storeName: 'Alpha Supply', timing: '9-7', phone: '555-1111' });
  updateStoreProfile(db, storeB, { storeName: 'Beta Supply', timing: '10-6', phone: '555-2222' });

  const prod = createProduct(db, storeA, {
    name: '12-Core Drop Cable',
    category: 'Fiber Cable',
    price: '45.50',
    unit: 'coil',
    stockQty: 0,
    isNewArrival: true,
    description: 'Outdoor armored drop cable'
  });
  assert.equal(prod.stockStatus, 'out_of_stock');
  assert.equal(prod.isNewArrival, true);

  // Store B cannot edit or delete Store A's product
  assert.throws(() => updateProduct(db, storeB, prod.id, { stockQty: 10 }), /own store/i);
  assert.throws(() => deleteProduct(db, storeB, prod.id), /own store/i);

  const updated = updateProduct(db, storeA, prod.id, { stockQty: 3 });
  assert.equal(updated.stockStatus, 'low_stock');

  const quote = createQuotation(db, storeA, {
    title: 'Bulk 12-Core Bundle',
    productId: prod.id,
    unitPrice: '39.99',
    minQty: 10,
    unit: 'coil',
    notes: 'Net 15 terms'
  });
  assert.equal(quote.unitPrice, 39.99);

  // User likes & comments
  const liked = toggleProductLike(db, emp, prod.id);
  assert.equal(liked.liked, true);
  assert.equal(liked.likeCount, 1);

  const comment = addProductComment(db, emp, prod.id, 'Is UV-rated jacket available?');
  assert.equal(comment.comment.body, 'Is UV-rated jacket available?');

  // Another user cannot delete emp's comment
  assert.throws(() => deleteProductComment(db, emp2, prod.id, comment.comment.id), /permission/i);

  // User raises restock request
  const request = createProductRequest(db, emp, {
    storeUserId: storeA.id,
    productId: prod.id,
    productName: prod.name,
    quantity: 5,
    notes: 'Need by Friday'
  });
  assert.equal(request.status, 'open');

  // Store B cannot reply to Store A's request
  assert.throws(() => replyProductRequest(db, storeB, request.id, { message: 'Hi', markRestocked: true }), /different store/i);

  // Store A marks restocked
  const replied = replyProductRequest(db, storeA, request.id, {
    message: 'Restocked 20 coils now!',
    markRestocked: true
  });
  assert.equal(replied.request.status, 'restocked');
  assert.equal(replied.markedRestocked, true);

  // Verify feed & store payloads
  const storePayload = buildStorePortalPayload(db, storeA);
  assert.equal(storePayload.products.length, 1);
  assert.equal(storePayload.quotations.length, 1);
  assert.equal(storePayload.requests.length, 1);

  const feedPayload = buildMarketplaceFeedPayload(db, emp);
  assert.equal(feedPayload.stores.length, 2);
  assert.equal(feedPayload.products.length, 1);
  assert.equal(feedPayload.products[0].likedByMe, true);
  assert.equal(feedPayload.products[0].comments.length, 1);
  assert.equal(feedPayload.requests.length, 1);

  // Normalize round-trip keeps data intact
  const norm = normalizeMarketplace(db.marketplace);
  assert.equal(norm.products.length, 1);
  assert.equal(norm.requests[0].status, 'restocked');
});

test('Store openingTime and closingTime format cleanly and support legacy timing strings', () => {
  assert.equal(cleanTimeHHMM('9:05'), '09:05');
  assert.equal(cleanTimeHHMM('20:30'), '20:30');
  assert.equal(cleanTimeHHMM('25:99'), '');
  assert.equal(formatStoreTiming('09:00', '20:30'), '09:00 AM – 08:30 PM');

  const db = createTestDb();
  const store = db.users.find(u => u.id === 's-1');
  const saved = updateStoreProfile(db, store, {
    storeName: 'Sunrise Hardware',
    openingTime: '08:30',
    closingTime: '21:15',
    phone: '+91 98765 43210'
  });
  assert.equal(saved.openingTime, '08:30');
  assert.equal(saved.closingTime, '21:15');
  assert.equal(saved.timing, '08:30 AM – 09:15 PM');

  const portal = buildStorePortalPayload(db, store);
  assert.equal(portal.profile.openingTime, '08:30');
  assert.equal(portal.profile.closingTime, '21:15');
  assert.equal(portal.profile.timing, '08:30 AM – 09:15 PM');
  assert.equal(portal.profile.isComplete, true);

  // Legacy timing string only should normalize into openingTime/closingTime cleanly
  const store2 = db.users.find(u => u.id === 's-2');
  db.marketplace.stores[store2.id] = {
    storeUserId: store2.id,
    storeCode: 'STR-200',
    storeName: 'Legacy Mart',
    timing: '9:00 AM - 6:30 PM',
    phone: '555-3333'
  };
  const portal2 = buildStorePortalPayload(db, store2);
  assert.equal(portal2.profile.openingTime, '09:00');
  assert.equal(portal2.profile.closingTime, '18:30');
  assert.equal(portal2.profile.timing, '09:00 AM – 06:30 PM');
  assert.equal(portal2.profile.isComplete, true);
});
