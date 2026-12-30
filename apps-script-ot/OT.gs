/**
 * OT Request & Approval — Google Apps Script backend for the ថែមម៉ោង (Overtime) app.
 *
 * Bound to the SSK_OT_DATA Google Sheet (Extensions > Apps Script inside that sheet).
 * Source of truth: the sheet's own tabs.
 *   - "OT Data"              one row per OT request (existing columns A–L are kept; status columns are added after them)
 *   - "Employee & Approver"  ID No. → Name, Khmer Name, Direct Manager (Approver), Telegram (@username)
 *   - "OT Reason"            preset reasons shown as quick picks on the form
 *   - "Working Shift"        Shift ID, From Time, To Time; staff pick their shift on the form (it can change every month)
 * Tabs this script adds (nothing existing is moved or overwritten):
 *   - "OT Approvers"         each manager's verified Telegram chat, saved when they press Start on the bot
 *   - "OT Approver Sign-up"  one Telegram sign-up link per line manager (sheet menu OT App → Approver sign-up links)
 *   - "OT Log"               audit trail of every submission, notification and decision
 *   - "OT App Settings"      optional rules (max hours, date window, site GPS check); blank = not enforced
 *
 * Secrets live only in Script Properties: OT_BOT_TOKEN (from @BotFather) and OT_WEBHOOK_SECRET (made by setup()).
 * Telegram reaches this script through the relay at https://isteel-app.pages.dev/tg/ot (functions/tg/ot.js),
 * because Apps Script answers POSTs with a redirect that Telegram counts as a failure.
 *
 * Run once from the editor, in order: setup()  →  (paste the bot token)  →  deploy  →  connectTelegram().
 */

// ---------------------------------------------------------------- names
const OT = {
  DATA: 'OT Data',
  EMP: 'Employee & Approver',
  REASON: 'OT Reason',
  APPROVERS: 'OT Approvers',
  LOG: 'OT Log',
  SETTINGS: 'OT App Settings',
  DEPTS: 'OT Departments',
  SHIFTS: 'Working Shift',
  SIGNUP: 'OT Approver Sign-up',
  FORM_URL: 'https://isteel-app.pages.dev/overtime/',
  RELAY_URL: 'https://isteel-app.pages.dev/tg/ot',
};

const STATUS = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', FOLLOW: 'Requires Follow-up', CANCELLED: 'Cancelled' };

// Columns added to "OT Data" after the existing ones (in this order, only if missing).
const NEW_DATA_COLS = ['Request ID', 'Status', 'Approver', 'Decision Time', 'Rejection Reason', 'Telegram Ref', 'Note', 'Department', 'Shift', 'Record Delay (h)', 'Distance (m)', 'Nearest Site'];

// Department QR codes: the form opens only after one of these is scanned.
// Shifts staff choose from on the form. Staff rotate between shifts, so the shift is picked per request.
const SHIFT_COLS = ['Shift ID', 'From Time', 'To Time', 'Break'];

const DEPT_COLS = ['Department', 'Department ID', 'QR Link', 'Print QR', 'QR Code', 'Active'];

// Each line manager's own sign-up link: opening it and pressing Start saves their chat ID, username and name.
const SIGNUP_COLS = ['Line Manager ID', 'Line Manager', 'Sign-up Code', 'Sign-up Link', 'QR Code', 'Status', 'Telegram'];

const APPROVER_COLS = ['Telegram Username', 'Manager Name', 'Chat ID', 'Telegram Name', 'Registered At', 'Active'];
const LOG_COLS = ['Time', 'Request ID', 'Event', 'By', 'Detail', 'Key'];
const TIME_MODES = ['Auto', 'Manual'];
const SETTING_ROWS = [
  ['Setting', 'Value', 'What it does'],
  ['DATE_TIME_MODE', 'Auto', 'Auto = date is today, Start = end of the shift the employee picks on the form (To Time in Working Shift), End = the time the request is sent; staff cannot change them. Manual = staff type the date and times. Also in the sheet menu OT App → Date & time.'],
  ['WORK_TIME_MODE', 'Actual', 'Actual = staff type the day they worked (start and finish) in ONE request; the app counts only the time before the shift starts and after it ends. Off = use DATE_TIME_MODE as before.'],
  ['OT_BREAK_MIN', '0', 'Extra minutes taken off every Actual request. Normally leave 0: the shift\'s own Break (Working Shift tab) is taken off on holidays and days off.'],
  ['NO_QR_ROLES', 'Driver', 'Roles (column Role in Employee & Approver, separated by commas) that need no department QR scan and no site GPS check. All = nobody scans. Blank = everybody scans.'],
  ['MAX_HOURS_PER_REQUEST', '', 'Largest OT hours one request may have. Blank = no limit.'],
  ['MAX_DAYS_IN_PAST', '7', 'How many days back an OT date may be (today counts as 0). Blank = 7.'],
  ['MAX_DAYS_IN_FUTURE', '', 'How many days ahead an OT date may be. Blank = no limit.'],
  ['ALLOW_OVERNIGHT', 'Yes', 'Yes = End time earlier than Start means the next morning (e.g. 10:00 PM – 12:30 AM).'],
  ['SITE_LATLONG', '', 'Site GPS as "lat, long" (e.g. 11.5564, 104.9282). Several sites: separate with ; . Blank = no location check.'],
  ['SITE_RADIUS_M', '500', 'How close to the site (metres) the phone must be when SITE_LATLONG is set.'],
  ['OT_BREAK_START', '11:00', 'When the lunch break starts (24h). On a holiday or day off, only the part of the worked time that falls inside the break (start + the shift Break length) is taken off.'],
  ['REMIND_AFTER_H', '', 'Remind the line manager on Telegram once when a request is still Pending after this many hours. Blank = off.'],
  ['UNPLANNED_OT', 'Allow', 'Staff who are not in the supervisor\'s OT plan for that date (tab OT Plan). Allow = request as usual. Tag = request is saved with the note Unplanned. Block = cannot request.'],
  ['PLAN_TOL_MIN', '15', 'Minutes of difference between the plan and the request that still count as the same OT.'],
  ['WORKING_DAYS', 'Mon,Tue,Wed,Thu,Fri,Sat', 'Working days of the week, e.g. Mon,Tue,Wed,Thu,Fri. Other days count as weekend rate (2X). Blank = Mon-Sat.'],
];

// Header → field. Headers are compared without case, spaces or punctuation ("From:" = "from").
const DATA_FIELDS = {
  no: ['n', 'no', 'nº'], date: ['date', 'otdate'], id: ['idno', 'employeeid', 'id'], name: ['name', 'employeename'],
  kh: ['khmername'], from: ['from', 'start', 'starttime'], to: ['to', 'end', 'endtime'], hours: ['othr', 'othours', 'hours'], rate: ['otrate'], lunch: ['lunchbreak'],
  reason: ['reasonofot', 'reason', 'otreason'], record: ['datetimerecord', 'submitted'], latlong: ['latlong'],
  reviewed: ['reviewedby'], reqId: ['requestid'], status: ['status'], approver: ['approver'], decided: ['decisiontime'],
  rejectReason: ['rejectionreason'], tgRef: ['telegramref'], note: ['note'], dept: ['department'], shift: ['shift'], delay: ['recorddelayh', 'recorddelay'], dist: ['distancem', 'distance'], site: ['nearestsite'],
  plateM: ['platefrommaster'], lastTruck: ['truckfromlastscaleinonotdate'], lastTime: ['timefromlastscaleinonotdate'], cmp: ['comparewithotendtime'],
  ticket: ['scaleticketno', 'ticketno', 'scaleticket'], fp: ['fingerprintcheckout', 'fingerprintcheckouttime', 'fingerprintout'],
};
const REQUIRED_DATA = ['date', 'id', 'name', 'from', 'to', 'hours'];

// ---------------------------------------------------------------- web entry points
function doGet() {
  return json_({ ok: true, app: 'OT Request & Approval' });
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }
  try {
    if (body.action === 'telegram') { handleTelegram_(body); return json_({ ok: true }); }
    const p = body.payload || {};
    switch (body.action) {
      case 'config': return json_({ ok: true, data: Object.assign(publicConfig_(), p.withEmployees ? employeeList_() : {}) });
      case 'lookup': return json_({ ok: true, data: lookupPublic_(p.id) });
      case 'plates': return json_({ ok: true, data: platesFor_(p.date) });
      case 'employees': return json_({ ok: true, data: employeeList_() });
      case 'dept': return json_({ ok: true, data: deptPublic_(p.code) });
      case 'submit': return json_({ ok: true, data: submit_(p) });
      case 'cancel': return json_({ ok: true, data: cancel_(p) });
      case 'plan': return json_({ ok: true, data: planFor_(p) });
      case 'status': return json_({ ok: true, data: statusFor_(p) });
      case 'summary': return json_({ ok: true, data: summary_(p) });
      case 'view': return json_({ ok: true, data: viewData_(p) });
      case 'signup': return json_({ ok: true, data: signupStart_(p) });
      case 'signupStatus': return json_({ ok: true, data: signupStatus_(p) });
      default: return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    const msg = String(err && err.message || err);
    if (!/^[A-Z_]+:/.test(msg)) console.error(body.action + ' failed: ' + msg);   // known user errors are not logged as faults
    return json_({ ok: false, error: msg });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- small helpers
const norm_ = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9º]/g, '');
const tz_ = () => Session.getScriptTimeZone() || 'Asia/Phnom_Penh';
const fmt_ = (d, f) => Utilities.formatDate(d, tz_(), f);
const esc_ = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const prop_ = k => PropertiesService.getScriptProperties().getProperty(k) || '';
const fail_ = (code, msg) => { throw new Error(code + ': ' + msg); };

// Employee IDs are compared as text, so "000123" keeps its zeros; a number cell like 100027 reads "100027" (not "100027.0").
function idText_(v) {
  if (typeof v === 'number') return String(v);
  return String(v == null ? '' : v).trim().replace(/\.0+$/, '');
}

function ss_() { return SpreadsheetApp.getActive(); }

// ---- One master file for every app (Kim, 23 Nov 2026): Google Sheet "Master Data - All - For Apps" ----
const MD_SHEET_DEFAULT = '1AtbdmWOJbYbiXD4vbpz6h5W3G2WWiek_grt1FeQ8hEc';   // Script property MASTER_SHEET_ID wins
let MD_BOOK_ = null;
/** A tab of the master file, or null when it can't be opened (then the app falls back to its old tab). */
function mdTab_(name) {
  try {
    if (!MD_BOOK_) MD_BOOK_ = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('MASTER_SHEET_ID') || MD_SHEET_DEFAULT);
    return MD_BOOK_.getSheetByName(name);
  } catch (e) { console.warn('Master Data file: ' + e); return null; }
}
/** Old tab name -> tab in the master file. */
const MD_MAP_ = { 'Employee & Approver': 'Employee List', 'Working Shift': 'Working Shift' };
function mdOf_(name) { return MD_MAP_[name] ? mdTab_(MD_MAP_[name]) : null; }
// A sheet with no empty rows left at the bottom gets one more, so a new row can always be written.
function ensureRows_(sh, row) { const max = sh.getMaxRows(); if (row > max) sh.insertRowsAfter(max, row - max); }
function sheet_(name) {
  const sh = mdOf_(name) || ss_().getSheetByName(name);
  if (!sh) fail_('SETUP', 'The sheet tab "' + name + '" is missing.');
  return sh;
}

// Finds each field's column (0-based) from the header row. Unknown headers are ignored.
function headerMap_(headers, fields) {
  const keys = headers.map(norm_);
  const map = {};
  Object.keys(fields).forEach(f => {
    for (const alias of fields[f]) { const i = keys.indexOf(alias); if (i >= 0) { map[f] = i; return; } }
  });
  return map;
}

function minutesOf_(s) {
  const m = String(s || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/);
  if (!m) return null;
  let h = +m[1]; const min = +m[2];
  if (min > 59) return null;
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0); } else if (h > 23) return null;
  return h * 60 + min;
}
const hhmm12_ = mins => { const h = Math.floor(mins / 60) % 24, m = mins % 60; return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };

// Sheet serial day number for a yyyy-mm-dd date (no time zone involved).
function serialOf_(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const back = new Date(t);
  if (back.getUTCFullYear() !== +m[1] || back.getUTCMonth() !== +m[2] - 1 || back.getUTCDate() !== +m[3]) return null;
  return Math.round((t - Date.UTC(1899, 11, 30)) / 86400000);
}
const ymdOfSerial_ = n => new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
const dmyOf_ = ymd => { const d = new Date(ymd + 'T00:00:00Z'); return d.getUTCDate() + '-' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + '-' + String(d.getUTCFullYear()).slice(2); };

function todayYmd_() { return fmt_(now_(), 'yyyy-MM-dd'); }

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) fail_('BUSY', 'The system is busy. Please try again.');
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- settings
function settings_() {
  const out = {};
  SETTING_ROWS.slice(1).forEach(r => { out[r[0]] = String(r[1]); });
  const sh = ss_().getSheetByName(OT.SETTINGS);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues().forEach(r => { if (r[0]) out[String(r[0]).trim()] = String(r[1]).trim(); });
  }
  const num = k => (out[k] === '' || isNaN(+out[k]) ? null : +out[k]);
  // Several sites allowed (Kim, 13 Dec 2026): separate them with ; or a new line. The phone must be near ANY of them.
  const rad = num('SITE_RADIUS_M') || 500;
  const sites = String(out.SITE_LATLONG || '').split(/[;\n]+/).map(x => x.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/)).filter(Boolean).map(m => ({ lat: +m[1], lng: +m[2], radius: rad }));
  return {
    timeMode: /^manual/i.test(out.DATE_TIME_MODE || '') ? 'manual' : 'auto',
    workMode: /^(off|no|n|false|0)/i.test(out.WORK_TIME_MODE || 'Actual') ? 'off' : 'actual',
    breakMin: num('OT_BREAK_MIN') || 0,
    breakStart: (function () { const m = /^(\d{1,2}):(\d{2})/.exec(String(out.OT_BREAK_START || '11:00')); return m ? +m[1] * 60 + +m[2] : 660; })(),
    noQrRoles: String(out.NO_QR_ROLES || '').split(/[,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean),
    maxHours: num('MAX_HOURS_PER_REQUEST'),
    maxPast: num('MAX_DAYS_IN_PAST') == null ? 7 : num('MAX_DAYS_IN_PAST'),   // Kim 2026-10-10: back-dating up to 7 days
    maxFuture: num('MAX_DAYS_IN_FUTURE'),
    overnight: !/^(no|n|false|0)$/i.test(out.ALLOW_OVERNIGHT || 'Yes'),
    site: sites[0] || null,
    sites: sites,
    remindH: num('REMIND_AFTER_H'),
    unplanned: /^block/i.test(out.UNPLANNED_OT || '') ? 'block' : /^tag/i.test(out.UNPLANNED_OT || '') ? 'tag' : 'allow',
    planTol: num('PLAN_TOL_MIN') == null ? 15 : num('PLAN_TOL_MIN'),
    workDays: workDays_(out.WORKING_DAYS),
  };
}

/** From day to day ("Monday" to "Saturday", wraps over Sunday) as day numbers (0 = Sunday). null when not given. */
function dayRange_(from, to) {
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const a = names.indexOf(String(from || '').trim().slice(0, 3).toLowerCase()), b = names.indexOf(String(to || '').trim().slice(0, 3).toLowerCase());
  if (a < 0 || b < 0) return null;
  const out = [];
  for (let i = a; ; i = (i + 1) % 7) { out.push(i); if (i === b) break; }
  return out;
}

/** "Mon-Fri" or "Mon,Tue,Sat" to day numbers (0 = Sunday). Blank = Mon-Sat. */
function workDays_(txt) {
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const raw = String(txt || '').trim();
  if (!raw) return [1, 2, 3, 4, 5, 6];
  const idx = w => names.indexOf(String(w).trim().slice(0, 3).toLowerCase());
  const out = {};
  raw.split(/[,;\s]+/).filter(Boolean).forEach(tok => {
    const m = tok.split(/[-–]/);
    if (m.length === 2 && idx(m[0]) >= 0 && idx(m[1]) >= 0) { for (let i = idx(m[0]); ; i = (i + 1) % 7) { out[i] = 1; if (i === idx(m[1])) break; } }
    else if (idx(tok) >= 0) out[idx(tok)] = 1;
  });
  const r = Object.keys(out).map(Number).sort((a, b) => a - b);
  return r.length ? r : [1, 2, 3, 4, 5, 6];
}

/** Test accounts: the overlap check is skipped for them. */
const TEST_IDS = ['999999', '888888', '777777', '666666'];

function publicConfig_() {
  const s = settings_();
  let reasons = [], reasonsEn = [], reasonsFor = [];
  const sh = ss_().getSheetByName(OT.REASON);
  if (sh && sh.getLastRow() > 1) {
    // Column A = the reason (Khmer, "OT01-..."), column B = its English name (Kim, 9 Dec 2026), shown when the form is in English.
    // Column C "For" (Kim, 14 Dec 2026): the groups that may use the reason (FLEET, LOG, WH IB, WH OB, WH GVM, WH BDM, WH METAL), comma separated. Blank = everyone.
    sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(3, sh.getLastColumn())).getDisplayValues().forEach(r => {
      const a = String(r[0] || '').trim();
      if (a) { reasons.push(a); reasonsEn.push(String(r[1] || '').trim()); reasonsFor.push(String(r[2] || '').split(/[,;]+/).map(x => x.replace(/\s+/g, ' ').trim().toUpperCase()).filter(Boolean)); }
    });
  }
  return {
    reasons, reasonsEn, reasonsFor, maxHours: s.maxHours, maxPast: s.maxPast, maxFuture: s.maxFuture, overnight: s.overnight,
    needGps: !!s.site, radius: s.site ? s.site.radius : null, site: s.site ? { lat: s.site.lat, lng: s.site.lng } : null, sites: (s.sites || []).map(x => ({ lat: x.lat, lng: x.lng })), today: todayYmd_(), holidays: holidays_(),
    needDept: Object.keys(depts_()).length > 0, deptKeys: deptKeys_(),
    workMode: s.workMode, breakMin: s.breakMin, breakStart: s.breakStart, lunchChoice: true, lunch2h: true, noQrRoles: s.noQrRoles,
    timeMode: s.timeMode, serverNow: now_().getTime(), maxAutoHours: AUTO_MAX_HOURS, workDays: s.workDays,
    shifts: shifts_().map(x => ({ name: x.name, time: x.time, otStart: hhmm24_(x.end), otFrom: hhmm24_(x.start), breakMin: x.breakMin || 0, workDays: x.workDays })),
  };
}

const reasonKey_ = r => String(r || '').replace(/[.…\s]+$/, '').replace(/\s+/g, ' ').trim().toLowerCase();

function addReason_(reason) {
  const text = String(reason || '').replace(/\s+/g, ' ').trim();
  if (text.length < 3 || text.length > 200) return false;
  if (/^OT\d{2}\s*-/.test(text)) return false;   // the fixed list (OT01 to OT16) is kept as Kim wrote it
  const sh = ss_().getSheetByName(OT.REASON);
  if (!sh) return false;
  return withLock_(() => {
    const last = sh.getLastRow();
    const have = last > 1 ? sh.getRange(2, 1, last - 1, 1).getDisplayValues().map(r => reasonKey_(r[0])) : [];
    if (have.indexOf(reasonKey_(text)) >= 0) return false;
    ensureRows_(sh, last + 1);
    sh.getRange(last + 1, 1).setValue(text);
    sh.getRange(2, 1, last, 1).sort({ column: 1, ascending: true });
    return true;
  });
}

