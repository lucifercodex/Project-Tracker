const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('desktop sidebar tightens vertical spacing and styles nav scrollbar subtly', () => {
  assert.match(indexHtml, /#app\s*>\s*\.fiber-sidebar\s*\{[^}]*padding:\s*11px 10px 10px;/s);
  assert.match(indexHtml, /#app\s+\.fiber-app-nav\s*\{[^}]*gap:\s*9px;/s);
  assert.match(indexHtml, /#app\s+\.fiber-sidebar-link\s*\{[^}]*min-height:\s*33px;/s);
  assert.match(indexHtml, /#app\s+\.fiber-app-nav::-webkit-scrollbar\s*\{\s*width:\s*4px;\s*\}/);
  assert.doesNotMatch(indexHtml, /#app\.fiber-sidebar-collapsed\s+\.fiber-sidebar-collapse\s*\{[^}]*rotate\(180deg\)/);
});

test('server exposes PUT /api/me/preferences/workspace scoped to authenticated user', () => {
  assert.match(serverJs, /app\.put\('\/api\/me\/preferences\/workspace',\s*requireAuth/);
  assert.match(serverJs, /'sidebarCollapsed'\s+in\s+body/);
  assert.match(serverJs, /'jobListDisplayMode'\s+in\s+body/);
  assert.match(serverJs, /'tableDensity'\s+in\s+body/);
  assert.match(serverJs, /'todoFilter'\s+in\s+body/);
  assert.match(serverJs, /sockUser\s*&&\s*sockUser\.id\s*===\s*outcome\.actor\.id/);
});

test('client hydrates and persists sidebar collapse and Jobs & Tasks view toggles across logins', () => {
  assert.match(appJs, /function saveWorkspacePreferences\(patch = \{\}\)/);
  assert.match(appJs, /resolvedSidebarCollapsed = acceptServerPrefs && typeof prefs\.sidebarCollapsed === 'boolean'/);
  assert.match(appJs, /resolvedJobListDisplayMode = acceptServerPrefs && \(prefs\.jobListDisplayMode === 'card' \|\| prefs\.jobListDisplayMode === 'list'\)/);
  assert.match(appJs, /resolvedTableDensity = acceptServerPrefs && \(prefs\.tableDensity === 'compact' \|\| prefs\.tableDensity === 'comfortable'\)/);
  assert.match(appJs, /saveWorkspacePreferences\(\{\s*sidebarCollapsed:\s*nextCollapsed\s*\}\)/);
  assert.match(appJs, /saveWorkspacePreferences\(\{\s*jobListDisplayMode:\s*nextMode\s*\}\)/);
  assert.match(appJs, /saveWorkspacePreferences\(\{\s*todoFilter:\s*nextFilter\s*\}\)/);
  assert.match(appJs, /saveWorkspacePreferences\(\{\s*tableDensity:\s*nextDensity\s*\}\)/);
  assert.match(appJs, /id="sidebar-collapse-toggle"[^>]*data-sidebar-icon="\$\{sidebarCollapsed \? 'panel-left-open' : 'panel-left-close'\}"/);
});
