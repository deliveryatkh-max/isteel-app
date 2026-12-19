/**
 * Delivery Journey — Google Apps Script backend for the ដឹកជញ្ជូន (Transport) app on isteel-app.pages.dev/delivery/.
 *
 * Bound to the SSK-DELIVERY-DATA Google Sheet (Extensions > Apps Script inside that sheet).
 * The sheet stays the source of truth. Existing tabs are read as they are; this script only:
 *   - appends rows to "Time Log" (one row per event, never overwriting an earlier event)
 *   - adds the "Trips" tab (Trip ID … Trip Status) and keeps Gate Out Time / Trip Status up to date
 *   - adds the "Audit Log" tab (every time correction and user change)
 *   - adds/edits rows in "User Manager" when an Admin uses the Users screen
 * "Status of Delivery" in Time Log is never written: the app calculates it.
 *
 * Script Properties (Project Settings > Script properties):
 *   GOOGLE_CLIENT_ID   same Client ID as the other iSteel apps (config.js)
 *   SESSION_SECRET     copy of the Fuel app's SESSION_SECRET, so one sign-in works in every app
 *   LINK_SECRET        made by setup(); signs the driver trip links
 *   PHOTO_FOLDER_ID    made by setup(); Drive folder for photos
 */

const SH = {
  LOG: 'Time Log', TRIPS: 'Trips', AUDIT: 'Audit Log', PLAN: 'Delivery Plan', CUST: 'Customer',
  PLATES: 'Plate Number', DRIVERS: 'Driver List', USERS: 'User Manager', TYPES: 'Type Record', WH: 'Warehouse List',
};
const TRIP_COLS = ['Trip ID', 'Trip Date', 'Truck No.', "Driver's Name", 'Trip Round', 'Gate In Time', 'Gate Out Time', 'Trip Status'];
const AUDIT_COLS = ['Time', 'User', 'Action', 'Key No.', 'Trip ID', 'Field', 'Old Value', 'New Value', 'Reason'];

// Time Log columns this app uses, by their real header text (found by name, so moving a column is safe).
const LOG_COLS = {
  key: 'Key No.', recorder: 'អ្នកកត់ត្រា', event: 'ស្ថានភាពដឹកជញ្ជូន', truckPhoto: 'រូបថតឡាន', plate: 'ផ្លាកលេខឡាន',
  driver: 'ឈ្មោះតៃកុង', round: 'ជើងទីប៉ុន្មាន?', wh: 'ឃ្លាំង', so: 'លេខបញ្ជាទិញ (SO)', dn: 'លេខដឹកជញ្ជូន (DN#)',
  cust: 'អតិថិជន', websling: 'ប្រើ Websling?', kg: 'ទំងន់ (Kg)', billPhoto: 'រូបថតបុង', goodsPhoto: 'រូបថតទំនិញ',
  remark: 'កំណត់សំគាល់ ឬ មតិ', user: 'User', date: 'Date of Record', time: 'Date & Time of Record', latlong: 'LatLong',
  tripText: 'Trip ID', status: 'Status of Delivery', mode: 'Form Mode', trip: 'Master Trip ID', current: 'Is Current',
};
const OPS_ROWS = 6000;        // Operations screens read only the newest rows of Time Log (plenty for 30+ days)
const OPEN_DAYS = 14;         // open trips older than this drop off the Active list (they stay in History)
const DRIVER_LINK_DAYS = 4;   // a driver link works for this many days after Gate In
const MAX_PHOTOS = 25;        // photos per step (Delivered: up to 5 signed DN + 5 goods photos, Kim 24 Nov 2026)

// ---------------------------------------------------------------- web entry points
function doGet(e) {
  if (isTraccar_(e)) return json_(traccarIn_(e));   // Traccar Client app (Kim, 25 Nov 2026)
  return json_({ ok: true, app: 'Delivery Journey' });
}

function doPost(e) {
  if (isTraccar_(e)) return json_(traccarIn_(e));
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'BAD: Bad request' }); }
  try {
    const p = body.payload || {};
    // Driver links: no sign-in, the signed link is the permission (only that trip's delivery steps).
    if (body.action === 'drvTrip') return json_({ ok: true, data: driverTrip_(p) });
    if (body.action === 'drvRecord') return json_({ ok: true, data: driverRecord_(p) });
    if (body.action === 'drvAttach') { const c = checkDriverLink_(p, true); return json_({ ok: true, data: attachPhotos_(Object.assign({}, p, { tripId: c.tripId }), 'driver-link') }); }
    if (body.action === 'drvSiteRate') { const c = checkDriverLink_(p, true); return json_({ ok: true, data: siteRate_(p, c.tripId, 'driver-link') }); }
    // Customer rating link (no sign-in): signed per DN + trip.
    if (body.action === 'rateInfo') return json_({ ok: true, data: rateInfo_(p) });
    if (body.action === 'rateSave') return json_({ ok: true, data: rateSave_(p) });
    // Customer live tracking (22 Nov 2026): the driver's phone sends GPS; the customer page reads it (both signed links).
    if (body.action === 'drvGps') return json_({ ok: true, data: driverGps_(p) });
    if (body.action === 'trackInfo') return json_({ ok: true, data: trackInfo_(p) });
    // Truck Scale (20 Nov 2026): the 1st weigh opens the trip (Gate In), the 2nd weigh closes it (Gate Out).
    // Any active iSteel user may send it; the scale operator does not need the ដឹកជញ្ជូន tick.
    if (body.action === 'scaleTrip') { const su = authenticate_(body.token, true); const o = { ok: true, data: scaleTrip_(p) }; if (su.session) o.session = su.session; return json_(o); }
    if (body.action === 'scaleGate') { const su = authenticate_(body.token, true); const o = { ok: true, data: scaleGate_(p, su) }; if (su.session) o.session = su.session; return json_(o); }
    // Loading queue (Kim, 3 Dec 2026): drivers scan the QR on the queue label, the TV board shows who is next. Signed links, no sign-in.
    if (body.action === 'qStatus') return json_({ ok: true, data: queueStatus_(p) });
    if (body.action === 'qBoard') return json_({ ok: true, data: queueBoard_(p) });
    // Waiting log (Kim, 8 Dec 2026): the driver scans the QR on the loading-area wall, types the truck number, picks the reason.
    if (body.action === 'waitInfo') return json_({ ok: true, data: waitInfo_(p) });
    if (body.action === 'waitSave') return json_({ ok: true, data: waitSave_(p) });
    // Home menu badge (Kim, 22 Nov 2026): trucks waiting at the warehouse (Gate In, no Gate Out yet), like the Fuel tile.
    if (body.action === 'homeCount') { const hu = authenticate_(body.token); const o = { ok: true, data: { waiting: hu.roleKey === 'driver' ? 0 : waitingTrucks_() } }; if (hu.session) o.session = hu.session; return json_(o); }
    const user = authenticate_(body.token);
    const out = { ok: true, data: route_(body.action, p, user) };
    if (user.session) out.session = user.session;
    return json_(out);
  } catch (err) {
    const msg = String(err && err.message || err);
    if (!/^[A-Z_]+:/.test(msg)) console.error(body.action + ' failed: ' + (err && err.stack || msg));
    return json_({ ok: false, error: /^[A-Z_]+:/.test(msg) ? msg : 'SERVER: ' + msg });
  }
}

function route_(action, p, user) {
  switch (action) {
    case 'boot': return boot_(user);
    case 'ops': return ops_(p, user);
    case 'trip': return tripDetail_(p.tripId, user);
    case 'record': return record_(p, user);
    case 'attach': return attach_(p, user);
    case 'dn': return dnDetail_(p.dn, p.lite);
    case 'search': return search_(p);
    case 'history': return history_(p);
    case 'deleteEntry': need_(user, 'supervisor'); return deleteEntry_(p, user);
    case 'undoEnd': return undoEnd_(p, user);
    case 'undoStep': return undoStep_(p, user);
    case 'waitStart': return waitStart_(p, user);
    case 'waitReport': return waitReport_(p, user);
    case 'qrTruck': return qrTruck_(p, user);
    case 'qrGate': return qrGate_(p, user);
    case 'kpcInfo': return kpcInfo_(p, user);
    case 'kpcSave': return kpcSave_(p, user);
    case 'kpcDelete': return kpcDelete_(p, user);
    case 'kpcReport': return kpcReport_(p, user);
    case 'waitEnd': return waitEnd_(p, user);
    case 'waitQr': need_(user, 'supervisor'); return waitQr_();
    case 'staleList': need_(user, 'admin'); return staleTrips_();
    case 'staleClose': need_(user, 'admin'); return staleClose_(p, user);
    case 'correct': fail_('DENIED', 'Changing a recorded time is turned off.', 'មិនអនុញ្ញាតឲ្យកែម៉ោងដែលបានកត់ត្រាទេ។');   // Kim, 12 Oct 2026
    case 'users': need_(user, 'admin'); return usersList_();
    case 'setUser': need_(user, 'admin'); return setUser_(p, user);
    case 'quality': need_(user, 'supervisor'); return quality_();
    case 'siteRate': return siteRate_(p, String(p.tripId || ''), user.email);
    case 'confirmDelay': return confirmDelay_(p, user);
    case 'complaints': return complaints_(p);
    case 'complaintAdd': return complaintAdd_(p, user);
    case 'complaintResolve': return complaintResolve_(p, user);
    case 'setSite': return setSite_(p, user);
    case 'kpi': return kpi_(p, user);
    case 'report': return report_(p, user);
    case 'gps': return userGps_(p, user);
    case 'gpsReport': return gpsReport_(p, user);
    case 'joinLinks': return joinLinks_(user);
    case 'whReject': return withLock_(() => whReject_(p, user));
    case 'qList': return queueList_(user);
    case 'qCall': return withLock_(() => queueCall_(p, user));
    default: fail_('BAD', 'Unknown action');
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(code, en, kh) { throw new Error(code + ': ' + en + (kh ? ' || ' + kh : '')); }
const prop_ = k => PropertiesService.getScriptProperties().getProperty(k) || '';
const TZ = 'Asia/Phnom_Penh';
const fmt_ = (d, f) => Utilities.formatDate(d, TZ, f);
const ymd_ = d => fmt_(d, 'yyyy-MM-dd');
function now_() { return new Date(); }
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
const MD_MAP_ = { 'Customer': 'Customer', 'Customer Sites': 'Customer Site' };
function mdOf_(name) { return MD_MAP_[name] ? mdTab_(MD_MAP_[name]) : null; }
function sheet_(name) {
  const sh = mdOf_(name) || ss_().getSheetByName(name);
  if (!sh) fail_('SETUP', 'The sheet tab "' + name + '" is missing. Run setup() in Apps Script.');
  return sh;
}
const timeOf_ = v => (v instanceof Date ? v.getTime() : (v ? new Date(v).getTime() || 0 : 0));
const text_ = v => (v == null ? '' : v instanceof Date ? fmt_(v, 'yyyy-MM-dd HH:mm') : String(v).trim());

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(28000)) fail_('BUSY', 'Many people are saving at once. Please tap Save again.', 'មានអ្នកកំពុងរក្សាទុកច្រើនពេកក្នុងពេលតែមួយ។ សូមចុចរក្សាទុកម្តងទៀត។');
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- setup (run once from the editor)
/** Adds the Trips and Audit Log tabs and the secrets. Safe to run again: nothing existing is changed. */
function setup() {
  const ss = ss_();
  if (!ss.getSheetByName(SH.TRIPS)) {
    const sh = ss.insertSheet(SH.TRIPS);
    sh.getRange(1, 1, 1, TRIP_COLS.length).setValues([TRIP_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('B:B').setNumberFormat('yyyy-mm-dd');
    sh.getRange('F:G').setNumberFormat('yyyy-mm-dd hh:mm:ss');
  }
  if (!ss.getSheetByName(SH.AUDIT)) {
    const sh = ss.insertSheet(SH.AUDIT);
    sh.getRange(1, 1, 1, AUDIT_COLS.length).setValues([AUDIT_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('LINK_SECRET')) props.setProperty('LINK_SECRET', Utilities.getUuid() + Utilities.getUuid());
  if (!props.getProperty('PHOTO_FOLDER_ID')) props.setProperty('PHOTO_FOLDER_ID', DriveApp.createFolder('Delivery App Photos').getId());
  const notes = setupExtras_();
  const missing = Object.keys(LOG_COLS).filter(k => logCols_()[k] == null).map(k => LOG_COLS[k]);
  if (missing.length) notes.push('Time Log is missing these headers: ' + missing.join(', '));
  if (!prop_('GOOGLE_CLIENT_ID')) notes.push('Add GOOGLE_CLIENT_ID in Script properties.');
  if (!prop_('SESSION_SECRET')) notes.push('Copy SESSION_SECRET from the Fuel app script into Script properties.');
  const msg = notes.length ? notes.join('\n') : 'Setup OK.';
  console.log(msg);
  return msg;
}

// ---------------------------------------------------------------- sign-in (same sessions as the other iSteel apps)
const SESSION_DAYS = 30, SESSION_RENEW_DAYS = 15;
const b64url_ = data => Utilities.base64EncodeWebSafe(data).replace(/=+$/, '');
const b64urlText_ = s => Utilities.newBlob(Utilities.base64DecodeWebSafe(s + '==='.slice((s.length + 3) % 4))).getDataAsString();
const SESSION_HEAD = () => b64url_(JSON.stringify({ alg: 'HS256', typ: 'STEEL' }));
const sessionSig_ = t => b64url_(Utilities.computeHmacSha256Signature(t, prop_('SESSION_SECRET')));

function makeSession_(email) {
  if (!prop_('SESSION_SECRET')) return null;
  const now = Math.floor(Date.now() / 1000);
  const body = b64url_(Utilities.newBlob(JSON.stringify({ email: email, iat: now, exp: now + SESSION_DAYS * 86400 })).getBytes());
  return SESSION_HEAD() + '.' + body + '.' + sessionSig_(SESSION_HEAD() + '.' + body);
}
function readSession_(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_HEAD() || !prop_('SESSION_SECRET')) return null;
  if (sessionSig_(parts[0] + '.' + parts[1]) !== parts[2]) fail_('AUTH', 'Sign-in expired. Please sign in again.', 'ការចូលបានផុតកំណត់។ សូមចូលម្តងទៀត។');
  const b = JSON.parse(b64urlText_(parts[1]));
  if (!(b.exp * 1000 > Date.now())) fail_('AUTH', 'Sign-in expired. Please sign in again.', 'ការចូលបានផុតកំណត់។ សូមចូលម្តងទៀត។');
  return { email: String(b.email).toLowerCase(), exp: b.exp };
}
function verifyGoogle_(token) {
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + b64url_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  const hit = cache.get(key);
  if (hit) return hit;
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) fail_('AUTH', 'Sign-in expired. Please sign in again.', 'ការចូលបានផុតកំណត់។ សូមចូលម្តងទៀត។');
  const info = JSON.parse(res.getContentText());
  if (!prop_('GOOGLE_CLIENT_ID') || info.aud !== prop_('GOOGLE_CLIENT_ID')) fail_('AUTH', 'Sign-in is not set up for this app.', 'ការចូលមិនទាន់រៀបចំសម្រាប់កម្មវិធីនេះ។');
  if (String(info.email_verified) !== 'true') fail_('AUTH', 'Google email is not verified.');
  const email = String(info.email).toLowerCase();
  const left = Number(info.exp) - Math.floor(Date.now() / 1000);
  if (left > 60) cache.put(key, email, Math.min(left - 30, 3000));
  return email;
}

function authenticate_(token, open) {
  if (!token) fail_('AUTH', 'Please sign in.', 'សូមចូលគណនី។');
  let email, session = null;
  const own = readSession_(token);
  if (own) {
    email = own.email;
    if (own.exp - Math.floor(Date.now() / 1000) < SESSION_RENEW_DAYS * 86400) session = makeSession_(email);
  } else {
    email = verifyGoogle_(token);
    session = makeSession_(email);
  }
  const u = usersCached_().find(x => x.email === email && (open ? x.active : x.ok));
  if (!u) fail_('NOACCESS', email + ' has no Delivery access. Ask the admin to tick ដឹកជញ្ជូន in Users.', email + ' មិនទាន់មានសិទ្ធិ ដឹកជញ្ជូន ទេ។ សូមស្នើអ្នកគ្រប់គ្រងធីក ដឹកជញ្ជូន ក្នុង Users។');
  return { email: email, name: u.name, role: u.role, roleKey: roleKey(u.role), emp: u.emp || '', session: session };
}
function need_(user, level) {
  const ok = level === 'admin' ? user.roleKey === 'admin' : (user.roleKey === 'admin' || user.roleKey === 'supervisor');
  if (!ok) fail_('DENIED', 'Only ' + (level === 'admin' ? 'Admin' : 'Supervisor or Admin') + ' can do this.', 'មានតែ ' + (level === 'admin' ? 'Admin' : 'Supervisor ឬ Admin') + ' ទេដែលអាចធ្វើបាន។');
}

// ---------------------------------------------------------------- master data
function table_(name) {
  const sh = mdOf_(name) || ss_().getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return { head: [], rows: [] };
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  return { head: v[0].map(h => String(h).trim()), rows: v.slice(1) };
}
const col_ = (head, name) => head.indexOf(name);

/**
 * One user list for every app (Kim, 17 Oct 2026): the "Users" tab of the Fuel Refill sheet, whose id is the
 * Script Property USERS_SHEET_ID. A user may open Delivery when Active = Yes and the ដឹកជញ្ជូន box is ticked.
 * One Role column for every app (Kim, 30 Oct 2026): admin, supervisor, reviewer, logistics, warehouse, security,
 * driver or user. It sets what they can record (reviewer counts as Supervisor; user records nothing). The old
 * "Delivery Role" column is still read for a plain user until mergeDeliveryRoles() (Code.gs) removes it.
 * Until USERS_SHEET_ID is set, User Manager is used.
 */
const FUEL_USERS_TAB = 'Users', DELIVERY_ROLE_COL = 'Delivery Role', TRANSPORT_COL = 'ដឹកជញ្ជូន';
function usersSheet_() {
  const id = prop_('USERS_SHEET_ID');
  if (!id) return null;
  const sh = SpreadsheetApp.openById(id).getSheetByName(FUEL_USERS_TAB);
  if (!sh) throw new Error('The Fuel Refill sheet has no "' + FUEL_USERS_TAB + '" tab (USERS_SHEET_ID).');
  return sh;
}
function tableOf_(sh) {
  if (!sh || sh.getLastRow() < 1) return { head: [], rows: [] };
  const v = sh.getRange(1, 1, sh.getLastRow(), Math.max(1, sh.getLastColumn())).getValues();
  return { head: v[0].map(h => String(h).trim()), rows: v.slice(1) };
}
const yes_ = v => v === true || /^(yes|true|y|1)$/i.test(String(v).trim());
const JOB_OF = { admin: 'Admin', supervisor: 'Supervisor', reviewer: 'Supervisor', logistics: 'Logistics', warehouse: 'Warehouse', security: 'Security', driver: 'Driver', 'team leader': 'Warehouse', executive: 'Supervisor' };   // Team Leader = Delivery loading steps (Kim, 15 Dec 2026)
const jobOf_ = role => JOB_OF[String(role || '').trim().toLowerCase()] || '';

/** People from the master "Employee List" tab (one row per employee, Gmails / pseudo-emails comma separated), or null. */
function masterUsers_() {
  const sh = mdTab_('Employee List');
  if (!sh) return null;
  const t = tableOf_(sh);
  const c = name => t.head.indexOf(name);
  const e = c('Email'), r = c('Role'), a = c('Active'), tr = c(TRANSPORT_COL);
  if (e < 0 || r < 0) return null;
  const kh = c('Khmer Name'), fn = c('Full Name'), an = c('App Name'), ph = c('Phone'), ei = c('Employee ID');
  const out = [];
  t.rows.forEach(x => {
    const name = text_(x[an < 0 ? -1 : an]) || text_(x[kh < 0 ? -1 : kh]) || text_(x[fn < 0 ? -1 : fn]);
    const fuelAdmin = /admin/i.test(text_(x[r]));
    const role = jobOf_(x[r]);
    String(x[e] == null ? '' : x[e]).split(/[,;\s]+/).map(v => v.trim().toLowerCase()).filter(Boolean).forEach(email => {
      out.push({ email: email, name: name, role: role, emp: ei < 0 ? '' : text_(x[ei]).replace(/\.0+$/, ''), phone: ph < 0 ? '' : text_(x[ph]).replace(/\.0+$/, ''),
        ok: (a < 0 || yes_(x[a])) && (tr < 0 || yes_(x[tr]) || fuelAdmin), active: a < 0 || yes_(x[a]) });
    });
  });
  return out;
}

/** Everyone in the user list (with or without Delivery access), for sign-in and the Users screen. */
function users_() {
  // Kim (8 Dec 2026): one master file. Roles and access are read straight from the master Employee List, so a change
  // shows at once and no longer waits for the copy into the Fuel "Users" tab. The Fuel tab stays as the fallback.
  const m = masterUsers_();
  if (m) return m;
  const fuel = usersSheet_();
  if (!fuel) {
    const t = table_(SH.USERS);
    const e = col_(t.head, 'EMAIL'), n = col_(t.head, 'NAME'), r = col_(t.head, 'ROLE');
    return t.rows.filter(x => x[e]).map(x => ({ email: String(x[e]).trim().toLowerCase(), name: text_(x[n]), role: text_(x[r]), ok: true, active: true }));
  }
  const t = tableOf_(fuel);
  const c = name => t.head.indexOf(name);
  const e = c('Email'), n = c('Name'), fr = c('Role'), a = c('Active'), tr = c(TRANSPORT_COL), dr = c(DELIVERY_ROLE_COL), ph = c('Phone');
  return t.rows.filter(x => x[e]).map(x => {
    const fuelAdmin = /admin/i.test(text_(x[fr]));
    const role = jobOf_(x[fr]) || (dr >= 0 ? text_(x[dr]) : '');
    return { email: String(x[e]).trim().toLowerCase(), name: text_(x[n]), role: role, phone: ph < 0 ? '' : text_(x[ph]).replace(/\.0+$/, ''),
      ok: (a < 0 || yes_(x[a])) && (tr < 0 || yes_(x[tr]) || fuelAdmin), active: a < 0 || yes_(x[a]) };   // Kim, 6 Dec 2026: the ដឹកជញ្ជូន tick is enough; no Delivery role = view only
  });
}

/** Sign-in check on every call: the user list kept 60 s in the cache (saving is faster; a role change shows within a minute). */
function usersCached_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('users_v3');
  if (hit) return JSON.parse(hit);
  const u = users_();
  try { cache.put('users_v3', JSON.stringify(u), 60); } catch (e) { /* too big: read each time */ }
  return u;
}

/** Allowed recorders per event code, from Type Record (kept 5 minutes in the cache). */
function allowed_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('allowed_v1');
  if (hit) return JSON.parse(hit);
  const t = table_(SH.TYPES);
  const out = {};
  t.rows.forEach(r => { const c = eventCode(r[0]); if (c) out[c] = text_(r[3]); });
  cache.put('allowed_v1', JSON.stringify(out), 300);
  return out;
}

function master_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('master_v4');
  if (hit) return JSON.parse(hit);
  const ft = fuelTrucks_();
  let isiPlates, drivers;
  if (ft) ({ plates: isiPlates, drivers } = ft);
  else {   // USERS_SHEET_ID not set yet: the old Plate Number / Driver List tabs of this sheet
    const plates = table_(SH.PLATES);
    const pPlate = 2, pType = 3;   // ផ្លាកលេខឡាន, ប្រភេទឡាន (no header name is stable enough: matched by position, checked below)
    isiPlates = plates.rows.filter(r => r[pPlate]).map(r => ({ plate: normPlate(r[pPlate]), type: text_(r[pType]) }));
    const drv = table_(SH.DRIVERS);
    const dName = col_(drv.head, 'ឈ្មោះតៃកុង'), dPlate = col_(drv.head, 'CODE'), dCo = col_(drv.head, 'ក្រុមហ៊ុន');
    drivers = drv.rows.filter(r => r[dName]).map(r => ({ name: text_(r[dName]), plate: normPlate(r[dPlate]), co: text_(r[dCo]) }));
  }
  const cu = table_(SH.CUST);
  const cId = col_(cu.head, 'Customer ID'), cName = col_(cu.head, 'Customer Name');
  const customers = cu.rows.filter(r => r[cId]).map(r => ({ id: text_(r[cId]), name: text_(r[cName]) }));
  // Kim (23 Nov 2026): one warehouse list, the "Warehouse List" tab of SSK-INBOUND-DATA (Warehouse Code | Entrace Code |
  // Warehouse Description). The loading area is the entrance code (A1, I1 …), or the warehouse code when it has none.
  let warehouses = [], whNames = {}, whEntr = [];
  try {
    const ib = inboundWarehouses_();
    warehouses = ib.codes; whNames = ib.names; whEntr = ib.entr;
  } catch (e) { console.warn('Inbound Warehouse List not read: ' + e); }
  if (!warehouses.length) {
    const wh = table_(SH.WH);   // fallback: WH_CODE only; the PASSWORD column is never read out
    const whc = col_(wh.head, 'WH_CODE');
    warehouses = Array.from(new Set(wh.rows.map(r => text_(r[whc])).filter(Boolean)));
  }
  const m = { plates: isiPlates, drivers: drivers, customers: customers, warehouses: warehouses, whNames: whNames, whEntr: whEntr };
  try { cache.put('master_v4', JSON.stringify(m), 600); } catch (e) { /* over 100 KB: just not cached */ }
  return m;
}