// Khmer names for the holidays listed (in English) in the Setting sheet. A Khmer name typed in the sheet
// (a column whose header has "Khmer", or the column right after "Public Holiday") always wins.
const HOLIDAY_KH = {
  'international new year day': 'ទិវាចូលឆ្នាំសកល',
  'victory day over genocide': 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍',
  "international women's day": 'ទិវានារីអន្តរជាតិ',
  'khmer new year days': 'ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ',
  'khmer new year day': 'ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ',
  'international labor day & visak bochea day': 'ទិវាពលកម្មអន្តរជាតិ និងពិធីបុណ្យវិសាខបូជា',
  'international labor day': 'ទិវាពលកម្មអន្តរជាតិ',
  'visak bochea day': 'ពិធីបុណ្យវិសាខបូជា',
  'royal plowing ceremony': 'ព្រះរាជពិធីច្រត់ព្រះនង្គ័ល',
  "king norodom sihamoni's birthday": 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម ព្រះករុណា ព្រះបាទសម្តេចព្រះបរមនាថ នរោត្តម សីហមុនី',
  "queen monineath's birthday": 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម សម្តេចព្រះមហាក្សត្រី នរោត្តម មុនិនាថ សីហនុ',
  'constitutional day': 'ទិវាប្រកាសរដ្ឋធម្មនុញ្ញ',
  'phcum ben festival': 'ពិធីបុណ្យភ្ជុំបិណ្ឌ',
  'pchum ben festival': 'ពិធីបុណ្យភ្ជុំបិណ្ឌ',
  "commemoration day of king's father": 'ទិវាប្រារព្ធពិធីគោរពព្រះវិញ្ញាណក្ខន្ធ ព្រះករុណា ព្រះបាទសម្តេចព្រះ នរោត្តម សីហនុ',
  'coronation day of king sihamoni': 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ ព្រះករុណា ព្រះបាទសម្តេចព្រះបរមនាថ នរោត្តម សីហមុនី',
  'national independence day': 'ពិធីបុណ្យឯករាជ្យជាតិ',
  'water festival day': 'ព្រះរាជពិធីបុណ្យអុំទូក បណ្តែតប្រទីប និងសំពះព្រះខែ អកអំបុក',
  'peace day in cambodia': 'ទិវាសន្តិភាពនៅកម្ពុជា',
};

// Public holidays from the "Setting" tab: the "Public Holiday" column and the "Date" column just left of it.
function holidays_() {
  const sh = ss_().getSheetByName('Setting');
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getDataRange().getValues();
  const head = v[0].map(norm_);
  const hc = head.indexOf('publicholiday');
  if (hc < 0) return [];
  let dc = -1;
  for (let c = hc - 1; c >= 0; c--) if (head[c] === 'date') { dc = c; break; }
  if (dc < 0) return [];
  const isKh = x => /[\u1780-\u17FF]/.test(String(x || ''));
  let kc = head.findIndex(h => h.indexOf('khmer') >= 0);
  if (kc < 0 && hc + 1 < head.length && !head[hc + 1] && v.slice(1).some(r => isKh(r[hc + 1]))) kc = hc + 1;
  const out = [];
  for (let r = 1; r < v.length; r++) {
    const d = v[r][dc];
    const en = String(v[r][hc] || '').trim();
    if (!(d instanceof Date) || (!en && !(kc >= 0 && v[r][kc]))) continue;
    const typed = kc >= 0 && isKh(v[r][kc]) ? String(v[r][kc]).trim() : (isKh(en) ? en : '');
    out.push({ date: fmt_(d, 'yyyy-MM-dd'), en: isKh(en) ? '' : en, kh: typed || HOLIDAY_KH[en.toLowerCase()] || '' });
  }
  return out;
}

// ---------------------------------------------------------------- employees & approvers
// Read fresh for every submit and approval (the mapping must never be stale there); lookups may use a 2-minute copy.
function readEmployees_() {
  const sh = sheet_(OT.EMP);
  const values = sh.getDataRange().getValues();
  const head = values[0] || [];
  const keys = head.map(norm_);
  const col = test => keys.findIndex(test);
  const c = {
    id: col(k => k === 'idno' || k === 'employeeid' || k === 'id'),
    // "Full Name" first (Kim renamed it, 31 Oct 2026); the old "Name" header still works.
    en: [col(k => k === 'fullname'), col(k => k === 'englishname' || k === 'employeename'), col(k => k === 'name')].find(i => i >= 0),
    kh: col(k => k === 'khmername'),
    otAppr: col(k => k === 'otapprover'),
    mgr: col(k => k !== 'otapprover' && (k.indexOf('manager') >= 0 || k.indexOf('approver') >= 0)),
    tg: col(k => k.indexOf('telegram') >= 0 && k.indexOf('chat') < 0),
    shift: col(k => k === 'shift' || k === 'shiftname'),
    fn: col(k => k === 'function'),
    sec: col(k => k === 'section'),
    role: col(k => k === 'role'),
    grp: col(k => k === 'whgroup'),
    shiftTime: col(k => k.indexOf('workingtime') >= 0 || k === 'shifttime' || k === 'shifthours'),
    pos: col(k => k === 'position' || k === 'jobtitle'),
  };
  if (c.en === undefined) c.en = -1;
  if (c.id < 0 || c.en < 0 || c.mgr < 0) fail_('SETUP', '"' + OT.EMP + '" needs ID No., Name and Direct Manager (Approver) columns.');
  const byId = {};
  for (let r = 1; r < values.length; r++) {
    const id = idText_(values[r][c.id]);
    if (!id) continue;
    const rec = {
      id, raw: values[r][c.id], row: r + 1,
      en: String(values[r][c.en] || '').trim(),
      kh: c.kh >= 0 ? String(values[r][c.kh] || '').trim() : '',
      // Kim, 9 Dec 2026: OT requests go to the person named in "OT Approver"; blank = the Direct Manager.
      manager: (c.otAppr >= 0 && String(values[r][c.otAppr] || '').trim()) || String(values[r][c.mgr] || '').trim(),
      dm: String(values[r][c.mgr] || '').trim(),
      otAppr: c.otAppr >= 0 ? String(values[r][c.otAppr] || '').trim() : null,
      telegram: c.tg >= 0 ? String(values[r][c.tg] || '').trim() : '',
      shift: c.shift >= 0 ? String(values[r][c.shift] || '').trim() : '',
      fn: c.fn >= 0 ? String(values[r][c.fn] || '').trim() : '',
      section: c.sec >= 0 ? String(values[r][c.sec] || '').trim() : '',
      position: c.pos >= 0 ? String(values[r][c.pos] || '').trim() : '',
      role: c.role >= 0 ? String(values[r][c.role] || '').trim() : '',
      group: c.grp >= 0 ? String(values[r][c.grp] || '').replace(/\s+/g, ' ').trim().toUpperCase() : '',
      shiftTime: c.shiftTime >= 0 ? shiftText_(values[r][c.shiftTime]) : '',
    };
    (byId[id] = byId[id] || []).push(rec);
  }
  return byId;
}

// Khmer names already typed in old OT rows: used while "Khmer Name" is still blank in Employee & Approver.
function khmerFromHistory_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('kh_hist');
  if (hit) return JSON.parse(hit);
  const sh = sheet_(OT.DATA);
  const last = sh.getLastRow();
  const out = {};
  if (last > 1) {
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const m = headerMap_(head, DATA_FIELDS);
    if (m.id != null && m.kh != null) {
      const ids = sh.getRange(2, m.id + 1, last - 1, 1).getValues();
      const kh = sh.getRange(2, m.kh + 1, last - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) { const k = String(kh[i][0] || '').trim(); if (k) out[idText_(ids[i][0])] = k; }
    }
  }
  try { cache.put('kh_hist', JSON.stringify(out), 600); } catch (e) { /* too big for cache: fine */ }
  return out;
}

function readApprovers_() {
  const sh = ss_().getSheetByName(OT.APPROVERS);
  const list = [];
  if (!sh || sh.getLastRow() < 2) return list;
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, APPROVER_COLS.length).getValues();
  v.forEach((r, i) => list.push({
    row: i + 2, username: normUser_(r[0]), manager: String(r[1] || ''), chatId: String(r[2] || '').trim(),
    tgName: String(r[3] || ''), active: !/^(no|n|false|0)$/i.test(String(r[5] || 'Yes')),
  }));
  return list;
}
const normName_ = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const normUser_ = u => String(u || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '').toLowerCase();

/**
 * The one place that decides who approves an employee's OT. Returns
 *   { ok: true, emp, manager, username, chatId }  or  { ok: false, code, msg, emp? }
 * It never falls back to another person: a missing or doubtful link is reported instead.
 */
function resolveApprover_(id, employees, approvers) {
  const recs = employees[idText_(id)];
  if (!recs) return { ok: false, code: 'NOTFOUND', msg: 'Employee ID not found.' };
  if (recs.length > 1) return { ok: false, code: 'DUPLICATE', msg: 'This Employee ID is listed ' + recs.length + ' times in "' + OT.EMP + '".' };
  const emp = recs[0];
  if (!emp.manager) return { ok: false, code: 'NOMANAGER', msg: 'No line manager is set for this employee.', emp };
  const username = normUser_(emp.telegram);
  let matches = username ? approvers.filter(a => a.username === username && a.active && a.chatId) : [];
  // A manager who signed up with their own link is matched by their name in "Direct Manager (Approver)".
  if (!matches.length) { const mk = normName_(emp.manager); matches = approvers.filter(a => a.active && a.chatId && normName_(a.manager) === mk); }
  if (!matches.length && !username) return { ok: false, code: 'NOTELEGRAM', msg: 'Line manager ' + emp.manager + ' has not signed up on the OT bot yet (sheet menu OT App → Approver sign-up links).', emp, manager: emp.manager };
  if (!matches.length) return { ok: false, code: 'NOTREGISTERED', msg: 'Line manager @' + username + ' has not pressed Start on the OT bot yet.', emp, manager: emp.manager };
  const chats = Array.from(new Set(matches.map(a => a.chatId)));
  if (chats.length > 1) return { ok: false, code: 'AMBIGUOUS', msg: '@' + username + ' is registered with more than one Telegram account in "' + OT.APPROVERS + '".', emp, manager: emp.manager };
  return { ok: true, emp, manager: emp.manager, username, chatId: chats[0] };
}

function employeesCached_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('emp_v3');
  if (hit) return JSON.parse(hit);
  const e = readEmployees_();
  try { cache.put('emp_v3', JSON.stringify(e), 120); } catch (err) { /* large list: skip cache */ }
  return e;
}

// For the search box: ID, English name and Khmer name of every employee (no Telegram details).
// It also carries each person's line manager name and whether that manager can get Telegram yet, so picking a
// name fills the form at once. The server still re-checks the employee and manager on every submit.
function employeeList_() {
  const cfg0 = settings_();
  const employees = employeesCached_();
  const approvers = readApprovers_();
  const list = [];
  Object.keys(employees).forEach(id => {
    if (employees[id].length > 1) return;   // duplicated IDs are refused at lookup and submit
    const e = employees[id][0];
    const r = resolveApprover_(id, employees, approvers);
    list.push({ id, en: e.en, kh: e.kh || '', manager: e.manager || '', ready: r.ok, shift: e.shift || '', shiftTime: e.shiftTime || '', fixedShift: fixedShiftOut_(fixedShiftFor_(e)), shiftChoices: shiftChoicesOut_(e), otStart: shiftEndHHMM_(e.shiftTime), group: e.group || '', noQr: noQrOf_(e, cfg0), driver: /^driver$/i.test(e.role || '') });
  });
  list.sort((a, b) => a.en.localeCompare(b.en));
  return { list };
}

function lookupPublic_(id) {
  id = idText_(id);
  if (!/^[A-Za-z0-9-]{1,20}$/.test(id)) fail_('INVALID', 'Please enter a valid Employee ID.');
  const employees = employeesCached_();
  const r = resolveApprover_(id, employees, readApprovers_());
  if (!r.ok && (r.code === 'NOTFOUND' || r.code === 'DUPLICATE')) fail_(r.code, r.msg);
  const emp = r.emp;
  return {
    id: emp.id, en: emp.en, kh: emp.kh || '',
    manager: emp.manager || '', ready: r.ok, problem: r.ok ? '' : r.code,
    shift: emp.shift || '', shiftTime: emp.shiftTime || '', fixedShift: fixedShiftOut_(fixedShiftFor_(emp)), shiftChoices: shiftChoicesOut_(emp), otStart: shiftEndHHMM_(emp.shiftTime), group: emp.group || '', noQr: noQrOf_(emp, settings_()), driver: /^driver$/i.test(emp.role || ''),
  };
}

// ---------------------------------------------------------------- shift times (Auto date & time)
// "Shift Working Time" is text like "7:00 AM to 4:00 PM" (or 07:00-16:00). In Auto mode OT starts when the
// shift ends and stops at the moment the request is sent. Night shifts (12:00 PM to 4:00 AM) work the same way.
const AUTO_MAX_HOURS = 16;   // sent more than 16 h after the shift ended = before the shift ended → refused
function now_() { return new Date(); }

function shiftText_(v) {
  if (v instanceof Date) return hhmm12_(v.getHours() * 60 + v.getMinutes());
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
}
function parseShift_(text) {
  const t = String(text || '').match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/gi);
  if (!t || t.length < 2) return null;
  const toMin = x => {
    const m = x.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i);
    let h = +m[1]; const mm = +(m[2] || 0), ap = (m[3] || '').toLowerCase();
    if (h > 23 || mm > 59) return null;
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return h * 60 + mm;
  };
  const a = toMin(t[0]), b = toMin(t[t.length - 1]);
  return a == null || b == null ? null : { start: a, end: b };
}
const hhmm24_ = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function shiftEndHHMM_(text) { const p = parseShift_(text); return p ? hhmm24_(p.end) : ''; }

// One time cell from "Working Shift": "16:00", "4:00 PM", "16:00:00" or a time value.
function parseTime_(v, shown) {
  const m = String(shown == null ? '' : shown).trim().match(/^(\d{1,2})(?:[:.](\d{2}))?(?:[:.]\d{2})?\s*(am|pm)?$/i);
  if (m) {
    let h = +m[1]; const mm = +(m[2] || 0), ap = (m[3] || '').toLowerCase();
    if (h > 23 || mm > 59) return null;
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return h * 60 + mm;
  }
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
  if (typeof v === 'number' && v >= 0 && v < 1) return Math.round(v * 1440) % 1440;
  return null;
}

// "Working Shift": [{ name, start, end, time }] in sheet order; rows without a name or readable times are skipped.
function shifts_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('shifts');
  if (hit) return JSON.parse(hit);
  const out = [];
  const sh = mdOf_(OT.SHIFTS) || ss_().getSheetByName(OT.SHIFTS);
  if (sh && sh.getLastRow() > 1) {
    const w = sh.getLastColumn();
    const head = sh.getRange(1, 1, 1, w).getValues()[0].map(norm_);
    const col = (...names) => head.findIndex(k => names.indexOf(k) >= 0);
    const cn = col('shiftid', 'shift', 'shiftname', 'name'), cf = col('fromtime', 'from', 'start', 'starttime'), ct = col('totime', 'to', 'end', 'endtime');
    const wf = col('workingdayfrom', 'workdayfrom'), wt = col('workingdayto', 'workdayto'), cb = col('break', 'breakmin', 'breakminutes', 'breaktime', 'lunchbreak');
    if (cn >= 0 && cf >= 0 && ct >= 0) {
      const rng = sh.getRange(2, 1, sh.getLastRow() - 1, w);
      const v = rng.getValues(), d = rng.getDisplayValues();
      for (let r = 0; r < v.length; r++) {
        const name = String(d[r][cn] || '').replace(/\s+/g, ' ').trim();
        const start = parseTime_(v[r][cf], d[r][cf]), end = parseTime_(v[r][ct], d[r][ct]);
        if (!name || start == null || end == null || out.some(x => x.name.toLowerCase() === name.toLowerCase())) continue;
        out.push({ name, start, end, time: hhmm12_(start) + ' – ' + hhmm12_(end), breakMin: cb >= 0 ? breakMin_(v[r][cb], d[r][cb]) : 0, workDays: wf >= 0 && wt >= 0 ? dayRange_(d[r][wf], d[r][wt]) : null });
      }
    }
  }
  try { cache.put('shifts', JSON.stringify(out), 120); } catch (e) { /* small list; read again next time */ }
  return out;
}

