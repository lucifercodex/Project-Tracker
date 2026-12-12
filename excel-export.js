'use strict';

const zlib = require('node:zlib');

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function columnName(index) {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function normalizeCell(value) {
  if (value === null || value === undefined) return { type: 'blank', value: '' };
  if (typeof value === 'number' && Number.isFinite(value)) return { type: 'number', value: String(value) };
  if (typeof value === 'boolean') return { type: 'boolean', value: value ? '1' : '0' };
  return { type: 'string', value: String(value) };
}

function makeCell(reference, value, styleId = 0) {
  const cell = normalizeCell(value);
  const style = styleId ? ` s="${styleId}"` : '';
  if (cell.type === 'blank') return `<c r="${reference}"${style}/>`;
  if (cell.type === 'number' || cell.type === 'boolean') {
    return `<c r="${reference}"${style} t="${cell.type === 'number' ? 'n' : 'b'}"><v>${cell.value}</v></c>`;
  }
  // Inline strings are used so exported user content is always literal text, never a formula.
  return `<c r="${reference}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(cell.value)}</t></is></c>`;
}

function makeWorksheet(rows, widths = []) {
  const safeRows = Array.isArray(rows) && rows.length ? rows : [['No records']];
  const maxColumns = Math.max(1, ...safeRows.map(row => Array.isArray(row) ? row.length : 1));
  const lastColumn = columnName(maxColumns - 1);
  const lastRow = safeRows.length;
  const cols = Array.from({ length: maxColumns }, (_, index) => {
    const width = Number(widths[index]) || 18;
    return `<col min="${index + 1}" max="${index + 1}" width="${Math.max(10, Math.min(width, 60))}" customWidth="1"/>`;
  }).join('');
  const sheetRows = safeRows.map((row, rowIndex) => {
    const values = Array.isArray(row) ? row : [row];
    const cells = values.map((value, colIndex) => makeCell(`${columnName(colIndex)}${rowIndex + 1}`, value, rowIndex === 0 ? 1 : 0)).join('');
    return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="25" customHeight="1"' : ''}>${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<dimension ref="A1:${lastColumn}${lastRow}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>${sheetRows}</sheetData>` +
    `<autoFilter ref="A1:${lastColumn}${lastRow}"/><pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>` +
    `</worksheet>`;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index++) crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function zipFiles(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const stamp = dosDateTime();

  for (const [fileName, contents] of Object.entries(files)) {
    const name = Buffer.from(fileName, 'utf8');
    const raw = Buffer.isBuffer(contents) ? contents : Buffer.from(contents, 'utf8');
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const checksum = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filenames
    local.writeUInt16LE(8, 8); // Deflate
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  const count = Object.keys(files).length;
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function buildExportSheets(db, exportedAt = new Date()) {
  const jobs = Array.isArray(db.jobs) ? db.jobs : [];
  const users = Array.isArray(db.users) ? db.users : [];
  const activityLogs = Array.isArray(db.activityLogs) ? db.activityLogs : [];
  const attendanceLogs = Array.isArray(db.attendanceLogs) ? db.attendanceLogs : [];
  const forecastPlans = Array.isArray(db.forecastPlans) ? db.forecastPlans : [];
  const guidelines = Array.isArray(db.guidelines) ? db.guidelines : [];
  const userById = new Map(users.map(user => [user.id, user]));
  const allTasks = jobs.flatMap(job => (Array.isArray(job.tasks) ? job.tasks : []).map(task => ({ job, task })));
  const completed = allTasks.filter(({ task }) => task.status === 'Completed').length;
  const countsByStatus = new Map();
  for (const { task } of allTasks) countsByStatus.set(task.status || 'Unknown', (countsByStatus.get(task.status || 'Unknown') || 0) + 1);

  const summary = [
    ['FIBEROPS WORKSPACE EXPORT', ''],
    ['Exported At', exportedAt.toISOString()],
    ['Workspace Revision', Number(db.revision) || 0],
    ['Total Users', users.length],
    ['Total Jobs', jobs.length],
    ['Total Guidelines', guidelines.length],
    ['Active Jobs', jobs.filter(job => !job.archivedAt).length],
    ['Archived Jobs', jobs.filter(job => Boolean(job.archivedAt)).length],
    ['Total Tasks', allTasks.length],
    ['Completed Tasks', completed],
    ['Task Completion %', allTasks.length ? Number((completed / allTasks.length * 100).toFixed(2)) : 0],
    ['Attendance Records', attendanceLogs.length],
    ['Activity Records', activityLogs.length],
    ['Forecast Months', forecastPlans.length],
    ['Named Planned Jobs', forecastPlans.reduce((sum, plan) => sum + (Array.isArray(plan.plannedJobs) ? plan.plannedJobs.length : 0), 0)],
    ['', ''],
    ['Task Status', 'Count'],
    ...[...countsByStatus.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([status, count]) => [status, count])
  ];

  const jobHeaders = ['Job ID', 'Project Number', 'State', 'City', 'HUB ID', 'Infinium ID', 'CLLI', 'Job Status', 'Received Date', 'Due Date', 'Archived', 'Task Count', 'Completed Tasks', 'In Progress', 'QC Required', 'Have Doubt', 'Need Query Raise', 'Input Data Path', 'Output File Path', 'Created By', 'Created At'];
  const jobRows = jobs.map(job => {
    const tasks = Array.isArray(job.tasks) ? job.tasks : [];
    const statusCount = status => tasks.filter(task => task.status === status).length;
    return [job.id, job.projectNumber, job.state, job.cityName, job.hubId, job.infiniumId, job.clliCode, job.status, job.receivedDate, job.dueDate, Boolean(job.archivedAt), tasks.length, statusCount('Completed'), statusCount('In Progress'), statusCount('QC Required'), statusCount('Have Doubt'), statusCount('Need Query Raise'), job.inputDataPath, job.outputFilePath, job.createdBy, job.createdAt];
  });

  const taskHeaders = ['Project Number', 'Job Status', 'Task ID', 'Category', 'Subgroup', 'Task Name', 'Task Status', 'Assigned Employee', 'Assigned Employee ID', 'File Path', 'Note', 'Updated By', 'Updated At', 'Locked'];
  const taskRows = allTasks.map(({ job, task }) => {
    const assignee = userById.get(task.assignedTo);
    return [job.projectNumber, job.status, task.id, task.category, task.subgroup, task.name, task.status, assignee ? assignee.name : (task.assignedTo ? 'Former / unavailable user' : 'Unassigned'), assignee ? assignee.employeeId : '', task.filePath, task.note, task.updatedBy, task.updatedAt, Boolean(task.locked)];
  });

  const userHeaders = ['Employee ID', 'Name', 'Initials', 'Role', 'Shift', 'Enabled', 'Must Change Password', 'Created At'];
  const userRows = [...users].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })).map(user => [user.employeeId, user.name, user.initials, user.role, user.shift, user.enabled !== false, Boolean(user.mustChangePassword), user.createdAt]);

  const attendanceHeaders = ['Attendance ID', 'Employee', 'Employee ID', 'Shift', 'Date', 'Punch In', 'Punch Out', 'Worked Hours', 'Scheduled Hours', 'Overtime Hours'];
  const attendanceRows = attendanceLogs.map(entry => {
    const user = userById.get(entry.userId);
    return [entry.id, entry.userName, user ? user.employeeId : '', entry.shift, entry.date, entry.punchIn, entry.punchOut || 'Still active', entry.workedHours, entry.scheduledHours, entry.overtimeHours];
  });

  const activityHeaders = ['Activity ID', 'Timestamp', 'User', 'Role', 'Action', 'Project Number', 'Task', 'Old Status', 'New Status', 'File Path', 'Note'];
  const activityRows = activityLogs.map(log => [log.id, log.timestamp, log.userName, log.userRole, log.action, log.projectNumber, log.taskName, log.oldStatus, log.newStatus, log.filePath, log.note]);

  const forecastSummaryHeaders = ['Forecast Month', 'Monthly Target Jobs', 'Weekly Target Total', 'Named Planned Jobs', 'Updated By', 'Updated At'];
  const forecastSummaryRows = forecastPlans.map(plan => [plan.month, plan.monthlyTarget, (plan.weeklyTargets || []).reduce((sum, week) => sum + Number(week.targetCount || 0), 0), (plan.plannedJobs || []).length, plan.updatedBy, plan.updatedAt]);
  const weeklyTargetHeaders = ['Forecast Month', 'Week Start (Monday)', 'Week End (Sunday)', 'Target Jobs'];
  const weeklyTargetRows = forecastPlans.flatMap(plan => (plan.weeklyTargets || []).map(week => {
    const end = new Date(`${week.weekStart}T12:00:00.000Z`);
    end.setUTCDate(end.getUTCDate() + 6);
    return [plan.month, week.weekStart, end.toISOString().slice(0, 10), week.targetCount];
  }));
  const plannedJobHeaders = ['Forecast Month', 'Planned Job ID', 'Planned Work / Job', 'Project Number', 'Planned Delivery Date', 'Notes'];
  const plannedJobRows = forecastPlans.flatMap(plan => (plan.plannedJobs || []).map(job => [plan.month, job.id, job.title, job.projectNumber, job.plannedDate, job.notes]));


  // Export all Guidelines fields, including rich requirements, URLs, CLLI/EXCH
  // details and creation/update metadata. Include known optional columns even
  // when they are blank, then append any legacy/future keys found in stored rows.
  const guidelineKnownFields = [
    'id','authority','market','state','template','county','countyGis','utility','plats',
    'jurisdiction','engineer','phone','coArea','exch','taxDistrict','scale',
    'requirements','updationDate','otherWebsite1','otherWebsite2',
    'createdAt','createdBy','updatedAt','updatedBy'
  ];
  const guidelineExtraFields = [...new Set(guidelines.flatMap(item => Object.keys(item || {})))]
    .filter(key => !guidelineKnownFields.includes(key) && !['__proto__','constructor','prototype'].includes(key))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const guidelineHeaders = [...guidelineKnownFields, ...guidelineExtraFields];
  const guidelineRows = [...guidelines]
    .sort((a, b) => String(a.market || '').localeCompare(String(b.market || ''), undefined, { sensitivity: 'base' })
      || String(a.county || '').localeCompare(String(b.county || ''), undefined, { sensitivity: 'base' })
      || String(a.state || '').localeCompare(String(b.state || ''), undefined, { sensitivity: 'base' }))
    .map(item => guidelineHeaders.map(key => {
      const value = item?.[key];
      if (value === null || value === undefined) return '';
      return typeof value === 'object' ? JSON.stringify(value) : value;
    }));

  return [
    { name: 'Summary', rows: summary, widths: [30, 46] },
    { name: 'Jobs', rows: [jobHeaders, ...jobRows], widths: [24, 20, 16, 18, 18, 18, 18, 24, 15, 15, 12, 12, 16, 14, 14, 14, 18, 36, 36, 24, 24] },
    { name: 'Tasks', rows: [taskHeaders, ...taskRows], widths: [20, 24, 24, 20, 24, 28, 20, 26, 22, 42, 42, 24, 24, 12] },
    { name: 'Users', rows: [userHeaders, ...userRows], widths: [20, 28, 12, 16, 16, 12, 24, 24] },
    { name: 'Attendance', rows: [attendanceHeaders, ...attendanceRows], widths: [24, 28, 20, 16, 15, 26, 26, 16, 16, 16] },
    { name: 'Activity Log', rows: [activityHeaders, ...activityRows], widths: [24, 26, 28, 16, 28, 20, 28, 22, 22, 42, 48] },
    { name: 'Forecast Summary', rows: [forecastSummaryHeaders, ...forecastSummaryRows], widths: [18, 20, 20, 20, 24, 26] },
    { name: 'Weekly Targets', rows: [weeklyTargetHeaders, ...weeklyTargetRows], widths: [18, 22, 22, 16] },
    { name: 'Planned Jobs', rows: [plannedJobHeaders, ...plannedJobRows], widths: [18, 24, 36, 22, 24, 44] },
    { name: 'Guidelines', rows: [guidelineHeaders, ...guidelineRows], widths: guidelineHeaders.map(() => 28) }
  ];
}

function createXlsxWorkbook(db, exportedAt = new Date()) {
  const sheets = buildExportSheets(db, exportedAt);
  const files = {};
  files['[Content_Types].xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `</Types>`;
  files['_rels/.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `</Relationships>`;
  files['xl/workbook.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>` +
    `<sheets>${sheets.map((sheet, index) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets>` +
    `</workbook>`;
  files['xl/_rels/workbook.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;
  files['xl/styles.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="10"/><name val="Aptos"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Aptos Display"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`;
  files['docProps/core.xml'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>FiberOps Workspace Export</dc:title><dc:creator>FiberOps</dc:creator><cp:lastModifiedBy>FiberOps</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${exportedAt.toISOString()}</dcterms:created>` +
    `</cp:coreProperties>`;
  sheets.forEach((sheet, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = makeWorksheet(sheet.rows, sheet.widths); });
  return zipFiles(files);
}

module.exports = { MIME_XLSX, buildExportSheets, createXlsxWorkbook, xmlEscape };