/**
 * ISI trucks and drivers from one list (Kim, 17 Oct 2026): the "Driver & Truck" tab of the Fuel Refill sheet
 * (USERS_SHEET_ID), the same list the Fuel app uses. Each row is a driver (ឈ្មោះតៃកុង) with the truck plate in CODE;
 * every plate there counts as an ISI truck unless its company (ក្រុមហ៊ុន) is filled with a non-ISI name.
 * That tab has no truck-type column, so the plate's driver is shown under it instead.
 */
const INBOUND_SHEET_DEFAULT = '1dpT1fKej2LAqu8TCjDGjnutbK0AKc49j0NLig6JGXBM';   // SSK-INBOUND-DATA (INBOUND_SHEET_ID property overrides)
function inboundWarehouses_() {
  const sh = mdTab_('Warehouse') || SpreadsheetApp.openById(prop_('INBOUND_SHEET_ID') || INBOUND_SHEET_DEFAULT).getSheetByName('Warehouse List');
  if (!sh) throw new Error('SSK-INBOUND-DATA has no "Warehouse List" tab.');
  let t = tableOf_(sh);
  // Kim added a group-label row above the headers (6 Dec): the header row is the first one that has "WH Group".
  const all = sh.getLastRow() < 1 ? [] : sh.getRange(1, 1, Math.min(sh.getLastRow(), 3000), Math.max(1, sh.getLastColumn())).getValues();
  const hr = all.findIndex(r => r.some(c => /^(warehouse\s*code|wh\s*group)$/i.test(String(c).trim())));
  if (hr > 0) t = { head: all[hr].map(h => String(h).trim()), rows: all.slice(hr + 1) };
  const find = re => t.head.findIndex(h => re.test(h));
  const iW = find(/^(warehouse\s*code|wh\s*group)$/i), iE = find(/^entr/i), iD = find(/description/i);
  if (iW < 0) throw new Error('"Warehouse" needs a "WH Group" (or "Warehouse Code") header.');
  const codes = [], names = {}, entr = [];
  t.rows.forEach(r => {
    const w = text_(r[iW]), e = iE < 0 ? '' : text_(r[iE]), code = e || w;
    if (!code || names[code] != null) return;
    codes.push(code);
    if (e) entr.push(e);   // column B only (Kim 6 Dec): the loading-queue dropdown
    names[code] = [e ? w : '', iD < 0 ? '' : text_(r[iD])].filter(Boolean).join(' · ');
  });
  return { codes: codes, names: names, entr: entr };
}

const FUEL_TRUCKS_TAB = 'Driver & Truck';
function fuelTrucks_() {
  const id = prop_('USERS_SHEET_ID');
  if (!id) return null;
  const sh = SpreadsheetApp.openById(id).getSheetByName(FUEL_TRUCKS_TAB);
  if (!sh) { console.warn('The Fuel Refill sheet has no "' + FUEL_TRUCKS_TAB + '" tab: using Plate Number / Driver List.'); return null; }
  const t = tableOf_(sh);
  const iName = t.head.indexOf('ឈ្មោះតៃកុង'), iPlate = t.head.indexOf('CODE'), iCo = t.head.indexOf('ក្រុមហ៊ុន');
  if (iName < 0 || iPlate < 0) throw new Error('"' + FUEL_TRUCKS_TAB + '" needs the headers ឈ្មោះតៃកុង and CODE.');
  const drivers = t.rows.filter(r => text_(r[iName])).map(r => ({ name: text_(r[iName]), plate: normPlate(r[iPlate]), co: iCo < 0 ? '' : text_(r[iCo]) }));
  const by = {}, order = [];
  t.rows.forEach(r => {
    const plate = normPlate(r[iPlate]), co = iCo < 0 ? '' : text_(r[iCo]);
    if (!plate || plate === '0' || (co && !/isi/i.test(co))) return;
    if (!by[plate]) { by[plate] = []; order.push(plate); }
    if (text_(r[iName])) by[plate].push(text_(r[iName]));
  });
  // Trucks are kept once in the "Truck" tab (Kim, 8 Nov 2026): its ISI plates count too, with their Truck Type.
  const types = {};
  const tk = mdTab_('Truck') || SpreadsheetApp.openById(id).getSheetByName('Truck');
  if (tk) {
    const tt = tableOf_(tk), jP = tt.head.indexOf('CODE'), jC = tt.head.indexOf('ក្រុមហ៊ុន'), jT = tt.head.indexOf('Truck Type');
    if (jP >= 0) tt.rows.forEach(r => {
      const plate = normPlate(r[jP]), co = jC < 0 ? '' : text_(r[jC]);
      if (!plate || plate === '0' || (co && !/isi/i.test(co))) return;
      if (!by[plate]) { by[plate] = []; order.push(plate); }
      if (jT >= 0 && text_(r[jT])) types[plate] = text_(r[jT]);
    });
  }
  return { plates: order.map(p => ({ plate: p, type: types[p] || by[p].join(', ') })), drivers: drivers };
}

/** Delivery Plan rows by DN: plate, driver, round, customer, SO, weight. */
function plan_() {
  const t = table_(SH.PLAN);
  const c = n => col_(t.head, n);
  const iDate = c('DELIVERY DATE'), iPlate = c('PLATE NUMBER'), iDrv = c('DRIVER'), iRound = c('TRIP INDEX'), iCid = c('CUSTOMER ID'),
    iCname = c('CUSTOMER NAME'), iSo = c('SO NUMBER'), iDn = c('DN NUMBER'), iFleet = c('TRUCK FLEET'), iKg = c('G. WEIGHT KG'), iSched = c('SCHEDULE');
  const out = {};
  t.rows.forEach(r => {
    const dn = normDn(r[iDn]);
    if (!dn) return;
    out[dn] = {
      dn: dn, date: r[iDate] instanceof Date ? ymd_(r[iDate]) : text_(r[iDate]), plate: normPlate(r[iPlate]), driver: text_(r[iDrv]),
      round: text_(r[iRound]), custId: text_(r[iCid]).replace(/\.0+$/, ''), custName: text_(r[iCname]), so: text_(r[iSo]).replace(/\.0+$/, ''),
      fleet: text_(r[iFleet]), kg: Number(r[iKg]) || 0, sched: text_(r[iSched]),
    };
  });
  return out;
}

function boot_(user) {
  const allowed = allowed_();
  const m = master_();
  const plan = plan_();
  const today = ymd_(now_());
  const from = ymd_(new Date(Date.now() - 30 * 86400000));
  const planList = Object.keys(plan).map(k => plan[k]).filter(p => !p.date || p.date >= from);
  const set = settings_(), co = companies_();
  const plateCo = {};
  Object.keys(co).forEach(k => { if (co[k] !== 'ISI') plateCo[k] = co[k]; });
  return {
    user: { email: user.email, name: user.name, role: user.role, roleKey: user.roleKey, test: isTester_(user) },
    events: EVENTS.map(e => ({ code: e.code, key: e.key, kh: e.kh, en: e.en, scope: e.scope, allowed: allowed[e.code] || '', can: canRecord(user.role, allowed[e.code], e.code) })),
    flow: FLOW,
    canCorrect: user.roleKey === 'admin' || user.roleKey === 'supervisor',
    isAdmin: user.roleKey === 'admin',
    waitReasons: waitReasonsFor_(user),
    plates: m.plates, drivers: m.drivers, customers: m.customers, warehouses: m.warehouses, whNames: m.whNames || {}, whEntr: m.whEntr || [], plan: planList,
    stages: STAGES, dnStatuses: DN_STATUS, legs: LEG, today: today, serverNow: Date.now(),
    settings: { warnMin: set.INSIDE_WARN_MIN, lateMin: set.INSIDE_LATE_MIN, farKm: set.FAR_KM },
    companies: companyNames_(co), plateCo: plateCo, trucks: trucks_(), complaintTypes: COMPLAINT_TYPES,
    canKpi: ['admin', 'supervisor', 'logistics'].indexOf(user.roleKey) >= 0,
  };
}

// ---------------------------------------------------------------- Time Log reading
let logColsCache_ = null;
function logCols_() {
  if (logColsCache_) return logColsCache_;
  const sh = sheet_(SH.LOG);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const map = { width: head.length };
  Object.keys(LOG_COLS).forEach(k => { const i = head.indexOf(LOG_COLS[k]); if (i >= 0) map[k] = i; });
  logColsCache_ = map;
  return map;
}