// "Break" of a shift in minutes: 1:00 or 01:00:00 = 60, 1 = 1 hour, 60 = 60 minutes.
function breakMin_(v, disp) {
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
  const t = String(disp == null ? v : disp).trim();
  let m = t.match(/^(\d{1,2}):(\d{2})/); if (m) return +m[1] * 60 + +m[2];
  const n = parseFloat(t); if (!isFinite(n) || n <= 0) return 0;
  return n <= 8 ? Math.round(n * 60) : Math.round(n);
}
// "Shift Exceptions" (master file, Kim 18 Dec 2026): a group of staff with their own fixed working hours, found by Function, Section
// Position (contains) and Role (equals), blank = any, e.g. Warehouse & Logistics / LOG_FLEET / "Driver" = 05:30 - 14:30. Columns: Function, Section, Position contains,
// Shift name, From, To, Break (optional), Active (blank or Y/Yes/1/✔ = on; N/No/0 = off).
function shiftRules_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('shiftrules');
  if (hit) return JSON.parse(hit);
  const out = [];
  try {
    const sh = mdTab_('Shift Exceptions');
    if (sh && sh.getLastRow() > 1) {
      const w = sh.getLastColumn();
      const head = sh.getRange(1, 1, 1, w).getValues()[0].map(norm_);
      const col = (...names) => head.findIndex(k => names.indexOf(k) >= 0);
      const cfn = col('function'), csec = col('section'), cpos = col('positioncontains', 'position'), cn = col('shiftname', 'shift', 'name'), cf = col('from', 'fromtime', 'start'), ct = col('to', 'totime', 'end'), cb = col('break', 'breakmin'), ca = col('active'), crole = col('role');
      if (cn >= 0 && cf >= 0 && ct >= 0) {
        const rng = sh.getRange(2, 1, sh.getLastRow() - 1, w), v = rng.getValues(), d = rng.getDisplayValues();
        for (let r = 0; r < v.length; r++) {
          const name = String(d[r][cn] || '').replace(/\s+/g, ' ').trim();
          const start = parseTime_(v[r][cf], d[r][cf]), end = parseTime_(v[r][ct], d[r][ct]);
          const act = ca >= 0 ? String(d[r][ca] || '').trim().toLowerCase() : '';
          if (!name || start == null || end == null || /^(n|no|0|false|off)$/.test(act)) continue;
          out.push({ name, start, end, time: hhmm12_(start) + ' – ' + hhmm12_(end), breakMin: cb >= 0 ? breakMin_(v[r][cb], d[r][cb]) : 0, workDays: null,
            rule: { fn: cfn >= 0 ? String(d[r][cfn] || '').trim().toLowerCase() : '', section: csec >= 0 ? String(d[r][csec] || '').trim().toLowerCase() : '', pos: cpos >= 0 ? String(d[r][cpos] || '').trim().toLowerCase() : '', role: crole >= 0 ? String(d[r][crole] || '').trim().toLowerCase() : '' } });
        }
      }
    }
  } catch (e) { console.warn('Shift Exceptions not read: ' + e); }
  try { cache.put('shiftrules', JSON.stringify(out), 120); } catch (e) { /* small list */ }
  return out;
}
/** Every exception shift that applies to this employee (Kim, 22 Dec 2026: drivers start at different times, so a group can have several). */
function fixedChoicesFor_(emp) {
  if (!emp) return [];
  const fn = String(emp.fn || '').trim().toLowerCase(), sec = String(emp.section || '').trim().toLowerCase(), pos = String(emp.position || '').trim().toLowerCase(), role = String(emp.role || '').trim().toLowerCase();
  return shiftRules_().filter(x => (!x.rule.fn || x.rule.fn === fn) && (!x.rule.section || x.rule.section === sec) && (!x.rule.pos || pos.indexOf(x.rule.pos) >= 0) && (!x.rule.role || x.rule.role === role));   // Role column = Driver (Kim, 22 Dec 2026: Assistant Drivers have Role Driver too)
}
/** The one locked exception shift, or null when there is none or the group has several to choose from. */
function fixedShiftFor_(emp) {
  const c = fixedChoicesFor_(emp);
  return c.length === 1 ? c[0] : null;
}
const shiftChoicesOut_ = emp => { const c = fixedChoicesFor_(emp); return c.length > 1 ? c.map(fixedShiftOut_) : null; };
const fixedShiftOut_ = x => x ? { name: x.name, time: x.time, otStart: hhmm24_(x.end), otFrom: hhmm24_(x.start), breakMin: x.breakMin || 0, workDays: x.workDays } : null;
/** Working Shift rows plus the exception shifts (for lookups by name; the form never lists the exception ones). */
function allShifts_() { return shifts_().concat(shiftRules_()); }
/** Run once from the editor: adds the "Shift Exceptions" tab to the master file with the Drivers rule. Never changes an existing tab. */
function setupShiftExceptions() {
  const sh0 = mdTab_('Working Shift');
  if (!sh0) throw new Error('The master file could not be opened.');
  const book = sh0.getParent();
  if (book.getSheetByName('Shift Exceptions')) return 'The Shift Exceptions tab already exists. Nothing changed.';
  const sh = book.insertSheet('Shift Exceptions');
  sh.getRange(1, 1, 1, 8).setValues([['Function', 'Section', 'Position contains', 'Shift name', 'From', 'To', 'Break', 'Active']]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  sh.getRange(2, 1, 2, 8).setValues([['Warehouse & Logistics', 'LOG_FLEET', 'Driver', 'Driver 05:30', '05:30', '14:30', '1:00', 'Yes'], ['Warehouse & Logistics', 'LOG_FLEET', 'Driver', 'Driver 07:00', '07:00', '16:00', '1:00', 'Yes']]);
  sh.getRange(2, 5, 2, 2).setNumberFormat('@');
  return 'Created the Shift Exceptions tab with one row: Warehouse & Logistics / LOG_FLEET / Driver = 05:30 - 14:30 (Drivers and Assistant Drivers of Transport & Fleet; forklift drivers are in other sections and are not included).';
}
// The shift the employee picked on the form, checked against "Working Shift". Required once that tab has rows.
function pickedShift_(name, emp) {
  const fixed = fixedShiftFor_(emp);   // a fixed-hours group never picks: their shift is set by the Shift Exceptions rule
  if (fixed) return fixed;
  const choices = fixedChoicesFor_(emp);   // several exception shifts (e.g. drivers): pick one of those only
  if (choices.length) {
    const w = String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const c = choices.filter(x => x.name.toLowerCase() === w)[0];
    if (!c) fail_('NOSHIFT', w ? 'That shift is no longer in the list. Please reload the page and pick your shift again.' : 'Please choose your shift.');
    return c;
  }
  const list = shifts_();
  if (!list.length) return null;
  const want = String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const hit = list.filter(x => x.name.toLowerCase() === want)[0];
  if (!hit) fail_('NOSHIFT', want ? 'That shift is no longer in the list. Please reload the page and pick your shift again.' : 'Please choose your shift.');
  return hit;
}

/** Actual mode: the OT inside one worked day = the time before the shift starts + the time after it ends (minutes). */
function splitOt_(a, b, shift, breakMin, breakStart, lunch) {
  if (!shift || shift.start == null || shift.end == null) fail_('NOSHIFT', 'Please choose your shift.');
  if (b <= a) b += 1440;
  let S = shift.start, E = shift.end;
  if (E <= S) E += 1440;
  let best = null;
  [-1440, 0, 1440].forEach(k => {
    const ov = Math.max(0, Math.min(b, E + k) - Math.max(a, S + k));
    const dist = Math.abs((S + E) / 2 + k - (a + b) / 2);
    if (!best || ov > best.ov || (ov === best.ov && dist < best.dist)) best = { k, ov, dist };
  });
  S += best.k; E += best.k;
  const before = Math.max(0, Math.min(b, S) - a), after = Math.max(0, b - Math.max(a, E));
  // The lunch break (default 11:00 for the shift's Break length, else 1 h) always comes off the OT that falls inside it, in S1, S2 or any shift (Kim, 17 Dec 2026).
  const brk = (shift && shift.breakMin) || breakMin || 60, bs = breakStart == null ? 660 : breakStart;
  const inBrk = (x, y) => [0, 1440].reduce((n, k) => n + Math.max(0, Math.min(y, bs + k + brk) - Math.max(x, bs + k)), 0);
  // Kim, 30 Dec 2026: working through the lunch break counts as OT (the times are wholly inside the break).
  if (!before && !after && [0, 1440].some(k => a >= bs + k && b <= bs + k + brk)) return { before: 0, after: 0, minutes: b - a, hours: Math.round((b - a) / 60 * 100) / 100, brk: 0, lap: 0, lunchOt: true };
  const lap = inBrk(a, Math.min(b, S)) + inBrk(Math.max(a, E), b);
  const cut = lunch == null ? lap : Math.min(lunch, lunch > brk && lap > 0 ? before + after : lap);   // the break the staff member chose, when the OT covers lunch; 2 hours comes off in full (Kim, 24 Dec 2026)
  const total = before + after - cut;
  return { before, after, minutes: total, hours: Math.round(total / 60 * 100) / 100, brk: cut, lap };
}
const durText_ = m => Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';

// The OT date and times for "now": OT starts when the shift ends. Refused before the shift has ended.
function autoTimes_(shift, now) {
  const sh = shift && shift.end != null ? shift : null;
  if (!sh) fail_('NOSHIFT', 'Please choose your shift.');
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const elapsed = (nowMin - sh.end + 1440) % 1440;
  if (elapsed < 1 || elapsed > AUTO_MAX_HOURS * 60) fail_('EARLY', 'Your shift ends at ' + hhmm12_(sh.end) + '. OT can be requested only after that time.');
  const day = new Date(now.getTime());
  if (nowMin < sh.end) day.setDate(day.getDate() - 1);   // OT went past midnight: it belongs to the day the shift ended
  return { date: fmt_(day, 'yyyy-MM-dd'), start: hhmm24_(sh.end), end: hhmm24_(nowMin) };
}

// ---------------------------------------------------------------- department QR codes
// "OT Departments": one row per department. makeDepartmentQR() gives each named row a random Department ID;
// the printed QR holds the form link with that ID (…/overtime/?d=D-XXXXXX). Active = No turns a code off.
function depts_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('depts');
  if (hit) return JSON.parse(hit);
  const out = {};
  const sh = ss_().getSheetByName(OT.DEPTS);
  if (sh && sh.getLastRow() > 1) {
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(norm_);
    const cName = head.indexOf('department'), cId = head.indexOf('departmentid'), cAct = head.indexOf('active');
    if (cName >= 0 && cId >= 0) {
      sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues().forEach(r => {
        const id = String(r[cId]).trim().toUpperCase(), name = String(r[cName]).trim();
        if (id && name && !(cAct >= 0 && /^(no|n|false|0)$/i.test(String(r[cAct]).trim()))) out[id] = name;
      });
    }
  }
  try { cache.put('depts', JSON.stringify(out), 120); } catch (e) { /* small list */ }
  return out;
}

// The Function written on each QR row (column "Function"), by code. Used to refuse a scan of another function's QR.
function deptFunctions_() {
  const out = {};
  const sh = ss_().getSheetByName(OT.DEPTS);
  if (!sh || sh.getLastRow() < 2) return out;
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(norm_);
  const cId = head.indexOf('departmentid'), cFn = head.indexOf('function');
  if (cId < 0 || cFn < 0) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues().forEach(r => {
    const id = String(r[cId]).trim().toUpperCase(), fn = String(r[cFn]).trim();
    if (id && fn) out[id] = fn;
  });
  return out;
}

// Fingerprints of the active department codes (SHA-256 → name), so the phone can check a scan at once
// without a server round trip. The codes themselves are never sent; submit_ checks the real code again.
function deptKeys_() {
  const out = {};
  const list = depts_();
  Object.keys(list).forEach(code => {
    out[Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, code, Utilities.Charset.UTF_8)
      .map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('')] = list[code];
  });
  return out;
}

// The code may be the bare ID or the whole link from the QR.
function deptCode_(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/[?&]d=([A-Za-z0-9-]+)/);
  return (m ? m[1] : s).toUpperCase().slice(0, 30);
}

function deptPublic_(raw) {
  const code = deptCode_(raw);
  const name = code && depts_()[code];
  if (!name) fail_('BAD_QR', 'This QR code is not a valid department code. Please scan your department QR code again.');
  return { code, name };
}

// ---------------------------------------------------------------- OT Data access
function dataSheet_() {
  const sh = sheet_(OT.DATA);
  const lastCol = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const map = headerMap_(head, DATA_FIELDS);
  const missing = REQUIRED_DATA.filter(f => map[f] == null);
  if (missing.length) fail_('SETUP', '"' + OT.DATA + '" is missing columns: ' + missing.join(', '));
  if (map.reqId == null || map.status == null) fail_('SETUP', 'Run setup() once to add the Request ID and Status columns.');
  return { sh, head, map, width: lastCol };
}

function findRequestRow_(ds, reqId) {
  const last = ds.sh.getLastRow();
  if (last < 2 || !reqId) return null;
  const ids = ds.sh.getRange(2, ds.map.reqId + 1, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === reqId) return i + 2;
  return null;
}

// A request that crosses a rate boundary is saved as one row per rate, all with the same Request ID (Kim, 23 Dec 2026).
function rowsOf_(ds, reqId) {
  const last = ds.sh.getLastRow();
  if (last < 2 || !reqId) return [];
  const ids = ds.sh.getRange(2, ds.map.reqId + 1, last - 1, 1).getValues(), out = [];
  ids.forEach((x, i) => { if (String(x[0]) === reqId) out.push(i + 2); });
  return out;
}

/** The whole request: for a split one, From of the first row, To of the last row and the hours added up. */
function readRow_(ds, row) {
  const rec = readOne_(ds, row), rows = rowsOf_(ds, rec.reqId);
  if (rows.length < 2) return rec;
  const parts = rows.map(r => (r === row ? rec : readOne_(ds, r)));
  const first = parts[0], end = parts[parts.length - 1];
  return Object.assign({}, rec, { date: first.date, dateText: first.dateText, from: first.from, to: end.to, hours: Math.round(parts.reduce((n, p) => n + (+p.hours || 0), 0) * 100) / 100 });
}

function readOne_(ds, row) {
  const v = ds.sh.getRange(row, 1, 1, ds.width).getValues()[0];
  const d = ds.sh.getRange(row, 1, 1, ds.width).getDisplayValues()[0];
  const g = f => (ds.map[f] == null ? '' : v[ds.map[f]]);
  const gd = f => (ds.map[f] == null ? '' : d[ds.map[f]]);
  const date = g('date');
  return {
    row, reqId: String(g('reqId')), status: String(g('status') || ''), id: idText_(g('id')),
    en: String(g('name') || ''), kh: String(g('kh') || ''),
    date: date instanceof Date ? fmt_(date, 'yyyy-MM-dd') : '', dateText: gd('date'),
    from: gd('from'), to: gd('to'), hours: g('hours'), reason: String(g('reason') || ''),
    approver: String(g('approver') || ''), reviewed: String(g('reviewed') || ''),
    decided: gd('decided'), rejectReason: String(g('rejectReason') || ''), tgRef: String(g('tgRef') || ''),
    submitted: gd('record'), note: String(g('note') || ''), cmp: String(gd('cmp') || ''), dept: String(g('dept') || ''),
    shift: String(g('shift') || ''),
  };
}

// Status, decision and Telegram reference go on every row of the request.
function setCells_(ds, row, fields) {
  const reqId = ds.map.reqId == null ? '' : String(ds.sh.getRange(row, ds.map.reqId + 1).getValue());
  const rows = reqId ? rowsOf_(ds, reqId) : [];
  (rows.length ? rows : [row]).forEach(r => Object.keys(fields).forEach(f => {
    if (ds.map[f] == null) return;
    const cell = ds.sh.getRange(r, ds.map[f] + 1);
    cell.setValue(fields[f]);
    if (f === 'decided') cell.setNumberFormat('d-mmm-yy h:mm am/pm');
  }));
}

// ---------------------------------------------------------------- submit
/** "OT Rate" (Kim, 23 Dec 2026): 1X public holiday, 1.5X normal day, 2X Sunday or night. Same rule as the month report:
 *  a request that crosses 5 AM / 10 PM shows both, e.g. "1.5X+2X". date = 'yyyy-MM-dd', s / e = minutes of the day. */
function otRate_(date, s, e) {
  const hol = {};
  holidays_().forEach(h => { hol[h.date] = true; });
  const one = (d, g, h) => (g >= 1320 || h < 300) ? '2X' : new Date(d + 'T00:00:00Z').getUTCDay() === 0 ? '2X' : hol[d] ? '1X' : '1.5X';
  const night = (s >= 1320 && e >= s) || (s < 300 && e >= s && e <= 300) || (s >= 1320 && e <= 300);
  if (night || (e >= s && s >= 300 && e <= 1320)) return one(date, s, e);
  const end = e <= s ? e + 1440 : e;
  const pts = [s].concat([300, 1320, 1740, 2760].filter(c => c > s && c < end), [end]);
  const next = new Date(new Date(date + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const r = one(pts[i] >= 1440 ? next : date, pts[i] % 1440, pts[i + 1] % 1440);
    if (out.indexOf(r) < 0) out.push(r);
  }
  return out.sort().join('+');
}

/** One part per OT rate (Kim, 23 Dec 2026: "create two rows for the split"). s, e = worked minutes; shift = null when every minute is OT.
 *  lunch = hours already taken off; hours = the request's OT total, which the parts add up to. */
function splitRows_(date, s, e, shift, lunch, breakStart, hours) {
  const end = e <= s ? e + 1440 : e;
  const pts = [s].concat([300, 1320, 1440, 1740, 2760].filter(c => c > s && c < end), [end]);
  const over = (a, b, x, y) => Math.max(0, Math.min(b, y) - Math.max(a, x));
  let S = null, E = null;
  if (shift && shift.start != null && shift.end != null) {
    S = shift.start; E = shift.end <= shift.start ? shift.end + 1440 : shift.end;
    let best = null;
    [-1440, 0, 1440].forEach(k => { const ov = over(s, end, S + k, E + k), dist = Math.abs((S + E) / 2 + k - (s + end) / 2); if (!best || ov > best.ov || (ov === best.ov && dist < best.dist)) best = { k, ov, dist }; });
    S += best.k; E += best.k;
  }
  const dayOf = m => (m < 1440 ? date : new Date(new Date(date + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10));
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    segs.push({ a, b, min: b - a - (S == null ? 0 : over(a, b, S, E)), lunch: 0 });
  }
  // The lunch break comes off the part it falls in.
  let left = Math.round((lunch || 0) * 60);
  const bs = breakStart == null ? 660 : breakStart;
  segs.forEach(g => { const lap = over(g.a, g.b, bs, bs + Math.max(60, left)) + over(g.a, g.b, bs + 1440, bs + 1440 + Math.max(60, left)); const cut = Math.min(left, lap, g.min); g.min -= cut; g.lunch += cut; left -= cut; });
  if (left > 0) { const g = segs.slice().sort((x, y) => y.min - x.min)[0]; g.min -= left; g.lunch += left; }
  const parts = [];
  segs.forEach(g => {
    if (g.min <= 0) return;
    const rate = otRate_(dayOf(g.a), g.a % 1440, g.b % 1440), prev = parts[parts.length - 1];
    if (prev && prev.rate === rate) { prev.b = g.b; prev.min += g.min; prev.lunch += g.lunch; }
    else parts.push({ rate, b: g.b, min: g.min, lunch: g.lunch });
  });
  if (parts.length < 2) return [{ a: s, b: end, day: 0, rate: parts.length ? parts[0].rate : otRate_(date, s, e), hours, lunch: lunch || 0 }];
  const total = parts.reduce((n, p) => n + p.min, 0);
  let used = 0;
  return parts.map((p, i) => {
    const a = i ? parts[i - 1].b : s, last = i === parts.length - 1;
    const h = last ? Math.round((hours - used) * 100) / 100 : Math.round(hours * p.min / total * 100) / 100;
    used += h;
    return { a, b: last ? end : p.b, day: a >= 1440 ? 1 : 0, rate: p.rate, hours: h, lunch: p.lunch / 60 };
  });
}

function newRequestId_(ds) {
  const day = fmt_(new Date(), 'yyMMdd');
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (let t = 0; t < 10; t++) {
    let s = '';
    for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
    const id = 'OT-' + day + '-' + s;
    if (!findRequestRow_(ds, id)) return id;
  }
  fail_('BUSY', 'Could not create a Request ID. Please try again.');
}

function validate_(p, cfg) {
  const date = String(p.date || '');
  const serial = serialOf_(date);
  if (serial == null) fail_('INVALID', 'Please choose a valid OT date.');
  const s = minutesOf_(p.start), e = minutesOf_(p.end);
  if (s == null) fail_('INVALID', 'Please enter a valid start time.');
  if (e == null) fail_('INVALID', 'Please enter a valid end time.');
  if (s === e) fail_('INVALID', 'Start and end time cannot be the same.');
  const overnight = e < s;
  if (overnight && !cfg.overnight) fail_('INVALID', 'End time must be after start time.');
  const minutes = overnight ? e + 1440 - s : e - s;
  const hours = Math.round(minutes / 60 * 100) / 100;
  if (cfg.maxHours != null && hours > cfg.maxHours) fail_('INVALID', 'OT cannot be more than ' + cfg.maxHours + ' hours in one request.');
  const today = serialOf_(todayYmd_());
  if (cfg.maxPast != null && serial < today - cfg.maxPast) fail_('INVALID', 'The OT date is too far in the past (limit ' + cfg.maxPast + ' days).');
  if (cfg.maxFuture != null && serial > today + cfg.maxFuture) fail_('INVALID', 'The OT date is too far ahead (limit ' + cfg.maxFuture + ' days).');
  const reason = String(p.reason || '').trim().replace(/\s+/g, ' ');
  if (reason.length < 3) fail_('INVALID', 'Please enter the OT reason.');
  if (reason.length > 500) fail_('INVALID', 'The reason is too long (500 characters at most).');
  let latlong = '', distM = '', siteNo = '';
  if (cfg.site) {
    const lat = +p.lat, lng = +p.lng;
    if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) fail_('GPS', 'Location is needed. Please allow location and try again.');
    const ds_ = (cfg.sites && cfg.sites.length ? cfg.sites : [cfg.site]).map(x => distanceM_(lat, lng, x.lat, x.lng));
    const dist = Math.min.apply(null, ds_);
    distM = Math.round(dist); siteNo = 'Site ' + (ds_.indexOf(dist) + 1);   // order of SITE_LATLONG; kept so Kim can see how far people send from
    if (dist > cfg.site.radius) fail_('GPS', 'You are ' + Math.round(dist) + ' m from the nearest site. OT can only be requested within ' + cfg.site.radius + ' m.');
    latlong = lat.toFixed(6) + ', ' + lng.toFixed(6);
  }
  return { date, serial, s, e, overnight, minutes, hours, reason, latlong, distM, siteNo };
}

