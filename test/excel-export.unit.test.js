'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { createXlsxWorkbook, buildExportSheets, MIME_XLSX } = require('../excel-export');

function unzipEntry(zip, wantedName) {
  const eocdOffset = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.notEqual(eocdOffset, -1, 'ZIP end-of-central-directory record should exist');
  const entryCount = zip.readUInt16LE(eocdOffset + 10);
  let cursor = zip.readUInt32LE(eocdOffset + 16);
  for (let index = 0; index < entryCount; index++) {
    assert.equal(zip.readUInt32LE(cursor), 0x02014b50);
    const method = zip.readUInt16LE(cursor + 10);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    if (name === wantedName) {
      const localNameLength = zip.readUInt16LE(localOffset + 26);
      const localExtraLength = zip.readUInt16LE(localOffset + 28);
      const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = zip.subarray(dataOffset, dataOffset + compressedSize);
      return method === 8 ? zlib.inflateRawSync(compressed).toString('utf8') : compressed.toString('utf8');
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`ZIP entry not found: ${wantedName}`);
}

test('Excel export creates a valid OOXML workbook with current workspace sheets', () => {
  const db = {
    revision: 17,
    users: [{ id: 'usr-1', name: 'Ada Lovelace', employeeId: 'EMP-100', initials: 'AL', role: 'Admin', shift: 'General', enabled: true, mustChangePassword: false, createdAt: '2026-12-01T00:00:00.000Z', passwordHash: 'DO_NOT_EXPORT_HASH', passwordSalt: 'DO_NOT_EXPORT_SALT' }],
    jobs: [{ id: 'job-1', projectNumber: 'JOB-001', state: 'Texas', cityName: 'Austin', hubId: 'HUB-1', infiniumId: 'INF-1', clliCode: 'CLLI-1', status: 'In Progress', receivedDate: '2026-12-01', dueDate: '2026-12-15', tasks: [{ id: 'task-1', category: 'Basemap', subgroup: 'Roads', name: 'Centerline', status: 'In Progress', assignedTo: 'usr-1', filePath: '/data/roads.shp', note: 'Check geometry', updatedBy: 'Ada', updatedAt: '2026-12-02T12:00:00.000Z' }] }],
    attendanceLogs: [{ id: 'att-1', userId: 'usr-1', userName: 'Ada Lovelace', shift: 'General', date: '2026-12-02', punchIn: '2026-12-02T08:00:00.000Z', punchOut: '2026-12-02T17:30:00.000Z', workedHours: 9.5, scheduledHours: 9.5, overtimeHours: 0 }],
    activityLogs: [{ id: 'act-1', timestamp: '2026-12-02T12:00:00.000Z', userName: 'Ada Lovelace', userRole: 'Admin', action: 'Task Status Updated', projectNumber: 'JOB-001', taskName: 'Centerline', oldStatus: 'Not Started', newStatus: 'In Progress', filePath: '/data/roads.shp', note: 'Working' }],
    forecastPlans: [{ month: '2027-01', monthlyTarget: 10, weeklyTargets: [{ weekStart: '2026-12-28', targetCount: 4 }], plannedJobs: [{ id: 'plan-1', title: 'North Build', projectNumber: 'P-100', plannedDate: '2027-01-06', notes: 'Prepare permits' }], updatedBy: 'Ada', updatedAt: '2026-12-06T08:00:00.000Z' }],
    guidelines: [{ id: 'gdl-abcdefgh', authority: 'City', market: 'Austin', state: 'Texas', county: 'Travis', coArea: 'CLLI-AUS', exch: 'AUS', countyGis: 'https://example.org/gis', utility: 'https://example.org/utility', plats: 'https://example.org/plats', jurisdiction: 'https://example.org/jurisdiction', engineer: 'Jane Engineer', phone: '555-0101', template: 'Fiber OSP', taxDistrict: 'TX-1', scale: '1 inch = 100 feet', requirements: '<p>Complete field standards</p>', updationDate: '2026-12-04', otherWebsite1: 'https://example.org/one', otherWebsite2: 'https://example.org/two', createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'Ada', updatedAt: '2026-12-04T00:00:00.000Z', updatedBy: 'Ada', legacyExtraField: 'Legacy value' }],
    sessions: [{ tokenHash: 'DO_NOT_EXPORT_SESSION' }]
  };
  const sheets = buildExportSheets(db, new Date('2026-12-05T12:00:00.000Z'));
  assert.deepEqual(sheets.map(sheet => sheet.name), ['Summary', 'Jobs', 'Tasks', 'Users', 'Attendance', 'Activity Log', 'Forecast Summary', 'Weekly Targets', 'Planned Jobs', 'Guidelines']);

  const workbook = createXlsxWorkbook(db, new Date('2026-12-05T12:00:00.000Z'));
  assert.ok(Buffer.isBuffer(workbook));
  assert.equal(workbook.subarray(0, 2).toString('hex'), '504b');
  assert.ok(workbook.length > 1000);
  const workbookXml = unzipEntry(workbook, 'xl/workbook.xml');
  for (const name of ['Summary', 'Jobs', 'Tasks', 'Users', 'Attendance', 'Activity Log', 'Forecast Summary', 'Weekly Targets', 'Planned Jobs', 'Guidelines']) assert.ok(workbookXml.includes(`name="${name}"`));
  const usersXml = unzipEntry(workbook, 'xl/worksheets/sheet4.xml');
  assert.ok(usersXml.includes('Ada Lovelace'));
  assert.ok(!usersXml.includes('DO_NOT_EXPORT_HASH'));
  assert.ok(!usersXml.includes('DO_NOT_EXPORT_SALT'));
  const activityXml = unzipEntry(workbook, 'xl/worksheets/sheet6.xml');
  assert.ok(activityXml.includes('Task Status Updated'));
  assert.ok(!activityXml.includes('DO_NOT_EXPORT_SESSION'));
  const plannedXml = unzipEntry(workbook, 'xl/worksheets/sheet9.xml');
  assert.ok(plannedXml.includes('North Build'));
  assert.ok(plannedXml.includes('Prepare permits'));
  const guidelinesXml = unzipEntry(workbook, 'xl/worksheets/sheet10.xml');
  for (const value of ['CLLI-AUS', 'Complete field standards', 'https://example.org/utility', 'Jane Engineer', 'Legacy value']) assert.ok(guidelinesXml.includes(value));
  assert.equal(MIME_XLSX, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});

test('Excel export writes user values as literal text and safely escapes XML characters', () => {
  const workbook = createXlsxWorkbook({
    users: [{ id: 'usr-2', employeeId: 'EMP-200', name: '=1+1 & <team>', initials: 'ET', role: 'User', shift: 'Night', enabled: true }],
    jobs: [], activityLogs: [], attendanceLogs: [], sessions: [], revision: 1
  });
  const userSheet = unzipEntry(workbook, 'xl/worksheets/sheet4.xml');
  assert.ok(userSheet.includes('t="inlineStr"'));
  assert.ok(userSheet.includes('=1+1 &amp; &lt;team&gt;'));
  assert.ok(!userSheet.includes('<f>1+1</f>'));
});