/** One Time Log row as the app sees it. rowNo = sheet row number (for corrections). */
function parseRow_(v, rowNo, C) {
  const t = timeOf_(v[C.time]);
  return {
    row: rowNo, key: text_(v[C.key]), code: eventCode(v[C.event]), eventText: text_(v[C.event]), recorder: text_(v[C.recorder]),
    trip: text_(v[C.trip]) || text_(v[C.key]), plate: normPlate(v[C.plate]), driver: text_(v[C.driver]), round: text_(v[C.round]),
    wh: text_(v[C.wh]), so: text_(v[C.so]).replace(/\.0+$/, ''), dn: normDn(v[C.dn]), cust: text_(v[C.cust]), websling: text_(v[C.websling]),
    kg: Number(v[C.kg]) || 0, remark: text_(v[C.remark]), user: text_(v[C.user]), time: t, latlong: text_(v[C.latlong]),
    mode: text_(v[C.mode]), truckPhoto: text_(v[C.truckPhoto]), billPhoto: text_(v[C.billPhoto]), goodsPhoto: text_(v[C.goodsPhoto]), seq: rowNo,
  };
}

/** The newest n rows of Time Log, parsed. */
function tailRows_(n) {
  const sh = sheet_(SH.LOG), C = logCols_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const first = Math.max(2, last - n + 1);
  const vals = sh.getRange(first, 1, last - first + 1, C.width).getValues();
  return vals.map((v, i) => parseRow_(v, first + i, C)).filter(r => r.code || r.key);
}

/** All rows whose column `field` equals one of `values` (reads that one column, then only the matching rows). */
function rowsWhere_(field, values) {
  const sh = sheet_(SH.LOG), C = logCols_();
  const last = sh.getLastRow();
  if (last < 2 || C[field] == null) return [];
  const want = {};
  values.forEach(v => { want[field === 'dn' ? normDn(v) : String(v)] = 1; });
  const colVals = sh.getRange(2, C[field] + 1, last - 1, 1).getValues();
  const hits = [];
  colVals.forEach((v, i) => { const k = field === 'dn' ? normDn(v[0]) : text_(v[0]); if (want[k]) hits.push(i + 2); });
  if (!hits.length) return [];
  // Read the matching rows in runs, so 50 rows of one trip cost one or two reads.
  const out = [];
  let i = 0;
  while (i < hits.length) {
    let j = i;
    while (j + 1 < hits.length && hits[j + 1] - hits[j] < 40) j++;
    const from = hits[i], to = hits[j];
    const vals = sh.getRange(from, 1, to - from + 1, C.width).getValues();
    const set = {};
    hits.slice(i, j + 1).forEach(h => { set[h] = 1; });
    vals.forEach((v, k) => { if (set[from + k]) out.push(parseRow_(v, from + k, C)); });
    i = j + 1;
  }
  return out;
}

// Old trips used Key No. as the trip key and left Master Trip ID equal to it, so grouping by `trip` covers both.
function groupTrips_(rows) {
  const g = {};
  rows.forEach(r => { if (r.trip) (g[r.trip] || (g[r.trip] = [])).push(r); });
  return g;
}

/** Trucks inside (Gate In, no Gate Out, not completed/canceled, within OPEN_DAYS); kept a minute for the home menu. */
function waitingTrucks_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('home_waiting');
  if (hit !== null) return Number(hit) || 0;
  const idx = tripsSheetIndex_();
  const done = { [STAGES.completed.kh]: 1, [STAGES.canceled.kh]: 1 };
  const n = Object.keys(idx).filter(id => { const x = idx[id]; return x.gateIn && !x.gateOut && !done[x.status] && Date.now() - x.gateIn < OPEN_DAYS * 86400000; }).length;
  cache.put('home_waiting', String(n), 60);
  return n;
}

function tripsSheetIndex_() {
  const t = table_(SH.TRIPS);
  const idx = {};
  t.rows.forEach((r, i) => { if (r[0]) idx[text_(r[0])] = { row: i + 2, date: r[1] instanceof Date ? ymd_(r[1]) : text_(r[1]), plate: normPlate(r[2]), driver: text_(r[3]), round: text_(r[4]), gateIn: timeOf_(r[5]), gateOut: timeOf_(r[6]), status: text_(r[7]) }; });
  return idx;
}

/** DNs fully delivered, from DN info: open legs of these DNs on other trips show "Delivered on another trip". */
function doneSet_(info) {
  const out = {};
  Object.keys(info).forEach(dn => { if (info[dn].status === 'delivered') out[dn] = true; });
  return out;
}

/**
 * Truck plate cells are set to Plain text before writing (17 Oct 2026): otherwise Google Sheets reads plates
 * like 3E-2588 as a number (3 × 10^-2588) and saves 0. Only the plate columns change format.
 */
function plateText_(sh, row, nRows, cols) {
  cols.filter(c => c != null && c >= 0).forEach(c => sh.getRange(row, c + 1, nRows, 1).setNumberFormat('@'));
}

/**
 * Run once from the editor (17 Oct 2026): lists the Time Log and Trips rows whose truck plate was saved as 0
 * (plates like 3E-2588 before plateText_), with the plate the driver's own truck suggests. Read-only: it changes
 * nothing except writing the list to a "Plate check" tab, so the rows can be checked before any correction.
 */
function findZeroPlates() {
  const C = logCols_(), log = sheet_(SH.LOG), trips = sheet_(SH.TRIPS);
  const byDriver = {};
  master_().drivers.forEach(d => { if (d.plate && d.plate !== '0') byDriver[d.name] = d.plate; });
  const zero = v => v === 0 || String(v).trim() === '0';
  const out = [];
  const lv = log.getLastRow() >= 2 ? log.getRange(2, 1, log.getLastRow() - 1, C.width).getValues() : [];
  lv.forEach((v, i) => {
    if (!zero(v[C.plate])) return;
    const r = parseRow_(v, i + 2, C);
    out.push([SH.LOG, i + 2, r.trip, r.time ? new Date(r.time) : '', r.driver, byDriver[r.driver] || '']);
  });
  const tv = trips.getLastRow() >= 2 ? trips.getRange(2, 1, trips.getLastRow() - 1, TRIP_COLS.length).getValues() : [];
  tv.forEach((v, i) => { if (zero(v[2])) out.push([SH.TRIPS, i + 2, text_(v[0]), v[5] || v[1] || '', text_(v[3]), byDriver[text_(v[3])] || '']); });
  const ss = ss_();
  const sh = ss.getSheetByName('Plate check') || ss.insertSheet('Plate check');
  sh.clear();
  sh.getRange(1, 1, 1, 6).setValues([['Sheet', 'Row', 'Trip ID', 'Time', 'Driver', "Driver's truck (suggested)"]]).setFontWeight('bold');
  if (out.length) { plateText_(sh, 2, out.length, [5]); sh.getRange(2, 1, out.length, 6).setValues(out); }
  const msg = 'Rows with plate 0: ' + out.length + ' (see the Plate check tab). Nothing was changed.';
  console.log(msg);
  return msg;
}

/**
 * Warehouse refuses to load a truck that was not weighed in at the scale (Kim, 28 Nov 2026). Saved in the tab
 * "Loading Rejected"; the Truck Scale report counts it under "who forgets the 1st weigh". A truck with an open trip
 * (weighed in) is not refused.
 */
const REJECT_COLS = ['Time', 'Truck No.', 'Truck Company', "Driver's Name", 'Warehouse', 'User'];
function whReject_(p, user) {
  const plate = normPlate(p.plate);
  if (!/^[A-Z0-9ក-៿.-]{2,15}$/.test(plate)) fail_('BAD', 'Type the truck plate (example 3A-1234).', 'សូមវាយផ្លាកលេខឡាន (ឧ. 3A-1234)។');
  const idx = tripsSheetIndex_();
  const done = { [STAGES.completed.kh]: 1, [STAGES.canceled.kh]: 1 };
  const inside = Object.keys(idx).filter(id => idx[id].plate === plate && idx[id].gateIn && !idx[id].gateOut && !done[idx[id].status] && Date.now() - idx[id].gateIn < 3 * 86400000);
  if (inside.length) return { inside: true, tripId: inside[0] };
  const m = master_();
  const isi = m.plates.some(x => x.plate === plate);
  const drv = (m.drivers || []).find(d => normPlate(d.plate) === plate);
  let sh = ss_().getSheetByName('Loading Rejected');
  if (!sh) { sh = ss_().insertSheet('Loading Rejected'); sh.getRange(1, 1, 1, REJECT_COLS.length).setValues([REJECT_COLS]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff'); sh.setFrozenRows(1); }
  const row = [new Date(), plate, isi ? 'ISI' : String(p.company || '').slice(0, 80), drv ? drv.name : '', String(p.wh || '').slice(0, 40), user.name || user.email];
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  sh.getRange(sh.getLastRow(), 2).setNumberFormat('@').setValue(plate);
  return { saved: true, plate: plate, driver: row[3] };
}

/** Customer of a DN from Delivery Plan, for DNs that came only from the Scale (no customer typed). */
let PLAN_MEMO_ = null;
function planCust_(dn) {
  if (!PLAN_MEMO_) PLAN_MEMO_ = plan_();
  const pl = PLAN_MEMO_[dn] || {};
  const id = String(pl.custId || '').trim(), name = String(pl.custName || '').trim();
  return id && name ? id + '-' + name : name || id;
}

/** Summary of one trip for lists. */
function tripSummary_(id, rows, tripsIdx, done) {
  const st = tripState(rows, done);
  const first = rows.slice().sort((a, b) => a.time - b.time)[0] || {};
  const meta = tripsIdx[id] || {};
  const pick = f => rows.map(r => r[f]).filter(Boolean)[0] || '';
  return {
    id: id, date: meta.date || (st.gateIn ? ymd_(new Date(st.gateIn)) : first.time ? ymd_(new Date(first.time)) : ''),
    plate: meta.plate || pick('plate'), driver: meta.driver || pick('driver'), round: meta.round || pick('round'),
    gateIn: st.gateIn, gateOut: st.gateOut, stage: st.stage, closed: st.closed, lastTime: st.last ? st.last.time : 0,
    lastCode: st.last ? st.last.code : 0, progress: st.lastProgress, lastLoad: st.lastLoad || 0, wh: st.wh || '',
    dns: st.dnList.map(d => ({ dn: d.dn, cust: d.cust || planCust_(d.dn), leg: d.leg, kg: d.kg, loadKg: d.loadKg || 0 })),
    legacy: !tripsIdx[id],
  };
}

// ---------------------------------------------------------------- Operations
function ops_(p, user) {
  try { const c = CacheService.getScriptCache(); if (!c.get('scale_sync')) { c.put('scale_sync', '1', 90); scaleSync_(); } } catch (e) { console.error('Scale sync: ' + e); }
  const rows = tailRows_(OPS_ROWS);
  const groups = groupTrips_(rows);
  const idx = tripsSheetIndex_();
  const today = ymd_(now_());
  const openFrom = Date.now() - OPEN_DAYS * 86400000;
  const dnSeen = {};
  rows.forEach(r => { if (r.dn) dnSeen[r.dn] = 1; });
  const info = dnsInfo_(Object.keys(dnSeen), rows, plan_());
  const done = doneSet_(info);
  const trips = [];
  Object.keys(groups).forEach(id => {
    const s = tripSummary_(id, groups[id], idx, done);
    const isToday = s.date === today;
    // Old AppSheet trips without any DN never reach "Completed"; they show only on their own day.
    const untracked = s.legacy && !s.dns.length;
    if (isToday || (!s.closed && !untracked && s.lastTime >= openFrom)) trips.push(s);
  });
  trips.sort((a, b) => (b.gateIn || b.lastTime) - (a.gateIn || a.lastTime));
  const dnCounts = { delivered: 0, partial: 0, in_progress: 0, failed: 0, canceled: 0 };
  Object.keys(info).forEach(dn => {
    const i = info[dn];
    const touchedToday = i.legs.some(l => ymd_(new Date(l.time)) === today);
    if (touchedToday && dnCounts[i.status] != null) dnCounts[i.status]++;
  });
  return { trips: trips, dnToday: dnCounts, today: today, serverNow: Date.now(), waits: waitActive_() };
}

function tripDetail_(tripId, user) {
  tripId = String(tripId || '').trim();
  if (!tripId) fail_('BAD', 'Trip ID is missing.');
  const rows = rowsWhere_('trip', [tripId]);
  const legacyRows = rows.length ? [] : rowsWhere_('key', [tripId]);
  const all = rows.length ? rows : legacyRows;
  if (!all.length) fail_('NOTFOUND', 'Trip ' + tripId + ' was not found.', 'រកមិនឃើញជើងដឹក ' + tripId + '។');
  const idx = tripsSheetIndex_();
  const dns = Array.from(new Set(all.map(r => r.dn).filter(Boolean)));
  const plan = plan_();
  const others = dns.length ? rowsWhere_('dn', dns) : [];
  const dnInfo = dnsInfo_(dns, others, plan);
  const s = tripSummary_(tripId, all, idx, doneSet_(dnInfo));
  const out = Object.assign(s, {
    rows: all.sort((a, b) => a.time - b.time || a.row - b.row),
    dnInfo: dnInfo,
  });
  if (!s.closed && (user.roleKey === 'admin' || user.roleKey === 'supervisor' || user.roleKey === 'logistics' || user.roleKey === 'security')) {
    out.driverLink = driverLinkToken_(tripId);
  }
  out.far = farRows_(all);
  out.proof = proofFor_(tripId);
  out.rate = rateLinks_(tripId, all);
  out.track = trackLinks_(tripId, all);
  if (prop_('TRACK_BOT_TOKEN')) { out.tgJoin = {}; Object.keys(out.track).forEach(dn => { const id = (plan[dn] || {}).custId || custIdOf((all.find(r => r.dn === dn) || {}).cust); if (id) out.tgJoin[dn] = joinLink_(id); }); }
  out.company = companyOf_(s.plate);
  out.sites = dnSites_(s.dns, plan);
  out.complaints = complaintList_(xrows_(XT.COMPLAINTS).filter(r => text_(r['Trip ID']) === tripId)).length;
  return out;
}

/** Overall status of each DN over every trip, from the DN's Time Log rows. */
function dnsInfo_(dns, dnRows, plan) {
  const byDn = {};
  dnRows.forEach(r => { if (r.dn) (byDn[r.dn] || (byDn[r.dn] = [])).push(r); });
  const out = {};
  dns.forEach(dn => {
    const rs = byDn[dn] || [];
    const trips = groupTrips_(rs);
    const legs = Object.keys(trips).map(id => {
      const st = tripState(trips[id]);
      const d = st.dns[dn];
      return { tripId: id, leg: d.leg, kg: d.kg, final: d.final, time: d.time, plate: trips[id][0].plate, cust: d.cust };
    });
    const p = plan[dn] || null;
    const s = dnStatus(legs, p ? p.kg : 0);
    out[dn] = { dn: dn, plan: p, legs: legs, status: s.status, kg: s.kg, planKg: s.planKg, openTrips: s.openTrips };
  });
  return out;
}

function dnDetail_(dn, lite) {
  dn = normDn(dn);
  if (!dn) fail_('BAD', 'Type a DN number.', 'សូមវាយលេខ DN។');
  const plan = plan_();
  const rows = rowsWhere_('dn', [dn]);
  const info = dnsInfo_([dn], rows, plan)[dn];
  if (lite) return info;   // typing a DN at Start Loading / driver scan: plan, legs and open trips only (fast)
  info.rows = rows.sort((a, b) => a.time - b.time);
  info.complaints = complaints_({ dn: dn }).items;
  info.siteRatings = siteRatingsOf_(dn);
  info.custRatings = customerRatingsOf_(dn);
  info.rate = {};
  rows.filter(r => r.code === 9 && r.trip).forEach(r => { info.rate[r.trip] = rateToken_(dn, r.trip); });
  return info;
}

/**
 * DN / delivery search. Any of: q (DN, customer, trip, plate or driver text), from/to (yyyy-mm-dd), status.
 * Reads the whole Time Log once (only a few columns matter) and the Delivery Plan.
 */
function search_(p) {
  const q = String(p.q || '').trim().toLowerCase();
  const from = p.from || '', to = p.to || '';
  const sh = sheet_(SH.LOG), C = logCols_();
  const last = sh.getLastRow();
  const vals = last >= 2 ? sh.getRange(2, 1, last - 1, C.width).getValues() : [];
  const rows = vals.map((v, i) => parseRow_(v, i + 2, C)).filter(r => r.dn);
  const plan = plan_();
  const dns = {};
  rows.forEach(r => { dns[r.dn] = 1; });
  Object.keys(plan).forEach(dn => { dns[dn] = 1; });
  const info = dnsInfo_(Object.keys(dns), rows, plan);
  const rowsByDn = {};
  rows.forEach(r => { (rowsByDn[r.dn] || (rowsByDn[r.dn] = [])).push(r); });
  let list = Object.keys(info).map(dn => {
    const i = info[dn], rs = rowsByDn[dn] || [], pl = i.plan || {};
    const firstTime = rs.length ? Math.min.apply(null, rs.map(r => r.time)) : 0;
    const date = rs.length ? ymd_(new Date(firstTime)) : pl.date || '';
    const cust = pl.custName ? (pl.custId ? pl.custId + '-' : '') + pl.custName : (rs.map(r => r.cust).filter(Boolean)[0] || '');
    const hay = [dn, cust, pl.so || '', i.legs.map(l => l.tripId + ' ' + l.plate).join(' '), rs.map(r => r.driver).join(' '), pl.plate || '', pl.driver || ''].join(' ').toLowerCase();
    return { dn: dn, cust: cust, so: pl.so || rs.map(r => r.so).filter(Boolean)[0] || '', date: date, status: i.status, kg: i.kg, planKg: i.planKg, trips: i.legs.map(l => ({ id: l.tripId, plate: l.plate, leg: l.leg })), hay: hay };
  });
  if (q) list = list.filter(x => matchText(x.hay, q));
  if (from) list = list.filter(x => x.date >= from);
  if (to) list = list.filter(x => x.date <= to);
  if (p.status) list = list.filter(x => x.status === p.status);
  list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.dn.localeCompare(a.dn));
  const total = list.length;
  return { total: total, items: list.slice(0, 300).map(x => { delete x.hay; return x; }) };
}

/** Trips between two dates (by trip date), newest first; closed and open alike. */
function history_(p) {
  const today = ymd_(now_());
  const from = p.from || ymd_(new Date(Date.now() - 7 * 86400000)), to = p.to || today;
  const q = String(p.q || '').trim().toLowerCase();
  const sh = sheet_(SH.LOG), C = logCols_();
  const last = sh.getLastRow();
  const vals = last >= 2 ? sh.getRange(2, 1, last - 1, C.width).getValues() : [];
  const rows = vals.map((v, i) => parseRow_(v, i + 2, C)).filter(r => r.trip);
  const groups = groupTrips_(rows);
  const idx = tripsSheetIndex_();
  const dnSeen = {};
  rows.forEach(r => { if (r.dn) dnSeen[r.dn] = 1; });
  const done = doneSet_(dnsInfo_(Object.keys(dnSeen), rows.filter(r => r.dn), plan_()));
  let list = Object.keys(groups).map(id => tripSummary_(id, groups[id], idx, done)).filter(t => t.date >= from && t.date <= to);
  if (p.stage === 'closed') list = list.filter(t => t.closed);
  else if (p.stage) list = list.filter(t => t.stage === p.stage);
  if (q) list = list.filter(t => matchText([t.id, t.plate, t.driver, t.dns.map(d => d.dn + ' ' + d.cust).join(' ')].join(' '), q));
  list.sort((a, b) => (b.gateIn || b.lastTime) - (a.gateIn || a.lastTime));
  return { total: list.length, items: list.slice(0, 400), from: from, to: to };
}

// ---------------------------------------------------------------- Recording an event
/**
 * p = { ref, code, tripId, plate, driver, truckType, dns: [{dn, custId, custName, so, kg, final}], cust,
 *       wh, kg, websling, remark, latlong, photo (data URL), photoKind, takenAt, confirm: [codes] }
 * Gate In makes the Trip ID. Every event appends its own row(s); nothing earlier is overwritten.
 * Warnings (wrong order, DN not in plan, DN open on another trip …) come back as needConfirm until the user agrees.
 */
function record_(p, user) {
  const code = Number(p.code);
  const ev = EV[code];
  if (!ev) fail_('BAD', 'Unknown event.');
  const allowed = allowed_();
  if (!canRecord(user.role, allowed[code], code)) fail_('DENIED', 'Your role (' + (user.role || 'none') + ') cannot record ' + ev.en + '.', 'តួនាទីរបស់អ្នក (' + (user.role || 'គ្មាន') + ') មិនអាចកត់ត្រា ' + ev.kh + ' បានទេ។');
  // Kim (23 Nov 2026): the truck type comes from the trip's plate on the server, so every step of one truck shows the same recorder.
  const tripPlate = p.tripId ? ((tripsSheetIndex_()[String(p.tripId).trim()] || {}).plate || '') : normPlate(p.plate);
  const recorder = recorderLabel_(user, [allowed[code], DEFAULT_ALLOWED[code]].filter(Boolean).join('|'), tripTruckType_(tripPlate, p.dns, p.truckType));
  return saveEvent_(p, { email: user.email, recorder: recorder, approver: user.roleKey === 'admin' || user.roleKey === 'supervisor' });
}

/**
 * Gate In / Gate Out from the Truck Scale (Kim, 20 Nov 2026). p = { kind: 'in'|'out', plate, driver, company, ticket, kg, net, dns }.
 * in:  the 1st weigh of a Load ticket opens a trip, unless this truck already has a trip on site (sent twice = same trip).
 * out: the 2nd weigh closes Gate Out on this truck's trip that is still on site; nothing is written when there is none.
 */
function scaleGate_(p, user) {
  const kind = String(p.kind || ''), plate = normPlate(p.plate), ticket = String(p.ticket || '').slice(0, 30);
  if (!plate || (kind !== 'in' && kind !== 'out')) fail_('BAD', 'Truck and in/out are needed.');
  const idx = tripsSheetIndex_();
  const done = { [STAGES.completed.kh]: 1, [STAGES.canceled.kh]: 1 };
  // No day limit (Kim, 8 Dec 2026): the newest open trip of the plate is the truck on the scale, however old its Gate In.
  const onSite = Object.keys(idx).filter(id => idx[id].plate === plate && idx[id].gateIn && !idx[id].gateOut && !done[idx[id].status])
    .sort((a, b) => idx[b].gateIn - idx[a].gateIn);
  const allowed = allowed_();
  const who = c => ({ email: user.email, recorder: String(allowed[c] || '').split('|')[0].trim(), scale: true });
  const kgTxt = n => (Number(n) ? Number(n).toLocaleString('en-US') + ' kg' : '');
  if (kind === 'in') {
    const isi = master_().plates.some(x => x.plate === plate);   // ISI's own trucks take no queue number (Kim, 3 Dec 2026)
    if (onSite.length) return { tripId: onSite[0], existed: true, q: isi ? null : queueIssue_(plate, p.driver, ticket, onSite[0]) };
    const r = saveEvent_({ code: 1, plate: plate, driver: String(p.driver || '').slice(0, 80), company: String(p.company || '').slice(0, 80),
      truckType: isi ? 'isi' : 'rented', remark: '⚖️ ' + [ticket, kgTxt(p.kg)].filter(Boolean).join(' · '), confirm: ['OPEN_PREV_TRIP'], ref: ticket ? 'scale_in_' + ticket : '' }, who(1));
    return r.needConfirm ? { skipped: 'CONFIRM', warnings: r.needConfirm } : { tripId: r.tripId, round: r.round, q: isi ? null : queueIssue_(plate, p.driver, ticket, r.tripId) };
  }
  if (!onSite.length) return { skipped: 'NO_TRIP' };
  const dns = (p.dns || []).map(normDn).filter(Boolean).slice(0, 30);
  const r = saveEvent_({ code: 7, tripId: onSite[0], dns: dns.map(dn => ({ dn: dn })), remark: '⚖️ ' + [ticket, p.net ? 'Net ' + kgTxt(p.net) : '', dns.length ? 'DN ' + dns.join(', ') : ''].filter(Boolean).join(' · '),
    confirm: ['NO_DN', 'NO_GATE_IN'], ref: ticket ? 'scale_out_' + ticket : '' }, who(7));
  return r.needConfirm ? { skipped: 'CONFIRM', warnings: r.needConfirm } : { tripId: r.tripId };
}

/**
 * Truck Scale 2nd weigh (Kim, 22 Nov 2026): the DNs and actual kg the warehouse typed while loading, for the truck on site.
 * Ready only when the last warehouse has recorded End Loading; otherwise the weigher types them. A warehouse that loaded
 * one DN gives that DN its kg; several DNs at one warehouse share one total, so their kg is left for the weigher.
 */
function scaleTrip_(p) {
  const plate = normPlate(p.plate);
  if (!plate) fail_('BAD', 'Truck is needed.');
  const idx = tripsSheetIndex_();
  const done = { [STAGES.completed.kh]: 1, [STAGES.canceled.kh]: 1 };
  const onSite = Object.keys(idx).filter(id => idx[id].plate === plate && idx[id].gateIn && !idx[id].gateOut && !done[idx[id].status]
    && Date.now() - idx[id].gateIn < 3 * 86400000).sort((a, b) => idx[b].gateIn - idx[a].gateIn);
  if (!onSite.length) return { found: false };
  const tripId = onSite[0];
  const rows = rowsWhere_('trip', [tripId]).sort((a, b) => a.time - b.time || a.seq - b.seq);
  const st = tripState(rows);
  const k = driverLinkToken_(tripId);   // driver link QR on the weighing ticket (Kim, 24 Nov 2026)
  if (st.lastLoad !== 6) return { found: true, tripId: tripId, k: k, ready: false };
  const out = [], byDn = {};
  let batch = [], closed = false;
  rows.forEach(r => {
    if (r.code === 5 && r.dn) {
      if (closed) { batch = []; closed = false; }
      batch.push(r);
    }
    if (r.code === 6) {
      const dnsHere = Array.from(new Set(batch.map(x => x.dn)));
      const kg = Number(r.kg) || batch.reduce((a, x) => a + (Number(x.kg) || 0), 0);
      const split = {}, m = /\[kg ([^\]]+)\]/.exec(String(r.remark || ''));   // per-DN kg of this End Loading
      if (m) m[1].split(';').forEach(x => { const a = x.split('='); if (Number(a[1]) > 0) split[a[0]] = Number(a[1]); });
      dnsHere.forEach(dn => {
        const d = st.dns[dn];
        if (d && (d.leg === 'canceled' || d.leg === 'moved')) return;
        const part = split[dn] > 0 ? split[dn] : (dnsHere.length === 1 && kg > 0 ? kg : null);
        let o = byDn[dn];
        if (!o) { o = byDn[dn] = { dn: dn, kg: null, wh: r.wh || (batch[0] && batch[0].wh) || '', parts: [] }; out.push(o); }
        // a DN loaded at two warehouses adds up (Kim, 15 Dec 2026: one DN, several warehouses); parts = kg of each warehouse for the scale screen (Kim, 18 Dec 2026)
        if (part != null) { o.kg = (o.kg || 0) + part; o.parts.push({ wh: r.wh || (batch[0] && batch[0].wh) || '', kg: part }); }
      });
      closed = true;
    }
  });
  return { found: true, tripId: tripId, k: k, ready: true, dns: out };
}