function distanceM_(a, b, c, d) {
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(c - a), dLng = rad(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Same employee, same time already on file (any status but Rejected) → refuse, so a request is never entered twice.
function findOverlap_(ds, id, v) {
  const last = ds.sh.getLastRow();
  if (last < 2) return null;
  const n = last - 1, m = ds.map;
  const ids = ds.sh.getRange(2, m.id + 1, n, 1).getValues();
  const dates = ds.sh.getRange(2, m.date + 1, n, 1).getValues();
  const from = ds.sh.getRange(2, m.from + 1, n, 1).getDisplayValues();
  const to = ds.sh.getRange(2, m.to + 1, n, 1).getDisplayValues();
  const st = ds.sh.getRange(2, m.status + 1, n, 1).getValues();
  const rq = ds.sh.getRange(2, m.reqId + 1, n, 1).getValues();
  const start = v.serial * 1440 + v.s, end = start + v.minutes;
  for (let i = 0; i < n; i++) {
    if (idText_(ids[i][0]) !== id || [STATUS.REJECTED, STATUS.CANCELLED].indexOf(String(st[i][0])) >= 0) continue;
    const d = dates[i][0];
    if (!(d instanceof Date)) continue;
    const ds0 = serialOf_(fmt_(d, 'yyyy-MM-dd'));
    if (ds0 == null || Math.abs(ds0 - v.serial) > 1) continue;
    const a = minutesOf_(from[i][0]), b = minutesOf_(to[i][0]);
    if (a == null || b == null) continue;
    const s2 = ds0 * 1440 + a, e2 = s2 + (b <= a ? b + 1440 - a : b - a);
    if (start < e2 && s2 < end) return { row: i + 2, reqId: String(rq[i][0] || ''), from: from[i][0], to: to[i][0] };
  }
  return null;
}

// Khmer letters (and spaces) only, at least 2 of them.
const isKhmerName_ = s => /^[\u1780-\u17FF\u19E0-\u19FF ]+$/.test(s) && s.replace(/ /g, '').length >= 2 && s.length <= 60;
// Writes a typed Khmer name into an empty "Khmer Name" cell of that employee's row (never over an existing name).
function saveKhmerName_(emp, kh) {
  try {
    const sh = sheet_(OT.EMP);
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(norm_);
    const col = head.indexOf('khmername');
    if (col < 0 || !emp.row) return;
    const cell = sh.getRange(emp.row, col + 1);
    if (String(cell.getValue()).trim()) return;
    cell.setValue(kh);
    CacheService.getScriptCache().remove('emp_v3');
    log_('', 'KHMER_NAME', emp.id + ' ' + emp.en, kh);
  } catch (e) { console.error('Khmer name save failed: ' + e); }
}

// ---------------------------------------------------------------- OT plan (Kim, 9 Dec 2026)
// The Supervisor lists who will work OT on a date (tab "OT Plan", written by the main app). Here the plan is only read:
// the form shows it, and the admin setting UNPLANNED_OT decides what happens to staff who are not in it.
function planRows_(id, date) {
  const sh = ss_().getSheetByName('OT Plan');
  if (!sh || sh.getLastRow() < 2) return [];
  const out = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 10).getDisplayValues().forEach(r => {
    if (r[9] === 'Active' && r[1] === date && idText_(r[2]) === id) out.push({ from: r[4], to: r[5], reason: r[6], by: r[7] });
  });
  return out;
}
function planFor_(p) {
  const id = idText_(p.id), date = String(p.date || '');
  if (!/^[A-Za-z0-9-]{1,20}$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { rows: [], mode: settings_().unplanned };
  return { rows: planRows_(id, date), mode: settings_().unplanned };
}
/** { block, note }: block = refuse the request, note = text saved with it. */
function planCheck_(id, v, cfg) {
  const rows = planRows_(id, v.date);
  if (!rows.length) {
    if (cfg.unplanned === 'block') return { block: true };
    return { note: cfg.unplanned === 'tag' ? 'Unplanned' : '' };
  }
  const a = rows.map(r => ({ s: minutesOf_(r.from), e: minutesOf_(r.to) })).filter(r => r.s != null && r.e != null);
  const inside = a.some(r => v.s >= r.s - cfg.planTol && v.e <= (r.e <= r.s ? r.e + 1440 : r.e) + cfg.planTol);
  return { note: inside ? '' : 'Over plan (plan ' + rows.map(r => r.from + '-' + r.to).join(', ') + ')' };
}

// ---- Truck plates for drivers (Kim, 15 Dec 2026): plates weighed on the Scale that day + the Truck master for searching ----
const SCALE_SHEET_DEFAULT = '16Nbz8jK_OdfhQmm_NioVxzzNH6Gpo-qakWZOzBnZ_wc';   // SSK-WEIGHT-SCALE-DATA; Script property SCALE_SHEET_ID wins
const plateKey_ = x => String(x || '').toUpperCase().replace(/[^A-Z0-9\u1780-\u17FF]/g, '');
function trucksMaster_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('trucks_v2');
  if (hit) return JSON.parse(hit);
  const out = [], sh = mdTab_('Truck');
  if (sh && sh.getLastRow() > 1) {
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(x => String(x).trim().toUpperCase());
    let c = head.indexOf('CODE'); if (c < 0) c = 0;
    let co = head.indexOf('ក្រុមហ៊ុន'); if (co < 0) co = 0;   // company column; only ISI's own trucks are listed (Kim, 15 Dec 2026)
    const seen = {}, w = Math.max(c, co) + 1;
    sh.getRange(2, 1, sh.getLastRow() - 1, w).getDisplayValues().forEach(r => { const v = String(r[c]).trim(); if (v && /^ISI/i.test(String(r[co]).trim()) && !seen[plateKey_(v)]) { seen[plateKey_(v)] = 1; out.push(v); } });
  }
  try { cache.put('trucks_v2', JSON.stringify(out), 600); } catch (e) { /* too big to cache */ }
  return out;
}
function scalePlates_(date) {
  const cache = CacheService.getScriptCache(), key = 'sp_' + date, hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const out = [];
  try {
    const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SCALE_SHEET_ID') || SCALE_SHEET_DEFAULT);
    const sh = ss.getSheetByName('Scale Tickets');
    if (sh && sh.getLastRow() > 1) {
      const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(x => String(x).trim());
      const cT = head.indexOf('Truck No') + 1, c1 = head.indexOf('1st Time') + 1, cC = head.indexOf('Created At') + 1;
      if (cT > 0) {
        const n = sh.getLastRow() - 1, tz = ss.getSpreadsheetTimeZone();
        const col = c => c > 0 ? sh.getRange(2, c, n, 1).getValues() : null;
        const plates = col(cT), t1 = col(c1), cr = col(cC), seen = {};
        for (let i = 0; i < n; i++) {
          const dv = t1 && t1[i][0] instanceof Date ? t1[i][0] : (cr && cr[i][0] instanceof Date ? cr[i][0] : null);
          if (!dv || Utilities.formatDate(dv, tz, 'yyyy-MM-dd') !== date) continue;
          const v = String(plates[i][0] || '').trim();
          if (v && !seen[plateKey_(v)]) { seen[plateKey_(v)] = 1; out.push(v); }
        }
      }
    }
  } catch (e) { console.warn('Scale plates: ' + e); }
  out.sort();
  try { cache.put(key, JSON.stringify(out), 120); } catch (e) { /* ignore */ }
  return out;
}
// Last time each truck weighed IN (1st weigh) on a date, from the Scale (Kim, 15 Dec 2026). Used to see whether a driver's OT end is later than the truck's last scale-in.
function scaleDay_(date) {
  const cache = CacheService.getScriptCache(), key = 'sd2_' + date, hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const out = {};
  try {
    const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SCALE_SHEET_ID') || SCALE_SHEET_DEFAULT);
    const sh = ss.getSheetByName('Scale Tickets');
    if (sh && sh.getLastRow() > 1) {
      const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(x => String(x).trim());
      const cT = head.indexOf('Truck No') + 1, c1 = head.indexOf('1st Time') + 1, cN = head.indexOf('Ticket No') + 1;
      if (cT > 0 && c1 > 0) {
        const n = sh.getLastRow() - 1, tz = ss.getSpreadsheetTimeZone();
        const plates = sh.getRange(2, cT, n, 1).getValues(), t1 = sh.getRange(2, c1, n, 1).getValues(), tk = cN > 0 ? sh.getRange(2, cN, n, 1).getValues() : null;
        for (let i = 0; i < n; i++) {
          const dv = t1[i][0];
          if (!(dv instanceof Date) || Utilities.formatDate(dv, tz, 'yyyy-MM-dd') !== date) continue;
          const k = plateKey_(plates[i][0]); if (!k) continue;
          const mins = +Utilities.formatDate(dv, tz, 'H') * 60 + +Utilities.formatDate(dv, tz, 'm');
          if (out[k] == null || mins > out[k].m) out[k] = { m: mins, tk: tk ? String(tk[i][0] || '').trim() : '' };   // the truck's LAST scale-in of the day and its ticket
        }
      }
    }
  } catch (e) { console.warn('Scale day: ' + e); }
  try { cache.put(key, JSON.stringify(out), 120); } catch (e) { /* ignore */ }
  return out;
}
/** [last scale-in time text, comparison text] for a plate, OT date and OT end (minutes). */
function scaleCompare_(plate, date, endMin) {
  const hit = scaleDay_(date)[plateKey_(plate)];
  if (hit == null) return ['', 'No scale record', ''];
  const last = hit.m;
  const diff = endMin - last;   // OT end after the truck's last scale-in = time claimed after the last known work
  const txt = Math.floor(Math.abs(diff) / 60) + ':' + String(Math.abs(diff) % 60).padStart(2, '0');
  return [hhmm12_(last), diff > 0 ? 'Over +' + txt : 'OK (' + txt + ' before end)', hit.tk || ''];
}
function platesFor_(date) {
  const d = String(date || '');
  if (serialOf_(d) == null) fail_('INVALID', 'Please choose a valid OT date.');
  return { date: d, scale: [], trucks: trucksMaster_() };   // the ISI trucks of the Truck master, same list as the Scale (Kim, 15 Dec 2026)
}
function noQrOf_(e, cfg) { return !!e && (cfg.noQrRoles.indexOf('all') >= 0 || (!!e.role && cfg.noQrRoles.indexOf(e.role.toLowerCase()) >= 0)); }
function submit_(p) {
  const key = String(p.key || '');
  if (!/^[A-Za-z0-9-]{12,64}$/.test(key)) fail_('INVALID', 'Please reload the page and try again.');
  const id = idText_(p.id);
  if (!/^[A-Za-z0-9-]{1,20}$/.test(id)) fail_('INVALID', 'Please enter a valid Employee ID.');

  // Light flood guard: at most 12 submissions per Employee ID per hour.
  const cache = CacheService.getScriptCache();
  const rk = 'rate_' + id, count = +(cache.get(rk) || 0);
  if (count >= 12) fail_('LIMIT', 'Too many requests for this Employee ID. Please wait and try again later.');

  const cfg = settings_();
  const actual = cfg.workMode === 'actual';
  const emp0 = (employeesCached_()[id] || [])[0];
  let plateNote = '', plateVal = '';
  if (emp0 && /^driver$/i.test(emp0.role || '')) {   // drivers name the truck they worked on (Kim, 15 Dec 2026)
    const plate = String(p.plate || '').trim().toUpperCase().slice(0, 20);
    if (!plate) fail_('INVALID', 'Please choose the truck plate.');
    if (!trucksMaster_().some(x => plateKey_(x) === plateKey_(plate))) fail_('INVALID', 'This truck plate is not an ISI truck in the Truck master. Please pick it from the list.');
    plateNote = 'Truck ' + plate; plateVal = plate;
  }
  const noQr = noQrOf_(emp0, cfg);   // e.g. drivers: no QR scan, no site GPS (Kim, 14 Dec 2026)
  if (!actual && cfg.timeMode === 'auto') {
    // Auto: the server sets the date and both times; anything the phone sent for them is ignored.
    const one = employeesCached_()[id];
    if (!one) fail_('NOTFOUND', 'Employee ID not found.');
    if (one.length > 1) fail_('DUPLICATE', 'This Employee ID is listed more than once. Please contact HR.');
  }
  // Staff rotate between shifts, so the shift comes from the form, checked against "Working Shift".
  // Before that tab has rows, the old Shift Working Time column in the employee list is still used.
  const shift = pickedShift_(p.shift, emp0);
  if (!actual && cfg.timeMode === 'auto') {
    const own = shift || parseShift_(employeesCached_()[id][0].shiftTime);
    p = Object.assign({}, p, autoTimes_(own, now_()));
  }
  const vcfg = Object.assign({}, cfg);
  if (noQr) { vcfg.site = null; vcfg.sites = []; }
  if (actual) vcfg.maxHours = null;
  const v = validate_(p, vcfg);
  // No site check for this person (NO_QR_ROLES): the location is still recorded when the phone sends it (Kim, 22 Dec 2026).
  const lat = +p.lat, lng = +p.lng;
  if (noQr && isFinite(lat) && isFinite(lng) && (lat || lng)) {
    v.latlong = lat.toFixed(6) + ', ' + lng.toFixed(6);
    const far = (cfg.sites || []).map(x => distanceM_(lat, lng, x.lat, x.lng));
    if (far.length) { const d = Math.min.apply(null, far); v.distM = Math.round(d); v.siteNo = 'Site ' + (far.indexOf(d) + 1); }
  }
  let splitNote = '', lunchH = 0;   // hours taken off for lunch
  let shiftWin = null;   // the shift whose hours are not OT (none on a day off, or when From–To is the OT itself)
  if (actual) {
    const own = shift || parseShift_(employeesCached_()[id][0].shiftTime);
    // Holiday, day off, or a reason saying so (OT18): every worked minute is OT (Kim, 15 Dec 2026).
    const dow = (v.serial + 6) % 7, dayOff = /^OT18\b|holiday|rest day|ថ្ងៃបុណ្យ|ថ្ងៃឈប់/i.test(v.reason) || holidays_().some(h => h.date === v.date) || (cfg.workDays && cfg.workDays.length && cfg.workDays.indexOf(dow) < 0);
    const lunch = [0, 30, 60, 120].indexOf(p.lunch) >= 0 ? p.lunch : null;   // nothing sent (old phone page): the usual break
    shiftWin = dayOff ? null : own;
    let sp = dayOff ? null : splitOt_(v.s, v.e, own, cfg.breakMin, cfg.breakStart, lunch);
    if (dayOff) { const brk = (own && own.breakMin) || cfg.breakMin || 60, bs = cfg.breakStart == null ? 660 : cfg.breakStart; const lap = Math.max(0, Math.min(v.overnight ? v.e + 1440 : v.e, bs + brk) - Math.max(v.s, bs)); const cutH = lunch == null ? lap : Math.min(lunch, lunch > brk && lap > 0 ? v.minutes : lap), tot = v.minutes - cutH; sp = { before: 0, after: 0, minutes: tot, hours: Math.round(tot / 60 * 100) / 100, brk: cutH, lap }; }
    const brkNote = lunch != null && sp.lap ? ' · break −' + sp.brk + ' min (chosen)' : sp.brk ? ' · break −' + sp.brk + ' min' : '';
    if (sp.minutes <= 0) fail_('NOOT', 'Your times are inside your shift, so there is no OT to request.');
    v.minutes = sp.minutes; v.hours = sp.hours; lunchH = (sp.brk || 0) / 60;
    if (cfg.maxHours != null && v.hours > cfg.maxHours) fail_('INVALID', 'OT cannot be more than ' + cfg.maxHours + ' hours in one request.');
    splitNote = dayOff ? 'Worked ' + hhmm12_(v.s) + '–' + hhmm12_(v.e) + ' · holiday / day off, all time is OT' + brkNote : sp.lunchOt ? 'Worked ' + hhmm12_(v.s) + '–' + hhmm12_(v.e) + ' · during the lunch break' : 'Worked ' + hhmm12_(v.s) + '–' + hhmm12_(v.e) + ' · before shift ' + durText_(sp.before) + ' · after shift ' + durText_(sp.after) + brkNote;
  }
  const deptList = noQr ? {} : depts_();
  let dept = '';
  let qrFn = '';
  if (Object.keys(deptList).length) { const dp = deptPublic_(p.dept); dept = dp.name; qrFn = deptFunctions_()[dp.code] || ''; }   // the department QR must have been scanned

  const saved = withLock_(() => {
    // Same form sent again (double tap, refresh, retry after a dropped connection) → the first result, never a 2nd row.
    const prev = cache.get('key_' + key) || findKeyInLog_(key);
    if (prev) return { again: true, reqId: prev };

    const employees = readEmployees_();
    const route = resolveApprover_(id, employees, readApprovers_());
    if (!route.ok && (route.code === 'NOTFOUND' || route.code === 'DUPLICATE')) fail_(route.code, route.msg);
    const emp = route.emp;
    // Kim, 12 Dec 2026: a QR of another Function is refused (E&E staff cannot use the Admin QR). Skipped when either side has no Function on file.
    if (qrFn && emp.fn && norm_(qrFn) !== norm_(emp.fn) && TEST_IDS.indexOf(String(id)) < 0) fail_('WRONG_QR', 'This QR code is for ' + qrFn + ', but you are in ' + emp.fn + '. Please scan your own function QR code. / QR នេះជារបស់ផ្នែក ' + qrFn + ' មិនមែនផ្នែករបស់អ្នកទេ។');
    const ds = dataSheet_();
    const clash = TEST_IDS.indexOf(String(id)) >= 0 ? null : findOverlap_(ds, id, v);   // test people may send as many requests as they like (Kim, 29 Nov)
    if (clash) fail_('DUPLICATE_OT', 'You already have OT on this date from ' + clash.from + ' to ' + clash.to + (clash.reqId ? ' (' + clash.reqId + ')' : '') + '.');

    const pl = planCheck_(id, v, cfg);
    if (pl.block) fail_('NOPLAN', 'Your supervisor has not planned OT for you on this date. Ask the supervisor to add you to the plan.');
    const reqId = newRequestId_(ds);
    const now = new Date();
    let kh = emp.kh || '';
    // No Khmer name on file yet: the employee typed it on the form (Khmer letters only). Kept for next time.
    const typedKh = String(p.kh || '').trim().replace(/\s+/g, ' ');
    if (!kh && typedKh) {
      if (!isKhmerName_(typedKh)) fail_('INVALID', 'Please type your name in Khmer letters only.');
      kh = typedKh;
      saveKhmerName_(emp, kh);
    }
    const last = ds.sh.getLastRow();
    const row = last + 1;
    const vals = new Array(ds.width).fill('');
    const put = (f, x) => { if (ds.map[f] != null) vals[ds.map[f]] = x; };
    let no = '';
    if (ds.map.no != null && last > 1) {
      const prevNo = ds.sh.getRange(last, ds.map.no + 1).getValue();
      if (typeof prevNo === 'number') no = prevNo + 1;
    } else if (ds.map.no != null) no = 1;
    put('no', no);
    put('date', v.serial);
    put('id', typeof emp.raw === 'number' ? emp.raw : emp.id);   // same cell type as the employee list, so lookups and pivots keep matching
    put('name', emp.en);
    put('kh', kh);
    put('reason', v.reason);
    put('record', now);
    put('latlong', v.latlong);
    put('dist', v.distM);
    put('site', v.siteNo);
    put('reqId', reqId);
    put('status', route.ok ? STATUS.PENDING : STATUS.FOLLOW);
    put('approver', emp.manager);
    put('note', [route.ok ? '' : route.msg, pl.note, plateNote, splitNote].filter(Boolean).join(' · '));
    if (plateVal) {
      let endM = v.e; if (v.overnight) endM += 1440;
      const sc = scaleCompare_(plateVal, v.date, endM);
      const siteWork = /^OT21\b|construction|ការដ្ឋានសំណង់/i.test(v.reason);   // helping at a construction site: no scale record is expected
      put('plateM', plateVal); put('lastTruck', siteWork ? '' : (sc[0] ? plateVal : '')); put('lastTime', siteWork ? '' : sc[0]); put('cmp', siteWork ? 'Site work' : sc[1]); put('ticket', siteWork ? '' : sc[2]);
    }
    put('dept', dept);
    put('shift', shift ? shift.name : '');
    put('delay', recordDelay_(v.serial, v.s, v.e, now));

    // One row per OT rate; the rows share everything but number, date, times, hours, rate and lunch.
    const all = splitRows_(v.date, v.s, v.e, shiftWin, lunchH, cfg.breakStart, v.hours).map((part, i) => {
      put('no', typeof no === 'number' ? no + i : no);
      put('date', v.serial + part.day);
      put('from', (part.a % 1440) / 1440);
      put('to', (part.b % 1440) / 1440);
      put('hours', part.hours);
      put('rate', part.rate);
      put('lunch', part.lunch);
      return vals.slice();
    });
    const n = all.length;

    ensureRows_(ds.sh, row + n - 1);
    // Copying the look of the row above is cosmetic, and Sheets refuses it while someone has a filter on the tab: never block the request for it.
    try { if (last >= 2) ds.sh.getRange(last, 1, 1, ds.width).copyTo(ds.sh.getRange(row, 1, n, ds.width), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); }
    catch (e) { console.warn('OT row format not copied: ' + e); }
    ds.sh.getRange(row, 1, n, ds.width).setValues(all);
    const fmtCol = (f, pattern) => { if (ds.map[f] != null) ds.sh.getRange(row, ds.map[f] + 1, n, 1).setNumberFormat(pattern); };
    fmtCol('date', 'dd-mmm-yyyy'); fmtCol('from', 'h:mm am/pm'); fmtCol('to', 'h:mm am/pm'); fmtCol('record', 'd-mmm-yy h:mm am/pm');
    SpreadsheetApp.flush();

    // Read back: success is reported only for a row that is really in the sheet.
    if (findRequestRow_(ds, reqId) !== row + n - 1) fail_('SAVE', 'The request could not be saved. Please try again.');
    log_(reqId, 'SUBMITTED', id + ' ' + emp.en, v.date + ' ' + hhmm12_(v.s) + '–' + hhmm12_(v.e) + ' (' + v.hours + ' h) → ' + emp.manager, key);
    if (!route.ok) log_(reqId, 'FOLLOW_UP', 'system', route.code + ': ' + route.msg);
    try { cache.put('key_' + key, reqId, 21600); } catch (e) { /* log is the fallback */ }
    cache.put(rk, String(count + 1), 3600);
    return { row, reqId, route, emp, kh, v };
  });

  if (saved.again) {
    const ds = dataSheet_();
    const r = findRequestRow_(ds, saved.reqId);
    const rec = r ? readRow_(ds, r) : null;
    return { reqId: saved.reqId, status: rec ? rec.status : STATUS.PENDING, repeated: true };
  }

  // A reason typed under "Other" joins the OT Reason list (A–Z), so the next person can pick it.
  try { addReason_(saved.v.reason); } catch (e) { log_(saved.reqId, 'REASON_NOT_ADDED', 'system', safeErr_(e)); }

  // Saved. Now the Telegram message goes to that employee's own line manager only.
  let status = saved.route.ok ? STATUS.PENDING : STATUS.FOLLOW;
  if (saved.route.ok) {
    try {
      notifyApprover_(saved.reqId, saved.route.chatId);
    } catch (err) {
      status = STATUS.FOLLOW;
      withLock_(() => {
        const ds = dataSheet_();
        const row = findRequestRow_(ds, saved.reqId);
        const rec = row && readRow_(ds, row);
        if (rec && rec.status === STATUS.PENDING && !rec.tgRef) setCells_(ds, row, { status: STATUS.FOLLOW, note: 'Telegram send failed: ' + safeErr_(err) });
      });
      log_(saved.reqId, 'NOTIFY_FAILED', 'system', safeErr_(err));
    }
  }
  return { reqId: saved.reqId, status, manager: saved.emp.manager, problem: saved.route.ok ? '' : saved.route.code,
    date: saved.v.date, start: hhmm24_(saved.v.s), end: hhmm24_(saved.v.e), hours: saved.v.hours };
}

function findKeyInLog_(key) {
  const sh = ss_().getSheetByName(OT.LOG);
  if (!sh || sh.getLastRow() < 2) return '';
  const n = Math.min(800, sh.getLastRow() - 1), start = sh.getLastRow() - n + 1;
  const v = sh.getRange(start, 1, n, LOG_COLS.length).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (String(v[i][5]) === key && String(v[i][2]) === 'SUBMITTED') return String(v[i][1]);
  return '';
}

// ---------------------------------------------------------------- status (employee view)
// An employee sees a request only when both their Employee ID and the Request ID match.
// "My requests" summary: every OT row of one employee between two dates, with the hour totals.
// Opened only with the Employee ID plus one of that employee's Request IDs (kept on their phone),
// so nobody can look up a colleague by ID alone. Old rows from before the app count as "Recorded".
function summary_(p) {
  const id = idText_(p.id);
  const proof = String(p.proof || '').trim().toUpperCase();
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(p.from || ''), to = String(p.to || '');
  if (!id || !/^OT-\d{6}-[A-Z0-9]{5}$/.test(proof)) fail_('INVALID', 'Please check one of your requests first.');
  if (!ymd.test(from) || !ymd.test(to) || from > to) fail_('INVALID', 'Please choose a valid date range.');
  if (serialOf_(to) - serialOf_(from) > 366) fail_('INVALID', 'Please choose at most one year.');
  // One read of the sheet (values only, no display text) keeps this quick even with thousands of rows.
  const ds = dataSheet_();
  const last = ds.sh.getLastRow();
  if (last < 2) fail_('NOTFOUND', 'No request with that ID for this Employee ID.');
  const v = ds.sh.getRange(2, 1, last - 1, ds.width).getValues();
  const m = ds.map, g = (row, f) => (m[f] == null ? '' : row[m[f]]);
  const time = x => (x instanceof Date ? hhmm12_(x.getHours() * 60 + x.getMinutes()) : String(x || ''));
  const stamp = x => (x instanceof Date ? fmt_(x, 'yyyy-MM-dd') + ' ' + hhmm12_(x.getHours() * 60 + x.getMinutes()) : String(x || ''));
  const totals = { approved: 0, pending: 0, rejected: 0, recorded: 0, total: 0, count: 0 };
  const items = [];
  let proven = false;
  for (let i = 0; i < v.length; i++) {
    if (idText_(g(v[i], 'id')) !== id) continue;
    if (String(g(v[i], 'reqId')) === proof) proven = true;
    const dt = g(v[i], 'date');
    const date = dt instanceof Date ? fmt_(dt, 'yyyy-MM-dd') : '';
    if (!date || date < from || date > to) continue;
    const status = String(g(v[i], 'status') || '') || 'Recorded';
    const hours = Number(g(v[i], 'hours')) || 0;
    if (status === STATUS.CANCELLED) continue;
    const key = status === STATUS.APPROVED ? 'approved' : status === STATUS.REJECTED ? 'rejected' : status === 'Recorded' ? 'recorded' : 'pending';
    totals[key] += hours;
    if (key !== 'rejected') { totals.total += hours; totals.count++; }
    items.push({
      reqId: String(g(v[i], 'reqId') || ''), status, date, dateText: dmyOf_(date), from: time(g(v[i], 'from')), to: time(g(v[i], 'to')), hours,
      reason: String(g(v[i], 'reason') || ''), manager: String(g(v[i], 'approver') || ''), reviewed: String(g(v[i], 'reviewed') || ''),
      decided: stamp(g(v[i], 'decided')), rejectReason: String(g(v[i], 'rejectReason') || ''),
    });
  }
  if (!proven) fail_('NOTFOUND', 'No request with that ID for this Employee ID.');
  Object.keys(totals).forEach(k => { totals[k] = Math.round(totals[k] * 100) / 100; });
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { id, from, to, totals, items: items.slice(0, 300), more: items.length > 300 };
}

/** The employee withdraws a request that nobody has decided yet. */
function cancel_(p) {
  const id = idText_(p.id), reqId = String(p.requestId || '').trim().toUpperCase();
  if (!id || !/^OT-\d{6}-[A-Z0-9]{5}$/.test(reqId)) fail_('INVALID', 'Request ID is not valid.');
  const out = withLock_(() => {
    const ds = dataSheet_();
    const row = findRequestRow_(ds, reqId);
    if (!row) return { err: 'NOTFOUND: Request not found.' };
    const rec = readRow_(ds, row);
    if (rec.id !== id) return { err: 'NOTFOUND: Request not found.' };
    if (rec.status === STATUS.CANCELLED) return { rec };
    if (rec.status !== STATUS.PENDING && rec.status !== STATUS.FOLLOW) return { err: 'DECIDED: This request was already ' + rec.status + ', so it cannot be cancelled.' };
    setCells_(ds, row, { status: STATUS.CANCELLED, decided: new Date() });
    if (ds.map.decided != null) ds.sh.getRange(row, ds.map.decided + 1).setNumberFormat('d-mmm-yy h:mm am/pm');
    SpreadsheetApp.flush();
    log_(reqId, 'CANCELLED', id, '');
    return { rec: readRow_(ds, row) };
  });
  if (out.err) { const m = out.err.match(/^([A-Z_]+):\s*(.*)$/); fail_(m[1], m[2]); }
  const ref = String(out.rec.tgRef || '').split(':');
  if (ref.length === 2) {
    try { tg_('editMessageText', { chat_id: ref[0], message_id: ref[1], parse_mode: 'HTML', disable_web_page_preview: true, text: requestText_(out.rec, '🚫 <b>OT Request — Cancelled by employee</b>'), reply_markup: { inline_keyboard: [] } }); } catch (e) { /* message may be gone */ }
  }
  return { reqId, status: STATUS.CANCELLED };
}

function statusFor_(p) {
  const id = idText_(p.id);
  const ids = (Array.isArray(p.requests) ? p.requests : [p.requestId]).map(x => String(x || '').trim().toUpperCase()).filter(x => /^OT-\d{6}-[A-Z0-9]{5}$/.test(x)).slice(0, 30);
  if (!id || !ids.length) return { items: [] };
  const ds = dataSheet_();
  const last = ds.sh.getLastRow();
  if (last < 2) return { items: [] };
  const all = ds.sh.getRange(2, ds.map.reqId + 1, last - 1, 1).getValues();
  const items = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const rq = String(all[i][0]);
    if (ids.indexOf(rq) < 0 || items.some(x => x.reqId === rq)) continue;
    const r = readRow_(ds, i + 2);
    if (r.id !== id) continue;
    items.push({
      reqId: r.reqId, status: r.status || STATUS.PENDING, date: r.date, dateText: r.dateText, from: r.from, to: r.to, hours: r.hours,
      reason: r.reason, manager: r.approver, reviewed: r.reviewed, decided: r.decided, rejectReason: r.rejectReason, submitted: r.submitted,
    });
  }
  return { items };
}

