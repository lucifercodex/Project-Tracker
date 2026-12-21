'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

 test('Dashboard exposes Market Intelligence grouped by City/Market and State', () => {
  assert.match(app, /id: 'market', label: 'Market Wise'/);
  assert.match(app, /const dashboardModes = new Set\(\[[^\]]*'market'/);
  assert.match(app, /marketName = String\(job\.cityName/);
  assert.match(app, /marketState = String\(job\.state/);
  assert.match(app, /Market Intelligence/);
  assert.match(app, /data-monitor-open-job=/);
});

test('Market Intelligence reports delivered, active, overdue, all-markets chart and monthly/weekly trends', () => {
  for (const text of ['Delivered', 'Active', 'Overdue', 'Market Delivery Trends', 'All Markets Overview (So Far)']) assert.ok(app.includes(text), `missing market intelligence feature: ${text}`);
  assert.match(app, /dash-market-trend/);
  assert.match(app, /dash-market-all/);
  assert.match(app, /marketTrendGranularity/);
  assert.match(app, /data-market-granularity="monthly"/);
  assert.match(app, /data-market-granularity="weekly"/);
});

test('Market Intelligence supports state/market filters, project drill-down and filtered CSV export', () => {
  for (const id of ['market-filter-state', 'market-filter-city', 'export-market-report']) assert.ok(app.includes(`id="${id}"`), `missing ${id}`);
  assert.match(app, /data-monitor-open-job=/);
  assert.match(app, /fiberops-market-intelligence-filtered\.csv/);
  assert.match(app, /market_wise_filtered_report\.csv/);
});


test('Market Intelligence separates Completed-but-not-Delivered jobs from Delivered and Active', () => {
  assert.match(app, /if \(job\.status === 'Delivered'\) delivered\+\+;/);
  assert.match(app, /else if \(job\.status === 'Completed' && !isPast\) completedAwaitingDelivery\+\+;/);
  assert.match(app, /Completed · Awaiting Delivery/);
  assert.match(app, /job\.status === 'Completed' \? 'Completed - Awaiting Delivery'/);
  assert.match(app, /based only on explicit job-level Delivered status history/);
});