/** The Time Log "អ្នកកត់ត្រា" value: the user's group from Type Record (Security → ១.សន្តិសុខ …). */
function recorderLabel_(user, allowedText, truckType) {
  const groups = String(allowedText || '').split('|').map(s => s.trim()).filter(Boolean);
  const k = user.roleKey;
  const want = { security: '១', logistics: '២', warehouse: '៣' }[k];
  if (want) return groups.find(g => g.charAt(0) === want) || '';
  // Truck steps (៤ ISI / ៥ rented / ៦ customer truck): the truck's own group, also when an Admin / Supervisor records.
  if (k === 'driver' || groups.some(g => /^[៤៥៦]/.test(g))) return truckLabel_(truckType, groups);
  return groups[0] || '';   // Supervisor / Admin: the event's usual recorder
}
/** isi = plate in the Truck master; customer = Delivery Plan fleet says អតិថិជន; else rented. */
function tripTruckType_(plate, dns, fallback) {
  plate = normPlate(plate);
  if (plate && master_().plates.some(x => x.plate === plate)) return 'isi';
  const plan = plan_();
  const fleet = (dns || []).map(d => (plan[normDn(d && d.dn)] || {}).fleet).filter(Boolean)[0] || '';
  if (/អតិថិជន/.test(fleet)) return 'customer';
  return plate ? 'rented' : (fallback || 'isi');
}
function truckLabel_(truckType, groups) {
  const want = { isi: '៤', rented: '៥', customer: '៦' }[truckType] || '៤';
  return (groups || []).find(g => g.charAt(0) === want) || { '៤': '៤.ឡាន ISI', '៥': '៥.ឡានជួល', '៦': '៦.ឡានអតិថិជន' }[want];
}