// ---------------------------------------------------------------- Telegram
function tg_(method, payload) {
  const token = prop_('OT_BOT_TOKEN');
  if (!token) throw new Error('OT_BOT_TOKEN is not set in Script Properties');
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true,
  });
  let data = {};
  try { data = JSON.parse(res.getContentText()); } catch (e) { /* not JSON */ }
  if (!data.ok) throw new Error('Telegram ' + method + ': ' + (data.description || ('HTTP ' + res.getResponseCode())));
  return data.result;
}
// Error text without the bot token, for the sheet and logs.
const safeErr_ = e => String(e && e.message || e).replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot***').slice(0, 300);

function requestText_(rec, header) {
  let fn = '', plan = '';
  try { const e = employeesCached_()[rec.id]; fn = e && e[0] ? e[0].section || '' : ''; } catch (x) { /* optional */ }
  try { plan = rec.date && planRows_(rec.id, rec.date).length ? 'Planned' : 'Unplanned'; } catch (x) { /* optional */ }
  return [
    header,
    '',
    '• Request ID: <b>' + esc_(rec.reqId) + '</b>',
    '• Employee Name: ' + esc_(rec.en),
    '• Section: ' + esc_(fn),
    '• Shift: ' + esc_(rec.shift),
    '• OT Date: ' + esc_(rec.dateText || rec.date),
    '• OT Time: ' + esc_(rec.from) + ' – ' + esc_(rec.to),
    '• Total OT Hours: <b>' + esc_(rec.hours) + '</b>' + (/before shift/.test(rec.note || '') ? ' (' + esc_((rec.note.match(/before shift [^·]*· after shift [^·]*/) || [''])[0].trim()) + ')' : ''),
    '• Reason: ' + esc_(rec.reason || '-'),
  ].concat(/break −\d+ min \(chosen\)/.test(rec.note || '') ? ['• Lunch break: ' + rec.note.match(/break −(\d+) min \(chosen\)/)[1] + ' min'] : []).concat(/Truck [^·]+/.test(rec.note || '') ? ['• ' + esc_((rec.note.match(/Truck [^·]+/) || [''])[0].trim())] : []).join('\n');
}

// Red-flag lines for the approver (shown under the request in Telegram). Best effort: any failure just means no flags.
function otFlags_(rec) {
  const out = [];
  try {
    const g = minutesOf_(rec.from), h = minutesOf_(rec.to);
    if (g != null && h != null) {
      const night = (g >= 1320 && h >= g) || (g < 300 && h >= g && h <= 300) || (g >= 1320 && h <= 300);
      const day = h >= g && g >= 300 && h <= 1320;
      if (!(night || day)) out.push('Crosses 10 PM or 5 AM (night-rate time)');
    }
  } catch (x) { /* optional */ }
  if (/^Over/.test(rec.cmp || '')) out.push('OT ends ' + String(rec.cmp).replace(/^Over \+/, '') + ' after the truck\'s last scale-in');
  try {
    const ds = dataSheet_(), last = ds.sh.getLastRow(), m = ds.map;
    if (last >= 2 && rec.date) {
      const n = last - 1;
      const ids = ds.sh.getRange(2, m.id + 1, n, 1).getValues();
      const dates = ds.sh.getRange(2, m.date + 1, n, 1).getValues();
      const hrs = ds.sh.getRange(2, m.hours + 1, n, 1).getValues();
      const st = ds.sh.getRange(2, m.status + 1, n, 1).getValues();
      const rqs = ds.sh.getRange(2, m.reqId + 1, n, 1).getValues();
      const fr = ds.sh.getRange(2, m.from + 1, n, 1).getDisplayValues();
      const to = ds.sh.getRange(2, m.to + 1, n, 1).getDisplayValues();
      let sum = +rec.hours || 0;
      const others = [];
      const a0 = minutesOf_(rec.from), b0 = minutesOf_(rec.to);
      let clash = false;
      const hit = [], cut = [];   // requests that overlap this one, and the overlapped minutes
      const e0 = a0 != null && b0 != null ? (b0 <= a0 ? b0 + 1440 : b0) : null;
      for (let i = 0; i < n; i++) {
        if (i + 2 === rec.row || idText_(ids[i][0]) !== rec.id || String(rqs[i][0]) === String(rec.reqId)) continue;
        if ([STATUS.REJECTED, STATUS.CANCELLED].indexOf(String(st[i][0])) >= 0) continue;
        const d = dates[i][0];
        if (!(d instanceof Date) || fmt_(d, 'yyyy-MM-dd') !== rec.date) continue;
        sum += +hrs[i][0] || 0;
        others.push(fr[i][0] + '–' + to[i][0] + ' (' + (+hrs[i][0] || 0) + ' h, ' + st[i][0] + ')');
        const a = minutesOf_(fr[i][0]), b = minutesOf_(to[i][0]);
        const e1 = b <= a ? b + 1440 : b;
        if (a != null && b != null && e0 != null && a < e0 && a0 < e1) {
          clash = true;
          hit.push(fr[i][0] + ' – ' + to[i][0] + ' (' + (+hrs[i][0] || 0) + ' h, ' + st[i][0] + ')');
          cut.push([Math.max(a, a0), Math.min(e1, e0)]);
        }
      }
      if (hit.length) {
        let end = 0, min = 0;   // overlapped time, counted once where two others cover the same minutes
        cut.sort((x, y) => x[0] - y[0]).forEach(c => { min += Math.max(0, c[1] - Math.max(c[0], end)); end = Math.max(end, c[1]); });
        out.overlap = hit.concat('Overlapped time: ' + Math.round(min / 60 * 100) / 100 + ' h');
      }
      if (sum > 12) out.push('Total ' + sum + ' h on this day (over 12 h)');
      if (others.length) out.push(others.length + ' other OT request(s) on the same day' + (clash ? ' that OVERLAP this one' : ' (none overlap)') + ':\n\n' + others.map((x, k) => (k + 1) + '. ' + x).join('\n') + '\n\nDay total ' + sum + ' h');
    }
  } catch (x) { /* optional */ }
  try { if (rec.date && !planRows_(rec.id, rec.date).length) out.push('Unplanned OT (not in the OT plan)'); } catch (x) { /* optional */ }
  return out;
}

const KEYBOARD_ = reqId => ({ inline_keyboard: [[{ text: '✅ Approve', callback_data: 'a:' + reqId }, { text: '❌ Reject', callback_data: 'r:' + reqId }],
  [{ text: '🔍 Details & timeline', url: OT.FORM_URL + 'detail.html?r=' + encodeURIComponent(reqId) + '&k=' + viewToken_(reqId) }]] });

