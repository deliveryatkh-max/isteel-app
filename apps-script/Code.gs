/**
 * Fuel Refill App – Google Sheets backend (Apps Script web app).
 * The Netlify front end POSTs {action, token, payload} here as text/plain JSON.
 * Data lives in the sheets of the spreadsheet this script is bound to.
 */

const SHEETS = {
  REFILL: 'Fuel Refill',
  TYPES: 'Type of Refill',
  DRIVER_TRUCK: 'Driver & Truck',   // one row per driver; CODE = the driver's usual truck
  TRUCK: 'Truck',                   // one row per plate: company, type, weights, Odometer Broken? (Kim, 8 Nov 2026)
  EQUIPMENT: 'Equipment',
  USERS: 'Users',
  SETTINGS: 'Settings',
  PHOTO_CHECK: 'Photo Check',
  ADS: 'Ads',
};

// Column headers in the "Fuel Refill" sheet. Columns are found by header text, so order can change.
const COL = {
  ID_FR: 'ID_FR',
  TYPE: 'ចាក់សាំងសម្រាប់៖',
  PLATE: 'ផ្លាកលេខឡាន',
  DRIVER: 'ឈ្មោះតៃកុង',
  ODO_PHOTO: 'រូបថតកុងទ័រឡាន',
  KM: 'លេខកុងទ័រ (Km)',
  PUMP_PHOTO: 'រូបថតកុងទ័រសាំង',
  LITRES: 'ចំនួនចាក់ (លីត្រ)',
  SIGNATURE: 'ហត្ថលេខា',
  NOTE: 'សំគាល់',
  ID: 'ID',
  DATE: 'Date of Record',
  DATETIME: 'Date & Time of Record',
  LATLONG: 'LatLong',
  USER: 'User',
  STATUS: 'Review Status',
  REVIEWED_BY: 'Reviewed By',
  REVIEWED_AT: 'Reviewed At',
  HOUR: 'Hour Meter',
  HOUR_PHOTO: 'Hour Meter Photo',
  UPDATED_AT: 'Updated At',
  // Report menu (Kim, 12 Nov 2026): "Posted SAP" button. Added at the end of the sheet the first time it is used.
  SAP_STATUS: 'SAP Status',
  SAP_BY: 'SAP Posted By',
  SAP_AT: 'SAP Posted At',
  SAP_DOC: 'Doc No.',   // SAP Material document typed when marking Posted SAP (Kim, 17 Nov 2026)
};
const SAP_POSTED = 'Posted SAP';

// Columns in the "Driver & Truck" sheet used for the dropdowns.
const DT_DRIVER = 'ឈ្មោះតៃកុង';
const DT_PLATE = 'CODE';
const MIN_KM = 1000;
// "Odometer Broken?" column in Driver & Truck: Yes = this truck's odometer is broken.
const DT_BROKEN = /odometer\s*broken/i;

const STATUS_OK = 'ត្រឹមត្រូវ';
const STATUS_BAD = 'មិនត្រឹមត្រូវ';
const PHOTO_FOLDER_NAME = 'Fuel Refill_Images (Web App)';

// ---------- HTTP entry points ----------

function doGet() {
  return json_({ ok: true, app: 'Fuel Refill API' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const action = ACTIONS[req.action];
    // Signed in with Google but not (yet) in the Users sheet: these two only need the sign-in.
    if (req.action === 'requestAccess') return json_({ ok: true, data: requestAccess_(req.token, req.payload || {}) });
    if (req.action === 'requestForm') return json_({ ok: true, data: requestForm_(req.token) });
    if (req.action === 'findEmployee') return json_({ ok: true, data: findEmployee_(req.token, req.payload || {}) });
    if (req.action === 'pwLogin') return json_({ ok: true, data: pwLogin_(req.payload || {}) });   // no sign-in yet: Employee ID + password
    if (req.action === 'loginBg') return json_({ ok: true, data: loginBg_(req.payload || {}) });   // sign-in screen picture
    if (!action) throw new Error('Unknown action: ' + req.action);
    if (req.action === 'home') ensureAppColumns_();
    const user = authenticate_(req.token);
    // Each app checks its own tick box in the Users sheet (admins can open everything).
    const app = ACTION_APP[req.action];
    if (app && !canUse_(user, app)) throw new Error('NOACCESS: ' + user.email + ' has no access to ' + appTitle_(app) + '. Ask the admin to tick it in the Users sheet.');
    if (ACTION_MENU[req.action] && menuOff_(user, ACTION_MENU[req.action])) throw new Error('NOACCESS: this menu is switched off for ' + user.email + '. Ask the admin to tick it in 👥 Users › Menus. / ម៉ឺនុយនេះត្រូវបានបិទ។');
    const out = { ok: true, data: action(req.payload || {}, user) };
    if (user.session) out.session = user.session;   // the apps save it in place of the Google sign-in
    return json_(out);
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

const ACTIONS = {
  config: getConfig_,
  submit: submitRefill_,
  update: updateRefill_,
  mine: listMine_,
  all: listAll_,
  review: reviewRefill_,
  photo: getPhoto_,
  thumbs: getThumbs_,
  readPhoto: readPhoto_,
  transcribe: transcribe_,
  dashboard: dashboardData_,
  dashboardSave: dashboardSave_,
  home: homeApps_,
  ads: listAds_,
  adMedia: adMedia_,
  adSave: saveAd_,
  adDelete: deleteAd_,
  adSeen: adSeen_,
  adQuick: adQuick_,
  adManager: adManager_,
  adSettings: adSettingsSave_,
  adStats: adStats_,
  umList: umList_,
  umSave: umSave_,
  umBulk: umBulk_,
  umApps: umApps_,
  umDept: umDeptSave_,
  umOt: umOt_,
  umOtSave: umOtSave_,
  umPhoto: umPhoto_,
  umMenus: umMenus_,
  umStock: umStock_,
  umPassword: umPassword_,
  pwChange: pwChange_,
  umInfoReopen: umInfoReopen_,
  loginBgSave: loginBgSave_,
  usagePing: usagePing_,
  myPhoto: myPhoto_,
  pushKey: pushKey_,
  pushSave: pushSave_,
  pushOff: pushOff_,
  annSend: annSend_,
  annList: annList_,
  usageData: usageData_,
  teamInit: teamInit_,
  teamFind: teamFind_,
  teamResign: teamResign_,
  teamNew: teamNew_,
  teamVacancy: teamVacancy_,
  myInfoSave: myInfoSave_,
  otAdmin: otAdmin_,
  otMonthInit: otMonthInit_,
  otMonth: otMonth_,
  otMine: otMine_,
  otMonthConfirm: otMonthConfirm_,
  otMonthDecide: otmDecide_,
  otMonthDecideBulk: otmDecideBulk_,
  otPending: otPending_,
  otPlanInit: otPlanInit_,
  otPlanSave: otPlanSave_,
  otPlanRange: otPlanRange_,
  calMy: calMy_,
  otPlanBulk: otPlanBulk_,
  otPlanCompare: otPlanCompare_,
  otMonthCheck: otMonthCheck_,
  otMonthSheet: otMonthSheet_,
  otFix: otFix_,
  otSettings: otSettings_,
  otSettingsSave: otSettingsSave_,
  saver: fuelSaver_,
  sapPost: sapPost_,
  reportCols: reportColsSave_,
  fbSave: fbSave_,
  tasksList: tasksList_,
  tasksSettings: tasksSettingsSave_,
  tasksConnect: tasksConnect_,
  tasksTest: tasksTest_,
  tasksUpdate: tasksUpdate_,
  tasksAdd: tasksAdd_,
  tasksSendMail: tasksSendMail_,
  trkSave: trkSave_,
  trkLog: trkLog_,
  trkUpload: trkUpload_,
  trkVerify: trkVerify_,
  trkDemo: trkDemo_,
};

// ---------- Home menu: which apps each user can open ----------
// One tick box column per app in the Users sheet. Keys match the tiles in web/home.js.
const HOME_APPS = [
  { key: 'fuel', col: 'ចាក់សាំង' },
  { key: 'transport', col: 'ដឹកជញ្ជូន' },
  { key: 'overtime', col: 'ថែមម៉ោង' },
  // New Location removed (Kim, 28 Nov 2026): its sheet column is no longer read.
  { key: 'dashboard', col: 'Dashboard' },
  { key: 'meeting', col: 'ប្រជុំ' },
  { key: 'incident', col: 'គ្រោះថ្នាក់' },
  { key: 'inbound', col: 'ទទួលទំនិញ' },
  { key: 'stockcount', col: 'ការរាប់ស្តុក' },
  { key: 'dataentry', col: 'បញ្ចូលទិន្នន័យ' },
  { key: 'safety', col: 'សុវត្ថិភាព' },
  { key: 'scale', col: 'ជញ្ជីង' },
  { key: 'calendar', col: 'ប្រតិទិន' },   // holidays + my OT by day (Kim, 12 Dec 2026), ticked for everyone
];
// Ticked for every user by default (Kim, 10 Oct 2026). Dashboard stays for reviewers and admins.
// Incident Report: anyone can report, so it starts ticked too (Kim, 25 Oct 2026); untick to hide it.
// Inbound (goods receipt) is not a default: tick ទទួលទំនិញ for the warehouse staff who receive goods.
// Agent Data Entry (weighing tickets to Excel, 31 Oct 2026) is not a default either: tick បញ្ចូលទិន្នន័យ.
// Safety Walk & 5S (4 Nov 2026) is not a default: tick សុវត្ថិភាព for walkers, area leaders and the safety officer.
// Truck Scale (6 Nov 2026) is not a default: tick ជញ្ជីង for the weighbridge operators.
const DEFAULT_APPS = ['fuel', 'transport', 'overtime', 'incident', 'calendar'];
const ACTION_APP = {
  calMy: 'calendar',
  config: 'fuel', submit: 'fuel', update: 'fuel', mine: 'fuel', all: 'fuel', review: 'fuel', saver: 'fuel', sapPost: 'fuel', reportCols: 'fuel',
  // Ads (ads, adMedia, adSeen) show in every app, so they need no app tick box; the manager actions are admin only.
  dashboard: 'dashboard', dashboardSave: 'dashboard',
};

function appTitle_(key) {
  const a = HOME_APPS.find(x => x.key === key);
  return a ? a.col : key;
}

/** True when the user may open the app. A missing column means the menu isn't set up yet: everyone keeps today's access. */
function canUse_(user, key) {
  if (user.role === 'admin') return true;
  if (user.job === 'guest') return false;   // Guest: no app for now; view-only is the next step (Kim, 9 Dec 2026)
  if (user.apps[key] === undefined) return key === 'dashboard' ? isReviewer_(user) : true;
  return user.apps[key];
}

// Picture mode (Kim, 13 Dec 2026): big pictures + voice for drivers who cannot read. On for every user with the Driver role, the test user 666666, and for anyone whose
// "Picture Mode" cell in the Employee List is TRUE/Yes (an explicit No/FALSE turns it off, even for the test user).
const PIC_TEST_IDS = [];   // test list is empty now (Kim, 13 Dec): picture mode = Driver role or Picture Mode = Yes
function picMode_(user) {
  try {
    if (user.role === 'admin') return false;   // Admin always gets the normal menu (Kim, 13 Dec)
    const id = idText_(user.employeeId || (isIdLogin_(user.email) ? String(user.email).slice(0, -ID_LOGIN.length) : ''));
    if (!id) return false;
    const m = master_(), c = m.col('Picture Mode'), i = rowById_(m, id);
    if (c >= 0 && i >= 0) { const v = String(m.values[i][c] == null ? '' : m.values[i][c]).trim().toLowerCase(); if (v) return ['true', 'yes', 'y', '1'].indexOf(v) >= 0; }
    return user.role === 'driver' || PIC_TEST_IDS.indexOf(id) >= 0;
  } catch (e) { return false; }
}

function homeApps_(p, user) {
  ensureRecapTrigger_();
  ensurePhotoCheckTrigger_();
  ensureTelegramSettings_();
  ensureUserSync_();
  const out = {
    user: { name: user.name, role: user.role, job: user.job || '', dept: user.dept || '', employeeId: user.employeeId || '', mustProfile: !!user.employeeId && !profileDone_(user), pic: picMode_(user), mustPw: isIdLogin_(user.email) && pwMustChange_(String(user.email).slice(0, -ID_LOGIN.length)) },
    menusOff: user.menusOff || [],
    apps: HOME_APPS.map(a => a.key).filter(k => canUse_(user, k)),
  };
  // Reviewers see how many entries wait for them on the Fuel Refill tile.
  if (isReviewer_(user) && canUse_(user, 'fuel')) {
    const n = pendingCount_();
    if (n) out.badges = { fuel: n };
  }
  // 🖼️ Gallery for everyone (switched off in the Gallery Manager's Settings) and the manager for admins (Kim, 30 Oct 2026).
  // adsVersion lets the home menu and every app know when the ads changed.
  out.adsVersion = adsVersion_();
  if (adSettings_().gallery) out.apps.push('gallery');
  // 👥 User Management: admins only, with the number of access requests waiting (Kim, 28 Oct 2026).
  if (isAdmin_(user)) {
    out.apps.push('adsmgr');
    out.apps.push('users');
    const w = umWaiting_();
    if (w) out.badges = Object.assign(out.badges || {}, { users: w });
  }
  return out;
}

/**
 * Adds the app tick box columns to the Users sheet the first time the home menu is opened.
 * Starting values: the DEFAULT_APPS ticked for everyone, Dashboard for reviewers and admins.
 * Also ticks the DEFAULT_APPS once for the users already in the sheet (Script Property APPS_DEFAULT_DONE).
 */
function ensureAppColumns_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEETS.USERS);
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const missing = HOME_APPS.filter(a => header.indexOf(a.col) < 0);
  const props = PropertiesService.getScriptProperties();
  if (!missing.length && props.getProperty('APPS_DEFAULT_DONE')) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const now = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const roleCol = now.indexOf('Role');
    const rows = Math.max(sheet.getLastRow() - 1, 0);
    const roles = !rows ? [] : roleCol >= 0 ? sheet.getRange(2, roleCol + 1, rows, 1).getValues().map(r => String(r[0]).trim().toLowerCase()) : new Array(rows).fill('');
    missing.filter(a => now.indexOf(a.col) < 0).forEach(a => {
      const c = sheet.getLastColumn() + 1;
      sheet.getRange(1, c).setValue(a.col).setFontWeight('bold');
      // Only the rows that exist: blank tick boxes below would count as data and push new rows down the sheet.
      if (rows) sheet.getRange(2, c, rows, 1).insertCheckboxes().setValues(roles.map(r =>
        [DEFAULT_APPS.indexOf(a.key) >= 0 || (a.key === 'dashboard' && accessLevel_(r) !== 'user')]));
    });
    if (!props.getProperty('APPS_DEFAULT_DONE')) {
      const cols = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      if (rows) HOME_APPS.filter(a => DEFAULT_APPS.indexOf(a.key) >= 0).forEach(a => {
        const c = cols.indexOf(a.col) + 1;
        if (c > 0) sheet.getRange(2, c, rows, 1).insertCheckboxes().setValues(roles.map(() => [true]));
      });
      props.setProperty('APPS_DEFAULT_DONE', new Date().toISOString());
    }
  } finally {
    lock.releaseLock();
  }
  delete tableCache_[SHEETS.USERS];
}

// ---------- Auth ----------

/**
 * Checks the sign-in (Google ID token or this app's own session) and returns the matching active user
 * from the Users sheet. A Google sign-in only lasts 1 hour, so it is swapped for a 30-day session that
 * renews itself while the person keeps using the apps. Setting Active to No still blocks them at once.
 */
function authenticate_(token) {
  if (!token) throw new Error('AUTH: Please sign in.');
  let email, session = null;
  const own = readSession_(token);
  if (own) {
    email = own.email;
    if (own.exp - Math.floor(Date.now() / 1000) < SESSION_RENEW_DAYS * 86400) session = makeSession_(email);
  } else {
    const cache = CacheService.getScriptCache();
    const key = 'tok_' + Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
    email = cache.get(key);
    if (!email) {
      const info = verifyToken_(token);
      email = info.email;
      const secondsLeft = Number(info.exp) - Math.floor(Date.now() / 1000);
      if (secondsLeft > 60) cache.put(key, email, Math.min(secondsLeft - 30, 3000));
    }
    session = makeSession_(email);
  }
  const find = () => readTable_(SHEETS.USERS).find(u =>
    String(u['Email']).trim().toLowerCase() === email && isYes_(u['Active']));
  // The user's own row is kept for 60 seconds, so each request does not re-read the whole Users sheet.
  const uc = CacheService.getScriptCache(), ukey = 'usr_' + email;
  let user = null;
  try { const c = uc.get(ukey); if (c) user = JSON.parse(c); } catch (x) {}
  if (!user) {
    user = find();
    if (user) { try { uc.put(ukey, JSON.stringify(user), 60); } catch (x) {} }
  }
  // Not in the copy: Kim may have just typed this Gmail into Employee & Approver.
  if (!user && syncOnMiss_()) user = find();
  if (!user) throw new Error('NOACCESS: ' + email + ' is not allowed to use this app. Ask the admin to add you to the Users sheet.');
  const apps = {};
  HOME_APPS.forEach(a => { if (a.col in user) apps[a.key] = isYes_(user[a.col]); });
  return { email: email, name: user['Name'] || '', role: accessLevel_(user['Role']), job: String(user['Role'] || 'user').trim().toLowerCase(), apps: apps, session: session,
    employeeId: String(user['Employee ID'] || '').trim(), dept: String(user['Department'] || '').trim(),
    menusOff: accessLevel_(user['Role']) === 'admin' ? [] : menuList_(user['Hidden Menus']) };
}

// ---------- Sessions: stay signed in ----------
// Shaped like a Google token (header.body.signature) so the apps read the email and expiry the same way.
// Signed with SESSION_SECRET, which the script creates once in Script Properties; deleting it signs everyone out.
const SESSION_DAYS = 30;
const SESSION_RENEW_DAYS = 15;   // used within the last 15 days: a fresh 30 days is sent back

function sessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SESSION_SECRET');
  if (secret) return secret;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    secret = props.getProperty('SESSION_SECRET');
    if (!secret) {
      secret = Utilities.getUuid() + Utilities.getUuid();
      props.setProperty('SESSION_SECRET', secret);
    }
  } finally {
    lock.releaseLock();
  }
  return secret;
}

const b64url_ = data => Utilities.base64EncodeWebSafe(data).replace(/=+$/, '');
const b64urlText_ = s => Utilities.newBlob(Utilities.base64DecodeWebSafe(s + '==='.slice((s.length + 3) % 4))).getDataAsString();
const SESSION_HEAD = b64url_(JSON.stringify({ alg: 'HS256', typ: 'STEEL' }));

function sessionSig_(text) {
  return b64url_(Utilities.computeHmacSha256Signature(text, sessionSecret_()));
}

function makeSession_(email) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64url_(Utilities.newBlob(JSON.stringify({ email: email, iat: now, exp: now + SESSION_DAYS * 86400 })).getBytes());
  return SESSION_HEAD + '.' + body + '.' + sessionSig_(SESSION_HEAD + '.' + body);
}

/** This app's own session: returns {email, exp}, null for a Google token, or throws AUTH when expired or tampered with. */
function readSession_(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_HEAD) return null;
  if (sessionSig_(parts[0] + '.' + parts[1]) !== parts[2]) throw new Error('AUTH: Sign-in expired. Please sign in again.');
  const body = JSON.parse(b64urlText_(parts[1]));
  if (!(body.exp * 1000 > Date.now())) throw new Error('AUTH: Sign-in expired. Please sign in again.');
  return { email: String(body.email).toLowerCase(), exp: body.exp };
}

/** Checks a Google Sign-In ID token with Google; returns its details with a lower-case email. */
function verifyToken_(token) {
  if (!token) throw new Error('AUTH: Please sign in.');
  const res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('AUTH: Sign-in expired. Please sign in again.');
  const info = JSON.parse(res.getContentText());
  const clientId = getSetting_('GOOGLE_CLIENT_ID');
  if (!clientId || info.aud !== clientId) throw new Error('AUTH: Sign-in is not set up for this app.');
  if (String(info.email_verified) !== 'true') throw new Error('AUTH: Google email is not verified.');
  info.email = String(info.email).toLowerCase();
  return info;
}

// ---------- Sign in with Employee ID + password (Kim, 28 Nov 2026) ----------
// For staff without a Gmail. The login is kept as "<Employee ID>@id.isteel" in the person's Email cell, so every app
// treats it like one more Gmail (Users copy, app ticks, Active, menus) with no change in the other scripts.
// The password itself is never stored: only a salted hash (HMAC-SHA256, 1000 rounds, with a secret pepper PW_PEPPER made
// once in Script Properties) in Script Property PWH_<ID>. Deleting PW_PEPPER makes every password invalid.
// 5 wrong tries on one ID lock it for 15 minutes. Admins set, change or remove passwords in 👥 Users.
const ID_LOGIN = '@id.isteel';
const idLogin_ = id => idText_(id) + ID_LOGIN;
const isIdLogin_ = email => String(email || '').toLowerCase().slice(-ID_LOGIN.length) === ID_LOGIN;
const PW_FAILS = 5, PW_LOCK_S = 900;

function pwPepper_() {
  const props = PropertiesService.getScriptProperties();
  let v = props.getProperty('PW_PEPPER');
  if (v) return v;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    v = props.getProperty('PW_PEPPER');
    if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('PW_PEPPER', v); }
  } finally { lock.releaseLock(); }
  return v;
}
function pwHash_(pw, salt) {
  const key = Utilities.newBlob(pwPepper_() + ':' + salt).getBytes();
  let h = Utilities.computeHmacSha256Signature(Utilities.newBlob(String(pw)).getBytes(), key);
  for (let k = 0; k < 1000; k++) h = Utilities.computeHmacSha256Signature(h, key);
  return b64url_(h);
}
function pwRule_(pw) {
  pw = String(pw || '');
  if (pw.length < 6) throw new Error('Password needs at least 6 characters. / ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៦ តួ។');
  if (!/^[0-9]+$/.test(pw)) throw new Error('Password must be numbers only. / ពាក្យសម្ងាត់ត្រូវជាលេខតែប៉ុណ្ណោះ។');
  if (pw.length > 64) throw new Error('Password is too long (max 64). / ពាក្យសម្ងាត់វែងពេក។');
  return pw;
}
const pwHas_ = id => !!PropertiesService.getScriptProperties().getProperty('PWH_' + id);
function pwSet_(id, pw) {
  const salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('PWH_' + id, salt + '$' + pwHash_(pw, salt));
}
function pwCheck_(id, pw) {
  const v = PropertiesService.getScriptProperties().getProperty('PWH_' + id);
  if (!v) { pwHash_(pw, 'none'); return false; }   // same work either way
  const k = v.indexOf('$');
  return pwHash_(pw, v.slice(0, k)) === v.slice(k + 1);
}
// First-login prompt (Kim, 8 Dec 2026): a password an admin set or reset is marked "must change"; the person changes it
// from the home screen, and the mark goes away. The mark lives in Script Property PWNEW_<ID>.
const pwNewKey_ = id => 'PWNEW_' + id;
// Kim, 10 Dec 2026: EVERY Employee ID password must be changed once by its owner (the master-sheet password is only a starting
// one). The mark PWOK_<ID> says the person has done it; no mark = must change, for old and new people alike.
const pwOkKey_ = id => 'PWOK_' + id;
const pwMustChange_ = id => {
  return false;   // Kim, 13 Dec 2026: nobody is forced to change their password (PWOK_ marks are unused)
  const pr = PropertiesService.getScriptProperties();
  if (!pr.getProperty(pwNewKey_(id)) && pwHasEmail_(id)) return false;   // Kim, 13 Dec 2026: people who already sign in with an email are never forced to change
  return !!pr.getProperty(pwNewKey_(id)) || !pr.getProperty(pwOkKey_(id));
};
/** True when the person's row already has a real email (not the <ID>@id.isteel login). */
function pwHasEmail_(id) {
  try {
    const m = master_(), i = rowById_(m, id), c = m.col('Email');
    if (i < 0 || c < 0) return false;
    return emailsOf_(m.values[i][c] || '').some(e => !isIdLogin_(e));
  } catch (e) { return false; }
}

// Password column (Kim, 28 Nov 2026): Kim added "Password" to the master Employee List and wants the app to use it for
// every employee. A filled cell is that person's password (it wins over a hash set before); a blank cell falls back to
// the hash. The first good sign-in adds "<ID>@id.isteel" to the Email cell so every app knows the person.
const PW_COL = 'Password';
function pwSheet_(id) {
  const m = master_();
  const c = m.col(PW_COL), i = rowById_(m, id);
  if (c < 0 || i < 0) return { m: m, i: i, pw: '' };
  return { m: m, i: i, pw: String(m.sh.getRange(i + 2, c + 1).getDisplayValue() || '').trim() };
}
const pwSame_ = (a, b) => { a = String(a); b = String(b); if (a.length !== b.length) return false; let d = 0; for (let k = 0; k < a.length; k++) d |= a.charCodeAt(k) ^ b.charCodeAt(k); return d === 0; };

/** Sign in with Employee ID + password: returns this app's 30-day session, the same as after a Google sign-in. */
function pwLogin_(p) {
  const id = idText_(p.id), pw = String(p.pw || '');
  const cache = CacheService.getScriptCache(), key = 'pwfail_' + id;
  const fails = Number(cache.get(key) || 0);
  if (fails >= PW_FAILS) throw new Error('Too many wrong tries. Wait 15 minutes. / ព្យាយាមខុសច្រើនដងពេក។ សូមរង់ចាំ ១៥ នាទី។');
  const okId = /^\d{3,12}$/.test(id) && pw && pw.length <= 64;
  const sh = okId ? pwSheet_(id) : { i: -1, pw: '' };
  const good = okId && (sh.pw ? pwSame_(pw.trim(), sh.pw) : pwCheck_(id, pw));
  if (!good) {
    cache.put(key, String(fails + 1), PW_LOCK_S);
    throw new Error('Wrong Employee ID or password. / Employee ID ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ។');
  }
  cache.remove(key);
  // Password from the sheet: make sure the ID login is on the person's row (once), so the apps let them in.
  if (sh.pw && sh.i >= 0 && emailsOf_(sh.m.values[sh.i][sh.m.col('Email')] || '').indexOf(idLogin_(id)) < 0) {
    try {
      umRun_(m => { const i = rowById_(m, id); if (i >= 0) { const e = mRow_(m, m.values[i], i); if (e.emails.indexOf(idLogin_(id)) < 0) mEmails_(m, i, e.emails.concat(idLogin_(id))); } return {}; });
    } catch (e) { console.warn('ID login add: ' + e); }
  }
  return { session: makeSession_(idLogin_(id)), mustPw: pwMustChange_(id) };
}

/** 👥 Users: set, change ({ id, pw }) or remove ({ id, off: true }) the password of an employee. */
// ---------- Usage log (Kim, 28 Nov 2026) ----------
// Every app sends one tiny "opened" ping (web/view-mode.js, at most once per app per 30 minutes per device) after it has loaded,
// so nobody waits for it. One row per ping in the "Usage Log" tab (new tab, nothing existing is touched); rows older than
// 90 days are dropped when an admin opens 👥 Users › 📈. usageData_ adds the rows up for the admin page.
const USAGE_SHEET = 'Usage Log', USAGE_KEEP_DAYS = 90, USAGE_TZ = 'Asia/Phnom_Penh';
const USAGE_HEAD = ['Date', 'Time', 'Email', 'Name', 'Employee ID', 'App', 'Device'];
function usageSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(USAGE_SHEET);
  if (sh) return sh;
  sh = ss.insertSheet(USAGE_SHEET);
  sh.getRange(1, 1, 1, USAGE_HEAD.length).setValues([USAGE_HEAD]).setFontWeight('bold');
  sh.getRange(1, 1, sh.getMaxRows(), 2).setNumberFormat('@');   // dates and times stay text
  sh.getRange(1, 5, sh.getMaxRows(), 1).setNumberFormat('@');
  sh.setFrozenRows(1);
  return sh;
}
function usagePing_(p, user) {
  const app = String(p.app || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'home';
  const now = new Date();
  usageSheet_().appendRow([Utilities.formatDate(now, USAGE_TZ, 'yyyy-MM-dd'), Utilities.formatDate(now, USAGE_TZ, 'HH:mm:ss'),
    user.email, user.name || '', user.employeeId || '', app, p.device === 'phone' ? 'phone' : 'computer']);
  return { ok: true };
}
function usageData_(p, user) {
  needAdmin_(user);
  const days = [7, 30, 90].indexOf(Number(p.days)) >= 0 ? Number(p.days) : 30;
  const cache = CacheService.getScriptCache(), ck = 'usage_' + days;
  const hit = cache.get(ck);
  if (hit && !p.fresh) return JSON.parse(hit);
  const sh = usageSheet_();
  const day = d => Utilities.formatDate(d, USAGE_TZ, 'yyyy-MM-dd');
  const today = new Date(), todayS = day(today);
  const fromS = day(new Date(today.getTime() - (days - 1) * 86400000));
  const keepS = day(new Date(today.getTime() - USAGE_KEEP_DAYS * 86400000));
  let values = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, USAGE_HEAD.length).getValues();
  const dateOf = v => (v instanceof Date ? day(v) : String(v).slice(0, 10));
  // Old rows leave once in a while (rows are in time order, so they are at the top).
  let old = 0;
  while (old < values.length && dateOf(values[old][0]) < keepS) old++;
  if (old > 200) { sh.deleteRows(2, old); values = values.slice(old); }
  const perDay = {}, perApp = {}, perPerson = {};
  for (let i = 0; i < days; i++) perDay[day(new Date(today.getTime() - (days - 1 - i) * 86400000))] = { d: null, opens: 0, who: {} };
  values.forEach(r => {
    const d = dateOf(r[0]);
    if (d < fromS || d > todayS || !perDay[d]) return;
    const email = String(r[2]).toLowerCase(), id = String(r[4] || '').trim(), key = id || email, app = String(r[5] || 'home');
    const pd = perDay[d];
    pd.opens++; pd.who[key] = 1;
    const a = perApp[app] || (perApp[app] = { opens: 0, who: {} });
    a.opens++; a.who[key] = 1;
    const q = perPerson[key] || (perPerson[key] = { key: key, id: id, email: email, name: '', opens: 0, days: {}, last: '', apps: {}, phone: 0 });
    q.opens++; q.days[d] = 1; q.name = String(r[3] || q.name); q.email = email;
    const t = d + ' ' + String(r[1]).slice(0, 5);
    if (t > q.last) q.last = t;
    q.apps[app] = (q.apps[app] || 0) + 1;
    if (r[6] === 'phone') q.phone++;
  });
  const out = {
    days: days, today: todayS, asOf: Utilities.formatDate(today, USAGE_TZ, 'dd-MMM HH:mm'),
    perDay: Object.keys(perDay).sort().map(d => ({ d: d, opens: perDay[d].opens, users: Object.keys(perDay[d].who).length })),
    perApp: Object.keys(perApp).map(k => ({ app: k, opens: perApp[k].opens, users: Object.keys(perApp[k].who).length })).sort((a, b) => b.opens - a.opens),
    people: Object.keys(perPerson).map(k => {
      const q = perPerson[k];
      const top = Object.keys(q.apps).sort((a, b) => q.apps[b] - q.apps[a])[0] || '';
      return { key: q.key, id: q.id, email: q.email, name: q.name, opens: q.opens, days: Object.keys(q.days).length, last: q.last, top: top, phone: q.phone };
    }),
  };
  const json = JSON.stringify(out);
  if (json.length < 90000) cache.put(ck, json, 120);
  return out;
}

// ---------- Sign-in screen picture (Kim, 28 Nov 2026) ----------
// Default: /icons/login-bg.jpg on the website. An admin can upload another one (👥 Users › 🖼); it is kept in Drive
// and phones keep a copy, so they download it again only when LOGIN_BG_V changes.
const LOGIN_BG_POS = ['left', 'center', 'right'];
function loginBgMeta_() {
  const sp = PropertiesService.getScriptProperties();
  const wh = String(sp.getProperty('LOGIN_BG_WH') || '').split('x').map(Number);
  return { v: sp.getProperty('LOGIN_BG_V') || '', id: sp.getProperty('LOGIN_BG_ID') || '', pos: sp.getProperty('LOGIN_BG_POS') || 'left', w: wh[0] || 0, h: wh[1] || 0 };
}
function loginBg_(p) {
  const m = loginBgMeta_();
  if (!m.v || !m.id) return { v: '' };
  const out = { v: m.v, pos: m.pos, w: m.w, h: m.h };
  if (String(p.v || '') === m.v) return out;   // the phone already has this one
  try {
    const blob = DriveApp.getFileById(m.id).getBlob();
    out.dataUrl = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
  } catch (e) { return { v: '' }; }
  return out;
}
function loginBgSave_(p, user) {
  needAdmin_(user);
  const sp = PropertiesService.getScriptProperties(), old = loginBgMeta_();
  const pos = LOGIN_BG_POS.indexOf(p.pos) >= 0 ? p.pos : 'left';
  let id = old.id, wh = old.w + 'x' + old.h;
  if (p.reset) {
    if (old.id) { try { DriveApp.getFileById(old.id).setTrashed(true); } catch (e) { /* already gone */ } }
    ['LOGIN_BG_V', 'LOGIN_BG_ID', 'LOGIN_BG_POS', 'LOGIN_BG_WH'].forEach(k => sp.deleteProperty(k));
    return { v: '' };
  }
  if (p.dataUrl) {
    const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(String(p.dataUrl));
    if (!m) throw new Error('Please choose a JPG or PNG picture. / សូមជ្រើសរូបភាព JPG ឬ PNG។');
    if (m[3].length > 2800000) throw new Error('The picture is too big. / រូបភាពធំពេក។');
    const blob = Utilities.newBlob(Utilities.base64Decode(m[3]), m[1], 'iSteel sign-in picture.' + (m[2] === 'jpeg' ? 'jpg' : m[2]));
    id = photoFolder_().createFile(blob).getId();
    if (old.id) { try { DriveApp.getFileById(old.id).setTrashed(true); } catch (e) { /* already gone */ } }
    wh = Math.round(Number(p.w) || 0) + 'x' + Math.round(Number(p.h) || 0);
  }
  if (!id) throw new Error('Please choose a picture. / សូមជ្រើសរូបភាព។');
  const v = String(Date.now());
  sp.setProperties({ LOGIN_BG_V: v, LOGIN_BG_ID: id, LOGIN_BG_POS: pos, LOGIN_BG_WH: wh });
  return { v: v, pos: pos };
}

/** Admin reopens My info for one person (Users › person): the one allowed edit is given back. */
function umInfoReopen_(p, user) {
  needAdmin_(user);
  const id = idText_(p.id);
  if (!id) throw new Error('Employee ID is missing.');
  return umRun_(m => {
    const i = rowById_(m, id);
    if (i < 0) throw new Error('Employee ID ' + id + ' is not in Employee & Approver.');
    const col = m.col('Email');
    const emails = [idLogin_(id)].concat(col >= 0 ? String(m.values[i][col] || '').split(/[,;\s]+/) : []).filter(Boolean);
    const props = PropertiesService.getScriptProperties();
    emails.forEach(e => props.deleteProperty('MYINFO_ONCE_' + String(e).trim().toLowerCase()));
    return { reopened: id };
  });
}

function umPassword_(p, user) {
  needAdmin_(user);
  const id = idText_(p.id);
  if (!id) throw new Error('Add the Employee ID first. / សូមបញ្ចូល Employee ID ជាមុនសិន។');
  const pw = p.off ? '' : pwRule_(p.pw);
  return umRun_(m => {
    const i = rowById_(m, id);
    if (i < 0) throw new Error('Employee ID ' + id + ' is not in Employee & Approver.');
    const e0 = mRow_(m, m.values[i], i), login = idLogin_(id), col = m.col(PW_COL);
    const had = pwHas_(id) || (col >= 0 && String(m.values[i][col] || '').trim() !== '');
    if (p.off) {
      PropertiesService.getScriptProperties().deleteProperty('PWH_' + id);
      PropertiesService.getScriptProperties().deleteProperty(pwNewKey_(id));
      PropertiesService.getScriptProperties().deleteProperty(pwOkKey_(id));
      if (col >= 0) { m.sh.getRange(i + 2, col + 1).setValue(''); m.values[i][col] = ''; }
      if (e0.emails.indexOf(login) >= 0) mDropEmail_(m, i, login);
    } else {
      // The Password column is the one place for passwords when it exists (Kim, 28 Nov); else the hash as before.
      if (col >= 0) { m.sh.getRange(i + 2, col + 1).setNumberFormat('@').setValue(pw); m.values[i][col] = pw; PropertiesService.getScriptProperties().deleteProperty('PWH_' + id); }
      else pwSet_(id, pw);
      PropertiesService.getScriptProperties().setProperty(pwNewKey_(id), '1');   // the person changes it at the next visit
      PropertiesService.getScriptProperties().deleteProperty(pwOkKey_(id));
      if (e0.emails.indexOf(login) < 0) mEmails_(m, i, e0.emails.concat(login));
    }
    const e = mRow_(m, m.values[i], i);
    const what = p.off ? '🔑 Password sign-in removed' : had ? '🔑 Password changed' : '🔑 Password sign-in set';
    return { users: umUsersOfRow_(e), gone: p.off ? [login] : [], log: umLog_(user.name || user.email, login, displayName_(e), [what]) };
  });
}

/** First-login prompt (Kim, 8 Dec 2026): the signed-in person changes their own password ({ old, pw }). */
function pwChange_(p, user) {
  if (!isIdLogin_(user.email)) throw new Error('Only Employee ID sign-in changes its password here. / ទីនេះប្តូរបានតែពាក្យសម្ងាត់ Employee ID។');
  const id = String(user.email).slice(0, -ID_LOGIN.length);
  const cache = CacheService.getScriptCache(), key = 'pwfail_' + id;
  const fails = Number(cache.get(key) || 0);
  if (fails >= PW_FAILS) throw new Error('Too many wrong tries. Wait 15 minutes. / ព្យាយាមខុសច្រើនដងពេក។ សូមរង់ចាំ ១៥ នាទី។');
  const old = String(p.old || '').trim(), pw = pwRule_(String(p.pw || '').trim());
  const sh = pwSheet_(id);
  const good = !!old && (sh.pw ? pwSame_(old, sh.pw) : pwCheck_(id, old));
  if (!good) {
    cache.put(key, String(fails + 1), PW_LOCK_S);
    throw new Error('Current password is wrong. / ពាក្យសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវ។');
  }
  cache.remove(key);
  if (pwSame_(pw, old)) throw new Error('Choose a new password, not the same one. / សូមជ្រើសពាក្យសម្ងាត់ថ្មី មិនមែនដូចចាស់។');
  return umRun_(m => {
    const i = rowById_(m, id);
    if (i < 0) throw new Error('Employee ID ' + id + ' is not in Employee & Approver.');
    const col = m.col(PW_COL), props = PropertiesService.getScriptProperties();
    if (col >= 0) { m.sh.getRange(i + 2, col + 1).setNumberFormat('@').setValue(pw); m.values[i][col] = pw; props.deleteProperty('PWH_' + id); }
    else pwSet_(id, pw);
    props.deleteProperty(pwNewKey_(id)); props.setProperty(pwOkKey_(id), '1');
    return { ok: true };
  });
}

// ---------- One user list: "Employee & Approver" (Kim, 31 Oct 2026) ----------
// Every person is one row of the "Employee & Approver" tab in SSK_OT_DATA (the OT app's sheet). Kim types columns
// A–G (Employee ID, Full Name, Khmer Name, Shift, Direct Manager, Department, Function); the access columns to the
// right (Email, Role, Active, one tick box per app, TEAM, Off Note, Off At, …) are kept by this script and 👥 Users.
// One Email cell may hold several Gmails (comma or new line). The Fuel "Users" tab is an automatic copy (one row
// per Gmail) that every app already reads, rebuilt after each change here, when that tab is edited and every 10 min.
//
// A new Gmail types their Employee ID on the request screen and sees their details with the names partly hidden.
// ID found and no Gmail on it yet → access at once (apps from the Department sheet, by Department + Function).
// ID already has a Gmail, or no ID (Employee Card photo instead) → waits for an admin in 👥 Users › Requests.

const DEPT_SHEET = 'Department';
const EMP_ID_MIN = 100000, EMP_ID_MAX = 190000;   // Kim, 10 Oct 2026
const MASTER_ACCESS = ['Email', 'Role', 'Active'].concat(HOME_APPS.map(a => a.col),
  ['TEAM', 'Off Note', 'Off At', 'App Name', 'Card Photo', 'Requested At', 'Claimed ID', 'Hidden Menus', 'WH Group']);   // Inbound Warehouse + Region columns deleted (Kim, 6 Dec 2026): WH Group replaces them   // Stock Categories / Material Group L2 / L3 removed (Kim, 6 Dec 2026): products come from the Warehouse tab ticks
const COPY_HEAD = ['Email', 'Name', 'Role', 'Active'].concat(HOME_APPS.map(a => a.col),
  ['Employee ID', 'Department', 'Function', 'TEAM', 'Off Note', 'Off At', 'Inbound Warehouse', 'Hidden Menus', 'Phone']);   // Phone: driver's number on the customer tracking page (22 Nov 2026)
// Inbound app warehouses (Kim, 2 Nov 2026). A person's ticks are kept in "Inbound Warehouse", comma-separated; "All" = every warehouse.
const IB_WAREHOUSES = ['WH IB', 'WH OB', 'WH GVM', 'WH BDM', 'WH METAL'];
const ibWhList_ = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
// Who sees which menu (Kim, 13 Nov 2026): "Hidden Menus" lists the app menus a person does NOT see, as app.menu
// ("fuel.report, scale.set"), so today's access stays and a new menu shows until an admin unticks it in 👥 Users › Menus.
// The list of menus is web/menus.js. Admins always see every menu.
const menuList_ = v => String(v || '').split(',').map(x => x.trim().toLowerCase()).filter(x => /^[a-z]+\.[a-z]+$/.test(x));
// Who sees which stock (Kim, 27 Nov 2026): "Stock Categories" = Material Group L4 names the person may see in Stock Count,
// comma-separated; blank = everything. Set in 👥 Users › 📦 Stock access. "WH Group" and "Region" are typed by Kim (filters there).
const catList_ = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean).filter((x, k, a) => a.indexOf(x) === k);
const menuOff_ = (user, key) => user.role !== 'admin' && (user.menusOff || []).indexOf(key) >= 0;
// Fuel actions that belong to one menu: a person whose menu is hidden can't call them either.
const ACTION_MENU = { submit: 'fuel.new', review: 'fuel.review', sapPost: 'fuel.report', reportCols: 'fuel.report' };
const USERS_BACKUP = 'Users (old, 31 Oct)';
const CARD_FOLDER_NAME = 'Employee Card Photos';
const DEPT_SEP = ' · ';

/** Who is signed in (Google token or this app's session), without needing a Users row. */
function identity_(token) {
  const own = readSession_(token);
  return own ? { email: own.email, name: '' } : verifyToken_(token);
}

const idText_ = v => String(v == null ? '' : v).replace(/[០-៩]/g, d => String('០១២៣៤៥៦៧៨៩'.indexOf(d))).replace(/\s+/g, '').replace(/\.0+$/, '');
const emailsOf_ = v => String(v || '').toLowerCase().split(/[\s,;]+/).map(s => s.trim()).filter(s => /^[^@]+@[^@]+\.[^@]+$/.test(s));
const deptKey_ = (dept, fn) => [String(dept || '').trim(), String(fn || '').trim()].filter(Boolean).join(DEPT_SEP);
function splitDeptKey_(key) {
  const p = String(key || '').split(/\s*·\s*/);
  return { dept: (p[0] || '').trim(), fn: p.slice(1).join(' · ').trim() };
}

/**
 * A name with most letters hidden, for the request screen (Kim, 31 Oct 2026): "THEY SEYHA" → "TH** SE***",
 * "ថី សីហា" → "ថី សី*". Khmer letters are counted with their vowel signs and subscripts.
 */
function mask_(s) {
  return String(s || '').trim().split(/\s+/).filter(Boolean).map(w => {
    const parts = w.match(/[ក-ឳ](?:្[ក-ឳ]|[឴-៑៓៝​-‍])*|[\s\S]/g) || [];
    const keep = /[ក-៿]/.test(w) || parts.length <= 3 ? 1 : 2;
    return parts.slice(0, keep).join('') + '*'.repeat(Math.min(Math.max(parts.length - keep, 0), 6));
  }).join(' ');
}

// ---- the master tab ----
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
const MD_MAP_ = { 'Truck': 'Truck', 'Type of Refill': 'Type of Refill', 'Equipment': 'Equipment' };
function mdOf_(name) { return MD_MAP_[name] ? mdTab_(MD_MAP_[name]) : null; }

let masterCache_ = null;   // read once per request

/** The file that holds the employee list (the master file once it has an "Employee List" tab); its edits re-sync Users. */
function empBookId_() { return mdTab_('Employee List') ? MD_BOOK_.getId() : (getSetting_('OT_SHEET_ID') || OT_SHEET_DEFAULT); }
function masterBook_() { return SpreadsheetApp.openById(getSetting_('OT_SHEET_ID') || OT_SHEET_DEFAULT); }

/** The "Employee & Approver" tab; columns named in need are added at the end when missing. */
function master_(need) {
  const missing = (need || []).filter(h => !masterCache_ || masterCache_.header.indexOf(h) < 0);
  if (masterCache_ && !missing.length) return masterCache_;
  const sh = mdTab_('Employee List') || masterBook_().getSheetByName(OT_EMP_TAB);
  if (!sh) throw new Error('"' + OT_EMP_TAB + '" tab not found in SSK_OT_DATA.');
  const header = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(h => String(h).trim());
  const add = (need || []).filter(h => header.indexOf(h) < 0);
  if (add.length) {
    if (sh.getMaxColumns() < header.length + add.length) sh.insertColumnsAfter(sh.getMaxColumns(), header.length + add.length - sh.getMaxColumns());
    sh.getRange(1, header.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
    add.forEach(h => header.push(h));
  }
  const n = sh.getLastRow() - 1;
  const values = n > 0 ? sh.getRange(2, 1, n, header.length).getValues() : [];
  const keys = header.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const find = list => { for (let i = 0; i < list.length; i++) { const k = keys.indexOf(list[i]); if (k >= 0) return k; } return -1; };
  const c = {
    id: find(['employeeid', 'idno', 'id']),
    full: find(['fullname', 'englishname', 'employeename']),
    kh: find(['khmername']),
    mgr: keys.findIndex(k => k !== 'otapprover' && (k.indexOf('manager') >= 0 || k.indexOf('approver') >= 0)),
    dept: find(['department']),
    fn: find(['function']),
  };
  if (c.id < 0) throw new Error('"' + OT_EMP_TAB + '" needs an Employee ID column.');
  return (masterCache_ = { sh, header, values, c, col: h => header.indexOf(h) });
}

/** One row as an object. */
function mRow_(m, r, i) {
  const g = h => { const k = m.col(h); return k >= 0 ? r[k] : ''; };
  const at = h => { const v = g(h); return v instanceof Date ? v.getTime() : (v ? new Date(v).getTime() || 0 : 0); };
  const s = k => (k >= 0 ? String(r[k] == null ? '' : r[k]).trim() : '');
  const apps = {};
  HOME_APPS.forEach(a => { apps[a.key] = g(a.col) === true || isYes_(g(a.col)); });
  return {
    i: i, id: idText_(r[m.c.id]), full: s(m.c.full), kh: s(m.c.kh), mgr: s(m.c.mgr), otAppr: String(g('OT Approver') || '').trim(), dept: s(m.c.dept), fn: s(m.c.fn), section: s(m.col('Section')),
    emails: emailsOf_(g('Email')), role: String(g('Role') || '').trim(), active: g('Active') === true || isYes_(g('Active')),
    apps: apps, team: String(g('TEAM') || '').trim(), offNote: String(g('Off Note') || '').trim(), offAt: at('Off At'),
    appName: String(g('App Name') || '').trim(), photo: String(g('Card Photo') || '').trim(), reqAt: at('Requested At'),
    // WH Group = the person's warehouses for Inbound (Kim, 28 Nov 2026); blank falls back to the older "Inbound Warehouse".
    claimed: idText_(g('Claimed ID')), ibWh: ibWhList_(String(g('WH Group') || '').trim() ? g('WH Group') : g('Inbound Warehouse')), menusOff: menuList_(g('Hidden Menus')),
    phone: String(g('Phone') == null ? '' : g('Phone')).replace(/\.0+$/, '').trim(), shift: String(g('Shift') == null ? '' : g('Shift')).trim(),
    stockCats: catList_(g('Stock Categories')), l2: catList_(g('Material Group L2')), l3: catList_(g('Material Group L3')), whGroup: ibWhList_(String(g('WH Group') || '').trim() ? g('WH Group') : g('Inbound Warehouse')).join(', '), region: String(g('Region') || '').trim(),
  };
}
const displayName_ = e => e.appName || e.kh || e.full;
const rowsOf_ = m => m.values.map((r, i) => mRow_(m, r, i));
// A person listed in the master with no login yet is shown as "<ID>@id.isteel"; that name finds their row too.
const rowByEmail_ = (m, email, exact) => {
  const i = m.values.findIndex(r => m.col('Email') >= 0 && emailsOf_(r[m.col('Email')]).indexOf(email) >= 0);
  if (i >= 0 || exact || !isIdLogin_(email) || m.col('Email') < 0) return i;
  const id = String(email).slice(0, -ID_LOGIN.length);
  return m.values.findIndex(r => idText_(r[m.c.id]) === id && !emailsOf_(r[m.col('Email')]).length);
};
const rowById_ = (m, id) => (id ? m.values.findIndex(r => idText_(r[m.c.id]) === id) : -1);

/** Writes one cell and keeps the copy in memory in step. Tick box columns get a tick box. */
function mPut_(m, i, h, v) {
  const k = typeof h === 'number' ? h : m.col(h);
  if (k < 0) return;
  if (m.batch) {   // bulk change: cells with the same value are written together at the end (mFlush_)
    const g = k + '|' + (v instanceof Date ? 'd' + v.getTime() : typeof v + ':' + v);
    (m.batch[g] = m.batch[g] || { k, v, h, a1: [] }).a1.push(colA1_(k + 1) + (i + 2));
    m.values[i][k] = v;
    return;
  }
  const cell = m.sh.getRange(i + 2, k + 1);
  if (typeof v === 'boolean') cell.insertCheckboxes();
  else if (h === 'Email' || k === m.c.id || h === 'Claimed ID') cell.setNumberFormat('@');
  cell.setValue(v);
  m.values[i][k] = v;
}
function colA1_(n) { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - 1 - r) / 26; } return s; }
/** Writes what mPut_ kept while m.batch was on: one call per column + value instead of one per cell (Kim, 6 Dec 2026: tick-all on 191 people never finished). */
function mFlush_(m) {
  const b = m.batch; m.batch = null;
  if (!b) return;
  Object.keys(b).forEach(g => {
    const x = b[g];
    for (let j = 0; j < x.a1.length; j += 400) {
      const rl = m.sh.getRangeList(x.a1.slice(j, j + 400));
      if (typeof x.v === 'boolean') rl.insertCheckboxes();
      else if (x.h === 'Email' || x.k === m.c.id || x.h === 'Claimed ID') rl.setNumberFormat('@');
      rl.setValue(x.v);
    }
  });
}
function mEmails_(m, i, list) { mPut_(m, i, 'Email', list.join(', ')); }

/** A row for someone not (yet) linked to an employee: an empty row is reused, else one is added at the end. */
function mNewRow_(m) {
  let i = m.values.findIndex(r => r.every(v => v === '' || v === false || v === null));
  if (i < 0) {
    i = m.values.length;
    m.values.push(m.header.map(() => ''));
    if (i + 2 > m.sh.getMaxRows()) m.sh.insertRowsAfter(m.sh.getMaxRows(), 20);
  }
  return i;
}
function mDeleteRow_(m, i) { m.sh.deleteRow(i + 2); m.values.splice(i, 1); }

/** Takes a Gmail off a row; a row with no Employee ID and no Gmail left is removed. */
function mDropEmail_(m, i, email) {
  const e = mRow_(m, m.values[i], i);
  const left = e.emails.filter(x => x !== email);
  if (!left.length && !e.id) { mDeleteRow_(m, i); return true; }
  mEmails_(m, i, left);
  return false;
}
function mSetApps_(m, i, apps) { HOME_APPS.forEach(a => { if (apps[a.key] !== undefined) mPut_(m, i, a.col, !!apps[a.key]); }); }

// ---- the Fuel "Users" tab: an automatic copy ----
/**
 * Rebuilds the Users tab from the master (one row per Gmail). Skipped when nothing changed, and never written
 * when the master has no active admin (so a half-filled master can't lock everyone out).
 */
function syncUsers_(force) {
  const m = master_();
  if (m.col('Email') < 0) return 'Employee & Approver has no Email column yet.';
  const rows = [], seen = {};
  let admins = 0;
  rowsOf_(m).forEach(e => e.emails.forEach(email => {
    if (seen[email]) return;
    seen[email] = 1;
    if (e.active && /admin/i.test(e.role)) admins++;
    rows.push([email, displayName_(e), e.role || 'user', e.active ? 'Yes' : 'No'].concat(HOME_APPS.map(a => !!e.apps[a.key]),
      [e.id, e.dept, e.fn, e.team, e.offNote, e.offAt ? new Date(e.offAt) : '', e.ibWh.join(', '), e.menusOff.join(', '), e.phone]));
  }));
  if (!admins) return 'Skipped: no active admin in Employee & Approver.';
  const props = PropertiesService.getScriptProperties();
  const hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(rows)));
  if (!force && props.getProperty('USERS_SYNC_HASH') === hash) return 'No change.';
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SHEETS.USERS);
  if (!ss.getSheetByName(USERS_BACKUP)) sh.copyTo(ss).setName(USERS_BACKUP);   // the old list, once
  const w = COPY_HEAD.length, all = [COPY_HEAD].concat(rows);
  if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  if (sh.getMaxRows() < all.length + 1) sh.insertRowsAfter(sh.getMaxRows(), all.length + 1 - sh.getMaxRows());
  sh.clearContents();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearDataValidations();
  if (rows.length) {
    sh.getRange(2, 5, rows.length, HOME_APPS.length).insertCheckboxes();
    sh.getRange(2, COPY_HEAD.indexOf('Employee ID') + 1, rows.length, 1).setNumberFormat('@');
  }
  sh.getRange(1, 1, all.length, w).setValues(all);
  sh.getRange(1, 1, 1, w).setFontWeight('bold');
  sh.setFrozenRows(1);
  props.setProperty('USERS_SYNC_HASH', hash);
  delete tableCache_[SHEETS.USERS];
  CacheService.getScriptCache().removeAll(['emp_idx', 'users_v2']);
  return rows.length + ' Gmails copied to Users.';
}

/** Run from the editor, or by the triggers below: copies Employee & Approver into the Users tab. */
function syncUsersNow() {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) { cache.put('usync_again', '1', 900); return 'Busy: will run again shortly.'; }
  let out;
  try {
    masterCache_ = null;
    cache.remove('usync_again');
    // Overtime › My Team: the last working day has passed → switched off (Kim, 26 Nov 2026).
    try { if (teamAutoOff_()) masterCache_ = null; } catch (e) { console.log('Team auto-off: ' + e); }
    out = syncUsers_(false);
  } finally {
    lock.releaseLock();
  }
  console.log(out);
  return out;
}

/** Every 10 minutes, and whenever someone edits SSK_OT_DATA. Made once from the home menu (or run setupUserSync). */
function ensureUserSync_() {
  const props = PropertiesService.getScriptProperties();
  const id = empBookId_();
  if (props.getProperty('USYNC_TRIGGERS') === id) return;
  try { setupUserSync(); } catch (e) { console.log('User sync triggers: ' + e); }
}
function setupUserSync() {
  const id = empBookId_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncUsersNow').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncUsersNow').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('syncUsersNow').forSpreadsheet(id).onEdit().create();
  PropertiesService.getScriptProperties().setProperty('USYNC_TRIGGERS', id);
  return syncUsersNow();
}

/** A Gmail not in the Users copy: the master may have it already (Kim just typed it). At most every 20 s. */
function syncOnMiss_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('usync_miss')) return false;
  cache.put('usync_miss', '1', 20);
  try { return /copied/.test(syncUsersNow()); } catch (e) { return false; }
}

// ---- the Department sheet: Department + Function → apps ----
/**
 * The "Department" sheet (Kim re-arranged it 31 Oct 2026): one row per Department + Function, one tick box column
 * per app (same titles as in Users). A new person gets the ticks of their Department + Function row. Active = No hides a row.
 */
let deptCache_ = null;   // read once per request

function deptTable_() {
  if (deptCache_) return deptCache_;
  const ss = SpreadsheetApp.getActive();
  let sheet = mdTab_('Department') || ss.getSheetByName(DEPT_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(DEPT_SHEET);
    sheet.getRange(1, 1, 1, 2).setValues([['Department', 'Function']]).setFontWeight('bold');
  }
  const header = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(h => String(h).trim());
  const missing = HOME_APPS.filter(a => header.indexOf(a.col) < 0);
  if (missing.length) {
    const rows = Math.max(sheet.getLastRow() - 1, 0);
    missing.forEach(a => {
      const c = sheet.getLastColumn() + 1;
      sheet.getRange(1, c).setValue(a.col).setFontWeight('bold');
      if (rows) sheet.getRange(2, c, rows, 1).insertCheckboxes().setValues(new Array(rows).fill([DEFAULT_APPS.indexOf(a.key) >= 0]));
      header.push(a.col);
    });
  }
  const values = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, header.length).getValues();
  const lower = header.map(h => h.toLowerCase());
  const dc = Math.max(0, lower.findIndex(h => h.indexOf('department') >= 0 || h.indexOf('ផ្នែក') >= 0));
  const fc = lower.findIndex(h => h.indexOf('function') >= 0 || h.indexOf('មុខងារ') >= 0);
  const active = lower.indexOf('active');
  const seen = {}, list = [];
  values.forEach((r, i) => {
    const dept = String(r[dc] || '').trim(), fn = fc >= 0 ? String(r[fc] || '').trim() : '';
    const name = deptKey_(dept, fn);
    if (!name || seen[name]) return;
    const apps = {};
    HOME_APPS.forEach(a => { const c = header.indexOf(a.col); apps[a.key] = r[c] === true || isYes_(r[c]); });
    seen[name] = { name, dept, fn, row: i + 2, active: active < 0 || !isNo_(r[active]), apps };
    list.push(seen[name]);
  });
  return (deptCache_ = list);
}

/** The Department sheet row for this Department + Function (the Function alone is enough when it is unique). */
function deptFind_(dept, fn) {
  const t = deptTable_(), D = String(dept || '').trim().toLowerCase(), F = String(fn || '').trim().toLowerCase();
  if (F) return t.find(d => d.fn.toLowerCase() === F && d.dept.toLowerCase() === D) || t.find(d => d.fn.toLowerCase() === F) || null;
  return D ? t.find(d => d.dept.toLowerCase() === D && !d.fn) || null : null;
}

/** "Department · Function" choices for the drop-downs. */
function departments_() {
  return deptTable_().filter(d => d.active).map(d => d.name);
}

/** The apps a new person gets: their Department + Function row, else the usual apps. */
function deptApps_(dept, fn) {
  const row = deptFind_(dept, fn);
  if (row) return Object.assign({}, row.apps);
  const apps = {};
  HOME_APPS.forEach(a => { apps[a.key] = DEFAULT_APPS.indexOf(a.key) >= 0; });
  return apps;
}

// ---- the request screen ----
/** What the request screen needs: this Gmail's state and the Department · Function choices. */
function requestForm_(token) {
  const info = identity_(token);
  if (isIdLogin_(info.email)) return idLoginAccess_(info.email);   // Employee ID + password: active, or a clear message (no form)
  const row = readTable_(SHEETS.USERS).find(u => String(u['Email'] || '').trim().toLowerCase() === info.email);
  return {
    v: 2,
    email: info.email,
    status: row && isYes_(row['Active']) ? 'active' : row && !row['Off At'] ? 'requested' : 'new',
    functions: departments_(),
    fnApps: deptTable_().filter(d => d.active).reduce((o, d) => { o[d.name] = HOME_APPS.filter(a => d.apps[a.key]).map(a => a.key); return o; }, {}),
    idMin: EMP_ID_MIN, idMax: EMP_ID_MAX,
  };
}

/** A small copy of the employee list for the ID search (5 minutes; cleared whenever the list changes). */
function empIndex_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('emp_idx');
  if (hit) return JSON.parse(hit);
  const out = {};
  rowsOf_(master_()).forEach(e => { if (e.id) out[e.id] = [e.full, e.kh, e.mgr, e.dept, e.fn, e.emails.join(','), e.active ? 1 : 0, e.offAt ? 1 : 0]; });
  try { cache.put('emp_idx', JSON.stringify(out), 300); } catch (e) { /* too big for the cache: read each time */ }
  return out;
}

/** The ID search on the request screen: names come back partly hidden. At most 20 searches per 10 minutes per Gmail. */
function findEmployee_(token, p) {
  const info = identity_(token);
  const cache = CacheService.getScriptCache();
  const key = 'fe_' + info.email;
  const n = Number(cache.get(key) || 0);
  if (n >= 20) throw new Error('Too many searches. Please wait 10 minutes. / ស្វែងរកច្រើនដងពេក។ សូមរង់ចាំ ១០ នាទី។');
  cache.put(key, String(n + 1), 600);
  const id = idText_(p && p.id);
  if (!/^\d{4,8}$/.test(id)) return { found: false, id };
  const r = empIndex_()[id];
  if (!r) return { found: false, id };
  const emails = String(r[5] || '').split(',').filter(Boolean);
  const row = deptFind_(r[3], r[4]);
  return {
    found: true, id,
    name: mask_(r[0]), kh: mask_(r[1]), manager: mask_(r[2]),
    dept: row ? row.dept : r[3], fn: row ? row.fn : r[4], fnOk: !!row,
    apps: row ? HOME_APPS.filter(a => row.apps[a.key]).map(a => a.key) : [],
    mine: emails.indexOf(info.email) >= 0, linked: emails.some(x => x !== info.email),
  };
}

// ---------- 💬 Comments on the live site (Kim, 27 Nov 2026) ----------
// Admins tap 💬 in any app, tap a spot and type; one row per comment in the Feedback tab, the screenshot in Drive.
const FB_TAB = 'Feedback';
const FB_COLS = ['ID', 'Time', 'By', 'Email', 'App', 'Page', 'Spot (x%, y%)', 'Screen', 'Tapped on', 'Comment', 'Screenshot', 'Status', 'Done note'];
function fbSave_(p, user) {
  if (!isAdmin_(user)) throw new Error('Only admins can comment.');
  const text = String(p.text || '').trim().slice(0, 2000);
  if (!text) throw new Error('Type the comment.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActive();
    let sh = ss.getSheetByName(FB_TAB);
    if (!sh) { sh = ss.insertSheet(FB_TAB); sh.getRange(1, 1, 1, FB_COLS.length).setValues([FB_COLS]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff'); sh.setFrozenRows(1); }
    const id = 'FB-' + String(Math.max(1, sh.getLastRow())).padStart(3, '0');
    let link = '';
    const m = String(p.shot || '').match(/^data:(image\/(?:jpeg|png));base64,(.+)$/);
    if (m) {
      let folder = null; const fid = getSetting_('FEEDBACK_FOLDER_ID');
      if (fid) { try { folder = DriveApp.getFolderById(fid); } catch (e) { folder = null; } }
      if (!folder) { const par = photoFolder_().getParents(); folder = (par.hasNext() ? par.next() : DriveApp.getRootFolder()).createFolder('iSteel Feedback'); setSetting_('FEEDBACK_FOLDER_ID', folder.getId()); }
      link = folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], id + '.jpg')).getUrl();
    }
    const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
    sh.appendRow([id, new Date(), user.name || '', user.email || '', cut(p.app, 40), cut(p.url, 500), cut(p.x, 5) + '%, ' + cut(p.y, 5) + '%', cut(p.screen, 20), cut(p.target, 200), text, link, 'Open', '']);
    return { id: id };
  } finally { lock.releaseLock(); }
}

let cardFolderCache_ = null;
function cardFolder_() {
  if (cardFolderCache_) return cardFolderCache_;
  const id = getSetting_('CARD_FOLDER_ID');
  if (id) { try { return (cardFolderCache_ = DriveApp.getFolderById(id)); } catch (e) { /* recreate below */ } }
  const parents = photoFolder_().getParents();
  const folder = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder(CARD_FOLDER_NAME);
  setSetting_('CARD_FOLDER_ID', folder.getId());
  return (cardFolderCache_ = folder);
}

/**
 * Sends the request. p.mode: 'id' (employeeId, and fn when their Function is not in the Department sheet) or
 * 'card' (fullName, fn, photo). The older form (fullName, employeeId, department) still works.
 */
function requestAccess_(token, p) {
  const info = identity_(token);
  const email = info.email;
  p = p || {};
  if (isIdLogin_(email)) return idLoginAccess_(email);   // Employee ID + password: never a request (Kim, 28 Nov 2026)
  const mode = p.mode || (p.fullName !== undefined ? 'old' : 'id');
  const id = idText_(p.employeeId);
  const pick = String(p.fn || p.department || '').trim().slice(0, 150);
  const name = String(p.fullName || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  let blob = null;
  if (mode === 'card') {
    if (!name) throw new Error('Full name is required. / សូមបញ្ចូលឈ្មោះពេញ។');
    if (!pick) throw new Error('Choose your Department · Function. / សូមជ្រើសរើសផ្នែក · មុខងារ។');
    const mm = /^data:(image\/(jpeg|png));base64,(.+)$/.exec(String(p.photo || ''));
    if (!mm) throw new Error('Take a photo of your Employee Card. / សូមថតរូបកាតបុគ្គលិក។');
    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
    blob = Utilities.newBlob(Utilities.base64Decode(mm[3]), mm[1], 'card ' + email + ' ' + stamp + (mm[2] === 'png' ? '.png' : '.jpg'));
    if (blob.getBytes().length > 4e6) throw new Error('The photo is too big. / រូបធំពេក។');
  } else if (!id) {
    throw new Error('Employee ID is required. / សូមបញ្ចូលលេខសម្គាល់បុគ្គលិក។');
  }
  if (pick && departments_().indexOf(pick) < 0 && mode !== 'old') throw new Error('Choose from the list. / សូមជ្រើសរើសពីបញ្ជី។');
  const photoUrl = blob ? 'https://drive.google.com/file/d/' + cardFolder_().createFile(blob).getId() + '/view' : '';

  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  let out, note;
  try {
    const m = master_(MASTER_ACCESS);
    // Already allowed on some row: nothing to do.
    const rows = rowsOf_(m).filter(e => e.emails.indexOf(email) >= 0);
    if (rows.some(e => e.active)) return { status: 'active' };
    // An earlier unanswered request from this Gmail is replaced by this one (rows deleted from the bottom up).
    rows.filter(e => !(id && e.id === id)).sort((a, b) => b.i - a.i).forEach(e => mDropEmail_(m, e.i, email));
    const now = new Date();
    const at = mode === 'card' ? -1 : rowById_(m, id);
    if (at < 0 && mode === 'id') throw new Error('Employee ID ' + id + ' is not in the list. / រកមិនឃើញលេខ ' + id + ' ក្នុងបញ្ជីបុគ្គលិក។');
    if (at < 0) {
      // Card photo, or the old form with an ID that isn't listed: waits for an admin.
      const k = splitDeptKey_(pick);
      const i = mNewRow_(m);
      if (m.c.full >= 0) mPut_(m, i, m.c.full, name || String(info.name || '').trim());
      if (m.c.dept >= 0) mPut_(m, i, m.c.dept, k.dept);
      if (m.c.fn >= 0) mPut_(m, i, m.c.fn, k.fn);
      mEmails_(m, i, [email]);
      mPut_(m, i, 'Role', 'user');
      mPut_(m, i, 'Active', 'No');
      mSetApps_(m, i, deptApps_(k.dept, k.fn));
      if (photoUrl) mPut_(m, i, 'Card Photo', photoUrl);
      if (id) mPut_(m, i, 'Claimed ID', id);
      mPut_(m, i, 'Requested At', now);
      out = { status: 'requested', kind: 'card' };
      note = { kind: photoUrl ? 'card' : 'claim', name: name, id: id, dept: pick, apps: deptApps_(k.dept, k.fn) };
    } else {
      let e = mRow_(m, m.values[at], at);
      // Their Function isn't in the Department sheet yet: the one they picked is written on their row.
      if (!deptFind_(e.dept, e.fn) && !pick && mode === 'id' && departments_().length) {
        throw new Error('Choose your Department · Function. / សូមជ្រើសរើសផ្នែក · មុខងារ។');
      }
      if (!deptFind_(e.dept, e.fn) && pick) {
        const k = splitDeptKey_(pick);
        if (m.c.dept >= 0 && !e.dept) mPut_(m, at, m.c.dept, k.dept);
        if (m.c.fn >= 0) mPut_(m, at, m.c.fn, k.fn);
        e = mRow_(m, m.values[at], at);
      }
      // Access (Kim, 22 Dec 2026): what Kim already ticked on the row wins; else copy the people with the same Role (same Department · Function first); else the Department sheet.
      const peerAcc = peerAccess_(m, e);
      const apps = peerAcc.apps;
      const others = e.emails.filter(x => x !== email);
      if (others.length) {
        // The ID already has a Gmail: a separate row waits for an admin ("add as 2nd Gmail" or reject).
        const i = mNewRow_(m);
        if (m.c.full >= 0) mPut_(m, i, m.c.full, e.full);
        if (m.c.kh >= 0) mPut_(m, i, m.c.kh, e.kh);
        if (m.c.dept >= 0) mPut_(m, i, m.c.dept, e.dept);
        if (m.c.fn >= 0) mPut_(m, i, m.c.fn, e.fn);
        mEmails_(m, i, [email]);
        mPut_(m, i, 'Role', e.role || 'user');
        mPut_(m, i, 'Active', 'No');
        mSetApps_(m, i, e.apps);
        mPut_(m, i, 'Claimed ID', id);
        mPut_(m, i, 'Requested At', now);
        out = { status: 'requested', kind: 'linked' };
        note = { kind: 'claim', name: e.full, id: id, dept: deptKey_(e.dept, e.fn), apps: e.apps, others: others };
      } else if (e.offAt) {
        // Switched off by an admin before: an admin decides again.
        mEmails_(m, at, [email]);
        mPut_(m, at, 'Active', 'No');
        mPut_(m, at, 'Off At', '');
        mPut_(m, at, 'Requested At', now);
        out = { status: 'requested', kind: 'off' };
        note = { kind: 'off', name: e.full, id: id, dept: deptKey_(e.dept, e.fn), apps: e.apps, offNote: e.offNote };
      } else {
        // Found and free: access at once with the apps of their Department + Function.
        mEmails_(m, at, [email]);
        if (!e.role) mPut_(m, at, 'Role', 'user');
        mPut_(m, at, 'Active', 'Yes');
        if (!peerAcc.kept) mSetApps_(m, at, apps);   // ticks Kim set on the row are never overwritten
        if (peerAcc.menus !== null) mPut_(m, at, 'Hidden Menus', peerAcc.menus);
        if (peerAcc.wh !== null) mPut_(m, at, m.col('WH Group') >= 0 ? 'WH Group' : 'Inbound Warehouse', peerAcc.wh);
        mPut_(m, at, 'Off Note', '');
        mPut_(m, at, 'Requested At', now);
        out = { status: 'active', kind: 'auto', apps: HOME_APPS.filter(a => apps[a.key]).map(a => a.key) };
        note = { kind: 'auto', name: e.full, id: id, dept: deptKey_(e.dept, e.fn), apps: apps };
      }
    }
    SpreadsheetApp.flush();
    syncUsers_(true);
  } finally {
    lock.releaseLock();
  }
  try { umLog_('Request', email, note.name, [{ auto: 'Joined with Employee ID ' + note.id, claim: 'Request: ID ' + (note.id || '–') + ' already has a Gmail', card: 'Request with card photo', off: 'Request (was switched off)' }[note.kind]]); } catch (e) { /* log only */ }
  requestNote_(email, note, blob);
  return out;
}

/**
 * Access for a person who joins by Employee ID. Returns { apps, kept, menus, wh }.
 * kept = the row already has apps ticked in the master: leave them (and menus / WH Group) alone.
 * Otherwise the apps are the majority of active people with the same Role (same Department · Function first),
 * menus / WH Group the most common of those people (null = leave the cell as it is). No peers: the Department sheet.
 */
function peerAccess_(m, e) {
  if (HOME_APPS.some(a => e.apps[a.key])) return { apps: e.apps, kept: true, menus: null, wh: null };
  const role = String(e.role || '').toLowerCase();
  let peers = [];
  if (role && role !== 'admin') {
    const all = rowsOf_(m).filter(p => p.i !== e.i && p.active && !p.offAt && String(p.role || '').toLowerCase() === role && HOME_APPS.some(a => p.apps[a.key]));
    const same = all.filter(p => p.dept === e.dept && p.fn === e.fn);
    peers = same.length >= 2 ? same : all;
  }
  if (!peers.length) return { apps: deptApps_(e.dept, e.fn), kept: false, menus: null, wh: null };
  const apps = {};
  HOME_APPS.forEach(a => { apps[a.key] = peers.filter(p => p.apps[a.key]).length * 2 > peers.length; });
  const mode = f => {
    const n = {}; let best = '', bn = 0;
    peers.forEach(p => { const k = f(p); n[k] = (n[k] || 0) + 1; if (n[k] > bn) { bn = n[k]; best = k; } });
    return best;
  };
  const menus = e.menusOff.length ? null : mode(p => p.menusOff.slice().sort().join(', '));
  const wh = e.ibWh.length ? null : mode(p => p.ibWh.slice().sort().join(', '));
  return { apps: apps, kept: false, menus: menus, wh: wh };
}

/** One Telegram note per request to the alerts group (with the card photo when there is one). */
function requestNote_(email, n, blob) {
  const chat = getSetting_('TELEGRAM_ALERT_CHAT_ID') || getSetting_('TELEGRAM_CHAT_ID');
  if (!telegramToken_() || !chat) return;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const head = {
    auto: '✅ <b>ចូលប្រើដោយលេខ ID / Joined with Employee ID</b>',
    claim: '🔑 <b>សំណើ៖ ID មាន Gmail រួចហើយ / Request: ID already has a Gmail</b>',
    card: '📷 <b>សំណើដោយកាតបុគ្គលិក / Request with Employee Card</b>',
    off: '🔑 <b>សំណើ (ធ្លាប់បិទ) / Request (was switched off)</b>',
  }[n.kind];
  const lines = [head, '👤 ' + esc(n.name || '-'), n.id ? '🪪 ' + esc(n.id) : null, n.dept ? '🏢 ' + esc(n.dept) : null,
    '📱 ' + HOME_APPS.filter(a => n.apps && n.apps[a.key]).map(a => a.col).join(', '), '📧 ' + esc(email),
    n.others && n.others.length ? '📧 ' + esc(n.others.join(', ')) + ' (មានរួច / already)' : null,
    n.offNote ? '📝 ' + esc(n.offNote) : null, '',
    n.kind === 'auto' ? 'មើល / See 👥 Users: https://isteel-app.pages.dev/users/' : 'អនុញ្ញាតនៅ / Approve in 👥 Users: https://isteel-app.pages.dev/users/#/req'];
  const text = lines.filter(x => x !== null).join('\n');
  try {
    if (blob) telegram_('sendPhoto', { chat_id: chat, photo: blob, caption: text.slice(0, 1000), parse_mode: 'HTML' });
    else telegram_('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: text });
  } catch (e) { /* the request is saved even if Telegram fails */ }
}

function isReviewer_(user) {
  return user.role === 'reviewer' || user.role === 'admin';
}

/** Who may open an entry's details from the Telegram "Check" button: reviewers, admins and anyone with the Dashboard ticked (Kim, 17 Oct 2026). */
function canCheck_(user) {
  return isReviewer_(user) || canUse_(user, 'dashboard');
}

// ---------- Actions ----------

function getConfig_(payload, user) {
  const lists = driverTruck_();
  return {
    user: user,
    types: readTypes_(),
    plates: lists.plates,
    drivers: lists.drivers,
    brokenPlates: lists.brokenPlates,
    equipment: equipmentByType_(),
    litreLimit: Number(getSetting_('LITRE_LIMIT')) || 250,
    lastReadings: lastReadings_(),
    pendingCount: isReviewer_(user) ? pendingCount_() : undefined,
    canCheck: canCheck_(user),
    photoCheck: photoCheckReady_(),
    isAdmin: isAdmin_(user),
    adsVersion: adsVersion_(),
    reportCols: String(getSetting_('FUEL_REPORT_COLS') || ''),
  };
}

function submitRefill_(p, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let tgPost = null, pcJob = null;
  try {
    // The phone sends each entry with a ref and may send it again if the answer got lost: save it once.
    const ref = String(p.ref || '').slice(0, 64);
    const refs = ref ? JSON.parse(PropertiesService.getScriptProperties().getProperty('SUBMIT_REFS') || '{}') : {};
    if (ref && refs[ref]) return { id: refs[ref], duplicate: true };

    const sheet = refillSheet_();
    const cols = headerIndex_(sheet);
    addNewNames_(p);
    const clean = validate_(p, null);
    // The time Submit was pressed on the phone (it may be sent a little later); server time if it looks wrong.
    const taken = Number(p.takenAt);
    const now = taken && taken <= Date.now() + 5 * 60 * 1000 && taken >= Date.now() - 3 * 24 * 3600 * 1000
      ? new Date(taken) : new Date();
    const id = newId_(sheet, cols, now, p.newId);
    const values = new Array(sheet.getLastColumn()).fill('');
    const set = (name, v) => { if (cols[name] !== undefined) values[cols[name]] = v; };

    set(COL.ID_FR, id);
    set(COL.ID, id);
    set(COL.TYPE, clean.type);
    set(COL.PLATE, clean.plate);
    set(COL.DRIVER, clean.driver);
    set(COL.KM, clean.km === null ? '' : clean.km);
    set(COL.HOUR, clean.hour === null ? '' : clean.hour);
    set(COL.LITRES, clean.litres);
    set(COL.NOTE, clean.note);
    set(COL.DATE, new Date(now.getFullYear(), now.getMonth(), now.getDate()));
    set(COL.DATETIME, now);
    set(COL.LATLONG, clean.latLong);
    set(COL.USER, user.email);
    set(COL.ODO_PHOTO, savePhoto_(p.odoPhoto, id, 'odometer'));
    set(COL.HOUR_PHOTO, savePhoto_(p.hourPhoto, id, 'hourmeter'));
    set(COL.PUMP_PHOTO, savePhoto_(p.pumpPhoto, id, 'pump'));
    set(COL.SIGNATURE, savePhoto_(p.signature, id, 'signature'));

    const rowNum = sheet.getLastRow() + 1;
    if (rowNum > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
    keepText_(sheet, rowNum, cols, TEXT_COLS);
    sheet.getRange(rowNum, 1, 1, values.length).setValues([values]);
    pendingChanged_();
    if (photoCheckReady_()) {
      pcJob = { id: id, meterUrl: values[cols[COL.ODO_PHOTO]] || values[cols[COL.HOUR_PHOTO]] || '',
        meterData: p.odoPhoto || p.hourPhoto || '', meterKind: clean.hour !== null && !clean.km ? 'hour' : 'km',
        pumpUrl: values[cols[COL.PUMP_PHOTO]] || '', pumpData: p.pumpPhoto || '' };
    }
    if (ref) {
      refs[ref] = id;
      const keys = Object.keys(refs);
      keys.slice(0, Math.max(0, keys.length - 300)).forEach(k => delete refs[k]);   // keep the last 300
      PropertiesService.getScriptProperties().setProperty('SUBMIT_REFS', JSON.stringify(refs));
    }
    if (telegramReady_() || alertsReady_()) {
      tgPost = { id: id, type: clean.type, plate: clean.plate, driver: clean.driver, km: clean.km, hour: clean.hour,
        litres: clean.litres, dateTime: now.getTime(), note: clean.note,
        odoPhoto: p.odoPhoto, hourPhoto: p.hourPhoto, pumpPhoto: p.pumpPhoto };
    }
    return { id: id, plate: clean.plate, driver: clean.driver };
  } finally {
    lock.releaseLock();
    // Posted straight away (a few seconds), using the photos already in hand. Google's timed triggers can
    // take minutes to run, so the queue + trigger is only the fallback when Telegram fails.
    if (tgPost) {
      try { alertUnusual_(tgPost, allRefills_(), telegramReady_() ? postRefillToTelegram_(tgPost) : null); }
      catch (e) { console.error('Telegram post failed for ' + tgPost.id + ': ' + e); queueTelegram_(tgPost.id); }
    }
    // The meter photos are read straight away too; the 5-minute timer picks up anything missed.
    if (pcJob) {
      try { photoCheckSave_(pcJob, readsFromTokens_(pcJob, p.reads, user.email) || readMeters_(pcJob)); }
      catch (e) { console.error('Photo check failed for ' + pcJob.id + ': ' + e); }
    }
  }
}

function updateRefill_(p, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = refillSheet_();
    const cols = headerIndex_(sheet);
    const rowNum = findRow_(sheet, cols, p.id);
    const row = sheet.getRange(rowNum, 1, 1, sheet.getLastColumn()).getValues()[0];
    // Reviewers and admins can correct any entry; others only their own entries before review.
    if (!isReviewer_(user) && String(row[cols[COL.USER]]).toLowerCase() !== user.email) throw new Error('You can only edit your own entries.');
    // Reviewed entries are final for everyone (Kim, 19 Oct 2026).
    if (row[cols[COL.STATUS]]) throw new Error('This entry has already been reviewed and can no longer be edited.');
    const entryTime = row[cols[COL.DATETIME]] instanceof Date ? row[cols[COL.DATETIME]].getTime() : null;
    addNewNames_(p);
    const clean = validate_(p, p.id, entryTime);
    const put = (name, v) => { if (cols[name] !== undefined) row[cols[name]] = v; };
    put(COL.TYPE, clean.type);
    put(COL.PLATE, clean.plate);
    put(COL.DRIVER, clean.driver);
    put(COL.KM, clean.km === null ? '' : clean.km);
    put(COL.HOUR, clean.hour === null ? '' : clean.hour);
    put(COL.LITRES, clean.litres);
    put(COL.NOTE, clean.note);
    put(COL.UPDATED_AT, new Date());
    // New photos replace old ones; missing photos keep what is already saved.
    if (p.odoPhoto) put(COL.ODO_PHOTO, savePhoto_(p.odoPhoto, p.id, 'odometer'));
    if (p.hourPhoto) put(COL.HOUR_PHOTO, savePhoto_(p.hourPhoto, p.id, 'hourmeter'));
    if (p.pumpPhoto) put(COL.PUMP_PHOTO, savePhoto_(p.pumpPhoto, p.id, 'pump'));
    if (p.signature) put(COL.SIGNATURE, savePhoto_(p.signature, p.id, 'signature'));
    if (clean.meterRequired && clean.meter === 'km' && !clean.meterBroken && !row[cols[COL.ODO_PHOTO]]) throw new Error('Odometer photo is required.');
    if (clean.meterRequired && clean.meter === 'hour' && !row[cols[COL.HOUR_PHOTO]]) throw new Error('Hour meter photo is required.');

    keepText_(sheet, rowNum, cols, TEXT_COLS);
    sheet.getRange(rowNum, 1, 1, row.length).setValues([row]);
    return { id: p.id, plate: clean.plate, driver: clean.driver };
  } finally {
    lock.releaseLock();
  }
}

function listMine_(p, user) {
  const since = Date.now() - 45 * 24 * 3600 * 1000;
  return allRefills_()
    .filter(r => r.user === user.email && r.dateTime && r.dateTime >= since)
    .sort((a, b) => b.dateTime - a.dateTime)
    .slice(0, 60);
}

/** Every entry, newest first, for the reviewer tab (grouped by year / month / day on the phone). */
function listAll_(p, user) {
  if (!canCheck_(user)) throw new Error('Only reviewers can see this list.');
  // The reviewer's name from the Users tab is shown instead of the email (Kim, 19 Oct 2026).
  const names = {};
  readTable_(SHEETS.USERS).forEach(u => {
    const email = String(u['Email'] || '').trim().toLowerCase();
    if (email && u['Name']) names[email] = String(u['Name']).trim();
  });
  const checks = photoChecks_();
  return allRefills_()
    .map(r => Object.assign(r, { reviewedByName: names[r.reviewedBy.trim().toLowerCase()] || '', pc: photoCheckFor_(r, checks) }))
    .sort((a, b) => (b.dateTime || 0) - (a.dateTime || 0));
}

function reviewRefill_(p, user) {
  if (!isReviewer_(user)) throw new Error('Only reviewers can review entries.');
  if (p.status !== STATUS_OK && p.status !== STATUS_BAD) throw new Error('Invalid review status.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = refillSheet_();
    const cols = headerIndex_(sheet);
    const rowNum = findRow_(sheet, cols, p.id);
    // Kim, 17 Oct 2026: once an entry has a status it is final.
    if (String(sheet.getRange(rowNum, cols[COL.STATUS] + 1).getValue()).trim()) throw new Error('This entry has already been reviewed.');
    sheet.getRange(rowNum, cols[COL.STATUS] + 1).setValue(p.status);
    sheet.getRange(rowNum, cols[COL.REVIEWED_BY] + 1).setValue(user.email);
    sheet.getRange(rowNum, cols[COL.REVIEWED_AT] + 1).setValue(new Date());
    pendingChanged_();
    if (p.note) {
      const cell = sheet.getRange(rowNum, cols[COL.NOTE] + 1);
      const old = String(cell.getValue() || '');
      cell.setValue((old ? old + ' | ' : '') + 'Review: ' + p.note);
    }
    return { id: p.id, status: p.status };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Report table columns (Kim, 12 Nov 2026): an admin adds, removes and drags columns on the Report screen; the order is
 * saved here as column keys ("id,type,plate,...") in Settings FUEL_REPORT_COLS for everyone. Empty = the default list.
 */
function reportColsSave_(p, user) {
  if (!isAdmin_(user)) throw new Error('Only admins can change the report columns.');
  const v = String(p.cols || '').toLowerCase().replace(/[^a-z0-9,]/g, '').slice(0, 500);
  setSetting_('FUEL_REPORT_COLS', v);
  return { reportCols: v };
}

/**
 * Report menu "✔ Posted SAP" (Kim, 12 Nov 2026): after the SAP Excel rows are posted in SAP, the reviewer marks
 * them so the SAP Status column says "Posted SAP" and they are not exported twice. Only correct (ត្រឹមត្រូវ) entries
 * that are not posted yet are marked. Only the three SAP columns are written; the refill data itself is not touched.
 * Admins can undo (p.undo) when rows were marked by mistake.
 */
function sapPost_(p, user) {
  if (!isReviewer_(user)) throw new Error('Only reviewers can mark entries as posted in SAP.');
  const want = new Set((Array.isArray(p.ids) ? p.ids : []).map(String));
  if (!want.size) throw new Error('No entries to mark.');
  if (want.size > 5000) throw new Error('Too many entries at once (max 5000).');
  if (p.undo && user.role !== 'admin') throw new Error('Only admins can undo Posted SAP.');
  const doc = String(p.doc || '').trim();
  if (!p.undo && !/^\d{10}$/.test(doc)) throw new Error('Type the 10-digit SAP Material document number.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = refillSheet_();
    const cols = headerIndex_(sheet);
    [COL.SAP_STATUS, COL.SAP_BY, COL.SAP_AT, COL.SAP_DOC].forEach(name => {
      if (cols[name] === undefined) {
        const c = sheet.getLastColumn() + 1;
        sheet.getRange(1, c).setValue(name);
        cols[name] = c - 1;
      }
    });
    const n = sheet.getLastRow() - 1;
    if (n < 1) return { marked: 0, skipped: want.size, ids: [] };
    const col = name => sheet.getRange(2, cols[name] + 1, n, 1);
    const ids = col(COL.ID_FR).getValues(), status = col(COL.STATUS).getValues();
    const sap = col(COL.SAP_STATUS).getValues(), by = col(COL.SAP_BY).getValues(), at = col(COL.SAP_AT).getValues();
    const docs = col(COL.SAP_DOC).getValues();
    const plates = col(COL.PLATE).getValues();
    const now = new Date(), done = [];
    for (let i = 0; i < n; i++) {
      const id = String(ids[i][0]);
      if (!want.has(id)) continue;
      const posted = String(sap[i][0]).trim() === SAP_POSTED;
      if (p.undo) {
        if (!posted) continue;
        sap[i][0] = ''; by[i][0] = ''; at[i][0] = ''; docs[i][0] = '';
      } else {
        if (posted || String(status[i][0]).trim() !== STATUS_OK || /^1/.test(String(plates[i][0]).trim())) continue;   // plate 1… = motorbike, no SAP (Kim, 17 Nov 2026)
        sap[i][0] = SAP_POSTED; by[i][0] = user.email; at[i][0] = now; docs[i][0] = doc;
      }
      done.push(id);
    }
    if (done.length) {
      col(COL.SAP_STATUS).setValues(sap);
      col(COL.SAP_BY).setValues(by);
      col(COL.SAP_AT).setNumberFormat('dd-MMM-yyyy HH:mm').setValues(at);
      col(COL.SAP_DOC).setNumberFormat('@').setValues(docs);   // plain text, so the number is never shown as 4.9E+09
    }
    return { marked: done.length, skipped: want.size - done.length, ids: done, at: p.undo ? null : now.getTime(), undo: !!p.undo, doc: p.undo ? '' : doc };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Returns a photo as a data URL. New photos are Drive links inside the app's photo folder.
 * Old AppSheet photos ("Fuel Refill_Images/name.jpg") are looked up by file name in the folder
 * set as OLD_PHOTO_FOLDER_ID in the Settings sheet. Nothing outside those two folders is served.
 */
function getPhoto_(p, user) {
  const file = photoFile_(String(p.url || ''));
  if (!file) return { dataUrl: null };
  const blob = file.getBlob();
  return { dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/**
 * Small previews for the Reviewer list (Kim, 19 Oct 2026): Drive's own thumbnail of each photo,
 * kept 6 hours in the script cache so a second reviewer gets them without opening Drive again.
 * A photo Drive has not made a thumbnail for yet comes back as null and the app keeps its icon.
 */
function getThumbs_(p, user) {
  if (!canCheck_(user)) throw new Error('Only reviewers can see this list.');
  const urls = (Array.isArray(p.urls) ? p.urls : []).map(String).filter(Boolean).slice(0, 12);
  const cache = CacheService.getScriptCache();
  const keys = urls.map(u => 'th:' + (fileIdFromUrl_(u) || u).slice(-200));
  const hit = keys.length ? cache.getAll(keys) : {};
  const out = {};
  urls.forEach((url, i) => {
    if (hit[keys[i]]) { out[url] = hit[keys[i]]; return; }
    let data = null;
    try {
      const file = photoFile_(url);
      const blob = file && file.getThumbnail();
      if (blob) data = 'data:' + (blob.getContentType() || 'image/png') + ';base64,' + Utilities.base64Encode(blob.getBytes());
    } catch (e) { /* missing or not shared with the script: keep the icon */ }
    out[url] = data;
    if (data && data.length < 90000) cache.put(keys[i], data, 21600);
  });
  return { thumbs: out };
}

/** The Drive file behind a sheet photo link, only from the app's photo folders. */
function photoFile_(url) {
  const fileId = fileIdFromUrl_(url);
  if (fileId) {
    const f = DriveApp.getFileById(fileId);
    return inFolder_(f, photoFolder_().getId()) ? f : null;
  }
  const oldId = getSetting_('OLD_PHOTO_FOLDER_ID');
  if (!url || !oldId) return null;
  const it = DriveApp.getFolderById(oldId).getFilesByName(url.split('/').pop());
  return it.hasNext() ? it.next() : null;
}

function inFolder_(file, folderId) {
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === folderId) return true;
  return false;
}

// ---------- Photo check (Kim, 19 Oct 2026) ----------
// Google's AI (Gemini) reads the number on the odometer / hour meter photo and on the fuel pump photo, and the
// Reviewer screen marks each entry ✓ (matches what was typed), ✕ (doesn't) or ? (photo could not be read).
// Readings go to a separate "Photo Check" tab; the Fuel Refill tab is never changed by this.
// Turn on: put the key from aistudio.google.com (Get API key) in Script Properties as GEMINI_API_KEY.
// Optional Script Property GEMINI_MODEL, e.g. gemini-2.5-flash. Try it from the editor with photoCheckTest.
// New entries are read right after saving; a timer every 5 minutes reads anything missed or re-photographed
// in the last PC_DAYS days. Matching (within 1 km / 1 hour / 1 litre) is worked out when the list is read,
// so a corrected km or litres updates the mark without reading the photo again.

const PC_HANDLER = 'photoCheckRun';
const PC_DAYS = 30;
const PC_HEAD = ['ID_FR', 'Checked At', 'Meter Photo', 'Meter Read', 'Meter Photo OK', 'Pump Photo', 'Pump Read', 'Pump Photo OK', 'Note'];
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';

function geminiKey_() {
  return PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
}

// Kim's Google account was refused by Gemini (403, 19 Oct 2026), so the free Cloudflare Workers AI relay at
// <APP_URL>/fc/ is used whenever FC_SECRET is set (run fcSetup once); Gemini stays as the other way.
function fcSecret_() {
  return PropertiesService.getScriptProperties().getProperty('FC_SECRET') || '';
}

function photoCheckReady_() {
  return !!(fcSecret_() || geminiKey_());
}

/** Run once from the editor: makes the FC_SECRET password and shows where to paste it in Cloudflare. */
function fcSetup() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('FC_SECRET');
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('FC_SECRET', secret);
  }
  console.log('Copy this password into Cloudflare > isteel-app > Settings > Variables and Secrets as FC_SECRET (type Secret):\n' + secret);
  const ping = UrlFetchApp.fetch(appUrl_() + '/fc/ping', { muteHttpExceptions: true });
  console.log('Cloudflare says: ' + ping.getContentText() + '  (needs "ai":true and "secret":true; after adding them, Retry the latest deployment)');
}

function fcCall_(action, body) {
  return { url: appUrl_() + '/fc/' + action, method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
    headers: { 'X-FC-Key': fcSecret_() }, muteHttpExceptions: true };
}

function fcAnswer_(res) {
  let d = {};
  try { d = JSON.parse(res.getContentText()); } catch (e) { /* not JSON */ }
  if (res.getResponseCode() !== 200 || !d.ok) throw new Error('Cloudflare AI ' + res.getResponseCode() + ': ' + (d.error || res.getContentText().slice(0, 300)));
  return d;
}

/** Cloudflare way: one call per photo, both photos at the same time. Same answer shape as readMeters_. */
function readMetersCf_(job) {
  const out = { meter: null, litres: null, meterOk: null, pumpOk: null, note: '', model: '' };
  const asks = [];
  const meter = job.meterUrl ? pcImage_(job.meterData, job.meterUrl) : null;
  const pump = job.pumpUrl ? pcImage_(job.pumpData, job.pumpUrl) : null;
  const dataUrl = img => 'data:' + img.inline_data.mime_type + ';base64,' + img.inline_data.data;
  if (meter) asks.push(['meter', fcCall_('read', { kind: job.meterKind === 'hour' ? 'hour' : 'km', image: dataUrl(meter) })]);
  if (pump) asks.push(['pump', fcCall_('read', { kind: 'litres', image: dataUrl(pump) })]);
  if (!asks.length) { out.note = 'Photos not found'; return out; }
  const answers = UrlFetchApp.fetchAll(asks.map(a => a[1]));
  const notes = [];
  asks.forEach((a, i) => {
    const d = fcAnswer_(answers[i]);
    out.model = d.model || out.model;
    if (a[0] === 'meter') { out.meterOk = d.right === false ? false : d.right === true ? true : null; out.meter = out.meterOk === false ? null : pcNum_(d.value); }
    else { out.pumpOk = d.right === false ? false : d.right === true ? true : null; out.litres = out.pumpOk === false ? null : pcNum_(d.value); }
    if (d.note) notes.push(a[0] + ': ' + d.note);
  });
  out.note = notes.join('; ').slice(0, 300);
  return out;
}

function ensurePhotoCheckTrigger_() {
  if (!photoCheckReady_()) return;
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('PC_TRIGGER')) return;
  if (Date.now() - (Number(props.getProperty('PC_TRIGGER_TRIED')) || 0) < 24 * 3600 * 1000) return;
  try {
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === PC_HANDLER)) {
      ScriptApp.newTrigger(PC_HANDLER).timeBased().everyMinutes(5).create();
    }
    props.setProperty('PC_TRIGGER', String(Date.now()));
  } catch (e) {
    props.setProperty('PC_TRIGGER_TRIED', String(Date.now()));
    console.error('Photo check timer not created: ' + e);
  }
}

/** Saved readings by entry ID. */
function photoChecks_() {
  const out = {};
  readTable_(SHEETS.PHOTO_CHECK).forEach(r => { if (r['ID_FR']) out[String(r['ID_FR'])] = r; });
  return out;
}

const pcNum_ = v => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? null : Number(v);

/** What the phone needs for one entry: the readings, only while the photos are the ones that were read. */
function photoCheckFor_(r, checks) {
  const c = checks[r.id];
  if (!c) return undefined;
  const meterUrl = r.odoPhoto || r.hourPhoto || '';
  const out = {};
  if (meterUrl && String(c['Meter Photo']) === meterUrl) {
    out.meter = pcNum_(c['Meter Read']);
    if (c['Meter Photo OK'] === 'No') out.meterWrong = true;
  }
  if (r.pumpPhoto && String(c['Pump Photo']) === r.pumpPhoto) {
    out.litres = pcNum_(c['Pump Read']);
    if (c['Pump Photo OK'] === 'No') out.pumpWrong = true;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The phone sends one meter or pump photo as soon as it is taken, so the driver is warned while still entering.
 * The reading is kept 6 hours under a token; Submit sends the tokens back and the photos are not read again.
 */
function readPhoto_(p, user) {
  if (!photoCheckReady_()) return { off: true };
  const kind = ['km', 'hour', 'litres'].indexOf(p.kind) >= 0 ? p.kind : 'km';
  const photo = String(p.photo || '');
  if (!/^data:image\/(jpeg|png);base64,/.test(photo) || photo.length > 4e6) throw new Error('Invalid photo.');
  const job = kind === 'litres' ? { pumpUrl: 'phone', pumpData: photo } : { meterUrl: 'phone', meterData: photo, meterKind: kind };
  const res = readMeters_(job);
  const value = kind === 'litres' ? res.litres : res.meter;
  const ok = kind === 'litres' ? res.pumpOk : res.meterOk;
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('pr:' + token, JSON.stringify({ kind: kind, value: value, ok: ok, by: user.email }), 6 * 3600);
  return { value: value, wrong: ok === false, token: token };
}

/**
 * Voice note for the Note box (Kim, 19 Oct 2026): the phone records up to a minute and Gemini writes it as text.
 * Uses the same GEMINI_API_KEY as the photo check. Nothing is saved here; the text goes back into the Note box.
 */
function transcribe_(p, user) {
  if (!photoCheckReady_()) throw new Error('Voice notes are not set up yet.');
  const m = /^data:(audio\/[\w.+-]+)(?:;[^,]*)?;base64,(.+)$/.exec(String(p.audio || ''));
  if (!m || m[2].length > 6e6) throw new Error('Invalid recording.');
  if (fcSecret_()) {
    try {
      const d = fcAnswer_(UrlFetchApp.fetchAll([fcCall_('transcribe', { audio: String(p.audio) })])[0]);
      return { text: String(d.text || '').slice(0, 1000) };
    } catch (e) {
      console.error(e);
      throw new Error('Could not turn the voice into text. Please try again.');
    }
  }
  const mime = { 'audio/mp4': 'audio/m4a', 'audio/x-m4a': 'audio/m4a', 'audio/mp3': 'audio/mpeg' }[m[1]] || m[1];
  const body = {
    contents: [{ role: 'user', parts: [{ text: [
      'Transcribe this short voice note from a driver or fuel attendant in Cambodia about a fuel refill.',
      'Write exactly what is said in Khmer script; keep English words in English. Write numbers and plate numbers as digits.',
      'No title, no quotes, no explanation. If there is no speech, answer with nothing.',
    ].join(' ') }, { inline_data: { mime_type: mime, data: m[2] } }] }],
    generationConfig: { temperature: 0 },
  };
  const res = UrlFetchApp.fetch(GEMINI + '/models/' + geminiModel_() + ':generateContent', {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
    headers: { 'x-goog-api-key': geminiKey_() }, muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('Could not turn the voice into text. Please try again.');
  const data = JSON.parse(res.getContentText());
  const text = (((data.candidates || [])[0] || {}).content || { parts: [] }).parts.map(x => x.text || '').join('').trim();
  return { text: text.slice(0, 1000) };
}

/** Readings the phone already got for these photos (see readPhoto_), or null when one is missing. */
function readsFromTokens_(job, tokens, email) {
  if (!tokens) return null;
  const cache = CacheService.getScriptCache();
  const get = k => {
    if (!tokens[k]) return null;
    try { const v = JSON.parse(cache.get('pr:' + tokens[k]) || 'null'); return v && v.by === email ? v : null; } catch (e) { return null; }
  };
  const out = { meter: null, litres: null, meterOk: null, pumpOk: null, note: 'Read on the phone' };
  if (job.meterUrl) {
    const m = get(job.meterKind === 'hour' ? 'hourPhoto' : 'odoPhoto');
    if (!m) return null;
    out.meter = m.value; out.meterOk = m.ok;
  }
  if (job.pumpUrl) {
    const m = get('pumpPhoto');
    if (!m) return null;
    out.litres = m.value; out.pumpOk = m.ok;
  }
  return out;
}

/** Timer: reads the photos of recent entries that have no reading yet (or got new photos), newest first. */
function photoCheckRun() {
  if (!photoCheckReady_()) return;
  // Gemini takes a few seconds per entry, so no sheet lock is held while reading; this flag stops two runs overlapping.
  const cache = CacheService.getScriptCache();
  if (cache.get('PC_RUNNING')) return;
  cache.put('PC_RUNNING', '1', 300);
  const started = Date.now();
  const since = started - PC_DAYS * 24 * 3600 * 1000;
  const checks = photoChecks_();
  const todo = allRefills_()
    .filter(r => r.dateTime && r.dateTime >= since && r.status !== STATUS_BAD)
    .filter(r => {
      const c = checks[r.id], meterUrl = r.odoPhoto || r.hourPhoto || '';
      if (!meterUrl && !r.pumpPhoto) return false;
      return !c || String(c['Meter Photo']) !== meterUrl || String(c['Pump Photo']) !== r.pumpPhoto;
    })
    .sort((a, b) => b.dateTime - a.dateTime)
    .slice(0, 8);
  for (const r of todo) {
    if (Date.now() - started > 4 * 60 * 1000) break;
    const job = { id: r.id, meterUrl: r.odoPhoto || r.hourPhoto || '', meterKind: r.odoPhoto ? 'km' : 'hour', pumpUrl: r.pumpPhoto };
    try { photoCheckSave_(job, readMeters_(job)); }
    catch (e) { console.error('Photo check stopped at ' + r.id + ': ' + e); break; }   // quota or key problem: try again later
  }
  cache.remove('PC_RUNNING');
}

/** Writes (or replaces) the entry's row in the Photo Check tab. */
function photoCheckSave_(job, res) {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(SHEETS.PHOTO_CHECK);
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS.PHOTO_CHECK);
    sheet.getRange(1, 1, 1, PC_HEAD.length).setValues([PC_HEAD]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('@');
  }
  const yn = v => v === true ? 'Yes' : v === false ? 'No' : '';
  const row = [job.id, new Date(), job.meterUrl || '', res.meter === null ? '' : res.meter, yn(res.meterOk),
    job.pumpUrl || '', res.litres === null ? '' : res.litres, yn(res.pumpOk), res.note || ''];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const n = sheet.getLastRow() - 1;
    const ids = n > 0 ? sheet.getRange(2, 1, n, 1).getValues().map(v => String(v[0])) : [];
    const i = ids.indexOf(String(job.id));
    sheet.getRange(i >= 0 ? i + 2 : sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    delete tableCache_[SHEETS.PHOTO_CHECK];
  } finally {
    lock.releaseLock();
  }
}

/** One Gemini call per entry with both photos. Returns { meter, litres, meterOk, pumpOk, note }; null = could not be read.
 *  meterOk / pumpOk = false when the photo is not that kind of meter at all (wrong photo). */
function readMeters_(job) {
  if (fcSecret_()) return readMetersCf_(job);
  const parts = [{ text: PC_PROMPT }];
  const meter = job.meterUrl ? pcImage_(job.meterData, job.meterUrl) : null;
  const pump = job.pumpUrl ? pcImage_(job.pumpData, job.pumpUrl) : null;
  if (meter) parts.push({ text: 'Photo A: ' + (job.meterKind === 'hour' ? 'hour meter (hours)' : 'vehicle odometer (km)') }, meter);
  else parts.push({ text: 'Photo A: none' });
  if (pump) parts.push({ text: 'Photo B: fuel pump display' }, pump);
  else parts.push({ text: 'Photo B: none' });
  const out = { meter: null, litres: null, meterOk: null, pumpOk: null, note: '' };
  if (!meter && !pump) { out.note = 'Photos not found'; return out; }
  const body = {
    contents: [{ role: 'user', parts: parts }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: {
        meterIsMeter: { type: 'BOOLEAN', nullable: true }, meter: { type: 'NUMBER', nullable: true },
        pumpIsPump: { type: 'BOOLEAN', nullable: true }, litres: { type: 'NUMBER', nullable: true }, note: { type: 'STRING' } } },
    },
  };
  const res = UrlFetchApp.fetch(GEMINI + '/models/' + geminiModel_() + ':generateContent', {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
    headers: { 'x-goog-api-key': geminiKey_() }, muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code !== 200) throw new Error('Gemini ' + code + ': ' + res.getContentText().slice(0, 300));
  const data = JSON.parse(res.getContentText());
  const text = (((data.candidates || [])[0] || {}).content || { parts: [] }).parts.map(x => x.text || '').join('');
  let got = {};
  try { got = JSON.parse(text); } catch (e) { out.note = 'Unreadable answer'; return out; }
  const yes = v => v === true ? true : v === false ? false : null;
  if (meter) { out.meterOk = yes(got.meterIsMeter); out.meter = out.meterOk === false ? null : pcNum_(got.meter); }
  if (pump) { out.pumpOk = yes(got.pumpIsPump); out.litres = out.pumpOk === false ? null : pcNum_(got.litres); }
  out.note = String(got.note || '').slice(0, 300);
  out.model = geminiModel_();
  return out;
}

const PC_PROMPT = [
  'You check fuel refill records for a steel company in Cambodia. Read the numbers in the photos.',
  'Each photo may have a dark blue strip at the bottom with an ID and a date: that is a watermark, ignore it.',
  'Photo A is a vehicle odometer (return the total distance in whole km; ignore the trip meter and the tenths digit)',
  'or a machine hour meter (return hours, with the decimal if shown).',
  'Photo B is a fuel pump. Return the litres of this refill from the main display (often marked LITRE or L).',
  'Ignore the small running-total counter (TOTAL), the price and any money amount.',
  'On rolling number wheels a digit between two numbers counts as the lower one.',
  'First say if each photo really is that kind of meter: meterIsMeter = true only when Photo A shows a vehicle odometer',
  '(or, when asked, a machine hour meter); pumpIsPump = true only when Photo B shows a fuel pump or fuel meter display.',
  'A fuel pump in Photo A, an odometer in Photo B, a person, a truck, paper, a screen or anything else is false (wrong photo).',
  'Return null for a number that is missing, blurred or cut off. Never guess.',
  'Answer JSON: {"meterIsMeter": bool|null, "meter": number|null, "pumpIsPump": bool|null, "litres": number|null,',
  '"note": "short reason when something is null or false"}. Use null for a photo marked none.',
].join(' ');

/** A photo for Gemini: the data URL the phone just sent, or the saved file from Drive. */
function pcImage_(dataUrl, url) {
  const m = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(String(dataUrl || ''));
  if (m) return { inline_data: { mime_type: m[1], data: m[2] } };
  const file = photoFile_(url);
  if (!file) return null;
  const blob = file.getBlob();
  return { inline_data: { mime_type: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) } };
}

/** GEMINI_MODEL, else the newest stable gemini-N-flash this key can use (kept 6 hours). */
function geminiModel_() {
  const set = PropertiesService.getScriptProperties().getProperty('GEMINI_MODEL');
  if (set) return set;
  const cache = CacheService.getScriptCache();
  const hit = cache.get('GEMINI_MODEL');
  if (hit) return hit;
  let best = 'gemini-2.5-flash', bestV = 0;
  try {
    const res = UrlFetchApp.fetch(GEMINI + '/models?pageSize=1000', { headers: { 'x-goog-api-key': geminiKey_() }, muteHttpExceptions: true });
    (JSON.parse(res.getContentText()).models || []).forEach(m => {
      const name = String(m.name || '').replace(/^models\//, '');
      const v = (name.match(/^gemini-(\d+(?:\.\d+)?)-flash$/) || [])[1];
      if (v && (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0 && +v > bestV) { best = name; bestV = +v; }
    });
  } catch (e) { /* keep the fallback */ }
  cache.put('GEMINI_MODEL', best, 6 * 3600);
  return best;
}

/** Run from the editor: reads the newest entry with photos and shows the result in the log. */
function photoCheckTest() {
  if (!photoCheckReady_()) throw new Error('Run fcSetup first (free Cloudflare AI), or add GEMINI_API_KEY in Script Properties.');
  const r = allRefills_().filter(x => x.odoPhoto || x.hourPhoto || x.pumpPhoto).sort((a, b) => b.dateTime - a.dateTime)[0];
  if (!r) throw new Error('No entry with photos yet.');
  const job = { id: r.id, meterUrl: r.odoPhoto || r.hourPhoto || '', meterKind: r.odoPhoto ? 'km' : 'hour', pumpUrl: r.pumpPhoto };
  const res = readMeters_(job);
  photoCheckSave_(job, res);
  ensurePhotoCheckTrigger_();
  console.log(r.id + ' (' + r.plate + ') model ' + res.model + ': typed ' + (r.km !== null ? r.km + ' km' : r.hour + ' h') + ', ' + r.litres +
    ' L. Photo: ' + res.meter + (res.meterOk === false ? ' (wrong photo)' : '') + ' / ' + res.litres + ' L' + (res.pumpOk === false ? ' (wrong photo)' : '') + '. ' + res.note);
}

// ---------- Fuel dashboard (read only) ----------
// The dashboard only reads "Fuel Refill". Its own settings (targets, vehicle types, fuel price)
// are kept as JSON in a separate "Dashboard Settings" sheet.

const DASH_SHEET = 'Dashboard Settings';
const DASH_FIELDS = [
  ['id', COL.ID_FR], ['type', COL.TYPE], ['plate', COL.PLATE], ['driver', COL.DRIVER],
  ['km', COL.KM], ['litres', COL.LITRES], ['dateTime', COL.DATETIME], ['status', COL.STATUS],
  ['user', COL.USER], ['hour', COL.HOUR], ['note', COL.NOTE],
  ['odoPhoto', COL.ODO_PHOTO], ['pumpPhoto', COL.PUMP_PHOTO], ['hourPhoto', COL.HOUR_PHOTO],
];

function dashboardData_(p, user) {
  if (!isAdmin_(user)) throw new Error('NOACCESS: Only admins can open the dashboard (Kim, 9 Dec 2026).');
  const raw = dashboardRaw_();
  raw.user = { name: user.name, role: user.role };
  return raw;
}

/**
 * "Fuel Saver of the Month" card on the Fuel app's New refill screen (Kim, 1 Nov 2026).
 * Same top 3 as the dashboard card; only names, plates and L/100 km go out. Cached 30 min
 * because reading the whole Fuel Refill sheet is slow; the phone also keeps its own copy.
 */
function fuelSaver_() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const cache = CacheService.getScriptCache(), key = 'saver_' + y + '_' + m;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const raw = dashboardRaw_();
  const s = Object.assign({ minStretches: 3, minKm: 1000 }, raw.settings || {});
  let r = FuelEngine.monthlyRecap(raw, y, m), fallback = false;
  if (!r.savers.length) {
    const prev = FuelEngine.monthlyRecap(raw, y, m - 1);
    if (prev.savers.length) { r = prev; fallback = true; }
  }
  const out = {
    year: r.year, month: r.month, fallback, minStretches: s.minStretches, minKm: s.minKm, clean: r.clean,
    list: r.savers.map(x => ({ driver: x.driver, l100: x.l100, gapPct: x.gapPct, dist: x.dist, plate: x.plate })),
    at: Date.now(),
  };
  try { cache.put(key, JSON.stringify(out), 1800); } catch (e) {}
  return out;
}

/** Everything the dashboard reads (also used for the Telegram monthly recap). */
function dashboardRaw_() {
  const sheet = refillSheet_();
  const values = sheet.getDataRange().getValues();
  const header = values.shift().map(h => String(h).trim());
  const idx = DASH_FIELDS.map(f => header.indexOf(f[1]));
  // "Entered by" goes out as the person's name from the Users sheet, never the email.
  const userCol = DASH_FIELDS.findIndex(f => f[0] === 'user');
  const names = {};
  readTable_(SHEETS.USERS).forEach((u, i) => {
    const email = String(u['Email'] || '').trim().toLowerCase();
    if (email) names[email] = String(u['Name'] || '').trim() || 'No name (Users row ' + (i + 2) + ')';
  });
  const nameOf = email => {
    const e = String(email || '').trim().toLowerCase();
    return !e ? '' : names[e] || 'Not in Users sheet';
  };
  const rows = [];
  values.forEach(r => {
    if (idx[0] < 0 || r[idx[0]] === '') return;
    rows.push(idx.map((i, k) => {
      if (i < 0) return '';
      const v = r[i];
      if (k === userCol) return nameOf(v);
      if (v instanceof Date) return v.getTime();
      // Drive photo links shortened to "d:<file id>" to keep the download small; the dashboard expands them.
      return typeof v === 'string' ? v.replace(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view.*$/, 'd:$1') : v;
    }));
  });
  return {
    columns: DASH_FIELDS.map(f => f[0]),
    rows: rows,
    types: readTable_(SHEETS.TYPES).map(t => ({
      name: String(t['Type of Refill'] || '').trim(),
      meter: String(t['Meter'] || '').trim().toLowerCase(),
    })).filter(t => t.name),
    drivers: readTable_(SHEETS.DRIVER_TRUCK).map(d => ({
      no: d['ID_DL'], name: String(d['ឈ្មោះ'] || '').trim(),
      label: String(d[DT_DRIVER] || '').trim(), plate: String(d[DT_PLATE] || '').trim(),
    })).filter(d => d.label || d.name),
    brokenPlates: driverTruck_().brokenPlates,
    settings: dashSettings_(),
    generatedAt: Date.now(),
  };
}

function dashboardSave_(p, user) {
  if (!isAdmin_(user)) throw new Error('NOACCESS: Only admins can change dashboard settings (Kim, 9 Dec 2026).');
  const text = JSON.stringify(p.settings || {});
  if (text.length > 45000) throw new Error('Settings are too large.');
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName(DASH_SHEET) || ss.insertSheet(DASH_SHEET);
  sheet.getRange(1, 1, 3, 2).setValues([
    ['Key', 'Value'],
    ['settings', text],
    ['updated', user.email + ' ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')],
  ]);
  const odo = p.odometer && typeof p.odometer === 'object' ? p.odometer : {};
  return { saved: true, odometer: setOdometer_(odo) };
}

/**
 * Dashboard Settings › Plates › Good / Odometer Broken: writes Yes (broken) or No (good) in the
 * "Odometer Broken?" column of the Truck tab (Driver & Truck when there is no Truck tab yet). Only that column changes.
 */
function setOdometer_(odo) {
  const plates = Object.keys(odo).map(k => String(k).trim().toUpperCase()).filter(Boolean);
  if (!plates.length) return { updated: 0, missing: [] };
  const want = {};
  Object.keys(odo).forEach(k => { want[String(k).trim().toUpperCase()] = odo[k] === 'broken' ? 'Yes' : 'No'; });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActive();
    const sheet = mdTab_('Truck') || ss.getSheetByName(SHEETS.TRUCK) || ss.getSheetByName(SHEETS.DRIVER_TRUCK);
    const lastCol = sheet.getLastColumn();
    const header = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h).trim());
    const codeCol = header.indexOf(DT_PLATE);
    if (codeCol < 0) throw new Error('CODE column not found in ' + sheet.getName() + '.');
    let col = header.findIndex(h => DT_BROKEN.test(h));
    if (col < 0) { col = lastCol; sheet.getRange(1, col + 1).setValue('Odometer Broken?'); }
    const n = sheet.getLastRow() - 1;
    if (n < 1) return { updated: 0, missing: plates };
    const codes = sheet.getRange(2, codeCol + 1, n, 1).getValues();
    const cells = sheet.getRange(2, col + 1, n, 1);
    const vals = cells.getValues();
    const found = {};
    let updated = 0;
    codes.forEach((c, i) => {
      const code = String(c[0] || '').trim().toUpperCase();
      if (!want[code]) return;
      found[code] = true;
      if (String(vals[i][0]).trim() !== want[code]) { vals[i][0] = want[code]; updated++; }
    });
    if (updated) cells.setValues(vals);
    delete tableCache_[SHEETS.DRIVER_TRUCK]; delete tableCache_[SHEETS.TRUCK];
    return { updated: updated, missing: plates.filter(x => !found[x]) };
  } finally {
    lock.releaseLock();
  }
}

function dashSettings_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(DASH_SHEET);
  if (!sheet) return null;
  try { return JSON.parse(String(sheet.getRange(2, 2).getValue() || 'null')); } catch (e) { return null; }
}

// ---------- Telegram notifications ----------
// Each new entry is posted to a Telegram group with a short summary and its photos.
// The bot token is kept in Script Properties (TELEGRAM_BOT_TOKEN), not in the sheet, so sheet users can't see it.
// The group's chat ID is saved in the Settings sheet (TELEGRAM_CHAT_ID) by telegramConnect(); clear it to stop posting.
// Posting happens a few seconds after saving, from a one-off trigger, so the app doesn't wait for Telegram.

const TG_HANDLER = 'sendTelegramQueue';
const TG_QUEUE = 'TG_QUEUE';
const TG_DUE = 'TG_DUE';

/**
 * Adds a new entry to the Telegram queue (called while submitRefill_ holds the lock).
 * Returns 'now' when no trigger could be scheduled, so the caller posts straight away instead.
 */
function queueTelegram_(id) {
  try {
    if (!telegramReady_()) return '';
    const props = PropertiesService.getScriptProperties();
    const queue = JSON.parse(props.getProperty(TG_QUEUE) || '[]');
    queue.push({ id: id, tries: 0 });
    props.setProperty(TG_QUEUE, JSON.stringify(queue));
    return scheduleTelegram_(5) ? 'queued' : 'now';
  } catch (e) {
    console.error(e);
    return '';
  }
}

/** Makes sure a one-off trigger will run sendTelegramQueue soon. Returns false if triggers aren't allowed. */
function scheduleTelegram_(seconds) {
  const props = PropertiesService.getScriptProperties();
  const due = Number(props.getProperty(TG_DUE)) || 0;
  if (due && Date.now() - due < 10 * 60 * 1000) return true;   // one is already on its way
  try {
    deleteTelegramTriggers_();
    ScriptApp.newTrigger(TG_HANDLER).timeBased().after(seconds * 1000).create();
    props.setProperty(TG_DUE, String(Date.now()));
    return true;
  } catch (e) {
    console.error('Telegram trigger not created: ' + e);
    return false;
  }
}

function deleteTelegramTriggers_() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === TG_HANDLER)
    .forEach(t => ScriptApp.deleteTrigger(t));
}

/** Posts every queued entry to the group. Run by the trigger; you can also run it from the editor. */
function sendTelegramQueue() {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let queue;
  try {
    try { deleteTelegramTriggers_(); } catch (e) { /* no trigger permission: posting inline */ }
    queue = JSON.parse(props.getProperty(TG_QUEUE) || '[]');
    props.deleteProperty(TG_QUEUE);
    props.deleteProperty(TG_DUE);
  } finally {
    lock.releaseLock();
  }
  if (!queue.length || !telegramReady_()) return;

  const rows = allRefills_();
  const retry = [];
  queue.forEach(item => {
    const r = rows.find(x => x.id === item.id);
    if (!r) return;
    try {
      alertUnusual_(r, rows, postRefillToTelegram_(r));
    } catch (e) {
      console.error('Telegram post failed for ' + item.id + ': ' + e);
      if (item.tries < 3) retry.push({ id: item.id, tries: item.tries + 1 });
    }
  });
  if (retry.length) {
    lock.waitLock(30000);
    try {
      const later = JSON.parse(props.getProperty(TG_QUEUE) || '[]');
      props.setProperty(TG_QUEUE, JSON.stringify(retry.concat(later)));
      scheduleTelegram_(60);
    } finally {
      lock.releaseLock();
    }
  }
}

/**
 * Sends one entry with a "Check" button: one photo with the summary, or a text message.
 * Telegram allows no buttons on an album, so 2+ photos go as an album with the summary and button just under it.
 */
function postRefillToTelegram_(r) {
  const chatId = getSetting_('TELEGRAM_CHAT_ID');
  const caption = telegramCaption_(r);
  const buttons = JSON.stringify({ inline_keyboard: [[checkButton_(r)]] });
  const photos = [r.odoPhoto, r.hourPhoto, r.pumpPhoto].map(telegramPhoto_).filter(Boolean);
  if (!photos.length) {
    return telegram_('sendMessage', { chat_id: chatId, text: caption, parse_mode: 'HTML', reply_markup: buttons });
  }
  if (photos.length === 1) {
    return telegram_('sendPhoto', { chat_id: chatId, photo: photos[0], caption: caption, parse_mode: 'HTML', reply_markup: buttons });
  }
  const payload = { chat_id: chatId };
  payload.media = JSON.stringify(photos.map((blob, i) => {
    payload['p' + i] = blob;
    return { type: 'photo', media: 'attach://p' + i };
  }));
  const album = telegram_('sendMediaGroup', payload);
  const first = Array.isArray(album) ? album[0] : album;
  const text = { chat_id: chatId, text: caption, parse_mode: 'HTML', reply_markup: buttons };
  if (first && first.message_id) text.reply_parameters = JSON.stringify({ message_id: first.message_id, allow_sending_without_reply: true });
  return telegram_('sendMessage', text);
}

/**
 * The "Check" button: opens the entry's details in the Fuel app. Telegram shows a button to everyone in the group,
 * so the app itself lets only reviewers, admins and Dashboard users see the details (canCheck_).
 */
function checkButton_(r) {
  return { text: '🔎 ពិនិត្យ · Check', url: appUrl_() + '/fuel/?check=' + encodeURIComponent(r.id) };
}

function telegramPhoto_(url) {
  // A photo just sent from the phone (data URL) is used as is; saved entries load it from Drive.
  const m = /^data:(image\/(jpeg|png));base64,(.+)$/.exec(String(url || ''));
  if (m) return Utilities.newBlob(Utilities.base64Decode(m[3]), m[1], 'photo.' + (m[2] === 'png' ? 'png' : 'jpg'));
  const id = fileIdFromUrl_(url);
  if (!id) return null;
  try {
    const blob = DriveApp.getFileById(id).getBlob();
    return blob.setName(blob.getName() || 'photo.jpg');
  } catch (e) {
    return null;
  }
}

function telegramCaption_(r) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const num = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const type = readTypes_().find(t => t.name === r.type) || { meter: 'none' };
  const when = r.dateTime
    ? Utilities.formatDate(new Date(r.dateTime), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm') : '';
  const lines = [
    '⛽ <b>ចាក់សាំងថ្មី / New fuel refill</b>',
    '<b>' + esc(r.type) + '</b>',
    '',
    (type.meter === 'km' ? '🚚 ផ្លាកលេខ / Plate: ' : '🔧 ឧបករណ៍ / Equipment: ') + '<b>' + esc(r.plate) + '</b>',
    '👤 តៃកុង / Driver: ' + esc(r.driver),
  ];
  if (r.km) lines.push('📏 កុងទ័រ / Km: <b>' + num(r.km) + '</b>');
  if (r.hour) lines.push('⏱ ម៉ោង / Hours: <b>' + num(r.hour) + '</b>');
  lines.push('🛢 ចំនួនចាក់ / Litres: <b>' + num(r.litres) + ' L</b>');
  if (when) lines.push('🕒 ' + when);
  if (r.note) lines.push('📝 សំគាល់ / Note: ' + esc(r.note.length > 300 ? r.note.slice(0, 300) + '…' : r.note));
  lines.push('🆔 <code>' + esc(r.id) + '</code>');
  return lines.join('\n');
}

function telegramReady_() {
  return !!(telegramToken_() && getSetting_('TELEGRAM_CHAT_ID'));
}

function telegramToken_() {
  return String(PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN') || '').trim();
}

/** Calls the Telegram Bot API. Follows the group if Telegram upgraded it to a supergroup (new chat ID). */
function telegram_(method, payload) {
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + telegramToken_() + '/' + method,
    { method: 'post', payload: payload, muteHttpExceptions: true });
  let body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { /* not JSON */ }
  if (body.ok) return body.result;
  const moved = body.parameters && body.parameters.migrate_to_chat_id;
  if (moved && payload.chat_id) {
    ['TELEGRAM_CHAT_ID', 'TELEGRAM_ALERT_CHAT_ID'].forEach(k => { if (getSetting_(k) === String(payload.chat_id)) setSetting_(k, String(moved)); });
    payload.chat_id = String(moved);
    return telegram_(method, payload);
  }
  throw new Error('Telegram ' + method + ': ' + (body.description || 'HTTP ' + res.getResponseCode()));
}

// ---------- Waiting for review ----------
// Count of entries with no Review Status, for the reviewer badges. Kept for a minute so the
// home menu stays fast; a new entry or a review clears it straight away.
const PENDING_CACHE = 'PENDING_COUNT';

function pendingCount_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(PENDING_CACHE);
  if (hit !== null) return Number(hit) || 0;
  const sheet = refillSheet_();
  const cols = headerIndex_(sheet);
  const n = sheet.getLastRow() - 1;
  if (n < 1 || cols[COL.STATUS] === undefined) return 0;
  const ids = sheet.getRange(2, cols[COL.ID_FR] + 1, n, 1).getValues();
  const status = sheet.getRange(2, cols[COL.STATUS] + 1, n, 1).getValues();
  let count = 0;
  ids.forEach((r, i) => { if (r[0] !== '' && String(status[i][0]).trim() === '') count++; });
  cache.put(PENDING_CACHE, String(count), 60);
  return count;
}

function pendingChanged_() {
  try { CacheService.getScriptCache().remove(PENDING_CACHE); } catch (e) { /* the count catches up within a minute */ }
}

// ---------- Unusual refill alerts (Telegram) ----------
// Sent to the alerts group (TELEGRAM_ALERT_CHAT_ID, connect it with telegramConnectAlerts) when a refill looks out of the ordinary:
//  · litres well above that truck's usual refill (1.5 × the median of its last 10, and at least 20 L more),
//  · a second refill for the same plate on the same day,
//  · km since the last refill above the dashboard's "Maximum km between refills" (Settings, default 2,000).
// Worded "Requires Investigation": it never says anyone did something wrong.
// Turn off by setting TELEGRAM_ALERTS = No in the Settings sheet.
const ALERT_LITRES_X = 1.5;

function median_(list) {
  const a = list.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** What is unusual about entry r, compared with the earlier entries of the same plate. */
function unusualRefill_(r, rows) {
  const out = { usual: null, sameDay: 0, kmGap: null };
  if (!r.plate || !r.dateTime) return out;
  const tz = Session.getScriptTimeZone();
  const day = t => Utilities.formatDate(new Date(t), tz, 'yyyy-MM-dd');
  const before = rows
    .filter(x => x.id !== r.id && x.plate === r.plate && x.type === r.type && x.status !== STATUS_BAD && x.dateTime && x.dateTime < r.dateTime)
    .sort((a, b) => b.dateTime - a.dateTime);

  const recent = before.filter(x => x.litres > 0).slice(0, 10).map(x => x.litres);
  if (recent.length >= 3) {
    const usual = median_(recent);
    if (r.litres > usual * ALERT_LITRES_X && r.litres - usual >= 20) out.usual = usual;
  }
  out.sameDay = before.filter(x => day(x.dateTime) === day(r.dateTime)).length;

  const broken = driverTruck_().brokenPlates.indexOf(r.plate) >= 0;
  const last = before.find(x => x.km > 1);
  if (r.km > 1 && last && !broken) {
    const maxJump = Number((dashSettings_() || {}).maxJumpKm) || 2000;
    if (r.km - last.km > maxJump) out.kmGap = r.km - last.km;
  }
  return out;
}

/** Posts the alert when something is unusual. replyTo: what Telegram returned for the entry's own post. */
function alertUnusual_(r, rows, replyTo) {
  try {
    if (!alertsReady_() || isNo_(getSetting_('TELEGRAM_ALERTS'))) return;
    const u = unusualRefill_(r, rows);
    if (u.usual === null && !u.sameDay && u.kmGap === null) return;
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const num = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
    const lines = [
      '⚠️ <b>ការចាក់ខុសធម្មតា · Unusual refill</b>',
      '🚚 <b>' + esc(r.plate) + '</b> · ' + esc(r.driver),
      '⛽ <b>' + num(r.litres) + ' L</b>' + (u.usual !== null ? ' (ធម្មតា / usual ~' + num(u.usual) + ' L)' : ''),
    ];
    if (u.sameDay) lines.push('🔁 ចាក់លើកទី ' + (u.sameDay + 1) + ' នៅថ្ងៃនេះ / refill no. ' + (u.sameDay + 1) + ' today');
    if (u.kmGap !== null) lines.push('📏 ' + num(u.kmGap) + ' km ពីលើកមុន / since the last refill');
    lines.push('👉 Requires Investigation');
    if (r.dateTime) lines.push('🕒 ' + Utilities.formatDate(new Date(r.dateTime), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm'));
    lines.push('🆔 <code>' + esc(r.id) + '</code>');
    const chatId = getSetting_('TELEGRAM_ALERT_CHAT_ID');
    const payload = { chat_id: chatId, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true,
      reply_markup: JSON.stringify({ inline_keyboard: [[checkButton_(r), { text: '📊 Dashboard', url: appUrl_() + '/dashboard/' }]] }) };
    // Shown as a reply under the entry's post only if alerts ever go to the same group.
    const first = Array.isArray(replyTo) ? replyTo[0] : replyTo;
    if (first && first.message_id && chatId === getSetting_('TELEGRAM_CHAT_ID')) {
      payload.reply_parameters = JSON.stringify({ message_id: first.message_id, allow_sending_without_reply: true });
    }
    telegram_('sendMessage', payload);
  } catch (e) {
    console.error('Unusual refill alert failed for ' + r.id + ': ' + e);   // never blocks the entry's own post
  }
}

/** Alerts and the recap go to their own group (TELEGRAM_ALERT_CHAT_ID, set by telegramConnectAlerts). */
function alertsReady_() {
  return !!(telegramToken_() && getSetting_('TELEGRAM_ALERT_CHAT_ID'));
}

function appUrl_() {
  return (getSetting_('APP_URL') || 'https://isteel-app.pages.dev').replace(/\/+$/, '');
}

// ---------- Monthly recap (Telegram) ----------
// On the 1st of each month at about 08:00, last month's figures go to the alerts group (TELEGRAM_ALERT_CHAT_ID). The numbers come from
// the dashboard's own engine (FuelEngine at the end of this file), so they match the dashboard.
// The timer is created automatically the first time someone opens the home menu after this update.
// Turn off by setting TELEGRAM_RECAP = No in the Settings sheet. To try it now, run telegramSendRecap.
const RECAP_HANDLER = 'sendMonthlyRecap';
const MONTHS_KM = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function ensureRecapTrigger_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('RECAP_TRIGGER')) return;
  if (Date.now() - (Number(props.getProperty('RECAP_TRIGGER_TRIED')) || 0) < 24 * 3600 * 1000) return;   // failed: try again tomorrow
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    if (props.getProperty('RECAP_TRIGGER')) return;
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === RECAP_HANDLER)) {
      ScriptApp.newTrigger(RECAP_HANDLER).timeBased().onMonthDay(1).atHour(8).create();
    }
    props.setProperty('RECAP_TRIGGER', String(Date.now()));
  } catch (e) {
    props.setProperty('RECAP_TRIGGER_TRIED', String(Date.now()));
    console.error('Monthly recap timer not created: ' + e);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Adds the TELEGRAM_ALERTS and TELEGRAM_RECAP rows (Yes) to the Settings sheet once, so they are easy to find.
 * Change a value to No to stop that message. Rows already there are left as they are.
 */
function ensureTelegramSettings_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('TG_SETTINGS_ROWS')) return;
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(SHEETS.SETTINGS);
    if (!sheet) return;
    const keys = sheet.getDataRange().getValues().map(r => String(r[0]).trim());
    [['TELEGRAM_ALERTS', 'Yes', 'Unusual refill alerts in the Telegram group. No = off.'],
     ['TELEGRAM_RECAP', 'Yes', 'Monthly recap in the Telegram group on the 1st at 08:00. No = off.']]
      .forEach(row => { if (keys.indexOf(row[0]) < 0) sheet.appendRow(row); });
    delete tableCache_[SHEETS.SETTINGS];
    props.setProperty('TG_SETTINGS_ROWS', String(Date.now()));
  } catch (e) {
    console.error('Telegram settings rows not added: ' + e);
  }
}

/** Run by the monthly timer: sends last month's recap. */
function sendMonthlyRecap() {
  if (!alertsReady_() || isNo_(getSetting_('TELEGRAM_RECAP'))) return;
  const now = new Date();
  const recap = FuelEngine.monthlyRecap(dashboardRaw_(), now.getFullYear(), now.getMonth() - 1);
  telegram_('sendMessage', { chat_id: getSetting_('TELEGRAM_ALERT_CHAT_ID'), text: recapText_(recap), parse_mode: 'HTML', disable_web_page_preview: true });
}

/** Run from the editor to send last month's recap now (to try it). */
function telegramSendRecap() {
  if (!alertsReady_()) throw new Error('The alerts group is not connected yet: run telegramConnectAlerts first.');
  ensureTelegramSettings_();
  sendMonthlyRecap();
}

function recapText_(r) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const n0 = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const n1 = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const prevName = MONTHS_EN[(r.month + 11) % 12];
  const lines = ['🏆 <b>សង្ខេបប្រចាំខែ' + MONTHS_KM[r.month] + ' · ' + MONTHS_EN[r.month] + ' ' + r.year + ' recap</b>', ''];
  lines.push('⛽ <b>' + n0(r.litres) + ' L</b>' + (r.spent !== null ? ' · <b>' + esc(r.currency) + n0(r.spent) + '</b>' : '') + ' · ' + n0(r.refills) + ' refills');
  if (r.prevLitres > 0) {
    const d = (r.litres / r.prevLitres - 1) * 100;
    lines.push('    ' + (Math.abs(d) < 1 ? 'about the same as ' : (d > 0 ? '▲ ' : '▼ ') + n0(Math.abs(d)) + '% vs ') + prevName);
  }
  if (r.l100 !== null) {
    let line = '📈 <b>' + n1(r.l100) + ' L/100 km</b>';
    if (r.prevL100) {
      const d = (r.l100 / r.prevL100 - 1) * 100;
      line += ' (' + (Math.abs(d) < 1 ? 'same as ' : (d > 0 ? '▲ ' : '▼ ') + n0(Math.abs(d)) + '% vs ') + prevName + ')';
    }
    lines.push(line);
  }
  if (r.budget > 0 && r.spent !== null) {
    const diff = r.spent - r.budget;
    lines.push('💰 Budget ' + esc(r.currency) + n0(r.budget) + ': ' + (diff > 0 ? '▲ ' + esc(r.currency) + n0(diff) + ' over' : '▼ ' + esc(r.currency) + n0(-diff) + ' under'));
  }
  lines.push('');
  if (r.savers.length) {
    lines.push('<b>Fuel Saver of the Month</b>');
    const medals = ['🥇', '🥈', '🥉'];
    r.savers.forEach((s, i) => lines.push(medals[i] + ' ' + esc(s.driver) + ' · ' + n1(s.l100) + ' L/100 km'));
    lines.push('');
  }
  lines.push('⭐ Complete Data: <b>' + n0(r.clean) + '</b> ' + (r.clean === 1 ? 'driver' : 'drivers') + ' with no data problems');
  if (r.investigate.length) {
    lines.push('🔎 Requires Investigation: ' + r.investigate.length + ' ' + (r.investigate.length === 1 ? 'vehicle' : 'vehicles')
      + ' (' + esc(r.investigate.slice(0, 5).join(', ')) + (r.investigate.length > 5 ? ' …' : '') + ')');
  }
  if (r.pending) lines.push('🧾 ' + n0(r.pending) + ' refills still waiting for review (not counted yet)');
  lines.push('🎉 អរគុណ! Thank you all!');
  lines.push('👉 <a href="' + appUrl_() + '/dashboard/">Dashboard</a>');
  return lines.join('\n');
}

/**
 * Run once from the editor (Kim's request, 9 Oct 2026): makes every driver name in "Fuel Refill"
 * match the numbered name in Driver & Truck column C, e.g. "សេង រដ្ឋា" → "15.សេង រដ្ឋា", 36 → "36.ខាត់ ស៊ីហា".
 * Only the driver column changes. Every change (and any name it can't match) is listed in a new
 * "Driver name fixes" sheet, which also keeps the old values.
 */
function fixDriverNames() {
  const plain = s => String(s).replace(/^\s*[0-9០-៩]+\s*[.)\-]?\s*/, '').replace(/\s+/g, ' ').trim();
  const byNo = {}, byName = {}, labels = {};
  readTable_(SHEETS.DRIVER_TRUCK).forEach(r => {
    const label = String(r[DT_DRIVER] || '').trim();
    if (!label) return;
    labels[label] = true;
    const m = label.match(/^\s*([0-9០-៩]+)\s*\./);
    const no = m ? toNumber_(m[1]) : toNumber_(r['ID_DL']);
    if (no && !byNo[no]) byNo[no] = label;
    const key = plain(label);
    (byName[key] = byName[key] || []).push({ label: label, plate: String(r[DT_PLATE] || '').trim() });
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = refillSheet_();
    const cols = headerIndex_(sheet);
    const n = sheet.getLastRow() - 1;
    if (n < 1) return 'No rows.';
    const all = sheet.getRange(2, 1, n, sheet.getLastColumn()).getValues();
    const drv = cols[COL.DRIVER], plateCol = cols[COL.PLATE], idCol = cols[COL.ID_FR];
    const out = all.map(r => [r[drv]]);
    const log = [];
    all.forEach((r, i) => {
      const v = String(r[drv] === null ? '' : r[drv]).trim();
      if (!v || labels[v]) return;
      let next = '';
      if (/^[0-9០-៩]+(\.0+)?$/.test(v)) {
        next = byNo[toNumber_(v)] || '';
      } else {
        const list = byName[plain(v)] || [];
        const plate = String(r[plateCol] || '').trim();
        next = (list.find(x => x.plate === plate) || list[0] || {}).label || '';
      }
      log.push([i + 2, r[idCol], v, next || '(not found, left as is)']);
      if (next) out[i][0] = next;
    });
    if (log.length) {
      sheet.getRange(2, drv + 1, n, 1).setValues(out);
      const ss = SpreadsheetApp.getActive();
      const logSheet = ss.getSheetByName('Driver name fixes') || ss.insertSheet('Driver name fixes');
      logSheet.clear();
      logSheet.getRange(1, 1, 1, 4).setValues([['Row', 'ID_FR', 'Old name', 'New name']]).setFontWeight('bold');
      logSheet.getRange(2, 1, log.length, 4).setValues(log);
    }
    const fixed = log.filter(x => x[3].indexOf('(not found') !== 0).length;
    const msg = 'Driver names fixed: ' + fixed + '. Not found: ' + (log.length - fixed) + '.';
    console.log(msg);
    return msg;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Run once from the editor (Kim's request, 17 Oct 2026): puts back the truck plates that Google Sheets
 * turned into 0 (plates like 3E-2588 were read as a number). For each such row it picks the plate from
 * the driver's own truck, checked against the km reading, or else the one truck whose last km fits.
 * Only the plate column changes, and the whole column is set to Plain text so it can't happen again.
 * Every row is listed in a new "Plate fixes" sheet; rows it can't be sure about stay 0 there for a manual fix.
 */
function fixZeroPlates() {
  const ePlate = v => /^\d+E-\d+$/i.test(String(v || '').trim());
  const masterPlate = {};
  const candidates = [];
  readTable_(SHEETS.DRIVER_TRUCK).forEach(r => {
    const code = String(r[DT_PLATE] || '').trim().toUpperCase();
    if (!ePlate(code)) return;
    if (candidates.indexOf(code) < 0) candidates.push(code);
    const label = String(r[DT_DRIVER] || '').trim();
    if (label && !masterPlate[label]) masterPlate[label] = code;
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = refillSheet_();
    const cols = headerIndex_(sheet);
    const n = sheet.getLastRow() - 1;
    if (n < 1) return 'No rows.';
    const all = sheet.getRange(2, 1, n, sheet.getLastColumn()).getValues();
    const plateCol = cols[COL.PLATE], drvCol = cols[COL.DRIVER], kmCol = cols[COL.KM];
    const idCol = cols[COL.ID_FR], dtCol = cols[COL.DATETIME];
    const rows = all.map((r, i) => {
      const dt = r[dtCol];
      const km = kmCol === undefined ? NaN : toNumber_(r[kmCol]);
      return { i: i, id: r[idCol], plate: String(r[plateCol] === null ? '' : r[plateCol]).trim().toUpperCase(),
        driver: String(r[drvCol] || '').trim(), km: km > 0 ? km : null, t: dt instanceof Date ? dt.getTime() : 0 };
    }).sort((a, b) => a.t - b.t || a.i - b.i);
    rows.forEach(r => { if (ePlate(r.plate) && candidates.indexOf(r.plate) < 0) candidates.push(r.plate); });

    const lastKm = {}, used = {};   // per plate: last km so far; per driver: how often each E-plate was used
    const log = [];
    rows.forEach(r => {
      if (r.plate === '0') {
        const counts = used[r.driver] || {};
        const mine = masterPlate[r.driver]
          || Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || '';
        const gap = c => (r.km !== null && lastKm[c] !== undefined) ? r.km - lastKm[c] : null;
        const fits = c => { const g = gap(c); return g !== null && g >= 0 && g <= 3000; };
        let plate = '', how = '';
        if (mine && (r.km === null || lastKm[mine] === undefined || fits(mine))) {
          plate = mine; how = "driver's truck" + (fits(mine) ? ', km fits (+' + gap(mine) + ')' : '');
        } else {
          const ok = candidates.filter(fits).sort((a, b) => gap(a) - gap(b));
          if (ok.length === 1 || (ok.length > 1 && gap(ok[1]) - gap(ok[0]) > 500)) {
            plate = ok[0]; how = 'km follows on from this truck (+' + gap(ok[0]) + ')';
          } else {
            how = ok.length ? 'not sure: ' + ok.slice(0, 3).join(', ') : 'no truck matches the km';
          }
        }
        log.push([r.i + 2, r.id, r.driver, r.km === null ? '' : r.km, plate || '(left as 0)', how]);
        if (plate) r.plate = plate;
      }
      if (ePlate(r.plate)) {
        if (r.km !== null) lastKm[r.plate] = r.km;
        const u = used[r.driver] = used[r.driver] || {};
        u[r.plate] = (u[r.plate] || 0) + 1;
      }
    });

    sheet.getRange(2, plateCol + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
    log.forEach(l => { if (l[4].charAt(0) !== '(') sheet.getRange(l[0], plateCol + 1).setValue(l[4]); });
    const ss = SpreadsheetApp.getActive();
    const logSheet = ss.getSheetByName('Plate fixes') || ss.insertSheet('Plate fixes');
    logSheet.clear();
    logSheet.getRange(1, 1, 1, 6).setValues([['Row', 'ID_FR', 'Driver', 'Km', 'New plate', 'How']]).setFontWeight('bold');
    if (log.length) logSheet.getRange(2, 1, log.length, 6).setNumberFormat('@').setValues(log.map(l => l.map(String)));
    const fixed = log.filter(l => l[4].charAt(0) !== '(').length;
    const msg = 'Plates fixed: ' + fixed + '. Left as 0: ' + (log.length - fixed) + '.';
    console.log(msg);
    return msg;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Run once from the editor: finds the group the bot was added to, saves its chat ID in the
 * Settings sheet and posts a test message there. Before running it, add the bot to the group
 * and send /start@<bot name> in the group.
 */
function telegramConnect() {
  const found = telegramGroups_();
  const chatId = found.ids[found.ids.length - 1];
  setSetting_('TELEGRAM_CHAT_ID', chatId);
  telegram_('sendMessage', { chat_id: chatId,
    text: '✅ Fuel Refill App ភ្ជាប់រួចរាល់។ ការចាក់សាំងថ្មីនឹងបង្ហាញនៅទីនេះ។\nFuel Refill App is connected. New refills will be posted here.' });
  Logger.log('Connected to "' + found.groups[chatId] + '" (' + chatId + ') as @' + found.bot.username);
}

/**
 * Run once from the editor to send unusual-refill alerts and the monthly recap to a second group
 * (Kim, 10 Oct 2026): add the same bot to that group, send /start@<bot> there, then run this.
 * It picks the most recently active group that is not the new-refill group.
 */
function telegramConnectAlerts() {
  const found = telegramGroups_();
  const main = getSetting_('TELEGRAM_CHAT_ID');
  const ids = found.ids.filter(id => id !== main);
  if (!ids.length) {
    throw new Error('Only the new-refill group was found. Add @' + found.bot.username + ' to the alerts group, send /start@' +
      found.bot.username + ' in that group, then run telegramConnectAlerts again.');
  }
  const chatId = ids[ids.length - 1];
  setSetting_('TELEGRAM_ALERT_CHAT_ID', chatId);
  telegram_('sendMessage', { chat_id: chatId,
    text: '✅ ក្រុមនេះនឹងទទួលការជូនដំណឹងចាក់ខុសធម្មតា និងសង្ខេបប្រចាំខែ។\nThis group will get unusual refill alerts and the monthly recap.' });
  Logger.log('Alerts and recap go to "' + found.groups[chatId] + '" (' + chatId + ')');
}

/** Groups the bot has seen recently, oldest first by last activity. */
function telegramGroups_() {
  if (!telegramToken_()) throw new Error('Add TELEGRAM_BOT_TOKEN in Project Settings → Script Properties first.');
  const bot = telegram_('getMe', {});
  let updates;
  try {
    updates = telegram_('getUpdates', { limit: '100' });
  } catch (e) {
    if (/webhook/i.test(e.message)) throw new Error('This bot has a webhook set by another tool. Remove it first, then run this again.');
    throw e;
  }
  const groups = {};
  updates.forEach(u => {
    const m = u.message || u.my_chat_member || u.channel_post || u.edited_message;
    const chat = m && m.chat;
    if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return;
    delete groups[chat.id];                       // keep the most recently active group last
    groups[chat.id] = chat.title || String(chat.id);
  });
  const ids = Object.keys(groups);
  if (!ids.length) {
    throw new Error('No group found. Add @' + bot.username + ' to the group, send /start@' + bot.username +
      ' in the group, then run this again.');
  }
  if (ids.length > 1) Logger.log('Groups seen: ' + ids.map(id => groups[id] + ' (' + id + ')').join(', '));
  return { bot: bot, groups: groups, ids: ids };
}

/** Optional: posts the newest entry to the group so you can see what a notification looks like. */
function telegramSendLatest() {
  const latest = allRefills_().sort((a, b) => (b.dateTime || 0) - (a.dateTime || 0))[0];
  if (!latest) throw new Error('No entries yet.');
  postRefillToTelegram_(latest);
}

// ---------- Validation ----------

function validate_(p, editingId, entryTime) {
  const type = readTypes_().find(t => t.name === String(p.type || ''));
  if (!type) throw new Error('Choose what the fuel is for.');
  const meter = type.meter;
  const lists = driverTruck_();

  // Trucks pick a plate from the CODE column; every other type is free text.
  const plate = String(p.plate || '').trim();
  if (!plate) throw new Error(meter === 'km' ? 'Plate number is required.' : 'Equipment / purpose is required.');
  if (meter === 'km' && lists.plates.indexOf(plate) < 0) {
    throw new Error('Plate "' + plate + '" is not in the Truck sheet.');
  }
  const equipList = equipmentByType_()[type.name];
  if (meter !== 'km' && equipList && equipList.indexOf(plate) < 0) {
    throw new Error('Equipment "' + plate + '" is not in the Equipment sheet.');
  }

  const driver = String(p.driver || '').trim();
  if (!driver) throw new Error('Driver name is required.');
  if (!lists.drivers.some(d => d.name === driver)) {
    throw new Error('Driver "' + driver + '" is not in the Driver & Truck sheet.');
  }

  const litres = toNumber_(p.litres);
  if (!(litres > 0)) throw new Error('Litres must be more than 0.');

  // "Meter broken" ticked in the app: no km and no odometer photo; the note says so for the reviewer.
  const broken = meter === 'km' && !!p.meterBroken;
  const brokenText = 'កុងទ័រខូច / Odometer broken';
  let note = String(p.note || '').trim();
  if (broken && note.indexOf(brokenText) !== 0) note = brokenText + (note ? ' · ' + note : '');
  const limit = Number(getSetting_('LITRE_LIMIT')) || 250;
  if (litres > limit && !note) throw new Error('More than ' + limit + ' L: please add a note.');

  let km = null, hour = null;
  const last = lastReadings_(editingId, entryTime)[plate] || {};
  if (meter === 'km') {
    km = broken ? null : toNumber_(p.km);
    if (isNaN(km)) km = null;
    if (type.required && !broken && !(km > 0)) throw new Error('Odometer (km) is required, or tick Meter broken.');
    if (type.required && !broken && !editingId && !p.odoPhoto) throw new Error('Odometer photo is required.');
    // 0, 1, 100… typed because the meter can't be read: ask for the tick box instead. New trucks (last reading under 1,000) are fine.
    if (km > 0 && km < MIN_KM && !(last.km && last.km < MIN_KM)) throw new Error('Km ' + km + ' looks wrong (under ' + MIN_KM + '). If the odometer is broken, tick Meter broken.');
    if (km && last.km && km <= last.km && !note) throw new Error('Km is not higher than the last reading (' + last.km + '): please add a note.');
  }
  if (meter === 'hour') {
    hour = toNumber_(p.hour);
    if (isNaN(hour)) hour = null;
    if (type.required && !(hour > 0)) throw new Error('Hour meter reading is required.');
    if (type.required && !editingId && !p.hourPhoto) throw new Error('Hour meter photo is required.');
    if (hour && last.hour && hour <= last.hour && !note) throw new Error('Hour meter is not higher than the last reading (' + last.hour + '): please add a note.');
  }

  if (!editingId && !p.pumpPhoto) throw new Error('Fuel pump photo is required.');

  let latLong = '';
  if (!editingId) {
    const lat = Number(p.lat), lng = Number(p.lng);
    if (!isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0)) throw new Error('GPS location is required. Turn on location and try again.');
    latLong = lat.toFixed(6) + ', ' + lng.toFixed(6);
  }

  return { type: type.name, meter: meter, meterRequired: type.required, plate: plate, driver: driver,
           km: km, hour: hour, litres: litres, note: note, latLong: latLong, meterBroken: broken };
}

// ---------- Data helpers ----------

/** Refill types. Meter: km | hour | none. Meter Required: Yes/No. Default Equipment: pre-filled text. */
function readTypes_() {
  return readTable_(SHEETS.TYPES)
    .filter(t => t['Type of Refill'])
    .map(t => {
      const meter = String(t['Meter'] || 'none').trim().toLowerCase();
      const req = t['Meter Required'];
      return {
        name: String(t['Type of Refill']).trim(),
        meter: meter,
        required: meter !== 'none' && (req === undefined || req === '' || isYes_(req)),
        defaultEquipment: String(t['Default Equipment'] || '').trim(),
      };
    });
}

/**
 * A driver or truck typed in the app that is not in the lists yet (newDriver / newPlate flags) is
 * added to the "Driver & Truck" sheet first. A new driver gets the next number, written like the
 * existing rows: ID_DL 39, ឈ្មោះ "មាស តារា", ឈ្មោះតៃកុង "39.មាស តារា". Runs inside the submit lock.
 */
function addNewNames_(p) {
  const wantDriver = p.newDriver && String(p.driver || '').trim();
  const wantPlate = p.newPlate && String(p.plate || '').trim();
  if (!wantDriver && !wantPlate) return;
  const type = readTypes_().find(t => t.name === String(p.type || ''));
  const lists = driverTruck_();
  const row = {};

  if (wantPlate && type && type.meter === 'km') {
    const plate = cleanPlate_(p.plate);
    if (!/^[A-Z0-9][A-Z0-9.\-]{1,19}$/.test(plate)) throw new Error('Plate "' + p.plate + '" does not look like a plate number.');
    const key = x => String(x).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const same = lists.plates.find(x => key(x) === key(plate));
    p.plate = same || plate;
    if (!same) row[DT_PLATE] = plate;
  }

  if (wantDriver) {
    // Typed names may carry a number already ("39. មាស តារា"): keep only the name.
    const name = String(p.driver).replace(/^\s*[0-9០-៩]+\s*[.)\-]?\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) throw new Error('Driver name is required.');
    const plain = s => String(s).replace(/^\s*[0-9០-៩]+\s*[.)\-]?\s*/, '').replace(/\s+/g, ' ').trim();
    const same = lists.drivers.find(d => plain(d.name) === name);
    if (same) {
      p.driver = same.name;
    } else {
      const rows = readTable_(SHEETS.DRIVER_TRUCK);
      let max = 0, last = null;
      rows.forEach(r => {
        const m = String(r[DT_DRIVER] || '').match(/^\s*([0-9០-៩]+)\s*\./);
        const n = Math.max(toNumber_(r['ID_DL']) || 0, m ? toNumber_(m[1]) || 0 : 0);
        if (n >= max) { max = n; last = r; }
      });
      const no = max + 1;
      const label = (no < 10 ? '0' : '') + no + '.' + name;
      row['ID_DL'] = no;
      row['ឈ្មោះ'] = name;
      row[DT_DRIVER] = label;
      if (last && last['ក្រុមហ៊ុន']) row['ក្រុមហ៊ុន'] = last['ក្រុមហ៊ុន'];
      if (!row[DT_PLATE] && type && type.meter === 'km' && p.plate) row[DT_PLATE] = String(p.plate).trim();
      p.driver = label;
    }
  }

  if (!row[DT_PLATE] && !row[DT_DRIVER]) return;
  const ss = SpreadsheetApp.getActive();
  const append = (sheet, data) => {
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const rowNum = sheet.getLastRow() + 1;
    if (rowNum > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
    const at = {};
    header.forEach((h, i) => { at[h] = i; });
    keepText_(sheet, rowNum, at, [DT_PLATE, DT_DRIVER]);
    sheet.getRange(rowNum, 1, 1, header.length).setValues([header.map(h => data[h] === undefined ? '' : data[h])]);
  };
  // A new truck goes to the Truck tab (one row per plate); a new driver goes to Driver & Truck with it as usual truck.
  const truckTab = mdTab_('Truck') || ss.getSheetByName(SHEETS.TRUCK);
  if (truckTab && wantPlate && row[DT_PLATE] && !lists.plates.some(x => x.toUpperCase() === String(row[DT_PLATE]).toUpperCase())) {
    append(truckTab, { CODE: row[DT_PLATE], 'ក្រុមហ៊ុន': row['ក្រុមហ៊ុន'] || 'ISI Steel', 'Odometer Broken?': 'No' });
  }
  if (row[DT_DRIVER] || !truckTab) append(ss.getSheetByName(SHEETS.DRIVER_TRUCK), row);
  delete tableCache_[SHEETS.DRIVER_TRUCK]; delete tableCache_[SHEETS.TRUCK];
}

/** "3f 8691" or "3F8691" → "3F-8691", the way plates are written in the CODE column. */
function cleanPlate_(v) {
  const s = String(v || '').toUpperCase().trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
  const m = s.match(/^(\d[A-Z]{1,2})-?(\d{4})$/);
  return m ? m[1] + '-' + m[2] : s;
}

/**
 * Dropdown lists (Kim, 8 Nov 2026): plates from the "Truck" tab (one row per plate) plus any usual truck still only
 * in "Driver & Truck"; drivers from "Driver & Truck" with their usual truck. Any driver can take any truck.
 */
function driverTruck_() {
  const rows = readTable_(SHEETS.DRIVER_TRUCK);
  const trucks = readTable_(SHEETS.TRUCK);
  const plates = [], drivers = [];
  trucks.forEach(r => { const code = String(r[DT_PLATE] || '').trim(); if (code && plates.indexOf(code) < 0) plates.push(code); });
  rows.forEach(r => {
    const name = String(r[DT_DRIVER] || '').trim();
    const code = String(r[DT_PLATE] || '').trim();
    if (code && plates.indexOf(code) < 0) plates.push(code);
    if (name && !drivers.some(d => d.name === name)) drivers.push({ name: name, plate: code });
  });
  plates.sort();
  return { plates: plates, drivers: drivers, brokenPlates: brokenPlates_(trucks.length ? trucks : rows) };
}

/** Plates whose "Odometer Broken?" cell says Yes (also accepts Y, True, ខូច). */
function brokenPlates_(rows) {
  const out = [];
  rows.forEach(r => {
    const key = Object.keys(r).find(k => DT_BROKEN.test(k));
    const v = key ? String(r[key] || '').trim().toLowerCase() : '';
    const code = String(r[DT_PLATE] || '').trim();
    if (code && /^(yes|y|true|ខូច|បាទ|ចាស)$/.test(v) && out.indexOf(code) < 0) out.push(code);
  });
  return out;
}

/** Equipment dropdowns per refill type from the "Equipment" sheet. Types without rows use free text. */
function equipmentByType_() {
  const out = {};
  readTable_(SHEETS.EQUIPMENT).forEach(r => {
    const name = String(r['Equipment'] || '').trim();
    const type = String(r['Type of Refill'] || '').trim();
    if (!name || !type || (r['Active'] !== undefined && r['Active'] !== '' && !isYes_(r['Active']))) return;
    (out[type] || (out[type] = [])).push(name);
  });
  return out;
}

// Plates like 3E-2588 look like numbers to Google Sheets (3 × 10^-2588, saved as 0), so these
// cells are set to Plain text before anything is written to them.
const TEXT_COLS = [COL.PLATE, COL.DRIVER, COL.NOTE];

function keepText_(sheet, rowNum, cols, names) {
  names.forEach(n => { if (cols[n] !== undefined) sheet.getRange(rowNum, cols[n] + 1).setNumberFormat('@'); });
}

function refillSheet_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEETS.REFILL);
  if (!sheet) throw new Error('Sheet "' + SHEETS.REFILL + '" not found.');
  return sheet;
}

const headerCache_ = {};

function headerIndex_(sheet) {
  if (headerCache_[sheet.getName()]) return headerCache_[sheet.getName()];
  const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const idx = {};
  header.forEach((h, i) => { if (h !== '') idx[String(h).trim()] = i; });
  [COL.HOUR, COL.HOUR_PHOTO, COL.UPDATED_AT].forEach(name => {
    if (idx[name] === undefined) {               // add missing app columns once
      const c = sheet.getLastColumn() + 1;
      sheet.getRange(1, c).setValue(name);
      idx[name] = c - 1;
    }
  });
  return (headerCache_[sheet.getName()] = idx);
}

// Each small sheet is read at most once per request; setSetting_ clears the Settings copy.
const tableCache_ = {};

function readTable_(name) {
  if (!tableCache_[name]) tableCache_[name] = readTableNow_(name);
  return tableCache_[name];
}

function readTableNow_(name) {
  const sheet = mdOf_(name) || SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const header = values.shift().map(h => String(h).trim());
  return values.map(r => {
    const o = {};
    header.forEach((h, i) => { if (h) o[h] = r[i]; });
    return o;
  });
}

function allRefills_() {
  const sheet = refillSheet_();
  const cols = headerIndex_(sheet);
  const values = sheet.getDataRange().getValues();
  values.shift();
  const get = (r, name) => cols[name] === undefined ? '' : r[cols[name]];
  return values.filter(r => get(r, COL.ID_FR)).map(r => {
    const dt = get(r, COL.DATETIME);
    return {
      id: String(get(r, COL.ID_FR)),
      type: String(get(r, COL.TYPE)),
      plate: String(get(r, COL.PLATE)),
      driver: String(get(r, COL.DRIVER)),
      km: get(r, COL.KM) === '' ? null : Number(get(r, COL.KM)),
      hour: get(r, COL.HOUR) === '' ? null : Number(get(r, COL.HOUR)),
      litres: Number(get(r, COL.LITRES)) || 0,
      note: String(get(r, COL.NOTE)),
      latLong: String(get(r, COL.LATLONG)),
      user: String(get(r, COL.USER)).toLowerCase(),
      dateTime: dt instanceof Date ? dt.getTime() : null,
      status: String(get(r, COL.STATUS)),
      reviewedBy: String(get(r, COL.REVIEWED_BY)),
      reviewedAt: get(r, COL.REVIEWED_AT) instanceof Date ? get(r, COL.REVIEWED_AT).getTime() : null,
      updatedAt: get(r, COL.UPDATED_AT) instanceof Date ? get(r, COL.UPDATED_AT).getTime() : null,
      odoPhoto: String(get(r, COL.ODO_PHOTO)),
      hourPhoto: String(get(r, COL.HOUR_PHOTO)),
      pumpPhoto: String(get(r, COL.PUMP_PHOTO)),
      signature: String(get(r, COL.SIGNATURE)),
      sapStatus: String(get(r, COL.SAP_STATUS)),
      sapAt: get(r, COL.SAP_AT) instanceof Date ? get(r, COL.SAP_AT).getTime() : null,
      sapDoc: String(get(r, COL.SAP_DOC) == null ? '' : get(r, COL.SAP_DOC)),
    };
  });
}

/**
 * Most recent km / hour reading per plate, ignoring rejected entries, placeholder readings (0 or 1),
 * the entry being edited and (optionally) entries at or after beforeTime.
 */
function lastReadings_(excludeId, beforeTime) {
  const out = {};
  allRefills_().forEach(r => {
    if (r.status === STATUS_BAD || r.id === excludeId || !r.plate || !r.dateTime) return;
    if (beforeTime && r.dateTime >= beforeTime) return;   // when correcting an old entry, compare with earlier ones only
    const o = out[r.plate] || (out[r.plate] = { km: 0, kmAt: 0, hour: 0, hourAt: 0 });
    if (r.km > 1 && r.dateTime > o.kmAt) { o.km = r.km; o.kmAt = r.dateTime; }
    if (r.hour > 1 && r.dateTime > o.hourAt) { o.hour = r.hour; o.hourAt = r.dateTime; }
  });
  return out;
}

function findRow_(sheet, cols, id) {
  const ids = sheet.getRange(2, cols[COL.ID_FR] + 1, Math.max(sheet.getLastRow() - 1, 1), 1).getValues();
  const i = ids.findIndex(r => String(r[0]) === String(id));
  if (i < 0) throw new Error('Entry ' + id + ' not found.');
  return i + 2;
}

function newId_(sheet, cols, now, wanted) {
  const ids = new Set(sheet.getRange(2, cols[COL.ID_FR] + 1, Math.max(sheet.getLastRow() - 1, 1), 1)
    .getValues().map(r => String(r[0])));
  // The phone stamps this ID on the photos (watermark), so it is kept when it is free.
  if (/^FR\d{6}-\d{6}$/.test(String(wanted || '')) && !ids.has(wanted)) return wanted;
  const base = 'FR' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyMMdd-HHmmss');
  let id = base, n = 2;
  while (ids.has(id)) id = base + '-' + n++;
  return id;
}

function getSetting_(key) {
  const row = readTable_(SHEETS.SETTINGS).find(s => String(s['Key']).trim() === key);
  return row ? String(row['Value']).trim() : '';
}

function setSetting_(key, value) {
  delete tableCache_[SHEETS.SETTINGS];
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEETS.SETTINGS);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === key) { sheet.getRange(i + 1, 2).setValue(value); return; }
  }
  sheet.appendRow([key, value]);
}

let photoFolderCache_ = null;

function photoFolder_() {
  if (photoFolderCache_) return photoFolderCache_;
  const id = getSetting_('PHOTO_FOLDER_ID');
  if (id) {
    try { return (photoFolderCache_ = DriveApp.getFolderById(id)); } catch (e) { /* recreate below */ }
  }
  const ssFile = DriveApp.getFileById(SpreadsheetApp.getActive().getId());
  const parents = ssFile.getParents();
  const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  const folder = parent.createFolder(PHOTO_FOLDER_NAME);
  setSetting_('PHOTO_FOLDER_ID', folder.getId());
  return (photoFolderCache_ = folder);
}

/** Saves a data URL image to the photo folder and returns its Drive link ('' when none). */
function savePhoto_(dataUrl, id, label) {
  if (!dataUrl) return '';
  const m = /^data:(image\/(jpeg|png));base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error('Invalid image for ' + label + '.');
  const ext = m[2] === 'png' ? 'png' : 'jpg';
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'HHmmss');
  const blob = Utilities.newBlob(Utilities.base64Decode(m[3]), m[1], id + '.' + label + '.' + stamp + '.' + ext);
  const file = photoFolder_().createFile(blob);
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

function fileIdFromUrl_(url) {
  const m = /\/d\/([\w-]{20,})/.exec(String(url || ''));
  return m ? m[1] : null;
}

function toNumber_(v) {
  if (v === null || v === undefined || v === '') return NaN;
  const khmer = '០១២៣៤៥៦៧៨៩';
  const s = String(v).replace(/[០-៩]/g, d => String(khmer.indexOf(d))).replace(/,/g, '').trim();
  return Number(s);
}

function isYes_(v) {
  const s = String(v).trim().toLowerCase();
  return s === 'yes' || s === 'true' || s === 'y' || s === '1';
}

function isNo_(v) {
  const s = String(v).trim().toLowerCase();
  return s === 'no' || s === 'false' || s === 'n' || s === '0' || s === 'off';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor to grant permissions and create the photo folder. */
function setup() {
  headerIndex_(refillSheet_());
  const folder = photoFolder_();
  Logger.log('Photo folder: ' + folder.getUrl());
  Logger.log('Client ID set: ' + (getSetting_('GOOGLE_CLIENT_ID') ? 'yes' : 'NO - fill it in the Settings sheet'));
}

// ==== BEGIN FuelEngine (generated from the dashboard's engine.ts + recap.ts by "npm run engine": do not edit by hand) ====
"use strict";var FuelEngine=(()=>{var U=Object.defineProperty;var le=Object.getOwnPropertyDescriptor;var oe=Object.getOwnPropertyNames;var ue=Object.prototype.hasOwnProperty;var ae=(t,r)=>{for(var n in r)U(t,n,{get:r[n],enumerable:!0})},ce=(t,r,n,i)=>{if(r&&typeof r=="object"||typeof r=="function")for(let l of oe(r))!ue.call(t,l)&&l!==n&&U(t,l,{get:()=>r[l],enumerable:!(i=le(r,l))||i.enumerable});return t};var me=t=>ce(U({},"__esModule",{value:!0}),t);var ye={};ae(ye,{cleanDrivers:()=>ie,monthStart:()=>Y,monthView:()=>q,monthlyRecap:()=>ve,savers:()=>se});var pe="\u178F\u17D2\u179A\u17B9\u1798\u178F\u17D2\u179A\u17BC\u179C",ge="\u1798\u17B7\u1793\u178F\u17D2\u179A\u17B9\u1798\u178F\u17D2\u179A\u17BC\u179C";var J={minReadingKm:1e3,placeholders:[0,1,100,123,150,200,1234,12345,123455,123456,111111,999999],maxJumpKm:2e3,maxJumpHour:500,minStretches:3,minKm:1e3,investigatePct:20,fuelPrice:0,currency:"$",fuelPrices:[],monthlyBudget:0,defaultType:"Truck",vehicleTypes:[{name:"Truck",target:null,inFleet:!0},{name:"Motorbike",target:null,inFleet:!1}],plateType:{"1HS-1800":"Motorbike","1IG-9159":"Motorbike","1JQ-2735":"Motorbike","1LU-5135":"Motorbike"}};function ee(t){let r={...J,...t||{}};return(!Array.isArray(r.vehicleTypes)||!r.vehicleTypes.length)&&(r.vehicleTypes=J.vehicleTypes),(!r.plateType||typeof r.plateType!="object")&&(r.plateType={}),Array.isArray(r.placeholders)||(r.placeholders=J.placeholders),Array.isArray(r.fuelPrices)||(r.fuelPrices=[]),r.fuelPrices=r.fuelPrices.filter(n=>n&&/^\d{4}-\d{2}-\d{2}$/.test(n.from)&&n.price>0).sort((n,i)=>n.from.localeCompare(i.from)),r}var z=t=>t.fuelPrice>0||t.fuelPrices.length>0;function de(t,r){if(!t.fuelPrices.length)return t.fuelPrice;let n=new Date(r),i=`${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,"0")}-${String(n.getDate()).padStart(2,"0")}`,l=t.fuelPrices[0].price;for(let c of t.fuelPrices)if(c.from<=i)l=c.price;else break;return l}var V="(mixed drivers)",E="(no plate)",te="\u17E0\u17E1\u17E2\u17E3\u17E4\u17E5\u17E6\u17E7\u17E8\u17E9";function G(t){if(t==null||t==="")return null;if(typeof t=="number")return isFinite(t)?t:null;let r=String(t).replace(/[០-៩]/g,i=>String(te.indexOf(i))).replace(/,/g,"").trim();if(!r)return null;let n=Number(r);return isFinite(n)?n:null}var R=t=>(t==null?"":String(t)).trim(),W=t=>{let r=R(t);return r.startsWith("d:")?`https://drive.google.com/file/d/${r.slice(2)}/view`:r},Q=t=>t.replace(/[០-៩]/g,r=>String(te.indexOf(r)));function fe(t,r){let n=r.find(l=>l.name===t),i=n?n.meter:"";return i==="km"?"km":i==="hour"?"hour":n?"none":/🚚|ឡាន/.test(t)?"km":"none"}function be(t){var i;let r=new Map,n=new Map;for(let l of t){let c=l.label||l.name,u=Q(c).match(/^0*(\d+)\s*\.\s*(.+)$/),d=(l.name||(u?u[2]:c)).trim();r.set(d,c),r.set(c,c);let b=(i=G(l.no))!=null?i:u?Number(u[1]):null;b!==null&&n.set(b,c)}return l=>{let c=Q(l).replace(/\s+/g," ").trim();if(!c)return{name:"(no driver)",known:!1};if(r.has(c))return{name:r.get(c),known:!0};let u=c.match(/^0*(\d+)\s*[.\-]?\s*(.*)$/);return u&&u[2]&&r.has(u[2].trim())?{name:r.get(u[2].trim()),known:!0}:u&&!u[2]&&n.has(Number(u[1]))?{name:n.get(Number(u[1])),known:!0}:{name:u&&u[2]?u[2].trim():c,known:!1}}}function re(t,r){let n=o=>t.columns.indexOf(o),i={id:n("id"),type:n("type"),plate:n("plate"),driver:n("driver"),km:n("km"),litres:n("litres"),t:n("dateTime"),status:n("status"),user:n("user"),hour:n("hour"),note:n("note"),odo:n("odoPhoto"),pump:n("pumpPhoto"),hourPhoto:n("hourPhoto")},l=(o,p)=>p<0?"":o[p],c=be(t.drivers||[]),u={},d=[],b=[],S=[],K=new Set((t.brokenPlates||[]).map(o=>String(o).trim().toUpperCase()).filter(Boolean)),N=0,F=0;for(let o of t.rows){let p=R(l(o,i.status));if(p!==pe){p===ge?F++:N++;continue}let m=R(l(o,i.type));m in u||(u[m]=fe(m,t.types||[]));let P=l(o,i.t),g=typeof P=="number"?P:P?Date.parse(String(P)):NaN;if(!isFinite(g))continue;let v=c(R(l(o,i.driver))),f=R(l(o,i.plate)).replace(/\s+/g," "),h={id:R(l(o,i.id)),type:m,meter:u[m],plate:f?/^[0-9A-Za-z-]+$/.test(f)?f.toUpperCase():f:E,driverRaw:R(l(o,i.driver)),driver:v.name,km:G(l(o,i.km)),hour:G(l(o,i.hour)),litres:G(l(o,i.litres))||0,t:g,status:p,user:R(l(o,i.user)),note:R(l(o,i.note)),odoPhoto:W(l(o,i.odo)),pumpPhoto:W(l(o,i.pump)),hourPhoto:W(l(o,i.hourPhoto)),dup:!1,role:""};d.push(h),!f&&h.meter!=="none"&&b.push({rec:h,kind:"noPlate",detail:"Plate is empty"}),!v.known&&h.driverRaw&&b.push({rec:h,kind:"unknownDriver",detail:h.driverRaw})}d.sort((o,p)=>o.t-p.t);let I=new Map;for(let o of d){if(o.meter==="none"||o.plate===E)continue;let p=I.get(o.plate);p||I.set(o.plate,p=[]),p.push(o)}let D=[],$=new Set(r.placeholders);for(let[o,p]of I){let m=p[0].meter==="hour"?"hour":"km",P=m==="km"?r.maxJumpKm:r.maxJumpHour,g=null,v=0,f=null,h=0,T=null;for(let a of p){let k=m==="km"?a.km:a.hour;if(T&&a.t-T.t<108e5&&a.litres===T.litres&&(m==="km"?a.km:a.hour)===(m==="km"?T.km:T.hour)&&k!==null){a.dup=!0,b.push({rec:a,kind:"duplicate",detail:`Same reading and litres as ${T.id}`});continue}if(T=a,m==="km"&&K.has(o)){a.role="invalid",S.push({rec:a,kind:"broken",detail:"Marked in Driver & Truck"});continue}let y=null,x="";if(k===null){if(m==="hour"){v+=a.litres,h+=a.litres,a.role="invalid";continue}if(/^\s*(កុងទ័រខូច|Odometer broken)/i.test(a.note)){a.role="invalid",v+=a.litres,h+=a.litres,S.push({rec:a,kind:"broken",detail:"Ticked in the app"});continue}y="missing"}else if(m==="km"&&($.has(k)||k<r.minReadingKm))y="placeholder",x=`Km ${k}`;else if(g){let w=m==="km"?g.km:g.hour;k<w?(y="lower",x=`${C(k)} after ${C(w)}`):k===w?(y="zero",x=`${C(k)} again`):k-w>P&&(y="jump",x=`+${C(k-w)} ${m} since ${C(w)}`)}if(y==="lower"||y==="jump"){let w=f?m==="km"?f.km:f.hour:null;f&&w!==null&&k>w&&k-w<=P?(g=f,g.role="start",v=h,f=null,y=null):(f=a,h=0)}if(y){a.role="invalid",m==="hour"&&y==="zero"||b.push({rec:a,kind:y,detail:x}),v+=a.litres,a!==f&&(h+=a.litres);continue}if(!g){g=a,a.role="start",v=0;continue}let _=m==="km"?g.km:g.hour;D.push({plate:o,meter:m,from:g,to:a,dist:k-_,litres:a.litres+v,carried:v,t:a.t,driver:g.driver===a.driver?a.driver:V}),a.role="stretch",g=a,v=0,f=null,h=0}}D.sort((o,p)=>o.t-p.t);let O=o=>[...new Set(o)].sort((p,m)=>p.localeCompare(m));return{records:d,stretches:D,issues:b,broken:S,brokenPlates:K,pendingCount:N,rejectedCount:F,typeMeter:u,plates:O(d.filter(o=>o.plate!==E).map(o=>o.plate)),drivers:O(d.map(o=>o.driver)),types:O(d.map(o=>o.type)),minT:d.length?d[0].t:0,maxT:d.length?d[d.length-1].t:0}}function C(t){return Math.round(t*10)/10+""}var H={from:null,to:null,type:"",plate:"",driver:"",vtype:""};function he(t,r){let n=r.plateType[t]||r.defaultType;return r.vehicleTypes.find(i=>i.name===n)||{name:n,target:null,inFleet:!0}}var j=(t,r)=>(r.from===null||t>=r.from)&&(r.to===null||t<=r.to);function ke(t){let r=new Date(t),n=(r.getDay()+6)%7;return r.setHours(0,0,0,0),r.setDate(r.getDate()-n),r.getTime()}function ne(t,r,n){let i=new Map,l=e=>{let s=i.get(e);return s||i.set(e,s=he(e,r)),s},c=e=>!e.dup&&j(e.t,n)&&(!n.type||e.type===n.type)&&(!n.plate||e.plate===n.plate)&&(!n.driver||e.driver===n.driver)&&(!n.vtype||e.meter==="km"&&l(e.plate).name===n.vtype),u=t.records.filter(c),d=t.stretches.filter(e=>j(e.t,n)&&(!n.type||e.to.type===n.type)&&(!n.plate||e.plate===n.plate)&&(!n.driver||e.driver===n.driver)&&(!n.vtype||l(e.plate).name===n.vtype)),b=e=>j(e.rec.t,n)&&(!n.type||e.rec.type===n.type)&&(!n.plate||e.rec.plate===n.plate)&&(!n.driver||e.rec.driver===n.driver),S=t.issues.filter(b),K=t.broken.filter(b),N=d.filter(e=>e.meter==="km"),F=N.filter(e=>l(e.plate).inFleet),I=A(F,e=>e.dist),D=A(F,e=>e.litres),$=I>0&&D>0?D/I*100:null,O=u.filter(e=>e.meter==="km"&&l(e.plate).inFleet&&!t.brokenPlates.has(e.plate)),o=A(O,e=>e.litres),p=new Map;for(let e of S)p.set(e.rec.plate,(p.get(e.rec.plate)||0)+1);let m=e=>{let s=l(e).target;return s&&s>0?{ref:s,isTarget:!0}:{ref:$,isTarget:!1}},P=new Map,g=(e,s,M)=>{let L=e.get(s);return L||e.set(s,L={key:s,refills:0,litres:0,stretches:0,dist:0,sLitres:0,l100:null,kmL:null,ref:null,refIsTarget:!1,gapPct:null,enough:!1,status:"nodata",saving:0,issues:0,meterBroken:!1,vtype:M,last:0}),L};for(let e of u){if(e.meter!=="km")continue;let s=g(P,e.plate,l(e.plate).name);s.refills++,s.litres+=e.litres,s.last=Math.max(s.last,e.t)}for(let e of N){let s=g(P,e.plate,l(e.plate).name);s.stretches++,s.dist+=e.dist,s.sLitres+=e.litres}for(let e of P.values()){e.issues=p.get(e.key)||0,e.meterBroken=t.brokenPlates.has(e.key);let s=m(e.key);Z(e,s.ref,s.isTarget,r)}let v=new Map,f=new Map;for(let e of u){let s=g(v,e.driver,"");s.refills++,s.litres+=e.litres,s.last=Math.max(s.last,e.t)}for(let e of F){if(e.driver===V)continue;let s=g(v,e.driver,"");s.stretches++,s.dist+=e.dist,s.sLitres+=e.litres;let M=m(e.plate),L=f.get(e.driver)||{w:0,d:0,target:!0};M.ref!==null&&(L.w+=M.ref*e.dist,L.d+=e.dist),L.target=L.target&&M.isTarget,f.set(e.driver,L)}for(let e of v.values()){let s=f.get(e.key);Z(e,s&&s.d>0?s.w/s.d:null,!!(s&&s.target),r)}let h=new Map;for(let e of u){if(e.meter==="km")continue;let s=g(h,e.plate===E?e.type:e.plate,e.type);s.refills++,s.litres+=e.litres,s.last=Math.max(s.last,e.t)}for(let e of d){if(e.meter!=="hour")continue;let s=g(h,e.plate,e.to.type);s.stretches++,s.dist+=e.dist,s.sLitres+=e.litres}for(let e of h.values())e.l100=e.dist>0&&e.sLitres>0?e.sLitres/e.dist:null;let T=new Map,a=e=>{let s=ke(e),M=T.get(s);return M||T.set(s,M={week:s,litres:0,dist:0,sLitres:0,l100:null,refills:0}),M};for(let e of u){let s=a(e.t);s.litres+=e.litres,s.refills++}for(let e of F){let s=a(e.t);s.dist+=e.dist,s.sLitres+=e.litres}let k=[...T.values()].sort((e,s)=>e.week-s.week);for(let e of k)e.l100=e.dist>0&&e.sLitres>0?e.sLitres/e.dist*100:null;let y=new Map;for(let e of u){let s=y.get(e.type)||{type:e.type,litres:0,refills:0};s.litres+=e.litres,s.refills++,y.set(e.type,s)}let x=[...P.values()],_=[...v.values()],w=x.filter(e=>l(e.key).inFleet),B=A(u,e=>e.litres),X=z(r)?A(u,e=>e.litres*de(r,e.t)):0;return{records:u,stretches:d,issues:S,broken:K,litres:B,refills:u.length,kmLitres:o,spent:X,avgPrice:B>0?X/B:0,dist:I,sLitres:D,fleetL100:$,fleetKmL:$?100/$:null,coverage:o>0?Math.min(1,D/o):null,trucks:x,drivers:_,weeks:k,byType:[...y.values()].sort((e,s)=>s.litres-e.litres),equipment:[...h.values()].sort((e,s)=>s.litres-e.litres),savingLitres:A(w,e=>e.saving),investigate:w.filter(e=>e.status==="investigate").length}}function Z(t,r,n,i){t.l100=t.dist>0&&t.sLitres>0?t.sLitres/t.dist*100:null,t.kmL=t.l100?100/t.l100:null,t.ref=r,t.refIsTarget=n,t.enough=t.stretches>=i.minStretches&&t.dist>=i.minKm,t.gapPct=t.l100!==null&&r?(t.l100/r-1)*100:null,t.l100===null||!t.enough?t.status="nodata":t.gapPct!==null&&t.gapPct>i.investigatePct?t.status="investigate":t.gapPct!==null&&t.gapPct>0?t.status="above":t.status="ok",t.saving=t.enough&&r&&t.l100!==null&&t.l100>r?t.sLitres-t.dist*r/100:0}function A(t,r){let n=0;for(let i of t)n+=r(i);return n}function se(t){return t.drivers.filter(r=>r.key!==V&&r.enough&&r.l100!==null&&r.gapPct!==null&&r.gapPct<=0).sort((r,n)=>r.gapPct-n.gapPct).map(r=>{var l;let n=new Map;for(let c of t.stretches)c.driver===r.key&&n.set(c.plate,(n.get(c.plate)||0)+1);let i=((l=[...n.entries()].sort((c,u)=>u[1]-c[1])[0])==null?void 0:l[0])||"";return{driver:r.key,l100:r.l100,gapPct:r.gapPct,dist:r.dist,plate:i}})}function ie(t){let r=new Set(t.issues.map(n=>n.rec.driver));return new Set(t.records.map(n=>n.driver).filter(n=>n&&!r.has(n))).size}var Y=(t,r)=>new Date(t,r,1).getTime(),q=(t,r,n,i,l)=>ne(t,r,{...n,from:Y(i,l),to:Y(i,l+1)-1});function ve(t,r,n){let i=ee(t.settings),l=re(t,i),c=q(l,i,H,r,n),u=q(l,i,H,r,n-1),d=b=>{var S;return((S=i.vehicleTypes.find(K=>K.name===b))==null?void 0:S.inFleet)!==!1};return{year:new Date(r,n,1).getFullYear(),month:new Date(r,n,1).getMonth(),refills:c.refills,litres:c.litres,spent:z(i)?c.spent:null,currency:i.currency,l100:c.fleetL100,prevL100:u.fleetL100,prevLitres:u.litres,budget:i.monthlyBudget,savers:se(c).slice(0,3),clean:ie(c),investigate:c.trucks.filter(b=>d(b.vtype)&&b.status==="investigate").map(b=>b.key),pending:l.pendingCount}}return me(ye);})();
// ==== END FuelEngine ====

// ---------- Startup ads and Gallery (Kim, 25 Oct 2026) ----------
// Admins upload an image or a short video with a big red line of text. Each time the Fuel app opens it shows
// the newest one that is switched on (5–10 seconds, Skip any time); every one stays in the Gallery for everyone.
// Rows live in the "Ads" tab and the files in a "Fuel App Ads" folder next to the photo folder.
// The Fuel Refill tab is never touched by this.

// ---------- Gallery Manager (Kim, 30 Oct 2026) ----------
// Ads used to be managed inside the Fuel app; now admins run them from the 🖼️ Gallery Manager (web/gallery/).
// Each ad picks the apps it shows in, who sees it (everyone, departments or roles), how often (every open, once a
// day, once a week) and its dates. Pause = no startup ad but still in the Gallery; Hide = gone for everyone.
// Nothing is deleted from the manager, so its views stay in the "Ad Log" tab.
const AD_HEAD = ['ID_AD', 'Type', 'File', 'File ID', 'Name', 'Red Text', 'Seconds', 'Start', 'End', 'Show', 'Thumb', 'Created At', 'Created By', 'Updated At', 'Views', 'Skips',
  'Apps', 'Audience', 'Frequency', 'Hidden', 'English Text'];
const AD_MAX_BYTES = 20 * 1024 * 1024;   // about 30 seconds of phone video at 720p
const AD_APPS = ['fuel', 'transport', 'overtime', 'inbound', 'incident', 'meeting', 'home'];
const AD_FREQ = ['open', 'day', 'week'];
const AD_LOG = 'Ad Log';
const AD_LOG_COLS = ['Time', 'ID_AD', 'App', 'Email', 'Skipped'];

function isAdmin_(user) { return user.role === 'admin'; }
/** What a Role means in this app: admin, reviewer (reviewer or supervisor) or user (every job role). */
function accessLevel_(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'admin' ? 'admin' : r === 'reviewer' || r === 'supervisor' || r === 'executive' ? 'reviewer' : 'user';
}

/**
 * Run once from the editor (Kim, 30 Oct 2026), after the new Delivery.gs is deployed: copies each "Delivery Role"
 * into Role, then removes the Delivery Role column. Admins stay admin; a reviewer keeps reviewer (Delivery reads it as
 * Supervisor). Every change goes to the User Log. Nothing is removed if a row could not be copied.
 */
function mergeDeliveryRoles() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ctx = usersTab_();
    const dc = ctx.col(DELIVERY_ROLE_HEAD), rc = ctx.col('Role');
    if (dc < 0) return 'There is no Delivery Role column: nothing to do.';
    if (rc < 0) throw new Error('The Users tab has no Role column.');
    const out = [];
    ctx.values.forEach((row, i) => {
      const email = String(row[ctx.col('Email')] || '').trim().toLowerCase();
      const job = String(row[dc] || '').trim().toLowerCase();
      if (!email || !job) return;
      const now = String(row[rc] || 'user').trim().toLowerCase();
      let next = now;
      if (now === 'admin' || now === 'supervisor') next = now;
      else if (job === 'admin' || job === 'supervisor') next = job;
      else if (now === 'reviewer') next = 'reviewer';
      else if (UM_ROLES.indexOf(job) >= 0) next = job;
      else { out.push(email + ': unknown Delivery Role "' + row[dc] + '" left as ' + now); return; }
      if (next !== now) {
        ctx.sheet.getRange(i + 2, rc + 1).setValue(next);
        umLog_('mergeDeliveryRoles', email, String(row[ctx.col('Name')] || ''), ['Role: ' + now + ' → ' + next + ' (from Delivery Role ' + row[dc] + ')']);
      }
      out.push(email + ': Role ' + next + (next !== now ? ' (was ' + now + ')' : '') + ', Delivery Role was ' + row[dc]);
    });
    if (out.some(x => /unknown/.test(x))) out.push('Delivery Role column kept: fix the rows above, then run again.');
    else { ctx.sheet.deleteColumn(dc + 1); out.push('Delivery Role column removed.'); }
    const msg = out.join('\n');
    console.log(msg);
    return msg;
  } finally {
    lock.releaseLock();
  }
}

function adSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEETS.ADS);
  if (!sh) {
    sh = ss.insertSheet(SHEETS.ADS);
    sh.getRange(1, 1, 1, AD_HEAD.length).setValues([AD_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

let adFolderCache_ = null;
function adFolder_() {
  if (adFolderCache_) return adFolderCache_;
  const id = getSetting_('AD_FOLDER_ID');
  if (id) {
    try { return (adFolderCache_ = DriveApp.getFolderById(id)); } catch (e) { /* recreate below */ }
  }
  const parents = photoFolder_().getParents();
  const folder = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder('Fuel App Ads');
  setSetting_('AD_FOLDER_ID', folder.getId());
  return (adFolderCache_ = folder);
}

/** Changes whenever an ad is added, edited or deleted, so phones know to fetch the list again. */
function adsVersion_() { return PropertiesService.getScriptProperties().getProperty('ADS_VER') || '0'; }
function adsChanged_() { PropertiesService.getScriptProperties().setProperty('ADS_VER', String(Date.now())); }

/** Gallery Manager settings: which apps show startup ads, the users' Gallery tile, Skip, and ads per person per day. */
function adSettings_() {
  const out = { apps: {}, gallery: true, skip: true, maxPerDay: 5 };
  AD_APPS.forEach(k => { out.apps[k] = true; });
  try {
    const s = JSON.parse(PropertiesService.getScriptProperties().getProperty('ADS_SETTINGS') || '{}');
    AD_APPS.forEach(k => { if (s.apps && typeof s.apps[k] === 'boolean') out.apps[k] = s.apps[k]; });
    if (typeof s.gallery === 'boolean') out.gallery = s.gallery;
    if (typeof s.skip === 'boolean') out.skip = s.skip;
    if (s.maxPerDay !== undefined) out.maxPerDay = Math.max(0, Math.min(20, Math.round(Number(s.maxPerDay) || 0)));
  } catch (e) { /* defaults */ }
  return out;
}

function adRows_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEETS.ADS);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getDataRange().getValues();
  const head = values.shift().map(h => String(h).trim());
  const at = name => head.indexOf(name);
  const ms = v => v instanceof Date ? v.getTime() : null;
  return values.map((r, i) => {
    const g = name => at(name) < 0 ? '' : r[at(name)];
    const end = g('End') instanceof Date ? new Date(g('End').getTime()) : null;
    if (end) end.setHours(23, 59, 59, 999);   // shown until the end of the last day
    // Ads made in the Fuel app before the Gallery Manager have no Apps: they stay Fuel ads.
    const apps = String(g('Apps')).split(/[,\s]+/).map(x => x.trim().toLowerCase()).filter(x => AD_APPS.indexOf(x) >= 0);
    const freq = String(g('Frequency')).trim().toLowerCase();
    return {
      row: i + 2, id: String(g('ID_AD')), type: String(g('Type')) === 'video' ? 'video' : 'image',
      fileId: String(g('File ID')), name: String(g('Name')), text: String(g('Red Text')), textEn: String(g('English Text')),
      seconds: Math.min(10, Math.max(5, Number(g('Seconds')) || 7)),
      start: ms(g('Start')), end: end ? end.getTime() : null, show: String(g('Show')).trim().toLowerCase() === 'yes',
      hidden: isYes_(g('Hidden')), apps: apps.length ? apps : ['fuel'],
      audience: String(g('Audience')).trim() || 'all', freq: AD_FREQ.indexOf(freq) >= 0 ? freq : 'open',
      thumb: String(g('Thumb')), createdAt: ms(g('Created At')), createdBy: String(g('Created By')),
      updatedAt: ms(g('Updated At')), views: Number(g('Views')) || 0, skips: Number(g('Skips')) || 0,
    };
  }).filter(a => a.id);
}

/** "all", "dept:Transport|Warehouse" or "role:driver|security": true when this person is in it. */
function adForUser_(a, user) {
  const m = /^(dept|role):(.*)$/.exec(a.audience);
  if (!m) return true;
  const list = m[2].split('|').map(x => x.trim().toLowerCase()).filter(String);
  if (m[1] === 'dept') return list.indexOf(String(user.dept || '').trim().toLowerCase()) >= 0;
  return list.indexOf(user.job) >= 0 || list.indexOf(user.role) >= 0;
}

/**
 * The ads this person may see, newest first, with the settings. Admins get every ad (hidden ones too) with its
 * numbers. When the phone already has this version (p.have) only "same" comes back, so a check costs almost nothing.
 */
function listAds_(p, user) {
  const admin = isAdmin_(user);
  const version = adsVersion_();
  if (p.have && String(p.have) === version) return { version: version, same: true };
  return {
    version: version,
    settings: adSettings_(),
    ads: adRows_().filter(a => admin || (!a.hidden && adForUser_(a, user)))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map(a => {
        const o = { id: a.id, type: a.type, key: a.fileId, text: a.text, textEn: a.textEn, seconds: a.seconds, start: a.start, end: a.end,
          show: a.show, thumb: a.thumb, createdAt: a.createdAt, apps: a.apps, freq: a.freq };
        if (admin) Object.assign(o, { name: a.name, createdBy: a.createdBy, updatedAt: a.updatedAt, views: a.views, skips: a.skips,
          hidden: a.hidden, audience: a.audience });
        return o;
      }),
  };
}

/** The image or video itself, as a data URL. Phones keep it, so each file is downloaded once. */
function adMedia_(p, user) {
  const ad = adRows_().find(a => a.id === String(p.id || ''));
  if (!ad || !ad.fileId || (!isAdmin_(user) && (ad.hidden || !adForUser_(ad, user)))) return { dataUrl: null };
  const file = DriveApp.getFileById(ad.fileId);
  if (!inFolder_(file, adFolder_().getId())) return { dataUrl: null };
  const blob = file.getBlob();
  return { key: ad.fileId, dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

function adHeadCols_(sh) {
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  AD_HEAD.forEach(h => { if (head.indexOf(h) < 0) { head.push(h); sh.getRange(1, head.length).setValue(h).setFontWeight('bold'); } });
  return name => head.indexOf(name) + 1;
}

/** Cleans the apps and audience an admin chose. */
function adAppsText_(list) {
  const apps = (Array.isArray(list) ? list : String(list || '').split(',')).map(x => String(x).trim().toLowerCase()).filter(x => AD_APPS.indexOf(x) >= 0);
  return apps.filter((x, i) => apps.indexOf(x) === i).join(',');
}
function adAudienceText_(v) {
  const m = /^(dept|role):(.*)$/.exec(String(v || '').trim());
  if (!m) return 'all';
  const list = m[2].split('|').map(x => x.trim()).filter(String).slice(0, 50);
  return list.length ? m[1] + ':' + list.join('|') : 'all';
}

/** Admin: adds a new ad or changes one. The file is only sent when it is new or replaced. */
function saveAd_(p, user) {
  if (!isAdmin_(user)) throw new Error('Only admins can post ads.');
  const sh = adSheet_();
  const col = adHeadCols_(sh);
  const now = new Date();
  const text = String(p.text || '').trim().slice(0, 200);
  const seconds = Math.min(10, Math.max(5, Math.round(Number(p.seconds) || 7)));
  const day = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : ''; };
  const thumb = /^data:image\/jpeg;base64,/.test(String(p.thumb || '')) && String(p.thumb).length < 45000 ? String(p.thumb) : '';

  let file = null, type = '';
  if (p.media) {
    const m = /^data:((image|video)\/[\w.+-]+);base64,(.+)$/.exec(String(p.media));
    if (!m) throw new Error('Please choose an image or a video.');
    const bytes = Utilities.base64Decode(m[3]);
    if (bytes.length > AD_MAX_BYTES) throw new Error('The file is too big (over 20 MB). Please use a shorter video.');
    type = m[2];
    const ext = (m[1].split('/')[1] || 'bin').replace('quicktime', 'mov').replace('jpeg', 'jpg');
    const name = 'AD_' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyMMdd-HHmmss') + '.' + ext;
    file = adFolder_().createFile(Utilities.newBlob(bytes, m[1], name));
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let rowNum, oldFileId = '';
    if (p.id) {
      const ad = adRows_().find(a => a.id === String(p.id));
      if (!ad) throw new Error('This ad was deleted.');
      rowNum = ad.row; oldFileId = ad.fileId;
    } else {
      if (!file) throw new Error('Please choose an image or a video.');
      rowNum = sh.getLastRow() + 1;
      sh.getRange(rowNum, col('ID_AD')).setValue('AD' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyMMdd-HHmmss'));
      sh.getRange(rowNum, col('Created At')).setValue(now);
      sh.getRange(rowNum, col('Created By')).setValue(user.email);
      sh.getRange(rowNum, col('Views')).setValue(0);
      sh.getRange(rowNum, col('Skips')).setValue(0);
    }
    if (file) {
      sh.getRange(rowNum, col('Type')).setValue(type);
      sh.getRange(rowNum, col('File')).setValue(file.getUrl());
      sh.getRange(rowNum, col('File ID')).setValue(file.getId());
      sh.getRange(rowNum, col('Name')).setNumberFormat('@').setValue(String(p.name || file.getName()).slice(0, 120));
    }
    if (thumb || file) sh.getRange(rowNum, col('Thumb')).setValue(thumb);
    sh.getRange(rowNum, col('Red Text')).setNumberFormat('@').setValue(text);
    sh.getRange(rowNum, col('Seconds')).setValue(seconds);
    sh.getRange(rowNum, col('Start')).setValue(day(p.start)).setNumberFormat('dd-MMM-yyyy');
    sh.getRange(rowNum, col('End')).setValue(day(p.end)).setNumberFormat('dd-MMM-yyyy');
    sh.getRange(rowNum, col('Show')).setValue(p.show === false ? 'No' : 'Yes');
    // Sent by the Gallery Manager only, so an old Fuel app saving an ad leaves these as they are.
    if (p.apps !== undefined) sh.getRange(rowNum, col('Apps')).setNumberFormat('@').setValue(adAppsText_(p.apps) || 'fuel');
    if (p.audience !== undefined) sh.getRange(rowNum, col('Audience')).setNumberFormat('@').setValue(adAudienceText_(p.audience));
    if (p.freq !== undefined) sh.getRange(rowNum, col('Frequency')).setValue(AD_FREQ.indexOf(p.freq) >= 0 ? p.freq : 'open');
    if (p.hidden !== undefined) sh.getRange(rowNum, col('Hidden')).setValue(p.hidden ? 'Yes' : 'No');
    if (p.textEn !== undefined) sh.getRange(rowNum, col('English Text')).setNumberFormat('@').setValue(String(p.textEn || '').trim().slice(0, 200));
    sh.getRange(rowNum, col('Updated At')).setValue(now);
    // A replaced file goes to the Drive bin (kept there 30 days).
    if (file && oldFileId) { try { DriveApp.getFileById(oldFileId).setTrashed(true); } catch (e) { /* already gone */ } }
    adsChanged_();
    return { id: String(sh.getRange(rowNum, col('ID_AD')).getValue()) };
  } finally {
    lock.releaseLock();
  }
}

/** Admin: Pause / play or Hide / unhide one or more ads in one go, without sending the whole ad again. */
function adQuick_(p, user) {
  needAdmin_(user);
  const ids = (Array.isArray(p.ids) ? p.ids : [p.id]).map(String);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = adSheet_();
    const col = adHeadCols_(sh);
    const now = new Date();
    adRows_().filter(a => ids.indexOf(a.id) >= 0).forEach(a => {
      if (p.show !== undefined) sh.getRange(a.row, col('Show')).setValue(p.show ? 'Yes' : 'No');
      if (p.hidden !== undefined) sh.getRange(a.row, col('Hidden')).setValue(p.hidden ? 'Yes' : 'No');
      sh.getRange(a.row, col('Updated At')).setValue(now);
    });
    adsChanged_();
    return listAds_({}, user);
  } finally {
    lock.releaseLock();
  }
}

/** Admin: the Gallery Manager screen: every ad, the settings, departments and roles for the "who sees it" lists. */
function adManager_(p, user) {
  needAdmin_(user);
  return Object.assign(listAds_({}, user), { depts: departments_(), roles: UM_ROLES });
}

/** Admin: saves the Settings screen. */
function adSettingsSave_(p, user) {
  needAdmin_(user);
  const s = adSettings_();
  AD_APPS.forEach(k => { if (p.apps && typeof p.apps[k] === 'boolean') s.apps[k] = p.apps[k]; });
  if (typeof p.gallery === 'boolean') s.gallery = p.gallery;
  if (typeof p.skip === 'boolean') s.skip = p.skip;
  if (p.maxPerDay !== undefined) s.maxPerDay = Math.max(0, Math.min(20, Math.round(Number(p.maxPerDay) || 0)));
  PropertiesService.getScriptProperties().setProperty('ADS_SETTINGS', JSON.stringify(s));
  adsChanged_();
  return s;
}

/** Admin: deletes an ad. Its file goes to the Drive bin (kept there 30 days). */
function deleteAd_(p, user) {
  if (!isAdmin_(user)) throw new Error('Only admins can delete ads.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ad = adRows_().find(a => a.id === String(p.id || ''));
    if (!ad) return { id: p.id };
    adSheet_().deleteRow(ad.row);
    if (ad.fileId) { try { DriveApp.getFileById(ad.fileId).setTrashed(true); } catch (e) { /* already gone */ } }
    adsChanged_();
    return { id: ad.id };
  } finally {
    lock.releaseLock();
  }
}

function adLogSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(AD_LOG);
  if (!sh) {
    sh = ss.insertSheet(AD_LOG);
    sh.getRange(1, 1, 1, AD_LOG_COLS.length).setValues([AD_LOG_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/**
 * Counts a view, and a skip when the person tapped Skip: one line in the "Ad Log" tab (for the Stats screen)
 * and the totals on the ad. Never holds anyone up: a busy sheet just misses one count.
 */
function adSeen_(p, user) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return { counted: false };
  try {
    const ad = adRows_().find(a => a.id === String(p.id || ''));
    if (!ad) return { counted: false };
    const app = AD_APPS.indexOf(String(p.app || '')) >= 0 ? String(p.app) : 'fuel';
    adLogSheet_().appendRow([new Date(), ad.id, app, user.email, p.skipped ? 'Yes' : 'No']);
    const sh = adSheet_();
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
    sh.getRange(ad.row, head.indexOf('Views') + 1).setValue(ad.views + 1);
    if (p.skipped) sh.getRange(ad.row, head.indexOf('Skips') + 1).setValue(ad.skips + 1);
    return { counted: true };
  } finally {
    lock.releaseLock();
  }
}

/** Admin: views of the last p.days days (30 by default) from the "Ad Log": by day, by ad and by app. */
function adStats_(p, user) {
  needAdmin_(user);
  const days = Math.max(1, Math.min(365, Math.round(Number(p.days) || 30)));
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - days + 1);
  const sh = SpreadsheetApp.getActive().getSheetByName(AD_LOG);
  const out = { days: days, from: since.getTime(), views: 0, skips: 0, people: 0, byDay: {}, byAd: {}, byApp: {} };
  if (!sh || sh.getLastRow() < 2) return out;
  // The newest rows are at the bottom: read at most the last 50,000.
  const n = Math.min(sh.getLastRow() - 1, 50000);
  const rows = sh.getRange(sh.getLastRow() - n + 1, 1, n, AD_LOG_COLS.length).getValues();
  const tz = Session.getScriptTimeZone(), people = {};
  rows.forEach(r => {
    const t = r[0] instanceof Date ? r[0] : null;
    if (!t || t < since) return;
    const day = Utilities.formatDate(t, tz, 'yyyy-MM-dd'), id = String(r[1]), app = String(r[2]), skip = isYes_(r[4]);
    out.views++; if (skip) out.skips++;
    people[String(r[3]).toLowerCase()] = 1;
    out.byDay[day] = (out.byDay[day] || 0) + 1;
    const a = out.byAd[id] || (out.byAd[id] = { views: 0, skips: 0, people: {} });
    a.views++; if (skip) a.skips++; a.people[String(r[3]).toLowerCase()] = 1;
    out.byApp[app] = (out.byApp[app] || 0) + 1;
  });
  out.people = Object.keys(people).length;
  Object.keys(out.byAd).forEach(id => { out.byAd[id].people = Object.keys(out.byAd[id].people).length; });
  return out;
}

// ---------- User Management (Kim, 28 Oct 2026) ----------
// One screen for admins (web/users/, the 👥 tile) to manage everyone for every iSteel app. It edits the same
// Users tab every app already reads, so the apps need no change. Admins only. Nobody is deleted: switching a
// person off keeps their history (Off At / Off Note). Every change is written to the "User Log" tab.
// A person who sent "Request to Admin" is a row with Active = No and no Off At: that is the Requests list.

const UM_LOG = 'User Log';
const UM_LOG_COLS = ['Time', 'By', 'Email', 'Name', 'Change'];
/**
 * One Role column for every app (Kim, 30 Oct 2026): the old "Delivery Role" column is merged into Role.
 * admin = everything; supervisor and reviewer check entries in the other apps; the job roles
 * (logistics, warehouse, security, driver) say which Delivery steps a person records and are plain users elsewhere.
 */
// Roles (Kim, 9 Dec 2026): Admin, Supervisor, Executive, Team Leader, Team Member (user), Driver, Officer, Guest.
// security / warehouse / logistics stay for the Delivery steps already set on people.
const UM_ROLES = ['user', 'driver', 'security', 'warehouse', 'logistics', 'reviewer', 'supervisor', 'admin', 'executive', 'team leader', 'officer', 'guest'];
/** The Roles tab of the master file (Kim, 9 Dec 2026): one row per role, read for the picker. Built-in list is the fallback. */
let ROLE_ROWS_ = null;
function roleRows_() {
  if (ROLE_ROWS_) return ROLE_ROWS_;
  const sh = mdTab_('Roles');
  let rows = [];
  if (sh && sh.getLastRow() > 1) {
    rows = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues()
      .filter(r => String(r[0]).trim())
      .map(r => [String(r[0]).trim().toLowerCase(), String(r[1]), String(r[2]), String(r[3]).trim().toLowerCase(), String(r[4]), String(r[5]).trim().toLowerCase() === 'yes']);
  }
  ROLE_ROWS_ = rows.length ? rows : UM_ROLES.map(k => [k, '', k, 'user', '', k !== 'security' && k !== 'reviewer']);
  return ROLE_ROWS_;
}
/** Role keys the server accepts (the Roles tab, else the built-in list). */
function roleKeys_() { return roleRows_().map(r => r[0]); }
const DELIVERY_ROLE_HEAD = 'Delivery Role';   // old column, only read by mergeDeliveryRoles()
// The OT app's own sheet (SSK_OT_DATA): line managers live in its "Employee & Approver" tab.
const OT_SHEET_DEFAULT = '1K3rRyfY6jw-NmUAlKF4W8P246BjxfD78SVul72qkk44';
const OT_EMP_TAB = 'Employee & Approver';

function needAdmin_(user) {
  if (!isAdmin_(user)) throw new Error('NOACCESS: Admins only. / សម្រាប់តែ Admin ប៉ុណ្ណោះ។');
}

/** The Users tab itself (only mergeDeliveryRoles still writes it; everything else goes to Employee & Approver). */
function usersTab_(need) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEETS.USERS);
  let header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
  (need || []).filter(h => header.indexOf(h) < 0).forEach(h => {
    sheet.getRange(1, header.length + 1).setValue(h).setFontWeight('bold');
    header.push(h);
  });
  const values = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, header.length).getValues();
  return { sheet, header, values, col: h => header.indexOf(h) };
}

/** One Gmail as the 👥 screen shows it (a person with two Gmails is two lines that share one row). */
function umUserOf_(e, email) {
  const role = String(e.role || 'user').trim().toLowerCase();
  return {
    email: email, name: displayName_(e) || email, fullName: e.full, kh: e.kh,
    role: roleKeys_().indexOf(role) >= 0 ? role : 'user', active: e.active, empId: e.id,
    dept: deptKey_(e.dept, e.fn), section: e.section, apps: e.apps, offAt: e.offAt, offNote: e.offNote,
    photo: !!e.photo, claimed: e.claimed, reqAt: e.reqAt, others: e.emails.filter(x => x !== email), manager: e.mgr,
    ibWh: e.ibWh, menusOff: e.menusOff, stockCats: stockTokens_(e), whGroup: e.whGroup, region: e.region, fn: e.fn, deptName: e.dept,
    idLogin: !!e.id && e.emails.indexOf(idLogin_(e.id)) >= 0,   // 🔑 can sign in with Employee ID + password
  };
}
const umUsersOfRow_ = e => e.emails.map(x => umUserOf_(e, x));

/** Everything the screen needs in one call. */
/** Someone signed in with Employee ID + password but has no access yet (the list copy was behind): make sure the login is on
 *  their row, then let them in if the row is active. Switched off or not approved = a clear message, never a request. */
function idLoginAccess_(email) {
  const id = email.slice(0, -ID_LOGIN.length);
  let status = '';
  umRun_(m => {
    const i = rowById_(m, id);
    if (i < 0) return {};
    const e = mRow_(m, m.values[i], i);
    if (e.emails.indexOf(email) < 0) mEmails_(m, i, e.emails.concat(email));
    status = e.active ? 'active' : 'off';
    return {};
  });
  if (status === 'active') return { status: 'active' };
  throw new Error('This Employee ID is not switched on. Ask the admin. / លេខ ID នេះមិនទាន់បើកទេ។ សូមសួរ Admin។');
}
/** Requests made by an ID login (sign-in or password) while the same login is on an active row are leftovers: remove them. */
function dropStaleIdRequests_(m) {
  const rows = rowsOf_(m);
  const live = {};
  rows.forEach(e => { if (e.active) e.emails.forEach(x => { live[x] = 1; }); });
  const stale = rows.filter(e => !e.active && !e.id && e.emails.length && e.emails.every(isIdLogin_) && e.emails.some(x => live[x]));
  stale.sort((a, b) => b.i - a.i).forEach(e => mDeleteRow_(m, e.i));
  return stale.length;
}
function umList_(p, user) {
  needAdmin_(user);
  let m = master_();
  let rows = rowsOf_(m);
  if (rows.some(e => !e.active && !e.id && e.emails.length && e.emails.every(isIdLogin_))) {
    try { if (umRun_(mm => ({ n: dropStaleIdRequests_(mm) })).n) { m = master_(); rows = rowsOf_(m); } } catch (e) { console.warn('stale ID requests: ' + e); }
  }
  const users = [];
  rows.forEach(e => {
    Array.prototype.push.apply(users, umUsersOfRow_(e));
    // everyone in the master Employee List is here, even without a login yet (Kim, 29 Nov 2026: update from the master list only)
    if (!e.emails.length && e.id) { const u = umUserOf_(e, idLogin_(e.id)); u.noLogin = true; users.push(u); }
  });
  return {
    me: user.email,
    users: users,
    emps: rows.filter(e => e.id).map(e => ({ id: e.id, name: e.full, kh: e.kh, dept: deptKey_(e.dept, e.fn), emails: e.emails, active: e.active })),
    apps: HOME_APPS.map(a => ({ key: a.key, col: a.col })),
    roleRows: roleRows_(),
    ibWarehouses: IB_WAREHOUSES.concat(rows.reduce((a, e) => a.concat(e.ibWh), []).filter((x, k, all) => x !== 'All' && IB_WAREHOUSES.indexOf(x) < 0 && all.indexOf(x) === k)),
    depts: deptTable_(),
    stockGroups: stockGroups_(),
    log: umLogRead_(60),
    v: 2,
  };
}

/** Material Group L4 names from the master Product tab (📦 Stock access columns), kept 10 minutes. */
// Stock access groups = Material Group L2 (Kim, 28 Nov 2026: "lookup from Material Group L2"), grouped under L1.
// Older entries saved as L4 names still work in Stock Count (it matches L2 or L4) and show here as their L2.
// A group is one L1 + L2 pair (the same L2 name, e.g. Roofing, sits under several L1): saved as "L1 > L2", shown as L2 under its L1.
function stockGroups_() {
  // Stock access (Kim, 6 Dec 2026): a person gets WH Groups only ("WH:<group>" → WH Group column); the products of each
  // WH Group are ticked in the master Warehouse tab (read by Stock Count).
  const cache = CacheService.getScriptCache(), hit = cache.get('stock_groups5');
  if (hit) return JSON.parse(hit);
  const out = IB_WAREHOUSES.concat(['All']).map(w => ({ n: 'WH:' + w, p: 'WH Group', l: w }));
  cache.put('stock_groups5', JSON.stringify(out), 600);
  return out;
}
/** A person's ticks on the 📦 Stock access screen. */
function stockTokens_(e) {
  // Since 6 Dec 2026 a person only has a WH Group; which products each WH Group sees is ticked in the master Warehouse tab.
  return (e.ibWh || []).map(w => 'WH:' + w);
}
/** L4 name (lower case) → the "L1 > L2" groups it sits in, so a person saved with L4 names shows the right ticks. */
function stockL4toL2_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('stock_l4tok');
  if (hit) return JSON.parse(hit);
  const sh = mdTab_('Product');
  if (!sh || sh.getLastRow() < 2) return {};
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const c4 = head.indexOf('materialgroupl4'), c2 = head.indexOf('materialgroupl2'), c1 = head.indexOf('materialgroupl1');
  const map = {};
  if (c4 >= 0 && c2 >= 0) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues().forEach(r => {
    const a = String(r[c4]).trim().toLowerCase(), b = String(r[c2]).trim(), l1 = c1 >= 0 ? String(r[c1]).trim() : '';
    if (!a || !b) return;
    const tok = l1 ? l1 + ' > ' + b : b, list = map[a] || (map[a] = []);
    if (list.indexOf(tok) < 0) list.push(tok);
  });
  cache.put('stock_l4tok', JSON.stringify(map), 600);
  return map;
}
function stockCatsShown_(cats) {
  if (!cats || !cats.length) return cats || [];
  const tok = {}, byL2 = {}, map = stockL4toL2_();
  stockGroups_().forEach(g => { tok[g.n.toLowerCase()] = g.n; (byL2[g.l.toLowerCase()] = byL2[g.l.toLowerCase()] || []).push(g.n); });
  // a saved "L1 > L2" stays; an old plain L2 or L4 name shows as every L1 > L2 group it covers
  return catList_([].concat.apply([], cats.map(x => { const k = String(x).toLowerCase(); return tok[k] ? [tok[k]] : byL2[k] || map[k] || [x]; })).join(','));
}

/** Count for the red badge on the 👥 tile: people waiting for an answer. */
function umWaiting_() {
  return readTable_(SHEETS.USERS).filter(u => String(u['Email'] || '').trim() && !(u['Active'] === true || isYes_(u['Active'])) && !u['Off At']).length;
}

function umCheck_(p, isNew) {
  const out = {};
  if (isNew) {
    const email = String(p.email || '').trim().toLowerCase();
    if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) throw new Error('Enter a valid email. / សូមបញ្ចូលអ៊ីមែលឲ្យត្រឹមត្រូវ។');
    out.email = email;
  }
  if (p.name !== undefined) {
    out.name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!out.name) throw new Error('Full name is required. / សូមបញ្ចូលឈ្មោះពេញ។');
  }
  if (p.empId !== undefined) {
    out.empId = idText_(p.empId);
    if (out.empId && !/^\d+$/.test(out.empId)) throw new Error('Employee ID must be a number. / លេខសម្គាល់បុគ្គលិក ត្រូវជាលេខ។');
  }
  if (p.dept !== undefined) out.dept = String(p.dept || '').trim().slice(0, 150);
  if (p.role !== undefined) {
    out.role = String(p.role || '').toLowerCase();
    if (roleKeys_().indexOf(out.role) < 0) throw new Error('Unknown role.');
  }
  if (p.active !== undefined) out.active = !!p.active;
  if (p.offNote !== undefined) out.offNote = String(p.offNote || '').trim().slice(0, 200);
  if (p.apps) {
    out.apps = {};
    HOME_APPS.forEach(a => { if (p.apps[a.key] !== undefined) out.apps[a.key] = !!p.apps[a.key]; });
  }
  if (p.menusOff !== undefined) out.menusOff = menuList_((Array.isArray(p.menusOff) ? p.menusOff : [p.menusOff]).join(',')).filter((x, k, a) => a.indexOf(x) === k).slice(0, 200);
  if (p.stockCats !== undefined) out.stockCats = catList_((Array.isArray(p.stockCats) ? p.stockCats : [p.stockCats]).map(x => String(x).replace(/,/g, ' ').slice(0, 60)).join(',')).slice(0, 100);
  if (p.tokens !== undefined) {   // 📦 Stock access ticks → WH Group, Material Group L2, Material Group L3; the old Stock Categories is emptied
    const tk = (Array.isArray(p.tokens) ? p.tokens : []).map(x => String(x).trim()).filter(Boolean);
    const part = pre => catList_(tk.filter(x => x.indexOf(pre) === 0).map(x => x.slice(pre.length).replace(/,/g, ' ').slice(0, 60)).join(',')).slice(0, 100);
    out.ibWh = part('WH:').slice(0, 20);
  }
  if (p.ibWh !== undefined) out.ibWh = (Array.isArray(p.ibWh) ? p.ibWh : ibWhList_(p.ibWh)).map(x => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 20);
  if (p.removeEmail) out.removeEmail = true;
  return out;
}

/**
 * Writes one person's changes into Employee & Approver; returns { e, log }. Only cells that change are written.
 * A new Employee ID moves this Gmail onto that employee's row (a request row with no ID left is then removed);
 * an ID that isn't listed yet is written on a row that has none ("add as a new employee").
 */
function umWrite_(m, email, v, by, isNew) {
  let i = rowByEmail_(m, email, isNew);
  if (isNew && i >= 0) throw new Error(email + ' is already in the list. / មានក្នុងបញ្ជីរួចហើយ។');
  if (!isNew && i < 0) throw new Error(email + ' is not in Employee & Approver.');
  if (!isNew && isIdLogin_(email) && !emailsOf_(m.values[i][m.col('Email')]).length) mEmails_(m, i, [email]);   // first change for someone with no login yet: the ID name becomes their login name
  // Never lock yourself out.
  if (email === by && ((v.role && v.role !== 'admin') || v.active === false || v.removeEmail)) {
    throw new Error('You cannot remove your own admin access. / អ្នកមិនអាចដកសិទ្ធិ Admin របស់ខ្លួនឯងបានទេ។');
  }
  const log = [];
  if (v.removeEmail) {
    const e = mRow_(m, m.values[i], i);
    if (e.emails.length < 2 && e.id) throw new Error('This is their only Gmail: switch them off instead. / នេះជា Gmail តែមួយ៖ សូមបិទជំនួសវិញ។');
    mDropEmail_(m, i, email);
    return { e: null, gone: true, log: ['Gmail removed'] };
  }
  if (isNew) {
    const j = rowById_(m, v.empId);
    if (j >= 0) {
      i = j;
      delete v.name;   // their name comes from Employee & Approver
      const e = mRow_(m, m.values[j], j);
      mEmails_(m, j, e.emails.concat(email));
      log.push(e.emails.length ? 'Added as another Gmail of ' + v.empId : 'Added to Employee ID ' + v.empId);
    } else {
      i = mNewRow_(m);
      if (v.empId) mPut_(m, i, m.c.id, v.empId);
      if (m.c.full >= 0) mPut_(m, i, m.c.full, v.name || '');
      mEmails_(m, i, [email]);
      log.push('Added');
    }
    delete v.empId;
  }
  let before = mRow_(m, m.values[i], i);
  if (v.empId !== undefined && v.empId !== before.id) {
    const j = rowById_(m, v.empId);
    if (!v.empId) throw new Error('To unlink a Gmail, switch it off or remove it. / ដើម្បីដក Gmail សូមបិទ ឬដកចេញ។');
    if (j >= 0) {
      // Move this Gmail to that employee. A row with no access yet takes this row's role, apps and TEAM.
      const t = mRow_(m, m.values[j], j);
      mEmails_(m, j, t.emails.concat(email));
      if (!t.emails.length) {
        mPut_(m, j, 'Role', before.role || 'user');
        mPut_(m, j, 'Active', before.active ? 'Yes' : 'No');
        mSetApps_(m, j, before.apps);
        if (before.team) mPut_(m, j, 'TEAM', before.team);
        if (!before.active) { mPut_(m, j, 'Off At', ''); mPut_(m, j, 'Requested At', before.reqAt ? new Date(before.reqAt) : new Date()); }
      }
      if (before.photo && !t.photo) mPut_(m, j, 'Card Photo', before.photo);
      const gone = mDropEmail_(m, i, email);
      i = j > i && gone ? j - 1 : j;
      log.push((t.emails.length ? 'Added as another Gmail of ' : 'Linked to Employee ID ') + v.empId);
      if (m.col('Claimed ID') >= 0 && mRow_(m, m.values[i], i).claimed) mPut_(m, i, 'Claimed ID', '');
      before = mRow_(m, m.values[i], i);
    } else {
      if (before.id) throw new Error('Employee ID ' + v.empId + ' is not in Employee & Approver. Add the employee there first. / រកមិនឃើញលេខ ' + v.empId + ' ក្នុង Employee & Approver។');
      mPut_(m, i, m.c.id, v.empId);
      if (before.claimed) mPut_(m, i, 'Claimed ID', '');
      log.push('Employee ID: – → ' + v.empId + ' (new employee)');
      before = mRow_(m, m.values[i], i);
    }
  }
  const cur = before;
  if (v.name !== undefined && v.name !== displayName_(cur)) {
    // The name the apps show: written to App Name (Kim's Full Name / Khmer Name stay as typed); a row without an ID keeps it as Full Name too.
    mPut_(m, i, 'App Name', v.name === cur.kh || v.name === cur.full ? '' : v.name);
    if (!cur.id && m.c.full >= 0 && !cur.full) mPut_(m, i, m.c.full, v.name);
    if (!isNew) log.push('Name: ' + displayName_(cur) + ' → ' + v.name);
  }
  if (v.dept !== undefined && v.dept !== deptKey_(cur.dept, cur.fn)) {
    const k = splitDeptKey_(v.dept);
    if (m.c.dept >= 0) mPut_(m, i, m.c.dept, k.dept);
    if (m.c.fn >= 0) mPut_(m, i, m.c.fn, k.fn);
    log.push('Department: ' + (deptKey_(cur.dept, cur.fn) || '–') + ' → ' + (v.dept || '–'));
  }
  const role = String(cur.role || 'user').toLowerCase();
  if (v.role !== undefined && (v.role !== role || isNew)) { mPut_(m, i, 'Role', v.role); log.push('Role: ' + (isNew ? '' : role + ' → ') + v.role); }
  if (v.apps) HOME_APPS.forEach(a => {
    const on = v.apps[a.key];
    if (on === undefined || (!isNew && cur.apps[a.key] === on)) return;
    mPut_(m, i, a.col, on);
    log.push(a.col + (on ? ' ✓' : ' ✗'));
  });
  if (v.ibWh !== undefined && v.ibWh.join(', ') !== cur.ibWh.join(', ')) {
    mPut_(m, i, 'WH Group', v.ibWh.join(', '));   // one column (Kim, 28 Nov 2026): WH Group; the old column is emptied
    if (m.col('Inbound Warehouse') >= 0 && String(m.values[i][m.col('Inbound Warehouse')] || '').trim()) mPut_(m, i, 'Inbound Warehouse', '');
    log.push('WH Group: ' + (cur.ibWh.join(', ') || '–') + ' → ' + (v.ibWh.join(', ') || '–'));
  }
  if (v.menusOff !== undefined && v.menusOff.slice().sort().join(',') !== cur.menusOff.slice().sort().join(',')) {
    mPut_(m, i, 'Hidden Menus', v.menusOff.join(', '));
    const hid = v.menusOff.filter(x => cur.menusOff.indexOf(x) < 0), back = cur.menusOff.filter(x => v.menusOff.indexOf(x) < 0);
    log.push('Menus: ' + [hid.length ? 'hidden ' + hid.join(', ') : '', back.length ? 'shown ' + back.join(', ') : ''].filter(Boolean).join('; '));
  }
  [['l2', 'Material Group L2'], ['l3', 'Material Group L3']].forEach(x => {
    if (v[x[0]] === undefined || v[x[0]].join(', ') === cur[x[0]].join(', ')) return;
    mPut_(m, i, x[1], v[x[0]].join(', '));
    log.push(x[1] + ': ' + (cur[x[0]].join(', ') || 'All') + ' → ' + (v[x[0]].join(', ') || 'All'));
  });
  if (v.stockCats !== undefined && v.stockCats.join(', ') !== cur.stockCats.join(', ')) {
    mPut_(m, i, 'Stock Categories', v.stockCats.join(', '));
    log.push('Stock access: ' + (cur.stockCats.join(', ') || 'All') + ' → ' + (v.stockCats.join(', ') || 'All'));
  }
  // Rejecting a request: Active is already No, so the change is stamping Off At (it leaves the Requests list).
  if (v.active !== undefined && (v.active !== cur.active || isNew || (!v.active && !cur.offAt))) {
    mPut_(m, i, 'Active', v.active ? 'Yes' : 'No');
    if (v.active) { mPut_(m, i, 'Off At', ''); mPut_(m, i, 'Off Note', ''); if (m.col('Claimed ID') >= 0 && cur.claimed) mPut_(m, i, 'Claimed ID', ''); log.push(isNew ? 'Active' : cur.offAt ? 'Switched on' : 'Approved'); }
    else if (!isNew) { mPut_(m, i, 'Off At', new Date()); mPut_(m, i, 'Off Note', v.offNote || ''); const what = cur.offAt || cur.active ? 'Switched off' : 'Request rejected'; log.push(what + (v.offNote && v.offNote !== what ? ' (' + v.offNote + ')' : '')); }
  } else if (v.offNote !== undefined && !cur.active && v.offNote !== cur.offNote) {
    mPut_(m, i, 'Off Note', v.offNote);
  }
  return { e: mRow_(m, m.values[i], i), log };
}

function umLog_(by, email, name, lines) {
  if (!lines.length) return [];
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(UM_LOG);
  if (!sh) {
    sh = ss.insertSheet(UM_LOG);
    sh.getRange(1, 1, 1, UM_LOG_COLS.length).setValues([UM_LOG_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const now = new Date();
  const row = [now, by, email, name, lines.join('; ')];
  sh.appendRow(row);
  return [{ time: now.getTime(), by, email, name, change: row[4] }];
}

function umLogRead_(n) {
  const sh = SpreadsheetApp.getActive().getSheetByName(UM_LOG);
  if (!sh || sh.getLastRow() < 2) return [];
  const last = sh.getLastRow(), k = Math.min(n, last - 1);
  return sh.getRange(last - k + 1, 1, k, UM_LOG_COLS.length).getValues().reverse().map(r => ({
    time: r[0] instanceof Date ? r[0].getTime() : 0, by: String(r[1]), email: String(r[2]), name: String(r[3]), change: String(r[4]),
  }));
}

/** Writes, then copies the master into the Users tab, all under one lock. */
function umRun_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const m = master_(MASTER_ACCESS);
    const out = fn(m);
    SpreadsheetApp.flush();
    syncUsers_(true);
    return out;
  } finally {
    lock.releaseLock();
  }
}

/** Add or change one person (one Gmail and the row it is on). */
function umSave_(p, user) {
  needAdmin_(user);
  const isNew = !!p.isNew;
  const v = umCheck_(p, isNew);
  const email = isNew ? v.email : String(p.email || '').trim().toLowerCase();
  if (isIdLogin_(email)) {
    if (isNew && (!v.empId || email !== idLogin_(v.empId))) throw new Error('Employee ID sign-in needs the Employee ID. / សូមបញ្ចូល Employee ID។');
    if (!isNew && v.empId !== undefined && idLogin_(v.empId) !== email) throw new Error('This sign-in belongs to one Employee ID. / មិនអាចប្តូរ Employee ID បានទេ។');
    if (isNew) pwRule_(p.password);
  }
  if (isNew) {
    if (v.name === undefined && !v.empId) throw new Error('Full name is required. / សូមបញ្ចូលឈ្មោះពេញ។');
    if (v.role === undefined) v.role = 'user';
    if (v.active === undefined) v.active = true;
  }
  return umRun_(m => {
    const o = umWrite_(m, email, v, user.email, isNew);
    if (isIdLogin_(email)) {
      if (isNew) {
        const id = email.slice(0, -ID_LOGIN.length), col = m.col(PW_COL), i = rowById_(m, id);
        if (col >= 0 && i >= 0) { m.sh.getRange(i + 2, col + 1).setNumberFormat('@').setValue(String(p.password)); m.values[i][col] = String(p.password); }
        else pwSet_(id, p.password);
        PropertiesService.getScriptProperties().setProperty(pwNewKey_(id), '1');
        o.log.push('🔑 Password sign-in set');
      }
      if (o.gone) PropertiesService.getScriptProperties().deleteProperty('PWH_' + email.slice(0, -ID_LOGIN.length));
    }
    const name = o.e ? displayName_(o.e) : email;
    const out = { user: o.e ? umUserOf_(o.e, email) : null, users: o.e ? umUsersOfRow_(o.e) : [], gone: o.gone ? [email] : [] };
    out.log = umLog_(user.name || user.email, email, name, o.log);
    return out;
  });
}

/** The same change for many people at once (from the computer table). */
function umBulk_(p, user) {
  needAdmin_(user);
  const emails = (p.emails || []).map(e => String(e).trim().toLowerCase()).filter(Boolean).slice(0, 300);
  if (!emails.length) throw new Error('Nobody selected.');
  const v = umCheck_(p.patch || {}, false);
  delete v.empId; delete v.removeEmail;
  return umRun_(m => {
    const users = [], log = [], skipped = [];
    m.batch = {};
    try {
      emails.forEach(email => {
        if (email === user.email && ((v.role && v.role !== 'admin') || v.active === false)) return;   // never yourself
        try {   // one bad row (e.g. not in the list any more) no longer stops everyone else
          const o = umWrite_(m, email, JSON.parse(JSON.stringify(v)), user.email, false);
          Array.prototype.push.apply(users, umUsersOfRow_(o.e));
          Array.prototype.push.apply(log, umLog_(user.name || user.email, email, displayName_(o.e), o.log));
        } catch (e) { skipped.push(email); }
      });
    } finally { mFlush_(m); }
    return { users, log, skipped };
  });
}

/** Users table Save button (Kim, 9 Dec 2026): the app ticks of several people in ONE call. changes = [{ email, apps: { key: true/false } }]. */
function umApps_(p, user) {
  needAdmin_(user);
  const list = (p.changes || []).slice(0, 300).map(c => ({ email: String(c.email || '').trim().toLowerCase(), v: umCheck_({ apps: c.apps || {} }, false) }))
    .filter(c => c.email && c.v.apps);
  if (!list.length) throw new Error('Nothing to save.');
  return umRun_(m => {
    const users = [], log = [], skipped = [];
    m.batch = {};
    try {
      list.forEach(c => {
        try {   // one bad row no longer stops everyone else
          const o = umWrite_(m, c.email, { apps: c.v.apps }, user.email, false);
          Array.prototype.push.apply(users, umUsersOfRow_(o.e));
          Array.prototype.push.apply(log, umLog_(user.name || user.email, c.email, displayName_(o.e), o.log));
        } catch (e) { skipped.push(c.email); }
      });
    } finally { mFlush_(m); }
    return { users, log, skipped };
  });
}

/** 🔐 Menus screen (Kim, 13 Nov 2026): saves the hidden menus of several people in one go. changes = [{ email, menusOff }]. */
function umMenus_(p, user) {
  needAdmin_(user);
  const list = (p.changes || []).slice(0, 300).map(c => ({ email: String(c.email || '').trim().toLowerCase(), v: umCheck_({ menusOff: c.menusOff || [] }, false) }))
    .filter(c => c.email && c.v.menusOff);
  if (!list.length) throw new Error('Nothing to save.');
  return umRun_(m => {
    const users = [], log = [];
    list.forEach(c => {
      const o = umWrite_(m, c.email, { menusOff: c.v.menusOff }, user.email, false);
      Array.prototype.push.apply(users, umUsersOfRow_(o.e));
      Array.prototype.push.apply(log, umLog_(user.name || user.email, c.email, displayName_(o.e), o.log));
    });
    return { users, log };
  });
}

/** 📦 Stock access screen (Kim, 27 Nov 2026): saves the stock categories of several people. changes = [{ email, stockCats }]. */
function umStock_(p, user) {
  needAdmin_(user);
  const list = (p.changes || []).slice(0, 300).map(c => ({ email: String(c.email || '').trim().toLowerCase(),
    v: umCheck_(c.tokens !== undefined ? { tokens: c.tokens } : { stockCats: c.stockCats || [] }, false) }))
    .filter(c => c.email && (c.v.ibWh || c.v.stockCats));
  if (!list.length) throw new Error('Nothing to save.');
  return umRun_(m => {
    const users = [], log = [];
    list.forEach(c => {
      const o = umWrite_(m, c.email, c.v, user.email, false);
      Array.prototype.push.apply(users, umUsersOfRow_(o.e));
      Array.prototype.push.apply(log, umLog_(user.name || user.email, c.email, displayName_(o.e), o.log));
    });
    return { users, log };
  });
}

/** The card photo sent with a request, for the Requests screen (admins). */
function umPhoto_(p, user) {
  needAdmin_(user);
  const m = master_();
  const i = rowByEmail_(m, String(p.email || '').trim().toLowerCase());
  const url = i >= 0 ? mRow_(m, m.values[i], i).photo : '';
  const id = fileIdFromUrl_(url);
  if (!id) return { dataUrl: null };
  const blob = DriveApp.getFileById(id).getBlob();
  return { dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()), url: url };
}

/** A Department · Function row's apps (what a new request from there gets), or a new row. */
function umDeptSave_(p, user) {
  needAdmin_(user);
  const name = String(p.name || '').trim().slice(0, 150);
  if (!name) throw new Error('Department name is required. / សូមបញ្ចូលឈ្មោះផ្នែក។');
  const key = splitDeptKey_(name);
  deptTable_();   // makes sure the sheet and its app columns exist
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  const lines = [];
  try {
    const sheet = mdTab_('Department') || SpreadsheetApp.getActive().getSheetByName(DEPT_SHEET);
    let header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const lower = () => header.map(h => h.toLowerCase());
    const dc = Math.max(0, lower().findIndex(h => h.indexOf('department') >= 0 || h.indexOf('ផ្នែក') >= 0));
    let fc = lower().findIndex(h => h.indexOf('function') >= 0 || h.indexOf('មុខងារ') >= 0);
    if (fc < 0 && key.fn) { fc = header.length; header.push('Function'); sheet.getRange(1, fc + 1).setValue('Function').setFontWeight('bold'); }
    let activeCol = lower().indexOf('active');
    if (activeCol < 0 && p.active !== undefined) { activeCol = header.length; header.push('Active'); sheet.getRange(1, activeCol + 1).setValue('Active').setFontWeight('bold'); }
    const values = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, header.length).getValues();
    let i = values.findIndex(r => deptKey_(r[dc], fc >= 0 ? r[fc] : '') === deptKey_(key.dept, key.fn));
    if (p.isNew && i >= 0) throw new Error(name + ' is already in the list. / មានក្នុងបញ្ជីរួចហើយ។');
    if (i < 0) {
      if (!p.isNew) throw new Error(name + ' is not in the Department tab.');
      const row = header.map(() => '');
      row[dc] = key.dept;
      if (fc >= 0) row[fc] = key.fn;
      sheet.appendRow(row);
      i = values.length;
      values.push(row);
      lines.push('New department');
      // A new row starts with the usual apps unless the screen sent its own ticks.
      if (!p.apps) { p.apps = {}; HOME_APPS.forEach(a => { p.apps[a.key] = DEFAULT_APPS.indexOf(a.key) >= 0; }); }
      if (p.active === undefined && activeCol >= 0) p.active = true;
    }
    const r = i + 2;
    if (p.active !== undefined && activeCol >= 0) {
      const was = !isNo_(values[i][activeCol]);
      if (was !== !!p.active || lines.length) { sheet.getRange(r, activeCol + 1).setValue(p.active ? 'Yes' : 'No'); lines.push(p.active ? 'Department on' : 'Department off'); }
    }
    if (p.apps) HOME_APPS.forEach(a => {
      const c = header.indexOf(a.col);
      if (c < 0 || p.apps[a.key] === undefined) return;
      const was = values[i][c] === true || isYes_(values[i][c]);
      if (was === !!p.apps[a.key] && !lines.length) return;
      sheet.getRange(r, c + 1).insertCheckboxes().setValue(!!p.apps[a.key]);
      lines.push(a.col + (p.apps[a.key] ? ' ✓' : ' ✗'));
    });
  } finally {
    lock.releaseLock();
    deptCache_ = null;
  }
  const log = umLog_(user.name || user.email, '', 'Department: ' + name, lines);
  return { depts: deptTable_(), log };
}

// ---- OT line manager (the OT app's own sheet) ----
function otEmpSheet_() {
  const id = getSetting_('OT_SHEET_ID') || OT_SHEET_DEFAULT;
  const sh = mdTab_('Employee List') || SpreadsheetApp.openById(id).getSheetByName(OT_EMP_TAB);
  if (!sh) throw new Error('"' + OT_EMP_TAB + '" tab not found in the OT sheet.');
  const values = sh.getDataRange().getValues();
  const keys = (values[0] || []).map(h => String(h).toLowerCase().replace(/[^a-z0-9]/g, ''));
  const col = test => keys.findIndex(test);
  const c = {
    id: col(k => k === 'idno' || k === 'employeeid' || k === 'id'),
    en: [col(k => k === 'fullname'), col(k => k === 'englishname' || k === 'employeename'), col(k => k === 'name')].find(i => i >= 0),
    mgr: col(k => k !== 'otapprover' && (k.indexOf('manager') >= 0 || k.indexOf('approver') >= 0)),
    otAppr: col(k => k === 'otapprover'),
    tg: col(k => k.indexOf('telegram') >= 0 && k.indexOf('chat') < 0),
  };
  if (c.en === undefined) c.en = -1;
  if (c.id < 0 || c.mgr < 0) throw new Error('"' + OT_EMP_TAB + '" needs ID No. and Direct Manager (Approver) columns.');
  return { sh, values, c };
}
const otId_ = v => String(v == null ? '' : v).trim().replace(/\.0+$/, '');

/** Each employee's OT approver, and the approvers to choose from (a manager always goes with their own Telegram). */
function umOt_(p, user) {
  needAdmin_(user);
  try {
    const o = otEmpSheet_();
    const ac = o.c.otAppr >= 0 ? o.c.otAppr : o.c.mgr;   // the OT Approver column (Direct Manager only if that column is missing)
    const tgByName = {};
    for (let r = 1; r < o.values.length; r++) {
      const en = o.c.en >= 0 ? String(o.values[r][o.c.en] || '').trim() : '';
      if (en && o.c.tg >= 0) tgByName[en] = String(o.values[r][o.c.tg] || '').trim();
    }
    const byId = {}, seen = {}, managers = [];
    for (let r = 1; r < o.values.length; r++) {
      const id = otId_(o.values[r][o.c.id]);
      const ap = String(o.values[r][ac] || '').trim();
      const tg = tgByName[ap] || '';
      if (id) byId[id] = { manager: ap, tg: tg, name: o.c.en >= 0 ? String(o.values[r][o.c.en] || '').trim() : '' };
      if (ap && !seen[ap]) { seen[ap] = 1; managers.push({ name: ap, tg: tg }); }
    }
    managers.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, byId, managers };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

function umOtSave_(p, user) {
  needAdmin_(user);
  const id = otId_(p.empId);
  if (!id) throw new Error('Employee ID is required.');
  const want = String(p.manager || '').trim();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let before = '', name = '';
  try {
    const o = otEmpSheet_();
    if (o.c.otAppr < 0) throw new Error('The Employee List has no "OT Approver" column.');
    // Only a name already used as OT Approver, so requests still reach a real person.
    let ok = false;
    for (let r = 1; r < o.values.length && !ok; r++) if (String(o.values[r][o.c.otAppr] || '').trim() === want) ok = true;
    if (!ok) throw new Error('Choose an approver from the list.');
    let n = 0;
    for (let r = 1; r < o.values.length; r++) {
      if (otId_(o.values[r][o.c.id]) !== id) continue;
      before = String(o.values[r][o.c.otAppr] || '');
      name = o.c.en >= 0 ? String(o.values[r][o.c.en] || '') : '';
      o.sh.getRange(r + 1, o.c.otAppr + 1).setValue(want);
      n++;
    }
    if (!n) throw new Error('Employee ID ' + id + ' is not in the OT employee list.');
  } finally {
    lock.releaseLock();
  }
  const log = umLog_(user.name || user.email, String(p.email || ''), name, ['OT approver: ' + (before || '–') + ' → ' + want]);
  return { manager: want, tg: p.tg, log };
}

// ---------- Overtime › My Team and My info (Kim, 26 Nov 2026, option C) ----------
// My Team (supervisors and admins only): mark a resignation, add a new comer, log a vacancy. Everything is written
// to the one employee list (Employee & Approver / Employee List); vacancies go to a "Recruitment" tab in the same
// file. My info (everyone signed in): their own English and Khmer name and an employee photo.
// Every change is a line in the "Team Changes" tab of this (Fuel) spreadsheet.
const TEAM_LOG = 'Team Changes';
const TEAM_LOG_COLS = ['Time', 'By', 'Type', 'Employee ID', 'Name', 'Detail'];
const RECRUIT_TAB = 'Recruitment';
const RECRUIT_COLS = ['Request ID', 'Vacancy Title', 'Expected Join Date', 'Warehouse', 'Status', 'Added By', 'Added At', 'Filled By ID', 'Filled At'];
const TEAM_COLS = ['Last Working Day', 'Resign Reason', 'Resignation Letter', 'Employee Photo', 'Shift', 'Khmer Name'];
const EMP_PHOTO_FOLDER = 'Employee Photos';
const RESIGN_FOLDER = 'Resignation Letters';
const KH_ONLY = /^[ក-៿᧠-᧿\s\u200b-\u200d\u00a0\ufeff]+$/;   // pasted Khmer often carries zero-width spaces (12 Dec 2026)

/** Placeholder rows in the employee list ("Vacancy …") are not people (Kim, 26 Nov 2026). */
const isVacancy_ = s => /^\s*vacan/i.test(String(s || ''));
const teamCan_ = user => user.role === 'admin' || user.job === 'supervisor';
function needTeam_(user) {
  if (!teamCan_(user)) throw new Error('NOACCESS: Supervisors and admins only. / សម្រាប់តែ Supervisor និង Admin ប៉ុណ្ណោះ។');
}
const ymdOf_ = d => Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
function dateOfYmd_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
const ymdCell_ = v => (v instanceof Date ? ymdOf_(v) : String(v || '').slice(0, 10));
/** The signed-in person's row in the employee list (by Employee ID, else by Gmail), or -1. */
function myRow_(m, user) {
  const byId = rowById_(m, idText_(user.employeeId));
  return byId >= 0 ? byId : rowByEmail_(m, user.email);
}

function teamLog_(user, type, id, name, detail) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(TEAM_LOG);
  if (!sh) {
    sh = ss.insertSheet(TEAM_LOG);
    sh.getRange(1, 1, 1, TEAM_LOG_COLS.length).setValues([TEAM_LOG_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const row = [new Date(), user.name || user.email, type, String(id || ''), name || '', detail || ''];
  sh.appendRow(row);
  sh.getRange(sh.getLastRow(), 4).setNumberFormat('@');
}
function teamLogRead_(n) {
  const sh = SpreadsheetApp.getActive().getSheetByName(TEAM_LOG);
  if (!sh || sh.getLastRow() < 2) return [];
  const last = sh.getLastRow(), k = Math.min(Math.max(n * 3, 60), last - 1);   // 'My info' edits hold phone numbers: they stay in the sheet but are not listed on the screen (Kim, 12 Dec 2026)
  return sh.getRange(last - k + 1, 1, k, TEAM_LOG_COLS.length).getValues().reverse().filter(r => String(r[2]) !== 'My info').slice(0, n).map(r => ({
    time: r[0] instanceof Date ? r[0].getTime() : 0, by: String(r[1]), type: String(r[2]), id: String(r[3]), name: String(r[4]), detail: String(r[5]),
  }));
}

/** The Recruitment tab, in the same file as the employee list (made the first time). */
function recruitTab_() {
  const book = master_().sh.getParent();
  let sh = book.getSheetByName(RECRUIT_TAB);
  if (!sh) {
    sh = book.insertSheet(RECRUIT_TAB);
    sh.getRange(1, 1, 1, RECRUIT_COLS.length).setValues([RECRUIT_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const header = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(h => String(h).trim());
  RECRUIT_COLS.filter(h => header.indexOf(h) < 0).forEach(h => { sh.getRange(1, header.length + 1).setValue(h).setFontWeight('bold'); header.push(h); });
  const n = sh.getLastRow() - 1;
  const values = n > 0 ? sh.getRange(2, 1, n, header.length).getValues() : [];
  const col = h => header.indexOf(h);
  const list = values.map((r, i) => ({
    i: i, reqId: String(r[col('Request ID')] || '').trim(), title: String(r[col('Vacancy Title')] || '').trim(),
    join: ymdCell_(r[col('Expected Join Date')]), wh: String(r[col('Warehouse')] || '').trim(),
    status: String(r[col('Status')] || 'Open').trim() || 'Open', by: String(r[col('Added By')] || ''), filledBy: idText_(r[col('Filled By ID')]),
  })).filter(v => v.reqId || v.title);
  return { sh, header, col, list };
}

let empPhotoFolderCache_ = null;
function empPhotoFolder_() {
  if (empPhotoFolderCache_) return empPhotoFolderCache_;
  const id = getSetting_('EMP_PHOTO_FOLDER_ID');
  if (id) { try { return (empPhotoFolderCache_ = DriveApp.getFolderById(id)); } catch (e) { /* recreate below */ } }
  const parents = cardFolder_().getParents();
  const folder = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder(EMP_PHOTO_FOLDER);
  setSetting_('EMP_PHOTO_FOLDER_ID', folder.getId());
  return (empPhotoFolderCache_ = folder);
}
let resignFolderCache_ = null;
function resignFolder_() {
  if (resignFolderCache_) return resignFolderCache_;
  const id = getSetting_('RESIGN_FOLDER_ID');
  if (id) { try { return (resignFolderCache_ = DriveApp.getFolderById(id)); } catch (e) { /* recreate below */ } }
  const parents = cardFolder_().getParents();
  const folder = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder(RESIGN_FOLDER);
  setSetting_('RESIGN_FOLDER_ID', folder.getId());
  return (resignFolderCache_ = folder);
}
/** The resignation letter (photo or PDF from the phone), or null when none was sent. */
function letterBlob_(dataUrl, id) {
  if (!dataUrl) return null;
  const mm = /^data:(image\/(jpeg|png)|application\/pdf);base64,(.+)$/.exec(String(dataUrl));
  if (!mm) throw new Error('The letter must be a photo (JPG, PNG) or a PDF. / លិខិតត្រូវជារូបថត ឬ PDF។');
  const ext = mm[1] === 'application/pdf' ? '.pdf' : mm[2] === 'png' ? '.png' : '.jpg';
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
  const blob = Utilities.newBlob(Utilities.base64Decode(mm[3]), mm[1], 'Resignation ' + id + ' ' + stamp + ext);
  if (blob.getBytes().length > 8e6) throw new Error('The letter file is too big (max 8 MB). / ឯកសារធំពេក។');
  return blob;
}
function photoDataUrl_(url) {
  const id = fileIdFromUrl_(url);
  if (!id) return null;
  try { const b = DriveApp.getFileById(id).getBlob(); return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()); }
  catch (e) { return null; }
}

/** Shift names for the My info picker, from the master Working Shift tab (Shift ID, From Time, To Time). */
function teamShifts_() {
  const ws = mdTab_('Working Shift');
  if (!ws || ws.getLastRow() < 2) return [];
  const v = ws.getDataRange().getDisplayValues(), h = v[0].map(x => String(x).toLowerCase().replace(/[^a-z0-9]/g, ''));
  const c = (...n) => h.findIndex(k => n.indexOf(k) >= 0);
  const cn = c('shiftid', 'shift', 'shiftname', 'name'), cf = c('fromtime', 'from', 'start'), ct = c('totime', 'to', 'end');
  const out = [];
  for (let r = 1; r < v.length; r++) { const nm = String(v[r][cn] || '').trim(); if (cn >= 0 && nm) out.push({ name: nm, from: cf >= 0 ? v[r][cf] : '', to: ct >= 0 ? v[r][ct] : '' }); }
  return out;
}
/** Fixed-hours shifts from the master "Shift Exceptions" tab (Kim, 18 Dec 2026), by name, so month and report calculations know their hours. */
function teamShiftRules_() {
  const ws = mdTab_('Shift Exceptions');
  if (!ws || ws.getLastRow() < 2) return [];
  const v = ws.getDataRange().getDisplayValues(), h = v[0].map(x => String(x).toLowerCase().replace(/[^a-z0-9]/g, ''));
  const c = (...n) => h.findIndex(k => n.indexOf(k) >= 0);
  const cn = c('shiftname', 'shift', 'name'), cf = c('from', 'fromtime', 'start'), ct = c('to', 'totime', 'end'), ca = c('active');
  const out = [];
  for (let r = 1; r < v.length; r++) {
    const nm = String(v[r][cn] || '').trim(), act = ca >= 0 ? String(v[r][ca] || '').trim().toLowerCase() : '';
    if (cn >= 0 && nm && !/^(n|no|0|false|off)$/.test(act)) out.push({ name: nm, from: cf >= 0 ? v[r][cf] : '', to: ct >= 0 ? v[r][ct] : '' });
  }
  return out;
}
/** Kim, 11 Dec 2026: everyone updates their profile once; after that nothing is forced. Done = saved My info once (or the old one-time edit). */
const profileKey_ = user => 'PROFOK_' + String(user.email || '').trim().toLowerCase();
function profileDone_(user) {
  return true;   // Kim, 13 Dec 2026: no more forcing; everyone edits My info whenever they like (old PROFOK_ marks are unused)
  if (/^lean\s+rotha$/i.test(String(user.name || '').trim())) return true;   // Kim, 11 Dec 2026: never force this person
  const pr = PropertiesService.getScriptProperties();
  return !!(pr.getProperty(profileKey_(user)) || pr.getProperty('MYINFO_ONCE_' + String(user.email || '').trim().toLowerCase()));
}

/** True when this person is named in the Employee List column "OT Approver" (Kim, 11 Dec 2026; not the Direct Manager). Without that column, the Direct Manager names count. */
function teamIsOtApprover_(m, e) {
  const norm = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const me = norm(e.full);
  if (!me) return false;
  const rows = rowsOf_(m);
  if (m.col('OT Approver') < 0) return rows.some(r => norm(r.mgr) === me);
  return rows.some(r => norm(r.otAppr) === me);
}

/** The signed-in person's own photo (small chip in the app menu). */
function myPhoto_(p, user) {
  const m = master_(TEAM_COLS), i = myRow_(m, user);
  const c = m.col('Employee Photo');
  const url = i >= 0 && c >= 0 ? String(m.values[i][c] || '') : '';
  return { photo: url ? photoDataUrl_(url) : null };
}

/** What the menu needs: my own details, and for supervisors the recent changes, open vacancies and pick lists. */
function teamInit_(p, user) {
  const m = master_(TEAM_COLS);
  const i = myRow_(m, user);
  const e = i >= 0 ? mRow_(m, m.values[i], i) : null;
  const photoUrl = e && m.col('Employee Photo') >= 0 ? String(m.values[i][m.col('Employee Photo')] || '') : '';
  const out = {
    can: teamCan_(user),
    shifts: teamShifts_(),
    whGroups: IB_WAREHOUSES.concat(rowsOf_(m).reduce((a, r) => a.concat(r.ibWh), []).filter((x, k, all) => x !== 'All' && IB_WAREHOUSES.indexOf(x) < 0 && all.indexOf(x) === k), ['All']),
    mustProfile: !!e && !profileDone_(user),
    // Kim, 11 Dec 2026: "Sign up as OT approver" shows only for people listed as a Direct Manager (approver), Telegram or not.
    appr: !!e && teamIsOtApprover_(m, e),
    me: e ? { id: e.id, full: e.full, kh: e.kh, phone: e.phone, shift: e.shift, wh: e.ibWh, mgr: e.mgr, dept: deptKey_(e.dept, e.fn), photo: p.noPhoto ? null : photoDataUrl_(photoUrl), hasPhoto: !!photoUrl } : null,
  };
  if (out.can) Object.assign(out, teamLists_());
  return out;
}
/** The Telegram column that goes with the line manager (OT approvals are sent there). */
const teamTgCol_ = m => m.header.findIndex(h => { const k = String(h).toLowerCase().replace(/[^a-z0-9]/g, ''); return k.indexOf('telegram') >= 0 && k.indexOf('chat') < 0; });
/** Line managers already in the employee list (Direct Manager / Approver column), one per name, with their Telegram. */
function teamManagers_(m) {
  if (m.c.mgr < 0) return [];
  const tg = teamTgCol_(m), by = {};
  m.values.forEach(r => {
    const name = String(r[m.c.mgr] || '').trim(), t = tg >= 0 ? String(r[tg] || '').trim() : '';
    if (name && !isVacancy_(name) && (!by[name] || (!by[name].tg && t))) by[name] = { name, tg: t };
  });
  return Object.keys(by).sort((a, b) => a.localeCompare(b)).map(k => by[k]);
}
function teamLists_() {
  const r = recruitTab_();
  const uniq = a => a.filter((x, k) => x && a.indexOf(x) === k).sort();
  return {
    managers: teamManagers_(master_(TEAM_COLS)),
    log: teamLogRead_(20),
    open: r.list.filter(v => v.status === 'Open').map(v => ({ reqId: v.reqId, title: v.title, join: v.join, wh: v.wh })),
    titles: uniq(r.list.map(v => v.title)),
    warehouses: uniq(IB_WAREHOUSES.concat(r.list.map(v => v.wh))),
  };
}

/** Search the employee list by ID or any part of the English or Khmer name (at most 20). */
function teamFind_(p, user) {
  needTeam_(user);
  const q = String(p.q || '').trim().toLowerCase();
  if (q.length < 2) return { list: [] };
  const m = master_(TEAM_COLS);
  const lwd = m.col('Last Working Day');
  const list = [];
  rowsOf_(m).some(e => {
    if (!e.id || isVacancy_(e.full)) return false;
    if ((e.id + ' ' + e.full + ' ' + e.kh).toLowerCase().indexOf(q) < 0) return false;
    list.push({ id: e.id, full: e.full, kh: e.kh, mgr: e.mgr, dept: deptKey_(e.dept, e.fn), lastDay: lwd >= 0 ? ymdCell_(m.values[e.i][lwd]) : '' });
    return list.length >= 20;
  });
  return { list };
}

/** Resigned: the last working day is kept; on or after that day the person is switched off in every app. */
function teamResign_(p, user) {
  needTeam_(user);
  const id = idText_(p.id), day = dateOfYmd_(p.lastDay), reason = String(p.reason || '').trim().slice(0, 200);
  if (!id) throw new Error('Choose the employee. / សូមជ្រើសរើសបុគ្គលិក។');
  if (!day) throw new Error('Last working day is required. / សូមបញ្ចូលថ្ងៃធ្វើការចុងក្រោយ។');
  const letter = letterBlob_(p.letter, id);
  const letterUrl = letter ? 'https://drive.google.com/file/d/' + resignFolder_().createFile(letter).getId() + '/view' : '';
  let name = '';
  const out = umRun_(() => {
    const m = master_(MASTER_ACCESS.concat(TEAM_COLS));
    const i = rowById_(m, id);
    if (i < 0) throw new Error('Employee ID ' + id + ' is not in the list. / រកមិនឃើញលេខ ' + id + '។');
    const e = mRow_(m, m.values[i], i);
    name = e.full || e.kh;
    mPut_(m, i, 'Last Working Day', day);
    mPut_(m, i, 'Resign Reason', reason);
    if (letterUrl) mPut_(m, i, 'Resignation Letter', letterUrl);
    mPut_(m, i, 'Off Note', 'Resigned, last day ' + ymdOf_(day) + ' (' + (user.name || user.email) + ')');
    const today = dateOfYmd_(ymdOf_(new Date()));
    const offNow = true; // blocked at once; no admin approval
    if (offNow) { mPut_(m, i, 'Active', 'No'); mPut_(m, i, 'Off At', new Date()); }
    return { id, name, lastDay: ymdOf_(day), offNow };
  });
  teamLog_(user, 'Resigned', id, name, 'Last day ' + out.lastDay + (reason ? ' · ' + reason : '') + (letterUrl ? ' · letter attached' : ''));
  return Object.assign(out, { log: teamLogRead_(20) });
}

/** New comer: a new row with ID and names; line manager, department and function are the supervisor's own. */
function teamNew_(p, user) {
  needTeam_(user);
  const id = idText_(p.id);
  const full = String(p.full || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 100);
  const kh = String(p.kh || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!/^\d{6}$/.test(id) || +id < EMP_ID_MIN || +id > EMP_ID_MAX) throw new Error('Employee ID must be 6 digits (' + EMP_ID_MIN + '–' + EMP_ID_MAX + '). / លេខកាតត្រូវមាន ៦ ខ្ទង់។');
  if (!full || !/^[A-Z .'-]+$/.test(full)) throw new Error('Full name in English letters is required. / សូមបញ្ចូលឈ្មោះជាអក្សរឡាតាំង។');
  if (!kh || !KH_ONLY.test(kh)) throw new Error('Full name in Khmer letters is required. / សូមបញ្ចូលឈ្មោះជាអក្សរខ្មែរ។');
  const reqId = String(p.reqId || '').trim();
  let mgr = '';
  umRun_(() => {
    const m = master_(MASTER_ACCESS.concat(TEAM_COLS));
    if (rowById_(m, id) >= 0) throw new Error('DUP: Employee ID ' + id + ' is already in the list. / លេខកាត ' + id + ' មានក្នុងបញ្ជីរួចហើយ។');
    const mi = myRow_(m, user);
    const me = mi >= 0 ? mRow_(m, m.values[mi], mi) : null;
    // A line manager picked from the list keeps the Telegram that goes with them, so OT requests reach the right person.
    const want = String(p.mgr || '').trim();
    const list = want ? teamManagers_(m) : [];
    const pick = list.find(x => x.name === want);
    if (want && !pick && list.length) throw new Error('Choose the line manager from the list. / សូមជ្រើសរើសប្រធានផ្ទាល់ពីបញ្ជី។');
    mgr = pick ? pick.name : want.slice(0, 100) || (me ? me.full : '') || user.name || '';
    const i = mNewRow_(m);
    const tgc = teamTgCol_(m);
    if (pick && pick.tg && tgc >= 0) mPut_(m, i, tgc, pick.tg);
    mPut_(m, i, m.c.id, id);
    if (m.c.full >= 0) mPut_(m, i, m.c.full, full);
    if (m.c.kh >= 0) mPut_(m, i, m.c.kh, kh);
    if (m.c.mgr >= 0 && mgr) mPut_(m, i, m.c.mgr, mgr);
    if (me && m.c.dept >= 0 && me.dept) mPut_(m, i, m.c.dept, me.dept);
    if (me && m.c.fn >= 0 && me.fn) mPut_(m, i, m.c.fn, me.fn);
  });
  if (reqId) {
    const r = recruitTab_();
    const v = r.list.find(x => x.reqId === reqId);
    if (v) {
      r.sh.getRange(v.i + 2, r.col('Status') + 1).setValue('Filled');
      r.sh.getRange(v.i + 2, r.col('Filled By ID') + 1).setNumberFormat('@').setValue(id);
      r.sh.getRange(v.i + 2, r.col('Filled At') + 1).setValue(new Date());
    }
  }
  teamLog_(user, 'New comer', id, full, kh + (mgr ? ' · manager ' + mgr : '') + (reqId ? ' · fills ' + reqId : ''));
  return Object.assign({ id, full, kh, mgr }, teamLists_());
}

/** A vacancy being recruited, in the Recruitment tab. */
function teamVacancy_(p, user) {
  needTeam_(user);
  const title = String(p.title || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const reqId = String(p.reqId || '').replace(/\s+/g, '').trim().toUpperCase().slice(0, 40);
  const wh = String(p.wh || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const join = dateOfYmd_(p.join);
  if (!title) throw new Error('Vacancy title is required. / សូមបញ្ចូលមុខតំណែង។');
  if (!join) throw new Error('Expected join date is required. / សូមបញ្ចូលថ្ងៃរំពឹងចូលធ្វើការ។');
  if (!reqId) throw new Error('Request ID is required. / សូមបញ្ចូលលេខសំណើ។');
  if (!wh) throw new Error('Warehouse is required. / សូមជ្រើសរើសឃ្លាំង។');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const r = recruitTab_();
    if (r.list.some(v => v.reqId.toUpperCase() === reqId)) throw new Error('DUP: Request ID ' + reqId + ' is already in Recruitment. / លេខសំណើនេះមានរួចហើយ។');
    const row = r.header.map(h => ({ 'Request ID': reqId, 'Vacancy Title': title, 'Expected Join Date': join, 'Warehouse': wh, 'Status': 'Open',
      'Added By': user.name || user.email, 'Added At': new Date() })[h] || '');
    r.sh.appendRow(row);
    r.sh.getRange(r.sh.getLastRow(), r.col('Request ID') + 1).setNumberFormat('@').setValue(reqId);
  } finally {
    lock.releaseLock();
  }
  teamLog_(user, 'Vacancy', reqId, title, 'Join ' + ymdOf_(join) + ' · ' + wh);
  return teamLists_();
}

/** My info: anyone signed in updates their own English and Khmer name and employee photo. The ID stays as it is. */
function myInfoSave_(p, user) {
  // Kim (30 Nov 2026): each person may edit My info only once. Admin reopens by deleting the MYINFO_ONCE_ property.
  const onceKey = 'MYINFO_ONCE_' + String(user.email || '').trim().toLowerCase();
  // Shift (Kim, 11 Dec 2026) may be changed any time; the names, ID, phone and photo only once.
  const otherEdit = ['full', 'kh', 'id', 'phone', 'photo'].some(k => p[k] !== undefined);
  if (false && otherEdit && PropertiesService.getScriptProperties().getProperty(onceKey)) throw new Error('ONCE: You have already edited your info. Ask the admin to reopen it. / អ្នកបានកែព័ត៌មានរួចហើយ។ សូមសួរ Admin។');
  const full = p.full === undefined ? undefined : String(p.full || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 100);
  const kh = p.kh === undefined ? undefined : String(p.kh || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (full !== undefined && (!full || !/^[A-Z .'-]+$/.test(full))) throw new Error('Full name in English letters is required. / សូមបញ្ចូលឈ្មោះជាអក្សរឡាតាំង។');
  if (kh !== undefined && (!kh || !KH_ONLY.test(kh))) throw new Error('Full name in Khmer letters is required. / សូមបញ្ចូលឈ្មោះជាអក្សរខ្មែរ។');
  // Staff may fix a wrong ID themselves (Kim, 26 Nov 2026), but never take an ID that is already someone else's.
  const newId = p.id === undefined ? undefined : idText_(String(p.id).replace(/\D/g, ''));
  if (newId !== undefined && (!/^\d{6}$/.test(newId) || +newId < EMP_ID_MIN || +newId > EMP_ID_MAX)) throw new Error('Employee ID must be 6 digits (' + EMP_ID_MIN + '–' + EMP_ID_MAX + '). / លេខកាតត្រូវមាន ៦ ខ្ទង់។');
  const phone = p.phone === undefined ? undefined : String(p.phone).replace(/\D/g, '');
  if (phone && !/^0?\d{8,10}$/.test(phone)) throw new Error('Phone number looks wrong (9 or 10 digits). / លេខទូរស័ព្ទមិនត្រឹមត្រូវ។');
  let blob = null;
  if (p.photo) {
    const mm = /^data:(image\/(jpeg|png));base64,(.+)$/.exec(String(p.photo));
    if (!mm) throw new Error('Photo must be a JPG or PNG. / រូបថតត្រូវជា JPG ឬ PNG។');
    blob = Utilities.newBlob(Utilities.base64Decode(mm[3]), mm[1], 'photo');
    if (blob.getBytes().length > 3e6) throw new Error('The photo is too big. / រូបធំពេក។');
  }
  const shiftNew = p.shift === undefined ? undefined : String(p.shift || '').trim();
  if (shiftNew && !teamShifts_().some(x => x.name === shiftNew)) throw new Error('This shift is not in the Working Shift list. / វេនការងារនេះមិនមានក្នុងបញ្ជីទេ។');
  const whNew = p.wh === undefined ? undefined : ibWhList_(Array.isArray(p.wh) ? p.wh.join(',') : p.wh);   // WH Group ticks (Kim, 12 Dec 2026); changeable any time
  const changes = [];
  let id = '', name = '';
  umRun_(() => {
    const m = master_(MASTER_ACCESS.concat(TEAM_COLS, ['Phone']));
    const i = myRow_(m, user);
    if (i < 0) throw new Error('NOTFOUND: Your Gmail is not linked to an Employee ID yet. Ask the admin. / Gmail របស់អ្នកមិនទាន់ភ្ជាប់នឹងលេខកាតទេ។');
    const e = mRow_(m, m.values[i], i);
    id = e.id; name = full || e.full;
    if (newId !== undefined && newId !== e.id) {
      const j = rowById_(m, newId);
      if (j >= 0 && j !== i) throw new Error('DUP: Employee ID ' + newId + ' already belongs to ' + (mRow_(m, m.values[j], j).full || 'someone else') + '. Please tell your supervisor or the admin. / លេខកាតនេះជារបស់អ្នកផ្សេង។');
      mPut_(m, i, m.c.id, newId); changes.push('Employee ID: ' + (e.id || '–') + ' → ' + newId); id = newId;
    }
    if (phone !== undefined && phone !== e.phone && m.col('Phone') >= 0) {
      m.sh.getRange(i + 2, m.col('Phone') + 1).setNumberFormat('@').setValue(phone);   // text, so the leading 0 stays
      changes.push('Phone: ' + (e.phone || '–') + ' → ' + (phone || '–'));
    }
    if (full !== undefined && full !== e.full && m.c.full >= 0) { mPut_(m, i, m.c.full, full); changes.push('English name: ' + (e.full || '–') + ' → ' + full); }
    if (kh !== undefined && kh !== e.kh && m.c.kh >= 0) { mPut_(m, i, m.c.kh, kh); changes.push('Khmer name: ' + (e.kh || '–') + ' → ' + kh); }
    if (shiftNew !== undefined && shiftNew !== e.shift && m.col('Shift') >= 0) {
      m.sh.getRange(i + 2, m.col('Shift') + 1).setValue(shiftNew);
      changes.push('Shift: ' + (e.shift || '–') + ' → ' + (shiftNew || '–'));
    }
    if (whNew !== undefined && whNew.join(', ') !== e.ibWh.join(', ') && m.col('WH Group') >= 0) {
      const okWh = IB_WAREHOUSES.concat(rowsOf_(m).reduce((a, r) => a.concat(r.ibWh), []), ['All']);
      if (whNew.some(x => okWh.indexOf(x) < 0)) throw new Error('Unknown WH Group. / មិនស្គាល់ក្រុមឃ្លាំងនេះ។');
      mPut_(m, i, 'WH Group', whNew.indexOf('All') >= 0 ? 'All' : whNew.join(', '));
      if (m.col('Inbound Warehouse') >= 0 && String(m.values[i][m.col('Inbound Warehouse')] || '').trim()) mPut_(m, i, 'Inbound Warehouse', '');
      changes.push('WH Group: ' + (e.ibWh.join(', ') || '–') + ' → ' + (whNew.join(', ') || '–'));
    }
    if (blob) {
      const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
      blob.setName((e.id || user.email) + ' ' + stamp + (blob.getContentType() === 'image/png' ? '.png' : '.jpg'));
      const url = 'https://drive.google.com/file/d/' + empPhotoFolder_().createFile(blob).getId() + '/view';
      mPut_(m, i, 'Employee Photo', url);
      changes.push('New photo');
    }
  });
  if (changes.length) { teamLog_(user, 'My info', id, name, changes.join('; ')); if (otherEdit) PropertiesService.getScriptProperties().setProperty(onceKey, new Date().toISOString()); }
  if (changes.length || p.confirm) PropertiesService.getScriptProperties().setProperty(profileKey_(user), new Date().toISOString());   // the forced update is done
  return { saved: changes.length, full: full, kh: kh };
}

/** Run by the user sync trigger: people whose last working day has passed are switched off in every app. */
function teamAutoOff_() {
  const m = master_();
  const lwd = m.col('Last Working Day'), act = m.col('Active');
  if (lwd < 0 || act < 0) return 0;
  const today = dateOfYmd_(ymdOf_(new Date())).getTime();
  let n = 0;
  m.values.forEach((r, i) => {
    const d = r[lwd] instanceof Date ? r[lwd] : dateOfYmd_(ymdCell_(r[lwd]));
    if (!d || d.getTime() >= today) return;
    if (!(r[act] === true || isYes_(r[act]))) return;
    mPut_(m, i, 'Active', 'No');
    if (m.col('Off At') >= 0 && !r[m.col('Off At')]) mPut_(m, i, 'Off At', new Date());
    n++;
  });
  if (n) SpreadsheetApp.flush();
  return n;
}

// ---- OT admin menus: Dashboard, Report, Setting (Kim, 27 Nov 2026) ----
// Admins only. Reads and writes the OT app's own sheet (SSK_OT_DATA) and the master Working Shift tab. Rows are never
// deleted; every change is written to "OT Log" (events ADMIN_FIX and SETTING). OT.gs keeps department and shift lists
// for 2 minutes, so a change shows on the request form within 2 minutes.
const OTA_FIELDS = {
  date: ['date', 'otdate'], id: ['idno', 'employeeid', 'id'], name: ['name', 'employeename'], kh: ['khmername'],
  from: ['from', 'start', 'starttime'], to: ['to', 'end', 'endtime'], hours: ['othr', 'othours', 'hours'],
  reason: ['reasonofot', 'reason', 'otreason'], record: ['datetimerecord', 'submitted'], reqId: ['requestid'],
  status: ['status'], approver: ['approver'], reviewed: ['reviewedby'], decided: ['decisiontime'],
  rejectReason: ['rejectionreason'], note: ['note'], dept: ['department'], shift: ['shift'], delay: ['recorddelayh'],
  scalePlate: ['truckfromlastscaleinonotdate'], scaleTime: ['timefromlastscaleinonotdate'], scaleCmp: ['comparewithotendtime'],
  ticket: ['scaleticketno', 'ticketno', 'scaleticket'], fp: ['fingerprintcheckout', 'fingerprintcheckouttime', 'fingerprintout'],
};
const OTA_RULES = {
  DATE_TIME_MODE: 'Auto = date is today, Start = end of the shift picked, End = time sent. Manual = staff type them.',
  MAX_HOURS_PER_REQUEST: 'Largest OT hours one request may have. Blank = no limit.',
  MAX_DAYS_IN_PAST: 'How many days back an OT date may be (today counts as 0). Blank = 7.',
  MAX_DAYS_IN_FUTURE: 'How many days ahead an OT date may be. Blank = no limit.',
  ALLOW_OVERNIGHT: 'Yes = End time earlier than Start means the next morning.',
  SITE_LATLONG: 'Site GPS as "lat, long". Several sites: separate with ; . Blank = no location check.',
  SITE_RADIUS_M: 'How close to the site (metres) the phone must be when SITE_LATLONG is set.',
  REMIND_AFTER_H: 'Remind the line manager on Telegram once when a request is still Pending after this many hours. Blank = off.',
  UNPLANNED_OT: 'Staff who are not in the supervisor\'s OT plan for that date: Allow = request as usual, Tag = request is marked Unplanned, Block = cannot request.',
  PLAN_TOL_MIN: 'Minutes of difference between plan and actual OT that still count as a match. Blank = 15.',
  WORKING_DAYS: 'Working days of the week, e.g. Mon,Tue,Wed,Thu,Fri (or Mon-Fri). Other days count as weekend rate (2X). Blank = Mon-Sat.',
};
const OTA_DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Mon-Fri" or "Mon,Tue,Sat" to day numbers (0 = Sunday). Blank = Mon-Sat. */
function otaDays_(txt) {
  const raw = String(txt || '').trim();
  if (!raw) return [1, 2, 3, 4, 5, 6];
  const idx = w => OTA_DAYN.findIndex(d => d.toLowerCase() === String(w).trim().slice(0, 3).toLowerCase());
  const out = {};
  raw.split(/[,;\s]+/).filter(Boolean).forEach(tok => {
    const m = tok.split(/[-–]/);
    if (m.length === 2 && idx(m[0]) >= 0 && idx(m[1]) >= 0) { for (let i = idx(m[0]); ; i = (i + 1) % 7) { out[i] = 1; if (i === idx(m[1])) break; } }
    else if (idx(tok) >= 0) out[idx(tok)] = 1;
  });
  return Object.keys(out).map(Number).sort((a, b) => a - b);
}
/** From day to day ("Monday" to "Saturday", wraps over Sunday) as day numbers (0 = Sunday). null when not given. */
function otaDayRange_(from, to) {
  const idx = w => OTA_DAYN.findIndex(d => d.toLowerCase() === String(w || '').trim().slice(0, 3).toLowerCase());
  const a = idx(from), b = idx(to);
  if (a < 0 || b < 0) return null;
  const out = [];
  for (let i = a; ; i = (i + 1) % 7) { out.push(i); if (i === b) break; }
  return out;
}
/** Working days of each shift from the master Working Shift tab (Working Day From / Working Day To), by shift name. */
function otaShiftDays_() {
  const out = {};
  const ws = mdTab_('Working Shift');
  if (!ws || ws.getLastRow() < 2) return out;
  const v = ws.getDataRange().getDisplayValues(), h = v[0].map(otaKey_);
  const c = (...n) => h.findIndex(k => n.indexOf(k) >= 0);
  const cn = c('shiftid', 'shift', 'shiftname', 'name'), cf = c('workingdayfrom', 'workdayfrom'), ct = c('workingdayto', 'workdayto');
  if (cn < 0 || cf < 0 || ct < 0) return out;
  for (let r = 1; r < v.length; r++) {
    const d = otaDayRange_(v[r][cf], v[r][ct]);
    if (d && String(v[r][cn]).trim()) out[otmName_(v[r][cn])] = d;
  }
  return out;
}
function otaWorkDays_(ss) {
  const sh = ss.getSheetByName('OT App Settings');
  if (sh && sh.getLastRow() > 1) {
    const v = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues();
    for (let i = 0; i < v.length; i++) if (String(v[i][0]).trim() === 'WORKING_DAYS') { const d = otaDays_(v[i][1]); return d.length ? d : [1, 2, 3, 4, 5, 6]; }
  }
  return [1, 2, 3, 4, 5, 6];
}
const otaKey_ = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9º]/g, '');
function otSS_() { return SpreadsheetApp.openById(getSetting_('OT_SHEET_ID') || OT_SHEET_DEFAULT); }
function otaMap_(head, fields) {
  const keys = head.map(otaKey_), map = {};
  Object.keys(fields).forEach(f => { for (const a of fields[f]) { const i = keys.indexOf(a); if (i >= 0) { map[f] = i; return; } } });
  return map;
}
function otaTab_(ss, name) { const sh = ss.getSheetByName(name); if (!sh) throw new Error('The "' + name + '" tab is missing in the OT sheet.'); return sh; }
function otaLog_(ss, reqId, event, user, detail) {
  try {
    let sh = ss.getSheetByName('OT Log');
    if (!sh) { sh = ss.insertSheet('OT Log'); sh.getRange(1, 1, 1, 6).setValues([['Time', 'Request ID', 'Event', 'By', 'Detail', 'Key']]).setFontWeight('bold'); sh.setFrozenRows(1); }
    sh.appendRow([new Date(), reqId || '', event, user.name || user.email, String(detail || '').slice(0, 1000), '']);
  } catch (e) { console.error('OT log failed: ' + e); }
}
const otaYmd_ = d => d instanceof Date && !isNaN(d) ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd') : '';

/** Every OT request (compact rows), plus the public holidays and OT rates the payroll split needs. */
/** Admin, or Role = supervisor: may read the OT Dashboard and Report (not Setting, not fixes). Kim, 9 Dec 2026. */
/** Admin or HR (Department Human Resources / HR): all people. Everyone else who can open the report sees their own team only. */
function otSeeAll_(user) { return isAdmin_(user) || user.job === 'ot checker' || /^(hr|human resources?)\b/i.test(String(user.dept || '').trim()); }
/** OT check & print-out: admins and Role = OT Checker (Kim, 24 Dec 2026). */
function needOtCheck_(user) { if (!isAdmin_(user) && user.job !== 'ot checker') throw new Error('NOACCESS: Admins and OT Checker only. / សម្រាប់តែ Admin និង OT Checker ប៉ុណ្ណោះ។'); }
function needOtView_(user) {
  if (!otSeeAll_(user) && user.job !== 'supervisor') throw new Error('NOACCESS: Admins, HR and Supervisors only. / សម្រាប់តែ Admin និង Supervisor ប៉ុណ្ណោះ។');
}

/**
 * Last Delivery step per plate and day (Kim, 17 Dec 2026): for the OT report. Reads the newest rows of the Delivery
 * workbook's Time Log and returns {"PLATE|yyyy-mm-dd": [step name, time ms]}, the newest step of that plate on that day
 * (Bangkok date). Only the last 45 days. Script property DELIVERY_SHEET_ID wins over the default.
 */
const DLV_SHEET_DEFAULT = '1vHhgWrdMLKkmo3qhlITTX2jOmWwgSDz0IjEguQ7cZ44';   // SSK-DELIVERY-DATA
const DLV_STEPS_ = [['ចាប់ផ្តើមទំលាក់', 'Start unloading'], ['ទំលាក់ទំនិញរួចរាល់', 'Finish unloading'], ['បានប្រគល់ទំនិញ', 'Delivered'],
  ['មកដល់ទីតាំងទំលាក់', 'At customer'], ['លុបចោល', 'Canceled'], ['បរាជ័យ', 'Failed'], ['ចេញពីកន្លែងថ្លឹង', 'Gate Out'],
  ['ឡើងទំនិញ រួចរាល់', 'Loading done'], ['ចាប់ផ្តើម ឡើងទំនិញ', 'Start loading'], ['ដល់ឃ្លាំង', 'At warehouse'], ['ដល់់ឃ្លាំង', 'At warehouse'],
  ['ចូលថ្លឹង', 'Gate In']];
function otaDlvSteps_() {
  const out = {};
  try {
    const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('DELIVERY_SHEET_ID') || DLV_SHEET_DEFAULT);
    const sh = ss.getSheetByName('Time Log'), last = sh.getLastRow();
    if (last < 2) return out;
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const cp = head.indexOf('ផ្លាកលេខឡាន'), ce = head.indexOf('ស្ថានភាពដឹកជញ្ជូន'), ct = head.indexOf('Date & Time of Record');
    if (cp < 0 || ce < 0 || ct < 0) return out;
    const n = Math.min(last - 1, 9000), first = last - n + 1;
    const pl = sh.getRange(first, cp + 1, n, 1).getValues(), ev = sh.getRange(first, ce + 1, n, 1).getValues(), tm = sh.getRange(first, ct + 1, n, 1).getValues();
    const since = Date.now() - 45 * 86400000;
    for (let i = 0; i < n; i++) {
      const d = tm[i][0];
      if (!(d instanceof Date) || d.getTime() < since) continue;
      const plate = String(pl[i][0] || '').toUpperCase().replace(/\s+/g, '');
      if (!plate) continue;
      const e = String(ev[i][0] || '');
      const hit = DLV_STEPS_.filter(x => e.indexOf(x[0]) >= 0)[0];
      if (!hit) continue;
      const key = plate + '|' + Utilities.formatDate(d, 'Asia/Phnom_Penh', 'yyyy-MM-dd'), ms = d.getTime();
      if (!out[key] || ms >= out[key][1]) out[key] = [hit[1], ms];
    }
  } catch (err) { console.warn('OT admin: Delivery steps not read: ' + err); }
  return out;
}

function otAdmin_(p, user) {
  needOtView_(user);
  const ss = otSS_();
  const sh = otaTab_(ss, 'OT Data');
  const rng = sh.getDataRange(), v = rng.getValues(), d = rng.getDisplayValues();
  const m = otaMap_(v[0] || [], OTA_FIELDS);
  const ms = x => x instanceof Date && !isNaN(x) ? x.getTime() : 0;
  // Function and Section come from the Employee List (Kim, 9 Dec 2026): looked up by Employee ID for the report filters.
  const emp = {};
  try { rowsOf_(master_()).forEach(e => { if (e.id) emp[String(e.id).trim()] = e; }); } catch (err) { console.warn('OT admin: Employee List not read: ' + err); }
  const rows = [];
  for (let r = 1; r < v.length; r++) {
    const g = f => m[f] == null ? '' : v[r][m[f]], gd = f => m[f] == null ? '' : d[r][m[f]];
    const date = otaYmd_(g('date')), id = otId_(g('id'));
    if (!date && !id) continue;
    const who = emp[String(id).trim()] || {};
    rows.push([r + 1, date, id, String(g('name') || '').trim(), String(g('kh') || '').trim(), gd('from'), gd('to'), +g('hours') || 0,
      String(g('reason') || '').trim(), String(g('status') || '').trim(), String(g('approver') || g('reviewed') || '').trim(), ms(g('decided')), ms(g('record')),
      String(g('reqId') || ''), String(g('dept') || '').trim(), String(g('shift') || '').trim(), String(g('rejectReason') || '').trim(),
      String(who.fn || '').trim(), String(who.section || '').trim(), m.delay == null ? '' : g('delay'),
      gd('fp'), gd('scaleTime'), String(g('scalePlate') || '').trim() || (gd('scaleTime') ? ((String(g('note') || '').match(/Truck ([^\s·(]+)/) || [])[1] || '') : ''), String(g('ticket') || '').trim(), String(g('scaleCmp') || '').trim()]);
  }
  // Admin and HR see everyone; a supervisor sees only the people under them (Kim, 10 Dec 2026).
  let out = rows;
  if (!otSeeAll_(user)) {
    const emps = otmEmployees_(), w = otmWho_({}, user, emps), ids = {};
    w.team.forEach(e => { ids[String(e.id).trim()] = true; });
    out = rows.filter(r => ids[String(r[2]).trim()]);
  }
  const dlv = otaDlvSteps_();
  out.forEach(r => { const k = String(r[22] || '').toUpperCase().replace(/\s+/g, '') + '|' + r[1], h = dlv[k]; r.push(h ? h[0] : '', h ? h[1] : 0); });
  const set = otaSettingTab_(ss);
  return {
    cols: ['row', 'date', 'id', 'name', 'kh', 'from', 'to', 'hours', 'reason', 'status', 'approver', 'decided', 'record', 'reqId', 'dept', 'shift', 'rejectReason', 'fn', 'section', 'delay', 'fp', 'scaleTime', 'scalePlate', 'ticket', 'scaleCmp', 'step', 'stepTime'],
    rows: out, holidays: otaHolidays_(set).list.map(h => ({ date: h.date, en: h.en })), rates: otaRates_(set), now: Date.now(), cycles: (function () { try { return otmCycles_(ss); } catch (e) { return []; } })(), workDays: otaWorkDays_(ss), shiftDays: otaShiftDays_(),
  };
}

/** Holiday calendar (Kim, 12 Dec 2026): the public holidays plus the signed-in person's own OT requests, for the Calendar tile. */
function calMy_(p, user) {
  const ss = otSS_();
  const hol = otaHolidays_(otaSettingTab_(ss)).list.filter(h => h.date).map(h => ({ date: h.date, en: h.en, kh: h.kh }));
  let id = '';
  try { const m = master_(), i = myRow_(m, user); if (i >= 0) id = otId_(mRow_(m, m.values[i], i).id); } catch (e) { /* no Employee ID: holidays only */ }
  const mine = [];
  if (id) {
    const sh = otaTab_(ss, 'OT Data'), rng = sh.getDataRange(), v = rng.getValues(), d = rng.getDisplayValues();
    const m = otaMap_(v[0] || [], OTA_FIELDS);
    for (let r = 1; r < v.length; r++) {
      if (m.id == null || otId_(v[r][m.id]) !== id) continue;
      const date = otaYmd_(m.date == null ? '' : v[r][m.date]);
      if (!date) continue;
      const g = f => m[f] == null ? '' : d[r][m[f]];
      mine.push({ date, from: g('from'), to: g('to'), hours: +v[r][m.hours] || 0, reason: String(g('reason') || '').trim(), status: String(g('status') || 'Pending').trim() || 'Pending', reqId: String(g('reqId') || ''), rejectReason: String(g('rejectReason') || '').trim() });
    }
  }
  return { holidays: hol, mine, id };
}

/** Admin fix of one request: status and/or hours, with a reason. The old values go in Note and in OT Log. */
function otFix_(p, user) {
  otmBust_();
  needAdmin_(user);
  const why = String(p.why || '').trim();
  if (why.length < 3) throw new Error('Please type the reason for the change. / សូមសរសេរមូលហេតុនៃការកែ។');
  const ok = ['Pending', 'Approved', 'Rejected', 'Requires Follow-up'];
  if (p.status && ok.indexOf(p.status) < 0) throw new Error('Unknown status.');
  const hours = p.hours === '' || p.hours == null ? null : +p.hours;
  if (hours != null && (isNaN(hours) || hours <= 0 || hours > 24)) throw new Error('Hours must be between 0 and 24. / ម៉ោងត្រូវនៅចន្លោះ 0 ដល់ 24។');
  const ss = otSS_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = otaTab_(ss, 'OT Data');
    const w = sh.getLastColumn();
    const m = otaMap_(sh.getRange(1, 1, 1, w).getValues()[0], OTA_FIELDS);
    const row = +p.row;
    if (!(row >= 2 && row <= sh.getLastRow())) throw new Error('Request not found. Please refresh. / រកមិនឃើញសំណើ។');
    const v = sh.getRange(row, 1, 1, w).getValues()[0];
    // The row must still be the same request the admin looked at (rows may have moved since).
    if (String(v[m.reqId] || '') !== String(p.reqId || '') || otId_(v[m.id]) !== otId_(p.id)) throw new Error('This request changed in the sheet. Please refresh. / សំណើបានផ្លាស់ប្តូរ សូម Refresh។');
    const before = [], after = [];
    if (p.status && m.status != null && String(v[m.status] || '') !== p.status) {
      before.push('Status ' + (v[m.status] || 'Recorded')); after.push('Status ' + p.status);
      sh.getRange(row, m.status + 1).setValue(p.status);
      if ((p.status === 'Approved' || p.status === 'Rejected')) {
        if (m.reviewed != null) sh.getRange(row, m.reviewed + 1).setValue('Admin: ' + (user.name || user.email));
        if (m.decided != null) sh.getRange(row, m.decided + 1).setValue(new Date()).setNumberFormat('d-mmm-yy h:mm am/pm');
      }
    }
    if (hours != null && m.hours != null && +v[m.hours] !== hours) {
      before.push('OT hr ' + v[m.hours]); after.push('OT hr ' + hours);
      sh.getRange(row, m.hours + 1).setValue(hours);
    }
    if (!after.length) throw new Error('Nothing changed. / មិនមានអ្វីផ្លាស់ប្តូរ។');
    const line = 'Admin fix ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'd-MMM-yy') + ' by ' + (user.name || user.email) + ': ' + before.join(', ') + ' → ' + after.join(', ') + ' (' + why + ')';
    if (m.note != null) { const old = String(v[m.note] || ''); sh.getRange(row, m.note + 1).setValue((old ? old + ' | ' : '') + line); }
    otaLog_(ss, v[m.reqId] || '', 'ADMIN_FIX', user, line);
    return { ok: true, line };
  } finally { lock.releaseLock(); }
}

// ---- Setting tab (holidays K–N, OT rates P–Q); columns are found by header, nothing else on the tab is touched ----
function otaSettingTab_(ss) {
  const sh = ss.getSheetByName('Setting');
  if (!sh) return { sh: null, v: [], head: [] };
  const v = sh.getDataRange().getValues();
  return { sh, v, head: (v[0] || []).map(otaKey_) };
}
function otaHolidays_(set) {
  const out = { list: [], c: null };
  const hc = set.head.indexOf('publicholiday');
  if (hc < 0) return out;
  let dc = -1;
  for (let c = hc - 1; c >= 0; c--) if (set.head[c] === 'date') { dc = c; break; }
  if (dc < 0) return out;
  const nc = dc > 0 && /^(no|nº|n)$/.test(set.head[dc - 1]) ? dc - 1 : -1;
  let kc = set.head.findIndex((h, i) => i > hc && i <= hc + 2 && h.indexOf('khmer') >= 0);
  if (kc < 0 && !set.head[hc + 1]) kc = hc + 1;
  out.c = { no: nc, date: dc, en: hc, kh: kc };
  let last = 1;
  for (let r = 1; r < set.v.length; r++) {
    const dt = set.v[r][dc], en = String(set.v[r][hc] || '').trim(), kh = kc >= 0 ? String(set.v[r][kc] || '').trim() : '';
    if (!(dt instanceof Date) && !en && !kh) continue;
    last = r + 1;
    out.list.push({ row: r + 1, date: otaYmd_(dt), en, kh });
  }
  out.last = last;
  return out;
}
function otaRates_(set) {
  const tc = set.head.indexOf('ottype'), rc = set.head.findIndex((h, i) => i > tc && h.indexOf('rate') === 0);
  if (tc < 0 || rc < 0) return [];
  const out = [];
  for (let r = 1; r < set.v.length; r++) {
    const ty = String(set.v[r][tc] || '').trim();
    if (ty) out.push({ type: ty, rate: String(set.v[r][rc] || '').trim() });
  }
  return out;
}

/** Everything the Setting screen shows: rules, reasons, departments, approvers, holidays, shifts and the change history. */
function otSettings_(p, user) {
  needAdmin_(user);
  const ss = otSS_();
  // Rules
  const rules = {};
  Object.keys(OTA_RULES).forEach(k => { rules[k] = ''; });
  const rs = ss.getSheetByName('OT App Settings');
  if (rs && rs.getLastRow() > 1) rs.getRange(2, 1, rs.getLastRow() - 1, 2).getDisplayValues().forEach(r => { const k = String(r[0]).trim(); if (k in rules) rules[k] = String(r[1]).trim(); });
  // Reasons
  const rn = ss.getSheetByName('OT Reason');
  const reasons = rn && rn.getLastRow() > 1 ? rn.getRange(2, 1, rn.getLastRow() - 1, 1).getDisplayValues().map(r => String(r[0]).trim()).filter(Boolean) : [];
  // Departments
  const depts = [];
  const ds = ss.getSheetByName('OT Departments');
  if (ds && ds.getLastRow() > 1) {
    const v = ds.getDataRange().getDisplayValues(), h = v[0].map(otaKey_);
    const c = n => h.indexOf(n);
    for (let r = 1; r < v.length; r++) {
      const name = String(v[r][c('department')] || '').trim();
      if (!name) continue;
      depts.push({ row: r + 1, name, fn: c('function') >= 0 ? v[r][c('function')] : '', id: v[r][c('departmentid')] || '',
        print: c('printqr') >= 0 ? v[r][c('printqr')] : '', active: !(c('active') >= 0 && /^(no|n|false|0)$/i.test(String(v[r][c('active')]).trim())) });
    }
  }
  // Approvers: every line manager in the employee list, and whether their Telegram is linked in "OT Approvers"
  const linked = [];
  const as = ss.getSheetByName('OT Approvers');
  if (as && as.getLastRow() > 1) as.getRange(2, 1, as.getLastRow() - 1, 6).getValues().forEach(r => {
    if (String(r[2] || '').trim() && !/^(no|n|false|0)$/i.test(String(r[5] || 'Yes'))) linked.push({ user: String(r[0] || '').replace(/^@/, '').toLowerCase(), name: String(r[1] || '').trim().toLowerCase(), tgName: String(r[3] || ''), at: r[4] instanceof Date ? r[4].getTime() : 0 });
  });
  const approvers = [];
  try {
    const o = otEmpSheet_(), seen = {};
    for (let r = 1; r < o.values.length; r++) {
      const mgr = o.c.otAppr >= 0 ? String(o.values[r][o.c.otAppr] || '').trim() : String(o.values[r][o.c.mgr] || '').trim(), tg =   /* only the OT Approver column when it exists (Kim, 12 Dec 2026) */  o.c.tg >= 0 ? String(o.values[r][o.c.tg] || '').trim() : '';
      if (!mgr || isVacancy_(mgr)) continue;
      const k = mgr.toLowerCase();
      if (seen[k]) { seen[k].staff++; continue; }
      const u = tg.replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '').toLowerCase();
      const hit = linked.find(a => (u && a.user === u) || a.name === k);
      seen[k] = { name: mgr, tg, staff: 1, linked: !!hit, tgName: hit ? hit.tgName : '', at: hit ? hit.at : 0 };
      approvers.push(seen[k]);
    }
  } catch (e) { /* employee list unreadable: show none */ }
  approvers.sort((a, b) => (a.linked - b.linked) || a.name.localeCompare(b.name));
  // Holidays and shifts
  const set = otaSettingTab_(ss);
  const holidays = otaHolidays_(set).list.filter(h => h.date || h.en);
  const shifts = [];
  const ws = mdTab_('Working Shift') || ss.getSheetByName('Working Shift');
  if (ws && ws.getLastRow() > 1) {
    const v = ws.getDataRange().getDisplayValues(), h = v[0].map(otaKey_);
    const c = (...n) => h.findIndex(k => n.indexOf(k) >= 0);
    const cn = c('shiftid', 'shift', 'shiftname', 'name'), cf = c('fromtime', 'from', 'start'), ct = c('totime', 'to', 'end'), cb = c('break'), wf = c('workingdayfrom', 'workdayfrom'), wt = c('workingdayto', 'workdayto');
    for (let r = 1; r < v.length; r++) if (String(v[r][cn] || '').trim()) shifts.push({ row: r + 1, name: v[r][cn], from: cf >= 0 ? v[r][cf] : '', to: ct >= 0 ? v[r][ct] : '', brk: cb >= 0 ? v[r][cb] : '', wdFrom: wf >= 0 ? v[r][wf] : '', wdTo: wt >= 0 ? v[r][wt] : '' });
  }
  // History: the last admin changes
  const log = [];
  const ls = ss.getSheetByName('OT Log');
  if (ls && ls.getLastRow() > 1) {
    const n = Math.min(400, ls.getLastRow() - 1);
    ls.getRange(ls.getLastRow() - n + 1, 1, n, 5).getValues().reverse().some(r => {
      if (/^(SETTING|ADMIN_FIX)$/.test(String(r[2]))) log.push({ time: r[0] instanceof Date ? r[0].getTime() : 0, reqId: String(r[1] || ''), event: String(r[2]), by: String(r[3] || ''), detail: String(r[4] || '') });
      return log.length >= 40;
    });
  }
  return { rules, help: OTA_RULES, reasons, depts, approvers, holidays, shifts, log, formUrl: 'https://isteel-app.pages.dev/overtime/' };
}

/** One change from the Setting screen. kind: rules | reason | dept | holiday | holidays | shift. */
function otSettingsSave_(p, user) {
  needAdmin_(user);
  const ss = otSS_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let detail = '';
  try {
    const kind = String(p.kind || '');
    if (kind === 'rules') detail = otaSaveRules_(ss, p.values || {});
    else if (kind === 'reason') detail = otaSaveReason_(ss, p);
    else if (kind === 'dept') detail = otaSaveDept_(ss, p);
    else if (kind === 'holiday' || kind === 'holidays') detail = otaSaveHolidays_(ss, kind === 'holiday' ? [p] : (p.rows || []), kind === 'holidays');
    else if (kind === 'shift') detail = otaSaveShift_(ss, p);
    else throw new Error('Unknown setting.');
    if (detail) otaLog_(ss, '', 'SETTING', user, detail);
  } finally { lock.releaseLock(); }
  const out = otSettings_(p, user);
  out.saved = detail;
  return out;
}

function otaSaveRules_(ss, values) {
  let sh = ss.getSheetByName('OT App Settings');
  if (!sh) { sh = ss.insertSheet('OT App Settings'); sh.getRange(1, 1, 1, 3).setValues([['Setting', 'Value', 'What it does']]).setFontWeight('bold'); sh.setFrozenRows(1); }
  const last = Math.max(1, sh.getLastRow());
  const keys = sh.getRange(1, 1, last, 2).getDisplayValues();
  const changed = [];
  Object.keys(values).forEach(k => {
    if (!(k in OTA_RULES)) return;
    let val = String(values[k] == null ? '' : values[k]).trim();
    if (k === 'DATE_TIME_MODE') val = /^manual/i.test(val) ? 'Manual' : 'Auto';
    else if (k === 'UNPLANNED_OT') val = /^block/i.test(val) ? 'Block' : /^tag/i.test(val) ? 'Tag' : 'Allow';
    else if (k === 'ALLOW_OVERNIGHT') val = /^(no|n|false|0)$/i.test(val) ? 'No' : 'Yes';
    else if (k === 'WORKING_DAYS') { const w = otaDays_(val); if (val && !w.length) throw new Error('Working days must look like Mon-Fri. / ថ្ងៃធ្វើការត្រូវតែដូចជា Mon-Fri។'); val = w.map(n => OTA_DAYN[n]).join(','); }
    else if (k === 'SITE_LATLONG') { if (val && !val.split(/[;\n]+/).every(x => /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(x))) throw new Error('Site GPS must look like 11.5564, 104.9282 (several sites: separate with ;).'); }
    else if (val !== '' && (isNaN(+val) || +val < 0)) throw new Error(k + ' must be a number. / ត្រូវតែជាលេខ។');
    const i = keys.findIndex(r => String(r[0]).trim() === k);
    if (i >= 0) {
      if (String(keys[i][1]).trim() === val) return;
      sh.getRange(i + 1, 2).setNumberFormat('@').setValue(val);
      changed.push(k + ': ' + (keys[i][1] || '(blank)') + ' → ' + (val || '(blank)'));
    } else {
      sh.appendRow([k, val, OTA_RULES[k]]);
      keys.push([k, val]);
      changed.push(k + ': → ' + (val || '(blank)'));
    }
  });
  return changed.length ? 'Rules: ' + changed.join('; ') : '';
}

function otaSaveReason_(ss, p) {
  const sh = otaTab_(ss, 'OT Reason');
  const last = sh.getLastRow();
  const list = last > 1 ? sh.getRange(2, 1, last - 1, 1).getDisplayValues().map(r => String(r[0]).trim()).filter(Boolean) : [];
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const key = s => clean(s).replace(/[.…\s]+$/, '').toLowerCase();
  const from = clean(p.from), to = clean(p.to);
  let next = list.slice(), detail;
  if (p.op === 'add') {
    if (to.length < 3) throw new Error('Reason is too short. / មូលហេតុខ្លីពេក។');
    if (list.some(x => key(x) === key(to))) throw new Error('This reason is already in the list. / មានរួចហើយ។');
    next.push(to); detail = 'Reason added: ' + to;
  } else if (p.op === 'rename') {
    const i = list.indexOf(from);
    if (i < 0) throw new Error('Reason not found. Please refresh.');
    if (to.length < 3) throw new Error('Reason is too short. / មូលហេតុខ្លីពេក។');
    next[i] = to; detail = 'Reason renamed: ' + from + ' → ' + to;
  } else if (p.op === 'remove') {
    if (list.indexOf(from) < 0) throw new Error('Reason not found. Please refresh.');
    next = list.filter(x => x !== from); detail = 'Reason removed: ' + from;
  } else throw new Error('Unknown action.');
  next.sort((a, b) => a.localeCompare(b));
  // Column A only, from row 2: the reasons are rewritten in A–Z order and a freed bottom cell is cleared.
  const n = Math.max(list.length, next.length);
  if (n) {
    if (sh.getMaxRows() < n + 1) sh.insertRowsAfter(sh.getMaxRows(), n + 1 - sh.getMaxRows());
    sh.getRange(2, 1, n, 1).setValues(Array.from({ length: n }, (_, i) => [next[i] || '']));
  }
  return detail;
}

function otaSaveDept_(ss, p) {
  const sh = otaTab_(ss, 'OT Departments');
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(otaKey_);
  const col = n => { let i = head.indexOf(otaKey_(n)); if (i < 0) { i = head.length; head.push(otaKey_(n)); sh.getRange(1, i + 1).setValue(n).setFontWeight('bold'); } return i + 1; };
  const formUrl = 'https://isteel-app.pages.dev/overtime/';
  if (p.op === 'add') {
    const name = String(p.name || '').replace(/\s+/g, ' ').trim();
    if (name.length < 2) throw new Error('Type the department name. / សូមវាយឈ្មោះផ្នែក។');
    const v = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues() : [];
    const cn = col('Department') - 1, ci = col('Department ID') - 1;
    if (v.some(r => String(r[cn]).trim().toLowerCase() === name.toLowerCase())) throw new Error('This department is already in the list. / មានរួចហើយ។');
    const used = {}; v.forEach(r => { used[String(r[ci]).trim().toUpperCase()] = 1; });
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let id;
    do { id = 'D-'; for (let k = 0; k < 6; k++) id += abc[Math.floor(Math.random() * abc.length)]; } while (used[id]);
    const row = sh.getLastRow() + 1;
    if (sh.getMaxRows() < row) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
    const link = formUrl + '?d=' + id;
    sh.getRange(row, col('Department')).setValue(name);
    if (p.fn && head.indexOf('function') >= 0) sh.getRange(row, col('Function')).setValue(String(p.fn).trim());
    sh.getRange(row, col('Department ID')).setValue(id);
    sh.getRange(row, col('QR Link')).setValue(link);
    sh.getRange(row, col('Print QR')).setValue(formUrl + 'qr.html?d=' + id + '&n=' + encodeURIComponent((p.fn && head.indexOf('function') >= 0 ? String(p.fn).trim() : '') || name));
    sh.getRange(row, col('QR Code')).setFormula('=IMAGE("https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=' + encodeURIComponent(link) + '")');
    if (head.indexOf('active') >= 0) sh.getRange(row, col('Active')).setValue('Yes');
    sh.setRowHeight(row, 130);
    return 'Department added: ' + name + ' (' + id + ')';
  }
  if (p.op === 'active') {
    const row = +p.row;
    if (!(row >= 2 && row <= sh.getLastRow())) throw new Error('Department not found. Please refresh.');
    const name = String(sh.getRange(row, col('Department')).getDisplayValue()).trim();
    if (name !== String(p.name || '').trim()) throw new Error('The department list changed. Please refresh.');
    sh.getRange(row, col('Active')).setValue(p.on ? 'Yes' : 'No');
    return 'Department ' + name + ': ' + (p.on ? 'QR turned on' : 'QR turned off');
  }
  throw new Error('Unknown action.');
}

/** Holidays: edit one, add one, clear one, or upload many (same date = update). Only the holiday columns are written. */
function otaSaveHolidays_(ss, items, upload) {
  const set = otaSettingTab_(ss);
  if (!set.sh) throw new Error('The "Setting" tab is missing in the OT sheet.');
  const h = otaHolidays_(set);
  if (!h.c) throw new Error('The "Setting" tab needs Date and Public Holiday headers.');
  const tz = Session.getScriptTimeZone();
  const toDate = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '')); if (!m) throw new Error('Bad date: ' + ymd); return new Date(+m[1], +m[2] - 1, +m[3]); };
  const put = (row, it) => {
    set.sh.getRange(row, h.c.date + 1).setValue(toDate(it.date)).setNumberFormat('dd-mmm-yy');
    set.sh.getRange(row, h.c.en + 1).setValue(String(it.en || '').trim());
    if (h.c.kh >= 0 && it.kh != null) set.sh.getRange(row, h.c.kh + 1).setValue(String(it.kh || '').trim());
  };
  let next = h.last + 1, added = 0, updated = 0, removed = 0;
  const lines = [];
  items.forEach(it => {
    const date = String(it.date || '').trim();
    if (it.remove) {
      const x = h.list.find(o => o.row === +it.row && o.date === date);
      if (!x) throw new Error('Holiday not found. Please refresh.');
      [h.c.no, h.c.date, h.c.en, h.c.kh].filter(c => c >= 0).forEach(c => set.sh.getRange(x.row, c + 1).clearContent());
      removed++; lines.push('removed ' + date + ' ' + x.en);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !String(it.en || it.kh || '').trim()) throw new Error('Each holiday needs a date and a name. / ថ្ងៃឈប់នីមួយៗត្រូវមានថ្ងៃខែ និងឈ្មោះ។');
    const same = it.row ? h.list.find(o => o.row === +it.row) : h.list.find(o => o.date === date);
    if (same) {
      if (!upload && it.row && same.date !== String(it.was || same.date)) throw new Error('The holiday list changed. Please refresh.');
      put(same.row, it); same.date = date; updated++; lines.push('updated ' + date + ' ' + (it.en || it.kh));
    } else {
      if (set.sh.getMaxRows() < next) set.sh.insertRowsAfter(set.sh.getMaxRows(), next - set.sh.getMaxRows());
      put(next, it); h.list.push({ row: next, date }); next++; added++; lines.push('added ' + date + ' ' + (it.en || it.kh));
    }
  });
  // Keep the block in date order and numbered (only the holiday columns move).
  const c0 = Math.min.apply(null, [h.c.no, h.c.date, h.c.en, h.c.kh].filter(c => c >= 0)), c1 = Math.max(h.c.date, h.c.en, h.c.kh);
  const lastRow = Math.max(next - 1, h.last);
  if (lastRow >= 2 && c1 - c0 <= 4) {
    const blk = set.sh.getRange(2, c0 + 1, lastRow - 1, c1 - c0 + 1);
    const vals = blk.getValues().filter(r => r[h.c.date - c0] instanceof Date || String(r[h.c.en - c0] || '').trim());
    vals.sort((a, b) => (a[h.c.date - c0] instanceof Date ? a[h.c.date - c0].getTime() : 9e15) - (b[h.c.date - c0] instanceof Date ? b[h.c.date - c0].getTime() : 9e15));
    if (h.c.no >= 0) vals.forEach((r, i) => { r[h.c.no - c0] = i + 1; });
    const width = c1 - c0 + 1;
    while (vals.length < lastRow - 1) vals.push(new Array(width).fill(''));
    blk.setValues(vals);
    set.sh.getRange(2, h.c.date + 1, lastRow - 1, 1).setNumberFormat('dd-mmm-yy');
  }
  const head = upload ? 'Holidays uploaded: ' + added + ' added, ' + updated + ' updated' : 'Holiday ' + (removed ? 'removed' : added ? 'added' : 'updated');
  return head + (lines.length <= 5 ? ' (' + lines.join('; ') + ')' : '');
}

function otaSaveShift_(ss, p) {
  const sh = mdTab_('Working Shift') || otaTab_(ss, 'Working Shift');
  const v = sh.getDataRange().getDisplayValues(), h = v[0].map(otaKey_);
  const c = (...n) => h.findIndex(k => n.indexOf(k) >= 0);
  const cn = c('shiftid', 'shift', 'shiftname', 'name'), cf = c('fromtime', 'from', 'start'), ct = c('totime', 'to', 'end'), cb = c('break'), wf = c('workingdayfrom', 'workdayfrom'), wt = c('workingdayto', 'workdayto');
  if (cn < 0 || cf < 0 || ct < 0) throw new Error('Working Shift needs Shift ID, From Time and To Time headers.');
  const name = String(p.name || '').replace(/\s+/g, ' ').trim();
  const time = s => { const m = /^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/.exec(String(s || '').trim()); if (!m) throw new Error('Time must look like 7:00 AM. / ម៉ោងត្រូវសរសេរដូចជា 7:00 AM។'); let hh = +m[1]; if (m[3]) hh = (hh % 12) + (/p/i.test(m[3]) ? 12 : 0); if (hh > 23 || +m[2] > 59) throw new Error('Bad time: ' + s); return ((hh % 12) || 12) + ':' + m[2] + (hh < 12 ? ' AM' : ' PM'); };
  if (!name) throw new Error('Type the shift name. / សូមវាយឈ្មោះវេន។');
  const from = time(p.from), to = time(p.to), brk = String(p.brk || '').trim();
  let row = +p.row || 0, was = '';
  if (row) {
    if (!(row >= 2 && row <= v.length) || String(v[row - 1][cn]).trim() !== String(p.was || '').trim()) throw new Error('The shift list changed. Please refresh.');
    was = v[row - 1][cn] + ' ' + v[row - 1][cf] + '–' + v[row - 1][ct];
  } else {
    if (v.some((r, i) => i && String(r[cn]).trim().toLowerCase() === name.toLowerCase())) throw new Error('This shift is already in the list. / មានរួចហើយ។');
    row = sh.getLastRow() + 1;
    if (sh.getMaxRows() < row) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
  }
  sh.getRange(row, cn + 1).setValue(name);
  sh.getRange(row, cf + 1).setValue(from);
  sh.getRange(row, ct + 1).setValue(to);
  if (cb >= 0) sh.getRange(row, cb + 1).setValue(brk);
  const dayName = s => { const i = OTA_DAYN.findIndex(d => d.toLowerCase() === String(s || '').trim().slice(0, 3).toLowerCase()); return i < 0 ? '' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]; };
  if (wf >= 0 && wt >= 0 && (p.wdFrom || p.wdTo)) {
    const a = dayName(p.wdFrom), b = dayName(p.wdTo);
    if (!a || !b) throw new Error('Pick the working days. / សូមជ្រើសរើសថ្ងៃធ្វើការ។');
    sh.getRange(row, wf + 1).setValue(a);
    sh.getRange(row, wt + 1).setValue(b);
  }
  return was ? 'Shift changed: ' + was + ' → ' + name + ' ' + from + '–' + to : 'Shift added: ' + name + ' ' + from + '–' + to;
}

// ---- OT monthly cycle: manager summary, Lang check, print-out (Kim, 29 Nov 2026) ----
// The cycle dates come from the OT sheet's Setting tab (Month Name, Selection, Start Date, End Date): they are not always
// 21st to 20th. Hours are grouped like Kim's Overtime Report Template: PH = 1X, weekday = 1.5X, Sunday or night = 2X.
// Night = start 22:00 or later, or end before 05:00. A request that crosses 22:00 or 05:00 is flagged "Check".
const OTM_COLS = ['Company', 'Hired Date', 'Job Rank', 'Section'];   // added to the Employee List when missing
const OTM_CONFIRM = 'OT Month Confirm';
const OTM_MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const OTM_MULT = { PH: '1X', Normal: '1.5X', WK: '2X', NT: '2X' };
const otmName_ = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const otmR_ = n => Math.round((+n || 0) * 100) / 100;

function otmYM_(v) {
  if (v instanceof Date && !isNaN(v)) return [v.getFullYear(), v.getMonth()];
  const m = /^([A-Za-z]{3})[A-Za-z]*[-\s](\d{2,4})$/.exec(String(v || '').trim());
  const mo = m ? OTM_MON.indexOf(m[1].toLowerCase()) : -1;
  if (mo < 0) return null;
  const y = +m[2];
  return [y < 100 ? 2000 + y : y, mo];
}
function otmDay_(v, ym, isStart) {
  if (v instanceof Date && !isNaN(v)) return otaYmd_(v);
  const m = /^(\d{1,2})[-\s]([A-Za-z]{3})/.exec(String(v || '').trim());
  const mo = m ? OTM_MON.indexOf(m[2].toLowerCase()) : -1;
  if (mo < 0) return '';
  const y = isStart && mo > ym[1] ? ym[0] - 1 : ym[0];
  return y + '-' + String(mo + 1).padStart(2, '0') + '-' + String(+m[1]).padStart(2, '0');
}
/** Cycles from the Setting tab, oldest first: { key 'yyyy-mm', name, start, end } (dates yyyy-mm-dd). */
function otmCycles_(ss) {
  const set = otaSettingTab_(ss);
  const sc = set.head.indexOf('selection'), a = set.head.indexOf('startdate'), b = set.head.indexOf('enddate'), nc = set.head.indexOf('monthname');
  if (sc < 0 || a < 0 || b < 0) throw new Error('The Setting tab needs Month Name, Selection, Start Date and End Date columns.');
  const out = [];
  for (let r = 1; r < set.v.length; r++) {
    const ym = otmYM_(set.v[r][sc]);
    if (!ym) continue;
    const start = otmDay_(set.v[r][a], ym, true), end = otmDay_(set.v[r][b], ym, false);
    if (!start || !end) continue;
    out.push({ key: ym[0] + '-' + String(ym[1] + 1).padStart(2, '0'), name: (nc >= 0 && set.v[r][nc] ? String(set.v[r][nc]).trim() : OTM_MON[ym[1]]) + ' ' + ym[0], start, end });
  }
  out.sort((x, y) => x.key.localeCompare(y.key));
  return out;
}
function otmPick_(cycles, key) {
  if (!cycles.length) throw new Error('No OT cycle dates found in the Setting tab.');
  const today = otaYmd_(new Date());
  let i = key ? cycles.findIndex(c => c.key === key) : cycles.findIndex(c => c.start <= today && today <= c.end);
  if (i < 0) { i = cycles.length - 1; while (i > 0 && cycles[i].start > today) i--; }
  // The first 10 days of a new cycle are when the cycle that just ended is checked and sent to HR, so that one opens first.
  else if (!key && i > 0 && Date.parse(today) - Date.parse(cycles[i].start) < 10 * 86400000) i--;
  return { cur: cycles[i], prev: i > 0 ? cycles[i - 1] : null };
}

function otmMins_(s) {
  const m = /(\d{1,2}):(\d{2})\s*([AaPp][Mm])?/.exec(String(s || ''));
  if (!m) return null;
  let h = +m[1];
  if (m[3]) h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
  return h * 60 + +m[2];
}
/** Kim's template rule: type, multiplier and whether the times need checking. */
function otmType_(r, hol, wd) {
  const g = otmMins_(r.from), h = otmMins_(r.to);
  if (g == null || h == null) return { type: 'Check', mult: '1.5X', check: true };
  const sunday = (wd || [1, 2, 3, 4, 5, 6]).indexOf(new Date(r.date + 'T00:00:00Z').getUTCDay()) < 0;   // a day outside the working days = weekend rate
  const type = (g >= 1320 || h < 300) ? 'NT' : sunday ? 'WK' : hol[r.date] ? 'PH' : 'Normal';
  const night = (g >= 1320 && h >= g) || (g < 300 && h >= g && h <= 300) || (g >= 1320 && h <= 300);
  const day = h >= g && g >= 300 && h <= 1320;
  return { type, mult: OTM_MULT[type], check: !(night || day) };
}
const otmCounts_ = st => st === 'Approved' || st === '';       // old rows (before statuses) were entered by HR and count
const otmWaits_ = st => st === 'Pending' || st === 'Requires Follow-up';

/** OT Data rows inside [from, to] as objects, with type and counting flags. */
var OTM_X_ = {};
function otmRows_(ss, from, to, hol) {
  const wd = [1, 2, 3, 4, 5, 6];   // Kim 29 Nov: Sunday is the only weekend day, like the report template
  const sh = otaTab_(ss, 'OT Data');
  // Fast path (9 Dec 2026, "too slow"): read the header and the Date column first, then only the block of rows
  // between the first and last row inside the cycle (OT Data grows by appending, so that is a small tail), and the
  // display text of the From / To columns only. Same result as reading the whole tab.
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 2) return [];
  const head = sh.getRange(1, 1, 1, lastCol).getValues();
  const m = otaMap_(head[0] || [], OTA_FIELDS);
  if (m.date == null) return [];
  const dcol = sh.getRange(2, m.date + 1, lastRow - 1, 1).getValues();
  let first = -1, last = -1;
  for (let i = 0; i < dcol.length; i++) { const dt = otaYmd_(dcol[i][0]); if (dt && dt >= from && dt <= to) { if (first < 0) first = i; last = i; } }
  if (first < 0) return [];
  const n = last - first + 1, r0 = first + 2;
  const blk = sh.getRange(r0, 1, n, lastCol).getValues();
  const fromD = m.from == null ? null : sh.getRange(r0, m.from + 1, n, 1).getDisplayValues();
  const toD = m.to == null ? null : sh.getRange(r0, m.to + 1, n, 1).getDisplayValues();
  const fpD = m.fp == null ? null : sh.getRange(r0, m.fp + 1, n, 1).getDisplayValues();
  const stD = m.scaleTime == null ? null : sh.getRange(r0, m.scaleTime + 1, n, 1).getDisplayValues();
  const v = [head[0]].concat(blk), d = [[]].concat(blk.map((row, i) => { const x = []; if (m.from != null) x[m.from] = fromD[i][0]; if (m.to != null) x[m.to] = toD[i][0]; if (m.fp != null) x[m.fp] = fpD[i][0]; if (m.scaleTime != null) x[m.scaleTime] = stD[i][0]; return x; }));
  const out = [];
  OTM_X_ = {};
  for (let r = 1; r < v.length; r++) {
    const date = otaYmd_(v[r][m.date]);
    if (!date || date < from || date > to) continue;
    const g = f => m[f] == null ? '' : v[r][m[f]], gd = f => m[f] == null ? '' : d[r][m[f]];
    const o = { row: r0 + r - 1, date, id: otId_(g('id')), name: String(g('name') || '').trim(), from: gd('from'), to: gd('to'), hours: +g('hours') || 0,
      reason: String(g('reason') || '').trim(), status: String(g('status') || '').trim(), reqId: String(g('reqId') || ''), shift: String(g('shift') || '').trim(), rej: String(g('rejectReason') || '').trim() };
    if (!o.id) continue;
    // Kim, 17 Dec 2026: the evidence columns of the OT report (fingerprint, last scale-in, plate, ticket, compare) on the person screen too.
    OTM_X_[o.row] = { fp: gd('fp'), sc: gd('scaleTime'), plate: String(g('scalePlate') || '').trim() || (gd('scaleTime') ? ((String(g('note') || '').match(/Truck ([^\s·(]+)/) || [])[1] || '') : ''), ticket: String(g('ticket') || '').trim(), cmp: String(g('scaleCmp') || '').trim(), date: date };
    Object.assign(o, otmType_(o, hol, wd));
    o.counts = otmCounts_(o.status);
    o.waits = otmWaits_(o.status);
    // Kim, 11 Dec 2026: a request that crosses 10 PM or 5 AM is split by the app, with a remark for the manager (the OT Data row is not changed).
    const parts = o.check ? otmSplit_(o, hol, wd) : null;
    if (parts) parts.forEach(x => out.push(x)); else out.push(o);
  }
  return out;
}
const otmClock_ = mins => { const m = ((mins % 1440) + 1440) % 1440, h = Math.floor(m / 60); return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
/** Cuts one request at 22:00 and 05:00 into day and night parts (same hours in total). Null when it does not cross either. */
function otmSplit_(o, hol, wd) {
  const g = otmMins_(o.from), h0 = otmMins_(o.to);
  if (g == null || h0 == null || g === h0) return null;
  const e = h0 <= g ? h0 + 1440 : h0;
  const cuts = [300, 1320, 1740, 2760].filter(c => c > g && c < e);
  if (!cuts.length) return null;
  const pts = [g].concat(cuts, [e]);
  const total = e - g, hours = o.hours > 0 ? o.hours : total / 60;
  const nextDay = d => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  const remark = 'Auto-split at 10 PM / 5 AM from ' + o.from + ' – ' + o.to + ' (' + otmR_(o.hours) + ' h)';
  // Kim, 17 Dec 2026: on a normal working day only the time OUTSIDE the person's shift is OT, so each piece gets its real outside-shift minutes
  // (5:30 AM-11:30 PM on a 7-4 shift: 1.5 + 6 h by day, 1.5 h by night). On a holiday or day off every minute counts, so the pieces share the hours by clock time.
  const dayOff = !!hol[o.date] || (wd || [1, 2, 3, 4, 5, 6]).indexOf(new Date(o.date + 'T00:00:00Z').getUTCDay()) < 0;
  const win = dayOff ? null : otmShiftWin_(o.shift);
  let outside = null;
  if (win) {
    let S = win.s, E = win.e <= win.s ? win.e + 1440 : win.e;
    let bestK = 0, bestOv = -1;
    [-1440, 0, 1440].forEach(k => { const ov = Math.max(0, Math.min(e, E + k) - Math.max(g, S + k)); if (ov > bestOv) { bestOv = ov; bestK = k; } });
    S += bestK; E += bestK;
    outside = [];
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; outside.push((b - a) - Math.max(0, Math.min(b, E) - Math.max(a, S))); }
    const sum = outside.reduce((x, y) => x + y, 0);
    if (sum <= 0) outside = null; else outside = outside.map(x => x * (hours * 60) / sum);   // keep the request's own total (it already has the break taken off)
  }
  const parts = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const segH = outside ? outside[i] / 60 : hours * (b - a) / total;
    if (outside && segH < 0.005) continue;
    const seg = Object.assign({}, o, { date: a >= 1440 ? nextDay(o.date) : o.date, from: otmClock_(a), to: otmClock_(b), hours: otmR_(segH), split: true, remark });
    Object.assign(seg, otmType_(seg, hol, wd));
    seg.check = false;
    parts.push(seg);
  }
  return parts.length > 1 ? parts : null;
}
/** Start and end (minutes) of a shift from the master Working Shift tab, by shift name. Read once per run. */
let OTM_SHIFTS_ = null;
function otmShiftWin_(name) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return null;
  if (!OTM_SHIFTS_) { OTM_SHIFTS_ = {}; try { teamShifts_().concat(teamShiftRules_()).forEach(x => { const s0 = otmMins_(x.from), e0 = otmMins_(x.to); if (s0 != null && e0 != null) OTM_SHIFTS_[x.name.toLowerCase()] = { s: s0, e: e0 }; }); } catch (x) { /* no shift list: the pieces share the hours by clock time */ } }
  return OTM_SHIFTS_[k] || null;
}
function otmHol_(ss) {
  const hol = {};
  otaHolidays_(otaSettingTab_(ss)).list.forEach(h => { if (h.date) hol[h.date] = h.en || 'Holiday'; });
  return hol;
}
/** Hours per multiplier for one person's counted rows. */
function otmSum_(rows) {
  const s = { h1: 0, h15: 0, h2: 0, total: 0 };
  rows.forEach(r => { if (!r.counts) return; const k = r.mult === '1X' ? 'h1' : r.mult === '2X' ? 'h2' : 'h15'; s[k] += r.hours; s.total += r.hours; });
  s.h1 = otmR_(s.h1); s.h15 = otmR_(s.h15); s.h2 = otmR_(s.h2); s.total = otmR_(s.total);
  return s;
}

/** Extra Employee List details for the print-out (columns added once, Kim or HR fills them). */
function otmEmployees_() {
  const m = master_(OTM_COLS);
  const pos = m.col('Position');
  const cell = (r, h) => { const k = m.col(h); const v = k >= 0 ? r[k] : ''; return v instanceof Date ? otaYmd_(v) : String(v == null ? '' : v).trim(); };
  const list = rowsOf_(m).filter(e => e.id).map(e => {
    const r = m.values[e.i];
    return { id: e.id, full: e.full, kh: e.kh, mgr: e.mgr, otAppr: e.otAppr, dept: e.dept, fn: e.fn, position: pos >= 0 ? cell(r, 'Position') : '',
      company: cell(r, 'Company'), role: cell(r, 'Role'), hired: cell(r, 'Hired Date'), rank: cell(r, 'Job Rank'), section: cell(r, 'Section') || e.fn || e.dept, active: e.active, i: e.i };
  });
  return { m, list };
}

function otmConfirms_(ss) {
  const sh = ss.getSheetByName(OTM_CONFIRM);
  const out = [];
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(r => out.push({ cycle: r[0] instanceof Date ? Utilities.formatDate(r[0], ss.getSpreadsheetTimeZone(), 'yyyy-MM') : String(r[0]),   // Sheets turns '2026-11' into a date, so read that back as the cycle key
       mgr: String(r[1]), by: String(r[2]), at: r[3] instanceof Date ? r[3].getTime() : 0, hours: otmR_(r[4]), requests: +r[5] || 0 }));
  return out;
}
function otmConfirmOf_(list, cycle, mgr, hours) {
  let hit = null;
  list.forEach(c => { if (c.cycle === cycle && otmName_(c.mgr) === otmName_(mgr)) hit = c; });
  if (!hit) return { state: 'open' };
  return { state: otmR_(hit.hours) === otmR_(hours) ? 'confirmed' : 'changed', by: hit.by, at: hit.at, hours: hit.hours };
}

/** Whose team is this? A manager sees the people whose Direct Manager is their own name; an admin may pass a manager. */
function otmWho_(p, user, emps) {
  const mine = emps.list.find(e => e.id === idText_(user.employeeId)) || emps.list.find(e => e.i === myRow_(emps.m, user));
  const name = isAdmin_(user) && p.manager ? String(p.manager) : (mine ? mine.full : '');
  // The whole chain below this person (Direct Manager of Direct Manager…), not only the direct reports.
  const team = [], seen = {}; const self = mine && mine.id;
  const queue = name ? [otmName_(name)] : [];
  seen[queue[0]] = true;
  while (queue.length) {
    const boss = queue.shift();
    emps.list.forEach(e => {
      const m = otmName_(e.mgr);
      if (!m || m !== boss || e.id === self || seen[otmName_(e.full)]) return;
      seen[otmName_(e.full)] = true; team.push(e); queue.push(otmName_(e.full));
    });
  }
  // Staff who name this person in the "OT Approver" column (Kim, 9 Dec 2026) are in the team too, so they can approve them in the app.
  if (name) emps.list.forEach(e => {
    if (e.id === self || seen[otmName_(e.full)] || !e.otAppr || otmName_(e.otAppr) !== otmName_(name)) return;
    seen[otmName_(e.full)] = true; team.push(e);
  });
  return { name, team, mine };
}

// ---------------------------------------------------------------------------------------------
// OT plan (Kim, 9 Dec 2026): before the OT day a Supervisor lists who will work OT, from when to when, and why.
// The plan is the base to compare with the actual requests. Tab "OT Plan" in SSK_OT_DATA (created on first save).
// Staff who are not in the plan: admin setting UNPLANNED_OT (Allow / Tag / Block), checked by OT.gs when they submit.
// ---------------------------------------------------------------------------------------------
const OTP_COLS = ['Plan ID', 'Date', 'Employee ID', 'Name', 'From', 'To', 'Reason', 'Planned By', 'Planned At', 'Status'];
function otpHm_(s) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s || ''));
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}
const otpTxt_ = mins => String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
const otpHours_ = (a, b) => Math.round(((b <= a ? b + 1440 : b) - a) / 60 * 100) / 100;
function otpTab_(ss, create) {
  let sh = ss.getSheetByName('OT Plan');
  if (!sh && create) {
    sh = ss.insertSheet('OT Plan');
    sh.getRange(1, 1, 1, OTP_COLS.length).setValues([OTP_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(2, 2, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    sh.getRange(2, 5, sh.getMaxRows() - 1, 2).setNumberFormat('@');
  }
  return sh;
}
/** Only people named in the Employee List column "OT Approver" (Kim, 9 Dec 2026) can plan OT; the team is the staff who name them there. */
function otpTeam_(p, user) {
  const emps = otmEmployees_();
  const mine = emps.list.find(e => e.id === idText_(user.employeeId)) || emps.list.find(e => e.i === myRow_(emps.m, user));
  const key = mine ? otmName_(mine.full) : '';
  const team = key ? emps.list.filter(e => e.id !== mine.id && otmName_(e.otAppr) === key && !isVacancy_(e.full)) : [];
  if (!team.length) throw new Error('NOACCESS: Only people named in the "OT Approver" column of the Employee List can plan OT. / មានតែអ្នកដែលមានឈ្មោះក្នុងជួរ "OT Approver" ទេដែលអាចគ្រោង OT បាន។');
  return team.map(e => ({ id: e.id, name: e.full, kh: e.kh })).sort((a, b) => a.name.localeCompare(b.name));
}
function otpRead_(ss, from, to) {
  const sh = otpTab_(ss, false);
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, OTP_COLS.length).getDisplayValues();
  const out = [];
  v.forEach((r, i) => {
    if (!r[0] || r[9] !== 'Active' || r[1] < from || r[1] > to) return;
    out.push({ row: i + 2, planId: r[0], date: r[1], id: otId_(r[2]), name: r[3], from: r[4], to: r[5], reason: r[6], by: r[7] });
  });
  return out;
}
function otPlanInit_(p, user) {
  const ss = otSS_();
  const team = otpTeam_(p, user);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? p.date : otaYmd_(new Date(Date.now() + 86400000));
  const ids = {}; team.forEach(e => { ids[e.id] = 1; });
  const plans = otpRead_(ss, date, date).filter(r => ids[r.id]);
  const rn = ss.getSheetByName('OT Reason');
  const reasons = rn && rn.getLastRow() > 1 ? rn.getRange(2, 1, rn.getLastRow() - 1, 1).getDisplayValues().map(r => String(r[0]).trim()).filter(Boolean) : [];
  return { team, date, plans, reasons };
}
function otPlanSave_(p, user) {
  const date = String(p.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('INVALID: Please choose the OT date. / សូមជ្រើសថ្ងៃ OT។');
  const today = otaYmd_(new Date());
  if (date < today) throw new Error('INVALID: The plan date cannot be in the past. / ថ្ងៃគ្រោងមិនអាចជាថ្ងៃកន្លងទៅទេ។');
  const reason = String(p.reason || '').trim();
  if (reason.replace(/\s/g, '').length < 3) throw new Error('INVALID: Please write the reason, at least 3 letters. / សូមសរសេរមូលហេតុ យ៉ាងតិច ៣ តួអក្សរ។');
  const team = otpTeam_(p, user), byId = {};
  team.forEach(e => { byId[e.id] = e; });
  const rows = Array.isArray(p.rows) ? p.rows : [];
  const clean = [], seen = {};
  rows.forEach(r => {
    const id = otId_(r.id), a = otpHm_(r.from), b = otpHm_(r.to);
    if (!byId[id]) throw new Error('INVALID: ' + id + ' is not in your team. / ' + id + ' មិនមែនក្នុងក្រុមរបស់អ្នកទេ។');
    if (a == null || b == null || a === b) throw new Error('INVALID: Please check the times of ' + byId[id].name + '. / សូមពិនិត្យម៉ោងរបស់ ' + byId[id].name + '។');
    if (seen[id]) throw new Error('INVALID: ' + byId[id].name + ' is listed twice. / ' + byId[id].name + ' ត្រូវបានបញ្ចូលពីរដង។');
    seen[id] = 1; clean.push({ id, name: byId[id].name, from: otpTxt_(a), to: otpTxt_(b) });
  });
  if (!clean.length) throw new Error('INVALID: Add at least one person. / សូមបន្ថែមយ៉ាងតិចម្នាក់។');
  const ss = otSS_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = otpTab_(ss, true);
    // The new list replaces this team's earlier plan for that date (earlier rows stay, marked Cancelled).
    if (sh.getLastRow() > 1) {
      const v = sh.getRange(2, 1, sh.getLastRow() - 1, OTP_COLS.length).getDisplayValues();
      v.forEach((r, i) => { if (r[9] === 'Active' && r[1] === date && byId[otId_(r[2])]) sh.getRange(i + 2, 10).setValue('Cancelled'); });
    }
    const now = new Date(), stamp = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    const base = 'PL-' + date.replace(/-/g, '').slice(2) + '-';
    const out = clean.map((r, i) => [base + String(sh.getLastRow() + i).padStart(3, '0'), date, r.id, r.name, r.from, r.to, reason, user.name || user.email, stamp, 'Active']);
    const at = sh.getLastRow() + 1;
    sh.getRange(at, 1, out.length, OTP_COLS.length).setNumberFormat('@').setValues(out);
    otaLog_(ss, '', 'PLAN', user, date + ': ' + clean.map(r => r.id + ' ' + r.from + '-' + r.to).join(', ') + ' · ' + reason);
  } finally { lock.releaseLock(); }
  return otPlanInit_({ date, manager: p.manager }, user);
}
/** The team's plans over a date range (the monthly grid). Same team rule as the day plan. */
function otPlanRange_(p, user) {
  const ss = otSS_();
  const team = otpTeam_(p, user);
  const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const from = ok(p.from) ? p.from : otaYmd_(new Date()), to = ok(p.to) ? p.to : from;
  if (to < from || (new Date(to) - new Date(from)) / 86400000 > 62) throw new Error('INVALID: Choose a period of up to 2 months. / សូមជ្រើសរយៈពេលមិនលើស ២ ខែ។');
  const ids = {}; team.forEach(e => { ids[e.id] = 1; });
  const plans = otpRead_(ss, from, to).filter(r => ids[r.id]);
  const rn = ss.getSheetByName('OT Reason');
  const reasons = rn && rn.getLastRow() > 1 ? rn.getRange(2, 1, rn.getLastRow() - 1, 1).getDisplayValues().map(r => String(r[0]).trim()).filter(Boolean) : [];
  return { team, from, to, plans, reasons, today: otaYmd_(new Date()) };
}

/** Many days at once (monthly grid or Excel upload). rows = [{ date, id, from, to, reason }]. The team's earlier plan for every
 *  date in "dates" (and for every date of a saved row) is replaced; earlier rows stay, marked Cancelled. strict = any bad row stops it.
 *  Otherwise bad rows are skipped and listed in errors (Excel). Reason may be a code like OT10: it is replaced by the full OT Reason text. */
function otPlanBulk_(p, user) {
  const today = otaYmd_(new Date());
  const team = otpTeam_(p, user), byId = {};
  team.forEach(e => { byId[e.id] = e; });
  const rows = Array.isArray(p.rows) ? p.rows.slice(0, 1500) : [];
  const ss = otSS_();
  const rn = ss.getSheetByName('OT Reason');
  const reasons = rn && rn.getLastRow() > 1 ? rn.getRange(2, 1, rn.getLastRow() - 1, 1).getDisplayValues().map(r => String(r[0]).trim()).filter(Boolean) : [];
  const reasonOf = x => {
    const v = String(x || '').trim();
    const m = /^OT\s*0*(\d+)\b/i.exec(v);
    if (m && v.length <= 6) { const hit = reasons.find(r => { const k = /^OT\s*0*(\d+)/i.exec(r); return k && +k[1] === +m[1]; }); if (hit) return hit; }
    return v;
  };
  const clean = [], errors = [], seen = {};
  const bad = (i, msg) => { if (p.strict) throw new Error('INVALID: ' + msg); errors.push({ row: i + 1, msg }); };
  rows.forEach((r, i) => {
    const date = String(r.date || ''), id = otId_(r.id), a = otpHm_(r.from), b = otpHm_(r.to), reason = reasonOf(r.reason);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad(i, 'Date not understood.');
    if (date < today) return bad(i, id + ': ' + date + ' is in the past.');
    if (!byId[id]) return bad(i, id + ' is not in your team.');
    if (a == null || b == null || a === b) return bad(i, byId[id].name + ' ' + date + ': check the times.');
    if (reason.replace(/\s/g, '').length < 3) return bad(i, byId[id].name + ' ' + date + ': reason missing.');
    const k = date + '|' + id;
    if (seen[k]) return bad(i, byId[id].name + ' ' + date + ' is listed twice.');
    seen[k] = 1; clean.push({ date, id, name: byId[id].name, from: otpTxt_(a), to: otpTxt_(b), reason });
  });
  const dates = {};
  clean.forEach(r => { dates[r.date] = 1; });
  (Array.isArray(p.dates) ? p.dates : []).forEach(d => { if (/^\d{4}-\d{2}-\d{2}$/.test(String(d)) && d >= today) dates[d] = 1; });
  if (!Object.keys(dates).length) throw new Error('INVALID: Nothing to save. / មិនមានអ្វីត្រូវរក្សាទុក។');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = otpTab_(ss, true);
    if (sh.getLastRow() > 1) {
      const v = sh.getRange(2, 1, sh.getLastRow() - 1, OTP_COLS.length).getDisplayValues();
      v.forEach((r, i) => { if (r[9] === 'Active' && dates[r[1]] && byId[otId_(r[2])]) sh.getRange(i + 2, 10).setValue('Cancelled'); });
    }
    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    const at = sh.getLastRow() + 1;
    const out = clean.map((r, i) => ['PL-' + r.date.replace(/-/g, '').slice(2) + '-' + String(at + i).padStart(3, '0'), r.date, r.id, r.name, r.from, r.to, r.reason, user.name || user.email, stamp, 'Active']);
    if (out.length) sh.getRange(at, 1, out.length, OTP_COLS.length).setNumberFormat('@').setValues(out);
    otaLog_(ss, '', 'PLAN', user, (p.source === 'excel' ? 'Excel upload: ' : 'Month plan: ') + out.length + ' rows, ' + Object.keys(dates).length + ' days');
  } finally { lock.releaseLock(); }
  return { saved: clean.length, errors, days: Object.keys(dates).length };
}
/** Plan against the actual OT requests, per person and day, for the team and a date range (default today). */
function otPlanCompare_(p, user) {
  const ss = otSS_();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(p.from || '')) ? p.from : otaYmd_(new Date());
  const to = /^\d{4}-\d{2}-\d{2}$/.test(String(p.to || '')) ? p.to : from;
  const team = otpTeam_(p, user), byId = {};
  team.forEach(e => { byId[e.id] = e; });
  const tolRow = ss.getSheetByName('OT App Settings');
  let tol = 15, unp = 'Allow';
  if (tolRow && tolRow.getLastRow() > 1) tolRow.getRange(2, 1, tolRow.getLastRow() - 1, 2).getDisplayValues().forEach(r => {
    if (String(r[0]).trim() === 'PLAN_TOL_MIN' && r[1] !== '' && !isNaN(+r[1])) tol = +r[1];
    if (String(r[0]).trim() === 'UNPLANNED_OT' && r[1]) unp = String(r[1]).trim();
  });
  const plans = otpRead_(ss, from, to).filter(r => byId[r.id]);
  const hol = otmHol_(ss);
  const act = otmRows_(ss, from, to, hol).filter(r => byId[r.id] && (r.counts || r.waits));
  const map = {};
  const get = (id, date, name) => { const k = id + '|' + date; return map[k] || (map[k] = { id, name, date, plan: 0, from: '', to: '', reason: '', actual: 0, rows: 0 }); };
  plans.forEach(r => { const x = get(r.id, r.date, r.name), a = otpHm_(r.from), b = otpHm_(r.to); x.plan += otpHours_(a, b); x.from = x.from || r.from; x.to = r.to; x.reason = r.reason; });
  act.forEach(r => { const x = get(r.id, r.date, r.name || (byId[r.id] || {}).name); x.actual += r.hours; x.rows++; });
  const list = Object.keys(map).map(k => {
    const x = map[k];
    x.plan = Math.round(x.plan * 100) / 100; x.actual = Math.round(x.actual * 100) / 100;
    x.state = !x.plan ? 'unplanned' : !x.rows ? 'none' : Math.abs(x.actual - x.plan) * 60 <= tol ? 'match' : x.actual > x.plan ? 'more' : 'less';
    x.diff = Math.round((x.actual - x.plan) * 100) / 100;
    return x;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const sum = f => Math.round(list.reduce((n, x) => n + x[f], 0) * 100) / 100;
  const count = s => list.filter(x => x.state === s).length;
  return { from, to, tol, unplannedMode: unp, list, planHours: sum('plan'), actualHours: sum('actual'), counts: { match: count('match'), more: count('more'), less: count('less'), none: count('none'), unplanned: count('unplanned') } };
}

/** The red number badge for approvers: OT requests waiting for this person's decision (last 90 days). */
function otPending_(p, user) {
  const ss = otSS_();
  const emps = otmEmployees_();
  const w = otmWho_({}, user, emps);
  if (!w.name) return { n: 0 };
  const me = otmName_(w.name), ids = {};
  emps.list.forEach(e => { if (otmName_(e.otAppr || e.mgr) === me && e.id !== (w.mine && w.mine.id)) ids[e.id] = true; });
  if (user.job === 'supervisor') w.team.forEach(e => { ids[e.id] = true; });
  if (!Object.keys(ids).length) return { n: 0 };
  const to = new Date(), from = new Date(Date.now() - 90 * 86400000);
  to.setDate(to.getDate() + 2);
  const rows = otmRows_(ss, otaYmd_(from), otaYmd_(to), otmHol_(ss));
  return { n: rows.filter(r => r.waits && ids[r.id]).length };
}

/** What the menu needs: is this person a line manager, and the cycles. */
function otMonthInit_(p, user) {
  const ss = otSS_();
  const emps = otmEmployees_();
  const w = otmWho_({}, user, emps);
  const cycles = otmCycles_(ss);
  return { manager: w.team.length > 0, admin: isAdmin_(user), name: w.name, staff: w.team.length, cycles, cur: otmPick_(cycles, '').cur.key };
}

/** One line manager's team for one cycle: hours per person (1X / 1.5X / 2X), each day, what is waiting, and the confirmation. */
function otMonth_(p, user) {
  const ss = otSS_();
  const emps = otmEmployees_();
  const w = otmWho_(p, user, emps);
  if (!w.team.length) throw new Error('NOACCESS: No staff have you as Direct Manager in the Employee List. / គ្មានបុគ្គលិកដែលមានអ្នកជាអ្នកគ្រប់គ្រងផ្ទាល់។');
  const cycles = otmCycles_(ss);
  const pick = otmPick_(cycles, p.cycle);
  const hol = otmHol_(ss);
  const ids = {}; w.team.forEach(e => { ids[e.id] = e; });
  const rows = otmRows_(ss, pick.cur.start, pick.cur.end, hol).filter(r => ids[r.id]);
  const by = {};
  rows.forEach(r => { (by[r.id] = by[r.id] || []).push(r); });
  const people = Object.keys(by).map(id => Object.assign({ id, name: ids[id].full, kh: ids[id].kh, role: ids[id].role || '', title: ids[id].position || '', appr: ids[id].otAppr || ids[id].mgr || '', pending: by[id].filter(r => r.waits).length, check: by[id].filter(r => r.check && r.counts).length }, otmSum_(by[id])))
    .sort((a, b) => b.total - a.total);
  const tot = otmSum_(rows);
  const pending = rows.filter(r => r.waits).length;
  const dlv = otaDlvSteps_();
  const days = rows.slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.from).localeCompare(String(b.from))).map(r => {
    const x = OTM_X_[r.row] || {}, st = dlv[String(x.plate || '').toUpperCase().replace(/\s+/g, '') + '|' + r.date];
    return {
      id: r.id, row: r.row, date: r.date, from: r.from, to: r.to, hours: r.hours, type: r.type, mult: r.mult, check: r.check, remark: r.remark || '', status: r.status || 'Recorded', reason: r.reason, rej: r.rej, reqId: r.reqId, hol: hol[r.date] || '',
      fp: x.fp || '', sc: x.sc || '', plate: x.plate || '', ticket: x.ticket || '', cmp: x.cmp || '', step: st ? st[0] : '', stepMs: st ? st[1] : 0 };
  });
  return { cycle: pick.cur, cycles, manager: w.name, staff: w.team.length, confirmer: user.job === 'supervisor', canDecide: true, people, days, totals: tot, pending, checks: rows.filter(r => r.check && r.counts).length, requests: rows.length,
    confirm: otmConfirmOf_(otmConfirms_(ss), pick.cur.key, w.name, tot.total) };
}

/** Kim, 20 Dec 2026: "My OT" opens straight on the signed-in person's own summary for one cycle (21st to 20th), no search.
 *  The person comes from the sign-in (Employee ID or email in the Employee List), never from a typed ID. */
function otMine_(p, user) {
  // Saved copy for 30 s per person and cycle (Kim, 20 Dec 2026: "slow"); the Refresh button sends fresh:true.
  const cache = CacheService.getScriptCache();
  const ckey = 'otmine:' + otmVer_() + ':' + String(user.employeeId || user.email || '') + ':' + String(p.cycle || '');
  if (!p.fresh) { try { const hit = cache.get(ckey); if (hit) return JSON.parse(hit); } catch (e) { /* read fresh */ } }
  const out = otMineRead_(p, user);
  try { cache.put(ckey, JSON.stringify(out), 30); } catch (e) { /* too big or busy: fine */ }
  return out;
}
function otMineRead_(p, user) {
  const m = master_(TEAM_COLS);
  const i = myRow_(m, user);
  if (i < 0) throw new Error('NOACCESS: Your sign-in is not linked to an Employee ID. / គណនីរបស់អ្នកមិនទាន់ភ្ជាប់លេខកាតបុគ្គលិកទេ។');
  const e = mRow_(m, m.values[i], i), id = otId_(e.id);
  const ss = otSS_();
  const cycles = otmCycles_(ss);
  const today = otaYmd_(new Date());
  let cur = p.cycle ? cycles.find(c => c.key === String(p.cycle)) : cycles.find(c => c.start <= today && today <= c.end);
  if (!cur) cur = otmPick_(cycles, '').cur;
  const hol = otmHol_(ss);
  const rows = otmRows_(ss, cur.start, cur.end, hol).filter(r => r.id === id && r.status !== 'Cancelled');
  const t = { approved: 0, pending: 0, rejected: 0, recorded: 0, total: 0, count: 0 };
  rows.forEach(r => {
    const k = r.status === 'Approved' ? 'approved' : r.status === 'Rejected' ? 'rejected' : (r.status === '' || r.status === 'Recorded') ? 'recorded' : 'pending';
    t[k] += r.hours;
    if (k !== 'rejected') { t.total += r.hours; t.count++; }
  });
  Object.keys(t).forEach(k => { t[k] = otmR_(t[k]); });
  const sum = otmSum_(rows);
  const items = rows.slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.from).localeCompare(String(a.from))).map(r => ({
    reqId: r.reqId, status: r.status || 'Recorded', date: r.date, from: r.from, to: r.to, hours: r.hours, reason: r.reason, rejectReason: r.rej }));
  return { id, name: e.full, kh: e.kh, cycle: cur, cycles: cycles.map(c => ({ key: c.key, name: c.name, start: c.start, end: c.end })), totals: t, split: { h1: sum.h1, h15: sum.h15, h2: sum.h2 }, items };
}

function otMonthConfirm_(p, user) {
  otmBust_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = otMonth_(p, user);
    if (!d.confirmer) throw new Error('Only the Supervisor confirms the team OT. / មានតែ Supervisor ទេដែលបញ្ជាក់ OT ក្រុម។');
    if (!d.requests) throw new Error('There is no OT in this cycle to confirm. / គ្មាន OT ក្នុងវដ្តនេះ។');
    const ss = otSS_();
    let sh = ss.getSheetByName(OTM_CONFIRM);
    if (!sh) { sh = ss.insertSheet(OTM_CONFIRM); sh.getRange(1, 1, 1, 6).setValues([['Cycle', 'Manager', 'Confirmed By', 'Confirmed At', 'OT Hours', 'Requests']]).setFontWeight('bold'); sh.setFrozenRows(1); }
    const nr = sh.getLastRow() + 1;
    sh.getRange(nr, 1).setNumberFormat('@');   // keep the cycle key as text
    sh.getRange(nr, 1, 1, 6).setValues([[d.cycle.key, d.manager, user.name || user.email, new Date(), d.totals.total, d.requests]]);
    otaLog_(ss, '', 'MONTH_CONFIRM', user, d.manager + ' confirmed ' + d.cycle.name + ': ' + d.totals.total + ' h, ' + d.requests + ' requests');
    return otMonth_(p, user);
  } finally { lock.releaseLock(); }
}

/** An approver decides one pending OT request in the app, the same result as the Telegram buttons.
 *  Line manager: own direct reports. Supervisor: everyone in their chain. */
function otmDecide_(p, user) {
  const reqId = String(p.reqId || '').trim().toUpperCase();
  const approve = p.decision === 'approve';
  if (!/^OT-\d{6}-[A-Z0-9]{5}$/.test(reqId)) throw new Error('INVALID: Request ID is not valid.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = otSS_();
    const sh = otaTab_(ss, 'OT Data');
    const v = sh.getDataRange().getValues();
    const m = otaMap_(v[0] || [], OTA_FIELDS);
    if (m.reqId == null || m.status == null || m.reviewed == null || m.decided == null) throw new Error('OT Data is missing a column (Request ID, Status, Reviewed By or Decision Time).');
    let r = -1;
    for (let i = 1; i < v.length; i++) if (String(v[i][m.reqId]).trim().toUpperCase() === reqId) { r = i; break; }
    if (r < 0) throw new Error('NOTFOUND: This request was not found.');
    const id = otId_(v[r][m.id]);
    const emps = otmEmployees_();
    const emp = emps.list.find(e => e.id === id);
    const who = otmWho_({}, user, emps);
    if (!who.name) throw new Error('NOACCESS: Your name is not in the Employee List.');
    const direct = !!emp && (otmName_(emp.mgr) === otmName_(who.name) || (!!emp.otAppr && otmName_(emp.otAppr) === otmName_(who.name)));   // the OT Approver, or the Direct Manager
    const inChain = !!emp && who.team.some(e => e.id === id);
    if (!direct && !(user.job === 'supervisor' && inChain)) throw new Error('NOACCESS: Only the OT approver, the line manager, or the Supervisor above this person can decide it.');
    const status = String(v[r][m.status] || '').trim();
    const changing = status === 'Approved' || status === 'Rejected';   // a decision made by mistake can be turned round, with a reason (Kim, 17 Dec 2026)
    if (!changing && status !== 'Pending' && status !== 'Requires Follow-up') throw new Error('DONE: This request is already ' + (status || 'decided') + '.');
    const next = approve ? 'Approved' : 'Rejected';
    if (changing) {
      if (next === status) throw new Error('DONE: This request is already ' + status + '.');
      if (String(p.reason || '').trim().length < 3) throw new Error('Please type why you are changing it. / សូមសរសេរមូលហេតុនៃការកែ។');
      if (m.note != null) { const old = String(v[r][m.note] || ''); sh.getRange(r + 1, m.note + 1).setValue((old ? old + ' | ' : '') + 'Changed ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'd-MMM-yy') + ' by ' + who.name + ': ' + status + ' → ' + next + ' (' + String(p.reason).trim().slice(0, 120) + ')'); }
    }
    for (let i = r; i < v.length; i++) {   // a split request has one row per OT rate
      if (String(v[i][m.reqId]).trim().toUpperCase() !== reqId) continue;
      sh.getRange(i + 1, m.status + 1).setValue(next);
      if (m.rejectReason != null && (!approve || changing)) sh.getRange(i + 1, m.rejectReason + 1).setValue(approve ? '' : String(p.reason || '').trim().slice(0, 200));
      sh.getRange(i + 1, m.reviewed + 1).setValue(who.name);
      sh.getRange(i + 1, m.decided + 1).setValue(new Date()).setNumberFormat('d-mmm-yy h:mm am/pm');
    }
    SpreadsheetApp.flush();
    otaLog_(ss, reqId, changing ? 'CHANGED' : next.toUpperCase(), user, who.name + (changing ? ' changed ' + status + ' → ' + next + ': ' + String(p.reason || '').trim().slice(0, 120) : ' (in app)'));
    otmBust_();
    return { reqId, status: next };
  } finally { lock.releaseLock(); }
}

/** Approve or reject several PENDING requests at once (Kim, 17 Dec 2026: Approve all / Reject all on ticked rows). Same rights as otmDecide_;
 *  rows that are not pending, or that this person may not decide, are skipped and reported. One sheet read, one lock. */
function otmDecideBulk_(p, user) {
  const ids = (Array.isArray(p.reqIds) ? p.reqIds : []).map(x => String(x || '').trim().toUpperCase()).filter(x => /^OT-\d{6}-[A-Z0-9]{5}$/.test(x));
  if (!ids.length) throw new Error('INVALID: No requests were ticked.');
  if (ids.length > 200) throw new Error('INVALID: Too many requests at once (max 200).');
  const approve = p.decision === 'approve';
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = otSS_();
    const sh = otaTab_(ss, 'OT Data');
    const v = sh.getDataRange().getValues();
    const m = otaMap_(v[0] || [], OTA_FIELDS);
    if (m.reqId == null || m.status == null || m.reviewed == null || m.decided == null) throw new Error('OT Data is missing a column (Request ID, Status, Reviewed By or Decision Time).');
    const emps = otmEmployees_();
    const who = otmWho_({}, user, emps);
    if (!who.name) throw new Error('NOACCESS: Your name is not in the Employee List.');
    const rowsOf = {}; for (let i = 1; i < v.length; i++) { const k = String(v[i][m.reqId]).trim().toUpperCase(); (rowsOf[k] = rowsOf[k] || []).push(i); }
    const why = String(p.reason || '').trim().slice(0, 200);
    const done = [], skipped = [], now = new Date();
    Array.from(new Set(ids)).forEach(reqId => {
      const r = (rowsOf[reqId] || [])[0];
      if (r == null) { skipped.push(reqId + ': not found'); return; }
      const id = otId_(v[r][m.id]);
      const emp = emps.list.find(e => e.id === id);
      const direct = !!emp && (otmName_(emp.mgr) === otmName_(who.name) || (!!emp.otAppr && otmName_(emp.otAppr) === otmName_(who.name)));
      const inChain = !!emp && who.team.some(e => e.id === id);
      if (!direct && !(user.job === 'supervisor' && inChain)) { skipped.push(reqId + ': not yours to decide'); return; }
      const status = String(v[r][m.status] || '').trim();
      if (status !== 'Pending' && status !== 'Requires Follow-up') { skipped.push(reqId + ': already ' + (status || 'decided')); return; }
      const next = approve ? 'Approved' : 'Rejected';
      rowsOf[reqId].forEach(i => {
        sh.getRange(i + 1, m.status + 1).setValue(next);
        if (!approve && m.rejectReason != null) sh.getRange(i + 1, m.rejectReason + 1).setValue(why);
        sh.getRange(i + 1, m.reviewed + 1).setValue(who.name);
        sh.getRange(i + 1, m.decided + 1).setValue(now).setNumberFormat('d-mmm-yy h:mm am/pm');
      });
      otaLog_(ss, reqId, next.toUpperCase(), user, who.name + ' (in app, ' + ids.length + ' at once)');
      done.push(reqId);
    });
    SpreadsheetApp.flush();
    otmBust_();
    return { done: done.length, skipped };
  } finally { lock.releaseLock(); }
}

/** Google Sheet holding Kim's OT report template (Setting, Daily OT, OT_Report). Each run makes a copy and fills it; the template stays clean. */
const OTM_TEMPLATE_ID = '109phemFpHfmV8ki2ULGac0SZO_RRIQn7FTLGU4H_1XQ';
const otmSerial_ = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569 : ''; };
const otmIdVal_ = id => /^\d+$/.test(String(id)) ? +id : String(id);

/** HR (admin): copy the template and fill its yellow Input cells (Daily OT rows, OT_Report employees) for the chosen cycle and department. */
function otMonthSheet_(p, user) {
  needOtCheck_(user);
  const ss = otSS_();
  const emps = otmEmployees_();
  const cycles = otmCycles_(ss);
  if (!p.cycle || !cycles.some(x => x.key === p.cycle)) throw new Error('Pick the OT cycle first. / សូមជ្រើសរើសវដ្ត OT ជាមុន។');   // never fall back to another month
  const pick = otmPick_(cycles, p.cycle);
  const hol = otmHol_(ss);
  const byId = {}; emps.list.forEach(e => { byId[e.id] = e; });
  const dept = String(p.dept || ''), fnF = String(p.fn || ''), subF = String(p.sub || '');
  const rows = otmRows_(ss, pick.cur.start, pick.cur.end, hol)
    .filter(r => r.counts && (!dept || (byId[r.id] || {}).dept === dept) && (!fnF || (byId[r.id] || {}).fn === fnF) && (!subF || (byId[r.id] || {}).section === subF))
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)) || (otmMins_(a.from) || 0) - (otmMins_(b.from) || 0));
  if (!rows.length) throw new Error('No approved OT in this cycle for that selection. / មិនមាន OT ដែលបានអនុម័តទេ។');
  const ids = rows.map(r => r.id).filter((x, i, a) => a.indexOf(x) === i);
  const people = ids.map(id => byId[id] || { id, full: (rows.find(r => r.id === id) || {}).name, kh: '', dept: '', section: '', fn: '', position: '', rank: '', hired: '' })
    .sort((a, b) => String(a.section || '').localeCompare(String(b.section || '')) || String(a.full).localeCompare(String(b.full)));
  if (people.length > 321) throw new Error('The template holds 321 people; this selection has ' + people.length + '. Pick one department.');
  if (rows.length > 4420) throw new Error('Too many OT rows for the template (' + rows.length + ').');

  const name = 'OT Report - ' + (dept || 'All departments') + ' - ' + pick.cur.name;
  const file = DriveApp.getFileById(OTM_TEMPLATE_ID).makeCopy(name);
  try {
  const out = SpreadsheetApp.openById(file.getId());
  const set = out.getSheetByName('Setting'), daily = out.getSheetByName('Daily OT'), rep = out.getSheetByName('OT_Report');
  if (!set || !daily || !rep) { file.setTrashed(true); throw new Error('The template is missing the Setting, Daily OT or OT_Report tab.'); }

  // Setting: the OT cycles (last 12) and the public holidays. These are Sheets tables, which only allow one column at a time.
  const putCol = (sheet, col, n, vals, fmt) => {
    const rg = sheet.getRange(2, col, n, 1);
    rg.clearContent();
    if (vals.length) { const w = sheet.getRange(2, col, vals.length, 1); w.setValues(vals.map(v => [v])); if (fmt) w.setNumberFormat(fmt); }
  };
  const cyc = cycles.slice(-12);
  const first = k => otmSerial_(k + '-01');
  putCol(set, 1, 12, cyc.map(c => first(c.key)), 'mmm-yy');
  putCol(set, 2, 12, cyc.map(c => first(c.key)), 'mmm-yy');
  putCol(set, 3, 12, cyc.map(c => otmSerial_(c.start)), 'dd-mmm-yy');
  putCol(set, 4, 12, cyc.map(c => otmSerial_(c.end)), 'dd-mmm-yy');
  const hl = otaHolidays_(otaSettingTab_(ss)).list.filter(h => h.date).sort((a, b) => a.date.localeCompare(b.date));
  putCol(set, 11, 199, hl.map((h, i) => i + 1));
  putCol(set, 12, 199, hl.map(h => otmSerial_(h.date)), 'dd-mmm-yy');
  putCol(set, 13, 199, hl.map(h => h.en || 'Holiday'));

  // Daily OT: Select Month, then the yellow Input columns (Date, ID, From, To, QTY, Notes)
  daily.getRange('K1').setValue(otmSerial_(pick.cur.key + '-01'));
  ['C4:D4423', 'G4:I4423', 'K4:K4423'].forEach(a => daily.getRange(a).clearContent());
  const n = rows.length;
  daily.getRange(4, 3, n, 2).setValues(rows.map(r => [otmSerial_(r.date), otmIdVal_(r.id)]));
  daily.getRange(4, 3, n, 1).setNumberFormat('dd-mmm-yy');
  daily.getRange(4, 7, n, 3).setValues(rows.map(r => [(otmMins_(r.from) || 0) / 1440, (otmMins_(r.to) || 0) / 1440, r.hours]));
  daily.getRange(4, 7, n, 2).setNumberFormat('h:mm AM/PM');
  daily.getRange(4, 11, n, 1).setValues(rows.map(r => [r.reason || '']));

  // OT_Report: department line and the yellow Input columns (ID, Name, Khmer, Hired, Department, Unit, Position, Rank)
  rep.getRange('A2').setValue('Department: ' + (dept || 'All departments'));
  rep.getRange(7, 2, 321, 8).clearContent();
  rep.getRange(7, 2, people.length, 8).setValues(people.map(e => [otmIdVal_(e.id), e.full || '', e.kh || '', e.hired || '', e.dept || '', e.section || e.fn || '', e.position || '', e.rank || '']));
  SpreadsheetApp.flush();
  const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + file.getId() + '/export?format=xlsx', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Could not export the report as Excel (' + res.getResponseCode() + '). / មិនអាចបម្លែងជា Excel បានទេ។');
  const xlsx = Utilities.base64Encode(res.getContent());   // handed to the browser as a download
  file.setTrashed(true);   // the working copy is not kept in Drive (the template stays)
  return { xlsx, name, people: people.length, rows: n, cycle: pick.cur.name };
  } catch (e) { try { file.setTrashed(true); } catch (x) { /* keep going */ } throw e; }   // no half-filled copy left behind
}

/** HR (admin): every manager's state for the cycle, what to check, and the rows for the print-out (this cycle and the one before). */
/** Small lookups that rarely change are kept for 2 minutes so the HR screens open faster. */
function otmCached_(key, fn) {
  const cache = CacheService.getScriptCache();
  try { const hit = cache.get(key); if (hit) return JSON.parse(hit); } catch (e) { /* read again */ }
  const v = fn();
  try { cache.put(key, JSON.stringify(v), 120); } catch (e) { /* too big to keep: fine */ }
  return v;
}
/** Version of the cached OT check rows: changing it drops them. */
function otmVer_() { try { return CacheService.getScriptCache().get('otm_ver') || '0'; } catch (e) { return '0'; } }
function otmBust_() { try { CacheService.getScriptCache().put('otm_ver', String(Date.now()), 21600); } catch (e) { /* ignore */ } }
/** A value too big for one cache entry, kept in pieces (30,000 characters stays under 100 KB even in Khmer). */
function otmBig_(key, ttl, fresh, fn) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    try {
      const n = +cache.get(key + '#n');
      if (n > 0) {
        const keys = []; for (let i = 0; i < n; i++) keys.push(key + '#' + i);
        const got = cache.getAll(keys); let txt = '', ok = true;
        for (let i = 0; i < n; i++) { const c = got[key + '#' + i]; if (c == null) { ok = false; break; } txt += c; }
        if (ok) return JSON.parse(txt);
      }
    } catch (e) { /* read again */ }
  }
  const v = fn();
  try {
    const txt = JSON.stringify(v), SZ = 30000, put = {}; let n = 0;
    for (let i = 0; i < txt.length; i += SZ) put[key + '#' + (n++)] = txt.slice(i, i + SZ);
    if (n <= 90) { put[key + '#n'] = String(n); cache.putAll(put, ttl); }
  } catch (e) { /* too big to keep: fine */ }
  return v;
}
/** OT check (Kim, 22 Dec 2026, "very slow"): the slow part is reading OT Data, so the cycle's rows are kept for 5 minutes and
 *  every Department / Function / Sub-function choice is worked out from that one copy. Any decision, fix or confirm in this
 *  script changes the version number, and the Refresh button (p.fresh) reads the sheet again. */
function otMonthCheck_(p, user) {
  needOtCheck_(user);
  const t0 = Date.now(), ms = {};
  let book = null;
  const ss = () => book || (book = otSS_());   // the sheet is only opened when something is not in the cache
  const emps = { list: otmCached_('otm_emps', () => otmEmployees_().list) };
  ms.people = Date.now() - t0;
  const cycles = otmCached_('otm_cycles', () => otmCycles_(ss()));
  const hol = otmCached_('otm_hol', () => otmHol_(ss()));
  ms.setting = Date.now() - t0;
  const pick = otmPick_(cycles, p.cycle);
  const byId = {}; emps.list.forEach(e => { byId[e.id] = e; });
  ms.rowsStart = Date.now() - t0;
  const data = otmBig_('otmrows:' + otmVer_() + ':' + pick.cur.key, 300, p.fresh, () => ({
    span: otmRows_(ss(), pick.prev ? pick.prev.start : pick.cur.start, pick.cur.end, hol),   // OT Data is read once for both cycles
    confirms: otmConfirms_(ss()) }));
  const span = data.span;
  const curRows = span.filter(r => r.date >= pick.cur.start), prevRows = pick.prev ? span.filter(r => r.date <= pick.prev.end) : [];
  const group = rows => { const o = {}; rows.forEach(r => { (o[r.id] = o[r.id] || []).push(r); }); return o; };
  const cur = group(curRows), prev = group(prevRows);
  const dept = String(p.dept || ''), fnF = String(p.fn || ''), subF = String(p.sub || '');   // Department, Function, Sub-function (Kim, 9 Dec 2026)
  const info = id => byId[id] || { id, full: '', kh: '', mgr: '', dept: '', fn: '', position: '', company: '', hired: '', rank: '', section: '' };
  const inDept = id => (!dept || info(id).dept === dept) && (!fnF || info(id).fn === fnF) && (!subF || info(id).section === subF);
  // Managers
  const confirms = data.confirms;
  const mg = {};
  Object.keys(cur).filter(inDept).forEach(id => {
    const e = info(id), key = otmName_(e.mgr) || '(none)';
    const x = mg[key] || (mg[key] = { name: e.mgr || '(no manager)', sections: {}, staff: 0, hours: 0, pending: 0, rows: [] });
    x.staff++; x.sections[e.section] = (x.sections[e.section] || 0) + 1; x.rows = x.rows.concat(cur[id]);
  });
  const managers = Object.keys(mg).map(k => {
    const x = mg[k], s = otmSum_(x.rows);
    const sec = Object.keys(x.sections).sort((a, b) => x.sections[b] - x.sections[a])[0] || '';
    return { name: x.name, section: sec, staff: x.staff, hours: s.total, pending: x.rows.filter(r => r.waits).length, confirm: otmConfirmOf_(confirms, pick.cur.key, x.name, s.total) };
  }).sort((a, b) => a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
  // Things to check
  const issues = [];
  const add = (r, kind, msg) => issues.push({ kind, msg, id: r.id, name: info(r.id).full || r.name, mgr: info(r.id).mgr, date: r.date, from: r.from, to: r.to, hours: r.hours, reqId: r.reqId, row: r.row, status: r.status || 'Recorded', day: (cur[r.id] || []).filter(x => x.date === r.date && (x.counts || x.waits)).map(x => ({ row: x.row, reqId: x.reqId, from: x.from, to: x.to, hours: x.hours, status: x.status || 'Recorded' })) });
  Object.keys(cur).filter(inDept).forEach(id => {
    const list = cur[id].filter(r => r.counts || r.waits);
    list.forEach(r => { if (r.check) add(r, 'check', 'Crosses 10 PM or 5 AM: split into two requests'); if (r.waits) add(r, 'pending', 'Still waiting for the manager'); });
    const day = {};
    list.forEach(r => { (day[r.date] = day[r.date] || []).push(r); });
    Object.keys(day).forEach(dt => {
      const rs = day[dt], sum = otmR_(rs.reduce((s, r) => s + r.hours, 0));
      if (sum > 12) add(rs[0], 'long', sum + ' h on one day');
      const iv = rs.map(r => { const g = otmMins_(r.from), h = otmMins_(r.to); return g == null || h == null ? null : { r, g, h: h <= g ? h + 1440 : h }; }).filter(Boolean).sort((a, b) => a.g - b.g);
      for (let i = 1; i < iv.length; i++) if (iv[i].g < iv[i - 1].h) add(iv[i].r, 'overlap', 'Overlaps another request on the same day');
    });
  });
  // Print-out rows: one column group per calendar month inside this cycle (Kim, 24 Dec 2026: Dec 2026 holds Oct, Nov and Dec).
  const months = [];
  for (let y = +pick.cur.start.slice(0, 4), mo = +pick.cur.start.slice(5, 7); ; mo === 12 ? (mo = 1, y++) : mo++) {
    const k = y + '-' + (mo < 10 ? '0' : '') + mo;
    if (k > pick.cur.end.slice(0, 7)) break;
    months.push(k);
  }
  const byMonth = list => months.map((k, i) => { const s = otmSum_(list.filter(r => { const x = r.date.slice(0, 7); return x === k || (i === months.length - 1 && x > k); })); return [s.h1, s.h15, s.h2]; });
  const printIds = Object.keys(cur).filter(inDept);
  const print = printIds.map(id => { const e = info(id), a = otmSum_(prev[id] || []), b = otmSum_(cur[id] || []);
    return { id, name: e.full || (cur[id] || prev[id])[0].name, kh: e.kh, company: e.company, dept: e.dept, fn: e.fn, section: e.section, position: e.position, rank: e.rank, hired: e.hired, mgr: e.mgr, appr: e.otAppr || e.mgr, st: ['ap', 'pe', 'rj'].map(k => otmR_((cur[id] || []).reduce((z, r) => z + (r.status === 'Rejected' ? (k === 'rj' ? +r.hours || 0 : 0) : (r.status === 'Pending' || r.status === 'Requires Follow-up') ? (k === 'pe' ? +r.hours || 0 : 0) : (k === 'ap' ? +r.hours || 0 : 0)), 0))), prev: [a.h1, a.h15, a.h2], cur: [b.h1, b.h15, b.h2], m: byMonth(cur[id] || []) }; })
    .sort((a, b) => a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
  const depts = Object.keys(Object.assign({}, cur, prev)).map(id => info(id).dept).filter((x, i, a) => x && a.indexOf(x) === i).sort();
  const uniq = f => Object.keys(Object.assign({}, cur, prev)).filter(id => (!dept || info(id).dept === dept) && f(id)).map(id => f(id)).filter((x, i, a) => x && a.indexOf(x) === i).sort();
  const fns = uniq(id => info(id).fn);
  const subs = Object.keys(Object.assign({}, cur, prev)).filter(id => (!dept || info(id).dept === dept) && (!fnF || info(id).fn === fnF)).map(id => info(id).section).filter((x, i, a) => x && a.indexOf(x) === i).sort();
  ms.total = Date.now() - t0;
  return { cycle: pick.cur, prev: pick.prev, months, cycles, dept, depts, fn: fnF, fns, sub: subF, subs, managers, issues, print, ms,
    missing: OTM_COLS.filter(h => !print.some(r => ({ Company: r.company, 'Hired Date': r.hired, 'Job Rank': r.rank, Section: r.section })[h])) };
}


// ---------- Task Dashboard + alerts (PK, 3 Dec 2026) ----------
// Reads PK's personal Tasks Google Sheet (owned by another Gmail: share it with this script's account as Viewer).
// Read-only. Only admins can use it. Alerts go to a private Telegram bot (TASK_TG_TOKEN in Script Properties) and email.
// Setup once: Script Properties TASK_TG_TOKEN; message the bot /start; in the dashboard press ⏰ Alerts > Connect Telegram.
const TASKS_SHEET_ID = '1FUXPcXkJ88umXIoBaHoXi8bAGof1mg-y0U6Sr63ZEPo';
const TASK_COLS_OLD = ['Task ID', 'Meeting Date', 'Action Item', 'Owner', 'Due Date', 'Priority', 'Status', 'Approval Status', 'Next Follow-up', 'Last Updated', 'Remarks', 'Task Category'];
// Master Tracker columns (PK, 13 Dec 2026): added to the right of the old ones; missing columns are created in the sheet when first saved.
const TRK_COLS = ['Record Type', 'Description', 'Department', 'Location', 'Date Raised', 'Specification', 'Required Qty', 'Unit', 'Completed Qty', 'Unit Cost', 'Estimated Cost', 'Approved Budget', 'Actual Cost', 'Supplier / Team', 'Approver', 'Approval Date', 'Target Date', 'Manual %', 'Size Details', 'Verified By', 'Verified Date'];
const TASK_COLS = TASK_COLS_OLD.concat(TRK_COLS);
const LOG_TAB = 'Progress Log', ATT_TAB = 'Attachments';
const LOG_HEAD = ['Log ID', 'Record ID', 'Update Date', 'Updated By', 'Comment', 'Cumulative Qty', 'Progress %', 'Blockers', 'Next Action', 'Status', 'Size Details', 'Logged At'];
const ATT_HEAD = ['Att ID', 'Record ID', 'Log ID', 'Kind', 'File Name', 'Mime', 'Drive File ID', 'Uploaded By', 'Uploaded At'];
const TRK_PREFIX = { 'Task': 'TSK', 'Meeting Action': 'MTG', 'Equipment Purchase': 'PUR', 'Build': 'BLD', 'Improvement': 'IMP' };
const TASK_TZ = 'Asia/Phnom_Penh';
const TASK_WATCH = 'tasksWatch';
const TASK_DEFAULTS = { digest: true, overdue: true, high: true, due3: true, stale: true, weekly: true, tg: true, email: true, address: '' };

function tasksAdmin_(user) { if (!isAdmin_(user)) throw new Error('NOACCESS: Admins only. / សម្រាប់តែ Admin ប៉ុណ្ណោះ។'); }

function tasksRead_() {
  let ss;
  try { ss = SpreadsheetApp.openById(TASKS_SHEET_ID); }
  catch (e) { throw new Error('The Tasks sheet cannot be opened. Share it with the account that owns this script (Viewer). / មិនអាចបើកសន្លឹក Tasks។ សូម Share ជូនគណនី Master App។'); }
  const sh = ss.getSheetByName('Tasks') || ss.getSheets()[0];
  const n = sh.getLastRow(), cols = sh.getLastColumn();
  const rows = [];
  if (n >= 2) {
    const head = sh.getRange(1, 1, 1, cols).getDisplayValues()[0].map(h => String(h).trim());
    const idx = TASK_COLS.map(c => head.indexOf(c));
    sh.getRange(2, 1, n - 1, cols).getDisplayValues().forEach(r => {
      if (String(r[idx[0] >= 0 ? idx[0] : 0]).trim()) rows.push(idx.map(i => (i >= 0 ? String(r[i]) : '')));
    });
  }
  return rows;
}

function tasksList_(p, user) {
  tasksAdmin_(user);
  ensureTasksTrigger_();
  const cache = CacheService.getScriptCache();
  if (!p.fresh) { const hit = cache.get('tasks_v1'); if (hit) return JSON.parse(hit); }
  const out = { cols: TASK_COLS, rows: tasksRead_(), log: trkTab_(LOG_TAB, LOG_HEAD), att: trkTab_(ATT_TAB, ATT_HEAD), at: new Date().toISOString(), settings: tasksSettings_(), tg: !!tasksChat_() };
  try { cache.put('tasks_v1', JSON.stringify(out), 30); } catch (e) { /* too big for the cache: fine */ }
  return out;
}

function tasksSettings_() {
  let s = {};
  try { s = JSON.parse(PropertiesService.getScriptProperties().getProperty('TASK_ALERTS') || '{}'); } catch (e) { /* defaults */ }
  return Object.assign({}, TASK_DEFAULTS, s);
}
function tasksSettingsSave_(p, user) {
  tasksAdmin_(user);
  const s = tasksSettings_();
  Object.keys(TASK_DEFAULTS).forEach(k => {
    if (p[k] === undefined) return;
    s[k] = typeof TASK_DEFAULTS[k] === 'boolean' ? !!p[k] : String(p[k] || '').trim().slice(0, 200);
  });
  if (!s.address) s.address = user.email;
  PropertiesService.getScriptProperties().setProperty('TASK_ALERTS', JSON.stringify(s));
  CacheService.getScriptCache().remove('tasks_v1');
  return { settings: s };
}

// ---- dates and classes (same rules as web/tasks/tasks.js)
function tasksDate_(v) {
  v = String(v || '').trim(); let m;
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], m[2] - 1, +m[3]);
  if ((m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/))) return new Date(+m[3], m[2] - 1, +m[1]);
  if ((m = v.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})/))) { const k = MON.indexOf(m[2].toLowerCase()); if (k >= 0) return new Date(+m[3], k, +m[1]); }
  if ((m = v.match(/^([A-Za-z]{3})[a-z]*\.? +(\d{1,2}),? +(\d{4})/))) { const k = MON.indexOf(m[1].toLowerCase()); if (k >= 0) return new Date(+m[3], k, +m[2]); }
  return null;
}
function tasksToday_() { const n = Utilities.formatDate(new Date(), TASK_TZ, 'yyyy-MM-dd').split('-'); return new Date(+n[0], +n[1] - 1, +n[2]); }
function tasksClassify_(rows) {
  const today = tasksToday_(), DAY = 864e5;
  return rows.map(r => {
    const o = {}; TASK_COLS.forEach((c, i) => { o[c] = String(r[i] || '').trim(); });
    const closed = /complete|done|close|cancel/i.test(o['Status']);
    const due = tasksDate_(o['Due Date']), upd = tasksDate_(o['Last Updated']);
    o.closed = closed;
    o.days = due ? Math.round((due - today) / DAY) : null;                 // negative = overdue
    o.overdue = !closed && o.days !== null && o.days < 0;
    o.today = !closed && o.days === 0;
    o.soon = !closed && o.days !== null && o.days > 0 && o.days <= 3;
    o.high = !closed && /high|urgent|critical/i.test(o['Priority']);
    o.stale = !closed && upd ? Math.round((today - upd) / DAY) >= 7 : false;
    return o;
  });
}
const tasksEsc_ = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// ---- sending
function tasksChat_() { return PropertiesService.getScriptProperties().getProperty('TASK_TG_CHAT') || ''; }
function tasksTg_(html) {
  const props = PropertiesService.getScriptProperties(), token = String(props.getProperty('TASK_TG_TOKEN') || '').trim(), chat = tasksChat_();
  if (!token || !chat) return false;
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', { method: 'post', muteHttpExceptions: true,
    payload: { chat_id: chat, text: html.slice(0, 3900), parse_mode: 'HTML', disable_web_page_preview: 'true' } });
  return res.getResponseCode() === 200;
}
function tasksMail_(s, subject, html, text) {
  const to = s.address; if (!to) return false;
  MailApp.sendEmail({ to: to, subject: subject, htmlBody: html, body: text, name: 'ISI Task Alerts' });
  return true;
}
function tasksSend_(s, subject, lines, tableRows) {
  // lines = [[heading, [task...]]]; one Telegram text and one email with a table
  const tg = ['<b>' + tasksEsc_(subject) + '</b>'];
  const rowsHtml = [];
  lines.forEach(g => {
    if (!g[1].length) return;
    tg.push('\n<b>' + tasksEsc_(g[0]) + ' (' + g[1].length + ')</b>');
    g[1].slice(0, 12).forEach(t => tg.push('• ' + tasksEsc_(t['Task ID']) + ' ' + tasksEsc_(t['Owner']) + (t.days !== null && t.days < 0 ? ' · ' + (-t.days) + ' d late' : '') + ' – ' + tasksEsc_(t['Action Item'].slice(0, 60))));
    if (g[1].length > 12) tg.push('… +' + (g[1].length - 12) + ' more');
    g[1].forEach(t => rowsHtml.push('<tr><td style="border:1px solid #c9d3e0;padding:5px 8px;font-weight:bold;color:' + (t.overdue ? '#c62828' : t.today ? '#c25e00' : '#1f2937') + '">' + tasksEsc_(g[0]) + '</td><td style="border:1px solid #c9d3e0;padding:5px 8px">' + tasksEsc_(t['Task ID']) + '</td><td style="border:1px solid #c9d3e0;padding:5px 8px">' + tasksEsc_(t['Action Item']) + '</td><td style="border:1px solid #c9d3e0;padding:5px 8px">' + tasksEsc_(t['Owner']) + '</td><td style="border:1px solid #c9d3e0;padding:5px 8px">' + tasksEsc_(t['Due Date']) + (t.overdue ? ' (' + (-t.days) + ' d late)' : '') + '</td></tr>'));
  });
  if (tg.length === 1) return false;
  if (s.tg) { try { tasksTg_(tg.join('\n')); } catch (e) { console.error('Task Telegram: ' + e); } }
  if (s.email) {
    const th = 'style="background:#011e41;color:#fff;padding:6px 8px;border:1px solid #011e41;text-align:left;font-size:12px"';
    const html = '<div style="font-family:Calibri,Arial,sans-serif;font-size:14px"><p><b>' + tasksEsc_(subject) + '</b></p><table style="border-collapse:collapse;font-size:12px"><tr><th ' + th + '>Alert</th><th ' + th + '>Task ID</th><th ' + th + '>Action item</th><th ' + th + '>Owner</th><th ' + th + '>Due</th></tr>' + rowsHtml.join('') + '</table></div>';
    try { tasksMail_(s, subject, html, tg.join('\n').replace(/<[^>]+>/g, '')); } catch (e) { console.error('Task email: ' + e); }
  }
  return true;
}

// ---- the alerts: one hourly timer does everything
function ensureTasksTrigger_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('TASK_TRIGGER')) return;
  try {
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === TASK_WATCH)) ScriptApp.newTrigger(TASK_WATCH).timeBased().everyHours(1).create();
    props.setProperty('TASK_TRIGGER', String(Date.now()));
  } catch (e) { console.error('Task timer not created: ' + e); }
}

function tasksWatch() {
  const props = PropertiesService.getScriptProperties(), s = tasksSettings_();
  const rows = tasksClassify_(tasksRead_());
  const now = Utilities.formatDate(new Date(), TASK_TZ, 'yyyy-MM-dd HH u').split(' ');
  const day = now[0], hour = +Utilities.formatDate(new Date(), TASK_TZ, 'H'), dow = +now[2];   // dow 1 = Monday ... 7 = Sunday
  // instant: a task that became overdue, or a new High task, since the last hour
  let seen = {}; try { seen = JSON.parse(props.getProperty('TASK_SEEN') || '{}'); } catch (e) { seen = {}; }
  const first = !Object.keys(seen).length;
  const fresh = { overdue: [], high: [] }, nowSeen = {};
  rows.forEach(t => {
    const id = t['Task ID']; nowSeen[id] = (t.overdue ? 'o' : '') + (t.high ? 'h' : '');
    if (first) return;
    if (t.overdue && (seen[id] || '').indexOf('o') < 0) fresh.overdue.push(t);
    if (t.high && (seen[id] || '').indexOf('h') < 0) fresh.high.push(t);
  });
  props.setProperty('TASK_SEEN', JSON.stringify(nowSeen));
  const inst = [];
  if (s.overdue) inst.push(['Now overdue', fresh.overdue]);
  if (s.high) inst.push(['New high priority', fresh.high.filter(t => !t.overdue)]);
  if (inst.some(g => g[1].length)) tasksSend_(s, '🔔 Task alert', inst);
  // morning digest (Mon–Fri, from 08:00, once a day)
  if (s.digest && dow <= 5 && hour >= 8 && props.getProperty('TASK_LAST_DIGEST') !== day) {
    props.setProperty('TASK_LAST_DIGEST', day);
    tasksSend_(s, '📋 Daily task digest · ' + day, tasksDigestGroups_(rows, s));
  }
  // weekly summary (Friday from 16:00, once a week)
  if (s.weekly && dow === 5 && hour >= 16 && props.getProperty('TASK_LAST_WEEKLY') !== day) {
    props.setProperty('TASK_LAST_WEEKLY', day);
    tasksSend_(s, '📊 Weekly task summary · ' + day, [['Escalate: overdue over 7 days', rows.filter(t => t.overdue && t.days < -7)], ['Overdue', rows.filter(t => t.overdue && t.days >= -7)], ['High priority open', rows.filter(t => t.high && !t.overdue)], ['No update 7 days', rows.filter(t => t.stale)]]);
  }
}
function tasksDigestGroups_(rows, s) {
  const g = [['Overdue', rows.filter(t => t.overdue).sort((a, b) => a.days - b.days)], ['Due today', rows.filter(t => t.today)]];
  if (s.due3) g.push(['Due in 3 days', rows.filter(t => t.soon)]);
  if (s.stale) g.push(['No update 7 days', rows.filter(t => t.stale)]);
  return g;
}

// Dashboard buttons: connect Telegram, send a test
function tasksConnect_(p, user) {
  tasksAdmin_(user);
  const props = PropertiesService.getScriptProperties(), token = String(props.getProperty('TASK_TG_TOKEN') || '').trim();
  if (!token) throw new Error('Add TASK_TG_TOKEN in Apps Script > Project Settings > Script Properties first. / សូមដាក់ TASK_TG_TOKEN ជាមុន។');
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getUpdates', { muteHttpExceptions: true });
  const body = JSON.parse(res.getContentText() || '{}');
  const chats = (body.result || []).map(u => u.message && u.message.chat).filter(c => c && c.type === 'private');
  if (!chats.length) throw new Error('Open your task bot in Telegram, press Start (or send /start), then press Connect again. / សូមបើក Bot ក្នុង Telegram ហើយចុច Start។');
  props.setProperty('TASK_TG_CHAT', String(chats[chats.length - 1].id));
  tasksTg_('✅ <b>ISI Task Alerts connected.</b>\nYou will get the 08:00 digest and instant alerts here.');
  return { ok: true };
}
function tasksTest_(p, user) {
  tasksAdmin_(user);
  const s = tasksSettings_(), rows = tasksClassify_(tasksRead_());
  if (!s.address) s.address = user.email;
  const sent = tasksSend_(s, '🧪 Test · task digest', tasksDigestGroups_(rows, s)) || tasksSend_(s, '🧪 Test · task digest', [['All open tasks (first 5)', rows.filter(t => !t.closed).slice(0, 5)]]);
  return { sent: !!sent };
}


// Progress update from the app (PK, 3 Dec 2026): sets Status, adds a dated line to Remarks, stamps Last Updated.
// The Tasks sheet must be shared as Editor with the account that owns this script.
function tasksUpdate_(p, user) {
  tasksAdmin_(user);
  const id = String(p.id || '').trim();
  if (!id) throw new Error('No task id.');
  let ss;
  try { ss = SpreadsheetApp.openById(TASKS_SHEET_ID); } catch (e) { throw new Error('The Tasks sheet cannot be opened.'); }
  const sh = ss.getSheetByName('Tasks') || ss.getSheets()[0];
  const n = sh.getLastRow(), cols = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, cols).getDisplayValues()[0].map(h => String(h).trim());
  const ci = name => head.indexOf(name) + 1;
  const idC = ci('Task ID'); if (!idC) throw new Error('Task ID column not found.');
  const ids = sh.getRange(2, idC, Math.max(n - 1, 1), 1).getDisplayValues().map(r => String(r[0]).trim());
  const at = ids.indexOf(id); if (at < 0) throw new Error('Task ' + id + ' not found.');
  const row = at + 2, tz = TASK_TZ, now = new Date();
  try {
    if (p.status && ci('Status')) sh.getRange(row, ci('Status')).setValue(String(p.status));
    if (ci('Last Updated')) sh.getRange(row, ci('Last Updated')).setValue(Utilities.formatDate(now, tz, 'yyyy-MM-dd'));
    const note = String(p.note || '').trim(), pct = String(p.pct || '').trim();
    if ((note || pct) && ci('Remarks')) {
      const cell = sh.getRange(row, ci('Remarks')), old = String(cell.getValue() || '').trim();
      const line = '[' + Utilities.formatDate(now, tz, 'dd-MMM') + (pct ? ' ' + pct + '%' : '') + '] ' + note;
      cell.setValue(old ? old + '\n' + line : line);
    }
  } catch (e) { throw new Error('Cannot save. Share the Tasks sheet as Editor with the account that owns this script. / មិនអាចរក្សាទុក។ សូម Share សន្លឹក Tasks ជា Editor។'); }
  CacheService.getScriptCache().remove('tasks_v1');
  return { ok: true };
}

// New task or meeting minute from the app: appends a row with the next Task ID of the category's prefix.
function tasksAdd_(p, user) {
  tasksAdmin_(user);
  const item = String(p.item || '').trim(), cat = String(p.cat || '').trim();
  if (!item) throw new Error('Write the task first.');
  let ss;
  try { ss = SpreadsheetApp.openById(TASKS_SHEET_ID); } catch (e) { throw new Error('The Tasks sheet cannot be opened.'); }
  const sh = ss.getSheetByName('Tasks') || ss.getSheets()[0];
  const n = sh.getLastRow(), cols = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, cols).getDisplayValues()[0].map(h => String(h).trim());
  const ci = name => head.indexOf(name);
  if (ci('Task ID') < 0) throw new Error('Task ID column not found.');
  const data = n >= 2 ? sh.getRange(2, 1, n - 1, cols).getDisplayValues() : [];
  const pre = x => (String(x).match(/^([A-Za-z]+)-\d+$/) || [])[1] || '';
  const count = {};
  data.forEach(r => { if (ci('Task Category') >= 0 && String(r[ci('Task Category')]).trim() === cat) { const k = pre(r[ci('Task ID')]); if (k) count[k] = (count[k] || 0) + 1; } });
  let prefix = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || String(cat.split(/[\s\-_/:,(]+/)[0] || 'TSK').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4) || 'TSK';
  let max = 0; data.forEach(r => { const m = String(r[ci('Task ID')]).match(/^([A-Za-z]+)-(\d+)$/); if (m && m[1].toUpperCase() === prefix.toUpperCase()) max = Math.max(max, Number(m[2])); });
  const id = prefix + '-' + String(max + 1).padStart(3, '0');
  const today = Utilities.formatDate(new Date(), TASK_TZ, 'yyyy-MM-dd');
  const row = head.map(() => '');
  const put = (name, v) => { const i = ci(name); if (i >= 0) row[i] = v; };
  put('Task ID', id); put('Action Item', item); put('Owner', String(p.owner || '')); put('Due Date', String(p.due || '')); put('Priority', String(p.pri || 'Medium'));
  put('Status', 'Open'); put('Last Updated', today); put('Remarks', String(p.remarks || '')); put('Task Category', cat);
  put('Meeting Date', p.meeting ? today : '');
  try { sh.appendRow(row); } catch (e) { throw new Error('Cannot save. Share the Tasks sheet as Editor with the account that owns this script. / មិនអាចរក្សាទុក។ សូម Share សន្លឹក Tasks ជា Editor។'); }
  CacheService.getScriptCache().remove('tasks_v1');
  return { id: id };
}

// Send a follow-up email straight from the Tasks page (PK, 3 Dec 2026). Comes from the Master App account, replies go to the signed-in admin.
function tasksSendMail_(p, user) {
  tasksAdmin_(user);
  const to = String(p.to || '').trim();
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) throw new Error('Type one valid email address in To. / សូមវាយអ៊ីមែលតែមួយ។');
  const subject = String(p.subject || '').trim().slice(0, 200), html = String(p.html || ''), text = String(p.text || '');
  if (!subject || (!html && !text)) throw new Error('The email is empty.');
  if (html.length > 90000) throw new Error('The email is too long.');
  const opt = { to: to, subject: subject, htmlBody: html || undefined, body: text || 'Please open this email in an HTML-capable mail app.', name: 'ISI STEEL Task Follow-up' };
  if (user.email) opt.replyTo = user.email;
  MailApp.sendEmail(opt);
  return { ok: true, to: to };
}


// ---------- Push notifications (Kim, 13 Dec 2026) ----------
// A phone taps Allow once (web/push.js) and its address is saved in the "Push Subs" tab of SSK_OT_DATA (one row per phone, with the
// Employee ID). OT.gs reads the same tab to tell staff "OT approved / rejected"; 📣 Announcements (admin) goes through annSend_.
// The sending itself is done by the free Cloudflare function /push/send (it needs the VAPID keys). Script properties used here:
// PUSH_URL (https://isteel-app.pages.dev/push/send), PUSH_SECRET (same as the Cloudflare variable), PUSH_PUBLIC (the VAPID public key).
const PUSH_TAB = 'Push Subs', ANN_TAB = 'Announcements';
const PUSH_HEAD = ['Employee ID', 'Endpoint', 'p256dh', 'auth', 'Created', 'Device'];
const ANN_HEAD = ['Date', 'Time', 'By', 'Title', 'Message', 'Audience', 'People', 'Phones'];
const pp_ = k => PropertiesService.getScriptProperties().getProperty(k) || '';
function pushTab_(name, head, textCols) {
  const ss = otSS_();
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
  (textCols || []).forEach(c => sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@'));
  sh.setFrozenRows(1);
  return sh;
}
function pushKey_() { return { key: pp_('PUSH_PUBLIC'), on: !!(pp_('PUSH_URL') && pp_('PUSH_SECRET') && pp_('PUSH_PUBLIC')) }; }
function pushSave_(p, user) {
  const id = String(user.employeeId || '').trim();
  const sub = p.sub || {}, ep = String(sub.endpoint || ''), k = sub.keys || {};
  if (!id) throw new Error('Your Employee ID is not linked to this sign-in yet.');
  if (!/^https:\/\//.test(ep) || !k.p256dh || !k.auth) throw new Error('Bad push subscription.');
  const sh = pushTab_(PUSH_TAB, PUSH_HEAD, [1]);
  const last = sh.getLastRow();
  const eps = last > 1 ? sh.getRange(2, 2, last - 1, 1).getValues() : [];
  const row = [id, ep, String(k.p256dh), String(k.auth), new Date(), p.device === 'phone' ? 'phone' : 'computer'];
  const at = eps.findIndex(r => String(r[0]) === ep);
  if (at >= 0) sh.getRange(at + 2, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  return { ok: true };
}
function pushOff_(p, user) {
  const ep = String(p.endpoint || '');
  const sh = pushTab_(PUSH_TAB, PUSH_HEAD, [1]);
  const last = sh.getLastRow();
  if (last < 2 || !ep) return { ok: true };
  const v = sh.getRange(2, 1, last - 1, 2).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (String(v[i][1]) === ep && String(v[i][0]) === String(user.employeeId || '')) sh.deleteRow(i + 2);
  return { ok: true };
}
/** Phones saved for these Employee IDs (null = everyone). */
function pushSubsFor_(ids) {
  const sh = pushTab_(PUSH_TAB, PUSH_HEAD, [1]);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const want = ids ? {} : null;
  if (ids) ids.forEach(i => { want[String(i)] = 1; });
  return sh.getRange(2, 1, last - 1, 4).getValues().filter(r => r[1] && (!want || want[String(r[0])])).map(r => ({ id: String(r[0]), endpoint: String(r[1]), p256dh: String(r[2]), auth: String(r[3]) }));
}
/** Sends one notification to these phones through the Cloudflare function; phones that are gone are removed. Returns how many were sent. */
var PUSH_ERR_ = '';
function pushSend_(subs, title, body, url, tag) {
  PUSH_ERR_ = '';
  if (!subs.length) { PUSH_ERR_ = 'No phone is saved for this person.'; return 0; }
  if (!pp_('PUSH_URL') || !pp_('PUSH_SECRET')) { PUSH_ERR_ = 'PUSH_URL or PUSH_SECRET is missing in Master App.'; return 0; }
  try {
    const res = UrlFetchApp.fetch(pp_('PUSH_URL'), { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ secret: pp_('PUSH_SECRET'), subs: subs.map(s => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth })), title: title, body: body, url: url || './', tag: tag || '' }) });
    let out = {};
    try { out = JSON.parse(res.getContentText() || '{}'); } catch (e2) { PUSH_ERR_ = 'Cloudflare answered HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 60); return 0; }
    if (res.getResponseCode() !== 200) PUSH_ERR_ = 'Cloudflare says: ' + String(out.error || res.getResponseCode()).slice(0, 120);
    else if (!out.sent) PUSH_ERR_ = 'Push service refused the message (' + JSON.stringify(out).slice(0, 120) + ')';
    if (out.dead && out.dead.length) {
      const sh = pushTab_(PUSH_TAB, PUSH_HEAD, [1]);
      const last = sh.getLastRow();
      const eps = last > 1 ? sh.getRange(2, 2, last - 1, 1).getValues() : [];
      for (let i = eps.length - 1; i >= 0; i--) if (out.dead.indexOf(String(eps[i][0])) >= 0) sh.deleteRow(i + 2);
    }
    return out.sent || 0;
  } catch (e) { PUSH_ERR_ = 'Push failed: ' + String(e).slice(0, 120); console.warn(PUSH_ERR_); return 0; }
}
/** 📣 Admin: send an announcement. audience = { kind: 'all' | 'drivers' | 'dept', dept }. */
function annSend_(p, user) {
  needAdmin_(user);
  const title = String(p.title || '').trim().slice(0, 80), body = String(p.body || '').trim().slice(0, 300);
  if (!title || !body) throw new Error('Please write a title and a message.');
  const aud = p.audience || {}, kind = ['drivers', 'dept', 'me'].indexOf(aud.kind) >= 0 ? aud.kind : 'all';
  const dept = String(aud.dept || '').trim();
  if (kind === 'dept' && !dept) throw new Error('Please choose a department.');
  const m = master_();
  let rows = rowsOf_(m).filter(r => r.id && r.active !== false);
  if (kind === 'drivers') rows = rows.filter(r => r.role.toLowerCase() === 'driver');
  if (kind === 'dept') rows = rows.filter(r => r.dept === dept);
  if (kind === 'me') rows = rows.filter(r => r.id === String(user.employeeId || ''));
  const ids = kind === 'me' ? [String(user.employeeId || '').trim()] : rows.map(r => r.id);
  const subs = kind === 'all' ? pushSubsFor_(null) : pushSubsFor_(ids);
  const phones = pushSend_(subs, '📣 ' + title, body, './', 'ann' + Date.now());
  const now = new Date();
  pushTab_(ANN_TAB, ANN_HEAD, [1, 2]).appendRow([Utilities.formatDate(now, USAGE_TZ, 'yyyy-MM-dd'), Utilities.formatDate(now, USAGE_TZ, 'HH:mm'), user.name || user.email, title, body, kind === 'dept' ? 'Department: ' + dept : kind === 'drivers' ? 'Drivers' : kind === 'me' ? 'Test: only me' : 'Everyone', kind === 'all' ? '' : ids.length, phones]);
  return { ok: true, phones: phones, note: phones ? '' : PUSH_ERR_, configured: !!(pp_('PUSH_URL') && pp_('PUSH_SECRET')) };
}
function annList_(p, user) {
  needAdmin_(user);
  const sh = pushTab_(ANN_TAB, ANN_HEAD, [1, 2]);
  const last = sh.getLastRow();
  const rows = last > 1 ? sh.getRange(Math.max(2, last - 29), 1, Math.min(30, last - 1), ANN_HEAD.length).getDisplayValues().reverse() : [];
  const depts = {};
  rowsOf_(master_()).forEach(r => { if (r.dept) depts[r.dept] = 1; });
  return { rows: rows, depts: Object.keys(depts).sort(), phones: pushSubsFor_(null).length, configured: !!(pp_('PUSH_URL') && pp_('PUSH_SECRET') && pp_('PUSH_PUBLIC')) };
}

// Run once from the editor to remove every MYINFO_ONCE_ mark (Kim, 13 Dec 2026). Each person can then edit My info once more.
function clearMyInfoOnce() {
  const sp = PropertiesService.getScriptProperties(), all = sp.getKeys();
  let n = 0;
  all.forEach(k => { if (k.indexOf('MYINFO_ONCE_') === 0) { sp.deleteProperty(k); n++; } });
  Logger.log('Removed ' + n + ' MYINFO_ONCE_ marks');
}

// Run once from the editor: removes every PROFOK_, PWOK_ and MYINFO_ONCE_ mark (Kim, 13 Dec 2026; both are unused now).
function clearProfileMarks() {
  const sp = PropertiesService.getScriptProperties();
  let n = 0;
  sp.getKeys().forEach(k => { if (k.indexOf('PROFOK_') === 0 || k.indexOf('MYINFO_ONCE_') === 0 || k.indexOf('PWOK_') === 0) { sp.deleteProperty(k); n++; } });
  Logger.log('Removed ' + n + ' marks');
}


// ---------- Master Tracker: record types, progress log, attachments (PK, 13 Dec 2026) ----------
// Records live in the Tasks tab (old tasks keep working; new columns are added on the right). Each progress update is a row in the
// "Progress Log" tab; photos and files go to the Drive folder "iSteel Tracker Files" and are listed in the "Attachments" tab.
// Costs live ONLY on the record (Tasks tab), never in the log, so totals can't be counted twice.
function trkSS_() { try { return SpreadsheetApp.openById(TASKS_SHEET_ID); } catch (e) { throw new Error('The Tasks sheet cannot be opened. Share it as Editor with the account that owns this script.'); } }
function trkTab_(name, head) {   // read a side tab as objects (empty list when the tab does not exist yet)
  const sh = trkSS_().getSheetByName(name); if (!sh || sh.getLastRow() < 2) return [];
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(x => String(x).trim());
  return sh.getRange(2, 1, sh.getLastRow() - 1, h.length).getDisplayValues().filter(r => String(r[0]).trim()).map(r => { const o = {}; head.forEach(c => { const i = h.indexOf(c); o[c] = i < 0 ? '' : String(r[i]); }); return o; });
}
function trkTabSheet_(name, head) {
  const ss = trkSS_(); let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function trkMain_() {   // Tasks tab with every Master Tracker column present
  const sh = trkSS_().getSheetByName('Tasks') || trkSS_().getSheets()[0];
  let head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim());
  const miss = TRK_COLS.filter(c => head.indexOf(c) < 0);
  if (miss.length) { sh.getRange(1, head.length + 1, 1, miss.length).setValues([miss]).setFontWeight('bold'); head = head.concat(miss); }
  return { sh: sh, head: head };
}
function trkFind_(m, id) {
  const idC = m.head.indexOf('Task ID') + 1; if (!idC) throw new Error('Task ID column not found.');
  const n = m.sh.getLastRow(); if (n < 2) throw new Error('Record ' + id + ' not found.');
  const ids = m.sh.getRange(2, idC, n - 1, 1).getDisplayValues().map(r => String(r[0]).trim());
  const at = ids.indexOf(String(id).trim()); if (at < 0) throw new Error('Record ' + id + ' not found.');
  return at + 2;
}
function trkNum_(v) { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(x) ? 0 : x; }
function trkNextId_(m, type) {
  const pre = TRK_PREFIX[type] || 'TSK', idC = m.head.indexOf('Task ID') + 1, n = m.sh.getLastRow();
  let max = 0;
  if (n >= 2) m.sh.getRange(2, idC, n - 1, 1).getDisplayValues().forEach(r => { const x = String(r[0]).match(/^([A-Za-z]+)-(\d+)$/); if (x && x[1].toUpperCase() === pre) max = Math.max(max, Number(x[2])); });
  return pre + '-' + String(max + 1).padStart(3, '0');
}
const TRK_FIELDS = { type: 'Record Type', title: 'Action Item', desc: 'Description', owner: 'Owner', dept: 'Department', loc: 'Location', pri: 'Priority', raised: 'Date Raised', due: 'Due Date', status: 'Status', appr: 'Approval Status', remarks: 'Remarks',
  spec: 'Specification', req: 'Required Qty', unit: 'Unit', ucost: 'Unit Cost', est: 'Estimated Cost', budget: 'Approved Budget', actual: 'Actual Cost', supplier: 'Supplier / Team', approver: 'Approver', apprDate: 'Approval Date', target: 'Target Date', manual: 'Manual %', sizes: 'Size Details', cat: 'Task Category' };
function trkSave_(p, user) {   // create (no id) or edit (id) one record
  tasksAdmin_(user);
  const f = p.f || {}, type = String(f.type || 'Task'); if (!TRK_PREFIX[type]) throw new Error('Unknown record type.');
  if (!String(f.title || '').trim()) throw new Error('Write the title first.');
  const m = trkMain_(), today = Utilities.formatDate(new Date(), TASK_TZ, 'yyyy-MM-dd');
  let row, id = String(p.id || '').trim();
  if (id) row = trkFind_(m, id);
  else { id = trkNextId_(m, type); row = m.sh.getLastRow() + 1; m.sh.getRange(row, m.head.indexOf('Task ID') + 1).setNumberFormat('@').setValue(id); if (!f.raised) f.raised = today; if (!f.status) f.status = 'Open'; }
  try {
    Object.keys(TRK_FIELDS).forEach(k => {
      if (f[k] === undefined) return;
      const c = m.head.indexOf(TRK_FIELDS[k]) + 1; if (c) m.sh.getRange(row, c).setNumberFormat('@').setValue(String(f[k]));
    });
    const lu = m.head.indexOf('Last Updated') + 1; if (lu) m.sh.getRange(row, lu).setValue(today);
  } catch (e) { throw new Error('Cannot save. Share the Tasks sheet as Editor with the account that owns this script.'); }
  CacheService.getScriptCache().remove('tasks_v1');
  return { id: id };
}
function trkLog_(p, user) {   // add one progress update; the record gets the new cumulative quantity / % / status
  tasksAdmin_(user);
  const id = String(p.id || '').trim(), m = trkMain_(), row = trkFind_(m, id), tz = TASK_TZ, now = new Date();
  const cell = n => m.sh.getRange(row, m.head.indexOf(n) + 1);
  const get = n => m.head.indexOf(n) < 0 ? '' : String(cell(n).getDisplayValue()).trim();
  const req0 = trkNum_(get('Required Qty')), sizes = p.sizes ? String(p.sizes) : '';
  let cum = p.cum === '' || p.cum == null ? null : trkNum_(p.cum), req = req0, ucost = trkNum_(get('Unit Cost'));
  if (sizes) { try { const a = JSON.parse(sizes); cum = a.reduce((n, x) => n + trkNum_(x.r), 0); req = a.reduce((n, x) => n + trkNum_(x.q), 0) || req0; } catch (e) { throw new Error('Size details are not valid.'); } }
  const manual = String(p.pct === undefined ? '' : p.pct).trim();
  let pct = req > 0 && cum !== null ? Math.round(cum / req * 1000) / 10 : (manual !== '' ? trkNum_(manual) : '');
  let status = String(p.status || get('Status') || 'Open');
  const typed = get('Record Type') && get('Record Type') !== 'Task' && get('Record Type') !== 'Meeting Action';
  if (/complete|done|close/i.test(status) && (typed || req > 0) && !get('Verified By')) status = pct >= 100 ? 'Pending verification' : 'In Progress';   // completing needs the Verify step
  else if (req > 0 && pct >= 100 && !/complete|done|close|cancel/i.test(status)) status = 'Pending verification';
  else if (/^open$/i.test(status) && ((cum || 0) > 0 || Number(pct) > 0)) status = 'In Progress';
  const sh = trkTabSheet_(LOG_TAB, LOG_HEAD), logId = 'L' + Utilities.formatDate(now, tz, 'yyMMddHHmmss') + String(Math.floor(Math.random() * 90) + 10);
  try {
    sh.appendRow([logId, id, String(p.date || Utilities.formatDate(now, tz, 'yyyy-MM-dd')), String(p.by || user.name || user.email || ''), String(p.comment || ''), cum === null ? '' : cum, pct, String(p.blockers || ''), String(p.next || ''), status, sizes, Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm')]);
    if (cum !== null && m.head.indexOf('Completed Qty') >= 0) cell('Completed Qty').setNumberFormat('@').setValue(String(cum));
    if (sizes) {
      cell('Size Details').setNumberFormat('@').setValue(sizes);
      if (req > 0) cell('Required Qty').setNumberFormat('@').setValue(String(req));
      if (ucost > 0) { cell('Actual Cost').setNumberFormat('@').setValue(String(Math.round(cum * ucost * 100) / 100)); }
    }
    if (manual !== '' && !(req > 0)) cell('Manual %').setNumberFormat('@').setValue(manual);
    cell('Status').setValue(status);
    cell('Last Updated').setValue(Utilities.formatDate(now, tz, 'yyyy-MM-dd'));
    if (p.next) cell('Next Follow-up').setValue(String(p.next));
    const note = String(p.comment || '').trim();
    if (note || manual !== '') { const rc = cell('Remarks'), old = String(rc.getValue() || '').trim(); const line = '[' + Utilities.formatDate(now, tz, 'dd-MMM') + (pct !== '' ? ' ' + pct + '%' : '') + '] ' + note; rc.setValue(old ? old + '\n' + line : line); }
  } catch (e) { throw new Error('Cannot save. Share the Tasks sheet as Editor with the account that owns this script.'); }
  CacheService.getScriptCache().remove('tasks_v1');
  return { logId: logId, status: status, pct: pct };
}
function trkFolder_() {
  const props = PropertiesService.getScriptProperties(), fid = props.getProperty('TRK_FOLDER_ID');
  if (fid) { try { return DriveApp.getFolderById(fid); } catch (e) { /* recreate */ } }
  const f = DriveApp.createFolder('iSteel Tracker Files'); props.setProperty('TRK_FOLDER_ID', f.getId()); return f;
}
function trkUpload_(p, user) {   // one photo or document (base64) into Drive; anyone with the long link can open it (needed to show pictures)
  tasksAdmin_(user);
  const id = String(p.id || '').trim(); trkFind_(trkMain_(), id);
  const kind = ['ref', 'progress', 'doc'].indexOf(p.kind) >= 0 ? p.kind : 'doc', name = String(p.name || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  const b64 = String(p.b64 || ''); if (!b64) throw new Error('The file is empty.'); if (b64.length > 9e6) throw new Error('File too big (max about 6 MB).');
  const mime = String(p.mime || 'application/octet-stream').slice(0, 100);
  const file = trkFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, id + '_' + name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const attId = 'A' + Utilities.formatDate(new Date(), TASK_TZ, 'yyMMddHHmmss') + String(Math.floor(Math.random() * 900) + 100);
  trkTabSheet_(ATT_TAB, ATT_HEAD).appendRow([attId, id, String(p.logId || ''), kind, name, mime, file.getId(), user.name || user.email || '', Utilities.formatDate(new Date(), TASK_TZ, 'yyyy-MM-dd HH:mm')]);
  CacheService.getScriptCache().remove('tasks_v1');
  return { attId: attId, fileId: file.getId() };
}
function trkVerify_(p, user) {   // completion check: only when the quantity is 100% (or the record has no quantity)
  tasksAdmin_(user);
  const id = String(p.id || '').trim(), m = trkMain_(), row = trkFind_(m, id);
  const g = n => m.head.indexOf(n) < 0 ? '' : String(m.sh.getRange(row, m.head.indexOf(n) + 1).getDisplayValue()).trim();
  const req = trkNum_(g('Required Qty')), done = trkNum_(g('Completed Qty'));
  if (req > 0 && done < req) throw new Error('Not complete yet: ' + done + ' of ' + req + '.');
  const now = new Date();
  m.sh.getRange(row, m.head.indexOf('Status') + 1).setValue('Completed');
  m.sh.getRange(row, m.head.indexOf('Verified By') + 1).setNumberFormat('@').setValue(user.name || user.email || '');
  m.sh.getRange(row, m.head.indexOf('Verified Date') + 1).setNumberFormat('@').setValue(Utilities.formatDate(now, TASK_TZ, 'yyyy-MM-dd'));
  m.sh.getRange(row, m.head.indexOf('Last Updated') + 1).setValue(Utilities.formatDate(now, TASK_TZ, 'yyyy-MM-dd'));
  CacheService.getScriptCache().remove('tasks_v1');
  return { ok: true };
}
// Two demo records (ids start with DEMO-) so PK can try the screens. p.clear removes them again. Live records are never touched.
function trkDemo_(p, user) {
  tasksAdmin_(user);
  const m = trkMain_(), idC = m.head.indexOf('Task ID') + 1, n = m.sh.getLastRow();
  const ids = n >= 2 ? m.sh.getRange(2, idC, n - 1, 1).getDisplayValues().map(r => String(r[0]).trim()) : [];
  if (p.clear) {
    for (let i = ids.length - 1; i >= 0; i--) if (/^DEMO-/.test(ids[i])) m.sh.deleteRow(i + 2);
    [LOG_TAB, ATT_TAB].forEach(t => { const sh = trkSS_().getSheetByName(t); if (!sh) return; for (let r = sh.getLastRow(); r >= 2; r--) if (/^DEMO-/.test(String(sh.getRange(r, 2).getValue()))) sh.deleteRow(r); });
    CacheService.getScriptCache().remove('tasks_v1'); return { cleared: true };
  }
  if (ids.some(x => /^DEMO-/.test(x))) return { exists: true };
  const d = k => Utilities.formatDate(new Date(Date.now() + k * 864e5), TASK_TZ, 'yyyy-MM-dd');
  const put = (rec) => { const row = m.sh.getLastRow() + 1; Object.keys(rec).forEach(h => { const c = m.head.indexOf(h) + 1; if (c) m.sh.getRange(row, c).setNumberFormat('@').setValue(String(rec[h])); }); };
  const sizes = [{ s: '39', q: 10, r: 6 }, { s: '40', q: 15, r: 10 }, { s: '41', q: 15, r: 9 }, { s: '42', q: 10, r: 5 }];
  put({ 'Task ID': 'DEMO-BLD-001', 'Record Type': 'Build', 'Action Item': 'Build five movable racks for rockwool storage', 'Description': 'Movable steel racks so rockwool rolls can be stored and moved by forklift.', 'Owner': 'Internal fabrication team', 'Department': 'Warehouse', 'Location': 'Warehouse 2', 'Priority': 'High', 'Date Raised': d(-6), 'Due Date': d(8), 'Status': 'In Progress', 'Approval Status': 'Approved', 'Remarks': 'DEMO record', 'Specification': '2.4 m x 1.2 m x 2.0 m, steel RHS 50x50, 4 locking wheels', 'Required Qty': 5, 'Unit': 'pcs', 'Completed Qty': 1, 'Estimated Cost': 2500, 'Approved Budget': 2500, 'Actual Cost': 480, 'Supplier / Team': 'Internal fabrication team', 'Approver': 'Manager', 'Approval Date': d(-5), 'Target Date': d(8), 'Last Updated': d(-1) });
  put({ 'Task ID': 'DEMO-PUR-001', 'Record Type': 'Equipment Purchase', 'Action Item': 'Purchase safety shoes', 'Description': 'Safety shoes for warehouse staff, by size.', 'Owner': 'HSE', 'Department': 'HSE', 'Location': 'Head office', 'Priority': 'Medium', 'Date Raised': d(-10), 'Due Date': d(2), 'Status': 'In Progress', 'Approval Status': 'Approved', 'Remarks': 'DEMO record', 'Specification': 'Steel toe cap, oil-resistant sole', 'Required Qty': 50, 'Unit': 'pairs', 'Completed Qty': 30, 'Unit Cost': 35, 'Estimated Cost': 1750, 'Approved Budget': 1800, 'Actual Cost': 1050, 'Supplier / Team': 'Safety Supply Co.', 'Approver': 'Manager', 'Approval Date': d(-8), 'Target Date': d(2), 'Size Details': JSON.stringify(sizes), 'Last Updated': d(-1) });
  const lg = trkTabSheet_(LOG_TAB, LOG_HEAD);
  lg.appendRow(['DEMO-L1', 'DEMO-BLD-001', d(-3), 'Chan', 'Material cut to length.', 0, 0, '', 'Start welding', 'In Progress', '', d(-3)]);
  lg.appendRow(['DEMO-L2', 'DEMO-BLD-001', d(-1), 'Chan', 'First rack welded; painting next.', 1, 20, 'Paint stock is low', 'Buy paint', 'In Progress', '', d(-1)]);
  lg.appendRow(['DEMO-L3', 'DEMO-PUR-001', d(-1), 'Sok', 'First delivery received.', 30, 60, '', 'Chase the remaining sizes', 'In Progress', JSON.stringify(sizes), d(-1)]);
  CacheService.getScriptCache().remove('tasks_v1');
  return { added: true };
}