function saveEvent_(p, who) {
  const code = Number(p.code);
  const ev = EV[code];
  const ref = String(p.ref || '').slice(0, 80);
  const cache = CacheService.getScriptCache();
  if (ref) { const done = cache.get('ref_' + ref); if (done) return JSON.parse(done); }   // network retry: same answer, nothing written twice

  // End Loading with several DNs (Kim, 15 Dec 2026): a kg per DN. The total is their sum; the split is kept in the remark as "[kg dn=kg;dn=kg]".
  if (code === 6 && p.dnKg && typeof p.dnKg === 'object') {
    const parts = Object.keys(p.dnKg).map(k => [normDn(k), Number(p.dnKg[k]) || 0]).filter(x => x[0] && x[1] > 0);
    if (parts.length) {
      p.kg = parts.reduce((a, x) => a + x[1], 0);
      p.remark = (String(p.remark || '') + ' [kg ' + parts.map(x => x[0] + '=' + x[1]).join(';') + ']').trim();
    }
  }
  const plan = plan_();
  const confirm = {};
  (p.confirm || []).forEach(c => { confirm[c] = 1; });
  const dnsIn = (p.dns || []).map(d => Object.assign({}, d, { dn: normDn(d.dn) })).filter(d => d.dn);
  const seen = {};
  const dns = dnsIn.filter(d => (seen[d.dn] ? false : (seen[d.dn] = 1)));
  dns.forEach(d => { if (!/^[0-9A-Z-]{4,20}$/.test(d.dn)) fail_('BAD', 'DN "' + d.dn + '" does not look like a DN number.', 'DN "' + d.dn + '" មិនមែនជាលេខ DN ទេ។'); });

  return withLock_(() => {
    if (ref) { const done = cache.get('ref_' + ref); if (done) return JSON.parse(done); }
    const now = now_();
    const at = eventTime_(p.takenAt, now);
    const sh = sheet_(SH.LOG), C = logCols_();
    let tripId = String(p.tripId || '').trim();
    let tripRows = [], st = null, plate = normPlate(p.plate), driver = String(p.driver || '').trim(), round = '';
    const trips = sheet_(SH.TRIPS);
    const idx = tripsSheetIndex_();

    if (code === 1) {
      if (!plate) fail_('BAD', 'Type or choose the truck plate.', 'សូមវាយ ឬជ្រើសផ្លាកលេខឡាន។');
      if (!/^[A-Z0-9ក-៿.-]{2,15}$/.test(plate)) fail_('BAD', 'Plate "' + plate + '" does not look right (example 3A-1234).', 'ផ្លាកលេខ "' + plate + '" មិនត្រឹមត្រូវ (ឧ. 3A-1234)។');
      // The same truck may make several trips a day; warn only when an earlier trip is still open.
      const recent = Object.keys(idx).filter(id => idx[id].plate === plate);
      const openPrev = recent.filter(id => idx[id].status && idx[id].status !== STAGES.completed.kh && idx[id].status !== STAGES.canceled.kh);
      const dup = recent.filter(id => idx[id].gateIn && Math.abs(at.getTime() - idx[id].gateIn) < DUPLICATE_MINUTES * 60000);
      if (dup.length) fail_('DUPLICATE', 'Gate In for ' + plate + ' was just recorded (trip ' + dup[0] + ').', 'ចូលថ្លឹងសម្រាប់ ' + plate + ' ទើបតែកត់ត្រា (ជើង ' + dup[0] + ')។');
      if (openPrev.length && !confirm.OPEN_PREV_TRIP) {
        return { needConfirm: openPrev.map(id => ({ code: 'OPEN_PREV_TRIP', tripId: id, en: plate + ' still has an open trip ' + id + ' (' + (STAGES[stageKey_(idx[id].status)] || {}).en + '). Gate In starts a new trip; the old one stays open until its DNs are closed.', kh: plate + ' នៅមានជើងដឹក ' + id + ' មិនទាន់បិទ (' + idx[id].status + ')។ ចូលថ្លឹងនឹងចាប់ផ្តើមជើងថ្មី ជើងចាស់នៅបើករហូតដល់ DN ត្រូវបិទ។' })) };
      }
      const today = ymd_(at);
      const ids = Object.keys(idx).concat(columnValues_(sh, C.trip));
      tripId = nextTripId(today, ids);
      const sameDay = Object.keys(idx).filter(id => idx[id].plate === plate && idx[id].date === today).length;
      const legacySameDay = legacyRoundsToday_(plate, today, idx);
      round = roundText(Math.max(sameDay, legacySameDay) + 1);
      st = tripState([]);
    } else {
      if (!tripId) fail_('NO_TRIP', 'Choose the trip.', 'សូមជ្រើសរើសជើងដឹក។');
      tripRows = rowsWhere_('trip', [tripId]);
      if (!tripRows.length) tripRows = rowsWhere_('key', [tripId]);
      if (!tripRows.length) fail_('NOTFOUND', 'Trip ' + tripId + ' was not found.', 'រកមិនឃើញជើងដឹក ' + tripId + '។');
      st = tripState(tripRows);
      const meta = idx[tripId] || {};
      plate = meta.plate || tripRows.map(r => r.plate).filter(Boolean)[0] || '';
      driver = meta.driver || tripRows.map(r => r.driver).filter(Boolean).pop() || driver;
      round = meta.round || tripRows.map(r => r.round).filter(Boolean)[0] || '';
      if (p.plate && normPlate(p.plate) !== plate) fail_('WRONG_TRIP', 'Trip ' + tripId + ' belongs to truck ' + plate + ', not ' + normPlate(p.plate) + '.', 'ជើងដឹក ' + tripId + ' ជារបស់ឡាន ' + plate + ' មិនមែន ' + normPlate(p.plate) + ' ទេ។');
    }

    const dnList = dns.map(d => d.dn);
    const tripDns = Array.from(new Set(tripRows.map(r => r.dn).filter(Boolean).concat(dnList)));
    const dnRows = tripDns.length ? rowsWhere_('dn', tripDns) : [];
    const info = dnsInfo_(tripDns, dnRows, plan);
    if (code !== 1) st = tripState(tripRows, doneSet_(info));
    const check = checkEvent({ code: code, trip: code === 1 ? null : st, tripId: tripId, dns: dnList, dnInfo: info, plate: plate, approver: !!who.approver });
    if (check.errors.length) fail_(check.errors[0].code, check.errors.map(e => e.en).join(' '), check.errors.map(e => e.kh).join(' '));
    if (!who.scale) requiredFields_(code, p, dns, plate, plan);
    // Repeated taps / retries without a ref: the same step for the same DN a moment ago.
    (dnList.length ? dnList : ['']).forEach(dn => {
      // Start/End Loading repeat per warehouse (9-step flow): their order rule already stops a double tap.
      if (code !== 1 && code !== 5 && code !== 6 && isDuplicate(code, dn, at.getTime(), tripRows)) fail_('DUPLICATE', ev.en + (dn ? ' for DN ' + dn : '') + ' was already recorded a moment ago.', ev.kh + (dn ? ' សម្រាប់ DN ' + dn : '') + ' ទើបតែកត់ត្រារួចហើយ។');
    });
    const pending = check.warnings.filter(w => !confirm[w.code]);
    if (pending.length) return { needConfirm: pending };

    // Photos first (outside the sheet): a failed upload stops the save before anything is written.
    // p.later: the phone sends the photos right after, with 'attach' (the step is saved without waiting for them).
    const photos = p.later ? [] : (p.photos || (p.photo ? [p.photo] : [])).slice(0, MAX_PHOTOS);
    const photoUrls = photos.map((ph, i) => savePhoto_(ph, tripId + '_' + ev.key + (i ? '_' + (i + 1) : '')));
    const photoUrl = photoUrls[0] || '';
    const sigUrl = code === 9 && p.signature && !p.later ? savePhoto_(p.signature, tripId + '_signature') : '';

    const keys = tripRows.map(r => r.key);
    const rowsOut = [];
    const base = () => new Array(C.width).fill('');
    const put = (row, f, v) => { if (C[f] != null) row[C[f]] = v; };
    // Gate Out from the Scale (Kim, 27 Nov 2026): DNs the weigher typed that no warehouse recorded at Start Loading
    // join the trip on the Gate Out row(s), so the driver can scan them at the customer.
    const newAtOut = code === 7 ? dns.filter(d => !st.dns[d.dn]) : [];
    const targets = code === 7 ? (newAtOut.length ? newAtOut : [null])
      : (ev.scope === 'trip' && !(code === 5 && dns.length)) || (code === 10 && !dnsIn.length) ? [null] : dns;
    targets.forEach(d => {
      const row = base();
      const key = nextKey(tripId, keys);
      keys.push(key);
      put(row, 'key', key);
      put(row, 'recorder', who.recorder);
      put(row, 'event', ev.kh);
      put(row, 'plate', plate);
      put(row, 'driver', driver);
      put(row, 'round', round);
      put(row, 'user', who.email);
      put(row, 'date', new Date(at.getFullYear(), at.getMonth(), at.getDate()));
      put(row, 'time', at);
      put(row, 'latlong', String(p.latlong || '').slice(0, 40));
      put(row, 'tripText', tripId);
      put(row, 'trip', tripId);
      put(row, 'remark', String(p.remark || '').slice(0, 500));
      if ((code === 4 || code === 5 || code === 6) && p.v2) put(row, 'wh', String(p.wh || st.wh || '').slice(0, 40));
      // Kim (22 Nov 2026): the total actual kg and goods photos are typed at End Loading of each warehouse.
      // Old Start Loading records kept the kg on their first DN row; both are read the same way.
      if (code === 5 && p.v2 && p.kg && rowsOut.length === 0) put(row, 'kg', Number(p.kg) || '');
      if (code === 6 && p.v2) put(row, 'kg', Number(p.kg) || '');
      if (code === 5 && photoUrl) put(row, 'goodsPhoto', photoUrl);
      if (code === 6 && !p.v2) put(row, 'wh', String(p.wh || ''));
      if (code === 6) put(row, 'websling', p.websling === true ? 'ប្រើ' : p.websling === false ? 'មិនប្រើ' : p.websling === 'some' ? 'ប្រើខ្លះ អត់ខ្លះ' : '');
      if (code === 6 && p.kg && !p.v2) put(row, 'kg', Number(p.kg) || '');
      if (code === 1 && photoUrl) put(row, 'truckPhoto', photoUrl);
      if (code === 6 && photoUrl) put(row, 'goodsPhoto', photoUrl);
      if ((code === 9 || code === 11 || code === 8) && photoUrl) put(row, 'billPhoto', photoUrl);
      if (d) {
        const pl = plan[d.dn] || {};
        const custId = String(d.custId || pl.custId || '').trim(), custName = String(d.custName || pl.custName || '').trim();
        const known = st.dns[d.dn] && st.dns[d.dn].cust;
        put(row, 'dn', d.dn);
        put(row, 'so', String(d.so || pl.so || ''));
        put(row, 'cust', known || (custId && custName ? custId + '-' + custName : custName || custId));
        if (code === 9) {
          put(row, 'kg', Number(d.kg) || '');
          put(row, 'mode', d.final === false ? 'Partial' : 'Final');
        } else if (code === 2 && (d.kg || pl.kg)) put(row, 'kg', Number(d.kg || pl.kg) || '');
      }
      rowsOut.push(row);
    });
    const start = sh.getLastRow() + 1;
    if (start + rowsOut.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), rowsOut.length + 50);
    plateText_(sh, start, rowsOut.length, [C.plate]);
    sh.getRange(start, 1, rowsOut.length, C.width).setValues(rowsOut);

    // Trips tab: new row on Gate In; Gate Out Time and Trip Status kept up to date.
    const newRows = rowsOut.map((r, i) => parseRow_(r, start + i, C));
    const infoAfter = dnsInfo_(tripDns, dnRows.concat(newRows.filter(r => r.dn)), plan);
    const doneAfter = doneSet_(infoAfter);
    const after = tripState(tripRows.concat(newRows), doneAfter);
    if (code === 1) {
      const r = trips.getLastRow() + 1;
      plateText_(trips, r, 1, [2]);
      trips.getRange(r, 1, 1, TRIP_COLS.length).setValues([[tripId, new Date(at.getFullYear(), at.getMonth(), at.getDate()), plate, driver, round, at, '', STAGES[after.stage].kh]]);
    } else {
      const meta = idx[tripId];
      if (meta) {
        if (meta.status !== STAGES[after.stage].kh) trips.getRange(meta.row, 8).setValue(STAGES[after.stage].kh);
        if (code === 7 && !meta.gateOut) trips.getRange(meta.row, 7).setValue(at);
      }
    }
    // A DN delivered now may finish another trip that still carried part of it ("Delivered on another trip").
    if (code === 9) {
      const others = {};
      dnList.forEach(dn => (infoAfter[dn].openTrips || []).forEach(id => { if (id !== tripId && idx[id]) others[id] = 1; }));
      Object.keys(others).forEach(id => {
        const rows2 = rowsWhere_('trip', [id]);   // the new rows are already in the sheet
        const dns2 = Array.from(new Set(rows2.map(r => r.dn).filter(Boolean)));
        const st2 = tripState(rows2, doneSet_(dnsInfo_(dns2, rowsWhere_('dn', dns2), plan)));
        if (idx[id].status !== STAGES[st2.stage].kh) trips.getRange(idx[id].row, 8).setValue(STAGES[st2.stage].kh);
      });
    }
    // Extras (own tabs): proof of delivery, 3PL company of a rented truck, customer site from the first delivery.
    if (code === 9) {
      saveProof_(newRows, tripId, p.receiver, sigUrl, photoUrls, who.email);
      learnSites_(newRows.filter(r => r.latlong), who.email);
    }
    if (code === 1 && photoUrls.length > 1) saveProof_(newRows, tripId, '', '', photoUrls, who.email);
    if (code === 1 && !master_().plates.some(x => x.plate === plate)) rememberTruck_(plate, p.company, p.truckType, who.email, p.driver);
    const res = { ok: true, tripId: tripId, round: round, keys: newRows.map(r => r.key), stage: after.stage, time: at.getTime(), photo: photoUrl };
    // The trip as the Active list shows it, so the phone moves to the next step without waiting for 'ops'.
    try {
      const meta = code === 1 ? { [tripId]: { date: ymd_(at), plate: plate, driver: driver, round: round } } : {};
      res.trip = tripSummary_(tripId, tripRows.concat(newRows).filter(r => r.trip === tripId), Object.assign({}, idx, meta), doneAfter);
    } catch (e) { console.error('trip summary: ' + e); }
    if (code === 9) res.rate = newRows.map(r => ({ dn: r.dn, k: rateToken_(r.dn, tripId) }));
    if (code === 9) { try { res.notifiedDone = tgDelivered_(tripId, newRows, rowsWhere_('trip', [tripId])[0].plate, p.receiver); } catch (e) { console.error('tgDelivered: ' + e); } }   // Telegram: delivered + rating link
    if (code === 10 || code === 11) newRows.forEach(r => { try { PropertiesService.getScriptProperties().deleteProperty(tgMsgKey_(r.dn, tripId)); } catch (e) { /* none */ } });
    if (code === 5 || code === 6 || code === 7 || (code === 10 && !dnsIn.length)) { try { waitEndFor_(tripId, plate, code === 5 ? 'Start loading' : code === 6 ? 'End loading' : code === 10 ? 'Canceled' : 'Gate Out'); } catch (e) { console.error('wait end: ' + e); } }   // the waiting timer stops when loading starts, ends, or the truck leaves (Kim, 15 Dec 2026)
    if (code === 1 || code === 7) CacheService.getScriptCache().remove('home_waiting');   // home menu truck count
    if (code === 7) { try { res.notified = trackNotify_(tripId); } catch (e) { console.error('trackNotify: ' + e); } }   // live map link to the customer
    if (ref) cache.put('ref_' + ref, JSON.stringify(res), 21600);
    return res;
  });
}

/**
 * Every field of the form is required except the remark (Kim, 12 Oct 2026). Photos and the signature are checked
 * on the phone only: a step kept on a full phone is sent without them rather than lost.
 */
function requiredFields_(code, p, dns, plate, plan) {
  const miss = (en, kh) => fail_('REQUIRED', en, kh);
  if (code === 1) {
    if (!String(p.driver || '').trim()) miss('Choose or type the driver.', 'សូមជ្រើស ឬវាយឈ្មោះតៃកុង។');
    if (!master_().plates.some(x => x.plate === plate) && !String(p.company || '').trim()) miss('Choose or type the transport company of this truck.', 'សូមជ្រើស ឬវាយក្រុមហ៊ុនដឹកជញ្ជូនរបស់ឡាននេះ។');
  }
  if (code === 2) dns.forEach(d => { if (!plan[d.dn] && !String(d.so || '').trim()) miss('Type the SO number of DN ' + d.dn + '.', 'សូមវាយលេខ SO របស់ DN ' + d.dn + '។'); });
  if (p.v2) {   // Kim's 9-step flow (20 Nov 2026); photos are checked on the phone like every step
    if ((code === 4 || code === 5) && !String(p.wh || '').trim()) miss('Choose the warehouse code.', 'សូមជ្រើសលេខកូដឃ្លាំង។');
    if (code === 5 && !dns.length) miss('Type the Delivery Note number.', 'សូមវាយលេខ DN។');
    // Kim (23 Nov 2026): a DN not in the Delivery Plan needs its customer (for the map and the customer's Telegram).
    if (code === 5) dns.forEach(d => { if (!plan[d.dn] && !String(d.custName || d.custId || '').trim()) miss('Choose the customer of DN ' + d.dn + ' (not in the Delivery Plan).', 'សូមជ្រើសអតិថិជនរបស់ DN ' + d.dn + ' (មិនមានក្នុង Delivery Plan)។'); });
    if (code === 6 && !(Number(p.kg) > 0)) miss('Type the total actual kg.', 'សូមវាយទំងន់ពិតសរុប (kg)។');
    if ((code === 10 || code === 11) && String(p.remark || '').trim().length < 3) miss('Write the reason.', 'សូមសរសេរមូលហេតុ។');
    return;
  }
  if (code === 6) {
    if (!String(p.wh || '').trim()) miss('Choose the warehouse.', 'សូមជ្រើសរើសឃ្លាំង។');
    if (!(Number(p.kg) > 0)) miss('Type the loaded weight (kg).', 'សូមវាយទំងន់ទំនិញ (kg)។');
    if (p.websling !== true && p.websling !== false && p.websling !== 'some') miss('Choose whether a websling was used.', 'សូមជ្រើស ប្រើ ឬមិនប្រើ Websling។');
  }
  if (code === 9) {
    dns.forEach(d => { if (!(Number(d.kg) > 0)) miss('Type the delivered weight (kg) of DN ' + d.dn + '.', 'សូមវាយទំងន់ដែលប្រគល់ (kg) របស់ DN ' + d.dn + '។'); });
    if (!String(p.receiver || '').trim()) miss('Type the receiver name.', 'សូមវាយឈ្មោះអ្នកទទួល។');
  }
}

const stageKey_ = kh => Object.keys(STAGES).find(k => STAGES[k].kh === kh) || 'waiting';
function columnValues_(sh, c) {
  const last = sh.getLastRow();
  if (c == null || last < 2) return [];
  return sh.getRange(2, c + 1, last - 1, 1).getValues().map(r => text_(r[0]));
}
/** Trips of this plate today that exist only in Time Log (made by AppSheet), so Trip Round keeps counting. */
function legacyRoundsToday_(plate, today, idx) {
  const rows = tailRows_(300).filter(r => r.code === 1 && r.plate === plate && ymd_(new Date(r.time)) === today && !idx[r.trip]);
  return rows.length;
}

/**
 * Event time: the server clock. If the phone saved the event while offline and sends it late (over 90 s),
 * the phone's own time is used instead, but never in the future and never more than 24 h back.
 */
function eventTime_(takenAt, now) {
  const t = Number(takenAt) || 0;
  if (t && now.getTime() - t > 90000 && now.getTime() - t < 86400000) return new Date(t);
  return now;
}

/**
 * Photos and signature of a step already saved (sent right after the step so saving feels instant).
 * p = { ref, tripId, code, keys, photos, signature }. The keys must be rows of that trip and step.
 * Drive uploads happen before the lock; the first photo goes in the Time Log photo column (only if empty),
 * the signature and all photos in Delivery Proof (the row of that Key No. is completed, or added).
 */
function attach_(p, user) {
  const code = Number(p.code);
  if (!EV[code]) fail_('BAD', 'Unknown event.');
  if (!canRecord(user.role, allowed_()[code], code)) fail_('DENIED', 'Your role cannot record this step.', 'តួនាទីរបស់អ្នកមិនអាចកត់ត្រាជំហាននេះទេ។');
  return attachPhotos_(p, user.email);
}
function attachPhotos_(p, email) {
  const code = Number(p.code), ev = EV[code];
  if (!ev) fail_('BAD', 'Unknown event.');
  const tripId = String(p.tripId || '').trim();
  const ref = String(p.ref || '').slice(0, 80);
  const cache = CacheService.getScriptCache();
  if (ref && cache.get('att_' + ref)) return JSON.parse(cache.get('att_' + ref));
  const keys = (p.keys || []).map(String).filter(Boolean).slice(0, 40);
  if (!tripId || !keys.length) fail_('BAD', 'Nothing to attach the photos to.', 'គ្មានការកត់ត្រាសម្រាប់ភ្ជាប់រូបថតទេ។');
  const rows = rowsWhere_('key', keys);
  if (rows.length !== keys.length || rows.some(r => r.trip !== tripId || r.code !== code)) fail_('NOTFOUND', 'That record was not found.', 'រកមិនឃើញការកត់ត្រានោះទេ។');
  const photos = (p.photos || (p.photo ? [p.photo] : [])).slice(0, MAX_PHOTOS);
  const photoUrls = photos.map((ph, i) => savePhoto_(ph, tripId + '_' + ev.key + (i ? '_' + (i + 1) : '')));
  const sigUrl = code === 9 && p.signature ? savePhoto_(p.signature, tripId + '_signature') : '';
  return withLock_(() => {
    const sh = sheet_(SH.LOG), C = logCols_();
    const f = code === 1 ? 'truckPhoto' : (code === 5 || code === 6) ? 'goodsPhoto' : (code === 8 || code === 9 || code === 11) ? 'billPhoto' : '';
    if (photoUrls[0] && f && C[f] != null) {
      rows.forEach(r => { const cell = sh.getRange(r.row, C[f] + 1); if (!text_(cell.getValue())) cell.setValue(photoUrls[0]); });
    }
    if (sigUrl || photoUrls.length > 1 || (code === 9 && photoUrls.length)) proofUpdate_(rows, tripId, sigUrl, photoUrls, email);
    const res = { ok: true, photos: photoUrls.length, signature: !!sigUrl };
    if (ref) cache.put('att_' + ref, JSON.stringify(res), 21600);
    return res;
  });
}