// Read-only detail link for the approver: the token is a keyed hash of the request ID (key kept in Script Properties), so IDs can't be guessed.
function viewToken_(reqId) {
  let k = prop_('OT_VIEW_KEY');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); PropertiesService.getScriptProperties().setProperty('OT_VIEW_KEY', k); }
  return Utilities.computeHmacSha256Signature(String(reqId), k).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('').slice(0, 24);
}
function viewData_(p) {
  const reqId = String(p.reqId || '');
  if (!/^[A-Za-z0-9-]{4,30}$/.test(reqId) || String(p.k || '') !== viewToken_(reqId)) fail_('NOACCESS', 'This link is not valid.');
  const ds = dataSheet_(), row = findRequestRow_(ds, reqId);
  if (!row) fail_('NOTFOUND', 'Request not found.');
  const rec = readRow_(ds, row), m = ds.map, n = ds.sh.getLastRow() - 1;
  let sec = '';
  try { const e = employeesCached_()[rec.id]; sec = e && e[0] ? e[0].section || '' : ''; } catch (x) { /* optional */ }
  const day = [];
  if (n >= 1 && rec.date) {
    const ids = ds.sh.getRange(2, m.id + 1, n, 1).getValues(), dates = ds.sh.getRange(2, m.date + 1, n, 1).getValues();
    const fr = ds.sh.getRange(2, m.from + 1, n, 1).getDisplayValues(), to = ds.sh.getRange(2, m.to + 1, n, 1).getDisplayValues();
    const hrs = ds.sh.getRange(2, m.hours + 1, n, 1).getValues(), st = ds.sh.getRange(2, m.status + 1, n, 1).getValues();
    const rq = ds.sh.getRange(2, m.reqId + 1, n, 1).getValues(), rs = ds.sh.getRange(2, m.reason + 1, n, 1).getValues();
    for (let i = 0; i < n; i++) {
      if (idText_(ids[i][0]) !== rec.id || [STATUS.REJECTED, STATUS.CANCELLED].indexOf(String(st[i][0])) >= 0) continue;
      const d = dates[i][0];
      if (!(d instanceof Date) || fmt_(d, 'yyyy-MM-dd') !== rec.date) continue;
      day.push({ reqId: String(rq[i][0] || ''), from: fr[i][0], to: to[i][0], hours: +hrs[i][0] || 0, status: String(st[i][0] || ''), reason: String(rs[i][0] || ''), me: String(rq[i][0]) === reqId });
    }
  }
  let plan = [];
  try { plan = planRows_(rec.id, rec.date); } catch (x) { /* optional */ }
  return { reqId, name: rec.en, kh: rec.kh, id: rec.id, section: sec, shift: rec.shift, date: rec.dateText || rec.date, from: rec.from, to: rec.to, hours: rec.hours, reason: rec.reason, status: rec.status, day, plan, flags: otFlags_(rec) };
}

function notifyApprover_(reqId, chatId) {
  const ds = dataSheet_();
  const row = findRequestRow_(ds, reqId);
  if (!row) throw new Error('Request not found');
  const rec = readRow_(ds, row);
  const flags = otFlags_(rec);
  // Kim, 23 Dec 2026: an overlap is shown in red at the top, before the request details.
  const over = flags.overlap ? '\n\n🔴 <b>OVERLAP with another OT on ' + esc_(rec.dateText || rec.date) + ':</b>\n' + flags.overlap.map(x => '🔴 ' + esc_(x)).join('\n') : '';
  const msg = tg_('sendMessage', {
    chat_id: chatId, parse_mode: 'HTML', disable_web_page_preview: true,
    text: requestText_(rec, '🕒 <b>New OT Request — Pending Approval</b>' + over) + (flags.length ? '\n\n🔴 <b>Please check before approving:</b>\n' + flags.map(x => '🔴 ' + esc_(x)).join('\n') : '') + '\n\nPlease review this request.',
    reply_markup: KEYBOARD_(reqId),
  });
  withLock_(() => {
    const ds2 = dataSheet_();
    const r = findRequestRow_(ds2, reqId);
    if (r) setCells_(ds2, r, { tgRef: chatId + ':' + msg.message_id });
  });
  log_(reqId, 'NOTIFIED', 'system', 'Telegram sent to ' + rec.approver + ' (chat ' + chatId + ')');
}

function handleTelegram_(body) {
  const secret = prop_('OT_WEBHOOK_SECRET');
  if (!secret || String(body.secret || '') !== secret) { console.warn('Telegram call with a wrong secret was ignored'); return; }
  const u = body.update || {};
  // Telegram may send the same update twice; handle each update_id once.
  const cache = CacheService.getScriptCache();
  if (u.update_id != null) {
    const k = 'upd_' + u.update_id;
    if (cache.get(k)) return;
    cache.put(k, '1', 21600);
  }
  try {
    if (u.callback_query) return onButton_(u.callback_query);
    if (u.message) return onMessage_(u.message);
  } catch (err) {
    console.error('Telegram update failed: ' + safeErr_(err));
  }
}

function onMessage_(m) {
  if (!m.chat || m.chat.type !== 'private') return;   // approvals happen in private chats only
  const text = String(m.text || '').trim();
  const from = m.from || {};
  if (m.reply_to_message && !/^\//.test(text)) return onRejectReason_(m);
  if (/^\/start\b/i.test(text) || /^\/register\b/i.test(text)) return registerApprover_(m);
  if (/^\/myid\b/i.test(text)) return tg_('sendMessage', { chat_id: m.chat.id, text: 'Your Telegram chat ID: ' + from.id + (from.username ? '\nUsername: @' + from.username : '') });
  tg_('sendMessage', { chat_id: m.chat.id, text: 'This bot sends OT requests to line managers for approval.\n\n/start — register as an approver\n/myid — show your Telegram ID' });
}

function registerApprover_(m) {
  const from = m.from || {};
  const chatId = String(m.chat.id);
  const username = normUser_(from.username);
  const payload = String(m.text || '').trim().split(/\s+/)[1] || '';
  if (/^ap_/i.test(payload)) return registerFromLink_(m, payload);
  if (/^su_[A-Za-z0-9]{16}$/.test(payload)) return registerFromApp_(m, payload.slice(3));
  if (!username) {
    return tg_('sendMessage', { chat_id: chatId, text: 'Please set a Telegram username first (Settings → Username), then press /start again.' });
  }
  const employees = readEmployees_();
  let manager = '';
  Object.keys(employees).some(k => employees[k].some(e => { if (normUser_(e.telegram) === username) { manager = e.manager; return true; } return false; }));
  if (!manager) {
    log_('', 'REGISTER_REFUSED', '@' + username + ' (' + chatId + ')', 'Not listed as an approver');
    return tg_('sendMessage', { chat_id: chatId, text: '@' + username + ' is not listed as a line manager in the OT system. Ask the admin for your personal OT sign-up link.' });
  }
  const result = withLock_(() => {
    const sh = ensureSheet_(OT.APPROVERS, APPROVER_COLS);
    const list = readApprovers_();
    const same = list.filter(a => a.username === username);
    const other = same.find(a => a.chatId && a.chatId !== chatId && a.active);
    if (other) return 'conflict';
    const tgName = [from.first_name, from.last_name].filter(Boolean).join(' ');
    const row = same.length ? same[0].row : sh.getLastRow() + 1;
    ensureRows_(sh, row);
    sh.getRange(row, 1, 1, APPROVER_COLS.length).setValues([['@' + username, manager, chatId, tgName, new Date(), 'Yes']]);
    sh.getRange(row, 3).setNumberFormat('@');
    return same.length && same[0].chatId === chatId ? 'again' : 'new';
  });
  if (result === 'conflict') {
    log_('', 'REGISTER_REFUSED', '@' + username + ' (' + chatId + ')', 'Username already registered to another Telegram account');
    return tg_('sendMessage', { chat_id: chatId, text: '@' + username + ' is already registered to another Telegram account. Ask the admin to clear the old row in "' + OT.APPROVERS + '", then press /start again.' });
  }
  log_('', 'REGISTERED', '@' + username + ' (' + chatId + ')', manager);
  tg_('sendMessage', { chat_id: chatId, text: '✅ Registered. OT requests from your team (' + manager + ') will come here for approval.' });
  resendFollowUps_();
}

// The manager opened their own sign-up link (t.me/<bot>?start=ap_…): the link says who they are,
// so no Telegram username needs to be typed into the sheet first.
// "OT Approver Sign-up" is read by its headings, so columns the admin adds or moves (e.g. Line Manager ID) stay as they are.
function signupTab_() {
  const sh = ensureSheet_(OT.SIGNUP, SIGNUP_COLS);
  const head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(norm_);
  SIGNUP_COLS.forEach(c => {   // add a missing heading at the end
    if (head.indexOf(norm_(c)) >= 0) return;
    const col = head.length + 1;
    if (sh.getMaxColumns() < col) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
    sh.getRange(1, col).setValue(c).setFontWeight('bold');
    head.push(norm_(c));
  });
  const at = name => head.indexOf(norm_(name));
  const col = { id: at('Line Manager ID'), name: at('Line Manager'), code: at('Sign-up Code'), link: at('Sign-up Link'), qr: at('QR Code'), status: at('Status'), tg: at('Telegram') };
  const last = sh.getLastRow();
  const rows = last > 1 ? sh.getRange(2, 1, last - 1, head.length).getValues() : [];
  return { sh, col, rows };
}

function registerFromLink_(m, code) {
  const tab = signupTab_(), c = tab.col;
  const at = tab.rows.findIndex(r => String(r[c.code]).trim() === code);
  const manager = at >= 0 ? String(tab.rows[at][c.name]).trim() : '';
  if (!manager) {
    const from = m.from || {};
    log_('', 'REGISTER_REFUSED', (from.username ? '@' + from.username : '') + ' (' + m.chat.id + ')', 'Unknown sign-up link ' + code.slice(0, 40));
    return tg_('sendMessage', { chat_id: String(m.chat.id), text: 'This sign-up link is old or wrong. Please ask the admin for your new OT sign-up link.' });
  }
  registerManager_(m, manager, 'sign-up link', who => markSignedUp_(tab, at, who));
}
function markSignedUp_(tab, i, who) {
  tab.sh.getRange(i + 2, tab.col.status + 1).setValue('Registered ' + Utilities.formatDate(new Date(), 'Asia/Phnom_Penh', 'd-MMM-yy h:mm a'));
  tab.sh.getRange(i + 2, tab.col.tg + 1).setValue(who);
}

// The manager tapped "Sign up as OT approver" in the OT app, picked their name and pressed Start (t.me/<bot>?start=su_…).
// The code lives 15 minutes in the cache; the app watches it to show the saved chat ID and username.
function registerFromApp_(m, code) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('su_' + code);
  const chatId = String(m.chat.id);
  if (!hit) return tg_('sendMessage', { chat_id: chatId, text: 'This sign-up link has expired. Open the OT app → Sign up as OT approver and try again.' });
  const job = JSON.parse(hit);
  const done = res => { try { cache.put('su_' + code, JSON.stringify(Object.assign(job, res)), 900); } catch (e) { /* page shows a timeout */ } };
  // If HR already typed this manager's Telegram username, only that Telegram account may sign up as them.
  const username = normUser_((m.from || {}).username);
  const employees = readEmployees_();
  const typed = Array.from(new Set([].concat.apply([], Object.keys(employees).map(k => employees[k]))
    .filter(e => normName_(e.manager) === normName_(job.manager)).map(e => normUser_(e.telegram)).filter(Boolean)));
  if (typed.length && typed.indexOf(username) < 0) {
    log_('', 'REGISTER_REFUSED', (username ? '@' + username : '') + ' (' + chatId + ')', job.manager + ': Telegram does not match ' + typed.map(u => '@' + u).join(', '));
    done({ err: 'MISMATCH', expect: typed.map(u => '@' + u).join(', ') });
    return tg_('sendMessage', { chat_id: chatId, text: 'The OT sheet lists ' + job.manager + ' with Telegram ' + typed.map(u => '@' + u).join(', ') + '. Please sign up from that Telegram account, or ask the admin to correct "' + OT.EMP + '".' });
  }
  const r = registerManager_(m, job.manager, 'OT app sign-up', who => {
    const tab = signupTab_(), i = tab.rows.findIndex(x => normName_(x[tab.col.name]) === normName_(job.manager));
    if (i >= 0) markSignedUp_(tab, i, who);
  });
  done(r.ok ? { ok: true, username: r.username, tgName: r.tgName, chatId: r.chatId } : { err: r.code });
}

/** Saves one manager's Telegram chat in "OT Approvers" and answers them in Telegram. Returns { ok, code?, username, tgName, chatId }. */
function registerManager_(m, manager, how, after) {
  const from = m.from || {};
  const chatId = String(m.chat.id);
  const username = normUser_(from.username);
  const tgName = [from.first_name, from.last_name].filter(Boolean).join(' ');
  const who = (username ? '@' + username + ' · ' : '') + tgName + ' · ' + chatId;
  const result = withLock_(() => {
    const sh = ensureSheet_(OT.APPROVERS, APPROVER_COLS);
    const mk = normName_(manager);
    const list = readApprovers_();
    const other = list.find(a => a.active && a.chatId && a.chatId !== chatId && (normName_(a.manager) === mk || (username && a.username === username)));
    if (other) return 'conflict';
    const same = list.find(a => a.chatId === chatId && normName_(a.manager) === mk) || list.find(a => normName_(a.manager) === mk && !a.chatId);
    const row = same ? same.row : sh.getLastRow() + 1;
    ensureRows_(sh, row);
    sh.getRange(row, 3).setNumberFormat('@');
    sh.getRange(row, 1, 1, APPROVER_COLS.length).setValues([[username ? '@' + username : '', manager, chatId, tgName, new Date(), 'Yes']]);
    let filled = { filled: 0, other: 0 };
    try { if (username) filled = fillManagerTelegram_(manager, username); } catch (e) { console.error('Telegram fill failed: ' + e); }
    try { if (after) after(who); } catch (e) { console.error('Sign-up tab update failed: ' + e); }
    CacheService.getScriptCache().remove('emp_v3');
    return filled;
  });
  if (result === 'conflict') {
    log_('', 'REGISTER_REFUSED', who, manager + ' is already registered to another Telegram account');
    tg_('sendMessage', { chat_id: chatId, text: manager + ' is already registered to another Telegram account. Ask the admin to set Active = No on the old row in "' + OT.APPROVERS + '", then try again.' });
    return { ok: false, code: 'TAKEN' };
  }
  log_('', 'REGISTERED', who, manager + ' (' + how + (result.filled ? ', Telegram filled for ' + result.filled + ' staff' : '') + (result.other ? ', ' + result.other + ' rows have another Telegram' : '') + ')');
  tg_('sendMessage', { chat_id: chatId, text: '✅ Registered as ' + manager + '. OT requests from your team will come here for approval.' });
  resendFollowUps_();
  return { ok: true, username: username ? '@' + username : '', tgName, chatId };
}

// ---- OT app: "Sign up as OT approver" screen
// Every line manager in "Employee & Approver" and whether they are signed up yet.
/** Names listed in the Employee List column "OT Approver" ({ normalised name: true }); null while the column does not exist yet. */
function otApproverNames_() {
  const out = {};
  let any = false;
  Object.keys(employeesCached_()).forEach(k => employeesCached_()[k].forEach(e => {
    if (e.otAppr == null) return;
    any = true;
    if (e.otAppr) out[normName_(e.otAppr)] = true;
  }));
  return any ? out : null;
}
function managersPublic_() {
  const employees = employeesCached_(), approvers = readApprovers_();
  const seen = {};
  Object.keys(employees).forEach(k => employees[k].forEach(e => {
    const key = normName_(e.manager);
    if (!key || seen[key]) return;
    seen[key] = { name: e.manager, ready: resolveApprover_(e.id, employees, approvers).ok };
  }));
  return { list: Object.keys(seen).map(k => seen[k]).sort((a, b) => a.name.localeCompare(b.name)) };
}
function botUsername_() {
  const cache = CacheService.getScriptCache();
  let u = cache.get('bot_user');
  if (!u) { u = tg_('getMe', {}).username; cache.put('bot_user', u, 21600); }
  return u;
}
// The manager types their Line Manager ID (from "OT Approver Sign-up", or their own row in "Employee & Approver").
function signupStart_(p) {
  const id = idText_(p.id);
  if (!/^[A-Za-z0-9-]{1,20}$/.test(id)) fail_('INVALID', 'Please enter your Line Manager ID.');
  const tab = signupTab_(), c = tab.col;
  const row = tab.rows.find(r => idText_(r[c.id]) === id && String(r[c.name]).trim());
  let name = row ? String(row[c.name]).trim() : '';
  const employees = employeesCached_();
  if (!name && employees[id] && employees[id].length === 1) name = employees[id][0].en;
  const pick = name && managersPublic_().list.find(x => normName_(x.name) === normName_(name));
  if (!pick) fail_('NOTFOUND', 'This ID is not a line manager.');
  // Kim, 9 Dec 2026: only people named in the Employee List column "OT Approver" can sign up as OT approver.
  const named = otApproverNames_();
  if (named && !named[normName_(pick.name)]) fail_('NOTAPPROVER', 'Only people named in the "OT Approver" column can sign up as OT approver. Please ask HR to add you.');
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let code = '';
  for (let i = 0; i < 16; i++) code += abc[Math.floor(Math.random() * abc.length)];
  CacheService.getScriptCache().put('su_' + code, JSON.stringify({ manager: pick.name }), 900);
  return { code, link: 'https://t.me/' + botUsername_() + '?start=su_' + code, manager: pick.name, ready: pick.ready };
}
function signupStatus_(p) {
  const code = String(p.code || '');
  if (!/^[A-Za-z0-9]{16}$/.test(code)) fail_('INVALID', 'Bad code.');
  const hit = CacheService.getScriptCache().get('su_' + code);
  if (!hit) return { expired: true };
  const j = JSON.parse(hit);
  return { ok: !!j.ok, err: j.err || '', expect: j.expect || '', username: j.username || '', tgName: j.tgName || '', chatId: j.chatId || '' };
}

// After a link sign-up: writes the manager's @username into the empty Telegram cells of their staff in
// "Employee & Approver". Cells that already hold a username are left as they are (only counted).
function fillManagerTelegram_(manager, username) {
  const sh = sheet_(OT.EMP);
  const lastCol = sh.getLastColumn(), last = sh.getLastRow();
  const head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(norm_);
  const mgr = head.findIndex(k => k !== 'otapprover' && (k.indexOf('manager') >= 0 || k.indexOf('approver') >= 0));
  const oa = head.indexOf('otapprover');
  let tg = head.findIndex(k => k.indexOf('telegram') >= 0 && k.indexOf('chat') < 0);
  if (mgr < 0 || last < 2) return { filled: 0, other: 0 };
  if (tg < 0) {   // no Telegram column yet: add one at the end
    tg = lastCol;
    if (sh.getMaxColumns() < tg + 1) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
    sh.getRange(1, tg + 1).setValue('Telegram Username').setFontWeight('bold');
  }
  const mk = normName_(manager);
  const dmNames = sh.getRange(2, mgr + 1, last - 1, 1).getValues();
  const oaNames = oa >= 0 ? sh.getRange(2, oa + 1, last - 1, 1).getValues() : [];
  const names = dmNames.map((r, i) => [(oa >= 0 && String(oaNames[i][0]).trim()) || r[0]]);   // OT Approver first, else Direct Manager
  const cells = sh.getRange(2, tg + 1, last - 1, 1);
  const vals = cells.getValues();
  let filled = 0, other = 0;
  names.forEach((r, i) => {
    if (normName_(r[0]) !== mk) return;
    const cur = normUser_(vals[i][0]);
    if (!cur) { vals[i][0] = '@' + username; filled++; } else if (cur !== username) other++;
  });
  if (filled) cells.setValues(vals);
  return { filled, other };
}

