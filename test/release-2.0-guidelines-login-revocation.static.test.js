 'use strict';
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'); const path=require('node:path');
const root=path.join(__dirname,'..'); const server=fs.readFileSync(path.join(root,'server.js'),'utf8'); const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8'); const storage=fs.readFileSync(path.join(root,'storage.js'),'utf8');

test('Guidelines persist in workspace state and have authenticated read plus manager-only mutations',()=>{
 assert.match(storage,/guidelines:\s*\[\]/); assert.match(server,/app\.get\('\/api\/guidelines', requireAuth/);
 assert.match(server,/app\.post\('\/api\/guidelines', requireAuth, requireRole\('Admin','Moderator'\)/);
 assert.match(server,/app\.patch\('\/api\/guidelines\/:id', requireAuth, requireRole\('Admin','Moderator'\)/);
 assert.match(server,/app\.delete\('\/api\/guidelines\/:id', requireAuth, requireRole\('Admin','Moderator'\)/);
});
test('Guidelines UI exposes all requested website fields, rich text, date distinction, and county/state grouping',()=>{
 for(const field of ['County GIS Website','Utility Website','Plats Download Website','Jurisdiction Verification Website','Engineer Phone Number','CLLI Code','EXCH Code','Tax District','Drawing Scale','Updation Date']) assert.ok(app.includes(field),field);
 assert.match(app,/contenteditable="true"/); assert.match(app,/County collection/); assert.match(app,/Added Date · system generated/); assert.match(app,/Updation Date · team communication/); assert.match(app,/target="_blank" rel="noopener noreferrer"/);
});
test('Admin login revocation disables the account, removes all sessions, and disconnects sockets',()=>{
 assert.match(server,/allowedFields = new Set\(\[[^\]]*'enabled'/); assert.match(server,/Only Admin can revoke or restore login access/);
 assert.match(server,/db\.sessions = db\.sessions\.filter\(session => session\.userId !== target\.id\)/);
 assert.match(server,/disconnectUserSockets\(target\.id\)/); assert.match(server,/At least one active Admin account must remain/);
 assert.match(app,/data-toggle-login/); assert.match(app,/Revoke Login/); assert.match(app,/Restore Login/);
});