function savePhoto_(dataUrl, name) {
  const m = String(dataUrl).match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) fail_('BAD', 'The photo could not be read. Please take it again.', 'មិនអាចអានរូបថតបានទេ។ សូមថតម្តងទៀត។');
  if (m[2].length > 2800000) fail_('BAD', 'The photo is too large.', 'រូបថតធំពេក។');
  const id = prop_('PHOTO_FOLDER_ID');
  if (!id) fail_('SETUP', 'Run setup() once in Apps Script (photo folder).');
  const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[m[1]];
  const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name + '_' + fmt_(now_(), 'yyyyMMdd_HHmmss') + ext);
  const file = DriveApp.getFolderById(id).createFile(blob);
  return file.getUrl();
}

// ---------------------------------------------------------------- Delete an entry (Supervisor / Admin)
const DELETED_TAB = 'Deleted Records';
/**
 * p = { row, key, reason }. The row number and Key No. must both match. The whole row is first copied to the
 * "Deleted Records" tab (with who, when and why) and to the Audit Log, then removed from Time Log, so it can be put back.
 * The trip's line in Trips follows: new status, Gate In / Gate Out time cleared if that step is gone, removed if no step is left.
 */
function deleteEntry_(p, user) {
  const reason = String(p.reason || '').trim();
  if (reason.length < 3) fail_('BAD', 'Write the reason for deleting.', 'សូមសរសេរមូលហេតុនៃការលុប។');
  return withLock_(() => {
    const ss = ss_(), sh = sheet_(SH.LOG), C = logCols_();
    const rowNo = Number(p.row);
    if (!(rowNo >= 2 && rowNo <= sh.getLastRow())) fail_('NOTFOUND', 'That record was not found.', 'រកមិនឃើញការកត់ត្រានោះទេ។');
    const vals = sh.getRange(rowNo, 1, 1, C.width).getValues()[0];
    const r = parseRow_(vals, rowNo, C);
    if (r.key !== String(p.key)) fail_('CHANGED', 'The sheet changed. Please reload and try again.', 'សន្លឹកបានផ្លាស់ប្តូរ។ សូមផ្ទុកឡើងវិញ។');
    let del = ss.getSheetByName(DELETED_TAB);
    if (!del) {
      del = ss.insertSheet(DELETED_TAB);
      const head = sh.getRange(1, 1, 1, C.width).getValues()[0];
      del.getRange(1, 1, 1, head.length + 3).setValues([['Deleted Time', 'Deleted By', 'Reason'].concat(head)]).setFontWeight('bold');
      del.setFrozenRows(1);
    }
    const dr = del.getLastRow() + 1;
    plateText_(del, dr, 1, [3 + C.plate]);
    del.getRange(dr, 1, 1, vals.length + 3).setValues([[now_(), user.email, reason].concat(vals)]);
    audit_(user.email, 'Delete record', r.key, r.trip, 'Time Log row ' + rowNo, [r.eventText, r.dn, r.time ? fmt_(new Date(r.time), 'yyyy-MM-dd HH:mm') : ''].filter(Boolean).join(' · '), '', reason);
    sh.deleteRow(rowNo);
    const idx = tripsSheetIndex_(), meta = idx[r.trip];
    if (meta) {
      const trips = sheet_(SH.TRIPS);
      const rows = rowsWhere_('trip', [r.trip]);
      if (!rows.length) trips.deleteRow(meta.row);
      else {
        const dns = Array.from(new Set(rows.map(x => x.dn).filter(Boolean)));
        const st = tripState(rows, dns.length ? doneSet_(dnsInfo_(dns, rowsWhere_('dn', dns), plan_())) : {});
        if (meta.status !== STAGES[st.stage].kh) trips.getRange(meta.row, 8).setValue(STAGES[st.stage].kh);
        if (r.code === 1 && st.gateIn == null) trips.getRange(meta.row, 6).setValue('');
        if (r.code === 7 && st.gateOut == null) trips.getRange(meta.row, 7).setValue('');
      }
    }
    return { ok: true, tripLeft: !!(meta ? rowsWhere_('trip', [r.trip]).length : true) };
  });
}

/**
 * Undo the last End Loading (Kim, 7 Dec 2026: someone taps Finish by mistake). p = { tripId }. Anyone who may record End Loading can do it
 * while the truck has not been weighed out; the row goes to Deleted Records like any deleted entry, so the kg and photos can be read back.
 */
function undoEnd_(p, user) {
  const allowed = allowed_();
  if (!canRecord(user.role, allowed[6], 6)) fail_('DENIED', 'Your role (' + (user.role || 'none') + ') cannot undo End Loading.', 'តួនាទីរបស់អ្នកមិនអាចត្រឡប់ ឡើងទំនិញរួចរាល់ វិញបានទេ។');
  const tripId = String(p.tripId || '');
  if (!tripId) fail_('BAD', 'The trip is needed.', 'ត្រូវការលេខជើងដឹក។');
  const rows = rowsWhere_('trip', [tripId]).sort((a, b) => a.row - b.row);
  if (rows.some(r => r.code === 7)) fail_('LOCKED', 'The truck has already gone out at the scale.', 'ឡានបានចេញពីជញ្ជីងរួចហើយ។');
  const load = rows.filter(r => r.code >= 4 && r.code <= 6), last = load[load.length - 1];
  if (!last || last.code !== 6) fail_('NOTHING', 'There is no finished loading to undo.', 'គ្មាន ឡើងទំនិញរួចរាល់ ដើម្បីត្រឡប់វិញទេ។');
  return deleteEntry_({ row: last.row, key: last.key, reason: 'Undo End Loading by ' + user.email }, user);
}

/**
 * Edit previous step (Kim, 8 Dec 2026). p = { tripId, reason }. Takes the trip back one step: the newest step row goes to Deleted Records
 * (with who and why) and the people who may record that step do it again. Who: admin / supervisor / logistics while the trip is open (warehouse and driver: their own steps only);
 * once the trip is completed only an admin. Gate In and Gate Out come from the scale, so they cannot be undone here.
 */
function undoStep_(p, user) {
  const tripId = String(p.tripId || '');
  if (!tripId) fail_('BAD', 'The trip is needed.', 'ត្រូវការលេខជើងដឹក។');
  let reason = String(p.reason || '').trim();
  const rk = user.roleKey;
  if (!(rk === 'admin' || rk === 'supervisor' || rk === 'logistics' || rk === 'warehouse' || rk === 'driver')) fail_('DENIED', 'Your role (' + (user.role || 'none') + ') cannot go back a step.', 'តួនាទីរបស់អ្នកមិនអាចត្រឡប់ក្រោយបានទេ។');
  const rows = rowsWhere_('trip', [tripId]).sort((a, b) => a.row - b.row);
  if (!rows.length) fail_('NOTFOUND', 'That trip was not found.', 'រកមិនឃើញជើងដឹកនោះទេ។');
  const dns = Array.from(new Set(rows.map(x => x.dn).filter(Boolean)));
  const st = tripState(rows, dns.length ? doneSet_(dnsInfo_(dns, rowsWhere_('dn', dns), plan_())) : {});
  // No reason is asked while the trip is open (Kim, 8 Dec 2026); a completed trip (admin only) needs one.
  if (st.closed && reason.length < 3) fail_('BAD', 'Write the reason for changing a completed trip.', 'សូមសរសេរមូលហេតុនៃការកែជើងដឹកដែលបានបញ្ចប់។');
  if (!reason) reason = 'Back one step';
  if (st.closed && rk !== 'admin') fail_('LOCKED', 'This trip is completed. Only an admin can change it.', 'ជើងដឹកនេះបានបញ្ចប់ហើយ។ មានតែ Admin ទេដែលអាចកែបាន។');
  const last = rows[rows.length - 1];
  if (last.code === 1 || last.code === 7) fail_('LOCKED', 'Gate In and Gate Out come from the scale. Fix them at the scale.', 'ចូល/ចេញថ្លឹង មកពីជញ្ជីង។ សូមកែនៅជញ្ជីង។');
  // Warehouse and driver only take back their own kind of step (warehouse 2-6, driver 8, 9, 11, 12, 13).
  if (rk === 'warehouse' && !(last.code >= 2 && last.code <= 6)) fail_('DENIED', 'The latest step is not a warehouse step.', 'ជំហានចុងក្រោយមិនមែនជាជំហានរបស់ឃ្លាំងទេ។');
  if (rk === 'driver' && [8, 9, 11, 12, 13].indexOf(last.code) < 0) fail_('DENIED', 'The latest step is not a driver step.', 'ជំហានចុងក្រោយមិនមែនជាជំហានរបស់អ្នកបើកបរទេ។');
  if (rows.length < 2) fail_('NOTHING', 'There is no step to go back to.', 'គ្មានជំហានដើម្បីត្រឡប់ក្រោយទេ។');
  return deleteEntry_({ row: last.row, key: last.key, reason: 'Back one step by ' + user.email + ': ' + reason }, user);
}