/** Sheet menu OT App → Approver sign-up links. One personal link per line manager in "Employee & Approver". */
function makeApproverLinks() {
  const me = tg_('getMe', {});
  const tab = signupTab_(), c = tab.col, sh = tab.sh;
  const employees = readEmployees_(), approvers = readApprovers_();
  const managers = {}, byName = {};
  Object.keys(employees).forEach(k => employees[k].forEach(e => {
    if (e.manager && !managers[normName_(e.manager)]) managers[normName_(e.manager)] = e;
    if (e.en && !byName[normName_(e.en)]) byName[normName_(e.en)] = e.id;
  }));
  const rows = tab.rows;
  const width = Math.max(1, sh.getLastColumn());
  const have = {};
  rows.forEach((r, i) => { const k = normName_(r[c.name]); if (k && !(k in have)) have[k] = i; });
  Object.keys(managers).forEach(k => {
    if (k in have) return;
    const r = new Array(width).fill('');
    r[c.name] = managers[k].manager;
    have[k] = rows.length; rows.push(r);
  });
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let made = 0, waiting = 0;
  rows.forEach(r => {
    const name = String(r[c.name]).trim();
    if (!name) return;
    if (!String(r[c.id]).trim() && byName[normName_(name)]) r[c.id] = byName[normName_(name)];   // the manager's own Employee ID when listed
    let code = String(r[c.code]).trim();
    if (!/^ap_[A-Za-z0-9]{10,}$/.test(code)) { code = 'ap_'; for (let i = 0; i < 12; i++) code += abc[Math.floor(Math.random() * abc.length)]; made++; }
    const link = 'https://t.me/' + me.username + '?start=' + code;
    const emp = managers[normName_(name)];
    const ok = !!(emp && resolveApprover_(emp.id, employees, approvers).ok);
    if (!ok) waiting++;
    r[c.code] = code; r[c.link] = link;
    r[c.qr] = '=IMAGE("https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=8&data=' + encodeURIComponent(link) + '")';
    r[c.status] = !emp ? 'Not a line manager in "' + OT.EMP + '"' : ok ? (String(r[c.status]).indexOf('Registered') === 0 ? r[c.status] : 'Registered') : 'Waiting: send this link to ' + name;
  });
  if (rows.length) {
    ensureRows_(sh, rows.length + 1);
    // Write only the columns this menu fills, one column at a time, so the admin's own columns are untouched.
    sh.getRange(2, c.id + 1, rows.length, 1).setNumberFormat('@');
    ['id', 'name', 'code', 'link', 'qr', 'status'].forEach(k => sh.getRange(2, c[k] + 1, rows.length, 1).setValues(rows.map(r => [r[c[k]] == null ? '' : String(r[c[k]]) === r[c[k]] ? r[c[k]] : (k === 'id' ? idText_(r[c[k]]) : r[c[k]])])));
    sh.setRowHeights(2, rows.length, 110);
  }
  sh.setColumnWidth(c.link + 1, 330); sh.setColumnWidth(c.qr + 1, 120); sh.setColumnWidth(c.status + 1, 260);
  const msg = rows.length + ' line managers, ' + waiting + ' not signed up yet' + (made ? ', ' + made + ' new links made' : '') + '.\n\nManagers can sign up themselves in the OT app (Sign up as OT approver) with their Line Manager ID, or you can send them their Sign-up Link.';
  try { ss_().setActiveSheet(sh); SpreadsheetApp.getUi().alert('OT App · Approver sign-up links', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) { console.log(msg); }
}

function onButton_(q) {
  const data = String(q.data || '');
  const m = data.match(/^([ar]):(OT-\d{6}-[A-Z0-9]{5})$/);
  const answer = (text, alert) => { try { tg_('answerCallbackQuery', { callback_query_id: q.id, text, show_alert: !!alert }); } catch (e) { /* expired */ } };
  if (!m) return answer('Unknown action.', true);
  const approve = m[1] === 'a', reqId = m[2];
  const who = String(q.from && q.from.id || '');
  const whoName = (q.from && (q.from.username ? '@' + q.from.username : q.from.first_name)) || who;

  const out = withLock_(() => {
    const ds = dataSheet_();
    const row = findRequestRow_(ds, reqId);
    if (!row) return { err: 'This request was not found.' };
    const rec = readRow_(ds, row);
    // Check the approver against today's mapping, not against whatever the message says.
    const route = resolveApprover_(rec.id, readEmployees_(), readApprovers_());
    if (!route.ok || route.chatId !== who) {
      log_(reqId, 'DENIED', whoName + ' (' + who + ')', (approve ? 'approve' : 'reject') + ' refused: not the assigned line manager');
      return { err: 'Only the assigned line manager can approve or reject this request.' };
    }
    if (rec.status !== STATUS.PENDING && rec.status !== STATUS.FOLLOW) return { done: rec };
    const now = new Date();
    setCells_(ds, row, { status: approve ? STATUS.APPROVED : STATUS.REJECTED, reviewed: route.manager, decided: now });
    if (ds.map.decided != null) ds.sh.getRange(row, ds.map.decided + 1).setNumberFormat('d-mmm-yy h:mm am/pm');
    SpreadsheetApp.flush();
    log_(reqId, approve ? 'APPROVED' : 'REJECTED', route.manager + ' (' + who + ')', '');
    return { rec: readRow_(ds, row) };
  });

  if (out.err) return answer(out.err, true);
  const msgRef = q.message ? { chat_id: q.message.chat.id, message_id: q.message.message_id } : null;
  if (out.done) {
    answer('This request has already been processed (' + out.done.status + ').', true);
    if (msgRef) try { tg_('editMessageReplyMarkup', Object.assign({ reply_markup: { inline_keyboard: [] } }, msgRef)); } catch (e) { /* already edited */ }
    return;
  }
  const r = out.rec;
  pushOt_(r);   // phone notification to the requester (needs PUSH_URL and PUSH_SECRET; silent if not set)
  const line = r.status === STATUS.APPROVED ? '✅ <b>Approved</b> by ' + esc_(r.reviewed) + ' · ' + esc_(r.decided) : '❌ <b>Rejected</b> by ' + esc_(r.reviewed) + ' · ' + esc_(r.decided);
  if (msgRef) {
    try {
      tg_('editMessageText', Object.assign({ parse_mode: 'HTML', disable_web_page_preview: true, text: requestText_(r, r.status === STATUS.APPROVED ? '✅ <b>OT Request — Approved</b>' : '❌ <b>OT Request — Rejected</b>') + '\n\n' + line, reply_markup: { inline_keyboard: [] } }, msgRef));
    } catch (e) { console.warn('edit failed: ' + safeErr_(e)); }
  }
  answer(r.status === STATUS.APPROVED ? 'Approved ✅' : 'Rejected ❌');
  if (r.status === STATUS.REJECTED && msgRef) {
    try {
      const ask = tg_('sendMessage', { chat_id: msgRef.chat_id, text: '✍️ Reason for rejecting ' + reqId + '? Reply to this message (optional).', reply_markup: { force_reply: true, input_field_placeholder: 'Rejection reason' } });
      PropertiesService.getScriptProperties().setProperty('rr_' + msgRef.chat_id + '_' + ask.message_id, reqId);
    } catch (e) { /* the rejection stands without a reason */ }
  }
}

function onRejectReason_(m) {
  const props = PropertiesService.getScriptProperties();
  const k = 'rr_' + m.chat.id + '_' + m.reply_to_message.message_id;
  const reqId = props.getProperty(k);
  if (!reqId) return;
  const reason = String(m.text || '').trim().slice(0, 500);
  if (!reason) return;
  const who = String(m.from && m.from.id || '');
  const ok = withLock_(() => {
    const ds = dataSheet_();
    const row = findRequestRow_(ds, reqId);
    if (!row) return false;
    const rec = readRow_(ds, row);
    const route = resolveApprover_(rec.id, readEmployees_(), readApprovers_());
    if (!route.ok || route.chatId !== who || rec.status !== STATUS.REJECTED) return false;
    setCells_(ds, row, { rejectReason: reason });
    log_(reqId, 'REJECT_REASON', route.manager + ' (' + who + ')', reason);
    return true;
  });
  props.deleteProperty(k);
  tg_('sendMessage', { chat_id: m.chat.id, text: ok ? 'Reason saved for ' + reqId + '.' : 'The reason could not be saved for ' + reqId + '.' });
}

// Requests waiting on a manager who was not reachable: send them now if the manager can be reached.
// Runs after each new registration and every 15 minutes (trigger made by setup()).
function resendFollowUps_() {
  let ds;
  try { ds = dataSheet_(); } catch (e) { return; }
  const last = ds.sh.getLastRow();
  if (last < 2) return;
  const st = ds.sh.getRange(2, ds.map.status + 1, last - 1, 1).getValues();
  const rq = ds.sh.getRange(2, ds.map.reqId + 1, last - 1, 1).getValues();
  const todo = [];
  st.forEach((s, i) => { if (String(s[0]) === STATUS.FOLLOW && rq[i][0]) todo.push(String(rq[i][0])); });
  if (!todo.length) return;
  const employees = readEmployees_(), approvers = readApprovers_();
  todo.slice(0, 30).forEach(reqId => {
    const claimed = withLock_(() => {
      const d = dataSheet_();
      const row = findRequestRow_(d, reqId);
      if (!row) return null;
      const rec = readRow_(d, row);
      if (rec.status !== STATUS.FOLLOW) return null;
      const route = resolveApprover_(rec.id, employees, approvers);
      if (!route.ok) { if (rec.note !== route.msg) setCells_(d, row, { note: route.msg }); return null; }
      setCells_(d, row, { status: STATUS.PENDING, note: '', approver: route.manager });
      return route;
    });
    if (!claimed) return;
    try { notifyApprover_(reqId, claimed.chatId); }
    catch (err) {
      withLock_(() => { const d = dataSheet_(); const row = findRequestRow_(d, reqId); if (row) setCells_(d, row, { status: STATUS.FOLLOW, note: 'Telegram send failed: ' + safeErr_(err) }); });
      log_(reqId, 'NOTIFY_FAILED', 'system', safeErr_(err));
    }
  });
}
function retryFollowUps() {
  resendFollowUps_();
  try { remindPending_(); } catch (e) { console.error('remind failed: ' + safeErr_(e)); }
}

// Admin Setting REMIND_AFTER_H (Kim, 27 Nov 2026): one Telegram reminder per request, sent as a reply to the
// original approval message, when it is still Pending that many hours after it was sent. Only requests from the
// last 7 days are reminded, so turning it on never sends reminders for old requests. Blank = off.
function remindPending_() {
  const h = settings_().remindH;
  if (!h || h <= 0) return;
  const ds = dataSheet_();
  if (ds.map.record == null || ds.map.tgRef == null) return;
  const last = ds.sh.getLastRow();
  if (last < 2) return;
  const col = f => ds.sh.getRange(2, ds.map[f] + 1, last - 1, 1).getValues();
  const st = col('status'), rq = col('reqId'), rec = col('record'), ref = col('tgRef');
  const props = PropertiesService.getScriptProperties();
  let done = {};
  try { done = JSON.parse(props.getProperty('OT_REMINDED') || '{}'); } catch (e) { done = {}; }
  const keep = {}, now = Date.now(), due = now - h * 3600000, oldest = now - 7 * 86400000;
  let sent = 0;
  for (let i = 0; i < st.length; i++) {
    const reqId = String(rq[i][0] || '');
    if (String(st[i][0]) !== STATUS.PENDING || !reqId) continue;
    if (done[reqId]) { keep[reqId] = 1; continue; }
    const t = rec[i][0] instanceof Date ? rec[i][0].getTime() : 0;
    const m = String(ref[i][0] || '').match(/^(-?\d+):(\d+)$/);
    if (!t || t > due || t < oldest || !m || sent >= 20) continue;
    try {
      tg_('sendMessage', { chat_id: m[1], reply_to_message_id: +m[2], allow_sending_without_reply: true,
        text: '⏰ Reminder: OT request ' + reqId + ' is still waiting for your decision. Please press Approve or Reject on the message above.' });
      log_(reqId, 'REMINDED', 'system', 'Still Pending after ' + h + ' h');
    } catch (err) { log_(reqId, 'REMIND_FAILED', 'system', safeErr_(err)); }
    keep[reqId] = 1;
    sent++;
  }
  props.setProperty('OT_REMINDED', JSON.stringify(keep));
}

// ---------------------------------------------------------------- audit log
function log_(reqId, event, by, detail, key) {
  try {
    const sh = ensureSheet_(OT.LOG, LOG_COLS);
    sh.appendRow([new Date(), reqId || '', event, by || '', detail || '', key || '']);
  } catch (e) { console.error('log failed: ' + e); }
}

// ---------------------------------------------------------------- setup (run from the editor)
function ensureSheet_(name, cols) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}


/** Sheet serial number (days) of a moment, in the script's time zone. */
function momentSerial_(d) {
  const off = Number(Utilities.formatDate(d, Session.getScriptTimeZone(), 'Z').replace(/^([+-])(\d\d)(\d\d)$/, (m, sg, h, mi) => (sg === '-' ? -1 : 1) * (+h * 60 + +mi)));
  return 25569 + (d.getTime() + off * 60000) / 86400000;
}
/** Hours between the end of the OT and the moment it was recorded (Kim, 11 Dec 2026): high = recorded long after checking out; negative = before the OT ended. */
function recordDelay_(dateSerial, startMin, endMin, recorded) {
  if (typeof dateSerial !== 'number' || typeof startMin !== 'number' || typeof endMin !== 'number' || !(recorded instanceof Date)) return '';
  const end = Math.floor(dateSerial) + (endMin + (endMin <= startMin ? 1440 : 0)) / 1440;
  return Math.round((momentSerial_(recorded) - end) * 24 * 100) / 100;
}
/** Minutes after midnight of a time cell (a Date from Sheets or a day fraction); null when empty. */
function minsOf_(x) {
  if (x instanceof Date) return Number(Utilities.formatDate(x, Session.getScriptTimeZone(), 'H')) * 60 + Number(Utilities.formatDate(x, Session.getScriptTimeZone(), 'm'));
  return typeof x === 'number' ? Math.round((x % 1) * 1440) : null;
}
/** Fills "Record Delay (h)" for rows that have none yet (run by setup()). */
function backfillDelay_() {
  const ds = dataSheet_();
  if (ds.map.delay == null) return 0;
  const last = ds.sh.getLastRow();
  if (last < 2) return 0;
  const n = last - 1, m = ds.map;
  const col = f => ds.sh.getRange(2, m[f] + 1, n, 1).getValues();
  const dt = col('date'), fr = col('from'), to = col('to'), rec = col('record'), cur = col('delay');
  const out = cur.map((c, i) => {
    if (c[0] !== '') return [c[0]];
    const x = recordDelay_(dt[i][0] instanceof Date ? momentSerial_(dt[i][0]) : dt[i][0], minsOf_(fr[i][0]), minsOf_(to[i][0]), rec[i][0]);
    return [x];
  });
  ds.sh.getRange(2, m.delay + 1, n, 1).setValues(out);
  return n;
}

/** Step 1. Adds the missing columns and tabs, makes the webhook secret and the 15-minute retry trigger. Safe to run again. */
function setup() {
  const ss = ss_();
  const data = sheet_(OT.DATA);
  const head = data.getRange(1, 1, 1, data.getLastColumn()).getValues()[0];
  const have = head.map(norm_);
  const add = NEW_DATA_COLS.filter(c => have.indexOf(norm_(c)) < 0);
  if (add.length) {
    const start = data.getLastColumn() + 1;
    if (data.getMaxColumns() < start + add.length - 1) data.insertColumnsAfter(data.getMaxColumns(), start + add.length - 1 - data.getMaxColumns());
    const hdr = data.getRange(1, start, 1, add.length);
    data.getRange(1, start - 1).copyTo(hdr, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);   // same look as the old headers
    hdr.setValues([add]);
  }
  try { backfillDelay_(); } catch (e) { console.warn('Record delay: ' + e); }
  ensureSheet_(OT.APPROVERS, APPROVER_COLS).getRange('C:C').setNumberFormat('@');
  ensureSheet_(OT.LOG, LOG_COLS);
  if (!ss.getSheetByName(OT.SETTINGS)) {
    const s = ss.insertSheet(OT.SETTINGS);
    s.getRange(1, 1, SETTING_ROWS.length, 3).setValues(SETTING_ROWS);
    s.getRange(1, 1, 1, 3).setFontWeight('bold');
    s.setFrozenRows(1);
    s.setColumnWidth(1, 210); s.setColumnWidth(2, 180); s.setColumnWidth(3, 520);
  }
  ensureSettingRows_();
  if (!ss.getSheetByName(OT.SHIFTS)) ensureSheet_(OT.SHIFTS, SHIFT_COLS);
  CacheService.getScriptCache().remove('shifts'); CacheService.getScriptCache().remove('shiftrules');
  makeDepartmentQR();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('OT_WEBHOOK_SECRET')) props.setProperty('OT_WEBHOOK_SECRET', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'retryFollowUps')) {
    ScriptApp.newTrigger('retryFollowUps').timeBased().everyMinutes(15).create();
  }
  console.log('Setup done. Added OT Data columns: ' + (add.join(', ') || 'none (already there)'));
  console.log(checkData());
}

/**
 * Gives every department in "OT Departments" a unique Department ID, its QR link, a print link and a QR picture.
 * Type the department names in column A, then run this again. Existing IDs are never changed.
 * If the tab is empty, one row "OT Department" is added so the form works straight away (rename it freely).
 */
function makeDepartmentQR() {
  const sh = ensureSheet_(OT.DEPTS, DEPT_COLS);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(norm_);
  DEPT_COLS.forEach(c => {   // add any missing heading at the end, keep what is there
    if (head.indexOf(norm_(c)) < 0) { const col = sh.getLastColumn() + 1; sh.getRange(1, col).setValue(c).setFontWeight('bold'); head.push(norm_(c)); }
  });
  const col = n => head.indexOf(norm_(n)) + 1;
  if (sh.getLastRow() < 2) sh.getRange(2, col('Department')).setValue('OT Department');
  const n = sh.getLastRow() - 1;
  const rows = sh.getRange(2, 1, n, sh.getLastColumn()).getDisplayValues();
  const used = {};
  rows.forEach(r => { const id = String(r[col('Department ID') - 1]).trim().toUpperCase(); if (id) used[id] = true; });
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const made = [];
  rows.forEach((r, i) => {
    const name = String(r[col('Department') - 1]).trim();
    if (!name) return;
    let id = String(r[col('Department ID') - 1]).trim().toUpperCase();
    const row = i + 2;
    if (!id) {
      do { id = 'D-'; for (let k = 0; k < 6; k++) id += abc[Math.floor(Math.random() * abc.length)]; } while (used[id]);
      used[id] = true;
      sh.getRange(row, col('Department ID')).setValue(id);
      made.push(name + ' = ' + id);
    }
    const link = OT.FORM_URL + '?d=' + id;
    sh.getRange(row, col('QR Link')).setValue(link);
    const fnName = col('Function') > 0 ? String(r[col('Function') - 1] || '').trim() : '';   // the poster shows the Function (column B), else the Department
    sh.getRange(row, col('Print QR')).setValue(OT.FORM_URL + 'qr.html?d=' + id + '&n=' + encodeURIComponent(fnName || name));
    sh.getRange(row, col('QR Code')).setFormula('=IMAGE("https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=' + encodeURIComponent(link) + '")');
    if (!String(r[col('Active') - 1]).trim()) sh.getRange(row, col('Active')).setValue('Yes');
    sh.setRowHeight(row, 130);
  });
  sh.setColumnWidth(col('QR Code'), 140);
  CacheService.getScriptCache().remove('depts');
  console.log('New Department IDs: ' + (made.join(', ') || 'none (all rows already have one)'));
}