// ---------------------------------------------------------------- Corrections (turned off 12 Oct 2026; kept for reference)
/** p = { row, key, time (ms), reason }. The row number and Key No. must both match, so a moved row is never edited. */
function correct_(p, user) {
  need_(user, 'supervisor');
  const reason = String(p.reason || '').trim();
  if (reason.length < 3) fail_('BAD', 'Write the reason for the correction.', 'សូមសរសេរមូលហេតុនៃការកែ។');
  const t = Number(p.time);
  if (!t || t > Date.now() + 5 * 60000) fail_('BAD', 'The new time is not valid.', 'ម៉ោងថ្មីមិនត្រឹមត្រូវ។');
  return withLock_(() => {
    const sh = sheet_(SH.LOG), C = logCols_();
    const rowNo = Number(p.row);
    if (!(rowNo >= 2 && rowNo <= sh.getLastRow())) fail_('NOTFOUND', 'That record was not found.');
    const r = parseRow_(sh.getRange(rowNo, 1, 1, C.width).getValues()[0], rowNo, C);
    if (r.key !== String(p.key)) fail_('CHANGED', 'The sheet changed. Please reload and try again.', 'សន្លឹកបានផ្លាស់ប្តូរ។ សូមផ្ទុកឡើងវិញ។');
    const d = new Date(t);
    const old = r.time ? fmt_(new Date(r.time), 'yyyy-MM-dd HH:mm:ss') : '';
    sh.getRange(rowNo, C.time + 1).setValue(d);
    if (C.date != null) sh.getRange(rowNo, C.date + 1).setValue(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
    audit_(user.email, 'Correct time', r.key, r.trip, LOG_COLS.time, old, fmt_(d, 'yyyy-MM-dd HH:mm:ss'), reason);
    const idx = tripsSheetIndex_();
    const meta = idx[r.trip];
    if (meta && (r.code === 1 || r.code === 7)) {
      sheet_(SH.TRIPS).getRange(meta.row, r.code === 1 ? 6 : 7).setValue(d);
      audit_(user.email, 'Correct time', r.key, r.trip, r.code === 1 ? 'Trips > Gate In Time' : 'Trips > Gate Out Time', old, fmt_(d, 'yyyy-MM-dd HH:mm:ss'), reason);
    }
    return { ok: true };
  });
}

// ---------------------------------------------------------------- Waiting log (Kim, 8 Dec 2026)
/**
 * Tab "Waiting Log": a truck that waits to load. Started by the driver (scans the QR on the loading-area wall, types the
 * truck number, picks the reason) or by the warehouse / logistics on the trip page. It ends when Start Loading is recorded
 * (or by hand). At 30 minutes Telegram tells Logistics once (checkDelays in Extras.gs calls waitAlerts_). The voice note goes to Drive.
 */
const W_COLS = ['Wait ID', 'Date', 'Warehouse', 'Truck No.', 'Trip', 'Reason', 'Remark', 'Voice', 'Started', 'Ended', 'Minutes', 'Source', 'By', 'Alerted'];
const WAIT_ALERT_MIN = 30;
const WAIT_REASONS_DEFAULT = [
  { k: 'manpower', kh: 'ខ្វះកម្លាំងពលកម្ម', en: 'Not enough manpower' },
  { k: 'production', kh: 'ផលិតកម្មមិនទាន់រួច', en: 'Production is not complete' },
  { k: 'queue', kh: 'ឡានរង់ចាំច្រើនក្នុងពេលតែមួយ', en: 'Many trucks queue at the same time' },
  { k: 'defect', kh: 'កំពុងចរចាជាមួយ Sales ថាទទួលទំនិញខូចឬអត់', en: 'Negotiating with Sales whether to accept the defected goods' },
  { k: 'sku', kh: 'SKU ច្រើនក្នុងជើង/DN តែមួយ', en: 'Many SKU in the same trip/DN' },
  { k: 'broken', kh: 'ឡានខូចនៅកន្លែងឡើងទំនិញ', en: 'Broken truck at the loading area' },
];
function waitSheet_() {
  let sh = ss_().getSheetByName('Waiting Log');
  if (!sh) {
    sh = ss_().insertSheet('Waiting Log');
    sh.getRange(1, 1, 1, W_COLS.length).setValues([W_COLS]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(2, 4, 2000, 1).setNumberFormat('@');
  }
  return sh;
}
function waitKey_(wh) { return b64url_(Utilities.computeHmacSha256Signature('wait|' + wh, linkSecret_())).slice(0, 16); }
/**
 * Delay reasons live in the "Wait Reasons" tab (Kim, 15 Dec 2026): Key | Khmer | English | Active | Test only. Kim edits it herself;
 * the tab is created with the defaults on first use. Row order = button order. Cached 60 s.
 */
function waitReasonsAll_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('wait_reasons_v2');
  if (hit) return JSON.parse(hit);
  let sh = ss_().getSheetByName('Wait Reasons');
  if (!sh) {
    sh = ss_().insertSheet('Wait Reasons');
    const rows = WAIT_REASONS_DEFAULT.map(r => [r.k, r.kh, r.en, 'Yes', '']).concat(WAIT_REASONS_TEST.map(r => [r.k, r.kh, r.en, 'Yes', 'Yes']));
    sh.getRange(1, 1, 1, 5).setValues([['Key', 'Khmer', 'English', 'Active', 'Test only']]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');
    sh.getRange(2, 1, rows.length, 5).setValues(rows);
    sh.setFrozenRows(1);
  }
  if (!text_(sh.getRange(1, 6).getValue())) sh.getRange(1, 6).setValue('Group').setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');   // rows with the same Group share a color (Kim, 15 Dec 2026)
  const v = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();
  const out = v.filter(r => text_(r[0]) && (text_(r[1]) || text_(r[2]))).map(r => ({ k: text_(r[0]), kh: text_(r[1]) || text_(r[2]), en: text_(r[2]) || text_(r[1]), active: text_(r[3]) === '' || yes_(r[3]), test: yes_(r[4]), g: text_(r[5]) }));
  try { cache.put('wait_reasons_v2', JSON.stringify(out), 60); } catch (e) { /* read each time */ }
  return out;
}
function waitReason_(k) { return waitReasonsAll_().filter(r => r.k === k)[0]; }
/** New delay reasons (Kim, 15 Dec 2026): shown to the test user (Employee ID 555555) only until Kim approves. */
const TEST_EMP = '555555';
const WAIT_REASONS_TEST = [
  { k: 'nogr', kh: 'ផលិតរួច ប៉ុន្តែមិនទាន់ GR', en: 'Production finished, but not yet GR' },
  { k: 'nolabel', kh: 'ផលិត និង GR រួច ប៉ុន្តែគ្មានស្លាកលើទំនិញ', en: 'Production and GR finished, but no label sticker on product' },
  { k: 'returned', kh: 'ទំនិញត្រឡប់មកឃ្លាំងវិញ (ដោះដាក់ម្តងទៀត)', en: 'Goods returned to the warehouse (double handling)' },
];
function isTester_(user) { return String(user.emp || '') === TEST_EMP; }
function waitReasonsFor_(user) { return waitReasonsAll_().filter(r => r.active && (!r.test || isTester_(user))).map(r => ({ k: r.k, kh: r.kh, en: r.en, g: r.g || '' })); }
/** Bottleneck report: cases and minutes lost per reason and per warehouse, newest 1500 waits (test user only for now). */
function waitReport_(p, user) {
  if (!isTester_(user) && user.roleKey !== 'admin') fail_('DENIED', 'Not available yet.');
  const byR = {}, byW = {}, nowMs = Date.now();
  waitRows_().forEach(r => {
    if (!r.started) return;
    const mins = Math.max(0, Math.round(((r.ended || nowMs) - r.started) / 60000));
    const a = byR[r.reason] = byR[r.reason] || { k: r.reason, cases: 0, minutes: 0 }; a.cases++; a.minutes += mins;
    const b = byW[r.wh || '-'] = byW[r.wh || '-'] || { k: r.wh || '-', cases: 0, minutes: 0 }; b.cases++; b.minutes += mins;
  });
  const arr = o => Object.keys(o).map(k => o[k]).sort((x, y) => y.minutes - x.minutes);
  return { reasons: arr(byR), warehouses: arr(byW) };
}
/** Newest 1500 rows of the log as objects (row = sheet row). */
function waitRows_() {
  const sh = waitSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  const from = Math.max(2, last - 1499);
  return sh.getRange(from, 1, last - from + 1, W_COLS.length).getValues().map((v, i) => ({
    row: from + i, id: String(v[0]), wh: String(v[2]), plate: String(v[3]), trip: String(v[4]), reason: String(v[5]), remark: String(v[6]),
    voice: String(v[7]), started: v[8] ? new Date(v[8]).getTime() : 0, ended: v[9] ? new Date(v[9]).getTime() : 0, alerted: !!v[13],
  }));
}
/** Waits that are still running, by trip id (or "plate:<plate>" when the truck has no open trip). */
function waitActive_() {
  const out = {};
  try {
    waitRows_().filter(w => !w.ended).forEach(w => {
      out[w.trip || 'plate:' + w.plate] = { id: w.id, plate: w.plate, wh: w.wh, reason: w.reason, remark: w.remark, voice: w.voice, started: w.started };
    });
  } catch (e) { console.error('waitActive: ' + e); }
  return out;
}
function waitTripOf_(plate) {
  const idx = tripsSheetIndex_();
  const open = Object.keys(idx).filter(id => idx[id].plate === plate && idx[id].gateIn && !idx[id].gateOut
    && idx[id].status !== STAGES.completed.kh && idx[id].status !== STAGES.canceled.kh).sort((a, b) => idx[b].gateIn - idx[a].gateIn);
  return open[0] || '';
}
function saveVoice_(dataUrl, name) {
  const m = String(dataUrl || '').match(/^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/i);
  if (!m) return '';
  if (m[2].length > 2800000) fail_('BAD', 'The voice note is too long.', 'សំឡេងវែងពេក។');
  const id = prop_('PHOTO_FOLDER_ID');
  if (!id) fail_('SETUP', 'Run setup() once in Apps Script (photo folder).');
  const ext = /mp4|aac/.test(m[1]) ? '.m4a' : /ogg/.test(m[1]) ? '.ogg' : /mpeg|mp3/.test(m[1]) ? '.mp3' : /wav/.test(m[1]) ? '.wav' : '.webm';
  const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1].split(';')[0], name + '_' + fmt_(now_(), 'yyyyMMdd_HHmmss') + ext);
  return DriveApp.getFolderById(id).createFile(blob).getUrl();
}
/** Start a wait; the same truck already waiting keeps its wait (reason and remark are updated). */
function waitBegin_(o) {
  return withLock_(() => {
    const plate = normPlate(o.plate);
    if (!plate) fail_('BAD', 'Truck number is needed.', 'សូមវាយលេខឡាន។');
    const r = waitReason_(o.reason);
    if (!r) fail_('BAD', 'Choose the reason.', 'សូមជ្រើសមូលហេតុ។');
    const tripId = o.tripId || waitTripOf_(plate);
    const sh = waitSheet_(), cur = waitRows_().filter(w => !w.ended && (w.plate === plate || (tripId && w.trip === tripId)))[0];
    const voice = o.voice ? saveVoice_(o.voice, 'wait_' + plate) : '';
    if (cur) {
      sh.getRange(cur.row, 6, 1, 3).setValues([[r.en, String(o.remark || '').slice(0, 500) || cur.remark, voice || cur.voice]]);
      return { id: cur.id, started: cur.started, existed: true, tripId: cur.trip };
    }
    const at = now_(), id = 'W' + fmt_(at, 'yyMMddHHmmss') + String(Math.floor(Math.random() * 90) + 10);
    const rowVals = [id, ymd_(at), String(o.wh || ''), plate, tripId, r.en, String(o.remark || '').slice(0, 500), voice, at, '', '', o.source || '', o.by || '', ''];
    const n = sh.getLastRow() + 1;
    plateText_(sh, n, 1, [4]);
    sh.getRange(n, 1, 1, W_COLS.length).setValues([rowVals]);
    return { id: id, started: at.getTime(), existed: false, tripId: tripId };
  });
}
/** Stop the running wait of a trip / plate (Start Loading, or by hand). */
function waitEndFor_(tripId, plate, how) {
  const list = waitRows_().filter(w => !w.ended && ((tripId && w.trip === tripId) || (plate && w.plate === normPlate(plate))));
  if (!list.length) return 0;
  const sh = waitSheet_(), at = now_();
  list.forEach(w => { sh.getRange(w.row, 10, 1, 2).setValues([[at, Math.max(0, Math.round((at.getTime() - w.started) / 60000))]]); });
  return list.length;
}
function waitInfo_(p) {
  const wh = String(p.w || '').trim();
  if (!wh || waitKey_(wh) !== String(p.k || '')) fail_('LINK', 'This QR is not valid.', 'QR នេះមិនត្រឹមត្រូវទេ។');
  return { wh: wh, reasons: waitReasonsFor_({}) };
}
function waitSave_(p) {
  const i = waitInfo_(p);
  const res = waitBegin_({ wh: i.wh, plate: p.plate, reason: p.reason, remark: p.remark, voice: p.voice, source: 'Wall QR' });
  return { ok: true, started: res.started, existed: res.existed, linked: !!res.tripId };
}
function waitStart_(p, user) {
  if (['admin', 'supervisor', 'logistics', 'warehouse', 'driver'].indexOf(user.roleKey) < 0) fail_('DENIED', 'Your role (' + (user.role || 'none') + ') cannot record waiting.', 'តួនាទីរបស់អ្នកមិនអាចកត់ត្រាការរង់ចាំបានទេ។');
  const tripId = String(p.tripId || '');
  const rows = tripId ? rowsWhere_('trip', [tripId]) : [];
  if (!rows.length) fail_('NOTFOUND', 'That trip was not found.', 'រកមិនឃើញជើងដឹកនោះទេ។');
  const st0 = tripState(rows);
  if (st0.gateOut != null || st0.canceled) fail_('BAD', 'This truck already left or the trip is canceled, so it cannot wait at the warehouse.', 'ឡានបានចេញរួច ឬជើងដឹកត្រូវបានលុបចោល មិនអាចកត់ត្រារង់ចាំបានទេ។');
  const wh = String(p.wh || '') || (st0.wh || '');
  const res = waitBegin_({ wh: wh, plate: rows[0].plate, tripId: tripId, reason: p.reason, remark: p.remark, voice: p.voice, source: 'App', by: user.email });
  return { ok: true, started: res.started, existed: res.existed };
}
function waitEnd_(p, user) {
  if (['admin', 'supervisor', 'logistics', 'warehouse'].indexOf(user.roleKey) < 0) fail_('DENIED', 'Your role (' + (user.role || 'none') + ') cannot stop waiting.', 'តួនាទីរបស់អ្នកមិនអាចបញ្ចប់ការរង់ចាំបានទេ។');
  return { ok: true, ended: waitEndFor_(String(p.tripId || ''), '', 'Manual') };
}
/** The wall QR links, one per warehouse entrance code (print page in More). */
function waitQr_() {
  const m = master_(), codes = (m.whEntr && m.whEntr.length ? m.whEntr : m.warehouses).filter(Boolean).map(String);
  return { list: Array.from(new Set(codes)).map(c => ({ wh: c, name: (m.whNames || {})[c] || '', k: waitKey_(c) })) };
}
/** Telegram once per wait that reached 30 minutes (called from checkDelays every 10 minutes). */
function waitAlerts_() {
  const sh = waitSheet_(), now = Date.now(), msgs = [];
  waitRows_().filter(w => !w.ended && !w.alerted && now - w.started >= WAIT_ALERT_MIN * 60000).forEach(w => {
    msgs.push('⏳ ' + w.plate + ' waiting ' + Math.round((now - w.started) / 60000) + ' min' + (w.wh ? ' at ' + w.wh : '') + ' · ' + w.reason + (w.remark ? ' · ' + w.remark : '') + (w.voice ? ' · 🎙 ' + w.voice : '') + (w.trip ? ' · trip ' + w.trip : ''));
    sh.getRange(w.row, 14).setValue('Yes');
  });
  if (msgs.length) telegram_(msgs.join('\n'));
}

function audit_(email, action, key, trip, field, oldV, newV, reason) {
  sheet_(SH.AUDIT).appendRow([now_(), email, action, key, trip, field, oldV, newV, reason]);
}