// Adds settings that a newer version of the app knows about to an existing "OT App Settings" tab (at the end).
function ensureSettingRows_() {
  const sh = ss_().getSheetByName(OT.SETTINGS);
  if (!sh) return null;
  const last = Math.max(1, sh.getLastRow());
  const have = sh.getRange(1, 1, last, 1).getDisplayValues().map(r => String(r[0]).trim());
  SETTING_ROWS.slice(1).forEach(r => {
    if (have.indexOf(r[0]) >= 0) return;
    const row = sh.getLastRow() + 1;
    ensureRows_(sh, row);
    sh.getRange(row, 1, 1, 3).setValues([r]);
    have.push(r[0]);
  });
  const row = have.indexOf('DATE_TIME_MODE') + 1;
  try { sh.getRange(row, 2).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(TIME_MODES, true).setAllowInvalid(false).build()); } catch (e) { /* dropdown is a nicety */ }
  return { sh, row };
}

function setTimeMode_(mode) {
  const s = ensureSettingRows_();
  if (!s) throw new Error('Run setup() first.');
  s.sh.getRange(s.row, 2).setValue(mode);
  const msg = mode === 'Auto'
    ? 'Date & time: AUTO. Date = today, Start = end of shift, End = time of sending. Staff cannot change them.'
    : 'Date & time: MANUAL. Staff type the OT date (up to ' + settings_().maxPast + ' days back) and the times.';
  try { ss_().toast(msg, 'OT App', 8); } catch (e) { /* run from the editor */ }
  console.log(msg);
  return msg;
}
/** Sheet menu OT App → Date & time: Auto from shift (default). */
function useAutoTime() { return setTimeMode_('Auto'); }
/** Sheet menu OT App → Date & time: Manual entry. */
function useManualTime() { return setTimeMode_('Manual'); }
function showCheckData() { const t = checkData(); try { SpreadsheetApp.getUi().alert('OT App · Check data', t, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) { console.log(t); } }

/** Adds the "OT App" menu to the sheet each time it is opened. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('OT App')
    .addSubMenu(SpreadsheetApp.getUi().createMenu('⏱ Date & time')
      .addItem('Auto from shift (default)', 'useAutoTime')
      .addItem('Manual entry', 'useManualTime'))
    .addSeparator()
    .addItem('🏢 Make department QR codes', 'makeDepartmentQR')
    .addItem('📲 Approver sign-up links', 'makeApproverLinks')
    .addItem('✅ Check data', 'showCheckData')
    .addToUi();
}

/** Step 3 (after deploying the web app). Points the bot at this script through the Cloudflare relay. */
function connectTelegram() {
  // Apps Script often reports the editor's /dev address here, so the /exec URL in OT_WEB_APP_URL wins when set.
  const url = String(prop_('OT_WEB_APP_URL') || ScriptApp.getService().getUrl() || '').trim();
  const m = url.match(/\/macros\/(?:a\/[^/]+\/)?s\/([A-Za-z0-9_-]+)\/exec\b/) || url.match(/\/macros\/s\/([A-Za-z0-9_-]+)\/exec\b/);
  if (!m) throw new Error('Deploy the web app first (Deploy → New deployment → Web app). If this still fails, put the /exec URL in Script Property OT_WEB_APP_URL.');
  const me = tg_('getMe', {});
  tg_('setWebhook', {
    url: OT.RELAY_URL + '?to=' + m[1], secret_token: prop_('OT_WEBHOOK_SECRET'),
    allowed_updates: ['message', 'callback_query'], drop_pending_updates: true,
  });
  tg_('setMyCommands', { commands: [{ command: 'start', description: 'Register as an OT approver' }, { command: 'myid', description: 'Show my Telegram ID' }] });
  console.log('Connected @' + me.username + '. Managers open https://t.me/' + me.username + ' and press Start.');
  console.log(JSON.stringify(tg_('getWebhookInfo', {})));
}

/** Health check: duplicate IDs, missing names, missing approvers or Telegram, managers not yet registered. */
function checkData() {
  const employees = readEmployees_();
  const approvers = readApprovers_();
  const ids = Object.keys(employees);
  const dup = ids.filter(k => employees[k].length > 1);
  const one = ids.filter(k => employees[k].length === 1).map(k => employees[k][0]);
  const noEn = one.filter(e => !e.en).map(e => e.id);
  const noKh = one.filter(e => !e.kh).map(e => e.id);
  const noMgr = one.filter(e => !e.manager).map(e => e.id);
  const noTg = one.filter(e => e.manager && !normUser_(e.telegram)).map(e => e.id);
  CacheService.getScriptCache().remove('shifts'); CacheService.getScriptCache().remove('shiftrules');
  const shifts = shifts_();
  const users = Array.from(new Set(one.map(e => normUser_(e.telegram)).filter(Boolean)));
  const unreg = Array.from(new Set(one.filter(e => e.manager && !resolveApprover_(e.id, employees, approvers).ok).map(e => e.manager)));
  const lines = [
    'Employees: ' + ids.length,
    'Duplicate IDs: ' + (dup.join(', ') || 'none'),
    'Missing English name: ' + (noEn.join(', ') || 'none'),
    'Missing Khmer name (none in old OT rows either): ' + noKh.length,
    'Missing line manager: ' + (noMgr.join(', ') || 'none'),
    'No manager Telegram typed (fine if the manager signs up with their link): ' + (noTg.join(', ') || 'none'),
    'Working Shift (staff pick one on the form): ' + (shifts.map(x => x.name + ' ' + x.time).join(', ') || 'none — add rows to the Working Shift tab'),
    'Approver Telegram accounts: ' + users.map(u => '@' + u).join(', '),
    'Line managers not yet signed up on the bot: ' + (unreg.join(', ') || 'none') + (unreg.length ? ' (OT App → Approver sign-up links)' : ''),
  ];
  return lines.join('\n');
}


// ---------- Phone notification to the requester (Kim, 13 Dec 2026) ----------
// Phones that tapped Allow are saved in the "Push Subs" tab (by Code.gs). Script properties: PUSH_URL, PUSH_SECRET (same as Code.gs).
function pushOt_(r) {
  try {
    const props = PropertiesService.getScriptProperties();
    const url = props.getProperty('PUSH_URL'), secret = props.getProperty('PUSH_SECRET');
    if (!url || !secret) return;
    const sh = ss_().getSheetByName('Push Subs');
    if (!sh || sh.getLastRow() < 2) return;
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().filter(x => idText_(x[0]) === String(r.id) && x[1]);
    if (!rows.length) return;
    const ok = r.status === STATUS.APPROVED;
    const when = (r.dateText || r.date) + ' · ' + r.from + '–' + r.to + ' · ' + r.hours + ' h';
    const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ secret: secret, subs: rows.map(x => ({ endpoint: String(x[1]), p256dh: String(x[2]), auth: String(x[3]) })),
        title: ok ? '✅ OT approved' : '❌ OT rejected', body: when + (ok ? '. Approved' : '. Rejected') + ' by ' + (r.reviewed || 'your manager') + '.', url: './overtime/', tag: 'ot-' + r.reqId }) });
    const out = JSON.parse(res.getContentText() || '{}');
    if (out.dead && out.dead.length) {
      const eps = sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues();
      for (let i = eps.length - 1; i >= 0; i--) if (out.dead.indexOf(String(eps[i][0])) >= 0) sh.deleteRow(i + 2);
    }
  } catch (e) { console.warn('push failed: ' + e); }
}

// ---------------------------------------------------------------- One-off fix (Kim, 15 Dec 2026)
/** Holiday / day-off requests made before the break rule: take the shift's Break off the OT hours.
 *  Run fixHolidayBreaksPreview first (only lists), then fixHolidayBreaks. Safe to run twice: fixed rows are marked in Note. */
function fixHolidayBreaksPreview() { return fixHolidayBreaks_(false); }
function fixHolidayBreaks() { return fixHolidayBreaks_(true); }
function fixHolidayBreaks_(apply) {
  const ds = dataSheet_(), last = ds.sh.getLastRow(), out = [];
  if (last < 2 || ds.map.note == null) return 'Nothing to fix.';
  const brk = {}; allShifts_().forEach(x => { brk[x.name.toLowerCase()] = x.breakMin || 0; });
  const rng = ds.sh.getRange(2, 1, last - 1, ds.width), v = rng.getValues();
  for (let i = 0; i < v.length; i++) {
    const note = String(v[i][ds.map.note] || '');
    const st = String(v[i][ds.map.status] || '');
    if (!/holiday \/ day off, all time is OT/.test(note) || /break −/.test(note) || /^(Rejected|Cancelled)$/i.test(st)) continue;
    const sname = ds.map.shift != null ? String(v[i][ds.map.shift] || '').trim().toLowerCase() : '';
    const b = brk[sname] || cfg_().breakMin || 0;
    const hrs = +v[i][ds.map.hours] || 0;
    if (!b || hrs * 60 <= b) continue;
    const nh = Math.round((hrs * 60 - b) / 60 * 100) / 100;
    out.push('Row ' + (i + 2) + ' ' + v[i][ds.map.name] + ' ' + hrs + ' h -> ' + nh + ' h (' + st + ')');
    if (apply) {
      ds.sh.getRange(i + 2, ds.map.hours + 1).setValue(nh);
      ds.sh.getRange(i + 2, ds.map.note + 1).setValue(note + ' · break −' + b + ' min (fixed 15 Dec)');
      log_(String(v[i][ds.map.reqId] || ''), 'BREAK_FIX', 'admin', hrs + ' -> ' + nh);
    }
  }
  const msg = (apply ? 'Fixed ' : 'Would fix ') + out.length + ' row(s):\n' + out.join('\n');
  console.log(msg);
  return msg;
}
function cfg_() { return settings_(); }

/** Kim, 17 Dec 2026: every OT inside the 11:00-12:00 break loses that hour (all shifts). This lists, then fixes, Approved and Pending requests
 *  saved before the rule whose hours still include the break. Run fixBreakOverlapPreview first (only lists), then fixBreakOverlap.
 *  Safe to run twice: a fixed row gets "break −" in its Note and is skipped. Rejected rows are never touched. */
/**
 * Kim, 19 Dec 2026: driver requests from 1 Nov were worked out against a normal shift. This recalculates them against the fixed
 * driver shift (Shift Exceptions). Run fixDriverShiftPreview first (changes nothing), then fixDriverShift.
 * Only Approved / Pending rows of people the rule matches; holiday / day off rows are not shift-dependent and are left alone;
 * old Auto-mode rows (no "Worked ..." note) cannot be recalculated and are listed. A row that would drop to 0 h is listed, not changed.
 */
const DRIVER_FIX_FROM = '2026-11-01';
function fixDriverShiftPreview() { return fixDriverShift_(false); }
function fixDriverShift() { return fixDriverShift_(true); }
function fixDriverShift_(apply) {
  const ds = dataSheet_(), last = ds.sh.getLastRow(), cfg = cfg_();
  if (last < 2 || ds.map.note == null || ds.map.from == null || ds.map.to == null || ds.map.id == null || ds.map.date == null) return 'Nothing to fix.';
  const emps = employeesCached_();
  const rng = ds.sh.getRange(2, 1, last - 1, ds.width), v = rng.getValues(), d = rng.getDisplayValues();
  const changed = [], zero = [], old = [], same = [];
  for (let i = 0; i < v.length; i++) {
    const st = String(v[i][ds.map.status] || '');
    if (!/^(Approved|Pending)$/i.test(st)) continue;
    const dt = v[i][ds.map.date], ymd = dt instanceof Date ? fmt_(dt, 'yyyy-MM-dd') : String(dt || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || ymd < DRIVER_FIX_FROM) continue;
    const one = emps[idText_(v[i][ds.map.id])];
    const fx = one && one.length === 1 ? fixedShiftFor_(one[0]) : null;
    if (!fx) continue;
    const note = String(v[i][ds.map.note] || '');
    if (/driver shift/i.test(note) || /holiday \/ day off, all time is OT/.test(note)) continue;
    const label = 'Row ' + (i + 2) + ' ' + v[i][ds.map.name] + ' ' + d[i][ds.map.date] + ' ' + d[i][ds.map.from] + '–' + d[i][ds.map.to];
    if (!/Worked .* before shift/.test(note)) { old.push(label + ' (' + (+v[i][ds.map.hours] || 0) + ' h, ' + st + ')'); continue; }
    const a = minutesOf_(d[i][ds.map.from]); let b = minutesOf_(d[i][ds.map.to]);
    if (a == null || b == null) continue;
    if (b <= a) b += 1440;
    const own = /break −(\d+) min \(chosen\)/.exec(note);   // keep the lunch break the staff member chose
    let sp; try { sp = splitOt_(a, b, fx, cfg.breakMin, cfg.breakStart, own ? +own[1] : null); } catch (x) { continue; }
    const h0 = +v[i][ds.map.hours] || 0, nh = sp.minutes > 0 ? sp.hours : 0;
    const oldShift = ds.map.shift != null ? String(v[i][ds.map.shift] || '') : '';
    if (nh === 0) { zero.push(label + ': ' + h0 + ' h -> 0 h (inside the driver shift) (' + st + ')'); continue; }
    if (Math.abs(nh - h0) < 0.005 && oldShift === fx.name) { same.push(label); continue; }
    changed.push(label + ': ' + h0 + ' h -> ' + nh + ' h (' + st + ', shift ' + (oldShift || '—') + ' -> ' + fx.name + ')');
    if (apply) {
      ds.sh.getRange(i + 2, ds.map.hours + 1).setValue(nh);
      if (ds.map.shift != null) ds.sh.getRange(i + 2, ds.map.shift + 1).setValue(fx.name);
      ds.sh.getRange(i + 2, ds.map.note + 1).setValue(note + ' · driver shift ' + fx.time + ' (was ' + (oldShift || '—') + ', ' + h0 + ' h; fixed ' + fmt_(new Date(), 'd MMM') + ')');
      log_(String(v[i][ds.map.reqId] || ''), 'DRIVER_SHIFT_FIX', 'admin', h0 + ' -> ' + nh + ' (' + oldShift + ' -> ' + fx.name + ')');
    }
  }
  const msg = (apply ? 'Fixed ' : 'Would fix ') + changed.length + ' row(s):\n' + changed.join('\n')
    + '\n\nWould drop to 0 h (NOT changed, your decision): ' + zero.length + '\n' + zero.join('\n')
    + '\n\nOld rows without a "Worked ..." note, cannot be recalculated (NOT changed): ' + old.length + '\n' + old.join('\n')
    + '\n\nAlready right: ' + same.length;
  console.log(msg);
  return msg;
}

function fixBreakOverlapPreview() { return fixBreakOverlap_(false); }
function fixBreakOverlap() { return fixBreakOverlap_(true); }
function fixBreakOverlap_(apply) {
  const ds = dataSheet_(), last = ds.sh.getLastRow(), out = [], cfg = cfg_();
  if (last < 2 || ds.map.note == null || ds.map.from == null || ds.map.to == null) return 'Nothing to fix.';
  const sh = {}; allShifts_().forEach(x => { sh[x.name.toLowerCase()] = x; });
  const rng = ds.sh.getRange(2, 1, last - 1, ds.width), v = rng.getValues(), d = rng.getDisplayValues();
  const bs = cfg.breakStart == null ? 660 : cfg.breakStart;
  for (let i = 0; i < v.length; i++) {
    const st = String(v[i][ds.map.status] || '');
    const note = String(v[i][ds.map.note] || '');
    if (!/^(Approved|Pending)$/i.test(st) || /break −/.test(note)) continue;
    const a = minutesOf_(d[i][ds.map.from]); let b = minutesOf_(d[i][ds.map.to]);
    if (a == null || b == null) continue;
    if (b <= a) b += 1440;
    const own = sh[String(ds.map.shift != null ? v[i][ds.map.shift] : '').trim().toLowerCase()];
    const h0 = +v[i][ds.map.hours] || 0;
    let cut = 0, nh = null;
    if (/holiday \/ day off, all time is OT/.test(note)) {
      const brk = (own && own.breakMin) || cfg.breakMin || 60;
      cut = Math.max(0, Math.min(b, bs + brk) - Math.max(a, bs));
      if (cut > 0 && Math.abs(h0 * 60 - (b - a)) < 1) nh = Math.round((b - a - cut) / 60 * 100) / 100;
    } else if (/Worked .* before shift/.test(note) && own) {
      try { const sp = splitOt_(a, b, own, cfg.breakMin, cfg.breakStart); cut = sp.brk || 0; if (cut > 0 && Math.abs(h0 * 60 - (sp.before + sp.after)) < 1) nh = sp.hours; } catch (x) { /* skip rows that cannot be worked out */ }
    }
    if (nh == null || nh >= h0) continue;
    out.push('Row ' + (i + 2) + ' ' + v[i][ds.map.name] + ' ' + d[i][ds.map.date] + ' ' + d[i][ds.map.from] + '–' + d[i][ds.map.to] + ': ' + h0 + ' h -> ' + nh + ' h (' + st + ')');
    if (apply) {
      ds.sh.getRange(i + 2, ds.map.hours + 1).setValue(nh);
      ds.sh.getRange(i + 2, ds.map.note + 1).setValue(note + ' · break −' + cut + ' min (fixed ' + fmt_(new Date(), 'd MMM') + ')');
      log_(String(v[i][ds.map.reqId] || ''), 'BREAK_FIX', 'admin', h0 + ' -> ' + nh);
    }
  }
  const msg = (apply ? 'Fixed ' : 'Would fix ') + out.length + ' row(s):\n' + out.join('\n');
  console.log(msg);
  return msg;
}

/** Fill the 4 Scale-compare columns for driver requests made before they existed (rows with "Truck XX" in Note and an empty Compare cell). Safe to run twice. */
function fillScaleCompare() {
  const ds = dataSheet_(), last = ds.sh.getLastRow();
  if (last < 2 || ds.map.cmp == null || ds.map.note == null) return 'Add the 4 columns first.';
  const v = ds.sh.getRange(2, 1, last - 1, ds.width).getValues(), disp = ds.sh.getRange(2, 1, last - 1, ds.width).getDisplayValues();
  let n = 0;
  for (let i = 0; i < v.length; i++) {
    const m = String(v[i][ds.map.note] || '').match(/Truck ([^\s·(]+)/);
    const needTk = ((ds.map.ticket != null && !String(v[i][ds.map.ticket] || '').trim()) || (ds.map.lastTruck != null && !String(v[i][ds.map.lastTruck] || '').trim())) && !/^(Site work|No scale record)$/i.test(String(v[i][ds.map.cmp] || '').trim());   // older rows: ticket no. was not saved
    if (!m || (String(v[i][ds.map.cmp] || '').trim() && !needTk) || /^(Rejected|Cancelled)$/i.test(String(v[i][ds.map.status] || ''))) continue;
    const dt = v[i][ds.map.date]; if (!(dt instanceof Date)) continue;
    const ymd = fmt_(dt, 'yyyy-MM-dd'), endM = minutesOf_(disp[i][ds.map.to]);
    if (endM == null) continue;
    const sc = scaleCompare_(m[1], ymd, endM < minutesOf_(disp[i][ds.map.from]) ? endM + 1440 : endM), r = i + 2;
    if (ds.map.plateM != null) ds.sh.getRange(r, ds.map.plateM + 1).setValue(m[1]);
    if (ds.map.lastTruck != null) ds.sh.getRange(r, ds.map.lastTruck + 1).setValue(sc[0] ? m[1] : '');
    if (ds.map.lastTime != null) ds.sh.getRange(r, ds.map.lastTime + 1).setValue(sc[0]);
    ds.sh.getRange(r, ds.map.cmp + 1).setValue(sc[1]); if (ds.map.ticket != null) ds.sh.getRange(r, ds.map.ticket + 1).setValue(sc[2]); n++;
  }
  return 'Filled ' + n + ' row(s).';
}