// ---------------------------------------------------------------- Users (Admin)
const ROLES = ['Security', 'Logistics', 'Warehouse', 'Driver', 'Supervisor', 'Admin'];
function usersList_() { return { users: users_(), roles: ROLES }; }
function setUser_(p, user) {
  const email = String(p.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail_('BAD', 'Type a valid email.', 'សូមវាយអ៊ីមែលត្រឹមត្រូវ។');
  const role = String(p.role || '').trim();
  if (role && ROLES.indexOf(role) < 0 && role !== 'LT') fail_('BAD', 'Unknown role.');
  if (email === user.email && role !== 'Admin') fail_('BAD', 'You cannot remove your own Admin role.', 'អ្នកមិនអាចដកតួនាទី Admin ពីខ្លួនឯងបានទេ។');
  return withLock_(() => {
    const fuel = usersSheet_();
    if (fuel) return setFuelUser_(fuel, email, role, p.name, user);
    const sh = sheet_(SH.USERS);
    const t = table_(SH.USERS);
    const e = col_(t.head, 'EMAIL'), n = col_(t.head, 'NAME'), r = col_(t.head, 'ROLE'), uid = col_(t.head, 'UID');
    const i = t.rows.findIndex(x => String(x[e]).trim().toLowerCase() === email);
    if (i >= 0) {
      const old = text_(t.rows[i][r]);
      sh.getRange(i + 2, r + 1).setValue(role);
      if (p.name != null && n >= 0) sh.getRange(i + 2, n + 1).setValue(String(p.name).trim());
      audit_(user.email, 'User role', '', '', email, old, role, 'Users screen');
    } else {
      const row = new Array(t.head.length).fill('');
      const next = t.rows.reduce((m, x) => Math.max(m, Number(x[uid]) || 0), 0) + 1;
      if (uid >= 0) row[uid] = next;
      row[e] = email; if (n >= 0) row[n] = String(p.name || '').trim(); row[r] = role;
      sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
      audit_(user.email, 'User added', '', '', email, '', role, 'Users screen');
    }
    CacheService.getScriptCache().remove('users_v2');
    return usersList_();
  });
}

/** Users screen with the shared list: sets the one Role column; a new person gets Active = Yes and ដឹកជញ្ជូន ticked. */
function setFuelUser_(sh, email, role, name, user) {
  const t = tableOf_(sh);
  const c = n => t.head.indexOf(n);
  const e = c('Email'), rc = c('Role');
  if (rc < 0) fail_('SETUP', 'The Users tab has no Role column.');
  const value = role ? role.toLowerCase() : 'user';
  const i = t.rows.findIndex(x => String(x[e]).trim().toLowerCase() === email);
  if (i >= 0) {
    const old = text_(t.rows[i][rc]);
    sh.getRange(i + 2, rc + 1).setValue(value);
    if (c(TRANSPORT_COL) >= 0 && role && !yes_(t.rows[i][c(TRANSPORT_COL)])) sh.getRange(i + 2, c(TRANSPORT_COL) + 1).setValue(true);
    audit_(user.email, 'User role', '', '', email, old, value, 'Users screen');
  } else {
    const row = new Array(t.head.length).fill('');
    row[e] = email; row[rc] = value;
    if (c('Name') >= 0) row[c('Name')] = String(name || '').trim();
    if (c('Active') >= 0) row[c('Active')] = 'Yes';
    if (c(TRANSPORT_COL) >= 0) row[c(TRANSPORT_COL)] = true;
    sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    audit_(user.email, 'User added', '', '', email, '', value, 'Users screen');
  }
  CacheService.getScriptCache().remove('users_v2');
  return usersList_();
}

// ---------------------------------------------------------------- Data quality report (read only: nothing is fixed automatically)
function quality_() {
  const rows = tailRows_(OPS_ROWS);
  const groups = groupTrips_(rows);
  const issues = [];
  const add = (type, trip, en, kh) => issues.push({ type: type, trip: trip, en: en, kh: kh });
  Object.keys(groups).forEach(id => {
    const rs = groups[id].slice().sort((a, b) => a.row - b.row);
    const st = tripState(rs);
    if (st.gateIn == null) add('NO_GATE_IN', id, 'No Gate In record.', 'គ្មានការកត់ត្រា ចូលថ្លឹង។');
    const plates = Array.from(new Set(rs.map(r => r.plate).filter(Boolean)));
    if (plates.length > 1) add('PLATES', id, 'More than one truck on one trip: ' + plates.join(', ') + '.', 'ឡានច្រើនជាងមួយនៅលើជើងដឹកតែមួយ: ' + plates.join(', ') + '។');
    const t = {};
    rs.forEach(r => { if (r.code && t[r.code] == null) t[r.code] = r.time; });
    for (let a = 1; a <= 7; a++) for (let b = a + 1; b <= 7; b++) {
      if (t[a] && t[b] && t[b] < t[a]) { add('ORDER', id, EV[b].en + ' is earlier than ' + EV[a].en + '.', EV[b].kh + ' មុនម៉ោង ' + EV[a].kh + '។'); a = 8; break; }
    }
    rs.forEach((r, i) => {
      const prev = rs.slice(0, i).find(x => x.code === r.code && x.dn === r.dn && Math.abs(x.time - r.time) < DUPLICATE_MINUTES * 60000);
      if (prev && r.code) add('REPEAT', id, EV[r.code].en + ' recorded twice within ' + DUPLICATE_MINUTES + ' minutes (' + prev.key + ', ' + r.key + ').', EV[r.code].kh + ' កត់ត្រាពីរដងក្នុង ' + DUPLICATE_MINUTES + ' នាទី។');
    });
    rs.filter(r => (r.code === 9 || r.code === 8) && r.dn && !rs.some(x => x.code === 2 && x.dn === r.dn)).forEach(r => add('NO_PICKUP', id, 'DN ' + r.dn + ' has ' + EV[r.code].en + ' but no Arrival-Pickup DN.', 'DN ' + r.dn + ' មាន ' + EV[r.code].kh + ' ប៉ុន្តែគ្មាន ដល់កន្លែងចែកបុង។'));
    if (!st.closed && st.last && Date.now() - st.last.time > 2 * 86400000 && st.dnList.length) add('STALE', id, 'Still open after 2 days (' + st.openDns.join(', ') + ').', 'នៅបើកលើសពី 2 ថ្ងៃ (' + st.openDns.join(', ') + ')។');
  });
  const far = farRows_(rows);
  rows.filter(r => far[r.row]).forEach(r => add('FAR', r.trip, EV[r.code].en + ' for DN ' + r.dn + ' was recorded ' + far[r.row] + ' km from the customer site.', EV[r.code].kh + ' DN ' + r.dn + ' កត់ត្រាឆ្ងាយពីទីតាំងអតិថិជន ' + far[r.row] + ' គ.ម។'));
  return { issues: issues.slice(0, 500), total: issues.length, checkedRows: rows.length };
}

// ---------------------------------------------------------------- Driver trip links (no sign-in)
function linkSecret_() { const s = prop_('LINK_SECRET'); if (!s) fail_('SETUP', 'Run setup() once in Apps Script.'); return s; }
function driverLinkToken_(tripId) { return b64url_(Utilities.computeHmacSha256Signature('drv|' + tripId, linkSecret_())).slice(0, 22); }
function checkDriverLink_(p, allowClosed) {
  const tripId = String(p.t || '').trim();
  if (!tripId || String(p.k || '') !== driverLinkToken_(tripId)) fail_('LINK', 'This link is not valid.', 'តំណនេះមិនត្រឹមត្រូវ។');
  let rows = rowsWhere_('trip', [tripId]);
  if (!rows.length) fail_('LINK', 'This trip was not found.', 'រកមិនឃើញជើងដឹកនេះ។');
  const dns = Array.from(new Set(rows.map(r => r.dn).filter(Boolean)));
  const done = dns.length ? doneSet_(dnsInfo_(dns, rowsWhere_('dn', dns), plan_())) : {};
  const st = tripState(rows, done);
  if (st.closed && !allowClosed) fail_('LINK_CLOSED', 'This trip is finished. Thank you!', 'ជើងដឹកនេះបានបញ្ចប់ហើយ។ សូមអរគុណ!');
  if (st.gateIn && Date.now() - st.gateIn > DRIVER_LINK_DAYS * 86400000) fail_('LINK', 'This link has expired.', 'តំណនេះផុតកំណត់ហើយ។');
  return { tripId: tripId, rows: rows, st: st, done: done };
}
function driverTrip_(p) {
  const c = checkDriverLink_(p, true);   // a finished trip still opens (rating QR, site rating), but records nothing
  const idx = tripsSheetIndex_();
  const s = tripSummary_(c.tripId, c.rows, idx, c.done);
  const rated = {};
  xrows_(XT.SRATE).forEach(r => { if (String(r['Trip ID']) === c.tripId) rated[normDn(r.DN)] = 1; });
  return { trip: { id: s.id, plate: s.plate, driver: s.driver, round: s.round, stage: s.stage, gateOut: s.gateOut, closed: s.closed, dns: s.dns }, stages: STAGES, legs: LEG,
    rate: rateLinks_(c.tripId, c.rows), siteRated: Object.keys(rated), sites: dnSites_(s.dns, plan_()) };
}
function driverRecord_(p) {
  const c = checkDriverLink_(p);
  const code = Number(p.code);
  // 9-step flow (22 Nov 2026): the driver link also records Start / Finish unloading and Canceled for a DN.
  if ([8, 9, 11, 12, 13].indexOf(code) < 0 && !(code === 10 && (p.dns || []).length)) fail_('DENIED', 'This link can record only the delivery steps of its DNs.', 'តំណនេះកត់ត្រាបានតែជំហានដឹកជញ្ជូនរបស់ DN ប៉ុណ្ណោះ។');
  const type = tripTruckType_(c.rows[0].plate, p.dns);
  const allowed = allowed_();
  return saveEvent_(Object.assign({}, p, { tripId: c.tripId, plate: '' }), { email: 'driver-link', recorder: truckLabel_(type, String(allowed[code] || '').split('|').map(s => s.trim())) });
}

/** Customer site location for each DN of a trip (DN → "lat,long"), for the driver's map (Kim's D2 B, 23 Nov 2026). */
function dnSites_(dns, plan) {
  let sites = {};
  try { sites = sites_(); } catch (e) { return {}; }
  const out = {};
  (dns || []).forEach(d => { const id = (plan[d.dn] || {}).custId || custIdOf(d.cust); if (id && sites[id]) out[d.dn] = sites[id].latlong; });
  return out;
}

/** Customer rating links (DN → key) for the DNs delivered on this trip. */
function rateLinks_(tripId, rows) {
  const out = {};
  rows.forEach(r => { if (r.code === 9 && r.dn) out[r.dn] = rateToken_(r.dn, tripId); });
  return out;
}


// ---------------------------------------------------------------- Loading queue (Kim, 3 Dec 2026)
/**
 * Every Load truck gets a queue number at the 1st weigh (printed on a label at the scale). One queue per day, numbers 1, 2, 3...
 * The warehouse presses "Call" on the next truck and picks the warehouse; the driver's QR page and the TV board show it.
 * Tab "Loading Queue": Date, No., Truck No., Driver's Name, Ticket, Trip, Issued, Called, Warehouse, Status (blank = waiting, Skipped).
 */
const Q_COLS = ['Date', 'No.', 'Truck No.', "Driver's Name", 'Ticket', 'Trip', 'Issued', 'Called', 'Warehouse', 'Status'];
function queueSheet_() {
  let sh = ss_().getSheetByName('Loading Queue');
  if (!sh) {
    sh = ss_().insertSheet('Loading Queue');
    sh.getRange(1, 1, 1, Q_COLS.length).setValues([Q_COLS]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(2, 3, 1000, 1).setNumberFormat('@');
  }
  return sh;
}
function queueToken_(date, no) { return b64url_(Utilities.computeHmacSha256Signature('q|' + date + '|' + no, linkSecret_())).slice(0, 16); }
function queueBoardKey_() { return b64url_(Utilities.computeHmacSha256Signature('qboard', linkSecret_())).slice(0, 16); }
/** Number for a truck that just weighed in. The same ticket (or the same truck still waiting) gets its number again. */
function queueIssue_(plate, driver, ticket, tripId) {
  try {
    return withLock_(() => {
      const sh = queueSheet_(), today = ymd_(now_());
      const n = sh.getLastRow() - 1;
      const v = n > 0 ? sh.getRange(2, 1, n, Q_COLS.length).getValues() : [];
      let max = 0, hit = null;
      v.forEach((r, i) => {
        if (text_(r[0]).slice(0, 10) !== today) return;
        max = Math.max(max, Number(r[1]) || 0);
        if (normPlate(r[2]) === plate && (ticket ? String(r[4]) === ticket : !r[7] && !r[9])) hit = { row: i + 2, no: Number(r[1]), issued: timeOf_(r[6]) };
      });
      if (hit) return { date: today, no: hit.no, plate: plate, k: queueToken_(today, hit.no), at: hit.issued, again: true };
      const no = max + 1, at = now_();
      const row = [today, no, plate, String(driver || '').slice(0, 80), ticket, tripId || '', at, '', '', ''];
      sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
      sh.getRange(sh.getLastRow(), 3).setNumberFormat('@').setValue(plate);
      sh.getRange(sh.getLastRow(), 1).setNumberFormat('@').setValue(today);
      return { date: today, no: no, plate: plate, k: queueToken_(today, no), at: at.getTime() };
    });
  } catch (e) { console.warn('Queue number failed: ' + (e && e.message || e)); return null; }
}
/** Today's and yesterday's rows with their state: waiting / called / done (Gate Out) / skipped. */
function queueRows_() {
  const sh = queueSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const idx = tripsSheetIndex_();
  const from = ymd_(new Date(Date.now() - 86400000));
  const out = [];
  sh.getRange(2, 1, n, Q_COLS.length).getValues().forEach((r, i) => {
    const date = text_(r[0]).slice(0, 10);
    if (date < from) return;
    const t = idx[text_(r[5])];
    const state = r[9] === 'Skipped' ? 'skipped' : t && t.gateOut ? 'done' : r[7] ? 'called' : 'waiting';
    out.push({ row: i + 2, date: date, no: Number(r[1]), plate: normPlate(r[2]), driver: text_(r[3]), trip: text_(r[5]), issued: timeOf_(r[6]), called: timeOf_(r[7]), wh: text_(r[8]), state: state });
  });
  return out;
}
const qLive_ = rows => rows.filter(r => r.state === 'waiting' || r.state === 'called');
const qWaiting_ = rows => rows.filter(r => r.state === 'waiting').sort((a, b) => a.issued - b.issued);
function queueList_(user) {
  const rows = queueRows_();
  return { rows: rows.sort((a, b) => b.issued - a.issued).slice(0, 150), boardKey: queueBoardKey_(), now: Date.now() };
}
/** p = { row, wh } call a waiting truck to a warehouse; { row, undo: true } puts it back; { row, skip: true } removes it (left, no show). */
function queueCall_(p, user) {
  const sh = queueSheet_();
  let row = Number(p.row);
  // Call any truck inside (Kim, 8 Dec 2026): a truck without a queue number (ISI own, unload) gets a row, called at once.
  if (!row && p.trip) {
    const trip = text_(p.trip), wh0 = String(p.wh || '').slice(0, 40).trim();
    if (!wh0) fail_('BAD', 'Pick the warehouse.', 'សូមជ្រើសរើសឃ្លាំង។');
    row = withLock_(() => {
      const n = sh.getLastRow() - 1, today = ymd_(now_());
      const v = n > 0 ? sh.getRange(2, 1, n, Q_COLS.length).getValues() : [];
      let max = 0, hit = 0;
      v.forEach((r, i) => {
        if (text_(r[0]).slice(0, 10) !== today) return;
        max = Math.max(max, Number(r[1]) || 0);
        if (text_(r[5]) === trip) hit = i + 2;
      });
      if (hit) return hit;
      const at = now_(), plate = normPlate(p.plate);
      sh.getRange(sh.getLastRow() + 1, 1, 1, Q_COLS.length).setValues([[today, max + 1, plate, String(p.driver || '').slice(0, 80), '', trip, at, '', '', '']]);
      sh.getRange(sh.getLastRow(), 3).setNumberFormat('@').setValue(plate);
      sh.getRange(sh.getLastRow(), 1).setNumberFormat('@').setValue(today);
      return sh.getLastRow();
    });
  }
  if (!row || row < 2 || row > sh.getLastRow()) fail_('BAD', 'Truck not found in the queue.');
  const v = sh.getRange(row, 1, 1, Q_COLS.length).getValues()[0];
  if (p.skip) { sh.getRange(row, 10).setValue('Skipped'); return { ok: true }; }
  if (p.undo) { sh.getRange(row, 8, 1, 2).setValues([['', '']]); sh.getRange(row, 10).setValue(''); return { ok: true }; }
  const wh = String(p.wh || '').slice(0, 40).trim();
  if (!wh) fail_('BAD', 'Pick the warehouse.', 'សូមជ្រើសរើសឃ្លាំង។');
  sh.getRange(row, 8, 1, 2).setValues([[new Date(), wh]]);
  sh.getRange(row, 10).setValue('');
  return { ok: true, no: Number(v[1]), plate: normPlate(v[2]) };
}
// ---------------------------------------------------------------- Clean-up: trips the scale no longer has (Kim, 8 Dec 2026)
const SCALE_SHEET_DEFAULT = '16Nbz8jK_OdfhQmm_NioVxzzNH6Gpo-qakWZOzBnZ_wc';   // SSK-WEIGHT-SCALE-DATA (SCALE_SHEET_ID property overrides)

/**
 * Picks up finished scale tickets by itself (Kim, 15 Dec 2026): a truck whose 2nd weigh is Done in the Scale sheet but whose Gate Out
 * never reached Delivery (scale PC offline/signed out) gets its Gate Out recorded here. Same call the scale app makes; safe to repeat
 * (ref scale_out_<ticket>). Only tickets weighed out after the trip's Gate In, last 2 days.
 */
function scaleSync_() {
  const sh = SpreadsheetApp.openById(prop_('SCALE_SHEET_ID') || SCALE_SHEET_DEFAULT).getSheetByName('Scale Tickets');
  if (!sh) return { synced: 0 };
  const last = sh.getLastRow();
  if (last < 2) return { synced: 0 };
  const from = Math.max(2, last - 199);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => text_(h));
  const col = (name, alt) => { const i = head.indexOf(name); return i >= 0 ? i : (alt ? head.indexOf(alt) : -1); };
  const iT = col('Ticket No'), iS = col('Status'), iP = col('Truck No'), iC = col('Come to'), iD = col('DN No'), iQ = col('2nd Time'), iN = col('Net');
  if (iT < 0 || iS < 0 || iP < 0 || iQ < 0) return { synced: 0 };
  const rows = sh.getRange(from, 1, last - from + 1, head.length).getValues();
  const idx = tripsSheetIndex_();
  const done = {}; done[STAGES.completed.kh] = 1; done[STAGES.canceled.kh] = 1;
  const user = { email: 'scale-sync', roleKey: 'admin' };
  let n = 0;
  rows.map(r => ({ r: r, t: timeOf_(r[iQ]) })).filter(x => x.t && Date.now() - x.t < 2 * 86400000 && text_(x.r[iS]) === 'Done'
      && (iC < 0 || !/unload/i.test(text_(x.r[iC])))).sort((a, b) => a.t - b.t).forEach(x => {
    const plate = normPlate(x.r[iP]);
    if (!plate) return;
    const open = Object.keys(idx).filter(id => idx[id].plate === plate && idx[id].gateIn && !idx[id].gateOut && !done[idx[id].status]);
    if (!open.length || x.t < Math.max.apply(null, open.map(id => idx[id].gateIn))) return;
    const dns = iD < 0 ? [] : text_(x.r[iD]).split(/[,;\s]+/).filter(Boolean);
    const res = scaleGate_({ kind: 'out', plate: plate, ticket: text_(x.r[iT]), net: iN < 0 ? 0 : Number(x.r[iN]) || 0, dns: dns }, user);
    if (res && res.tripId) n++;
  });
  // A truck weighed in at the scale whose Gate In never reached Delivery (for example a 2-character plate refused
  // before 17 Dec 2026): open the trip now, once per ticket (Kim, 17 Dec 2026).
  const i1 = col('1st Time'), iW = col('1st Weight (kg)'), iDr = col('Driver'), iCo = col('Company');
  if (i1 >= 0) rows.map(r => ({ r: r, t: timeOf_(r[i1]) })).filter(x => x.t && Date.now() - x.t < 86400000 && text_(x.r[iS]) === 'Open'
      && iC >= 0 && /load/i.test(text_(x.r[iC])) && !/unload/i.test(text_(x.r[iC]))).sort((a, b) => a.t - b.t).forEach(x => {
    const plate = normPlate(x.r[iP]);
    if (!plate) return;
    const seen = Object.keys(idx).some(id => idx[id].plate === plate && idx[id].gateIn && idx[id].gateIn >= x.t - 10 * 60000);
    if (seen) return;
    try {
      const res = scaleGate_({ kind: 'in', plate: plate, ticket: text_(x.r[iT]), kg: iW < 0 ? 0 : Number(String(x.r[iW]).replace(/,/g, '')) || 0, driver: iDr < 0 ? '' : text_(x.r[iDr]), company: iCo < 0 ? '' : text_(x.r[iCo]) }, user);
      if (res && res.tripId && !res.existed) { n++; idx[res.tripId] = { plate: plate, gateIn: Date.now(), status: STAGES.waiting.kh }; }
    } catch (e) { console.error('scale gate in recover: ' + e); }
  });
  return { synced: n };
}
/** Plates that have a scale ticket still Open (on site, waiting for the 2nd weigh). */
function scaleOpenPlates_() {
  const sh = SpreadsheetApp.openById(prop_('SCALE_SHEET_ID') || SCALE_SHEET_DEFAULT).getSheetByName('Scale Tickets');
  if (!sh) throw new Error('SSK-WEIGHT-SCALE-DATA has no "Scale Tickets" tab.');
  const t = tableOf_(sh);
  const iS = t.head.indexOf('Status'), iP = t.head.indexOf('Truck No');
  if (iS < 0 || iP < 0) throw new Error('"Scale Tickets" needs the headers Status and Truck No.');
  const out = {};
  t.rows.forEach(r => { if (text_(r[iS]) === 'Open' && r[iP]) out[normPlate(r[iP])] = 1; });
  return out;
}
/** Trucks inside the Delivery app (Gate In, no Gate Out, not completed/canceled) whose plate is not on the scale's Open list. */
function staleTrips_() {
  const open = scaleOpenPlates_();
  const idx = tripsSheetIndex_();
  const done = {}; done[STAGES.completed.kh] = 1; done[STAGES.canceled.kh] = 1;
  const inside = Object.keys(idx).filter(id => idx[id].gateIn && !idx[id].gateOut && !done[idx[id].status]);
  const stale = inside.filter(id => !open[idx[id].plate]).sort((a, b) => idx[a].gateIn - idx[b].gateIn);
  return { inside: inside.length, scaleOpen: Object.keys(open).length, trips: stale.map(id => ({ id: id, plate: idx[id].plate, gateIn: idx[id].gateIn })) };
}
/** Cancels every stale trip (the list is worked out again here, so the phone cannot name other trips). Each is a normal Cancel with a remark. */
function staleClose_(p, user) {
  const open = scaleOpenPlates_();
  if (!Object.keys(open).length) fail_('SETUP', 'The scale list came back empty, so nothing was closed.');
  const list = staleTrips_().trips.slice(0, 80);
  let n = 0;
  list.forEach(x => {
    record_({ code: 10, tripId: x.id, remark: 'Not on the scale pending list (clean-up ' + ymd_(now_()) + ')', ref: 'stale_' + x.id }, user);
    n++;
  });
  try { CacheService.getScriptCache().remove('home_waiting'); } catch (e) { /* cache only */ }
  return { closed: n, plates: list.map(x => x.plate) };
}

/** Driver page (QR on the label): position in line, or the warehouse that called the truck. */
function queueStatus_(p) {
  const date = String(p.d || ''), no = Number(p.n);
  if (!date || !no || String(p.k || '') !== queueToken_(date, no)) fail_('LINK', 'This link is not valid.', 'តំណនេះមិនត្រឹមត្រូវ។');
  const rows = queueRows_(), me = rows.filter(r => r.date === date && r.no === no)[0];
  if (!me) fail_('LINK', 'This ticket was not found.', 'រកមិនឃើញសំបុត្រនេះ។');
  const w = qWaiting_(rows);
  const pos = me.state === 'waiting' ? w.findIndex(r => r.no === no && r.date === date) + 1 : 0;
  const called = rows.filter(r => r.state === 'called').sort((a, b) => b.called - a.called).slice(0, 6);
  return { no: no, plate: me.plate, state: me.state, wh: me.wh, issued: me.issued, called: me.called, pos: pos, waiting: w.length, now: Date.now(),
    calling: called.map(r => ({ no: r.no, wh: r.wh })) };
}
/** TV board: waiting trucks in order and the trucks that were called. */
function queueBoard_(p) {
  if (String(p.k || '') !== queueBoardKey_()) fail_('LINK', 'This link is not valid.', 'តំណនេះមិនត្រឹមត្រូវ។');
  const rows = queueRows_();
  return { now: Date.now(),
    waiting: qWaiting_(rows).map(r => ({ no: r.no, plate: r.plate, issued: r.issued })),
    called: rows.filter(r => r.state === 'called').sort((a, b) => b.called - a.called).slice(0, 12).map(r => ({ no: r.no, plate: r.plate, wh: r.wh, called: r.called })) };
}
